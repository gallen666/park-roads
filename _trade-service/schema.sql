CREATE TABLE IF NOT EXISTS trade_requests (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  retry_key TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('buy','sell')),
  company TEXT NOT NULL,
  email TEXT NOT NULL,
  product TEXT NOT NULL,
  market TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','active','closed')),
  revision INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS trade_created ON trade_requests(created);
