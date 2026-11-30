import time
from enum import Enum

class BreakerState(str, Enum):
    closed = "closed"
    open = "open"
    half_open = "half_open"


class CircuitBreaker:
    """Запобіжник: після N збоїв за вікно розмикається на M секунд."""

    def __init__(self, failure_threshold: int = 5, recovery_time_s: float = 60.0):
        self.failure_threshold = failure_threshold
        self.recovery_time_s = recovery_time_s
        self._failures = 0
        self._opened_at: float | None = None
        self._state = BreakerState.closed

    @property
    def state(self) -> BreakerState:
        if self._state == BreakerState.open and self._opened_at:
            if time.monotonic() - self._opened_at >= self.recovery_time_s:
                self._state = BreakerState.half_open
        return self._state

    def allow(self) -> bool:
        return self.state != BreakerState.open

    def record_success(self) -> None:
        self._failures = 0
        self._state = BreakerState.closed
        self._opened_at = None

    def record_failure(self) -> None:
        # Не рахуємо auth, bad_request, invalid_output — вони не про доступність
        self._failures += 1
        if self._failures >= self.failure_threshold:
            self._state = BreakerState.open
            self._opened_at = time.monotonic()