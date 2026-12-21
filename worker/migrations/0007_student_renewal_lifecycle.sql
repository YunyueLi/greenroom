/* Student renewal lifecycle.
 *
 * A provider webhook cannot always tell whether a scheduled cancellation was
 * requested by the customer or by Greenroom. Keep the origin of our own
 * policy action so a later re-verification may only restore a cancellation
 * that Greenroom initiated for an expiring student qualification.
 */

ALTER TABLE provider_subscription ADD COLUMN policy_cancel_reason TEXT
  CHECK (policy_cancel_reason IS NULL OR policy_cancel_reason IN (
    'student_eligibility','upgrade','refund'
  ));
ALTER TABLE provider_subscription ADD COLUMN policy_cancel_requested_at TEXT;
ALTER TABLE provider_subscription ADD COLUMN policy_resume_requested_at TEXT;

/* Renewal notices resolve the current account email from Supabase Auth at send
 * time. Remove the former application-time snapshot so old account addresses
 * cannot receive future subscription information. */
UPDATE student_status SET account_email=NULL WHERE account_email IS NOT NULL;

CREATE INDEX provider_subscription_student_renewal
  ON provider_subscription (
    user_id,sku,policy_cancel_reason,status,period_end,updated_at DESC
  );

CREATE TABLE IF NOT EXISTS student_renewal_notice (
  id               TEXT PRIMARY KEY,
  channel          TEXT NOT NULL,
  subscription_id  TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  period_end        TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN (
    'eligibility_30d','eligibility_7d','eligibility_1d'
  )),
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending','sending','sent','failed'
  )),
  attempts          INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  lease_until       TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  sent_at           TEXT,
  last_error        TEXT,
  UNIQUE (channel,subscription_id,period_end,kind)
);

CREATE INDEX student_renewal_notice_queue
  ON student_renewal_notice (status,lease_until,updated_at);
CREATE INDEX student_renewal_notice_user
  ON student_renewal_notice (user_id,period_end DESC);
