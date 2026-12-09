"""Organisations, plans, API keys and API usage. Pure sqlite (connection passed in) so it is testable without the web layer.

BILLING NOTE: this records each organisation's plan and API usage and enforces the monthly API quota. It does NOT collect money:
connect a payment provider (Razorpay / Stripe) before charging anyone. Prices are the *proposed* test prices from the EDI blueprint."""
import hashlib
import secrets
from datetime import datetime, timezone

PLANS = {
    "free": {"label": "Free Explorer", "price_inr": 0, "api_calls": 1000, "users": 3},
    "professional": {"label": "Professional", "price_inr": 2999, "api_calls": 50000, "users": 15},
    "business": {"label": "Business", "price_inr": 14999, "api_calls": 250000, "users": 100},
    "enterprise": {"label": "Enterprise (custom)", "price_inr": None, "api_calls": None, "users": None},
}


class QuotaError(Exception):
    pass


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def ym(now=None):
    return (now or datetime.now(timezone.utc)).strftime("%Y-%m")


def create_org(c, name, plan="free"):
    name = (name or "").strip()
    if not 2 <= len(name) <= 80:
        raise ValueError("Organisation name must be 2-80 characters")
    if plan not in PLANS:
        raise ValueError("Unknown plan")
    if c.execute("SELECT 1 FROM orgs WHERE lower(name)=lower(?)", (name,)).fetchone():
        raise ValueError("An organisation with this name already exists")
    cur = c.execute("INSERT INTO orgs(name, plan, created) VALUES(?,?,?)", (name, plan, now_iso()))
    c.commit()
    return cur.lastrowid


def get_org(c, org_id):
    r = c.execute("SELECT * FROM orgs WHERE id=?", (org_id,)).fetchone()
    return dict(r) if r else None


def set_plan(c, org_id, plan):
    if plan not in PLANS:
        raise ValueError("Unknown plan")
    if c.execute("UPDATE orgs SET plan=? WHERE id=?", (plan, org_id)).rowcount == 0:
        raise ValueError("Organisation not found")
    c.commit()


def usage(c, org_id, now=None):
    org = get_org(c, org_id)
    plan = PLANS[org["plan"]] if org and org["plan"] in PLANS else PLANS["free"]
    row = c.execute("SELECT calls FROM api_usage WHERE org_id=? AND ym=?", (org_id, ym(now))).fetchone()
    users = c.execute("SELECT COUNT(*) FROM users WHERE org_id=?", (org_id,)).fetchone()[0]
    return {"org": org, "plan": org["plan"] if org else "free", "plan_info": plan, "month": ym(now), "api_calls": row[0] if row else 0,
            "api_limit": plan["api_calls"], "users": users, "user_limit": plan["users"],
            "note": "Plan and usage tracking only: no payment is collected by this app. Prices are proposed test prices."}


def can_add_user(c, org_id):
    u = usage(c, org_id)
    return u["user_limit"] is None or u["users"] < u["user_limit"]


# ---------------- API keys ----------------
def _hash(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def create_key(c, org_id, name, created_by):
    name = (name or "").strip()
    if not 1 <= len(name) <= 60:
        raise ValueError("Key name must be 1-60 characters")
    if c.execute("SELECT COUNT(*) FROM api_keys WHERE org_id=? AND revoked=0", (org_id,)).fetchone()[0] >= 20:
        raise ValueError("At most 20 active keys per organisation")
    raw = "edi_" + secrets.token_urlsafe(32)
    c.execute("INSERT INTO api_keys(org_id,name,prefix,key_hash,created_by,created) VALUES(?,?,?,?,?,?)",
              (org_id, name, raw[:10], _hash(raw), created_by, now_iso()))
    c.commit()
    return raw   # shown ONCE; only the hash is stored


def list_keys(c, org_id):
    return [dict(r) for r in c.execute("SELECT id,name,prefix,created_by,created,last_used,revoked FROM api_keys WHERE org_id=? ORDER BY id DESC", (org_id,))]


def revoke_key(c, org_id, key_id):
    n = c.execute("UPDATE api_keys SET revoked=1 WHERE id=? AND org_id=?", (key_id, org_id)).rowcount
    c.commit()
    return bool(n)


def authenticate_key(c, raw, now=None):
    """-> {'org': id, 'key': id, 'name': str}. Counts the call against the organisation's monthly quota. Raises LookupError / QuotaError."""
    if not raw or not raw.startswith("edi_") or len(raw) > 100:
        raise LookupError("Invalid API key")
    k = c.execute("SELECT * FROM api_keys WHERE key_hash=? AND revoked=0", (_hash(raw),)).fetchone()
    if not k:
        raise LookupError("Invalid API key")
    u = usage(c, k["org_id"], now)
    if u["api_limit"] is not None and u["api_calls"] >= u["api_limit"]:
        raise QuotaError(f"Monthly API limit reached for the {u['plan_info']['label']} plan ({u['api_limit']} calls)")
    c.execute("INSERT INTO api_usage(org_id,ym,calls) VALUES(?,?,1) ON CONFLICT(org_id,ym) DO UPDATE SET calls=calls+1", (k["org_id"], ym(now)))
    c.execute("UPDATE api_keys SET last_used=? WHERE id=?", (now_iso(), k["id"]))
    c.commit()
    return {"org": k["org_id"], "key": k["id"], "name": k["name"]}
