-- Greenroom 商业化 V1：有期限的额度批次、年度分月发放、学生资格、裂变、
-- 安全结算意图、订阅映射、退款申请与按用户归因的成本。

ALTER TABLE entitlement ADD COLUMN plan TEXT;
ALTER TABLE entitlement ADD COLUMN provider TEXT;
ALTER TABLE entitlement ADD COLUMN subscription_id TEXT;
ALTER TABLE entitlement ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0;
ALTER TABLE entitlement ADD COLUMN updated TEXT;

ALTER TABLE payment ADD COLUMN customer_id TEXT;
ALTER TABLE payment ADD COLUMN subscription_id TEXT;
ALTER TABLE payment ADD COLUMN period_start TEXT;
ALTER TABLE payment ADD COLUMN period_end TEXT;
ALTER TABLE payment ADD COLUMN intent_id TEXT;
ALTER TABLE payment ADD COLUMN parent_payment_id INTEGER;
ALTER TABLE payment ADD COLUMN gross_minor INTEGER;
ALTER TABLE payment ADD COLUMN tax_minor INTEGER;
ALTER TABLE payment ADD COLUMN fee_minor INTEGER;
ALTER TABLE payment ADD COLUMN fee_basis TEXT;
ALTER TABLE payment ADD COLUMN country TEXT;

-- Preserve the immutable economics of any V0 order already in the ledger. The
-- V1 catalog reuses month/pass names at new prices, so old rows need explicit ids.
UPDATE payment SET sku='legacy_topup_v0' WHERE sku='topup';
UPDATE payment SET sku='legacy_pass_v0' WHERE sku='pass';
UPDATE payment SET sku='legacy_month_v0' WHERE sku='month';

CREATE TABLE credit_lot (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT    NOT NULL,
  source          TEXT    NOT NULL,
  source_ref      TEXT    NOT NULL,
  payment_channel TEXT,
  payment_ext_id  TEXT,
  grant_index     INTEGER NOT NULL DEFAULT 0,
  granted         INTEGER NOT NULL CHECK (granted > 0),
  remaining       INTEGER NOT NULL CHECK (remaining >= 0 AND remaining <= granted),
  expires_at      TEXT,
  created_at      TEXT    NOT NULL,
  UNIQUE (user_id, source, source_ref)
);
CREATE INDEX credit_lot_spend_order
  ON credit_lot (user_id, remaining, expires_at, id);
CREATE INDEX credit_lot_by_payment
  ON credit_lot (payment_channel, payment_ext_id, id);

-- Existing balances become non-expiring legacy lots before the grant trigger exists,
-- so migration preserves the cached balance exactly and does not double-credit anyone.
INSERT INTO credit_lot
  (user_id,source,source_ref,granted,remaining,expires_at,created_at)
SELECT user_id,'legacy','legacy:' || user_id,balance,balance,NULL,
       COALESCE(updated,datetime('now'))
  FROM credit_balance
 WHERE balance > 0;

CREATE TABLE credit_reservation_lot (
  request_id TEXT    NOT NULL,
  lot_id     INTEGER NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  PRIMARY KEY (request_id, lot_id)
);
CREATE INDEX credit_reservation_lot_by_lot
  ON credit_reservation_lot (lot_id, request_id);

CREATE TABLE credit_expiry_sweep (
  request_id TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  at         TEXT NOT NULL
);
CREATE INDEX credit_expiry_sweep_by_user
  ON credit_expiry_sweep (user_id, at DESC);

CREATE TABLE credit_lot_revoke (
  request_id      TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  payment_channel TEXT NOT NULL,
  payment_ext_id  TEXT NOT NULL,
  at              TEXT NOT NULL,
  reason          TEXT,
  taken           INTEGER NOT NULL DEFAULT 0
);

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

DROP TRIGGER credit_reserve_after_insert;
DROP TRIGGER credit_release_after_update;

-- Inserting a lot is the only grant primitive. Balance and ledger are updated in the
-- same SQLite statement transaction, and the source_ref uniqueness makes retries safe.
CREATE TRIGGER credit_lot_after_insert
AFTER INSERT ON credit_lot
WHEN NEW.remaining > 0
BEGIN
  INSERT OR IGNORE INTO credit_balance (user_id,balance,granted,updated)
  VALUES (NEW.user_id,0,NULL,NEW.created_at);
  UPDATE credit_balance
     SET balance=balance+NEW.remaining, updated=NEW.created_at
   WHERE user_id=NEW.user_id;
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.created_at,NEW.source,NEW.remaining,balance,NEW.source_ref
    FROM credit_balance WHERE user_id=NEW.user_id;
END;

-- A sweep expires all due lots for one user atomically before balance is displayed or
-- reserved. Repeating a sweep is harmless because expired lots have remaining=0.
CREATE TRIGGER credit_expire_after_insert
AFTER INSERT ON credit_expiry_sweep
WHEN EXISTS (
  SELECT 1 FROM credit_lot
   WHERE user_id=NEW.user_id AND remaining>0
     AND expires_at IS NOT NULL AND expires_at<=NEW.at
)
BEGIN
  UPDATE credit_balance
     SET balance=balance-(
       SELECT COALESCE(SUM(remaining),0) FROM credit_lot
        WHERE user_id=NEW.user_id AND remaining>0
          AND expires_at IS NOT NULL AND expires_at<=NEW.at
     ), updated=NEW.at
   WHERE user_id=NEW.user_id;
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.at,'expire',
         -COALESCE((SELECT SUM(remaining) FROM credit_lot
           WHERE user_id=NEW.user_id AND remaining>0
             AND expires_at IS NOT NULL AND expires_at<=NEW.at),0),
         balance,'scheduled-expiry'
    FROM credit_balance WHERE user_id=NEW.user_id;
  UPDATE credit_lot SET remaining=0
   WHERE user_id=NEW.user_id AND remaining>0
     AND expires_at IS NOT NULL AND expires_at<=NEW.at;
END;

CREATE TRIGGER credit_revoke_after_insert
AFTER INSERT ON credit_lot_revoke
WHEN EXISTS (
  SELECT 1 FROM credit_lot
   WHERE user_id=NEW.user_id AND payment_channel=NEW.payment_channel
     AND payment_ext_id=NEW.payment_ext_id AND remaining>0
)
BEGIN
  UPDATE credit_lot_revoke
     SET taken=(SELECT COALESCE(SUM(remaining),0) FROM credit_lot
                 WHERE user_id=NEW.user_id AND payment_channel=NEW.payment_channel
                   AND payment_ext_id=NEW.payment_ext_id AND remaining>0)
   WHERE request_id=NEW.request_id;
  UPDATE credit_balance
     SET balance=balance-(SELECT taken FROM credit_lot_revoke WHERE request_id=NEW.request_id),
         updated=NEW.at
   WHERE user_id=NEW.user_id;
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.at,'refund',-taken,balance,
         ('refund:' || NEW.payment_channel || ':' || NEW.payment_ext_id)
    FROM credit_lot_revoke r JOIN credit_balance b ON b.user_id=NEW.user_id
   WHERE r.request_id=NEW.request_id AND r.taken>0;
  UPDATE credit_lot SET remaining=0
   WHERE user_id=NEW.user_id AND payment_channel=NEW.payment_channel
     AND payment_ext_id=NEW.payment_ext_id AND remaining>0;
END;

-- One reservation INSERT conditionally debits the cached balance, allocates the exact
-- earliest-expiring lots, updates those lots and records the ledger before commit.
CREATE TRIGGER credit_reserve_after_insert
AFTER INSERT ON credit_reservation
WHEN NEW.state = 'pending'
BEGIN
  UPDATE credit_balance
     SET balance=balance-NEW.amount, updated=NEW.updated
   WHERE user_id=NEW.user_id AND balance>=NEW.amount
     AND (SELECT COALESCE(SUM(remaining),0) FROM credit_lot
           WHERE user_id=NEW.user_id AND remaining>0
             AND (expires_at IS NULL OR expires_at>NEW.at))>=NEW.amount
     AND NOT EXISTS (
       SELECT 1 FROM refund_request
        WHERE user_id=NEW.user_id AND status IN ('submitting','submitted')
     );
  UPDATE credit_reservation
     SET state=CASE WHEN changes()>0 THEN 'reserved' ELSE 'declined' END,
         reason=CASE WHEN changes()>0 THEN reason
                     WHEN EXISTS (SELECT 1 FROM refund_request
                                   WHERE user_id=NEW.user_id
                                     AND status IN ('submitting','submitted'))
                     THEN 'refund-pending' ELSE 'insufficient' END
   WHERE request_id=NEW.request_id;
  INSERT INTO credit_reservation_lot (request_id,lot_id,amount)
  SELECT NEW.request_id,id,MIN(remaining,NEW.amount-spent_before)
    FROM (
      SELECT id,remaining,
             COALESCE(SUM(remaining) OVER (
               ORDER BY (expires_at IS NULL),expires_at,id
               ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
             ),0) AS spent_before
        FROM credit_lot
       WHERE user_id=NEW.user_id AND remaining>0
         AND (expires_at IS NULL OR expires_at>NEW.at)
    ) ordered_lots
   WHERE spent_before<NEW.amount
     AND EXISTS (SELECT 1 FROM credit_reservation
                  WHERE request_id=NEW.request_id AND state='reserved');
  UPDATE credit_lot
     SET remaining=remaining-COALESCE((
       SELECT amount FROM credit_reservation_lot
        WHERE request_id=NEW.request_id AND lot_id=credit_lot.id
     ),0)
   WHERE id IN (SELECT lot_id FROM credit_reservation_lot
                 WHERE request_id=NEW.request_id);
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.at,NEW.action,-NEW.amount,balance,
         ('reserve:' || COALESCE(NEW.ref,''))
    FROM credit_balance
   WHERE user_id=NEW.user_id
     AND EXISTS (SELECT 1 FROM credit_reservation
                  WHERE request_id=NEW.request_id AND state='reserved');
END;

-- A failed, undelivered request restores the exact lots it consumed. The next lazy
-- expiry sweep removes any lot whose deadline elapsed while the request was running.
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

CREATE TABLE credit_schedule (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT    NOT NULL,
  payment_channel TEXT    NOT NULL,
  payment_ext_id  TEXT    NOT NULL,
  grant_index     INTEGER NOT NULL,
  due_at          TEXT    NOT NULL,
  credits         INTEGER NOT NULL CHECK (credits > 0),
  ttl_days        INTEGER NOT NULL CHECK (ttl_days > 0),
  status          TEXT    NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','granting','granted','canceled')),
  granted_at      TEXT,
  UNIQUE (payment_channel,payment_ext_id,grant_index)
);
CREATE INDEX credit_schedule_due ON credit_schedule (status,due_at,id);
CREATE INDEX credit_schedule_user ON credit_schedule (user_id,id DESC);

CREATE TABLE student_status (
  user_id          TEXT PRIMARY KEY,
  status           TEXT NOT NULL CHECK (status IN ('pending','verified','rejected','expired')),
  account_email    TEXT,
  school_email     TEXT,
  institution      TEXT,
  graduation_date  TEXT,
  basis             TEXT,
  submitted_at     TEXT NOT NULL,
  verified_at      TEXT,
  expires_at       TEXT,
  reviewed_by      TEXT,
  review_note      TEXT
);
CREATE INDEX student_status_queue ON student_status (status,submitted_at);

CREATE TABLE referral_code (
  code       TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE TABLE referral_attribution (
  invitee_user_id TEXT PRIMARY KEY,
  inviter_user_id TEXT NOT NULL,
  code            TEXT NOT NULL,
  accepted_at     TEXT NOT NULL,
  experienced_at  TEXT,
  CHECK (invitee_user_id<>inviter_user_id)
);
CREATE INDEX referral_attribution_inviter
  ON referral_attribution (inviter_user_id,accepted_at DESC);
CREATE TABLE referral_experience_slot (
  inviter_user_id TEXT NOT NULL,
  month           TEXT NOT NULL,
  slot            INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 10),
  invitee_user_id TEXT NOT NULL UNIQUE,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (inviter_user_id,month,slot)
);
CREATE TABLE referral_reward (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  invitee_user_id TEXT NOT NULL,
  inviter_user_id TEXT NOT NULL,
  payment_channel TEXT NOT NULL,
  payment_ext_id  TEXT NOT NULL,
  family          TEXT NOT NULL,
  invitee_credits INTEGER NOT NULL CHECK (invitee_credits > 0),
  inviter_credits INTEGER NOT NULL CHECK (inviter_credits > 0),
  due_at          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','granting','granted','canceled','capped')),
  settled_at      TEXT,
  UNIQUE (invitee_user_id),
  UNIQUE (payment_channel,payment_ext_id)
);
CREATE INDEX referral_reward_due ON referral_reward (status,due_at,id);
CREATE INDEX referral_reward_inviter ON referral_reward (inviter_user_id,settled_at);

CREATE TABLE referral_reward_slot (
  inviter_user_id TEXT NOT NULL,
  month           TEXT NOT NULL,
  slot            INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 5),
  reward_id       INTEGER NOT NULL UNIQUE,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (inviter_user_id,month,slot)
);

CREATE TABLE commerce_intent (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  sku           TEXT NOT NULL,
  channel       TEXT NOT NULL,
  signature     TEXT NOT NULL,
  context       TEXT,
  limit_key     TEXT UNIQUE,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  consumed_at   TEXT,
  consumed_ext_id TEXT
);
CREATE INDEX commerce_intent_user ON commerce_intent (user_id,created_at DESC);

CREATE UNIQUE INDEX payment_upgrade_parent
  ON payment (parent_payment_id) WHERE parent_payment_id IS NOT NULL;

CREATE TRIGGER payment_units_v1_insert
BEFORE INSERT ON payment WHEN NEW.units<>1
BEGIN
  SELECT RAISE(ABORT,'payment units must equal 1');
END;
CREATE TRIGGER payment_units_v1_update
BEFORE UPDATE OF units ON payment WHEN NEW.units<>1
BEGIN
  SELECT RAISE(ABORT,'payment units must equal 1');
END;

CREATE TABLE provider_subscription (
  channel         TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  sku             TEXT NOT NULL,
  customer_id     TEXT,
  status          TEXT NOT NULL DEFAULT 'active',
  period_end      TEXT,
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (channel,subscription_id)
);
CREATE INDEX provider_subscription_user
  ON provider_subscription (user_id,updated_at DESC);

-- Backfill any V0 Creem subscription so its next signed renewal can be bound to
-- the already-claimed account without trusting buyer-writable metadata.
UPDATE payment
   SET subscription_id=COALESCE(
         json_extract(raw,'$.object.subscription.id'),
         json_extract(raw,'$.data.object.subscription.id'),
         json_extract(raw,'$.object.id'),
         json_extract(raw,'$.data.object.id')
       ),
       customer_id=COALESCE(
         json_extract(raw,'$.object.customer.id'),
         json_extract(raw,'$.data.object.customer.id')
       ),
       period_end=COALESCE(
         json_extract(raw,'$.object.current_period_end_date'),
         json_extract(raw,'$.data.object.current_period_end_date'),
         datetime(COALESCE(claimed_at,at),'+31 days')
       )
 WHERE channel='creem' AND sku='legacy_month_v0' AND json_valid(raw);

INSERT OR IGNORE INTO provider_subscription
  (channel,subscription_id,user_id,sku,customer_id,status,period_end,updated_at)
SELECT 'creem',subscription_id,user_id,sku,customer_id,'active',period_end,
       COALESCE(claimed_at,at)
  FROM payment
 WHERE channel='creem' AND sku='legacy_month_v0' AND status='claimed'
   AND user_id IS NOT NULL AND subscription_id IS NOT NULL;

CREATE TABLE refund_request (
  id               TEXT PRIMARY KEY,
  payment_id       INTEGER NOT NULL UNIQUE,
  user_id          TEXT NOT NULL,
  requested_at     TEXT NOT NULL,
  reason           TEXT,
  issued_credits   INTEGER NOT NULL,
  consumed_credits INTEGER NOT NULL,
  status           TEXT NOT NULL
                   CHECK (status IN ('needs_review','submitting','submitted','approved','rejected','canceled')),
  provider_ref     TEXT,
  resolved_at      TEXT,
  resolution_note TEXT
);
CREATE INDEX refund_request_queue ON refund_request (status,requested_at);

CREATE TABLE upstream_cost_attribution_daily (
  day       TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  endpoint  TEXT NOT NULL,
  action    TEXT NOT NULL,
  service   TEXT NOT NULL,
  calls     INTEGER NOT NULL DEFAULT 0,
  credits   INTEGER NOT NULL DEFAULT 0,
  cny       REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (day,user_id,endpoint,action,service)
);
CREATE INDEX upstream_cost_attribution_by_day
  ON upstream_cost_attribution_daily (day);
