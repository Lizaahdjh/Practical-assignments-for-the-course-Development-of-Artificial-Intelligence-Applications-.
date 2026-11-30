import json
from pathlib import Path
from app.settings import get_settings


def test_log_contains_no_secrets(client, mock_env):
    r = client.post("/api/analyze", json={
        "vacancy_text": "Python developer with Django",
        "resume_text": "Олена Коваленко, olena@example.com, +380501234567. Python.",
    })
    assert r.status_code == 200

    log_path = Path(get_settings().log_file)
    content = log_path.read_text(encoding="utf-8")

    settings = get_settings()
    if settings.llm_api_key:
        assert settings.llm_api_key not in content

    # Перевіряємо, що PII з резюме не потрапили в журнал
    assert "olena@example.com" not in content
    assert "+380501234567" not in content
    assert "Олена Коваленко" not in content