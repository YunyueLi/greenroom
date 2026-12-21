#!/usr/bin/env node
/**
 * 经营后台浏览器回归：只拦截本机页面的管理员只读接口，不连接真实支付或模型服务。
 * 验证桌面/手机无横向溢出、关键经营口径均呈现、中英文切换可用。
 */
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const requireFromApp = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = requireFromApp("puppeteer-core");
const base = process.argv.find((value) => value.startsWith("http")) || "http://127.0.0.1:4317";
const shotsIndex = process.argv.indexOf("--shots");
const shots = shotsIndex >= 0 ? process.argv[shotsIndex + 1] : null;
if (shots) await mkdir(shots, { recursive: true });

const now = new Date();
const day = (offset) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10);
const providerCosts = [
  { day: day(-3), service: "openrouter", provider: "DeepInfra", model: "deepseek/deepseek-v4-flash", endpoint: "gen", basis: "reported", unit: "token", currency: "USD", calls: 64, quantity: 265000, cost_native: 0.62, cny: 4.46 },
  { day: day(-2), service: "openrouter", provider: "DeepInfra", model: "deepseek/deepseek-v4-flash", endpoint: "agent", basis: "reported", unit: "token", currency: "USD", calls: 81, quantity: 340000, cost_native: 0.88, cny: 6.34 },
  { day: day(-1), service: "dashscope", provider: "Alibaba Cloud", model: "paraformer-realtime-v2", endpoint: "listen", basis: "estimated", unit: "second", currency: "CNY", calls: 42, quantity: 2520, cost_native: 0.6048, cny: 0.6048 },
  { day: day(0), service: "openrouter", provider: "DeepInfra", model: "deepseek/deepseek-v4-pro", endpoint: "mock", basis: "reported", unit: "token", currency: "USD", calls: 37, quantity: 195000, cost_native: 1.12, cny: 8.06 },
];
const economics = Object.fromEntries([
  ["byok_lifetime", "byok", "byok", 0, 68, 9.99],
  ["month", "month", "primary", 1800, 89, 24],
  ["month_student", "month", "student", 1800, 79, 19],
  ["annual", "annual", "primary", 21600, 799, 179],
  ["pass", "pass", "primary", 8500, 329, 109],
  ["topup_1k", "topup", "topup", 1000, 99, 19],
  ["refill_300", "refill", "contextual", 300, 39, 7],
].map(([sku, family, visibility, credits, cnyPrice, usdPrice]) => {
  const ai = Number(credits) * 0.00422;
  return [sku, { family, visibility, credits, cny: { revenue: cnyPrice, aiCost: ai, aiGrossMargin: (Number(cnyPrice) - ai) / Number(cnyPrice) }, usd: { revenue: usdPrice, aiCost: ai / 7.2, aiGrossMargin: (Number(usdPrice) - ai / 7.2) / Number(usdPrice) } }];
}));

const commercialization = {
  range: { days: 30, since: day(-29), until: now.toISOString() },
  assumptions: { fxCnyPerUsd: 7.2, underwrittenCostPerCreditCny: 0.00422, paymentFees: { reportedOrders: 4, estimatedOrders: 7 } },
  summary: { revenueCny: 2586.4, paymentTaxCny: 78.4, paymentFeeCny: 147.22, realizedProviderCostCny: 19.4648, outstandingCredits: 28700, outstandingUnderwrittenCostCny: 121.114, aiGrossMargin: 0.9925, realizedContributionMargin: 0.9356, fullyUnderwrittenContributionMargin: 0.8888 },
  economics,
  payments: [
    { id: 1, channel: "paddle", sku: "pass", currency: "CNY", amount: 329, gross_minor: 32900, tax_minor: 2400, refunded_minor: 0, fee_minor: null, fee_basis: null, status: "claimed", at: now.toISOString(), claimed_at: now.toISOString(), country: "CN" },
    { id: 2, channel: "creem", sku: "month", currency: "USD", amount: 24, gross_minor: 2400, tax_minor: 280, refunded_minor: 0, fee_minor: 134, fee_basis: "reported", status: "claimed", at: now.toISOString(), claimed_at: now.toISOString(), country: "US" },
    { id: 3, channel: "afdian", sku: "pass", currency: "CNY", amount: 329, gross_minor: 32900, tax_minor: 0, refunded_minor: 0, fee_minor: null, fee_basis: null, status: "paid", at: now.toISOString(), claimed_at: null, country: "CN" },
  ],
  providerCosts,
  attribution: [
    { day: day(0), user_id: "demo-1", endpoint: "mock", action: "mock_turn", service: "openrouter", calls: 37, credits: 296, cny: 8.06 },
    { day: day(-1), user_id: "demo-2", endpoint: "listen", action: "listen_min", service: "dashscope", calls: 42, credits: 168, cny: 0.6048 },
    { day: day(-2), user_id: "demo-3", endpoint: "agent", action: "tailor", service: "openrouter", calls: 18, credits: 450, cny: 4.92 },
  ],
  refunds: [{ id: "refund-1", status: "needs_review", requested_at: now.toISOString(), channel: "creem", sku: "month", currency: "USD", gross_minor: 2400 }],
  students: [{
    user_id: "student-1", status: "pending", submitted_at: now.toISOString(), verified_at: null, expires_at: null,
    account_email: "student@example.edu", institution: "复旦大学", basis: "manual_review", reviewed_by: null, review_note: null,
    applicant_type: "current", institution_source: "moe-cn-2026", institution_id: "moe-cn-10246", institution_country: "CN",
    institution_locality: "上海市", enrollment_start_month: "2023-09", expected_graduation_month: "2027-06", graduation_month: null,
    verification_method: "document", verification_step: "review-overdue", school_email_masked: "s***@fudan.edu.cn",
    school_email_verified_at: now.toISOString(), evidence_count: 1, automation_status: "manual", automation_attempts: 1,
    automation_outcome: "manual-review", review_deadline: day(-1), admin_notified_at: now.toISOString(), overdue_notified_at: now.toISOString(),
  }],
  liabilities: [
    { source: "pass", credits: 15100, next_expiry: day(62) },
    { source: "annual", credits: 8500, next_expiry: day(42) },
    { source: "trial", credits: 3100, next_expiry: day(9) },
    { source: "referral", credits: 2000, next_expiry: day(25) },
  ],
  cohort: [
    { sku: "pass", channel: "manual", orders: 7, buyers: 7, net_minor: 0, currency: null },
    { sku: "pass", channel: "paddle", orders: 4, buyers: 4, net_minor: 131600, currency: "CNY" },
    { sku: "month", channel: "creem", orders: 6, buyers: 5, net_minor: 14400, currency: "USD" },
    { sku: "annual", channel: "paddle", orders: 1, buyers: 1, net_minor: 79900, currency: "CNY" },
  ],
  channels: {},
};

const usage = {
  cost: { days: 30, since: day(-29), until: day(0), month: day(0).slice(0, 7), fxCnyPerUsd: 7.2, budgetCny: 50, monthCny: 22.4, monthCalls: 224, detailedMonthCny: 19.4648, legacyMonthCny: 2.9352, trackingStart: day(-18), rows: providerCosts, months: [] },
  providers: { openrouter: { available: true, usageUsd: 3.28, usageDailyUsd: 1.12, usageWeeklyUsd: 3.28, usageMonthlyUsd: 3.28, limitUsd: 50, remainingUsd: 46.72, fetchedAt: now.toISOString() } },
  coverage: [
    { id: "openrouter", status: "tracked", basis: "reported" },
    { id: "dashscope", status: "tracked", basis: "estimated" },
    { id: "cloudflare", status: "not-connected", basis: "invoice" },
    { id: "supabase", status: "not-connected", basis: "invoice" },
    { id: "payment-fees", status: "tracked", basis: "reported-or-estimated" },
  ],
};

const studentReview = {
  ok: true,
  student: {
    ...commercialization.students[0],
    account_email: "student@example.edu",
    institution: "复旦大学",
    basis: "manual_review",
    reviewed_by: null,
    review_note: null,
    applicant_type: "current",
    institution_source: "moe-cn-2026",
    institution_id: "moe-cn-10246",
    institution_country: "CN",
    institution_locality: "上海市",
    enrollment_start_month: "2023-09",
    expected_graduation_month: "2027-06",
    graduation_month: "2027-06",
    verification_method: "document",
    verification_step: "review_pending",
    school_email_masked: "s***@fudan.edu.cn",
    school_email_verified_at: now.toISOString(),
    evidence_count: 1,
  },
  evidence: [{ id: "evidence-1", kind: "document", content_type: "application/pdf", size_bytes: 128000, sha256: "demo", created_at: now.toISOString(), delete_after: day(30), deleted: false, official_url: null }],
};

const browser = await puppeteer.launch({
  executablePath: process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--no-sandbox"],
});
const failures = [];
const check = (condition, message) => {
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}`);
  if (!condition) failures.push(message);
};

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  await page.evaluateOnNewDocument(() => {
    /* 经营后台回归只验证已完成两步验证后的管理界面。测试令牌必须明确携带
       aal2，确保测试流程与当前生产登录校验一致，而不是绕过认证边界。 */
    const payload = btoa(JSON.stringify({ sub: "00000000-0000-4000-8000-000000000000", email: "admin@example.com", aal: "aal2", exp: 2_000_000_000 })).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    localStorage.setItem("gr_session", JSON.stringify({ access_token: `eyJhbGciOiJub25lIn0.${payload}.signature`, user_id: "00000000-0000-4000-8000-000000000000", email: "admin@example.com", expires_at: 2_000_000_000 }));
    localStorage.setItem("gr_prefs", JSON.stringify({ lang: "zh", theme: "light" }));
  });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (url.includes("/admin/commercialization?")) return request.respond(request.method() === "OPTIONS" ? { status: 204, headers: cors } : { status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(commercialization) });
    if (url.includes("/admin/usage?")) return request.respond(request.method() === "OPTIONS" ? { status: 204, headers: cors } : { status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(usage) });
    if (url.includes("/admin/student/context?")) return request.respond(request.method() === "OPTIONS" ? { status: 204, headers: cors } : { status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(studentReview) });
    if (new URL(url).origin === new URL(base).origin || url.startsWith("data:")) return request.continue();
    return request.abort("blockedbyclient");
  });

  for (const [name, width, height] of [["desktop", 1440, 1000], ["mobile", 390, 844]]) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.goto(base + "/admin", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ac-summary article", { timeout: 12_000 }).catch(async (error) => {
      const state = await page.evaluate(() => ({ path: location.href, text: document.body.innerText.slice(0, 800), html: document.body.innerHTML.slice(0, 1200) }));
      throw new Error(`经营后台未渲染：${JSON.stringify(state)}；${errors.join(" | ")}`, { cause: error });
    });
    const result = await page.evaluate(() => ({
      title: document.querySelector("h1")?.textContent?.trim(),
      nav: document.querySelectorAll(".ac-rail nav a").length,
      summary: document.querySelectorAll(".ac-summary article").length,
      attention: document.querySelectorAll(".ac-attention-list a").length,
      refreshName: document.querySelector(".ac-refresh")?.getAttribute("aria-label"),
      chartValues: document.querySelectorAll(".ac-bars small b").length,
      touchTargets: [...document.querySelectorAll(".ac-range button, .ac-refresh, .ac-section-select select, .ac-rail-foot .langtoggle button, .ac-rail-foot .ac-back")].map((element) => Math.round(element.getBoundingClientRect().height)),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    check(result.title === "运营控制台", `${name}：显示统一控制台标题`);
    check(result.nav === 8 && result.summary === 5 && result.attention >= 3, `${name}：八个分区、经营摘要与异常入口完整渲染`);
    check(result.refreshName === "刷新" && result.chartValues === providerCosts.length, `${name}：刷新操作与成本图表具备完整可访问名称`);
    if (name === "mobile") check(result.touchTargets.every((size) => size >= 44), "mobile：导航、筛选与操作触控区域均不小于 44 像素");
    check(result.overflow <= 1, `${name}：页面无横向溢出`);
    if (shots) await page.screenshot({ path: join(shots, `admin-console-${name}.png`), fullPage: true });
  }

  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  for (const [route, selector, label] of [
    ["/admin/finance", ".ac-reserve", "财务"],
    ["/admin/costs", ".ac-reconciliation", "模型与渠道成本"],
    ["/admin/operations", ".ac-ops-list", "运营队列"],
    ["/admin/review", ".ac-student-workbench", "学生认证审核"],
    ["/admin/liabilities", ".ac-table", "负债与未履约"],
    ["/admin/economics", ".ac-table", "单位经济"],
    ["/admin/coverage", ".ac-coverage", "数据覆盖与对账"],
  ]) {
    await page.goto(base + route, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(selector, { timeout: 12_000 });
    check(await page.$eval(".ac-current h2", (element) => element.textContent?.trim()) === label, `${label}：深链接直接打开正确分区`);
    if (route === "/admin/economics") {
      const prices = await page.evaluate(() => {
        const row = [...document.querySelectorAll(".ac-table tbody tr")].find(row => row.textContent.includes("byok_lifetime"));
        return row ? [...row.cells].map(cell => cell.textContent.trim()) : [];
      });
      check(prices[0]?.includes("BYOK 永久授权") && prices[2]?.includes("68") && prices[3]?.includes("9.99"), "BYOK：分别展示人民币 68 元与 US$9.99，不按汇率换算");
    }
  }

  await page.goto(base + "/admin", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".ac-summary article", { timeout: 12_000 });
  await page.evaluate(() => [...document.querySelectorAll(".langtoggle button")].find((button) => button.textContent?.trim() === "EN")?.click());
  await page.waitForFunction(() => document.querySelector("h1")?.textContent?.trim() === "Operations Console");
  check(await page.$eval("h1", (element) => element.textContent?.trim()) === "Operations Console", "英文界面使用自然、专业的统一控制台标题");
  check(errors.length === 0, "浏览器运行无脚本错误");
  if (errors.length) {
    for (const error of errors) console.error(`    ${error}`);
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`经营后台浏览器回归不通过，共 ${failures.length} 处。`);
  process.exit(1);
}
console.log("统一运营控制台浏览器回归通过：桌面、移动端、中英文、八个分区与旧数据模块均正常。 ");
