import time
import uuid
import secrets
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Depends, Header, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pathlib import Path

from app.gateway import build_provider, Gateway
from app.models import AnalyzeRequest, AnalyzeResult, ErrorBody, ErrorEnvelope, ErrorKind, HealthResponse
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
    app.state.gateway = Gateway(build_provider(settings), budget)
    app.state.service = Service(settings, app.state.gateway, app.state.storage)
    yield


app = FastAPI(title="Resume Tailoring Assistant", lifespan=lifespan)

app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
templates = Jinja2Templates(directory=BASE_DIR / "templates")


def require_demo_token(x_demo_token: str = Header(default="")):
    """Залежність: перевіряє DEMO_TOKEN, якщо він заданий.
    Якщо DEMO_TOKEN порожній — маршрут відкритий (для локальної розробки)."""
    settings = get_settings()
    if not settings.demo_token:
        return  # токен не задано — не блокуємо
    if not secrets.compare_digest(x_demo_token, settings.demo_token):
        raise HTTPException(status_code=401, detail="Invalid demo token")


def error_response(kind: ErrorKind, message: str, request_id: str, status: int, retryable: bool = False) -> JSONResponse:
    body = ErrorEnvelope(error=ErrorBody(kind=kind, message=message, retryable=retryable, request_id=request_id))
    return JSONResponse(status_code=status, content=body.model_dump())


@app.middleware("http")
async def add_request_id(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["x-request-id"] = request_id
    return response


@app.get("/api/health", response_model=HealthResponse)
async def health():
    settings = get_settings()
    storage = app.state.storage
    return HealthResponse(
        status="ok",
        version=settings.app_version,
        provider=settings.llm_provider,
        model=settings.llm_model,
        mode="mock" if settings.llm_provider == "mock" else "real",
        storage="ok" if storage.ping() else "down",
        extra={"index": "not_loaded"},
        uptime_s=round(time.time() - START_TS, 1),
    )


@app.post("/api/analyze", response_model=AnalyzeResult)
async def analyze(
    payload: AnalyzeRequest,
    request: Request,
    _: None = Depends(require_demo_token),
):
    request_id = request.state.request_id
    log("controller", request_id, event="received")
    try:
        return await app.state.service.analyze(request_id, payload)
    except ProviderError as e:
        kind = ErrorKind(e.kind) if e.kind in ErrorKind.__members__ else ErrorKind.provider_unavailable
        if kind == ErrorKind.timeout:
            status = 504
        elif kind == ErrorKind.rate_limit or kind == ErrorKind.budget:
            status = 429
        elif kind == ErrorKind.invalid_output:
            status = 502
        else:
            status = 503

        log("controller", request_id, event="provider_error", kind=e.kind)
        return error_response(kind, e.message, request_id, status, retryable=e.retryable)


@app.get("/api/requests/{request_id}")
async def get_request(request_id: str):
    row = app.state.storage.get_request(request_id)
    if row is None:
        return error_response(ErrorKind.not_found, "request not found", request_id, 404)
    return row.model_dump() if hasattr(row, "model_dump") else row


@app.get("/api/ui-config")
async def ui_config():
    """Повертає ліміти для полів введення."""
    vacancy_field = AnalyzeRequest.model_fields["vacancy_text"]
    resume_field = AnalyzeRequest.model_fields["resume_text"]

    return {
        "vacancy_text": {
            "min_length": vacancy_field.metadata[0].min_length if vacancy_field.metadata else 10,
            "max_length": vacancy_field.metadata[0].max_length if vacancy_field.metadata else 4000
        },
        "resume_text": {
            "min_length": resume_field.metadata[0].min_length if resume_field.metadata else 10,
            "max_length": resume_field.metadata[0].max_length if resume_field.metadata else 20000
        }
    }


@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    return templates.TemplateResponse(request=request, name="index.html")