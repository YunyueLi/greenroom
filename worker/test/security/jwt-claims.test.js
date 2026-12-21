import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { bearer, signToken } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";

const API = "https://greenroom-api.ungetsu.net";
const MODEL = {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ messages: [{ role: "user", content: "JWT 边界探针" }], stream: false }),
};

beforeEach(async () => {
  env.TRANSCRIBE_ENABLED = "1";
  env.DASHSCOPE_API_KEY = "test-asr-key";
  env.ASR_HOST = "asr.test";
  await resetCounters();
});

async function expectRejected(over) {
  const response = await SELF.fetch(`${API}/api/model`, {
    ...MODEL,
    headers: { ...MODEL.headers, ...(await bearer(over)) },
  });
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: "login" });
  expect((await counters()).modelCalls).toBe(0);
}

describe("Supabase 用户 access token claims", () => {
  it.each([
    ["缺 exp", { claims: { exp: null } }],
    ["exp 类型错误", { exp: "4102444800" }],
    ["已过期", { exp: 1 }],
    ["缺 iss", { claims: { iss: null } }],
    ["其他项目 issuer", { iss: "https://other.supabase.co/auth/v1" }],
    ["缺 aud", { claims: { aud: null } }],
    ["匿名 audience", { aud: "anon" }],
    ["错误 audience 类型", { aud: { value: "authenticated" } }],
    ["数组不含 authenticated", { aud: ["anon"] }],
    ["缺 role", { claims: { role: null } }],
    ["匿名 role", { claims: { role: "anon" } }],
    ["服务端 role", { claims: { role: "service_role" } }],
    ["缺 session_id", { claims: { session_id: null } }],
    ["空 session_id", { claims: { session_id: "" } }],
    ["session_id 类型错误", { claims: { session_id: 7 } }],
    ["缺 is_anonymous", { claims: { is_anonymous: null } }],
    ["匿名用户", { claims: { is_anonymous: true } }],
    ["is_anonymous 类型错误", { claims: { is_anonymous: "false" } }],
    ["错误 aal", { claims: { aal: "aal3" } }],
    ["Auth 权威用户与 JWT subject 不一致", { claims: { test_user_mismatch: true } }],
    ["已绑定 MFA 但当前会话只有 aal1", { claims: { test_verified_mfa: true } }],
  ])("拒绝由当前项目签名但不是合格登录会话的 token：%s", async (_label, over) => {
    await expectRejected(over);
  });

  it("接受 authenticated 字符串 audience", async () => {
    const response = await SELF.fetch(`${API}/admin/diagnostics/config`, {
      headers: await bearer({ email: "admin@example.com" }),
    });
    expect(response.status).toBe(200);
  });

  it("接受包含 authenticated 的数组 audience", async () => {
    const response = await SELF.fetch(`${API}/admin/diagnostics/config`, {
      headers: await bearer({ email: "admin@example.com", aud: ["authenticated"] }),
    });
    expect(response.status).toBe(200);
  });

  it("兼容没有 aal 的历史令牌，并按 aal1 处理", async () => {
    const response = await SELF.fetch(`${API}/admin/diagnostics/config`, {
      headers: await bearer({ email: "admin@example.com", claims: { aal: null } }),
    });
    expect(response.status).toBe(200);
  });

  it("已绑定 verified MFA 的账号只接受 aal2", async () => {
    const response = await SELF.fetch(`${API}/admin/diagnostics/config`, {
      headers: await bearer({
        email: "admin@example.com",
        claims: { aal: "aal2", test_verified_mfa: true },
      }),
    });
    expect(response.status).toBe(200);
  });

  it("WebSocket 首帧也拒绝错误 audience，且不连接 ASR", async () => {
    const response = await SELF.fetch(`${API}/api/transcribe`, {
      headers: {
        Upgrade: "websocket",
        Connection: "Upgrade",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        Origin: "https://greenroom.ungetsu.net",
      },
    });
    expect(response.status).toBe(101);
    const socket = response.webSocket;
    socket.accept();
    const message = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("未收到 WebSocket 登录错误帧")), 1000);
      socket.addEventListener("message", (event) => {
        clearTimeout(timer);
        resolve(JSON.parse(String(event.data)));
      });
    });
    socket.send(JSON.stringify({ type: "start", lang: "zh", token: await signToken({ aud: "anon" }) }));
    expect(await message).toMatchObject({ type: "error", kind: "login" });
    expect((await counters()).asrCalls).toBe(0);
    try { socket.close(); } catch (error) { /* 服务端已经关闭 */ }
  });
});
