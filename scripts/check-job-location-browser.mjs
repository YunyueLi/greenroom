#!/usr/bin/env node

import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const req = createRequire(join(APP, "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const base = (process.env.GR_BASE || "http://127.0.0.1:5381").replace(/\/$/, "");
const shotDir = resolve(
  process.env.GR_SHOTS || join(ROOT, "reports/discover-location"),
);
const executablePath = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

let checks = 0;
const failures = [];
function check(condition, message) {
  checks += 1;
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}`);
  if (!condition) failures.push(message);
}

await mkdir(shotDir, { recursive: true });
const browser = await puppeteer.launch({ executablePath, headless: "new" });
const page = await browser.newPage();
const runtimeErrors = [];
page.on("pageerror", (error) => runtimeErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error" && !message.text().includes("favicon")) runtimeErrors.push(message.text());
});
page.setDefaultTimeout(15_000);
await page.setRequestInterception(true);
page.on("request", (request) => {
  const url = request.url();
  if (url.startsWith(base) || url.startsWith("data:") || url.startsWith("blob:")) void request.continue();
  else if (request.resourceType() === "image") void request.respond({ status: 204, contentType: "image/png", body: "" });
  else void request.abort();
});

async function boot(width, height) {
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: width <= 700, hasTouch: width <= 700 });
  await page.goto(`${base}/app`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem("gr_ai", "0");
    localStorage.setItem("gr_rail", "0");
    localStorage.setItem("gr_prefs", JSON.stringify({
      theme: "light",
      paper: "cool",
      showTrace: true,
      stream: true,
      avatarStyle: "pixelArt",
      meAvatar: "openPeeps",
      mePhoto: "",
      meSeed: "",
      v: 2,
    }));
  });
  await page.goto(`${base}/app/discover?embed=1`, { waitUntil: "networkidle0" });
  await page.waitForSelector(width <= 700 ? ".disc-filter-trigger" : ".disc-location-trigger");
}

async function seedResults() {
  await page.evaluate(() => {
    const at = "2026-08-30T10:00:00.000Z";
    const hit = (id, company, role, location) => ({
      id,
      source: "cn",
      sourceLabel: company,
      company,
      role,
      location,
      remote: "现场",
      comp: "35–50k",
      url: `https://careers.example.com/${id}`,
      tags: [],
      snippet: "",
      jd: "",
      lang: "zh",
      score: 75,
      why: "岗位方向与经验匹配",
      gap: "",
    });
    const workspace = JSON.stringify({
      v: 2,
      savedAt: at,
      touched: true,
      bullets: {},
      stories: [],
      opportunities: [],
      jobSearch: {
        resultContract: "verified-job-v3",
        at,
        terms: ["AI 产品经理", "商业化产品"],
        taken: {},
        hits: [
          hit("tencent-shenzhen", "腾讯", "AI 产品经理", "深圳"),
          hit("tencent-guangzhou", "腾讯", "商业化产品经理", "广州"),
          hit("bytedance-beijing", "字节跳动", "商业化产品经理", "北京"),
          { ...hit("ats-shenzhen", "Acme", "AI 产品经理", "Shenzhen"), source: "ats" },
          { ...hit("ats-hong-kong", "Acme HK", "AI 产品经理", "Hong Kong, China"), source: "ats" },
          { ...hit("openai-sf", "OpenAI", "Product Manager", "San Francisco"), source: "ats", lang: "en" },
        ],
      },
    });
    localStorage.setItem("gr_workspace", workspace);
    localStorage.setItem("gr_workspace_local_preview", workspace);
  });
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector("[data-job-result]").catch(async (error) => {
    if (process.env.GR_DEBUG) {
      console.log(await page.evaluate(() => ({
        workspace: localStorage.getItem("gr_workspace"),
        body: document.body.textContent?.slice(0, 800),
      })));
    }
    throw error;
  });
}

async function clickOption(pane, label) {
  await page.waitForFunction(
    (paneClass, text) => [...document.querySelectorAll(`${paneClass} .job-location-option`)]
      .some((element) => element.textContent?.includes(text)),
    {},
    pane,
    label,
  );
  await page.evaluate((paneClass, text) => {
    const option = [...document.querySelectorAll(`${paneClass} .job-location-option`)]
      .find((element) => element.textContent?.includes(text));
    if (!(option instanceof HTMLElement)) throw new Error(`Missing location option: ${text}`);
    option.click();
  }, pane, label);
}

async function chooseShenzhen(scope = "") {
  await page.type(`${scope}.is-country .job-location-search input`, "中国");
  await clickOption(`${scope}.is-country`, "中国大陆");
  await clickOption(`${scope}.is-region`, "广东省");
  await clickOption(`${scope}.is-city`, "深圳市");
}

try {
  console.log("\n岗位地点目录·桌面 1280×720");
  await boot(1280, 720);
  await seedResults();
  await page.click(".disc-location-trigger");
  await page.waitForSelector(".job-location-popover");
  await chooseShenzhen();
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 180));
  const desktop = await page.evaluate(() => {
    const popover = document.querySelector(".job-location-popover")?.getBoundingClientRect();
    const option = document.querySelector(".job-location-option")?.getBoundingClientRect();
    const search = document.querySelector(".job-location-search")?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      popoverBottom: popover?.bottom ?? Infinity,
      popoverWidth: popover?.width ?? 0,
      visiblePanes: [...document.querySelectorAll(".job-location-pane")]
        .filter((element) => getComputedStyle(element).display !== "none").length,
      optionHeight: option?.height ?? 0,
      searchHeight: search?.height ?? 0,
      path: document.querySelector(".job-location-current strong")?.textContent?.trim() ?? "",
    };
  });
  if (process.env.GR_DEBUG) console.log(desktop);
  check(desktop.overflow <= 1 && desktop.popoverBottom <= 708, "页面无横向溢出，完成操作在短屏内可见");
  check(desktop.visiblePanes === 3 && desktop.popoverWidth >= 700, "国家、省州、城市三列稳定展开");
  check(desktop.optionHeight >= 44 && desktop.searchHeight >= 40, "选项与搜索区达到桌面交互高度");
  check(desktop.path === "中国大陆 / 广东省 / 深圳市", "完整地点路径清晰可核");
  await page.screenshot({ path: join(shotDir, "discover-location-desktop-1280x720.png") });
  await page.click(".job-location-actions .btn-primary");
  check((await page.$eval(".disc-location-trigger", (element) => element.textContent?.trim()))?.includes("深圳市"), "确认后回写工作地点");
  const filteredRows = await page.$$eval("[data-job-result]", (rows) => rows.map((row) => row.textContent ?? ""));
  if (process.env.GR_DEBUG) console.log({ filteredRows });
  check(
    filteredRows.length === 2
      && filteredRows.some((row) => row.includes("腾讯"))
      && filteredRows.some((row) => row.includes("Acme"))
      && filteredRows.every((row) => !row.includes("字节跳动") && !row.includes("Acme HK")),
    "结构化城市选择真正过滤不同来源的现有岗位结果",
  );

  await page.click(".disc-location-trigger");
  await page.waitForSelector(".job-location-popover");
  await page.waitForFunction(() =>
    document.querySelector(".is-city .job-location-option.is-selected")?.textContent?.includes("深圳市"),
  );
  check(
    (await page.$eval(".job-location-current strong", (element) => element.textContent?.trim())) === "中国大陆 / 广东省 / 深圳市",
    "关闭后重新打开会恢复到已选城市",
  );
  await clickOption(".is-region", "广东省");
  await page.waitForSelector(".is-city .job-location-option.is-scope");
  await page.click(".is-city .job-location-option.is-scope");
  await page.click(".job-location-actions .btn-primary");
  const provinceRows = await page.$$eval("[data-job-result]", (rows) => rows.map((row) => row.textContent ?? ""));
  if (process.env.GR_DEBUG) console.log({ provinceRows });
  check(
    provinceRows.length === 3
      && provinceRows.some((row) => row.includes("广州"))
      && provinceRows.some((row) => row.includes("Shenzhen"))
      && provinceRows.every((row) => !row.includes("北京") && !row.includes("Acme HK")),
    "只选广东省会覆盖下级城市且不混入其他省份",
  );

  await page.click(".disc-location-trigger");
  await page.waitForSelector(".job-location-popover");
  await clickOption(".is-country", "中国大陆");
  await page.waitForSelector(".is-region .job-location-option.is-scope");
  await page.click(".is-region .job-location-option.is-scope");
  await page.click(".job-location-actions .btn-primary");
  const mainlandRows = await page.$$eval("[data-job-result]", (rows) => rows.map((row) => row.textContent ?? ""));
  if (process.env.GR_DEBUG) console.log({ mainlandRows });
  check(
    mainlandRows.length === 4
      && mainlandRows.some((row) => row.includes("Shenzhen"))
      && mainlandRows.every((row) => !row.includes("Acme HK") && !row.includes("San Francisco")),
    "只选中国大陆覆盖城市写法并排除港澳台独立地区",
  );

  console.log("\n岗位地点目录·桌面键盘闭环");
  await boot(1280, 720);
  await page.focus(".disc-location-trigger");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".job-location-popover");
  await page.keyboard.type("中国大陆");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.matches(".is-region .job-location-search input"));
  await page.keyboard.type("guangdong");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.matches(".is-city .job-location-search input"));
  await page.keyboard.type("shenzhen");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.matches(".job-location-actions .btn-primary"));
  if (process.env.GR_DEBUG) {
    console.log(await page.evaluate(() => ({
      active: document.activeElement?.outerHTML?.slice(0, 300),
      path: document.querySelector(".job-location-current strong")?.textContent?.trim(),
    })));
  }
  check(
    await page.$eval(".job-location-actions .btn-primary", (element) => element === document.activeElement),
    "键盘选择城市后焦点进入完成操作",
  );
  await page.keyboard.press("Enter");
  check(
    (await page.$eval(".disc-location-trigger", (element) => element.textContent?.trim()))?.includes("深圳市"),
    "键盘可用拼音独立完成国家、省州、城市选择",
  );

  console.log("\n岗位地点目录·平板 768×1024");
  await boot(768, 1024);
  await page.click(".disc-location-trigger");
  await page.waitForSelector(".job-location-popover");
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 180));
  const tablet = await page.$eval(".job-location-popover", (element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width };
  });
  if (process.env.GR_DEBUG) console.log(tablet);
  check(tablet.left >= 64 && tablet.right <= 752 && tablet.bottom <= 1008, "弹层在平板视口内避开侧栏并保留安全边距");
  check(tablet.width >= 660, "平板仍保留高效的三列目录");
  await page.screenshot({ path: join(shotDir, "discover-location-tablet-768x1024.png") });

  console.log("\n岗位地点目录·横屏 844×390");
  await boot(844, 390);
  await page.click(".disc-location-trigger");
  await page.waitForSelector(".job-location-sheet");
  const landscape = await page.evaluate(() => {
    const sheet = document.querySelector(".job-location-sheet")?.getBoundingClientRect();
    const footer = document.querySelector(".job-location-sheet .job-location-footer")?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      width: sheet?.width ?? 0,
      bottom: sheet?.bottom ?? 0,
      footerBottom: footer?.bottom ?? Infinity,
      visiblePanes: [...document.querySelectorAll(".job-location-sheet .job-location-pane")]
        .filter((element) => getComputedStyle(element).display !== "none").length,
    };
  });
  check(landscape.overflow <= 1 && landscape.width <= 560 && Math.abs(landscape.bottom - 390) <= 1, "844×390 横屏改用居中紧凑面板且无溢出");
  check(landscape.visiblePanes === 1 && landscape.footerBottom <= 390, "矮屏仍能看到单列目录与底部操作");
  await page.screenshot({ path: join(shotDir, "discover-location-landscape-844x390.png") });

  console.log("\n岗位地点目录·小屏横屏 667×375");
  await boot(667, 375);
  await page.click(".disc-filter-trigger");
  await page.waitForSelector(".disc-filter-sheet");
  await page.click(".disc-filter-sheet .disc-location-trigger");
  await page.waitForSelector(".job-location-sheet");
  const shortLandscape = await page.evaluate(() => {
    const sheet = document.querySelector(".job-location-sheet")?.getBoundingClientRect();
    const list = document.querySelector(".job-location-sheet .job-location-list")?.getBoundingClientRect();
    const footer = document.querySelector(".job-location-sheet .job-location-footer")?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sheetBottom: sheet?.bottom ?? Infinity,
      listHeight: list?.height ?? 0,
      footerBottom: footer?.bottom ?? Infinity,
    };
  });
  check(
    shortLandscape.overflow <= 1
      && Math.abs(shortLandscape.sheetBottom - 375) <= 1
      && shortLandscape.listHeight >= 72
      && shortLandscape.footerBottom <= 375,
    "667×375 小屏横屏仍保留可滚动列表和完整操作区",
  );
  await page.screenshot({ path: join(shotDir, "discover-location-landscape-667x375.png") });

  console.log("\n岗位地点目录·手机 390×844");
  await boot(390, 844);
  await page.click(".disc-filter-trigger");
  await page.waitForSelector(".disc-filter-sheet");
  await page.click(".disc-filter-sheet .disc-location-trigger");
  await page.waitForSelector(".job-location-sheet");
  await chooseShenzhen(".job-location-sheet ");
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 220));
  const mobile = await page.evaluate(() => {
    const sheet = document.querySelector(".job-location-sheet")?.getBoundingClientRect();
    const footer = document.querySelector(".job-location-sheet .job-location-footer")?.getBoundingClientRect();
    const option = document.querySelector(".job-location-sheet .is-city .job-location-option")?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      width: sheet?.width ?? 0,
      bottom: sheet?.bottom ?? 0,
      footerBottom: footer?.bottom ?? Infinity,
      visiblePanes: [...document.querySelectorAll(".job-location-sheet .job-location-pane")]
        .filter((element) => getComputedStyle(element).display !== "none").length,
      optionHeight: option?.height ?? 0,
      path: document.querySelector(".job-location-current strong")?.textContent?.trim() ?? "",
    };
  });
  if (process.env.GR_DEBUG) console.log(mobile);
  check(mobile.overflow <= 1 && mobile.width === 390 && Math.abs(mobile.bottom - 844) <= 1, "手机面板全宽吸底且无横向溢出");
  check(mobile.visiblePanes === 1 && mobile.optionHeight >= 48, "手机使用单列递进，选项满足 48px 触控高度");
  check(mobile.footerBottom <= 844 && mobile.path.endsWith("深圳市"), "完成操作不被安全区遮挡，选择路径完整");
  await page.screenshot({ path: join(shotDir, "discover-location-mobile-390x844.png") });
  await page.click(".job-location-sheet .job-location-actions .btn-primary");
  await page.waitForSelector(".job-location-sheet", { hidden: true });
  check((await page.$eval(".disc-filter-sheet .disc-location-trigger", (element) => element.textContent?.trim()))?.includes("深圳市"), "手机确认后回到筛选面板并保留地点");
  await page.click(".disc-filter-sheet .disc-location-trigger");
  await page.waitForSelector(".job-location-sheet");
  await page.waitForFunction(() =>
    document.querySelector(".job-location-sheet")?.querySelector(".is-city .job-location-option.is-selected")?.textContent?.includes("深圳市"),
  );
  check(
    await page.$eval(".job-location-sheet .job-location-panel", (element) => element.getAttribute("data-level") === "city"),
    "手机重新打开会回到已选城市层级而不是重置",
  );

  if (process.env.GR_DEBUG && runtimeErrors.length) console.log({ runtimeErrors });
  check(runtimeErrors.length === 0, "五档视口无页面运行错误");
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n岗位地点目录验收失败：${failures.length}/${checks}`);
  process.exit(1);
}

console.log(`\n岗位地点目录验收通过：${checks}/${checks}`);
console.log(`  截图：${shotDir}/discover-location-desktop-1280x720.png`);
console.log(`  截图：${shotDir}/discover-location-tablet-768x1024.png`);
console.log(`  截图：${shotDir}/discover-location-landscape-844x390.png`);
console.log(`  截图：${shotDir}/discover-location-landscape-667x375.png`);
console.log(`  截图：${shotDir}/discover-location-mobile-390x844.png`);
