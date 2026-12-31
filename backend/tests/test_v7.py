from fastapi.testclient import TestClient
from backend.app.main import app

def test_demo_outage_solar():
    with TestClient(app) as c:
        t = c.post("/api/auth/login", json={"username": "tester", "password": "correct-horse-battery"}).json()["token"]
        h = {"Authorization": "Bearer " + t}
        assert c.post("/api/demo", headers=h).status_code == 200
        vid = c.get("/api/villages", headers=h).json()[0]["id"]
        o = {"village_id": vid, "start_ts": "2026-06-01T10:00", "duration_min": 60, "customers_affected": 50}
        assert c.post("/api/outages", headers=h, json=o).status_code == 200
        r = c.get(f"/api/outages?village_id={vid}&customers=100&days=3650", headers=h).json()
        assert r["metrics"]["saifi"] == 0.5
        assert "verdict" in c.post("/api/solar/assess", headers=h, json={"ghi": 5, "land_acres": 2, "grid_km": 3}).json()
