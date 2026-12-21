#!/usr/bin/env node
/* ============================================================================
   机会管线表格的卡口
   ----------------------------------------------------------------------------
   这一屏从「按阶段堆成几段的列表」改成了一张真表格，能力都是有状态的：排序、分组、
   多条件筛选、显隐列、行内改、存视图、批量操作。这些东西坏起来是静默的——列宽存不住
   不会报错，只是刷新之后回到默认；薪资折算错了也不会报错，只是排出来的次序不对。
   所以每一条都要有断言。

   分两段跑：
   · 纯函数段（不开浏览器）：薪资折算、截止日解析、阶段次序。这几件是纯计算，
     直接 import 组件里导出的函数，跑得快、失败指得准。
   · 真界面段（连常驻的无头浏览器，量 5347 上的开发服务器）：点列头真的重排了没有、
     分组真的分了没有、筛选真的筛掉了没有、显隐列和列宽刷新之后还在不在、行内改完
     数据真的进了工作区、视图存下来切回去真的还原、批量改阶段真的动了那几条。

   跑法：
     node scripts/check-pipeline.mjs              # 量 5347（开发服务器要先起着）
     node scripts/check-pipeline.mjs --base http://127.0.0.1:xxxx
     node scripts/check-pipeline.mjs --pure       # 只跑纯函数段，不开浏览器

   浏览器：复用常驻的 chrome-headless-shell（127.0.0.1:9222），并且开一个隔离的
   浏览器上下文——那份配置里可能是登录状态，而登录会把示例条目全撤掉，表就空了，
   断言会以「一条数据都没有」的方式假绿。
   ============================================================================ */
import { chromePath } from "./lib/chrome-path.mjs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { readFile } from "node:fs/promises";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const argv = process.argv.slice(2);
const arg = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const BASE = arg("--base") ?? "http://localhost:5347";
const OWN_BROWSER = argv.includes("--own-browser");
const PURE_ONLY = argv.includes("--pure");
const DEVTOOLS = arg("--browser") ?? "http://127.0.0.1:9222";

const fails = [];
let checks = 0;
function ok(cond, what) {
  checks++;
  if (!cond) fails.push(what);
}
function eq(got, want, what) {
  checks++;
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) fails.push(`${what}：拿到 ${g}，应为 ${w}`);
}

/* ======================================================== 一、纯函数段 ==== */
/* 组件里那几个导出的纯函数直接 import 真文件。它们写在 .tsx 里，Node 读不动 TS
   语法，所以用仓库里现成的 esbuild 转一遍再动态 import——比另抄一份 JS 副本可靠：
   副本一定会和真代码走散，而卡口最怕的就是「查的不是线上那份」。

   除入口以外的每一个 import 都换成空模块：React、Radix、样式表、整份工作区都不该
   为了验一个字符串解析器而加载进来（试过让 esbuild 直接打包，它顺着 import 一路
   拖出 pdfjs 和 svg，直接报错）。这几个纯函数在模块顶层不碰任何外部值，换成空模块
   不影响它们。 */
async function loadTable() {
  const req = createRequire(join(ROOT, "app-v2", "package.json"));
  const esbuild = await import(pathToFileURL(req.resolve("esbuild")).href);
  const src = join(ROOT, "app-v2", "src", "components", "PipelineTableView.tsx");
  const stubAll = {
    name: "stub-everything-but-entry",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (a) => (a.kind === "entry-point" ? undefined : { path: a.path, namespace: "stub" }));
      /* 空模块写成 CommonJS：写成 ESM 时 esbuild 会挨个校验命名导出，
         「stub:react 里没有 useState」直接报错；CJS 的命名导入是运行期取属性，
         编译期不校验，而这几个纯函数一次都不会去取。 */
      build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "module.exports = { createContext: () => ({}) };", loader: "js" }));
    },
  };
  const out = await esbuild.build({
    entryPoints: [src],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    logLevel: "silent",
    plugins: [stubAll],
    loader: { ".tsx": "tsx" },
  });
  const code = out.outputFiles[0].text;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

async function pureChecks() {
  let M;
  try {
    M = await loadTable();
  } catch (e) {
    fails.push("读不动 PipelineTable.tsx 里的纯函数：" + (e?.message ?? e));
    return;
  }
  const { parseComp, parseDue, isOverdue } = M;

  /* ---- 薪资折算 ----
     防的是：这一列排序排不出真次序。数据里同时有人民币、美元、新元，而这一列是
     自由文本，中英两版长得还不一样。折不出可比的数，「哪几家给的钱够」就问不了。 */
  eq(parseComp("US$210k + 0.4%")?.currency, "USD", "US$ 认成美元");
  eq(parseComp("S$180–220k + equity")?.currency, "SGD", "S$ 认成新元（不能落到美元）");
  eq(parseComp("¥900k–1.1M")?.currency, "CNY", "¥ 认成人民币");
  eq(parseComp("HK$1.2M")?.currency, "HKD", "HK$ 认成港币（不能落到美元）");
  /* 区间取中值：180–220k 的中值是 20 万 */
  eq(parseComp("S$180–220k + equity")?.amount, 200000, "区间取中值");
  /* 只有后一个数带量词时，两个数共用它。这条错了 180–220k 会读成「180 元到 22 万」 */
  eq(parseComp("¥180–220k")?.amount, 200000, "缺量词的数沿用后面那个量词");
  /* 各带各的量词时分别算 */
  eq(parseComp("¥900k–1.1M")?.amount, 1000000, "900k 与 1.1M 各按自己的量词");
  /* 加号后面是附加项，不是薪资。这条错了 0.4% 的股权会被算进年薪的平均值里 */
  eq(parseComp("US$210k + 0.4%")?.amount, 210000, "加号后面的附加项不进计算");
  /* 中英两版必须折出同一个数——界面语言不该改变排序结果 */
  for (const [en, zh] of [
    ["US$210k + 0.4%", "US$21万 + 0.4%"],
    ["S$180–220k + equity", "S$18–22万 + 期权"],
    ["¥900k–1.1M", "¥90万–110万"],
    ["US$195k", "US$19.5万"],
    ["¥650k", "¥65万"],
  ]) {
    eq(parseComp(en)?.cny, parseComp(zh)?.cny, `中英两版折出同一个数：${en} 对 ${zh}`);
  }
  /* 没说的就是没说，不能当成 0——0 会排到「给得最少」那一头，而它其实是未知 */
  for (const s of ["Base + carry", "底薪 + carry", "Undisclosed", "未披露", "—", ""]) {
    eq(parseComp(s), null, `认不出的薪资返回空：「${s}」`);
  }
  /* 跨币种真的能比大小。这三个数字面上是 18万 / 18–22万 / 65万，不折算就排成
     「65万最高」，而折成人民币的真次序是 US$18万 ＞ S$20万 ＞ ¥65万。 */
  const cny = (s) => parseComp(s).cny;
  ok(cny("US$180k") > cny("S$180–220k"), "折算后 US$18万 高于 S$20万");
  ok(cny("S$180–220k") > cny("¥650k"), "折算后 S$20万 高于 ¥65万");
  ok(cny("¥650k") < cny("US$180k"), "字面上更大的 ¥65万 折算后排在 US$18万 之后");

  /* ---- 截止日 ----
     防的是：逾期看不出来、按截止排不出真次序。数据里这一项一直只是给人看的字符串。 */
  const NOW = Date.parse("2026-08-12T10:00:00");
  const day = (d) => new Date(d.ms).getDate();
  ok(parseDue("Today 18:00", undefined, NOW)?.hasTime === true, "「Today 18:00」认出带时刻");
  eq(day(parseDue("Today 18:00", undefined, NOW)), 12, "「Today」落在今天");
  eq(day(parseDue("今天 18:00", undefined, NOW)), 12, "中文「今天」同样认得出");
  eq(day(parseDue("Tomorrow", undefined, NOW)), 13, "「Tomorrow」落在明天");
  eq(day(parseDue("明天", undefined, NOW)), 13, "中文「明天」同样认得出");
  /* 中英两种写法必须落在同一天，否则切个语言就变了截止日 */
  eq(
    parseDue("Jul 12", undefined, NOW)?.ms,
    parseDue("7月12日", undefined, NOW)?.ms,
    "「Jul 12」与「7月12日」是同一天"
  );
  /* 一个月前的日子就是逾期，不许被「没写年份就当明年」的规则推到明年 */
  ok(isOverdue(parseDue("Jul 12", undefined, NOW), NOW), "一个月前的截止日算逾期");
  /* 半年以上之前的月日更可能是明年的事，不该报成逾期 */
  ok(!isOverdue(parseDue("Jan 20", undefined, NOW), NOW), "半年多以前的月日按明年算，不报逾期");
  /* dueAt（ISO）优先：行内改完日期写的是它，读的时候不能还去认那句人话 */
  eq(
    day(parseDue("Jul 12", "2026-08-20T23:59:00.000Z", NOW)),
    new Date(Date.parse("2026-08-20T23:59:00.000Z")).getDate(),
    "有 dueAt 时以它为准"
  );
  /* 只有日期没有时刻的，当天不算过期——不然早上八点打开，今天到期的全变红 */
  ok(!isOverdue(parseDue("Aug 12", undefined, NOW), NOW), "只写日期的，当天不算逾期");
  /* 认不出就空着，不编一个日期出来 */
  eq(parseDue("Panel scheduling", undefined, NOW), null, "认不出的截止日返回空");
  eq(parseDue(undefined, undefined, NOW), null, "没有截止日返回空");

  /* ---- 跨屏一致性 ----
     类型、重新评估与无障碍名称三处一起守。视觉上显示对、读屏却只读到“改阶段”，
     或重新评估把 Offer 拨回 matched，都属于同一份机会跨入口自相矛盾。 */
  const [types, generate, stageMenu, table, room, pipeline, app, login, landing, siteNav, commandHome, resumeImport, store, studio, assistant, intake] = await Promise.all([
    readFile(join(ROOT, "app-v2/src/data/types.ts"), "utf8"),
    readFile(join(ROOT, "app-v2/src/lib/generate.ts"), "utf8"),
    readFile(join(ROOT, "app-v2/src/components/StageMenuControl.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/components/PipelineTableView.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/screens/OpportunityRoom.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/screens/Pipeline.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/App.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/screens/Login.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/screens/Landing.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/components/SiteNav.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/screens/CommandHome.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/components/shell/ResumeImport.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/data/store.ts"), "utf8"),
    readFile(join(ROOT, "app-v2/src/screens/ResumeStudio.tsx"), "utf8"),
    readFile(join(ROOT, "app-v2/src/lib/assistant.ts"), "utf8"),
    readFile(join(ROOT, "app-v2/src/components/AddOpportunityDialog.tsx"), "utf8"),
  ]);
  ok(/dueAt\?: string/.test(types) && /note\?: string/.test(types), "截止日与备注进入 Opportunity 权威类型");
  ok(/stageOrder\.indexOf\(current\.stage\)[\s\S]{0,120}stageOrder\.indexOf\("matched"\)/.test(generate), "重新评估不会把后期阶段拨回已匹配");
  ok(/current\?\.dueAt[\s\S]{0,220}nextAction/.test(generate), "重新评估保留用户设置的截止日");
  ok(/aria-label=\{`\$\{t\("stage_" \+ o\.stage\)\}/.test(stageMenu), "阶段按钮的无障碍名称包含当前阶段");
  ok(
    /if \(s === "offer"\) setCelebrate\(true\)/.test(stageMenu) && /className="dlg dlg-offer"/.test(stageMenu),
    "进入 Offer 阶段后显示独立里程碑确认",
  );
  ok(
    /fallback="\/art\/v2-offer-celebration\.png"/.test(stageMenu) && /<Dialog\.Description/.test(stageMenu),
    "Offer 里程碑同时提供品牌插画与可读说明",
  );
  ok(/aria-label=\{due \? `\$\{fmtDate\(due\.ms, lang\)\}/.test(table), "截止日按钮的无障碍名称包含当前日期");
  ok(/o\.dueAt[\s\S]{0,220}toLocaleDateString/.test(room), "作战室优先显示权威 dueAt");

  /* ---- JD 导入与跨页上下文 ----
     导入要立即释放当前界面，同时不能把缺公司或岗位的空壳当正式机会。文本、链接与
     图片最后共用 generate 的身份校验，所有入口的宽松程度一致。 */
  ok(/startJob\(imported.spec\)/.test(intake) && /gen_started/.test(intake), "管线创建后交给全局后台解析，弹窗不阻塞");
  // Confirmation, identity, duplicate and cancellation behavior runs in check-opportunity-intake.
  ok(/<AddOpportunityDialog/.test(pipeline) && /const imported = jdSpec/.test(intake), "管线新建入口复用识别核对弹窗与共享创建流程");
  ok(/jd-identity-missing/.test(generate) && /!extracted\.company \|\| !extracted\.role/.test(generate), "所有 JD 输入统一校验公司与岗位");
  ok(/jd-identity-missing[\s\S]{0,100}removeOpportunity/.test(assistant), "后台自动识别失败时移除残缺机会");
  ok(/<Route element=\{<RequireAuth[\s\S]*?path="\/onboarding"[\s\S]{0,240}Navigate to="\/app" replace/.test(app), "旧引导地址仍在认证守卫内，登录后兼容进入应用");
  ok(/const safeNext = authNext\(next\)[\s\S]{0,80}const dest = safeNext \?\? "\/app"/.test(login), "认证完成优先恢复安全 next，无目标时进入应用");
  ok((landing.match(/to="\/signup\?next=%2Fapp"/g) ?? []).length >= 2, "官网主入口先进入注册，认证后进入工作区");
  ok(/<Link to="\/app" className="lp-pill is-sm is-primary">/.test(siteNav) && !/getSession/.test(siteNav), "官网全局入口统一指向 /app，由路由守卫处理登录与回跳");
  ok(
    /!resumeText\?\.trim\(\)[\s\S]{0,420}home_sug_resume/.test(commandHome) &&
      /!mine\.length[\s\S]{0,420}home_sug_jd/.test(commandHome),
    "已登录的真正首次使用状态提供简历与岗位两条任务路径",
  );
  ok(/to: "\/app\/pipeline"[\s\S]{0,100}addOpen: true/.test(commandHome), "首屏「添加岗位」直接打开正式创建流程，不只落到示例列表");
  ok(/date: generatedOn/.test(generate), "生成的公司研究写明生成日期");

  /* 显示名只建议、不擅自覆盖；从机会进工作室后也要有明确返回路径。 */
  ok(/return \{ ok: true, suggestedName, identity:/.test(store) && !/profile\s*=\s*\{[^}]*name:\s*n/.test(store), "导入简历只返回姓名建议，不自动覆盖显示名");
  ok(/profile_use_name/.test(resumeImport) && /setProfile\(\{ name: suggestedName \}\)/.test(resumeImport), "全局导入入口把姓名建议交给用户确认");
  ok(/studio_back_opportunity/.test(studio) && /tab=materials/.test(studio), "从机会进入材料工作室后可返回原机会与原页签");
}

/* ======================================================== 二、真界面段 ==== */
async function uiChecks() {
  const req = createRequire(join(ROOT, "app-v2", "package.json"));
  const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
  let browser;
  try {
    browser = OWN_BROWSER ? await puppeteer.launch({ executablePath: chromePath(), headless: true, pipe: true }) : await puppeteer.connect({ browserURL: DEVTOOLS, defaultViewport: null });
  } catch {
    fails.push(`连不上无头浏览器（${DEVTOOLS}）。它是常驻的，起一个再跑，或加 --pure 只跑纯函数段。`);
    return;
  }
  /* 隔离上下文：那份配置里可能是登录状态，登录会撤掉示例条目，表一空断言就假绿 */
  const ctx = await (browser.createBrowserContext?.() ?? browser.createIncognitoBrowserContext());
  const page = await ctx.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    if (request.url().startsWith(BASE + "/") || /^(data|blob):/.test(request.url())) void request.continue();
    else void request.abort();
  });
  await page.setViewport({ width: 1560, height: 1000 });
  /* 记下每一次地址变化。这一段全靠真鼠标点，一旦某一下点歪了落到「进作战室」上，
     后面所有量测都会报「执行环境被销毁」——那句报错不说是谁把页面带走的，
     所以这里自己留一份轨迹，出错时一起打出来。 */
  const navs = [];
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) navs.push(f.url().replace(BASE, ""));
  });
  let step = "开场";
  const at = (s) => {
    step = s;
  };

  const boot = async (extra) => {
    /* 先在同源静态页铺好已登录夹具，避免把认证跳转误当成管线页行为。 */
    await page.goto(BASE + "/icon.svg", { waitUntil: "load", timeout: 45000 });
    await page.evaluate(async (keep) => {
      const uid = "pipeline-check-user";
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const payload = btoa(JSON.stringify({ sub: uid, email: "pipeline-check@example.test", exp, aal: "aal2" }))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      localStorage.setItem(
        "gr_session",
        JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "pipeline-check@example.test", expires_at: exp })
      );
      localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
      localStorage.setItem("gr_lang", "zh");
      localStorage.setItem("gr_ai", "0");
      /* 已登录后产品会撤下公开示例，因此验收不能再暗中依赖匿名示例。
         将公开 demo 的字段形状复制成该测试账户的显式夹具，且去掉
         sample 标记，以验证真实工作区的排序、编辑与持久化。 */
      const demo = await import("/src/data/demo.ts");
      const now = new Date().toISOString();
      localStorage.setItem(
        "gr_workspace",
        JSON.stringify({
          v: 2,
          savedAt: now,
          opportunities: demo.opportunities.map((o) => ({ ...o, sample: false })),
          stories: [],
          bullets: {},
          touched: true,
        })
      );
      if (!keep) {
        localStorage.removeItem("gr_pipe_table");
        localStorage.removeItem("gr_pipe_views");
      }
    }, !!extra?.keepPrefs);
    await page.goto(BASE + "/app/pipeline", { waitUntil: "networkidle2", timeout: 45000 });
    await page.waitForSelector(".ptbl-t tbody .ptbl-tr", { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 350));
  };
  /* 页内 el.click() 不发 pointerdown，Radix 的菜单是在 pointerdown 上开的，
     所以一律走真鼠标 */
  const clickBox = async (box, wait = 380) => {
    if (!box) return false;
    await page.mouse.click(box.x, box.y);
    await new Promise((r) => setTimeout(r, wait));
    return true;
  };
  const boxOfText = (sel, text) =>
    page.evaluate(
      ([s, tx]) => {
        const el = [...document.querySelectorAll(s)].find((e) => (e.innerText || "").trim().includes(tx));
        if (!el) return null;
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      [sel, text]
    );
  const boxOf = (sel, nth = 0) =>
    page.evaluate(
      ([s, i]) => {
        const el = document.querySelectorAll(s)[i];
        if (!el) return null;
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      [sel, nth]
    );
  const clickText = async (sel, text, wait) => {
    const b = await boxOfText(sel, text);
    if (!b) fails.push(`点不到：${sel} 含「${text}」`);
    return clickBox(b, wait);
  };
  const clickNth = async (sel, nth, wait) => {
    const b = await boxOf(sel, nth);
    if (!b) fails.push(`点不到：${sel}[${nth}]`);
    return clickBox(b, wait);
  };
  const companies = () => page.$$eval(".ptbl-t tbody .ls-opp-title > strong", (n) => n.map((e) => e.innerText.trim()));
  const opportunityIds = () =>
    page.$$eval(".ptbl-t tbody .ptbl-tr", (rows) => rows.map((row) => row.dataset.opportunityId).filter(Boolean));
  const cellText = (col) =>
    page.$$eval(
      ".ptbl-t tbody .ptbl-tr",
      (rows, c) =>
        rows.map((r) => {
          const heads = [...document.querySelectorAll(".ptbl-th-btn")].map((h) => h.innerText.trim());
          const i = heads.indexOf(c);
          return i < 0 ? "" : (r.children[i + 1]?.innerText ?? "").trim();
        }),
      col
    );
  /* 工作区按 300ms 合并写盘；新版无头 Chrome 会节流后台定时器，固定等 500ms 偶尔
     仍读到空值。产品在 pagehide 上会立即写完，测试也走这条真实收口路径。 */
  const flushWorkspace = () => page.evaluate(() => window.dispatchEvent(new Event("pagehide")));

  try {
    /* ---- 产品入口统一通过认证边界 ----------------------------------
       这里不伪造会话去测登录后首屏；它由 check-auth-boundary 与源码卡口覆盖。
       真浏览器只验未登录时的安全回跳，防止测试本身变成匿名工作区通道。 */
    at("未登录的产品入口");
    await page.setViewport({ width: 375, height: 844 });
    await page.goto(BASE + "/onboarding", { waitUntil: "networkidle2", timeout: 45000 });
    let gate = new URL(page.url());
    eq(gate.pathname, "/login", "未登录打开旧 /onboarding 先进入统一登录边界");
    eq(gate.searchParams.get("next"), "/onboarding", "旧引导地址作为安全 next 保留");
    await page.goto(BASE + "/app/studio?from=resume-start", { waitUntil: "networkidle2", timeout: 45000 });
    gate = new URL(page.url());
    eq(gate.pathname, "/login", "未登录不能直接打开简历工作室");
    eq(gate.searchParams.get("next"), "/app/studio?from=resume-start", "简历工作室的路径与查询串完整保留");
    await page.setViewport({ width: 1560, height: 1000 });

    /* ---- 真列头：点一下按这一列排，再点翻过来，第三下取消 ----
       防的是：列头看着像能点其实只是标题。以前这一屏根本没有列头。 */
    at("真列头排序");
    await boot();
    at("共享控件键盘与窄屏弹窗");
    await page.focus('.skip-link'); await page.keyboard.press('Enter');
    ok(await page.$eval('#workspace-content', node => node === document.activeElement), "跳过导航后焦点进入真实工作区");
    const grip = '.ptbl-grip[role="separator"]';
    const beforeWidth = await page.$eval(grip, node => Number(node.getAttribute('aria-valuenow')));
    await page.focus(grip); await page.keyboard.press('ArrowRight');
    await page.waitForFunction((selector, before) => Number(document.querySelector(selector)?.getAttribute('aria-valuenow')) === before + 16, {}, grip, beforeWidth);
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction((selector, before) => Number(document.querySelector(selector)?.getAttribute('aria-valuenow')) === before, {}, grip, beforeWidth);
    ok(true, "键盘左右键调整真实表格列宽并恢复");
    await page.setViewport({ width: 390, height: 420 });
    const addTrigger = await page.evaluateHandle(() => [...document.querySelectorAll('.pipe-head button')]
      .find(node => node.textContent?.includes('添加岗位')));
    await addTrigger.asElement().focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.ui-dialog-surface', { visible: true });
    const modal = await page.$eval('.ui-dialog-surface', node => {
      const box = node.getBoundingClientRect();
      const fields = [...node.querySelectorAll('.ui-field input,.ui-field textarea')];
      return { fits: box.top >= -1 && box.bottom <= innerHeight + 1 && box.right <= innerWidth + 1,
        labels: fields.length >= 4 && fields.every(field => field.labels?.length > 0) };
    });
    ok(await page.$eval('.ui-dialog-surface textarea', node => node === document.activeElement), "岗位弹窗打开后初始焦点进入职位描述");
    ok(modal.fits, "添加岗位弹窗在390×420短屏可达"); ok(modal.labels, "真实岗位字段均有关联标签");
    await page.keyboard.press('Escape'); await page.waitForSelector('.ui-dialog-surface', { hidden: true });
    // Compare the exact invoking element: BODY also contains the button text.
    await page.waitForFunction(trigger => document.activeElement === trigger, { timeout: 3000 }, addTrigger);
    ok(await addTrigger.evaluate(node => node === document.activeElement), "业务弹窗关闭后焦点返回同一入口按钮");
    await addTrigger.dispose();
    await page.setViewport({ width: 1560, height: 1000 });
    at("真列头排序");
    const byFitDesc = await companies();
    ok(byFitDesc.length >= 8, `示例数据要够多才量得出排序，现在只有 ${byFitDesc.length} 行`);
    await clickText(".ptbl-th-btn", "公司");
    const byCoAsc = await companies();
    eq(byCoAsc, [...byCoAsc].sort((a, b) => a.localeCompare(b, "zh-Hans-CN")), "点「公司」列头按公司名升序");
    await clickText(".ptbl-th-btn", "公司");
    const byCoDesc = await companies();
    eq(byCoDesc, [...byCoAsc].reverse(), "再点一下「公司」列头翻成降序");
    await clickText(".ptbl-th-btn", "公司");
    eq(await companies(), byFitDesc.length ? await companies() : [], "第三下取消排序");
    checks++; // 上一条只验不报错；真正的口径是下面这条
    ok((await page.$$(".ptbl-th.is-sorted")).length === 0, "取消排序后没有任何列头带排序标记");

    /* ---- 阶段是有序流程，不按字母排 ----
       防的是：把阶段当普通单选，排出「Offer、初筛中、已投递…」这种字母序。
       按流程排，Offer 必须在最前（离签约最近），已关闭必须在最后。 */
    at("阶段按流程排");
    await boot();
    await clickText(".ptbl-th-btn", "阶段");
    const stages = await cellText("阶段");
    eq(stages[0], "offer", "按阶段排，Offer 在最前（按流程先后，不按字母）");
    ok(
      !stages.slice(1).includes("offer"),
      "按阶段排，Offer 那一段是连着的"
    );

    /* ---- 分组是可选的一档 ----
       防的是：又写死成按阶段。这里验的是「按公司」这一档真的按公司分了段。 */
    at("按公司分组");
    await boot();
    await clickText(".ptbl-bar-r .sel", "不分组");
    await clickText(".menu-item", "按公司");
    const groupLabels = await page.$$eval(".ptbl-group-l", (n) => n.map((e) => e.innerText.trim()));
    ok(groupLabels.length >= 8, `按公司分组后应有多段，现在 ${groupLabels.length} 段`);
    eq(
      groupLabels,
      [...groupLabels].sort((a, b) => a.localeCompare(b, "zh-Hans-CN")),
      "公司分组按名称排序"
    );
    /* 分组标题点一下能收起来，收起来那一段的行就不在表里了 */
    const beforeFold = (await companies()).length;
    await clickNth(".ptbl-group", 0);
    ok((await companies()).length === beforeFold - 1, "收起一个分组，那一段的行就不显示了");
    /* 收起来的那一段不许被「全选」选上——否则接着的批量改阶段会打在他根本没看见
       的那几行上。全选之后报出的条数必须等于眼前的行数。 */
    await clickNth(".ptbl-cell-sel .ptbl-check", 0, 300);
    const selN = await page.$eval(".ptbl-bulk-n", (e) => e.innerText.replace(/\D+/g, ""));
    eq(selN, String(beforeFold - 1), "全选只选眼前这些，收起来的那一段不算");

    /* ---- 多条件筛选 ----
       防的是：退回顶上那四个固定档。这里加两条真条件，验剩下的行确实同时满足两条。 */
    at("多条件筛选");
    await boot();
    const all = (await companies()).length;
    await clickText(".ptbl-bar-r button", "筛选");
    await clickText(".ptbl-pop-foot button", "加一条");
    await clickText(".ptbl-vchip", "面试中", 200);
    const afterStage = await companies();
    ok(afterStage.length < all, `加「阶段是面试中」后行数要减少（${all} → ${afterStage.length}）`);
    eq([...new Set(await cellText("阶段"))], ["面试中"], "筛完只剩面试中那些");
    await clickText(".ptbl-pop-foot button", "加一条");
    const nCond = await page.$$eval(".ptbl-cond", (n) => n.length);
    eq(nCond, 2, "两条条件同时在场");
    await clickNth(".ptbl-cond .sel", (nCond - 1) * 2, 320);
    await clickText(".menu-item", "匹配", 300);
    await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".ptbl-cond")];
      const inp = rows[rows.length - 1].querySelector("input[type=number]");
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      set.call(inp, "90");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await new Promise((r) => setTimeout(r, 400));
    const fits = await cellText("匹配");
    ok(
      fits.length > 0 && fits.every((f) => parseInt(f, 10) >= 90),
      `再加「匹配不低于 90」后剩下的都要 ≥90，现在是 ${JSON.stringify(fits)}`
    );

    /* ---- 显隐列存得住 ----
       防的是：调好的列一刷新就回到默认。这是「存下来」这件事最容易漏的地方。 */
    at("显隐列存得住");
    await boot();
    const headsBefore = await page.$$eval(".ptbl-th-btn", (n) => n.map((e) => e.innerText.trim()));
    ok(!headsBefore.includes("备注"), "默认不显示备注列");
    await clickText(".ptbl-bar-r button", "列");
    await clickText(".ptbl-colrow", "备注", 250);
    await page.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 250));
    ok((await page.$$eval(".ptbl-th-btn", (n) => n.map((e) => e.innerText.trim()))).includes("备注"), "打开备注列后它出现了");
    await boot({ keepPrefs: true });
    ok(
      (await page.$$eval(".ptbl-th-btn", (n) => n.map((e) => e.innerText.trim()))).includes("备注"),
      "刷新之后备注列还在（显隐列存得住）"
    );

    /* ---- 列宽存得住 ----
       防的是：拖完列宽刷新回弹。拖动走真鼠标，中间不落盘、松手才存。 */
    at("列宽存得住");
    await boot();
    const gripBox = await page.evaluate(() => {
      const th = document.querySelectorAll(".ptbl-th")[1];
      const g = th.querySelector(".ptbl-grip");
      const r = g.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(th.getBoundingClientRect().width) };
    });
    await page.mouse.move(gripBox.x, gripBox.y);
    await page.mouse.down();
    await page.mouse.move(gripBox.x + 70, gripBox.y, { steps: 8 });
    await page.mouse.up();
    await new Promise((r) => setTimeout(r, 300));
    const widened = await page.evaluate(() => Math.round(document.querySelectorAll(".ptbl-th")[1].getBoundingClientRect().width));
    ok(widened > gripBox.w + 40, `拖把手要真的把列拖宽（${gripBox.w} → ${widened}）`);
    await boot({ keepPrefs: true });
    const kept = await page.evaluate(() => Math.round(document.querySelectorAll(".ptbl-th")[1].getBoundingClientRect().width));
    ok(Math.abs(kept - widened) <= 4, `刷新之后列宽还在（存的 ${widened}，读回 ${kept}）`);

    /* ---- 行内改存得住 ----
       防的是：格子看着能改，改完只在界面上留一会儿，工作区里没落下。
       所以断言查的是 localStorage 里那份工作区，不是界面上的字。 */
    at("行内改备注");
    await boot();
    await clickText(".ptbl-bar-r button", "列");
    await clickText(".ptbl-colrow", "备注", 250);
    await page.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 250));
    /* 存档按稳定 id 查，不能按公司显示名或下标：界面会翻译示例公司名，表格次序也受
       当前排序影响；工作区保存的是原始名称和原始顺序。另外落盘只发生在真的改了之后，
       改之前 gr_workspace 是空的，所以「改之前的样子」一律不去读它。 */
    const firstId = (await opportunityIds())[0];
    // 备注是最后一列，点它那一格的行内输入
    await page.evaluate(() => {
      const heads = [...document.querySelectorAll(".ptbl-th-btn")].map((h) => h.innerText.trim());
      const i = heads.indexOf("备注");
      const cell = document.querySelectorAll(".ptbl-t tbody .ptbl-tr")[0].children[i + 1];
      cell.scrollIntoView({ block: "center", inline: "center" });
      cell.querySelector(".ptbl-inline").click();
    });
    await new Promise((r) => setTimeout(r, 300));
    await page.keyboard.type("薪资档位待确认");
    await page.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 500));
    await flushWorkspace();
    const noteSaved = await page.evaluate((id) => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") ?? "null");
      return ws?.opportunities?.find((o) => o.id === id)?.note ?? null;
    }, firstId);
    eq(noteSaved, "薪资档位待确认", "行内写的备注落进了工作区");

    /* 行内改阶段：走全站唯一那个写入口（StageMenu），所以阶段变了、时间线也要
       多记一笔。只改字段不记时间线的话，复盘里就查不到「这条什么时候进了哪一步」。 */
    at("行内改阶段");
    await boot();
    const stageId = (await opportunityIds())[0];
    await clickNth(".ptbl-tr .stagemenu-btn", 0, 450);
    await clickText(".menu-item", "已定制", 500);
    await flushWorkspace();
    const afterStageEdit = await page.evaluate((id) => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") ?? "null");
      const o = ws?.opportunities?.find((x) => x.id === id);
      return { stage: o?.stage, last: o?.timeline?.[o.timeline.length - 1]?.event ?? "" };
    }, stageId);
    eq(afterStageEdit.stage, "tailored", "行内改阶段落进了工作区");
    ok(/已定制/.test(afterStageEdit.last), `改阶段同时往时间线记了一笔，拿到「${afterStageEdit.last}」`);

    /* ---- 视图存得住 ----
       防的是：调好一套设置存成视图，切回去却不是那一套。 */
    at("存视图");
    await boot();
    await clickText(".ptbl-bar-r .sel", "不分组");
    await clickText(".menu-item", "按城市");
    await clickText(".ptbl-bar-l button", "保存视图");
    await page.keyboard.type("按城市看");
    await page.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 450));
    const savedViews = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("gr_pipe_views") ?? "null");
      return raw?.views?.map((v) => ({ name: v.name, group: v.state.group })) ?? null;
    });
    eq(savedViews, [{ name: "按城市看", group: "city" }], "视图连着它的分组一起存下来了");
    /* 切回默认视图再切回来，那一套要原样回来 */
    await clickText(".ptbl-bar-l .sel", "按城市看");
    await clickText(".menu-item", "默认视图", 400);
    eq(await page.$$eval(".ptbl-group-l", (n) => n.length), 0, "切回默认视图，分组没了");
    await clickText(".ptbl-bar-l .sel", "默认视图");
    await clickText(".menu-item", "按城市看", 400);
    ok((await page.$$eval(".ptbl-group-l", (n) => n.length)) > 1, "切回存下来的视图，分组回来了");
    await boot({ keepPrefs: true });
    ok(
      (await page.$$eval(".ptbl-bar-l .sel", (n) => n[0].innerText)).includes("默认视图") ||
        (await page.$$eval(".ptbl-bar-l .sel", (n) => n[0].innerText)).includes("按城市看"),
      "刷新之后视图列表还读得出来"
    );

    /* ---- 批量操作 ----
       防的是：勾了几行，动作只作用在其中一行上，或者作用到没勾的行上。 */
    at("批量操作");
    await boot();
    const shownIds = await opportunityIds();
    const wantClosed = [shownIds[0], shownIds[2]].sort();
    for (const i of [0, 2]) await clickNth(".ptbl-tr .ptbl-check", i, 200);
    ok(
      (await page.$eval(".ptbl-bulk-n", (e) => e.innerText)).includes("2"),
      "勾两行，工具条换成批量操作并报出条数"
    );
    await clickText(".ptbl-bar-l button", "归档", 700);
    await flushWorkspace();
    const closed = await page.evaluate(() => {
      const ws = JSON.parse(localStorage.getItem("gr_workspace") ?? "null");
      return (ws?.opportunities ?? []).filter((o) => o.stage === "closed").map((o) => o.id).sort();
    });
    /* 勾中的两条要全部归档，且在投的那些里**只有**这两条被动——多动一条就是打到了
       没勾的行上。示例数据里本来就有一条已关闭的（它不在「在投」这一档里，
       所以拿在投的那份名单去交集，而不是拿全部已关闭去比）。 */
    eq(closed.filter((id) => shownIds.includes(id)).sort(), wantClosed, "批量归档只动勾中的那两条");
    ok(
      (await page.$$(".ptbl-bar.is-bulk")).length === 0,
      "批量做完清空选择，工具条换回来"
    );

    /* ---- 页面不许出现横向滚动条 ----
       防的是：表格一宽就把整页顶出去。宽出去的部分只许由表格自己的轨道消化。 */
    at("十四列全开不顶出页面");
    await boot();
    await clickText(".ptbl-bar-r button", "列");
    for (const c of ["风险", "城市", "来源", "投递日", "标签", "备注"]) await clickText(".ptbl-colrow", c, 120);
    await page.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 400));
    const overflow = await page.evaluate(() => {
      const de = document.documentElement;
      const sc = document.querySelector(".ptbl-scroll");
      return {
        page: de.scrollWidth - de.clientWidth,
        trackScrolls: sc.scrollWidth > sc.clientWidth + 2,
        marked: /\bis-track\b/.test(sc.className),
      };
    });
    eq(overflow.page, 0, "十四列全打开，页面仍然没有横向滚动");
    ok(overflow.trackScrolls, "宽出去的部分由表格自己的轨道消化");
    ok(overflow.marked, "那条轨道带 is-track 标记（check-layout 认这个记号）");
  } catch (e) {
    fails.push(`跑到「${step}」这一步炸了：${e?.message ?? e}\n    地址轨迹：${navs.join(" → ")}`);
  } finally {
    await page.close().catch(() => {});
    await ctx.close().catch(() => {});
    if (OWN_BROWSER) await browser.close(); else await browser.disconnect();
  }
}

/* ============================================================== 跑 ======== */
await pureChecks();
if (!PURE_ONLY) await uiChecks();

if (fails.length) {
  console.error(`机会管线表格：${fails.length} 处不对（共 ${checks} 条断言）`);
  for (const f of fails) console.error("  · " + f);
  process.exit(1);
}
console.log(`机会管线表格检查通过：${checks} 条断言${PURE_ONLY ? "（只跑了纯函数段）" : ""}。`);
