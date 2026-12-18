CREATE TABLE park_accounts (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE park_sessions (
  token_hash TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES park_accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX park_sessions_expiry ON park_sessions(expires_at);
CREATE INDEX park_sessions_owner ON park_sessions(owner);

CREATE TABLE park_auth_limits (
  bucket TEXT PRIMARY KEY,
  used INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX park_auth_limits_expiry ON park_auth_limits(expires_at);

CREATE TABLE park_archives (
  owner TEXT NOT NULL REFERENCES park_accounts(id) ON DELETE CASCADE,
  park TEXT NOT NULL,
  period TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  write_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  PRIMARY KEY (owner, park, period)
);
CREATE TABLE park_archive_parts (
  owner TEXT NOT NULL,
  park TEXT NOT NULL,
  period TEXT NOT NULL,
  seq INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (owner, park, period, seq),
  FOREIGN KEY (owner, park, period) REFERENCES park_archives(owner, park, period) ON DELETE CASCADE
);
