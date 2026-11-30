import pytest
from fastapi.testclient import TestClient


ERROR_CATALOG = {
    "timeout": {"status": 504, "retryable": True, "how": "MOCK_FAILURE_KIND=timeout"},
    "rate_limit": {"status": 429, "retryable": True, "how": "MOCK_FAILURE_KIND=rate_limit"},
    "provider_unavailable": {"status": 503, "retryable": True, "how": "MOCK_FAILURE_KIND=unavailable"},
    "invalid_output": {"status": 502, "retryable": False, "how": "MOCK_FAILURE_KIND=invalid_json"},
    "auth": {"status": 503, "retryable": False, "how": "MOCK_FAILURE_KIND=auth"},
    "budget": {"status": 429, "retryable": False, "how": "BUDGET_DAILY_CALLS=1"},  # <-- ЗМІНА: 1 замість 0
}


@pytest.mark.parametrize("kind,spec", ERROR_CATALOG.items())
def test_error_has_spec(monkeypatch, tmp_path, kind, spec):
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "err.db"))
    monkeypatch.setenv("LOG_FILE", str(tmp_path / "err.log"))
    monkeypatch.setenv("BUDGET_FILE", str(tmp_path / "budget.json"))
    monkeypatch.setenv("DEMO_TOKEN", "")           # <-- ДОДАТИ
    monkeypatch.setenv("CACHE_ENABLED", "0")       # <-- ДОДАТИ: вимикаємо кеш для тестів помилок

    if kind == "budget":
        monkeypatch.setenv("BUDGET_DAILY_CALLS", "1")
    else:
        monkeypatch.setenv("MOCK_FAILURE_RATE", "1.0")
        monkeypatch.setenv("MOCK_FAILURE_KIND", spec["how"].split("=")[1])

    # 2. Скидаємо кеш налаштувань
    from app.settings import get_settings
    get_settings.cache_clear()

    # 3. Скидаємо логер
    from app.telemetry import reset as reset_telemetry
    reset_telemetry()

    # 4. ТІЛЬКИ ТЕПЕР створюємо TestClient
    from app.main import app
    payload = {
        "vacancy_text": "Python developer with Django",
        "resume_text": "Олена. Python, 3 роки, Django."
    }
    
    with TestClient(app) as client:
        if kind == "budget":
            # Перший запит — успішний (витрачає 1 виклик)
            r1 = client.post("/api/analyze", json=payload)
            assert r1.status_code == 200, f"First request failed: {r1.text}"
            # Другий запит — має впасти
            r = client.post("/api/analyze", json=payload)
        else:
            r = client.post("/api/analyze", json=payload)

    # 5. Перевіряємо
    assert r.status_code == spec["status"], f"{kind}: wrong status (got {r.status_code}, body: {r.text})"
    body = r.json()
    assert body["error"]["kind"] == kind
    assert body["error"]["retryable"] == spec["retryable"]
    assert body["error"]["request_id"]

    get_settings.cache_clear()
    reset_telemetry()