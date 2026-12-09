"""Idempotent schema upgrade (v4 -> v5). Pure sqlite, no web imports, so it can be tested on its own."""

ALTERS = (("villages", "org_id", "INTEGER DEFAULT 1"), ("users", "org_id", "INTEGER DEFAULT 1"), ("sources", "org_id", "INTEGER DEFAULT 1"))


def _cols(c, table):
    return {r[1] for r in c.execute(f"PRAGMA table_info({table})")}


def migrate(c):
    for table, col, ddl in ALTERS:
        if col not in _cols(c, table):
            c.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
    # Organisation 1 always exists: every record created before v5 belongs to it.
    c.execute("INSERT OR IGNORE INTO orgs(id, name, plan) VALUES(1, 'Default organisation', 'enterprise')")
    c.execute("CREATE INDEX IF NOT EXISTS ix_villages_org ON villages(org_id)")
    c.execute("CREATE INDEX IF NOT EXISTS ix_users_org ON users(org_id)")
    c.execute("CREATE INDEX IF NOT EXISTS ix_sources_org ON sources(org_id)")
    c.commit()
