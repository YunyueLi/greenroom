import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";
async function post(path, body, operationId = "control", parent) {
  return SELF.fetch(API + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Greenroom-Lifecycle-Version": "2",
      "X-Greenroom-Operation-Id": operationId,
      ...(parent ? { "X-Greenroom-User-Operation-Id": parent } : {}),
      ...(await bearer({ sub: USER })),
    },
    body: JSON.stringify(body),
  });
}
async function begin(parent) {
  await seedCredits(USER, 30);
  expect((await post("/api/operations/begin", { user_operation_id: parent, kind: "agent" })).status).toBe(200);
}
async function model(parent, round, content = "agent terminal boundary", tools = []) {
  const response = await post("/api/agent", {
    agent: "console", messages: [{ role: "user", content }], tools, input: {},
  }, `${parent}:agent:${round}`, parent);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("data: [DONE]");
}
async function parentState(parent) {
  return env.DB.prepare("SELECT state FROM ai_user_operation WHERE user_id=? AND user_operation_id=?").bind(USER, parent).first();
}
async function ledger(parent) {
  return env.DB.prepare("SELECT COUNT(*) AS n,SUM(amount) AS amount FROM credit_ledger WHERE operation_id=?").bind(parent).first();
}

describe("Agent 应用终轮与父操作结算边界", () => {
  it("无工具模型回答后仍能核对一轮，应用完成只结算一次", async () => {
    const parent = "turn-nudge-settlement";
    await begin(parent);
    await model(parent, 1);
    expect(await parentState(parent)).toMatchObject({ state: "running" });
    expect(await ledger(parent)).toMatchObject({ n: 0 });
    await model(parent, 2, "follow-up checks the execution receipt");
    const complete = () => post("/api/operations/complete", { user_operation_id: parent });
    expect(await (await complete()).json()).toMatchObject({ state: "completed", billing_pending: false });
    expect(await (await complete()).json()).toMatchObject({ state: "completed", billing_pending: false });
    expect(await parentState(parent)).toMatchObject({ state: "completed" });
    expect((await ledger(parent)).n).toBe(1);
  });

  it("用户选择工具完成后不用额外模型即可结算；运行中工具不能被 complete 越过", async () => {
    const parent = "turn-choice-settlement";
    await begin(parent);
    await model(parent, 1, "operation-choice-boundary", ["ask_user"]);
    const receipt = {
      turn_id: parent, user_operation_id: parent, call_id: "choice-boundary", tool_name: "ask_user",
      args: { question: "选择分析方向", options: ["技术", "产品"] }, lease_owner: "owner-choice-boundary",
    };
    const claim = await post("/api/tool-receipts/claim", receipt);
    const leased = await claim.json();
    expect(leased.state).toBe("claimed");
    const complete = () => post("/api/operations/complete", { user_operation_id: parent });
    expect((await complete()).status).toBe(409);
    expect(await ledger(parent)).toMatchObject({ n: 0 });
    const finished = await post("/api/tool-receipts/complete", {
      ...receipt, attempt: leased.attempt, state: "completed",
      result: { content: "选择已显示", ask: { question: "选择分析方向", options: [{ label: "技术" }, { label: "产品" }] } },
    });
    expect(finished.status).toBe(200);
    expect(await (await complete()).json()).toMatchObject({ state: "completed", billing_pending: false });
    expect((await ledger(parent)).n).toBe(1);
  });

  it("请求识别与导入收据完成后直接结算，不需要额外模型叙述", async () => {
    const parent = "turn-import-intent-settlement";
    await begin(parent);
    const response = await post("/api/agent", {
      agent: "workflow_intent", messages: [{ role: "user", content: "synthetic intent" }], tools: [],
    }, `${parent}:workflow-intent`, parent);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("data: [DONE]");
    const receipt = {
      turn_id: parent, user_operation_id: parent, call_id: "import-boundary", tool_name: "create_opportunity",
      args: { url: "https://jobs.example.com/fixture" }, lease_owner: "owner-import-boundary",
    };
    const leased = await (await post("/api/tool-receipts/claim", receipt)).json();
    expect(leased.state).toBe("claimed");
    const complete = () => post("/api/operations/complete", { user_operation_id: parent });
    expect((await complete()).status).toBe(409);
    expect((await post("/api/tool-receipts/complete", {
      ...receipt, attempt: leased.attempt, state: "failed", result: { content: "读取失败", missed: true },
    })).status).toBe(200);
    expect(await (await complete()).json()).toMatchObject({ state: "completed", billing_pending: false });
    expect(await (await complete()).json()).toMatchObject({ state: "completed", billing_pending: false });
    expect((await ledger(parent)).n).toBe(1);
  });

  it("旧选择收据不能结束新的读取或不同选择；同一选择跨恢复仍可复用", async () => {
    const turn = "turn-old-choice-fence";
    await begin(turn);
    await model(turn, 1, "operation-choice-boundary", ["ask_user"]);
    const receipt = {
      turn_id: turn, user_operation_id: turn, call_id: "choice-boundary", tool_name: "ask_user",
      args: { question: "选择分析方向", options: ["技术", "产品"] }, lease_owner: "owner-old-choice",
    };
    const claimed = await (await post("/api/tool-receipts/claim", receipt)).json();
    expect((await post("/api/tool-receipts/complete", {
      ...receipt, attempt: claimed.attempt, state: "completed",
      result: { content: "选择已显示", ask: { question: "选择分析方向", options: [{ label: "技术" }, { label: "产品" }] } },
    })).status).toBe(200);
    expect((await post("/api/operations/complete", { user_operation_id: turn })).status).toBe(200);
    for (const [delivery, prompt, tools, expected] of [
      [1, "operation-two-round-parent", ["read_resume"], 409],
      [2, "operation-choice-boundary-other", ["ask_user"], 409],
      [3, "operation-choice-boundary", ["ask_user"], 200],
    ]) {
      const parent = `${turn}:delivery:${delivery}`;
      expect((await post("/api/operations/begin", { user_operation_id: parent, kind: "agent" })).status).toBe(200);
      await model(parent, 1, prompt, tools);
      expect((await post("/api/operations/complete", { user_operation_id: parent })).status).toBe(expected);
      expect((await ledger(parent)).n).toBe(expected === 200 ? 1 : 0);
      if (expected === 409) await post("/api/operations/cancel", { operation_id: parent, user_operation_id: parent, reason: "timeout" });
    }
  });

  it("取消意图即使先于释放失败也阻止 complete 结算", async () => {
    const parent = "turn-complete-cancel-fence";
    await begin(parent);
    await model(parent, 1);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO ai_operation_cancel_intent(user_id,user_operation_id,created,expires_at) VALUES (?,?,?,?)",
    ).bind(USER, parent, now, new Date(Date.now() + 3600000).toISOString()).run();
    const completed = await post("/api/operations/complete", { user_operation_id: parent });
    expect(completed.status).toBe(409);
    expect(await parentState(parent)).toMatchObject({ state: "running" });
    expect(await ledger(parent)).toMatchObject({ n: 0 });
  });

  it("刷新新计算只能接管已确认无副作用的失败工具，不能接管仍活跃的原父操作", async () => {
    const turn = "turn-cold-retry-failed-tool";
    await begin(turn);
    const receipt = {
      turn_id: turn, user_operation_id: turn, call_id: "failed-read", tool_name: "read_resume",
      args: {}, lease_owner: "owner-first-read",
    };
    const claimed = await (await post("/api/tool-receipts/claim", receipt)).json();
    await post("/api/tool-receipts/complete", { ...receipt, attempt: claimed.attempt, state: "failed" });
    const nextParent = `${turn}:delivery:1`;
    await post("/api/operations/begin", { user_operation_id: nextParent, kind: "agent" });
    const retry = () => post("/api/tool-receipts/claim", {
      ...receipt, user_operation_id: nextParent, lease_owner: "owner-next-read",
    });
    expect((await retry()).status).toBe(409);
    await post("/api/operations/cancel", { operation_id: turn, user_operation_id: turn, turn_id: turn, reason: "timeout" });
    expect(await parentState(turn)).toMatchObject({ state: "failed" });
    const restarted = await retry();
    expect(restarted.status).toBe(200);
    expect(await restarted.json()).toMatchObject({ state: "claimed", attempt: 2, call_id: receipt.call_id });
  });
});
