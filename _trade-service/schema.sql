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

CREATE TABLE IF NOT EXISTS trade_profiles (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  retry_key TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  company TEXT NOT NULL, email TEXT NOT NULL,
  sells TEXT NOT NULL, buys TEXT NOT NULL,
  sellMarkets TEXT NOT NULL, buyMarkets TEXT NOT NULL,
  sellTerms TEXT NOT NULL, buyTerms TEXT NOT NULL, homeCountry TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  isDemo INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS trade_profiles_updated ON trade_profiles(updated);
CREATE TABLE IF NOT EXISTS match_runs (
  id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'running',
  started TEXT NOT NULL, completed TEXT, as_of TEXT, error TEXT,
  profiles INTEGER NOT NULL DEFAULT 0, records INTEGER NOT NULL DEFAULT 0, matches INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS match_choices (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES trade_profiles(id) ON DELETE CASCADE,
  opportunity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE(profile_id,opportunity)
);
CREATE TABLE IF NOT EXISTS matching_results (
  run_id INTEGER NOT NULL REFERENCES match_runs(id) ON DELETE CASCADE,
  choice_id INTEGER NOT NULL REFERENCES match_choices(id) ON DELETE CASCADE,
  profile_revision INTEGER NOT NULL,
  score INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  detail TEXT NOT NULL,
  PRIMARY KEY(run_id,choice_id)
);
CREATE INDEX IF NOT EXISTS results_choice ON matching_results(choice_id);
CREATE INDEX IF NOT EXISTS runs_ready ON match_runs(status,id);
CREATE TABLE IF NOT EXISTS match_watch (
  choice_id INTEGER PRIMARY KEY REFERENCES match_choices(id) ON DELETE CASCADE,
  run_id INTEGER NOT NULL,
  detail TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS start_match_watch AFTER UPDATE OF status ON match_choices
WHEN NEW.status='following'
BEGIN
  INSERT INTO match_watch(choice_id,run_id,detail)
  SELECT r.choice_id,r.run_id,r.detail FROM matching_results r
  WHERE r.choice_id=NEW.id AND r.run_id=(SELECT max(id) FROM match_runs WHERE status='success')
  ON CONFLICT(choice_id) DO UPDATE SET run_id=excluded.run_id,detail=excluded.detail
  WHERE excluded.run_id>=match_watch.run_id;
END;
CREATE TRIGGER IF NOT EXISTS stop_match_watch AFTER UPDATE OF status ON match_choices
WHEN NEW.status!='following'
BEGIN
  DELETE FROM match_watch WHERE choice_id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS refresh_match_watch AFTER UPDATE OF status ON match_runs
WHEN NEW.status='success'
BEGIN
  INSERT INTO match_watch(choice_id,run_id,detail)
  SELECT r.choice_id,r.run_id,r.detail FROM matching_results r
  JOIN match_choices c ON c.id=r.choice_id AND c.status='following'
  WHERE r.run_id=NEW.id
  ON CONFLICT(choice_id) DO UPDATE SET run_id=excluded.run_id,detail=excluded.detail
  WHERE excluded.run_id>=match_watch.run_id;
END;
