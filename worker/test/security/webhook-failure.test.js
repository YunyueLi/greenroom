// 合法回调事件在运行期失败时的处置。对应 owner 复核第一条。
//
// 守的不变量：验签过了而处理途中出错，绝不能向渠道确认投递成功。Creem 把
// 2xx 当成投递成功、不再重投，回 200 等于把一笔已经到账的付款确认收下然后丢掉，
// 账上还留着半截状态。
//
// 状态码约定：
//   签名不合法                       401
//   成功 / 幂等重复 / 不相关事件      200
//   验签通过但处理抛异常              503
import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { creemRequest } from "../helpers/paysig.js";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";
import { PAID_SKUS, SKU, expectedPaymentMinor } from "../../src/commercialization/catalog.js";
import { createCommerceIntent } from "../../src/commercialization/operations.js";

const API = "https://greenroom-api.ungetsu.net";
const CREEM_SECRET = "creem-webhook-secret-for-tests";
const UID = "11111111-2222-3333-4444-555555555555";
const CREEM_PRODUCTS = Object.freeze(Object.fromEntries(PAID_SKUS.map((sku) => [sku, `prod_v1_${sku}`])));

function hosted() {
  env.APP_MODE = "production";
  env.APP_ORIGINS = "https://greenroom.ungetsu.net";
  env.API_VERSION = "1";
  env.AUTH_BASE_URL = "https://auth.test";
  env.ADMIN_EMAILS = "tester@example.com";
  env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
  env.MODEL_NAME = "test-model";
  env.MODEL_API_KEY = "k";
  env.PAY_CREEM_CHECKOUT_ENABLED = "1";
  env.PAY_CREEM_WEBHOOK_ENABLED = "1";
  env.CREEM_API_KEY = "creem-key";
  env.CREEM_WEBHOOK_SECRET = CREEM_SECRET;
  env.CREEM_CATALOG_JSON = JSON.stringify(CREEM_PRODUCTS);
  env.CREEM_LEGACY_CATALOG_JSON = JSON.stringify({
    legacy_topup_v0: "prod_legacy_topup",
    legacy_pass_v0: "prod_legacy_pass",
    legacy_month_v0: "prod_legacy_month",
  });
}

const KEYS = [
  "APP_MODE", "APP_ORIGINS", "API_VERSION", "AUTH_BASE_URL", "ADMIN_EMAILS",
  "MODEL_API_BASE", "MODEL_NAME", "MODEL_API_KEY",
  "PAY_CREEM_CHECKOUT_ENABLED", "PAY_CREEM_WEBHOOK_ENABLED", "CREEM_API_KEY", "CREEM_WEBHOOK_SECRET",
  "CREEM_CATALOG_JSON", "CREEM_LEGACY_CATALOG_JSON",
  "PAY_PADDLE_CHECKOUT_ENABLED", "PAY_PADDLE_WEBHOOK_ENABLED",
  "PADDLE_API_KEY", "PADDLE_WEBHOOK_SECRET", "PADDLE_CLIENT_TOKEN",
  "PADDLE_CATALOG_JSON",
];
let saved;
beforeEach(() => { saved = {}; for (const k of KEYS) saved[k] = env[k]; });
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete env[k]; else env[k] = saved[k]; }
});

/** 一笔 Creem 的完成事件。 */
const creemPaid = (orderId, sku = "pass") => ({
  eventType: SKU[sku].recurring ? "subscription.paid" : "checkout.completed",
  object: {
    id: SKU[sku].recurring ? `sub_${orderId}` : orderId,
    order: {
      id: orderId,
      amount: expectedPaymentMinor(sku, "USD"),
      currency: "USD",
      quantity: 1,
      status: "paid",
    },
    product: { id: CREEM_PRODUCTS[sku] },
    ...(SKU[sku].recurring ? {
      subscription: { id: `sub_${orderId}` },
      last_transaction: { id: orderId },
    } : {}),
    customer: { id: "cus_1", email: "buyer@example.com" },
    metadata: { user_id: "buyer-writable-account", sku: "buyer-writable-sku" },
  },
});

/** 一笔 Paddle 的完成事件。 */
async function authorize(event, channel, sku = "pass", userId = UID) {
  const intent = await createCommerceIntent(env, { userId, sku, channel });
  event.object.metadata = { ...event.object.metadata, intent_id: intent.id, claim_sig: intent.signature };
  return event;
}

const authorizedCreemPaid = (orderId, sku = "pass", userId = UID) =>
  authorize(creemPaid(orderId, sku), "creem", sku, userId);

/** 把某张表删掉，制造一次 D1 故障。 */
async function breakTable(name = "payment") {
  await env.DB.prepare(`DROP TABLE ${name}`).run();
}
const breakPaymentTable = () => breakTable("payment");

describe("Creem", () => {
  it("签名不合法回 401", async () => {
    hosted();
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, {
      method: "POST",
      headers: { "content-type": "application/json", "creem-signature": "deadbeef" },
      body: JSON.stringify(creemPaid("ord_x")),
    });
    expect(res.status).toBe(401);
  });

  it("合法事件正常处理回 200", async () => {
    hosted();
    const event = await authorizedCreemPaid("ord_ok");
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(res.status).toBe(200);
    const row = await env.DB.prepare("SELECT ext_id,status,user_id FROM payment WHERE ext_id LIKE ?").bind("%ord_ok%").first();
    expect(row).toMatchObject({ status: "claimed", user_id: UID });
  });

  it("不相关事件回 200，不动账", async () => {
    hosted();
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`,
      await creemRequest(CREEM_SECRET, { eventType: "subscription.trialing", object: { id: "x" } }));
    expect(res.status).toBe(200);
  });

  it("合法事件 + D1 故障回 503，不确认投递成功", async () => {
    hosted();
    await breakPaymentTable();
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, creemPaid("ord_fail")));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("processing-failed");
    expect(typeof body.requestId).toBe("string");
  });

  it("故障恢复后重投，同一事件只入账一次", async () => {
    hosted();
    const uid = "11111111-2222-3333-4444-555555555555";
    await seedCredits(uid, 0);
    const event = await authorizedCreemPaid("ord_retry");

    // 第一次：库坏了 → 503
    await breakPaymentTable();
    const first = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(first.status).toBe(503);

    // 恢复：把表建回来（setup.js 里那份 DDL 的同一段）
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS payment (id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, " +
      "ext_id TEXT NOT NULL, sku TEXT NOT NULL, units INTEGER NOT NULL DEFAULT 1 CHECK (units BETWEEN 1 AND 24), amount REAL, currency TEXT, " +
      "email TEXT, user_id TEXT, status TEXT NOT NULL, raw TEXT, at TEXT NOT NULL, claimed_at TEXT, " +
      "customer_id TEXT, subscription_id TEXT, period_start TEXT, period_end TEXT, intent_id TEXT, " +
      "parent_payment_id INTEGER, gross_minor INTEGER, tax_minor INTEGER, fee_minor INTEGER, fee_basis TEXT, country TEXT, " +
      "UNIQUE (channel, ext_id))"
    ).run();

    // 渠道重投两次
    const a = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    const b = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM payment WHERE ext_id LIKE ?").bind("%ord_retry%").first();
    expect(rows.n).toBe(1);
    const led = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=? AND action='pass'"
    ).bind(uid).first();
    expect(led.n).toBeLessThanOrEqual(1);
  });

  it("失败时不留半截 payment / ledger / entitlement", async () => {
    hosted();
    const uid = "11111111-2222-3333-4444-555555555555";
    await breakPaymentTable();
    await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, creemPaid("ord_half")));
    // payment 表没了，所以这里只能验另外两张：不该出现任何这一笔带来的痕迹
    const led = await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=?").bind(uid).first();
    expect(led.n).toBe(0);
    const ent = await env.DB.prepare("SELECT COUNT(*) AS n FROM entitlement WHERE user_id=?").bind(uid).first();
    expect(ent.n).toBe(0);
  });
});

describe("签名正确也不能覆盖服务端支付经济与账号边界", () => {
  const creemCases = [
    ["金额", "economic-mismatch", (evt) => { evt.object.order.amount = 1; }],
    ["币种", "invalid-currency", (evt) => { evt.object.order.currency = "CNY"; }],
    ["数量", "invalid-quantity", (evt) => { evt.object.order.quantity = 2; }],
  ];

  it.each(creemCases)("Creem 拒绝渠道报文篡改的%s", async (_label, error, mutate) => {
    hosted();
    const ext = `strict_creem_${error}_${crypto.randomUUID()}`;
    const evt = await authorizedCreemPaid(ext);
    mutate(evt);
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, evt));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, error });
    expect(await env.DB.prepare("SELECT id FROM payment WHERE ext_id=?").bind(`ord:${ext}`).first()).toBeFalsy();
  });

  it.each([
    ["Creem", "creem"],
  ])("%s 忽略买家可写的账号和档位，只按服务端 intent 履约", async (_label, channel) => {
    hosted();
    const ext = `buyer_fields_${channel}_${crypto.randomUUID()}`;
    const evt = await authorizedCreemPaid(ext);
    evt.object.metadata.user_id = "attacker@example.com";
    evt.object.metadata.sku = "topup_5k";
    const request = await creemRequest(CREEM_SECRET, evt);
    const res = await SELF.fetch(`${API}/api/pay/hook/${channel}`, request);
    expect(res.status).toBe(200);
    const prefix = "ord:";
    const row = await env.DB.prepare("SELECT user_id,sku,status FROM payment WHERE ext_id=?")
      .bind(prefix + ext).first();
    expect(row).toMatchObject({ user_id: UID, sku: "pass", status: "claimed" });
  });
});

describe("停售只关闭新销售，不切断存量订阅生命周期", () => {
  it("Creem 停售后续费仍开通，但新 checkout 不再外呼", async () => {
    hosted();
    env.PAY_CREEM_CHECKOUT_ENABLED = "0";
    const renewal = creemPaid("renew_creem_tx", "month");
    await env.DB.prepare(
      "INSERT INTO provider_subscription " +
      "(channel,subscription_id,user_id,sku,status,updated_at) VALUES ('creem',?,?,?,'active',?)",
    ).bind("sub_renew_creem_tx", UID, "month", new Date().toISOString()).run();

    const hook = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, renewal));
    expect(hook.status).toBe(200);
    const row = await env.DB.prepare("SELECT status FROM payment WHERE ext_id=?").bind("tx:renew_creem_tx").first();
    expect(row.status).toBe("claimed");

    await resetCounters();
    const checkout = await SELF.fetch(`${API}/api/pay/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer()) },
      body: JSON.stringify({ channel: "creem", sku: "month" }),
    });
    expect(checkout.status).toBe(503);
    expect((await counters()).paymentProviderCalls).toBe(0);
  });

  it("停售且商品映射缺失后，退款仍能验签、扣回并完成", async () => {
    hosted();
    const purchase = await authorizedCreemPaid("refund_after_sale");
    expect((await SELF.fetch(
      `${API}/api/pay/hook/creem`,
      await creemRequest(CREEM_SECRET, purchase),
    )).status).toBe(200);
    env.PAY_CREEM_CHECKOUT_ENABLED = "0";
    env.CREEM_CATALOG_JSON = "{}";
    env.CREEM_LEGACY_CATALOG_JSON = "{}";

    const refund = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, {
      id: "evt_refund_after_sale",
      eventType: "refund.created",
      object: { order: { id: "refund_after_sale" }, amount: 10900 },
    }));
    expect(refund.status).toBe(200);
    const row = await env.DB.prepare("SELECT status FROM payment WHERE ext_id=?").bind("ord:refund_after_sale").first();
    expect(row.status).toBe("refunded");
  });

  it("缺一个已停售商品映射，不拖死另一个已知商品的付款事件", async () => {
    hosted();
    const catalog = { ...CREEM_PRODUCTS };
    delete catalog.topup_1k;
    env.CREEM_CATALOG_JSON = JSON.stringify(catalog);
    const event = await authorizedCreemPaid("known_product");
    const hook = await SELF.fetch(
      `${API}/api/pay/hook/creem`,
      await creemRequest(CREEM_SECRET, event),
    );
    expect(hook.status).toBe(200);
    const row = await env.DB.prepare("SELECT status FROM payment WHERE ext_id=?").bind("ord:known_product").first();
    expect(row.status).toBe("claimed");
  });
});

describe("发额度那一段的故障也要 503", () => {
  /* 只删 payment 表证明不了全部：那一步在最前面，抛在 recordPayment 里。发额度、
     开权益、写流水在后面，各自碰不同的表。把 metadata.user_id 写对（早先写的是
     metadata.account，而代码读的是 user_id，于是发额度那一段压根没执行，
     「只入账一次」那条断言当时是空的）之后逐张表验一遍。 */
  for (const t of ["credit_balance", "credit_ledger", "entitlement"]) {
    it(`Creem：DROP ${t} 之后回 503`, async () => {
      hosted();
      const event = await authorizedCreemPaid("o_" + t);
      await breakTable(t);
      const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
      expect(res.status).toBe(503);
    });
  }
});

describe("发额度不留半截", () => {
  const UID = "11111111-2222-3333-4444-555555555555";

  it("权益写不进去时，额度和流水也一起回滚", async () => {
    hosted();
    const event = await authorizedCreemPaid("o_atomic");
    // entitlement 没了，applyGrant 那一批里最后一条会失败
    await breakTable("entitlement");
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(res.status).toBe(503);
    /* 原来这三样是三条独立语句：余额加了、流水写了、权益没写上，而 payment 那一行
       已经翻成 claimed，重投走 already 分支不再补——买通行证的人拿到额度、拿不到档位。
       现在一批落盘，任一条失败整批回滚。 */
    const bal = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(bal ? bal.balance : 0).toBe(0);
    const led = await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=? AND action='pass'")
      .bind(UID).first();
    expect(led.n).toBe(0);
  });

  it("正常一发三样都写上", async () => {
    hosted();
    const event = await authorizedCreemPaid("o_ok3");
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(res.status).toBe(200);
    const bal = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(bal.balance).toBe(8500);
    const led = await env.DB.prepare("SELECT amount,balance_after FROM credit_ledger WHERE user_id=? AND action='pass'")
      .bind(UID).all();
    expect(led.results.length).toBe(1);
    // balance_after 由同一批里的子查询取更新后的余额，不是批外先读的旧值
    expect(led.results[0].balance_after).toBe(8500);
    const ent = await env.DB.prepare("SELECT tier,expires FROM entitlement WHERE user_id=?").bind(UID).first();
    expect(ent.tier).toBe("pass");
    expect(ent.expires).toBeTruthy();
  });

  it("履约中途失败时订单仍为 paid，修复故障后重投能完整补齐", async () => {
    hosted();
    const event = await authorizedCreemPaid("o_stuck");
    await breakTable("entitlement");
    const first = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(first.status).toBe(503);
    // 抢订单、发额度、写流水、开权益和最终 claimed 属于同一事务；失败后全部回滚。
    const row = await env.DB.prepare("SELECT status,user_id FROM payment WHERE ext_id LIKE ?").bind("%o_stuck%").first();
    expect(row).toMatchObject({ status: "paid", user_id: null });
    // 把表建回来，渠道重投
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS entitlement (user_id TEXT PRIMARY KEY, tier TEXT NOT NULL DEFAULT 'free', " +
      "expires TEXT, note TEXT, plan TEXT, provider TEXT, subscription_id TEXT, " +
      "cancel_at_period_end INTEGER NOT NULL DEFAULT 0, updated TEXT)"
    ).run();
    const again = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(again.status).toBe(200);
    const final = await env.DB.prepare("SELECT status,user_id FROM payment WHERE ext_id LIKE ?").bind("%o_stuck%").first();
    expect(final).toMatchObject({ status: "claimed", user_id: UID });
    const ent = await env.DB.prepare("SELECT tier FROM entitlement WHERE user_id=?").bind(UID).first();
    expect(ent.tier).toBe("pass");
    const bal = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(bal.balance).toBe(8500);
    const led = await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=? AND action='pass'")
      .bind(UID).first();
    expect(led.n).toBe(1);

    // 成功后再重放仍是幂等事实，不重复履约。
    expect((await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event))).status).toBe(200);
    const stable = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(stable.balance).toBe(8500);
  });
});

describe("退款状态与扣回也要原子且可重试", () => {
  const UID = "11111111-2222-3333-4444-555555555555";

  async function buy(order) {
    const event = await authorizedCreemPaid(order);
    const paid = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, event));
    expect(paid.status).toBe(200);
  }

  async function refund(order) {
    return SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, {
      id: `evt_${order}`,
      eventType: "refund.created",
      object: { order: { id: order }, amount: 10900 },
    }));
  }

  it("扣回写账失败时仍保持 claimed，恢复后重投能完成退款", async () => {
    hosted();
    await buy("refund_retry");
    const before = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(before.balance).toBe(8500);
    await breakTable("credit_ledger");

    const first = await refund("refund_retry");
    expect(first.status).toBe(503);
    const stuck = await env.DB.prepare("SELECT status FROM payment WHERE ext_id=?").bind("ord:refund_retry").first();
    expect(stuck.status).toBe("claimed");
    const unchanged = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(unchanged.balance).toBe(8500);

    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS credit_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, " +
      "at TEXT NOT NULL, action TEXT NOT NULL, amount INTEGER NOT NULL, balance_after INTEGER NOT NULL, ref TEXT)"
    ).run();
    const again = await refund("refund_retry");
    expect(again.status).toBe(200);
    const done = await env.DB.prepare("SELECT status FROM payment WHERE ext_id=?").bind("ord:refund_retry").first();
    expect(done.status).toBe("refunded");
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(balance.balance).toBe(0);
    const ledger = await env.DB.prepare("SELECT action,amount,balance_after FROM credit_ledger WHERE user_id=?")
      .bind(UID).first();
    expect(ledger).toMatchObject({ action: "refund", amount: -8500, balance_after: 0 });
  });

  it("两个并发退款事件只扣回一次", async () => {
    hosted();
    await buy("refund_race");
    const [a, b] = await Promise.all([refund("refund_race"), refund("refund_race")]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(balance.balance).toBe(0);
    const ledger = await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=? AND action='refund'")
      .bind(UID).first();
    expect(ledger.n).toBe(1);
  });

  it("schema 拒绝制造历史负余额", async () => {
    hosted();
    await buy("refund_negative");
    await expect(
      env.DB.prepare("UPDATE credit_balance SET balance=-5 WHERE user_id=?").bind(UID).run()
    ).rejects.toThrow();
  });
});

describe("5.6 Pro 终局支付 finding 回归", () => {
  const UID = "11111111-2222-3333-4444-555555555555";

  async function admin(path, body) {
    return SELF.fetch(`${API}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(await bearer({ sub: UID, email: "tester@example.com" })),
      },
      body: JSON.stringify(body),
    });
  }

  it("Creem：退款先于付款重试到达时返回 503，不确认已处理", async () => {
    hosted();
    const event = await authorizedCreemPaid("late_order");
    const catalog = { ...CREEM_PRODUCTS };
    delete catalog.pass;
    env.CREEM_CATALOG_JSON = JSON.stringify(catalog);
    const paid = await SELF.fetch(
      `${API}/api/pay/hook/creem`,
      await creemRequest(CREEM_SECRET, event),
    );
    expect(paid.status).toBe(503);
    expect(await env.DB.prepare("SELECT id FROM payment WHERE ext_id=?").bind("ord:late_order").first()).toBeFalsy();

    const refund = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, {
      id: "evt_late_order",
      eventType: "refund.created",
      object: { order: { id: "late_order" }, amount: 10900 },
    }));
    expect(refund.status).toBe(503);
    expect(await refund.json()).toMatchObject({ ok: false, error: "no-order" });

    // 产品映射恢复后，付款与退款各自重投：先落单，再真正撤销，乱序事件不再丢失。
    env.CREEM_CATALOG_JSON = JSON.stringify(CREEM_PRODUCTS);
    const paidRetry = await SELF.fetch(
      `${API}/api/pay/hook/creem`,
      await creemRequest(CREEM_SECRET, event),
    );
    expect(paidRetry.status).toBe(200);
    const refundRetry = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, {
      id: "evt_late_order",
      eventType: "refund.created",
      object: { order: { id: "late_order" }, amount: 10900 },
    }));
    expect(refundRetry.status).toBe(200);
    const row = await env.DB.prepare("SELECT status FROM payment WHERE ext_id=?").bind("ord:late_order").first();
    expect(row.status).toBe("refunded");
  });

  it("管理员入口只接受单件商品，且不落非法 payment", async () => {
    hosted();
    for (const units of [0, 25, 100, 1.5, true, "1e2"]) {
      const grant = await admin("/admin/grant", {
        user_id: UID, sku: "month", units, note: "unit-overflow",
      });
      expect(grant.status).toBe(400);
      expect(await grant.json()).toMatchObject({ error: "bad-units" });
    }
    const rows = await env.DB.prepare("SELECT COUNT(*) AS n FROM payment WHERE channel='manual'").first();
    expect(rows.n).toBe(0);
  });

  it("新数据库在持久化层同样拒绝非法 units", async () => {
    hosted();
    const insert = env.DB.prepare(
      "INSERT INTO payment (channel,ext_id,sku,units,status,at) VALUES ('manual','bad-db-units','month',25,'paid',?)",
    ).bind(new Date().toISOString()).run();
    await expect(insert).rejects.toThrow();
    const row = await env.DB.prepare("SELECT id FROM payment WHERE ext_id='bad-db-units'").first();
    expect(row).toBeFalsy();
  });

  it("单件商品的发放与退款只撤销本订单额度", async () => {
    hosted();
    const grant = await admin("/admin/grant", {
      user_id: UID, sku: "pass", units: 1, note: "single-unit",
    });
    expect(grant.status).toBe(200);
    expect(await grant.json()).toMatchObject({ ok: true, credits: 8500 });
    await env.DB.prepare("UPDATE credit_balance SET balance=50000 WHERE user_id=?").bind(UID).run();
    const payment = await env.DB.prepare(
      "SELECT ext_id,units FROM payment WHERE channel='manual' ORDER BY id DESC LIMIT 1",
    ).first();
    expect(payment.units).toBe(1);

    const revoke = await admin("/admin/revoke", { channel: "manual", ext_id: payment.ext_id });
    expect(revoke.status).toBe(200);
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(balance.balance).toBe(41500);
  });

  it("历史非法 units 行失败关闭，不得撤销任何余额", async () => {
    hosted();
    const now = new Date().toISOString();
    /* 生产旧表可能早于 CHECK 约束；测试库是新 schema，因此只在构造历史坏行时临时
       忽略约束，随后立即恢复，验证运行时边界不依赖 schema 才能失败关闭。 */
    await env.DB.prepare("DROP TRIGGER payment_units_v1_insert").run();
    await env.DB.prepare("DROP TRIGGER payment_units_v1_update").run();
    await env.DB.prepare("PRAGMA ignore_check_constraints = ON").run();
    await env.DB.prepare(
      "INSERT INTO payment (channel,ext_id,sku,units,amount,currency,email,user_id,status,raw,at) " +
      "VALUES ('manual','manual:legacy-units','month',100,0,NULL,NULL,?,'claimed','{}',?)",
    ).bind(UID, now).run();
    await env.DB.prepare("PRAGMA ignore_check_constraints = OFF").run();
    await env.DB.prepare(
      "INSERT INTO credit_balance (user_id,balance,granted,updated) VALUES (?,50000,NULL,?)",
    ).bind(UID, now).run();

    const revoke = await admin("/admin/revoke", { channel: "manual", ext_id: "manual:legacy-units" });
    expect(revoke.status).toBe(409);
    expect(await revoke.json()).toMatchObject({ ok: false, error: "invalid-units" });
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(UID).first();
    expect(balance.balance).toBe(50000);
  });

  it("历史非法 units 行也不得按 24 份静默认领", async () => {
    hosted();
    const now = new Date().toISOString();
    await env.DB.prepare("DROP TRIGGER payment_units_v1_insert").run();
    await env.DB.prepare("DROP TRIGGER payment_units_v1_update").run();
    await env.DB.prepare("PRAGMA ignore_check_constraints = ON").run();
    await env.DB.prepare(
      "INSERT INTO payment (channel,ext_id,sku,units,amount,currency,email,user_id,status,raw,at) " +
      "VALUES ('manual','manual:legacy-claim','month',100,0,NULL,NULL,NULL,'paid','{}',?)",
    ).bind(now).run();
    await env.DB.prepare("PRAGMA ignore_check_constraints = OFF").run();

    const claim = await SELF.fetch(`${API}/api/pay/claim`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer({ sub: UID })) },
      body: JSON.stringify({ order: "manual:legacy-claim" }),
    });
    expect(claim.status).toBe(404);
    const payment = await env.DB.prepare(
      "SELECT status,user_id FROM payment WHERE channel='manual' AND ext_id='manual:legacy-claim'",
    ).first();
    expect(payment).toMatchObject({ status: "paid", user_id: null });
  });
});

describe("退役订单认领接口", () => {
  it("遗留开关打开也不会请求第三方或修改历史订单", async () => {
    hosted();
    env.PAY_AFDIAN_ENABLED = "1";
    env.AFDIAN_TOKEN = "stale-test-token";
    await resetCounters();
    const response = await SELF.fetch(`${API}/api/pay/claim`, {
      method: "POST", headers: { "content-type": "application/json", ...(await bearer()) },
      body: JSON.stringify({ order: "retired-order" }),
    });
    expect(response.status).toBe(404);
    expect((await counters()).paymentProviderCalls).toBe(0);
  });
});

describe("形态没声明时的回调", () => {
  it("Creem 回 503", async () => {
    hosted();
    delete env.APP_MODE;
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, await creemRequest(CREEM_SECRET, creemPaid("ord_np")));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("service-unconfigured");
  });
});
