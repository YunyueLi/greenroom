-- BYOK is independently enabled. Model credentials are AES-GCM envelopes bound
-- to the account UUID; the account's visible mode never contains the credential.
CREATE TABLE IF NOT EXISTS byok_connection (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  protocol TEXT NOT NULL CHECK (protocol IN ('chat_completions','responses','messages')),
  model TEXT NOT NULL,
  encrypted_key TEXT NOT NULL,
  revision TEXT NOT NULL,
  verified_at TEXT,
  test_started_at TEXT,
  created TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS byok_connection_by_user ON byok_connection (user_id,created);
CREATE TABLE IF NOT EXISTS byok_preference (
  user_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'platform' CHECK (mode IN ('platform','byok')),
  connection_id TEXT,
  updated TEXT NOT NULL
);

-- A license is a separate authorization, never inferred from credits or an
-- unlimited tier. Purchase grants are issued only by the payment transaction.
CREATE TABLE IF NOT EXISTS byok_license (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('purchase','manual')),
  source_ref TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  payment_channel TEXT,
  payment_ext_id TEXT,
  revoked_at TEXT,
  revocation_reason TEXT,
  CHECK ((source_type='purchase' AND payment_channel IS NOT NULL AND payment_ext_id IS NOT NULL)
      OR (source_type='manual' AND payment_channel IS NULL AND payment_ext_id IS NULL)),
  UNIQUE (source_type,source_ref)
);
CREATE INDEX IF NOT EXISTS byok_license_by_user ON byok_license (user_id,revoked_at);
CREATE UNIQUE INDEX IF NOT EXISTS byok_license_by_payment ON byok_license (payment_channel,payment_ext_id)
  WHERE payment_channel IS NOT NULL;

-- This trigger shares the refund's transaction and cannot be bypassed by a
-- different refund entry point. Partially refunded purchases retain access.
CREATE TRIGGER IF NOT EXISTS byok_license_revoke_refunded_payment
AFTER UPDATE OF status ON payment WHEN NEW.status='refunded'
BEGIN
  UPDATE byok_license SET revoked_at=COALESCE(revoked_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    revocation_reason=COALESCE(revocation_reason,'payment-refunded')
  WHERE payment_channel=NEW.channel AND payment_ext_id=NEW.ext_id;
END;

CREATE TABLE IF NOT EXISTS model_operation_route (
  user_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('platform','byok')),
  connection_revision TEXT,
  created TEXT NOT NULL,
  PRIMARY KEY (user_id,operation_id)
);
