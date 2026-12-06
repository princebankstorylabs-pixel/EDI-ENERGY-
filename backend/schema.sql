CREATE TABLE IF NOT EXISTS villages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, state TEXT NOT NULL, district TEXT DEFAULT '',
  lat REAL, lon REAL, population INTEGER DEFAULT 0,
  access_pct REAL DEFAULT 0, supply_hours REAL DEFAULT 0,
  cost_pct_income REAL DEFAULT 0, clean_cooking_pct REAL DEFAULT 0, equity_pct REAL DEFAULT 0,
  source TEXT DEFAULT 'unknown', data_date TEXT DEFAULT '', verified INTEGER DEFAULT 0,
  solar_kw REAL DEFAULT 0, project_cost_lakh REAL DEFAULT 0, expected_impact REAL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY, pw_hash TEXT NOT NULL, role TEXT DEFAULT 'admin');
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, user TEXT, action TEXT);
CREATE TABLE IF NOT EXISTS sources(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, organization TEXT DEFAULT '', url TEXT DEFAULT '',
  geo_level TEXT DEFAULT 'village', update_frequency TEXT DEFAULT '', permission TEXT DEFAULT '',
  verification TEXT DEFAULT 'unverified', notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS score_history(
  id INTEGER PRIMARY KEY AUTOINCREMENT, village_id INTEGER NOT NULL, ts TEXT NOT NULL,
  edi REAL, confidence_score INTEGER, status TEXT, method TEXT DEFAULT 'v4'
);
CREATE INDEX IF NOT EXISTS ix_hist ON score_history(village_id, ts);
