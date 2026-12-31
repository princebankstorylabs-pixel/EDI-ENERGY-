from fastapi.testclient import TestClient
from backend.app import database as db
from backend.app.main import app


def test_signup_admin_login_csv(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "s.db"))
    monkeypatch.setenv("ADMIN_USER", "Owner@x.com")
    monkeypatch.setenv("ADMIN_PASSWORD", "a" * 12)
    monkeypatch.setenv("ADMIN_EMAILS", "second@x.com")
    with TestClient(app) as c:
        new = lambda n: c.post("/api/auth/register", json={"username": n, "password": "b" * 12}).status_code
        monkeypatch.setenv("ALLOW_SIGNUP", "0")
        assert new("any@x.com") == 403
        monkeypatch.setenv("ALLOW_SIGNUP", "1")
        assert new("Second@x.com") == 403
        r = c.post("/api/auth/login", json={"username": "OWNER@x.com", "password": "a" * 12})
        assert r.status_code == 200
        h = {"Authorization": "Bearer " + r.json()["token"]}
        bad = c.post("/api/villages/import", headers=h, files={"file": ("a.csv", b"name,state\n\xff,x")})
        assert bad.status_code == 400
