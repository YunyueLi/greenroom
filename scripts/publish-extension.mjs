#!/usr/bin/env node
/* 把浏览器扩展发到 Chrome 应用商店。
 * ----------------------------------------------------------------------------
 * 为什么要有这个脚本：**上架只是第一步，真正折磨人的是之后每一次更新。**
 * 商店后台那一页浏览器不许任何扩展读写（打开会直接报 "The extensions gallery cannot
 * be scripted"），所以谁都别指望用浏览器自动化去点它——只能走商店的 API。
 * 走通之后，发新版就是「改版本号 → 打 tag」，没有人再需要打开那个后台。
 *
 * 用户那一侧同时也就顺了：商店里的扩展由浏览器自己更新，他不用下载、不用解压、
 * 不用点刷新。这正是 Claude、ChatGPT 那几个扩展的做法，唯一的门槛就是「在商店里」。
 *
 * 要五样东西，都从环境变量来（一次性配好，见 docs/extension-store.md）：
 *   CWS_ITEM_ID        商店里那个条目的 ID（第一次手动建草稿之后才有）
 *   CWS_PUBLISHER_ID   商店后台 Publisher > Settings 里的发布者 ID
 *   CWS_CLIENT_ID      OAuth 客户端 ID
 *   CWS_CLIENT_SECRET  OAuth 客户端密钥
 *   CWS_REFRESH_TOKEN  长期刷新令牌（用 scripts/cws-token.mjs 换一次，之后一直有效）
 *
 * 跑法：
 *   node scripts/publish-extension.mjs            上传并提交审核
 *   node scripts/publish-extension.mjs --draft    只上传，不提交审核（先自己看一眼）
 *   node scripts/publish-extension.mjs --replace-pending
 *                                                  撤回仍在审核的旧版，再提交当前新版
 *
 * 退出码非零即失败，流水线据此拦住。
 */
import { readFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXT = join(ROOT, "extension");
const ZIP = join(ROOT, "dist/greenroom-extension-store.zip");
const draftOnly = process.argv.includes("--draft");
const replacePending = process.argv.includes("--replace-pending");

const need = ["CWS_ITEM_ID", "CWS_PUBLISHER_ID", "CWS_CLIENT_ID", "CWS_CLIENT_SECRET", "CWS_REFRESH_TOKEN"];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`缺少这几项配置：${missing.join("、")}`);
  console.error("怎么拿到它们写在 docs/extension-store.md 的「让以后的更新自动发」一节。");
  process.exit(2);
}

const version = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8")).version;
console.log(`准备发布 ${version}`);

/* ---- 打包 --------------------------------------------------------------------
   商店只认 manifest.json 就在压缩包根目录的那种。站上给人手动加载的那一份根目录下
   是 extension/ 目录，传上去会被判无效——两份不能混。 */
mkdirSync(join(ROOT, "dist"), { recursive: true });
rmSync(ZIP, { force: true });
execFileSync("zip", ["-q", "-r", "-X", ZIP, ".", "-x", ".DS_Store", "-x", "**/.DS_Store"], { cwd: EXT });
if (!existsSync(ZIP)) {
  console.error("打包失败，没有生成压缩包。");
  process.exit(1);
}
const zip = readFileSync(ZIP);
console.log(`压缩包 ${(zip.length / 1024).toFixed(0)}K`);

/* ---- 换一张短期令牌 ---------------------------------------------------------- */
async function accessToken() {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.CWS_CLIENT_ID,
      client_secret: process.env.CWS_CLIENT_SECRET,
      refresh_token: process.env.CWS_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    /* 刷新令牌失效是这条路上最常见的故障，而且报文里写得很含糊。照实说清，
       别让人对着一句 invalid_grant 猜。 */
    console.error(`换令牌失败（${r.status}）：${j.error_description || j.error || "没有返回 access_token"}`);
    if (String(j.error) === "invalid_grant") {
      console.error("多半是刷新令牌被吊销或过期了。重新跑一次 scripts/cws-token.mjs 换一张。");
    }
    process.exit(1);
  }
  return j.access_token;
}

const token = await accessToken();
const ID = process.env.CWS_ITEM_ID;
const PUBLISHER = process.env.CWS_PUBLISHER_ID;
const name = `publishers/${encodeURIComponent(PUBLISHER)}/items/${encodeURIComponent(ID)}`;
const auth = { Authorization: `Bearer ${token}` };

const errorText = (json) =>
  json?.error?.message || json?.message || JSON.stringify(json).slice(0, 500) || "没有返回错误详情";

async function fetchStatus() {
  const response = await fetch(`https://chromewebstore.googleapis.com/v2/${name}:fetchStatus`, { headers: auth });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error(`读取商店状态失败（${response.status}）：${errorText(json)}`);
    process.exit(1);
  }
  return json;
}

/* 商店同一时刻只允许一版处于审核中。官方 V2 API 已支持撤回待审版本；只有显式传入
   --replace-pending 才会这样做，普通 tag 发布仍然失败关闭，避免无意打断一次审核。 */
const before = await fetchStatus();
const submittedState = before.submittedItemRevisionStatus?.state;
if (submittedState === "PENDING_REVIEW") {
  const submittedVersion = before.submittedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion || "上一版";
  if (!replacePending) {
    console.error(`${submittedVersion} 仍在商店审核中；如确认要用 ${version} 替换，请以 replace_pending 重新运行发布流水线。`);
    process.exit(1);
  }
  console.log(`撤回仍在审核的 ${submittedVersion}，改发 ${version}。`);
  const cancel = await fetch(`https://chromewebstore.googleapis.com/v2/${name}:cancelSubmission`, {
    method: "POST",
    headers: { ...auth, "Content-Length": "0" },
  });
  const cancelJson = await cancel.json().catch(() => ({}));
  if (!cancel.ok) {
    console.error(`撤回旧审核失败（${cancel.status}）：${errorText(cancelJson)}`);
    process.exit(1);
  }
  console.log("旧审核已撤回，条目回到可更新状态。");
}

/* ---- 上传 -------------------------------------------------------------------- */
const up = await fetch(`https://chromewebstore.googleapis.com/upload/v2/${name}:upload`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/zip" },
  body: zip,
});
const upJson = await up.json().catch(() => ({}));
if (!up.ok || upJson.uploadState === "FAILED") {
  console.error(`上传失败（${up.status}）：${errorText(upJson)}`);
  process.exit(1);
}
let uploadState = upJson.uploadState;
for (let attempt = 0; uploadState === "IN_PROGRESS" && attempt < 30; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  uploadState = (await fetchStatus()).lastAsyncUploadState;
}
if (uploadState !== "SUCCEEDED") {
  console.error(`上传没有完成：商店状态是 ${uploadState || "未知"}。`);
  process.exit(1);
}
console.log(`上传成功：${upJson.crxVersion || version}，商店状态 ${uploadState}。`);

if (draftOnly) {
  console.log("按 --draft 停在这里：包已经在草稿里了，去后台自己看一眼再决定要不要提交审核。");
  process.exit(0);
}

/* ---- 提交审核 ----------------------------------------------------------------
   这一步之后新版本会进人工审核队列，过审即对所有用户生效。所以它不挂在「推 main」
   上，只由打 tag 或手动触发——把版本推给所有人是不可撤销的对外动作，要有人明确发起。 */
const pub = await fetch(`https://chromewebstore.googleapis.com/v2/${name}:publish`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify({ publishType: "DEFAULT_PUBLISH", blockOnWarnings: true }),
});
const pubJson = await pub.json().catch(() => ({}));
if (!pub.ok) {
  console.error(`提交审核失败（${pub.status}）：${errorText(pubJson)}`);
  process.exit(1);
}
const acceptedStates = new Set(["PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"]);
if (!acceptedStates.has(pubJson.state)) {
  console.error(`商店没有确认接收审核：${pubJson.state || "未知状态"}。`);
  process.exit(1);
}
console.log(`已提交审核：${pubJson.state}。`);
for (const warning of pubJson.warningInfo?.warnings || []) {
  console.log(`  警告 ${warning.reason || ""}：${warning.description || ""}`);
}
console.log(`${version} 发出去了。过审之后所有用户的浏览器会自己更新，不需要任何人动手。`);
