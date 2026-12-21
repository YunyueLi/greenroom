import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight, Check, ChevronRight, CreditCard, ExternalLink, GraduationCap, History, Loader2, Network, RefreshCw, Share2 } from "lucide-react";
import { useApp } from "../shell/app-context";
import { useLang } from "../../i18n";
import { useAccount, getSession } from "../../lib/auth";
import { useCredits, LOW, refreshCredits, type Credits } from "../../lib/credits";
import { useCreditShortfall } from "../../lib/credit-shortfall";
import { StudentVerification } from "../commercialization/StudentVerification";
import { ReferralPanel } from "../commercialization/ReferralPanel";
import { commerceCopy, tierName } from "../../lib/commercialization-copy";
import { COMMERCE_PLAN_SELECTOR_ART, PRIMARY_PLAN_IDS, type PrimaryPlanId } from "../../lib/commercialization-plans";
import {
  buyUrl, catalogSpec, defaultChannel, marketCurrency, myOrders,
  openPortal, startCheckout, usePayConfig, type Sku,
} from "../../lib/pay";
import { Button, Segmented } from "../primitives";
import { LEDGER_LABEL, type PlanView } from "./shared";

export function PlanPane({
  view: controlledView,
  onViewChange,
  portalContainer,
}: {
  view?: PlanView;
  onViewChange?: (view: PlanView) => void;
  portalContainer?: HTMLElement | null;
} = {}) {
  const { t, lang } = useLang();
  const { toast } = useApp();
  const account = useAccount();
  const liveCredits = useCredits();
  const localPlanReview =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    /^(?:localhost|127\.0\.0\.1)$/.test(window.location.hostname) &&
    new URLSearchParams(window.location.search).get("embed") === "1";
  const localStudentReview = localPlanReview && new URLSearchParams(window.location.search).get("student") === "verified";
  const localFreeReview = localPlanReview && new URLSearchParams(window.location.search).get("plan") === "free";
  const reviewCredits = useMemo<Credits | null>(() => {
    if (!localPlanReview) return null;
    const now = Date.now();
    const inDays = (days: number) => new Date(now + days * 86_400_000).toISOString();
    if (localFreeReview) {
      return {
        balance: 300,
        tier: "free",
        entitlement: null,
        next_expiry: inDays(14),
        lots: [
          { source: "trial", granted: 300, remaining: 300, expires_at: inDays(14), created_at: inDays(0) },
        ],
        student: { status: "none", verified: false },
        grant_new: 300,
        trial_days: 14,
        ledger: [
          { action: "trial", amount: 300, at: inDays(0), balance_after: 300, ref: "local-review" },
        ],
      };
    }
    return {
      balance: 1_240,
      tier: "month",
      entitlement: {
        tier: "month",
        expires: inDays(25),
        plan: "month",
        provider: "creem",
        subscription_id: "sub_local_review",
        cancel_at_period_end: 0,
      },
      next_expiry: inDays(55),
      lots: [
        { source: "month", granted: 1_800, remaining: 1_240, expires_at: inDays(55), created_at: inDays(-5) },
      ],
      student: localStudentReview
        ? { status: "verified", verified: true, expires_at: inDays(270) }
        : { status: "none", verified: false },
      grant_new: 300,
      trial_days: 14,
      ledger: [
        { action: "month", amount: 1_800, at: inDays(-5), balance_after: 1_800, ref: "local-review" },
        { action: "mock", amount: -60, at: inDays(-2), balance_after: 1_740, ref: "local-review" },
      ],
    };
  }, [localFreeReview, localPlanReview, localStudentReview]);
  const credits = reviewCredits || liveCredits;
  const metered = !!getSession() || localPlanReview;
  const c = commerceCopy(lang);
  const shortfall = useCreditShortfall(account?.userId);
  const payConfig = usePayConfig();
  const currency = marketCurrency(payConfig, lang);
  const channel = defaultChannel(payConfig, lang);
  const studentPricing = !!credits?.student.verified;
  const benefitsPending = !localPlanReview && metered && credits === null;
  const [localView, setLocalView] = useState<PlanView>("overview");
  const [selectedPlanId, setSelectedPlanId] = useState<PrimaryPlanId>("pass");
  const [creditDetailView, setCreditDetailView] = useState<"expiry" | "activity">("expiry");
  const [commerceBusy, setCommerceBusy] = useState<Sku | "portal" | null>(null);
  const [commerceError, setCommerceError] = useState("");
  const [commerceErrorScope, setCommerceErrorScope] = useState<"plan" | "topup" | "refill" | "portal" | null>(null);
  const [recentMonthlySku, setRecentMonthlySku] = useState<"month" | "month_student" | null>(
    localPlanReview ? "month" : null,
  );
  const accountIdRef = useRef(account?.userId || "");
  accountIdRef.current = account?.userId || "";
  const activeView = controlledView ?? localView;
  const setPlanView = (next: PlanView) => {
    if (onViewChange) onViewChange(next);
    else setLocalView(next);
  };
  const planSku = (plan: PrimaryPlanId): Sku => (studentPricing ? `${plan}_student` : plan) as Sku;
  const skuPrice = (sku: Sku) => {
    const spec = catalogSpec(payConfig, sku);
    const value = currency === "CNY" && spec.cny !== null ? spec.cny : spec.usd;
    return `${currency === "CNY" ? "¥" : "$"}${value.toLocaleString("en-US")}`;
  };
  const skuListPrice = (sku: Sku) => {
    const spec = catalogSpec(payConfig, sku);
    const value = currency === "CNY" && spec.listCny !== null ? spec.listCny : spec.listUsd;
    return `${currency === "CNY" ? "¥" : "$"}${value.toLocaleString("en-US")}`;
  };
  const skuSaving = (sku: Sku) => {
    const spec = catalogSpec(payConfig, sku);
    const sale = currency === "CNY" && spec.cny !== null ? spec.cny : spec.usd;
    const list = currency === "CNY" && spec.listCny !== null ? spec.listCny : spec.listUsd;
    return {
      amount: `${currency === "CNY" ? "¥" : "$"}${Math.max(0, list - sale).toLocaleString("en-US")}`,
      percent: list > sale ? Math.round(((list - sale) / list) * 100) : 0,
    };
  };
  const priceOf = (plan: PrimaryPlanId) => {
    return skuPrice(planSku(plan));
  };
  const listPriceOf = (plan: PrimaryPlanId) => skuListPrice(planSku(plan));
  const checkoutError = (code: string) => code === "student-verification-required"
    ? c.studentRequired
    : code === "active-plan-exists"
      ? c.activePlanExists
      : code === "active-membership-required"
        ? c.memberRequired
        : code === "upgrade-window-closed"
          ? c.upgradeClosed
        : code === "offline"
          ? c.offline
          : c.payError;
  const purchase = async (sku: Sku, context: { shortfall_token?: string } = {}) => {
    const kind = catalogSpec(payConfig, sku).kind;
    setCommerceErrorScope(kind === "topup" ? "topup" : kind === "refill" ? "refill" : "plan");
    setCommerceError("");
    if (localPlanReview) {
      toast(lang === "zh" ? "本地验收不会创建真实订单。" : "Local review does not create a live order.");
      return;
    }
    if (!account) {
      setCommerceError(c.loginRequired);
      return;
    }
    if (!channel || !buyUrl(payConfig, channel, sku)) {
      setCommerceError(c.checkoutUnavailable);
      return;
    }
    const requestAccountId = account.userId;
    setCommerceBusy(sku);
    const result = await startCheckout(sku, channel, {
      ...context,
      return_path: "/app/settings/plan",
    });
    if (requestAccountId !== accountIdRef.current) return;
    setCommerceBusy(null);
    if (!result.ok) {
      setCommerceError(checkoutError(result.error));
      return;
    }
    window.location.assign(result.url);
  };
  const manageRenewal = async () => {
    setCommerceErrorScope("portal");
    if (localPlanReview) {
      toast(lang === "zh" ? "本地验收不会打开真实账单门户。" : "Local review does not open the live billing portal.");
      return;
    }
    if (!account) return;
    const requestAccountId = account.userId;
    setCommerceBusy("portal");
    setCommerceError("");
    const result = await openPortal();
    if (requestAccountId !== accountIdRef.current) return;
    setCommerceBusy(null);
    if (!result.ok) {
      setCommerceError(c.payError);
      return;
    }
    window.location.assign(result.url);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("payment") !== "success") return;
    toast(c.paymentConfirming, { tone: "success" });
    const timers = [0, 1_500, 4_000].map((delay) => window.setTimeout(() => void refreshCredits(), delay));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [c.paymentConfirming, toast]);
  useEffect(() => {
    if (credits?.tier === "month" || credits?.tier === "pass" || credits?.tier === "annual") {
      setSelectedPlanId(credits.tier);
    }
  }, [credits?.tier]);
  useEffect(() => {
    let active = true;
    if (localPlanReview) {
      setRecentMonthlySku("month");
      return () => { active = false; };
    }
    setRecentMonthlySku(null);
    if (!account) return () => { active = false; };
    void myOrders().then((orders) => {
      if (!active) return;
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const recent = orders.find((order) =>
        (order.sku === "month" || order.sku === "month_student") &&
        order.status === "claimed" &&
        !!order.claimed_at &&
        Date.parse(order.claimed_at) >= cutoff,
      );
      setRecentMonthlySku(recent?.sku === "month_student" ? "month_student" : recent?.sku === "month" ? "month" : null);
    });
    return () => { active = false; };
  }, [account?.userId, localPlanReview]);
  const planData = {
    month: { name: c.planMonth, lead: c.planMonthLead, grant: c.monthGrant, badge: null },
    pass: { name: c.planPass, lead: c.planPassLead, grant: c.passGrant, badge: t("plan_recommended") },
    annual: { name: c.planAnnual, lead: c.planAnnualLead, grant: c.annualGrant, badge: c.bestSaving },
  } as const;
  const selectedPlan = planData[selectedPlanId];
  const selectedTerm = selectedPlanId === "month" ? c.perMonth : selectedPlanId === "annual" ? c.perYear : c.days90;
  const date = (value: string | null | undefined) => value
    ? new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value))
    : c.noExpiry;
  const nextExpiringCredits = credits?.next_expiry
    ? credits.lots.reduce(
      (total, lot) => lot.expires_at === credits.next_expiry ? total + lot.remaining : total,
      0,
    )
    : 0;
  const sourceLabel = (source: string) => {
    const labels: Record<string, { zh: string; en: string }> = {
      trial: { zh: "新账号体验", en: "Trial" },
      payment: { zh: "单次购买", en: "Purchase" },
      subscription: { zh: "订阅到账", en: "Subscription grant" },
      month: { zh: "月度订阅到账", en: "Monthly plan" },
      annual: { zh: "年度订阅到账", en: "Annual plan" },
      pass: { zh: "校招季通行证到账", en: "Graduate Recruitment Season Pass" },
      topup: { zh: "加油包", en: "Top-up" },
      refill: { zh: "应急补充", en: "Emergency refill" },
      pass_upgrade: { zh: "校招季通行证升级", en: "Graduate Recruitment Season Pass upgrade" },
      referral: { zh: "邀请奖励", en: "Referral reward" },
      "design-partner": { zh: "内测体验", en: "Design-partner access" },
      "legacy-monthly": { zh: "历史月度方案", en: "Legacy monthly credits" },
      legacy: { zh: "历史赠送", en: "Legacy credits" },
    };
    return labels[source]?.[lang] || source;
  };
  const ledgerLabel = (action: string) => {
    const source = sourceLabel(action);
    if (source !== action) return source;
    if (LEDGER_LABEL[action]) return t(LEDGER_LABEL[action]);
    const labels: Record<string, { zh: string; en: string }> = {
      expire: { zh: "Credits 到期", en: "Credits expired" },
      refund: { zh: "退款扣回", en: "Refund adjustment" },
      release: { zh: "失败任务返还", en: "Failed-task reversal" },
    };
    return labels[action]?.[lang] || action;
  };
  const entitlement = credits?.entitlement || null;
  const managedSubscription = !!(
    entitlement?.subscription_id &&
    entitlement.provider === "creem" &&
    (credits?.tier === "month" || credits?.tier === "annual")
  );
  const currentPrimaryPlan = credits && new Set(["month", "pass", "annual"]).has(credits.tier)
    ? credits.tier as PrimaryPlanId
    : null;
  const hasPaidMembership = currentPrimaryPlan !== null || credits?.byok?.source === "lifetime";
  const hasUnlimitedAccess = credits?.tier === "unlimited";
  const selectedPlanIsCurrent = currentPrimaryPlan === selectedPlanId;
  const upgradeSku: Sku | null = credits?.tier === "month" && recentMonthlySku
    ? recentMonthlySku === "month_student" ? "pass_upgrade_student" : "pass_upgrade"
    : null;
  const topups: Sku[] = ["topup_1k", "topup_3k", "topup_5k"];
  const upgradeSelected = !!upgradeSku && selectedPlanId === "pass";
  const annualUpgradeSelected = credits?.tier === "month" && selectedPlanId === "annual";
  const unsupportedPlanChange = hasPaidMembership && !selectedPlanIsCurrent && !upgradeSelected && !annualUpgradeSelected;
  const selectedPurchaseSku = upgradeSelected ? upgradeSku : planSku(selectedPlanId);
  const selectedPrice = upgradeSelected ? skuPrice(upgradeSku) : priceOf(selectedPlanId);
  const studentEntryBody = credits?.student.status === "verified" ? c.studentOfferVerified
    : credits?.student.status === "pending" ? c.studentOfferPending
      : credits?.student.status === "expired" || credits?.student.status === "rejected" ? c.studentOfferExpired
        : c.studentOfferNone;
  const creditDetailsSection = credits && (
    <section className={`cm-credit-details${onViewChange ? " is-routed" : ""}`} aria-labelledby="cm-credit-details-title">
      <header>
        <h3 id="cm-credit-details-title" className={onViewChange ? "sr-only" : undefined}>{c.creditDetailsTitle}</h3>
        <Segmented ariaLabel={c.creditDetailsTitle}
          size="sm"
          options={[
            { value: "expiry", label: c.creditDetailExpiry },
            { value: "activity", label: c.creditDetailActivity },
          ]}
          value={creditDetailView}
          onChange={setCreditDetailView}
        />
      </header>
      {creditDetailView === "expiry" ? (
        credits.lots.length === 0 ? <p className="cm-muted">{c.noLots}</p> : (
          <div className="cm-credit-records" aria-label={c.creditLots}>
            <div className="cm-credit-records-head" aria-hidden="true">
              <span>{c.creditRecordSource}</span>
              <span>{c.creditRecordExpiry}</span>
              <span>{c.creditRecordRemaining}</span>
            </div>
            <ul>
              {credits.lots.slice(0, 8).map((lot, index) => (
                <li key={`${lot.source}-${lot.created_at}-${index}`}>
                  <strong>{sourceLabel(lot.source)}</strong>
                  <time dateTime={lot.expires_at || undefined}>{date(lot.expires_at)}</time>
                  <b>{lot.remaining.toLocaleString()}</b>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : credits.ledger.length === 0 ? (
        <p className="cm-muted">{t("cr_ledger_empty")}</p>
      ) : (
        <div className="cm-credit-records">
          <div className="cm-credit-records-head" aria-hidden="true">
            <span>{c.creditRecordActivity}</span>
            <span>{c.creditRecordDate}</span>
            <span>{c.creditRecordChange}</span>
          </div>
          <ul>
            {credits.ledger.map((record, index) => (
              <li key={`${record.at}-${record.action}-${index}`}>
                <strong>{ledgerLabel(record.action)}</strong>
                <time dateTime={record.at}>{record.at.slice(0, 10)}</time>
                <b className={record.amount > 0 ? "is-plus" : ""}>
                  {record.amount > 0 ? "+" : ""}{record.amount.toLocaleString()}
                </b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );

  if (activeView !== "overview") {
    return (
      <div className="set-pane set-plan-pane cm-settings-plan cm-settings-plan-detail">
        {benefitsPending && activeView === "credits" ? (
          <div className="set-plan-benefits-loading" aria-busy="true" role="status">
            <Loader2 className="spin" size={17} aria-hidden />
            <span>{c.benefitsLoading}</span>
          </div>
        ) : activeView === "credits" ? creditDetailsSection
          : activeView === "student" ? (
            <StudentVerification
              compact
              hideHeading
              next="/app/settings/plan/student"
              portalContainer={portalContainer}
            />
          )
            : <ReferralPanel hideHeading />}
      </div>
    );
  }

  return (
    <div className="set-pane set-plan-pane cm-settings-plan">
      <h2 className="sr-only">{t("set_plan")}</h2>
      <div className="cm-plan-overview">
        <p className="set-plan-intro">{c.pageSub}</p>
        <Link className="cm-plan-site-link" to="/pricing" target="_blank" rel="noreferrer">
          <span>{c.viewAllPlans}</span>
          <ExternalLink size={14} aria-hidden />
        </Link>
      </div>

      <section className="cm-account" aria-labelledby="cm-account-title">
        <div className="cm-account-balance">
          <span id="cm-account-title">{c.accountTitle}</span>
          <strong>{credits ? credits.balance.toLocaleString() : "—"}</strong>
          <small>{c.credits}</small>
        </div>
        <dl className="cm-account-meta">
          <div>
            <dt>{c.accountPlan}</dt>
            <dd className="cm-account-plan">
              <span>{credits ? tierName(lang, credits.tier) : benefitsPending ? c.benefitsLoading : c.freeTier}</span>
              {credits?.byok?.source === "lifetime" && <small>{lang === "zh" ? "BYOK 永久授权已开通" : "BYOK lifetime access active"}</small>}
              {entitlement && <small className={entitlement.cancel_at_period_end ? "is-muted" : ""}>{managedSubscription
                ? entitlement.cancel_at_period_end ? c.autoRenewOff : c.autoRenewOn
                : c.passTerm}</small>}
            </dd>
          </div>
          <div>
            <dt>{managedSubscription && !entitlement?.cancel_at_period_end ? c.nextRenewal : c.accountExpiry}</dt>
            <dd>{benefitsPending ? "—" : date(entitlement?.expires)}</dd>
          </div>
          <div>
            <dt>{c.creditExpiry}</dt>
            <dd className="cm-account-expiry">
              {benefitsPending ? "—" : nextExpiringCredits > 0 && credits?.next_expiry ? (
                <>
                  <strong>{nextExpiringCredits.toLocaleString(lang === "zh" ? "zh-CN" : "en-US")} {c.credits}</strong>
                  <time dateTime={credits.next_expiry}>{date(credits.next_expiry)}</time>
                </>
              ) : date(credits?.next_expiry)}
            </dd>
          </div>
        </dl>
        {managedSubscription && (
          <Button
            variant="secondary"
            size="sm"
            icon={commerceBusy === "portal" ? <Loader2 className="spin" size={14} /> : <CreditCard size={14} />}
            onClick={() => void manageRenewal()}
            disabled={commerceBusy !== null}
          >
            {c.manageRenewal}
          </Button>
        )}
      </section>

      {commerceError && commerceErrorScope === "portal" && <p className="cm-error" role="alert">{commerceError}</p>}

      {studentPricing && (
        <section className="set-student-price-active" aria-label={c.studentOfferVerified}>
          <span className="set-student-price-icon" aria-hidden="true"><GraduationCap size={18} /></span>
          <span className="set-student-price-copy">
            <strong>{c.studentOfferVerified}</strong>
            <small>{c.studentPricingActiveNote}</small>
          </span>
          <span className="set-student-price-validity">
            {credits?.student.expires_at ? `${c.studentUntil} ${date(credits.student.expires_at)}` : c.studentExclusive}
          </span>
        </section>
      )}

      {benefitsPending && (
        <section className="set-plan-selector set-plan-benefits-pending" aria-busy="true" aria-label={c.benefitsLoading}>
          <div className="set-plan-selection">
            <div className="set-plan-selection-copy">
              <span className="set-plan-selection-label">{c.accountPlan}</span>
              <h3>{c.benefitsLoading}</h3>
              <p>{c.benefitsLoadingBody}</p>
            </div>
            <span className="set-plan-selection-status">
              <Loader2 className="spin" size={15} aria-hidden />
              {c.benefitsLoading}
            </span>
          </div>
        </section>
      )}

      {hasUnlimitedAccess && (
        <section className="set-plan-selector set-plan-unlimited" aria-label={c.unlimitedAccessActive}>
          <div className="set-plan-selection">
            <div className="set-plan-selection-copy">
              <span className="set-plan-selection-label">{c.accountPlan}</span>
              <h3>{c.unlimitedTier}</h3>
              <p>{c.unlimitedAccessBody}</p>
            </div>
            <span className="set-plan-selection-status">
              <Check size={14} aria-hidden />
              {c.unlimitedAccessActive}
            </span>
          </div>
        </section>
      )}

      {!benefitsPending && !hasUnlimitedAccess && <section className={`set-plan-selector${studentPricing ? " is-student-pricing" : ""}`} aria-label={c.choosePlan}>
        <div className="set-plan-grid" role="group" aria-label={c.choosePlan}>
          {PRIMARY_PLAN_IDS.map((plan, index) => {
            const data = planData[plan];
            const selected = plan === selectedPlanId;
            const badge = studentPricing ? c.studentExclusive : data.badge;
            const saving = skuSaving(planSku(plan));
            return (
              <button
                type="button"
                key={plan}
                className={`set-plan-card ${selected ? "is-selected" : ""}`}
                aria-pressed={selected}
                onClick={() => setSelectedPlanId(plan)}
              >
                <figure className="set-plan-card-art" aria-hidden="true">
                  <img
                    src={COMMERCE_PLAN_SELECTOR_ART[plan]}
                    alt=""
                    width="1200"
                    height="800"
                    loading={index === 0 ? undefined : "lazy"}
                    decoding="async"
                  />
                </figure>
                <span className="set-plan-card-copy">
                  <span className="set-plan-card-top">
                    <span className="set-plan-card-name">{data.name}</span>
                    {badge && <span className="set-plan-card-badge">{badge}</span>}
                    <span className="set-plan-card-check" aria-hidden="true"><Check size={14} /></span>
                  </span>
                  <span className="set-plan-card-pricing">
                    <span className="set-plan-card-price">{priceOf(plan)}</span>
                    <span className="set-plan-card-list-price"><span>{listPriceOf(plan)}</span></span>
                  </span>
                  {saving.percent > 0 && (
                    <span className="set-plan-card-saving">
                      {lang === "zh"
                        ? `${c.save} ${saving.amount}（${saving.percent}% ${c.off}）`
                        : `${c.save} ${saving.amount} (${saving.percent}% ${c.off})`}
                    </span>
                  )}
                  <span className="set-plan-card-term">{data.grant}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="set-plan-selection" aria-live="polite">
          <div className="set-plan-selection-copy">
            <span className="set-plan-selection-label">{t("plan_selected")}</span>
            <h3>{selectedPlan.name}</h3>
            <p>{unsupportedPlanChange ? c.activePlanSwitchHint
                : upgradeSelected ? c.upgradeAppBody
                  : annualUpgradeSelected ? c.annualUpgradeAppBody
                    : selectedPlan.lead}</p>
          </div>
          <div className="set-plan-selection-action" key={selectedPurchaseSku}>
            <span className="set-plan-selection-price">{selectedPrice}</span>
            {!upgradeSelected && <span className="set-plan-selection-list-price"><span>{listPriceOf(selectedPlanId)}</span></span>}
            <span className="set-plan-selection-term">{selectedTerm}</span>
            {selectedPlanIsCurrent ? (
              <span className="set-plan-selection-status">
                <Check size={14} aria-hidden />
                {c.activePlanCurrent}
              </span>
            ) : unsupportedPlanChange ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<ArrowUpRight size={14} aria-hidden />}
                onClick={() => managedSubscription
                  ? void manageRenewal()
                  : currentPrimaryPlan && setSelectedPlanId(currentPrimaryPlan)}
                disabled={commerceBusy !== null}
              >
                {managedSubscription ? c.manageCurrentPlan : c.returnToCurrentPlan}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                icon={<ArrowUpRight size={14} aria-hidden />}
                onClick={() => void purchase(selectedPurchaseSku)}
                disabled={commerceBusy !== null}
              >
                {commerceBusy === selectedPurchaseSku ? c.checkoutBusy
                  : upgradeSelected || annualUpgradeSelected ? c.upgradeBuy
                    : c.checkoutInApp}
              </Button>
            )}
          </div>
        </div>
        {commerceError && commerceErrorScope === "plan" && <p className="cm-error" role="alert">{commerceError}</p>}
      </section>}

      {hasPaidMembership && <section className="cm-app-topups" aria-labelledby="cm-app-topups-title">
        <div className="cm-app-section-head">
          <div>
            <h3 id="cm-app-topups-title">{c.topupTitle}</h3>
            <p>{c.topupSub}</p>
          </div>
        </div>
        <div className="cm-app-topup-grid">
          {topups.map((sku) => {
            const spec = catalogSpec(payConfig, sku);
            const amount = spec.credits.toLocaleString();
            const priceValue = currency === "CNY" && spec.cny !== null ? spec.cny : spec.usd;
            const symbol = currency === "CNY" ? "¥" : "$";
            const price = `${symbol}${priceValue}`;
            return (
              <button
                type="button"
                key={sku}
                className="cm-app-topup-card"
                onClick={() => void purchase(sku)}
                disabled={commerceBusy !== null}
                aria-label={`${c.topupBuy}: ${amount} Credits, ${price}`}
              >
                <span>
                  <strong>{amount} Credits</strong>
                  <small>{commerceBusy === sku ? c.checkoutBusy : c.topupBuy}</small>
                </span>
                <b>{price}</b>
                {commerceBusy === sku ? <Loader2 className="spin" size={15} aria-hidden /> : <ArrowUpRight size={15} aria-hidden />}
              </button>
            );
          })}
        </div>
        {commerceError && commerceErrorScope === "topup" && <p className="cm-error" role="alert">{commerceError}</p>}
      </section>}

      {metered && credits && credits.balance <= LOW && credits.tier !== "unlimited" && (
        <p className="set-note is-warn">
          {credits.balance <= 0 ? t("cr_out_body") : t("cr_low_body", { n: String(credits.balance) })}
        </p>
      )}

      {!benefitsPending && shortfall && (
        <section className="cm-settings-refill">
          <div><strong>{c.refillTitle}</strong><span>{c.refillBody}</span></div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void purchase("refill_300", { shortfall_token: shortfall.token })}
            disabled={commerceBusy !== null}
          >
            {commerceBusy === "refill_300" ? c.checkoutBusy : c.refillBuy}
          </Button>
          {commerceError && commerceErrorScope === "refill" && <p className="cm-error" role="alert">{commerceError}</p>}
        </section>
      )}

      <section className="cm-plan-destinations" aria-labelledby="cm-plan-destinations-title">
        <h3 id="cm-plan-destinations-title">{c.manageBenefitsTitle}</h3>
        <div className="cm-plan-destination-list">
          <button type="button" className="cm-plan-destination" onClick={() => setPlanView("credits")}>
            <History size={17} aria-hidden />
            <span><strong>{c.creditDetailsTitle}</strong><small>{c.creditDetailsEntry}</small></span>
            <ChevronRight size={17} aria-hidden />
          </button>
          <button type="button" className="cm-plan-destination" onClick={() => setPlanView("student")}>
            <GraduationCap size={17} aria-hidden />
            <span><strong>{c.studentOfferTitle}</strong><small>{studentEntryBody}</small></span>
            <ChevronRight size={17} aria-hidden />
          </button>
          <button type="button" className="cm-plan-destination" onClick={() => setPlanView("referral")}>
            <Share2 size={17} aria-hidden />
            <span><strong>{c.referralEntryTitle}</strong><small>{c.referralEntryBody}</small></span>
            <ChevronRight size={17} aria-hidden />
          </button>
        </div>
      </section>

      {/* 这里原来收尾一句「实时提词永不进入付费墙」——它是计费的（worker 里
          live_turn 是 3），这一句是假的，删掉不补。 */}
    </div>
  );
}

