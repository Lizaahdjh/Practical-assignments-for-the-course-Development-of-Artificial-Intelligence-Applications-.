"""Димова перевірка розгорнутої версії.
Використання: python scripts/smoke.py https://your-app.onrender.com
"""
import sys
import os
import httpx


def smoke(base_url: str, token: str = ""):
    headers = {"X-Demo-Token": token} if token else {}

    # 1. Health
    r = httpx.get(f"{base_url}/api/health", timeout=30)
    assert r.status_code == 200, f"Health failed: {r.status_code}"
    health = r.json()
    assert health["status"] == "ok"
    assert "api_key" not in str(health).lower()
    print(f"✅ Health: {health}")

    # 2. Інтерфейс
    r = httpx.get(f"{base_url}/", timeout=30)
    assert r.status_code == 200
    assert "Resume Tailoring" in r.text
    print("✅ UI accessible")

    # 3. API (mock або реальна модель)
    r = httpx.post(
        f"{base_url}/api/analyze",
        json={"vacancy_text": "Python developer with Django and 3 years experience",
              "resume_text": "Олена. Python, Django, 3 роки досвіду."},
        headers=headers,
        timeout=60,
    )
    assert r.status_code == 200, f"Analyze failed: {r.status_code} {r.text}"
    body = r.json()
    assert "match_score" in body
    assert "interview_questions" in body
    assert len(body["interview_questions"]) == 3
    print(f"✅ Analyze: score={body['match_score']}")

    # 4. Валідація (422)
    r = httpx.post(
        f"{base_url}/api/analyze",
        json={"vacancy_text": "", "resume_text": ""},
        headers=headers,
        timeout=30,
    )
    assert r.status_code == 422, f"Validation failed: {r.status_code}"
    print("✅ Validation (422)")

    print("\n🎉 All smoke checks passed")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python scripts/smoke.py <base_url>")
        sys.exit(1)
    smoke(sys.argv[1], os.getenv("DEMO_TOKEN", ""))