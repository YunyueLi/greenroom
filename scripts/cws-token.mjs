#!/usr/bin/env node
/* 换一张 Chrome 应用商店的长期刷新令牌。**一辈子只需要跑一次。**
 * ----------------------------------------------------------------------------
 * 拿到的那串 CWS_REFRESH_TOKEN 存进 GitHub 的仓库密钥，之后每次发版由流水线自己用它
 * 换短期令牌上传，没有人再需要打开商店后台。
 *
 * 为什么要本机跑一个小服务：Google 2022 年起停掉了「把授权码显示在页面上让你抄」那种
 * 方式（oob），现在只认回调地址。所以这里在 127.0.0.1 上临时听一个端口接住回调，
 * 拿到码立刻换令牌、立刻关掉。只听本机，不对外。
 *
 * 事前准备（在 Google Cloud 控制台做一次）：
 *   1. 建一个项目，启用 "Chrome Web Store API"
 *   2. 建 OAuth 客户端，类型选「Web 应用」，已获授权的重定向 URI 填 http://127.0.0.1:8976
 *   3. 把客户端 ID 和密钥填进下面两个环境变量
 *
 * 跑法：
 *   CWS_CLIENT_ID=xxx CWS_CLIENT_SECRET=yyy node scripts/cws-token.mjs
 */
import { createServer } from "node:http";

const PORT = 8976;
const REDIRECT = `http://127.0.0.1:${PORT}`;
const id = process.env.CWS_CLIENT_ID;
const secret = process.env.CWS_CLIENT_SECRET;

if (!id || !secret) {
  console.error("先把 CWS_CLIENT_ID 和 CWS_CLIENT_SECRET 填上，怎么拿见本文件头部。");
  process.exit(2);
}

const consent =
  "https://accounts.google.com/o/oauth2/auth?" +
  new URLSearchParams({
    client_id: id,
    redirect_uri: REDIRECT,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/chromewebstore",
    /* 这两个一起给，Google 才会发刷新令牌；少一个就只有一张一小时就过期的短期令牌，
       流水线第二天就跑不动了。 */
    access_type: "offline",
    prompt: "consent",
  });

console.log("在浏览器里打开这个地址，用发布扩展的那个 Google 账号同意授权：\n");
console.log(consent + "\n");
console.log(`同意之后浏览器会跳回 ${REDIRECT}，这个脚本接住就自动换令牌。等着就行。`);

const code = await new Promise((resolve, reject) => {
  const server = createServer((req, res) => {
    const u = new URL(req.url, REDIRECT);
    const got = u.searchParams.get("code");
    const err = u.searchParams.get("error");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      `<meta charset="utf-8"><body style="font:16px system-ui;padding:40px">` +
        (got ? "拿到了，回终端看结果，这一页可以关了。" : `授权没成功：${err || "未知原因"}`) +
        "</body>"
    );
    server.close();
    got ? resolve(got) : reject(new Error(err || "没有拿到授权码"));
  });
  server.on("error", (e) => reject(e));
  /* 只听本机。写成对外监听等于把授权回调暴露到局域网上。 */
  server.listen(PORT, "127.0.0.1");
  setTimeout(() => {
    server.close();
    reject(new Error("五分钟没等到回调，重跑一次"));
  }, 300000);
}).catch((e) => {
  console.error("\n" + e.message);
  process.exit(1);
});

const r = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    client_id: id,
    client_secret: secret,
    code,
    grant_type: "authorization_code",
    redirect_uri: REDIRECT,
  }),
});
const j = await r.json().catch(() => ({}));
if (!r.ok || !j.refresh_token) {
  console.error(`换令牌失败（${r.status}）：${j.error_description || j.error || JSON.stringify(j).slice(0, 300)}`);
  if (r.ok && !j.refresh_token) {
    console.error("拿到了短期令牌但没有刷新令牌。多半是这个账号之前已经授权过——");
    console.error("去 https://myaccount.google.com/permissions 撤销这个客户端的授权，再跑一次。");
  }
  process.exit(1);
}

console.log("\n拿到了。把这一串存进 GitHub 仓库密钥 CWS_REFRESH_TOKEN：\n");
console.log(j.refresh_token);
console.log("\n它长期有效，除非你主动撤销授权或改了密码。别贴进代码，别贴进聊天记录。");
