// Worker 测试入口。三个 project 对应三类离线隔离测试：
//   integration  真 Workers 运行时 + 本地 D1，验行为
//   security     边界与权限，验「绕不过去」
//   concurrency  并发与故障注入，验不变量在竞态下仍成立
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { countersService, fakeUpstream } from "./test/helpers/outbound.mjs";
import { PRIVATE_JWK, JWKS } from "./test/helpers/jwt.mjs";

const TEST_AUTH_SERVICE_SCRIPT = `
import { WorkerEntrypoint } from "cloudflare:workers";

function b64urlBytes(s) {
  s = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export class TestAuthService extends WorkerEntrypoint {
  async identity(token) {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    let head, pl;
    try {
      head = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0])));
      pl = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
    } catch { return null; }
    if (!pl || typeof pl.sub !== "string" || !pl.sub) return null;
    if (!Number.isFinite(pl.exp) || Math.floor(Date.now() / 1000) >= pl.exp) return null;
    if (pl.iss !== "https://auth.test/auth/v1") return null;
    const audience = Array.isArray(pl.aud) ? pl.aud : [pl.aud];
    if (!audience.length || audience.some((v) => typeof v !== "string") || !audience.includes("authenticated")) return null;
    if (pl.role !== "authenticated") return null;
    if (typeof pl.session_id !== "string" || !pl.session_id) return null;
    if (pl.is_anonymous !== false) return null;
    const aal = pl.aal === undefined ? "aal1" : pl.aal;
    if (aal !== "aal1" && aal !== "aal2") return null;
    if (head.alg !== "ES256") return null;
    try {
      const keys = JSON.parse(this.env.JWKS).keys || [];
      const jwk = keys.find((k) => k.kid === head.kid) || keys[0];
      if (!jwk) return null;
      const ck = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const ok = await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        ck,
        b64urlBytes(parts[2]),
        new TextEncoder().encode(parts[0] + "." + parts[1]),
      );
      if (!ok) return null;
    } catch { return null; }
    if (pl.test_user_mismatch) return null;
    if (pl.test_verified_mfa && aal !== "aal2") return null;
    return {
      userId: pl.sub,
      email: typeof pl.email === "string" ? pl.email : "",
      aal,
      sessionId: pl.session_id,
      expiresAt: new Date(pl.exp * 1000).toISOString(),
    };
  }

  async userEmail(userId) {
    const id = String(userId || "").trim();
    return id ? id + "@example.test" : null;
  }

  async handleRequest() {
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
}

export default { fetch() { return new Response("not found", { status: 404 }); } };
`;

const cloudflare = () =>
  cloudflareTest({
    wrangler: { configPath: "./wrangler.jsonc" },
    miniflare: {
      outboundService: fakeUpstream,
      workers: [{
        name: "test-auth-service",
        modules: true,
        compatibilityDate: "2026-08-15",
        script: TEST_AUTH_SERVICE_SCRIPT,
        bindings: { JWKS: JSON.stringify(JWKS) },
      }],
      serviceBindings: {
        TEST_UPSTREAM: countersService,
        AUTH_SERVICE: { name: "test-auth-service", entrypoint: "TestAuthService" },
      },
      bindings: {
        APP_MODE: "staging",
        AUTH_PROVIDER: "cloudflare",
        AUTH_BASE_URL: "https://auth.test",
        APP_ORIGINS: "https://greenroom.ungetsu.net",
        API_VERSION: "1",
        ADMIN_EMAILS: "admin@example.com",
        MODEL_API_BASE: "https://model.test/v1",
        MODEL_NAME: "test-model",
        MODEL_API_KEY: "test-model-key",
        TEST_JWT_PRIVATE_JWK: JSON.stringify(PRIVATE_JWK),
      },
    },
  });

const project = (name) => ({
  extends: false,
  plugins: [cloudflare()],
  test: {
    name,
    include: [`test/${name}/**/*.test.js`],
    setupFiles: ["./test/helpers/setup.js"],
    fileParallelism: false,
  },
});

export default defineConfig({
  test: {
    projects: [project("integration"), project("security"), project("concurrency")],
  },
});
