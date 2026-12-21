import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLang } from "../i18n";
import { useAccount } from "./auth";
import { useCredits } from "./credits";
import { clearCreditShortfall } from "./credit-shortfall";
import { commerceCopy } from "./commercialization-copy";
import { commercePlanData, PRICING_PLAN_IDS, type PricingPlanId } from "./commercialization-plans";
import {
  buyUrl, catalogSpec, defaultChannel, marketCurrency, myOrders, startCheckout, usePayConfig,
  type PayOrder, type Sku, type StudentStatus,
} from "./pay";

export type Currency = "CNY" | "USD";

export function money(currency: Currency, value: number): string {
  return `${currency === "CNY" ? "¥" : "$"}${value.toLocaleString("en-US")}`;
}

export function salePrice(currency: Currency, spec: ReturnType<typeof catalogSpec>): number {
  return currency === "CNY" && spec.cny !== null ? spec.cny : spec.usd;
}

export function listPrice(currency: Currency, spec: ReturnType<typeof catalogSpec>): number {
  return currency === "CNY" && spec.listCny !== null ? spec.listCny : spec.listUsd;
}

export function planSku(plan: PricingPlanId, student: boolean): Sku {
  if (plan === "byok") return "byok_lifetime";
  return (student ? `${plan}_student` : plan) as Sku;
}

function recentMonthlyOrder(orders: PayOrder[]): PayOrder | null {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return orders.find((order) =>
    (order.sku === "month" || order.sku === "month_student") &&
    order.status === "claimed" &&
    !!order.claimed_at &&
    Date.parse(order.claimed_at) >= cutoff,
  ) || null;
}

export function usePlanPurchase(surface: "home" | "pricing") {
  const { t, lang } = useLang();
  const c = commerceCopy(lang);
  const nav = useNavigate();
  const cfg = usePayConfig();
  const credits = useCredits();
  const account = useAccount();
  const studentRef = useRef<HTMLDivElement | null>(null);
  const plansRef = useRef<HTMLElement | null>(null);
  const accountIdRef = useRef(account?.userId || "");
  accountIdRef.current = account?.userId || "";

  const queryStudent = new URLSearchParams(location.search).get("student") === "1";
  const [studentMode, setStudentMode] = useState(queryStudent);
  const [studentStatus, setStudentStatus] = useState<StudentStatus | null>(null);
  const [selected, setSelected] = useState<PricingPlanId>(() => {
    const requested = (new URLSearchParams(location.search).get("plan") || location.hash.slice(1).replace(/^cm-plan-/, "")) as PricingPlanId;
    return PRICING_PLAN_IDS.includes(requested) ? requested : "byok";
  });
  const [busy, setBusy] = useState<Sku | null>(null);
  const [error, setError] = useState("");
  const [orders, setOrders] = useState<PayOrder[]>([]);

  const currency: Currency = marketCurrency(cfg, lang);
  const channel = defaultChannel(cfg, lang);
  const signedIn = !!account;
  const member = !!credits && (new Set(["month", "annual", "pass"]).has(credits.tier) || credits.byok?.source === "lifetime");
  const selectedSku = planSku(selected, studentMode);
  const isByok = selected === "byok";
  const ownsByok = credits?.byok?.source === "lifetime";
  const selectedCurrency: Currency = currency;
  const selectedChannel = channel;
  const selectedIndex = PRICING_PLAN_IDS.indexOf(selected);
  const returnQuery = new URLSearchParams();
  if (studentMode) returnQuery.set("student", "1");
  if (surface === "home") returnQuery.set("plan", selected);
  const returnSearch = returnQuery.size ? "?" + returnQuery.toString() : "";
  const authReturnPath = surface === "home" ? "/" + returnSearch + "#plans"
    : "/pricing" + returnSearch + (selected === "byok" ? "#byok" : "#cm-plan-" + selected);
  const studentVerified = !!studentStatus?.verified;
  const monthlyOrder = useMemo(() => recentMonthlyOrder(orders), [orders]);
  const upgradeSku: Sku | null = monthlyOrder
    ? monthlyOrder.sku === "month_student" ? "pass_upgrade_student" : "pass_upgrade"
    : null;

  useEffect(() => {
    let active = true;
    setOrders([]);
    setStudentStatus(null);
    setBusy(null);
    setError("");
    if (!account || surface === "home") return () => { active = false; };
    void myOrders().then((value) => {
      if (active) setOrders(value);
    });
    return () => {
      active = false;
    };
  }, [account?.userId, surface]);

  useEffect(() => {
    if (!account || !credits?.student) return;
    const authoritative = credits.student as StudentStatus;
    setStudentStatus(authoritative);
    if (authoritative.verified) setStudentMode(true);
  }, [account, credits?.student]);

  useEffect(() => setError(""), [currency, studentMode, selected]);

  const onStudentStatus = useCallback((value: StudentStatus | null) => {
    setStudentStatus(value);
    if (value?.verified) setStudentMode(true);
  }, []);

  const checkoutError = (code: string): string => {
    if (code === "login") return c.loginRequired;
    if (code === "student-required" || code === "student-verification-required") return c.studentRequired;
    if (code === "student-pass-limit") return c.studentPassLimit;
    if (code === "member-required" || code === "active-membership-required") return c.memberRequired;
    if (code === "active-plan-exists") return c.activePlanExists;
    if (code === "upgrade-window-closed" || code === "upgrade-already-started") return c.upgradeClosed;
    if (code === "shortfall-required" || code === "shortfall-invalid" || code === "shortfall-proof-required") return c.refillUnavailable;
    if (code === "refill-monthly-limit") return c.refillLimit;
    if (code === "byok-already-owned") return lang === "zh" ? "当前账户已拥有 BYOK 永久授权，可直接前往模型服务设置。" : "Your account already has lifetime BYOK access. Open model settings to continue.";
    if (code === "offline") return c.offline;
    if (code === "currency-unavailable") return c.channelUnavailable;
    return c.payError;
  };

  const buy = async (sku: Sku, context: { shortfall_token?: string } = {}) => {
    setError("");
    if (!signedIn) {
      nav("/login?next=" + encodeURIComponent(authReturnPath));
      return;
    }
    const accountId = account.userId;
    const spec = catalogSpec(cfg, sku);
    if (spec.studentOnly && !studentVerified) {
      setStudentMode(true);
      setError(c.studentRequired);
      studentRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (spec.requiresEntitlement && !member) {
      setError(c.memberRequired);
      plansRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const checkoutChannel = channel;
    if (!checkoutChannel || !buyUrl(cfg, checkoutChannel, sku)) {
      setError(c.channelUnavailable);
      return;
    }
    setBusy(sku);
    const result = await startCheckout(sku, checkoutChannel, {
      ...context, ...(sku === "byok_lifetime" ? { return_path: "/app/settings/model" as const } : {}),
    });
    if (accountId !== accountIdRef.current) return;
    setBusy(null);
    if (!result.ok) {
      setError(checkoutError(result.error));
      return;
    }
    if (sku === "refill_300") clearCreditShortfall(account?.userId);
    location.href = result.url;
  };

  const planData = commercePlanData(lang);

  const campaignEnd = cfg?.campaign?.endsAt && Date.parse(cfg.campaign.endsAt) > Date.now()
    ? new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" }).format(new Date(cfg.campaign.endsAt))
    : null;
  const selectedBuyable = !!selectedChannel && !!buyUrl(cfg, selectedChannel, selectedSku);
  const selectedSpec = catalogSpec(cfg, selectedSku);
  const studentStateHint = studentStatus?.status === "verified" ? c.studentOfferVerified
    : studentStatus?.status === "pending" ? c.studentOfferPending
      : studentStatus?.status === "rejected" ? c.studentRejected
        : studentStatus?.status === "expired" ? c.studentOfferExpired
          : c.studentPriceHint;

  return {
    t, lang, c, cfg, credits, account, currency, channel, signedIn, member,
    studentMode, setStudentMode, studentStatus, studentVerified, studentStateHint,
    selected, setSelected, selectedIndex, selectedSku, selectedSpec, selectedCurrency,
    selectedBuyable, isByok, ownsByok, busy, error, buy, onStudentStatus,
    studentRef, plansRef, upgradeSku, planData, campaignEnd, authReturnPath,
  };
}

export type PlanPurchase = ReturnType<typeof usePlanPurchase>;
