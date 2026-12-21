-- Share-store migration: atomic per-account quotas and accountable font objects.
-- Apply to the SHARE D1 binding, not the metering DB.

CREATE TABLE gr_share_quota (
  user_id TEXT PRIMARY KEY,
  live_count INTEGER NOT NULL DEFAULT 0 CHECK (live_count >= 0),
  row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  bytes INTEGER NOT NULL DEFAULT 0 CHECK (bytes >= 0),
  day TEXT NOT NULL,
  day_creates INTEGER NOT NULL DEFAULT 0 CHECK (day_creates >= 0)
);

INSERT INTO gr_share_quota (user_id,live_count,row_count,bytes,day,day_creates)
SELECT user_id,
       -- Expired rows still contain HTML until the scheduled sweep empties them;
       -- count exactly what the UPDATE/DELETE triggers will later decrement.
       SUM(CASE WHEN html<>'' AND revoked_at IS NULL THEN 1 ELSE 0 END),
       COUNT(*),SUM(CASE WHEN html<>'' THEN bytes ELSE 0 END),
       strftime('%Y-%m-%d','now'),
       SUM(CASE WHEN substr(created_at,1,10)=strftime('%Y-%m-%d','now') THEN 1 ELSE 0 END)
  FROM gr_shares GROUP BY user_id;

CREATE TABLE gr_share_font_owner (
  user_id TEXT NOT NULL,id TEXT NOT NULL,created_at TEXT NOT NULL,last_used TEXT NOT NULL,
  PRIMARY KEY (user_id,id)
);
CREATE INDEX font_owner_by_age ON gr_share_font_owner (last_used);

CREATE TABLE gr_share_font_ref (
  code TEXT NOT NULL,font_id TEXT NOT NULL,user_id TEXT NOT NULL,created_at TEXT NOT NULL,
  PRIMARY KEY (code,font_id)
);
CREATE INDEX font_ref_by_font ON gr_share_font_ref (font_id);

-- Preserve every font still referenced by a pre-migration live snapshot. Without
-- this backfill the first scheduled sweep would see no owner/ref rows and delete
-- all legacy font objects, silently changing old shared resumes to fallback fonts.
INSERT OR IGNORE INTO gr_share_font_owner (user_id,id,created_at,last_used)
SELECT s.user_id,j.value,MIN(s.created_at),MAX(s.created_at)
  FROM gr_shares AS s
  CROSS JOIN json_each(CASE WHEN json_valid(s.fonts) THEN s.fonts ELSE '[]' END) AS j
  JOIN gr_share_fonts AS f ON f.id=j.value
 WHERE s.html<>'' AND typeof(j.value)='text'
 GROUP BY s.user_id,j.value;

INSERT OR IGNORE INTO gr_share_font_ref (code,font_id,user_id,created_at)
SELECT s.code,j.value,s.user_id,s.created_at
  FROM gr_shares AS s
  CROSS JOIN json_each(CASE WHEN json_valid(s.fonts) THEN s.fonts ELSE '[]' END) AS j
  JOIN gr_share_fonts AS f ON f.id=j.value
 WHERE s.html<>'' AND typeof(j.value)='text';

CREATE TRIGGER share_quota_before_insert
BEFORE INSERT ON gr_shares
BEGIN
  INSERT OR IGNORE INTO gr_share_quota (user_id,live_count,row_count,bytes,day,day_creates)
  VALUES (NEW.user_id,0,0,0,substr(NEW.created_at,1,10),0);
  UPDATE gr_share_quota SET day=substr(NEW.created_at,1,10),day_creates=0
   WHERE user_id=NEW.user_id AND day<>substr(NEW.created_at,1,10);
  SELECT RAISE(ABORT,'share live quota') WHERE (SELECT live_count FROM gr_share_quota WHERE user_id=NEW.user_id)>=20;
  SELECT RAISE(ABORT,'share row quota') WHERE (SELECT row_count FROM gr_share_quota WHERE user_id=NEW.user_id)>=100;
  SELECT RAISE(ABORT,'share daily quota') WHERE (SELECT day_creates FROM gr_share_quota WHERE user_id=NEW.user_id)>=50;
  SELECT RAISE(ABORT,'share byte quota') WHERE (SELECT bytes FROM gr_share_quota WHERE user_id=NEW.user_id)+NEW.bytes>20000000;
END;
CREATE TRIGGER share_quota_after_insert AFTER INSERT ON gr_shares BEGIN
  UPDATE gr_share_quota SET live_count=live_count+1,row_count=row_count+1,bytes=bytes+NEW.bytes,day_creates=day_creates+1 WHERE user_id=NEW.user_id;
END;
CREATE TRIGGER share_quota_after_empty AFTER UPDATE OF html ON gr_shares WHEN OLD.html<>'' AND NEW.html='' BEGIN
  UPDATE gr_share_quota SET live_count=MAX(0,live_count-1),bytes=MAX(0,bytes-OLD.bytes) WHERE user_id=OLD.user_id;
  DELETE FROM gr_share_font_ref WHERE code=OLD.code;
END;
CREATE TRIGGER share_quota_after_delete AFTER DELETE ON gr_shares BEGIN
  UPDATE gr_share_quota SET live_count=MAX(0,live_count-CASE WHEN OLD.html<>'' THEN 1 ELSE 0 END),row_count=MAX(0,row_count-1),bytes=MAX(0,bytes-CASE WHEN OLD.html<>'' THEN OLD.bytes ELSE 0 END) WHERE user_id=OLD.user_id;
  DELETE FROM gr_share_font_ref WHERE code=OLD.code;
END;
CREATE TRIGGER font_owner_quota_before_insert BEFORE INSERT ON gr_share_font_owner
WHEN NOT EXISTS (SELECT 1 FROM gr_share_font_owner WHERE user_id=NEW.user_id AND id=NEW.id) BEGIN
  SELECT RAISE(ABORT,'font object quota') WHERE (SELECT COUNT(*) FROM gr_share_font_owner WHERE user_id=NEW.user_id)>=160;
  SELECT RAISE(ABORT,'font byte quota') WHERE COALESCE((SELECT SUM(f.size) FROM gr_share_font_owner o JOIN gr_share_fonts f ON f.id=o.id WHERE o.user_id=NEW.user_id),0)+COALESCE((SELECT size FROM gr_share_fonts WHERE id=NEW.id),0)>16000000;
END;
