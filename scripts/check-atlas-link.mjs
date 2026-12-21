#!/usr/bin/env node
/* 作战室 → 岗位地图这条跳转的卡口。
 *
 * 病症（用户原话）：「跳转行业地图竟然是直接跳到整个界面的，不应该定位到具体对应的
 * 岗位吗？」原因是 atlasHref 发的是 `?ind=<图 id>&slot=<环节 id>`，而岗位地图那一屏
 * 只认 `?role=`——拿到 ind 的唯一动作是把它从地址栏擦掉。于是点「打开这张运转图」的人
 * 一直落在整张图的首页上，什么都没选中，等于没跳。
 *
 * 这个脚本钉四件事：
 *   1) 认定过岗位的（有 atlasRoleId）：`?role=<id>&on=map` 必须落在运转图那一面，
 *      并且图上真的有一个席位是选中态（.mv-node.is-sel）。
 *   2) ⌘K 那条老路（只有 `?role=`）行为不变：打开这个岗位的职级详情（.axp-is-full）。
 *   3) 还没认定岗位的：`?q=<招聘标题>` 落在这个名字搜出来的候选上（.axp-qline +
 *      至少一张 .axp-rc）；名字搜不到时那行说明必须改口，不许写着「找到这些岗位」
 *      配一片空白。
 *   4) 源码层：作战室里不许再出现光跳 `/app/atlas` 的写法，atlasHref 里不许再出现
 *      `?ind=`，也不许有「拿第一个猜测直接写进机会」的自动认定——那条纪律写在
 *      lib/atlas-link.ts 开头，按名字自动匹配试过，「算法工程师」被认成金融科技岗。
 *
 * 跑法：node scripts/check-atlas-link.mjs [--base http://localhost:5347]
 * 浏览器：优先接管常驻那个（CHROME_WS / 127.0.0.1:9222），接不上才自己起。
 */
import { get as httpGet } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const BASE = arg("--base") ?? "http://localhost:5347";

/* 拿来做样本的目录岗位：SEAT_CAT 里显式挂了席位的那一个（消费/零售那张图的商品企划）。
   显式挂席位的岗位一定解析得出座位，所以它是「落在图上」这条断言的稳定样本。
   这个 id 从数据里挑，不由脚本猜——挂错了下面第一条就会红。 */
const SAMPLE_ROLE = "cons-merch";
/** 目录里真有的岗位名（搜得到）。 */
const SAMPLE_TITLE = "前端开发工程师";
/** 目录里不可能有的名字：那一行说明必须改口。 */
const NONSENSE_TITLE = "不存在的岗位名甲乙丙";

const fails = [];

/* ------------------------------------------------------------ 源码层四条 --- */
{
  const room = await readFile(join(ROOT, "app-v2/src/screens/OpportunityRoom.tsx"), "utf8");
  const lib = await readFile(join(ROOT, "app-v2/src/lib/atlas-link.ts"), "utf8");

  /* 光跳地图首页 = 把人丢在九百多个岗位的门口。两条路都得带东西过去：
     认过的带 role，没认过的带招聘标题。 */
  if (/nav\(\s*["'`]\/app\/atlas["'`]\s*\)/.test(room)) {
    fails.push(
      "作战室里还有 nav(\"/app/atlas\")：跳岗位地图必须带上定位——" +
        "认定过岗位的用 atlasHref(link)，还没认定的用 atlasSearchHref(o.role)"
    );
  }
  /* 老的那套参数：岗位地图那一屏从来没认过 ind/slot，发过去等于没定位 */
  const href = lib.slice(lib.indexOf("export function atlasHref"));
  if (/[?&]ind=/.test(href)) {
    fails.push("atlasHref 又在发 ?ind=：岗位地图只认 ?role=，ind 会被直接擦掉，点过去落在整图首页");
  }
  if (!/[?&]role=/.test(href) || !/on=map/.test(href)) {
    fails.push("atlasHref 必须发 ?role=<目录岗位 id>&on=map，否则落地那一面不会选中席位");
  }
  /* 不替用户认定岗位：猜出来的候选只能摆出来等他点，不许直接写进机会 */
  if (/atlasRoleId:\s*(guesses|guess(es)?\[0\]|g\.role\.id\s*\}\s*\)\s*;?\s*\/\/\s*auto)/.test(room)) {
    fails.push("作战室在自动认定岗位：猜出来的候选必须由用户点一下，见 lib/atlas-link.ts 开头那条纪律");
  }
  if (!room.includes("atlasSearchHref(o.role, o.id)")) {
    fails.push("作战室没有把岗位名和机会 id 一起带去岗位地图：选中后无法写回原机会");
  }
  if (!lib.includes('semantic.push("大模型算法工程师"')) {
    fails.push("Agent/智能体岗位仍没有大模型与机器学习邻近词，候选会被字面过滤全部扔掉");
  }
}

/* -------------------------------------------------------------- 浏览器层 --- */
function probeWs(url) {
  return new Promise((done) => {
    const rq = httpGet(url + "/json/version", { timeout: 1500 }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => {
        try {
          done(JSON.parse(b).webSocketDebuggerUrl ?? null);
        } catch {
          done(null);
        }
      });
    });
    rq.on("error", () => done(null));
    rq.on("timeout", () => {
      rq.destroy();
      done(null);
    });
  });
}
function chromePath() {
  const cands = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = cands.find((p) => existsSync(p));
  if (!hit) {
    console.error("找不到可用的 Chrome。装一个，或用 CHROME_PATH 指到可执行文件。");
    process.exit(2);
  }
  return hit;
}

const wsUrl = process.env.CI ? null : await probeWs(process.env.CHROME_WS || "http://127.0.0.1:9222");
const browser = wsUrl
  ? await puppeteer.connect({ browserWSEndpoint: wsUrl, defaultViewport: null })
  : await puppeteer.launch({
      executablePath: chromePath(),
      headless: "new",
      pipe: true,
      args: ["--font-render-hinting=none", ...(process.env.CI ? ["--no-sandbox", "--disable-dev-shm-usage"] : [])],
    });
/* 自己一份浏览上下文：同一个常驻浏览器上还有别的会话在跑，共用一份本机存储的话
   谁清一次谁就把对方的状态抹掉。 */
const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

async function land(url) {
  await page.goto(BASE + url, { waitUntil: "networkidle2", timeout: 45000 });
  /* 图要等布局算完、席位画上去。运转图第一帧只有骨架 */
  await new Promise((r) => setTimeout(r, 1400));
  return page.evaluate(() => ({
    onFlow: !!document.querySelector(".axp-content.is-flow .mv-scroll"),
    seatSel: !!document.querySelector(".mv-node.is-sel"),
    full: !!document.querySelector(".axp-is-full"),
    qline: document.querySelector(".axp-qline")?.textContent?.trim() ?? null,
    cards: document.querySelectorAll(".axp-rc").length,
    /* 地址栏里的参数用完就该擦掉：留着的话刷新一次又跳一次，回退键也会被它绑住 */
    search: location.search,
    context: !!document.querySelector(".atlas-opp-context"),
  }));
}

try {
  /* 1) 认定过岗位的：落在图上并选中席位 */
  const a = await land(`/app/atlas?role=${encodeURIComponent(SAMPLE_ROLE)}&on=map`);
  if (!a.onFlow) fails.push(`?role=${SAMPLE_ROLE}&on=map 没落在运转图那一面`);
  if (!a.seatSel) fails.push(`?role=${SAMPLE_ROLE}&on=map 落地了但图上没有选中的席位——等于没定位到岗位`);
  if (a.search) fails.push(`?role=&on=map 用完没把地址栏参数擦掉（还剩 ${a.search}）`);
  const semantic = await page.evaluate(async () => {
    const { guessRoles } = await import("/src/lib/atlas-link.ts");
    return guessRoles("智能体（Agent）算法工程师").map((g) => g.role.name.zh);
  });
  if (!semantic.length || !semantic.some((name) => /大模型|机器学习|AI|人工智能/i.test(name))) {
    fails.push(`“智能体（Agent）算法工程师”没有得到邻近算法岗位：${semantic.join("、") || "空"}`);
  }

  /* 2) ⌘K 那条老路不变：打开职级详情 */
  const b = await land(`/app/atlas?role=${encodeURIComponent(SAMPLE_ROLE)}`);
  if (!b.full) fails.push(`?role=${SAMPLE_ROLE}（不带 on=map）应打开这个岗位的职级详情`);

  /* 3) 还没认定岗位的：带着标题落在搜索结果上 */
  const c = await land(`/app/atlas?q=${encodeURIComponent(SAMPLE_TITLE)}`);
  if (!c.qline) fails.push(`?q=${SAMPLE_TITLE} 落地没有那行搜索说明（.axp-qline）`);
  if (!c.cards) fails.push(`?q=${SAMPLE_TITLE} 一个候选都没列出来（.axp-rc 为 0）`);
  if (c.qline && !c.qline.includes(SAMPLE_TITLE)) {
    fails.push(`那行说明里没写他搜的是什么（「${c.qline}」）：不写就像目录里只有这几个岗位`);
  }
  if (c.search) fails.push(`?q= 用完没把地址栏参数擦掉（还剩 ${c.search}）`);

  /* 4) 搜不到时那行必须改口 */
  const d = await land(`/app/atlas?q=${encodeURIComponent(NONSENSE_TITLE)}`);
  if (d.cards) fails.push(`?q=${NONSENSE_TITLE} 竟然搜出了候选，样本词得换一个真的搜不到的`);
  if (!d.qline || /找到这些岗位|Roles matching/.test(d.qline)) {
    fails.push(`一条都没搜到时那行还写着「找到这些岗位」（「${d.qline}」）：配一片空白比说没找到更像界面坏了`);
  }

  /* 5) 从机会进来：上下文不能被 q 消费掉，选择岗位后要有明确的关联返回动作 */
  const e = await land(`/app/atlas?q=${encodeURIComponent(SAMPLE_TITLE)}&opp=databricks-mosaic-pm`);
  if (!e.context) fails.push("带 opp= 进入岗位地图后没有显示当前机会与写回入口");
  if (!e.search.includes("opp=databricks-mosaic-pm")) fails.push("岗位搜索参数消费后把机会返回上下文一起擦掉了");
} finally {
  await page.close().catch(() => {});
  await ctx.close().catch(() => {});
  if (wsUrl) browser.disconnect();
  else await browser.close();
}

if (fails.length) {
  console.error(`跳转岗位地图这条卡口没过，${fails.length} 处：\n`);
  for (const f of fails) console.error("  · " + f);
  console.error("\n改完再跑一遍。定位只对他确认过的那条直接跳，猜出来的候选仍要他点一下。");
  process.exit(1);
}
console.log("跳转岗位地图这条通过：认定过的落在图上并选中席位、⌘K 那条不变、没认定的带着标题落在候选上。");
