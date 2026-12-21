-- Bind a Paddle transaction to its server-created checkout intent before the
-- browser opens the embedded payment form.
ALTER TABLE commerce_intent ADD COLUMN provider_ref TEXT;

-- Durable, idempotent post-purchase membership notifications.
CREATE TABLE commerce_notification (
  id                  TEXT PRIMARY KEY,
  payment_id          INTEGER NOT NULL UNIQUE,
  user_id             TEXT NOT NULL,
  kind                TEXT NOT NULL CHECK (kind IN ('membership_activated')),
  status              TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','sending','sent','failed')),
  attempts            INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
  lease_until         TEXT,
  next_attempt_at     TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  sent_at             TEXT,
  last_error          TEXT
);
CREATE INDEX commerce_notification_queue
  ON commerce_notification (status,lease_until,created_at);
CREATE INDEX commerce_notification_user
  ON commerce_notification (user_id,created_at DESC);
