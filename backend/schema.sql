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

-- v5 ----------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orgs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, plan TEXT DEFAULT 'free', created TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS api_keys(
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL, name TEXT NOT NULL, prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE, created_by TEXT DEFAULT '', created TEXT DEFAULT '', last_used TEXT DEFAULT '', revoked INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS api_usage(org_id INTEGER NOT NULL, ym TEXT NOT NULL, calls INTEGER DEFAULT 0, PRIMARY KEY(org_id, ym));
CREATE TABLE IF NOT EXISTS outages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, village_id INTEGER NOT NULL, start_ts TEXT NOT NULL, duration_min REAL NOT NULL,
  customers_affected INTEGER NOT NULL, cause TEXT DEFAULT '', planned INTEGER DEFAULT 0, source TEXT DEFAULT '', created_by TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_outages_v ON outages(village_id, start_ts);
CREATE TABLE IF NOT EXISTS solar_sites(
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL, village_id INTEGER, name TEXT NOT NULL,
  inputs TEXT NOT NULL, result TEXT NOT NULL, created_by TEXT DEFAULT '', created TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS boundaries(
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL, level TEXT NOT NULL, name TEXT NOT NULL,
  geojson TEXT NOT NULL, created_by TEXT DEFAULT '', created TEXT DEFAULT ''
);
