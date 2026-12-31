import re, shutil
from datetime import datetime
from pathlib import Path
from . import database as db

DIR = db.ROOT / "backups"

def create():
    DIR.mkdir(exist_ok=True)
    name = f"edi-{datetime.now():%Y%m%d-%H%M%S}.db"
    shutil.copy2(db.DB_PATH, DIR / name)
    return name

def listing():
    return sorted(p.name for p in DIR.glob("edi-*.db")) if DIR.exists() else []

def restore(name):
    if not re.fullmatch(r"edi-\d{8}-\d{6}\.db", name) or not (DIR / name).exists():
        raise FileNotFoundError(name)
    create()  # safety copy of current state
    shutil.copy2(DIR / name, db.DB_PATH)
