CREATE TABLE park_spaces (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  owner TEXT NOT NULL REFERENCES park_accounts(id) ON DELETE CASCADE,
  park TEXT NOT NULL,
  UNIQUE(owner, park)
);
INSERT INTO park_spaces(owner, park) SELECT DISTINCT owner,park FROM park_archives;
CREATE TRIGGER park_archive_new_space AFTER INSERT ON park_archives
BEGIN
  INSERT INTO park_spaces(owner,park) VALUES(NEW.owner,NEW.park) ON CONFLICT(owner,park) DO NOTHING;
END;

CREATE TABLE park_members (
  space_id TEXT NOT NULL REFERENCES park_spaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES park_accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('editor','viewer')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY(space_id,user_id)
);
CREATE INDEX park_member_overview ON park_members(user_id,space_id);

CREATE TABLE park_invitations (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  space_id TEXT NOT NULL REFERENCES park_spaces(id) ON DELETE CASCADE,
  target_login TEXT NOT NULL,
  target_name TEXT NOT NULL,
  target_id TEXT REFERENCES park_accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('editor','viewer')),
  expires_at INTEGER NOT NULL,
  UNIQUE(space_id,target_login)
);
CREATE INDEX park_invitation_expiry ON park_invitations(expires_at);
