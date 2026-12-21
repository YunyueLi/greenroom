#!/usr/bin/env node

import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const APP = join(ROOT, "app-v2");
const sourceCatalog = JSON.parse(readFileSync(join(ROOT, "config/job-source-catalog.json"), "utf8"));
const defaultCnSourceIds = sourceCatalog.cnSources.map((source) => source.id);
const base = (process.env.GR_BASE || "http://127.0.0.1:5347").replace(/\/$/, "");
const evidenceDir = process.env.GR_EVIDENCE_DIR || "/tmp";
mkdirSync(evidenceDir, { recursive: true });
const evidencePath = (name) => join(evidenceDir, name);
const req = createRequire(join(APP, "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const executablePath = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await puppeteer.launch({ executablePath, headless: "new" });
const page = await browser.newPage();
await page.setCacheEnabled(false);
const failures = [];
await page.setRequestInterception(true);
page.on("request", (request) => {
  const url = request.url();
  if (url.startsWith(base) || url.startsWith("data:") || url.startsWith("blob:")) void request.continue();
  else void request.abort();
});

function check(condition, message, detail = "") {
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}${detail ? `　${detail}` : ""}`);
  if (!condition) failures.push(message);
}

const at = "2026-09-02T08:00:00.000Z";
const source = (id, groupId, label, status, detail) => ({
  id,
  groupId,
  label,
  status,
  fetchedCount: 0,
  keptCount: 0,
  fetchedAt: at,
  page: 1,
  hasMore: false,
  detail,
});
const workspace = {
  v: 2,
  savedAt: at,
  touched: true,
  bullets: {},
  stories: [],
  opportunities: [{
    id: "opp-tencent",
    company: "腾讯",
    role: "AI 产品经理",
    location: "深圳",
    stage: "sourced",
    updated: "刚刚",
    nextAction: { label: "", verb: "" },
    risk: { level: "low", label: "" },
  }],
  jobSearch: {
    resultContract: "verified-job-v3",
    at,
    terms: ["AI产品经理", "AI 产品经理", "游戏商业化"],
    taken: {},
    sources: [
      source("cn:tencent", "cn", "腾讯", "timeout", "upstream timeout after 15000ms"),
      source("cn:meituan", "cn", "美团", "success"),
      { ...source("ats:openai:openai-ashby", "ats", "OpenAI · Ashby", "source-insufficient", "insufficient-evidence"), channelId: "openai-ashby" },
    ],
    hits: [
      {
        id: "job-tencent",
        source: "cn",
        sourceLabel: "腾讯",
        company: "腾讯",
        role: "AI 产品经理",
        location: "深圳",
        comp: "40–60k",
        url: "https://careers.example.com/tencent",
        tags: ["产品"],
        snippet: "",
        jd: "",
        lang: "zh",
        score: 82,
        why: "生成式 AI 与游戏平台经验符合岗位要求",
        gap: "无明确短板",
      },
      {
        id: "job-meituan",
        source: "cn",
        sourceLabel: "美团",
        company: "美团",
        role: "商业化产品经理",
        location: "北京",
        comp: "35–55k",
        url: "https://careers.example.com/meituan",
        tags: ["商业化"],
        snippet: "",
        jd: "",
        lang: "zh",
        score: 71,
        why: "商业化策略与跨团队协作经验符合岗位要求",
        gap: "需要确认到岗时间",
        stableIdentity: "cn:meituan:job-meituan",
        conflicts: { comp: ["35–55k", "40–60k"] },
        duplicateCandidateIds: ["job-netease", "job-tencent-beijing"],
        sourceRefs: [
          { source: "cn", sourceLabel: "企业职位页", id: "job-meituan", url: "https://careers.example.com/meituan", values: { comp: "35–55k" } },
          { source: "cn", sourceLabel: "申请页", id: "job-meituan-apply", url: "https://careers.example.com/meituan/apply", values: { comp: "40–60k" } },
        ],
      },
      {
        id: "job-netease",
        source: "cn",
        sourceLabel: "网易",
        company: "网易",
        role: "游戏商业化策划",
        location: "杭州",
        comp: "25–45k",
        url: "https://careers.example.com/netease",
        tags: ["游戏"],
        snippet: "",
        jd: "",
        lang: "zh",
        score: 64,
        why: "游戏行业与商业化项目经验相关",
        gap: "需要确认具体产品品类",
        conflicts: { location: ["杭州", "上海"] },
        duplicateCandidateIds: ["job-meituan"],
        stableIdentity: "ashby:netease:job-netease",
        applyUrl: "https://careers.example.com/netease/apply",
        deadlineAt: "2026-09-30T23:59:59.999Z",
        employmentType: "全职",
        sourceRefs: [
          { source: "ats", sourceLabel: "企业职位页", id: "job-netease", url: "https://careers.example.com/netease", values: { location: "杭州" } },
          { source: "ats", sourceLabel: "申请页", id: "job-netease-apply", url: "https://careers.example.com/netease/apply", values: { location: "上海" } },
        ],
      },
      {
        id: "job-tencent-beijing",
        source: "cn",
        sourceLabel: "腾讯",
        company: "腾讯",
        role: "AI 产品经理",
        location: "北京",
        comp: "45–65k",
        url: "https://careers.example.com/tencent-beijing",
        tags: ["产品"],
        snippet: "",
        jd: "",
        lang: "zh",
        score: 80,
        why: "同岗位名称但工作城市不同",
      },
    ],
  },
};

async function seed(width, height, data = workspace, expectRows = true) {
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: width <= 640, hasTouch: width <= 640 });
  await page.goto(`${base}/privacy.html`, { waitUntil: "domcontentloaded" });
  await page.evaluate((data) => {
    const payload = btoa(JSON.stringify({ sub: "ui-review", email: "ui-review@example.test", aal: "aal2", exp: 4102444800 })).replace(/=+$/, "");
    localStorage.clear();
    localStorage.setItem("gr_session", JSON.stringify({
      access_token: `e30.${payload}.fixture`,
      user_id: "ui-review",
      email: "ui-review@example.test",
      expires_at: 4102444800,
    }));
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem("gr_ai", "0");
    localStorage.setItem("gr_rail", "0");
    localStorage.setItem("gr_prefs", JSON.stringify({ theme: "light", paper: "cool", showTrace: false, stream: true, v: 2 }));
    localStorage.setItem("gr_workspace", JSON.stringify(data));
  }, data);
  await page.goto(`${base}/app/discover?verify=${commit.slice(0, 12)}`, { waitUntil: "networkidle2" });
  if (!expectRows) return;
  try {
    await page.waitForSelector("[data-job-result]", { timeout: 15_000 });
  } catch (error) {
    const state = await page.evaluate(() => ({ path: location.pathname, text: document.body.innerText.slice(0, 500), session: !!localStorage.getItem("gr_session"), workspace: !!localStorage.getItem("gr_workspace") }));
    throw new Error(`找岗位夹具未加载：${JSON.stringify(state)}`, { cause: error });
  }
}


/* 来源详情必须通过用户可见入口打开，不能直接改 DOM 的 open 状态。 */
async function openSourceDetails() {
  await page.click(".disc-source-trigger");
  await page.waitForSelector('.disc-source-panel[role="dialog"]', { visible: true });
}

async function closeSourceDetails(method = "escape") {
  if (method === "button") await page.click('.disc-source-panel button[aria-label="关闭"]');
  else await page.keyboard.press("Escape");
  await page.waitForSelector(".disc-source-panel", { hidden: true });
  await page.waitForFunction(() => document.activeElement?.matches(".disc-source-trigger"));
}

async function clickFailedSourceRetry() {
  const inlineRetry = await page.$(".disc-recovery");
  if (inlineRetry && await inlineRetry.evaluate((node) => node.textContent?.includes("重试"))) {
    await inlineRetry.click();
    return;
  }
  await openSourceDetails();
  const buttons = await page.$$(".disc-source-panel button");
  for (const button of buttons) {
    if (await button.evaluate((node) => /重试.*来源/.test(node.textContent ?? ""))) {
      await button.click();
      await page.waitForSelector(".disc-source-panel", { hidden: true });
      return;
    }
  }
  throw new Error("missing unfinished-source retry action");
}

/* 等生产 store 的当前搜索快照真正落盘，不能猜测它的合并写入窗口。 */
async function waitForSearchPersistence(idle = true) {
  await page.waitForFunction(async (idle) => {
    if (idle && document.querySelector(".disc-phase")) return false;
    const store = await import("/src/data/store.ts");
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return JSON.stringify(saved) === JSON.stringify(store.getWorkspace().jobSearch);
  }, { timeout: 10_000 }, idle);
}

try {
  console.log(`\n找岗位界面专项验收 · ${commit}`);
  await seed(1440, 900);
  await page.waitForFunction(() => {
    const search = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return search?.plan?.version === "job-search-plan-v8"
      && search?.execution?.version === "job-search-execution-v2"
      && Array.isArray(search?.receipts)
      && Array.isArray(search?.sources);
  });
  const desktop = await page.evaluate(() => {
    const text = document.body.innerText;
    const search = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      chips: document.querySelectorAll(".disc-chip").length,
      rows: document.querySelectorAll("[data-job-result]").length,
      usesOpportunityPattern: !!document.querySelector(".disc-results.ls-opps .disc-result.ls-opp .ls-opp-copy"),
      compactStatus: {
        bars: document.querySelectorAll(".disc-bar").length,
        triggers: document.querySelectorAll(".disc-bar .disc-source-trigger").length,
        mountedDetails: document.querySelectorAll(".disc-source-panel, .disc-source-audit-row").length,
        legacyStatusRegions: document.querySelectorAll(".disc-notice, details.disc-source-audit, .disc-resume-boost, .disc-progress-detail").length,
        resumeInSearch: !!document.querySelector(".disc-search-options .disc-resume-link[title]"),
        expandedDiagnostics: text.includes("无法核实为官方单一岗位") || text.includes("来源执行明细") || text.includes("更新于"),
      },
      leaksDiagnostics: ["本轮实际请求", "字段结构已变化", "游标", "缓存", "upstream timeout"].some((item) => text.includes(item)),
      visibleActions: [...document.querySelectorAll(".disc-result-actions")].map((node) => node.querySelector(".disc-save")?.getAttribute("aria-label") ?? ""),
      recovered: {
        plan: search?.plan?.version,
        execution: search?.execution?.version,
        receipts: Array.isArray(search?.receipts),
        sources: Array.isArray(search?.sources),
      },
    };
  });
  check(desktop.overflow <= 1, "桌面页面无横向溢出", String(desktop.overflow));
  check(desktop.chips === 2, "空格差异的重复目标岗位只显示一次", String(desktop.chips));
  check(desktop.rows === 4 && desktop.usesOpportunityPattern, "岗位复用模拟面试与机会管线的统一身份列表", String(desktop.rows));
  check(desktop.compactStatus.bars === 1 && desktop.compactStatus.triggers === 1
      && desktop.compactStatus.mountedDetails === 0 && desktop.compactStatus.legacyStatusRegions === 0
      && desktop.compactStatus.resumeInSearch && !desktop.compactStatus.expandedDiagnostics,
    "默认页面仅保留一条结果汇总；来源、警告与更新时刻按需查看，简历入口融入搜索区",
    JSON.stringify(desktop.compactStatus));
  check(!desktop.leaksDiagnostics, "默认页面不泄露内部诊断信息");
  check(desktop.visibleActions[0]?.includes("查看机会") && !desktop.visibleActions[0]?.includes("开始申请"), "已保存岗位仅提供查看入口");
  check(desktop.visibleActions[3]?.includes("保存到管线"), "同公司同岗位的不同城市不会被误认为已保存");
  check(desktop.recovered.plan === "job-search-plan-v8" && desktop.recovered.execution === "job-search-execution-v2"
      && desktop.recovered.receipts && desktop.recovered.sources,
  "生产旧形状会迁移为可恢复的计划、执行队列、回执和来源状态", JSON.stringify(desktop.recovered));
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-desktop.png"), fullPage: true });
  await openSourceDetails();
  const sourcePanel = await page.evaluate(() => {
    const panel = document.querySelector(".disc-source-panel");
    const text = panel?.textContent ?? "";
    return {
      label: panel?.getAttribute("aria-label"),
      expanded: document.querySelector(".disc-source-trigger")?.getAttribute("aria-expanded"),
      hasInsufficientWarning: text.includes("无法核实为官方单一岗位") && text.includes("未生成可保存岗位"),
      hasUpdatedAt: !!panel?.querySelector(".disc-source-updated"),
      hasSummary: !!panel?.querySelector(".disc-source-audit-summary"),
      leaksDiagnostics: ["本轮实际请求", "字段结构已变化", "游标", "缓存", "upstream timeout"].some((item) => text.includes(item)),
    };
  });
  check(sourcePanel.label === "搜索详情" && sourcePanel.expanded === "true"
      && sourcePanel.hasInsufficientWarning && sourcePanel.hasUpdatedAt && sourcePanel.hasSummary && !sourcePanel.leaksDiagnostics,
    "点击结果栏可查看来源说明和更新时刻，仍不泄露内部诊断信息", JSON.stringify(sourcePanel));
  await closeSourceDetails();
  check(await page.evaluate(() => !document.querySelector(".disc-source-panel")
      && document.activeElement?.matches(".disc-source-trigger")
      && document.querySelector(".disc-source-trigger")?.getAttribute("aria-expanded") === "false"),
    "Escape 关闭来源详情并卸载内容，焦点返回原结果栏入口");
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    const prior = data.jobSearch.execution;
    const queue = prior.queue.slice(0, 1);
    data.jobSearch.execution = {
      ...prior,
      status: "limit-reached",
      queue,
      deferredUnits: [],
      nextIndex: 0,
      completedUnitIds: {},
      hasMoreByUnit: {},
      nextCursorByUnit: {},
      page: queue[0]?.page ?? 1,
    };
    localStorage.setItem("gr_workspace", JSON.stringify(data));
  });
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForFunction(() => document.querySelector(".disc-bar .disc-recovery")?.textContent?.includes("继续"));
  const safetyBar = await page.evaluate(() => ({
    bars: document.querySelectorAll(".disc-bar").length,
    button: document.querySelector(".disc-bar .disc-recovery")?.textContent ?? "",
    detailsMounted: !!document.querySelector(".disc-source-panel"),
  }));
  await openSourceDetails();
  const safetyNotice = await page.evaluate(() => document.querySelector(".disc-source-explanation")?.textContent ?? "");
  check(safetyBar.bars === 1 && !safetyBar.detailsMounted && safetyBar.button.includes("继续")
      && safetyNotice.includes("已达到本轮安全读取上限") && safetyNotice.includes("剩余 1 个来源分页已保存"),
    "安全上限在结果栏提供继续入口，来源详情说明已保存的续查位置", JSON.stringify({ safetyBar, safetyNotice }));
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-safety.png"), fullPage: true });
  await closeSourceDetails("button");

  /* 78 条已完成结果 + 1 个失败入口：显示更多只改本地渲染；重试期间即使已经拿到
     新岗位并进入模型评分，用户取消也必须原样保留上一次提交的结果与来源事实。 */
  await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const store = await import("/src/data/store.ts");
    let data = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    data.resumeText = "五年互联网产品经验，负责过平台产品规划、用户研究、数据分析与跨团队交付。";
    /* 使用生产迁移后的成品身份；未绑定旧评分应失效，不能用旧夹具绕过主线保护。 */
    store.replaceWorkspace(data);
    data = store.getWorkspace();
    const resumeArtifactId = store.currentResumeArtifact(data)?.artifactId ?? null;
    const plan = search.compileJobSearchPlan(
      ["产品经理"],
      ["cn", "ats"],
      {},
      { "产品经理": ["product manager"] },
      true,
      resumeArtifactId,
    );
    const initial = search.createSearchExecution(plan);
    const batchUnit = initial.queue.find((candidate) => candidate.sourceId === "ats");
    const channelId = batchUnit.channelIds[0];
    const unit = { ...batchUnit, channelId, channelIds: [channelId] };
    const identity = sources.SOURCE_AUDIT_IDENTITIES.find((candidate) => candidate.channelId === channelId);
    const failedSource = {
      id: identity.id,
      groupId: "ats",
      channelId: unit.channelId,
      label: identity.label,
      status: "network-error",
      fetchedCount: 0,
      keptCount: 0,
      requestCount: 0,
      fetchedAt: "2026-09-04T08:00:00.000Z",
      observedAt: "2026-09-04T08:00:00.000Z",
      page: 1,
      hasMore: false,
      detail: "offline",
    };
    const execution = search.createSearchExecution(plan, 1, [unit]);
    execution.nextIndex = 1;
    execution.completedUnitIds = { [unit.id]: true };
    execution.attemptsByUnit = { [unit.id]: 1 };
    execution.status = "partial";
    const receipt = {
      attemptId: `${execution.id}:${unit.id}:a1`,
      attemptNumber: 1,
      unitId: unit.id,
      executionId: execution.id,
      planId: plan.id,
      queryId: unit.queryId,
      queryIds: unit.queryIds,
      query: "产品经理",
      queryVariants: ["产品经理", "product manager"],
      targetIds: plan.queryEntries[0].targetIds,
      sourceId: "ats",
      channelId: unit.channelId,
      channelIds: unit.channelIds,
      page: 1,
      startedAt: "2026-09-04T08:00:00.000Z",
      finishedAt: "2026-09-04T08:00:01.000Z",
      requests: 0,
      resultCount: 0,
      sources: [failedSource],
    };
    const hits = Array.from({ length: 78 }, (_, index) => ({
      id: `committed-${index + 1}`,
      resumeArtifactId,
      stableIdentity: `fixture:committed-${index + 1}`,
      source: "ats",
      sourceLabel: "已核验企业职位页",
      company: `测试公司 ${String(index + 1).padStart(2, "0")}`,
      role: "产品经理",
      location: index % 2 ? "北京" : "上海",
      comp: "30–50k",
      url: `https://jobs.example.com/committed-${index + 1}`,
      applyUrl: `https://jobs.example.com/committed-${index + 1}/apply`,
      tags: ["产品"],
      snippet: "负责产品规划与跨团队协作。",
      jd: "岗位职责：负责产品规划、用户研究、路线图制定和跨团队交付。任职要求：具备完整产品经验，能够基于数据判断优先级，并与设计、研发、运营共同推动复杂项目落地。",
      lang: "zh",
      score: 80 - (index % 20),
      why: "产品职责与经验方向一致",
      gap: "需要确认行业经验",
    }));
    data.jobSearch = {
      resumeArtifactId,
      resultContract: "verified-job-v3",
      at: "2026-09-04T08:00:01.000Z",
      terms: ["产品经理"],
      taken: {},
      plan,
      execution,
      receipts: [receipt],
      sources: [failedSource],
      hits,
    };
    localStorage.setItem("gr_disc_lang", "all");
    localStorage.setItem("gr_workspace", JSON.stringify(data));
  });
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector("[data-job-result]", { timeout: 15_000 });
  const transactionReady = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return {
      rows: document.querySelectorAll("[data-job-result]").length,
      retry: /重试.*来源/.test(document.querySelector(".disc-bar .disc-recovery")?.textContent ?? ""),
      plan: saved?.plan?.version,
      planId: saved?.plan?.id,
      executionPlanId: saved?.execution?.planId,
      receipts: saved?.receipts?.length,
      sourceStatus: saved?.sources?.[0]?.status,
    };
  });
  check(transactionReady.rows === 20 && transactionReady.retry,
    "78 条事务夹具恢复后提供精确失败来源重试", JSON.stringify(transactionReady));

  await openSourceDetails();
  const audit = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const details = document.querySelector(".disc-source-panel");
    const rows = [...document.querySelectorAll(".disc-source-audit-row")];
    const ids = rows.map((row) => row.getAttribute("data-source-id"));
    const failed = rows.find((row) => row.getAttribute("data-source-id")?.startsWith("ats:openai:"));
    return {
      expected: sources.SOURCE_AUDIT_IDENTITIES.length,
      count: rows.length,
      unique: new Set(ids).size,
      failedText: failed?.textContent ?? "",
      summary: details?.querySelector(".disc-source-audit-summary")?.textContent ?? "",
    };
  });
  check(audit.count === audit.expected && audit.unique === audit.expected
      && audit.failedText.includes("第 1 页") && audit.failedText.includes("读取失败") && audit.failedText.includes("可继续")
      && audit.summary.includes("1 可继续") && audit.summary.includes("229 已结束未完成"),
  "来源明细逐公司 / channel 唯一展示页码、终态与待继续状态", JSON.stringify(audit));
  await closeSourceDetails("button");

  const callsBeforeMore = await page.evaluate(() => {
    window.__p1JobSearchCalls = 0;
    return window.__p1JobSearchCalls;
  });
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "显示更多已有结果");
    if (!(button instanceof HTMLElement)) throw new Error("missing local more button");
    button.click();
  });
  await page.waitForFunction(() => document.querySelectorAll("[data-job-result]").length === 40);
  const localMore = await page.evaluate(() => ({
    rows: document.querySelectorAll("[data-job-result]").length,
    calls: window.__p1JobSearchCalls,
  }));
  check(callsBeforeMore === 0 && localMore.rows === 40 && localMore.calls === 0,
    "显示更多只展开已保存结果，不触发来源网络续查", JSON.stringify(localMore));

  const transactionWorkspace = await page.evaluate(() => JSON.parse(localStorage.getItem("gr_workspace") || "{}"));
  const installTransactionMock = async () => page.evaluate((fallbackCnSourceIds) => {
    const nativeFetch = window.fetch.bind(window);
    const baseline = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    window.__p1Baseline = JSON.stringify({
      hitIds: baseline.hits.map((hit) => hit.id),
      sources: baseline.sources,
      receipts: baseline.receipts,
    });
    window.__p1JobSearchCalls = 0;
    window.__p1ScoreRequested = 0;
    window.__p1GenMode = "hang";
    window.fetch = (input, init = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith("/api/job-search")) {
        window.__p1JobSearchCalls += 1;
        const body = JSON.parse(String(init.body || "{}"));
        const channelIds = body.channelIds || [];
        const channelId = channelIds[0];
        const at = new Date().toISOString();
        return Promise.resolve(Response.json({
          jobs: [{
            id: "retry-new-job",
            stableIdentity: "ashby:openai:retry-new-job",
            platformId: "ashby",
            companyId: "openai",
            channelId,
            matchedQueryIds: body.queryGroups?.map((group) => group.id) || ["query"],
            role: "Product Manager, Platform",
            company: "OpenAI",
            location: "San Francisco",
            comp: "USD 180000–240000",
            url: "https://jobs.ashbyhq.com/openai/retry-new-job",
            applyUrl: "https://jobs.ashbyhq.com/openai/retry-new-job/application",
            jd: "Responsibilities: own the platform product roadmap, customer discovery, prioritization, analytics, and cross-functional delivery with design and engineering. Requirements: substantial product management experience, clear written communication, data-informed judgment, and experience shipping complex software products for demanding customers.",
            fetchedAt: at,
            source: { platformId: "ashby", platformLabel: "Ashby", companyId: "openai", channelId },
            verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
          }],
          sources: channelIds.map((sourceChannelId, index) => ({
            id: `ats:${sourceChannelId}:${sourceChannelId}`,
            platformId: "ashby",
            companyId: sourceChannelId,
            channelId: sourceChannelId,
            label: sourceChannelId,
            status: index === 0 ? "success" : "zero-results",
            rawCount: index === 0 ? 1 : 0,
            matchedCount: index === 0 ? 1 : 0,
            returnedCount: index === 0 ? 1 : 0,
            requestCount: 1,
            fetchedAt: at,
            coverage: "complete",
            hasMore: false,
          })),
          resultStatus: "success",
          page: 1,
          hasMore: false,
          coverage: { state: "complete", totalChannels: channelIds.length, startedChannels: channelIds.length, pendingChannels: 0, remainingChannels: 0 },
          contractVersion: "official-job-v7",
          searchedAt: at,
          requestCount: channelIds.length,
        }));
      }
      if (url.includes("/api/cn-jobs")) {
        const parsed = new URL(url, window.location.origin);
        const requestedSources = (parsed.searchParams.get("src") || "")
          .split(",")
          .map((source) => source.trim())
          .filter(Boolean);
        const sourceIds = requestedSources.length ? requestedSources : fallbackCnSourceIds;
        const at = new Date().toISOString();
        return Promise.resolve(Response.json({
          jobs: [],
          sources: sourceIds.map((sourceId) => ({
            id: sourceId,
            label: sourceId,
            status: "zero-results",
            count: 0,
            requestCount: 1,
            fetchedAt: at,
            page: 1,
            hasMore: false,
          })),
        }));
      }
      if (url.endsWith("/api/gen")) {
        window.__p1ScoreRequested += 1;
        if (window.__p1GenMode === "fail") {
          return Promise.resolve(Response.json({ error: "fixture scoring failure" }, { status: 503 }));
        }
        return new Promise((resolve, reject) => {
          const abort = () => reject(new DOMException("aborted", "AbortError"));
          if (init.signal?.aborted) abort();
          else init.signal?.addEventListener("abort", abort, { once: true });
        });
      }
      return nativeFetch(input, init);
    };
  }, defaultCnSourceIds);
  await installTransactionMock();

  /* 普通“更新结果”也必须走草稿事务，不能只保护失败来源重试。 */
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "更新结果");
    if (!(button instanceof HTMLElement)) throw new Error("missing refresh results button");
    button.click();
  });
  await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  await waitForSearchPersistence();
  check(await page.evaluate(() => window.__p1ScoreRequested === 0), "搜索完成时不发起任何评分请求");
  await page.click(".disc-assess");
  await page.waitForFunction(() => window.__p1ScoreRequested > 0, { timeout: 15_000 });
  await waitForSearchPersistence(false);
  const duringFreshSearch = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return {
      committedHits: saved.hits?.length,
      draftHits: saved.draft?.hits?.length,
      draftPlan: saved.draft?.plan?.version,
      draftExecution: saved.draft?.execution?.version,
      draftReceipts: saved.draft?.receipts?.length,
      visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
    };
  });
  const freshCancelState = await page.evaluate(() => ({
    scoreRequests: window.__p1ScoreRequested,
    searchCalls: window.__p1JobSearchCalls,
    phase: document.querySelector(".disc-phase")?.textContent?.trim() || "",
    buttons: [...document.querySelectorAll(".disc-hunt button")].map((node) => node.textContent?.trim()),
    notices: [...document.querySelectorAll(".notice, .disc-error, [role=alert]")].map((node) => node.textContent?.trim()),
    draft: (() => {
      const search = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
      const draft = search?.draft;
      return {
        hits: draft?.hits?.length,
        sources: draft?.sources?.reduce((states, source) => {
          states[source.status] = (states[source.status] || 0) + 1;
          return states;
        }, {}),
        execution: draft?.execution && {
          status: draft.execution.status,
          nextIndex: draft.execution.nextIndex,
          queue: draft.execution.queue?.length,
        },
      };
    })(),
    pageText: document.querySelector("main")?.textContent?.replace(/\s+/g, " ").slice(0, 1_000) || "",
  }));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".disc-hunt button")].find((node) => node.textContent?.trim() === "取消");
    if (!(button instanceof HTMLElement)) return false;
    button.click();
    return true;
  }).then((clicked) => {
    if (!clicked) throw new Error(`missing cancel button: ${JSON.stringify(freshCancelState)}`);
  });
  await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  await waitForSearchPersistence();
  const afterFreshCancel = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    const baseline = JSON.parse(window.__p1Baseline);
    return {
      hitCount: saved.hits.length,
      hitIdsEqual: JSON.stringify(saved.hits.map((hit) => hit.id)) === JSON.stringify(baseline.hitIds),
      sourcesEqual: JSON.stringify(saved.sources) === JSON.stringify(baseline.sources),
      receiptsEqual: JSON.stringify(saved.receipts) === JSON.stringify(baseline.receipts),
      draftKept: saved.draft?.execution?.version === "job-search-execution-v2",
      visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
    };
  });
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector("[data-job-result]", { timeout: 15_000 });
  const afterFreshReload = await page.evaluate(() => ({
    rows: document.querySelectorAll("[data-job-result]").length,
    committedHits: JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch?.hits?.length,
    visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
  }));
  await installTransactionMock();
  await page.evaluate(() => {
    const button = document.querySelector(".disc-assess");
    if (!(button instanceof HTMLElement)) throw new Error("missing independent assessment action");
    button.click();
  });
  try {
    await page.waitForFunction(() => window.__p1ScoreRequested > 0, { timeout: 15_000 });
  } catch (error) {
    const state = await page.evaluate(() => {
      const search = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
      const draft = search?.draft;
      return {
        phase: document.querySelector(".disc-phase")?.textContent?.trim() || "",
        scoreRequests: window.__p1ScoreRequested,
        searchCalls: window.__p1JobSearchCalls,
        buttons: [...document.querySelectorAll(".disc-hunt button")].map((node) => node.textContent?.trim()),
        alerts: [...document.querySelectorAll("[role=alert]")].map((node) => node.textContent?.trim()),
        execution: draft?.execution ? {
          status: draft.execution.status,
          nextIndex: draft.execution.nextIndex,
          queueLength: draft.execution.queue?.length,
          requestCost: draft.execution.requestCost,
        } : null,
        receipts: draft?.receipts?.length,
        hits: draft?.hits?.length,
        terms: search?.terms,
        pendingTerms: search?.pendingTerms,
        draftTerms: draft?.terms,
      };
    });
    console.error("岗位搜索恢复等待超时", JSON.stringify(state));
    throw error;
  }
  const resumedFreshDraft = await page.evaluate(() => ({
    searchCalls: window.__p1JobSearchCalls,
    committedHits: JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch?.hits?.length,
    visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
  }));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".disc-hunt button")].find((node) => node.textContent?.trim() === "取消");
    if (!(button instanceof HTMLElement)) throw new Error("missing cancel button");
    button.click();
  });
  await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  check(duringFreshSearch.committedHits === 1 && duringFreshSearch.visibleNew
      && afterFreshCancel.hitCount === 1 && afterFreshCancel.visibleNew
      && afterFreshReload.rows === 1 && afterFreshReload.committedHits === 1 && afterFreshReload.visibleNew,
    "新搜索在评分前发布核验岗位；取消和刷新都保留已交付岗位",
    JSON.stringify({ duringFreshSearch, afterFreshCancel, afterFreshReload }));

  await seed(1440, 900, transactionWorkspace);
  await page.evaluate(() => localStorage.setItem("gr_disc_lang", "all"));
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector("[data-job-result]", { timeout: 15_000 });
  await installTransactionMock();
  await page.evaluate(() => { window.__p1GenMode = "fail"; });
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "更新结果");
    if (!(button instanceof HTMLElement)) throw new Error("missing failed refresh button");
    button.click();
  });
  await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  check(await page.evaluate(() => window.__p1ScoreRequested === 0), "即使评分服务不可用，搜索也独立完成");
  await page.click(".disc-assess");
  await page.waitForFunction(() => !document.querySelector(".disc-phase") && !!document.querySelector(".disc-match-note"), { timeout: 30_000 });
  await waitForSearchPersistence();
  const afterFreshFailure = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    const baseline = JSON.parse(window.__p1Baseline);
    return {
      hitCount: saved.hits.length,
      hitIdsEqual: JSON.stringify(saved.hits.map((hit) => hit.id)) === JSON.stringify(baseline.hitIds),
      sourcesEqual: JSON.stringify(saved.sources) === JSON.stringify(baseline.sources),
      receiptsEqual: JSON.stringify(saved.receipts) === JSON.stringify(baseline.receipts),
      draftKept: saved.draft?.execution?.version === "job-search-execution-v2",
      visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
      showsFailure: !!document.querySelector(".disc-source-trigger.is-bad [role=alert]"),
      recoveryVisible: document.querySelector(".disc-bar .disc-recovery")?.textContent?.trim() === "重试搜索",
    };
  });
  check(afterFreshFailure.hitCount === 1 && afterFreshFailure.visibleNew && !afterFreshFailure.showsFailure,
    "评分失败保留新岗位，且不把匹配失败误报为来源搜索失败", JSON.stringify(afterFreshFailure));
  const searchCallsBeforeAssessment = await page.evaluate(() => window.__p1JobSearchCalls);
  await page.click(".disc-assess");
  await page.waitForFunction(() => !document.querySelector(".disc-phase") && !!document.querySelector(".disc-match-note"));
  check(await page.evaluate(count => window.__p1JobSearchCalls === count, searchCallsBeforeAssessment),
    "单独分析匹配度失败仍保留岗位，且不重新请求任何来源");
  await page.reload({waitUntil: "networkidle2"});
  await page.waitForSelector('[data-job-id="retry-new-job"]');
  check(await page.$eval('[data-job-id="retry-new-job"]', row => !!row.querySelector(".fit-none[title]")),
    "评分失败后刷新仍展示已核验岗位和真实未评分状态");

  await seed(1440, 900, transactionWorkspace);
  await page.evaluate(() => localStorage.setItem("gr_disc_lang", "all"));
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector("[data-job-result]", { timeout: 15_000 });
  await installTransactionMock();
  await clickFailedSourceRetry();
  await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  await waitForSearchPersistence();
  check(await page.evaluate(() => window.__p1ScoreRequested === 0), "搜索完成时不发起任何评分请求");
  await page.click(".disc-assess");
  await page.waitForFunction(() => window.__p1ScoreRequested > 0, { timeout: 15_000 });
  const retryProgress = await page.evaluate(() => ({
    scoreRequests: window.__p1ScoreRequested,
    searchRequests: window.__p1JobSearchCalls,
    busy: !!document.querySelector(".disc-phase"),
    notices: [...document.querySelectorAll(".disc-source-trigger, .disc-source-explanation")].map((node) => node.textContent?.trim() ?? ""),
  }));
  if (!retryProgress.scoreRequests) throw new Error(`retry did not reach scoring: ${JSON.stringify(retryProgress)}`);
  await page.setViewport({ width: 390, height: 844 });
  await page.waitForFunction(() => !!document.querySelector(".disc-filter-trigger"));
  const busyMobile = await page.evaluate(() => {
    const rail = document.querySelector(".disc-run-status").getBoundingClientRect();
    const cancel = document.querySelector(".disc-run-status .btn").getBoundingClientRect();
    const phase = document.querySelector(".disc-phase").getBoundingClientRect();
    return { height: rail.height, cancelHeight: cancel.height, cancelWidth: cancel.width,
      sameRow: Math.abs(cancel.top + cancel.height / 2 - phase.top - phase.height / 2) < 1,
      overflow: document.documentElement.scrollWidth > innerWidth };
  });
  check(busyMobile.sameRow && busyMobile.cancelHeight >= 44 && busyMobile.cancelWidth < 100
      && busyMobile.height <= 60 && !busyMobile.overflow,
    "窄屏评估进度和取消共用一行，取消保留触控高度且不扩张为整行", JSON.stringify(busyMobile));
  await page.screenshot({ path: evidencePath("greenroom-discover-busy-mobile.png"), fullPage: false });
  await waitForSearchPersistence(false);
  const duringRetry = await page.evaluate(() => ({
    persistedHits: JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch?.hits?.length,
    visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
  }));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".disc-hunt button")].find((node) => node.textContent?.trim() === "取消");
    if (!(button instanceof HTMLElement)) throw new Error("missing cancel button");
    button.click();
  });
  await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  await page.setViewport({ width: 1440, height: 900 });
  const canceledCheckpoint = await page.evaluate(async () => {
    const store = await import("/src/data/store.ts");
    const draft = store.getWorkspace().jobSearch;
    const persisted = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return {
      planId: draft?.plan?.id,
      executionId: draft?.execution?.id,
      hasNewJob: draft?.hits?.some((hit) => hit.id === "retry-new-job"),
      persistedExecutionId: persisted?.execution?.id ?? null,
      buttons: [...document.querySelectorAll(".disc-hunt button")].map((node) => node.textContent?.trim()),
    };
  });
  if (!canceledCheckpoint.planId || !canceledCheckpoint.executionId || !canceledCheckpoint.hasNewJob) {
    throw new Error(`cancel lost in-memory search checkpoint: ${JSON.stringify(canceledCheckpoint)}`);
  }
  /* store 合并高频更新后再写浏览器缓存。等到同一份草稿真正持久化，不能用短于
     写入窗口的固定延时把尚未落盘误判成草稿丢失。 */
  await page.waitForFunction(({ planId, executionId }) => {
    const draft = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    return draft?.plan?.id === planId && draft?.execution?.id === executionId
      && draft?.hits?.some((hit) => hit.id === "retry-new-job");
  }, { timeout: 5_000 }, canceledCheckpoint);
  const afterCancel = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    const baseline = JSON.parse(window.__p1Baseline);
    return {
      hitCount: saved.hits.length,
      hitIdsEqual: JSON.stringify(saved.hits.map((hit) => hit.id)) === JSON.stringify(baseline.hitIds),
      sourcesEqual: JSON.stringify(saved.sources) === JSON.stringify(baseline.sources),
      receiptsEqual: JSON.stringify(saved.receipts) === JSON.stringify(baseline.receipts),
      visibleNew: !!document.querySelector('[data-job-id="retry-new-job"]'),
      // 列表已经完成、只在评分时取消，应从草稿继续，不能把已成功来源重新标成失败。
      draftContinueAvailable: !!saved.draft?.execution && [...document.querySelectorAll(".disc-hunt button")]
        .some((node) => ["更新结果", "搜索岗位"].includes(node.textContent?.trim() ?? "")),
    };
  });
  check(duringRetry.persistedHits === 79 && afterCancel.hitCount === 79 && afterCancel.visibleNew,
    "增量来源完成后立即发布第 79 个岗位，取消匹配不撤回它", JSON.stringify({ duringRetry, canceledCheckpoint, afterCancel }));
  await page.screenshot({ path: evidencePath("greenroom-discover-p1-transaction.png"), fullPage: true });

  /* 来源恢复属于当前草稿；正式快照只拥有已交付岗位。成功 A / 失败 B 的草稿
     不能借用旧快照的回执来决定重试按钮，也不能在重试 B 时丢掉已经读到的 A。 */
  for (const committedCount of [78, 0]) {
    const draftWorkspace = await page.evaluate(async ({ raw, committedCount }) => {
      const search = await import("/src/lib/job-search.ts");
      const sources = await import("/src/lib/job-sources.ts");
      const data = structuredClone(raw);
      const saved = data.jobSearch;
      const plan = saved.plan;
      const identities = ["openai-ashby", "cursor-ashby"].map((channelId) =>
        sources.SOURCE_AUDIT_IDENTITIES.find((identity) => identity.channelId === channelId));
      const at = "2026-09-06T12:00:00.000Z";
      const report = (identity, status) => ({ id: identity.id, groupId: identity.groupId,
        channelId: identity.channelId, label: identity.label, status, fetchedCount: status === "success" ? 1 : 0,
        keptCount: status === "success" ? 1 : 0, requestCount: 1, fetchedAt: at, observedAt: at, page: 1, hasMore: false });
      const baseUnit = search.createSearchExecution(plan).queue.find((unit) => unit.sourceId === "ats");
      const unit = { ...baseUnit, id: "draft-companies:p1", channelIds: identities.map((identity) => identity.channelId) };
      const execution = search.createSearchExecution(plan, 1, [unit]);
      execution.status = "partial";
      execution.nextIndex = 1;
      execution.completedUnitIds = { [unit.id]: true };
      execution.attemptsByUnit = { [unit.id]: 1 };
      const draftSources = [report(identities[0], "success"), report(identities[1], "network-error")];
      const receipt = { ...saved.receipts[0], attemptId: "draft-attempt-a1", executionId: execution.id,
        unitId: unit.id, channelId: undefined, channelIds: unit.channelIds, status: "partial",
        count: 1, sources: draftSources, startedAt: at, finishedAt: at };
      const draftHit = { ...saved.hits[0], id: "draft-success-a", company: "OpenAI", role: "Product Manager",
        stableIdentity: "ashby:openai:draft-success-a", channelId: identities[0].channelId,
        url: "https://jobs.ashbyhq.com/openai/draft-success-a", applyUrl: "https://jobs.ashbyhq.com/openai/draft-success-a/application",
        lang: "en", score: -1, why: "", gap: "", hardGaps: undefined };
      const canonicalExecution = search.createSearchExecution(plan);
      canonicalExecution.status = "exhausted";
      canonicalExecution.nextIndex = canonicalExecution.queue.length;
      canonicalExecution.completedUnitIds = Object.fromEntries(canonicalExecution.queue.map((item) => [item.id, true]));
      data.jobSearch = { ...saved, hits: saved.hits.slice(0, committedCount), execution: canonicalExecution,
        sources: sources.SOURCE_AUDIT_IDENTITIES.map((identity) => report(identity, "zero-results")), receipts: [],
        draft: { at, resumeArtifactId: saved.resumeArtifactId, terms: saved.terms,
          plan, execution, hits: [draftHit], sources: draftSources, receipts: [receipt] } };
      return data;
    }, { raw: transactionWorkspace, committedCount });
    await seed(1440, 900, draftWorkspace, committedCount > 0);
    await page.evaluate(() => localStorage.setItem("gr_disc_lang", "all"));
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForFunction(() => /重试.*来源/.test(document.querySelector(".disc-bar .disc-recovery")?.textContent ?? ""));
    await openSourceDetails();
    const beforeDraftRetry = await page.evaluate(() => ({
      rows: document.querySelectorAll("[data-job-result]").length,
      visibleDraft: !!document.querySelector('[data-job-id="draft-success-a"]'),
      failure: [...document.querySelectorAll(".disc-source-audit-row")]
        .find((node) => node.getAttribute("data-source-id")?.includes("cursor-ashby"))?.textContent ?? "",
    }));
    await closeSourceDetails("button");
    await page.evaluate(() => {
      const original = window.fetch.bind(window);
      window.__draftRetryChannels = [];
      window.__draftRetryScoring = 0;
      window.fetch = async (input, init = {}) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.endsWith("/api/job-search")) {
          const body = JSON.parse(String(init.body || "{}"));
          const channelIds = body.channelIds || [];
          window.__draftRetryChannels.push(...channelIds);
          const at = new Date().toISOString();
          return Response.json({ jobs: [], sources: channelIds.map((channelId) => ({
            id: `ats:cursor:${channelId}`, platformId: "ashby", companyId: "cursor", channelId,
            label: "Cursor · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0, returnedCount: 0,
            requestCount: 1, fetchedAt: at, coverage: "complete", hasMore: false,
          })), resultStatus: "zero-results", page: body.page, hasMore: false,
          coverage: { state: "complete", totalChannels: channelIds.length, startedChannels: channelIds.length,
            pendingChannels: 0, remainingChannels: 0 }, contractVersion: "official-job-v7", searchedAt: at,
          requestCount: channelIds.length });
        }
        if (url.endsWith("/api/gen")) {
          window.__draftRetryScoring += 1;
          return new Promise((resolve, reject) => {
            const abort = () => reject(new DOMException("Fixture scoring canceled", "AbortError"));
            if (init.signal?.aborted) abort();
            else init.signal?.addEventListener("abort", abort, { once: true });
          });
        }
        return original(input, init);
      };
    });
    await clickFailedSourceRetry();
    await page.waitForFunction(() => !document.querySelector(".disc-phase"));
    await waitForSearchPersistence();
    const afterDraftRetry = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
      return { channels: window.__draftRetryChannels, committed: saved.hits.length,
        draftIds: saved.hits?.map((hit) => hit.id),
        retainedA: saved.receipts?.some((receipt) => receipt.sources.some((source) =>
          source.channelId === "openai-ashby" && source.status === "success")) };
    });
    check(beforeDraftRetry.rows === Math.min(committedCount, 20) && !beforeDraftRetry.visibleDraft
      && beforeDraftRetry.failure.includes("读取失败")
      && JSON.stringify(afterDraftRetry.channels) === JSON.stringify(["cursor-ashby"])
      && afterDraftRetry.committed === 1 && afterDraftRetry.draftIds.includes("draft-success-a")
      && afterDraftRetry.retainedA,
    `${committedCount ? "78 条正式结果" : "首次没有正式结果"}下，草稿失败入口只重试 B 并保留成功 A`,
    JSON.stringify({ beforeDraftRetry, afterDraftRetry }));
    await page.click(".disc-assess");
    await page.waitForFunction(() => window.__draftRetryScoring > 0);
    await page.evaluate(() => [...document.querySelectorAll(".disc-hunt button")]
      .find((node) => node.textContent?.trim() === "取消").click());
    await page.waitForFunction(() => !document.querySelector(".disc-phase"));
  }

  /* 线上原始形态：AI产品经理 / 游戏商业化。成功 A 不应等待失败 B 重试后才交付。
     只替换 HTTP 响应，真实页面仍执行生产 finalizeJobSearchHits、评分解析和保存。 */
  const makePartialWorkspace = async (committedCount) => page.evaluate(async ({ raw, committedCount }) => {
    const search = await import("/src/lib/job-search.ts");
    const data = structuredClone(raw);
    const terms = ["AI产品经理", "游戏商业化"];
    const plan = search.compileJobSearchPlan(terms, ["cn", "ats"], {}, {
      "AI产品经理": ["AI Product Manager"], "游戏商业化": ["Game Monetization"],
    }, true, data.jobSearch.resumeArtifactId);
    const execution = search.createSearchExecution(plan);
    execution.status = "exhausted";
    execution.nextIndex = execution.queue.length;
    execution.completedUnitIds = Object.fromEntries(execution.queue.map((unit) => [unit.id, true]));
    data.jobSearch = { ...data.jobSearch, terms, plan, execution, hits: data.jobSearch.hits.slice(0, committedCount),
      pendingTerms: undefined, sources: [], receipts: [], draft: undefined };
    return data;
  }, { raw: transactionWorkspace, committedCount });

  const installPartialMock = async (mode) => page.evaluate(async ({ mode, fallbackCnSourceIds }) => {
    const sourceModule = await import("/src/lib/job-sources.ts");
    const identityByChannel = new Map(sourceModule.SOURCE_AUDIT_IDENTITIES.filter((identity) => identity.channelId)
      .map((identity) => [identity.channelId, identity]));
    const nativeFetch = window.fetch.bind(window);
    window.__partialProbe = { mode, searches: [], cnCalls: 0, scoreBatches: [], genTasks: [] };
    window.fetch = async (input, init = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      const probe = window.__partialProbe;
      if (url.endsWith("/api/job-search")) {
        const body = JSON.parse(String(init.body || "{}"));
        const channelIds = body.channelIds || [];
        probe.searches.push({ channelIds, page: body.page, queryGroups: body.queryGroups });
        const at = new Date().toISOString();
        const jobs = channelIds.flatMap((channelId) => {
          const isA = channelId === "openai-ashby" && mode === "partial";
          const isB = channelId === "cursor-ashby" && mode === "retry";
          if (!isA && !isB) return [];
          const companyId = isA ? "openai" : "cursor";
          const id = isA ? "partial-success-a" : "partial-success-b";
          return [{ id, stableIdentity: `ashby:${companyId}:${id}`, platformId: "ashby", companyId, channelId,
            matchedQueryIds: body.queryGroups.map((group) => group.id),
            company: isA ? "OpenAI" : "Cursor", role: isA ? "AI 产品经理" : "游戏商业化产品经理", location: "上海",
            url: `https://jobs.ashbyhq.com/${companyId}/${id}`, applyUrl: `https://jobs.ashbyhq.com/${companyId}/${id}/application`,
            jd: `岗位职责：负责${isA ? "AI 应用产品" : "游戏商业化产品"}的用户研究、需求分析、路线图规划、原型设计、数据分析和跨团队交付；与研发、设计和运营协作，推动产品上线并持续复盘关键指标。任职要求：具备产品管理经验，能够独立完成需求优先级判断、方案评审、项目协调及用户反馈分析；重视清晰沟通、数据证据、产品质量和团队协作。`,
            fetchedAt: at, source: { platformId: "ashby", platformLabel: "Ashby", companyId, channelId },
            verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
          }];
        });
        const sources = channelIds.map((channelId) => {
          const identity = identityByChannel.get(channelId);
          if (!identity) throw new Error(`unknown partial fixture channel ${channelId}`);
          const count = jobs.filter((job) => job.channelId === channelId).length;
          const status = channelId === "cursor-ashby" && mode !== "retry"
            ? mode === "empty-insufficient" ? "source-insufficient" : "network-error"
            : count ? "success" : "zero-results";
          return { id: identity.id, platformId: identity.platformId, companyId: identity.companyId, channelId,
            label: identity.label, status, rawCount: count, matchedCount: count, returnedCount: count, requestCount: 1,
            fetchedAt: at, coverage: status === "success" || status === "zero-results" ? "complete" : "unknown", hasMore: false };
        });
        return Response.json({ jobs, sources, resultStatus: jobs.length ? "success" : "zero-results", page: body.page,
          hasMore: false, coverage: { state: "complete", totalChannels: channelIds.length, startedChannels: channelIds.length,
            pendingChannels: 0, remainingChannels: 0 }, contractVersion: "official-job-v7", searchedAt: at, requestCount: channelIds.length });
      }
      if (url.includes("/api/cn-jobs")) {
        probe.cnCalls += 1;
        const selected = new URL(url, location.origin).searchParams.get("src")?.split(",").filter(Boolean);
        return Response.json({ jobs: [], sources: (selected?.length ? selected : fallbackCnSourceIds).map((id) => ({
          id, label: id, status: "zero-results", count: 0, requestCount: 1, fetchedAt: new Date().toISOString(), page: 1, hasMore: false,
        })) });
      }
      if (url.endsWith("/api/gen")) {
        const body = JSON.parse(String(init.body || "{}"));
        probe.genTasks.push(body.task);
        if (body.task !== "job.score") throw new Error(`unexpected partial fixture generation ${body.task}`);
        const ids = [...String(body.input?.brief || "").matchAll(/^id: (.+)$/gm)].map((match) => match[1]);
        if (!ids.length || ids.some((id) => !["partial-success-a", "partial-success-b"].includes(id))) {
          throw new Error(`unexpected partial fixture scoring ids ${JSON.stringify(ids)}`);
        }
        probe.scoreBatches.push(ids);
        return Response.json({ items: ids.map((id) => ({ id, score: id.endsWith("a") ? 88 : 82,
          why: "虚构评分：产品规划与交付经验相符", gap: "虚构评分：需确认具体业务范围" })) });
      }
      return nativeFetch(input, init);
    };
  }, { mode, fallbackCnSourceIds: defaultCnSourceIds });

  const startPartialSearch = async () => {
    await page.evaluate(() => {
      const button = [...document.querySelectorAll(".disc-hunt button")]
        .find((node) => ["更新结果", "搜索岗位"].includes(node.textContent?.trim() ?? ""));
      if (!(button instanceof HTMLElement)) throw new Error("missing partial search action");
      button.click();
    });
    await page.waitForFunction(() => window.__partialProbe.searches.length > 0 && !document.querySelector(".disc-phase"), { timeout: 30_000 });
    await waitForSearchPersistence();
  };
  const partialSnapshot = () => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch;
    const fact = (hit) => hit && ({ id: hit.id, score: hit.score, why: hit.why, resumeArtifactId: hit.resumeArtifactId });
    return { terms: saved.terms, ids: saved.hits.map((hit) => hit.id), a: fact(saved.hits.find((hit) => hit.id === "partial-success-a")),
      b: fact(saved.hits.find((hit) => hit.id === "partial-success-b")), resumeArtifactId: saved.resumeArtifactId,
      sources: saved.sources, receipts: saved.receipts, hasDraft: !!saved.draft, draftHits: saved.draft?.hits?.length,
      draftB: saved.draft?.sources?.find((source) => source.channelId === "cursor-ashby")?.status,
      visibleA: !!document.querySelector('[data-job-id="partial-success-a"]'), visibleB: !!document.querySelector('[data-job-id="partial-success-b"]'),
      rows: document.querySelectorAll("[data-job-result]").length, probe: window.__partialProbe };
  });

  for (const committedCount of [78, 0]) {
    await seed(1440, 900, await makePartialWorkspace(committedCount), committedCount > 0);
    await page.evaluate(() => localStorage.setItem("gr_disc_lang", "all"));
    await page.reload({ waitUntil: "networkidle2" });
    await installPartialMock("partial");
    await startPartialSearch();
    let completed = await partialSnapshot();
    check(completed.a?.score === -1 && completed.probe.scoreBatches.length === 0 && completed.visibleA && !completed.hasDraft,
      "有简历的搜索也先发布未评分岗位，默认无评分筛选，不调用模型");
    await page.click(".disc-assess");
    await page.waitForFunction(() => window.__partialProbe.scoreBatches.length > 0 && !document.querySelector(".disc-phase"));
    await waitForSearchPersistence();
    completed = await partialSnapshot();
    const aSource = completed.sources.find((source) => source.channelId === "openai-ashby");
    const bSource = completed.sources.find((source) => source.channelId === "cursor-ashby");
    check(JSON.stringify(completed.terms) === JSON.stringify(["AI产品经理", "游戏商业化"])
      && JSON.stringify(completed.ids) === JSON.stringify(["partial-success-a"])
      && completed.a?.score === 88 && completed.a.resumeArtifactId === completed.resumeArtifactId && completed.visibleA
      && !completed.hasDraft && aSource?.status === "success" && bSource?.status === "network-error"
      && JSON.stringify(completed.probe.scoreBatches.flat()) === JSON.stringify(["partial-success-a"]),
    `${committedCount ? "已有 78 个结果" : "首次搜索"}：双目标成功 A / 失败 B 先交付岗位，单独分析后补齐匹配度`,
    JSON.stringify({ ids: completed.ids, a: completed.a, visibleA: completed.visibleA, hasDraft: completed.hasDraft,
      aStatus: aSource?.status, bStatus: bSource?.status, scoreBatches: completed.probe.scoreBatches }));
    await page.reload({ waitUntil: "networkidle2" });
    await waitForSearchPersistence();
    const refreshed = await partialSnapshot();
    check(refreshed.visibleA && JSON.stringify(refreshed.a) === JSON.stringify(completed.a)
      && JSON.stringify(refreshed.ids) === JSON.stringify(completed.ids)
      && refreshed.sources.some((source) => source.channelId === "cursor-ashby" && source.status === "network-error"),
    `${committedCount ? "更新后的" : "首次交付的"}成功 A 在未重试 B 的情况下刷新仍保留岗位、评分与失败回执`);
    if (!committedCount) await page.screenshot({ path: evidencePath("greenroom-discover-partial-committed.png"), fullPage: true });
    await installPartialMock("retry");
    await clickFailedSourceRetry();
    await page.waitForFunction(() => window.__partialProbe.searches.length > 0 && !document.querySelector(".disc-phase"), { timeout: 30_000 });
    await waitForSearchPersistence();
    let retried = await partialSnapshot();
    check(retried.b?.score === -1 && retried.probe.scoreBatches.length === 0 && retried.visibleB,
      "来源重试交付新岗位时不自动评分");
    await page.click(".disc-assess");
    await page.waitForFunction(() => window.__partialProbe.scoreBatches.length > 0 && !document.querySelector(".disc-phase"));
    await waitForSearchPersistence();
    retried = await partialSnapshot();
    check(JSON.stringify(retried.probe.searches.flatMap((request) => request.channelIds)) === JSON.stringify(["cursor-ashby"])
      && retried.probe.cnCalls === 0 && JSON.stringify(retried.probe.scoreBatches.flat()) === JSON.stringify(["partial-success-b"])
      && JSON.stringify(retried.a) === JSON.stringify(completed.a) && retried.b?.score === 82
      && retried.visibleA && retried.visibleB && retried.ids.length === 2 && !retried.hasDraft
      && retried.sources.some((source) => source.channelId === "openai-ashby" && source.status === "success")
      && retried.sources.some((source) => source.channelId === "cursor-ashby" && source.status === "success"),
    `${committedCount ? "更新后的" : "首次交付的"}正式结果只重试 B，成功 A 不丢失也不重复评分`,
    JSON.stringify({ channels: retried.probe.searches.flatMap((request) => request.channelIds), scoreBatches: retried.probe.scoreBatches,
      ids: retried.ids, a: retried.a, b: retried.b }));
  }

  for (const mode of ["empty-partial", "empty-insufficient"]) {
    await seed(1440, 900, await makePartialWorkspace(78));
    await page.evaluate(() => localStorage.setItem("gr_disc_lang", "all"));
    await page.reload({ waitUntil: "networkidle2" });
    const before = await partialSnapshot();
    await installPartialMock(mode);
    await startPartialSearch();
    const completed = await partialSnapshot();
    await page.reload({ waitUntil: "networkidle2" });
    await waitForSearchPersistence();
    const refreshed = await partialSnapshot();
    check(completed.ids.length === 78 && JSON.stringify(completed.ids) === JSON.stringify(before.ids)
      && JSON.stringify(completed.sources) === JSON.stringify(before.sources) && JSON.stringify(completed.receipts) === JSON.stringify(before.receipts)
      && completed.probe.genTasks.length === 0 && completed.hasDraft && completed.draftHits === 0
      && completed.draftB === (mode === "empty-partial" ? "network-error" : "source-insufficient")
      && JSON.stringify(refreshed.ids) === JSON.stringify(before.ids) && refreshed.rows === 20 && refreshed.hasDraft,
    `全无结果且${mode === "empty-partial" ? "部分来源失败" : "来源不足"}时不清空旧 78 条正式结果，刷新仍保留`,
    JSON.stringify({ committed: completed.ids.length, draftHits: completed.draftHits, draftB: completed.draftB,
      scoreCalls: completed.probe.genTasks.length, refreshed: refreshed.ids.length, rows: refreshed.rows }));
  }

  /* 核对保存测试使用当前简历的评分；前面的旧记录迁移案例仍保持未绑定输入。 */
  const reviewedWorkspace = await page.evaluate(async (raw) => {
    const store = await import("/src/data/store.ts");
    store.replaceWorkspace({ ...raw, resumeText: "五年产品管理经验，负责产品规划、需求研究与跨团队交付。" });
    const current = store.getWorkspace();
    const artifactId = store.currentResumeArtifact(current)?.artifactId;
    if (!artifactId) throw new Error("review fixture needs a current resume artifact");
    return {
      ...current,
      jobSearch: {
        ...raw.jobSearch,
        resumeArtifactId: artifactId,
        hits: raw.jobSearch.hits.map((hit) => ({ ...hit, resumeArtifactId: artifactId })),
      },
    };
  }, workspace);
  await seed(1440, 900, reviewedWorkspace);
  await page.click('[data-job-id="job-netease"] .disc-result-actions .disc-save');
  await page.waitForSelector(".disc-review-dialog");
  const reviewBeforeSave = await page.evaluate(() => ({
    text: document.querySelector(".disc-review-dialog")?.textContent ?? "",
    opportunities: JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length ?? 0,
  }));
  check(reviewBeforeSave.text.includes("字段不一致") && reviewBeforeSave.text.includes("可能重复的岗位")
      && reviewBeforeSave.text.includes("当前拟保存") && reviewBeforeSave.text.includes("企业职位页")
      && reviewBeforeSave.text.includes("不是重复") && reviewBeforeSave.text.includes("分别保存")
      && reviewBeforeSave.text.includes("对照企业官方职位") && reviewBeforeSave.text.includes("还需确认 2 项")
      && reviewBeforeSave.opportunities === 1,
  "字段冲突与疑似重复会先进入核对，不会从结果行直接保存");
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-review.png"), fullPage: true });
  await page.click('input[name="review-location"][value="上海"]');
  await page.click('input[name="duplicate-job-meituan"][value="not-duplicate"]');
  await page.waitForSelector(".disc-review-foot .btn-primary:not([disabled])");
  await page.click(".disc-review-foot .btn-primary");
  await page.waitForSelector(".disc-review-dialog", { hidden: true });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length === 2);
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.[0]);
  check(persisted.location === "上海" && persisted.jobStableIdentity === "ashby:netease:job-netease"
      && persisted.jobApplyUrl?.endsWith("/apply") && persisted.jobDeadlineAt
      && persisted.jobEmploymentType === "全职" && persisted.jobSourceRefs?.length === 2
      && persisted.fit === persisted.jobMatch?.score && persisted.fitFactors?.[0]?.score === persisted.jobMatch?.score
      && persisted.jobReview?.fieldChoices?.location === "上海"
      && persisted.jobReview?.duplicateChoices?.["job-meituan"] === "not-duplicate",
  "明确选择后才保存，并持久化稳定身份、申请事实、来源与核对记录", JSON.stringify(persisted));

  await seed(1440, 900, reviewedWorkspace);
  await page.click('[data-job-id="job-netease"] .disc-result-actions .disc-save');
  await page.waitForSelector(".disc-review-dialog");
  await page.click('input[name="duplicate-job-meituan"][value="same"]');
  await page.waitForSelector('input[name="review-comp"]');
  await page.click('input[name="duplicate-job-meituan"][value="not-duplicate"]');
  await page.waitForFunction(() => !document.querySelector('input[name="review-comp"]')
    && !document.querySelector('input[name="duplicate-job-tencent-beijing"]')
    && document.querySelector('input[name="duplicate-job-meituan"][value="not-duplicate"]')?.checked);
  const undoneSame = await page.evaluate(() => ({
    opportunities: JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length ?? 0,
    meituanStillVisible: !!document.querySelector('input[name="duplicate-job-meituan"][value="same"]'),
    importedComp: !!document.querySelector('input[name="review-comp"]'),
    importedNestedDuplicate: !!document.querySelector('input[name="duplicate-job-tencent-beijing"]'),
  }));
  check(undoneSame.opportunities === 1 && undoneSame.meituanStillVisible
      && !undoneSame.importedComp && !undoneSame.importedNestedDuplicate,
  "同一岗位可改回不是重复，并准确撤销候选带入的冲突与递归重复关系", JSON.stringify(undoneSame));
  await page.click('input[name="review-location"][value="上海"]');
  await page.click(".disc-review-foot .btn-primary");
  await page.waitForSelector(".disc-review-dialog", { hidden: true });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length === 2);
  const undoneSameSaved = await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    return rows.find((item) => item.company === "网易");
  });
  check(undoneSameSaved?.jobStableIdentities?.length === 1
      && !undoneSameSaved?.jobStableIdentities?.includes("cn:meituan:job-meituan")
      && undoneSameSaved?.jobSourceRefs?.length === 2
      && !undoneSameSaved?.jobFactValues?.comp?.includes("40–60k")
      && undoneSameSaved?.jobReview?.duplicateChoices?.["job-meituan"] === "not-duplicate",
  "same→不是重复只保存原岗位的身份、来源、事实与真实审查记录", JSON.stringify(undoneSameSaved));

  await seed(1440, 900, reviewedWorkspace);
  await page.click('[data-job-id="job-netease"] .disc-result-actions .disc-save');
  await page.waitForSelector(".disc-review-dialog");
  await page.click('input[name="duplicate-job-meituan"][value="same"]');
  await page.waitForSelector('input[name="review-comp"]');
  await page.click('input[name="duplicate-job-meituan"][value="save-separately"]');
  await page.waitForFunction(() => !document.querySelector('input[name="review-comp"]')
    && !document.querySelector('input[name="duplicate-job-tencent-beijing"]')
    && document.querySelector('input[name="duplicate-job-meituan"][value="save-separately"]')?.checked);
  await page.click('input[name="review-location"][value="上海"]');
  await page.click(".disc-review-foot .btn-primary");
  await page.waitForFunction(() => {
    const rows = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    return rows.length === 2 && document.querySelector(".disc-review-dialog")?.textContent?.includes("美团");
  });
  const separateDraft = await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    return {
      netease: rows.find((item) => item.company === "网易"),
      dialog: document.querySelector(".disc-review-dialog")?.textContent ?? "",
    };
  });
  check(separateDraft.netease?.jobStableIdentities?.length === 1
      && separateDraft.netease?.jobSourceRefs?.length === 2
      && separateDraft.netease?.jobReview?.duplicateChoices?.["job-meituan"] === "save-separately"
      && separateDraft.dialog.includes("商业化产品经理"),
  "same→分别保存先保存原岗位，再进入候选自己的独立核对", JSON.stringify(separateDraft));
  await page.click('input[name="review-comp"][value="40–60k"]');
  await page.click('input[name="duplicate-job-netease"][value="not-duplicate"]');
  await page.click('input[name="duplicate-job-tencent-beijing"][value="not-duplicate"]');
  await page.click(".disc-review-foot .btn-primary");
  await page.waitForSelector(".disc-review-dialog", { hidden: true });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length === 3);
  const separateSaved = await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    return {
      count: rows.length,
      netease: rows.find((item) => item.company === "网易"),
      meituan: rows.find((item) => item.company === "美团"),
    };
  });
  check(separateSaved.count === 3
      && !separateSaved.netease?.jobStableIdentities?.includes("cn:meituan:job-meituan")
      && separateSaved.meituan?.jobStableIdentity === "cn:meituan:job-meituan"
      && separateSaved.meituan?.jobSourceRefs?.every((source) => !String(source.id).includes("netease"))
      && separateSaved.meituan?.jobReview?.fieldChoices?.comp === "40–60k"
      && separateSaved.meituan?.jobReview?.duplicateChoices?.["job-netease"] === "not-duplicate",
  "same→分别保存最终生成两个独立机会，身份、来源与审查记录不串线", JSON.stringify(separateSaved));

  await seed(1440, 900, reviewedWorkspace);
  await page.click('[data-job-id="job-netease"] .disc-result-actions .disc-save');
  await page.waitForSelector(".disc-review-dialog");
  await page.click('input[name="duplicate-job-meituan"][value="same"]');
  await page.waitForSelector('input[name="review-comp"]');
  const recursiveSameReview = await page.evaluate(() => ({
    text: document.querySelector(".disc-review-dialog")?.textContent ?? "",
    opportunities: JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length ?? 0,
    conflictFields: [...document.querySelectorAll(".disc-review-field input[type=radio]")]
      .map((input) => input.getAttribute("name")),
    duplicateFields: [...document.querySelectorAll('.disc-review-duplicates input[type="radio"]')]
      .map((input) => input.getAttribute("name")),
    confirmDisabled: document.querySelector(".disc-review-foot .btn-primary")?.hasAttribute("disabled"),
  }));
  check(recursiveSameReview.opportunities === 1 && recursiveSameReview.text.includes("薪资")
      && recursiveSameReview.text.includes("腾讯")
      && recursiveSameReview.conflictFields.includes("review-comp")
      && recursiveSameReview.conflictFields.includes("review-location")
      && recursiveSameReview.duplicateFields.includes("duplicate-job-tencent-beijing")
      && recursiveSameReview.confirmDisabled,
  "选择同一岗位后递归展示候选自己的全部字段冲突与重复关系，未逐项确认前不保存", JSON.stringify(recursiveSameReview));
  await page.evaluate(() => {
    for (const field of document.querySelectorAll(".disc-review-field")) {
      const radios = [...field.querySelectorAll('input[type="radio"]')];
      const preferred = radios.find((input) => input.getAttribute("name") === "review-location" && input.value === "上海")
        || radios.find((input) => input.getAttribute("name") === "review-comp" && input.value === "40–60k")
        || radios[0];
      if (preferred instanceof HTMLElement) preferred.click();
    }
  });
  await page.click('input[name="duplicate-job-tencent-beijing"][value="not-duplicate"]');
  await page.waitForSelector(".disc-review-foot .btn-primary:not([disabled])");
  await page.click(".disc-review-foot .btn-primary");
  await page.waitForSelector(".disc-review-dialog", { hidden: true });
  await page.waitForFunction(() => {
    const opportunities = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    const merged = opportunities.find((item) => item.company === "网易");
    return merged?.jobStableIdentities?.includes("cn:meituan:job-meituan")
      && merged?.jobSourceRefs?.some((source) => source.id === "job-meituan")
      && merged?.jobFactValues?.comp?.includes("40–60k");
  });
  await page.waitForFunction(() => document.querySelector('[data-job-id="job-meituan"] .disc-save')?.getAttribute("aria-label") === "查看机会");
  const mergedSame = await page.evaluate(() => {
    const opportunities = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    return {
      opportunity: opportunities.find((item) => item.company === "网易"),
      meituanAction: document.querySelector('[data-job-id="job-meituan"] .disc-save')?.getAttribute("aria-label") ?? "",
    };
  });
  check(mergedSame.opportunity?.jobStableIdentities?.includes("ashby:netease:job-netease")
      && mergedSame.opportunity?.jobStableIdentities?.includes("cn:meituan:job-meituan")
      && mergedSame.opportunity?.jobSourceRefs?.some((source) => source.id === "job-meituan")
      && mergedSame.opportunity?.jobSourceRefs?.some((source) => source.id === "job-netease")
      && mergedSame.opportunity?.jobFactValues?.comp?.includes("35–55k")
      && mergedSame.opportunity?.jobFactValues?.comp?.includes("40–60k")
      && mergedSame.opportunity?.fitFactors?.length > 0
      && mergedSame.opportunity?.jobReview?.duplicateChoices?.["job-meituan"] === "same"
      && mergedSame.opportunity?.jobReview?.duplicateChoices?.["job-tencent-beijing"] === "not-duplicate"
      && Object.keys(mergedSame.opportunity?.jobReview?.fieldChoices ?? {}).length >= 4
      && mergedSame.meituanAction.includes("查看机会"),
  "递归核对完成后才合并双方全部来源、事实、身份与真实确认记录", JSON.stringify(mergedSame));

  const legacyWorkspace = JSON.parse(JSON.stringify(workspace));
  delete legacyWorkspace.jobSearch.resultContract;
  legacyWorkspace.jobSearch.hits = [{
    id: "legacy-bad-job",
    source: "ats",
    sourceLabel: "官方招聘页",
    company: "nowcoder",
    role: "岗位集合页",
    location: "",
    url: "https://www.nowcoder.com/jobs",
    tags: [],
    snippet: "",
  }];
  await seed(1440, 900, legacyWorkspace, false);
  const legacy = await page.evaluate(() => ({
    text: document.body.innerText,
    rows: document.querySelectorAll("[data-job-result]").length,
  }));
  check(legacy.rows === 0 && !legacy.text.includes("nowcoder"), "旧准入契约的缓存结果不会恢复为可保存岗位");

  const insufficientOnlyWorkspace = JSON.parse(JSON.stringify(workspace));
  insufficientOnlyWorkspace.jobSearch.hits = [];
  insufficientOnlyWorkspace.jobSearch.sources = [
    { ...source("ats:openai:openai-ashby", "ats", "OpenAI · Ashby", "source-insufficient", "insufficient-evidence"), channelId: "openai-ashby" },
  ];
  await seed(1440, 900, insufficientOnlyWorkspace, false);
  const insufficientEmptyBar = await page.evaluate(() => ({
    bars: document.querySelectorAll(".disc-bar").length,
    rows: document.querySelectorAll("[data-job-result]").length,
    detailsMounted: !!document.querySelector(".disc-source-panel"),
  }));
  await openSourceDetails();
  const insufficientOnly = await page.evaluate(() => ({
    text: document.querySelector(".disc-source-panel")?.textContent ?? "",
    recoveryButtons: [...document.querySelectorAll(".disc-source-panel button, .disc-bar .disc-recovery")]
      .map((node) => node.textContent?.trim() ?? ""),
  }));
  check(insufficientEmptyBar.bars === 1 && insufficientEmptyBar.rows === 0 && !insufficientEmptyBar.detailsMounted
      && insufficientOnly.text.includes("1 个来源的候选页面无法核实为官方单一岗位")
      && !insufficientOnly.recoveryButtons.some((label) => label.includes("重试")),
  "零结果仍有统一结果栏；只有真实性不足时可查看原因，但不提供重复消费的原样重试");
  await closeSourceDetails();

  const termsBeforeComposition = await page.$$eval(".disc-chip", (nodes) => nodes.length);
  await page.focus("#disc-role-input");
  await page.type("#disc-role-input", "策略产品经理");
  await page.evaluate(() => {
    const input = document.querySelector("#disc-role-input");
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, isComposing: true }));
  });
  const composing = await page.evaluate(() => ({
    chips: document.querySelectorAll(".disc-chip").length,
    draft: document.querySelector("#disc-role-input")?.value,
  }));
  await page.evaluate(() => document.querySelector("#disc-role-input")
    .dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "策略产品经理" })));
  await page.keyboard.press("Enter");
  await page.waitForFunction((count) => document.querySelectorAll(".disc-chip").length === count + 1, {}, termsBeforeComposition);
  const compositionConfirmed = await page.evaluate(() => ({
    chips: [...document.querySelectorAll(".disc-chip")].map((node) => node.textContent?.trim()),
    draft: document.querySelector("#disc-role-input")?.value,
  }));
  check(composing.chips === termsBeforeComposition && composing.draft === "策略产品经理"
      && compositionConfirmed.chips.filter((text) => text === "策略产品经理").length === 1
      && compositionConfirmed.draft === "",
    "中文输入法的候选确认不会提前提交目标岗位，结束组合后回车才添加一次",
    JSON.stringify({ composing, compositionConfirmed }));

  await seed(768, 1024, reviewedWorkspace);
  const tablet = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    minActionHeight: Math.min(...[...document.querySelectorAll(".disc-result-actions .disc-save, .disc-result-actions .iconbtn")]
      .map((node) => node.getBoundingClientRect().height)),
  }));
  check(tablet.overflow <= 1 && tablet.minActionHeight >= 43,
    "平板结果无横向溢出，操作达到 44px 设计触控高度", JSON.stringify(tablet));
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-tablet.png"), fullPage: true });

  await seed(390, 844, reviewedWorkspace);
  const mobile = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    rows: document.querySelectorAll("[data-job-result]").length,
    hasDesktopHeader: !!document.querySelector(".disc-list-head"),
    minActionHeight: Math.min(...[...document.querySelectorAll(".disc-result-actions .disc-save, .disc-result-actions .iconbtn")].map((node) => node.getBoundingClientRect().height)),
  }));
  check(mobile.overflow <= 1, "手机页面无横向溢出", String(mobile.overflow));
  check(mobile.rows === 4 && !mobile.hasDesktopHeader, "手机结果使用紧凑的纵向信息层级");
  check(mobile.minActionHeight >= 40, "手机岗位操作达到可触控尺寸", String(mobile.minActionHeight));
  const mobileStatus = await page.evaluate(() => ({
    bars: document.querySelectorAll(".disc-bar").length,
    mountedDetails: document.querySelectorAll(".disc-source-panel, .disc-source-audit-row").length,
    legacyStatusRegions: document.querySelectorAll(".disc-notice, details.disc-source-audit, .disc-resume-boost").length,
    recovery: document.querySelector(".disc-bar .disc-recovery")?.textContent?.trim() ?? "",
    recoveryHeight: document.querySelector(".disc-bar .disc-recovery")?.getBoundingClientRect().height ?? 0,
    triggerHeight: document.querySelector(".disc-source-trigger")?.getBoundingClientRect().height ?? 0,
  }));
  check(mobileStatus.bars === 1 && mobileStatus.mountedDetails === 0 && mobileStatus.legacyStatusRegions === 0
      && mobileStatus.recovery.length > 0 && mobileStatus.recoveryHeight >= 43 && mobileStatus.triggerHeight >= 43,
    "手机结果栏保持单一汇总，来源入口和恢复操作达到 44px 设计触控高度", JSON.stringify(mobileStatus));
  const mobileMatchFilter = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button[aria-label="只看这个分数以上的岗位"]')];
    const score = buttons[0];
    const filter = document.querySelector(".disc-filter-trigger");
    const scoreRect = score?.getBoundingClientRect();
    const filterRect = filter?.getBoundingClientRect();
    return {
      count: buttons.length,
      inSearchOptions: !!score?.closest(".disc-search-options .disc-match-filter"),
      inResultBar: !!score?.closest(".disc-bar"),
      height: scoreRect?.height ?? 0,
      topGap: scoreRect && filterRect ? Math.abs(scoreRect.top - filterRect.top) : Infinity,
      right: scoreRect?.right ?? innerWidth + 1,
      hitIds: JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch?.hits?.map((hit) => hit.id),
    };
  });
  check(mobileMatchFilter.count === 1 && mobileMatchFilter.inSearchOptions && !mobileMatchFilter.inResultBar
      && mobileMatchFilter.height >= 44 && mobileMatchFilter.topGap <= 1 && mobileMatchFilter.right <= 390,
    "手机匹配度只出现一次，与筛选同行且触控高度至少 44px", JSON.stringify(mobileMatchFilter));
  const pickScoreThreshold = async (label) => {
    await page.click('button[aria-label="只看这个分数以上的岗位"]');
    await page.waitForSelector('[role="menuitemradio"]', { visible: true });
    for (const option of await page.$$('[role="menuitemradio"]')) {
      if (await option.evaluate((node, label) => node.textContent?.trim() === label, label)) {
        await option.click();
        await page.waitForSelector('[role="menuitemradio"]', { hidden: true });
        await page.waitForFunction((label) => document.querySelector('button[aria-label="只看这个分数以上的岗位"]')
          ?.textContent?.trim() === label, {}, label);
        return;
      }
    }
    throw new Error(`missing score threshold option: ${label}`);
  };
  await pickScoreThreshold("匹配度 70+");
  await page.waitForFunction(() => document.querySelectorAll("[data-job-result]").length === 3);
  const filteredMobileResults = await page.evaluate(() => ({
    visibleIds: [...document.querySelectorAll("[data-job-result]")].map((node) => node.getAttribute("data-job-id")),
    hitIds: JSON.parse(localStorage.getItem("gr_workspace") || "{}").jobSearch?.hits?.map((hit) => hit.id),
    label: document.querySelector(".disc-bar strong")?.textContent?.trim(),
  }));
  await pickScoreThreshold("匹配度 45+");
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll("[data-job-result]")];
    return rows.length === 4 && new Set(rows.map((node) => node.getAttribute("data-job-id"))).size === 4
      && rows.every((node) => Number(getComputedStyle(node).opacity) === 1
        && !node.getAnimations({ subtree: true }).some((animation) => animation.playState === "running"));
  });
  check(filteredMobileResults.visibleIds.length === 3 && !filteredMobileResults.visibleIds.includes("job-netease")
      && filteredMobileResults.label === "找到 3 个岗位"
      && JSON.stringify(filteredMobileResults.hitIds) === JSON.stringify(mobileMatchFilter.hitIds),
    "手机匹配度选择会立即筛选结果；恢复阈值后四个岗位完整返回且保存结果不变",
    JSON.stringify(filteredMobileResults));
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-mobile.png"), fullPage: true });
  await openSourceDetails();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const mobileSourcePanel = await page.evaluate(() => {
    const panel = document.querySelector(".disc-source-panel");
    const rect = panel?.getBoundingClientRect();
    const list = panel?.querySelector(".disc-source-audit-list");
    return {
      left: rect?.left ?? -1,
      right: rect?.right ?? innerWidth + 1,
      top: rect?.top ?? -1,
      bottom: rect?.bottom ?? innerHeight + 1,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sourceRows: list?.querySelectorAll(".disc-source-audit-row").length ?? 0,
      listScrolls: !!list && list.scrollHeight > list.clientHeight && ["auto", "scroll"].includes(getComputedStyle(list).overflowY),
      explanation: panel?.querySelector(".disc-source-explanation")?.textContent ?? "",
    };
  });
  check(mobileSourcePanel.left >= 0 && mobileSourcePanel.right <= 390 && mobileSourcePanel.top >= 0
      && mobileSourcePanel.bottom <= 844 && mobileSourcePanel.overflow <= 1
      && mobileSourcePanel.sourceRows > 0 && mobileSourcePanel.listScrolls && mobileSourcePanel.explanation.length > 0,
    "手机来源详情完整落在视口内，长来源列表独立滚动并保留失败原因", JSON.stringify(mobileSourcePanel));
  await page.screenshot({ path: evidencePath("greenroom-discover-source-panel-mobile.png"), fullPage: true });
  await closeSourceDetails("button");
  await page.click('[data-job-id="job-netease"] .disc-result-actions .disc-save');
  await page.waitForSelector(".disc-review-dialog");
  await page.click('input[name="review-location"][value="杭州"]');
  await page.click('input[name="duplicate-job-meituan"][value="save-separately"]');
  await page.evaluate(() => Promise.all(
    [...(document.querySelector(".disc-review-dialog")?.getAnimations() ?? [])]
      .map((animation) => animation.finished),
  ));
  const mobileReview = await page.evaluate(() => {
    const dialog = document.querySelector(".disc-review-dialog");
    const body = document.querySelector(".disc-review-body");
    const footer = document.querySelector(".disc-review-foot");
    const primary = document.querySelector(".disc-review-foot .btn-primary");
    const rect = dialog?.getBoundingClientRect();
    const bodyRect = body?.getBoundingClientRect();
    const footerRect = footer?.getBoundingClientRect();
    const action = primary?.getBoundingClientRect();
    const background = dialog ? getComputedStyle(dialog).backgroundColor : "transparent";
    const channels = background.match(/[\d.]+/g)?.map(Number) ?? [];
    return {
      left: rect?.left ?? -1,
      right: rect?.right ?? innerWidth + 1,
      top: rect?.top ?? -1,
      bottom: rect?.bottom ?? innerHeight + 1,
      actionHeight: action?.height ?? 0,
      actionViewportBottomGap: action ? innerHeight - action.bottom : -1,
      actionDialogBottomGap: action && rect ? rect.bottom - action.bottom : -1,
      bodyFooterGap: bodyRect && footerRect ? footerRect.top - bodyRect.bottom : -1,
      background,
      backgroundAlpha: background === "transparent" ? 0 : (channels.length >= 4 ? channels[3] : 1),
    };
  });
  check(mobileReview.left >= 0 && mobileReview.right <= 390 && mobileReview.top >= 0 && mobileReview.bottom <= 844,
    "手机核对面板完整落在视口内，不遮挡确认操作", JSON.stringify(mobileReview));
  check(mobileReview.actionHeight >= 47, "手机核对确认达到 48px 设计触控高度", String(mobileReview.actionHeight));
  check(mobileReview.backgroundAlpha === 1, "手机核对面板使用完全不透明的内容表面", mobileReview.background);
  check(mobileReview.actionViewportBottomGap >= 20 && mobileReview.actionDialogBottomGap >= 15
      && mobileReview.bodyFooterGap >= -1,
  "手机核对操作区固定在滚动正文之外，并保留底部安全余量", JSON.stringify(mobileReview));
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-review-mobile.png"), fullPage: true });
  await page.waitForSelector(".disc-review-foot .btn-primary:not([disabled])");
  await page.click(".disc-review-foot .btn-primary");
  await page.waitForFunction(() => {
    const workspace = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    return workspace.opportunities?.length === 2
      && document.querySelector(".disc-review-dialog")?.textContent?.includes("美团");
  });
  const separateBeforeReview = await page.evaluate(() => ({
    opportunities: JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length ?? 0,
    text: document.querySelector(".disc-review-dialog")?.textContent ?? "",
    chosenFields: document.querySelectorAll('.disc-review-dialog input[name="review-comp"]:checked').length,
    chosenDuplicates: document.querySelectorAll('.disc-review-dialog input[name^="duplicate-"]:checked').length,
  }));
  check(separateBeforeReview.opportunities === 2 && separateBeforeReview.text.includes("薪资")
      && separateBeforeReview.text.includes("网易") && separateBeforeReview.text.includes("腾讯")
      && separateBeforeReview.chosenFields === 0 && separateBeforeReview.chosenDuplicates === 0,
  "分别保存只进入第二个岗位自己的核对，不会立即保存或继承第一个岗位的重复结论", JSON.stringify(separateBeforeReview));
  await page.screenshot({ path: evidencePath("greenroom-discover-k3-separate-review-mobile.png"), fullPage: true });
  await page.click('input[name="review-comp"][value="40–60k"]');
  await page.click('input[name="duplicate-job-netease"][value="save-separately"]');
  await page.click('input[name="duplicate-job-tencent-beijing"][value="not-duplicate"]');
  await page.waitForSelector(".disc-review-foot .btn-primary:not([disabled])");
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".disc-review-foot .btn-primary:not([disabled])")]
      .find((node) => node.getClientRects().length > 0);
    if (!(button instanceof HTMLElement)) throw new Error("missing visible review confirmation");
    button.click();
  });
  await page.waitForFunction(() => ![...document.querySelectorAll(".disc-review-dialog")]
    .some((node) => node.getClientRects().length > 0));
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length ?? 0) >= 3);
  const separateCount = await page.evaluate(() => JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities?.length ?? 0);
  check(separateCount === 3, "第二个岗位完成自己的核对后才写入管线", String(separateCount));
  const separateReviews = await page.evaluate(() => {
    const opportunities = JSON.parse(localStorage.getItem("gr_workspace") || "{}").opportunities ?? [];
    const netease = opportunities.find((item) => item.company === "网易");
    const meituan = opportunities.find((item) => item.company === "美团");
    return { netease: netease?.jobReview, meituan: meituan?.jobReview };
  });
  check(separateReviews.netease?.duplicateChoices?.["job-meituan"] === "save-separately"
      && separateReviews.netease?.fieldChoices?.location === "杭州"
      && separateReviews.meituan?.fieldChoices?.comp === "40–60k"
      && separateReviews.meituan?.duplicateChoices?.["job-netease"] === "save-separately"
      && separateReviews.meituan?.duplicateChoices?.["job-tencent-beijing"] === "not-duplicate"
      && separateReviews.meituan?.fieldChoices?.location === undefined,
  "两个岗位分别保存各自的字段选择与重复审查记录，不交叉继承", JSON.stringify(separateReviews));

  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${base}/app/pipeline?verify=${commit.slice(0, 12)}`, { waitUntil: "networkidle2" });
  await page.waitForSelector(".ptbl-co .ls-opp-copy", { timeout: 15_000 });
  const pipelineDesktop = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    identities: document.querySelectorAll(".ptbl-co .ls-opp-copy").length,
    fakeRows: document.querySelectorAll('.prow-head[role="button"], .bcard[role="button"]').length,
    savedScore: document.querySelector('[data-opportunity-id] .fit:not(.is-unknown)')?.textContent?.trim() ?? "",
    order: [...document.querySelectorAll("[data-opportunity-id] .ls-opp-copy")].map((node) => node.textContent?.trim() ?? ""),
  }));
  check(pipelineDesktop.overflow <= 1 && pipelineDesktop.identities > 0 && pipelineDesktop.fakeRows === 0
      && pipelineDesktop.savedScore === "71" && pipelineDesktop.order[0]?.includes("美团"),
    "机会管线桌面复用统一岗位身份组件，且行与看板卡不再伪装按钮", JSON.stringify(pipelineDesktop));
  await page.screenshot({ path: evidencePath("greenroom-pipeline-k3-desktop.png"), fullPage: true });

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto(`${base}/app/pipeline?verify=${commit.slice(0, 12)}`, { waitUntil: "networkidle2" });
  await page.waitForSelector(".pcard .ls-opp-copy", { timeout: 15_000 });
  const pipelineMobile = await page.evaluate(() => {
    const card = document.querySelector(".pcard");
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      identity: !!document.querySelector(".pcard .ls-opp-copy"),
      hitHeight: card?.getBoundingClientRect().height ?? 0,
      aria: card?.getAttribute("aria-label") ?? "",
    };
  });
  check(pipelineMobile.overflow <= 1 && pipelineMobile.identity && pipelineMobile.hitHeight >= 44 && !!pipelineMobile.aria,
    "机会管线手机卡使用统一身份组件、真实按钮与完整可访问标签", JSON.stringify(pipelineMobile));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".pcard")].find((node) => node.getAttribute("aria-label")?.includes("网易"));
    if (!(button instanceof HTMLElement)) throw new Error("missing saved NetEase card");
    button.click();
  });
  const pipelineEvidence = await page.evaluate(() => {
    const expanded = document.querySelector('.pcard[aria-label*="网易"]')?.parentElement;
    return {
      text: expanded?.textContent ?? "",
      sourceLinks: [...(expanded?.querySelectorAll(".pfit-job-sources a") ?? [])].map((node) => node.getAttribute("href")),
    };
  });
  check(pipelineEvidence.text.includes("申请截止") && pipelineEvidence.text.includes("用工类型")
      && pipelineEvidence.text.includes("核验来源") && pipelineEvidence.text.includes("人工核对")
      && pipelineEvidence.sourceLinks.length === 2 && new Set(pipelineEvidence.sourceLinks).size === 2,
  "手机管线展开后可见截止时间、用工类型、每个来源链接与人工核对证据", JSON.stringify(pipelineEvidence));
  await page.screenshot({ path: evidencePath("greenroom-pipeline-k3-mobile.png"), fullPage: true });
  const compactWorkspace = structuredClone(workspace);
  compactWorkspace.jobSearch.hits = compactWorkspace.jobSearch.hits.slice(0, 3).map(hit => ({
    ...hit, score: -1, why: "", gap: "", conflicts: undefined, duplicateCandidateIds: undefined,
  }));
  for (const width of [320, 390]) {
    await seed(width, 844, compactWorkspace);
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      rows: [...document.querySelectorAll(".disc-result")].map(row => {
        const identity = row.querySelector(".ls-opp-copy").getBoundingClientRect();
        const actions = row.querySelector(".disc-result-actions").getBoundingClientRect();
        return {height: row.getBoundingClientRect().height,
          primary: row.querySelector(".ls-opp-title strong").textContent,
          inlineActions: identity.top < actions.bottom && actions.top < identity.bottom,
          hasEmptyScore: !!row.querySelector(".fit-score"),
          buttonHeight: row.querySelector(".disc-result-actions .disc-save").getBoundingClientRect().height};
      }),
    }));
    check(!layout.overflow && layout.rows.every(row => row.height < 100 && row.inlineActions && row.buttonHeight >= 44)
        && layout.rows[0].primary === "腾讯",
      `${width}px 岗位卡复用实时助手公司与岗位骨架，操作同行且保留触控高度`, JSON.stringify(layout));
    await page.screenshot({path: evidencePath(`greenroom-discover-compact-${width}.png`), fullPage: false});
    await page.click(".disc-filter-trigger");
    await page.waitForSelector(".disc-filter-sheet", {visible: true});
    check(!!await page.$(".disc-filter-sheet .disc-resume-link"), "窄屏筛选面板保留导入简历入口");
  }
  for (const [width, columns] of [[390, 1], [1024, 2], [1440, 3]]) {
    await seed(width, 900, reviewedWorkspace);
    const cards = await page.evaluate(() => {
      const grid = document.querySelector(".disc-results");
      return {
        columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
        sharedGrid: grid.classList.contains("opportunity-card-grid"),
        heights: [...grid.querySelectorAll(".disc-result")].map(row => row.getBoundingClientRect().height),
        expandedAnalysis: !!grid.querySelector(".disc-result-body, .disc-why, .disc-gap, .disc-source"),
        scores: grid.querySelectorAll(".fit:not(.fit-none)").length,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    check(cards.columns === columns && cards.sharedGrid && cards.heights.every(height => height <= 100)
      && !cards.expandedAnalysis && cards.scores > 0 && !cards.overflow,
      `${width}px 已评分岗位复用同一卡片，自适应 ${columns} 列且不展开分析说明`, JSON.stringify(cards));
    await page.screenshot({path: evidencePath(`greenroom-shared-cards-${width}.png`), fullPage: false});
  }
  const lowScoreWorkspace = structuredClone(reviewedWorkspace);
  lowScoreWorkspace.jobSearch.hits = lowScoreWorkspace.jobSearch.hits.slice(0, 3);
  lowScoreWorkspace.jobSearch.hits[0].score = 20;
  await seed(390, 844, lowScoreWorkspace);
  check(await page.$$eval("[data-job-result]", rows => rows.length === 3),
    "默认展示全部岗位，低于 45 分的岗位也不会自动隐藏");
  await pickScoreThreshold("匹配度 45+");
  await page.waitForFunction(() => document.querySelectorAll("[data-job-result]").length === 2);
  check(await page.evaluate(() => JSON.parse(localStorage.getItem("gr_workspace")).jobSearch.hits.length === 3),
    "只有用户主动选择分数阈值才隐藏低分岗位，筛选不删除保存结果");
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n找岗位界面专项验收不通过：${failures.length} 项`);
  process.exit(1);
}
console.log("\n找岗位界面专项验收通过。");
process.exit(0);
