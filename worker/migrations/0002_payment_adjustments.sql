-- Track provider adjustment event IDs and cumulative integer minor-unit refunds.
CREATE TABLE payment_adjustment (
  channel TEXT NOT NULL,
  event_id TEXT NOT NULL,
  payment_ext_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  kind TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (channel,event_id)
);
CREATE INDEX payment_adjustment_by_order ON payment_adjustment (channel,payment_ext_id);
