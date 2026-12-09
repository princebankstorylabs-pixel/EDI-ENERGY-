import io
from fastapi.testclient import TestClient
from backend.app import scoring
from backend.app.main import app

FULL = dict(access_pct=80, supply_hours=14.4, cost_pct_income=5, clean_cooking_pct=75, equity_pct=65)


def auth(c, user="tester", pw="correct-horse-battery"):
    t = c.post("/api/auth/login", json={"username": user, "password": pw}).json()["token"]
    return {"Authorization": "Bearer " + t}


# ---- scoring rules ----
def test_missing_is_not_zero():
    assert scoring.edi({**FULL, "supply_hours": None}) is not None        # 4 of 5 -> estimated
    assert scoring.status_of({**FULL, "supply_hours": None}) == "partial"
    two = dict(access_pct=90, supply_hours=20)
    assert scoring.edi(two) is None and scoring.status_of(two) == "insufficient"   # <3 dims -> no score, not a fake 0
    assert scoring.dims({})["A"] is None
    assert scoring.edi(dict(access_pct=0, supply_hours=0, cost_pct_income=15, clean_cooking_pct=0, equity_pct=0)) == 0  # real zeros stay zeros


def test_confidence_score_components():
    demo = {**FULL, "source": "DEMO - fictional", "verified": 0}
    assert scoring.confidence_score(demo) == 20 and scoring.confidence(demo) == "low"
    good = {**FULL, "source": "CEA", "verified": 1, "data_date": "2099-01-01"}
    assert scoring.confidence_score(good) >= 70 and scoring.confidence(good) == "high"
    assert scoring.freshness({"data_date": "1999-01-01"})[0] == "stale"
    assert scoring.freshness({"data_date": ""})[0] == "unknown"


def test_problems_have_evidence_and_severity():
    ps = scoring.problems(dict(access_pct=30, supply_hours=3, cost_pct_income=18, clean_cooking_pct=10, equity_pct=20))
    sev = {p["code"]: p["severity"] for p in ps if p["kind"] == "energy"}
    assert sev["access"] == "critical" and sev["reliability"] == "critical" and sev["affordability"] == "critical"
    assert all(p["evidence"] and p["action"] for p in ps)


# ---- API ----
def test_alerts_recommendations_compare_reports():
    with TestClient(app) as c:
        h = auth(c)
        a = c.get("/api/alerts", headers=h).json()
        assert a["total"] > 0 and a["alerts"][0]["severity"] in ("critical", "high")
        assert {"evidence", "action", "confidence", "village"} <= set(a["alerts"][0])
        rec = c.get("/api/recommendations", headers=h).json()["recommendations"]
        assert rec and rec[0]["edi_if_fixed"] >= rec[0]["edi_now"] and "label" in rec[0]
        ids = [r["id"] for r in c.get("/api/villages", headers=h).json()][:3]
        cmp_ = c.get("/api/compare?ids=" + ",".join(map(str, ids)), headers=h).json()
        assert len(cmp_["villages"]) == len(ids) and cmp_["leaders"]
        assert c.get("/api/compare?ids=" + str(ids[0]), headers=h).status_code == 422
        assert c.get("/api/reports/districts", headers=h).status_code == 200
        dq = c.get("/api/data-quality", headers=h).json()
        assert dq["records"] >= 4 and "missing_by_indicator" in dq and dq["verified"] == 0
        x = c.get("/api/reports/export.xlsx", headers=h)
        assert x.status_code == 200 and x.content[:2] == b"PK"
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(x.content))
        assert {"Villages", "States", "Districts", "Alerts", "Sources", "Methodology"} <= set(wb.sheetnames)


def test_missing_data_through_api_and_history():
    with TestClient(app) as c:
        h = auth(c)
        r = c.post("/api/villages", headers=h, json={"name": "Sparse", "state": "S9", "access_pct": 70, "supply_hours": 10})
        vid = r.json()["id"]
        v = next(x for x in c.get("/api/villages", headers=h).json() if x["id"] == vid)
        assert v["edi"] is None and v["status"] == "insufficient" and v["level"] == "unrated" and len(v["missing"]) == 3
        assert c.get(f"/api/villages/{vid}/history", headers=h).json() == []           # unrated -> no history
        b = c.get(f"/api/villages/{vid}/brief", headers=h).json()
        assert "not enough data" in b["answer"].lower()
        full = {"name": "Sparse", "state": "S9", "access_pct": 70, "supply_hours": 10, "cost_pct_income": 6, "clean_cooking_pct": 50, "equity_pct": 50}
        assert c.put(f"/api/villages/{vid}", headers=h, json=full).status_code == 200
        hist = c.get(f"/api/villages/{vid}/history", headers=h).json()
        assert len(hist) == 1 and hist[0]["edi"] is not None
        assert c.post("/api/snapshots", headers=h).json()["saved"] >= 0
        sim = c.post("/api/simulate", headers=h, json={"state": "S9", "access_boost": 10}).json()
        assert sim["after_edi"] > sim["before_edi"]
        c.delete(f"/api/villages/{vid}", headers=h)
        assert c.get(f"/api/villages/{vid}/history", headers=h).json() == []


def test_roles_users_audit_sources():
    with TestClient(app) as c:
        h = auth(c)
        assert c.post("/api/users", headers=h, json={"username": "dm1@x.com", "password": "long-enough-pw1", "role": "data_manager"}).status_code == 200
        assert c.post("/api/users", headers=h, json={"username": "an1@x.com", "password": "long-enough-pw1", "role": "analyst"}).status_code == 200
        assert c.post("/api/users", headers=h, json={"username": "bad@x.com", "password": "long-enough-pw1", "role": "god"}).status_code == 422
        dm, an = auth(c, "dm1@x.com", "long-enough-pw1"), auth(c, "an1@x.com", "long-enough-pw1")
        new = {"name": "DM village", "state": "S8", **FULL}
        assert c.post("/api/villages", headers=an, json=new).status_code == 403          # analyst cannot edit data
        assert c.get("/api/alerts", headers=an).status_code == 200                       # but can analyse
        assert c.post("/api/villages", headers=dm, json=new).status_code == 200          # data manager can edit
        assert c.post("/api/backup", headers=dm).status_code == 403                      # but not backup
        assert c.get("/api/users", headers=dm).status_code == 403 and c.get("/api/audit", headers=an).status_code == 403
        assert c.post("/api/sources", headers=dm, json={"name": "CEA", "update_frequency": "monthly", "permission": "open data"}).status_code == 200
        assert c.post("/api/sources", headers=an, json={"name": "X"}).status_code == 403
        src = c.get("/api/sources", headers=an).json()
        assert src[0]["name"] == "CEA" and src[0]["villages"] == 0
        # role change takes effect immediately (role is read from the DB, not from the old token)
        assert c.put("/api/users/dm1@x.com/role", headers=h, json={"role": "viewer"}).status_code == 200
        assert c.post("/api/sources", headers=dm, json={"name": "Y"}).status_code == 403
        assert c.put("/api/users/tester/role", headers=h, json={"role": "viewer"}).status_code == 400   # not your own role
        acts = " ".join(a["action"] for a in c.get("/api/audit", headers=h).json())
        assert "create user dm1@x.com" in acts and "add DM village" in acts


def test_ai_new_intents():
    with TestClient(app) as c:
        h = auth(c)
        for q, word in (("what data is missing?", "records"), ("show critical problems", "energy problems"), ("recommend what to do", "recommendations")):
            r = c.post("/api/ai", headers=h, json={"question": q}).json()
            assert word in r["answer"].lower(), (q, r["answer"])
            assert "confidence_score" in r and "limitations" in r
        r = c.post("/api/ai", headers=h, json={"question": "compare Demo Village A and Demo Village D"}).json()
        assert "Demo Village A" in r["answer"] and "Demo Village D" in r["answer"]
