-- GR-BILLING-001: pre-use reservations and a non-negative balance invariant.
--
-- This migration intentionally fails at the INSERT below if production still
-- contains a negative balance. Reconcile those accounts and ledger rows first;
-- silently clamping them would destroy the audit trail.

CREATE TABLE credit_balance_next (
  user_id  TEXT PRIMARY KEY,
  balance  INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  granted  TEXT,
  updated  TEXT
);

INSERT INTO credit_balance_next (user_id,balance,granted,updated)
SELECT user_id,balance,granted,updated FROM credit_balance;

DROP TABLE credit_balance;
ALTER TABLE credit_balance_next RENAME TO credit_balance;

CREATE TABLE credit_reservation (
  request_id TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  action     TEXT    NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  state      TEXT    NOT NULL CHECK (state IN ('pending','reserved','settled','releasing','released','declined')),
  at         TEXT    NOT NULL,
  updated    TEXT    NOT NULL,
  reason     TEXT,
  ref        TEXT
);

CREATE INDEX reservation_by_user ON credit_reservation (user_id, at DESC);

CREATE TRIGGER credit_reserve_after_insert
AFTER INSERT ON credit_reservation
WHEN NEW.state = 'pending'
BEGIN
  UPDATE credit_balance
     SET balance = balance - NEW.amount, updated = NEW.updated
   WHERE user_id = NEW.user_id AND balance >= NEW.amount;
  UPDATE credit_reservation
     SET state = CASE WHEN changes() > 0 THEN 'reserved' ELSE 'declined' END,
         reason = CASE WHEN changes() > 0 THEN reason ELSE 'insufficient' END
   WHERE request_id = NEW.request_id;
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.at,NEW.action,-NEW.amount,b.balance,
         ('reserve:' || COALESCE(NEW.ref,''))
    FROM credit_balance b
    JOIN credit_reservation r ON r.request_id = NEW.request_id
   WHERE b.user_id = NEW.user_id AND r.state = 'reserved';
END;

CREATE TRIGGER credit_release_after_update
AFTER UPDATE OF state ON credit_reservation
WHEN OLD.state = 'reserved' AND NEW.state = 'released'
BEGIN
  UPDATE credit_balance
     SET balance = balance + NEW.amount, updated = NEW.updated
   WHERE user_id = NEW.user_id;
  INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref)
  SELECT NEW.user_id,NEW.updated,'release',NEW.amount,b.balance,
         (NEW.action || ':' || COALESCE(NEW.reason,'failed'))
    FROM credit_balance b
   WHERE b.user_id = NEW.user_id;
END;
