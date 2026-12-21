/* Durable student-verification automation queue.
 *
 * The encrypted CHSI code remains in student_evidence. This table stores only
 * orchestration state and bounded reason codes; no report HTML or personal
 * details may be persisted here.
 */
CREATE TABLE student_verification_job (
  submission_id       TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL,
  method              TEXT NOT NULL CHECK (method IN ('chsi','document','provider')),
  status              TEXT NOT NULL CHECK (status IN (
                        'awaiting_evidence','awaiting_email','pending','processing',
                        'manual','complete','canceled'
                      )),
  attempts            INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
  lease_until         TEXT,
  next_attempt_at     TEXT,
  outcome_code        TEXT,
  review_deadline     TEXT,
  admin_notified_at   TEXT,
  overdue_notified_at TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  completed_at        TEXT
);
CREATE INDEX student_verification_job_queue
  ON student_verification_job (status,next_attempt_at,lease_until,created_at);
CREATE INDEX student_verification_job_manual
  ON student_verification_job (status,review_deadline,admin_notified_at,overdue_notified_at);
CREATE INDEX student_verification_job_user
  ON student_verification_job (user_id,created_at DESC);

/* Existing pending applications are not abandoned during rollout. CHSI reports
 * enter the automatic queue; document and email applications retain their
 * current action. Runtime reconciliation adds the exact business-day deadline
 * and sends the corresponding administrator notification. */
INSERT OR IGNORE INTO student_verification_job (
  submission_id,user_id,method,status,attempts,next_attempt_at,outcome_code,
  created_at,updated_at
)
SELECT
  submission_id,user_id,'chsi','pending',0,CURRENT_TIMESTAMP,NULL,
  submitted_at,CURRENT_TIMESTAMP
FROM student_status
WHERE status='pending' AND submission_id IS NOT NULL AND verification_method='chsi';

INSERT OR IGNORE INTO student_verification_job (
  submission_id,user_id,method,status,attempts,next_attempt_at,outcome_code,
  created_at,updated_at
)
SELECT
  submission_id,user_id,'document','manual',0,NULL,'document-review',
  submitted_at,CURRENT_TIMESTAMP
FROM student_status
WHERE status='pending' AND submission_id IS NOT NULL
  AND verification_method='document' AND evidence_count>0;

INSERT OR IGNORE INTO student_verification_job (
  submission_id,user_id,method,status,attempts,next_attempt_at,outcome_code,
  created_at,updated_at
)
SELECT
  submission_id,user_id,'document','awaiting_evidence',0,NULL,NULL,
  submitted_at,CURRENT_TIMESTAMP
FROM student_status
WHERE status='pending' AND submission_id IS NOT NULL
  AND verification_method='document' AND COALESCE(evidence_count,0)=0;

INSERT OR IGNORE INTO student_verification_job (
  submission_id,user_id,method,status,attempts,next_attempt_at,outcome_code,
  created_at,updated_at
)
SELECT
  submission_id,user_id,'provider','awaiting_email',0,NULL,NULL,
  submitted_at,CURRENT_TIMESTAMP
FROM student_status
WHERE status='pending' AND submission_id IS NOT NULL AND verification_method='provider';

UPDATE student_status
SET basis='chsi-auto-pending',verification_step='auto-checking'
WHERE status='pending' AND verification_method='chsi' AND submission_id IS NOT NULL;

UPDATE student_status
SET basis='document-review',verification_step='manual-review'
WHERE status='pending' AND verification_method='document' AND evidence_count>0
  AND submission_id IS NOT NULL;
