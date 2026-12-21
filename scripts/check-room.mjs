#!/usr/bin/env node
/* 作战室：自己贴一条岗位进来之后，这一屋子东西不能全是死的。
   坏的时候是这样：主按钮是个没字的空白方块、点了跑一段不相干的差事；
   五个页签各摆一张「还没有」；右栏五行计划看着像清单，点了没反应。 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const req = createRequire(join(dirname(fileURLToPath(import.meta.url)), "..", "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.GR_BASE || "http://localhost:5347";

const JD = `资深客户成功经理（SaaS）
工作地点：上海
岗位职责：
1. 负责教育行业头部客户的续约与增购，管理年度 ARR 1500 万以上的客户组合。
2. 搭建客户健康度模型，牵头做流失预警与挽回。
3. 与产品、实施团队协同，把客户诉求转成产品需求。
任职要求：
1. 本科及以上学历，5 年以上 SaaS 客户成功或客户运营经验。
2. 有教育或泛互联网行业客户经验者优先。
3. 熟练使用数据分析工具，能独立做留存与续约分析。`;

const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 950 });
const fails = [];
const ok = (c, m, x = "") => { console.log((c ? "  ✓ " : "  ✗ ") + m + (x ? `　${x}` : "")); if (!c) fails.push(m); };
/* 环境缺条件跳过的条目。跳过要印原因，也要计入结尾那行汇总——
   只报「通过」把跳过的藏起来，是另一种撒谎（做法照 check-credits 的先例）。 */
const skipped = [];
const skip = (m, why) => { console.log("  – " + m + `　（跳过：${why}）`); skipped.push(m); };

await p.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
await p.evaluate(() => {
  localStorage.setItem("gr_lang", "zh");
});
await p.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(1500);

/* 托管版从 2026.08.13 起只认登录态：模型由服务端提供并按账号计量，浏览器里旧的
   gr_backend / model-key 已经不再是调用条件。回归脚本若仍拿旧密钥当门票，会在未登录
   的常驻浏览器里点下按钮后干等到超时，把环境缺登录错报成作战室渲染回归。 */
const LOGGED_IN = await p.evaluate(async () => {
  const a = await import("/src/lib/auth.ts");
  return !!a.getSession();
});

/* 直接建一条只有招聘信息、什么都没解析的机会——这正是「自己建的岗位」那个状态 */
const id = await p.evaluate(async (jd) => {
  const s = await import("/src/data/store.ts");
  const o = s.newOpportunity(
    { company: "星澜科技", role: "资深客户成功经理", jd, justNow: "刚刚", sourceLabel: "手动添加", stageLabel: "还没解析职位描述" },
    { location: "上海", stage: "sourced", nextAction: { label: "还没解析职位描述", verb: "" } }
  );
  s.addOpportunity(o);
  s.flushSave();
  return o.id;
}, JD);
await p.goto(`${BASE}/app/opportunity/${id}`, { waitUntil: "networkidle2" });
await sleep(1600);

/* 右栏可能是收起的，先展开——这一屏的计划就在那儿 */
/* 助手栏开着时右栏让位（两栏并排会把内容区挤没），所以先把助手栏关掉 */
await p.evaluate(() => {
  localStorage.setItem("gr_rr", "1");
  localStorage.setItem("gr_ai", "0");
});
await p.reload({ waitUntil: "networkidle2" });
await sleep(1500);

console.log("刚建好、还没解析");
const before = await p.evaluate(() => {
  const btn = document.querySelector(".room-next button");
  return {
    title: document.querySelector(".room-next-t")?.textContent?.trim() ?? "",
    sub: document.querySelector(".room-next-due")?.textContent?.trim() ?? "",
    btn: btn?.textContent?.trim() ?? "",
    btnW: btn ? Math.round(btn.getBoundingClientRect().width) : 0,
    planHits: document.querySelectorAll(".plan-hit").length,
    planTotal: document.querySelectorAll(".plan-step").length,
  };
});
ok(before.btn.length > 0, "主按钮上有字，不是空白方块", `「${before.btn}」宽 ${before.btnW}`);
ok(/解析/.test(before.title), "下一步说的是「先解析这条招聘信息」", before.title);
ok(before.sub.length > 10, "下面一句说清解析会做什么", before.sub.slice(0, 28));
ok(before.planHits >= 3, "右栏计划里多数行是能点的", `${before.planHits}/${before.planTotal} 行可点`);

/* 原文只在招聘信息页签展示，总览不重复铺开正文。 */
const jdOverview = await p.evaluate(() => ({
  preview: !!document.querySelector(".room-jd-peek"),
  tab: [...document.querySelectorAll(".room-tab")].some((x) => /招聘信息/.test(x.textContent ?? "")),
}));
ok(!jdOverview.preview, "总览不重复展示招聘原文预览");
ok(jdOverview.tab, "作战室有清晰可发现的「招聘信息」页签");

await p.goto(`${BASE}/app/opportunity/${id}?tab=job`, { waitUntil: "networkidle2" });
await sleep(700);
const jdPage = await p.evaluate(() => ({
  title: document.querySelector(".room-job-heading h2")?.textContent?.trim() ?? "",
  body: document.querySelector(".room-job-body")?.textContent?.trim() ?? "",
  actions: [...document.querySelectorAll(".room-job-actions .btn")].map((x) => x.textContent?.trim() ?? ""),
}));
ok(jdPage.title === "招聘信息原文", "JD 页签标题说清这是招聘信息原文", jdPage.title);
ok(jdPage.body.includes("ARR 1500 万") && jdPage.body.includes("任职要求"), "JD 页签展示完整正文而不是截断摘要", `${jdPage.body.length} 字`);
ok(jdPage.actions.some((x) => /复制全文/.test(x)) && jdPage.actions.some((x) => /编辑原文/.test(x)), "JD 全文可复制、可编辑", jdPage.actions.join("｜"));

await p.click(".room-job-actions button:last-of-type");
const jdEditor = await p.evaluate(() => ({
  value: document.querySelector(".room-job-editor")?.value ?? "",
  saveDisabled: document.querySelector(".room-job-editor-foot .btn-primary")?.disabled ?? false,
}));
ok(jdEditor.value.includes("岗位职责") && jdEditor.value.includes("任职要求"), "编辑态带入完整原文，不让用户重新粘贴");
ok(jdEditor.saveDisabled, "原文没改时保存按钮不可用，不制造无意义的新版本");
await p.click(".room-job-editor-foot .btn-ghost");

/* 没有 JD 的机会也要有真实补录路径，不能只剩一句「没有」和点不动的 AI 计划。 */
const emptyId = await p.evaluate(async () => {
  const s = await import("/src/data/store.ts");
  const o = s.newOpportunity(
    { company: "远岚数据", role: "产品经理", jd: "", justNow: "刚刚", sourceLabel: "邮件跟进", stageLabel: "待补招聘信息" },
    { stage: "sourced", nextAction: { label: "待补招聘信息", verb: "" } }
  );
  s.addOpportunity(o);
  return o.id;
});
await p.goto(`${BASE}/app/opportunity/${emptyId}?tab=job`, { waitUntil: "networkidle2" });
await sleep(500);
const emptyJd = await p.evaluate(() => ({
  editor: !!document.querySelector(".room-job-editor"),
  body: !!document.querySelector(".room-job-body"),
  placeholder: document.querySelector(".room-job-editor")?.getAttribute("placeholder") ?? "",
  planHits: document.querySelectorAll(".plan-hit").length,
}));
ok(emptyJd.editor && !emptyJd.body, "无 JD 时直接进入补录编辑态，不渲染一块空正文");
ok(/岗位职责/.test(emptyJd.placeholder), "补录框说明该粘贴什么", emptyJd.placeholder);
ok(emptyJd.planHits >= 3, "无 JD 时右栏计划仍能把人带到补录入口", `${emptyJd.planHits} 行可点`);
await p.evaluate(async (oid) => {
  const s = await import("/src/data/store.ts");
  s.removeOpportunity(oid);
}, emptyId);

/* 五个页签的空态都得给出路 */
for (const [tab, name] of [["fit", "契合"], ["research", "调研"], ["interview", "面试"]]) {
  await p.goto(`${BASE}/app/opportunity/${id}?tab=${tab}`, { waitUntil: "networkidle2" });
  await sleep(900);
  const e = await p.evaluate(() => ({
    t: document.querySelector(".gr-empty-t")?.textContent?.trim() ?? "",
    sub: document.querySelector(".gr-empty-sub")?.textContent?.trim() ?? "",
    act: document.querySelector(".gr-empty-act button")?.textContent?.trim() ?? "",
    art: document.querySelector(".gr-empty-art")?.getAttribute("src") ?? "",
  }));
  ok(!!e.act, `${name}页签的空态给了出路，不是一句「还没有」就没了`, `${e.t}｜按钮「${e.act}」`);
  ok(!!e.sub, `${name}页签的空态说清了缺什么`, e.sub.slice(0, 22));
}
/* 空态那张画要真存在，不能是 404 */
ok(
  await p.evaluate(async () => {
    const src = document.querySelector(".gr-empty-art")?.getAttribute("src");
    if (!src) return false;
    const r = await fetch(src);
    return r.ok && (r.headers.get("content-type") || "").includes("image");
  }),
  "空态那张画取得到，不是坏图"
);

if (!LOGGED_IN) {
  skip("真跑一次解析及其三个下游断言", "托管模型需要登录，当前常驻浏览器没有登录态");
} else {
  console.log("\n点主按钮，真跑一次解析");
  await p.goto(`${BASE}/app/opportunity/${id}`, { waitUntil: "networkidle2" });
  await sleep(1200);
  await p.click(".room-next button");
  let note = "";
  for (let i = 0; i < 70; i++) {
    await sleep(2500);
    const st = await p.evaluate(() => ({
      peeks: document.querySelectorAll(".room-peek-row").length,
      toast: [...document.querySelectorAll("[data-sonner-toast], .toast, .gr-toast")].map((x) => x.textContent.trim())[0] ?? "",
    }));
    if (st.peeks > 0) break;
    if (st.toast) {
      note = st.toast;
      break;
    }
  }
  if (note) console.log("　　（跑完的提示：" + note + "）");
  await sleep(1000);
  /* 这一步是真去调模型的。模型没返回时，下面三条断言会一起挂，看起来像界面回归——
     而实际上界面根本没拿到东西可以显示。把这两件事分开说，免得下一个人照着一份
     假线索去查作战室的渲染。 */
  const parsed = await p.evaluate(() => document.querySelectorAll(".room-peek-row").length > 0);
  /* 模型那条路要登录态（话术住在服务端，见 docs/prompt-registry.md）。这一支进入
     时已经确认有会话；若令牌已失效，界面仍会给出登录提示，此时才把下游标成环境
     跳过。除此之外，模型没返回就是真失败，不能用「可能没登录」吞掉。 */
  const noAuth = /登录|log ?in|sign ?in/i.test(note);
  if (!parsed) {
    console.log(
      "\n  ！这一次解析没跑出结果" +
        (note ? "（界面提示：" + note + "）" : "（界面也没给提示）") +
        (noAuth
          ? "\n    模型那条路要登录态：在常驻浏览器里登录一次就能拿到完整覆盖。"
          : "\n    下面几条是它的下游，一起挂不代表作战室的渲染坏了。先重跑一次；" +
            "\n    连着两次都这样，再去查模型那条路。")
    );
  }
  const after = await p.evaluate(() => ({
    title: document.querySelector(".room-next-t")?.textContent?.trim() ?? "",
    btn: document.querySelector(".room-next button")?.textContent?.trim() ?? "",
    fit: document.querySelector(".fitring-v, .room-head-fit")?.textContent?.trim() ?? "",
    peeks: document.querySelectorAll(".room-peek-row").length,
    co: document.querySelector(".room-co")?.textContent?.trim() ?? "",
    role: document.querySelector(".room-head-role h1")?.textContent?.trim() ?? "",
  }));
  const gate = (c, m, x) => (noAuth && !parsed ? skip(m, "模型那条路需要登录态，当前浏览器没有登录") : ok(c, m, x));
  gate(after.peeks > 0, "解析完之后总览有东西了（调研或预测题露头）", `${after.peeks} 条`);
  ok(after.co === "星澜科技" && /客户成功/.test(after.role), "公司名和岗位名没被抹掉", `${after.co}｜${after.role}`);
  gate(after.btn.length > 0 && !/解析/.test(after.btn), "主按钮换成了下一件该做的事", `「${after.btn}」`);

  const tabs = await p.evaluate(async () => {
    const out = {};
    for (const tb of ["fit", "research", "interview"]) {
      location.hash = "";
      history.replaceState(null, "", location.pathname + "?tab=" + tb);
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((r) => setTimeout(r, 600));
      out[tb] = !document.querySelector(".gr-empty-t");
    }
    return out;
  });
  gate(Object.values(tabs).every(Boolean), "三个页签都不再是空态", JSON.stringify(tabs));
}

/* 收尾：把这条测试机会删掉，别留在真实工作台里 */
await p.evaluate(async (oid) => {
  const s = await import("/src/data/store.ts");
  s.removeOpportunity(oid);
  s.flushSave();
}, id);

/* ============================================================================
   模拟练习 / 实战助手：这两屏的版式验收
   ----------------------------------------------------------------------------
   这两屏曾经各有三个改版方向挂在 ?d=a|b|c 上等签认。三个方向都被否决了（比线上
   这一版更差），原型连样式一起删了，所以下面只量 /app/mock 和 /app/live 的实际
   渲染。已知过不去的条目印成跳过并写清原因，不冒充通过——见每屏的 legacyBad；
   两屏的 legacyBad 现在都空了，下面每一条都是真断言。

   每条断言在防什么，写在各自那一行上。
   ========================================================================== */
console.log("\n模拟面试与实战助手（版式）");

/* 量一屏的几何：内容左边缘、页面横向溢出、主行动位置、气质类名、屏内大标题层。
   左边缘取「.page 的留白内沿」和「页面里最靠左的可见内容」两个数——两个数不相等，
   就说明有人在页面内部又套了一层横向留白（旧版 .mw-flow 的 46rem 居中列就是这样，
   1440 上左边缘比别的屏往里 208px，用户点名骂过这一条）。 */
const geom = (sel, mainSel = "") =>
  p.evaluate(({ ctaSel, mainSel }) => {
    const pg = document.querySelector(".page");
    if (!pg) return null;
    const r = pg.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(pg).paddingLeft);
    /* 主内容块的左边缘。不取「最靠左的可见元素」——旧版顶上那条热身寄语是通栏的，
       它的左边缘正好等于留白内沿，量出来一切正常，而下面真正装内容的那一栏
       （.mw-flow 里居中的 46rem）比它往里 208px。所以按屏点名主内容块来量。 */
    const main = mainSel ? document.querySelector(mainSel) : null;
    let best = Infinity;
    for (const el of pg.querySelectorAll("*")) {
      const b = el.getBoundingClientRect();
      if (b.width < 24 || b.height < 8) continue;
      const s = getComputedStyle(el);
      if (s.position === "fixed" || s.visibility === "hidden" || s.display === "none") continue;
      if (b.left < best) best = b.left;
    }
    let cta = null;
    for (const s of ctaSel) {
      const el = document.querySelector(s);
      if (!el) continue;
      const b = el.getBoundingClientRect();
      cta = { sel: s, bottom: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) };
      break;
    }
    return {
      padEdge: Math.round(r.left + pad),
      /* 右边的留白内沿。「等宽」不只是左边缘对齐——旧版 .mw-flow 现在左边缘贴上了，
         但宽度还卡在 46rem，1440 上右边比别的屏差 416px，看起来仍然是「这一屏比
         别的屏窄一截」。所以左右两边都量。 */
      padEdgeR: Math.round(r.right - parseFloat(getComputedStyle(pg).paddingRight)),
      contentLeft: Number.isFinite(best) ? Math.round(best) : null,
      mainLeft: main ? Math.round(main.getBoundingClientRect().left) : null,
      mainRight: main ? Math.round(main.getBoundingClientRect().right) : null,
      mainSel,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cta,
      vh: innerHeight,
      cls: pg.className,
      /* 屏内大标题层：页名由顶栏面包屑唯一承担，屏里再来一层就是两个页名 */
      bigHeads: [...pg.querySelectorAll("h1, h2")]
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) >= 20)
        .map((el) => el.textContent.trim().slice(0, 20)),
      /* 屏上所有「N 题 / N 道题」的数字。两处不一致是旧版最刺眼的毛病之一：
         机会行右边写「8 题」（这条机会攒了几道预测题），底部发车条写「5 道题」
         （这一场实际问几道），两个数指的不是一件事，摆在同一屏上就是自相矛盾。 */
      qNums: (pg.innerText.match(/(\d+)\s*(道题|题)(?!材)/g) || []).map((s) => parseInt(s, 10)),
    };
  }, { ctaSel: sel, mainSel });

/* 功能清点。防的是改版式的时候把功能一起收没了——收没了和收进折叠里在截图上
   长得一模一样（实战助手的「第几轮」就住在一个折叠里）。
   所以先把 <details> 全打开再数：藏在折叠里算在，压根没渲染才算丢。
   量的是「这件事还有没有入口」，不是控件个数——同一件事三个按钮变一个下拉不算丢。
   几何量在这之前做，因为折叠默认是关的，那才是他进来看到的样子。 */
const inventory = () =>
  p.evaluate(() => {
    const pg = document.querySelector(".page");
    if (!pg) return null;
    pg.querySelectorAll("details").forEach((d) => (d.open = true));
    const n = (s) => pg.querySelectorAll(s).length;
    return {
      // 选机会：名册行
      pickOpp: n(".ls-opp"),
      // 练习是面试官风格 / 作答方式 / 题量，实战是第几轮——都归「这一场怎么设」
      tune: n(".mw-set .seg") + n(".ls-more .seg"),
      // 练习专有：盯哪个重点。四颗一颗都不许少
      focus: n(".mw-chip"),
      // 实战专有：它怎么听到面试官。戴耳机的人全靠这个选择
      hear: n(".ls-audio-opt"),
      /* 实战专有：第二屏入口。同步只走同一浏览器标签页之间的 BroadcastChannel，
         所以真实入口是打开 /second-device 的按钮；手机二维码无法建立这条通道，
         不能把一个扫了也永远等不到内容的装饰码当作功能。 */
      secondDevice: n(".ls-second"),
      /* 这里原来还数一项 mic（屏上有没有提到麦克风）。它只服务于被否决的那批原型：
         实战助手这一屏一切正常时故意不提麦克风，只有出问题才弹那条红条，所以对
         线上这一版要求 mic≥1 会永远失败，不要求又是个没人看的计数——两条都不成立，
         整项删掉。麦克风的实际行为由 check-layout 和这一屏自己的红条逻辑管。 */
      /* 浏览器原生 select 一个都不许有：它展开的是操作系统那张菜单，跟产品不是一套。
         这两屏下拉最多，图快用回原生的诱惑也最大，所以在这儿焊住。 */
      nativeSelects: n("select"),
    };
  });

const CTA_MOCK = [".mw-launch .btn-primary"];
const CTA_LIVE = [".ls-launch .btn-primary"];

/* 夹具删除。原来这一步是最后一行光秃秃的 evaluate，它抛过一次
   `Protocol error (Runtime.callFunctionOn): Promise was collected`——上一条断言刚把
   页面导航到 /app/live，那一屏挂载时还在跑几个异步探测（转写引擎、设备清单、
   麦克风权限），evaluate 里的动态 import 撞上执行上下文重建就被回收了。抛完脚本
   当场退出，两条夹具机会就留在共用工作台里，别的会话打开管线会看到两条凭空出现
   的面试。所以：先导到一张安静的页面再删、删不动重试、并且放进 finally——
   断言挂了也得把工作台还原干净。 */
async function dropFixtures(ids) {
  if (!ids?.length) return;
  for (let i = 0; i < 3; i++) {
    try {
      await p.goto(BASE + "/app", { waitUntil: "networkidle2" });
      await sleep(800);
      const left = await p.evaluate(async (ids) => {
        const s = await import("/src/data/store.ts");
        for (const id of ids) s.removeOpportunity(id);
        s.flushSave();
        const now = new Set((s.getWorkspace().opportunities ?? []).map((o) => o.id));
        return ids.filter((id) => now.has(id));
      }, ids);
      if (!left.length) return;
    } catch (e) {
      console.log("  （夹具清理第 " + (i + 1) + " 次没成功：" + String(e).split("\n")[0] + "）");
    }
    await sleep(600);
  }
  console.log("  ！夹具没删干净，手工清一下：" + ids.join("、"));
}

/* 夹具：两条在面的机会，各带几道预测题。
   上面那段解析测试往工作台里加过一条真机会，`addOpportunity` 之后示例就不再排在
   前面（`sortSamples`），而模拟练习只列「攒了预测题」的机会——不铺夹具的话这两屏
   会渲染成空态，下面每一条都在量一张空屏，全部假失败。题数故意给两条不同的数字：
   「题数只有一个数」那条断言要防的是「机会行印一个数、发车条印另一个数」，
   夹具里两条机会的题数不同，谁再把库存题数印回机会行，这个错一犯就露出来
   （只有一条机会时两个数会碰巧相等，测不出来）。 */
const FIX = await p.evaluate(async () => {
  const s = await import("/src/data/store.ts");
  const mk = (co, role, n) => {
    const o = s.newOpportunity(
      { company: co, role, jd: "岗位描述（验收夹具）", justNow: "刚刚", sourceLabel: "手动添加", stageLabel: "准备面试" },
      {
        location: "上海",
        stage: "interviewing",
        nextAction: { label: "准备面试", verb: "" },
        questions: Array.from({ length: n }, (_, i) => ({
          q: `夹具题 ${i + 1}`,
          why: "验收夹具",
          depth: "core",
          ready: false,
        })),
      },
    );
    s.addOpportunity(o);
    return o.id;
  };
  const ids = [mk("星澜科技", "资深客户成功经理", 8), mk("远屿资本", "投资经理", 3)];
  s.flushSave();
  return ids;
});

/* 从这里到收尾整段包在 try/finally 里：中间任何一条断言把脚本掀了，夹具那两条
   机会也必须删掉。原来没包，`Promise was collected` 抛出来之后夹具就留在了共用
   工作台里。 */
try {

/* 参照屏：经历库。它是最普通的一屏，没有满高布局也没有画布，量它的左边缘最稳。
   「跟别的屏一样宽」这条断言就是拿它当尺子——另一条线正在给验收脚本加跨屏等宽
   断言，这两屏必须跟它对得上。 */
await p.setViewport({ width: 1440, height: 900 });
await p.goto(`${BASE}/app/story`, { waitUntil: "networkidle2" });
await sleep(900);
const refGeom = await geom([]);
ok(refGeom && refGeom.contentLeft === refGeom.padEdge, "参照屏（经历库）自己没套内层留白", `左边缘 ${refGeom?.contentLeft}`);

/* 气质类名：练习那屏是 mock-warm，实战那屏是 live-onair。
   要防的是两屏的气质互相串（练习那屏绿房间的暖、实战那屏红灯上场），不是防改名。 */
const SCREENS = [
  {
    path: "/app/mock",
    name: "模拟面试",
    cta: CTA_MOCK,
    /* 主内容块：居中 46rem 那一栏 */
    main: ".mw-flow .ls-main",
    mood: /\bmock-warm\b/,
    notMood: /\blive-onair\b/,
    oneNum: true,
    /* 放行名单现在空了，这一屏每条都真量。三条是分三次修掉的，按被放行的先后：
       - 「内容左边缘」：.mw-flow 在 .page 的留白里又套了一层居中的 46rem，实测左边缘
         468、比别的屏往里 208。持有 screens.css 的那条线把它从「居中」改成「靠左」，
         这一条先合格。
       - 「内容右边缘」：居中去掉之后宽度还卡在 46rem，实测右边缘 996 而留白内沿
         1412。46rem 那个上限现在也去掉了，横向尺寸全交给 .page。
       - 「题数」：机会行印库存题数、发车条印这一场的题数，实测一屏上七个不同的数。
         机会行那个去掉了，全屏只认发车条那一个。
       放行名单留着一条实际已经通过的条目比不测更坏——脚本会印出「旧版就是这条不合格
       （实测 260，参照 260）」这种自相矛盾的话。所以修完就得从这儿删掉。
       这三条真挂了，去查 screens.css 里 .mw-streak / .mw-flow / .mw-go / .mw-recap
       四条是不是又长出了 width 或 margin: auto，以及有没有人往这一屏加了第二个题数。 */
    legacyBad: new Set(),
    /* 这一屏必须还有的功能。focus 要求正好 4：四颗重点标签少一颗就是丢了一档，
       而不是「换了种排法」。 */
    need: { pickOpp: 1, tune: 3, focus: 4 },
  },
  {
    path: "/app/live",
    name: "实战助手",
    cta: CTA_LIVE,
    main: ".ls-grid",
    mood: /\blive-onair\b/,
    notMood: /\bmock-warm\b/,
    oneNum: false,
    /* 实战助手在等宽这条上本来就是合格的（它没套内层居中列），所以不放行 */
    legacyBad: new Set(),
    /* mic 不在要求里：这一屏在一切正常时压根不提麦克风（只有出问题才弹那条红条）。 */
    need: { pickOpp: 1, tune: 1, hear: 1, secondDevice: 1 },
  },
];

for (const s of SCREENS) {
  {
    const url = `${BASE}${s.path}`;
    const tag = s.name;
    await p.goto(url, { waitUntil: "networkidle2" });
    await sleep(900);
    const g = await geom(s.cta, s.main);
    if (!g) {
      ok(false, `${tag}：这一屏渲染出来了`);
      continue;
    }
    // 防的是：页面内部又套一层横向留白，这两屏的内容比别的屏往里缩一大截
    ok(
      g.mainLeft === g.padEdge && g.mainLeft === refGeom.contentLeft,
      `${tag}：内容左边缘跟别的屏一致`,
      `${g.mainLeft} vs 参照 ${refGeom.contentLeft}` +
        (g.mainLeft === g.padEdge ? "" : "　（往里缩了，去查 screens.css 的 .mw-flow 是不是又居中了）"),
    );
    /* 防的是：左边缘贴上了，宽度还窄一截——「等宽」是两边都对齐，不只是左边。
       练习那屏的列曾经卡在 46rem（1440 上右边差 416px），那个上限已经去掉。 */
    if (!s.legacyBad.has("等宽右"))
      ok(g.mainRight === g.padEdgeR, `${tag}：内容右边缘也到边，跟别的屏一样宽`, `${g.mainRight} vs 留白内沿 ${g.padEdgeR}`);
    else skip(`${tag}：内容右边缘也到边，跟别的屏一样宽`, `这一屏的列卡在 46rem（实测 ${g.mainRight}，留白内沿 ${g.padEdgeR}），已知未修`);
    // 防的是：页面自己横向滚。宽东西该自己滚，页面永远不许滚
    ok(g.overflow <= 0, `${tag}：页面没有横向滚动条`, `溢出 ${g.overflow}px`);
    // 防的是：主行动被推到第一屏外面——1440×900 是最常见的笔电，他不该滚一下才看见「开始」
    ok(!!g.cta && g.cta.bottom <= g.vh && g.cta.w > 40, `${tag}：主行动在 1440×900 下不用滚就看得见`, g.cta ? `${g.cta.sel} 底边 ${g.cta.bottom}/${g.vh}` : "找不到主行动");
    // 防的是：两屏的气质互相串。练习是绿房间（暖、可以答错），实战是红灯上场，不许拉平
    ok(s.mood.test(g.cls) && !s.notMood.test(g.cls), `${tag}：气质类名没串到隔壁`, g.cls);
    // 防的是：屏内又长出一层大标题，页名跟顶栏面包屑重复
    ok(g.bigHeads.length === 0, `${tag}：屏内没有大标题层`, g.bigHeads.join("｜"));
    if (s.oneNum) {
      // 防的是：一屏上出现两个题数（机会行的「8 题」和发车条的「5 道题」）
      const uniq = [...new Set(g.qNums)];
      if (!s.legacyBad.has("题数"))
        ok(uniq.length <= 1, `${tag}：题数只有一个数`, `屏上出现 ${JSON.stringify(g.qNums)}`);
      else skip(`${tag}：题数只有一个数`, `这一屏就是这条不合格（实测 ${JSON.stringify(g.qNums)}），已知未修`);
    }

    /* 功能清点放在几何之后：它会把折叠全打开，打开之后的高度不是他进来看到的高度。 */
    const inv = await inventory();
    const want = { ...s.need };
    const lost = Object.entries(want).filter(([k, v]) => (inv?.[k] ?? 0) < v);
    // 防的是：版式收干净了，功能跟着收没了。折叠里的算在——藏起来不算丢，没渲染才算
    ok(lost.length === 0, `${tag}：功能一个都没丢`, lost.length ? `缺：${lost.map(([k, v]) => `${k}<${v}`).join("、")}` : JSON.stringify(inv));
    // 防的是：图快用回浏览器原生下拉，展开的是操作系统那张菜单，跟产品不是一套
    ok((inv?.nativeSelects ?? 0) === 0, `${tag}：没有浏览器原生下拉`, `原生 select ${inv?.nativeSelects} 个`);
  }
}

/* ---- 窄屏与矮屏的退路 -------------------------------------------------------
   满高布局在这两种屏上必须退回整页滚动、主行动始终可达。这一条以前没测过，
   而它恰恰是满高布局最容易坏的地方：定高栏在矮屏上会把内容齐刷刷切掉半行。
   documentElement 是不滚的（壳自己有一层滚动容器），所以量的是真正在滚的那一层。
   「可达」的判据是两条都成立：他进来不用滚就看得见，以及滚到底之后它还在视口里
   （吸底/吸顶的那几处靠后一条兜住）。 */
const SMALL = [
  ["375×812 手机", 375, 812],
  ["1440×700 把窗口拖矮", 1440, 700],
  ["1024×500 极矮", 1024, 500],
  ["820×600 又窄又矮", 820, 600],
];
for (const s of SCREENS) {
  {
    const bad = [];
    for (const [vn, w, h] of SMALL) {
      await p.setViewport({ width: w, height: h });
      await p.goto(`${BASE}${s.path}`, { waitUntil: "networkidle2" });
      await sleep(600);
      const r = await p.evaluate((ctaSel) => {
        let el = null;
        for (const sel of ctaSel) { const e = document.querySelector(sel); if (e) { el = e; break; } }
        if (!el) return { missing: true };
        const first = el.getBoundingClientRect().bottom <= innerHeight;
        // 找真正在滚的那一层，滚到底，再看主行动还在不在视口里
        let sc = document.scrollingElement;
        for (let n = document.querySelector(".page"); n; n = n.parentElement) {
          const st = getComputedStyle(n);
          if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight - n.clientHeight > 1) { sc = n; break; }
        }
        sc.scrollTop = sc.scrollHeight;
        const b = el.getBoundingClientRect();
        return { first, after: b.top < innerHeight && b.bottom > 0, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      }, s.cta);
      if (r.missing) bad.push(`${vn}：找不到主行动`);
      else if (!r.first) bad.push(`${vn}：进来要滚才看得见`);
      else if (!r.after) bad.push(`${vn}：滚到底就没了`);
      else if (r.overflow > 0) bad.push(`${vn}：横向溢出 ${r.overflow}px`);
    }
    ok(bad.length === 0, `${s.name}：窄屏矮屏上主行动始终可达`, bad.length ? bad.join("；") : `${SMALL.length} 种小屏都过`);
  }
}
await p.setViewport({ width: 1440, height: 900 });

/* ---- 面试间的复盘那一屏 -----------------------------------------------------
   上面量的是「进场之前」，进场之后的复盘（MockRoom 的 debrief）没人量过，
   而它同时违反两条版式硬标准。这里走进去真量一次并印出数字：
   现在是印成跳过（已知不合格、等排期），不是冒充通过——把数字焊在验收里，
   免得它只活在一次对话的总结里，下一轮没人记得。
   修的时候要动的是 screens.css 的 .mir-db-* 那一块（.mock-room 把 .page 的
   padding 归零、.mir-db-head/.mir-db-main/.mir-db-launch 又自己 860 居中），
   那个文件当时归另一条线，所以上一轮只记账没动手；2026.08.13 修完了，两条都转成真断言。
   修法见 styles/live.css 末尾那一段注释：按 data-phase 把归零收窄到驾驶舱那两档，
   复盘屏拿回 .page 的留白，正文用 --w-read 最大宽度加左对齐（不是居中）。 */
{
  await p.goto(`${BASE}/app/mock`, { waitUntil: "networkidle2" });
  await sleep(900);
  await p.evaluate(() => document.querySelector(".mw-launch .btn-primary")?.click());
  await sleep(1300);
  // 设置页一次开始 → live → debrief：照真实操作路径进入。
  for (let i = 0; i < 8; i++) {
    if ((await p.evaluate(() => document.querySelector(".page")?.dataset.phase)) === "debrief") break;
    await p.evaluate(() => {
      const b = [...document.querySelectorAll(".page button")].find((x) => /开始|结束这一场|结束/.test(x.textContent));
      b?.click();
    });
    await sleep(800);
  }
  const db = await p.evaluate(() => {
    const pg = document.querySelector(".page");
    if (!pg || pg.dataset.phase !== "debrief") return null;
    const r = pg.getBoundingClientRect();
    const cs = getComputedStyle(pg);
    const head = document.querySelector(".mir-db-head");
    const h1 = document.querySelector(".mir-db-title");
    return {
      padL: Math.round(r.left + parseFloat(cs.paddingLeft)),
      headL: head ? Math.round(head.getBoundingClientRect().left) : null,
      h1: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
      h1txt: h1 ? h1.textContent.trim().slice(0, 24) : "",
    };
  });
  if (!db) skip("复盘屏：内容左边缘跟别的屏一致", "这一次没点进复盘（模型/时序），下次重跑");
  else {
    // 防的是：复盘屏在 .page 里又套一层 860 居中列，左边缘比别的屏往里一大截
    ok(db.headL === refGeom.contentLeft, "复盘屏：内容左边缘跟别的屏一致", `${db.headL}，参照 ${refGeom.contentLeft}`);
    /* 防的是：屏内又长出一层大标题（页名该由顶栏面包屑唯一承担）。
       原来是 20px 的 h1「复盘 / 行为面 / 某公司」，现在整层去掉，剩下的上下文并成一行小字。
       判据用「有没有 h1」而不是「字号小于 20」——字号调小了还是一层标题。 */
    ok(!db.h1, "复盘屏：屏内没有大标题层", db.h1 ? `还有 ${db.h1}px 的 h1「${db.h1txt}」` : "没有 h1");
  }
}
await p.setViewport({ width: 1440, height: 900 });

} finally {
  /* 收尾：夹具那两条机会删掉。留在真实工作台里，下一个人打开管线会看到两条
     凭空出现的面试——今天就这么发生过一次。 */
  await dropFixtures(FIX);
}

await p.close();
b.disconnect();
const tail = skipped.length ? `（另有 ${skipped.length} 条因环境缺条件跳过：${skipped.join("、")}）` : "";
console.log(
  fails.length
    ? `\n不通过，${fails.length} 条：\n` + fails.map((f) => "  - " + f).join("\n") + (tail ? "\n" + tail : "")
    : `\n作战室验收通过。${tail}`
);
process.exit(fails.length ? 1 : 0);
