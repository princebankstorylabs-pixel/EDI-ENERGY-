import base64, hashlib, hmac, json, os, secrets, time
from collections import defaultdict
from fastapi import Depends, Header, HTTPException

SECRET = os.environ.get("SECRET_KEY") or secrets.token_hex(32)  # random per start if unset
_fails = defaultdict(list)

# admin = everything | data_manager = edit villages, sources, import | analyst / researcher = read, compare, reports, simulate | viewer = read
ROLES = ("admin", "data_manager", "analyst", "researcher", "viewer")

def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + "$" + hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 200_000).hex()

def check_pw(pw, stored):
    salt, h = stored.split("$")
    return hmac.compare_digest(hash_pw(pw, salt).split("$")[1], h)

def _sign(body):
    return hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()

def make_token(user, role, ttl=8 * 3600):
    body = base64.urlsafe_b64encode(json.dumps({"u": user, "r": role, "e": int(time.time()) + ttl}).encode()).decode()
    return body + "." + _sign(body)

def login_user(username, password, conn):
    username = username.strip().lower()
    now = time.time()
    _fails[username] = [t for t in _fails[username] if now - t < 300]
    if len(_fails[username]) >= 5:
        raise HTTPException(429, "Too many attempts. Wait 5 minutes.")
    row = conn.execute("SELECT * FROM users WHERE lower(username)=?", (username,)).fetchone()
    if not row or not check_pw(password, row["pw_hash"]):
        _fails[username].append(now)
        raise HTTPException(401, "Invalid credentials")
    return make_token(row["username"], row["role"])

def require_user(authorization: str = Header("")):
    try:
        body, sig = authorization.removeprefix("Bearer ").split(".")
        if not hmac.compare_digest(sig, _sign(body)):
            raise ValueError
        data = json.loads(base64.urlsafe_b64decode(body))
        if data["e"] < time.time():
            raise ValueError
        # the role is read from the database on every request, so a role change or a deleted user takes effect at once
        from . import database as db
        c = db.conn()
        try:
            row = c.execute("SELECT role FROM users WHERE username=?", (data["u"],)).fetchone()
        finally:
            c.close()
        if not row:
            raise ValueError
        data["r"] = row["role"]
        # the owner can list their own e-mail(s) in ADMIN_EMAILS (server setting, comma separated): those accounts are always admin
        admins = {x.strip().lower() for x in os.environ.get("ADMIN_EMAILS", "").split(",") if x.strip()}
        if admins and data["u"].lower() in admins and data["r"] != "admin":
            c2 = db.conn()
            try:
                c2.execute("UPDATE users SET role='admin' WHERE username=?", (data["u"],)); c2.commit()
            finally:
                c2.close()
            data["r"] = "admin"
        return data
    except Exception:
        raise HTTPException(401, "Not authenticated")


def require_roles(*roles):
    """Dependency factory: admin always passes; otherwise the user's role must be listed."""
    def dep(u=Depends(require_user)):
        if u.get("r") != "admin" and u.get("r") not in roles:
            raise HTTPException(403, "Your role is not allowed to do this")
        return u
    return dep
