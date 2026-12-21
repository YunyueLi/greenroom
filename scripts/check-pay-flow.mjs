#!/usr/bin/env node
/**
 * 商业化 V1 支付与权益链路回归（不联网、不花钱）。
 *
 * 测试把生产 Worker 打包后直接调用，以真实 schema 建立内存 SQLite，并只替换认证、
 * 模型与支付供应商的外部网络。商品判断、签名意图、Webhook 验签、额度批次、权益、
 * 年度排期、退款与邀请归因全部运行生产模块，不在测试中复制业务判定。
 */

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LEGACY_SKUS,
  PAID_SKUS,
  SKU,
} from "../worker/src/commercialization/catalog.js";
import {
  addDaysIso,
  addMonthsIso,
  processDueCreditSchedules,
  processReferralRewards,
  queueReferralPurchaseReward,
} from "../worker/src/commercialization/operations.js";
import { sendStudentTransactionalEmail } from "../worker/src/commercialization/student-verification.js";
import { trustedPaymentUrl } from "../app-v2/src/lib/payment-url-policy.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromApp = createRequire(join(ROOT, "app-v2", "package.json"));
const esbuild = requireFromApp("esbuild");
const failures = [];
const check = (condition, message, detail = "") => {
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}${detail ? ` — ${detail}` : ""}`);
  if (!condition) failures.push(message);
};


function d1(database) {
  const statement = (sql) => {
    const bind = (...args) => ({
      run() {
        const result = database.prepare(sql).run(...args);
        return { success: true, meta: { changes: Number(result.changes || 0) } };
      },
      first() {
        return database.prepare(sql).get(...args) ?? null;
      },
      all() {
        return { results: database.prepare(sql).all(...args) };
      },
    });
    return { bind, ...bind() };
  };
  return {
    prepare: statement,
    async batch(statements) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((item) => item.run());
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(join(ROOT, "worker", "schema.sql"), "utf8"));
const envDb = d1(sqlite);
for (const table of [
  "payment",
  "entitlement",
  "credit_balance",
  "credit_lot",
  "credit_schedule",
  "commerce_intent",
  "commerce_notification",
  "student_status",
  "student_verification_notice",
  "student_renewal_notice",
  "referral_code",
  "referral_attribution",
  "referral_experience_slot",
  "refund_request",
]) {
  const found = sqlite.prepare("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if (!found) throw new Error(`schema.sql missing ${table}`);
}

const AUTH_BASE = "https://auth.check-pay-flow.test";
const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
const b64url = (value) => Buffer.from(value).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const authUserFromToken = (token) => {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split(".")[1], "base64url").toString("utf8"));
    return {
      id: payload.sub,
      email: payload.email,
      factors: [],
    };
  } catch {
    return null;
  }
};
async function jwtFor(userId, email) {
  const header = b64url(JSON.stringify({ alg: "ES256", kid: "test-key", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({
    sub: userId,
    email,
    iss: AUTH_BASE + "/auth/v1",
    aud: "authenticated",
    exp: now + 3_600,
    iat: now,
    role: "authenticated",
    aal: "aal1",
    session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    phone: "",
    is_anonymous: false,
  }));
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${b64url(signature)}`;
}

const CREEM_PRODUCTS = Object.fromEntries(PAID_SKUS.map((sku) => [sku, `prod_${sku}`]));
const CREEM_LEGACY = Object.fromEntries(LEGACY_SKUS.map((sku) => [sku, `prod_${sku}`]));
const CREEM_KEY = "creem-test-api-key";
const CREEM_SECRET = "creem-test-webhook-secret";
const outbound = {
  creemCheckouts: [],
  annualTransactions: [],
  creemCancellations: [],
  creemResumes: [],
  creemPortals: [],
  creemRefunds: [],
  studentEmails: [],
  resendEmails: [],
  rorUrls: [],
  modelCalls: 0,
};
const studentEvidenceObjects = new Map();
const authoritativeAuthEmails = new Map();
let nextCreemCheckoutResponse = null;
const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url === "https://api.resend.com/emails") {
    const headers = new Headers(init.headers || {});
    const body = JSON.parse(String(init.body || "{}"));
    outbound.resendEmails.push({
      body,
      idempotencyKey: headers.get("idempotency-key"),
      authorization: headers.get("authorization"),
    });
    return Response.json({ id: `email_student_${outbound.resendEmails.length}` });
  }
  if (url.startsWith("https://api.ror.org/v2/organizations?")) {
    outbound.rorUrls.push(url);
    const query = new URL(url).searchParams.get("query") || "";
    const items = query.includes("Graduate") ? [
      {
        id: "https://ror.org/087654321",
        status: "active",
        types: ["education"],
        names: [{ lang: "en", types: ["ror_display", "label"], value: "Graduate Institute" }],
        domains: ["graduate.example.edu"],
        locations: [{ geonames_details: { country_code: "SG", country_name: "Singapore", name: "Singapore" } }],
      },
    ] : query.includes("Test") ? [
      {
        id: "https://ror.org/012345678",
        status: "active",
        types: ["education"],
        names: [{ lang: "en", types: ["ror_display", "label"], value: "Test University" }],
        domains: ["school.edu.cn"],
        locations: [{ geonames_details: { country_code: "SG", country_name: "Singapore", name: "Singapore" } }],
      },
    ] : [
      {
        id: "https://ror.org/03cve4549",
        status: "active",
        types: ["education"],
        names: [
          { lang: "en", types: ["ror_display", "label"], value: "Tsinghua University" },
          { lang: "zh", types: ["label"], value: "清华大学" },
        ],
        domains: ["tsinghua.edu.cn", "pku.edu.cn"],
        locations: [{ geonames_details: { country_code: "CN", country_name: "China", name: "Beijing" } }],
      },
    ];
    return Response.json({
      items,
    });
  }
  if (url === "https://test-api.creem.io/v1/checkouts" || url === "https://api.creem.io/v1/checkouts") {
    const request = { headers: init.headers || {}, body: JSON.parse(String(init.body || "{}")) };
    outbound.creemCheckouts.push(request);
    const id = `ch_test${outbound.creemCheckouts.length}`;
    const response = nextCreemCheckoutResponse || {
      id,
      checkout_url: `https://checkout.creem.io/${id}`,
    };
    nextCreemCheckoutResponse = null;
    return Response.json(response);
  }
  if (url === "https://test-api.creem.io/v1/customers/billing") {
    outbound.creemPortals.push(JSON.parse(String(init.body || "{}")));
    return Response.json({ customer_portal_link: "https://creem.io/my-orders/login/test_token" });
  }
  if (/^https:\/\/test-api\.creem\.io\/v1\/subscriptions\/[^/]+\/cancel$/.test(url)) {
    outbound.creemCancellations.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    return Response.json({ ok: true });
  }
  if (/^https:\/\/test-api\.creem\.io\/v1\/subscriptions\/[^/]+\/resume$/.test(url)) {
    outbound.creemResumes.push({ url, method: init.method || "GET" });
    return Response.json({ status: "active" });
  }
  if (url === "https://test-api.creem.io/v1/refunds") {
    const request = { headers: init.headers || {}, body: JSON.parse(String(init.body || "{}")) };
    outbound.creemRefunds.push(request);
    return Response.json({ id: `ref_requested_${outbound.creemRefunds.length}`, status: "succeeded" });
  }
  if (url.endsWith("/chat/completions")) {
    outbound.modelCalls += 1;
    return Response.json({
      model: "test-model",
      choices: [{ message: { role: "assistant", content: "正常" } }],
      usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.00001 },
    });
  }
  throw new Error(`check-pay-flow: unmocked outbound request ${url}`);
};

const built = await esbuild.build({
  entryPoints: [join(ROOT, "worker", "src", "index.js")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  loader: { ".json": "json" },
});
const worker = (
  await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"))
).default;

const authService = {
  async identity(token) {
    const user = authUserFromToken(token);
    if (!user?.id) return null;
    return {
      userId: user.id,
      email: user.email || "",
      aal: "aal1",
      sessionId: "check-pay-flow-session",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    };
  },
  async userEmail(id) {
    return authoritativeAuthEmails.get(String(id || "")) || null;
  },
};

const env = {
  DB: envDb,
  APP_MODE: "staging",
  AUTH_PROVIDER: "cloudflare",
  AUTH_BASE_URL: AUTH_BASE,
  AUTH_SERVICE: authService,
  APP_ORIGINS: "https://greenroom.test",
  API_VERSION: "1",
  SITE_ORIGIN: "https://greenroom.test",
  ADMIN_EMAILS: "admin@example.com",
  MODEL_API_BASE: "https://model.test/v1",
  MODEL_NAME: "test-model",
  MODEL_API_KEY: "test-model-key",
  TRIAL_CREDITS: "0",
  TRIAL_DAYS: "14",
  FREE_GRANT_NEW: "0",
  FREE_GRANT_MONTH: "0",
  INVITE_REQUIRED: "0",
  COMMERCE_SIGNING_SECRET: "commerce-signing-secret-for-local-regression-only",
  STUDENT_VERIFICATION_SECRET: "student-verification-secret-for-local-regression-only",
  STUDENT_EMAIL_VERIFICATION_ENABLED: "1",
  STUDENT_EMAIL_FROM: "verification@greenroom.test",
  RESEND_API_KEY: "re_test_local_transport_only",
  STUDENT_EMAIL: {
    async send(message) { outbound.studentEmails.push(message); },
  },
  STUDENT_EVIDENCE_ENABLED: "1",
  STUDENT_EVIDENCE: {
    async put(key, value, options) {
      studentEvidenceObjects.set(key, { bytes: new Uint8Array(value), options });
      return { key };
    },
    async get(key) {
      const found = studentEvidenceObjects.get(key);
      return found ? { body: new Response(found.bytes).body } : null;
    },
    async delete(key) { studentEvidenceObjects.delete(key); },
  },
  BYOK_ENABLED: "1",
  BYOK_ENCRYPTION_KEY: btoa("a".repeat(32)),
  PAY_CREEM_CHECKOUT_ENABLED: "1",
  PAY_CREEM_WEBHOOK_ENABLED: "1",
  PAY_CREEM_PORTAL_ENABLED: "1",
  CREEM_API_KEY: CREEM_KEY,
  CREEM_WEBHOOK_SECRET: CREEM_SECRET,
  CREEM_CATALOG_JSON: JSON.stringify(CREEM_PRODUCTS),
  CREEM_LEGACY_CATALOG_JSON: JSON.stringify(CREEM_LEGACY),
  CREEM_TEST: "1",
};

let pending = [];
const ctx = {
  waitUntil(value) { pending.push(Promise.resolve(value)); },
  passThroughOnException() {},
};
async function drain() {
  while (pending.length) {
    const current = pending;
    pending = [];
    await Promise.all(current);
  }
}
async function hit(path, { method = "GET", token, body, headers = {}, customEnv = env } = {}) {
  const rawBody = body instanceof Uint8Array || body instanceof ArrayBuffer || body instanceof Blob;
  const response = await worker.fetch(new Request("https://api.test" + path, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined || rawBody ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : (rawBody || typeof body === "string") ? body : JSON.stringify(body),
  }), customEnv, ctx);
  await drain();
  return response;
}

let paidOperationSequence = 0;
function paidOperationHeaders(label) {
  paidOperationSequence += 1;
  const operationId = `pay-flow:${label}:${paidOperationSequence}`;
  return {
    "X-Greenroom-Operation-Id": operationId,
    "X-Greenroom-User-Operation-Id": operationId,
    "X-Greenroom-Lifecycle-Version": "2",
  };
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(signed)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function creemHook(payload, badSignature = false, customEnv = env) {
  const raw = JSON.stringify(payload);
  return hit("/api/pay/hook/creem", {
    method: "POST",
    body: raw,
    headers: { "creem-signature": badSignature ? "00".repeat(32) : await hmac(raw, CREEM_SECRET) },
    customEnv,
  });
}
const balance = (userId) => sqlite.prepare("SELECT balance FROM credit_balance WHERE user_id=?").get(userId)?.balance ?? 0;
const entitlement = (userId) => sqlite.prepare("SELECT * FROM entitlement WHERE user_id=?").get(userId) ?? null;
const payment = (channel, extId) => sqlite.prepare("SELECT * FROM payment WHERE channel=? AND ext_id=?").get(channel, extId) ?? null;
const checkout = async (token, sku, channel = "creem", context = {}) => {
  const before = outbound.creemCheckouts.length;
  const response = await hit("/api/pay/checkout", { method: "POST", token, body: { sku, channel, ...context } });
  const payload = await response.json();
  const calls = outbound.creemCheckouts;
  return { response, payload, provider: calls.length > before ? calls.at(-1) : null };
};
const dateOnly = (value) => String(value || "").slice(0, 10);

const USERS = {
  byok: ["88888888-8888-4888-8888-888888888888", "byok@example.com"],
  admin: ["00000000-0000-4000-8000-000000000000", "admin@example.com"],
  student: ["11111111-1111-4111-8111-111111111111", "student@school.edu.cn"],
  studentReview: ["12121212-1212-4212-8212-121212121212", "review@school.edu.cn"],
  studentAuto: ["18181818-1818-4818-8818-181818181818", "auto@school.edu.cn"],
  studentRecent: ["13131313-1313-4313-8313-131313131313", "recent@example.edu"],
  studentScopeA: ["14141414-1414-4414-8414-141414141414", "scope-a@example.edu"],
  studentScopeB: ["15151515-1515-4515-8515-151515151515", "scope-b@example.edu"],
  studentCreem: ["16161616-1616-4616-8616-161616161616", "creem-student@example.edu"],
  studentResend: ["17171717-1717-4717-8717-171717171717", "resend@school.edu.cn"],
  studentRejected: ["19191919-1919-4919-8919-191919191919", "rejected@example.edu"],
  month: ["22222222-2222-4222-8222-222222222222", "month@example.com"],
  monthAnnual: ["23232323-2323-4323-8323-232323232323", "month-annual@example.com"],
  annual: ["33333333-3333-4333-8333-333333333333", "annual@example.com"],
  inviter: ["55555555-5555-4555-8555-555555555555", "inviter@example.com"],
  invitee: ["66666666-6666-4666-8666-666666666666", "invitee@example.com"],
  other: ["77777777-7777-4777-8777-777777777777", "other@example.com"],
};
for (const [id, email] of Object.values(USERS)) authoritativeAuthEmails.set(id, email);
const tokens = Object.fromEntries(await Promise.all(
  Object.entries(USERS).map(async ([name, [id, email]]) => [name, await jwtFor(id, email)]),
));

console.log("\n商品目录与渠道就绪状态");
{
  const cfg = await (await hit("/api/pay/config")).json();
  check(cfg.version === "commercialization-v1", "公开配置声明商业化 V1");
  check(Object.keys(cfg.sku).length === PAID_SKUS.length, "公开目录包含 13 个公开 SKU", String(Object.keys(cfg.sku).length));
  check(cfg.sku.pass.cny === 329 && cfg.sku.pass.usd === 109 && cfg.sku.pass.credits === 8_500, "通行证价格与额度来自服务端目录");
  check(cfg.channels.creem.live && cfg.channels.creem.availableSkus.length === PAID_SKUS.length, "Creem 全量目录就绪后才报告可用");
  check(Object.keys(cfg.channels).join(",") === "creem", "公开支付配置只包含 Creem");
  const liveCheckout = await hit("/api/pay/checkout", { method: "POST", token: tokens.other, body: { sku: "pass", channel: "creem" }, customEnv: { ...env, CREEM_TEST: "0" } });
  const liveCheckoutBody = await liveCheckout.json();
  check(liveCheckout.ok && new URL(liveCheckoutBody.url).pathname.startsWith("/checkout/"), "生产开单不能进入沙盒路径");

  const incomplete = { ...CREEM_PRODUCTS };
  delete incomplete.pass;
  const down = await (await hit("/api/pay/config", { customEnv: { ...env, CREEM_CATALOG_JSON: JSON.stringify(incomplete) } })).json();
  check(down.channels.creem.live === false, "商品目录缺一项时渠道失败关闭");
  const memoryEmailsBefore = outbound.studentEmails.length;
  const providerEmailsBefore = outbound.resendEmails.length;
  const productionDelivery = await sendStudentTransactionalEmail(
    { ...env, APP_MODE: "production" },
    {
      id: "production-route-check",
      idempotencyPrefix: "greenroom-production-check",
      from: { email: "verification@greenroom.test" },
      to: USERS.other[1],
      subject: "Greenroom delivery route check",
      text: "Delivery route check",
      html: "<p>Delivery route check</p>",
    },
  );
  check(
    productionDelivery && outbound.studentEmails.length === memoryEmailsBefore &&
      outbound.resendEmails.length === providerEmailsBefore + 1,
    "生产环境忽略测试邮件绑定并使用带幂等键的真实事务邮件通道",
  );
}

console.log("\nBYOK 永久授权付款、幂等开通与退款");
{
  const userId = USERS.byok[0];
  const disabled = await hit("/api/pay/checkout", { method: "POST", token: tokens.byok,
    body: { sku: "byok_lifetime", channel: "creem" }, customEnv: { ...env, BYOK_ENABLED: "0" } });
  check(disabled.status === 503, "BYOK 未开放时不允许销售永久授权");
  const disabledConfig = await (await hit("/api/pay/config", { customEnv: { ...env, BYOK_ENABLED: "0" } })).json();
  check(!disabledConfig.channels.creem.availableSkus.includes("byok_lifetime"), "BYOK 关闭时公开配置不宣称买断可售");
  const beforeDomestic = outbound.creemCheckouts.length;
  const domestic = await hit("/api/pay/checkout", { method: "POST", token: tokens.byok,
    body: { sku: "byok_lifetime", channel: "creem" }, customEnv: { ...env, STAGING_MARKET_COUNTRY: "CN" } });
  check(domestic.status === 503 && (await domestic.json()).error === "currency-unavailable" &&
    outbound.creemCheckouts.length === beforeDomestic &&
    sqlite.prepare("SELECT COUNT(*) n FROM commerce_intent WHERE user_id=?").get(userId).n === 0,
    "人民币渠道未开放时，服务端拒绝将 68 元买断转成美元结账，且不创建付款意图");
  const opened = await checkout(tokens.byok, "byok_lifetime", "creem", { return_path: "/app/settings/model" });
  check(opened.response.ok && opened.provider.body.product_id === CREEM_PRODUCTS.byok_lifetime,
    "无订阅账户可通过服务端映射购买独立授权");
  check(new URL(opened.provider.body.success_url).searchParams.get("next") === "/app/settings/model",
    "买断结账绑定模型设置回跳");
  const pendingAgain = await checkout(tokens.byok, "byok_lifetime");
  check(pendingAgain.response.ok && pendingAgain.payload.intent_id === opened.payload.intent_id &&
    pendingAgain.payload.url === opened.payload.url && !pendingAgain.provider, "重复购买操作恢复同一待付款结账，不创建重复订单或要求等待一天");
  const event = {
    id: "evt_byok_lifetime", eventType: "checkout.completed",
    object: {
      order: { id: "byok-lifetime-1", transaction: "txn_byok1", amount: 999, currency: "USD", quantity: 1, status: "completed" },
      product: { id: CREEM_PRODUCTS.byok_lifetime, tax_mode: "inclusive" },
      customer: { id: "ctm_byok", email: USERS.byok[1] },
      metadata: { ...opened.provider.body.metadata, user_id: USERS.other[0], sku: "annual" },
    },
  };
  const wrongPrice = await creemHook({ ...event, id: "evt_byok_wrong_price", object: { ...event.object,
    order: { ...event.object.order, id: "byok-wrong-price", amount: 998 } } });
  check(!wrongPrice.ok && !payment("creem", "ord:byok-wrong-price"), "低于 US$9.99 的回调不能开通授权");
  sqlite.exec("CREATE TRIGGER test_byok_grant_failure BEFORE INSERT ON byok_license BEGIN SELECT RAISE(ABORT,'synthetic grant failure'); END;");
  const failed = await creemHook(event);
  check(!failed.ok && payment("creem", "ord:byok-lifetime-1")?.status === "paid" &&
    sqlite.prepare("SELECT COUNT(*) n FROM byok_license WHERE user_id=?").get(userId).n === 0,
    "授权写入失败时认领事务回滚，保留可重试订单");
  sqlite.exec("DROP TRIGGER test_byok_grant_failure;");
  const paid = await creemHook(event);
  const repeated = await creemHook(event);
  const state = await (await hit("/api/byok", { token: tokens.byok })).json();
  const row = payment("creem", "ord:byok-lifetime-1");
  check(paid.ok && repeated.ok && row.status === "claimed" && row.sku === "byok_lifetime" && row.user_id === userId &&
    state.access.source === "lifetime", "签名付款向绑定账号开通永久授权，篡改 metadata 无法改变账号或 SKU");
  check(sqlite.prepare("SELECT COUNT(*) n FROM byok_license WHERE user_id=?").get(userId).n === 1 &&
    sqlite.prepare("SELECT COUNT(*) n FROM credit_lot WHERE user_id=?").get(userId).n === 0 &&
    sqlite.prepare("SELECT COUNT(*) n FROM credit_schedule WHERE user_id=?").get(userId).n === 0 && balance(userId) === 0,
    "重复回调只发一份授权，不发放或排期平台 Credits");
  check(entitlement(userId) === null, "永久授权不伪装成平台订阅");
  const ownedAgain = await checkout(tokens.byok, "byok_lifetime");
  check(ownedAgain.response.status === 409 && ownedAgain.payload.error === "byok-already-owned", "已拥有永久授权的账户不能重复付款");
  const extraCredits = await checkout(tokens.byok, "topup_1k");
  check(extraCredits.response.ok, "永久授权账户可单独购买转写等平台服务所需的现有 Credits 加油包");
  const credits = await (await hit("/api/credits", { token: tokens.byok })).json();
  check(credits.byok?.source === "lifetime" && credits.tier === "free", "账户面板独立展示永久授权与托管方案");
  const orders = await (await hit("/api/pay/orders", { token: tokens.byok })).json();
  check(orders.orders.find(order => order.id === row.id)?.refund.eligible, "无 Credits 的授权订单仍能在七天内申请退款");
  const refund = await hit("/api/pay/refund", { method: "POST", token: tokens.byok, body: { payment_id: row.id } });
  const submitted = await refund.json();
  check(refund.ok && submitted.refund?.status === "submitted" &&
    outbound.creemRefunds.at(-1)?.body?.transaction_id === "txn_byok1", "独立授权可以走现有自助退款通道");
  const locked = await (await hit("/api/byok", { token: tokens.byok })).json();
  check(!locked.access.eligible, "已申请退款的授权不能继续开启模型调用");
  const adjustment = { id: "evt_byok_refund", eventType: "refund.created", object: { id: "ref_byok1",
    status: "succeeded", refund_amount: 999, order: { id: "byok-lifetime-1", amount: 999, currency: "USD" } } };
  const refunded = await creemHook(adjustment);
  const replayRefund = await creemHook(adjustment);
  const revoked = await (await hit("/api/byok", { token: tokens.byok })).json();
  check(refunded.ok && replayRefund.ok && !revoked.access.eligible && row.id === payment("creem", row.ext_id).id &&
    payment("creem", row.ext_id).status === "refunded" &&
    !!sqlite.prepare("SELECT revoked_at FROM byok_license WHERE user_id=?").get(userId).revoked_at,
    "全额退款与重放幂等撤销该订单授权");
  check(entitlement(userId) === null && balance(userId) === 0, "授权退款不写入或改变原有平台方案和余额");
  const repurchase = await checkout(tokens.byok, "byok_lifetime");
  check(repurchase.response.ok, "退款后释放购买限制，允许重新购买");
}

console.log("\n学生优惠、签名结算意图与 Creem 幂等履约");
{
  const denied = await checkout(tokens.student, "pass_student");
  check(denied.response.status === 403 && denied.payload.error === "student-verification-required", "未验证学生身份不能购买学生方案");
  check(denied.provider === null, "资格校验发生在支付供应商外呼之前");

  const cnInstitutionsResponse = await hit(`/api/student/institutions?q=${encodeURIComponent("清华大学")}&country=CN`, {
    token: tokens.student,
  });
  const cnInstitutions = await cnInstitutionsResponse.json();
  check(cnInstitutionsResponse.ok && cnInstitutions.institutions[0]?.name === "清华大学", "中国学校来自教育部 2026 名录");
  check(cnInstitutions.institutions[0]?.school_email_supported === false, "中国学校检索不向境外 ROR 发送查询，资格以学信网或材料审核为准");

  const invalidDate = await hit("/api/student", {
    method: "POST",
    token: tokens.student,
    body: {
      institution_token: cnInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), 1).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), 24).slice(0, 7),
      verification_method: "chsi",
      chsi_code: "ABCD1234EFGH5678",
    },
  });
  check(invalidDate.status === 400, "入学时间晚于当前月份不能用于学生验证");

  const chsiApplication = await hit("/api/student", {
    method: "POST",
    token: tokens.student,
    body: {
      institution_token: cnInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -12).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), 24).slice(0, 7),
      verification_method: "chsi",
      chsi_code: "ABCD1234EFGH5678",
    },
  });
  const chsiResult = await chsiApplication.json();
  check(chsiApplication.ok && chsiResult.student.status === "pending" && chsiResult.student.verified === false, "学信网验证码提交后仍须核验，不会自动授予学生价");
  const chsiSubmittedEmail = outbound.studentEmails.findLast((email) =>
    email?.to === USERS.student[1] && email?.subject?.includes("学生资格申请已收到"));
  check(
    chsiSubmittedEmail?.to === USERS.student[1] &&
      chsiSubmittedEmail?.subject?.includes("学生资格申请已收到") &&
      chsiSubmittedEmail?.html?.includes("student-review-submitted-v1.jpg"),
    "学生资格申请提交后向 Auth 当前邮箱发送品牌进度邮件",
  );
  check(chsiResult.student.applicant_type === "current", "服务端根据未来毕业月份判定当前在校，不信任客户端自报类别");
  const chsiDenied = await checkout(tokens.student, "pass_student");
  check(chsiDenied.response.status === 403, "学信网报告未经审核前仍不能购买学生方案");

  const chsiContextResponse = await hit(`/admin/student/context?user_id=${USERS.student[0]}`, { token: tokens.admin });
  const chsiContext = await chsiContextResponse.json();
  check(chsiContextResponse.ok && chsiContext.evidence[0]?.official_url?.startsWith("https://www.chsi.com.cn/xlcx/bg.do?vcode="), "管理员只能通过官方学信网链接核验报告");
  check(!JSON.stringify(chsiResult).includes("ABCD1234EFGH5678"), "用户状态响应不回传学信网验证码");

  const chsiReview = await hit("/admin/student/review", {
    method: "POST",
    token: tokens.admin,
    body: { user_id: USERS.student[0], decision: "verified", note: "Official CHSI report matched." },
  });
  const chsiReviewed = await chsiReview.json();
  check(chsiReview.ok && chsiReviewed.student.verified === true, "人工核验学信网报告后才授予学生资格");
  const chsiApprovedEmail = outbound.studentEmails.findLast((email) =>
    email?.to === USERS.student[1] && email?.subject?.includes("学生资格审核已通过"));
  check(
    chsiApprovedEmail?.to === USERS.student[1] &&
      chsiApprovedEmail?.subject?.includes("学生资格审核已通过") &&
      chsiApprovedEmail?.html?.includes("student-review-approved-v1.jpg"),
    "学生资格通过后发送学生优惠开通邮件",
  );

  const rorCallsBeforeIndex = outbound.rorUrls.length;
  const indexedInstitutionsResponse = await hit(
    "/api/student/institutions?q=National%20University%20of%20Singapore&country=SG",
    { token: tokens.studentReview },
  );
  const indexedInstitutions = await indexedInstitutionsResponse.json();
  check(
    indexedInstitutionsResponse.ok && indexedInstitutions.institutions[0]?.name === "National University of Singapore" &&
      outbound.rorUrls.length === rorCallsBeforeIndex,
    "常用海外院校直接命中最新 ROR 本地快照，不等待跨境 API",
  );

  const intlInstitutionsResponse = await hit("/api/student/institutions?q=Test%20University&country=SG", {
    token: tokens.studentReview,
  });
  const intlInstitutions = await intlInstitutionsResponse.json();
  check(intlInstitutionsResponse.ok && intlInstitutions.institutions[0]?.source === "ror-v2", "海外学校由 ROR v2 返回并由用户选择");
  check(
    new URL(outbound.rorUrls.at(-1)).searchParams.get("filter")?.includes("locations.geonames_details.country_code:SG") &&
      intlInstitutions.institutions[0]?.country === "SG",
    "ROR 检索按所选国家或地区过滤，避免跨国噪声并缩短结果链路",
  );
  check(
    intlInstitutions.institutions[0]?.school_email_domains?.includes("school.edu.cn"),
    "院校结果携带经过风险过滤的官方邮箱域名",
  );

  const autoApplication = await hit("/api/student", {
    method: "POST",
    token: tokens.studentAuto,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -12).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), 24).slice(0, 7),
      verification_method: "provider",
    },
  });
  const autoApplicationBody = await autoApplication.json();
  check(
    autoApplication.ok && autoApplicationBody.student.verification_step === "email-required",
    "境外院校有可信域名时优先进入学校邮箱自动验证",
  );
  const autoEmailStart = await hit("/api/student/email/start", {
    method: "POST",
    token: tokens.studentAuto,
    body: { school_email: USERS.studentAuto[1], lang: "zh" },
  });
  const autoChallenge = await autoEmailStart.json();
  const autoCode = String(outbound.studentEmails.at(-1)?.text || "").match(/\b\d{6}\b/)?.[0] || "";
  const autoEmailVerify = await hit("/api/student/email/verify", {
    method: "POST",
    token: tokens.studentAuto,
    body: { challenge_id: autoChallenge.challenge_id, code: autoCode },
  });
  const autoVerified = await autoEmailVerify.json();
  check(
    autoEmailStart.ok && autoEmailVerify.ok && autoVerified.student.verified === true &&
      sqlite.prepare("SELECT basis FROM student_status WHERE user_id=?").get(USERS.studentAuto[0])?.basis === "verified-school-email",
    "匹配院校域名并确认验证码后自动开通学生资格，无需人工审核",
  );

  const staleGraduate = await hit("/api/student", {
    method: "POST",
    token: tokens.studentReview,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -48).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), -13).slice(0, 7),
      verification_method: "document",
    },
  });
  check(staleGraduate.status === 403, "毕业超过 12 个月不符合学生优惠条件");

  const recentApplication = await hit("/api/student", {
    method: "POST",
    token: tokens.studentRecent,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -48).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), -6).slice(0, 7),
      verification_method: "document",
    },
  });
  const recentResult = await recentApplication.json();
  check(recentApplication.ok && recentResult.student.applicant_type === "recent_graduate", "服务端根据过去 12 个月内的毕业月份判定近期毕业");

  const rejectedApplication = await hit("/api/student", {
    method: "POST",
    token: tokens.studentRejected,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -36).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), -6).slice(0, 7),
      verification_method: "document",
    },
  });
  check(rejectedApplication.ok, "需补充材料的学生申请可以进入人工审核");
  const rejectedEvidence = await hit("/api/student/evidence", {
    method: "POST",
    token: tokens.studentRejected,
    body: new TextEncoder().encode("%PDF-1.7\nstudent-review-update\n%%EOF"),
    headers: { "Content-Type": "application/pdf" },
  });
  check(rejectedEvidence.ok, "需补充材料的学生申请已提交当前申请批次的证明");
  const rejectedReview = await hit("/admin/student/review", {
    method: "POST",
    token: tokens.admin,
    body: { user_id: USERS.studentRejected[0], decision: "rejected", note: "Please provide a current enrollment or graduation record." },
  });
  const rejectedEmail = outbound.studentEmails.findLast((email) =>
    email?.to === USERS.studentRejected[1] && email?.subject?.includes("学生资格申请需更新"));
  check(
    rejectedReview.ok && rejectedEmail?.to === USERS.studentRejected[1] &&
      rejectedEmail?.subject?.includes("学生资格申请需更新") &&
      rejectedEmail?.html?.includes("student-review-update-v1.jpg"),
    "学生资格未确认时发送清晰的材料更新邮件",
  );

  const documentApplication = await hit("/api/student", {
    method: "POST",
    token: tokens.studentReview,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -18).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), 18).slice(0, 7),
      verification_method: "document",
    },
  });
  const documentResult = await documentApplication.json();
  check(documentApplication.ok && documentResult.student.verification_step === "evidence-required", "无法使用学校邮箱时可降级为在读材料审核");
  check(documentResult.student.applicant_type === "current", "海外申请同样由服务端判定资格类别");

  const deniedAlumniEmail = await hit("/api/student/email/start", {
    method: "POST",
    token: tokens.studentReview,
    body: { school_email: "review@alumni.pku.edu.cn", lang: "zh" },
  });
  check(deniedAlumniEmail.status === 403, "SWOT 校友／滥用域名不能作为学校邮箱证明");

  const emailStart = await hit("/api/student/email/start", {
    method: "POST",
    token: tokens.studentReview,
    body: { school_email: USERS.studentReview[1], lang: "zh" },
  });
  const emailChallenge = await emailStart.json();
  const emailedCode = String(outbound.studentEmails.at(-1)?.text || "").match(/\b\d{6}\b/)?.[0] || "";
  check(
    JSON.stringify(outbound.studentEmails.at(-1)?.from) === JSON.stringify({
      email: "verification@greenroom.test",
      name: "Greenroom",
    }),
    "测试邮件使用结构化 Greenroom 发件人",
  );
  check(emailStart.ok && /^sec_[a-f0-9]{32}$/.test(emailChallenge.challenge_id), "学校邮箱验证码由服务端发送并设置 10 分钟有效期");
  check(/^\d{6}$/.test(emailedCode), "测试收到真实六位验证码而非固定测试口令");
  check(!JSON.stringify(sqlite.prepare("SELECT * FROM student_email_challenge WHERE id=?").get(emailChallenge.challenge_id)).includes(emailedCode), "D1 不保存学校邮箱验证码明文");

  const resendApplication = await hit("/api/student", {
    method: "POST",
    token: tokens.studentResend,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -12).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), 24).slice(0, 7),
      verification_method: "document",
    },
  });
  check(resendApplication.ok, "Resend 投递回归拥有独立待审核申请");
  const resendStart = await hit("/api/student/email/start", {
    method: "POST",
    token: tokens.studentResend,
    body: { school_email: USERS.studentResend[1], lang: "en" },
    customEnv: { ...env, STUDENT_EMAIL: undefined },
  });
  const resendChallenge = await resendStart.json();
  const resendDelivery = outbound.resendEmails.at(-1);
  check(
    resendStart.ok && /^sec_[a-f0-9]{32}$/.test(resendChallenge.challenge_id) &&
      resendDelivery?.body?.from === "Greenroom <verification@greenroom.test>" &&
      resendDelivery?.body?.to?.[0] === USERS.studentResend[1],
    "生产路径通过 Resend 发送品牌学校邮箱验证码",
  );
  check(
    resendDelivery?.idempotencyKey === `greenroom-student-${resendChallenge.challenge_id}` &&
      resendDelivery?.authorization === "Bearer re_test_local_transport_only",
    "Resend 投递使用服务端密钥与稳定幂等键",
  );

  const emailCountBeforeRateLimit = outbound.studentEmails.length;
  const emailRateLimited = await hit("/api/student/email/start", {
    method: "POST",
    token: tokens.studentReview,
    body: { school_email: USERS.studentReview[1], lang: "zh" },
  });
  check(
    emailRateLimited.status === 429 && outbound.studentEmails.length === emailCountBeforeRateLimit,
    "学校邮箱发信频控由 D1 原子拦截，不会多发验证码",
  );

  const emailVerifyAttempts = await Promise.all([1, 2].map(() => hit("/api/student/email/verify", {
    method: "POST",
    token: tokens.studentReview,
    body: { challenge_id: emailChallenge.challenge_id, code: emailedCode },
  })));
  const emailVerifyPayloads = await Promise.all(emailVerifyAttempts.map((response) => response.json()));
  const verifiedIndex = emailVerifyAttempts.findIndex((response) => response.ok);
  check(
    emailVerifyAttempts.filter((response) => response.ok).length === 1 &&
      emailVerifyPayloads[verifiedIndex]?.student?.school_email_verified === true,
    "同一学校邮箱验证码并发提交也只能消费一次",
  );
  const emailOnlyDenied = await checkout(tokens.studentReview, "pass_student");
  check(emailOnlyDenied.response.status === 403, "仅验证学校邮箱仍不能购买学生方案");

  const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF");
  const evidenceUpload = await hit("/api/student/evidence", {
    method: "POST",
    token: tokens.studentReview,
    body: pdf,
    headers: { "Content-Type": "application/pdf" },
  });
  const uploaded = await evidenceUpload.json();
  check(evidenceUpload.ok && uploaded.student.evidence_count === 1, "在读材料写入私有对象存储并进入审核队列");
  const uploadedEvidenceRow = sqlite.prepare(
    "SELECT object_key,secret_cipher FROM student_evidence WHERE user_id=? AND kind='document' ORDER BY created_at DESC LIMIT 1",
  ).get(USERS.studentReview[0]);
  check(
    !!uploadedEvidenceRow?.object_key && studentEvidenceObjects.has(uploadedEvidenceRow.object_key) &&
      !uploadedEvidenceRow.secret_cipher,
    "材料本体只写入私有对象存储，不写入 D1",
  );

  const extraEvidence = await Promise.all(["A", "B", "C"].map((suffix) => hit("/api/student/evidence", {
    method: "POST",
    token: tokens.studentReview,
    body: new TextEncoder().encode(`%PDF-1.7\n${suffix}\n%%EOF`),
    headers: { "Content-Type": "application/pdf" },
  })));
  check(
    extraEvidence.filter((response) => response.ok).length === 2 &&
      sqlite.prepare(
        "SELECT evidence_count FROM student_status WHERE user_id=?",
      ).get(USERS.studentReview[0])?.evidence_count === 3,
    "在读材料并发上传也由 D1 原子封顶为 3 份",
  );

  const documentReview = await hit("/admin/student/review", {
    method: "POST",
    token: tokens.admin,
    body: { user_id: USERS.studentReview[0], decision: "verified", note: "Current enrollment document matched." },
  });
  const documentReviewed = await documentReview.json();
  check(documentReview.ok && documentReviewed.student.verified === true, "当前在读材料经人工复核后授予学生资格");

  const scopeApplication = (token) => hit("/api/student", {
    method: "POST",
    token,
    body: {
      institution_token: intlInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(new Date().toISOString(), -18).slice(0, 7),
      graduation_month: addMonthsIso(new Date().toISOString(), 18).slice(0, 7),
      verification_method: "document",
    },
  });
  await scopeApplication(tokens.studentScopeA);
  const scopeDocument = new TextEncoder().encode("%PDF-1.7\nscope-evidence\n%%EOF");
  const scopeUpload = await hit("/api/student/evidence", {
    method: "POST",
    token: tokens.studentScopeA,
    body: scopeDocument,
    headers: { "Content-Type": "application/pdf" },
  });
  check(scopeUpload.ok, "新申请的材料仅归属当前不可变申请批次");
  await scopeApplication(tokens.studentScopeA);
  const freshScopeContextResponse = await hit(`/admin/student/context?user_id=${USERS.studentScopeA[0]}`, { token: tokens.admin });
  const freshScopeContext = await freshScopeContextResponse.json();
  check(
    freshScopeContextResponse.ok && freshScopeContext.evidence.length === 0,
    "重新提交后管理员不会把上一批材料当成当前证据",
  );
  const staleScopeReview = await hit("/admin/student/review", {
    method: "POST",
    token: tokens.admin,
    body: { user_id: USERS.studentScopeA[0], decision: "verified", note: "Must not use stale evidence." },
  });
  check(!staleScopeReview.ok, "没有当前批次证据时不能通过学生资格");
  await scopeApplication(tokens.studentScopeB);
  const reusedScopeUpload = await hit("/api/student/evidence", {
    method: "POST",
    token: tokens.studentScopeB,
    body: scopeDocument,
    headers: { "Content-Type": "application/pdf" },
  });
  const reusedScopePayload = await reusedScopeUpload.json();
  check(
    reusedScopeUpload.status === 409 && reusedScopePayload.error === "evidence-already-used",
    "已删除原文件的历史材料指纹也不能换账号复用",
  );

  const opened = await checkout(tokens.student, "pass_student");
  check(
    opened.response.ok && !!trustedPaymentUrl(opened.payload.url, "creem", "checkout", env.SITE_ORIGIN),
    "学生通行证可创建符合前端安全策略的 Creem 结算",
  );
  check(
    new URL(opened.payload.url).origin === "https://www.creem.io" &&
      new URL(opened.payload.url).pathname ===
        `/test/checkout/${CREEM_PRODUCTS.pass_student}/${opened.payload.url.match(/ch_[A-Za-z0-9]+/)?.[0]}`,
    "服务端保留 Creem 实际可达的商品结算地址，不再改写到失效文档域名",
  );
  check(new URL(opened.payload.url).searchParams.get("theme") === "dark", "Creem 结算固定使用 Greenroom 深色品牌主题");
  check(
    opened.payload.intent_id === opened.provider?.body?.metadata?.intent_id &&
      opened.payload.sku === "pass_student" && opened.payload.channel === "creem",
    "结算响应返回服务端签发的展示上下文，不从浏览器价格参数推断方案",
  );
  check(opened.provider?.body?.product_id === CREEM_PRODUCTS.pass_student, "结算使用服务端配置的学生商品 ID");
  check(opened.provider?.body?.units === 1, "Creem 结算显式固定购买数量为 1");
  check(opened.provider?.headers?.["x-api-key"] === CREEM_KEY, "Creem API key 只在服务端请求头使用");
  check(/^ci_[a-f0-9]+$/.test(opened.provider?.body?.metadata?.intent_id || ""), "结算带有服务端签名意图 ID");
  check(/^[a-f0-9]{64}$/.test(opened.provider?.body?.metadata?.claim_sig || ""), "结算带有服务端签名声明");

  const intentCountBeforeBadCreemUrl = sqlite.prepare("SELECT COUNT(*) AS count FROM commerce_intent").get().count;
  nextCreemCheckoutResponse = {
    id: "ch_wrongproduct",
    product_id: "prod_other",
    checkout_url: `https://www.creem.io/checkout/${CREEM_PRODUCTS.pass_student}/ch_wrongproduct`,
  };
  const badCreemUrl = await checkout(tokens.studentReview, "pass_student");
  const intentCountAfterBadCreemUrl = sqlite.prepare("SELECT COUNT(*) AS count FROM commerce_intent").get().count;
  check(
    badCreemUrl.response.status === 503 &&
      badCreemUrl.payload.error === "channel-down" &&
      intentCountAfterBadCreemUrl === intentCountBeforeBadCreemUrl,
    "Creem 返回的商品 ID 与本次订单不匹配时失败关闭并清理未消费结算意图",
  );

  const event = {
    id: "evt_student_pass",
    eventType: "checkout.completed",
    object: {
      order: { id: "student-pass-1", amount: 8_900, tax_amount: 400, currency: "USD", quantity: 1, status: "completed" },
      product: { id: CREEM_PRODUCTS.pass_student, tax_mode: "inclusive" },
      customer: { id: "ctm_student", email: USERS.student[1] },
      metadata: {
        ...opened.provider.body.metadata,
        user_id: USERS.other[0],
        sku: "annual",
        email: USERS.other[1],
      },
    },
  };
  const invalidTax = await creemHook({
    ...event,
    id: "evt_student_pass_bad_tax",
    object: {
      ...event.object,
      order: { ...event.object.order, id: "student-pass-bad-tax" },
      product: { ...event.object.product, tax_mode: "exclusive" },
    },
  });
  check(invalidTax.status === 503 && !payment("creem", "ord:student-pass-bad-tax"), "Creem 非含税商品失败关闭且不落账");
  const bad = await creemHook(event, true);
  check(bad.status === 401 && balance(USERS.student[0]) === 0, "错误 Webhook 签名不产生任何额度");
  const emailsBeforeActivation = outbound.resendEmails.length;
  const paid = await creemHook(event, false, { ...env, APP_MODE: "production", STUDENT_EMAIL: undefined });
  check(paid.ok && balance(USERS.student[0]) === 8_500, "有效签名意图向真实购买账号发放 8,500 额度");
  check(balance(USERS.other[0]) === 0, "买家可写 metadata 不能改变履约账号");
  check(payment("creem", "ord:student-pass-1")?.sku === "pass_student", "SKU 由供应商商品 ID 决定");
  check(payment("creem", "ord:student-pass-1")?.tax_minor === 400, "Creem 渠道代收税费进入付款明细");
  const activationRow = sqlite.prepare(
    "SELECT * FROM commerce_notification WHERE payment_id=?",
  ).get(payment("creem", "ord:student-pass-1")?.id);
  const activationDeliveries = outbound.resendEmails.slice(emailsBeforeActivation)
    .filter((delivery) => delivery.idempotencyKey === `greenroom-commerce-${activationRow?.id}`);
  check(
    activationRow?.status === "sent" && activationRow?.user_id === USERS.student[0],
    "付款开通与会员确认通知在同一幂等事务中落账，并由 Webhook 立即发送",
  );
  check(
    activationDeliveries.length === 1 &&
      activationDeliveries[0]?.body?.to?.[0] === USERS.student[1] &&
      activationDeliveries[0]?.body?.html?.includes("/art/commerce/pass.jpg") &&
      activationDeliveries[0]?.body?.text?.includes("8,500 Credits"),
    "Webhook 立即把会员确认邮件发送至 Auth 当前邮箱并复用对应方案素材",
  );
  const unrelatedAt = new Date(Date.now() - 60_000).toISOString();
  sqlite.prepare(
    "INSERT INTO payment (channel,ext_id,sku,units,amount,currency,user_id,status,raw,at,claimed_at,gross_minor) " +
    "VALUES ('creem','scope-notification-1','month',1,24,'USD',?,'claimed','{}',?,?,2400)",
  ).run(USERS.other[0], unrelatedAt, unrelatedAt);
  const unrelatedPaymentId = sqlite.prepare(
    "SELECT id FROM payment WHERE channel='creem' AND ext_id='scope-notification-1'",
  ).get()?.id;
  sqlite.prepare(
    "INSERT INTO commerce_notification " +
    "(id,payment_id,user_id,kind,status,attempts,created_at,updated_at) " +
    "VALUES ('cn_scope_notification_1',?,?,'membership_activated','pending',0,?,?)",
  ).run(unrelatedPaymentId, USERS.other[0], unrelatedAt, unrelatedAt);
  const otherStatus = await hit(`/api/pay/status?intent=${encodeURIComponent(opened.payload.intent_id)}`, {
    token: tokens.other,
  });
  check(otherStatus.status === 404, "其他账号不能枚举或读取本人的结算状态");
  const emailsBeforeStatusRead = outbound.resendEmails.length;
  const ownerStatus = await hit(`/api/pay/status?intent=${encodeURIComponent(opened.payload.intent_id)}`, {
    token: tokens.student,
    customEnv: { ...env, STUDENT_EMAIL: undefined },
  });
  const ownerStatusBody = await ownerStatus.json();
  check(
    ownerStatus.ok && ownerStatusBody.state === "ready" && ownerStatusBody.credits === 8_500,
    "付款成功页只在签名 Webhook 完成真实开通后展示已就位状态",
  );
  check(
    outbound.resendEmails.length === emailsBeforeStatusRead,
    "付款成功页只读状态，不会重复发送 Webhook 已投递的会员确认邮件",
  );
  check(
    sqlite.prepare("SELECT status FROM commerce_notification WHERE id='cn_scope_notification_1'").get()?.status === "pending",
    "本人付款成功页只处理本人的本笔会员通知，不会带动其他用户的待发任务",
  );
  await hit(`/api/pay/status?intent=${encodeURIComponent(opened.payload.intent_id)}`, {
    token: tokens.student,
    customEnv: { ...env, STUDENT_EMAIL: undefined },
  });
  check(
    outbound.resendEmails.filter(
      (delivery) => delivery.idempotencyKey === `greenroom-commerce-${activationRow?.id}`,
    ).length === 1,
    "重复打开付款成功页不会重复发送会员确认邮件",
  );
  sqlite.prepare("DELETE FROM commerce_notification WHERE id='cn_scope_notification_1'").run();
  sqlite.prepare("DELETE FROM payment WHERE id=?").run(unrelatedPaymentId);
  await creemHook(event);
  check(balance(USERS.student[0]) === 8_500, "同一 Creem 事件重放不会重复发放");
}

console.log("\n月度订阅、方案升级与会员加油包");
{
  const monthlyBeforeAnnual = await checkout(tokens.monthAnnual, "month");
  const monthlyBeforeAnnualEnd = addDaysIso(new Date().toISOString(), 31);
  await creemHook({
    id: "evt_month_before_annual",
    eventType: "subscription.paid",
    object: {
      subscription: { id: "sub_month_before_annual" },
      last_transaction: { id: "month_before_annual_tx" },
      order: { amount: 2_400, currency: "USD", quantity: 1, status: "paid" },
      product: { id: CREEM_PRODUCTS.month },
      customer: { id: "ctm_month_annual", email: USERS.monthAnnual[1] },
      metadata: monthlyBeforeAnnual.provider.body.metadata,
      current_period_start_date: new Date().toISOString(),
      current_period_end_date: monthlyBeforeAnnualEnd,
    },
  });
  const annualUpgrade = await checkout(tokens.monthAnnual, "annual");
  check(
    annualUpgrade.response.ok && annualUpgrade.provider?.body?.product_id === CREEM_PRODUCTS.annual,
    "连续包月用户可创建价格确定的连续包年升级结算",
  );
  const annualUpgradeEnd = addDaysIso(new Date().toISOString(), 366);
  await creemHook({
    id: "evt_month_to_annual",
    eventType: "subscription.paid",
    object: {
      subscription: { id: "sub_annual_after_month" },
      last_transaction: { id: "month_to_annual_tx" },
      order: { amount: 17_900, currency: "USD", quantity: 1, status: "paid" },
      product: { id: CREEM_PRODUCTS.annual },
      customer: { id: "ctm_month_annual", email: USERS.monthAnnual[1] },
      metadata: annualUpgrade.provider.body.metadata,
      current_period_start_date: new Date().toISOString(),
      current_period_end_date: annualUpgradeEnd,
    },
  });
  check(balance(USERS.monthAnnual[0]) === 3_600, "升级后保留原月度 Credits，并发放年度方案首月 Credits");
  check(entitlement(USERS.monthAnnual[0])?.tier === "annual", "年度订单确认后将当前权益升级为连续包年");
  check(
    sqlite.prepare("SELECT COUNT(*) AS count FROM credit_schedule WHERE user_id=? AND status='pending'")
      .get(USERS.monthAnnual[0])?.count === 11,
    "连续包年升级建立后续 11 次月度 Credits 发放排期",
  );
  check(
    outbound.creemCancellations.some((item) => item.url.includes("/sub_month_before_annual/cancel")),
    "年度订单确认后停止原月度订阅续费",
  );

  const monthly = await checkout(tokens.month, "month");
  const metadata = monthly.provider.body.metadata;
  const firstEnd = addDaysIso(new Date().toISOString(), 31);
  const first = {
    id: "evt_month_1",
    eventType: "subscription.paid",
    object: {
      subscription: { id: "sub_month_1" },
      last_transaction: { id: "month_tx_1" },
      order: { amount: 2_400, currency: "USD", quantity: 1, status: "paid" },
      product: { id: CREEM_PRODUCTS.month },
      customer: { id: "ctm_month", email: USERS.month[1] },
      metadata,
      current_period_start_date: new Date().toISOString(),
      current_period_end_date: firstEnd,
    },
  };
  await creemHook(first);
  check(balance(USERS.month[0]) === 1_800 && entitlement(USERS.month[0])?.tier === "month", "月度首期发放 1,800 额度并开通月度权益");

  const secondEnd = addDaysIso(firstEnd, 31);
  await creemHook({
    ...first,
    id: "evt_month_2",
    object: {
      ...first.object,
      last_transaction: { id: "month_tx_2" },
      metadata: {},
      current_period_start_date: firstEnd,
      current_period_end_date: secondEnd,
    },
  });
  check(balance(USERS.month[0]) === 3_600, "订阅续费通过服务端 subscription 映射发放下一期额度");
  check(dateOnly(entitlement(USERS.month[0])?.expires) === dateOnly(secondEnd), "订阅权益按供应商账期延长");

  const lifecycleEnd = addDaysIso(secondEnd, 31);
  const lifecycleExpiry = entitlement(USERS.month[0])?.expires;
  const updated = await creemHook({
    id: "evt_month_update",
    eventType: "subscription.update",
    object: {
      id: "sub_month_1",
      status: "active",
      current_period_end_date: lifecycleEnd,
    },
  });
  check(updated.ok && sqlite.prepare(
    "SELECT period_end FROM provider_subscription WHERE channel='creem' AND subscription_id='sub_month_1'",
  ).get()?.period_end === lifecycleEnd, "Creem 官方 subscription.update 事件会同步订阅状态");
  check(entitlement(USERS.month[0])?.expires === lifecycleExpiry, "仅生命周期更新不会伪造已付款周期或延长权益");

  const unpaid = await creemHook({
    id: "evt_month_unpaid",
    eventType: "subscription.unpaid",
    object: {
      id: "sub_month_1",
      status: "unpaid",
      current_period_end_date: addDaysIso(lifecycleEnd, 31),
    },
  });
  check(unpaid.ok && sqlite.prepare(
    "SELECT status FROM provider_subscription WHERE channel='creem' AND subscription_id='sub_month_1'",
  ).get()?.status === "unpaid", "Creem 官方 subscription.unpaid 事件进入付款恢复状态");
  check(entitlement(USERS.month[0])?.expires === lifecycleExpiry, "未付款事件不会延长已购权益");

  const topup = await checkout(tokens.month, "topup_1k");
  check(topup.response.ok && topup.provider.body.product_id === CREEM_PRODUCTS.topup_1k, "有效付费方案可购买 1,000 额度加油包");
  await creemHook({
    id: "evt_topup_1k",
    eventType: "checkout.completed",
    object: {
      order: { id: "topup-1k-1", amount: 1_900, currency: "USD", quantity: 1, status: "completed" },
      product: { id: CREEM_PRODUCTS.topup_1k },
      customer: { id: "ctm_month", email: USERS.month[1] },
      metadata: topup.provider.body.metadata,
    },
  });
  check(balance(USERS.month[0]) === 4_600, "加油包发放 1,000 额度且不改变方案");

  const upgrade = await checkout(tokens.month, "pass_upgrade");
  check(upgrade.response.ok && upgrade.provider.body.product_id === CREEM_PRODUCTS.pass_upgrade, "月度购买后 7 天内可创建校招季通行证升级结算");
  await creemHook({
    id: "evt_pass_upgrade",
    eventType: "checkout.completed",
    object: {
      order: { id: "pass-upgrade-1", amount: 8_500, currency: "USD", quantity: 1, status: "completed" },
      product: { id: CREEM_PRODUCTS.pass_upgrade },
      customer: { id: "ctm_month", email: USERS.month[1] },
      metadata: upgrade.provider.body.metadata,
    },
  });
  check(balance(USERS.month[0]) === 11_300, "升级发放额外 6,700 Credits");
  check(entitlement(USERS.month[0])?.tier === "pass", "升级将权益转换为校招季通行证");
  check(outbound.creemCancellations.some((item) => item.url.includes("/sub_month_1/cancel")), "升级停止原月度订阅后续续费");
  const legacyTopup = payment("creem", "ord:topup-1k-1");
  const automaticBefore = outbound.creemRefunds.length;
  const manual = await hit("/api/pay/refund", {
    method: "POST",
    token: tokens.month,
    body: { payment_id: legacyTopup.id, reason: "missing provider transaction regression" },
  });
  const manualPayload = await manual.json();
  check(manual.ok && manualPayload.refund.status === "needs_review", "缺少已验证交易 ID 的 Creem 旧订单安全转人工审核");
  check(outbound.creemRefunds.length === automaticBefore, "Creem 退款不会使用客户端或猜测出的交易 ID");
}

console.log("\n额度不足证明与应急补额");
{
  sqlite.prepare("UPDATE credit_lot SET remaining=0 WHERE user_id=?").run(USERS.student[0]);
  sqlite.prepare("UPDATE credit_balance SET balance=0 WHERE user_id=?").run(USERS.student[0]);
  const short = await hit("/api/ping", {
    method: "POST",
    token: tokens.student,
    body: {},
    headers: paidOperationHeaders("shortfall"),
  });
  const shortfall = await short.json();
  check(short.status === 402 && typeof shortfall.shortfall_token === "string", "真实额度不足返回绑定账号的短时证明");
  const withoutProof = await checkout(tokens.student, "refill_300");
  check(withoutProof.response.status === 403 && withoutProof.payload.error === "shortfall-proof-required", "没有额度不足证明不能购买应急补额");
  const refill = await checkout(tokens.student, "refill_300", "creem", { shortfall_token: shortfall.shortfall_token });
  check(refill.response.ok, "有效额度不足证明可创建 300 额度补额结算");
  if (refill.provider) {
    await creemHook({
      id: "evt_refill_1",
      eventType: "checkout.completed",
      object: {
        order: { id: "refill-1", transaction: "tx_refill_1", amount: 700, currency: "USD", quantity: 1, status: "completed" },
        product: { id: CREEM_PRODUCTS.refill_300 },
        customer: { id: "ctm_student", email: USERS.student[1] },
        metadata: refill.provider.body.metadata,
      },
    });
  } else {
    check(false, "应急补额结算返回可供签名回调验证的供应商元数据");
  }
  check(balance(USERS.student[0]) === 300, "应急补额发放 300 额度");
  const paidRefill = payment("creem", "ord:refill-1");
  const requestedResponse = await hit("/api/pay/refund", {
    method: "POST",
    token: tokens.student,
    body: { payment_id: paidRefill.id, reason: "local Creem refund regression" },
  });
  const requestedRefund = await requestedResponse.json();
  check(requestedResponse.ok && requestedRefund.refund.status === "submitted", "Creem 自助退款由服务端自动提交并等待签名回调");
  check(outbound.creemRefunds.at(-1)?.body?.transaction_id === "tx_refill_1", "Creem 退款绑定已验证原交易 ID");
  check(outbound.creemRefunds.at(-1)?.headers?.["x-api-key"] === CREEM_KEY, "Creem API key 只在服务端退款请求头使用");
  const blockedDuringCreemRefund = await hit("/api/ping", {
    method: "POST",
    token: tokens.student,
    body: {},
    headers: paidOperationHeaders("creem-refund-pending"),
  });
  check(blockedDuringCreemRefund.status === 409 && (await blockedDuringCreemRefund.json()).error === "refund-pending", "Creem 退款确认前冻结新的 Credits 使用");
  const refunded = await creemHook({
    id: "evt_refund_refill_1",
    eventType: "refund.created",
    object: {
      id: "ref_refill_1",
      object: "refund",
      status: "succeeded",
      refund_amount: 700,
      refund_currency: "USD",
      transaction: {
        id: "tx_refill_1",
        order: "refill-1",
        amount: 700,
        amount_paid: 700,
        currency: "USD",
        status: "refunded",
      },
      order: { id: "refill-1" },
    },
  });
  check(refunded.ok && payment("creem", "ord:refill-1")?.status === "refunded", "Creem 官方 refund_amount 载荷可完成退款入账");
  check(sqlite.prepare("SELECT status FROM refund_request WHERE payment_id=?").get(paidRefill.id)?.status === "approved", "Creem 退款申请与签名供应商结果保持一致");
  check(balance(USERS.student[0]) === 0, "Creem 退款同步撤销该订单尚未使用的 Credits");
}

console.log("\nCreem 年度方案、按月发放与退款");
{
  const opened = await checkout(tokens.annual, "annual", "creem", { return_path: "/app/settings/plan" });
  check(opened.response.ok && !!trustedPaymentUrl(opened.payload.url, "creem", "checkout"), "年度方案仅返回受控 Creem 托管结账地址");
  check(new URL(opened.provider.body.success_url).searchParams.get("next") === "/app/settings/plan", "年度结账回到应用内方案页");
  check(opened.provider.headers["x-api-key"] === CREEM_KEY, "Creem key 只在服务端使用");
  const now = new Date().toISOString();
  const end = addDaysIso(now, 366);
  const annualTransaction = "annual_transaction";
  const event = {
    id: "evt_creem_annual", eventType: "subscription.paid",
    object: {
      id: "sub_annual_1", product: { id: CREEM_PRODUCTS.annual },
      customer: { id: "ctm_annual", email: USERS.annual[1] },
      last_transaction: { id: annualTransaction },
      order: { amount: 17900, currency: "USD", status: "paid", tax_amount: 1700 },
      current_period_start_date: now, current_period_end_date: end,
      metadata: { ...opened.provider.body.metadata, user_id: USERS.other[0], sku: "month", email: USERS.other[1] },
    },
  };
  const bad = await creemHook(event, true);
  check(bad.status === 401 && balance(USERS.annual[0]) === 0, "错误 Creem 签名不产生任何额度");
  const delivered = await creemHook(event);
  check(delivered.ok && balance(USERS.annual[0]) === 1_800, "年度方案付款后先发放首月 1,800 额度");
  check(sqlite.prepare("SELECT COUNT(*) AS n FROM credit_schedule WHERE user_id=?").get(USERS.annual[0]).n === 11, "年度方案创建后续 11 次月度发放排期");
  check(balance(USERS.other[0]) === 0, "可写账号字段不能改变签名意图的履约对象");

  const future = addMonthsIso(now, 1);
  const scheduled = await processDueCreditSchedules(env, addDaysIso(future, 1));
  check(
    scheduled.granted === 2 &&
      balance(USERS.annual[0]) === 3_600 &&
      balance(USERS.monthAnnual[0]) === 5_400,
    "到期排期为每个连续包年方案仅发放当月 1,800 Credits",
  );
  const upgradedAnnualPayment = payment("creem", "tx:month_to_annual_tx");
  const upgradedAnnualRefund = await hit("/api/pay/refund", {
    method: "POST",
    token: tokens.monthAnnual,
    body: { payment_id: upgradedAnnualPayment.id, reason: "month-to-annual rollback regression" },
  });
  check(upgradedAnnualRefund.ok, "连续包年升级在退款窗口内可提交退款");
  await creemHook({
    id: "evt_refund_month_to_annual",
    eventType: "refund.created",
    object: {
      id: "ref_month_to_annual",
      status: "succeeded",
      refund_amount: 17_900,
      refund_currency: "USD",
      transaction: {
        id: "month_to_annual_tx",
        amount: 17_900,
        amount_paid: 17_900,
        currency: "USD",
        status: "refunded",
      },
    },
  });
  const restoredMonthlySubscription = sqlite.prepare(
    "SELECT status,policy_cancel_reason FROM provider_subscription " +
    "WHERE channel='creem' AND subscription_id='sub_month_before_annual'",
  ).get();
  check(
    payment("creem", "tx:month_to_annual_tx")?.status === "refunded" &&
      entitlement(USERS.monthAnnual[0])?.tier === "month" &&
      balance(USERS.monthAnnual[0]) === 1_800,
    "升级退款撤销年度 Credits，并恢复原月度权益",
  );
  check(
    restoredMonthlySubscription?.status === "active" && restoredMonthlySubscription?.policy_cancel_reason == null &&
      outbound.creemResumes.some((item) => item.url.includes("/sub_month_before_annual/resume")),
    "升级退款通过支付服务商恢复原月度续费，而不是静默停订",
  );
  check(
    sqlite.prepare("SELECT COUNT(*) AS n FROM credit_schedule WHERE user_id=? AND status='pending'")
      .get(USERS.monthAnnual[0])?.n === 0,
    "升级退款取消尚未发放的年度 Credits 排期",
  );
  await creemHook(event);
  check(balance(USERS.annual[0]) === 3_600, "Creem 交易重放不重复发放或重复建排期");

  sqlite.prepare(
    "INSERT INTO payment " +
    "(channel,ext_id,sku,units,amount,currency,user_id,status,raw,at,customer_id) " +
    "VALUES ('creem','ord:later-cross-channel-topup','topup_1k',1,19,'USD',?,'claimed',?,?,?)",
  ).run(
    USERS.annual[0],
    JSON.stringify({ object: { customer: { id: "ctm_unrelated_topup" } } }),
    addDaysIso(now, 1),
    "ctm_unrelated_topup",
  );

  const portal = await hit("/api/pay/portal", { method: "POST", token: tokens.annual });
  const portalPayload = await portal.json();
  check(
    portal.ok && portalPayload.channel === "creem" &&
      !!trustedPaymentUrl(portalPayload.url, portalPayload.channel, "portal", env.SITE_ORIGIN),
    "订阅用户可打开与订单渠道绑定且符合前端安全策略的支付服务商门户",
  );
  check(
    outbound.creemPortals.some((item) => item.customer_id === "ctm_annual"),
    "后来购买其他渠道加油包也不会改变当前订阅的门户与 customer ID",
  );

  const paidRow = payment("creem", `tx:${annualTransaction}`);
  const reservedAt = new Date().toISOString();
  sqlite.prepare(
    "INSERT INTO credit_reservation " +
    "(request_id,user_id,action,amount,state,at,updated,reason,ref) " +
    "VALUES (?,?,?,?, 'pending',?,?,NULL,?)",
  ).run("refund-release-race", USERS.annual[0], "chat", 1, reservedAt, reservedAt, "refund-race-check");
  check(
    sqlite.prepare("SELECT state FROM credit_reservation WHERE request_id='refund-release-race'").get()?.state === "reserved",
    "退款前保留一笔在途 Credits 预留用于竞态回归",
  );
  const request = await hit("/api/pay/refund", {
    method: "POST",
    token: tokens.annual,
    body: { payment_id: paidRow.id, reason: "local regression" },
  });
  const requested = await request.json();
  check(request.ok && requested.refund.status === "submitted", "7 天内且使用不超过 20% 可提交自助退款");
  check(outbound.creemRefunds.at(-1)?.body?.transaction_id === annualTransaction, "退款请求由服务端绑定原交易");
  const beforeBlockedUse = balance(USERS.annual[0]);
  const blockedUse = await hit("/api/ping", {
    method: "POST",
    token: tokens.annual,
    body: {},
    headers: paidOperationHeaders("annual-refund-pending"),
  });
  const blockedPayload = await blockedUse.json();
  check(blockedUse.status === 409 && blockedPayload.error === "refund-pending", "供应商确认退款前统一冻结新的额度预留");
  check(balance(USERS.annual[0]) === beforeBlockedUse, "退款等待期被拒任务不扣额度");

  await creemHook({
    id: "evt_creem_refund_annual", eventType: "refund.created",
    object: { id: "ref_annual_1", status: "succeeded", refund_amount: 17900,
      transaction: { id: annualTransaction, amount: 17900, currency: "USD" } },
  });
  check(payment("creem", `tx:${annualTransaction}`)?.status === "refunded", "供应商确认后订单更新为已退款");
  check(balance(USERS.annual[0]) === 0, "退款只收回该订单尚未使用的额度且余额不为负");
  sqlite.prepare(
    "UPDATE credit_reservation SET state='released',updated=?,reason='provider-refund' " +
    "WHERE request_id='refund-release-race' AND state='reserved'",
  ).run(new Date().toISOString());
  check(balance(USERS.annual[0]) === 0, "退款墓碑阻止在途任务失败后把 Credits 还回账户");
  check(sqlite.prepare("SELECT COUNT(*) AS n FROM credit_schedule WHERE user_id=? AND status='canceled'").get(USERS.annual[0]).n === 10, "退款取消尚未发放的年度排期");
  const staleSchedule = sqlite.prepare(
    "SELECT id FROM credit_schedule WHERE user_id=? AND status='canceled' ORDER BY id LIMIT 1",
  ).get(USERS.annual[0]);
  sqlite.prepare("UPDATE credit_schedule SET status='granting',due_at=? WHERE id=?")
    .run(new Date().toISOString(), staleSchedule.id);
  const lateSchedule = await processDueCreditSchedules(env, addDaysIso(new Date().toISOString(), 1));
  check(
    lateSchedule.canceled === 1 && balance(USERS.annual[0]) === 0 &&
      sqlite.prepare("SELECT status FROM credit_schedule WHERE id=?").get(staleSchedule.id)?.status === "canceled",
    "退款与月度发放并发时，过期重试会安全取消而不是补发 Credits",
  );
  check(sqlite.prepare("SELECT status FROM refund_request WHERE payment_id=?").get(paidRow.id)?.status === "approved", "退款申请与供应商结果保持一致");
}

console.log("\n学生订阅资格到期与续费边界");
{
  const now = new Date().toISOString();
  const creemVerifiedUntil = addDaysIso(now, 15);
  await env.DB.prepare(
    "INSERT INTO student_status " +
    "(user_id,status,account_email,institution,graduation_date,basis,submitted_at,verified_at,expires_at,applicant_type) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).bind(
    USERS.studentCreem[0],
    "verified",
    USERS.studentCreem[1],
    "Test University",
    addDaysIso(now, 180),
    "document",
    now,
    now,
    creemVerifiedUntil,
    "current",
  ).run();
  const creemOpened = await checkout(tokens.studentCreem, "month_student");
  const creemEnd = addDaysIso(now, 31);
  const creemEvent = {
    id: "evt_creem_student_month",
    eventType: "subscription.paid",
    object: {
      subscription: { id: "sub_creem_student_month" },
      last_transaction: { id: "creem_student_month_tx_1" },
      order: { amount: 1_900, currency: "USD", quantity: 1, status: "paid" },
      product: { id: CREEM_PRODUCTS.month_student, tax_mode: "inclusive" },
      customer: { id: "ctm_creem_student", email: USERS.studentCreem[1] },
      metadata: creemOpened.provider.body.metadata,
      current_period_start_date: now,
      current_period_end_date: creemEnd,
    },
  };
  await creemHook(creemEvent);
  const creemMapped = sqlite.prepare(
    "SELECT * FROM provider_subscription WHERE channel='creem' AND subscription_id='sub_creem_student_month'",
  ).get();
  check(
    creemMapped?.eligibility_expires_at === dateOnly(creemVerifiedUntil) &&
      creemMapped?.status === "scheduled_cancel",
    "Creem 学生订阅同样记录核验到期日并在资格边界停止续费",
  );
  check(
    balance(USERS.studentCreem[0]) === 1_800 &&
      entitlement(USERS.studentCreem[0])?.cancel_at_period_end === 1,
    "Creem 已付学生周期照常履约，但不会越过核验有效期续费",
  );
  check(
    outbound.creemCancellations.some((item) => item.url.includes("/sub_creem_student_month/cancel")),
    "Creem 学生订阅已调用供应商期末取消能力",
  );

  const graduateInstitutionsResponse = await hit("/api/student/institutions?q=Graduate%20Institute&country=SG", {
    token: tokens.studentCreem,
  });
  const graduateInstitutions = await graduateInstitutionsResponse.json();
  const furtherStudy = await hit("/api/student", {
    method: "POST",
    token: tokens.studentCreem,
    body: {
      institution_token: graduateInstitutions.institutions[0].institution_token,
      enrollment_start_month: addMonthsIso(now, -2).slice(0, 7),
      graduation_month: addMonthsIso(now, 24).slice(0, 7),
      verification_method: "document",
    },
  });
  check(
    furtherStudy.ok && (await furtherStudy.json()).student.institution === graduateInstitutions.institutions[0].name,
    "用户继续深造或更换学校时可用当前院校重新提交资格",
  );
  const furtherStudyEvidence = await hit("/api/student/evidence", {
    method: "POST",
    token: tokens.studentCreem,
    body: new TextEncoder().encode("%PDF-1.7\nfurther-study-current-enrollment\n%%EOF"),
    headers: { "Content-Type": "application/pdf" },
  });
  check(furtherStudyEvidence.ok, "新学段材料归入新的申请批次");
  const furtherStudyReview = await hit("/admin/student/review", {
    method: "POST",
    token: tokens.admin,
    body: {
      user_id: USERS.studentCreem[0],
      decision: "verified",
      note: "Current enrollment at the new institution matched.",
    },
  });
  check(furtherStudyReview.ok, "新学校在读材料通过后更新当前学生资格");
  const resumableStatus = await (await hit("/api/student", { token: tokens.studentCreem })).json();
  check(
    resumableStatus.student.renewal?.action === "resume" && resumableStatus.student.renewal?.can_resume === true,
    "重新认证后仅把系统发起的停续费标记为可恢复",
  );
  const resumedCreem = await hit("/api/student/subscription/resume", {
    method: "POST",
    token: tokens.studentCreem,
    body: {},
  });
  const resumedCreemBody = await resumedCreem.json();
  const creemRenewal = sqlite.prepare(
    "SELECT status,policy_cancel_reason FROM provider_subscription " +
    "WHERE channel='creem' AND subscription_id='sub_creem_student_month'",
  ).get();
  check(
    resumedCreem.ok && resumedCreemBody.student.renewal?.action === "none" &&
      creemRenewal?.status === "active" && creemRenewal?.policy_cancel_reason == null &&
      entitlement(USERS.studentCreem[0])?.cancel_at_period_end === 0,
    "用户确认后恢复 Creem 学生续费并清除期末取消标记",
  );
  check(
    outbound.creemResumes.some((item) => item.url.includes("/sub_creem_student_month/resume")),
    "Creem 恢复操作调用官方 resume endpoint",
  );
  sqlite.prepare(
    "UPDATE provider_subscription SET status='scheduled_cancel',policy_cancel_reason=NULL " +
    "WHERE channel='creem' AND subscription_id='sub_creem_student_month'",
  ).run();
  const resumeCountBeforeExternalCancel = outbound.creemResumes.length;
  const externalCancelResume = await hit("/api/student/subscription/resume", {
    method: "POST",
    token: tokens.studentCreem,
    body: {},
  });
  check(
    externalCancelResume.status === 409 && outbound.creemResumes.length === resumeCountBeforeExternalCancel,
    "用户或支付服务商发起的停续费不会被学生重新认证误恢复",
  );

  const opened = await checkout(tokens.studentReview, "annual_student", "creem");
  check(opened.response.ok, "已验证学生可购买年度学生方案");
  const end = addDaysIso(now, 366);
  const event = {
    id: "evt_student_annual", eventType: "subscription.paid",
    object: { id: "sub_student_annual_1", product: { id: CREEM_PRODUCTS.annual_student },
      customer: { id: "ctm_student_annual", email: USERS.studentReview[1] },
      last_transaction: { id: "student_annual_tx" },
      order: { amount: 14900, currency: "USD", status: "paid" },
      current_period_start_date: now, current_period_end_date: end,
      metadata: opened.provider.body.metadata },
  };
  const hook = await creemHook(event);
  check(hook.ok, "年度学生方案首次付款成功");
  const mapped = sqlite.prepare(
    "SELECT * FROM provider_subscription WHERE channel='creem' AND subscription_id='sub_student_annual_1'",
  ).get();
  const verifiedUntil = sqlite.prepare(
    "SELECT expires_at FROM student_status WHERE user_id=?",
  ).get(USERS.studentReview[0])?.expires_at;
  check(
    mapped?.eligibility_expires_at === verifiedUntil && mapped?.status === "scheduled_cancel",
    "学生订阅记录当次核验到期日，不允许学生价无限续期",
  );
  check(
    balance(USERS.studentReview[0]) === 1_800 &&
      dateOnly(entitlement(USERS.studentReview[0])?.expires) === dateOnly(end) &&
      entitlement(USERS.studentReview[0])?.cancel_at_period_end === 1,
    "已付费的学生年度周期照常履约，但在期末停止续费",
  );
  check(
    outbound.creemCancellations.some((item) => item.url.includes("/sub_student_annual_1/cancel")),
    "Creem 学生订阅按官方期末取消语义执行",
  );
  sqlite.prepare(
    "UPDATE student_status SET status='verified',expires_at=? WHERE user_id=?",
  ).run(addDaysIso(now, 395).slice(0, 10), USERS.studentReview[0]);
  const resumedStudentAnnual = await hit("/api/student/subscription/resume", {
    method: "POST",
    token: tokens.studentReview,
    body: {},
  });
  check(
    resumedStudentAnnual.ok && outbound.creemResumes.some((item) => item.url.endsWith("/sub_student_annual_1/resume")),
    "Creem 重新认证后通过官方 resume 端点 恢复学生续费",
  );

  const reminderNow = new Date().toISOString();
  const reminderPeriodEnd = addDaysIso(reminderNow, 7);
  const obsoleteAccountEmail = "obsolete-account@example.com";
  const currentAccountEmail = "current-renewal@example.com";
  sqlite.prepare(
    "UPDATE student_status SET status='verified',account_email=?,expires_at=? WHERE user_id=?",
  ).run(obsoleteAccountEmail, addDaysIso(reminderNow, 2), USERS.studentReview[0]);
  authoritativeAuthEmails.set(USERS.studentReview[0], currentAccountEmail);
  sqlite.prepare(
    "UPDATE provider_subscription SET status='active',period_end=?,eligibility_expires_at=?," +
    "policy_cancel_reason=NULL,policy_cancel_requested_at=NULL,updated_at=? " +
    "WHERE channel='creem' AND subscription_id='sub_student_annual_1'",
  ).run(reminderPeriodEnd, addDaysIso(reminderNow, 2), reminderNow);
  const reminderEmailsBefore = outbound.resendEmails.length;
  const scheduledEnv = { ...env, STUDENT_EMAIL: undefined };
  await worker.scheduled(
    { cron: "*/15 * * * *", scheduledTime: Date.now() },
    { ...scheduledEnv, AUTH_SERVICE: undefined },
    ctx,
  );
  await drain();
  check(
    outbound.resendEmails.length === reminderEmailsBefore &&
      sqlite.prepare(
        "SELECT COUNT(*) AS count FROM student_renewal_notice WHERE channel='creem' " +
        "AND subscription_id='sub_student_annual_1' AND period_end=?",
      ).get(reminderPeriodEnd)?.count === 0,
    "无法从 Auth 确认当前账号邮箱时不创建或发送续费提醒",
  );
  await worker.scheduled({ cron: "*/15 * * * *", scheduledTime: Date.now() }, scheduledEnv, ctx);
  await drain();
  const reminderRow = sqlite.prepare(
    "SELECT * FROM student_renewal_notice WHERE channel='creem' " +
    "AND subscription_id='sub_student_annual_1' AND period_end=?",
  ).get(reminderPeriodEnd);
  const reminderDeliveries = outbound.resendEmails.slice(reminderEmailsBefore)
    .filter((delivery) => delivery.idempotencyKey === `greenroom-student-${reminderRow?.id}`);
  check(
    reminderDeliveries.length === 1 && reminderRow?.kind === "eligibility_7d" && reminderRow?.status === "sent",
    "学生资格不足以覆盖续费时向 Auth 当前邮箱发送 7 天事务提醒并持久化状态",
  );
  check(
    !outbound.resendEmails.slice(reminderEmailsBefore)
      .some((delivery) => delivery.body?.to?.[0] === obsoleteAccountEmail),
    "申请时遗留的旧账号邮箱不会收到续费信息",
  );
  check(
    reminderDeliveries[0]?.idempotencyKey === `greenroom-student-${reminderRow?.id}` &&
      reminderDeliveries[0]?.body?.text?.includes("不会自动按标准价格扣款") &&
      reminderDeliveries[0]?.body?.html?.includes("/app/settings/plan?focus=student"),
    "续费提醒使用稳定幂等键、明确不自动涨价并返回 App 学生验证入口",
  );
  const reminderEmailsAfterFirstRun = outbound.resendEmails.length;
  await worker.scheduled({ cron: "*/15 * * * *", scheduledTime: Date.now() }, scheduledEnv, ctx);
  await drain();
  check(
    outbound.resendEmails.length === reminderEmailsAfterFirstRun &&
      sqlite.prepare(
        "SELECT COUNT(*) AS count FROM student_renewal_notice WHERE channel='creem' " +
        "AND subscription_id='sub_student_annual_1' AND period_end=?",
      ).get(reminderPeriodEnd)?.count === 1,
    "Cron 重入不会重复发送同一续费窗口通知",
  );
}

console.log("\n退役渠道失败关闭");
{
  const before = sqlite.prepare("SELECT COUNT(*) AS n FROM payment").get().n;
  for (const channel of ["afdian", "paddle"]) {
    const staleEnv = { ...env, PAY_AFDIAN_ENABLED: "1", PAY_PADDLE_CHECKOUT_ENABLED: "1", PAY_PADDLE_WEBHOOK_ENABLED: "1" };
    const opening = await hit("/api/pay/checkout", { method: "POST", token: tokens.other, body: { sku: "pass", channel }, customEnv: staleEnv });
    check(opening.status === 503, `退役渠道 ${channel} 无法开单`);
    const hook = await hit(`/api/pay/hook/${channel}`, { method: "POST", body: {}, customEnv: staleEnv });
    check(!hook.ok, `退役渠道 ${channel} 不再接受支付通知`);
    check(!trustedPaymentUrl("https://www.creem.io/checkout/prod_pass/ch_test", channel, "checkout"), `退役渠道 ${channel} 不能通过安全回跳验证`);
  }
  const claim = await hit("/api/pay/claim", { method: "POST", token: tokens.other, body: { order: "retired-order" } });
  check(!claim.ok, "订单号认领接口已退役");
  check(sqlite.prepare("SELECT COUNT(*) AS n FROM payment").get().n === before, "退役渠道请求不会写入订单或发放权益");
}

console.log("\n通用邀请归因与首次有效任务奖励");
{
  const summary = await (await hit("/api/referral", { token: tokens.inviter })).json();
  check(/^[23456789A-HJ-NP-Z]{9}$/.test(summary.code), "邀请人获得不易混淆的 9 位邀请码");
  check(summary.rules.experience_referrals_per_month === 10, "公开规则声明体验裂变每月最多计入 10 位受邀人");
  const self = await hit("/api/referral/accept", { method: "POST", token: tokens.inviter, body: { code: summary.code } });
  check(self.status === 409, "禁止自我邀请");
  const accepted = await hit("/api/referral/accept", { method: "POST", token: tokens.invitee, body: { code: summary.code } });
  check(accepted.ok, "邀请链接对所有用户开放，不限学生");

  env.TRIAL_CREDITS = "300";
  await hit("/api/credits", { token: tokens.invitee });
  const first = await hit("/api/ping", {
    method: "POST",
    token: tokens.invitee,
    body: {},
    headers: paidOperationHeaders("invitee-first"),
  });
  check(first.ok && outbound.modelCalls === 1, "受邀人首次完成真实的计费任务");
  const inviteeReward = sqlite.prepare("SELECT COALESCE(SUM(granted),0) AS n FROM credit_lot WHERE user_id=? AND source='referral'").get(USERS.invitee[0]).n;
  const inviterReward = sqlite.prepare("SELECT COALESCE(SUM(granted),0) AS n FROM credit_lot WHERE user_id=? AND source='referral'").get(USERS.inviter[0]).n;
  check(inviteeReward === 200 && inviterReward === 100, "首次有效任务向受邀人发放 200、邀请人发放 100 额度");
  await hit("/api/ping", {
    method: "POST",
    token: tokens.invitee,
    body: {},
    headers: paidOperationHeaders("invitee-repeat"),
  });
  const inviterAfter = sqlite.prepare("SELECT COALESCE(SUM(granted),0) AS n FROM credit_lot WHERE user_id=? AND source='referral'").get(USERS.inviter[0]).n;
  check(inviterAfter === 100, "后续任务不会重复发放首次体验奖励");

  for (let index = 0; index < 10; index += 1) {
    const suffix = String(index).padStart(12, "0");
    const userId = `88888888-8888-4888-8888-${suffix}`;
    const token = await jwtFor(userId, `invitee-${index}@example.com`);
    const acceptedExtra = await hit("/api/referral/accept", { method: "POST", token, body: { code: summary.code } });
    check(acceptedExtra.ok, `第 ${index + 2} 位受邀人可完成归因`);
    await hit("/api/credits", { token });
    const experienced = await hit("/api/ping", {
      method: "POST",
      token,
      body: {},
      headers: paidOperationHeaders(`invitee-${index + 2}`),
    });
    check(experienced.ok, `第 ${index + 2} 位受邀人可完成有效任务`);
  }
  const cappedSlots = sqlite.prepare(
    "SELECT COUNT(*) AS n FROM referral_experience_slot WHERE inviter_user_id=? AND month=?",
  ).get(USERS.inviter[0], new Date().toISOString().slice(0, 7)).n;
  const cappedReward = sqlite.prepare(
    "SELECT COALESCE(SUM(granted),0) AS n FROM credit_lot WHERE user_id=? AND source='referral'",
  ).get(USERS.inviter[0]).n;
  check(cappedSlots === 10 && cappedReward === 1_000, "体验裂变并发安全地封顶为每位邀请人每月 10 次奖励");
}

console.log("\n退款与邀请奖励延迟任务");
{
  const at = addDaysIso(new Date().toISOString(), -8);
  sqlite.prepare(
    "INSERT INTO payment " +
    "(channel,ext_id,sku,units,amount,currency,user_id,status,raw,at,claimed_at,gross_minor) " +
    "VALUES ('creem','referral-race-1','pass',1,109,'USD',?,'claimed','{}',?,?,10900)",
  ).run(USERS.invitee[0], at, at);
  const referralPayment = payment("creem", "referral-race-1");
  await queueReferralPurchaseReward(env, referralPayment, SKU.pass, at);
  sqlite.prepare(
    "INSERT INTO credit_lot_revoke " +
    "(request_id,user_id,payment_channel,payment_ext_id,at,reason) VALUES (?,?,?,?,?,?)",
  ).run(
    "referral-race-tombstone",
    USERS.invitee[0],
    "creem",
    "referral-race-1",
    new Date().toISOString(),
    "provider-refund",
  );
  const reward = sqlite.prepare(
    "SELECT id FROM referral_reward WHERE payment_channel='creem' AND payment_ext_id='referral-race-1'",
  ).get();
  sqlite.prepare("UPDATE referral_reward SET status='granting' WHERE id=?").run(reward.id);
  const settled = await processReferralRewards(env, new Date().toISOString());
  check(
    settled.canceled === 1 &&
      sqlite.prepare("SELECT status FROM referral_reward WHERE id=?").get(reward.id)?.status === "canceled" &&
      sqlite.prepare("SELECT COUNT(*) AS n FROM referral_reward_slot WHERE reward_id=?").get(reward.id)?.n === 0 &&
      sqlite.prepare(
        "SELECT COUNT(*) AS n FROM credit_lot WHERE payment_channel='creem' AND payment_ext_id='referral-race-1'",
      ).get()?.n === 0,
    "退款墓碑会取消已被定时任务领取的购买邀请奖励及其占位",
  );
}

console.log("\n统一运营控制台");
{
  const day = new Date().toISOString().slice(0, 10);
  sqlite.prepare(
    "INSERT INTO upstream_cost_daily " +
    "(day,service,provider,model,endpoint,basis,unit,currency,calls,quantity,cost_native,cny) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(day, "dashscope", "Alibaba Cloud", "paraformer-realtime-v2", "listen", "estimated", "second", "CNY", 1, 60, 0.0144, 0.0144);
  sqlite.prepare(
    "INSERT INTO upstream_cost_attribution_daily (day,user_id,endpoint,action,service,calls,credits,cny) " +
    "VALUES (?,?,?,?,?,?,?,?)",
  ).run(day, USERS.invitee[0], "listen", "listen_min", "dashscope", 1, 4, 0.0144);

  const anonymous = await hit("/admin/commercialization?days=30");
  check(anonymous.status === 401, "经营数据拒绝匿名访问");
  const ordinary = await hit("/admin/commercialization?days=30", { token: tokens.month });
  check(ordinary.status === 403, "经营数据拒绝非管理员账号");

  const commerceResponse = await hit("/admin/commercialization?days=30", { token: tokens.admin });
  const commerce = await commerceResponse.json();
  check(commerceResponse.ok && commerce.range.days === 30, "管理员可读取指定周期的经营快照");
  check(commerce.providerCosts.some((row) => row.service === "dashscope" && row.basis === "estimated"), "成本明细单列 ASR 估算成本");
  check(commerce.providerCosts.some((row) => row.service !== "dashscope" && row.basis === "reported"), "成本明细保留模型渠道实报成本");
  check(commerce.attribution.some((row) => row.action === "listen_min"), "成本可归因到具体产品动作");
  check(commerce.summary.revenueCny > 0 && commerce.summary.paymentFeeCny > 0, "收入净额与支付费用分开汇总");
  check(commerce.summary.paymentTaxCny > 0, "渠道代收税费从净收入中扣除并单独汇总");
  check(commerce.assumptions.paymentFees.estimatedOrders > 0, "未回传费用的订单明确计入估算口径");
  check(commerce.payments.some((row) => row.status === "refunded" && row.refunded_minor === 17_900), "退款金额进入经营明细且不计入净收入");
  check(commerce.economics.annual.visibility === "primary" && commerce.economics.annual.credits === SKU.annual.credits, "单位经济直接使用生产商品目录");
  check(commerce.economics.byok_lifetime.cny.revenue === 68 && commerce.economics.byok_lifetime.usd.revenue === 9.99 &&
    commerce.economics.byok_lifetime.credits === 0, "买断经营数据保留人民币 68 元与 US$9.99 的独立定价，不发放 Credits");

  const usageResponse = await hit("/admin/usage?days=30", { token: tokens.admin });
  const usage = await usageResponse.json();
  check(usageResponse.ok && usage.cost.rows.some((row) => row.service === "dashscope"), "成本追踪接口返回按服务拆分的日账");
  check(usage.coverage.some((row) => row.id === "payment-fees" && row.status === "tracked"), "数据覆盖明确标记支付费用已追踪");
}

globalThis.fetch = originalFetch;
console.log("");
if (failures.length) {
  console.error(`商业化 V1 支付链路不通过，共 ${failures.length} 处：`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}
console.log("商业化 V1 支付链路通过：目录、资格、签名意图、Creem、额度批次、退款、补额、邀请与成本利润追踪均运行生产代码验证。");
