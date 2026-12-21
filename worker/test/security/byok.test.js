import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ByokError, byokAvailable, handleByokRequest, listByokModels, readByokState, resolveByokConnection } from "../../src/byok.js";
import migration from "../../migrations/0014_byok_connections.sql?raw";
import { statements } from "../helpers/schema.mjs";
import { counters, resetCounters } from "../helpers/counters.js";

const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "22222222-2222-3333-4444-555555555555";
const KEY = "synthetic-openrouter-key-for-tests";
const MODEL = "synthetic/text-model";
const request = () => new Request("https://greenroom-api.ungetsu.net/api/byok", { method: "POST" });
const config = overrides => ({ ...env, BYOK_ENABLED: "1", BYOK_ENCRYPTION_KEY: btoa("a".repeat(32)), ...overrides });
const write = async (body, settings = config(), userId = USER) => {
  const current = await row(userId);
  const identity = body.action === "save" ? { id: current?.id } : { connectionId: current?.id };
  return handleByokRequest(request(), settings, userId, { ...identity, ...body });
};
const save = (settings = config(), userId = USER) => write({ action: "save", provider: "openrouter", model: MODEL, apiKey: KEY }, settings, userId);
const row = (userId = USER) => env.DB.prepare("SELECT * FROM byok_connection WHERE user_id=?").bind(userId).first();

async function plan({ userId = USER, sku = "month", status = "claimed", end = "2099-01-01T00:00:00Z", claimedAt = "2026-01-01T00:00:00Z" } = {}) {
  const result = await env.DB.prepare("INSERT INTO payment (channel,ext_id,sku,user_id,status,at,claimed_at,period_end) VALUES ('creem',?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), sku, userId, status, "2026-01-01T00:00:00Z", claimedAt, end).run();
  return result.meta.last_row_id;
}

async function license({ userId = USER, source = "manual", paymentId } = {}) {
  const payment = paymentId ? await env.DB.prepare("SELECT * FROM payment WHERE id=?").bind(paymentId).first() : null;
  const result = await env.DB.prepare("INSERT INTO byok_license (user_id,source_type,source_ref,granted_by,granted_at,payment_channel,payment_ext_id) VALUES (?,?,?,?,?,?,?)")
    .bind(userId, source, crypto.randomUUID(), "synthetic-admin", new Date().toISOString(), payment?.channel || null, payment?.ext_id || null).run();
  return result.meta.last_row_id;
}

function successfulUpstream(onRequest) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    await onRequest?.(url, init);
    return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "OK" } }] });
  });
}

async function enabled(settings = config()) {
  await plan();
  await save(settings);
  successfulUpstream();
  await write({ action: "test" }, settings);
  await write({ action: "mode", mode: "byok" }, settings);
  vi.restoreAllMocks();
}

afterEach(() => vi.restoreAllMocks());

describe("BYOK independent authorization", () => {
  it("requires the explicit feature switch and a 32-byte encryption key", () => {
    expect(byokAvailable(config())).toBe(true);
    for (const settings of [{ BYOK_ENABLED: "0" }, { BYOK_ENABLED: "true" }, { BYOK_ENCRYPTION_KEY: "" }, { BYOK_ENCRYPTION_KEY: "not-a-key" }]) {
      expect(byokAvailable(config(settings))).toBe(false);
    }
  });

  it("does not infer a license from unlimited tier, credits, top-ups or unfulfilled orders", async () => {
    await env.DB.prepare("INSERT INTO entitlement(user_id,tier) VALUES (?,'unlimited')").bind(USER).run();
    await env.DB.prepare("INSERT INTO credit_balance(user_id,balance) VALUES (?,99999)").bind(USER).run();
    await plan({ sku: "topup_5k" });
    await plan({ status: "paid", claimedAt: null });
    const state = await readByokState(config(), USER);
    expect(state).toEqual({ available: true, access: { eligible: false, source: null, expiresAt: null }, mode: "hosted", connectionId: null, connections: [] });
    await expect(save()).rejects.toMatchObject({ code: "byok-access-required", status: 403 });
  });

  it("recognizes every current paid plan, even when unlimited overwrote the aggregate tier", async () => {
    await env.DB.prepare("INSERT INTO entitlement(user_id,tier) VALUES (?,'unlimited')").bind(USER).run();
    const id = await plan();
    for (const sku of ["month", "month_student", "annual", "annual_student", "pass", "pass_student", "pass_upgrade", "pass_upgrade_student"]) {
      await env.DB.prepare("UPDATE payment SET sku=? WHERE id=?").bind(sku, id).run();
      expect((await readByokState(config(), USER)).access).toEqual({ eligible: true, source: "plan", expiresAt: "2099-01-01" });
    }
  });

  it("retains partial refunds, honors the inclusive expiry day, and blocks refund locks and full refunds", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const id = await plan({ end: today });
    for (const status of ["claimed", "partial_refund"]) {
      await env.DB.prepare("UPDATE payment SET status=? WHERE id=?").bind(status, id).run();
      expect((await readByokState(config(), USER)).access.eligible).toBe(true);
    }
    for (const status of ["refunding:fixture", "refunded", "paid", "partial_refunding:fixture"]) {
      await env.DB.prepare("UPDATE payment SET status=? WHERE id=?").bind(status, id).run();
      expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    }
    await env.DB.prepare("UPDATE payment SET status='claimed',period_end='2000-01-01' WHERE id=?").bind(id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
  });

  it("requires a fulfilled order bound to this account and rejects invalid or future periods", async () => {
    const id = await plan({ userId: OTHER });
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    await env.DB.prepare("UPDATE payment SET user_id=?,claimed_at=NULL WHERE id=?").bind(USER, id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    await env.DB.prepare("UPDATE payment SET claimed_at='2026-01-01',period_end='invalid-date' WHERE id=?").bind(id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    await env.DB.prepare("UPDATE payment SET period_end='2099-12-31',period_start='2099-01-01' WHERE id=?").bind(id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
  });

  it("locks only refunding sources and accepts other valid licenses", async () => {
    const id = await plan();
    await env.DB.prepare("INSERT INTO refund_request(id,payment_id,user_id,requested_at,issued_credits,consumed_credits,status) VALUES ('refund-fixture',?,?,?,1800,0,'needs_review')")
      .bind(id, USER, new Date().toISOString()).run();
    for (const status of ["needs_review", "submitting", "submitted", "approved"]) {
      await env.DB.prepare("UPDATE refund_request SET status=? WHERE payment_id=?").bind(status, id).run();
      expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    }
    for (const status of ["rejected", "canceled"]) {
      await env.DB.prepare("UPDATE refund_request SET status=? WHERE payment_id=?").bind(status, id).run();
      expect((await readByokState(config(), USER)).access.eligible).toBe(true);
    }
    await env.DB.prepare("UPDATE refund_request SET status='submitted' WHERE payment_id=?").bind(id).run();
    await license();
    expect((await readByokState(config(), USER)).access.source).toBe("lifetime");
  });

  it("blocks a full provider refund or dispute before a failed revoke can finish", async () => {
    const id = await plan();
    await env.DB.prepare("UPDATE payment SET amount=24,currency='USD' WHERE id=?").bind(id).run();
    const payment = await env.DB.prepare("SELECT * FROM payment WHERE id=?").bind(id).first();
    await env.DB.prepare("INSERT INTO payment_adjustment(channel,event_id,payment_ext_id,amount_minor,kind,at) VALUES ('creem','adjustment-part',?,1200,'refund.created',?)")
      .bind(payment.ext_id, new Date().toISOString()).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(true);
    await env.DB.prepare("INSERT INTO payment_adjustment(channel,event_id,payment_ext_id,amount_minor,kind,at) VALUES ('creem','adjustment-rest',?,1200,'dispute.created',?)")
      .bind(payment.ext_id, new Date().toISOString()).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    await license({ source: "purchase", paymentId: id });
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
  });

  it("keeps an explicit permanent license after plan expiry and recomputes other sources after revocation", async () => {
    await plan({ end: "2000-01-01" });
    const id = await license();
    expect((await readByokState(config(), USER)).access).toEqual({ eligible: true, source: "lifetime", expiresAt: null });
    await env.DB.prepare("UPDATE byok_license SET revoked_at=? WHERE id=?").bind(new Date().toISOString(), id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    await plan();
    expect((await readByokState(config(), USER)).access.source).toBe("plan");
  });

  it("binds a purchased license to its fulfilled owner and revokes it in the refund transaction", async () => {
    const id = await plan({ sku: "topup_1k" });
    const licenseId = await license({ source: "purchase", paymentId: id });
    expect((await readByokState(config(), USER)).access.source).toBe("lifetime");
    await env.DB.prepare("UPDATE payment SET status='partial_refund' WHERE id=?").bind(id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(true);
    await env.DB.prepare("UPDATE payment SET status='refunding:fixture' WHERE id=?").bind(id).run();
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
    await env.DB.prepare("UPDATE payment SET status='refunded' WHERE id=?").bind(id).run();
    expect(await env.DB.prepare("SELECT revoked_at,revocation_reason FROM byok_license WHERE id=?").bind(licenseId).first()).toMatchObject({ revoked_at: expect.any(String), revocation_reason: "payment-refunded" });
    expect((await readByokState(config(), USER)).access.eligible).toBe(false);
  });
});

describe("BYOK credential and mode boundary", () => {
  it("tests the connection through native workerd fetch before reporting verification", async () => {
    await plan();
    await save();
    await resetCounters();
    expect((await write({ action: "test" })).test).toEqual({ ok: true, capabilities: ["text"] });
    expect((await counters()).modelCalls).toBe(1);
  });

  it("encrypts at rest, only returns metadata, and uses the fixed upstream with the user's key", async () => {
    await plan();
    const saved = await save();
    const stored = await row();
    expect(stored.encrypted_key).not.toContain(KEY);
    expect(JSON.parse(stored.encrypted_key)).toMatchObject({ v: 1, iv: expect.any(String), ciphertext: expect.any(String) });
    expect(JSON.stringify(saved)).not.toContain(KEY);
    expect(saved.mode).toBe("hosted");
    expect(await resolveByokConnection(config(), USER)).toBeNull();
    await expect(write({ action: "mode", mode: "byok" })).rejects.toMatchObject({ code: "byok-not-verified" });
    const upstream = successfulUpstream((url, init) => {
      expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(init.redirect).toBe("manual");
      expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(init.body)).toMatchObject({ model: MODEL, stream: false, max_tokens: 1024 });
    });
    expect((await write({ action: "test" })).test).toEqual({ ok: true, capabilities: ["text"] });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect((await write({ action: "mode", mode: "byok" })).mode).toBe("byok");
    expect(await resolveByokConnection(config(), USER)).toMatchObject({ provider: "openrouter", key: KEY, model: MODEL, baseUrl: "https://openrouter.ai/api/v1", protocol: "chat_completions", revision: stored.revision });
  });

  it("fails closed when feature, entitlement, verification or encryption changes after enabling", async () => {
    await enabled();
    await expect(resolveByokConnection(config({ BYOK_ENABLED: "0" }), USER)).rejects.toMatchObject({ code: "byok-unavailable" });
    await expect(resolveByokConnection(config({ BYOK_ENCRYPTION_KEY: btoa("b".repeat(32)) }), USER)).rejects.toMatchObject({ code: "byok-key-unavailable" });
    await env.DB.prepare("UPDATE payment SET status='refunded' WHERE user_id=?").bind(USER).run();
    await expect(resolveByokConnection(config(), USER)).rejects.toMatchObject({ code: "byok-access-required" });
    expect((await readByokState(config(), USER)).mode).toBe("byok");
  });

  it("binds ciphertext to the user and prevents cross-account key reuse", async () => {
    await enabled();
    await plan({ userId: OTHER });
    await save(config(), OTHER);
    await env.DB.prepare("UPDATE byok_connection SET encrypted_key=?,verified_at=? WHERE user_id=?")
      .bind((await row()).encrypted_key, new Date().toISOString(), OTHER).run();
    await env.DB.prepare("INSERT INTO byok_preference(user_id,mode,connection_id,updated) VALUES (?,'byok',?,?)").bind(OTHER, (await row(OTHER)).id, new Date().toISOString()).run();
    await expect(resolveByokConnection(config(), OTHER)).rejects.toMatchObject({ code: "byok-key-unavailable" });
    expect(await resolveByokConnection(config(), USER)).toMatchObject({ key: KEY });
  });

  it("allows escape to hosted and deletion after access expires or the switch closes", async () => {
    await enabled();
    await env.DB.prepare("UPDATE payment SET status='refunded' WHERE user_id=?").bind(USER).run();
    const closed = config({ BYOK_ENABLED: "0", BYOK_ENCRYPTION_KEY: "" });
    expect((await write({ action: "mode", mode: "hosted" }, closed)).mode).toBe("hosted");
    expect(await resolveByokConnection(closed, USER)).toBeNull();
    expect((await write({ action: "disconnect" }, closed)).connections).toEqual([]);
    expect(await row()).toBeNull();
  });

  it("retains a saved key, changes revision only for changed connections, and requires a new test", async () => {
    await enabled();
    const original = await row();
    const same = await write({ action: "save", provider: "openrouter", model: MODEL });
    expect(same.connections[0].verifiedAt).toBeTruthy();
    expect((await row()).revision).toBe(original.revision);
    const changed = await write({ action: "save", provider: "openrouter", model: "synthetic/other-model" });
    expect(changed.mode).toBe("byok");
    expect(changed.connections[0].verifiedAt).toBeNull();
    expect((await row()).revision).not.toBe(original.revision);
    expect((await row()).encrypted_key).toBe(original.encrypted_key);
    await expect(resolveByokConnection(config(), USER)).rejects.toMatchObject({ code: "byok-not-verified" });
  });

  it("does not verify a newer connection with a previous test response", async () => {
    await plan();
    await save();
    successfulUpstream(() => write({ action: "save", provider: "openrouter", model: "synthetic/replaced-model" }));
    await expect(write({ action: "test" })).rejects.toMatchObject({ code: "byok-connection-changed" });
    expect((await row()).verified_at).toBeNull();
  });

  it("sanitizes rejected upstream output and never marks failed or empty tests verified", async () => {
    await plan();
    await save();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(`upstream leaked ${KEY}`, { status: 401 }));
    const rejected = await write({ action: "test" });
    expect(rejected.test.ok).toBe(false);
    expect(JSON.stringify(rejected)).not.toContain(KEY);
    expect((await row()).verified_at).toBeNull();
    await expect(write({ action: "test" })).rejects.toMatchObject({ code: "byok-test-rate-limited" });
    await env.DB.prepare("UPDATE byok_connection SET test_started_at=NULL WHERE user_id=?").bind(USER).run();
    vi.mocked(globalThis.fetch).mockResolvedValue(Response.json({ choices: [{ message: { content: "" } }] }));
    expect((await write({ action: "test" })).test.ok).toBe(false);
    expect((await row()).verified_at).toBeNull();
  });

  it("rejects endpoint and model injection and does not allow an empty replacement key", async () => {
    await plan();
    await expect(write({ action: "save", provider: "custom", baseUrl: "http://localhost/v1", model: MODEL, apiKey: KEY })).rejects.toMatchObject({ code: "byok-endpoint-invalid" });
    await expect(write({ action: "save", provider: "openrouter", model: "https://attacker.test/model", apiKey: KEY })).rejects.toMatchObject({ code: "byok-model-invalid" });
    await save();
    await expect(write({ action: "save", provider: "openrouter", model: MODEL, apiKey: "" })).rejects.toMatchObject({ code: "byok-key-invalid" });
    expect((await row()).model).toBe(MODEL);
  });

  it("rejects incomplete text, missing terminal signals and non-assistant replies", async () => {
    await plan();
    await save();
    const fetch = vi.spyOn(globalThis, "fetch");
    for (const choice of [
      { finish_reason: "length", message: { role: "assistant", content: "OK" } },
      { message: { role: "assistant", content: "OK" } },
      { finish_reason: "stop", message: { role: "user", content: "OK" } },
    ]) {
      await env.DB.prepare("UPDATE byok_connection SET test_started_at=NULL WHERE user_id=?").bind(USER).run();
      fetch.mockResolvedValue(Response.json({ choices: [choice] }));
      expect((await write({ action: "test" })).test.ok).toBe(false);
      expect((await row()).verified_at).toBeNull();
    }
  });

  it("reports unavailable storage as a typed error without leaking database details", async () => {
    const broken = config({ DB: { prepare() { throw new Error(`database binding ${KEY}`); } } });
    const error = await resolveByokConnection(broken, USER).catch(value => value);
    expect(error).toBeInstanceOf(ByokError);
    expect(error).toMatchObject({ code: "byok-storage-unavailable", status: 503 });
    expect(error.message).not.toContain(KEY);
  });
});

describe("BYOK catalogue and migration", () => {
  it("fetches the authenticated provider catalogue and exposes declared capabilities without claiming they were tested", async () => {
    await plan();
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [
      { id: MODEL, name: "Synthetic Text", context_length: 32768, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, supported_parameters: [] },
      { id: "synthetic/vision", name: "Synthetic Vision", context_length: 65536, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, supported_parameters: ["tools"] },
      { id: "synthetic/image-only", architecture: { input_modalities: ["text"], output_modalities: ["image"] } },
    ] }));
    expect(await listByokModels(config(), USER, { provider: "openrouter", apiKey: KEY })).toEqual({ models: [
      { id: MODEL, name: "Synthetic Text", contextLength: 32768, supportsTools: false, supportsVision: false },
      { id: "synthetic/vision", name: "Synthetic Vision", contextLength: 65536, supportsTools: true, supportsVision: true },
    ] });
    expect(fetch.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/models");
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${KEY}`);
  });

  it("blocks catalogue requests before any external call when access is missing", async () => {
    const fetch = successfulUpstream();
    await expect(listByokModels(config(), USER, { provider: "openrouter", apiKey: KEY })).rejects.toMatchObject({ code: "byok-access-required" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("applies the migration repeatedly with the same tables and indexes as the full schema", async () => {
    const names = ["byok_connection", "byok_preference", "byok_license", "model_operation_route"];
    const schema = async () => (await env.DB.prepare("SELECT type,name,sql FROM sqlite_master WHERE tbl_name IN (?,?,?,?) ORDER BY type,name").bind(...names).all()).results;
    const initial = await schema();
    await env.DB.batch([env.DB.prepare("DROP TRIGGER byok_license_revoke_refunded_payment"), ...names.map(name => env.DB.prepare(`DROP TABLE ${name}`))]);
    for (let pass = 0; pass < 2; pass++) await env.DB.batch(statements(migration).map(sql => env.DB.prepare(sql)));
    expect(await schema()).toEqual(initial);
    const route = { user: USER, id: "operation-fixture" };
    await env.DB.prepare("INSERT INTO model_operation_route(user_id,operation_id,mode,connection_revision,created) VALUES (?,?,'byok','fixture-revision',?)")
      .bind(route.user, route.id, new Date().toISOString()).run();
    await expect(env.DB.prepare("INSERT INTO model_operation_route(user_id,operation_id,mode,created) VALUES (?,?,'platform',?)")
      .bind(route.user, route.id, new Date().toISOString()).run()).rejects.toThrow();
  });
});
