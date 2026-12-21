#!/usr/bin/env node

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://127.0.0.1:5350";

const browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
const context = await browser.createBrowserContext();
const page = await context.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });

try {
  await page.goto(`${BASE}/icon.svg`, { waitUntil: "load" });
  await page.evaluate(() => {
    const uid = "rule-line-check-user";
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: "rule-lines@example.test", exp, aal: "aal2" }))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const text = [
      "Lin Yifan",
      "lin@example.com | Shanghai",
      "",
      "Summary",
      "Product lead",
      "",
      "Experience",
      "Company | Product Manager | 2023 - Present",
      "- Shipped a product",
      "",
      "Education",
      "University | B.A. | 2019 - 2023",
      "",
    ].join("\n");
    localStorage.setItem("gr_session", JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "rule-lines@example.test", expires_at: exp }));
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem("gr_ai", "0");
    localStorage.setItem("gr_studio_view", "preview");
    localStorage.setItem("gr_workspace", JSON.stringify({
      v: 2,
      savedAt: new Date().toISOString(),
      opportunities: [],
      stories: [],
      bullets: {},
      resumeText: text,
      touched: true,
    }));
    localStorage.setItem(`gr_resume_studio_draft_v1:${uid}`, JSON.stringify({ text, at: new Date().toISOString(), blank: false }));
  });
  await page.goto(`${BASE}/app/studio`, { waitUntil: "networkidle2" });
  await page.waitForSelector(".studio-home, .rs-modebar", { timeout: 15000 });
  if (await page.$(".studio-home")) await page.click(".rshome-card.is-base .rshome-card-open");
  /* 模式栏在简历库与编辑器共用，不能用它判断卡片已经打开；否则会偶发量到
     首页的多张缩略图，把不同缩放比例误报成同一份简历的线宽不一致。 */
  await page.waitForSelector(".studio-next", { timeout: 15000 });
  await page.evaluate(async () => {
    const store = await import("/src/data/store.ts");
    const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    const active = store.activeResumeSet(ws);
    const key = store.resumeDocumentSheetKey(active?.id);
    ws.sheetStyles = {
      ...(ws.sheetStyles ?? {}),
      [key]: { font: "serif", size: 10, lh: 1.38, pad: 16, titleFace: "center", titleEdge: "sides" },
    };
    localStorage.setItem("gr_workspace", JSON.stringify(ws));
  });
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector(".studio-home, .studio-next", { timeout: 15000 });
  if (await page.$(".studio-home")) await page.click(".rshome-card.is-base .rshome-card-open");
  await page.waitForSelector(".studio-next", { timeout: 15000 });
  await page.waitForSelector(".sheet-stack .sheet-sec-rule", { timeout: 15000 });
  /* 冷缓存时字体文件会晚于编辑器壳加载；组件会在 fonts.ready 后重新校准线条。
     等这一轮布局完成再读取几何，验证用户真正看到的稳定帧。 */
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const metrics = await page.evaluate(() => [...document.querySelectorAll(".sheet-stack .sheet-sec-rule")]
    .map((rule) => {
      const rect = rule.getBoundingClientRect();
      const stroke = Number.parseFloat(getComputedStyle(rule.querySelector("line")).strokeWidth) || 1;
      const edge = (rect.top + rect.height / 2 - stroke / 2) * (window.devicePixelRatio || 1);
      return {
        height: rect.height,
        shift: rule.style.getPropertyValue("--sh-rule-pixel-shift"),
        residual: Math.abs(edge - Math.round(edge)),
      };
    })
    .filter((item) => item.height > 0));
  const max = Math.max(...metrics.map((item) => item.residual));
  if (!(metrics.length > 2 && max < 0.001)) {
    throw new Error(`rule alignment failed: ${JSON.stringify({ max, metrics })}`);
  }
  console.log(`check-rule-lines: PASS (${metrics.length} segments, max residual ${max.toFixed(6)})`);
} finally {
  await context.close();
  browser.disconnect();
}
