-- Each authorization code may be exchanged exactly once. Sign-out and password
-- rotation remove the parent session and thus invalidate all its finance grants.
CREATE TABLE finance_grants (
  code_digest TEXT PRIMARY KEY NOT NULL,
  session_hash TEXT NOT NULL REFERENCES park_sessions(token_hash) ON DELETE CASCADE,
  challenge TEXT NOT NULL,
  grant_digest TEXT UNIQUE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX finance_grants_session ON finance_grants(session_hash);
CREATE INDEX finance_grants_expiry ON finance_grants(expires_at);
