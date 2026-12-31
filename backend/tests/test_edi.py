import os

from fastapi.testclient import TestClient
from backend.app import scoring
from backend.app.main import app

def test_formula_perfect_and_zero():
    perfect = dict(access_pct=100, supply_hours=24, cost_pct_income=2, clean_cooking_pct=100, equity_pct=100)
    assert scoring.edi(perfect) == 100
    assert scoring.edi(dict(access_pct=0, supply_hours=0, cost_pct_income=15, clean_cooking_pct=0, equity_pct=0)) == 0

def test_weights_sum_to_one():
    assert abs(sum(scoring.WEIGHTS.values()) - 1) < 1e-9

def test_api_auth_and_flow():
    with TestClient(app) as c:
        assert c.get("/api/villages").status_code == 401
        assert c.post("/api/auth/login", json={"username": "tester", "password": "bad"}).status_code == 401
        t = c.post("/api/auth/login", json={"username": "tester", "password": "correct-horse-battery"}).json()["token"]
        h = {"Authorization": "Bearer " + t}
        rows = c.get("/api/villages", headers=h).json()
        assert len(rows) == 4 and all(r["confidence"] == "low" for r in rows)  # demo never "verified"
        bad = c.post("/api/villages", headers=h, json={"name": "X", "state": "S", "access_pct": 150})
        assert bad.status_code == 422
        sim = c.post("/api/simulate", headers=h, json={"access_boost": 10}).json()
        assert sim["after_edi"] > sim["before_edi"] and sim["label"] == "ESTIMATE"

def test_ai_grounding_and_scope():
    with TestClient(app) as c:
        t = c.post("/api/auth/login", json={"username": "tester", "password": "correct-horse-battery"}).json()["token"]
        h = {"Authorization": "Bearer " + t}
        r = c.post("/api/ai", headers=h, json={"question": "Which village is top priority?"}).json()
        for k in ("source", "data_date", "confidence", "limitations"):
            assert k in r
        assert "low" in r["confidence"]
        off = c.post("/api/ai", headers=h, json={"question": "best pizza recipe"}).json()
        assert "energy" in off["answer"].lower()
