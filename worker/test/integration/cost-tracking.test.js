// 管理员成本看板的账本与对账契约。
// 全部走真 Worker 路由 + 本地 D1 + 假上游，不会花真钱。
import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";

async function waitForCost(budgetMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < budgetMs) {
    const row = await env.DB.prepare(
      "SELECT service,provider,model,endpoint,basis,unit,currency,calls,quantity,cost_native,cny " +
      "FROM upstream_cost_daily ORDER BY day DESC LIMIT 1"
    ).first();
    if (row) return row;
    await scheduler.wait(25);
  }
  throw new Error("模型成本在 5 秒内没有落账");
}

describe("上游成本追踪", () => {
  it("DeepSeek 官方直连按缓存命中与未命中分别折算 CNY 成本", async () => {
    env.MODEL_API_BASE = "https://api.deepseek.com/v1";
    env.MODEL_NAME = "deepseek-flash";
    await seedCredits(USER, 10);

    const response = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Greenroom-Operation-Id": "cost-tracking-deepseek-cache",
        ...(await bearer({ sub: USER })),
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "cost-tracking-cache-hit" }], stream: false }),
    });
    expect(response.status).toBe(200);
    await response.text();

    const row = await waitForCost();
    expect(row).toMatchObject({
      service: "deepseek",
      provider: "deepseek",
      model: "deepseek-flash",
      endpoint: "model",
      basis: "estimated",
      unit: "token",
      currency: "CNY",
      calls: 1,
      quantity: 1100,
    });
    // 200 miss * 0.3*7.2/1e6 + 800 hit * 0.006*7.2/1e6 + 100 out * 1.2*7.2/1e6 = 0.00133056
    expect(row.cny).toBeCloseTo(0.00133056, 8);
  });

  it("管理员端在 DeepSeek 直连时返回官方账户余额与 deepseek 覆盖口径", async () => {
    env.MODEL_API_BASE = "https://api.deepseek.com/v1";
    env.MODEL_NAME = "deepseek-flash";
    await resetCounters();

    const response = await SELF.fetch(`${API}/admin/usage?days=30`, {
      headers: await bearer({ email: "admin@example.com" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.providers.deepseek).toMatchObject({
      available: true,
      isAvailable: true,
      currency: "CNY",
      balanceCny: 128.5,
      grantedCny: 8.5,
      toppedUpCny: 120,
    });
    expect(body.providers.openrouter).toMatchObject({ available: false, reason: "not-openrouter" });
    expect(body.coverage.map((item) => item.id)).toEqual([
      "deepseek", "dashscope", "cloudflare", "payment-fees",
    ]);
    expect((await counters()).providerStatusCalls).toBe(1);
  });

  it("OpenRouter 响应的实报 cost 只记一次，并保留模型与产品入口", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    env.MODEL_NAME = "test-model";
    await seedCredits(USER, 10);

    const response = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Greenroom-Operation-Id": "cost-tracking-model",
        ...(await bearer({ sub: USER })),
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "cost probe" }], stream: false }),
    });
    expect(response.status).toBe(200);
    await response.text();

    const row = await waitForCost();
    expect(row).toMatchObject({
      service: "openrouter",
      provider: "openrouter",
      model: "test-model",
      endpoint: "model",
      basis: "reported",
      unit: "token",
      currency: "USD",
      calls: 1,
      quantity: 15,
    });
    expect(row.cost_native).toBeCloseTo(0.00001, 8);
    expect(row.cny).toBeCloseTo(0.000072, 8);
  });

  it.each([
    ["cost-tracking-estimated", "estimated", 0.0000648],
    ["cost-tracking-zero", "reported", 0],
  ])("V4.1 Flash cost fallback preserves upstream zero: %s", async (prompt, basis, cny) => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    env.MODEL_NAME = "deepseek/deepseek-v4.1-flash";
    await seedCredits(USER, 10);
    const response = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Greenroom-Operation-Id": prompt,
        ...(await bearer({ sub: USER })),
      },
      body: JSON.stringify({ messages: [{ role: "user", content: prompt }], stream: false }),
    });
    expect(response.status).toBe(200);
    await response.text();
    const row = await waitForCost();
    expect(row).toMatchObject({ model: "deepseek/deepseek-v4.1-flash", basis, calls: 1 });
    expect(row.cny).toBeCloseTo(cny, 10);
  });

  it("管理员端同时回明细、月总账、预算与 OpenRouter key 对账数", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    await env.DB.prepare(
      "INSERT INTO spend_month (month,cny,calls) VALUES (?,?,?)"
    ).bind(new Date().toISOString().slice(0, 7), 1.5, 12).run();
    await env.DB.prepare(
      "INSERT INTO upstream_cost_daily " +
      "(day,service,provider,model,endpoint,basis,unit,currency,calls,quantity,cost_native,cny) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(
      new Date().toISOString().slice(0, 10),
      "dashscope", "Alibaba Cloud", "paraformer-realtime-v2", "listen",
      "estimated", "second", "CNY", 2, 120, 0.0288, 0.0288,
    ).run();
    await resetCounters();

    const response = await SELF.fetch(`${API}/admin/usage?days=30`, {
      headers: await bearer({ email: "admin@example.com" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.cost).toMatchObject({
      days: 30,
      monthCny: 1.5,
      monthCalls: 12,
      detailedMonthCny: 0.0288,
      legacyMonthCny: 1.4712,
    });
    expect(body.cost.rows[0]).toMatchObject({
      service: "dashscope",
      basis: "estimated",
      quantity: 120,
    });
    expect(body.providers.openrouter).toMatchObject({
      available: true,
      usageDailyUsd: 0.02,
      usageMonthlyUsd: 0.76,
      remainingUsd: 9.24,
    });
    expect(body.coverage.map((item) => item.id)).toEqual([
      "openrouter", "dashscope", "cloudflare", "payment-fees",
    ]);
    expect((await counters()).providerStatusCalls).toBe(1);
  });
});
