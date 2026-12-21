// 在 workerd 里签一张测试用的 Supabase 风格 JWT。
//
// 私钥由 vitest 配置以 TEST_JWT_PRIVATE_JWK 绑定注入，公钥挂在假上游的 JWKS 上，
// 所以 worker 的 verifyJwt 会真的验一遍签名。
import { env } from "cloudflare:test";

const enc = new TextEncoder();

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlJson(obj) {
  return b64url(enc.encode(JSON.stringify(obj)));
}

/**
 * 签一张令牌。默认签成「当前 SUPABASE_URL 的合法用户」。
 *
 * 想测校验本身的漏洞时覆盖对应字段：iss 写别人、alg 写 none、kid 写不存在的、
 * exp 写过去的时间。
 */
export async function signToken(over = {}) {
  const priv = JSON.parse(env.TEST_JWT_PRIVATE_JWK);
  const authBase = String(env.AUTH_BASE_URL || "https://auth.test").replace(/\/+$/, "");
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", typ: "JWT", kid: priv.kid, ...(over.header || {}) };
  const payload = {
    sub: over.sub || "11111111-2222-3333-4444-555555555555",
    email: over.email === undefined ? "tester@example.com" : over.email,
    iss: over.iss === undefined ? authBase + "/auth/v1" : over.iss,
    aud: over.aud === undefined ? "authenticated" : over.aud,
    exp: over.exp === undefined ? now + 3600 : over.exp,
    iat: now,
    role: "authenticated",
    aal: "aal1",
    session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    phone: "",
    is_anonymous: false,
    ...(over.claims || {}),
  };
  for (const k of Object.keys(payload)) if (payload[k] === null) delete payload[k];

  const signingInput = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    { ...priv, alg: undefined },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(signingInput))
  );
  return `${signingInput}.${b64url(sig)}`;
}

/** 直接给出可用的请求头。 */
export async function bearer(over = {}) {
  return { Authorization: `Bearer ${await signToken(over)}` };
}
