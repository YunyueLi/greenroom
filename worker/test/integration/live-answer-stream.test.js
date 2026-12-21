// 实时提词的流式契约：没有正文就绝不能返回一次“成功的空答案”，每一笔预留也必须
// 在交付、失败或中断后闭环。全部走真 Worker 路由、本地 D1 与假上游。
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../../src/index.js";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";

async function prepare() {
  env.APP_MODE = "production";
  env.APP_ORIGINS = "https://greenroom.ungetsu.net";
  env.API_VERSION = "1";
  env.SUPABASE_URL = "https://proj.supabase.co";
  env.SUPABASE_ANON_KEY = "anon-key-for-tests";
  env.ADMIN_EMAILS = "tester@example.com";
  env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
  env.MODEL_NAME = "test-model";
  env.MODEL_API_KEY = "test-upstream-key";
  env.LIVE_STREAM_PROBE_MS = "50";
  await seedCredits(USER, 30);
  await resetCounters();
}

async function callAnswer(question) {
  const pending = [];
  const response = await worker.fetch(new Request(`${API}/api/answer`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Greenroom-Operation-Id": `answer:${question.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 100)}`,
      ...(await bearer({ sub: USER })),
    },
    body: JSON.stringify({ question, detail: "brief", history: [], ws: {} }),
  }), env, { waitUntil(promise) { pending.push(promise); } });
  return { response, pending };
}

async function reservation() {
  return await env.DB.prepare(
    "SELECT state,reason,amount FROM credit_reservation WHERE user_id=? ORDER BY at DESC LIMIT 1"
  ).bind(USER).first();
}

async function finish(pending) {
  await Promise.all(pending);
  // D1 写入已经在生命周期 Promise 内串行完成；再让 workerd 交还一次调度权。
  await scheduler.wait(0);
}

describe("实时提词流式生命周期", () => {
  it("只有读到正文后才返回 200，并完整结算预留", async () => {
    await prepare();
    const { response, pending } = await callAnswer("请做一个自我介绍");
    // gate 的调用计数一条，usageRecorder 在 headers 返回前登记的流生命周期一条。
    expect(pending).toHaveLength(2);
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("好\n\u001eGR_OPERATION_DONE\n");
    await finish(pending);

    expect(await reservation()).toMatchObject({ state: "settled", amount: 3 });
    expect((await counters()).modelCalls).toBe(1);
  });

  it("上游 HTTP 失败在 headers 发出前成为真实失败，并释放预留", async () => {
    await prepare();
    const { response, pending } = await callAnswer("live-http-failure");
    expect(response.status).toBe(502);
    await response.text();
    await finish(pending);

    expect(await reservation()).toMatchObject({ state: "released", reason: "upstream-503", amount: 3 });
    expect((await counters()).modelCalls).toBe(2);
  });

  it("200 加空 [DONE] 不是成功答案，并释放预留", async () => {
    await prepare();
    const { response, pending } = await callAnswer("live-empty-completion");
    expect(response.status).toBe(502);
    await response.text();
    await finish(pending);

    expect(await reservation()).toMatchObject({ state: "released", reason: "empty-completion", amount: 3 });
    expect((await counters()).modelCalls).toBe(2);
  });

  it("交付半截后无 [DONE] 会让响应流失败，不能把半截标成 ready", async () => {
    await prepare();
    const { response, pending } = await callAnswer("live-incomplete-after-partial");
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow();
    await finish(pending);

    expect(await reservation()).toMatchObject({ state: "released", reason: "incomplete-sse", amount: 3 });
    expect((await counters()).modelCalls).toBe(1);
  });

  it("首帧只有一个字符时也会主动排空上游，不依赖浏览器继续拉取", async () => {
    await prepare();
    const { response, pending } = await callAnswer("live-first-token-then-rest");
    expect(response.status).toBe(200);

    /* 先不消费 response.body。生产故障正是浏览器拿到“【”后，Worker 的 pull 没有再
       被调度；正确实现的上游泵会自行读到 [DONE]，因此生命周期应先闭合。 */
    const lifecycle = await Promise.race([
      Promise.all(pending).then(() => "finished"),
      scheduler.wait(100).then(() => "stalled"),
    ]);
    expect(lifecycle).toBe("finished");
    await expect(response.text()).resolves.toBe("【这么起】我先用一句话概括。\n\u001eGR_OPERATION_DONE\n");

    expect(await reservation()).toMatchObject({ state: "settled", amount: 3 });
    expect((await counters()).modelCalls).toBe(1);
  });

  it("首字符后停滞不会交付空壳，会换掉慢线路再返回可读首句", async () => {
    await prepare();
    const { response, pending } = await callAnswer("live-slow-prefix-reroutes");
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("【这么起】我先把最关键的结论讲清楚。\n\u001eGR_OPERATION_DONE\n");
    await finish(pending);

    expect(await reservation()).toMatchObject({ state: "settled", amount: 3 });
    expect((await counters()).modelCalls).toBe(2);
  });
});
