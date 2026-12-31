import csv, os, sqlite3
from pathlib import Path
from .auth import hash_pw

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = os.environ.get("EDI_DB", str(ROOT / "edi.db"))

# name, state, lat, lon, population, access, hours, cost%, clean cooking, equity, solar_kw, cost_lakh
DEMO = [
    ("Demo Village A", "Demo State 1", 26.8, 80.9, 1200, 62, 9, 11, 25, 40, 80, 25),
    ("Demo Village B", "Demo State 1", 26.5, 81.2, 800, 85, 16, 7, 55, 60, 40, 12),
    ("Demo Village C", "Demo State 2", 23.1, 85.3, 450, 40, 5, 14, 12, 30, 60, 18),
    ("Demo Village D", "Demo State 2", 22.9, 85.0, 2000, 95, 22, 4, 80, 75, 120, 40),
]

def conn():
    c = sqlite3.connect(DB_PATH, timeout=15)
    c.row_factory = sqlite3.Row
    return c

def seed_demo(c):
    """Fictional sample villages, only into an empty table. Returns how many were added."""
    if c.execute("SELECT 1 FROM villages").fetchone():
        return 0
    for n, s, la, lo, p, a, r, f, h, e, kw, cost in DEMO:
        c.execute("INSERT INTO villages(name,state,district,lat,lon,population,access_pct,supply_hours,"
                  "cost_pct_income,clean_cooking_pct,equity_pct,solar_kw,project_cost_lakh,source,data_date,verified) "
                  "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)",
                  (n, s, "Demo District " + s[-1], la, lo, p, a, r, f, h, e, kw, cost, "DEMO - fictional, not real data", ""))
    return len(DEMO)

CENSUS_SOURCE = "Census of India 2011 (PCA)"
CENSUS_FILE = ROOT / "data" / "census2011.csv"


def seed_census(c):
    """Real Census 2011 population: all India towns + Deoria villages. Energy indicators stay NULL (not in the Census file).
    Runs only while no census record exists; villages already in the table are not added twice."""
    if c.execute("SELECT 1 FROM villages WHERE source=?", (CENSUS_SOURCE,)).fetchone():
        return 0
    have = {tuple(r) for r in c.execute("SELECT name, state, district FROM villages")}
    with open(CENSUS_FILE, encoding="utf-8", newline="") as f:
        new = [(r["name"], r["state"], r["district"], int(r["population"]))
               for r in csv.DictReader(f) if (r["name"], r["state"], r["district"]) not in have]
    # the indicator columns have DEFAULT 0 in the schema, so NULL is written explicitly ("missing" is never zero)
    c.executemany("INSERT INTO villages(name,state,district,population,access_pct,supply_hours,cost_pct_income,"
                  "clean_cooking_pct,equity_pct,source,data_date,verified) "
                  "VALUES(?,?,?,?,NULL,NULL,NULL,NULL,NULL,?,'2011-03-01',0)",
                  [(*r, CENSUS_SOURCE) for r in new])
    if not c.execute("SELECT 1 FROM sources WHERE name=?", (CENSUS_SOURCE,)).fetchone():
        c.execute("INSERT INTO sources(name,organization,url,geo_level,update_frequency,notes) VALUES(?,?,?,?,?,?)",
                  (CENSUS_SOURCE, "Office of the Registrar General, India", "https://censusindia.gov.in/nada/index.php/catalog/42559",
                   "village", "10 years", "Population only. All India towns; villages of Deoria district only."))
    return len(new)


def init_db():
    c = conn()
    c.executescript((ROOT / "schema.sql").read_text())
    # older databases: add the new energy columns if they are missing
    have = {r["name"] for r in c.execute("PRAGMA table_info(villages)")}
    for col, ddl in (("solar_kw", "REAL DEFAULT 0"), ("project_cost_lakh", "REAL DEFAULT 0"),
                     ("expected_impact", "REAL DEFAULT 1")):
        if col not in have:
            c.execute(f"ALTER TABLE villages ADD COLUMN {col} {ddl}")
    user, pw = os.environ.get("ADMIN_USER"), os.environ.get("ADMIN_PASSWORD", "")
    if user and len(pw) >= 10 and not c.execute("SELECT 1 FROM users").fetchone():
        c.execute("INSERT INTO users VALUES(?,?,?)", (user, hash_pw(pw), "admin"))
    if os.environ.get("SEED_DEMO") == "1":
        seed_demo(c)
    if os.environ.get("LOAD_CENSUS") == "1":
        seed_census(c)
    c.commit()
    c.close()
