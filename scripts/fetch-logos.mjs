#!/usr/bin/env node
/* Download candidate company logos for manual visual review.
 * Candidates stay in .logo-candidates and NEVER become public or enter the runtime index automatically.
 * Review at actual display size and 3x density, record source/native dimensions and SHA256 in
 * config/company-logo-quality.json, copy approved bytes to public/logos, then run
 * node scripts/check-company-logos.mjs --write. Runtime always stays local-only.
 * Usage: node scripts/fetch-logos.mjs [--force|--retry]
 */
import { MIN_LOGO_NATIVE_PX, logoResizeArgs } from "./lib/company-logo-quality.mjs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, existsSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "app-v2/src/lib/company-domains.ts");
/* 站点图标那份清单（招聘站、招聘系统、代码托管、内容站）。和公司表分开的理由见
   site-domains.ts 顶部：那张表回答「公司的域名」，有意排除了招聘系统；这一份回答
   「站点长什么样」，正文里的链接就落在那些站上。两份都要随包发图。 */
const SITE_SRC = join(ROOT, "app-v2/src/lib/site-domains.ts");
const OUT_DIR = join(ROOT, ".logo-candidates");
const QUALITY = join(ROOT, "config/company-logo-quality.json");
const TMP = join(ROOT, ".logo-tmp");
/* 公开源拿不到图的公司，图手工放在这里，见那个目录的 README。 */
const CURATED = join(ROOT, "app-v2/logos-curated");
const FORCE = process.argv.includes("--force");
/* 上一轮记下「四个源都没有」的域名默认不再探。加 --retry 或 --force 才重探一遍。 */
const RETRY = FORCE || process.argv.includes("--retry");

/** Native long edge must support 40px at 3x density. Visual review still rejects pre-upscaled sources. */
const MIN_PX = MIN_LOGO_NATIVE_PX;
/** 同时抓几个域名。三个源 × 并发，太高会被源限流。 */
const CONCURRENCY = 6;

/* ---- 占位图：三个源都不会说「没有」 -------------------------------------------
   找不到图标时它们不返回 404，而是自己画一张给你：icon.horse 给 256 像素的灰底大写
   字母（按域名首字打的），DuckDuckGo 给一张 48 像素的灰色箭头，谷歌给 16 像素的地球。
   三张都是正经 PNG，尺寸还往往比真图标大——「按像素挑最大的」必然挑中它们。

   2026.08.21 查出库里 382 张有 83 张是这么来的（美团、京东、蚂蚁集团、中金公司、
   OpenAI……）。界面上看着跟取不到图一样，可它确实是一张图，安全回落那条路根本走不到，
   用户看到的就是一排灰字母。

   占位图的字节是固定的：同一个首字母，icon.horse 每次给的是同一张；另两张跟域名无关。
   所以开抓之前先拿一批不存在的域名探一遍，把指纹记下来，抓到一样的就当没抓到。
   **指纹是现探的，不写死**——源哪天换了模板，重跑一次自己就跟上。 */

function md5(file) {
  return createHash("md5").update(readFileSync(file)).digest("hex");
}

/** 探占位图用的域名：肯定注册不到，首字母可控。 */
const nope = (c) => `${c}zzqq-nope-xyz9.com`;

/** 源原样给的占位图。抓到这些字节就当这个源没有图。 */
const PH_RAW = new Set();
/** 占位图存成产物之后的样子。用它认出库里以前存下的占位图，重跑时自己换掉。 */
const PH_OUT = new Set();

/**
 * 学一遍占位图。首字母清单从待抓域名里来，只探用得上的那些。
 *
 * 探不到就停下，不接着抓：这一步失败意味着拦不住占位图，而抓完之后库里多出来的
 * 灰字母没人会一张张点开看。
 */
function learnPlaceholders(chars) {
  const jobs = [
    ...chars.map((c) => [`ih-${c}`, `https://icon.horse/icon/${nope(c)}`]),
    ["ddg", `https://icons.duckduckgo.com/ip3/${nope("a")}.ico`],
    ["goog", `https://www.google.com/s2/favicons?domain=${nope("a")}&sz=256`],
  ];
  const failed = [];
  for (const [tag, url] of jobs) {
    const tmp = join(TMP, `ph.${tag}`);
    let ok = false;
    /* icon.horse 探快了会回一段 HTML，给两次重试 */
    for (let i = 0; i < 3 && !ok; i++) ok = fetchTo(url, tmp) && widthOf(tmp) > 0;
    if (!ok) {
      failed.push(tag);
      continue;
    }
    PH_RAW.add(md5(tmp));
    const out = join(TMP, `ph.${tag}.out`);
    if (toPng(tmp, out)) PH_OUT.add(md5(out));
  }
  if (failed.length) {
    console.error(`占位图指纹没探到（${failed.join(", ")}）。继续抓会把灰字母存进库里，停。`);
    process.exit(1);
  }
  console.log(`占位图指纹 ${PH_RAW.size} 种`);
}

/* ---- 域名清单：从那两份 TS 里读，不另存一份，免得两处对不上 ---------------- */
function domains() {
  const text = readFileSync(SRC, "utf8");
  const body = text.match(/BY_NAME[^=]*=\s*\{([\s\S]*?)\n\};/)?.[1];
  if (!body) {
    console.error("读不出 BY_NAME —— company-domains.ts 的写法变了？");
    process.exit(1);
  }
  const found = [...body.matchAll(/:\s*"([a-z0-9.\-]+\.[a-z]{2,})"/gi)].map((m) => m[1]);

  const siteText = readFileSync(SITE_SRC, "utf8");
  const siteBody = siteText.match(/SITE_DOMAINS[^=]*=\s*\[([\s\S]*?)\n\];/)?.[1];
  if (!siteBody) {
    console.error("读不出 SITE_DOMAINS —— site-domains.ts 的写法变了？");
    process.exit(1);
  }
  const sites = [...siteBody.matchAll(/"([a-z0-9.\-]+\.[a-z]{2,})"/gi)].map((m) => m[1]);

  return [...new Set([...found, ...sites])].sort();
}

/* 取图源。仅此离线候选下载脚本访问第三方；后面四个是站点自己那份：apple-touch-icon 是给
   手机桌面准备的大图标，多数站点根目录没有，但有的时候它比前三个都大（实测 Intel 48、
   eBay 60，而那两家在前三个源里只有 16）；favicon.ico 里常常压着 32 到 128 的多尺寸，
   第三方服务转手时只取了最小那一张（顺丰在三个服务里都只有 16，它自己站上是 64；
   鼎晖投资是 128）。带 www 的那两条要单独试——不少中文站点裸域名直接 404 或者跳转失败。
   抓库是离线跑的，多探几个不占用户时间。 */
const sources = (d) => [
  `https://www.google.com/s2/favicons?domain=${d}&sz=256`,
  `https://icon.horse/icon/${d}`,
  `https://icons.duckduckgo.com/ip3/${d}.ico`,
  `https://${d}/apple-touch-icon.png`,
  `https://www.${d}/apple-touch-icon.png`,
  `https://${d}/favicon.ico`,
  `https://www.${d}/favicon.ico`,
];

/* 装成浏览器。不少站点对没有 User-Agent 的请求直接回 403——顺丰的 64 像素图标就是
   这么被挡住的，加上这个头同一条地址就通了。 */
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

function fetchTo(url, file) {
  try {
    execFileSync("curl", ["-sL", "--max-time", "25", "-A", UA, "-o", file, url], { stdio: "ignore" });
    return existsSync(file);
  } catch {
    return false;
  }
}

/** 真实像素宽。读不出来（不是图、下成了一段 HTML）就是 0。 */
function widthOf(file) {
  try {
    const out = execFileSync("sips", ["-g", "pixelWidth", file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return parseInt(out.match(/pixelWidth:\s*(\d+)/)?.[1] ?? "0", 10) || 0;
  } catch {
    return 0;
  }
}

function toPng(from, to) {
  try {
    execFileSync("sips", ["-s", "format", "png", ...logoResizeArgs(widthOf(from)), from, "--out", to], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    return existsSync(to);
  } catch {
    return false;
  }
}

async function grab(domain, knownMiss) {
  const out = join(OUT_DIR, `${domain}.png`);
  /* 历史手工源也只生成待审核候选，不能直接发布。 */
  const hand = join(CURATED, `${domain}.png`);
  if (existsSync(hand)) {
    const ok = widthOf(hand) >= MIN_PX && toPng(hand, out);
    return { domain, px: widthOf(hand), source: `logos-curated/${domain}.png`, ok, hand: true };
  }
  /* 上一轮确认过四个源都只有占位图的，默认不再探——那是 4 次连接换一个已知答案。 */
  if (knownMiss && !RETRY) return { domain, px: 0, ok: false, skipped: true };
  /* 已经有图的跳过——但以前存下的占位图要认出来，重抓一次。 */
  if (!FORCE && existsSync(out)) {
    if (!PH_OUT.has(md5(out))) return { domain, px: widthOf(out), skipped: true };
    rmSync(out, { force: true });
  }

  let best = null;
  let bestPx = 0;
  let source = "";
  sources(domain).forEach((url, i) => {
    const tmp = join(TMP, `${domain}.${i}`);
    if (!fetchTo(url, tmp)) return;
    /* 占位图当这个源没有图。它比真图标大，不拦住就一定是它顶上去。 */
    if (PH_RAW.has(md5(tmp))) return;
    const px = widthOf(tmp);
    if (px > bestPx) {
      bestPx = px;
      best = tmp;
      source = url;
    }
  });

  if (!best || bestPx < MIN_PX) return { domain, px: bestPx, ok: false };
  /* 只缩不放：源图比目标尺寸小的时候放大只会更糊，原样存着，
     界面按 CSS 尺寸画，浏览器缩放比这里插值好。 */
  const ok = toPng(best, out);
  return { domain, px: bestPx, source, ok };
}

/** 上一版清单里记下的「四个源都没有真图标」。读不出来就当空的，最多多探一轮。 */
function prevNoLogo() {
  try {
    return JSON.parse(readFileSync(QUALITY, "utf8")).rejected.map((entry) => entry.asset.replace(/\.(png|svg)$/, ""));
  } catch {
    return [];
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });

  const list = domains();
  const known = new Set(RETRY ? [] : prevNoLogo());
  learnPlaceholders([...new Set(list.map((d) => d[0]))].sort());
  console.log(`域名 ${list.length} 个，开始抓（并发 ${CONCURRENCY}${FORCE ? "，全部重抓" : "，已有的跳过"}）`);

  const results = [];
  for (let i = 0; i < list.length; i += CONCURRENCY) {
    const batch = list.slice(i, i + CONCURRENCY);
    results.push(...(await Promise.all(batch.map((d) => grab(d, known.has(d))))));
    process.stdout.write(`\r  ${Math.min(i + CONCURRENCY, list.length)}/${list.length}`);
  }
  process.stdout.write("\n");
  rmSync(TMP, { recursive: true, force: true });

  const have = readdirSync(OUT_DIR)
    .filter((f) => f.endsWith(".png"))
    .map((f) => f.replace(/\.png$/, ""))
    .sort();
  const failed = results.filter((r) => r.ok === false);
  const missed = failed.map((r) => `${r.domain}(${r.px})`);
  /* 这一轮确认过「四个源都没有真图标」的域名。不重抓整库时保留上一版的记录，
     免得每次都白探一遍；已经抓到图的和名单里删掉的都清出去。 */
  const noLogo = [...new Set([...(RETRY ? [] : prevNoLogo()), ...failed.map((r) => r.domain)])]
    .filter((d) => !have.includes(d) && list.includes(d))
    .sort();

  writeFileSync(join(OUT_DIR, "download-report.json"), JSON.stringify({ results, noLogo }, null, 2));

  const hands = results.filter((r) => r.hand);
  console.log(`\n待人工审核候选 ${have.length} 个 → .logo-candidates/（未发布）`);
  if (hands.length) console.log(`其中手工补的 ${hands.length} 个：${hands.map((r) => r.domain).join(", ")}`);
  if (missed.length) {
    console.log(`没抓到（只有占位图，前端回落统一组织标）${missed.length} 个：\n  ${missed.join(", ")}`);
  }
}

await main();
