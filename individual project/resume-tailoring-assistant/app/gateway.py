import asyncio
import random
from app.providers import MockProvider, OpenAICompatProvider, Provider, ProviderRequest, ProviderResult
from app.settings import Settings
from app.budget import BudgetTracker, BudgetExceeded
from app.providers.base import ProviderError
from app.providers.recorded import RecordedProvider
from app.telemetry import log

def build_provider(settings: Settings) -> Provider:
    if settings.llm_provider == "mock":
        return MockProvider(
            delay_ms=settings.mock_delay_ms,
            failure_rate=settings.mock_failure_rate,
            failure_kind=settings.mock_failure_kind,
        )
    if settings.llm_provider == "openai_compat":
        return OpenAICompatProvider(
            api_key=settings.llm_api_key,
            model=settings.llm_model,
            timeout_s=settings.llm_timeout_s,
            base_url=settings.llm_base_url,
        )
    if settings.llm_provider == "recorded":
        return RecordedProvider()
    return MockProvider()


class Gateway:
    MAX_ATTEMPTS = 2
    CONCURRENCY = 5

    def __init__(self, provider: Provider, budget: BudgetTracker | None = None):
        self.provider = provider
        self.budget = budget
        self.semaphore = asyncio.Semaphore(self.CONCURRENCY)

    async def complete(self, request: ProviderRequest) -> ProviderResult:
        last_error: ProviderError | None = None
        
        for attempt in range(1, self.MAX_ATTEMPTS + 1):
            try:
                if self.budget:
                    self.budget.check_and_record(estimated_cost_usd=0.0)

                async with self.semaphore:
                    result = await self.provider.complete(request)
                
                return result

            except BudgetExceeded as e:
                raise ProviderError("budget", str(e), retryable=False)

            except ProviderError as e:
                last_error = e
                
                if not e.retryable or attempt >= self.MAX_ATTEMPTS:
                    raise

                # Пауза перед повтором (експоненційна з jitter)
                delay = 1.0 * (2 ** (attempt - 1)) + random.uniform(0, 0.5)
                await asyncio.sleep(delay)

        if last_error:
            raise last_error
        raise ProviderError("internal", "Gateway: no attempts made", retryable=False)