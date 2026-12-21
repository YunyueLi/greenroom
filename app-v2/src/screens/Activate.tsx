import "../styles/commercialization.css";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { SiteNav } from "../components/SiteNav";
import { useLang } from "../i18n";
import { SiteFoot } from "../components/SiteFoot";
import { OrderRefundDeadline } from "../components/commerce/OrderRefundDeadline";
import { CommerceSuccess } from "../components/commerce/CommerceSuccess";
import { useAccount } from "../lib/auth";
import { refreshCredits } from "../lib/credits";
import { commerceCopy, skuName } from "../lib/commercialization-copy";
import {
  checkoutSession,
  myOrders,
  openPortal,
  paymentStatus,
  requestRefund,
  usePayConfig,
  type PaymentStatus,
  type PayOrder,
} from "../lib/pay";

export function Activate() {
  const { t, lang } = useLang();
  const c = commerceCopy(lang);
  const nav = useNavigate();
  const [params] = useSearchParams();
  const cfg = usePayConfig();
  const account = useAccount();
  const signedIn = !!account;
  const returnTo = ["/app/settings/plan", "/app/settings/model"].includes(params.get("next") || "") ? `${params.get("next")}?payment=success` : "";
  const accountIdRef = useRef(account?.userId || "");
  accountIdRef.current = account?.userId || "";

  const [orders, setOrders] = useState<PayOrder[]>([]);
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalErr, setPortalErr] = useState("");
  const [refundBusy, setRefundBusy] = useState<number | null>(null);
  const [refundNotice, setRefundNotice] = useState<Record<number, string>>({});
  const [navSolid, setNavSolid] = useState(false);
  const [paidStatus, setPaidStatus] = useState<PaymentStatus | null>(null);
  const [statusRetry, setStatusRetry] = useState(0);
  const paidBack = params.get("paid") === "1";
  const intentId = params.get("intent") || (paidBack ? checkoutSession()?.intentId || "" : "");

  useEffect(() => {
    let active = true;
    setOrders([]);
    setPortalBusy(false);
    setPortalErr("");
    setRefundBusy(null);
    setRefundNotice({});
    setPaidStatus(null);
    if (account) {
      void myOrders().then((value) => {
        if (active) setOrders(value);
      });
    }
    return () => { active = false; };
  }, [account?.userId]);

  useEffect(() => {
    const read = () => setNavSolid(window.scrollY > 56);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);

  useEffect(() => {
    if (!paidBack || !intentId || !account) return;
    let active = true;
    let timer = 0;
    let attempts = 0;
    const read = async () => {
      const status = await paymentStatus(intentId);
      if (!active) return;
      if (status) {
        setPaidStatus(status);
        if (status.state === "ready") {
          await refreshCredits();
          const refreshed = await myOrders();
          if (active) setOrders(refreshed);
          return;
        }
        if (status.state === "refunded") return;
      }
      attempts += 1;
      if (attempts < 24) timer = window.setTimeout(() => void read(), 1_500);
    };
    void read();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [account?.userId, intentId, paidBack, statusRetry]);

  const hasPortal = orders.some((o) => !!o.subscription_id && o.channel === "creem");
  const toPortal = async () => {
    if (!account) return;
    const accountId = account.userId;
    setPortalErr("");
    setPortalBusy(true);
    const out = await openPortal();
    if (accountId !== accountIdRef.current) return;
    setPortalBusy(false);
    if (out.ok) location.href = out.url;
    else setPortalErr(t("act_portal_err"));
  };

  const refund = async (payment: PayOrder) => {
    if (!account) return;
    const accountId = account.userId;
    setRefundBusy(payment.id);
    setRefundNotice((value) => ({ ...value, [payment.id]: "" }));
    const result = await requestRefund(payment.id);
    if (accountId !== accountIdRef.current) return;
    setRefundBusy(null);
    if (!result.ok) {
      const message = result.error === "refund-window-closed"
        ? (lang === "zh" ? "该订单已超过 7 天退款期。" : "This order is outside the 7-day refund window.")
        : result.error === "refund-usage-exceeded"
          ? (lang === "zh" ? "该订单发放的 Credits 使用比例已超过 20%。" : "More than 20% of the credits issued by this order were used.")
          : c.payError;
      setRefundNotice((value) => ({ ...value, [payment.id]: message }));
      return;
    }
    setRefundNotice((value) => ({ ...value, [payment.id]: c.refundSubmitted }));
    const refreshed = await myOrders();
    if (accountId === accountIdRef.current) setOrders(refreshed);
  };

  const orderStatus = (payment: PayOrder) => payment.status === "claimed" ? c.statusClaimed
    : payment.status === "partial_refund" ? c.statusPartialRefund
      : payment.status === "refunded" ? c.statusRefunded
        : c.statusPaid;
  const refundStatus = (status: PayOrder["refund"]["status"]) => status === "approved" ? c.refundApproved
    : status === "rejected" ? c.refundRejected
      : status ? c.refundPending
        : "";


  const anyChannel = !cfg || cfg.channels.creem.live;

  const paidSku = paidStatus?.sku || (intentId ? checkoutSession(intentId)?.sku || null : null);

  return (
    <div className="lp pl-page act-page">
      {/* 顶栏用官网那一份共用组件。这里原先是自己写的一条：只有「价格」一个链接，
          按钮不看登录态一律指向应用 —— 于是同一个站里这一页的导航比别处少三条，
          check-legal 的顶栏一致性那两节也管不到它（它只比 SiteNav 与静态页）。 */}
      <SiteNav solid={navSolid} />

      <main className="pl-body act-body">
        {!(paidBack && paidSku) && (
          <header className="lp-plans-head">
            <h1 className="lp-h2">{t("act_h")}</h1>
            {!paidBack && <p className="lp-lede">{t("act_sub_auto")}</p>}
          </header>
        )}

        {/* 自动开通只以服务端付款状态为准。 */}
        {paidBack && !paidSku && <p className="act-back">{t("act_paid_back")}</p>}

        {paidBack && signedIn && paidSku ? (
          <CommerceSuccess
            sku={paidSku}
            lang={lang}
            state={paidStatus?.state || "processing"}
            onPrimary={() => nav(paidSku === "byok_lifetime" ? "/app/settings/model" : "/app")}
            onSecondary={() => nav(returnTo || "/app/settings/plan?payment=success")}
            onRetry={() => setStatusRetry((value) => value + 1)}
          />
        ) : !signedIn ? (
          <div className="act-card">
            <p className="act-need">{t("act_need_login")}</p>
            <button
              type="button"
              className="lp-pill is-primary"
              onClick={() => nav("/login?next=" + encodeURIComponent(location.pathname + location.search))}
            >
              {t("act_login_go")}
              <ArrowRight size={15} />
            </button>
          </div>
        ) : null}

        {!anyChannel && <p className="act-hint">{t("act_no_channel")}</p>}

        {/* 「我付的那笔到哪儿了」得能自己看到。看不到就只能来问。 */}
        {signedIn && orders.length > 0 && (
          <section className="act-mine">
            <h2 className="lp-h2">{t("act_mine_h")}</h2>
            <ul className="act-orders cm-order-list">
              {orders.map((o) => (
                <li key={o.channel + o.ext_id} className="act-order cm-order">
                  <div className="cm-order-main">
                    <span className="act-order-sku">{skuName(lang, o.sku)}</span>
                    <span className={`act-order-st is-${o.status}`}>{orderStatus(o)}</span>
                    <span className="act-order-no">{o.at.slice(0, 10)}　{o.ext_id}</span>
                  </div>
                  <div className="cm-order-credit">
                    {o.sku === "byok_lifetime" ? <span>{lang === "zh" ? "BYOK 永久授权" : "Lifetime BYOK access"}</span> : <>
                      <span>{o.refund.consumed_credits.toLocaleString()} / {o.refund.issued_credits.toLocaleString()}</span>
                      <small>{lang === "zh" ? "已使用 / 本单发放（Credits）" : "Credits used / credits issued"}</small>
                    </>}
                  </div>
                  <div className="cm-order-refund">
                    <OrderRefundDeadline order={o} lang={lang} />
                    {o.refund.status ? (
                      <span className="cm-order-refund-status">{refundStatus(o.refund.status)}</span>
                    ) : o.refund.eligible ? (
                      <button type="button" className="cm-button" disabled={refundBusy !== null} onClick={() => void refund(o)}>
                        {refundBusy === o.id ? (lang === "zh" ? "正在提交…" : "Submitting…") : c.requestRefund}
                      </button>
                    ) : (
                      <span className="cm-order-refund-note">{c.refundIneligible}</span>
                    )}
                    {refundNotice[o.id] && <span className="cm-order-refund-note" role="status">{refundNotice[o.id]}</span>}
                  </div>
                </li>
              ))}
            </ul>
            {hasPortal && (
              <div className="act-portal">
                <button type="button" className="lp-pill" disabled={portalBusy} onClick={() => void toPortal()}>
                  {c.manageSubscription}
                </button>
                <p className="act-hint">{lang === "zh" ? "可在支付服务商门户取消后续续费、更新支付方式或下载收据。" : "Use the payment provider portal to cancel future renewals, update payment details, or download receipts."}</p>
                {portalErr && (
                  <p className="act-err" role="alert">
                    {portalErr}
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        <p className="act-foot">
          <Link to="/pricing" className="pl-inline-link">
            {t("lp_nav_plans")}
          </Link>
        </p>
      </main>

      <SiteFoot />
    </div>
  );
}
