-- 按天、上游、模型与产品入口拆分真实采购成本。
-- 这是 spend_month 总账的可解释明细，不含用户标识或请求内容。
CREATE TABLE IF NOT EXISTS upstream_cost_daily (
  day         TEXT    NOT NULL,
  service     TEXT    NOT NULL,
  provider    TEXT    NOT NULL,
  model       TEXT    NOT NULL,
  endpoint    TEXT    NOT NULL,
  basis       TEXT    NOT NULL,
  unit        TEXT    NOT NULL,
  currency    TEXT    NOT NULL,
  calls       INTEGER NOT NULL DEFAULT 0,
  quantity    REAL    NOT NULL DEFAULT 0,
  cost_native REAL    NOT NULL DEFAULT 0,
  cny         REAL    NOT NULL DEFAULT 0,
  PRIMARY KEY (day, service, provider, model, endpoint, basis, unit, currency)
);

CREATE INDEX IF NOT EXISTS upstream_cost_by_day ON upstream_cost_daily (day);
