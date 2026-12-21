import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { seedCredits } from "../helpers/setup.js";
import { resetCounters, counters } from "../helpers/counters.js";
const API = "https://greenroom-api.ungetsu.net",
  USER = "11111111-2222-3333-4444-555555555555";
async function headers(id, parent = id, retry = false) {
  return {
    "content-type": "application/json",
    "X-Greenroom-Operation-Id": id,
    "X-Greenroom-User-Operation-Id": parent,
    "X-Greenroom-Lifecycle-Version": "2",
    ...(retry ? { "X-Greenroom-Retry-Reason": "invalid-result" } : {}),
    ...(await bearer({ sub: USER })),
  };
}
async function gen(id, brief, parent = id, retry = false) {
  return SELF.fetch(API + "/api/gen", {
    method: "POST",
    headers: await headers(id, parent, retry),
    body: JSON.stringify({ task: "stories.extract", input: { brief } }),
  });
}
describe("experience extraction domain and operation boundaries", () => {
  it("valid candidates settle once and repeating the operation does not call upstream again", async () => {
    await seedCredits(USER, 40);
    await resetCounters();
    const result = await gen("story-once", "story-schema-valid");
    expect(result.status).toBe(200);
    expect(await result.text()).toContain("需求复核");
    expect(
      await env.DB.prepare("SELECT state,result_valid FROM ai_operation WHERE operation_id=?")
        .bind("story-once")
        .first(),
    ).toMatchObject({ state: "completed", result_valid: 1 });
    const replay = await gen("story-once", "story-schema-valid");
    await replay.text();
    expect((await counters()).modelCalls).toBe(1);
    expect(await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first()).toEqual({
      balance: 35,
    });
  });
  it("parseable but invalid story schemas are released and safely retried under the same operation", async () => {
    await seedCredits(USER, 40);
    await resetCounters();
    await (await gen("story-schema-retry", "story-schema-invalid-then-valid")).text();
    expect(
      await env.DB.prepare("SELECT state,result_valid FROM ai_operation WHERE operation_id=?")
        .bind("story-schema-retry")
        .first(),
    ).toMatchObject({ state: "failed", result_valid: 0 });
    expect(await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first()).toEqual({
      balance: 40,
    });
    const retried = await gen("story-schema-retry", "story-schema-invalid-then-valid", "story-schema-retry", true);
    expect(await retried.text()).toContain("需求复核");
    expect((await counters()).modelCalls).toBe(2);
    expect(await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first()).toEqual({
      balance: 35,
    });
  });
  it("the Agent tool inherits its allowed parent instead of opening a separate billable operation", async () => {
    await seedCredits(USER, 40);
    await resetCounters();
    const parent = "story-agent-parent";
    const begin = await SELF.fetch(API + "/api/operations/begin", {
      method: "POST",
      headers: await headers("begin-story"),
      body: JSON.stringify({ user_operation_id: parent, kind: "agent" }),
    });
    expect(begin.status).toBe(200);
    await begin.text();
    const result = await gen("story-agent-child", "story-schema-valid", parent);
    expect(result.status).toBe(200);
    expect(await result.text()).toContain("需求复核");
    expect(
      await env.DB.prepare("SELECT billing_operation_id,state FROM ai_operation WHERE operation_id=?")
        .bind("story-agent-child")
        .first(),
    ).toMatchObject({ billing_operation_id: parent, state: "completed" });
    const cancel = await SELF.fetch(API + "/api/operations/cancel", {
      method: "POST",
      headers: await headers("stop-story"),
      body: JSON.stringify({ operation_id: "story-agent-child", user_operation_id: parent }),
    });
    expect(cancel.status).toBe(200);
    await cancel.text();
  });
});
