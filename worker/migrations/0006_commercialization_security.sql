/* Commercialization V1 security closure.
 *
 * - Refund tombstones dominate delayed credit release/grant retries.
 * - Every student application owns one immutable submission scope.
 * - Active CHSI/document fingerprints and OTP consumption are unique.
 * - Email and evidence limits are enforced by SQLite, not by a racy pre-check.
 * - Student subscriptions remember the eligibility deadline used at purchase.
 */

ALTER TABLE student_status ADD COLUMN submission_id TEXT;
ALTER TABLE student_evidence ADD COLUMN submission_id TEXT;
ALTER TABLE student_email_challenge ADD COLUMN submission_id TEXT;
ALTER TABLE student_email_challenge ADD COLUMN consume_token TEXT;
ALTER TABLE provider_subscription ADD COLUMN eligibility_expires_at TEXT;

UPDATE student_status
   SET submission_id='legacy:' || user_id
 WHERE submission_id IS NULL;
UPDATE student_evidence
   SET submission_id=COALESCE(
     (SELECT submission_id FROM student_status WHERE user_id=student_evidence.user_id),
     'legacy:' || user_id
   )
 WHERE submission_id IS NULL;

/* Retire duplicate active fingerprints before converting the old lookup indexes
   into unique active-evidence constraints. The oldest row remains reviewable. */
UPDATE student_evidence
   SET deleted_at=COALESCE(deleted_at,datetime('now')),
       delete_after=datetime('now')
 WHERE id IN (
   SELECT id FROM (
     SELECT id,ROW_NUMBER() OVER (PARTITION BY secret_hash ORDER BY created_at,id) AS duplicate_rank
       FROM student_evidence
      WHERE secret_hash IS NOT NULL AND deleted_at IS NULL
   ) WHERE duplicate_rank>1
 );
UPDATE student_evidence
   SET deleted_at=COALESCE(deleted_at,datetime('now')),
       delete_after=datetime('now')
 WHERE id IN (
   SELECT id FROM (
     SELECT id,ROW_NUMBER() OVER (PARTITION BY sha256 ORDER BY created_at,id) AS duplicate_rank
       FROM student_evidence
      WHERE sha256 IS NOT NULL AND deleted_at IS NULL
   ) WHERE duplicate_rank>1
 );

UPDATE student_status
   SET evidence_count=(
     SELECT COUNT(*) FROM student_evidence evidence
      WHERE evidence.user_id=student_status.user_id
        AND evidence.submission_id=student_status.submission_id
        AND evidence.deleted_at IS NULL
   );

DROP INDEX IF EXISTS student_evidence_secret_hash;
DROP INDEX IF EXISTS student_evidence_sha256;
CREATE UNIQUE INDEX student_evidence_secret_hash ON student_evidence (secret_hash)
  WHERE secret_hash IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX student_evidence_sha256 ON student_evidence (sha256)
  WHERE sha256 IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX student_evidence_submission
  ON student_evidence (user_id,submission_id,deleted_at,created_at);
CREATE UNIQUE INDEX student_email_challenge_consume_token
  ON student_email_challenge (consume_token) WHERE consume_token IS NOT NULL;

UPDATE student_email_challenge
   SET submission_id=(
     SELECT submission_id FROM student_status
      WHERE user_id=student_email_challenge.user_id
   )
 WHERE submission_id IS NULL;

CREATE TRIGGER student_email_challenge_submission_guard
BEFORE INSERT ON student_email_challenge
WHEN NEW.submission_id IS NULL OR NOT EXISTS (
  SELECT 1 FROM student_status
   WHERE user_id=NEW.user_id AND submission_id=NEW.submission_id AND status='pending'
)
BEGIN
  SELECT RAISE(ABORT,'student-email-stale-submission');
END;

CREATE TRIGGER student_email_challenge_rate_limit
BEFORE INSERT ON student_email_challenge
WHEN (
  SELECT COUNT(*) FROM student_email_challenge
   WHERE (user_id=NEW.user_id OR email_hash=NEW.email_hash)
     AND unixepoch(created_at)>unixepoch(NEW.created_at)-3600
)>=3 OR EXISTS (
  SELECT 1 FROM student_email_challenge
   WHERE (user_id=NEW.user_id OR email_hash=NEW.email_hash)
     AND unixepoch(created_at)>unixepoch(NEW.created_at)-60
)
BEGIN
  SELECT RAISE(ABORT,'student-email-rate-limit');
END;

CREATE TRIGGER student_evidence_submission_guard
BEFORE INSERT ON student_evidence
WHEN NEW.submission_id IS NULL OR NOT EXISTS (
  SELECT 1 FROM student_status
   WHERE user_id=NEW.user_id AND submission_id=NEW.submission_id AND status='pending'
)
BEGIN
  SELECT RAISE(ABORT,'student-evidence-stale-submission');
END;

CREATE TRIGGER student_evidence_document_limit
BEFORE INSERT ON student_evidence
WHEN NEW.kind='document' AND NEW.deleted_at IS NULL AND (
  SELECT COUNT(*) FROM student_evidence
   WHERE user_id=NEW.user_id AND submission_id=NEW.submission_id
     AND kind='document' AND deleted_at IS NULL
)>=3
BEGIN
  SELECT RAISE(ABORT,'student-evidence-limit');
END;

DROP TRIGGER IF EXISTS credit_lot_block_revoked_payment;
CREATE TRIGGER credit_lot_block_revoked_payment
BEFORE INSERT ON credit_lot
WHEN NEW.payment_channel IS NOT NULL AND NEW.payment_ext_id IS NOT NULL
 AND EXISTS (
   SELECT 1 FROM credit_lot_revoke
    WHERE payment_channel=NEW.payment_channel
      AND payment_ext_id=NEW.payment_ext_id
 )
BEGIN
  SELECT RAISE(IGNORE);
END;

DROP TRIGGER IF EXISTS credit_release_after_update;
CREATE TRIGGER credit_release_after_update
AFTER UPDATE OF state ON credit_reservation
WHEN OLD.state='reserved' AND NEW.state='released'
BEGIN
  UPDATE credit_lot
     SET remaining=remaining+COALESCE((
       SELECT amount FROM credit_reservation_lot
        WHERE request_id=NEW.request_id AND lot_id=credit_lot.id
     ),0)
   WHERE id IN (
     SELECT allocation.lot_id
       FROM credit_reservation_lot allocation
       JOIN credit_lot lot ON lot.id=allocation.lot_id
      WHERE allocation.request_id=NEW.request_id
        AND NOT EXISTS (
          SELECT 1 FROM credit_lot_revoke tombstone
           WHERE tombstone.user_id=lot.user_id
             AND tombstone.payment_channel=lot.payment_channel
             AND tombstone.payment_ext_id=lot.payment_ext_id
        )
   );
  UPDATE credit_balance
     SET balance=balance+COALESCE((
       SELECT SUM(allocation.amount)
         FROM credit_reservation_lot allocation
         JOIN credit_lot lot ON lot.id=allocation.lot_id
        WHERE allocation.request_id=NEW.request_id
          AND NOT EXISTS (
            SELECT 1 FROM credit_lot_revoke tombstone
             WHERE tombstone.user_id=lot.user_id
               AND tombstone.payment_channel=lot.payment_channel
               AND tombstone.payment_ext_id=lot.payment_ext_id
          )
     ),0), updated=NEW.updated
   WHERE user_id=NEW.user_id;
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.updated,'release',safe.amount,balance,
         (NEW.action || ':' || COALESCE(NEW.reason,'failed'))
    FROM credit_balance
    JOIN (
      SELECT COALESCE(SUM(allocation.amount),0) AS amount
        FROM credit_reservation_lot allocation
        JOIN credit_lot lot ON lot.id=allocation.lot_id
       WHERE allocation.request_id=NEW.request_id
         AND NOT EXISTS (
           SELECT 1 FROM credit_lot_revoke tombstone
            WHERE tombstone.user_id=lot.user_id
              AND tombstone.payment_channel=lot.payment_channel
              AND tombstone.payment_ext_id=lot.payment_ext_id
         )
    ) safe
   WHERE user_id=NEW.user_id AND safe.amount>0;
END;

UPDATE provider_subscription
   SET eligibility_expires_at=(
     SELECT expires_at FROM student_status
      WHERE user_id=provider_subscription.user_id
   )
 WHERE sku IN ('month_student','annual_student');
