// 测试用的签名密钥对。跑在 vitest 的宿主进程里（不是 workerd）。
//
// 为什么要真签名：worker 的 verifyJwt 会取 JWKS 并用 crypto.subtle.verify 验签，
// 伪造不出来。要测任何需要登录的路径（额度、支付、管理接口），就得有一把测试密钥。
//
// 公钥由 outbound.mjs 挂在 <SUPABASE_URL>/auth/v1/.well-known/jwks.json 上；
// 私钥以 TEST_JWT_PRIVATE_JWK 绑定传进 workerd，供 test/helpers/auth.js 签发。
// 这把密钥只在测试进程里生成，不落盘、不进仓库。
import { webcrypto } from "node:crypto";

export const TEST_KID = "greenroom-test-key";

const pair = await webcrypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"]
);

const pub = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
const priv = await webcrypto.subtle.exportKey("jwk", pair.privateKey);

export const PUBLIC_JWK = { ...pub, kid: TEST_KID, alg: "ES256", use: "sig" };
export const PRIVATE_JWK = { ...priv, kid: TEST_KID, alg: "ES256" };
export const JWKS = { keys: [PUBLIC_JWK] };
