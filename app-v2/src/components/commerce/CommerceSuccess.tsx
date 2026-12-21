import { ArrowRight, Check, RefreshCw } from "lucide-react";
import type { CommerceSku } from "../../data/commerce-catalog.generated";
import { commercePresentation, type CommerceLanguage } from "../../lib/commerce-presentation";

interface CommerceSuccessProps {
  sku: CommerceSku;
  lang: CommerceLanguage;
  state: "processing" | "ready" | "refunded";
  onPrimary: () => void;
  onSecondary: () => void;
  onRetry: () => void;
}

const COPY = {
  zh: {
    readyKicker: "付款已确认",
    readyTitle: "你的 Greenroom 已就位",
    readyBody: "方案权益与 Credits 已发放至当前账户。接下来，继续完成你最重要的求职准备。",
    processingKicker: "付款已提交",
    processingTitle: "正在完成账户开通",
    processingBody: "支付服务商正在向 Greenroom 确认订单。通常只需数秒；请勿重复付款。",
    refundedKicker: "订单状态已更新",
    refundedTitle: "本次订单已退款",
    refundedBody: "相关权益将按退款规则调整。如状态与实际情况不符，请联系 Greenroom 支持。",
    credits: "本次发放",
    access: "方案权益",
    pendingCredits: "预计发放",
    pendingAccess: "待开通方案",
    refundedCredits: "原发放",
    refundedAccess: "已退款方案",
    primary: "进入 Greenroom",
    secondary: "查看订阅与 Credits",
    refundedAction: "查看订单与退款",
    retry: "重新查询",
  },
  en: {
    readyKicker: "Payment confirmed",
    readyTitle: "Your Greenroom is ready",
    readyBody: "Your plan benefits and Credits are now available in your account. Continue with the work that matters most for your job search.",
    processingKicker: "Payment submitted",
    processingTitle: "Activating your account",
    processingBody: "The payment provider is confirming your order with Greenroom. This usually takes a few seconds. Please do not pay again.",
    refundedKicker: "Order status updated",
    refundedTitle: "This order has been refunded",
    refundedBody: "Related benefits are adjusted according to the refund policy. Contact Greenroom Support if this does not match your records.",
    credits: "Credits issued",
    access: "Plan access",
    pendingCredits: "Expected Credits",
    pendingAccess: "Pending plan",
    refundedCredits: "Credits originally issued",
    refundedAccess: "Refunded plan",
    primary: "Enter Greenroom",
    secondary: "View subscription and Credits",
    refundedAction: "View order and refund",
    retry: "Check again",
  },
} as const;

export function CommerceSuccess({
  sku,
  lang,
  state,
  onPrimary,
  onSecondary,
  onRetry,
}: CommerceSuccessProps) {
  const item = commercePresentation(sku, lang);
  const copy = COPY[lang];
  const isReady = state === "ready";
  const title = isReady ? copy.readyTitle : state === "refunded" ? copy.refundedTitle : copy.processingTitle;
  const kicker = isReady ? copy.readyKicker : state === "refunded" ? copy.refundedKicker : copy.processingKicker;
  const license = sku === "byok_lifetime";
  const body = isReady && license ? (lang === "zh" ? "BYOK 永久授权已开通。连接自己的模型服务后，即可使用现有核心工作流；模型费用向服务商支付，平台服务另行计费。" : "Lifetime BYOK access is active. Connect your model provider to use existing core workflows. Model usage and platform services are billed separately.") : isReady ? copy.readyBody : state === "refunded" ? copy.refundedBody : copy.processingBody;
  const creditsLabel = isReady ? copy.credits : state === "refunded" ? copy.refundedCredits : copy.pendingCredits;
  const accessLabel = isReady ? copy.access : state === "refunded" ? copy.refundedAccess : copy.pendingAccess;

  return (
    <section className={`commerce-success is-${state}`} aria-live="polite">
      <div className="commerce-success-stage" aria-hidden="true">
        <img src={item.art} alt="" width="1000" height="1000" />
        <span className="commerce-success-curtain is-left" />
        <span className="commerce-success-curtain is-right" />
        {isReady && <span className="commerce-success-seal"><Check size={24} /></span>}
      </div>
      <div className="commerce-success-copy">
        <p className="commerce-success-kicker">{kicker}</p>
        <h1>{title}</h1>
        <p>{body}</p>
        <dl>
          <div>
            <dt>{license ? (lang === "zh" ? "模型费用" : "Model billing") : creditsLabel}</dt>
            <dd>{item.creditsLabel}</dd>
          </div>
          <div>
            <dt>{accessLabel}</dt>
            <dd>{item.name}</dd>
          </div>
        </dl>
        <div className="commerce-success-actions">
          {isReady ? (
            <>
              <button type="button" className="lp-pill is-primary" onClick={onPrimary}>
                {license ? (lang === "zh" ? "连接我的模型" : "Connect my model") : copy.primary}<ArrowRight size={15} />
              </button>
              <button type="button" className="lp-pill" onClick={onSecondary}>{copy.secondary}</button>
            </>
          ) : state === "refunded" ? (
            <button type="button" className="lp-pill" onClick={onSecondary}>
              {copy.refundedAction}<ArrowRight size={15} />
            </button>
          ) : (
            <button type="button" className="lp-pill" onClick={onRetry}>
              <RefreshCw size={14} />{copy.retry}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
