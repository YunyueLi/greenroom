// 路由层的既有行为。这一组是 GR-WORKER-ARCH-001 拆模块时的对照物：拆完这些必须
// 一字不差地照旧成立。断言的是「今天是什么样」，不是「应该是什么样」——后者由
// security/ 那一组管。
import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const SITE = "https://greenroom.ungetsu.net";

describe("路由分发", () => {
  it("未知 POST 路径回 404", async () => {
    const res = await SELF.fetch(`${API}/api/definitely-not-a-route`, { method: "POST" });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("not found");
  });

  it("非 POST 的未知方法回 404", async () => {
    const res = await SELF.fetch(`${API}/api/model`, { method: "PUT" });
    expect(res.status).toBe(404);
  });

  it("转写能力就绪时，不带 Upgrade 头回 426", async () => {
    // 能力没就绪时这条路先被门禁拦成 503，所以先把它配上再验 426。
    env.APP_MODE = "staging";
    env.TRANSCRIBE_ENABLED = "1";
    env.DASHSCOPE_API_KEY = "test-asr-key";
    try {
      const res = await SELF.fetch(`${API}/api/transcribe`, { method: "GET" });
      expect(res.status).toBe(426);
      expect(await res.json()).toEqual({ error: "websocket-only" });
    } finally {
      env.APP_MODE = "staging";
      delete env.TRANSCRIBE_ENABLED;
      delete env.DASHSCOPE_API_KEY;
    }
  });

  it("白名单来源的 OPTIONS 回 204，并回显那个来源", async () => {
    const res = await SELF.fetch(`${API}/api/model`, {
      method: "OPTIONS",
      headers: { Origin: SITE, "Access-Control-Request-Method": "POST" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
  });

  it("不带 Origin 的 OPTIONS 回 403", async () => {
    const res = await SELF.fetch(`${API}/api/model`, { method: "OPTIONS" });
    expect(res.status).toBe(403);
  });

  it("/config 回公开配置，只报能力布尔值，不带密钥本身", async () => {
    const res = await SELF.fetch(`${API}/config`);
    expect(res.status).toBe(200);
    const cfg = await res.json();
    // has_key 是「配了没配」的布尔值，可以有；密钥本身不许出现。
    expect(typeof cfg.has_key).toBe("boolean");
    const raw = JSON.stringify(cfg);
    expect(raw).not.toMatch(/sk-[A-Za-z0-9_-]{8,}/);
    expect(raw).not.toMatch(/"(api_key|apiKey|secret|token)"\s*:\s*"[^"]+"/i);
  });

  it("/api/credits 未登录回 401", async () => {
    const res = await SELF.fetch(`${API}/api/credits`);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "login" });
  });

  it("/admin/usage 未登录回 401", async () => {
    const res = await SELF.fetch(`${API}/admin/usage`);
    expect(res.status).toBe(401);
  });

  it("/api/model 空 messages 回 400", async () => {
    const userId = "11111111-2222-3333-4444-555555555555";
    await seedCredits(userId, 10);
    const res = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer({ sub: userId })) },
      body: JSON.stringify({ messages: [] }),
    });
    expect(res.status).toBe(400);
  });

  it("不存在的分享短码回 404，不回 200 空页", async () => {
    const res = await SELF.fetch(`${API}/s/zzzzzzzz`);
    expect(res.status).toBe(404);
  });
});
