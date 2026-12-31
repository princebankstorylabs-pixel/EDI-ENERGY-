import time
import csv, io, os
from collections import Counter
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError
from . import ai_engine, backup, database as db, llm, outages, scoring, solar
from .auth import ROLES, check_pw, hash_pw, login_user, make_token, require_roles, require_user

# Roles: admin = everything | data_manager = edit villages / sources / import | analyst, researcher = read + analysis | viewer = read
require_admin = require_roles()                       # admin only
require_editor = require_roles("data_manager")        # admin + data_manager


@asynccontextmanager
async def lifespan(_):
    db.init_db()
    yield

app = FastAPI(title="EDI Energy API (energy score experimental)", version="4.0", lifespan=lifespan)

class Village(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    state: str = Field(min_length=1, max_length=60)
    district: str = ""
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    population: int = Field(0, ge=0)
    # None = not available. A missing indicator is NOT treated as zero (see scoring.py).
    access_pct: float | None = Field(None, ge=0, le=100)
    supply_hours: float | None = Field(None, ge=0, le=24)
    cost_pct_income: float | None = Field(None, ge=0, le=100)
    clean_cooking_pct: float | None = Field(None, ge=0, le=100)
    equity_pct: float | None = Field(None, ge=0, le=100)
    source: str = "unknown"
    data_date: str = ""
    verified: bool = False
    solar_kw: float = Field(0, ge=0)
    project_cost_lakh: float = Field(0, ge=0)
    expected_impact: float = Field(1, ge=0, le=10)

COLS = list(Village.model_fields)

class Login(BaseModel):
    username: str
    password: str

class Register(BaseModel):
    username: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=10, max_length=100)

class NewUser(Register):
    role: str = "viewer"

class RoleChange(BaseModel):
    role: str

class Sim(BaseModel):
    state: str = ""
    access_boost: float = Field(0, ge=0, le=100)
    hours_boost: float = Field(0, ge=0, le=24)
    cost_reduction: float = Field(0, ge=0, le=100)
    cost_per_household: float = Field(50000, ge=0)

class Ask(BaseModel):
    question: str = Field(min_length=1, max_length=1500)
    history: list[dict] = Field(default_factory=list, max_length=12)   # recent chat turns: {"r": "u"|"a", "t": text}

class Budget(BaseModel):
    budget_lakh: float = Field(gt=0)
    state: str = ""

class ChangePw(BaseModel):
    old_password: str
    new_password: str = Field(min_length=10, max_length=100)

class Source(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    organization: str = ""
    url: str = ""
    geo_level: str = "village"          # national / state / district / block / village
    update_frequency: str = ""          # e.g. annual, monthly
    permission: str = ""                # licence or usage permission
    verification: str = "unverified"
    notes: str = ""

def rows_all():
    c = db.conn()
    r = [dict(x) for x in c.execute("SELECT * FROM villages ORDER BY id")]
    c.close()
    return r

def evaluated(state=""):
    return [{**r, **scoring.evaluate(r)} for r in rows_all() if not state or r["state"] == state]

def log(user, action):
    c = db.conn()
    c.execute("INSERT INTO audit(ts,user,action) VALUES(?,?,?)", (datetime.now(timezone.utc).isoformat(), user["u"], action))
    c.commit(); c.close()

def insert(c, v: Village):
    d = v.model_dump(); d["verified"] = int(d["verified"])
    cur = c.execute(f"INSERT INTO villages({','.join(COLS)}) VALUES({','.join('?' * len(COLS))})", [d[k] for k in COLS])
    return cur.lastrowid, d

def snapshot(c, vid, row):
    """Score history: one row per village per day (skipped if unchanged or if there is not enough data to rate)."""
    ev = scoring.evaluate(row)
    if ev["edi"] is None:
        return False
    now = datetime.now(timezone.utc)
    last = c.execute("SELECT ts, edi FROM score_history WHERE village_id=? ORDER BY id DESC LIMIT 1", (vid,)).fetchone()
    if last and last["ts"][:10] == now.date().isoformat() and last["edi"] == ev["edi"]:
        return False
    c.execute("INSERT INTO score_history(village_id,ts,edi,confidence_score,status) VALUES(?,?,?,?,?)",
              (vid, now.isoformat(timespec="seconds"), ev["edi"], ev["confidence_score"], ev["status"]))
    return True

# ---------- auth & users ----------
@app.post("/api/auth/login")
def login(b: Login):
    c = db.conn()
    try:
        return {"token": login_user(b.username, b.password, c)}
    finally:
        c.close()

@app.post("/api/auth/register")
def register(b: Register):
    """Self sign-up creates a read-only 'viewer'. Off by default; set ALLOW_SIGNUP=1 on the server to switch it on."""
    if os.environ.get("ALLOW_SIGNUP", "0") != "1":
        raise HTTPException(403, "Sign-up is disabled")
    name = b.username.strip().lower()
    reserved = os.environ.get("ADMIN_EMAILS", "") + "," + os.environ.get("ADMIN_USER", "")
    if name in {x.strip().lower() for x in reserved.split(",") if x.strip()}:
        raise HTTPException(403, "This email is reserved. Ask the administrator.")
    c = db.conn()
    try:
        if c.execute("SELECT 1 FROM users WHERE lower(username)=?", (name,)).fetchone():
            raise HTTPException(409, "This email/username is already registered")
        c.execute("INSERT INTO users VALUES(?,?,?)", (name, hash_pw(b.password), "viewer"))
        c.commit()
    finally:
        c.close()
    return {"token": make_token(name, "viewer")}

@app.get("/api/auth/me")
def me(u=Depends(require_user)):
    return {"username": u["u"], "role": u["r"]}

@app.post("/api/auth/change-password")
def change_pw(b: ChangePw, u=Depends(require_user)):
    c = db.conn()
    row = c.execute("SELECT pw_hash FROM users WHERE username=?", (u["u"],)).fetchone()
    if not row or not check_pw(b.old_password, row["pw_hash"]):
        c.close(); raise HTTPException(400, "Old password is wrong")
    c.execute("UPDATE users SET pw_hash=? WHERE username=?", (hash_pw(b.new_password), u["u"]))
    c.commit(); c.close()
    return {"ok": True}

@app.get("/api/users")
def list_users(u=Depends(require_admin)):
    c = db.conn()
    out = [dict(x) for x in c.execute("SELECT username, role FROM users ORDER BY username")]
    c.close()
    return {"users": out, "roles": ROLES}

@app.post("/api/users")
def create_user(b: NewUser, u=Depends(require_admin)):
    if b.role not in ROLES:
        raise HTTPException(422, "Unknown role")
    name = b.username.strip().lower()
    c = db.conn()
    try:
        if c.execute("SELECT 1 FROM users WHERE lower(username)=?", (name,)).fetchone():
            raise HTTPException(409, "This user already exists")
        c.execute("INSERT INTO users VALUES(?,?,?)", (name, hash_pw(b.password), b.role))
        c.commit()
    finally:
        c.close()
    log(u, f"create user {name} as {b.role}")
    return {"ok": True}

@app.put("/api/users/{username}/role")
def set_role(username: str, b: RoleChange, u=Depends(require_admin)):
    if b.role not in ROLES:
        raise HTTPException(422, "Unknown role")
    if username == u["u"]:
        raise HTTPException(400, "You cannot change your own role")
    c = db.conn()
    cur = c.execute("UPDATE users SET role=? WHERE username=?", (b.role, username))
    c.commit(); c.close()
    if not cur.rowcount:
        raise HTTPException(404, "User not found")
    log(u, f"role {username} -> {b.role}")
    return {"ok": True}

@app.get("/api/audit")
def audit_log(limit: int = Query(200, ge=1, le=1000), u=Depends(require_admin)):
    c = db.conn()
    out = [dict(x) for x in c.execute("SELECT id, ts, user, action FROM audit ORDER BY id DESC LIMIT ?", (limit,))]
    c.close()
    return out

# ---------- villages ----------
@app.get("/api/villages")
def list_villages(u=Depends(require_user)):
    return evaluated()

@app.post("/api/villages")
def add_village(v: Village, u=Depends(require_editor)):
    c = db.conn(); vid, d = insert(c, v); snapshot(c, vid, d); c.commit(); c.close()
    log(u, f"add {v.name}")
    return {"ok": True, "id": vid}

@app.put("/api/villages/{vid}")
def edit_village(vid: int, v: Village, u=Depends(require_editor)):
    d = v.model_dump(); d["verified"] = int(d["verified"])
    c = db.conn()
    cur = c.execute(f"UPDATE villages SET {','.join(k + '=?' for k in COLS)} WHERE id=?", [d[k] for k in COLS] + [vid])
    if cur.rowcount:
        snapshot(c, vid, d)
    c.commit(); c.close()
    if not cur.rowcount:
        raise HTTPException(404, "Not found")
    log(u, f"edit {vid}")
    return {"ok": True}

@app.delete("/api/villages/{vid}")
def del_village(vid: int, u=Depends(require_editor)):
    c = db.conn()
    c.execute("DELETE FROM villages WHERE id=?", (vid,)); c.execute("DELETE FROM score_history WHERE village_id=?", (vid,)); c.execute("DELETE FROM outages WHERE village_id=?", (vid,))
    c.commit(); c.close()
    log(u, f"delete {vid}")
    return {"ok": True}

@app.post("/api/villages/import")
async def import_csv(file: UploadFile = File(...), u=Depends(require_editor)):
    try:
        text = (await file.read()).decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(400, "File is not UTF-8. In Excel use Save As > CSV UTF-8, then upload again.")
    ok, errors = 0, []
    c = db.conn()
    for i, row in enumerate(csv.DictReader(io.StringIO(text)), start=2):
        try:
            vid, d = insert(c, Village(**{k: x for k, x in row.items() if k in COLS and x not in ("", None)}))
            snapshot(c, vid, d)
            ok += 1
        except ValidationError as e:
            errors.append(f"row {i}: {e.errors()[0]['loc']} {e.errors()[0]['msg']}")
    c.commit(); c.close()
    log(u, f"import {ok} rows")
    return {"imported": ok, "errors": errors[:20]}

@app.get("/api/villages/export")
def export_csv(u=Depends(require_user)):
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=["id"] + COLS, extrasaction="ignore")
    w.writeheader(); w.writerows(rows_all())
    return Response(out.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=edi_villages.csv"})

@app.get("/api/villages/{vid}/history")
def village_history(vid: int, u=Depends(require_user)):
    c = db.conn()
    out = [dict(x) for x in c.execute("SELECT ts, edi, confidence_score, status FROM score_history WHERE village_id=? ORDER BY id", (vid,))]
    c.close()
    return out

@app.post("/api/snapshots")
def snapshot_all(u=Depends(require_editor)):
    """Save today's score of every rated village (use it e.g. monthly to build score history)."""
    c = db.conn()
    n = sum(1 for r in c.execute("SELECT * FROM villages").fetchall() if snapshot(c, r["id"], dict(r)))
    c.commit(); c.close()
    log(u, f"snapshot {n} scores")
    return {"saved": n}

@app.get("/api/villages/{vid}/brief")
def village_brief(vid: int, u=Depends(require_user)):
    r = next((x for x in rows_all() if x["id"] == vid), None)
    if not r:
        raise HTTPException(404, "Not found")
    return ai_engine.brief(r)

# ---------- intelligence ----------
@app.get("/api/alerts")
def alerts(state: str = "", kind: str = "", u=Depends(require_user)):
    """Problem detection: every alert has severity, location, evidence, confidence and a recommended action."""
    out = []
    for r in evaluated(state):
        for p in scoring.problems(r):
            if kind and p["kind"] != kind:
                continue
            out.append({**p, "village_id": r["id"], "village": r["name"], "state": r["state"], "district": r["district"],
                        "population": r["population"], "confidence": r["confidence"], "confidence_score": r["confidence_score"],
                        "data_date": r["data_date"] or "not recorded"})
    out.sort(key=lambda a: (scoring.SEV_ORDER[a["severity"]], -a["population"]))
    cnt = Counter(a["severity"] for a in out)
    return {"summary": {s: cnt.get(s, 0) for s in scoring.SEV_ORDER}, "total": len(out), "alerts": out,
            "note": "Rule-based thresholds, not validated. 'data' alerts are data-quality gaps, not energy conditions."}

@app.get("/api/recommendations")
def recommendations(state: str = "", limit: int = Query(40, ge=1, le=200), u=Depends(require_user)):
    recs = sorted((x for r in rows_all() if not state or r["state"] == state for x in ai_engine.recommendations(r)),
                  key=lambda x: -x["rank_score"])
    return {"recommendations": recs[:limit], "total": len(recs),
            "note": "Ranked by EDI gain x log10(population). What-if only: a cost is shown only if recorded; verify before investing."}

@app.get("/api/compare")
def compare(ids: str = Query(..., description="comma separated village ids, max 6"), u=Depends(require_user)):
    try:
        want = [int(x) for x in ids.split(",") if x.strip()][:6]
    except ValueError:
        raise HTTPException(422, "ids must be numbers")
    by = {r["id"]: r for r in evaluated()}
    rows = [by[i] for i in want if i in by]
    if len(rows) < 2:
        raise HTTPException(422, "Choose at least 2 existing villages")
    leaders = {}
    for k in scoring.FIELDS:
        have = [r for r in rows if r["dims"][k] is not None]
        if len(have) >= 2:
            leaders[scoring.LABELS[k]] = max(have, key=lambda r: r["dims"][k])["name"]
    return {"villages": rows, "leaders": leaders, "label": "experimental score; compare only records with similar data dates"}

def group_report(rows, keyf):
    by = {}
    for r in rows:
        by.setdefault(keyf(r), []).append(r)
    return by

@app.get("/api/reports/states")
def state_report(u=Depends(require_user)):
    out = []
    for s, v in sorted(group_report(rows_all(), lambda r: r["state"]).items()):
        out.append({"state": s, "villages": len(v), "population": sum(x["population"] for x in v), "edi": scoring.wavg(v),
                    "rated": sum(1 for x in v if scoring.edi(x) is not None), "verified": sum(1 for x in v if x["verified"]),
                    "note": "experimental score"})
    return out

@app.get("/api/reports/districts")
def district_report(state: str = "", u=Depends(require_user)):
    rows = [r for r in rows_all() if not state or r["state"] == state]
    out = []
    for (s, d), v in sorted(group_report(rows, lambda r: (r["state"], r["district"] or "(no district)")).items()):
        out.append({"state": s, "district": d, "villages": len(v), "population": sum(x["population"] for x in v), "edi": scoring.wavg(v),
                    "rated": sum(1 for x in v if scoring.edi(x) is not None), "verified": sum(1 for x in v if x["verified"]),
                    "critical": sum(1 for x in v if scoring.level(x) == "critical"),
                    "avg_confidence": round(sum(scoring.confidence_score(x) for x in v) / len(v))})
    return out

@app.get("/api/data-quality")
def data_quality(u=Depends(require_user)):
    data = evaluated()
    n = len(data)
    rated = [r for r in data if r["edi"] is not None]
    dates = [r["data_date"] for r in data if r["data_date"]]
    return {"records": n, "rated": len(rated), "coverage_pct": round(100 * len(rated) / n) if n else 0,
            "verified": sum(1 for r in data if r["verified"]), "with_source": sum(1 for r in data if scoring.has_source(r)),
            "avg_confidence": round(sum(r["confidence_score"] for r in data) / n) if n else None,
            "freshness": dict(Counter(r["freshness"] for r in data)),
            "missing_by_indicator": {scoring.LABELS[k]: sum(1 for r in data if r["dims"][k] is None) for k in scoring.FIELDS},
            "latest_data_date": max(dates) if dates else "not recorded",
            "records_detail": sorted(({"id": r["id"], "name": r["name"], "state": r["state"], "district": r["district"],
                                       "status": r["status"], "confidence": r["confidence"], "confidence_score": r["confidence_score"],
                                       "freshness": r["freshness"], "missing": r["missing"], "source": r["source"],
                                       "data_date": r["data_date"] or "not recorded"} for r in data), key=lambda r: r["confidence_score"])}

# ---------- source registry ----------
@app.get("/api/sources")
def list_sources(u=Depends(require_user)):
    c = db.conn()
    out = [dict(x) for x in c.execute("SELECT * FROM sources ORDER BY name")]
    cnt = Counter(r["source"] for r in rows_all())
    c.close()
    return [{**s, "villages": cnt.get(s["name"], 0)} for s in out]

@app.post("/api/sources")
def add_source(s: Source, u=Depends(require_editor)):
    c = db.conn()
    c.execute("INSERT INTO sources(name,organization,url,geo_level,update_frequency,permission,verification,notes) VALUES(?,?,?,?,?,?,?,?)",
              (s.name, s.organization, s.url, s.geo_level, s.update_frequency, s.permission, s.verification, s.notes))
    c.commit(); c.close()
    log(u, f"add source {s.name}")
    return {"ok": True}

@app.put("/api/sources/{sid}")
def edit_source(sid: int, s: Source, u=Depends(require_editor)):
    c = db.conn()
    cur = c.execute("UPDATE sources SET name=?,organization=?,url=?,geo_level=?,update_frequency=?,permission=?,verification=?,notes=? WHERE id=?",
                    (s.name, s.organization, s.url, s.geo_level, s.update_frequency, s.permission, s.verification, s.notes, sid))
    c.commit(); c.close()
    if not cur.rowcount:
        raise HTTPException(404, "Not found")
    log(u, f"edit source {sid}")
    return {"ok": True}

@app.delete("/api/sources/{sid}")
def del_source(sid: int, u=Depends(require_editor)):
    c = db.conn(); c.execute("DELETE FROM sources WHERE id=?", (sid,)); c.commit(); c.close()
    log(u, f"delete source {sid}")
    return {"ok": True}

# ---------- planning ----------
@app.post("/api/simulate")
def simulate(s: Sim, u=Depends(require_user)):
    scope = [r for r in rows_all() if not s.state or r["state"] == s.state]
    if not scope:
        raise HTTPException(404, "No records in scope")
    def up(x, d, hi): return None if x is None else min(hi, x + d)
    after, hh = [], 0.0
    for r in scope:
        n = dict(r)
        n["access_pct"] = up(r["access_pct"], s.access_boost, 100)
        n["supply_hours"] = up(r["supply_hours"], s.hours_boost, 24)
        n["cost_pct_income"] = None if r["cost_pct_income"] is None else max(0, r["cost_pct_income"] - s.cost_reduction)
        if r["access_pct"] is not None:
            hh += r["population"] / 5 * (n["access_pct"] - r["access_pct"]) / 100
        after.append(n)
    return {"before_edi": scoring.wavg(scope), "after_edi": scoring.wavg(after), "records": len(scope),
            "new_households_connected": round(hh), "estimated_cost": round(hh * s.cost_per_household),
            "label": "ESTIMATE",
            "assumptions": "5 persons/household; cost per household is your input; records with a missing indicator are not boosted "
                           "and records with too little data are left out of the EDI; uncertainty is not modelled; EDI is experimental."}

@app.post("/api/planning/allocate")
def allocate(b: Budget, u=Depends(require_user)):
    """Greedy: best priority score per lakh first, until the budget is used. A planning aid, not an optimiser."""
    scope = evaluated(b.state)
    costed = sorted((r for r in scope if r["invest_score"] is not None), key=lambda r: -r["invest_score"])
    left, picked = b.budget_lakh, []
    for r in costed:
        if r["project_cost_lakh"] <= left:
            picked.append(r); left -= r["project_cost_lakh"]
    pop = sum(r["population"] for r in picked)
    return {"selected": [{"id": r["id"], "name": r["name"], "state": r["state"], "edi": r["edi"], "population": r["population"],
                          "cost_lakh": r["project_cost_lakh"], "solar_kw": r["solar_kw"], "score": r["invest_score"],
                          "confidence": r["confidence"]} for r in picked],
            "spent_lakh": round(b.budget_lakh - left, 2), "left_lakh": round(left, 2), "population_covered": pop,
            "skipped_no_cost": [r["name"] for r in scope if r["invest_score"] is None],
            "label": "ESTIMATE", "assumptions": "Costs and expected impact are the values stored on each record (not validated). "
                                                "Records without a recorded cost or without enough data for an EDI are not ranked."}

@app.post("/api/ai")
def ask(a: Ask, u=Depends(require_user)):
    """With an AI key (GEMINI_API_KEY / ANTHROPIC_API_KEY): questions about the stored records get a cited, grounded answer; EVERY other question gets a
    clearly labelled general AI answer. Without a key the exact rule-based engine answers record questions only."""
    rows = rows_all()
    q = a.question[:500] if len(a.question) > 500 and not llm.enabled() else a.question
    if not llm.enabled():
        rule = ai_engine.answer(q[:500], rows)
        if rule["answer"].startswith("I answer energy questions only"):
            rule = {**rule, "answer": "AI is not switched on for this server, so I can only answer questions about the stored energy village records. "
                    "The admin must set GEMINI_API_KEY in the server settings to let me answer any question."}
        return rule
    hist = [{"r": h.get("r"), "t": str(h.get("t", ""))} for h in a.history if isinstance(h, dict)]
    try:
        if llm.about_records(q, rows):
            try:
                return llm.ask(q, evaluated(), history=hist)
            except llm.LLMError as e:
                rule = ai_engine.answer(q[:500], rows)
                if not rule["answer"].startswith("I answer energy questions only"):
                    return {**rule, "limitations": f"{rule['limitations']} (AI service not used: {e})"}
                return llm.general(q, history=hist)
        return llm.general(q, history=hist)
    except llm.LLMError as e:
        raise HTTPException(502, f"AI service problem: {e}")

@app.get("/api/ai/status")
def ai_status(u=Depends(require_user)):
    """Is an AI API key configured on the server? (never returns the key itself)"""
    return {"enabled": llm.enabled(), "provider": llm.provider()}

# ---------- village / town / street NAMES for the map (OpenStreetMap via Overpass, cached) ----------
_PLACE_KINDS = {"city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter", "locality"}
_OVERPASS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter")
_places_cache: dict = {}

@app.get("/api/places")
def places(s: float, w: float, n: float, e: float, types: str = Query("", max_length=160), u=Depends(require_user)):
    """Named places inside a map box. The browser asks us (not OpenStreetMap directly) so results are cached and the map keeps working when one Overpass server is busy."""
    import httpx
    kinds = sorted({k for k in types.split(",") if k in _PLACE_KINDS or k == "street"})
    if not kinds:
        return {"elements": []}
    if not (-90 <= s < n <= 90 and -180 <= w < e <= 180):
        raise HTTPException(422, "Bad map box")
    limit = 40.0 if set(kinds) <= {"city", "town"} else 3.0
    if n - s > limit or e - w > limit:
        raise HTTPException(422, "Zoom in to see these names")
    key = (round(s, 2), round(w, 2), round(n, 2), round(e, 2), tuple(kinds))
    hit = _places_cache.get(key)
    if hit and time.time() - hit[0] < 6 * 3600:
        return {"elements": hit[1]}
    box = f"{s:.4f},{w:.4f},{n:.4f},{e:.4f}"
    pk = [k for k in kinds if k != "street"]
    parts = ([f'node["place"~"^({"|".join(pk)})$"]["name"]({box});'] if pk else []) + (['way["highway"]["name"](' + box + ');'] if "street" in kinds else [])
    q = f'[out:json][timeout:25];({"".join(parts)});out center 900;'
    last = None
    for ep in _OVERPASS:
        try:
            r = httpx.post(ep, data={"data": q}, headers={"User-Agent": "EDI-Energy/1.0 (energy dignity intelligence map)"}, timeout=35)
            r.raise_for_status()
            out = []
            for el in r.json().get("elements", []):
                t = el.get("tags") or {}
                c = el if el.get("lat") is not None else (el.get("center") or {})
                if c.get("lat") is None:
                    continue
                keep = {k: t[k] for k in ("name", "name:hi", "name:en", "int_name", "place", "highway", "population") if k in t}
                out.append({"id": f'{el["type"][0]}{el["id"]}', "lat": c["lat"], "lon": c["lon"], "tags": keep})
            if len(_places_cache) > 400:
                _places_cache.clear()
            _places_cache[key] = (time.time(), out)
            return {"elements": out}
        except Exception as ex:   # try the next server
            last = ex
    raise HTTPException(502, f"Place-name service is busy ({last.__class__.__name__}). Try again in a minute.")

@app.post("/api/ai/attach")
async def ai_attach(file: UploadFile = File(...), question: str = Query("", max_length=500), u=Depends(require_user)):
    data = await file.read(ai_engine.MAX_BYTES + 1)
    if len(data) > ai_engine.MAX_BYTES:
        raise HTTPException(413, "File is larger than 5 MB")
    name = (file.filename or "file").replace("\\", "/").split("/")[-1][:120]
    try:
        out = ai_engine.analyze_file(name, data, question)
    except ValueError as e:
        raise HTTPException(400, str(e))
    log(u, f"ai attach {name[:60]}")
    return out

# ---------- Excel report ----------
@app.get("/api/reports/export.xlsx")
def export_xlsx(u=Depends(require_user)):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    wb = Workbook()
    def sheet(title, head, rows, first=False):
        ws = wb.active if first else wb.create_sheet()
        ws.title = title
        ws.append(head)
        for c in ws[1]:
            c.font = Font(bold=True)
        for r in rows:
            ws.append(r)
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = min(40, max(10, max(len(str(c.value or "")) for c in col) + 2))
    data = evaluated()
    sheet("Villages", ["Name", "State", "District", "Population", "Access %", "Supply h/day", "Cost % income", "Clean cooking %", "Equity",
                       "EDI (experimental)", "Level", "Status", "Confidence", "Confidence score", "Freshness", "Source", "Data date", "Verified"],
          [[r["name"], r["state"], r["district"], r["population"], r["access_pct"], r["supply_hours"], r["cost_pct_income"],
            r["clean_cooking_pct"], r["equity_pct"], r["edi"], r["level"], r["status"], r["confidence"], r["confidence_score"],
            r["freshness"], r["source"], r["data_date"], "yes" if r["verified"] else "no"] for r in data], first=True)
    sheet("States", ["State", "Villages", "Population", "EDI (weighted)", "Rated", "Verified"],
          [[x["state"], x["villages"], x["population"], x["edi"], x["rated"], x["verified"]] for x in state_report(u)])
    sheet("Districts", ["State", "District", "Villages", "Population", "EDI (weighted)", "Rated", "Verified", "Critical", "Avg confidence"],
          [[x["state"], x["district"], x["villages"], x["population"], x["edi"], x["rated"], x["verified"], x["critical"], x["avg_confidence"]]
           for x in district_report("", u)])
    sheet("Alerts", ["Severity", "Type", "Village", "State", "Problem", "Evidence", "Recommended action", "Confidence", "Data date"],
          [[a["severity"], a["kind"], a["village"], a["state"], a["title"], a["evidence"], a["action"], a["confidence"], a["data_date"]]
           for a in alerts("", "", u)["alerts"]])
    c = db.conn(); srcs = [dict(x) for x in c.execute("SELECT * FROM sources ORDER BY name")]; c.close()
    sheet("Sources", ["Name", "Organization", "URL", "Geo level", "Update frequency", "Permission", "Verification", "Notes"],
          [[s["name"], s["organization"], s["url"], s["geo_level"], s["update_frequency"], s["permission"], s["verification"], s["notes"]] for s in srcs])
    sheet("Methodology", ["Note"], [
        ["EDI = 0.20A + 0.25R + 0.20F + 0.25H + 0.10E (A access, R reliability, F affordability, H human impact = clean cooking, E equity)."],
        ["EXPERIMENTAL: weights and mappings are not validated. Do not publish as an official rating."],
        ["Missing indicators are skipped (weights re-normalised); fewer than 3 of 5 dimensions = no EDI."],
        ["Confidence score 0-100 = verified 35 + real source 20 + freshness 25 + completeness 20."],
        [f"Generated {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC by EDI ENERGY v4."]])
    buf = io.BytesIO(); wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": "attachment; filename=edi_report.xlsx"})

# ---------- backup ----------
@app.post("/api/backup")
def make_backup(u=Depends(require_admin)):
    log(u, "backup")
    return {"file": backup.create()}

@app.get("/api/backups")
def backups(u=Depends(require_admin)):
    return backup.listing()

@app.post("/api/restore/{name}")
def restore(name: str, u=Depends(require_admin)):
    try:
        backup.restore(name)
    except FileNotFoundError:
        raise HTTPException(404, "Backup not found")
    log(u, f"restore {name}")
    return {"ok": True}

# ---------- demo data ----------
@app.post("/api/demo")
def load_demo(u=Depends(require_editor)):
    c = db.conn(); n = db.seed_demo(c)
    for r in c.execute("SELECT * FROM villages").fetchall():
        snapshot(c, r["id"], dict(r))
    c.commit(); c.close()
    log(u, f"load {n} demo villages")
    return {"added": n}

# ---------- outage records (SAIFI / SAIDI / CAIDI / ASAI) ----------
class Outage(BaseModel):
    village_id: int
    start_ts: str
    duration_min: float = Field(gt=0, le=525600)
    customers_affected: int = Field(gt=0)
    cause: str = Field("", max_length=200)
    planned: bool = False

@app.post("/api/outages")
def add_outage(o: Outage, u=Depends(require_editor)):
    t = outages.parse_ts(o.start_ts)
    if t is None or t > datetime.now(timezone.utc):
        raise HTTPException(422, "Start date must be valid and not in the future")
    c = db.conn()
    if not c.execute("SELECT 1 FROM villages WHERE id=?", (o.village_id,)).fetchone():
        c.close(); raise HTTPException(404, "Village not found")
    c.execute("INSERT INTO outages(village_id,start_ts,duration_min,customers_affected,cause,planned,created_by) VALUES(?,?,?,?,?,?,?)",
              (o.village_id, t.isoformat(), o.duration_min, o.customers_affected, o.cause, int(o.planned), u["u"]))
    c.commit(); c.close()
    log(u, f"add outage for village {o.village_id}")
    return {"ok": True}

@app.get("/api/outages")
def list_outages(village_id: int, customers: int = Query(..., gt=0), days: int = Query(365, ge=1, le=3650), u=Depends(require_user)):
    c = db.conn()
    ev = [dict(x) for x in c.execute("SELECT * FROM outages WHERE village_id=? ORDER BY start_ts DESC", (village_id,))]
    c.close()
    return {"events": ev, "metrics": outages.metrics(ev, customers, days)}

@app.delete("/api/outages/{oid}")
def del_outage(oid: int, u=Depends(require_editor)):
    c = db.conn(); c.execute("DELETE FROM outages WHERE id=?", (oid,)); c.commit(); c.close()
    log(u, f"delete outage {oid}")
    return {"ok": True}

# ---------- solar site screening ----------
@app.post("/api/solar/assess")
def solar_assess(d: dict, u=Depends(require_user)):
    try:
        return solar.assess(d)
    except ValueError as e:
        raise HTTPException(422, str(e))

@app.get("/api/health")
def health():
    return {"status": "ok"}

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="ui")
