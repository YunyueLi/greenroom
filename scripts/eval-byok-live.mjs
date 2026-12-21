#!/usr/bin/env node
// Opt-in integration with a real provider. Accounts and D1 stay disposable;
// production authentication, connection encryption, routing and metering run unchanged.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { homedir } from "node:os";
import { randomBytes, webcrypto } from "node:crypto";
import { createServer } from "node:http";
import { statements } from "../worker/test/helpers/schema.mjs";
import { PRIVATE_JWK, JWKS } from "../worker/test/helpers/jwt.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const provider = option("--provider", "deepseek");
const allowed = {
  deepseek: { base: "https://api.deepseek.com/v1", credential: "GR_MODEL_KEY or existing private Greenroom key file" },
  openrouter: { base: "https://openrouter.ai/api/v1", credential: "OPENROUTER_API_KEY" },
};
assert(allowed[provider], "Only established Greenroom provider destinations are allowed");
if (!args.includes("--live")) {
  console.log(JSON.stringify({ live: false, provider, credentialSource: allowed[provider].credential,
    checks: ["provider model discovery", "authenticated connection save/test/select", "text and streaming", "tool call and result", "zero platform Credits", "no platform fallback"],
    productionData: false, maximumPaidRequests: 8 }));
  process.exit(0);
}
const key = provider === "openrouter" ? process.env.OPENROUTER_API_KEY?.trim()
  : process.env.GR_MODEL_KEY?.trim() || readFileSync(join(homedir(), ".config/greenroom/model-key"), "utf8").trim();
assert(key, "Provider credential is required; no requests sent");
const expectedOrigin = new URL(allowed[provider].base).origin;
const workerRequire = createRequire(join(ROOT, "worker/package.json"));
const appRequire = createRequire(join(ROOT, "app-v2/package.json"));
const { Miniflare, Log, LogLevel, convertV4MiniflareOptions } = workerRequire("miniflare");
const { build } = appRequire("esbuild");
const source = await build({ entryPoints: [join(ROOT, "worker/src/index.js")], bundle: true, write: false,
  format: "esm", platform: "neutral", external: ["cloudflare:workers", "cloudflare:sockets"], loader: { ".json": "json" } });
const USER = "11111111-2222-3333-4444-555555555555";
const b64 = value => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const signingInput = `${b64({ alg: "ES256", typ: "JWT", kid: PRIVATE_JWK.kid })}.${b64({
  sub: USER, email: "synthetic-byok@example.com", iss: "https://auth.test/auth/v1", aud: "authenticated",
  exp: now + 3600, iat: now, role: "authenticated", aal: "aal1", is_anonymous: false, session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
})}`;
const signingKey = await webcrypto.subtle.importKey("jwk", PRIVATE_JWK, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
const token = signingInput + "." + Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, Buffer.from(signingInput))).toString("base64url");
let paidRequests = 0;
const outbound = [];
const TEST_AUTH_SERVICE_SCRIPT = `
import { WorkerEntrypoint } from "cloudflare:workers";
export class TestAuthService extends WorkerEntrypoint {
  async identity(tok) {
    if (tok !== this.env.EXPECTED_TOKEN) return null;
    return {
      userId: "${USER}",
      email: "synthetic-byok@example.com",
      aal: "aal1",
      sessionId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      expiresAt: new Date((${now} + 3600) * 1000).toISOString(),
    };
  }
  async userEmail(userId) {
    return userId === "${USER}" ? "synthetic-byok@example.com" : null;
  }
}
export default { fetch() { return new Response("not found", { status: 404 }); } };
`;
const mf = new Miniflare({
  log: new Log(LogLevel.ERROR),
  d1Persist: false,
  workers: [
    {
      name: "test-auth-service",
      modules: true,
      compatibilityDate: "2026-08-22",
      script: TEST_AUTH_SERVICE_SCRIPT,
      bindings: { EXPECTED_TOKEN: token },
    },
    {
      name: "greenroom-api",
      modules: true,
      script: source.outputFiles[0].text,
      compatibilityDate: "2026-08-22",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: { DB: "byok-live-isolated-meter", SHARE: "byok-live-isolated-share" },
      serviceBindings: {
        AUTH_SERVICE: { name: "test-auth-service", entrypoint: "TestAuthService" },
      },
      bindings: {
        APP_MODE: "staging", AUTH_PROVIDER: "cloudflare", AUTH_BASE_URL: "https://auth.test",
        APP_ORIGINS: "https://greenroom.ungetsu.net", API_VERSION: "1", ADMIN_EMAILS: "admin@example.com", INVITE_REQUIRED: "0",
        BYOK_ENABLED: "1", BYOK_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        MODEL_API_BASE: "https://platform-must-not-be-called.invalid/v1", MODEL_NAME: "platform-must-not-be-called",
        MODEL_API_KEY: "", TRIAL_CREDITS: "0", FREE_GRANT_NEW: "0", FREE_GRANT_MONTH: "0",
      },
      outboundService: async request => {
        const url = new URL(request.url);
        assert.equal(url.origin, expectedOrigin, "Unexpected upstream blocked");
        assert(request.headers.get("authorization") === `Bearer ${key}`, "Only the stored BYOK credential may reach its provider");
        assert(["/v1/models", "/api/v1/models", "/v1/chat/completions", "/api/v1/chat/completions"].includes(url.pathname), "Unexpected endpoint blocked");
        const payload = request.method === "POST" ? await request.text() : undefined;
        if (payload) {
          assert(++paidRequests <= 8, "Real-provider request budget exhausted");
          const body = JSON.parse(payload);
          assert(body.max_tokens <= 1024, "Evaluation output exceeds the token budget");
        }
        const started = performance.now();
        const response = await fetch(request.url, { method: request.method, headers: request.headers,
          ...(payload ? { body: payload } : {}), redirect: "manual", signal: AbortSignal.timeout(45000) });
        outbound.push({ method: request.method, path: url.pathname, status: response.status,
          contentType: response.headers.get("content-type"), decodedFrom: response.headers.get("content-encoding"), elapsedMs: Math.round(performance.now() - started) });
        // Node fetch decodes compression but retains the wire headers. Passing those
        // headers to workerd makes it attempt to decompress the stream a second time.
        const headers = new Headers(response.headers);
        headers.delete("content-encoding"); headers.delete("content-length");
        return new Response(response.body, { status: response.status, headers });
      },
    },
  ],
});
const report = { provider, live: true, syntheticAccount: true, productionData: false, startedAt: new Date().toISOString(), checks: [], outbound };
const output = resolve(option("--out", join(ROOT, "reports/byok-live")));
const record = (id, details) => { report.checks.push({ id, ...details }); console.log(JSON.stringify(report.checks.at(-1))); };
function saveReport() {
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, "results.json"), JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
}
let db;
async function call(path, body, authenticated = true) {
  const response = await mf.dispatchFetch("https://greenroom-api.ungetsu.net" + path, {
    method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", Origin: "https://greenroom.ungetsu.net",
      "X-Greenroom-Operation-Id": crypto.randomUUID(), ...(authenticated ? { Authorization: "Bearer " + token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, text, json() { return JSON.parse(text); } };
}
function checkResponse(result, expected = 200) {
  assert.equal(result.status, expected, `Business route returned HTTP ${result.status}`);
  assert(!result.text.includes(key), "A response exposed the credential");
}
const prompt = { messages: [{ role: "user", content: "This is an isolated synthetic connectivity check. Reply exactly OK." }], max_tokens: 512, stream: false };
async function serveEvaluation() {
  const session = randomBytes(32).toString("hex");
  const origins = new Set(["http://127.0.0.1:5347", "http://localhost:5347"]);
  const server = createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (!origins.has(origin)) { response.writeHead(403); response.end(); return; }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
    response.setHeader("Vary", "Origin"); response.setHeader("Cache-Control", "no-store");
    if (request.method === "OPTIONS") {
      response.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type" }); response.end(); return;
    }
    response.setHeader("Content-Type", "application/json");
    if (request.method === "GET" && request.url === "/bootstrap") {
      response.setHeader("Set-Cookie", `gr_byok_evaluation=${session}; HttpOnly; SameSite=Strict; Path=/`);
      response.end(JSON.stringify({ provider, model: report.model, syntheticAccount: true })); return;
    }
    const cookie = String(request.headers.cookie || "").split(";").map(part => part.trim());
    if (!cookie.includes(`gr_byok_evaluation=${session}`)) { response.writeHead(401); response.end('{"error":"evaluation-session-required"}'); return; }
    try {
      if (request.method === "GET" && request.url === "/result") {
        const balance = await db.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
        response.end(JSON.stringify({ provider, model: report.model, platformCredits: balance.balance, realProviderRequests: paidRequests })); return;
      }
      const settings = request.url === "/api/byok" && ["GET", "POST"].includes(request.method);
      const ping = request.url === "/test" && request.method === "POST";
      if (!settings && !ping) { response.writeHead(404); response.end('{"error":"evaluation-route-missing"}'); return; }
      let body;
      if (request.method === "POST") {
        const chunks = []; let size = 0;
        for await (const chunk of request) { size += chunk.length; if (size > 10000) throw new Error("body-too-large"); chunks.push(chunk); }
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      }
      const result = await call(ping ? "/api/model" : "/api/byok", ping ? prompt : body);
      response.writeHead(result.status); response.end(result.text);
    } catch {
      // Requests may contain real keys. Never print the request, vendor body or
      // exception object from this local credential-bearing evaluation server.
      response.writeHead(503); response.end('{"error":"evaluation-request-failed"}');
    }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  console.log(JSON.stringify({ liveEvaluationUrl: `http://127.0.0.1:5347/src/dev/byok-preview.html?live=http://127.0.0.1:${server.address().port}`,
    syntheticAccount: true, realProvider: provider, remainingPaidRequests: 8 - paidRequests }));
  await new Promise(resolve => {
    const stop = () => server.close(resolve);
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
  });
}
try {
  db = await mf.getD1Database("DB");
  const share = await mf.getD1Database("SHARE");
  for (const [store, file] of [[db, "schema.sql"], [share, "share-schema.sql"]]) {
    await store.batch(statements(readFileSync(join(ROOT, "worker", file), "utf8")).map(sql => store.prepare(sql)));
  }
  await db.prepare("INSERT INTO credit_balance (user_id,balance,granted,updated) VALUES (?,0,'synthetic-no-trial',?)").bind(USER, new Date().toISOString()).run();
  await db.prepare("INSERT INTO byok_license (user_id,source_type,source_ref,granted_by,granted_at) VALUES (?,'manual','isolated-live-evaluation','synthetic-admin',?)").bind(USER, new Date().toISOString()).run();
  const denied = await call("/api/byok", undefined, false); checkResponse(denied, 401);
  record("authentication-required", { passed: true });
  const catalogue = await call("/api/byok", { action: "models", provider, apiKey: key }); checkResponse(catalogue);
  const models = catalogue.json().models;
  const model = option("--model", models.find(item => item.id === (provider === "deepseek" ? "deepseek-flash" : "deepseek/deepseek-v4.1-flash"))?.id);
  assert(model && models.some(item => item.id === model), "Choose a model returned by the real provider");
  report.model = model;
  record("real-model-catalogue", { passed: true, count: models.length, model });
  // The credential crosses only the actual connection-save route, then is loaded
  // from the encrypted disposable D1 record for all business calls below.
  const saved = await call("/api/byok", { action: "save", provider, model, apiKey: key, name: "隔离联调 · DeepSeek" }); checkResponse(saved);
  const connectionId = saved.json().savedConnectionId;
  const encrypted = await db.prepare("SELECT encrypted_key FROM byok_connection WHERE id=?").bind(connectionId).first();
  assert(encrypted && !encrypted.encrypted_key.includes(key), "D1 must contain only an encrypted key");
  record("encrypted-connection", { passed: true });
  const tested = await call("/api/byok", { action: "test", connectionId }); checkResponse(tested);
  assert.equal(tested.json().test.ok, true, "Provider connection test did not complete");
  record("real-connection-test", { passed: true, capabilities: tested.json().test.capabilities });
  const selected = await call("/api/byok", { action: "mode", mode: "byok", connectionId }); checkResponse(selected);
  const text = await call("/api/model", prompt); checkResponse(text);
  const reply = text.json();
  assert.equal(reply.choices?.[0]?.message?.content.trim(), "OK", "A completed model reply is required");
  record("business-text", { passed: true, text: "OK", usage: reply.usage });
  const streaming = await call("/api/model", { ...prompt, stream: true }); checkResponse(streaming);
  const frames = streaming.text.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim());
  if (!frames.includes("[DONE]")) {
    const operation = await db.prepare("SELECT state,error FROM ai_operation ORDER BY created DESC LIMIT 1").first();
    record("stream-observation", { passed: false, operation, characters: streaming.text.length, frames: frames.map(frame => {
      const value = JSON.parse(frame); return { finish: value.choices?.[0]?.finish_reason, delta: value.choices?.[0]?.delta,
        usage: !!value.usage, error: typeof value.error === "string" ? value.error : undefined };
    }) });
  }
  assert(frames.includes("[DONE]"), "Completion must commit before the terminal stream frame");
  const streamedText = frames.filter(frame => frame !== "[DONE]").map(frame => JSON.parse(frame).choices?.[0]?.delta?.content || "").join("");
  assert.equal(streamedText.trim(), "OK"); record("business-streaming", { passed: true, text: "OK" });
  const tool = { type: "function", function: { name: "read_synthetic_job", description: "Return synthetic job TEST-041.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } } };
  const messages = [{ role: "user", content: "Call read_synthetic_job with id TEST-041. Do not invent job content." }];
  const toolResult = await call("/api/model", { messages, tools: [tool], tool_choice: { type: "function", function: { name: tool.function.name } }, max_tokens: 1024, stream: false });
  checkResponse(toolResult);
  const assistant = toolResult.json().choices?.[0]?.message;
  const toolCall = assistant?.tool_calls?.[0];
  assert.equal(toolCall?.function?.name, tool.function.name);
  assert.equal(JSON.parse(toolCall.function.arguments).id, "TEST-041");
  record("business-tool-call", { passed: true });
  const followup = await call("/api/model", { messages: [...messages, assistant, { role: "tool", tool_call_id: toolCall.id, content: "Synthetic job found. Reply exactly OK." }], tools: [tool], max_tokens: 512, stream: false });
  checkResponse(followup);
  assert.equal(followup.json().choices?.[0]?.message?.content.trim(), "OK");
  record("business-tool-result", { passed: true, text: "OK" });
  const balance = await db.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(USER).first();
  const reservations = await db.prepare("SELECT COUNT(*) n FROM credit_reservation").first();
  const spend = await db.prepare("SELECT COUNT(*) n FROM spend_month").first();
  const cost = await db.prepare("SELECT COUNT(*) n FROM upstream_cost_daily").first();
  assert.equal(balance.balance, 0); assert.equal(reservations.n, 0); assert.equal(spend.n, 0); assert.equal(cost.n, 0);
  record("no-platform-credits-or-spend", { passed: true, balance: 0, paidProviderRequests: paidRequests });
  report.passed = true;
  report.completedAt = new Date().toISOString(); saveReport();
  if (args.includes("--serve")) await serveEvaluation();
} catch (error) {
  report.passed = false;
  // Persist only assertion summaries and codes; never vendor payloads, request
  // headers, credentials, access tokens or framework error objects.
  const summary = String(error?.message || "evaluation-failed").replaceAll(key, "[redacted]").slice(0, 180);
  record("evaluation-failed", { passed: false, code: error?.code || error?.name || "Error", summary });
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await mf.dispose();
  saveReport();
}
