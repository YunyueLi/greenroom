-- greenroom cloud worker — metering & entitlement (Cloudflare D1 / SQLite)
-- Apply:  npx wrangler d1 execute greenroom-meter --remote --file=schema.sql
-- Re-runnable (IF NOT EXISTS).

-- Per-user, per-day, per-endpoint usage. calls = the gate currency (legible free limits);
-- tok_in / tok_out = real model token usage (cost truth + future usage-based billing).
CREATE TABLE IF NOT EXISTS usage (
  user_id  TEXT    NOT NULL,
  day      TEXT    NOT NULL,            -- YYYY-MM-DD (UTC)
  endpoint TEXT    NOT NULL,            -- answer | setup | mock
  calls    INTEGER NOT NULL DEFAULT 0,
  tok_in   INTEGER NOT NULL DEFAULT 0,
  tok_out  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, endpoint)
);
CREATE INDEX IF NOT EXISTS usage_by_day ON usage (day);

-- Tier per user. Default everyone is 'free' (no row needed). A paid Pass writes one row.
CREATE TABLE IF NOT EXISTS entitlement (
  user_id TEXT PRIMARY KEY,
  tier    TEXT NOT NULL DEFAULT 'free', -- free | month | annual | pass | unlimited
  expires TEXT,                          -- YYYY-MM-DD; NULL = never expires
  note    TEXT,
  plan    TEXT,
  provider TEXT,
  subscription_id TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  updated TEXT
);

-- ---------------------------------------------------------------------------
-- credits
--
-- Why a second currency next to `usage`: `usage` counts calls per endpoint,
-- which cannot express "one tailored resume costs 25 and one chat turn costs 1".
-- Credits are the user-facing unit; `usage` stays as the raw cost truth.
--
-- The balance is authoritative here, on the server. A client-side balance is
-- not a balance. Every mutation writes a ledger row in the same batch, so
-- "where did my credits go" always has an answer.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS credit_balance (
  user_id  TEXT PRIMARY KEY,
  balance  INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  -- Last monthly free top-up applied, YYYY-MM. Keeps the grant idempotent when
  -- several requests land in the same second.
  granted  TEXT,
  updated  TEXT
);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT    NOT NULL,
  at            TEXT    NOT NULL,        -- ISO 8601 UTC
  action        TEXT    NOT NULL,        -- chat | chat_tools | tailor | mock | live | ... | grant | topup
  amount        INTEGER NOT NULL,        -- negative = spent, positive = granted/bought
  balance_after INTEGER NOT NULL,
  ref           TEXT,                    -- free-form: model name, opportunity id, order id
  operation_id  TEXT,
  attempt       INTEGER,
  reservation_id TEXT
);
CREATE INDEX IF NOT EXISTS ledger_by_user ON credit_ledger (user_id, id DESC);

-- Every paid upstream request reserves its fixed server-owned price before the
-- request leaves the Worker. request_id is the idempotency boundary; state makes
-- success, cancellation and failure explicit instead of inferring them from a
-- missing post-charge callback.
CREATE TABLE IF NOT EXISTS credit_reservation (
  request_id TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  action     TEXT    NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  state      TEXT    NOT NULL CHECK (state IN ('pending','reserved','settled','releasing','released','declined')),
  at         TEXT    NOT NULL,
  updated    TEXT    NOT NULL,
  reason     TEXT,
  ref        TEXT,
  operation_id TEXT,
  attempt    INTEGER NOT NULL DEFAULT 1,
  billing_version INTEGER NOT NULL DEFAULT 2 CHECK (billing_version IN (1,2))
);
CREATE INDEX IF NOT EXISTS reservation_by_user ON credit_reservation (user_id, at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS reservation_by_operation
  ON credit_reservation (user_id,operation_id,attempt) WHERE operation_id IS NOT NULL;

-- One durable business operation owns HTTP retries, model attempts and the
-- reservation that settles it. Full prompts/model output never enter this
-- operational table; only a digest and fixed-shape, content-free summary do.
CREATE TABLE IF NOT EXISTS ai_operation (
  user_id       TEXT NOT NULL,
  operation_id  TEXT NOT NULL,
  billing_operation_id TEXT NOT NULL,
  endpoint      TEXT NOT NULL,
  action        TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  state         TEXT NOT NULL CHECK (state IN ('running','settling','completed','failed','canceled')),
  attempt       INTEGER NOT NULL DEFAULT 1 CHECK (attempt > 0),
  result_hash   TEXT,
  result_summary TEXT,
  result_valid  INTEGER,
  billing_action TEXT CHECK (billing_action IN ('settle','hold','release')),
  content_type  TEXT,
  error         TEXT,
  reservation_id TEXT,
  created       TEXT NOT NULL,
  updated       TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  PRIMARY KEY (user_id,operation_id)
);
CREATE INDEX IF NOT EXISTS ai_operation_recovery ON ai_operation (state,updated);
CREATE INDEX IF NOT EXISTS ai_operation_by_billing ON ai_operation (user_id,billing_operation_id,created);

-- Explicit parent workflow. A child operation_id may differ from the billing
-- identity only while this server-owned parent is running.
CREATE TABLE IF NOT EXISTS ai_user_operation (
  user_id          TEXT NOT NULL,
  user_operation_id TEXT NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('agent','jd','resume_vision','job','live')),
  state            TEXT NOT NULL CHECK (state IN ('running','completed','failed','canceled')),
  terminal_operation_id TEXT,
  expected_steps INTEGER CHECK (expected_steps BETWEEN 1 AND 12),
  billing_exempt INTEGER NOT NULL DEFAULT 0 CHECK (billing_exempt IN (0,1)),
  created          TEXT NOT NULL,
  updated          TEXT NOT NULL,
  expires_at       TEXT NOT NULL,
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

-- Each logical paid child contributes at most once to the parent reservation.
-- Retries remain visible on ai_operation.attempt but reuse this component, so a
-- lost response or invalid first attempt cannot charge the published action twice.
CREATE TABLE IF NOT EXISTS credit_reservation_component (
  request_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  operation_attempt INTEGER NOT NULL,
  action TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  state TEXT NOT NULL CHECK (state IN ('pending','reserved','declined')),
  at TEXT NOT NULL,
  reason TEXT,
  PRIMARY KEY (request_id,operation_id)
);
CREATE TABLE IF NOT EXISTS credit_reservation_component_lot (
  request_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  operation_attempt INTEGER NOT NULL,
  lot_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  PRIMARY KEY (request_id,operation_id,operation_attempt,lot_id)
);

CREATE TRIGGER IF NOT EXISTS credit_reservation_component_after_insert
AFTER INSERT ON credit_reservation_component
WHEN NEW.state='pending'
BEGIN
  UPDATE credit_balance
     SET balance=balance-NEW.amount,updated=NEW.at
   WHERE user_id=(SELECT user_id FROM credit_reservation WHERE request_id=NEW.request_id)
     AND balance>=NEW.amount
     AND (SELECT COALESCE(SUM(remaining),0) FROM credit_lot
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
    FROM (
      SELECT id,remaining,COALESCE(SUM(remaining) OVER (
        ORDER BY (expires_at IS NULL),expires_at,id
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ),0) AS spent_before
      FROM credit_lot
      WHERE user_id=(SELECT user_id FROM credit_reservation WHERE request_id=NEW.request_id)
        AND remaining>0 AND (expires_at IS NULL OR expires_at>NEW.at)
    ) ordered_lots
   WHERE spent_before<NEW.amount AND EXISTS (
     SELECT 1 FROM credit_reservation_component WHERE request_id=NEW.request_id
       AND operation_id=NEW.operation_id AND operation_attempt=NEW.operation_attempt
       AND state='reserved'
   );
  UPDATE credit_lot SET remaining=remaining-COALESCE((
    SELECT amount FROM credit_reservation_component_lot c
    WHERE c.request_id=NEW.request_id AND c.operation_id=NEW.operation_id
      AND c.operation_attempt=NEW.operation_attempt AND c.lot_id=credit_lot.id
  ),0) WHERE id IN (SELECT lot_id FROM credit_reservation_component_lot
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
       AND state='reserved'
   );
END;

-- Browser tools execute against the signed-in workspace, but their claim and
-- terminal receipt are server-owned so refreshes, retries and other tabs cannot
-- repeat the same side effect. Result bodies stay in the authorised browser
-- workspace; D1 keeps only a digest and fixed outcome summary.
CREATE TABLE IF NOT EXISTS assistant_tool_receipt (
  user_id    TEXT NOT NULL,
  turn_id    TEXT NOT NULL,
  user_operation_id TEXT NOT NULL DEFAULT '',
  call_id    TEXT NOT NULL,
  tool_name  TEXT NOT NULL,
  args_hash  TEXT NOT NULL,
  state      TEXT NOT NULL CHECK (state IN ('running','prepared','completed','failed','canceled')),
  attempt    INTEGER NOT NULL DEFAULT 1 CHECK (attempt > 0),
  lease_owner TEXT NOT NULL,
  lease_expires_at TEXT NOT NULL,
  result_hash TEXT,
  result_summary TEXT,
  created    TEXT NOT NULL,
  updated    TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id,turn_id,call_id)
);
CREATE INDEX IF NOT EXISTS assistant_tool_receipt_cleanup ON assistant_tool_receipt (expires_at);
CREATE INDEX IF NOT EXISTS assistant_tool_receipt_recovery
  ON assistant_tool_receipt (state,lease_expires_at);
CREATE INDEX IF NOT EXISTS assistant_tool_receipt_by_parent
  ON assistant_tool_receipt (user_id,user_operation_id,state);
CREATE UNIQUE INDEX IF NOT EXISTS assistant_tool_receipt_by_effect
  ON assistant_tool_receipt (user_id,turn_id,tool_name,args_hash);

-- Each credit source is a separate lot. This is what makes expiry, rollover,
-- earliest-expiry-first spending and order-scoped refunds auditable.
CREATE TABLE IF NOT EXISTS credit_lot (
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
CREATE INDEX IF NOT EXISTS credit_lot_spend_order
  ON credit_lot (user_id, remaining, expires_at, id);
CREATE INDEX IF NOT EXISTS credit_lot_by_payment
  ON credit_lot (payment_channel, payment_ext_id, id);

CREATE TABLE IF NOT EXISTS credit_reservation_lot (
  request_id TEXT    NOT NULL,
  lot_id     INTEGER NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  PRIMARY KEY (request_id, lot_id)
);
CREATE INDEX IF NOT EXISTS credit_reservation_lot_by_lot
  ON credit_reservation_lot (lot_id, request_id);

CREATE TABLE IF NOT EXISTS credit_expiry_sweep (
  request_id TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS credit_expiry_sweep_by_user
  ON credit_expiry_sweep (user_id, at DESC);

CREATE TABLE IF NOT EXISTS credit_lot_revoke (
  request_id      TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  payment_channel TEXT NOT NULL,
  payment_ext_id  TEXT NOT NULL,
  at              TEXT NOT NULL,
  reason          TEXT,
  taken           INTEGER NOT NULL DEFAULT 0
);

-- A refund tombstone is permanent for one provider payment. Any delayed worker
-- that tries to create a new lot after the refund must become a no-op; otherwise
-- a schedule or referral retry can recreate value that the refund already removed.
CREATE TRIGGER IF NOT EXISTS credit_lot_block_revoked_payment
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

CREATE TRIGGER IF NOT EXISTS credit_lot_after_insert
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

CREATE TRIGGER IF NOT EXISTS credit_expire_after_insert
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

CREATE TRIGGER IF NOT EXISTS credit_revoke_after_insert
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

CREATE TRIGGER IF NOT EXISTS credit_reserve_after_insert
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

CREATE TRIGGER IF NOT EXISTS credit_release_after_update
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
  -- v1 reservations already wrote the debit ledger at reserve time. A v1
  -- release must therefore write the compensating credit; v2 never writes at
  -- reserve time and is restored only through balance/lot state above.
  INSERT INTO credit_ledger
    (user_id,at,action,amount,balance_after,ref,operation_id,attempt,reservation_id)
  SELECT NEW.user_id,NEW.updated,'release',NEW.amount,b.balance,
         ('release:' || COALESCE(NEW.ref,'')),NEW.operation_id,NEW.attempt,NEW.request_id
    FROM credit_balance b
   WHERE b.user_id=NEW.user_id AND NEW.billing_version=1;
END;

CREATE TABLE IF NOT EXISTS credit_schedule (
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
CREATE INDEX IF NOT EXISTS credit_schedule_due ON credit_schedule (status,due_at,id);
CREATE INDEX IF NOT EXISTS credit_schedule_user ON credit_schedule (user_id,id DESC);

-- ---------------------------------------------------------------------------
-- 全站花费封顶
--
-- 为什么要有这张表：免费额度是按账号发的，一个账号大约值一块钱模型费——单价不高，
-- 但没有上限。一千个账号就是一千块，被脚本刷号就没有底。一人公司不能背一笔没有
-- 上限的支出。
--
-- 这张表把「这个月一共花了多少真钱」记下来（按 token 单价折算，不是按 credits），
-- 超过 FREE_BUDGET_CNY 就停发免费额度、暂停免费用户；已经付过钱的照常跑。
-- 于是最坏情况变成每月一条固定支出，金额由你定。
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS spend_month (
  month TEXT PRIMARY KEY,                -- YYYY-MM (UTC)
  cny   REAL    NOT NULL DEFAULT 0,      -- 模型 + ASR 上游花费，统一折人民币
  calls INTEGER NOT NULL DEFAULT 0
);

-- 可对账的上游成本明细。spend_month 继续是封顶判定的快速总账；
-- 这张表按天、服务、模型和产品入口聚合，专供管理员看趋势与拆分。
-- 不存 user_id 或请求正文：成本看板不需要复制一份用户活动轨迹。
CREATE TABLE IF NOT EXISTS upstream_cost_daily (
  day         TEXT    NOT NULL,          -- YYYY-MM-DD (UTC)
  service     TEXT    NOT NULL,          -- openrouter | dashscope | model
  provider    TEXT    NOT NULL,          -- 实际承载方，无上报时为服务名
  model       TEXT    NOT NULL,
  endpoint    TEXT    NOT NULL,          -- model | gen | agent | answer | mock | vision | listen
  basis       TEXT    NOT NULL,          -- reported | estimated
  unit        TEXT    NOT NULL,          -- token | second
  currency    TEXT    NOT NULL,          -- USD | CNY
  calls       INTEGER NOT NULL DEFAULT 0,
  quantity    REAL    NOT NULL DEFAULT 0,
  cost_native REAL    NOT NULL DEFAULT 0,
  cny         REAL    NOT NULL DEFAULT 0,
  PRIMARY KEY (day, service, provider, model, endpoint, basis, unit, currency)
);
CREATE INDEX IF NOT EXISTS upstream_cost_by_day ON upstream_cost_daily (day);

-- ---------------------------------------------------------------------------
-- 邀请码
--
-- 发免费额度的前提。默认不要求（INVITE_REQUIRED=0），要收紧放行节奏时打开：
-- 没兑过码的账号照样能注册、能登录，只是不发免费额度。
-- 挡的是刷号——注册再容易，拿不到额度就没有可刷的东西。
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invite_code (
  code     TEXT PRIMARY KEY,
  note     TEXT,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used     INTEGER NOT NULL DEFAULT 0,
  expires  TEXT                          -- YYYY-MM-DD；NULL = 不过期
);
CREATE TABLE IF NOT EXISTS invited (
  user_id TEXT PRIMARY KEY,
  code    TEXT NOT NULL,
  at      TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- 付款
--
-- 每一笔核验过的付款一行，不论从哪个渠道来。这张表存在的理由有三个，缺一个都
-- 会在真收钱之后咬人：
--
--   1. 幂等。UNIQUE (channel, ext_id) 防止重投与并发通知重复开通。
--   2. 履约。签名结账意图绑定买家账号；订单从已核验付款转为已开通。
--      历史未绑定记录保留，不提供公开订单号认领入口。
--   3. 凭据。退款、投诉、开通没生效，事后能翻的只有 raw 里那份原始回调。
--
-- 这张表不存卡号、不存任何持卡人数据——结算页永远在渠道那边，我们站上没有支付
-- 表单，所以这里最敏感的字段就是买家邮箱。
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  channel    TEXT    NOT NULL,           -- provider channel; historical values are retained
  ext_id     TEXT    NOT NULL,           -- 渠道侧订单标识，历史值保持不变
  sku        TEXT    NOT NULL,           -- topup | pass | month
  units      INTEGER NOT NULL DEFAULT 1
             CHECK (units BETWEEN 1 AND 24), -- 和运行时同界，防止发放/退款解释不一致
  amount     REAL,                       -- 渠道结算金额，原币
  currency   TEXT,                       -- CNY | USD
  email      TEXT,                       -- 渠道给的买家邮箱，可能为空
  user_id    TEXT,                       -- 兑给了哪个账号；NULL = 还没兑
  status     TEXT    NOT NULL,           -- paid（钱到了，未兑）| claimed（已开通）| refunded
  raw        TEXT,                       -- 原始回调，出问题时唯一的凭据
  at         TEXT    NOT NULL,
  claimed_at TEXT,
  customer_id TEXT,
  subscription_id TEXT,
  period_start TEXT,
  period_end TEXT,
  intent_id TEXT,
  parent_payment_id INTEGER,
  gross_minor INTEGER,
  tax_minor INTEGER,
  fee_minor INTEGER,
  fee_basis TEXT,
  country TEXT,
  UNIQUE (channel, ext_id)
);
CREATE INDEX IF NOT EXISTS payment_by_user ON payment (user_id, id DESC);
CREATE INDEX IF NOT EXISTS payment_open ON payment (status, id DESC);
CREATE TRIGGER IF NOT EXISTS payment_units_v1_insert
BEFORE INSERT ON payment WHEN NEW.units<>1
BEGIN
  SELECT RAISE(ABORT,'payment units must equal 1');
END;
CREATE TRIGGER IF NOT EXISTS payment_units_v1_update
BEFORE UPDATE OF units ON payment WHEN NEW.units<>1
BEGIN
  SELECT RAISE(ABORT,'payment units must equal 1');
END;

CREATE TABLE IF NOT EXISTS payment_adjustment (
  channel        TEXT    NOT NULL,
  event_id       TEXT    NOT NULL,
  payment_ext_id TEXT    NOT NULL,
  amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
  kind           TEXT    NOT NULL,
  at             TEXT    NOT NULL,
  PRIMARY KEY (channel,event_id)
);
CREATE INDEX IF NOT EXISTS payment_adjustment_by_order
  ON payment_adjustment (channel,payment_ext_id);

CREATE TABLE IF NOT EXISTS student_status (
  user_id                    TEXT PRIMARY KEY,
  status                     TEXT NOT NULL CHECK (status IN ('pending','verified','rejected','expired')),
  account_email              TEXT, -- legacy column; kept NULL, recipient is resolved from Auth at send time
  school_email               TEXT,
  institution                TEXT,
  graduation_date            TEXT,
  basis                      TEXT,
  submitted_at               TEXT NOT NULL,
  verified_at                TEXT,
  expires_at                 TEXT,
  reviewed_by                TEXT,
  review_note                TEXT,
  applicant_type             TEXT CHECK (applicant_type IS NULL OR applicant_type IN ('current','recent_graduate')),
  institution_source         TEXT,
  institution_id             TEXT,
  institution_country        TEXT,
  institution_locality       TEXT,
  institution_domains        TEXT,
  enrollment_start_month     TEXT,
  expected_graduation_month  TEXT,
  graduation_month           TEXT,
  verification_method        TEXT CHECK (verification_method IS NULL OR verification_method IN ('chsi','document','provider')),
  verification_step          TEXT,
  school_email_hash          TEXT,
  school_email_domain        TEXT,
  school_email_masked        TEXT,
  school_email_verified_at   TEXT,
  evidence_count             INTEGER NOT NULL DEFAULT 0 CHECK (evidence_count>=0),
  submission_id              TEXT
);
CREATE INDEX IF NOT EXISTS student_status_queue ON student_status (status,submitted_at);

/* 学校邮箱 OTP 用于确认用户可访问与所选院校匹配的邮箱。境外 provider 流程在
   服务端重算资格后可自动开通；材料流程仍进入复核。明文邮箱只存在于发送调用的
   内存中；数据库保存 HMAC、域名与掩码。验证码只保存 HMAC，10 分钟过期。 */
CREATE TABLE IF NOT EXISTS student_email_challenge (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  submission_id TEXT,
  email_hash    TEXT NOT NULL,
  email_domain  TEXT NOT NULL,
  email_masked  TEXT NOT NULL,
  code_hash     TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  sent_at       TEXT,
  expires_at    TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 6),
  consumed_at   TEXT,
  consume_token TEXT
);
CREATE INDEX IF NOT EXISTS student_email_challenge_rate_user
  ON student_email_challenge (user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS student_email_challenge_rate_email
  ON student_email_challenge (email_hash,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS student_email_challenge_consume_token
  ON student_email_challenge (consume_token) WHERE consume_token IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS student_email_challenge_submission_guard
BEFORE INSERT ON student_email_challenge
WHEN NEW.submission_id IS NULL OR NOT EXISTS (
  SELECT 1 FROM student_status
   WHERE user_id=NEW.user_id AND submission_id=NEW.submission_id AND status='pending'
)
BEGIN
  SELECT RAISE(ABORT,'student-email-stale-submission');
END;
CREATE TRIGGER IF NOT EXISTS student_email_challenge_rate_limit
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

/* 材料本体只放私有 R2；D1 保存不可逆指纹与生命周期。学信网验证码使用 AES-GCM
   加密，仅管理员核验时解密，审核后 7 天清除；未审核材料最长保留 30 天。 */
CREATE TABLE IF NOT EXISTS student_evidence (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,
  submission_id  TEXT,
  kind           TEXT NOT NULL CHECK (kind IN ('chsi_code','document','provider_result')),
  object_key     TEXT,
  content_type   TEXT,
  size_bytes     INTEGER CHECK (size_bytes IS NULL OR size_bytes>0),
  sha256         TEXT,
  secret_cipher  TEXT,
  secret_hash    TEXT,
  created_at     TEXT NOT NULL,
  reviewed_at    TEXT,
  delete_after   TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX IF NOT EXISTS student_evidence_user ON student_evidence (user_id,created_at);
CREATE INDEX IF NOT EXISTS student_evidence_cleanup ON student_evidence (deleted_at,delete_after);
CREATE UNIQUE INDEX IF NOT EXISTS student_evidence_secret_hash ON student_evidence (secret_hash)
  WHERE secret_hash IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS student_evidence_sha256 ON student_evidence (sha256)
  WHERE sha256 IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS student_evidence_submission
  ON student_evidence (user_id,submission_id,deleted_at,created_at);
CREATE TRIGGER IF NOT EXISTS student_evidence_submission_guard
BEFORE INSERT ON student_evidence
WHEN NEW.submission_id IS NULL OR NOT EXISTS (
  SELECT 1 FROM student_status
   WHERE user_id=NEW.user_id AND submission_id=NEW.submission_id AND status='pending'
)
BEGIN
  SELECT RAISE(ABORT,'student-evidence-stale-submission');
END;
CREATE TRIGGER IF NOT EXISTS student_evidence_document_limit
BEFORE INSERT ON student_evidence
WHEN NEW.kind='document' AND NEW.deleted_at IS NULL AND (
  SELECT COUNT(*) FROM student_evidence
   WHERE user_id=NEW.user_id AND submission_id=NEW.submission_id
     AND kind='document' AND deleted_at IS NULL
)>=3
BEGIN
  SELECT RAISE(ABORT,'student-evidence-limit');
END;

CREATE TABLE IF NOT EXISTS student_verification_audit (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  TEXT NOT NULL,
  event    TEXT NOT NULL,
  actor    TEXT,
  detail   TEXT,
  at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS student_verification_audit_user
  ON student_verification_audit (user_id,at DESC);

/* 自动核验只在这里保存编排状态与有限原因码。学信网报告正文、截图和个人字段不得
   写入 D1；加密在线验证码仍由 student_evidence 的保留期统一管理。 */
CREATE TABLE IF NOT EXISTS student_verification_job (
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
CREATE INDEX IF NOT EXISTS student_verification_job_queue
  ON student_verification_job (status,next_attempt_at,lease_until,created_at);
CREATE INDEX IF NOT EXISTS student_verification_job_manual
  ON student_verification_job (status,review_deadline,admin_notified_at,overdue_notified_at);
CREATE INDEX IF NOT EXISTS student_verification_job_user
  ON student_verification_job (user_id,created_at DESC);

/* 学生资格申请与审核结果邮件使用持久化发送队列。每次申请的三个公开状态各只允许
   一封；发送失败可重试，旧申请被新申请替代后停止发送。 */
CREATE TABLE IF NOT EXISTS student_verification_notice (
  id              TEXT PRIMARY KEY,
  submission_id   TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN (
                    'application_submitted','application_verified','application_rejected'
                  )),
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                    'pending','sending','sent','failed','canceled'
                  )),
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
  lease_until     TEXT,
  next_attempt_at TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  sent_at         TEXT,
  last_error      TEXT,
  UNIQUE (submission_id,kind)
);
CREATE INDEX IF NOT EXISTS student_verification_notice_queue
  ON student_verification_notice (status,next_attempt_at,lease_until,created_at);
CREATE INDEX IF NOT EXISTS student_verification_notice_user
  ON student_verification_notice (user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS referral_code (
  code        TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL,
  disabled_at TEXT
);
CREATE TABLE IF NOT EXISTS referral_attribution (
  invitee_user_id TEXT PRIMARY KEY,
  inviter_user_id TEXT NOT NULL,
  code            TEXT NOT NULL,
  accepted_at     TEXT NOT NULL,
  experienced_at  TEXT,
  CHECK (invitee_user_id<>inviter_user_id)
);
CREATE INDEX IF NOT EXISTS referral_attribution_inviter
  ON referral_attribution (inviter_user_id,accepted_at DESC);
CREATE TABLE IF NOT EXISTS referral_experience_slot (
  inviter_user_id TEXT NOT NULL,
  month           TEXT NOT NULL,
  slot            INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 10),
  invitee_user_id TEXT NOT NULL UNIQUE,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (inviter_user_id,month,slot)
);
CREATE TABLE IF NOT EXISTS referral_reward (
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
CREATE INDEX IF NOT EXISTS referral_reward_due ON referral_reward (status,due_at,id);
CREATE INDEX IF NOT EXISTS referral_reward_inviter ON referral_reward (inviter_user_id,settled_at);

CREATE TABLE IF NOT EXISTS referral_reward_slot (
  inviter_user_id TEXT NOT NULL,
  month           TEXT NOT NULL,
  slot            INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 5),
  reward_id       INTEGER NOT NULL UNIQUE,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (inviter_user_id,month,slot)
);

CREATE TABLE IF NOT EXISTS commerce_intent (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  sku             TEXT NOT NULL,
  channel         TEXT NOT NULL,
  signature       TEXT NOT NULL,
  context         TEXT,
  provider_ref    TEXT,
  limit_key       TEXT UNIQUE,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL,
  consumed_at     TEXT,
  consumed_ext_id TEXT
);
CREATE INDEX IF NOT EXISTS commerce_intent_user ON commerce_intent (user_id,created_at DESC);

/* Greenroom membership confirmation is a service email distinct from the
   provider's legal receipt. A unique payment id and stable queue record make
   webhook retries and overlapping Cron runs idempotent. */
CREATE TABLE IF NOT EXISTS commerce_notification (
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
CREATE INDEX IF NOT EXISTS commerce_notification_queue
  ON commerce_notification (status,lease_until,created_at);
CREATE INDEX IF NOT EXISTS commerce_notification_user
  ON commerce_notification (user_id,created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS payment_upgrade_parent
  ON payment (parent_payment_id) WHERE parent_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS provider_subscription (
  channel         TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  sku             TEXT NOT NULL,
  customer_id     TEXT,
  status          TEXT NOT NULL DEFAULT 'active',
  period_end      TEXT,
  eligibility_expires_at TEXT,
  policy_cancel_reason TEXT CHECK (policy_cancel_reason IS NULL OR policy_cancel_reason IN (
    'student_eligibility','upgrade','refund'
  )),
  policy_cancel_requested_at TEXT,
  policy_resume_requested_at TEXT,
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (channel,subscription_id)
);
CREATE INDEX IF NOT EXISTS provider_subscription_user
  ON provider_subscription (user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS provider_subscription_student_renewal
  ON provider_subscription (
    user_id,sku,policy_cancel_reason,status,period_end,updated_at DESC
  );

/* 学生价续费提醒属于订阅事务通知，不是营销群发。每个供应商订阅、计费周期与
   30／7／1 天窗口只允许一条记录；发送租约与 Resend 幂等键共同抵御 Cron 重入。 */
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
CREATE INDEX IF NOT EXISTS student_renewal_notice_queue
  ON student_renewal_notice (status,lease_until,updated_at);
CREATE INDEX IF NOT EXISTS student_renewal_notice_user
  ON student_renewal_notice (user_id,period_end DESC);

CREATE TABLE IF NOT EXISTS refund_request (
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
CREATE INDEX IF NOT EXISTS refund_request_queue ON refund_request (status,requested_at);

CREATE TABLE IF NOT EXISTS upstream_cost_attribution_daily (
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
CREATE INDEX IF NOT EXISTS upstream_cost_attribution_by_day
  ON upstream_cost_attribution_daily (day);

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
