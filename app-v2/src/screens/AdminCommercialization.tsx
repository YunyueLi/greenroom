import "../styles/commercialization.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  WalletCards,
  XCircle,
} from "lucide-react";
import { GreenroomMark, LangToggle, Wordmark } from "../components/Brand";
import { useLang } from "../i18n";
import { useAccount } from "../lib/auth";
import {
  AdminDashboardError,
  fetchStudentEvidence,
  loadAdminDashboard,
  loadStudentReview,
  reviewStudentApplication,
  reviewStudentBrowserReport,
  type AdminDashboardFailure,
  type AdminDashboardSnapshot,
  type AttributionRow,
  type CohortRow,
  type ProviderCostRow,
  type StudentReviewContext,
} from "../lib/admin-commercialization";
import { ExtError, extAskAccess, extReadUrls, hasExt } from "../lib/ext";
import { parseChsiBrowserReport } from "../lib/student-chsi-report";

type Lang = "zh" | "en";

const ADMIN_SECTIONS = [
  { id: "overview", icon: LayoutDashboard },
  { id: "finance", icon: CircleDollarSign },
  { id: "costs", icon: Cpu },
  { id: "operations", icon: ListChecks },
  { id: "review", icon: GraduationCap },
  { id: "liabilities", icon: WalletCards },
  { id: "economics", icon: BarChart3 },
  { id: "coverage", icon: Database },
] as const;

type AdminSection = (typeof ADMIN_SECTIONS)[number]["id"];

function isAdminSection(value: string | undefined): value is AdminSection {
  return ADMIN_SECTIONS.some((section) => section.id === value);
}

const SKU_NAME: Record<string, { zh: string; en: string }> = {
  byok_lifetime: { zh: "BYOK 永久授权", en: "BYOK Lifetime" },
  month: { zh: "连续包月", en: "Monthly" },
  month_student: { zh: "学生连续包月", en: "Student monthly" },
  annual: { zh: "连续包年", en: "Annual" },
  annual_student: { zh: "学生连续包年", en: "Student annual" },
  pass: { zh: "90 天校招季通行证", en: "Graduate recruitment season pass" },
  pass_student: { zh: "学生校招季通行证", en: "Graduate recruitment season pass — student" },
  topup_1k: { zh: "1,000 Credits 加油包", en: "1,000-credit top-up" },
  topup_3k: { zh: "3,000 Credits 加油包", en: "3,000-credit top-up" },
  topup_5k: { zh: "5,000 Credits 加油包", en: "5,000-credit top-up" },
  refill_300: { zh: "300 Credits 应急补充", en: "300-credit emergency refill" },
  pass_upgrade: { zh: "月度升级通行证", en: "Monthly-to-pass upgrade" },
  pass_upgrade_student: { zh: "学生月度升级通行证", en: "Student monthly-to-pass upgrade" },
};

const SERVICE_NAME: Record<string, { zh: string; en: string }> = {
  openrouter: { zh: "OpenRouter 模型", en: "OpenRouter models" },
  dashscope: { zh: "DashScope 实时转写", en: "DashScope live transcription" },
  anthropic: { zh: "Anthropic 模型", en: "Anthropic models" },
  openai: { zh: "OpenAI 模型", en: "OpenAI models" },
  deepseek: { zh: "DeepSeek 模型", en: "DeepSeek models" },
  model: { zh: "其他模型服务", en: "Other model services" },
};

const ACTION_NAME: Record<string, { zh: string; en: string }> = {
  chat: { zh: "AI 对话", en: "AI chat" },
  score: { zh: "岗位匹配", en: "Job matching" },
  mail: { zh: "面试邮件分析", en: "Interview email analysis" },
  stories: { zh: "经历提炼", en: "Experience extraction" },
  diagnose: { zh: "简历诊断", en: "Resume diagnostics" },
  live_turn: { zh: "实时面试辅助", en: "Live interview assistance" },
  listen_min: { zh: "实时语音转写", en: "Live transcription" },
  mock_turn: { zh: "模拟面试问答", en: "Mock interview turns" },
  setup: { zh: "机会准备", en: "Opportunity setup" },
  prep: { zh: "面试准备", en: "Interview preparation" },
  apply_step: { zh: "投递辅助", en: "Application assistance" },
  translate: { zh: "材料翻译", en: "Document translation" },
  mock_report: { zh: "模拟面试报告", en: "Mock interview report" },
  tailor: { zh: "简历定制", en: "Resume tailoring" },
  unknown: { zh: "未归类操作", en: "Unclassified action" },
};

const SOURCE_NAME: Record<string, { zh: string; en: string }> = {
  trial: { zh: "新账号体验", en: "Trial" },
  month: { zh: "月度会员", en: "Monthly" },
  annual: { zh: "年度会员", en: "Annual" },
  pass: { zh: "校招季通行证", en: "Graduate recruitment season pass" },
  topup: { zh: "加油包", en: "Top-ups" },
  refill: { zh: "应急补充", en: "Emergency refills" },
  pass_upgrade: { zh: "校招季通行证升级", en: "Graduate Recruitment Season Pass upgrades" },
  referral: { zh: "邀请奖励", en: "Referral rewards" },
  "design-partner": { zh: "内测伙伴", en: "Design partners" },
};

function ui(lang: Lang) {
  const zh = lang === "zh";
  return {
    title: zh ? "运营控制台" : "Operations Console",
    subtitle: zh
      ? "财务、成本与日常运营"
      : "Finance, costs, and daily operations",
    navOverview: zh ? "总览" : "Overview",
    navFinance: zh ? "财务" : "Finance",
    navCosts: zh ? "模型与渠道成本" : "Model & provider costs",
    navOperations: zh ? "运营队列" : "Operations",
    navReview: zh ? "学生认证审核" : "Student review",
    navLiabilities: zh ? "负债与未履约" : "Liabilities",
    navEconomics: zh ? "单位经济" : "Unit economics",
    navCoverage: zh ? "数据覆盖与对账" : "Data coverage & reconciliation",
    section: zh ? "控制台分区" : "Console section",
    needsAttention: zh ? "需要处理" : "Needs attention",
    noExceptions: zh ? "当前没有待处理异常。" : "No open exceptions.",
    viewSection: zh ? "查看并处理" : "Review and resolve",
    periodSummary: zh ? "本期摘要" : "Period summary",
    costOverview: zh ? "成本概览" : "Cost overview",
    operationsIntro: zh ? "集中查看需要人工跟进的退款、履约和认证事项。" : "Review refunds, fulfillment, and verification work that needs manual attention.",
    financeIntro: zh ? "核对收入、支付成本、毛利与已承诺的履约成本。" : "Reconcile revenue, payment costs, margins, and committed delivery costs.",
    costsIntro: zh ? "追踪模型与语音服务的实际消耗、归因和上游对账。" : "Track model and transcription spend, attribution, and provider reconciliation.",
    reviewIntro: zh ? "处理自动核验无法确定的学生资格申请。" : "Resolve student applications that automated verification could not determine.",
    liabilitiesIntro: zh ? "查看尚未消耗的 Credits，以及已付款未开通和待退款事项。" : "Review unconsumed credits, paid-but-unfulfilled orders, and pending refunds.",
    economicsIntro: zh ? "按商品核对售价、Credits 承诺与满额使用成本。" : "Compare price, credit commitments, and full-utilization cost by product.",
    coverageIntro: zh ? "确认各项数据是否完整、采用何种口径，以及对账是否一致。" : "Verify data completeness, accounting basis, and reconciliation status.",
    overviewIntro: zh ? "先看异常，再判断本期经营和成本变化。" : "Start with exceptions, then review operating and cost movement for the period.",
    reconciled: zh ? "对账一致" : "Reconciled",
    variance: zh ? "存在对账差异" : "Reconciliation variance",
    missingCoverage: zh ? "数据源尚未接入" : "Data sources not connected",
    overdueStudent: zh ? "学生认证审核已逾期" : "Student reviews overdue",
    pendingRefundException: zh ? "退款等待处理" : "Refunds awaiting action",
    unfulfilledException: zh ? "已付款但尚未开通" : "Paid but not fulfilled",
    latestItem: zh ? "最早一项" : "Oldest item",
    status: zh ? "状态" : "Status",
    requestedAt: zh ? "申请时间" : "Requested",
    paidAt: zh ? "付款时间" : "Paid",
    amount: zh ? "金额" : "Amount",
    fulfilled: zh ? "已履约" : "Fulfilled",
    open: zh ? "待处理" : "Pending",
    overdue: zh ? "已逾期" : "Overdue",
    ok: zh ? "正常" : "OK",
    providerMonthSpend: zh ? "本月上游消耗" : "Provider spend this month",
    providerMonthCalls: zh ? "本月调用" : "Calls this month",
    back: zh ? "返回工作台" : "Back to workspace",
    refresh: zh ? "刷新" : "Refresh",
    refreshing: zh ? "正在刷新…" : "Refreshing…",
    lastUpdated: zh ? "数据更新时间" : "Data updated",
    days: zh ? "统计周期" : "Reporting period",
    day7: zh ? "近 7 天" : "Last 7 days",
    day30: zh ? "近 30 天" : "Last 30 days",
    day90: zh ? "近 90 天" : "Last 90 days",
    revenue: zh ? "实收净额" : "Net receipts",
    revenueNote: zh ? "已扣除渠道回传税费与已记录退款；美元按后台口径折算" : "Provider-reported tax and recorded refunds deducted; USD converted at the dashboard FX assumption",
    providerCost: zh ? "上游实际消耗" : "Provider spend",
    providerCostNote: zh ? "OpenRouter 实报与 ASR 估算的合计" : "OpenRouter reported cost plus estimated ASR cost",
    paymentFees: zh ? "支付渠道费用" : "Payment fees",
    paymentFeesNote: zh ? "优先使用渠道回传费用，其余按公开费率估算" : "Provider-reported fees where available; otherwise estimated from public rates",
    margin: zh ? "已实现贡献毛利率" : "Realized contribution margin",
    marginNote: zh ? "实收净额扣除支付费用与已发生上游成本" : "Net receipts less payment fees and incurred provider spend",
    underwritten: zh ? "全额承诺口径" : "Fully underwritten view",
    underwrittenNote: zh ? "再计入尚未消耗 Credits 的保守履约成本后" : "After reserving conservatively for all outstanding credits",
    outstanding: zh ? "未消耗 Credits" : "Outstanding credits",
    estimatedLiability: zh ? "保守成本准备" : "Conservative cost reserve",
    sourceCoverage: zh ? "数据覆盖" : "Data coverage",
    sourceCoverageSub: zh ? "“实报”来自渠道数据；“估算”采用可审计的配置与公开费率。" : "Reported values come from provider data; estimates use auditable configuration and public rates.",
    tracked: zh ? "已追踪" : "Tracked",
    pending: zh ? "待接入" : "Not connected",
    reported: zh ? "渠道实报" : "Provider reported",
    estimated: zh ? "配置估算" : "Configuration estimate",
    mixed: zh ? "实报与估算并存" : "Reported and estimated",
    invoice: zh ? "需接入账单" : "Invoice import required",
    settlement: zh ? "需接入结算单" : "Settlement import required",
    openrouterRecon: zh ? "OpenRouter 对账" : "OpenRouter reconciliation",
    deepseekBalance: zh ? "DeepSeek 官方账户" : "DeepSeek official account",
    deepseekNote: zh ? "直连 DeepSeek 官方接口时实时读取账户余额，月度成本按高峰牌价与缓存命中估算。" : "Reads live account balance from DeepSeek official API; monthly spend is estimated from peak rates and cache hits.",
    accountAvailable: zh ? "余额可用" : "Available",
    accountDepleted: zh ? "余额不足" : "Low / depleted",
    upstreamBalance: zh ? "账户可用余额" : "Available balance",
    keyMonthly: zh ? "密钥本月用量" : "Key usage this month",
    localMonthly: zh ? "本地明细合计" : "Local detailed total",
    reconciliationGap: zh ? "对账差额" : "Reconciliation gap",
    reconNote: zh ? "差额可能来自取消的流式请求、最终结算延迟或不同的月份边界。" : "A gap may reflect canceled streams, settlement lag, or different month boundaries.",
    unavailable: zh ? "暂未取得上游账户数据" : "Provider account data is not available",
    providerBreakdown: zh ? "上游成本明细" : "Provider cost breakdown",
    providerBreakdownSub: zh ? "按服务、实际承载方和模型汇总。" : "Grouped by service, routing provider, and model.",
    provider: zh ? "服务 / 模型" : "Service / model",
    endpoints: zh ? "产品入口" : "Product endpoints",
    calls: zh ? "调用" : "Calls",
    cost: zh ? "成本" : "Cost",
    basis: zh ? "口径" : "Basis",
    dailyTrend: zh ? "每日上游成本" : "Daily provider spend",
    dailyTrendSub: zh ? "用于识别成本突增与异常消耗。" : "Use this trend to identify cost spikes and abnormal consumption.",
    revenueBreakdown: zh ? "商品与渠道收入" : "Revenue by product and channel",
    revenueBreakdownSub: zh ? "展示净额、订单数和付费用户数。" : "Net receipts, orders, and unique buyers.",
    product: zh ? "商品" : "Product",
    channel: zh ? "渠道" : "Channel",
    orders: zh ? "订单" : "Orders",
    buyers: zh ? "付费用户" : "Buyers",
    net: zh ? "净额" : "Net",
    actionCost: zh ? "成本归因" : "Cost attribution",
    actionCostSub: zh ? "按用户实际执行的产品动作汇总。" : "Grouped by product actions actually performed by users.",
    action: zh ? "产品动作" : "Product action",
    credits: zh ? "Credits 消耗" : "Credits charged",
    liabilities: zh ? "Credits 承诺" : "Credit commitments",
    liabilitiesSub: zh ? "尚未消耗的 Credits 及最近到期时间。" : "Unconsumed credits and their nearest expiry dates.",
    source: zh ? "来源" : "Source",
    nextExpiry: zh ? "最近到期" : "Next expiry",
    queues: zh ? "待处理事项" : "Operational queues",
    refundQueue: zh ? "待处理退款" : "Refunds awaiting action",
    studentQueue: zh ? "待审核学生资格" : "Student verifications awaiting review",
    studentReviewTitle: zh ? "学生资格审核" : "Student eligibility review",
    studentReviewSub: zh ? "此处仅显示自动核验未能确定的报告和已上传材料；学校邮箱匹配的境外申请由系统自动完成。" : "This queue contains only CHSI reports that need confirmation and uploaded evidence. Matching institutional-email applications are completed automatically.",
    studentNoPending: zh ? "当前没有待审核的学生资格申请。" : "There are no student eligibility applications awaiting review.",
    studentApplication: zh ? "申请" : "Application",
    studentApplicant: zh ? "申请人" : "Applicant",
    studentApplicantType: zh ? "资格类别" : "Eligibility category",
    institution: zh ? "学校" : "Institution",
    studentCurrent: zh ? "当前在校" : "Currently enrolled",
    studentRecent: zh ? "毕业未满 12 个月" : "Graduated within 12 months",
    studentInstitutionSource: zh ? "学校名录" : "Institution registry",
    studentStudyPeriod: zh ? "就读时间" : "Study period",
    studentMethod: zh ? "主要核验方式" : "Primary verification method",
    studentAutomation: zh ? "处理状态" : "Processing status",
    studentAutomationManual: zh ? "待人工复核" : "Manual review required",
    studentAutomationOverdue: zh ? "已超时并提醒" : "Overdue and escalated",
    studentReviewDue: zh ? "处理时限" : "Review deadline",
    studentChsi: zh ? "学信网在线验证报告" : "CHSI Online Verification Report",
    studentDocument: zh ? "资格材料" : "Eligibility evidence",
    studentSchoolEmail: zh ? "学校邮箱自动验证" : "Institutional email auto-verification",
    studentEmailProof: zh ? "学校邮箱辅助证明" : "School email supporting evidence",
    studentEvidence: zh ? "待核验材料" : "Evidence to review",
    studentOpenOfficial: zh ? "在学信网官方页面核验" : "Verify on the official CHSI page",
    studentOpenFile: zh ? "打开材料" : "Open evidence",
    studentDeleteAt: zh ? "计划删除" : "Scheduled deletion",
    studentReviewNote: zh ? "审核说明" : "Review note",
    studentReviewNoteHint: zh ? "记录核验依据；拒绝申请时必须说明原因。" : "Record the verification basis. A reason is required when rejecting an application.",
    studentApprove: zh ? "通过并开通学生优惠" : "Approve student pricing",
    studentAutoApprove: zh ? "自动核验并开通" : "Verify automatically and approve",
    studentAutoApproving: zh ? "正在自动核验…" : "Verifying…",
    studentReject: zh ? "拒绝申请" : "Reject application",
    studentApproving: zh ? "正在通过…" : "Approving…",
    studentRejecting: zh ? "正在拒绝…" : "Rejecting…",
    studentReviewFailed: zh ? "审核操作未完成，请重试。" : "The review action did not complete. Try again.",
    studentAutoExtMissing: zh ? "请先安装并启用 Greenroom 浏览器助手，然后刷新本页。" : "Install and enable the Greenroom browser assistant, then refresh this page.",
    studentAutoPermission: zh ? "请在新打开的页面允许浏览器助手读取当前核验页面，然后返回重试。" : "Allow the browser assistant to read the verification page in the newly opened tab, then try again.",
    studentAutoChallenge: zh ? "学信网要求完成安全验证。请在已打开的官方页面完成验证，再回来重试。" : "CHSI requires a security check. Complete it on the official page that was opened, then try again.",
    studentAutoIncomplete: zh ? "未能完整读取报告，申请没有被自动通过。请打开官方报告核对。" : "The report could not be read completely, so the application was not approved. Open the official report and check it.",
    studentAutoMismatch: zh ? "报告信息与申请资料不一致，申请没有被自动通过。请核对后处理。" : "The report does not match the application, so it was not approved. Review the information before continuing.",
    studentRejectNoteRequired: zh ? "拒绝申请前必须填写原因。" : "Enter a reason before rejecting the application.",
    studentEvidenceUnavailable: zh ? "材料暂时无法打开，请重试。" : "The evidence could not be opened. Try again.",
    unmatchedPayments: zh ? "已付款未开通" : "Paid but unfulfilled",
    unitEconomics: zh ? "各商品单位经济" : "Unit economics by SKU",
    unitEconomicsSub: zh ? "按 Credits 全部消耗的保守情形计算，仅扣除 AI 成本，尚未扣除支付费用。" : "Conservative full-utilization case. AI cost only; payment fees are not deducted.",
    cnyPrice: zh ? "中国区售价" : "China price",
    usdPrice: zh ? "海外售价" : "International price",
    aiCost: zh ? "满额 AI 成本" : "Full-use AI cost",
    aiMargin: zh ? "AI 毛利率" : "AI gross margin",
    noData: zh ? "所选周期内暂无数据。" : "No data is available for this period.",
    loginTitle: zh ? "请先登录管理员账号" : "Sign in with an administrator account",
    loginBody: zh ? "该页面只读取受管理员权限保护的经营数据。" : "This page only reads operational data protected by administrator access.",
    forbiddenTitle: zh ? "当前账号没有管理员权限" : "This account does not have administrator access",
    forbiddenBody: zh ? "请使用已加入管理员名单的账号访问。" : "Use an account included in the administrator allowlist.",
    errorTitle: zh ? "暂时无法读取经营数据" : "Operational data is temporarily unavailable",
    errorBody: zh ? "请稍后刷新；已有数据不会因此丢失。" : "Refresh shortly. Existing records are not affected.",
    signIn: zh ? "前往登录" : "Sign in",
    retry: zh ? "重试" : "Retry",
    partialWarning: zh ? "成本对账服务暂时不可用；收入与 Credits 数据仍可查看。" : "Cost reconciliation is temporarily unavailable; revenue and credit data remain available.",
    fx: zh ? "美元折算汇率" : "USD conversion rate",
    costPerCredit: zh ? "每 Credit 保守成本" : "Underwritten cost per credit",
    paymentTaxes: zh ? "渠道代收税费" : "Provider-collected tax",
    detailStart: zh ? "明细追踪起始日" : "Detailed tracking started",
    legacyCost: zh ? "本月未拆分历史成本" : "Unallocated legacy cost this month",
  };
}

function sectionLabel(section: AdminSection, copy: ReturnType<typeof ui>): string {
  if (section === "overview") return copy.navOverview;
  if (section === "finance") return copy.navFinance;
  if (section === "costs") return copy.navCosts;
  if (section === "operations") return copy.navOperations;
  if (section === "review") return copy.navReview;
  if (section === "liabilities") return copy.navLiabilities;
  if (section === "economics") return copy.navEconomics;
  return copy.navCoverage;
}

function sectionIntro(section: AdminSection, copy: ReturnType<typeof ui>): string {
  if (section === "overview") return copy.overviewIntro;
  if (section === "finance") return copy.financeIntro;
  if (section === "costs") return copy.costsIntro;
  if (section === "operations") return copy.operationsIntro;
  if (section === "review") return copy.reviewIntro;
  if (section === "liabilities") return copy.liabilitiesIntro;
  if (section === "economics") return copy.economicsIntro;
  return copy.coverageIntro;
}

function n(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cny(value: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: value >= 100 ? 0 : 2,
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value);
}

function cnyPrecise(value: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 5,
    maximumFractionDigits: 5,
  }).format(value);
}

function currency(valueMinor: number, code: string | null | undefined, lang: Lang): string {
  const normalized = String(code || "").toUpperCase();
  if (normalized !== "CNY" && normalized !== "USD") return "—";
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "currency",
    currency: normalized,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n(valueMinor) / 100);
}

function integer(value: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", { maximumFractionDigits: 0 }).format(n(value));
}

function percent(value: number | null, lang: Lang): string {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Number(value));
}

function dateTime(value: string | null | undefined, lang: Lang): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function dateOnly(value: string | null, lang: Lang): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function fileSize(value: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "unit",
    unit: value >= 1024 * 1024 ? "megabyte" : "kilobyte",
    maximumFractionDigits: 1,
  }).format(value / (value >= 1024 * 1024 ? 1024 * 1024 : 1024));
}

function trustedChsiUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "www.chsi.com.cn" && url.pathname === "/xlcx/bg.do"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function label(source: Record<string, { zh: string; en: string }>, key: string, lang: Lang): string {
  return source[key]?.[lang] || key.replaceAll("_", " ");
}

interface ProviderGroup {
  key: string;
  service: string;
  provider: string;
  model: string;
  basis: string;
  endpoints: Set<string>;
  calls: number;
  cny: number;
}

function providerGroups(rows: ProviderCostRow[]): ProviderGroup[] {
  const map = new Map<string, ProviderGroup>();
  for (const row of rows) {
    const key = [row.service, row.provider, row.model, row.basis].join("\u0001");
    const item = map.get(key) || {
      key,
      service: row.service,
      provider: row.provider,
      model: row.model,
      basis: row.basis,
      endpoints: new Set<string>(),
      calls: 0,
      cny: 0,
    };
    item.endpoints.add(row.endpoint);
    item.calls += n(row.calls);
    item.cny += n(row.cny);
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.cny - a.cny);
}

function attributionGroups(rows: AttributionRow[]) {
  const map = new Map<string, { key: string; action: string; service: string; calls: number; credits: number; cny: number }>();
  for (const row of rows) {
    const key = `${row.action}\u0001${row.service}`;
    const item = map.get(key) || { key, action: row.action, service: row.service, calls: 0, credits: 0, cny: 0 };
    item.calls += n(row.calls);
    item.credits += n(row.credits);
    item.cny += n(row.cny);
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.cny - a.cny);
}

function revenueCny(row: CohortRow, fx: number): number {
  if (row.currency !== "CNY" && row.currency !== "USD") return 0;
  return n(row.net_minor) / 100 * (row.currency === "USD" ? fx : 1);
}

function coverageBasis(basis: string, copy: ReturnType<typeof ui>): string {
  if (basis === "reported") return copy.reported;
  if (basis === "estimated") return copy.estimated;
  if (basis === "reported-or-estimated") return copy.mixed;
  if (basis === "invoice") return copy.invoice;
  if (basis === "settlement") return copy.settlement;
  return basis;
}

function failureCopy(kind: AdminDashboardFailure | null, copy: ReturnType<typeof ui>) {
  if (kind === "login") return { title: copy.loginTitle, body: copy.loginBody };
  if (kind === "forbidden") return { title: copy.forbiddenTitle, body: copy.forbiddenBody };
  return { title: copy.errorTitle, body: copy.errorBody };
}

export function AdminCommercialization() {
  const { lang } = useLang();
  const copy = ui(lang);
  const { section: sectionParam } = useParams();
  const navigate = useNavigate();
  const activeSection: AdminSection = isAdminSection(sectionParam) ? sectionParam : "overview";
  const account = useAccount();
  const accountIdRef = useRef(account?.userId || "");
  accountIdRef.current = account?.userId || "";
  const [days, setDays] = useState(30);
  const [snapshot, setSnapshot] = useState<AdminDashboardSnapshot | null>(null);
  const [failure, setFailure] = useState<AdminDashboardFailure | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestVersion, setRequestVersion] = useState(0);
  const [selectedStudent, setSelectedStudent] = useState("");
  const [studentContext, setStudentContext] = useState<StudentReviewContext | null>(null);
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentBusy, setStudentBusy] = useState<"browser" | "verified" | "rejected" | "">("");
  const [studentNote, setStudentNote] = useState("");
  const [studentError, setStudentError] = useState("");

  useEffect(() => {
    setSnapshot(null);
    setFailure(null);
    setLoading(!!account);
    setSelectedStudent("");
    setStudentContext(null);
    setStudentLoading(false);
    setStudentBusy("");
    setStudentNote("");
    setStudentError("");
  }, [account?.userId]);

  useEffect(() => {
    if (!account) return;
    const abort = new AbortController();
    const accountId = account.userId;
    setLoading(true);
    setFailure(null);
    void loadAdminDashboard(days, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted && accountId === accountIdRef.current) setSnapshot(data);
      })
      .catch((error) => {
        if (abort.signal.aborted || accountId !== accountIdRef.current) return;
        setSnapshot(null);
        setFailure(error instanceof AdminDashboardError ? error.kind : "unavailable");
      })
      .finally(() => {
        if (!abort.signal.aborted && accountId === accountIdRef.current) setLoading(false);
      });
    return () => abort.abort();
  }, [account?.userId, days, requestVersion]);

  const commerce = snapshot?.commercialization || null;
  const pendingStudentRows = useMemo(
    () => (commerce?.students || []).filter((row) => row.status === "pending" && (
      row.automation_status === "manual" ||
      new Set(["manual-review", "review-overdue", "pending-review"]).has(String(row.verification_step))
    )),
    [commerce],
  );

  useEffect(() => {
    if (!pendingStudentRows.length) {
      setSelectedStudent("");
      setStudentContext(null);
      return;
    }
    if (!pendingStudentRows.some((row) => row.user_id === selectedStudent)) {
      setSelectedStudent(pendingStudentRows[0].user_id);
    }
  }, [pendingStudentRows, selectedStudent]);

  useEffect(() => {
    if (!selectedStudent || !account) return;
    const abort = new AbortController();
    const accountId = account.userId;
    setStudentLoading(true);
    setStudentError("");
    setStudentContext(null);
    setStudentNote("");
    void loadStudentReview(selectedStudent, abort.signal)
      .then((value) => {
        if (!abort.signal.aborted && accountId === accountIdRef.current) setStudentContext(value);
      })
      .catch(() => {
        if (!abort.signal.aborted && accountId === accountIdRef.current) {
          /* 审核接口、存储层或鉴权服务返回的原文只供内部日志使用。管理端也是产品界面，
             不能因为受众是管理员就把表名、状态码或上游正文直接展示出来。 */
          setStudentError(copy.studentReviewFailed);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted && accountId === accountIdRef.current) setStudentLoading(false);
      });
    return () => abort.abort();
  }, [account?.userId, selectedStudent, copy.studentReviewFailed]);

  const openStudentEvidence = async (evidenceId: string) => {
    if (!selectedStudent || !account) return;
    const accountId = account.userId;
    setStudentError("");
    try {
      const blob = await fetchStudentEvidence(selectedStudent, evidenceId);
      if (accountId !== accountIdRef.current) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      if (accountId === accountIdRef.current) setStudentError(copy.studentEvidenceUnavailable);
    }
  };

  const decideStudent = async (decision: "verified" | "rejected") => {
    if (!selectedStudent || studentBusy || !account) return;
    const accountId = account.userId;
    if (decision === "rejected" && studentNote.trim().length < 4) {
      setStudentError(copy.studentRejectNoteRequired);
      return;
    }
    setStudentBusy(decision);
    setStudentError("");
    try {
      await reviewStudentApplication(selectedStudent, decision, studentNote);
      if (accountId !== accountIdRef.current) return;
      setSelectedStudent("");
      setStudentContext(null);
      setRequestVersion((value) => value + 1);
    } catch {
      if (accountId === accountIdRef.current) {
        setStudentError(copy.studentReviewFailed);
      }
    } finally {
      if (accountId === accountIdRef.current) setStudentBusy("");
    }
  };

  const verifyStudentInBrowser = async () => {
    if (!selectedStudent || studentBusy || !studentContext || !account) return;
    const officialUrl = studentContext.evidence
      .filter((row) => !row.deleted && row.kind === "chsi_code")
      .map((row) => trustedChsiUrl(row.official_url))
      .find(Boolean);
    if (!officialUrl) {
      setStudentError(copy.studentAutoIncomplete);
      return;
    }
    if (!hasExt()) {
      setStudentError(copy.studentAutoExtMissing);
      return;
    }
    const accountId = account.userId;
    setStudentBusy("browser");
    setStudentError("");
    try {
      const pages = await extReadUrls([officialUrl]);
      const parsed = parseChsiBrowserReport(pages[0] || { url: officialUrl, error: "empty" });
      if (!parsed.ok) {
        if (parsed.reason === "challenge") {
          window.open(officialUrl, "_blank", "noopener,noreferrer");
          setStudentError(copy.studentAutoChallenge);
        } else {
          setStudentError(copy.studentAutoIncomplete);
        }
        return;
      }
      await reviewStudentBrowserReport(selectedStudent, parsed.fields);
      if (accountId !== accountIdRef.current) return;
      setSelectedStudent("");
      setStudentContext(null);
      setRequestVersion((value) => value + 1);
    } catch (error) {
      if (accountId !== accountIdRef.current) return;
      if (error instanceof ExtError && error.kind === "need-permission") {
        await extAskAccess().catch(() => null);
        setStudentError(copy.studentAutoPermission);
      } else if (error instanceof AdminDashboardError && error.message === "browser-report-mismatch") {
        setStudentError(copy.studentAutoMismatch);
      } else {
        setStudentError(copy.studentReviewFailed);
      }
    } finally {
      if (accountId === accountIdRef.current) setStudentBusy("");
    }
  };
  const provider = useMemo(() => providerGroups(commerce?.providerCosts || []), [commerce]);
  const actions = useMemo(() => attributionGroups(commerce?.attribution || []), [commerce]);
  const revenue = useMemo(() => [...(commerce?.cohort || [])].sort((a, b) => {
    const fx = commerce?.assumptions.fxCnyPerUsd || 1;
    return revenueCny(b, fx) - revenueCny(a, fx);
  }), [commerce]);
  const daily = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const row of commerce?.providerCosts || []) byDay.set(row.day, (byDay.get(row.day) || 0) + n(row.cny));
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-14);
  }, [commerce]);
  const maxDaily = Math.max(0, ...daily.map(([, value]) => value));
  const pendingRefunds = commerce?.refunds.filter((row) => new Set(["needs_review", "submitting", "submitted"]).has(row.status)).length || 0;
  const pendingStudents = pendingStudentRows.length;
  const unmatchedPayments = commerce?.payments.filter((row) => row.status === "paid").length || 0;
  const feeBasis = commerce?.assumptions.paymentFees;
  const feeNote = feeBasis
    ? `${copy.reported} ${feeBasis.reportedOrders} / ${copy.estimated} ${feeBasis.estimatedOrders}`
    : copy.paymentFeesNote;
  const errorCopy = failureCopy(failure, copy);

  const deepSeek = snapshot?.usage?.providers.deepseek;
  const openRouter = snapshot?.usage?.providers.openrouter;
  const fx = commerce?.assumptions.fxCnyPerUsd || snapshot?.usage?.cost.fxCnyPerUsd || 7.2;
  const localDeepSeekMonth = snapshot?.usage?.cost.rows
    .filter((row) => row.service === "deepseek" && row.day.startsWith(snapshot.usage!.cost.month))
    .reduce((sum, row) => sum + n(row.cny), 0) || 0;
  const localOpenRouterMonth = snapshot?.usage?.cost.rows
    .filter((row) => row.service === "openrouter" && row.day.startsWith(snapshot.usage!.cost.month))
    .reduce((sum, row) => sum + n(row.cny), 0) || 0;
  const useDeepSeekPanel = Boolean(deepSeek?.available) || (!openRouter?.available && (snapshot?.usage?.coverage || []).some((row) => row.id === "deepseek"));
  const upstreamOpenRouterMonth = openRouter?.usageMonthlyUsd == null ? null : n(openRouter.usageMonthlyUsd) * fx;
  const reconciliationGap = upstreamOpenRouterMonth == null ? null : upstreamOpenRouterMonth - localOpenRouterMonth;
  const reconciliationAlert = reconciliationGap != null
    && Math.abs(reconciliationGap) > Math.max(1, Math.abs(upstreamOpenRouterMonth || 0) * 0.05);
  const deepSeekAlert = Boolean(deepSeek?.available && deepSeek.isAvailable === false);
  const missingCoverageRows = (snapshot?.usage?.coverage || []).filter((row) => row.status !== "tracked");
  const overdueStudents = pendingStudentRows.filter((row) => row.verification_step === "review-overdue");
  const openRefundRows = commerce?.refunds.filter((row) => new Set(["needs_review", "submitting", "submitted"]).has(row.status)) || [];
  const unfulfilledPaymentRows = commerce?.payments.filter((row) => row.status === "paid") || [];
  const updatedAt = commerce?.range.until || snapshot?.usage?.cost.until || null;
  const canonicalSectionHref = (section: AdminSection) => section === "overview" ? "/admin" : `/admin/${section}`;

  const coverageRows = snapshot?.usage?.coverage || [
    { id: "deepseek", status: "tracked", basis: "estimated" },
    { id: "dashscope", status: "tracked", basis: "estimated" },
    { id: "cloudflare", status: "not-connected", basis: "invoice" },
    { id: "payment-fees", status: "tracked", basis: "reported-or-estimated" },
  ];
  const oldestRefund = [...openRefundRows].sort((a, b) => a.requested_at.localeCompare(b.requested_at))[0]?.requested_at || null;
  const oldestPayment = [...unfulfilledPaymentRows].sort((a, b) => a.at.localeCompare(b.at))[0]?.at || null;
  const oldestStudent = [...overdueStudents].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))[0]?.submitted_at || null;
  const attentionItems = [
    pendingRefunds > 0 ? { label: copy.pendingRefundException, value: integer(pendingRefunds, lang), meta: `${copy.latestItem}: ${dateOnly(oldestRefund, lang)}`, href: "/admin/liabilities", tone: "pending" } : null,
    unmatchedPayments > 0 ? { label: copy.unfulfilledException, value: integer(unmatchedPayments, lang), meta: `${copy.latestItem}: ${dateOnly(oldestPayment, lang)}`, href: "/admin/liabilities", tone: "danger" } : null,
    overdueStudents.length > 0 ? { label: copy.overdueStudent, value: integer(overdueStudents.length, lang), meta: `${copy.latestItem}: ${dateOnly(oldestStudent, lang)}`, href: "/admin/review", tone: "overdue" } : null,
    deepSeekAlert ? { label: copy.accountDepleted, value: cny(n(deepSeek?.balanceCny), lang), meta: copy.deepseekBalance, href: "/admin/coverage", tone: "danger" } : null,
    reconciliationAlert ? { label: copy.variance, value: cny(Math.abs(reconciliationGap || 0), lang), meta: copy.openrouterRecon, href: "/admin/coverage", tone: "danger" } : null,
    missingCoverageRows.length > 0 ? { label: copy.missingCoverage, value: integer(missingCoverageRows.length, lang), meta: missingCoverageRows.map((row) => row.id).join(lang === "zh" ? "、" : ", "), href: "/admin/coverage", tone: "pending" } : null,
  ].filter(Boolean) as Array<{ label: string; value: string; meta: string; href: string; tone: string }>;

  const revenueTable = revenue.length ? <div className="ac-table-wrap"><table className="ac-table">
    <thead><tr><th>{copy.product}</th><th>{copy.channel}</th><th>{copy.orders}</th><th>{copy.buyers}</th><th>{copy.net}</th></tr></thead>
    <tbody>{revenue.map((row) => <tr key={`${row.sku}-${row.channel}-${row.currency}`}>
      <td><strong>{label(SKU_NAME, row.sku, lang)}</strong><small>{row.sku}</small></td>
      <td>{row.channel}</td><td>{integer(row.orders, lang)}</td><td>{integer(row.buyers, lang)}</td><td><strong>{currency(row.net_minor, row.currency, lang)}</strong></td>
    </tr>)}</tbody>
  </table></div> : <p className="ac-empty">{copy.noData}</p>;

  const providerPanelTitle = useDeepSeekPanel ? copy.deepseekBalance : copy.openrouterRecon;
  const providerPanelNote = useDeepSeekPanel ? copy.deepseekNote : copy.reconNote;
  const deepSeekBalanceDisplay = deepSeek?.balanceCny != null
    ? cny(n(deepSeek.balanceCny), lang)
    : deepSeek?.balanceUsd != null
      ? `$${n(deepSeek.balanceUsd).toFixed(2)}`
      : "—";
  const reconciliation = useDeepSeekPanel
    ? (deepSeek?.available ? <dl>
      <div><dt>{copy.status}</dt><dd className={deepSeekAlert ? "is-alert" : "is-ok"}>{deepSeekAlert ? copy.accountDepleted : copy.accountAvailable}</dd></div>
      <div><dt>{copy.upstreamBalance}</dt><dd>{deepSeekBalanceDisplay}</dd></div>
      <div><dt>{copy.localMonthly}</dt><dd>{cny(localDeepSeekMonth, lang)}</dd></div>
    </dl> : <p className="ac-empty">{copy.unavailable}</p>)
    : (openRouter?.available && upstreamOpenRouterMonth != null ? <dl>
      <div><dt>{copy.status}</dt><dd className={reconciliationAlert ? "is-alert" : "is-ok"}>{reconciliationAlert ? copy.variance : copy.reconciled}</dd></div>
      <div><dt>{copy.keyMonthly}</dt><dd>{cny(upstreamOpenRouterMonth, lang)}</dd></div>
      <div><dt>{copy.localMonthly}</dt><dd>{cny(localOpenRouterMonth, lang)}</dd></div>
      <div><dt>{copy.reconciliationGap}</dt><dd className={reconciliationAlert ? "is-alert" : ""}>{cny(reconciliationGap || 0, lang)}</dd></div>
    </dl> : <p className="ac-empty">{copy.unavailable}</p>);

  const studentReviewPanel = <section className="ac-block ac-student-review">
    <header className="ac-section-head">
      <div><h2>{copy.studentReviewTitle}</h2><p>{copy.studentReviewSub}</p></div>
      <span className="ac-queue-count"><GraduationCap size={16} />{pendingStudents}</span>
    </header>
    {!pendingStudentRows.length ? <p className="ac-empty">{copy.studentNoPending}</p> : (
      <div className="ac-student-workbench">
        <aside className="ac-student-list" aria-label={copy.studentReviewTitle}>
          {pendingStudentRows.map((row) => (
            <button key={row.user_id} type="button" className={row.user_id === selectedStudent ? "is-on" : ""} onClick={() => setSelectedStudent(row.user_id)}>
              <strong>{row.institution || copy.studentApplication}</strong>
              <span>{row.account_email || row.user_id}</span>
              <small>{dateTime(row.submitted_at, lang)} — {row.evidence_count || 0} {copy.studentEvidence}</small>
              {row.verification_step === "review-overdue" && <small className="is-overdue">{copy.studentAutomationOverdue}</small>}
            </button>
          ))}
        </aside>
        <article className="ac-student-detail">
          {studentLoading ? <div className="ac-student-loading" aria-busy="true"><span /><span /><span /></div> : studentContext ? (
            <>
              <dl className="ac-student-facts">
                <div><dt>{copy.studentApplicant}</dt><dd><strong>{studentContext.student.account_email || "—"}</strong><small>{studentContext.student.user_id}</small></dd></div>
                <div><dt>{copy.studentApplicantType}</dt><dd>{studentContext.student.applicant_type === "current" ? copy.studentCurrent : copy.studentRecent}</dd></div>
                <div><dt>{copy.institution}</dt><dd><strong>{studentContext.student.institution || "—"}</strong><small>{studentContext.student.institution_locality || studentContext.student.institution_country || "—"}</small></dd></div>
                <div><dt>{copy.studentInstitutionSource}</dt><dd>{studentContext.student.institution_source === "moe-cn-2026" ? "MOE 2026" : studentContext.student.institution_source === "ror-v2" ? "ROR v2" : studentContext.student.institution_source || "—"}</dd></div>
                <div><dt>{copy.studentStudyPeriod}</dt><dd>{studentContext.student.applicant_type === "current" ? `${studentContext.student.enrollment_start_month || "—"} — ${studentContext.student.expected_graduation_month || "—"}` : studentContext.student.graduation_month || "—"}</dd></div>
                <div><dt>{copy.studentMethod}</dt><dd>{studentContext.student.verification_method === "chsi" ? copy.studentChsi : studentContext.student.verification_method === "provider" ? copy.studentSchoolEmail : copy.studentDocument}</dd></div>
                <div><dt>{copy.studentAutomation}</dt><dd>{studentContext.student.verification_step === "review-overdue" ? copy.studentAutomationOverdue : copy.studentAutomationManual}</dd></div>
                <div><dt>{copy.studentReviewDue}</dt><dd>{dateTime(studentContext.automation?.review_deadline || null, lang)}</dd></div>
                <div><dt>{copy.studentEmailProof}</dt><dd>{studentContext.student.school_email_verified_at ? <span className="ac-proof is-verified"><MailCheck size={14} />{studentContext.student.school_email_masked}</span> : "—"}</dd></div>
              </dl>
              <section className="ac-evidence">
                <h3>{copy.studentEvidence}</h3>
                <div className="ac-evidence-list">
                  {studentContext.evidence.filter((row) => !row.deleted).map((row) => {
                    const officialUrl = trustedChsiUrl(row.official_url);
                    return <article key={row.id}>
                      <FileText size={17} />
                      <div><strong>{row.kind === "chsi_code" ? copy.studentChsi : copy.studentDocument}</strong><span>{row.kind === "document" ? `${row.content_type || "file"} (${fileSize(row.size_bytes, lang)})` : copy.studentOpenOfficial}</span><small>{copy.studentDeleteAt}: {dateOnly(row.delete_after, lang)}</small></div>
                      {row.kind === "chsi_code" && officialUrl ? <a href={officialUrl} target="_blank" rel="noopener noreferrer">{copy.studentOpenOfficial}<ExternalLink size={14} /></a> : row.kind === "document" ? <button type="button" onClick={() => void openStudentEvidence(row.id)}>{copy.studentOpenFile}<ExternalLink size={14} /></button> : null}
                    </article>;
                  })}
                </div>
              </section>
              <label className="ac-review-note"><span>{copy.studentReviewNote}</span><textarea value={studentNote} onChange={(event) => setStudentNote(event.target.value.slice(0, 500))} maxLength={500} placeholder={copy.studentReviewNoteHint} /></label>
              {studentError && <p className="ac-inline-error" role="alert">{studentError}</p>}
              <div className="ac-review-actions">
                <button className="is-reject" type="button" onClick={() => void decideStudent("rejected")} disabled={!!studentBusy}><XCircle size={16} />{studentBusy === "rejected" ? copy.studentRejecting : copy.studentReject}</button>
                <button className="is-approve" type="button" onClick={() => void decideStudent("verified")} disabled={!!studentBusy || !studentContext.evidence.some((row) => !row.deleted)}><UserCheck size={16} />{studentBusy === "verified" ? copy.studentApproving : copy.studentApprove}</button>
                {studentContext.student.verification_method === "chsi" && <button className="is-auto" type="button" onClick={() => void verifyStudentInBrowser()} disabled={!!studentBusy || !studentContext.evidence.some((row) => row.kind === "chsi_code" && !row.deleted)}><ShieldCheck size={16} />{studentBusy === "browser" ? copy.studentAutoApproving : copy.studentAutoApprove}</button>}
              </div>
            </>
          ) : studentError ? <p className="ac-inline-error" role="alert">{studentError}</p> : null}
        </article>
      </div>
    )}
  </section>;

  return (
    <div className="admin-commerce">
      <div className="ac-shell">
        <aside className="ac-rail">
          <Link to="/" className="ac-brand" aria-label="Greenroom"><GreenroomMark size={22} /><Wordmark /></Link>
          <div className="ac-identity"><h1>{copy.title}</h1><p>{copy.subtitle}</p></div>
          <nav aria-label={copy.title}>
            {ADMIN_SECTIONS.map(({ id, icon: Icon }) => <Link key={id} to={canonicalSectionHref(id)} className={activeSection === id ? "is-on" : ""} aria-current={activeSection === id ? "page" : undefined}>
              <Icon size={17} /><span>{sectionLabel(id, copy)}</span>
              {id === "operations" && pendingRefunds + unmatchedPayments > 0 && <b>{pendingRefunds + unmatchedPayments}</b>}
              {id === "review" && pendingStudents > 0 && <b>{pendingStudents}</b>}
            </Link>)}
          </nav>
          <div className="ac-rail-foot"><LangToggle /><Link to="/app" className="ac-back"><ArrowLeft size={15} />{copy.back}</Link></div>
        </aside>

        <section className="ac-stage">
          <header className="ac-toolbar">
            <div className="ac-current"><h2>{sectionLabel(activeSection, copy)}</h2><p>{sectionIntro(activeSection, copy)}</p></div>
            <label className="ac-section-select"><span>{copy.section}</span><select value={activeSection} onChange={(event) => navigate(canonicalSectionHref(event.target.value as AdminSection))}>{ADMIN_SECTIONS.map(({ id }) => <option key={id} value={id}>{sectionLabel(id, copy)}</option>)}</select></label>
            <div className="ac-controls">
              <span>{copy.days}</span>
              <div className="ac-range" role="radiogroup" aria-label={copy.days}>{([7, 30, 90] as const).map((value) => <button key={value} type="button" role="radio" aria-checked={days === value} className={days === value ? "is-on" : ""} onClick={() => setDays(value)}>{value === 7 ? copy.day7 : value === 30 ? copy.day30 : copy.day90}</button>)}</div>
              <button className="ac-refresh" type="button" aria-label={loading ? copy.refreshing : copy.refresh} disabled={loading} onClick={() => setRequestVersion((value) => value + 1)}><RefreshCw size={15} className={loading ? "is-spinning" : ""} /><span>{loading ? copy.refreshing : copy.refresh}</span></button>
              <small>{copy.lastUpdated}: {dateTime(updatedAt, lang)}</small>
            </div>
          </header>

          <main className="ac-main">
            {failure && !snapshot ? <section className="ac-block ac-gate" role="alert"><AlertTriangle size={24} /><div><h2>{errorCopy.title}</h2><p>{errorCopy.body}</p></div>{failure === "login" ? <Link to="/login?next=%2Fadmin">{copy.signIn}</Link> : <button type="button" onClick={() => setRequestVersion((value) => value + 1)}>{copy.retry}</button>}</section> : loading && !snapshot ? <div className="ac-loading" aria-busy="true"><span /><span /><span /></div> : commerce ? <>
              {snapshot?.usageWarning && <p className="ac-warning"><AlertTriangle size={15} />{copy.partialWarning}</p>}

              {activeSection === "overview" && <>
                <section className="ac-block ac-attention"><header className="ac-section-head"><div><h2>{copy.needsAttention}</h2><p>{copy.operationsIntro}</p></div><span className={`ac-status-text ${attentionItems.length ? "is-attention" : "is-ok"}`}><CheckCircle2 size={15} />{attentionItems.length ? `${attentionItems.length} ${copy.open}` : copy.ok}</span></header>
                  {attentionItems.length ? <div className="ac-attention-list">{attentionItems.map((item) => <Link key={item.label} to={item.href} className={`is-${item.tone}`}><span className="ac-attention-dot" /><span><strong>{item.label}</strong><small>{item.meta}</small></span><b>{item.value}</b><em>{copy.viewSection}</em></Link>)}</div> : <p className="ac-empty is-positive">{copy.noExceptions}</p>}
                </section>
                <section className="ac-flat"><header className="ac-section-head"><div><h2>{copy.periodSummary}</h2></div></header><div className="ac-summary">
                  <article><span>{copy.revenue}</span><strong>{cny(n(commerce.summary.revenueCny), lang)}</strong></article>
                  <article><span>{copy.providerCost}</span><strong>{cny(n(commerce.summary.realizedProviderCostCny), lang)}</strong></article>
                  <article><span>{copy.paymentFees}</span><strong>{cny(n(commerce.summary.paymentFeeCny), lang)}</strong></article>
                  <article><span>{copy.margin}</span><strong>{percent(commerce.summary.realizedContributionMargin, lang)}</strong></article>
                  <article><span>{copy.outstanding}</span><strong>{integer(commerce.summary.outstandingCredits, lang)}</strong></article>
                </div></section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.dailyTrend}</h2><p>{copy.dailyTrendSub}</p></div></header>{daily.length ? <div className="ac-bars">{daily.map(([day, value]) => <div key={day} role="img" aria-label={`${day}: ${cny(value, lang)}`}><span style={{ height: `${Math.max(4, maxDaily ? value / maxDaily * 100 : 0)}%` }} /><small><time dateTime={day}>{day.slice(5)}</time><b>{cny(value, lang)}</b></small></div>)}</div> : <p className="ac-empty">{copy.noData}</p>}</section>
              </>}

              {activeSection === "finance" && <>
                <section className="ac-summary is-four"><article><span>{copy.revenue}</span><strong>{cny(n(commerce.summary.revenueCny), lang)}</strong><small>{copy.revenueNote}</small></article><article><span>{copy.paymentFees}</span><strong>{cny(n(commerce.summary.paymentFeeCny), lang)}</strong><small>{feeNote}</small></article><article><span>{copy.margin}</span><strong>{percent(commerce.summary.realizedContributionMargin, lang)}</strong><small>{copy.marginNote}</small></article><article><span>{copy.underwritten}</span><strong>{percent(commerce.summary.fullyUnderwrittenContributionMargin, lang)}</strong><small>{copy.underwrittenNote}</small></article></section>
                <section className="ac-reserve"><div><span>{copy.outstanding}</span><strong>{integer(commerce.summary.outstandingCredits, lang)}</strong></div><div><span>{copy.estimatedLiability}</span><strong>{cny(commerce.summary.outstandingUnderwrittenCostCny, lang)}</strong></div><div><span>{copy.paymentTaxes}</span><strong>{cny(n(commerce.summary.paymentTaxCny), lang)}</strong></div><div className="ac-assumptions"><span>{copy.fx}: 1 USD = ¥{fx.toFixed(2)}</span><span>{copy.costPerCredit}: {cnyPrecise(commerce.assumptions.underwrittenCostPerCreditCny, lang)}</span></div></section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.revenueBreakdown}</h2><p>{copy.revenueBreakdownSub}</p></div></header>{revenueTable}</section>
              </>}

              {activeSection === "costs" && <>
                <section className="ac-summary is-three"><article><span>{copy.providerMonthSpend}</span><strong>{cny(snapshot?.usage?.cost.monthCny || 0, lang)}</strong></article><article><span>{copy.providerMonthCalls}</span><strong>{integer(snapshot?.usage?.cost.monthCalls || 0, lang)}</strong></article><article><span>{copy.providerCost}</span><strong>{cny(n(commerce.summary.realizedProviderCostCny), lang)}</strong><small>{copy.providerCostNote}</small></article></section>
                <section className="ac-block ac-reconciliation"><header className="ac-section-head"><div><h2>{providerPanelTitle}</h2><p>{providerPanelNote}</p></div><Link className="ac-text-link" to="/admin/coverage">{copy.navCoverage}</Link></header>{reconciliation}</section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.providerBreakdown}</h2><p>{copy.providerBreakdownSub}</p></div></header>{provider.length ? <div className="ac-table-wrap"><table className="ac-table"><thead><tr><th>{copy.provider}</th><th>{copy.endpoints}</th><th>{copy.calls}</th><th>{copy.basis}</th><th>{copy.cost}</th></tr></thead><tbody>{provider.map((row) => <tr key={row.key}><td><strong>{label(SERVICE_NAME, row.service, lang)}</strong><small>{row.provider}{row.model && row.model !== "unknown" ? ` (${row.model})` : ""}</small></td><td>{[...row.endpoints].sort().join(", ")}</td><td>{integer(row.calls, lang)}</td><td><span className={`ac-basis is-${row.basis}`}>{row.basis === "reported" ? copy.reported : copy.estimated}</span></td><td><strong>{cny(row.cny, lang)}</strong></td></tr>)}</tbody></table></div> : <p className="ac-empty">{copy.noData}</p>}</section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.actionCost}</h2><p>{copy.actionCostSub}</p></div></header>{actions.length ? <div className="ac-table-wrap"><table className="ac-table"><thead><tr><th>{copy.action}</th><th>{copy.calls}</th><th>{copy.credits}</th><th>{copy.cost}</th></tr></thead><tbody>{actions.map((row) => <tr key={row.key}><td><strong>{label(ACTION_NAME, row.action, lang)}</strong><small>{label(SERVICE_NAME, row.service, lang)}</small></td><td>{integer(row.calls, lang)}</td><td>{integer(row.credits, lang)}</td><td><strong>{cny(row.cny, lang)}</strong></td></tr>)}</tbody></table></div> : <p className="ac-empty">{copy.noData}</p>}</section>
              </>}

              {activeSection === "operations" && <section className="ac-block ac-ops-list"><header className="ac-section-head"><div><h2>{copy.queues}</h2><p>{copy.operationsIntro}</p></div></header><Link to="/admin/liabilities"><Clock3 size={17} /><span><strong>{copy.refundQueue}</strong><small>{pendingRefunds ? copy.viewSection : copy.noData}</small></span><b>{pendingRefunds}</b></Link><Link to="/admin/review"><GraduationCap size={17} /><span><strong>{copy.studentQueue}</strong><small>{overdueStudents.length ? copy.overdue : copy.viewSection}</small></span><b>{pendingStudents}</b></Link><Link to="/admin/liabilities"><AlertTriangle size={17} /><span><strong>{copy.unmatchedPayments}</strong><small>{unmatchedPayments ? copy.viewSection : copy.noData}</small></span><b>{unmatchedPayments}</b></Link></section>}

              {activeSection === "review" && studentReviewPanel}

              {activeSection === "liabilities" && <>
                <section className="ac-summary is-two"><article><span>{copy.outstanding}</span><strong>{integer(commerce.summary.outstandingCredits, lang)}</strong></article><article><span>{copy.estimatedLiability}</span><strong>{cny(commerce.summary.outstandingUnderwrittenCostCny, lang)}</strong></article></section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.liabilities}</h2><p>{copy.liabilitiesSub}</p></div></header>{commerce.liabilities.length ? <div className="ac-table-wrap"><table className="ac-table"><thead><tr><th>{copy.source}</th><th>{copy.credits}</th><th>{copy.nextExpiry}</th></tr></thead><tbody>{commerce.liabilities.map((row) => <tr key={row.source}><td><strong>{label(SOURCE_NAME, row.source, lang)}</strong><small>{row.source}</small></td><td>{integer(row.credits, lang)}</td><td>{dateOnly(row.next_expiry, lang)}</td></tr>)}</tbody></table></div> : <p className="ac-empty">{copy.noData}</p>}</section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.refundQueue}</h2></div><span className="ac-queue-count">{pendingRefunds}</span></header>{openRefundRows.length ? <div className="ac-table-wrap"><table className="ac-table"><thead><tr><th>{copy.product}</th><th>{copy.channel}</th><th>{copy.requestedAt}</th><th>{copy.status}</th><th>{copy.amount}</th></tr></thead><tbody>{openRefundRows.map((row) => <tr key={row.id}><td><strong>{label(SKU_NAME, row.sku, lang)}</strong><small>{row.id}</small></td><td>{row.channel}</td><td>{dateTime(row.requested_at, lang)}</td><td><span className="ac-basis is-estimated">{copy.open}</span></td><td><strong>{currency(row.gross_minor || 0, row.currency, lang)}</strong></td></tr>)}</tbody></table></div> : <p className="ac-empty">{copy.noData}</p>}</section>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.unmatchedPayments}</h2></div><span className="ac-queue-count">{unmatchedPayments}</span></header>{unfulfilledPaymentRows.length ? <div className="ac-table-wrap"><table className="ac-table"><thead><tr><th>{copy.product}</th><th>{copy.channel}</th><th>{copy.paidAt}</th><th>{copy.status}</th><th>{copy.amount}</th></tr></thead><tbody>{unfulfilledPaymentRows.map((row) => <tr key={row.id}><td><strong>{label(SKU_NAME, row.sku, lang)}</strong><small>{row.id}</small></td><td>{row.channel}</td><td>{dateTime(row.at, lang)}</td><td><span className="ac-basis is-estimated">{copy.open}</span></td><td><strong>{currency(row.gross_minor || 0, row.currency, lang)}</strong></td></tr>)}</tbody></table></div> : <p className="ac-empty">{copy.noData}</p>}</section>
              </>}

              {activeSection === "economics" && <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.unitEconomics}</h2><p>{copy.unitEconomicsSub}</p></div></header><div className="ac-table-wrap"><table className="ac-table"><thead><tr><th>{copy.product}</th><th>{copy.credits}</th><th>{copy.cnyPrice}</th><th>{copy.usdPrice}</th><th>{copy.aiCost}</th><th>{copy.aiMargin}</th></tr></thead><tbody>{Object.entries(commerce.economics).filter(([, row]) => row.visibility !== "legacy").map(([sku, row]) => <tr key={sku}><td><strong>{label(SKU_NAME, sku, lang)}</strong><small>{sku}</small></td><td>{integer(row.credits, lang)}</td><td>{row.cny.revenue === null ? "—" : cny(row.cny.revenue, lang)}</td><td>{new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(row.usd.revenue)}</td><td>{cny(row.cny.aiCost, lang)}</td><td><strong>{percent(row.cny.aiGrossMargin, lang)}</strong></td></tr>)}</tbody></table></div></section>}

              {activeSection === "coverage" && <>
                <section className="ac-block"><header className="ac-section-head"><div><h2>{copy.sourceCoverage}</h2><p>{copy.sourceCoverageSub}</p></div></header><div className="ac-coverage">{coverageRows.map((row) => <article key={row.id} className={row.status === "tracked" ? "is-tracked" : "is-pending"}><span className="ac-status-dot" /><div><strong>{row.id === "payment-fees" ? copy.paymentFees : row.id === "cloudflare" ? "Cloudflare" : SERVICE_NAME[row.id] ? label(SERVICE_NAME, row.id, lang) : row.id}</strong><small>{coverageBasis(row.basis, copy)}</small></div><b>{row.status === "tracked" ? copy.tracked : copy.pending}</b></article>)}</div>{snapshot?.usage?.cost && <p className="ac-source-note">{copy.detailStart}: {snapshot.usage.cost.trackingStart || "—"}{snapshot.usage.cost.legacyMonthCny > 0 && <> / {copy.legacyCost}: {cny(snapshot.usage.cost.legacyMonthCny, lang)}</>}</p>}</section>
                <section className="ac-block ac-reconciliation"><header className="ac-section-head"><div><h2>{providerPanelTitle}</h2><p>{providerPanelNote}</p></div></header>{reconciliation}</section>
              </>}

              <footer className="ac-footnote"><span>{copy.lastUpdated}: {dateTime(updatedAt, lang)}</span><span>{copy.fx}: 1 USD = ¥{fx.toFixed(2)}</span></footer>
            </> : null}
          </main>
        </section>
      </div>
    </div>
  );
}
