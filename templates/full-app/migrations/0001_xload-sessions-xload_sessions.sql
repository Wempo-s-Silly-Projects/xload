-- Written by `xload sync` for module sessions.
CREATE TABLE IF NOT EXISTS xload_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS xload_sessions_user ON xload_sessions(user_id);
CREATE INDEX IF NOT EXISTS xload_sessions_expiry ON xload_sessions(expires_at);
