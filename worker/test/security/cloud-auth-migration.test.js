import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { it, expect } from "vitest";
import worker from "../../src/index.js";
import { seedCredits } from "../helpers/setup.js";
import { verifyCloudIdentity } from "../../src/cloud-auth.js";

const userId = "11111111-2222-3333-4444-555555555555";
const identity = { userId, email: "migration@example.test", aal: "aal1", sessionId: "fixture-session", expiresAt: "2099-01-01T00:00:00Z" };

it("keeps the existing credit owner and revokes access when the new session ends", async () => {
  await seedCredits(userId, 12345);
  let active = true;
  const migrated = { ...env, AUTH_PROVIDER: "cloudflare", AUTH_BASE_URL: "https://greenroom-api.ungetsu.net", SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined,
    AUTH_SERVICE: { identity: async (token) => active && token === "signed-fixture" ? identity : null } };
  const request = async () => {
    const ctx = createExecutionContext();
    const response = await worker.fetch(new Request("https://greenroom-api.ungetsu.net/api/credits", { headers: { authorization: "Bearer signed-fixture" } }), migrated, ctx);
    await waitOnExecutionContext(ctx);
    return response;
  };
  const accepted = await request();
  expect(accepted.status).toBe(200);
  expect(await accepted.json()).toMatchObject({ balance: 12345 });
  active = false;
  expect((await request()).status).toBe(401);
  expect((await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(userId).first()).balance).toBe(12345);
});

it("rejects missing, expired and malformed identities from the binding", async () => {
  for (const value of [null, { ...identity, expiresAt: "2020-01-01T00:00:00Z" }, { ...identity, aal: "admin" }, { ...identity, userId: "arbitrary" }, { ...identity, sessionId: "" }]) {
    expect(await verifyCloudIdentity("fixture", { AUTH_SERVICE: { identity: async () => value } })).toBeNull();
  }
  expect(await verifyCloudIdentity("fixture", {})).toBeNull();
});

it("preserves private auth replies, cookies and security headers only for the allowed origin", async () => {
  let calls = 0;
  const migrated = { ...env, AUTH_PROVIDER: "cloudflare", AUTH_BASE_URL: "https://greenroom-api.ungetsu.net", APP_ORIGINS: "https://greenroom.ungetsu.net",
    AUTH_SERVICE: { handleRequest: async () => { calls++; return new Response("{}", { headers: { "Content-Type": "application/json", "Set-Cookie": "session=fixture; HttpOnly; Secure", "set-auth-token": "signed-fixture" } }); } } };
  const request = origin => worker.fetch(new Request("https://greenroom-api.ungetsu.net/api/auth/get-session", { headers: { Origin: origin } }),migrated,createExecutionContext());
  const accepted = await request("https://greenroom.ungetsu.net");
  expect(accepted.status).toBe(200);
  expect(accepted.headers.get("set-cookie")).toContain("HttpOnly");
  expect(accepted.headers.get("access-control-allow-credentials")).toBe("true");
  expect(accepted.headers.get("access-control-expose-headers")).toContain("set-auth-token");
  expect(accepted.headers.get("cache-control")).toBe("no-store");
  expect(accepted.headers.get("x-content-type-options")).toBe("nosniff");
  expect((await request("https://untrusted.example")).status).toBe(403);
  expect(calls).toBe(1);
});
