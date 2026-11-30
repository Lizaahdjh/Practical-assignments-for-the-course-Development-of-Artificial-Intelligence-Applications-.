def test_health_contract(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert "status" in body
    assert "version" in body
    assert "provider" in body
    assert "model" in body
    assert "mode" in body
    assert "storage" in body
    assert "api_key" not in str(body).lower()


def test_analyze_contract(client):
    r = client.post("/api/analyze", json={
        "vacancy_text": "Python backend developer with Django",
        "resume_text": "Олена. Python, Django, 3 роки."
    })
    assert r.status_code == 200
    body = r.json()
    assert isinstance(body["match_score"], int)
    assert 0 <= body["match_score"] <= 100
    assert isinstance(body["strengths"], list)
    assert 1 <= len(body["strengths"]) <= 5
    assert isinstance(body["gaps"], list)
    assert isinstance(body["style_suggestions"], list)
    assert len(body["interview_questions"]) == 3


def test_analyze_validation_422(client):
    """422 при порушенні схеми."""
    r = client.post("/api/analyze", json={"vacancy_text": "", "resume_text": ""})
    assert r.status_code == 422
    body = r.json()
    # FastAPI повертає detail з loc
    assert "detail" in body or "error" in body


def test_analyze_too_long(client):
    r = client.post("/api/analyze", json={
        "vacancy_text": "A" * 5000,  # більше за 4000
        "resume_text": "Олена. Python."
    })
    assert r.status_code == 422


def test_get_unknown_request_404(client):
    r = client.get("/api/requests/nonexistent-id")
    assert r.status_code == 404
    assert r.json()["error"]["kind"] == "not_found"