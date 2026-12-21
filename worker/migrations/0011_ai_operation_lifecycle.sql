ALTER TABLE credit_ledger ADD COLUMN operation_id TEXT;
ALTER TABLE credit_ledger ADD COLUMN attempt INTEGER;
ALTER TABLE credit_ledger ADD COLUMN reservation_id TEXT;
ALTER TABLE credit_reservation ADD COLUMN operation_id TEXT;
ALTER TABLE credit_reservation ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
-- Rows which existed before this migration have already been debited by the
-- old reserve trigger. Runtime inserts billing_version=2 explicitly.
ALTER TABLE credit_reservation ADD COLUMN billing_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS reservation_by_operation
  ON credit_reservation (user_id,operation_id,attempt) WHERE operation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ai_operation (
  user_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  billing_operation_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  action TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running','settling','completed','failed','canceled')),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt > 0),
  result TEXT,
  result_valid INTEGER,
  -- settle = valid user-visible terminal result; hold = valid intermediate child;
  -- release = no valid terminal result. Recovery must never infer this from HTTP state.
  billing_action TEXT CHECK (billing_action IN ('settle','hold','release')),
  content_type TEXT,
  error TEXT,
  reservation_id TEXT,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id,operation_id)
);
CREATE INDEX IF NOT EXISTS ai_operation_recovery ON ai_operation (state,updated);
CREATE INDEX IF NOT EXISTS ai_operation_by_billing ON ai_operation (user_id,billing_operation_id,created);

CREATE TABLE IF NOT EXISTS ai_user_operation (
  user_id TEXT NOT NULL,
  user_operation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('agent','jd','resume_vision','job','live')),
  state TEXT NOT NULL CHECK (state IN ('running','completed','failed','canceled')),
  terminal_operation_id TEXT,
  expected_steps INTEGER CHECK (expected_steps BETWEEN 1 AND 12),
  billing_exempt INTEGER NOT NULL DEFAULT 0 CHECK (billing_exempt IN (0,1)),
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id,user_operation_id)
);
CREATE INDEX IF NOT EXISTS ai_user_operation_recovery ON ai_user_operation (state,updated);

CREATE TABLE IF NOT EXISTS ai_operation_cancel_intent (
  user_id TEXT NOT NULL,
  user_operation_id TEXT NOT NULL,
  created TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id,user_operation_id)
);
CREATE INDEX IF NOT EXISTS ai_operation_cancel_intent_cleanup
  ON ai_operation_cancel_intent (expires_at);

CREATE TABLE IF NOT EXISTS credit_reservation_component (
  request_id TEXT NOT NULL,operation_id TEXT NOT NULL,operation_attempt INTEGER NOT NULL,
  action TEXT NOT NULL,amount INTEGER NOT NULL CHECK (amount>0),
  state TEXT NOT NULL CHECK (state IN ('pending','reserved','declined')),at TEXT NOT NULL,reason TEXT,
  PRIMARY KEY (request_id,operation_id)
);
CREATE TABLE IF NOT EXISTS credit_reservation_component_lot (
  request_id TEXT NOT NULL,operation_id TEXT NOT NULL,operation_attempt INTEGER NOT NULL,
  lot_id INTEGER NOT NULL,amount INTEGER NOT NULL CHECK (amount>0),
  PRIMARY KEY (request_id,operation_id,operation_attempt,lot_id)
);

CREATE TRIGGER IF NOT EXISTS credit_reservation_component_after_insert
AFTER INSERT ON credit_reservation_component WHEN NEW.state='pending'
BEGIN
  UPDATE credit_balance SET balance=balance-NEW.amount,updated=NEW.at
   WHERE user_id=(SELECT user_id FROM credit_reservation WHERE request_id=NEW.request_id)
     AND balance>=NEW.amount AND (SELECT COALESCE(SUM(remaining),0) FROM credit_lot
       WHERE user_id=(SELECT user_id FROM credit_reservation WHERE request_id=NEW.request_id)
         AND remaining>0 AND (expires_at IS NULL OR expires_at>NEW.at))>=NEW.amount
     AND NOT EXISTS (SELECT 1 FROM refund_request WHERE user_id=(
       SELECT user_id FROM credit_reservation WHERE request_id=NEW.request_id
     ) AND status IN ('submitting','submitted'));
  UPDATE credit_reservation_component
   SET state=CASE WHEN changes()>0 THEN 'reserved' ELSE 'declined' END,
       reason=CASE WHEN changes()>0 THEN reason ELSE 'insufficient' END
   WHERE request_id=NEW.request_id AND operation_id=NEW.operation_id
     AND operation_attempt=NEW.operation_attempt;
  INSERT INTO credit_reservation_component_lot
    (request_id,operation_id,operation_attempt,lot_id,amount)
  SELECT NEW.request_id,NEW.operation_id,NEW.operation_attempt,id,
         MIN(remaining,NEW.amount-spent_before)
  FROM (SELECT id,remaining,COALESCE(SUM(remaining) OVER (
    ORDER BY (expires_at IS NULL),expires_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
  ),0) AS spent_before FROM credit_lot
    WHERE user_id=(SELECT user_id FROM credit_reservation WHERE request_id=NEW.request_id)
      AND remaining>0 AND (expires_at IS NULL OR expires_at>NEW.at)) ordered_lots
  WHERE spent_before<NEW.amount AND EXISTS (SELECT 1 FROM credit_reservation_component
    WHERE request_id=NEW.request_id AND operation_id=NEW.operation_id
      AND operation_attempt=NEW.operation_attempt AND state='reserved');
  UPDATE credit_lot SET remaining=remaining-COALESCE((SELECT amount
    FROM credit_reservation_component_lot c WHERE c.request_id=NEW.request_id
      AND c.operation_id=NEW.operation_id AND c.operation_attempt=NEW.operation_attempt
      AND c.lot_id=credit_lot.id),0)
  WHERE id IN (SELECT lot_id FROM credit_reservation_component_lot
    WHERE request_id=NEW.request_id AND operation_id=NEW.operation_id
      AND operation_attempt=NEW.operation_attempt);
  INSERT INTO credit_reservation_lot (request_id,lot_id,amount)
  SELECT request_id,lot_id,amount FROM credit_reservation_component_lot
   WHERE request_id=NEW.request_id AND operation_id=NEW.operation_id
     AND operation_attempt=NEW.operation_attempt
  ON CONFLICT(request_id,lot_id) DO UPDATE SET amount=amount+excluded.amount;
  UPDATE credit_reservation SET amount=amount+NEW.amount,updated=NEW.at
   WHERE request_id=NEW.request_id AND state='reserved' AND EXISTS (
     SELECT 1 FROM credit_reservation_component WHERE request_id=NEW.request_id
       AND operation_id=NEW.operation_id AND operation_attempt=NEW.operation_attempt
       AND state='reserved');
END;

CREATE TABLE IF NOT EXISTS assistant_tool_receipt (
  user_id TEXT NOT NULL,
  turn_id TEXT NOT NULL,
  call_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  args_hash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running','prepared','completed','failed','canceled')),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt > 0),
  lease_owner TEXT NOT NULL,
  lease_expires_at TEXT NOT NULL,
  result TEXT,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id,turn_id,call_id)
);
CREATE INDEX IF NOT EXISTS assistant_tool_receipt_cleanup ON assistant_tool_receipt (expires_at);
CREATE INDEX IF NOT EXISTS assistant_tool_receipt_recovery
  ON assistant_tool_receipt (state,lease_expires_at);

DROP TRIGGER IF EXISTS credit_reserve_after_insert;
CREATE TRIGGER credit_reserve_after_insert
AFTER INSERT ON credit_reservation
WHEN NEW.state = 'pending'
BEGIN
  UPDATE credit_balance
     SET balance = balance - NEW.amount, updated = NEW.updated
   WHERE user_id = NEW.user_id AND balance >= NEW.amount
     AND (SELECT COALESCE(SUM(remaining),0) FROM credit_lot
           WHERE user_id=NEW.user_id AND remaining>0
             AND (expires_at IS NULL OR expires_at>NEW.at))>=NEW.amount
     AND NOT EXISTS (
       SELECT 1 FROM refund_request
        WHERE user_id=NEW.user_id AND status IN ('submitting','submitted')
     );
  UPDATE credit_reservation
     SET state = CASE WHEN changes() > 0 THEN 'reserved' ELSE 'declined' END,
         reason = CASE WHEN changes() > 0 THEN reason
                       WHEN EXISTS (SELECT 1 FROM refund_request
                                     WHERE user_id=NEW.user_id
                                       AND status IN ('submitting','submitted'))
                       THEN 'refund-pending' ELSE 'insufficient' END
   WHERE request_id = NEW.request_id;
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
END;

CREATE TRIGGER IF NOT EXISTS credit_settle_after_update
AFTER UPDATE OF state ON credit_reservation
WHEN OLD.state = 'reserved' AND NEW.state = 'settled' AND NEW.billing_version = 2
BEGIN
  INSERT INTO credit_ledger
    (user_id,at,action,amount,balance_after,ref,operation_id,attempt,reservation_id)
  SELECT NEW.user_id,NEW.updated,NEW.action,-NEW.amount,b.balance,
         ('settle:' || COALESCE(NEW.ref,'')),NEW.operation_id,NEW.attempt,NEW.request_id
    FROM credit_balance b WHERE b.user_id=NEW.user_id;
END;

DROP TRIGGER IF EXISTS credit_release_after_update;
CREATE TRIGGER credit_release_after_update
AFTER UPDATE OF state ON credit_reservation
WHEN OLD.state = 'reserved' AND NEW.state = 'released'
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
     SET balance = balance + COALESCE((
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
     ),0), updated = NEW.updated
   WHERE user_id = NEW.user_id;
  INSERT INTO credit_ledger
    (user_id,at,action,amount,balance_after,ref,operation_id,attempt,reservation_id)
  SELECT NEW.user_id,NEW.updated,'release',NEW.amount,b.balance,
         ('release:' || COALESCE(NEW.ref,'')),NEW.operation_id,NEW.attempt,NEW.request_id
    FROM credit_balance b
   WHERE b.user_id=NEW.user_id AND NEW.billing_version=1;
END;
