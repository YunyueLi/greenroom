-- Durable, idempotent status emails for the student-verification lifecycle.
-- A submission receives at most one message for each public state transition.
CREATE TABLE student_verification_notice (
  id              TEXT PRIMARY KEY,
  submission_id   TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN (
                    'application_submitted','application_verified','application_rejected'
                  )),
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                    'pending','sending','sent','failed','canceled'
                  )),
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
  lease_until     TEXT,
  next_attempt_at TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  sent_at         TEXT,
  last_error      TEXT,
  UNIQUE (submission_id,kind)
);
CREATE INDEX student_verification_notice_queue
  ON student_verification_notice (status,next_attempt_at,lease_until,created_at);
CREATE INDEX student_verification_notice_user
  ON student_verification_notice (user_id,created_at DESC);
