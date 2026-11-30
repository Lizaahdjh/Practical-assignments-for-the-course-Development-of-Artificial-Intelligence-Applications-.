
import time
import uuid
import secrets
import io

import pypdf

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import (
    FastAPI,
    Request,
    Depends,
    Header,
    HTTPException,
    UploadFile,
    File,
)
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app.gateway import build_provider, Gateway
from app.models import (
    AnalyzeRequest,
    AnalyzeResult,
    ErrorBody,
    ErrorEnvelope,
    ErrorKind,
    HealthResponse,
)
from app.providers import ProviderError
from app.service import Service
from app.settings import get_settings
from app.storage import Storage
from app.telemetry import configure as configure_telemetry, log
from app.budget import BudgetTracker


START_TS = time.time()
BASE_DIR = Path(__file__).resolve().parent.parent


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()

    configure_telemetry(settings.log_file)

    app.state.settings = settings
    app.state.storage = Storage(settings.db_path)

    budget = BudgetTracker(
        budget_file=settings.budget_file,
        daily_usd_limit=settings.budget_daily_usd,
        daily_calls_limit=settings.budget_daily_calls,
    )

    app.state.gateway = Gateway(
        build_provider(settings),
        budget,
    )

    app.state.service = Service(
        settings,
        app.state.gateway,
        app.state.storage,
    )

    yield


app = FastAPI(
    title="Resume Tailoring Assistant",
    lifespan=lifespan,
)


app.mount(
    "/static",
    StaticFiles(directory=BASE_DIR / "static"),
    name="static",
)

templates = Jinja2Templates(
    directory=BASE_DIR / "templates",
)


# --------------------------------------------------
# Demo token
# --------------------------------------------------

def require_demo_token(
    x_demo_token: str | None = Header(default=None, alias="X-Demo-Token")
):
    settings = get_settings()

    expected_token = (settings.demo_token or "").strip()

    if not expected_token:
        return

    provided_token = (x_demo_token or "").strip()

    if not provided_token or not secrets.compare_digest(
        provided_token,
        expected_token
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid demo token"
        )

# --------------------------------------------------
# Error response
# --------------------------------------------------

def error_response(
    kind: ErrorKind,
    message: str,
    request_id: str,
    status: int,
    retryable: bool = False,
) -> JSONResponse:

    body = ErrorEnvelope(
        error=ErrorBody(
            kind=kind,
            message=message,
            retryable=retryable,
            request_id=request_id,
        )
    )

    return JSONResponse(
        status_code=status,
        content=body.model_dump(),
    )


# --------------------------------------------------
# Request ID middleware
# --------------------------------------------------

@app.middleware("http")
async def add_request_id(
    request: Request,
    call_next,
):
    request_id = (
        request.headers.get("x-request-id")
        or str(uuid.uuid4())
    )

    request.state.request_id = request_id

    response = await call_next(request)

    response.headers["x-request-id"] = request_id

    return response


# --------------------------------------------------
# Health
# --------------------------------------------------

@app.get(
    "/api/health",
    response_model=HealthResponse,
)
async def health():

    settings = get_settings()
    storage = app.state.storage

    return HealthResponse(
        status="ok",
        version=settings.app_version,
        provider=settings.llm_provider,
        model=settings.llm_model,
        mode=(
            "mock"
            if settings.llm_provider == "mock"
            else "real"
        ),
        storage=(
            "ok"
            if storage.ping()
            else "down"
        ),
        extra={
            "index": "not_loaded",
        },
        uptime_s=round(
            time.time() - START_TS,
            1,
        ),
    )


# --------------------------------------------------
# Analyze resume
# --------------------------------------------------

@app.post(
    "/api/analyze",
    response_model=AnalyzeResult,
)
async def analyze(
    payload: AnalyzeRequest,
    request: Request,
    _: None = Depends(require_demo_token),
):

    request_id = request.state.request_id

    log(
        "controller",
        request_id,
        event="received",
    )

    try:
        result = await app.state.service.analyze(
            request_id,
            payload,
        )

        return result

    except ProviderError as e:

        if e.kind in ErrorKind.__members__:
            kind = ErrorKind(e.kind)
        else:
            kind = ErrorKind.provider_unavailable

        if kind == ErrorKind.timeout:
            status = 504

        elif (
            kind == ErrorKind.rate_limit
            or kind == ErrorKind.budget
        ):
            status = 429

        elif kind == ErrorKind.invalid_output:
            status = 502

        else:
            status = 503

        log(
            "controller",
            request_id,
            event="provider_error",
            kind=e.kind,
        )

        return error_response(
            kind=kind,
            message=e.message,
            request_id=request_id,
            status=status,
            retryable=e.retryable,
        )


# --------------------------------------------------
# Extract text from PDF
# --------------------------------------------------

@app.post("/api/extract-pdf")
async def extract_pdf(
    file: UploadFile = File(...),
    _: None = Depends(require_demo_token),
):
    """
    Витягує текст із PDF-файлу.
    """

    try:
        content = await file.read()

        if not content:
            return JSONResponse(
                status_code=400,
                content={
                    "error": {
                        "message": "Файл порожній",
                    }
                },
            )

        reader = pypdf.PdfReader(
            io.BytesIO(content)
        )

        text = "\n".join(
            page.extract_text() or ""
            for page in reader.pages
        )

        extracted_text = text.strip()

        if not extracted_text:
            return JSONResponse(
                status_code=400,
                content={
                    "error": {
                        "message": (
                            "Не вдалося витягнути текст "
                            "із PDF. Можливо, файл містить "
                            "лише скановані зображення."
                        ),
                    }
                },
            )

        return {
            "text": extracted_text,
        }

    except Exception:
        return JSONResponse(
            status_code=400,
            content={
                "error": {
                    "message": (
                        "Не вдалося прочитати PDF-файл. "
                        "Перевірте, чи файл є коректним PDF."
                    ),
                }
            },
        )

    finally:
        await file.close()


# --------------------------------------------------
# Get request by ID
# --------------------------------------------------

@app.get("/api/requests/{request_id}")
async def get_request(
    request_id: str,
):

    row = app.state.storage.get_request(
        request_id
    )

    if row is None:
        return error_response(
            kind=ErrorKind.not_found,
            message="request not found",
            request_id=request_id,
            status=404,
        )

    if hasattr(row, "model_dump"):
        return row.model_dump()

    return row


# --------------------------------------------------
# UI configuration
# --------------------------------------------------

@app.get("/api/ui-config")
async def ui_config():

    return {
        "vacancy_text": {
            "min_length": 10,
            "max_length": 4000,
        },
        "resume_text": {
            "min_length": 10,
            "max_length": 20000,
        },
    }


# --------------------------------------------------
# Main page
# --------------------------------------------------

@app.get(
    "/",
    response_class=HTMLResponse,
)
async def index(
    request: Request,
):

    return templates.TemplateResponse(
        request=request,
        name="index.html",
    )
