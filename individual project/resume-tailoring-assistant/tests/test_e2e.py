def test_error_journey(monkeypatch, tmp_path):
    """Перевіряє шлях з помилкою: сервер падає, UI отримує контрольовану помилку."""
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv("MOCK_FAILURE_RATE", "1.0")
    monkeypatch.setenv("MOCK_FAILURE_KIND", "timeout")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "e2e.db"))
    monkeypatch.setenv("LOG_FILE", str(tmp_path / "e2e.log"))
    monkeypatch.setenv("BUDGET_FILE", str(tmp_path / "budget.json"))

    from app.settings import get_settings
    get_settings.cache_clear()

    from app.telemetry import reset as reset_telemetry
    reset_telemetry()

    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as client:
        r = client.post("/api/analyze", json={
            "vacancy_text": "Python developer position",
            "resume_text": "Django developer with 3 years experience"
        })

    assert r.status_code == 504
    assert r.json()["error"]["kind"] == "timeout"
    assert "request_id" in r.json()["error"]

    get_settings.cache_clear()
    reset_telemetry()