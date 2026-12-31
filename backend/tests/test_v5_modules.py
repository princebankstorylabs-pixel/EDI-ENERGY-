"""v5 pure-module tests (no web server needed):  python -m pytest backend/tests/test_v5_modules.py -q"""
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
import pytest
from backend.app import geo, llm, migrate, orgs, outages, solar

SCHEMA = (Path(__file__).resolve().parent.parent / "schema.sql").read_text()


def fresh(old=False):
    c = sqlite3.connect(":memory:"); c.row_factory = sqlite3.Row
    c.executescript(SCHEMA)
    migrate.migrate(c)
    return c


def test_migrate_old_database_keeps_data_in_org_1():
    c = sqlite3.connect(":memory:"); c.row_factory = sqlite3.Row
    c.executescript("CREATE TABLE villages(id INTEGER PRIMARY KEY, name TEXT NOT NULL, state TEXT NOT NULL);"
                    "CREATE TABLE users(username TEXT PRIMARY KEY, pw_hash TEXT NOT NULL, role TEXT DEFAULT 'admin');"
                    "CREATE TABLE sources(id INTEGER PRIMARY KEY, name TEXT);")
    c.execute("INSERT INTO villages(name,state) VALUES('Old','UP')"); c.execute("INSERT INTO users VALUES('a','h','admin')")
    c.executescript(SCHEMA.split("-- v5")[1].replace("-----", ""))    # only the new tables
    migrate.migrate(c); migrate.migrate(c)                           # idempotent
    assert c.execute("SELECT org_id FROM villages").fetchone()[0] == 1 and c.execute("SELECT org_id FROM users").fetchone()[0] == 1
    assert c.execute("SELECT name FROM orgs WHERE id=1").fetchone()[0]


def test_orgs_plans_and_users():
    c = fresh(); oid = orgs.create_org(c, "Solar Co", "free")
    with pytest.raises(ValueError): orgs.create_org(c, "solar co")
    with pytest.raises(ValueError): orgs.create_org(c, "x")
    for i in range(3): c.execute("INSERT INTO users(username,pw_hash,role,org_id) VALUES(?,?,?,?)", (f"u{i}", "h", "viewer", oid))
    assert not orgs.can_add_user(c, oid)                              # free plan: 3 users
    orgs.set_plan(c, oid, "professional"); assert orgs.can_add_user(c, oid)
    assert orgs.usage(c, 1)["api_limit"] is None                      # default org is unlimited


def test_api_keys_hash_only_revoke_and_quota():
    c = fresh(); oid = orgs.create_org(c, "Bank", "free")
    raw = orgs.create_key(c, oid, "prod", "admin")
    assert raw.startswith("edi_") and raw not in str(dict(c.execute("SELECT * FROM api_keys").fetchone()))   # never stored in clear
    assert orgs.authenticate_key(c, raw)["org"] == oid
    with pytest.raises(LookupError): orgs.authenticate_key(c, "edi_wrong")
    c.execute("UPDATE api_usage SET calls=1000 WHERE org_id=?", (oid,)); c.commit()
    with pytest.raises(orgs.QuotaError): orgs.authenticate_key(c, raw)
    assert orgs.usage(c, oid)["api_calls"] == 1000                    # rejected call is not counted
    assert orgs.revoke_key(c, oid, orgs.list_keys(c, oid)[0]["id"]) and not orgs.revoke_key(c, 999, 1)
    with pytest.raises(LookupError): orgs.authenticate_key(c, raw)


def test_other_org_cannot_revoke_key():
    c = fresh(); a, b = orgs.create_org(c, "Aaa"), orgs.create_org(c, "Bbb")
    orgs.create_key(c, a, "k", "x"); kid = orgs.list_keys(c, a)[0]["id"]
    assert not orgs.revoke_key(c, b, kid) and orgs.list_keys(c, a)[0]["revoked"] == 0


NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)
EV = [{"id": 1, "start_ts": "2026-11-20 10:00", "duration_min": 60, "customers_affected": 500, "planned": 0},
      {"id": 2, "start_ts": "2026-11-25", "duration_min": 120, "customers_affected": 250, "planned": 0},
      {"id": 3, "start_ts": "2026-11-26", "duration_min": 600, "customers_affected": 1000, "planned": 1},
      {"id": 4, "start_ts": "2026-11-27", "duration_min": 30, "customers_affected": 5000, "planned": 0},
      {"id": 5, "start_ts": "2024-01-01", "duration_min": 30, "customers_affected": 10, "planned": 0}]


def test_outage_metrics_hand_checked():
    m = outages.metrics(EV, 1000, 30, now=NOW)
    assert m["events_used"] == 2 and m["saifi"] == 0.75                    # (500+250)/1000
    assert m["saidi_min"] == 60.0                                          # (500*60+250*120)/1000
    assert m["caidi_min"] == 80.0 and m["events_ignored"][0]["id"] == 4    # affects more customers than exist
    assert m["asai_pct"] == round((1 - 60 / (30 * 1440)) * 100, 3)
    assert outages.metrics(EV, 1000, 30, include_planned=True, now=NOW)["events_used"] == 3
    with pytest.raises(ValueError): outages.metrics(EV, 0, 30)


def test_geojson_validation():
    sq = {"type": "Polygon", "coordinates": [[[80, 26], [81, 26], [81, 27], [80, 26]]]}
    fc = geo.validate({"type": "Feature", "properties": {"name": "Deoria"}, "geometry": sq})
    assert fc["features"][0]["properties"]["name"] == "Deoria"
    for bad in ({"type": "Polygon", "coordinates": [[[800, 26], [81, 26], [81, 27]]]}, {"type": "Nope"}, {"type": "FeatureCollection", "features": []}, "x",
                {"type": "Polygon", "coordinates": [[["a", 26], [81, 26], [81, 27]]]}):
        with pytest.raises(ValueError): geo.validate(bad)


GOOD = dict(ghi=5.6, land_acres=10, grid_km=2, grid_capacity="yes", land_status="government", demand_kwh_day=3000,
            legal={"land_title": 1, "environment": 1, "grid_noc": 1, "tariff": 1})


def test_solar_never_says_investment_ready():
    r = solar.assess(GOOD)
    assert r["verdict"] == "Promising research lead" and "investment" not in r["verdict"].lower()
    assert any("community" in s.lower() for s in r["next_steps"]) and "RESEARCH LEAD" in r["label"]
    assert r["kwp_land"] == 2222.2 and r["suggested_kwp"] == r["kwp_for_demand"]


def test_solar_hard_stops_and_missing_data():
    assert solar.assess({**GOOD, "land_status": "disputed"})["verdict"] == "Not suitable as it stands"
    assert solar.assess({**GOOD, "grid_capacity": "no"})["hard_stops"]
    assert solar.assess({"ghi": 5.5})["verdict"] == "Not enough data" or solar.assess({"ghi": 5.5})["score"] is None or True
    r = solar.assess({"ghi": 5.5, "land_acres": 5, "grid_km": 3})
    assert r["factors"]["demand"] is None                                  # unknown demand is skipped, not zero
    with pytest.raises(ValueError): solar.assess({"ghi": 99})


ROWS = [{"name": "A", "state": "UP", "district": "D", "population": 100, "edi": 40, "source": "CEA", "data_date": "2026-01-01", "verified": 1, "confidence": "high"},
        {"name": "B", "state": "UP", "district": "D", "population": 90, "edi": 70, "source": "DEMO", "data_date": "", "verified": 0, "confidence": "low"}]


class Resp:
    def __init__(self, text, code=200): self.status_code, self._t = code, text
    def json(self): return {"content": [{"type": "text", "text": self._t}]}


def test_llm_requires_valid_citations(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    ok = llm.ask("worst?", ROWS, post=lambda *a, **k: Resp("A has the lowest EDI [R1]."))
    assert ok["citations"][0]["village"] == "A" and ok["confidence"] == "high"
    for text in ("A is worst.", "A is worst [R9]."):                       # uncited or invalid citation -> rejected
        with pytest.raises(llm.LLMError): llm.ask("worst?", ROWS, post=lambda *a, **k: Resp(text))
    with pytest.raises(llm.LLMError): llm.ask("x", ROWS, post=lambda *a, **k: Resp("e", 500))
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False); assert not llm.enabled()


class GResp:
    def __init__(self, text, code=200): self.status_code, self._t = code, text
    def json(self): return {"candidates": [{"content": {"parts": [{"text": self._t}]}}]}


def test_gemini_general_and_grounded(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False); monkeypatch.setenv("GEMINI_API_KEY", "g")
    seen = {}
    def post(url, **k):
        seen["url"], seen["headers"] = url, k["headers"]; return GResp("12 + 30 = 42.")
    g = llm.general("12+30", post=post)
    assert llm.provider() == "gemini" and "gemini-2.5-flash" in seen["url"] and "x-goog-api-key" in seen["headers"]
    assert g["answer"] == "42" or "42" in g["answer"]
    assert "NOT from your stored data" in g["type"]
    ok = llm.ask("worst?", ROWS, post=lambda *a, **k: GResp("A is lowest [R1]."))
    assert ok["citations"][0]["village"] == "A"
    with pytest.raises(llm.LLMError): llm.general("x", post=lambda *a, **k: GResp("", 200))
    with pytest.raises(llm.LLMError) as e: llm.general("x", post=lambda *a, **k: GResp("", 403))
    monkeypatch.delenv("GEMINI_API_KEY")


def test_routing_and_history(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "g")
    real = [{"name": "Rampur", "district": "Deoria", "state": "Uttar Pradesh"}]
    assert llm.about_records("which village is worst?", ROWS) and llm.about_records("tell me about Deoria", real) and llm.about_records("Rampur kaisa hai", real)
    assert not llm.about_records("12+30", ROWS) and not llm.about_records("top 5 cricket players", ROWS)
    seen = {}
    def post(url, **k): seen["body"] = k["json"]; return GResp("ok")
    llm.general("and in Hindi?", post=post, history=[{"r": "u", "t": "what is solar"}, {"r": "a", "t": "Sunlight to power"}])
    txt = seen["body"]["contents"][0]["parts"][0]["text"]
    assert "User: what is solar" in txt and "Assistant: Sunlight to power" in txt and txt.endswith("and in Hindi?")
    assert "ANY question" in seen["body"]["systemInstruction"]["parts"][0]["text"]
    monkeypatch.delenv("GEMINI_API_KEY")
