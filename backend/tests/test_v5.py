"""v5: AI file attachments ("+" button). Run from the project root:  python -m pytest backend/tests -q"""
import pytest
from fastapi.testclient import TestClient
from backend.app import ai_engine
from backend.app.main import app

CSV = (b"name,state,access_pct,supply_hours,cost_pct_income,clean_cooking_pct,equity_pct\n"
       b"A,UP,80,14.4,8,40,\nB,UP,55,6,12,10,30\nC,UP,120,10,,,\n")


def auth(c):
    t = c.post("/api/auth/login", json={"username": "tester", "password": "correct-horse-battery"}).json()["token"]
    return {"Authorization": "Bearer " + t}


def test_analyze_csv_previews_edi_without_saving():
    r = ai_engine.analyze_file("v.csv", CSV, "which is worst")
    assert "3 data rows" in r["answer"] and "2 of 3 rows" in r["answer"]
    assert "outside the valid range" in r["answer"]            # access 120 is not silently accepted
    assert r["can_import"] is True and r["confidence"].startswith("low")


def test_missing_columns_are_never_zero():
    r = ai_engine.analyze_file("v.csv", b"name,state,access_pct,supply_hours,cost_pct_income\nX,UP,70,12,6\n")
    assert "clean_cooking_pct" in r["answer"] and "never as zero" in r["answer"]


def test_text_file_finds_matching_passage():
    r = ai_engine.analyze_file("n.txt", b"Rampur gets 6 hours supply. Solar of 50 kW is planned for the school.", "solar planned")
    assert "Solar of 50 kW" in r["answer"] and r["can_import"] is False


@pytest.mark.parametrize("name,data", [("x.exe", b"1"), ("e.csv", b""), ("h.csv", b"a,b\n")])
def test_bad_files_rejected(name, data):
    with pytest.raises(ValueError):
        ai_engine.analyze_file(name, data)


def test_endpoint_requires_login_and_accepts_csv():
    c = TestClient(app)
    assert c.post("/api/ai/attach", files={"file": ("v.csv", CSV)}).status_code in (401, 403)
    r = c.post("/api/ai/attach?question=hello", files={"file": ("v.csv", CSV)}, headers=auth(c))
    assert r.status_code == 200 and "data rows" in r.json()["answer"]
    assert c.post("/api/ai/attach", files={"file": ("v.exe", b"x")}, headers=auth(c)).status_code == 400


def test_endpoint_rejects_files_over_5mb():
    c = TestClient(app)
    r = c.post("/api/ai/attach", files={"file": ("big.csv", b"a," * (3 * 1024 * 1024))}, headers=auth(c))
    assert r.status_code == 413
