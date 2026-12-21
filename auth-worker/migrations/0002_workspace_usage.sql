-- Apply once, before deploying code that reads the counters. The backfill and
-- triggers share the migration transaction; no user document is rewritten.
CREATE TABLE IF NOT EXISTS workspace_usage (
  scope TEXT NOT NULL CHECK (scope IN ('account','global')),
  owner TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  records INTEGER NOT NULL CHECK (records >= 0),
  PRIMARY KEY (scope,owner)
) WITHOUT ROWID;
INSERT OR IGNORE INTO workspace_usage(scope,owner,bytes,records)
SELECT 'global','',COALESCE(SUM(size_bytes),0),COUNT(*) FROM workspace_record;
INSERT OR IGNORE INTO workspace_usage(scope,owner,bytes,records)
SELECT 'account',user_id,SUM(size_bytes),COUNT(*) FROM workspace_record GROUP BY user_id;

CREATE TRIGGER IF NOT EXISTS workspace_usage_insert AFTER INSERT ON workspace_record
BEGIN
  INSERT INTO workspace_usage VALUES('account',NEW.user_id,NEW.size_bytes,1)
    ON CONFLICT(scope,owner) DO UPDATE SET bytes=bytes+NEW.size_bytes,records=records+1;
  UPDATE workspace_usage SET bytes=bytes+NEW.size_bytes,records=records+1 WHERE scope='global' AND owner='';
END;

CREATE TRIGGER IF NOT EXISTS workspace_usage_delete AFTER DELETE ON workspace_record
BEGIN
  UPDATE workspace_usage SET bytes=bytes-OLD.size_bytes,records=records-1 WHERE scope='account' AND owner=OLD.user_id;
  UPDATE workspace_usage SET bytes=bytes-OLD.size_bytes,records=records-1 WHERE scope='global' AND owner='';
END;

CREATE TRIGGER IF NOT EXISTS workspace_usage_resize AFTER UPDATE OF size_bytes ON workspace_record
WHEN NEW.size_bytes != OLD.size_bytes
BEGIN
  UPDATE workspace_usage SET bytes=bytes+NEW.size_bytes-OLD.size_bytes WHERE scope='account' AND owner=NEW.user_id;
  UPDATE workspace_usage SET bytes=bytes+NEW.size_bytes-OLD.size_bytes WHERE scope='global' AND owner='';
END;
