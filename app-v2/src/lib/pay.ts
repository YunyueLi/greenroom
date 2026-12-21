import { useEffect, useState } from "react";
import { apiUrl } from "./api";
import { freshToken, getSession } from "./auth";
import { refreshCredits } from "./credits";
import { COMMERCE_CATALOG, type CommerceSku } from "../data/commerce-catalog.generated";
import { isCommerceSku } from "./commerce-presentation";
import { trustedPaymentUrl } from "./payment-url-policy";

export { trustedPaymentUrl } from "./payment-url-policy";

export type Sku = CommerceSku;

export type Channel = "creem";

export interface SkuSpec {
  family: string;
  kind: "subscription" | "pass" | "topup" | "refill" | "upgrade" | "license";
  visibility: "primary" | "student" | "topup" | "contextual" | "byok";
  credits: number;
  grantCredits: number;
  creditTtlDays: number;
  entitlementDays: number;
  recurring: boolean;
  studentOnly: boolean;
  requiresEntitlement: boolean;
  cny: number | null;
  usd: number;
  listCny: number | null;
  listUsd: number;
  discountKind: "continuous" | "student" | "seasonal" | "member" | "contextual" | "upgrade" | "onetime";
  maxPerMonth: number | null;
  upgradeWindowDays: number | null;
}

export interface PayConfig {
  version: "commercialization-v1";
  sku: Record<Sku, SkuSpec>;
  /** Cloudflare 认出来的来访国家。只用于选择区域定价与结算渠道，不做访问拦截。 */
  country: string;
  channels: {
    creem: { live: boolean; currency: "USD"; availableSkus: Sku[] };
  };
  campaign: { name: string; endsAt: string } | null;
}

export interface PayOrder {
  id: number;
  channel: string;
  ext_id: string;
  sku: string;
  units: number;
  amount: number | null;
  currency: string | null;
  status: "paid" | "claimed" | "partial_refund" | "refunded";
  at: string;
  claimed_at: string | null;
  period_start: string | null;
  period_end: string | null;
  subscription_id: string | null;
  refund: {
    status: "needs_review" | "submitting" | "submitted" | "approved" | "rejected" | "canceled" | null;
    requested_at: string | null;
    issued_credits: number;
    consumed_credits: number;
    eligible: boolean;
  };
}

/**
 * 价目展示始终有准确数据：接口可用时读服务端，接口尚未回来时读由同一份 Worker
 * 目录生成的只读快照。这个兜底不代表商品可买；是否可买仍只看渠道 availableSkus。
 */
export function catalogSpec(cfg: PayConfig | null, sku: Sku): SkuSpec {
  return cfg?.sku[sku] || COMMERCE_CATALOG[sku];
}

function base() {
  return apiUrl();
}

/* 这一条不带身份，也不随人变，一次会话取一次就够。放模块作用域而不是组件状态：
   订阅页和开通页都要它，各取一次等于同一件事问两遍。 */
let cache: PayConfig | null = null;
let pending: Promise<PayConfig | null> | null = null;

export async function payConfig(): Promise<PayConfig | null> {
  if (cache) return cache;
  if (!pending) {
    pending = fetch(base() + "/api/pay/config")
      .then((r) => (r.ok ? (r.json() as Promise<PayConfig>) : null))
      .then((j) => {
        cache = j;
        return j;
      })
      .catch(() => null)
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export function usePayConfig(): PayConfig | null {
  const [cfg, setCfg] = useState<PayConfig | null>(cache);
  useEffect(() => {
    let alive = true;
    payConfig().then((c) => {
      if (alive) setCfg(c);
    });
    return () => {
      alive = false;
    };
  }, []);
  return cfg;
}

export type MarketCurrency = "CNY" | "USD";

/**
 * 区域定价只认 Cloudflare 的来访国家：大陆为人民币，其余地区为美元。语言和币种
 * 是两件事，海外中文用户不应因为选择中文而看到无法结算的人民币价格。只有本地开发
 * 或边缘国家码确实缺失时，才按界面语言做无副作用的展示回退。
 */
export function marketCurrency(cfg: PayConfig | null, lang: string): MarketCurrency {
  const country = String(cfg?.country || "").trim().toUpperCase();
  if (country) return country === "CN" ? "CNY" : "USD";
  return lang === "zh" ? "CNY" : "USD";
}

/** 区域币种对应唯一结算渠道；该渠道未开放时返回 null，不静默切换到另一币种。 */
export function defaultChannel(cfg: PayConfig | null, lang: string): Channel | null {
  if (!cfg || marketCurrency(cfg, lang) !== cfg.channels.creem.currency) return null;
  return cfg.channels.creem.live ? "creem" : null;
}

/**
 * 一档标多少钱。落地页和订阅页共用这一处，不许各写各的。
 *
 * 标价跟着**访问市场**走，不跟界面语言走。海外那份是独立美元定价，不是人民币价
 * 按汇率换算出来的结果。商品配置尚未返回时仍读取同一份生成快照；只有遇到目录外的
 * 未知方案才使用词条兜底。两份商品数据由 scripts/check-pay.mjs 校验，不会自行漂移。
 */
export function planPrice(
  cfg: PayConfig | null,
  currency: MarketCurrency,
  planId: string,
  t: (k: string) => string,
  fallbackKey: string,
): string {
  const cny = currency === "CNY";
  const cur = cny ? "\u00a5" : "$";
  if (planId === "free") return `${cur}0`;
  const spec = planId in COMMERCE_CATALOG ? catalogSpec(cfg, planId as Sku) : null;
  if (!spec) return t(fallbackKey);
  return cny && spec.cny !== null ? `¥${spec.cny}` : `$${spec.usd}`;
}

/** 这个渠道的这一档，买家点下去去哪儿。null = 这一档在这个渠道上买不了。 */
export function buyUrl(cfg: PayConfig | null, channel: Channel, sku: Sku): string | null {
  if (!cfg || channel !== "creem") return null;
  return cfg.channels.creem.live && cfg.channels.creem.availableSkus?.includes(sku) ? "checkout" : null;
}

export type CheckoutOut =
  | { ok: true; url: string; intentId: string; sku: Sku; channel: Channel }
  | { ok: false; error: string; status?: number };

export interface CheckoutSession {
  intentId: string;
  sku: Sku;
  channel: Channel;
  returnPath: "/activate" | "/app/settings/plan" | "/app/settings/model";
  createdAt: string;
}

const CHECKOUT_SESSION_KEY = "greenroom:commerce:checkout:";

function validCheckoutSession(value: unknown): value is CheckoutSession {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<CheckoutSession>;
  return /^ci_[a-f0-9]{32}$/i.test(String(row.intentId || "")) &&
    isCommerceSku(row.sku) &&
    row.channel === "creem" &&
    (row.returnPath === "/activate" || row.returnPath === "/app/settings/plan" || row.returnPath === "/app/settings/model") &&
    Number.isFinite(Date.parse(String(row.createdAt || ""))) &&
    Date.parse(String(row.createdAt)) + 2 * 86400000 > Date.now();
}

function writeCheckoutSession(session: CheckoutSession) {
  if (typeof sessionStorage === "undefined") return;
  const serialized = JSON.stringify(session);
  try {
    sessionStorage.setItem(CHECKOUT_SESSION_KEY + session.intentId, serialized);
    sessionStorage.setItem(CHECKOUT_SESSION_KEY + "last", serialized);
  } catch {
    /* Storage may be unavailable in strict privacy modes. Checkout still works;
       the server-bound intent remains the authority and the return page falls
       back to a neutral processing state. */
  }
}

export function checkoutSession(reference = ""): CheckoutSession | null {
  if (typeof sessionStorage === "undefined") return null;
  const keys = reference
    ? [CHECKOUT_SESSION_KEY + reference, CHECKOUT_SESSION_KEY + "last"]
    : [CHECKOUT_SESSION_KEY + "last"];
  for (const key of keys) {
    try {
      const raw = sessionStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      if (validCheckoutSession(parsed) && (!reference || parsed.intentId === reference || key.endsWith(reference))) {
        return parsed;
      }
    } catch {
      continue;
    }
  }
  return null;
}

/** 开一次海外结算会话。账号跟着单子走，所以付完不必回来兑。 */
export async function startCheckout(
  sku: Sku,
  channel: Channel = "creem",
  context: { shortfall_token?: string; return_path?: "/app/settings/plan" | "/app/settings/model" } = {},
): Promise<CheckoutOut> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/pay/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ sku, channel, ...context }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      url?: string;
      error?: string;
      intent_id?: string;
      sku?: string;
      channel?: string;
    };
    if (!r.ok || !j.url) return { ok: false, error: j.error || "channel-down", status: r.status };
    const url = trustedPaymentUrl(j.url, channel, "checkout");
    if (!url || !/^ci_[a-f0-9]{32}$/i.test(String(j.intent_id || "")) || j.sku !== sku || j.channel !== channel) {
      return { ok: false, error: url ? "invalid-checkout-response" : "unsafe-checkout-url", status: 502 };
    }
    const intentId = String(j.intent_id);
    writeCheckoutSession({
      intentId,
      sku,
      channel,
      returnPath: context.return_path || "/activate",
      createdAt: new Date().toISOString(),
    });
    return { ok: true, url, intentId, sku, channel };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export interface PaymentStatus {
  intentId: string;
  sku: Sku;
  channel: "creem";
  state: "processing" | "ready" | "refunded";
  credits: number;
  claimedAt: string | null;
  periodEnd: string | null;
}

export async function paymentStatus(intentId: string, transactionId = ""): Promise<PaymentStatus | null> {
  if (!/^ci_[a-f0-9]{32}$/i.test(intentId)) return null;
  if (transactionId && !/^txn_[a-z0-9]+$/i.test(transactionId)) return null;
  const token = await freshToken();
  if (!token) return null;
  try {
    const query = new URLSearchParams({ intent: intentId });
    if (transactionId) query.set("transaction", transactionId);
    const r = await fetch(`${base()}/api/pay/status?${query.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const j = await r.json() as Partial<PaymentStatus> & { intent_id?: string };
    if (j.intent_id !== intentId || !isCommerceSku(j.sku) || j.channel !== "creem") {
      return null;
    }
    if (!new Set(["processing", "ready", "refunded"]).has(String(j.state))) return null;
    return {
      intentId,
      sku: j.sku,
      channel: j.channel as "creem",
      state: j.state as PaymentStatus["state"],
      credits: Math.max(0, Number(j.credits) || 0),
      claimedAt: typeof j.claimedAt === "string" ? j.claimedAt : null,
      periodEnd: typeof j.periodEnd === "string" ? j.periodEnd : null,
    };
  } catch {
    return null;
  }
}

/**
 * 打开客户门户（退订、看订单、换卡）。
 *
 * 订阅能买就必须能退。Creem 的门户没有公开登录页，链接要商家拿 API 换，一次一个人，
 * 所以这一步必须过服务端。customer id 由服务端从那笔订单的回调原文里取，客户端连它
 * 是什么都不需要知道。
 */
export async function openPortal(): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/pay/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: "{}",
    });
    const j = await r.json().catch(() => null) as { url?: unknown; channel?: unknown; error?: string } | null;
    const channel = j?.channel === "creem" ? j.channel : null;
    if (r.ok && j?.url && channel) {
      const url = trustedPaymentUrl(j.url, channel, "portal");
      return url ? { ok: true, url } : { ok: false, error: "unsafe-portal-url" };
    }
    return { ok: false, error: (j && j.error) || "channel" };
  } catch (e) {
    return { ok: false, error: "offline" };
  }
}

export async function myOrders(): Promise<PayOrder[]> {
  if (!getSession()) return [];
  const token = await freshToken();
  if (!token) return [];
  try {
    const r = await fetch(base() + "/api/pay/orders", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) return [];
    const j = (await r.json()) as { orders?: PayOrder[] };
    return j.orders || [];
  } catch {
    return [];
  }
}

export async function requestRefund(
  paymentId: number,
  reason = "",
): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/pay/refund", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ payment_id: paymentId, reason: reason.trim() }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    return { ok: true, status: String(j?.refund?.status || j?.status || "submitted") };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export interface StudentStatus {
  status: "none" | "pending" | "verified" | "rejected" | "expired";
  verified: boolean;
  applicant_type?: "current" | "recent_graduate" | null;
  institution?: string | null;
  institution_country?: string | null;
  enrollment_start_month?: string | null;
  expected_graduation_month?: string | null;
  graduation_month?: string | null;
  verification_method?: "chsi" | "document" | "provider" | null;
  verification_step?: "email-required" | "evidence-required" | "auto-checking" | "manual-review" | "review-overdue" | "pending-review" | "complete" | "rejected" | "expired" | null;
  school_email_masked?: string | null;
  school_email_verified?: boolean;
  school_email_supported?: boolean;
  evidence_count?: number;
  submitted_at?: string | null;
  expires_at?: string | null;
  automation_status?: "awaiting_evidence" | "awaiting_email" | "pending" | "processing" | "manual" | "complete" | "canceled" | null;
  automation_outcome?: string | null;
  review_deadline?: string | null;
  renewal?: {
    channel: "creem";
    sku: "month_student" | "annual_student";
    status: string;
    period_end: string | null;
    eligibility_expires_at: string | null;
    cancel_at_period_end: boolean;
    cancel_source: "student_eligibility" | "customer_or_provider" | null;
    can_resume: boolean;
    action: "none" | "reverify" | "resume" | "restoring" | "resubscribe";
  } | null;
}

export interface StudentInstitution {
  id: string;
  source: "moe-cn-2026" | "ror-v2";
  name: string;
  country: string;
  country_name: string;
  locality: string;
  level: string;
  school_email_supported: boolean;
  school_email_domains: string[];
  institution_token: string;
}

export interface StudentApplicationInput {
  institution_token: string;
  enrollment_start_month: string;
  graduation_month: string;
  verification_method: "chsi" | "document" | "provider";
  chsi_code?: string;
}

type StudentResult = { ok: true; student: StudentStatus } | { ok: false; error: string };

export async function getStudentStatus(): Promise<StudentStatus | null> {
  const token = await freshToken();
  if (!token) return null;
  try {
    const r = await fetch(base() + "/api/student", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) return null;
    const student = ((await r.json()) as { student?: StudentStatus }).student || null;
    /* `/api/student` 是完整认证状态，`/api/credits` 是官网与 App 一级方案页共同使用的
       权威价格状态。读取认证结果后同步刷新一次 Credits，避免用户在二级认证页已通过，
       返回一级页却仍看到标准价格。 */
    if (student) await refreshCredits();
    return student;
  } catch {
    return null;
  }
}

export async function resumeStudentSubscription(): Promise<StudentResult> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/student/subscription/resume", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: "{}",
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok || !j.student) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    await refreshCredits();
    return { ok: true, student: j.student as StudentStatus };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export async function searchStudentInstitutions(
  query: string,
  country: string,
  signal?: AbortSignal,
): Promise<{ ok: true; institutions: StudentInstitution[]; sourceAvailable: boolean } | { ok: false; error: string }> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const params = new URLSearchParams({ q: query.trim(), country: country.trim().toUpperCase() });
    const r = await fetch(`${base()}/api/student/institutions?${params}`, {
      headers: { Authorization: "Bearer " + token },
      signal,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    return {
      ok: true,
      institutions: Array.isArray(j.institutions) ? j.institutions as StudentInstitution[] : [],
      sourceAvailable: j.source_available !== false,
    };
  } catch (error) {
    if (signal?.aborted) return { ok: false, error: "aborted" };
    return { ok: false, error: "offline" };
  }
}

export async function submitStudentApplication(input: StudentApplicationInput): Promise<StudentResult> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/student", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(input),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok || !j.student) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    await refreshCredits();
    return { ok: true, student: j.student as StudentStatus };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export async function startStudentEmailVerification(
  schoolEmail: string,
  lang: "zh" | "en",
): Promise<{ ok: true; challengeId: string; emailMasked: string; expiresAt: string } | { ok: false; error: string }> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/student/email/start", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ school_email: schoolEmail.trim(), lang }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    return {
      ok: true,
      challengeId: String(j.challenge_id || ""),
      emailMasked: String(j.email_masked || ""),
      expiresAt: String(j.expires_at || ""),
    };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export async function confirmStudentEmailVerification(challengeId: string, code: string): Promise<StudentResult> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/student/email/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ challenge_id: challengeId, code: code.trim() }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok || !j.student) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    await refreshCredits();
    return { ok: true, student: j.student as StudentStatus };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export async function uploadStudentEvidence(file: File): Promise<StudentResult & { evidenceId?: string }> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/student/evidence", {
      method: "POST",
      headers: { "Content-Type": file.type, Authorization: "Bearer " + token },
      body: file,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok || !j.student) return { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
    await refreshCredits();
    return { ok: true, student: j.student as StudentStatus, evidenceId: String(j.evidence_id || "") };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export interface ReferralSummary {
  code: string;
  share_url: string;
  referred: { accepted: number; experienced: number };
  rewards: Array<{ status: string; count: number }>;
  earned_credits: number;
  rules: {
    experience_referrals_per_month: number;
    paid_referrals_per_month: number;
    purchase_delay_days: number;
    rewards: Record<string, { invitee: number; inviter: number }>;
  };
}

export async function getReferralSummary(): Promise<ReferralSummary | null> {
  const token = await freshToken();
  if (!token) return null;
  try {
    const r = await fetch(base() + "/api/referral", { headers: { Authorization: "Bearer " + token } });
    return r.ok ? ((await r.json()) as ReferralSummary) : null;
  } catch {
    return null;
  }
}

export async function acceptReferralCode(code: string): Promise<{ ok: boolean; error?: string }> {
  const token = await freshToken();
  if (!token) return { ok: false, error: "login" };
  try {
    const r = await fetch(base() + "/api/referral/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ code }),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok && j?.ok ? { ok: true } : { ok: false, error: String(j?.error || `HTTP ${r.status}`) };
  } catch {
    return { ok: false, error: "offline" };
  }
}
