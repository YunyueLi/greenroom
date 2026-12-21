import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../../src/index.js";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const MODEL = "example/byok-text";
const BYOK_KEY = "test-byok-key-1234567890";
const config = () => ({ ...env, BYOK_ENABLED: "1", BYOK_ENCRYPTION_KEY: btoa("01234567890123456789012345678901") });

async function call(path, body, { user = USER, operation = crypto.randomUUID(), parent, overrides = {} } = {}) {
  const pending = [];
  if (path === "/api/byok" && body) {
    const current = await env.DB.prepare("SELECT id FROM byok_connection WHERE user_id=?").bind(user).first();
    body = { ...(body.action === "save" ? { id: current?.id } : { connectionId: current?.id }), ...body };
  }
  const response = await worker.fetch(new Request(API + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(await bearer({ sub: user })), "content-type": "application/json", "X-Greenroom-Operation-Id": operation,
      ...(parent ? { "X-Greenroom-User-Operation-Id": parent } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { ...config(), ...overrides }, { waitUntil(p) { pending.push(p); } });
  const text = await response.text();
  await Promise.all(pending);
  return { response, text, json: () => JSON.parse(text) };
}

async function enable() {
  await seedCredits(USER, 0);
  await env.DB.prepare("INSERT INTO byok_license (user_id,source_type,source_ref,granted_by,granted_at) VALUES (?,'manual','test-license','test-admin',?)")
    .bind(USER, new Date().toISOString()).run();
  for (const body of [
    { action: "save", provider: "openrouter", apiKey: BYOK_KEY, model: MODEL },
    { action: "test" }, { action: "mode", mode: "byok" },
  ]) {
    const result = await call("/api/byok", body);
    expect(result.response.status, result.text).toBe(200);
    if (body.action === "test") expect(result.json().test.ok, JSON.stringify({reply: result.json(), upstream: await counters()})).toBe(true);
  }
  await resetCounters();
}

const message = { messages: [{ role: "user", content: "Synthetic BYOK routing check" }], stream: false };

describe("BYOK payer and operation routing", () => {
  it("uses only the encrypted account key with zero platform credits and no platform model secret", async () => {
    await enable();
    const result = await call("/api/model", message, { overrides: { MODEL_API_KEY: "", DEEPSEEK_API_KEY: "", OPENAI_API_KEY: "" } });
    expect(result.response.status, result.text).toBe(200);
    const observed = await counters();
    expect(observed.modelCredentialKinds).toEqual(["byok"]);
    expect(observed.modelRequests[0].model).toBe(MODEL);
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM credit_reservation").first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM upstream_cost_daily").first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM spend_month").first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first()).toEqual({ balance: 0 });
  });

  it.each([
    ["/api/gen", { task: "opp.action", input: { context: "Synthetic opportunity" } }],
    ["/api/agent", { agent: "console", messages: message.messages, tools: [], input: {} }],
    ["/api/vision", { image: "data:image/png;base64,YQ==" }],
    ["/api/resume-vision", { pages: [{ page: 1, image: "data:image/jpeg;base64,YQ==" }] }],
    ["/api/answer", { question: "Synthetic answer", detail: "brief", history: [], ws: {} }],
    ["/api/mock", { stage: "interview", history: [], ws: {} }],
    ["/api/setup", { company: "Example", role: "Product Manager", jd: "Synthetic complete posting" }],
    ["/api/ping", {}],
  ])("routes %s through the same account connection", async (path, body) => {
    await enable();
    const result = await call(path, body);
    expect(result.response.status, result.text).toBe(200);
    const observed = await counters();
    expect(observed.modelCalls).toBeGreaterThan(0);
    expect(observed.modelCredentialKinds.every(kind => kind === "byok")).toBe(true);
    expect(observed.modelRequests.every(request => request.model === MODEL)).toBe(true);
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM credit_reservation").first()).toEqual({ n: 0 });
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM upstream_cost_daily").first()).toEqual({ n: 0 });
  });

  it("never falls back to the platform when a previously verified key is rejected", async () => {
    await enable();
    await call("/api/byok", { action: "save", provider: "openrouter", model: MODEL, apiKey: "test-byok-rejected-1234567890" });
    // Represents a key revoked by its provider after an earlier successful verification.
    await env.DB.prepare("UPDATE byok_connection SET verified_at=? WHERE user_id=?").bind(new Date().toISOString(), USER).run();
    const result = await call("/api/model", message);
    expect(result.response.status).toBe(502);
    expect((await counters()).modelCalls).toBe(1);
    expect((await counters()).modelCredentialKinds).toEqual(["other"]);
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM credit_reservation").first()).toEqual({ n: 0 });
  });

  it("revoked access and a disabled feature stop calls instead of using platform credits", async () => {
    await enable();
    const disabled = await call("/api/model", message, { overrides: { BYOK_ENABLED: "0" } });
    expect(disabled.response.status).toBe(503);
    await env.DB.prepare("UPDATE byok_license SET revoked_at=? WHERE user_id=?").bind(new Date().toISOString(), USER).run();
    const revoked = await call("/api/model", message);
    expect(revoked.response.status).toBe(403);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("a model change during a workflow requires a new operation", async () => {
    await enable();
    const parent = "byok-parent-change";
    const begun = await call("/api/operations/begin", { user_operation_id: parent, kind: "agent" });
    expect(begun.response.status).toBe(200);
    await env.DB.prepare("UPDATE byok_connection SET revision='changed-revision',model='example/another-model' WHERE user_id=?").bind(USER).run();
    const result = await call("/api/agent", { agent: "console", messages: message.messages, tools: [], input: {} }, { parent });
    expect(result.response.status).toBe(409);
    expect(result.json().error).toBe("model-connection-changed");
    expect((await counters()).modelCalls).toBe(0);
  });

  it("switching to hosted cannot change the payer of an existing workflow", async () => {
    await enable();
    const parent = "byok-parent-payer";
    await call("/api/operations/begin", { user_operation_id: parent, kind: "agent" });
    await call("/api/byok", { action: "mode", mode: "hosted" });
    const result = await call("/api/agent", { agent: "console", messages: message.messages, tools: [], input: {} }, { parent });
    expect(result.response.status).toBe(409);
    expect((await counters()).modelCalls).toBe(0);
    const fresh = await call("/api/model", message);
    expect(fresh.response.status).toBe(402);
  });

  it("another account cannot read or use the saved connection", async () => {
    await enable();
    await seedCredits(OTHER, 0);
    const state = await call("/api/byok", undefined, { user: OTHER });
    expect(state.json()).toMatchObject({ mode: "hosted", connections: [], access: { eligible: false } });
    const result = await call("/api/model", message, { user: OTHER });
    expect(result.response.status).toBe(402);
    expect((await counters()).modelCalls).toBe(0);
  });
});
