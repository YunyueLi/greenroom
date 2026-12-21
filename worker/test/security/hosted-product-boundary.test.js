// Greenroom 商业运行时只有 production 与 staging。这里直接验证产品边界，而不是
// 给自动化测试留一套更宽松的运行模式。所有出站都由计数桩证明发生在门禁之后。
import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const SITE = "https://greenroom.ungetsu.net";
const UID = "11111111-2222-3333-4444-555555555555";
const MODEL = {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "X-Greenroom-Operation-Id": "hosted-boundary-model-operation",
  },
  body: JSON.stringify({ messages: [{ role: "user", content: "你好" }], stream: false }),
};
const VISION = {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "X-Greenroom-Operation-Id": "hosted-boundary-vision-operation",
  },
  body: JSON.stringify({ image: "data:image/png;base64,iVBORw0KGgo=" }),
};
const UPGRADE = (origin = SITE) => ({
  headers: {
    Upgrade: "websocket",
    Connection: "Upgrade",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
    ...(origin ? { Origin: origin } : {}),
  },
});

let originalDb;
beforeEach(async () => {
  originalDb = env.DB;
  env.TRANSCRIBE_ENABLED = "1";
  env.DASHSCOPE_API_KEY = "test-asr-key";
  env.ASR_HOST = "asr.test";
  env.SHARE_ENABLED = "1";
  await resetCounters();
});
afterEach(() => {
  env.DB = originalDb;
  delete env.DASHSCOPE_API_KEY;
});

describe("非法 APP_MODE 完全失败关闭", () => {
  const cases = [
    ["selfhost", "selfhost"],
    ["test", "test"],
    ["development", "development"],
    ["未知值", "future-mode"],
    ["缺失", null],
  ];

  it.each(cases)("%s：模型、ASR 与动态分享全部失败关闭，外呼为零", async (_label, value) => {
    if (value === null) delete env.APP_MODE;
    else env.APP_MODE = value;

    const shareCode = "Ab23cdEf";
    const fontId = "f".repeat(24);
    await env.SHARE.prepare(
      "INSERT OR REPLACE INTO gr_shares (code,user_id,html,title,lang,bytes,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(
      shareCode,
      UID,
      "<p>不应泄露的分享正文</p>",
      "边界探针",
      "zh",
      32,
      new Date().toISOString(),
      new Date(Date.now() + 86400000).toISOString()
    ).run();
    await env.SHARE.prepare(
      "INSERT OR REPLACE INTO gr_share_fonts (id,b64,size,created_at) VALUES (?,?,?,?)"
    ).bind(fontId, "d29mZjI=", 8, new Date().toISOString()).run();

    const model = await SELF.fetch(`${API}/api/model`, MODEL);
    const asr = await SELF.fetch(`${API}/api/transcribe`, UPGRADE());
    const namedShare = await SELF.fetch(`${API}/s/${shareCode}`);
    const bareShare = await SELF.fetch(`${API}/${shareCode}`);
    const font = await SELF.fetch(`${API}/s/f/${fontId}.woff2`);
    expect(model.status).toBe(503);
    expect(asr.status).toBe(503);
    expect(model.webSocket).toBeFalsy();
    expect(asr.webSocket).toBeFalsy();
    expect(namedShare.status).toBe(404);
    expect(bareShare.status).toBe(404);
    expect(font.status).toBe(404);
    expect(await namedShare.text()).not.toContain("不应泄露的分享正文");
    expect(await bareShare.text()).not.toContain("不应泄露的分享正文");
    const seen = await counters();
    expect(seen.modelCalls).toBe(0);
    expect(seen.asrCalls).toBe(0);
    expect(seen.unknownCalls).toBe(0);
  });
});

describe.each(["production", "staging"])("%s 的商业能力边界", (mode) => {
  beforeEach(() => {
    env.APP_MODE = mode;
  });

  it("未登录模型、读图和扫描件识别都返回 401，模型外呼为零", async () => {
    const model = await SELF.fetch(`${API}/api/model`, MODEL);
    const vision = await SELF.fetch(`${API}/api/vision`, VISION);
    const resumeVision = await SELF.fetch(`${API}/api/resume-vision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pages: [{ page: 1, image: "data:image/jpeg;base64,YQ==" }] }),
    });
    expect(model.status).toBe(401);
    expect(vision.status).toBe(401);
    expect(resumeVision.status).toBe(401);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("未登录实时转写在首帧被拒，ASR 外呼为零", async () => {
    const response = await SELF.fetch(`${API}/api/transcribe`, UPGRADE());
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
    socket.send(JSON.stringify({ type: "start", lang: "zh" }));
    expect(await message).toMatchObject({ type: "error", kind: "login" });
    expect((await counters()).asrCalls).toBe(0);
    try { socket.close(); } catch (error) { /* 服务端已关闭 */ }
  });

  it("缺 DB 时模型能力 503，外呼为零", async () => {
    delete env.DB;
    const response = await SELF.fetch(`${API}/api/model`, {
      ...MODEL,
      headers: { ...MODEL.headers, ...(await bearer({ sub: UID })) },
    });
    expect(response.status).toBe(503);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("国内岗位代理先验登录，执行全部显式来源并逐一报告终态", async () => {
    await resetCounters();
    const query = "?q=产品经理&src=tencent,netease,meituan,jd";
    const anonymous = await SELF.fetch(`${API}/api/cn-jobs${query}`);
    expect(anonymous.status).toBe(401);
    expect((await counters()).unknownCalls).toBe(0);

    await resetCounters();
    const signedIn = await SELF.fetch(`${API}/api/cn-jobs${query}`, {
      headers: await bearer({ sub: UID }),
    });
    expect(signedIn.status).toBe(200);
    const body = await signedIn.json();
    expect(body.sources).toHaveLength(4);
    expect(body.sources.map((source) => source.id)).toEqual(["tencent", "netease", "meituan", "jd"]);
    expect(body.sources.every((source) => source.status === "http-error" && source.fetchedAt)).toBe(true);
    expect((await counters()).unknownCalls).toBe(4);
  });

  it("长尾图标代理已退役，任意唯一子域名都固定 404 且零外呼", async () => {
    await resetCounters();
    for (const host of ["one.attacker.example", "two.attacker.example", "127.0.0.1"]) {
      const response = await SELF.fetch(`${API}/api/icon?origin=${encodeURIComponent(`https://${host}`)}`);
      expect(response.status).toBe(404);
    }
    const seen = await counters();
    expect(seen.unknownCalls).toBe(0);
    expect(seen.modelCalls).toBe(0);
  });

  it("额度读不到时返回 503，外呼为零", async () => {
    await env.DB.prepare("DROP TABLE credit_balance").run();
    const response = await SELF.fetch(`${API}/api/model`, {
      ...MODEL,
      headers: { ...MODEL.headers, ...(await bearer({ sub: UID })) },
    });
    expect(response.status).toBe(503);
    expect((await response.json()).error).toBe("credits-unavailable");
    expect((await counters()).modelCalls).toBe(0);
  });

  it("余额为零时返回 402，外呼为零", async () => {
    await seedCredits(UID, 0);
    const response = await SELF.fetch(`${API}/api/model`, {
      ...MODEL,
      headers: { ...MODEL.headers, ...(await bearer({ sub: UID })) },
    });
    expect(response.status).toBe(402);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("非法 Origin 在 ASR 外呼之前返回 403", async () => {
    const response = await SELF.fetch(`${API}/api/transcribe`, UPGRADE("https://evil.example"));
    expect(response.status).toBe(403);
    expect((await counters()).asrCalls).toBe(0);
  });

  it("分享写入必须登录", async () => {
    const response = await SELF.fetch(`${API}/api/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "<p>简历</p>", title: "简历", lang: "zh" }),
    });
    expect(response.status).toBe(401);
    const row = await env.SHARE.prepare("SELECT COUNT(*) AS n FROM gr_shares").first();
    expect(row.n).toBe(0);
  });

  it("分享页服务端清洗危险标签、属性、协议与外链 CSS", async () => {
    const response = await SELF.fetch(`${API}/api/share`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer({ sub: UID })) },
      body: JSON.stringify({
        title: "安全分享",
        body:
          '<div><meta http-equiv="refresh" content="0;url=https://evil.example">' +
          '<script>alert("share-xss")</script><svg onload="alert(1)"><circle /></svg>' +
          '<a href="javascript:alert(1)" onclick="alert(2)" target="_blank">保留文字</a>' +
          '<img src="https://evil.example/pixel" onerror="alert(3)">' +
          '<p style="background:url(https://evil.example/a)">简历正文</p></div>',
        css: '.sheet{background-image:url(https://evil.example/b)}',
      }),
    });
    expect(response.status).toBe(200);
    const { code } = await response.json();
    const page = await SELF.fetch(`${API}/s/${code}`);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain("保留文字");
    expect(html).toContain("简历正文");
    expect(html).not.toMatch(/share-xss|javascript:|onclick=|onerror=|<svg|<meta http-equiv|evil\.example/i);
    expect(page.headers.get("strict-transport-security")).toBe("max-age=31536000; includeSubDomains");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(page.headers.get("content-security-policy")).toContain("form-action 'none'");
  });

  it("分享字体拒绝伪装成 WOFF2 的任意文件", async () => {
    const response = await SELF.fetch(`${API}/api/share/fonts`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer({ sub: UID })) },
      body: JSON.stringify({ items: [{ id: "a".repeat(24), b64: btoa("not-a-font") }] }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "not-woff2" });
    expect((await env.SHARE.prepare("SELECT COUNT(*) AS n FROM gr_share_fonts").first()).n).toBe(0);
  });

  it("单账号有效分享达到 20 条后失败关闭", async () => {
    const now = new Date();
    const expires = new Date(now.getTime() + 86400000).toISOString();
    for (let i = 0; i < 20; i += 1) {
      const code = `A23456${String(i).padStart(2, "0")}`;
      await env.SHARE.prepare(
        "INSERT INTO gr_shares (code,user_id,html,title,lang,bytes,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(code, UID, "<p>简历</p>", "简历", "zh", 13, now.toISOString(), expires).run();
    }
    const response = await SELF.fetch(`${API}/api/share`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer({ sub: UID })) },
      body: JSON.stringify({ body: "<p>第 21 条</p>" }),
    });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: "limit", limit: 20 });
    expect((await env.SHARE.prepare("SELECT COUNT(*) AS n FROM gr_shares WHERE user_id=?").bind(UID).first()).n).toBe(20);
  });

  it("流式正文计数拒绝伪造小 Content-Length 的超限请求", async () => {
    await resetCounters();
    const response = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "1",
        ...(await bearer({ sub: UID })),
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "x".repeat(520 * 1024) }] }),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "too-big" });
    expect((await counters()).modelCalls).toBe(0);
  });

  it("模型消息条数与工具定义尺寸在外呼前受限", async () => {
    await resetCounters();
    const headers = { "content-type": "application/json", ...(await bearer({ sub: UID })) };
    const messages = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages: Array.from({ length: 81 }, () => ({ role: "user", content: "x" })) }),
    });
    expect(messages.status).toBe(413);
    expect(await messages.json()).toMatchObject({ error: "too-many-messages" });

    const tools = await SELF.fetch(`${API}/api/model`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: [{ role: "user", content: "x" }],
        tools: [{ type: "function", function: { name: "oversized", description: "x".repeat(121000) } }],
      }),
    });
    expect(tools.status).toBe(413);
    expect(await tools.json()).toMatchObject({ error: "tools-too-big" });
    expect((await counters()).modelCalls).toBe(0);
  });
});
