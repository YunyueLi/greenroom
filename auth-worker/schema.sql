PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS auth_attempt (
  user_id TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_record (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('profile','job','doc:chat','doc:tailor','doc:search')),
  key TEXT NOT NULL,
  revision TEXT NOT NULL,
  hash TEXT NOT NULL,
  updated_at TEXT,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, key),
  CHECK (kind != 'profile' OR key = '')
);
CREATE TABLE IF NOT EXISTS workspace_chunk (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  part INTEGER NOT NULL,
  -- D1 serializes BLOBs as number arrays. Base64 text uses less Worker heap
  -- when reading a large document, while each stored row stays below 2 MB.
  body TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, key, part),
  FOREIGN KEY (user_id, kind, key) REFERENCES workspace_record(user_id, kind, key) ON DELETE CASCADE
);
