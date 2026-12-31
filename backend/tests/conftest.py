import os
os.environ.setdefault("ALLOW_SIGNUP", "1")  # sign-up is off by default in the app
import os, tempfile

# One shared test database and admin account for every test file (set before the app is imported).
os.environ["EDI_DB"] = os.path.join(tempfile.mkdtemp(), "t.db")
os.environ["ADMIN_USER"] = "tester"
os.environ["ADMIN_PASSWORD"] = "correct-horse-battery"
os.environ["SEED_DEMO"] = "1"
