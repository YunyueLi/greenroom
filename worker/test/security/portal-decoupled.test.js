// 客户门户与新销售解耦。对应 owner 复核第二条。
//
// 守的不变量：暂停新销售、产品 id 缺失、webhook 密钥异常，都不该拦住已经付过钱的
// 老用户进来退订。那是最不该拦的一类人。门户只需要对应渠道的 API key、一个已有的
// customer id，以及它自己那个独立开关。
import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";

const API = "https://greenroom-api.ungetsu.net";
const UID = "11111111-2222-3333-4444-555555555555";

function hosted() {
  env.APP_MODE = "production";
  env.APP_ORIGINS = "https://greenroom.ungetsu.net";
  env.API_VERSION = "1";
  env.AUTH_BASE_URL = "https://auth.test";
  env.ADMIN_EMAILS = "tester@example.com";
  env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
  env.MODEL_NAME = "test-model";
  env.MODEL_API_KEY = "k";
  env.PAY_CREEM_PORTAL_ENABLED = "1";
  env.CREEM_API_KEY = "creem-key";
}

/** 给这个账号造一笔历史订单，raw 里带 customer id。 */
async function seedOrder(channel) {
  const raw = JSON.stringify({ object: { customer: { id: "cus_1" } } });
  await env.DB.prepare(
    "INSERT INTO payment (channel,ext_id,sku,units,amount,currency,email,user_id,status,raw,at) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(channel, `${channel}-order-1`, "pass", 1, 128, "CNY", "b@example.com", UID, "claimed", raw,
    new Date().toISOString()).run();
}

const KEYS = [
  "APP_MODE", "APP_ORIGINS", "API_VERSION", "AUTH_BASE_URL", "ADMIN_EMAILS",
  "MODEL_API_BASE", "MODEL_NAME", "MODEL_API_KEY",
  "PAY_CREEM_CHECKOUT_ENABLED", "PAY_CREEM_WEBHOOK_ENABLED",
  "PAY_PADDLE_CHECKOUT_ENABLED", "PAY_PADDLE_WEBHOOK_ENABLED",
  "PAY_CREEM_PORTAL_ENABLED", "PAY_PADDLE_PORTAL_ENABLED",
  "CREEM_API_KEY", "CREEM_WEBHOOK_SECRET",
  "CREEM_PRODUCT_TOPUP", "CREEM_PRODUCT_PASS", "CREEM_PRODUCT_MONTH",
  "PADDLE_API_KEY", "PADDLE_WEBHOOK_SECRET", "PADDLE_CLIENT_TOKEN",
  "PADDLE_PRICE_TOPUP", "PADDLE_PRICE_PASS", "PADDLE_PRICE_MONTH",
];
let saved;
beforeEach(() => { saved = {}; for (const k of KEYS) saved[k] = env[k]; });
afterEach(() => {
  for (const k of KEYS) { if (saved[k] === undefined) delete env[k]; else env[k] = saved[k]; }
});

describe("Creem 门户", () => {
  it("新销售全关掉，老用户仍进得去", async () => {
    hosted();
    env.PAY_CREEM_CHECKOUT_ENABLED = "0"; // 停售
    await seedOrder("creem");
    const res = await SELF.fetch(`${API}/api/pay/portal`, { method: "POST", headers: await bearer() });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ channel: "creem", url: expect.stringContaining("creem.io/my-orders/login/") });
  });

  it("产品 id 全缺，门户仍可用", async () => {
    hosted();
    env.PAY_CREEM_CHECKOUT_ENABLED = "1";
    for (const k of ["CREEM_PRODUCT_TOPUP", "CREEM_PRODUCT_PASS", "CREEM_PRODUCT_MONTH"]) delete env[k];
    await seedOrder("creem");
    const res = await SELF.fetch(`${API}/api/pay/portal`, { method: "POST", headers: await bearer() });
    expect(res.status).toBe(200);
  });

  it("webhook secret 缺失，门户仍可用", async () => {
    hosted();
    env.PAY_CREEM_CHECKOUT_ENABLED = "1";
    delete env.CREEM_WEBHOOK_SECRET;
    await seedOrder("creem");
    expect((await SELF.fetch(`${API}/api/pay/portal`, { method: "POST", headers: await bearer() })).status).toBe(200);
  });

  it("门户自己那个开关关掉之后才不通", async () => {
    hosted();
    env.PAY_CREEM_PORTAL_ENABLED = "0";
    await seedOrder("creem");
    const res = await SELF.fetch(`${API}/api/pay/portal`, { method: "POST", headers: await bearer() });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("channel-down");
  });

  it("缺 API key 时门户不通（这一项是它真正的依赖）", async () => {
    hosted();
    delete env.CREEM_API_KEY;
    await seedOrder("creem");
    expect((await SELF.fetch(`${API}/api/pay/portal`, { method: "POST", headers: await bearer() })).status).toBe(503);
  });
});
