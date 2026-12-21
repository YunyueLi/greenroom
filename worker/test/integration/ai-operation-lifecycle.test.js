import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../../src/index.js";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";

async function headers(operationId, extra = {}) {
  return {
    "content-type": "application/json",
    "X-Greenroom-Operation-Id": operationId,
    "X-Greenroom-Lifecycle-Version": "2",
    ...(await bearer({ sub: USER })),
    ...extra,
  };
}

async function beginParent(userOperationId, kind = "agent", expectedSteps, retry = false) {
  const response = await SELF.fetch(`${API}/api/operations/begin`, {
    method: "POST",
    headers: await headers(`control:${userOperationId}:begin`),
    body: JSON.stringify({
      user_operation_id: userOperationId,
      kind,
      ...(retry ? { retry: true } : {}),
      ...(expectedSteps == null ? {} : { expected_steps: expectedSteps }),
    }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, user_operation_id: userOperationId, kind, state: "running" });
}

async function completeParent(userOperationId) {
  const response = await SELF.fetch(`${API}/api/operations/complete`, {
    method: "POST",
    headers: await headers(`control:${userOperationId}:complete`),
    body: JSON.stringify({ user_operation_id: userOperationId }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ state: "completed", billing_pending: false });
}

async function agent(operationId, content = "operation duplicate probe") {
  return await SELF.fetch(`${API}/api/agent`, {
    method: "POST",
    headers: await headers(operationId),
    body: JSON.stringify({
      agent: "console",
      messages: [{ role: "user", content }],
      tools: [],
      input: {},
    }),
  });
}

async function cancel(operationId, userOperationId = operationId, turnId, reason) {
  return await SELF.fetch(`${API}/api/operations/cancel`, {
    method: "POST",
    headers: await headers(`control:${operationId}`),
    body: JSON.stringify({
      operation_id: operationId,
      user_operation_id: userOperationId,
      ...(turnId ? { turn_id: turnId } : {}),
      ...(reason ? { reason } : {}),
    }),
  });
}

describe("助手业务操作生命周期", () => {
  it("升级前已打开的旧页面获得明确刷新提示，拒绝发生在调用、预留和扣费前", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const response = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer({ sub: USER })) },
      body: JSON.stringify({ agent: "console", messages: [{ role: "user", content: "legacy page" }], tools: [], input: {} }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-operation-id", message: "页面已更新，请刷新后再试。本次操作未执行，也未扣费。" });
    expect((await counters()).modelCalls).toBe(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_operation WHERE user_id=?").bind(USER).first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_reservation WHERE user_id=?").bind(USER).first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE user_id=? AND amount<0").bind(USER).first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first()).toEqual({ balance: 10 });
  });

  it("所有真实收费模型路由都要求稳定操作、只执行结算一次且重复请求仅返回元数据", async () => {
    await seedCredits(USER, 200);
    await resetCounters();
    const cases = [
      ["ping", {}],
      ["model", { messages: [{ role: "user", content: "paid-route-model" }], stream: false }],
      ["gen", { task: "opp.action", input: { context: "paid route generation fixture" } }],
      ["agent", { agent: "console", messages: [{ role: "user", content: "paid-route-agent" }], tools: [], input: {} }],
      ["vision", { image: "data:image/png;base64,YQ==", question: "read" }],
      ["resume-vision", { pages: [{ page: 1, image: "data:image/jpeg;base64,YQ==" }] }],
      ["answer", { question: "paid-route-answer", detail: "brief", history: [], ws: {} }],
      ["mock", { stage: "interview", history: [], ws: {} }],
      ["setup", { company: "Acme", role: "Product Manager", jd: "A complete test posting" }],
    ];
    for (const [endpoint, body] of cases) {
      const operationId = `paid-route:${endpoint}`;
      const request = async () => SELF.fetch(`${API}/api/${endpoint}`, {
        method: "POST",
        headers: await headers(operationId),
        body: JSON.stringify(body),
      });
      const first = await request();
      expect(first.status, endpoint).toBe(200);
      const firstBody = await first.text();
      expect(firstBody.length, `${endpoint} first body`).toBeGreaterThan(0);
      const callsAfterFirst = (await counters()).modelCalls;
      const replay = await request();
      expect(replay.status, `${endpoint} replay`).toBe(409);
      const replayBody = await replay.json();
      expect(replayBody, `${endpoint} replay metadata`).toMatchObject({
        error: "operation-result-not-retained",
        operation_id: operationId,
        state: "completed",
        result_summary: { v: 1, valid: true },
      });
      expect(replayBody).not.toHaveProperty("result");
      expect(replayBody.result_hash).toMatch(/^[a-f0-9]{64}$/);
      expect((await counters()).modelCalls, `${endpoint} duplicate outbound`).toBe(callsAfterFirst);
      const stored = await env.DB.prepare(
        "SELECT state,result_valid,result_hash,result_summary FROM ai_operation WHERE user_id=? AND operation_id=?",
      ).bind(USER, operationId).first();
      expect(stored, endpoint).toMatchObject({ state: "completed", result_valid: 1 });
      expect(stored.result_hash, `${endpoint} stored hash`).toMatch(/^[a-f0-9]{64}$/);
      expect(stored.result_summary, `${endpoint} fixed summary`).not.toContain("paid-route");
      expect(stored.result_summary, `${endpoint} no output body`).not.toContain(firstBody.slice(0, 16));
      expect(await env.DB.prepare(
        "SELECT state FROM credit_reservation WHERE user_id=? AND operation_id=? ORDER BY attempt DESC LIMIT 1",
      ).bind(USER, operationId).first(), `${endpoint} reservation`).toMatchObject({ state: "settled" });
    }
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM pragma_table_info('ai_operation') WHERE name='result'",
    ).first()).toMatchObject({ n: 0 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM pragma_table_info('assistant_tool_receipt') WHERE name='result'",
    ).first()).toMatchObject({ n: 0 });
  });

  it("同一操作并发重连只执行、结算一次，后到请求只读元数据", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const [a, b] = await Promise.all([agent("turn-1:agent:1"), agent("turn-1:agent:1")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const payloads = await Promise.all([a.text(), b.text()]);
    const metadata = JSON.parse(payloads[[a.status, b.status].findIndex((status) => status === 409)]);
    expect(metadata).toMatchObject({ error: "operation-result-not-retained", state: "completed" });
    expect(metadata).not.toHaveProperty("result");
    expect((await counters()).modelCalls).toBe(1);

    const op = await env.DB.prepare(
      "SELECT state,attempt,result_valid FROM ai_operation WHERE user_id=? AND operation_id=?",
    ).bind(USER, "turn-1:agent:1").first();
    expect(op).toMatchObject({ state: "completed", attempt: 1, result_valid: 1 });
    const reservations = await env.DB.prepare(
      "SELECT state,COUNT(*) AS n FROM credit_reservation WHERE operation_id=? GROUP BY state",
    ).bind("turn-1:agent:1").all();
    expect(reservations.results).toEqual([{ state: "settled", n: 1 }]);
    const ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind("turn-1:agent:1").first();
    expect(ledger).toMatchObject({ n: 1, amount: -1 });
  });

  it("同一用户 turn 的多次模型 round 共用一次预留，只在最终答复结算一次", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const parent = "turn-parent";
    await beginParent(parent);
    const firstBody = {
      agent: "console",
      messages: [{ role: "user", content: "operation-two-round-parent" }],
      tools: ["read_resume"],
      input: {},
    };
    const first = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify(firstBody),
    });
    expect(await first.text()).toContain("parent-call-1");
    let reservation = await env.DB.prepare(
      "SELECT request_id,state FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, parent).first();
    expect(reservation.state).toBe("reserved");
    let ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first();
    expect(ledger.n).toBe(0);

    const second = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:2`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        ...firstBody,
        messages: [
          ...firstBody.messages,
          { role: "assistant", content: "", calls: [{ id: "parent-call-1", name: "read_resume", args: "{}" }] },
          { role: "tool", callId: "parent-call-1", content: "resume receipt" },
        ],
      }),
    });
    expect(await second.text()).toContain("最终答复");
    await completeParent(parent);
    reservation = await env.DB.prepare(
      "SELECT request_id,state FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, parent).first();
    expect(reservation.state).toBe("settled");
    ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first();
    expect(ledger).toMatchObject({ n: 1, amount: -6 });
    const ops = await env.DB.prepare(
      "SELECT COUNT(*) AS n,COUNT(DISTINCT reservation_id) AS reservations FROM ai_operation WHERE billing_operation_id=?",
    ).bind(parent).first();
    expect(ops).toMatchObject({ n: 2, reservations: 1 });
    expect((await counters()).modelCalls).toBe(2);
  });

  it("Agent→付费工具子模型→最终 Agent 共用父操作，子步骤只 hold、最终只结算一次", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const parent = "turn-paid-tool-chain";
    await beginParent(parent);
    const firstBody = {
      agent: "console",
      messages: [{ role: "user", content: "operation-two-round-parent" }],
      tools: ["draft_for"],
      input: {},
    };
    const first = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify(firstBody),
    });
    expect(await first.text()).toContain("parent-call-1");

    const child = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(`${parent}:tool:gen:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({ task: "opp.action", input: { brief: "paid tool internal generation" } }),
    });
    expect(child.status).toBe(200);
    expect((await child.text()).length).toBeGreaterThan(0);
    expect(await env.DB.prepare(
      "SELECT state,billing_action FROM ai_operation WHERE operation_id=?",
    ).bind(`${parent}:tool:gen:1`).first()).toMatchObject({ state: "completed", billing_action: "hold" });
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id=? ORDER BY attempt DESC LIMIT 1",
    ).bind(parent).first()).toMatchObject({ state: "reserved" });

    const final = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:2`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        ...firstBody,
        messages: [
          ...firstBody.messages,
          { role: "assistant", content: "", calls: [{ id: "parent-call-1", name: "draft_for", args: "{}" }] },
          { role: "tool", callId: "parent-call-1", content: "tool child completed" },
        ],
      }),
    });
    expect(await final.text()).toContain("最终答复");
    await completeParent(parent);
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id=? ORDER BY attempt DESC LIMIT 1",
    ).bind(parent).first()).toMatchObject({ state: "settled" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -7 });
  });

  it("图片先于 Agent 时由已 claim 的父工作流托管，视觉子步骤不提前结算", async () => {
    await seedCredits(USER, 10);
    const parent = "turn-image-before-agent";
    await beginParent(parent);
    const vision = await SELF.fetch(`${API}/api/vision`, {
      method: "POST",
      headers: await headers(`${parent}:image:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({ image: "data:image/png;base64,YQ==", question: "read before agent" }),
    });
    expect(vision.status).toBe(200);
    await vision.text();
    expect(await env.DB.prepare(
      "SELECT state,billing_action FROM ai_operation WHERE operation_id=?",
    ).bind(`${parent}:image:1`).first()).toMatchObject({ state: "completed", billing_action: "hold" });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(parent).first())
      .toMatchObject({ state: "reserved" });

    const final = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "answer after pre-read image" }],
        tools: [],
        input: {},
      }),
    });
    expect(final.status).toBe(200);
    await final.text();
    await completeParent(parent);
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(parent).first())
      .toMatchObject({ state: "settled" });
    expect(await env.DB.prepare(
      "SELECT state,terminal_operation_id FROM ai_user_operation WHERE user_operation_id=?",
    ).bind(parent).first()).toMatchObject({ state: "completed", terminal_operation_id: `${parent}:agent:1` });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -2 });
  });

  it("复合视觉工作流多批均 hold，complete 核对全部有效子操作后统一结算", async () => {
    await seedCredits(USER, 10);
    const parent = "resume-vision-two-batches";
    await beginParent(parent, "resume_vision", 2);
    for (let batch = 1; batch <= 2; batch++) {
      const response = await SELF.fetch(`${API}/api/resume-vision`, {
        method: "POST",
        headers: await headers(`${parent}:batch:${batch}`, { "X-Greenroom-User-Operation-Id": parent }),
        body: JSON.stringify({ pages: [{ page: batch, image: "data:image/jpeg;base64,YQ==" }] }),
      });
      expect(response.status).toBe(200);
      await response.text();
      expect(await env.DB.prepare(
        "SELECT state,billing_action FROM ai_operation WHERE operation_id=?",
      ).bind(`${parent}:batch:${batch}`).first()).toMatchObject({ state: "completed", billing_action: "hold" });
      expect(await env.DB.prepare(
        "SELECT state FROM credit_reservation WHERE operation_id=? ORDER BY attempt DESC LIMIT 1",
      ).bind(parent).first()).toMatchObject({ state: "reserved" });
      if (batch === 1) {
        const premature = await SELF.fetch(`${API}/api/operations/complete`, {
          method: "POST",
          headers: await headers(`control:${parent}:complete:premature`),
          body: JSON.stringify({ user_operation_id: parent }),
        });
        expect(premature.status).toBe(409);
        expect(await premature.json()).toMatchObject({ error: "parent-operation-incomplete" });
      }
    }
    const completed = await SELF.fetch(`${API}/api/operations/complete`, {
      method: "POST",
      headers: await headers(`control:${parent}:complete`),
      body: JSON.stringify({ user_operation_id: parent }),
    });
    expect(await completed.json()).toMatchObject({ ok: true, state: "completed", billing_state: "settled" });
    const repeated = await SELF.fetch(`${API}/api/operations/complete`, {
      method: "POST",
      headers: await headers(`control:${parent}:complete:again`),
      body: JSON.stringify({ user_operation_id: parent }),
    });
    expect(await repeated.json()).toMatchObject({ ok: true, state: "completed" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -2 });
  });

  it("complete 的 202/billing_pending 与已提交但未送达的响应均以同一父操作收敛", async () => {
    await seedCredits(USER, 3);
    const parent = "job-complete-recovery";
    await beginParent(parent, "job");
    const child = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(`${parent}:child`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({ task: "opp.action", input: { brief: "settlement recovery" } }),
    });
    expect(child.status).toBe(200);
    await child.text();
    const reservation = await env.DB.prepare(
      "SELECT request_id FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, parent).first();
    await env.DB.prepare("UPDATE credit_reservation SET state='pending' WHERE request_id=? AND state='reserved'")
      .bind(reservation.request_id).run();

    const pending = await SELF.fetch(`${API}/api/operations/complete`, {
      method: "POST",
      headers: await headers(`control:${parent}:pending`),
      body: JSON.stringify({ user_operation_id: parent }),
    });
    expect(pending.status).toBe(202);
    expect(await pending.json()).toMatchObject({ ok: true, state: "running", billing_state: "pending", billing_pending: true });
    const parentStatus = await SELF.fetch(`${API}/api/operations/status`, {
      method: "POST",
      headers: await headers(`control:${parent}:status`),
      body: JSON.stringify({ operation_ids: [parent] }),
    });
    expect((await parentStatus.json()).operations[0]).toMatchObject({
      operation_id: parent,
      endpoint: "parent",
      parent_kind: "job",
      state: "running",
      billing_state: "pending",
      billing_pending: true,
    });

    await env.DB.prepare("UPDATE credit_reservation SET state='reserved' WHERE request_id=? AND state='pending'")
      .bind(reservation.request_id).run();
    /* 模拟 Worker 已提交而响应包在网络上丢失：首次请求真实完成，客户不消费返回体。 */
    await SELF.fetch(`${API}/api/operations/complete`, {
      method: "POST",
      headers: await headers(`control:${parent}:lost-response`),
      body: JSON.stringify({ user_operation_id: parent }),
    });
    const replay = await SELF.fetch(`${API}/api/operations/complete`, {
      method: "POST",
      headers: await headers(`control:${parent}:replay`),
      body: JSON.stringify({ user_operation_id: parent }),
    });
    expect(await replay.json()).toMatchObject({ ok: true, state: "completed", billing_pending: false });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -1 });
  });

  it("JD 两步工作流按服务端注册顺序累计 1+10 Credits，最终只落一笔账", async () => {
    await seedCredits(USER, 20);
    const parent = "jd-two-step-pricing";
    await beginParent(parent, "jd");
    const extract = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(`${parent}:extract`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({ task: "jd.extract", input: { head: "", jd: "jd-pricing-extract" } }),
    });
    expect(extract.status).toBe(200);
    await extract.text();
    const judge = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(`${parent}:judge`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({ task: "jd.judge", input: { brief: "jd-pricing-judge" } }),
    });
    expect(judge.status).toBe(200);
    await judge.text();
    const completed = await SELF.fetch(`${API}/api/operations/complete`, {
      method: "POST",
      headers: await headers(`control:${parent}:complete`),
      body: JSON.stringify({ user_operation_id: parent }),
    });
    expect(await completed.json()).toMatchObject({ ok: true, state: "completed", billing_state: "settled" });
    expect(await env.DB.prepare(
      "SELECT amount,state FROM credit_reservation WHERE operation_id=? ORDER BY attempt DESC LIMIT 1",
    ).bind(parent).first()).toMatchObject({ amount: 11, state: "settled" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -11 });
  });

  it("复合工作流已完成全部子步骤时，恢复器代替失联客户端完成父操作且不退款", async () => {
    await seedCredits(USER, 20);
    const parent = "jd-completed-before-client-finalize";
    await beginParent(parent, "jd");
    for (const [suffix, task, input] of [
      ["extract", "jd.extract", { head: "", jd: "jd-pricing-extract" }],
      ["judge", "jd.judge", { brief: "jd-pricing-judge" }],
    ]) {
      const response = await SELF.fetch(`${API}/api/gen`, {
        method: "POST",
        headers: await headers(`${parent}:${suffix}`, { "X-Greenroom-User-Operation-Id": parent }),
        body: JSON.stringify({ task, input }),
      });
      const payload = await response.text();
      expect(response.status, payload).toBe(200);
    }
    const old = "2026-01-01T00:00:00.000Z";
    await env.DB.batch([
      env.DB.prepare("UPDATE ai_user_operation SET updated=? WHERE user_id=? AND user_operation_id=?")
        .bind(old, USER, parent),
      env.DB.prepare("UPDATE ai_operation SET updated=? WHERE user_id=? AND billing_operation_id=?")
        .bind(old, USER, parent),
      env.DB.prepare("UPDATE credit_reservation SET updated=? WHERE user_id=? AND operation_id=?")
        .bind(old, USER, parent),
    ]);

    const pending = [];
    await worker.scheduled({ cron: "23 */6 * * *" }, env, { waitUntil(p) { pending.push(p); } });
    await Promise.allSettled(pending);

    expect(await env.DB.prepare(
      "SELECT state,terminal_operation_id FROM ai_user_operation WHERE user_id=? AND user_operation_id=?",
    ).bind(USER, parent).first()).toMatchObject({ state: "completed", terminal_operation_id: `${parent}:judge` });
    expect(await env.DB.prepare(
      "SELECT amount,state FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, parent).first()).toMatchObject({ amount: 11, state: "settled" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -11 });
  });

  it("父工作流只接受注册端点、任务、顺序和数量，越界请求在预留及外呼前关闭", async () => {
    await seedCredits(USER, 20);
    await resetCounters();
    const jdParent = "jd-policy-boundary";
    await beginParent(jdParent, "jd");
    const judgeFirst = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(`${jdParent}:judge-first`, { "X-Greenroom-User-Operation-Id": jdParent }),
      body: JSON.stringify({ task: "jd.judge", input: { brief: "must be rejected" } }),
    });
    expect(judgeFirst.status).toBe(409);
    expect(await judgeFirst.json()).toMatchObject({ error: "parent-step-not-allowed" });
    const wrongEndpoint = await SELF.fetch(`${API}/api/vision`, {
      method: "POST",
      headers: await headers(`${jdParent}:vision`, { "X-Greenroom-User-Operation-Id": jdParent }),
      body: JSON.stringify({ image: "data:image/png;base64,YQ==", question: "must be rejected" }),
    });
    expect(wrongEndpoint.status).toBe(409);
    expect((await counters()).modelCalls).toBe(0);
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_reservation WHERE operation_id=?",
    ).bind(jdParent).first()).toMatchObject({ n: 0 });

    const agentParent = "agent-policy-boundary";
    await beginParent(agentParent, "agent");
    const arbitraryComposite = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(`${agentParent}:arbitrary`, { "X-Greenroom-User-Operation-Id": agentParent }),
      body: JSON.stringify({ task: "resume.tailor", input: { brief: "not an Agent-registered child" } }),
    });
    expect(arbitraryComposite.status).toBe(409);
    expect(await arbitraryComposite.json()).toMatchObject({ error: "parent-step-not-allowed" });

    const liveParent = "live-policy-boundary";
    await beginParent(liveParent, "live");
    const answerBody = JSON.stringify({ question: "one answer", detail: "brief", history: [], ws: {} });
    const first = await SELF.fetch(`${API}/api/answer`, {
      method: "POST",
      headers: await headers(`${liveParent}:answer`, { "X-Greenroom-User-Operation-Id": liveParent }),
      body: answerBody,
    });
    expect(first.status).toBe(200);
    await first.text();
    const second = await SELF.fetch(`${API}/api/answer`, {
      method: "POST",
      headers: await headers(`${liveParent}:answer:2`, { "X-Greenroom-User-Operation-Id": liveParent }),
      body: answerBody,
    });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: "parent-operation-required" });
  });

  it("v2 孤立子请求在外呼和预留前失败关闭，直接单操作仍正常收费", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const orphan = await SELF.fetch(`${API}/api/vision`, {
      method: "POST",
      headers: await headers("orphan-child", { "X-Greenroom-User-Operation-Id": "missing-parent" }),
      body: JSON.stringify({ image: "data:image/png;base64,YQ==", question: "must not run" }),
    });
    expect(orphan.status).toBe(409);
    expect(await orphan.json()).toMatchObject({ error: "parent-operation-required" });
    expect((await counters()).modelCalls).toBe(0);
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_reservation WHERE operation_id='missing-parent'",
    ).first()).toMatchObject({ n: 0 });

    const direct = await SELF.fetch(`${API}/api/vision`, {
      method: "POST",
      headers: await headers("direct-vision-operation"),
      body: JSON.stringify({ image: "data:image/png;base64,YQ==", question: "direct paid read" }),
    });
    expect(direct.status).toBe(200);
    await direct.text();
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id='direct-vision-operation'",
    ).first()).toMatchObject({ state: "settled" });
  });

  it("工具子模型失败后同 operation 重试，失败尝试不重复计费且最终 Agent 只结算一次", async () => {
    await seedCredits(USER, 10);
    const parent = "turn-paid-tool-retry";
    await beginParent(parent);
    const firstBody = {
      agent: "console",
      messages: [{ role: "user", content: "operation-two-round-parent" }],
      tools: ["create_opportunity"],
      input: {},
    };
    await (await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify(firstBody),
    })).text();
    await resetCounters();
    const childId = `${parent}:tool:jd:extract`;
    const childBody = JSON.stringify({ task: "jd.extract", input: { head: "", jd: "operation-invalid-then-valid" } });
    const firstChild = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(childId, { "X-Greenroom-User-Operation-Id": parent }),
      body: childBody,
    });
    expect(await firstChild.text()).toContain("被截断");
    const retryChild = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers(childId, {
        "X-Greenroom-User-Operation-Id": parent,
        "X-Greenroom-Retry-Reason": "invalid-result",
      }),
      body: childBody,
    });
    expect(JSON.parse(await retryChild.text()).company).toBe("Greenroom");
    const final = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:2`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        ...firstBody,
        messages: [
          ...firstBody.messages,
          { role: "assistant", content: "", calls: [{ id: "parent-call-1", name: "create_opportunity", args: "{}" }] },
          { role: "tool", callId: "parent-call-1", content: "JD completed after retry" },
        ],
      }),
    });
    expect(await final.text()).toContain("最终答复");
    await completeParent(parent);
    const reservations = await env.DB.prepare(
      "SELECT attempt,state,amount FROM credit_reservation WHERE operation_id=? ORDER BY attempt",
    ).bind(parent).all();
    expect(reservations.results).toEqual([{ attempt: 1, state: "settled", amount: 7 }]);
    expect(await env.DB.prepare(
      "SELECT attempt,state FROM ai_operation WHERE operation_id=?",
    ).bind(childId).first()).toMatchObject({ attempt: 2, state: "completed" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_reservation_component " +
      "WHERE request_id=(SELECT request_id FROM credit_reservation WHERE operation_id=?) AND operation_id=?",
    ).bind(parent, childId).first()).toMatchObject({ n: 1, amount: 1 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -7 });
  });

  it("父操作后续轮余额不足时不外呼；补充额度后同 operation 重试且只结算一次", async () => {
    await seedCredits(USER, 2);
    const parent = "turn-insufficient-retry";
    await beginParent(parent);
    const firstBody = {
      agent: "console",
      messages: [{ role: "user", content: "operation-two-round-parent" }],
      tools: ["read_resume"],
      input: {},
    };
    await (await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${parent}:agent:1`, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify(firstBody),
    })).text();
    await resetCounters();

    const finalId = `${parent}:agent:2`;
    const finalBody = JSON.stringify({
      ...firstBody,
      messages: [
        ...firstBody.messages,
        { role: "assistant", content: "", calls: [{ id: "parent-call-1", name: "read_resume", args: "{}" }] },
        { role: "tool", callId: "parent-call-1", content: "resume receipt" },
      ],
    });
    const insufficient = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(finalId, { "X-Greenroom-User-Operation-Id": parent }),
      body: finalBody,
    });
    expect(insufficient.status).toBe(402);
    expect(await insufficient.json()).toMatchObject({ error: "credits", need: 5, balance: 1 });
    expect((await counters()).modelCalls).toBe(0);
    expect(await env.DB.prepare(
      "SELECT state,operation_attempt FROM credit_reservation_component WHERE operation_id=?",
    ).bind(finalId).first()).toMatchObject({ state: "declined", operation_attempt: 1 });
    expect(await env.DB.prepare(
      "SELECT state FROM ai_user_operation WHERE user_operation_id=?",
    ).bind(parent).first()).toMatchObject({ state: "failed" });
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id=? ORDER BY attempt DESC LIMIT 1",
    ).bind(parent).first()).toMatchObject({ state: "released" });
    expect(await env.DB.prepare(
      "SELECT balance FROM credit_balance WHERE user_id=?",
    ).bind(USER).first()).toMatchObject({ balance: 2 });

    await seedCredits(USER, 5);
    await beginParent(parent, "agent", undefined, true);
    const retried = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(finalId, { "X-Greenroom-User-Operation-Id": parent }),
      body: finalBody,
    });
    expect(retried.status).toBe(200);
    expect(await retried.text()).toContain("最终答复");
    await completeParent(parent);
    expect((await counters()).modelCalls).toBe(1);
    expect(await env.DB.prepare(
      "SELECT attempt,state FROM ai_operation WHERE operation_id=?",
    ).bind(finalId).first()).toMatchObject({ attempt: 2, state: "completed" });
    expect(await env.DB.prepare(
      "SELECT state,operation_attempt FROM credit_reservation_component WHERE operation_id=?",
    ).bind(finalId).first()).toMatchObject({ state: "declined", operation_attempt: 1 });
    expect(await env.DB.prepare(
      "SELECT c.state,c.amount,c.operation_attempt FROM credit_reservation_component c " +
      "JOIN credit_reservation r ON r.request_id=c.request_id " +
      "WHERE r.operation_id=? AND r.attempt=2 AND c.operation_id=?",
    ).bind(parent, `${parent}:agent:1`).first()).toMatchObject({ state: "reserved", amount: 1, operation_attempt: 1 });
    expect(await env.DB.prepare(
      "SELECT state,amount,attempt FROM credit_reservation WHERE operation_id=? ORDER BY attempt DESC LIMIT 1",
    ).bind(parent).first()).toMatchObject({ state: "settled", amount: 6, attempt: 2 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_user_operation WHERE user_operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -6 });
  });

  it("主 Agent 协议失败立即释放父预留并标记失败，同身份重试只结算成功 attempt", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const parent = "turn-agent-failure-release";
    const operationId = `${parent}:agent:1`;
    await beginParent(parent);

    const failed = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(operationId, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "operation-agent-clean-eof" }],
        tools: [],
        input: {},
      }),
    });
    expect(await failed.text()).toContain("incomplete-stream");
    expect(await env.DB.prepare(
      "SELECT state,attempt,result_valid,billing_action FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first()).toMatchObject({ state: "failed", attempt: 1, result_valid: 0, billing_action: "release" });
    expect(await env.DB.prepare(
      "SELECT state,terminal_operation_id FROM ai_user_operation WHERE user_operation_id=?",
    ).bind(parent).first()).toMatchObject({ state: "failed", terminal_operation_id: operationId });
    expect(await env.DB.prepare(
      "SELECT state,attempt FROM credit_reservation WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ state: "released", attempt: 1 });
    expect(await env.DB.prepare(
      "SELECT balance FROM credit_balance WHERE user_id=?",
    ).bind(USER).first()).toMatchObject({ balance: 10 });

    await beginParent(parent, "agent", undefined, true);
    const retried = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(operationId, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "operation-agent-clean-eof" }],
        tools: [],
        input: {},
      }),
    });
    expect(await retried.text()).toContain("[DONE]");
    await completeParent(parent);
    expect(await env.DB.prepare(
      "SELECT state,attempt FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first()).toMatchObject({ state: "completed", attempt: 2 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first()).toMatchObject({ n: 1, amount: -1 });
  });

  it("首字前取消会中止上游并释放父操作预留；重复取消不重复补账", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const operationId = "turn-cancel:agent:1";
    await beginParent("turn-cancel");
    const responsePromise = SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(operationId, { "X-Greenroom-User-Operation-Id": "turn-cancel" }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "operation-cancel-before-first" }],
        tools: [],
        input: {},
      }),
    });
    for (let i = 0; i < 50; i++) {
      const claimed = await env.DB.prepare("SELECT state FROM ai_operation WHERE operation_id=?").bind(operationId).first();
      if (claimed?.state === "running") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const stopped = await cancel(operationId, "turn-cancel");
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toMatchObject({ ok: true, state: "canceled" });
    const response = await responsePromise;
    await response.text().catch(() => "");
    const repeated = await cancel(operationId, "turn-cancel");
    expect(repeated.status).toBe(200);
    const op = await env.DB.prepare(
      "SELECT state FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first();
    const reservation = await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id='turn-cancel'",
    ).first();
    expect(op.state).toBe("canceled");
    expect(reservation.state).toBe("released");
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
    expect(balance.balance).toBe(10);
    const ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_ledger WHERE operation_id='turn-cancel'",
    ).first();
    expect(ledger.n).toBe(0);
  });

  it("中途取消保留已发布字节但取消终态胜出，迟到回调不能结算", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const operationId = "turn-cancel-mid:agent:1";
    const parent = "turn-cancel-mid";
    await beginParent(parent);
    const response = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(operationId, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "operation-cancel-midstream" }],
        tools: [],
        input: {},
      }),
    });
    const reader = response.body.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain("已经交付的半段");
    expect(await (await cancel(operationId, parent)).json()).toMatchObject({ ok: true, state: "canceled" });
    await reader.read().catch(() => ({ done: true }));
    for (let i = 0; i < 50; i++) {
      const row = await env.DB.prepare("SELECT state FROM ai_operation WHERE operation_id=?").bind(operationId).first();
      if (row?.state === "canceled") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const op = await env.DB.prepare(
      "SELECT state,result_hash,result_summary FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first();
    const reservation = await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id=?",
    ).bind(parent).first();
    const ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_ledger WHERE operation_id=?",
    ).bind(parent).first();
    expect(op).toMatchObject({ state: "canceled", result_hash: null });
    expect(JSON.parse(op.result_summary)).toMatchObject({ v: 1, valid: false });
    expect(reservation.state).toBe("released");
    expect(ledger.n).toBe(0);
  });

  it("结果已写入但尚未结算时取消与迟到完成按 CAS 只保留一个终态", async () => {
    await seedCredits(USER, 10);
    const now = new Date().toISOString();
    const parent = "turn-settling-cancel";
    const operationId = `${parent}:agent:1`;
    const reservationId = `${parent}:reservation`;
    await env.DB.prepare(
      "INSERT INTO credit_reservation " +
      "(request_id,user_id,action,amount,state,at,updated,ref,operation_id,attempt,billing_version) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,2)",
    ).bind(reservationId, USER, "chat", 1, "reserved", now, now, "agent", parent, 1).run();
    await env.DB.prepare(
      "INSERT INTO ai_operation " +
      "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result_hash,result_summary,result_valid,billing_action,content_type,reservation_id,created,updated,expires_at) " +
      "VALUES (?,?,?,?,?,?,'settling',1,?,?,1,'settle',?,?,?,?,?)",
    ).bind(
      USER, operationId, parent, "agent", "chat", "settling-race", "a".repeat(64),
      JSON.stringify({ v: 1, kind: "agent", valid: true, bytes: 26, text_chars: 5, call_count: 0, done: true }),
      "text/event-stream", reservationId, now, now, new Date(Date.now() + 60_000).toISOString(),
    ).run();

    expect(await (await cancel(operationId, parent)).json()).toMatchObject({ ok: true, state: "canceled" });
    const lateOperation = await env.DB.prepare(
      "UPDATE ai_operation SET state='completed' WHERE operation_id=? AND state='settling'",
    ).bind(operationId).run();
    const lateSettlement = await env.DB.prepare(
      "UPDATE credit_reservation SET state='settled' WHERE request_id=? AND state='reserved'",
    ).bind(reservationId).run();
    expect(lateOperation.meta.changes).toBe(0);
    expect(lateSettlement.meta.changes).toBe(0);
    expect(await env.DB.prepare("SELECT state FROM ai_operation WHERE operation_id=?").bind(operationId).first())
      .toMatchObject({ state: "canceled" });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE request_id=?").bind(reservationId).first())
      .toMatchObject({ state: "released" });
  });

  it("服务端完成先于停止时，取消端点返回 completed 而不是伪造 canceled", async () => {
    await seedCredits(USER, 10);
    const operationId = "turn-complete-before-stop:agent:1";
    const parent = "turn-complete-before-stop";
    await beginParent(parent);
    const response = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(operationId, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "complete before stop" }],
        tools: [],
        input: {},
      }),
    });
    expect(response.status).toBe(200);
    await response.text();
    await completeParent(parent);
    expect(await (await cancel(operationId, parent)).json()).toMatchObject({ ok: true, state: "completed" });
    expect(await env.DB.prepare("SELECT state FROM ai_operation WHERE operation_id=?").bind(operationId).first())
      .toMatchObject({ state: "completed" });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(parent).first())
      .toMatchObject({ state: "settled" });
  });

  it("run:<turnId> 取消使用同一 Worker 身份，取消竞态后不得准备或执行写收据", async () => {
    const turnId = "standalone-run-cancel-turn";
    const parent = `run:${turnId}`;
    await beginParent(parent, "job");
    const receipt = {
      turn_id: turnId,
      user_operation_id: parent,
      call_id: `${turnId}:write:1`,
      tool_name: "update_opportunity",
      args: { id: "opp-cancel-race", stage: "interviewing" },
      lease_owner: "run-cancel-owner",
    };
    const [claimResponse, cancelResponse] = await Promise.all([
      SELF.fetch(`${API}/api/tool-receipts/claim`, {
        method: "POST",
        headers: await headers("control:run-cancel-claim"),
        body: JSON.stringify(receipt),
      }),
      cancel(parent, parent, turnId),
    ]);
    expect(cancelResponse.status).toBe(200);
    expect(await cancelResponse.json()).toMatchObject({ ok: true, state: "canceled", billing_pending: false });
    expect([200, 409]).toContain(claimResponse.status);
    await claimResponse.text();

    const prepare = await SELF.fetch(`${API}/api/tool-receipts/prepare`, {
      method: "POST",
      headers: await headers("control:run-cancel-prepare"),
      body: JSON.stringify({ ...receipt, attempt: 1 }),
    });
    expect(prepare.status).toBe(409);
    const after = await env.DB.prepare(
      "SELECT state,user_operation_id FROM assistant_tool_receipt WHERE user_id=? AND turn_id=?",
    ).bind(USER, turnId).first();
    expect(after == null || new Set(["canceled", "failed"]).has(after.state)).toBe(true);
    if (after) expect(after.user_operation_id).toBe(parent);

    const lateClaim = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:run-cancel-late-claim"),
      body: JSON.stringify({ ...receipt, call_id: `${turnId}:write:late`, lease_owner: "late-owner" }),
    });
    expect(lateClaim.status).toBe(409);
    expect(await lateClaim.json()).toMatchObject({ error: "operation-canceled" });
  });

  it("系统超时与用户取消终态分离，超时失败可用同一父操作重试", async () => {
    const parent = "turn-system-timeout";
    await beginParent(parent);
    const timedOut = await cancel(`${parent}:agent:1`, parent, parent, "timeout");
    expect(timedOut.status).toBe(200);
    expect(await timedOut.json()).toMatchObject({ ok: true, state: "failed", billing_pending: false });
    expect(await env.DB.prepare(
      "SELECT state FROM ai_user_operation WHERE user_id=? AND user_operation_id=?",
    ).bind(USER, parent).first()).toMatchObject({ state: "failed" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=?",
    ).bind(USER, parent).first()).toMatchObject({ n: 1 });

    await beginParent(parent, "agent", undefined, true);
    expect(await env.DB.prepare(
      "SELECT state FROM ai_user_operation WHERE user_id=? AND user_operation_id=?",
    ).bind(USER, parent).first()).toMatchObject({ state: "running" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_operation_cancel_intent WHERE user_id=? AND user_operation_id=?",
    ).bind(USER, parent).first()).toMatchObject({ n: 0 });
  });

  it("旧预留取消收口后立即释放最后一次 Credits，新父操作可直接开始", async () => {
    await seedCredits(USER, 1);
    const oldParent = "turn-last-credit-old";
    await beginParent(oldParent);
    const held = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${oldParent}:agent:1`, { "X-Greenroom-User-Operation-Id": oldParent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "operation-two-round-parent" }],
        tools: ["read_resume"],
        input: {},
      }),
    });
    expect(held.status).toBe(200);
    expect(await held.text()).toContain("parent-call-1");
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, oldParent).first()).toMatchObject({ state: "reserved" });

    expect(await (await cancel(`${oldParent}:agent:1`, oldParent, oldParent)).json())
      .toMatchObject({ state: "canceled", billing_state: "released", billing_pending: false });
    const newParent = "turn-last-credit-new";
    await beginParent(newParent);
    const delivered = await SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(`${newParent}:agent:1`, { "X-Greenroom-User-Operation-Id": newParent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "new request after canceled reservation" }],
        tools: [],
        input: {},
      }),
    });
    expect(delivered.status).toBe(200);
    await delivered.text();
    await completeParent(newParent);
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, newParent).first()).toMatchObject({ state: "settled" });
  });

  it("同一操作号不能换参数复用", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const first = await agent("turn-2:agent:1", "first body");
    expect(first.status).toBe(200);
    await first.text();
    const conflict = await agent("turn-2:agent:1", "different body");
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "operation-conflict" });
    expect((await counters()).modelCalls).toBe(1);
  });

  it("同一已完成操作重复请求 100 次只返回同一元数据，仍只有一次上游调用和一笔结算", async () => {
    await seedCredits(USER, 120);
    await resetCounters();
    const operationId = "turn-replay-100:agent:1";
    const first = await agent(operationId, "one hundred stable replays");
    expect((await first.text()).length).toBeGreaterThan(0);
    const replays = await Promise.all(Array.from({ length: 100 }, () => agent(operationId, "one hundred stable replays")));
    expect(new Set(replays.map((response) => response.status))).toEqual(new Set([409]));
    const bodies = await Promise.all(replays.map((response) => response.json()));
    expect(new Set(bodies.map((body) => body.result_hash)).size).toBe(1);
    expect(new Set(bodies.map((body) => JSON.stringify(body.result_summary))).size).toBe(1);
    expect(bodies[0]).toMatchObject({
      error: "operation-result-not-retained",
      operation_id: operationId,
      state: "completed",
      result_summary: { v: 1, kind: "agent", valid: true, done: true },
    });
    for (const body of bodies) expect(body).not.toHaveProperty("result");
    expect((await counters()).modelCalls).toBe(1);
    const ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(operationId).first();
    expect(ledger).toMatchObject({ n: 1, amount: -1 });
  });

  it("状态接口一次返回超过二十个子操作，批量恢复不被旧上限截断", async () => {
    const now = new Date().toISOString();
    const statements = Array.from({ length: 73 }, (_, index) => {
      const id = `status-batch-${index + 1}`;
      return env.DB.prepare(
        "INSERT INTO ai_operation " +
        "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result_hash,result_summary,result_valid,content_type,created,updated,expires_at) " +
        "VALUES (?,?,?,?,?,?,'completed',1,?,?,1,'text/plain',?,?,?)",
      ).bind(
        USER, id, id, "agent", "chat", id, String(index + 1).padStart(64, "0"),
        JSON.stringify({ v: 1, kind: "agent", valid: true, bytes: index + 1, text_chars: index + 1, call_count: 0, done: true }),
        now, now, now,
      );
    });
    await env.DB.batch(statements);
    const response = await SELF.fetch(`${API}/api/operations/status`, {
      method: "POST",
      headers: await headers("control:status-batch"),
      body: JSON.stringify({ operation_ids: statements.map((_, index) => `status-batch-${index + 1}`) }),
    });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.operations).toHaveLength(73);
    expect(payload.operations.at(-1)).toMatchObject({ operation_id: "status-batch-73", state: "completed" });
  });

  it("不可解析 JSON 释放预留；同一操作的结果重试只为最终有效结果结算一次", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const body = JSON.stringify({ task: "jd.extract", input: { head: "", jd: "operation-invalid-then-valid" } });
    const first = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers("turn-3:gen:1"),
      body,
    });
    expect(first.status).toBe(200);
    expect(await first.text()).toContain("被截断");

    const retried = await SELF.fetch(`${API}/api/gen`, {
      method: "POST",
      headers: await headers("turn-3:gen:1", { "X-Greenroom-Retry-Reason": "invalid-result" }),
      body,
    });
    expect(retried.status).toBe(200);
    expect(JSON.parse(await retried.text()).company).toBe("Greenroom");
    expect((await counters()).modelCalls).toBe(2);

    const op = await env.DB.prepare(
      "SELECT state,attempt,result_valid FROM ai_operation WHERE operation_id=?",
    ).bind("turn-3:gen:1").first();
    expect(op).toMatchObject({ state: "completed", attempt: 2, result_valid: 1 });
    const reservations = await env.DB.prepare(
      "SELECT attempt,state FROM credit_reservation WHERE operation_id=? ORDER BY attempt",
    ).bind("turn-3:gen:1").all();
    expect(reservations.results).toEqual([
      { attempt: 1, state: "released" },
      { attempt: 2, state: "settled" },
    ]);
    const ledger = await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind("turn-3:gen:1").first();
    expect(ledger).toMatchObject({ n: 1, amount: -1 });
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
    expect(balance.balance).toBe(9);
  });

  it("偶然合法 JSON 但 clean EOF 无完成证据时释放；同 operation 下一次真正重跑", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    const body = JSON.stringify({ task: "jd.extract", input: { head: "", jd: "operation-json-clean-eof" } });
    const first = await SELF.fetch(`${API}/api/gen`, {
      method: "POST", headers: await headers("turn-eof:gen:1"), body,
    });
    expect(await first.text()).toContain("GR_OPERATION_ERROR:incomplete-stream");
    let op = await env.DB.prepare(
      "SELECT state,attempt,result_hash,result_summary FROM ai_operation WHERE operation_id='turn-eof:gen:1'",
    ).first();
    expect(op).toMatchObject({ state: "failed", attempt: 1 });
    expect(op.result_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.parse(op.result_summary)).toMatchObject({ v: 1, kind: "opaque", valid: false });
    let reservations = await env.DB.prepare(
      "SELECT attempt,state FROM credit_reservation WHERE operation_id='turn-eof:gen:1' ORDER BY attempt",
    ).all();
    expect(reservations.results).toEqual([{ attempt: 1, state: "released" }]);

    const retried = await SELF.fetch(`${API}/api/gen`, {
      method: "POST", headers: await headers("turn-eof:gen:1"), body,
    });
    expect(JSON.parse(await retried.text()).company).toBe("Greenroom");
    op = await env.DB.prepare(
      "SELECT state,attempt FROM ai_operation WHERE operation_id='turn-eof:gen:1'",
    ).first();
    expect(op).toMatchObject({ state: "completed", attempt: 2 });
    expect((await counters()).modelCalls).toBe(2);
  });

  it.each([
    ["clean EOF 正文", "operation-agent-clean-eof"],
    ["半截工具参数", "operation-half-tool-args"],
  ])("%s 不能结算，重连同 operation 增 attempt 重跑", async (_label, content) => {
    await seedCredits(USER, 10);
    await resetCounters();
    const operationId = `turn-${content}:agent:1`;
    const first = await agent(operationId, content);
    expect(await first.text()).toContain("error");
    let op = await env.DB.prepare(
      "SELECT state,attempt,result_hash,result_summary FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first();
    expect(op).toMatchObject({ state: "failed", attempt: 1 });
    expect(op.result_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.parse(op.result_summary)).toMatchObject({ v: 1, valid: false });
    const second = await agent(operationId, content);
    expect(await second.text()).toContain("[DONE]");
    op = await env.DB.prepare(
      "SELECT state,attempt FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first();
    expect(op).toMatchObject({ state: "completed", attempt: 2 });
    expect((await counters()).modelCalls).toBe(2);
  });

  it("定时恢复按已持久化结果补结算，无结果的陈旧操作释放预留", async () => {
    await seedCredits(USER, 10);
    const old = "2026-01-01T00:00:00.000Z";
    const now = new Date().toISOString();
    for (const [id, state, valid] of [["recover-valid", "settling", 1], ["recover-empty", "running", null]]) {
      const reservation = `${id}-reservation`;
      await env.DB.prepare(
        "INSERT INTO ai_operation " +
        "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result_hash,result_summary,result_valid,billing_action,content_type,reservation_id,created,updated,expires_at) " +
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).bind(
        USER, id, id, "agent", "chat", id, state, 1,
        valid ? "b".repeat(64) : null,
        JSON.stringify({ v: 1, kind: "agent", valid: valid === 1, bytes: valid ? 14 : 0, text_chars: 0, call_count: 0, done: valid === 1 }),
        valid, valid ? "settle" : null, "text/event-stream", reservation, now, old, now,
      ).run();
      await env.DB.prepare(
        "INSERT INTO credit_reservation " +
        "(request_id,user_id,action,amount,state,at,updated,ref,operation_id,attempt) " +
        "VALUES (?,?,?,?,?,?,?,?,?,?)",
      ).bind(reservation, USER, "chat", 1, "pending", old, old, "agent", id, 1).run();
    }
    const pending = [];
    await worker.scheduled({ cron: "23 */6 * * *" }, env, { waitUntil(p) { pending.push(p); } });
    await Promise.allSettled(pending);

    const ops = await env.DB.prepare(
      "SELECT operation_id,state FROM ai_operation WHERE operation_id LIKE 'recover-%' ORDER BY operation_id",
    ).all();
    expect(ops.results).toEqual([
      { operation_id: "recover-empty", state: "failed" },
      { operation_id: "recover-valid", state: "completed" },
    ]);
    const reservations = await env.DB.prepare(
      "SELECT operation_id,state FROM credit_reservation WHERE operation_id LIKE 'recover-%' ORDER BY operation_id",
    ).all();
    expect(reservations.results).toEqual([
      { operation_id: "recover-empty", state: "released" },
      { operation_id: "recover-valid", state: "settled" },
    ]);
  });

  it("遥测库失败不阻断更高优先级的结算与操作终态", async () => {
    await seedCredits(USER, 10);
    await resetCounters();
    await env.DB.batch([
      env.DB.prepare("DROP TABLE usage"),
      env.DB.prepare("DROP TABLE spend_month"),
      env.DB.prepare("DROP TABLE upstream_cost_daily"),
      env.DB.prepare("DROP TABLE upstream_cost_attribution_daily"),
    ]);
    const response = await agent("turn-telemetry:agent:1", "telemetry can fail independently");
    expect(response.status).toBe(200);
    await response.text();

    const op = await env.DB.prepare(
      "SELECT state FROM ai_operation WHERE user_id=? AND operation_id=?",
    ).bind(USER, "turn-telemetry:agent:1").first();
    const reservation = await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE user_id=? AND operation_id=?",
    ).bind(USER, "turn-telemetry:agent:1").first();
    expect(op.state).toBe("completed");
    expect(reservation.state).toBe("settled");
  });

  it("按 operation 三元组恢复未绑定及 failed+reserved 的崩溃窗口", async () => {
    await seedCredits(USER, 10);
    const old = "2026-01-01T00:00:00.000Z";
    await env.DB.prepare(
      "INSERT INTO ai_operation " +
      "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result_valid,error,created,updated,expires_at) " +
      "VALUES (?,?,?,?,?,?,'failed',1,0,'simulated-crash',?,?,?)",
    ).bind(USER, "recover-unbound", "recover-unbound", "agent", "chat", "recover-unbound", old, old, new Date().toISOString()).run();
    await env.DB.prepare(
      "INSERT INTO credit_reservation " +
      "(request_id,user_id,action,amount,state,at,updated,ref,operation_id,attempt,billing_version) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,2)",
    ).bind("recover-unbound-reservation", USER, "chat", 1, "pending", old, old, "agent", "recover-unbound", 1).run();

    const pending = [];
    await worker.scheduled({ cron: "23 */6 * * *" }, env, { waitUntil(p) { pending.push(p); } });
    await Promise.allSettled(pending);
    const reservation = await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE request_id='recover-unbound-reservation'",
    ).first();
    expect(reservation.state).toBe("released");
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
    expect(balance.balance).toBe(10);
  });

  it("release 失败时取消与额度状态原子回滚，状态接口保留待处理事实，重试后收口", async () => {
    await seedCredits(USER, 10);
    const parent = "fault-release-parent";
    const operationId = `${parent}:agent:1`;
    await beginParent(parent);
    const responsePromise = SELF.fetch(`${API}/api/agent`, {
      method: "POST",
      headers: await headers(operationId, { "X-Greenroom-User-Operation-Id": parent }),
      body: JSON.stringify({
        agent: "console",
        messages: [{ role: "user", content: "operation-cancel-before-first" }],
        tools: [],
        input: {},
      }),
    });
    for (let i = 0; i < 50; i++) {
      const row = await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(parent).first();
      if (row?.state === "reserved") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await env.DB.prepare(
      "CREATE TRIGGER fault_release BEFORE UPDATE OF state ON credit_reservation " +
      "WHEN NEW.state='released' AND OLD.operation_id='fault-release-parent' " +
      "BEGIN SELECT RAISE(ABORT,'simulated release failure'); END",
    ).run();
    const pendingCancel = await cancel(operationId, parent);
    expect(pendingCancel.status).toBe(202);
    expect(await pendingCancel.json()).toMatchObject({
      ok: true,
      state: "running",
      billing_state: "reserved",
      billing_pending: true,
    });
    expect(await env.DB.prepare("SELECT state FROM ai_operation WHERE operation_id=?").bind(operationId).first())
      .toMatchObject({ state: "running" });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(parent).first())
      .toMatchObject({ state: "reserved" });
    const status = await SELF.fetch(`${API}/api/operations/status`, {
      method: "POST",
      headers: await headers(`control:${parent}:status`),
      body: JSON.stringify({ operation_ids: [operationId] }),
    });
    expect((await status.json()).operations[0]).toMatchObject({ state: "running", billing_state: "reserved", billing_pending: true });
    await env.DB.prepare("DROP TRIGGER fault_release").run();
    expect(await (await cancel(operationId, parent)).json()).toMatchObject({
      ok: true,
      state: "canceled",
      billing_state: "released",
      billing_pending: false,
    });
    await (await responsePromise).text().catch(() => "");
  });

  it("settle 失败保留 settling+reserved，恢复器重试后完成且重复恢复不重复账本", async () => {
    await seedCredits(USER, 10);
    const operationId = "fault-settle-operation";
    await env.DB.prepare(
      "CREATE TRIGGER fault_settle BEFORE UPDATE OF state ON credit_reservation " +
      "WHEN NEW.state='settled' AND OLD.operation_id='fault-settle-operation' " +
      "BEGIN SELECT RAISE(ABORT,'simulated settle failure'); END",
    ).run();
    const response = await agent(operationId, "settlement failure injection");
    const responseText = await response.text().catch(() => "");
    expect(responseText).not.toContain("[DONE]");
    expect(await env.DB.prepare(
      "SELECT state,result_valid,billing_action FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first()).toMatchObject({ state: "settling", result_valid: 1, billing_action: "settle" });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(operationId).first())
      .toMatchObject({ state: "reserved" });
    await env.DB.prepare("DROP TRIGGER fault_settle").run();
    await env.DB.prepare("UPDATE ai_operation SET updated='2026-01-01T00:00:00.000Z' WHERE operation_id=?")
      .bind(operationId).run();
    const runCron = async () => {
      const pending = [];
      await worker.scheduled({ cron: "23 */6 * * *" }, env, { waitUntil(p) { pending.push(p); } });
      await Promise.allSettled(pending);
    };
    await runCron();
    await runCron();
    expect(await env.DB.prepare("SELECT state FROM ai_operation WHERE operation_id=?").bind(operationId).first())
      .toMatchObject({ state: "completed" });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE operation_id=?").bind(operationId).first())
      .toMatchObject({ state: "settled" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(operationId).first()).toMatchObject({ n: 1, amount: -1 });
  });

  it("超过 200 条待结算记录可在一次恢复周期分批排空，清理只清正文不删账务事实", async () => {
    await seedCredits(USER, 1);
    const old = "2026-01-01T00:00:00.000Z";
    for (let offset = 0; offset < 250; offset += 25) {
      const statements = [];
      for (let i = offset; i < offset + 25; i++) {
        const parent = `bulk-recover-${i}`;
        const reservation = `${parent}:reservation`;
        statements.push(env.DB.prepare(
          "INSERT INTO credit_reservation " +
          "(request_id,user_id,action,amount,state,at,updated,ref,operation_id,attempt,billing_version) " +
          "VALUES (?,?,?,?,?,?,?,?,?,?,2)",
        ).bind(reservation, USER, "chat", 1, "reserved", old, old, "bulk", parent, 1));
        statements.push(env.DB.prepare(
          "INSERT INTO ai_operation " +
          "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result_hash,result_summary,result_valid,billing_action,content_type,reservation_id,created,updated,expires_at) " +
          "VALUES (?,?,?,?,?,?,'completed',1,?,?,1,'settle','text/plain',?,?,?,?)",
        ).bind(
          USER, parent, parent, "agent", "chat", parent, String(i).padStart(64, "0"),
          JSON.stringify({ v: 1, kind: "agent", valid: true, bytes: i, text_chars: i, call_count: 0, done: true }),
          reservation, old, old, old,
        ));
      }
      await env.DB.batch(statements);
    }
    const runCron = async () => {
      const pending = [];
      await worker.scheduled({ cron: "*/15 * * * *" }, env, { waitUntil(p) { pending.push(p); } });
      await Promise.allSettled(pending);
    };
    await runCron();
    await runCron();
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_reservation WHERE operation_id LIKE 'bulk-recover-%' AND state='settled'",
    ).first()).toMatchObject({ n: 250 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_operation WHERE operation_id LIKE 'bulk-recover-%'",
    ).first()).toMatchObject({ n: 250 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM pragma_table_info('ai_operation') WHERE name='result'",
    ).first()).toMatchObject({ n: 0 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM credit_ledger WHERE operation_id LIKE 'bulk-recover-%'",
    ).first()).toMatchObject({ n: 250 });
  }, 15_000);

  it("v1 历史预留结算不二次扣账，释放只补偿一次", async () => {
    await seedCredits(USER, 10);
    const at = "2026-01-01T00:00:00.000Z";
    for (const id of ["legacy-settle", "legacy-release"]) {
      await env.DB.prepare(
        "INSERT INTO credit_reservation " +
        "(request_id,user_id,action,amount,state,at,updated,ref,attempt,billing_version) " +
        "VALUES (?,?,?,?,?,?,?,?,1,1)",
      ).bind(id, USER, "chat", 1, "pending", at, at, id).run();
      const current = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
      await env.DB.prepare(
        "INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref,reservation_id) " +
        "VALUES (?,?,?,?,?,?,?)",
      ).bind(USER, at, "chat", -1, current.balance, `reserve:${id}`, id).run();
    }
    await env.DB.prepare("UPDATE credit_reservation SET state='settled' WHERE request_id='legacy-settle' AND state='reserved'").run();
    await env.DB.prepare("UPDATE credit_reservation SET state='settled' WHERE request_id='legacy-settle' AND state='reserved'").run();
    await env.DB.prepare("UPDATE credit_reservation SET state='released' WHERE request_id='legacy-release' AND state='reserved'").run();
    await env.DB.prepare("UPDATE credit_reservation SET state='released' WHERE request_id='legacy-release' AND state='reserved'").run();

    const settleLedger = await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE reservation_id='legacy-settle'",
    ).first();
    const releaseLedger = await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE reservation_id='legacy-release'",
    ).first();
    expect(settleLedger).toMatchObject({ n: 1, amount: -1 });
    expect(releaseLedger).toMatchObject({ n: 2, amount: 0 });
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
    expect(balance.balance).toBe(9);
  });

  it("工具 receipt 跨请求只允许一次 claim，终态回放且参数冲突失败关闭", async () => {
    const body = {
      turn_id: "turn-tool-receipt",
      call_id: "call-tool-1",
      tool_name: "create_opportunity",
      args: { url: "https://example.com/jobs/1" },
    };
    const orphaned = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:tool-receipt:orphaned"),
      body: JSON.stringify({ ...body, lease_owner: "owner-orphaned" }),
    });
    expect(orphaned.status).toBe(409);
    expect(await orphaned.json()).toMatchObject({ error: "operation-unavailable", state: "failed" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM assistant_tool_receipt WHERE user_id=? AND turn_id=?",
    ).bind(USER, body.turn_id).first()).toMatchObject({ n: 0 });
    await beginParent(body.turn_id);
    const claim = async (leaseOwner) => SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers(`control:tool-receipt:${leaseOwner}`),
      body: JSON.stringify({ ...body, lease_owner: leaseOwner }),
    });
    const owners = ["owner-a", "owner-b"];
    const [a, b] = await Promise.all(owners.map(claim));
    const replies = await Promise.all([a.json(), b.json()]);
    const states = replies.map((reply) => reply.state).sort();
    expect(states).toEqual(["claimed", "running"]);
    const claimedIndex = replies.findIndex((reply) => reply.state === "claimed");
    const winner = { lease_owner: owners[claimedIndex], attempt: replies[claimedIndex].attempt };

    const repeatedWinner = await (await claim(winner.lease_owner)).json();
    expect(repeatedWinner).toMatchObject({ state: "running", attempt: winner.attempt });

    const completed = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
      method: "POST",
      headers: await headers("control:tool-complete"),
      body: JSON.stringify({
        ...body,
        ...winner,
        state: "completed",
        result: { content: "已加入管线", detail: "Example" },
      }),
    });
    const completedBody = await completed.json();
    expect(completedBody).toMatchObject({
      state: "completed",
      result: { content: "已加入管线" },
      result_summary: { v: 1, outcome: "completed" },
    });
    expect(completedBody.result_hash).toMatch(/^[a-f0-9]{64}$/);
    const replayed = await (await claim("owner-replay")).json();
    expect(replayed).toMatchObject({
      state: "completed",
      call_id: body.call_id,
      result_hash: completedBody.result_hash,
      result_summary: { v: 1, outcome: "completed" },
    });
    expect(replayed).not.toHaveProperty("result");

    const providerRetry = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:tool-provider-retry"),
      body: JSON.stringify({ ...body, call_id: "call-tool-provider-retry", lease_owner: "owner-provider-retry" }),
    });
    expect(await providerRetry.json()).toMatchObject({
      state: "completed",
      call_id: body.call_id,
      result_hash: completedBody.result_hash,
    });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM assistant_tool_receipt WHERE user_id=? AND turn_id=?",
    ).bind(USER, body.turn_id).first()).toMatchObject({ n: 1 });

    const conflict = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:tool-conflict"),
      body: JSON.stringify({ ...body, lease_owner: "owner-conflict", args: { url: "https://example.com/jobs/2" } }),
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "receipt-conflict" });
  });

  it("正文恢复切换 delivery 父操作时复用已完成写收据，不建立第二次副作用执行权", async () => {
    const turnId = "turn-delivery-receipt-replay";
    await beginParent(turnId);
    const original = {
      turn_id: turnId,
      user_operation_id: turnId,
      call_id: `${turnId}:call:original`,
      tool_name: "update_opportunity",
      args: { id: "opp-delivery-replay", stage: "interviewing" },
      lease_owner: "owner-original",
    };
    const claimed = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:delivery-receipt-original"),
      body: JSON.stringify(original),
    });
    expect(await claimed.json()).toMatchObject({ state: "claimed", attempt: 1 });
    const completed = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
      method: "POST",
      headers: await headers("control:delivery-receipt-complete"),
      body: JSON.stringify({
        ...original,
        attempt: 1,
        state: "completed",
        result: { content: "已更新机会" },
      }),
    });
    expect(await completed.json()).toMatchObject({ state: "completed", attempt: 1 });
    await env.DB.prepare(
      "UPDATE ai_user_operation SET state='completed' WHERE user_id=? AND user_operation_id=?",
    ).bind(USER, turnId).run();

    const delivery = `${turnId}:delivery:1`;
    await beginParent(delivery);
    const replay = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:delivery-receipt-replay"),
      body: JSON.stringify({
        ...original,
        user_operation_id: delivery,
        call_id: `${turnId}:call:provider-retry`,
        lease_owner: "owner-delivery",
      }),
    });
    expect(await replay.json()).toMatchObject({
      state: "completed",
      call_id: original.call_id,
      attempt: 1,
      result_summary: { v: 1, outcome: "completed" },
    });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM assistant_tool_receipt WHERE user_id=? AND turn_id=?",
    ).bind(USER, turnId).first()).toMatchObject({ n: 1 });
  });

  it("副作用前失败的工具沿用同一 receipt 进入下一 attempt，已完成与不确定结果均不重跑", async () => {
    const body = {
      turn_id: "turn-tool-failed-retry",
      call_id: "call-tool-failed-retry",
      tool_name: "read_resume",
      args: { section: "experience" },
    };
    await beginParent(body.turn_id);
    const claim = async (leaseOwner) => SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers(`control:tool-failed-retry:${leaseOwner}`),
      body: JSON.stringify({ ...body, lease_owner: leaseOwner }),
    });
    const first = await (await claim("owner-first-attempt")).json();
    expect(first).toMatchObject({ state: "claimed", call_id: body.call_id, attempt: 1 });
    const failed = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
      method: "POST",
      headers: await headers("control:tool-failed-terminal"),
      body: JSON.stringify({
        ...body,
        lease_owner: "owner-first-attempt",
        attempt: 1,
        state: "failed",
        result: { content: "read failed", missed: true },
      }),
    });
    expect(await failed.json()).toMatchObject({
      state: "failed",
      attempt: 1,
      result_summary: { v: 1, outcome: "failed", missed: true },
    });

    const retried = await (await claim("owner-second-attempt")).json();
    expect(retried).toMatchObject({ state: "claimed", call_id: body.call_id, attempt: 2, retry: true });
    expect(await env.DB.prepare(
      "SELECT state,attempt,result_hash,result_summary FROM assistant_tool_receipt " +
      "WHERE user_id=? AND turn_id=? AND call_id=?",
    ).bind(USER, body.turn_id, body.call_id).first()).toMatchObject({
      state: "running",
      attempt: 2,
      result_hash: null,
      result_summary: null,
    });
    const completed = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
      method: "POST",
      headers: await headers("control:tool-failed-retry-complete"),
      body: JSON.stringify({
        ...body,
        lease_owner: "owner-second-attempt",
        attempt: 2,
        state: "completed",
        result: { content: "read complete" },
      }),
    });
    expect(await completed.json()).toMatchObject({ state: "completed", attempt: 2 });
    const afterCompleted = await (await claim("owner-third-attempt")).json();
    expect(afterCompleted).toMatchObject({ state: "completed", attempt: 2 });
    expect(afterCompleted).not.toHaveProperty("result");
  });

  it("账号内容清理删除短期哈希但保留固定统计、终态、额度与一次性流水事实", async () => {
    await seedCredits(USER, 3);
    const operationId = "account-cleanup-operation";
    const completed = await agent(operationId, "account cleanup replay text");
    expect(completed.status).toBe(200);
    expect((await completed.text()).length).toBeGreaterThan(0);

    const receipt = {
      turn_id: "account-cleanup-turn",
      call_id: "account-cleanup-call",
      tool_name: "read_resume",
      args: {},
      lease_owner: "account-cleanup-owner",
    };
    await beginParent(receipt.turn_id);
    const claimed = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:account-cleanup-claim"),
      body: JSON.stringify(receipt),
    });
    expect(await claimed.json()).toMatchObject({ state: "claimed", attempt: 1 });
    const receiptCompleted = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
      method: "POST",
      headers: await headers("control:account-cleanup-complete"),
      body: JSON.stringify({ ...receipt, attempt: 1, state: "completed", result: { content: "private result" } }),
    });
    expect(await receiptCompleted.json()).toMatchObject({ state: "completed" });

    const cleared = await SELF.fetch(`${API}/api/operations/clear-content`, {
      method: "POST",
      headers: await headers("control:account-cleanup-clear"),
      body: "{}",
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ ok: true, cleared: 1 });
    const operation = await env.DB.prepare(
      "SELECT state,result_valid,result_hash,result_summary,content_type FROM ai_operation WHERE operation_id=?",
    ).bind(operationId).first();
    expect(operation).toMatchObject({ state: "completed", result_valid: 1, result_hash: null, content_type: null });
    expect(JSON.parse(operation.result_summary)).toMatchObject({ v: 1, kind: "agent", valid: true });
    const receiptRow = await env.DB.prepare(
      "SELECT state,result_hash,result_summary FROM assistant_tool_receipt WHERE turn_id=? AND call_id=?",
    ).bind(receipt.turn_id, receipt.call_id).first();
    expect(receiptRow).toMatchObject({ state: "completed", result_hash: null });
    expect(JSON.parse(receiptRow.result_summary)).toMatchObject({ v: 1, outcome: "completed" });
    expect(await env.DB.prepare(
      "SELECT state FROM credit_reservation WHERE operation_id=?",
    ).bind(operationId).first()).toMatchObject({ state: "settled" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?",
    ).bind(operationId).first()).toMatchObject({ n: 1, amount: -1 });
  });

  it("定时维护在 90 天后删除终态运行元数据，同时保留近期与在途事实", async () => {
    const day = 24 * 60 * 60 * 1000;
    const old = new Date(Date.now() - 91 * day).toISOString();
    const recent = new Date().toISOString();
    const future = new Date(Date.now() + day).toISOString();
    const seedTerminal = async (id, at, expiresAt) => {
      const summary = JSON.stringify({ v: 1, kind: "agent", valid: true, bytes: 12, text_chars: 12, call_count: 0, done: true });
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO ai_user_operation " +
          "(user_id,user_operation_id,kind,state,terminal_operation_id,billing_exempt,created,updated,expires_at) " +
          "VALUES (?,?,'agent','completed',?,1,?,?,?)",
        ).bind(USER, id, `${id}:agent:1`, at, at, expiresAt),
        env.DB.prepare(
          "INSERT INTO ai_operation " +
          "(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result_hash,result_summary,result_valid,billing_action,content_type,created,updated,expires_at) " +
          "VALUES (?,?,?,?,?,?,'completed',1,?,?,1,'settle','text/plain',?,?,?)",
        ).bind(USER, `${id}:agent:1`, id, "agent", "chat", id.padEnd(64, "0"), "a".repeat(64), summary, at, at, expiresAt),
        env.DB.prepare(
          "INSERT INTO assistant_tool_receipt " +
          "(user_id,turn_id,call_id,tool_name,args_hash,state,attempt,lease_owner,lease_expires_at,result_hash,result_summary,created,updated,expires_at) " +
          "VALUES (?,?,?,?,?,'completed',1,?,?,?,?,?,?,?)",
        ).bind(
          USER, id, `${id}:tool:1`, "read_resume", id.padEnd(64, "1"), `${id}:owner`, expiresAt,
          "b".repeat(64), JSON.stringify({ v: 1, outcome: "completed", missed: false }), at, at, expiresAt,
        ),
      ]);
    };
    await seedTerminal("retention-old", old, old);
    await seedTerminal("retention-recent", recent, future);
    const hashExpired = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await seedTerminal("retention-hash-expired", hashExpired, hashExpired);
    await env.DB.prepare(
      "INSERT INTO assistant_tool_receipt " +
      "(user_id,turn_id,call_id,tool_name,args_hash,state,attempt,lease_owner,lease_expires_at,created,updated,expires_at) " +
      "VALUES (?,?,?,?,?,'running',1,?,?,?,?,?)",
    ).bind(
      USER, "retention-active", "retention-active:tool:1", "read_resume", "c".repeat(64),
      "retention-active:owner", future, old, old, future,
    ).run();

    const pending = [];
    await worker.scheduled({ cron: "*/15 * * * *" }, env, { waitUntil(promise) { pending.push(promise); } });
    await Promise.all(pending);

    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_operation WHERE billing_operation_id='retention-old'",
    ).first()).toMatchObject({ n: 0 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_user_operation WHERE user_operation_id='retention-old'",
    ).first()).toMatchObject({ n: 0 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM assistant_tool_receipt WHERE turn_id='retention-old'",
    ).first()).toMatchObject({ n: 0 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_operation WHERE billing_operation_id='retention-recent'",
    ).first()).toMatchObject({ n: 1 });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_user_operation WHERE user_operation_id='retention-recent'",
    ).first()).toMatchObject({ n: 1 });
    const hashExpiredOperation = await env.DB.prepare(
      "SELECT result_hash,result_summary FROM ai_operation WHERE billing_operation_id='retention-hash-expired'",
    ).first();
    expect(hashExpiredOperation.result_hash).toBeNull();
    expect(JSON.parse(hashExpiredOperation.result_summary)).toMatchObject({ v: 1, kind: "agent", valid: true });
    const hashExpiredReceipt = await env.DB.prepare(
      "SELECT result_hash,result_summary FROM assistant_tool_receipt WHERE turn_id='retention-hash-expired'",
    ).first();
    expect(hashExpiredReceipt.result_hash).toBeNull();
    expect(JSON.parse(hashExpiredReceipt.result_summary)).toMatchObject({ v: 1, outcome: "completed" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ai_user_operation WHERE user_operation_id='retention-hash-expired'",
    ).first()).toMatchObject({ n: 1 });
    expect(await env.DB.prepare(
      "SELECT state FROM assistant_tool_receipt WHERE turn_id='retention-active'",
    ).first()).toMatchObject({ state: "running" });
  });

  it("工具执行租约续期绑定 attempt，过期旧 owner 不能准备或完成，接管终态不接受旧 attempt", async () => {
    const body = {
      turn_id: "turn-tool-lease",
      call_id: "call-tool-lease",
      tool_name: "update_opportunity",
      args: { name: "opp-lease", stage: "interviewing" },
    };
    await beginParent(body.turn_id);
    const post = async (path, payload) => SELF.fetch(`${API}${path}`, {
      method: "POST",
      headers: await headers(`control:${payload.lease_owner}:${payload.attempt || 0}`),
      body: JSON.stringify({ ...body, ...payload }),
    });
    const renewBeforeClaim = await post("/api/tool-receipts/claim", {
      lease_owner: "owner-first",
      attempt: 1,
      renew: true,
    });
    expect(renewBeforeClaim.status).toBe(409);
    expect(await renewBeforeClaim.json()).toMatchObject({ error: "lease-lost" });
    expect(await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM assistant_tool_receipt WHERE user_id=? AND turn_id=?",
    ).bind(USER, body.turn_id).first()).toMatchObject({ n: 0 });
    const first = await (await post("/api/tool-receipts/claim", { lease_owner: "owner-first" })).json();
    expect(first).toMatchObject({ state: "claimed", attempt: 1 });
    const missingAttempt = await post("/api/tool-receipts/claim", { lease_owner: "owner-first", renew: true });
    expect(missingAttempt.status).toBe(400);
    expect(await missingAttempt.json()).toMatchObject({ error: "bad-receipt" });
    const wrongAttempt = await post("/api/tool-receipts/claim", {
      lease_owner: "owner-first",
      attempt: 2,
      renew: true,
    });
    expect(wrongAttempt.status).toBe(409);
    expect(await wrongAttempt.json()).toMatchObject({ error: "lease-lost" });
    const renewed = await (await post("/api/tool-receipts/claim", {
      lease_owner: "owner-first",
      attempt: 1,
      renew: true,
    })).json();
    expect(renewed).toMatchObject({ state: "running", attempt: 1 });

    await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET lease_expires_at='2000-01-01T00:00:00.000Z' " +
      "WHERE user_id=? AND turn_id=? AND call_id=?",
    ).bind(USER, body.turn_id, body.call_id).run();
    const expiredRenew = await post("/api/tool-receipts/claim", {
      lease_owner: "owner-first",
      attempt: 1,
      renew: true,
    });
    expect(expiredRenew.status).toBe(409);
    expect(await expiredRenew.json()).toMatchObject({ error: "lease-lost", state: "running", attempt: 1 });
    const expiredPrepare = await post("/api/tool-receipts/prepare", {
      lease_owner: "owner-first",
      attempt: 1,
    });
    expect(expiredPrepare.status).toBe(409);
    expect(await expiredPrepare.json()).toMatchObject({ error: "lease-lost" });
    const expiredComplete = await post("/api/tool-receipts/complete", {
      lease_owner: "owner-first",
      attempt: 1,
      state: "completed",
      result: { content: "expired" },
    });
    expect(expiredComplete.status).toBe(409);
    expect(await expiredComplete.json()).toMatchObject({ error: "lease-lost", state: "running", attempt: 1 });

    const takeover = await (await post("/api/tool-receipts/claim", { lease_owner: "owner-second" })).json();
    expect(takeover).toMatchObject({ state: "claimed", attempt: 2, takeover: true });

    const stale = await post("/api/tool-receipts/complete", {
      lease_owner: "owner-first",
      attempt: 1,
      state: "completed",
      result: { content: "stale" },
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: "lease-lost" });
    const accepted = await post("/api/tool-receipts/complete", {
      lease_owner: "owner-second",
      attempt: 2,
      state: "completed",
      result: { content: "current" },
    });
    expect(await accepted.json()).toMatchObject({ state: "completed", result: { content: "current" } });
    const staleAfterCompleted = await post("/api/tool-receipts/complete", {
      lease_owner: "owner-first",
      attempt: 1,
      state: "completed",
      result: { content: "stale-after-completed" },
    });
    expect(staleAfterCompleted.status).toBe(409);
    expect(await staleAfterCompleted.json()).toMatchObject({
      error: "lease-lost",
      state: "completed",
      attempt: 2,
    });
  });

  it("正文恢复使用隐藏父操作时，停止仍收口原可见 turn 的 prepared 工具收据", async () => {
    const turnId = "turn-delivery-stop";
    const parent = `${turnId}:delivery:1`;
    await beginParent(parent);
    const receipt = {
      turn_id: turnId,
      user_operation_id: parent,
      call_id: `${turnId}:call:write`,
      tool_name: "update_opportunity",
      args: { name: "delivery-stop", stage: "interviewing" },
      lease_owner: "owner-delivery-stop",
    };
    expect(await (await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:delivery-stop-claim"),
      body: JSON.stringify(receipt),
    })).json()).toMatchObject({ state: "claimed", attempt: 1 });
    expect(await (await SELF.fetch(`${API}/api/tool-receipts/prepare`, {
      method: "POST",
      headers: await headers("control:delivery-stop-prepare"),
      body: JSON.stringify({ ...receipt, attempt: 1 }),
    })).json()).toMatchObject({ state: "prepared", attempt: 1 });

    const unrelated = await cancel(`${parent}:agent:1`, parent, "another-turn");
    expect(unrelated.status).toBe(409);
    expect(await unrelated.json()).toMatchObject({ error: "bad-operation" });
    expect(await env.DB.prepare(
      "SELECT state FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND call_id=?",
    ).bind(USER, turnId, receipt.call_id).first()).toMatchObject({ state: "prepared" });

    const stopped = await cancel(`${parent}:agent:1`, parent, turnId);
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toMatchObject({ ok: true, state: "canceled", billing_pending: false });
    const stoppedReceipt = await env.DB.prepare(
      "SELECT state,result_summary FROM assistant_tool_receipt WHERE user_id=? AND turn_id=? AND call_id=?",
    ).bind(USER, turnId, receipt.call_id).first();
    expect(stoppedReceipt.state).toBe("failed");
    expect(JSON.parse(stoppedReceipt.result_summary)).toMatchObject({ v: 1, outcome: "uncertain", missed: true });
  });

  it.each(["failed", "canceled"])(
    "写工具 active prepared 以 %s 收口仍保留 uncertain，不能产生下一 attempt",
    async (terminalState) => {
      const body = {
        turn_id: `turn-tool-prepared-${terminalState}`,
        call_id: `call-tool-prepared-${terminalState}`,
        tool_name: "update_opportunity",
        args: { id: `opp-prepared-${terminalState}`, stage: "interviewing" },
        lease_owner: `owner-prepared-${terminalState}`,
      };
      await beginParent(body.turn_id);
      const claimed = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
        method: "POST",
        headers: await headers(`control:prepared-${terminalState}-claim`),
        body: JSON.stringify(body),
      });
      expect(await claimed.json()).toMatchObject({ state: "claimed", attempt: 1 });
      const prepared = await SELF.fetch(`${API}/api/tool-receipts/prepare`, {
        method: "POST",
        headers: await headers(`control:prepared-${terminalState}-prepare`),
        body: JSON.stringify({ ...body, attempt: 1 }),
      });
      expect(await prepared.json()).toMatchObject({ state: "prepared", attempt: 1 });

      const closed = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
        method: "POST",
        headers: await headers(`control:prepared-${terminalState}-close`),
        body: JSON.stringify({
          ...body,
          attempt: 1,
          state: terminalState,
          result: { content: "client did not mark this uncertain" },
        }),
      });
      expect(closed.status).toBe(200);
      const closedBody = await closed.json();
      expect(closedBody).toMatchObject({
        state: terminalState,
        attempt: 1,
        result_hash: null,
        result_summary: { v: 1, outcome: "uncertain", missed: true },
      });
      expect(closedBody).not.toHaveProperty("result");

      const replay = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
        method: "POST",
        headers: await headers(`control:prepared-${terminalState}-replay`),
        body: JSON.stringify({ ...body, lease_owner: `owner-replay-${terminalState}` }),
      });
      expect(await replay.json()).toMatchObject({
        state: terminalState,
        attempt: 1,
        result_summary: { v: 1, outcome: "uncertain", missed: true },
      });
      expect(await env.DB.prepare(
        "SELECT state,attempt,result_hash,result_summary FROM assistant_tool_receipt " +
        "WHERE user_id=? AND turn_id=? AND call_id=?",
      ).bind(USER, body.turn_id, body.call_id).first()).toMatchObject({
        state: terminalState,
        attempt: 1,
        result_hash: null,
        result_summary: JSON.stringify({ v: 1, outcome: "uncertain", missed: true }),
      });
    },
  );

  it("写工具 prepared 时续租，崩溃后收敛为不可接管的待核对终态", async () => {
    const body = {
      turn_id: "turn-tool-prepared-crash",
      call_id: "call-tool-prepared-crash",
      tool_name: "export_document",
      args: { which: "resume", format: "pdf" },
      lease_owner: "owner-prepared",
    };
    await beginParent(body.turn_id);
    const claim = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:prepared-claim"),
      body: JSON.stringify(body),
    });
    expect(await claim.json()).toMatchObject({ state: "claimed", attempt: 1 });
    const prepared = await SELF.fetch(`${API}/api/tool-receipts/prepare`, {
      method: "POST",
      headers: await headers("control:prepared-commit"),
      body: JSON.stringify({ ...body, attempt: 1 }),
    });
    expect(await prepared.json()).toMatchObject({ state: "prepared", attempt: 1 });
    const renewed = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:prepared-renew"),
      body: JSON.stringify({ ...body, attempt: 1, renew: true }),
    });
    expect(await renewed.json()).toMatchObject({ state: "prepared", attempt: 1 });

    await env.DB.prepare(
      "UPDATE assistant_tool_receipt SET lease_expires_at='2000-01-01T00:00:00.000Z' " +
      "WHERE user_id=? AND turn_id=? AND call_id=?",
    ).bind(USER, body.turn_id, body.call_id).run();
    const expiredRenew = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:prepared-expired-renew"),
      body: JSON.stringify({ ...body, attempt: 1, renew: true }),
    });
    expect(expiredRenew.status).toBe(409);
    expect(await expiredRenew.json()).toMatchObject({
      error: "lease-lost",
      state: "failed",
      attempt: 1,
      result_summary: { v: 1, outcome: "uncertain", missed: true },
    });
    const afterRefresh = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:prepared-refresh"),
      body: JSON.stringify({ ...body, lease_owner: "owner-after-refresh" }),
    });
    expect(await afterRefresh.json()).toMatchObject({
      state: "failed",
      attempt: 1,
      result_summary: { v: 1, outcome: "uncertain", missed: true },
    });
    const noUnsafeRetry = await SELF.fetch(`${API}/api/tool-receipts/claim`, {
      method: "POST",
      headers: await headers("control:prepared-no-retry"),
      body: JSON.stringify({ ...body, lease_owner: "owner-must-not-retry" }),
    });
    expect(await noUnsafeRetry.json()).toMatchObject({
      state: "failed",
      attempt: 1,
      result_summary: { v: 1, outcome: "uncertain", missed: true },
    });
    const expiredRow = await env.DB.prepare(
      "SELECT state,attempt,lease_owner,result_summary FROM assistant_tool_receipt " +
      "WHERE user_id=? AND turn_id=? AND call_id=?",
    ).bind(USER, body.turn_id, body.call_id).first();
    expect(expiredRow).toMatchObject({ state: "failed", attempt: 1, lease_owner: body.lease_owner });
    expect(JSON.parse(expiredRow.result_summary)).toMatchObject({ v: 1, outcome: "uncertain", missed: true });

    const status = await SELF.fetch(`${API}/api/tool-receipts/status`, {
      method: "POST",
      headers: await headers("control:prepared-status"),
      body: JSON.stringify({ turn_id: body.turn_id }),
    });
    expect(await status.json()).toMatchObject({
      receipts: [{
        call_id: body.call_id,
        tool_name: body.tool_name,
        state: "failed",
        attempt: 1,
        result_summary: { v: 1, outcome: "uncertain", missed: true },
      }],
    });
    const staleOwner = await SELF.fetch(`${API}/api/tool-receipts/complete`, {
      method: "POST",
      headers: await headers("control:prepared-stale-owner"),
      body: JSON.stringify({ ...body, attempt: 1, state: "completed", result: { content: "late" } }),
    });
    const staleBody = await staleOwner.json();
    expect(staleOwner.status).toBe(409);
    expect(staleBody).toMatchObject({
      error: "lease-lost",
      state: "failed",
      attempt: 1,
      result_summary: { v: 1, outcome: "uncertain" },
    });
    expect(staleBody).not.toHaveProperty("result");
  });
});
