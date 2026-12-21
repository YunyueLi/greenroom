import { SKU } from "./commercialization/catalog.js";

import { modelProvider } from "../../shared/model-providers.ts";
import { fetchModel, boundedModelJson } from "./model-transport.js";
import { publicPageUrl, publicHostChecker } from "./page-reader.js";
const PLAN_SKUS = Object.entries(SKU).filter(([, spec]) => spec.entitlementDays > 0).map(([id]) => id);
const encoder = new TextEncoder();
// The provider adjustment is durable before revokePayment runs. A full refund
// or dispute must block this source even if the final revoke is being retried.
const USABLE_PAYMENT = "p.claimed_at IS NOT NULL AND p.status IN ('claimed','partial_refund') " +
  "AND NOT EXISTS (SELECT 1 FROM refund_request r WHERE r.payment_id=p.id " +
  "AND r.status IN ('needs_review','submitting','submitted','approved')) " +
  "AND NOT EXISTS (SELECT 1 FROM payment_adjustment a WHERE a.channel=p.channel AND a.payment_ext_id=p.ext_id " +
  "GROUP BY a.channel,a.payment_ext_id HAVING SUM(a.amount_minor)>=COALESCE(ROUND(p.amount*100),0))";

export class ByokError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "ByokError";
    this.code = code;
    this.status = status;
  }
}

const fail = (code, status, message) => { throw new ByokError(code, status, message); };
const encode = (bytes) => btoa(String.fromCharCode(...bytes));
const decode = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

function encryptionBytes(env) {
  const value = env.BYOK_ENCRYPTION_KEY;
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return null;
  const bytes = decode(value);
  return bytes.byteLength === 32 ? bytes : null;
}

export function byokAvailable(env) {
  return env.BYOK_ENABLED === "1" && !!encryptionBytes(env);
}

async function database(env, run) {
  try {
    if (!env.DB) fail("byok-storage-unavailable", 503, "模型连接暂时无法读取，请稍后重试。");
    return await run(env.DB);
  } catch (error) {
    if (error instanceof ByokError) throw error;
    // Database errors may contain bound values. Only fixed messages cross the API boundary.
    fail("byok-storage-unavailable", 503, "模型连接暂时无法读取，请稍后重试。");
  }
}

const connection = (env, userId, id) => database(env, db => db.prepare("SELECT * FROM byok_connection WHERE user_id=? AND id=?").bind(userId, id).first());
const preference = (env, userId) => database(env, db => db.prepare("SELECT * FROM byok_preference WHERE user_id=?").bind(userId).first());

export async function byokAccess(env, userId) {
  return database(env, async db => {
    const license = await db.prepare(
      "SELECT l.id FROM byok_license l WHERE l.user_id=? AND l.revoked_at IS NULL AND (" +
      "l.source_type='manual' OR EXISTS (SELECT 1 FROM payment p WHERE p.channel=l.payment_channel " +
      "AND p.ext_id=l.payment_ext_id AND p.user_id=l.user_id AND " + USABLE_PAYMENT + ")) LIMIT 1",
    ).bind(userId).first();
    if (license) return { eligible: true, source: "lifetime", expiresAt: null };
    const today = new Date().toISOString().slice(0, 10);
    const plan = await db.prepare(
      "SELECT p.period_end FROM payment p WHERE p.user_id=? AND " + USABLE_PAYMENT + " AND date(p.period_end)>=? " +
      "AND (p.period_start IS NULL OR date(p.period_start)<=?) " +
      `AND p.sku IN (${PLAN_SKUS.map(() => "?").join(",")}) ORDER BY p.period_end DESC,p.id DESC LIMIT 1`,
    ).bind(userId, today, today, ...PLAN_SKUS).first();
    return plan
      ? { eligible: true, source: "plan", expiresAt: String(plan.period_end).slice(0, 10) }
      : { eligible: false, source: null, expiresAt: null };
  });
}

async function requireAccess(env, userId) {
  if (!byokAvailable(env)) fail("byok-unavailable", 503, "自带模型服务暂未开放。");
  const current = await byokAccess(env, userId);
  if (!current.eligible) fail("byok-access-required", 403, "需要有效付费方案或独立永久授权才能使用自带模型服务。");
  return current;
}

function publicConnection(row) {
  return { id: row.id, name: row.name, provider: row.provider, model: row.model, baseUrl: row.base_url,
    protocol: row.protocol, hasKey: !!row.encrypted_key, verifiedAt: row.verified_at || null };
}
export async function readByokState(env, userId) {
  const [rows, pref, currentAccess] = await Promise.all([
    database(env, db => db.prepare("SELECT * FROM byok_connection WHERE user_id=? ORDER BY created,id").bind(userId).all()),
    preference(env, userId), byokAccess(env, userId),
  ]);
  return { available: byokAvailable(env), access: currentAccess, mode: pref?.mode === "byok" ? "byok" : "hosted",
    connectionId: pref?.connection_id || null, connections: rows.results.map(publicConnection) };
}

async function encryptionKey(env) {
  const bytes = encryptionBytes(env);
  if (!bytes) fail("byok-key-unavailable", 503, "已保存的模型密钥暂时无法使用。");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(env, userId, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(`greenroom:byok:v1:${userId}`) }, await encryptionKey(env), encoder.encode(key));
  return JSON.stringify({ v: 1, iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted)) });
}

async function decrypt(env, userId, row) {
  try {
    const envelope = JSON.parse(row.encrypted_key);
    if (envelope.v !== 1 || typeof envelope.iv !== "string" || typeof envelope.ciphertext !== "string") throw new Error("invalid envelope");
    const iv = decode(envelope.iv);
    if (iv.length !== 12) throw new Error("invalid iv");
    const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(`greenroom:byok:v1:${userId}`) }, await encryptionKey(env), decode(envelope.ciphertext));
    const key = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!validKey(key)) throw new Error("invalid key");
    return key;
  } catch {
    fail("byok-key-unavailable", 503, "已保存的模型密钥无法使用，请重新保存并测试。");
  }
}

const validKey = value => typeof value === "string" && value.length >= 8 && value.length <= 4096 && /^[\x21-\x7e]+$/.test(value);
const validModel = value => typeof value === "string" && value.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(value) && !value.includes("://");
const validId = value => typeof value === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(value);
async function getConnection(env, userId, id) {
  if (!validId(id)) fail("byok-connection-missing", 409, "请选择已保存的模型连接。");
  const row = await connection(env, userId, id);
  if (!row) fail("byok-connection-missing", 409, "模型连接不存在。");
  return row;
}
async function endpoint(body) {
  const preset = modelProvider(body.provider);
  if (!preset) fail("byok-provider-invalid", 400, "请选择有效的服务商。");
  const baseUrl = (typeof body.baseUrl === "string" ? body.baseUrl.trim() : preset.baseUrl).replace(/\/+$/, "");
  const protocol = body.protocol || preset.protocol;
  if (!["chat_completions", "responses", "messages"].includes(protocol)) fail("byok-protocol-invalid", 400, "请选择有效的接口格式。");
  const safe = publicPageUrl(baseUrl);
  if (!safe || !baseUrl.startsWith("https://") || baseUrl.length > 500) fail("byok-endpoint-invalid", 400, "请填写公网 HTTPS 接口地址。");
  const url = new URL(baseUrl);
  if (url.search || url.hash) fail("byok-endpoint-invalid", 400, "接口地址不能包含查询参数。");
  // Known endpoints need no user-controlled DNS check. Custom hosts are checked
  // again at each business operation; redirects never carry credentials onward.
  if (baseUrl !== preset.baseUrl && !await publicHostChecker()(baseUrl)) fail("byok-endpoint-invalid", 400, "接口地址无法解析为公网服务。");
  return { provider: preset.id, baseUrl, protocol };
}
async function draftKey(env, userId, body, target, previous) {
  if (Object.hasOwn(body, "apiKey")) {
    if (!validKey(body.apiKey)) fail("byok-key-invalid", 400, "请填写有效的 API key。");
    return body.apiKey;
  }
  if (!previous || previous.provider !== target.provider || previous.base_url !== target.baseUrl || previous.protocol !== target.protocol) {
    fail("byok-key-required", 400, "请为当前接口填写 API key。");
  }
  return decrypt(env, userId, previous);
}
export async function resolveByokConnection(env, userId) {
  const pref = await preference(env, userId);
  if (!pref || pref.mode !== "byok") return null;
  await requireAccess(env, userId);
  const row = await getConnection(env, userId, pref.connection_id);
  if (!row.verified_at) fail("byok-not-verified", 409, "请先测试已保存的模型连接。");
  const target = await endpoint({ provider: row.provider, baseUrl: row.base_url, protocol: row.protocol });
  return { ...target, model: row.model, key: await decrypt(env, userId, row), revision: row.revision };
}
function upstreamFailure(status) {
  return status === 401 || status === 403 ? "byok-key-rejected" : status === 402 ? "byok-provider-balance" : "byok-upstream-unavailable";
}
async function readUpstream(response, limit) {
  if (!response.ok) { await response.body?.cancel(); fail(upstreamFailure(response.status), 502, "模型服务未接受本次请求。"); }
  try { return await boundedModelJson(response, limit); }
  catch { fail("byok-upstream-unavailable", 502, "模型服务返回了无效响应。"); }
}
export async function listByokModels(env, userId, body) {
  await requireAccess(env, userId);
  const target = await endpoint(body || {});
  const previous = body.id ? await getConnection(env, userId, body.id) : null;
  const key = await draftKey(env, userId, body, target, previous);
  const headers = target.protocol === "messages" ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : { Authorization: `Bearer ${key}` };
  let response;
  try { response = await fetch(target.baseUrl + "/models", { headers, redirect: "manual", signal: AbortSignal.timeout(15000) }); }
  catch { fail("byok-upstream-unavailable", 502, "无法读取模型列表，可手动填写模型 ID。"); }
  const reply = await readUpstream(response, 4 * 1024 * 1024);
  if (!Array.isArray(reply?.data)) fail("byok-upstream-unavailable", 502, "服务商未返回兼容的模型列表，可手动填写模型 ID。");
  const modalities = (model, direction) => model.architecture?.[direction] ?? model[direction];
  const models = reply.data.filter(model => validModel(model?.id) &&
    (!Array.isArray(modalities(model, "output_modalities")) || modalities(model, "output_modalities").includes("text")))
    .map(model => {
      const context = model.context_length || model.context_window || model.max_context_length;
      const input = modalities(model, "input_modalities");
      return { id: model.id, name: String(model.name || model.display_name || model.id).slice(0, 200),
        contextLength: Number.isSafeInteger(context) && context > 0 ? context : null,
        supportsTools: Array.isArray(model.supported_parameters) ? model.supported_parameters.includes("tools") : model.capabilities?.function_calling ?? null,
        supportsVision: Array.isArray(input) ? input.includes("image") : model.capabilities?.vision ?? null };
    });
  return { models };
}
async function saveConnection(env, userId, body) {
  await requireAccess(env, userId);
  if (!validModel(body.model)) fail("byok-model-invalid", 400, "请填写有效的模型 ID。");
  const target = await endpoint(body);
  const previous = body.id ? await getConnection(env, userId, body.id) : null;
  const key = await draftKey(env, userId, body, target, previous);
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : body.model;
  if (name.length > 120 || /[\x00-\x1f]/.test(name)) fail("byok-bad-request", 400, "连接名称无效。");
  const changed = !previous || Object.hasOwn(body, "apiKey") || previous.provider !== target.provider || previous.base_url !== target.baseUrl || previous.protocol !== target.protocol || previous.model !== body.model;
  const id = previous?.id || crypto.randomUUID();
  const encrypted = !previous || Object.hasOwn(body, "apiKey") ? await encrypt(env, userId, key) : previous.encrypted_key;
  const revision = changed ? crypto.randomUUID() : previous.revision;
  const now = new Date().toISOString();
  const saved = await database(env, db => previous
    ? db.prepare("UPDATE byok_connection SET name=?,provider=?,base_url=?,protocol=?,model=?,encrypted_key=?,revision=?,verified_at=?,updated=? WHERE user_id=? AND id=? AND revision=?")
      .bind(name, target.provider, target.baseUrl, target.protocol, body.model, encrypted, revision, changed ? null : previous.verified_at, now, userId, id, previous.revision).run()
    : db.prepare("INSERT INTO byok_connection (id,user_id,name,provider,base_url,protocol,model,encrypted_key,revision,created,updated) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM byok_connection WHERE user_id=?)<20")
      .bind(id, userId, name, target.provider, target.baseUrl, target.protocol, body.model, encrypted, revision, now, now, userId).run());
  if (saved.meta.changes !== 1) fail(previous ? "byok-connection-changed" : "byok-connection-limit", 409, "连接已变更或达到数量上限，请刷新后重试。");
  return { ...await readByokState(env, userId), savedConnectionId: id };
}
async function testConnection(env, userId, id) {
  await requireAccess(env, userId);
  const row = await getConnection(env, userId, id);
  const target = await endpoint({ provider: row.provider, baseUrl: row.base_url, protocol: row.protocol });
  const key = await decrypt(env, userId, row);
  const now = new Date().toISOString();
  const started = await database(env, db => db.prepare("UPDATE byok_connection SET verified_at=NULL,test_started_at=?,updated=? WHERE user_id=? AND id=? AND revision=? AND (test_started_at IS NULL OR test_started_at<=?)")
    .bind(now, now, userId, id, row.revision, new Date(Date.now() - 10000).toISOString()).run());
  if (started.meta.changes !== 1) fail("byok-test-rate-limited", 429, "请稍等片刻再测试连接。");
  let reply;
  try {
    const response = await fetchModel({ base: target.baseUrl, key, protocol: target.protocol }, { model: row.model,
      messages: [{ role: "user", content: "Reply with OK." }], max_tokens: 1024, stream: false }, { signal: AbortSignal.timeout(30000) });
    reply = await readUpstream(response, 128 * 1024);
  } catch (error) {
    return { ...await readByokState(env, userId), test: { ok: false, capabilities: [], code: error instanceof ByokError ? error.code : "byok-upstream-unavailable" } };
  }
  const choice = reply?.choices?.[0];
  if (reply?.error || choice?.finish_reason !== "stop" || choice?.message?.role !== "assistant" || typeof choice.message.content !== "string" || !choice.message.content.trim()) {
    return { ...await readByokState(env, userId), test: { ok: false, capabilities: [], code: "byok-invalid-response" } };
  }
  const verified = await database(env, db => db.prepare("UPDATE byok_connection SET verified_at=?,updated=? WHERE user_id=? AND id=? AND revision=? AND test_started_at=?")
    .bind(now, now, userId, id, row.revision, now).run());
  if (verified.meta.changes !== 1) fail("byok-connection-changed", 409, "连接已更改，请重新测试当前连接。");
  return { ...await readByokState(env, userId), test: { ok: true, capabilities: ["text"] } };
}
export async function handleByokRequest(request, env, userId, body) {
  if (request.method === "GET") return readByokState(env, userId);
  if (request.method !== "POST" || !body || typeof body !== "object" || Array.isArray(body)) fail("byok-bad-request", 400, "模型连接请求无效。");
  if (body.action === "disconnect") {
    const row = await getConnection(env, userId, body.connectionId);
    // Preserve the BYOK preference when deleting the active connection. A missing
    // connection must stop work, never silently turn on platform billing.
    await database(env, db => db.prepare("DELETE FROM byok_connection WHERE user_id=? AND id=?").bind(userId, row.id).run());
    return readByokState(env, userId);
  }
  if (body.action === "mode") {
    if (!["hosted", "byok"].includes(body.mode)) fail("byok-bad-request", 400, "请选择有效的模型服务。");
    let row;
    if (body.mode === "byok") {
      await requireAccess(env, userId); row = await getConnection(env, userId, body.connectionId);
      if (!row.verified_at) fail("byok-not-verified", 409, "请先测试已保存的模型连接。");
      await decrypt(env, userId, row);
    }
    const changed = await database(env, db => db.prepare("INSERT INTO byok_preference (user_id,mode,connection_id,updated) SELECT ?,?,?,? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM byok_connection WHERE user_id=? AND id=? AND revision=? AND verified_at IS NOT NULL) ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode,connection_id=excluded.connection_id,updated=excluded.updated")
      .bind(userId, row ? "byok" : "platform", row?.id || null, new Date().toISOString(), row?.id || null, userId, row?.id || null, row?.revision || null).run());
    if (changed.meta.changes !== 1) fail("byok-connection-changed", 409, "连接已更改，请重新测试。");
    return readByokState(env, userId);
  }
  if (body.action === "save") return saveConnection(env, userId, body);
  if (body.action === "test") return testConnection(env, userId, body.connectionId);
  if (body.action === "models") return listByokModels(env, userId, body);
  fail("byok-bad-request", 400, "模型连接请求无效。");
}
