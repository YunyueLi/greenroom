/* 商业化 V1.1：真实学生资格验证。
 *
 * 旧版仅凭学校域名和自报毕业日期即可自动认证。新版保留旧列用于兼容历史数据，
 * 但新增流程永不把学校邮箱当作学籍证明；学校来自权威名录，资格须由学信网、
 * 权威提供商或人工材料审核确认。
 */

ALTER TABLE student_status ADD COLUMN applicant_type TEXT
  CHECK (applicant_type IS NULL OR applicant_type IN ('current','recent_graduate'));
ALTER TABLE student_status ADD COLUMN institution_source TEXT;
ALTER TABLE student_status ADD COLUMN institution_id TEXT;
ALTER TABLE student_status ADD COLUMN institution_country TEXT;
ALTER TABLE student_status ADD COLUMN institution_locality TEXT;
ALTER TABLE student_status ADD COLUMN institution_domains TEXT;
ALTER TABLE student_status ADD COLUMN enrollment_start_month TEXT;
ALTER TABLE student_status ADD COLUMN expected_graduation_month TEXT;
ALTER TABLE student_status ADD COLUMN graduation_month TEXT;
ALTER TABLE student_status ADD COLUMN verification_method TEXT
  CHECK (verification_method IS NULL OR verification_method IN ('chsi','document','provider'));
ALTER TABLE student_status ADD COLUMN verification_step TEXT;
ALTER TABLE student_status ADD COLUMN school_email_hash TEXT;
ALTER TABLE student_status ADD COLUMN school_email_domain TEXT;
ALTER TABLE student_status ADD COLUMN school_email_masked TEXT;
ALTER TABLE student_status ADD COLUMN school_email_verified_at TEXT;
ALTER TABLE student_status ADD COLUMN evidence_count INTEGER NOT NULL DEFAULT 0 CHECK (evidence_count>=0);

CREATE TABLE student_email_challenge (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  email_hash    TEXT NOT NULL,
  email_domain  TEXT NOT NULL,
  email_masked  TEXT NOT NULL,
  code_hash     TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  sent_at       TEXT,
  expires_at    TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 6),
  consumed_at   TEXT
);
CREATE INDEX student_email_challenge_rate_user
  ON student_email_challenge (user_id,created_at DESC);
CREATE INDEX student_email_challenge_rate_email
  ON student_email_challenge (email_hash,created_at DESC);

CREATE TABLE student_evidence (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('chsi_code','document','provider_result')),
  object_key     TEXT,
  content_type   TEXT,
  size_bytes     INTEGER CHECK (size_bytes IS NULL OR size_bytes>0),
  sha256         TEXT,
  secret_cipher  TEXT,
  secret_hash    TEXT,
  created_at     TEXT NOT NULL,
  reviewed_at    TEXT,
  delete_after   TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX student_evidence_user ON student_evidence (user_id,created_at);
CREATE INDEX student_evidence_cleanup ON student_evidence (deleted_at,delete_after);
CREATE INDEX student_evidence_secret_hash ON student_evidence (secret_hash);
CREATE INDEX student_evidence_sha256 ON student_evidence (sha256);

CREATE TABLE student_verification_audit (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  TEXT NOT NULL,
  event    TEXT NOT NULL,
  actor    TEXT,
  detail   TEXT,
  at       TEXT NOT NULL
);
CREATE INDEX student_verification_audit_user
  ON student_verification_audit (user_id,at DESC);

/* 历史上由学校邮箱自动通过的资格不再续期。已发放的有效期保持不变，避免追溯性
   收回权益；到期后必须走新版验证。 */
UPDATE student_status
SET verification_method='document', verification_step='legacy-valid-until-expiry'
WHERE status='verified' AND basis='verified-school-email';
