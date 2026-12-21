// 额度预留在并发下的不变量。对应 GR-BILLING-001。
//
// 核心两条走 SELF.fetch 的完整 HTTP 路径；其余直接验证数据库兜底与预留幂等键。
// 全部只碰假的本地上游，不依赖外网或生产数据。
import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../../src/index.js";
import { bearer } from "../helpers/auth.js";
import { seedCredits } from "../helpers/setup.js";

/* 令牌里的 sub 就是这个账号，所以打真实入口时扣的是同一行余额。 */
const USER = "11111111-2222-3333-4444-555555555555";

/** 使用池子和 setup 已配置的同一受控 hosted 环境，不在 SELF 外另换认证项目。 */
async function hostedGate() {
  expect(env.APP_MODE).toBe("staging");
  expect(env.AUTH_PROVIDER).toBe("cloudflare");
  expect(env.AUTH_BASE_URL).toBe("https://auth.test");
  expect(env.ADMIN_EMAILS).not.toContain("tester@example.com");
  expect(env.MODEL_API_KEY).toBeTruthy();
}

/**
 * 等完整模型调用链路与预留状态落盘。
 *
 * usage 与结算挂在 ctx.waitUntil 上，所以 SELF.fetch 的 Promise 兑现了不代表状态已
 * 全部稳定。这里同时观察调用数、余额、账本与预留状态，连续十次不变化才返回。
 */
async function settleCharges(expectedRequests, budgetMs = 30000) {
  const started = Date.now();
  let stable = 0;
  let previous = "";
  let snapshot = null;
  while (Date.now() - started < budgetMs) {
    const [usage, balance, ledger, reservations] = await Promise.all([
      env.DB.prepare("SELECT calls,tok_in FROM usage WHERE user_id=? AND endpoint='model'").bind(USER).first(),
      env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first(),
      env.DB.prepare(
        "SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM credit_ledger " +
        "WHERE user_id=? AND action='chat' AND ref LIKE 'settle:%'"
      ).bind(USER).first(),
      env.DB.prepare(
        "SELECT state,COUNT(*) AS n FROM credit_reservation WHERE user_id=? GROUP BY state"
      ).bind(USER).all(),
    ]);
    const states = Object.fromEntries((reservations.results || []).map((r) => [r.state, r.n | 0]));
    snapshot = {
      attempts: usage ? usage.calls | 0 : 0,
      outbound: usage ? Math.floor((usage.tok_in | 0) / 10) : 0,
      balance: balance ? balance.balance | 0 : null,
      succeeded: ledger ? ledger.n | 0 : 0,
      spent: ledger ? -(ledger.amount | 0) : 0,
      states,
    };
    snapshot.rejected = Math.max(0, snapshot.attempts - snapshot.succeeded);
    const signature = JSON.stringify(snapshot);
    stable = signature === previous ? stable + 1 : 0;
    previous = signature;
    if (snapshot.attempts === expectedRequests && snapshot.outbound > 0 && snapshot.succeeded > 0 &&
        (states.pending || 0) === 0 && (states.reserved || 0) === 0 && stable >= 10) {
      return snapshot;
    }
    await scheduler.wait(100);
  }
  throw new Error(
    `完整调用链路未落定：等了 ${budgetMs}ms，最后状态 ${JSON.stringify(snapshot)}，` +
    `预期收到 ${expectedRequests} 次调用`
  );
}

/** 一次真实的模型调用：SELF.fetch → gate → 预留 → 假上游 → 结算。 */
let modelCallSequence = 0;
async function callModel(authHeaders) {
  const operationId = `credit-burst:${++modelCallSequence}`;
  const response = await SELF.fetch("https://greenroom-api.ungetsu.net/api/model", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Greenroom-Operation-Id": operationId,
      ...authHeaders,
    },
    body: JSON.stringify({
      messages: [{ role: "user", content: "credit reservation concurrency probe" }],
      stream: false,
    }),
  });
  return { status: response.status, body: await response.text() };
}

async function runModelBurst(count = 100) {
  // A browser burst reuses its current session token. Generate it before the burst
  // so the test measures request concurrency rather than 100 extra signing operations.
  // Every request still runs real JWT verification, authoritative Auth and billing.
  const authHeaders = await bearer();
  // The billing burst starts from a signed-in account, as the real page does when
  // loading its credit balance. Establish that precondition (and load JWKS) before
  // sending 100 calls; cold-auth validation belongs to the security suite.
  const authenticated = await SELF.fetch("https://greenroom-api.ungetsu.net/api/credits", {
    headers: authHeaders,
  });
  expect(authenticated.status).toBe(200);
  await authenticated.text();
  const results = await Promise.all(Array.from({ length: count }, () => callModel(authHeaders)));
  const statuses = results.map((r) => r.status);
  expect(results).toHaveLength(count);
  const histogram = Object.fromEntries([...new Set(statuses)].map((status) => [status, statuses.filter((s) => s === status).length]));
  const unexpected = results.filter((r) => r.status !== 200 && r.status !== 402);
  expect(unexpected, JSON.stringify({ histogram, unexpected })).toEqual([]);
  const state = await settleCharges(count);
  return {
    ...state,
    accepted: statuses.filter((status) => status === 200).length,
    gateRejected: statuses.filter((status) => status === 402).length,
  };
}

async function seed(balance) {
  await seedCredits(USER, balance);
}

describe("余额在并发扣费下的不变量（打真实入口）", () => {
  it("余额 1，并发 100 个模型请求，余额不该变成负数", async () => {
    await hostedGate();
    await seed(1);
    const result = await runModelBurst();
    expect(result.attempts).toBe(100);
    expect(result.outbound).toBe(result.accepted);
    expect(result.balance).toBeGreaterThanOrEqual(0);
    expect(result.succeeded).toBeLessThanOrEqual(1);
    expect(result.states.settled).toBe(1);
    const reservationCount = Object.values(result.states).reduce((sum, n) => sum + n, 0);
    /* 不同 workerd 调度下，部分并发请求会在入口余额检查更新前一起到达
       原子预留触发器。它们必须留下 declined 审计记录，而不是被误认为只能有
       一条预留记录；安全不变量是恰好一条 settled，其余全部 declined。 */
    expect(reservationCount).toBeGreaterThanOrEqual(1);
    expect(reservationCount).toBeLessThanOrEqual(100);
    expect(result.states.declined || 0).toBe(reservationCount - 1);
  }, 35_000);

  it("余额 1，并发 100 个模型请求，最多只该有一次成功扣费", async () => {
    await hostedGate();
    await seed(1);
    const result = await runModelBurst();
    expect(result.attempts).toBe(100);
    expect(result.outbound).toBe(result.accepted);
    expect(result.gateRejected).toBe(100 - result.outbound);
    expect(result.spent).toBeLessThanOrEqual(1);
    expect(result.succeeded).toBeLessThanOrEqual(1);
    expect(result.rejected).toBeGreaterThanOrEqual(99);
    expect(result.balance).toBe(0);
    expect(result.spent).toBe(1);
  }, 35_000);

  it("流只交付部分正文后中断会释放预留，不把上游成本冒充有效结果", async () => {
    await hostedGate();
    await seed(1);
    /* 直调模块以保留 Response 流的 cancel 信号；SELF 的跨 isolate 测试边界会消费响应，
       不会把测试进程的 reader.cancel() 反向传给 Worker。路由、鉴权、D1 与假上游仍走
       完整生产代码。 */
    const pending = [];
    const response = await worker.fetch(new Request("https://greenroom-api.ungetsu.net/api/model", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Greenroom-Operation-Id": "credit-partial-stream",
        ...(await bearer()),
      },
      body: JSON.stringify({
        messages: [{ role: "user", content: "stream-break-after-partial" }],
        stream: true,
      }),
    }), env, { waitUntil(promise) { pending.push(promise); } });
    expect(response.status).toBe(200);
    const reader = response.body.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain("部分");
    await reader.cancel("test canceled after partial delivery");
    await Promise.all(pending);

    let reservation = null;
    for (let i = 0; i < 100; i += 1) {
      reservation = await env.DB.prepare(
        "SELECT state,reason,amount FROM credit_reservation WHERE user_id=? ORDER BY at DESC LIMIT 1"
      ).bind(USER).first();
      if (reservation && reservation.state !== "reserved" && reservation.state !== "pending") break;
      await scheduler.wait(20);
    }
    expect(reservation).toMatchObject({
      state: "released",
      reason: "stream-canceled-after-delivery",
      amount: 1,
    });
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
    expect(balance.balance).toBe(1);
    const releases = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=? AND action='release'"
    ).bind(USER).first();
    expect(releases.n).toBe(0);
  });
});

describe("schema 层的兜底", () => {
  it("credit_balance 有 balance >= 0 的 CHECK", async () => {
    await seed(0);
    await expect(
      env.DB.prepare("UPDATE credit_balance SET balance=-1 WHERE user_id=?").bind(USER).run()
    ).rejects.toThrow();
  });

  it("credit_reservation 按业务请求去重", async () => {
    const now = new Date().toISOString();
    const insert = () => env.DB.prepare(
      "INSERT INTO credit_reservation (request_id,user_id,action,amount,state,at,updated) VALUES (?,?,?,?,?,?,?)"
    ).bind("same-request", USER, "chat", 1, "pending", now, now).run();
    await insert();
    await expect(insert()).rejects.toThrow();
  });
});
