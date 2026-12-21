#!/usr/bin/env node
/* ============================================================================
   首屏包体卡口
   ----------------------------------------------------------------------------
   跑法：先 cd app-v2 && npm run build，再 node scripts/check-bundle.mjs。

   这里量两层：
   1. manifest 里的每支 Rollup JavaScript chunk，防止大模块重新聚成一支；
   2. 浏览器冷开 /app 后实际请求的全部构建文件，防止把同一批字节改名切碎后冒充优化。

   传输量采用 gzip -9；图片和字体已经压缩，按文件原尺寸计。Pages 会在边缘压缩文本，
   这个口径与 Vite 构建报告一致，也能在本地稳定复现。
   ============================================================================ */

import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "app-v2", "dist");
const MANIFEST_FILE = join(DIST, ".vite", "manifest.json");
const requireFromApp = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(requireFromApp.resolve("puppeteer-core")).href)).default;

/* 防的是 Vite 已经报警的 500 KB 大包重新出现。Vite 的 kB 是十进制，卡口也用
   500,000 B；pdf.worker.min-*.mjs 是按需 PDF Worker 资产，不是 Rollup chunk。 */
const MAX_CHUNK_BYTES = 500_000;

/* 防的是“切成更多文件、首屏总量不变”。改造前冷开指挥台并等完空闲预热是
   743,410 B；650,000 B 至少锁住 93,410 B（12.6%）的下降，同时给正常代码增长
   留三十多 KB。若要抬线，必须先重新做一次同口径基线测量。 */
const FIRST_SCREEN_TRANSFER_LIMIT = 650_000;

const ROUTES = [
  ["/", "落地页"],
  ["/login", "登录"],
  ["/signup", "注册"],
  ["/onboarding", "引导流程"],
  ["/app", "指挥台"],
  ["/app/pipeline", "机会管线"],
  ["/app/discover", "找岗位"],
  ["/app/opportunity/opp-1", "作战室"],
  ["/app/studio", "材料工作室"],
  ["/app/stories", "经历库"],
  ["/app/atlas", "岗位地图"],
  ["/app/mock", "模拟面试配置"],
  ["/app/mock/room?opp=databricks-mosaic-pm&persona=behavioral&count=3", "模拟间"],
  ["/app/live", "实战助手"],
  ["/app/inbox", "收件箱旧地址"],
  ["/app/interview?mode=live", "面试间旧地址"],
  ["/app/interview/room?opp=databricks-mosaic-pm&persona=behavioral&count=3", "模拟间旧地址"],
  ["/app/route-that-does-not-exist", "应用内兜底"],
  ["/pricing", "订阅页"],
  ["/second-device", "副屏"],
  ["/route-that-does-not-exist", "站点兜底"],
];

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const COMPRESSIBLE = new Set([".css", ".html", ".js", ".mjs", ".json", ".webmanifest", ".svg"]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const format = (n) => new Intl.NumberFormat("en-US").format(n);
const failures = [];

function check(condition, message, detail = "") {
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}${detail ? `　${detail}` : ""}`);
  if (!condition) failures.push(`${message}${detail ? `（${detail}）` : ""}`);
}

function transferBytes(file, raw) {
  return COMPRESSIBLE.has(extname(file)) ? gzipSync(raw, { level: 9 }).length : raw.length;
}

function resolveRequest(pathname) {
  if (pathname.startsWith("/api/") || pathname.startsWith("/workspace/")) return null;
  const decoded = decodeURIComponent(pathname);
  const direct = resolve(DIST, `.${decoded}`);
  if (direct.startsWith(`${DIST}${sep}`) && existsSync(direct) && statSync(direct).isFile()) return direct;
  if (!extname(decoded)) return join(DIST, "index.html");
  return null;
}

if (!existsSync(MANIFEST_FILE)) {
  console.error("找不到 app-v2/dist/.vite/manifest.json；请先在 app-v2 运行 npm run build。");
  process.exit(2);
}

const manifest = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
const chunkFiles = [...new Set(
  Object.values(manifest)
    .map((item) => item.file)
    .filter((file) => typeof file === "string" && file.endsWith(".js"))
)].map((file) => {
  const full = join(DIST, file);
  const raw = readFileSync(full);
  return { file, bytes: raw.length, gzip: gzipSync(raw, { level: 9 }).length };
}).sort((a, b) => b.bytes - a.bytes);

console.log("JavaScript chunks（原始 / gzip）");
for (const chunk of chunkFiles) {
  console.log(`  ${chunk.file.padEnd(52)} ${format(chunk.bytes).padStart(10)} / ${format(chunk.gzip).padStart(9)} B`);
}

/* 防的是任意一支构建脚本越过 500 KB 后重新拖慢解析，并让 Vite 警告失去约束力。 */
for (const chunk of chunkFiles) {
  check(chunk.bytes <= MAX_CHUNK_BYTES, `${chunk.file} 不超过 500 KB`, `${format(chunk.bytes)} B`);
}

let capture = null;
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const file = resolveRequest(url.pathname);
    if (!file) {
      response.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end('{"error":"not found"}');
      return;
    }
    const raw = await readFile(file);
    const row = {
      path: url.pathname,
      file: relative(DIST, file),
      bytes: raw.length,
      transfer: transferBytes(file, raw),
    };
    if (capture) capture.push(row);
    response.writeHead(200, {
      "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
      "Content-Length": raw.length,
      "Cache-Control": "no-store",
    });
    response.end(raw);
  } catch (error) {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end(String(error));
  }
});

await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;

let browser;
let context;
try {
  /* 共同约定要求复用常驻 Chromium，并为这次验收开隔离上下文；这里绝不 launch。 */
  browser = await puppeteer.connect({
    browserURL: process.env.GR_BROWSER_URL || "http://127.0.0.1:9222",
    defaultViewport: null,
  });
  context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.setCacheEnabled(false);

  capture = [];
  await page.goto(`${base}/app`, { waitUntil: "load", timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const root = document.querySelector("#root");
      return !!root?.textContent?.trim() && !root.querySelector(".route-wait, .surface-wait, .crash");
    },
    { timeout: 10_000 }
  );
  /* 把 requestIdleCallback / setTimeout 预热也算进去；将来有人把空闲预热加回来，
     不能只量 load 事件前那一半。 */
  await sleep(3_200);
  const firstScreen = capture;
  capture = null;
  const firstRaw = firstScreen.reduce((sum, item) => sum + item.bytes, 0);
  const firstTransfer = firstScreen.reduce((sum, item) => sum + item.transfer, 0);

  console.log("\n指挥台冷开请求（原始 / 传输口径）");
  for (const item of firstScreen) {
    console.log(`  ${item.file.padEnd(52)} ${format(item.bytes).padStart(10)} / ${format(item.transfer).padStart(9)} B`);
  }
  console.log(`  ${"合计".padEnd(50)} ${format(firstRaw).padStart(10)} / ${format(firstTransfer).padStart(9)} B`);

  /* 防的是首屏总下载量反弹；它统计浏览器实际请求，拆包数量增加也绕不过这条。 */
  check(
    firstTransfer <= FIRST_SCREEN_TRANSFER_LIMIT,
    `指挥台首屏不超过 ${format(FIRST_SCREEN_TRANSFER_LIMIT)} B`,
    `${firstScreen.length} 个文件，共 ${format(firstTransfer)} B`
  );

  console.log("\n构建产物逐路由硬加载");
  await page.setCacheEnabled(true);
  for (const [route, name] of ROUTES) {
    let state = null;
    let error = null;
    try {
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
        localStorage.setItem("gr_lang", "zh");
        localStorage.setItem("gr_ai", "0");
      });
      await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForFunction(
        () => {
          const root = document.querySelector("#root");
          return !!root?.textContent?.trim() && !root.querySelector(".route-wait, .surface-wait");
        },
        { timeout: 10_000 }
      );
      state = await page.evaluate(() => ({
        path: location.pathname + location.search,
        text: document.querySelector("#root")?.textContent?.trim() ?? "",
        crashed: !!document.querySelector(".crash"),
        waiting: !!document.querySelector(".route-wait, .surface-wait"),
      }));
    } catch (caught) {
      error = caught;
    }

    /* 防的是路由改成动态 import 后，导出名、依赖或旧地址跳转断掉，用户最终只看到
       空内容、永久等待态或错误收场屏。每条 App 路由和兜底地址都硬加载一次。 */
    const opened = !error && !!state?.text && !state.crashed && !state.waiting;
    check(opened, `${name} ${route} 能打开`, error ? String(error).split("\n")[0] : state?.path ?? "无页面状态");
  }

  await page.close();
} catch (error) {
  failures.push(`浏览器验收未完成（${String(error)}）`);
  console.error(`  ✗ 浏览器验收未完成：${String(error)}`);
} finally {
  if (context) await context.close();
  if (browser) browser.disconnect();
  await new Promise((done) => server.close(done));
}

console.log("");
if (failures.length) {
  console.error(`✗ bundle 卡口有 ${failures.length} 条失败：\n  - ${failures.join("\n  - ")}`);
  process.exit(1);
}
console.log(`✓ bundle 卡口通过：${chunkFiles.length} 支 chunk，首屏与 ${ROUTES.length} 条路由均通过。`);
