def test_full_journey(client, mock_env):
    payload = {"vacancy_text": "Python backend developer", "resume_text": "Олена К. Python, Django"}
    r = client.post("/api/analyze", json=payload)
    assert r.status_code == 200
    data = r.json()
    assert "match_score" in data
    saved = client.get(f"/api/requests/{data['request_id']}")
    assert saved.status_code == 200

def test_error_journey(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MOCK_FAILURE_RATE", "1.0")
    monkeypatch.setenv("MOCK_FAILURE_KIND", "timeout")
    monkeypatch.setenv("DB_PATH", str(tmp_path / "e2e.db"))
    monkeypatch.setenv("LOG_FILE", str(tmp_path / "e2e.log"))
    from app.settings import get_settings
    get_settings.cache_clear()
    r = client.post("/api/analyze", json={"vacancy_text": "Python", "resume_text": "Django"})
    assert r.status_code == 504
    assert r.json()["error"]["kind"] == "timeout"