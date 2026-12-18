-- Actor details are stored at write time. Removing a collaborator's account
-- must not erase their contributions from another administrator's archive.
CREATE TABLE park_audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  park TEXT NOT NULL,
  period TEXT NOT NULL,
  revision INTEGER NOT NULL,
  event_number INTEGER NOT NULL,
  at TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  module TEXT NOT NULL CHECK (module IN ('eco','upgrade')),
  scene_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('task','review')),
  operation TEXT NOT NULL CHECK (operation IN ('create','update','delete')),
  detail TEXT NOT NULL,
  UNIQUE(owner,park,period,revision,event_number),
  FOREIGN KEY (owner,park,period) REFERENCES park_archives(owner,park,period) ON DELETE CASCADE
);
CREATE INDEX park_audit_by_archive ON park_audit_events(owner,park,period,id);
CREATE INDEX park_audit_by_task ON park_audit_events(owner,park,period,module,scene_id,task_id,id);

CREATE TRIGGER park_audit_no_update BEFORE UPDATE ON park_audit_events
BEGIN SELECT RAISE(ABORT,'immutable park audit'); END;

-- Only removing the enclosing archive (e.g. account closure) purges its trail.
CREATE TRIGGER park_audit_no_standalone_delete BEFORE DELETE ON park_audit_events
WHEN EXISTS (SELECT 1 FROM park_archives WHERE owner=OLD.owner AND park=OLD.park AND period=OLD.period)
BEGIN SELECT RAISE(ABORT,'immutable park audit'); END;
