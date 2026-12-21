import "../../styles/commercialization.css";
import { type CSSProperties, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, GraduationCap } from "lucide-react";
import { StudentVerification } from "../commercialization/StudentVerification";
import { COMMERCE_MARKETING_PLAN_ART, PRICING_PLAN_IDS, type PricingPlanId } from "../../lib/commercialization-plans";
import { catalogSpec } from "../../lib/pay";
import { money, salePrice, planSku, type Currency, type PlanPurchase } from "../../lib/use-plan-purchase";

/** The homepage and full pricing page share selection, eligibility and checkout. */
export function PlanSelection({ purchase, surface = "pricing" }: { purchase: PlanPurchase; surface?: "home" | "pricing" }) {
  const {
    lang, c, cfg, studentMode, setStudentMode, studentStatus, studentVerified,
    studentStateHint, selected, setSelected, selectedIndex, selectedSku, selectedSpec,
    selectedCurrency, selectedBuyable, isByok, ownsByok, currency, busy, error,
    buy, onStudentStatus, studentRef, plansRef, planData, campaignEnd, authReturnPath,
  } = purchase;
  const deckRef = useRef<HTMLDivElement | null>(null);
  const deckTarget = useRef<PricingPlanId | null>(null);
  useEffect(() => {
    const align = () => {
      if (!window.matchMedia("(max-width: 1100px)").matches) return;
      deckTarget.current = selected;
      const card = document.getElementById(selected === "byok" ? "byok" : `cm-plan-${selected}`);
      const deck = deckRef.current;
      if (card && deck) {
        const item = card.getBoundingClientRect();
        const viewport = deck.getBoundingClientRect();
        deck.scrollTo({
          left: deck.scrollLeft + item.left + item.width / 2 - viewport.left - deck.clientWidth / 2,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      }
    };
    align();
    window.addEventListener("resize", align);
    return () => window.removeEventListener("resize", align);
  }, [selected]);
  useEffect(() => {
    const deck = deckRef.current;
    if (!deck) return;
    const settle = () => {
      if (busy || !window.matchMedia("(max-width: 1100px)").matches) return;
      const center = deck.getBoundingClientRect().left + deck.clientWidth / 2;
      const cards = [...deck.querySelectorAll<HTMLButtonElement>(".cm-plan-card")];
      const nearest = cards.reduce<HTMLButtonElement | null>((best, card) => {
        const distance = (node: HTMLElement) => { const box = node.getBoundingClientRect(); return Math.abs(box.left + box.width / 2 - center); };
        return !best || distance(card) < distance(best) ? card : best;
      }, null);
      const plan = nearest?.dataset.plan;
      if (deckTarget.current) {
        if (plan === deckTarget.current) deckTarget.current = null;
        return;
      }
      if (plan && PRICING_PLAN_IDS.includes(plan as PricingPlanId)) setSelected(plan as PricingPlanId);
    };
    const browse = () => { deckTarget.current = null; };
    deck.addEventListener("scrollend", settle);
    deck.addEventListener("pointerdown", browse, { passive: true });
    deck.addEventListener("wheel", browse, { passive: true });
    return () => { deck.removeEventListener("scrollend", settle); deck.removeEventListener("pointerdown", browse); deck.removeEventListener("wheel", browse); };
  }, [busy]);

  return (
    <div className="cm-plan-selection">
        <section className={`cm-plans is-${surface}`} ref={plansRef} aria-label={c.choosePlan}>
          <div className="cm-plan-toolbar">
            <div>
              {surface === "pricing" && <h2 id="cm-plans-title">{c.choosePlan}</h2>}
              {cfg?.campaign && campaignEnd && (
                <p className="cm-campaign">
                  <strong>{cfg.campaign.name}</strong>{lang === "zh" ? "，" : " — "}{c.campaignEnds} {campaignEnd}
                </p>
              )}
            </div>
            <div className="cm-toolbar-controls">
              <div className="cm-segment" role="radiogroup" aria-label={lang === "zh" ? "价格类型" : "Price type"}>
                <button type="button" disabled={busy !== null} role="radio" aria-checked={!studentMode} className={!studentMode ? "is-on" : ""} onClick={() => setStudentMode(false)}>{c.regularPrice}</button>
                <button type="button" disabled={busy !== null} role="radio" aria-checked={studentMode} className={studentMode ? "is-on" : ""} onClick={() => setStudentMode(true)}>
                  <GraduationCap size={14} /> {c.studentPrice}
                </button>
              </div>
            </div>
          </div>
          {studentMode && (
            <p className={`cm-student-price-hint is-${studentStatus?.status || "none"}`} aria-live="polite">
              {studentStateHint}
            </p>
          )}

          <div ref={deckRef} className="cm-plan-grid" role="radiogroup" aria-label={c.choosePlan} style={{ "--cover-columns": PRICING_PLAN_IDS.map(plan => `minmax(0, ${plan === selected ? "1.55" : "1"}fr)`).join(" ") } as CSSProperties}>
            {PRICING_PLAN_IDS.map((plan, index) => {
              const sku = planSku(plan, studentMode);
              const spec = catalogSpec(cfg, sku);
              const ownModel = plan === "byok";
              const cardCurrency: Currency = currency;
              const sale = salePrice(cardCurrency, spec);
              const active = selected === plan;
              const data = planData[plan];
              return (
                <button
                  type="button"
                  role="radio"
                  data-plan={plan}
                  aria-checked={active}
                  id={ownModel ? "byok" : `cm-plan-${plan}`}
                  className={`cm-plan-card${active ? " is-selected" : ""}${ownModel ? " is-byok" : ""}`}
                  style={{ "--fold-angle": `${index < selectedIndex ? 22 : -22}deg`, zIndex: active ? 10 : 5 - Math.abs(index - selectedIndex) } as CSSProperties}
                  key={`${plan}-${studentMode ? "student" : "regular"}-${currency}`}
                  tabIndex={active ? 0 : -1}
                  disabled={busy !== null}
                  onClick={() => setSelected(plan)}
                  onKeyDown={event => {
                    const direction = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
                    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? PRICING_PLAN_IDS.length - 1
                      : direction ? (index + direction + PRICING_PLAN_IDS.length) % PRICING_PLAN_IDS.length : null;
                    if (nextIndex === null) return;
                    event.preventDefault();
                    const next = PRICING_PLAN_IDS[nextIndex];
                    setSelected(next);
                    document.getElementById(next === "byok" ? "byok" : `cm-plan-${next}`)?.focus({ preventScroll: true });
                  }}
                >
                  <span className={`cm-plan-art is-${plan}`} aria-hidden="true">
                    <img
                      src={COMMERCE_MARKETING_PLAN_ART[plan]}
                      alt=""
                      width="1200"
                      height="1200"
                      loading={index === 0 ? undefined : "lazy"}
                      decoding="async"
                    />
                  </span>
                  <span className="cm-plan-top">
                    <span className="cm-plan-name">{data.name}</span>
                    <span className="cm-plan-check" aria-hidden="true"><Check size={14} /></span>
                  </span>
                  <span className="cm-plan-badge">{ownModel && ownsByok ? (lang === "zh" ? "永久授权已开通" : "Lifetime access active") : studentMode && !ownModel ? c.studentExclusive : data.badge}</span>
                  <span className="cm-plan-price">
                    <strong>{ownModel && cardCurrency === "USD" && <span className="cm-plan-currency">US</span>}{money(cardCurrency, sale)}</strong>
                    <span className="cm-plan-term">{data.term}</span>
                  </span>
                  <span className="cm-plan-grant">{data.grant}</span>
                </button>
              );
            })}
          </div>

          <div className="cm-plan-navigation" aria-label={lang === "zh" ? "切换方案" : "Browse plans"}>
            <button type="button" disabled={busy !== null} aria-label={lang === "zh" ? "上一个方案" : "Previous plan"} onClick={() => setSelected(PRICING_PLAN_IDS[(selectedIndex + 3) % 4])}><ArrowLeft size={18} /></button>
            <span>{selectedIndex + 1}<span aria-hidden="true"> / </span>4</span>
            <button type="button" disabled={busy !== null} aria-label={lang === "zh" ? "下一个方案" : "Next plan"} onClick={() => setSelected(PRICING_PLAN_IDS[(selectedIndex + 1) % 4])}><ArrowRight size={18} /></button>
          </div>
          <div className="cm-checkout-bar" aria-live="polite">
            <div className="cm-checkout-summary">
              <div className="cm-checkout-title" key={`${selectedSku}-${currency}`}>
                <span className="cm-checkout-plan-name">{planData[selected].name}</span>
                <span className="cm-checkout-prices">
                  <strong>{isByok && selectedCurrency === "USD" ? "US" : ""}{money(selectedCurrency, salePrice(selectedCurrency, selectedSpec))}</strong>
                </span>
              </div>
              <ul className="cm-checkout-details">
                <li><Check size={14} aria-hidden="true" /><span>{selected === "pass" || isByok ? c.passTerm : c.recurring}</span></li>
              </ul>
            </div>
            {isByok && ownsByok ? <Link className="lp-pill is-primary" to="/app/settings/model">{lang === "zh" ? "设置我的模型" : "Set up my models"}<ArrowRight size={16} /></Link> : selectedBuyable ? (
              <button className="lp-pill is-primary" type="button" disabled={busy !== null} onClick={() => void buy(selectedSku)}>
                {busy === selectedSku ? (lang === "zh" ? "正在打开结算…" : "Opening checkout…") : isByok ? (lang === "zh" ? "买断自选模型版" : "Get lifetime BYOK") : studentMode && !studentVerified ? c.verifyToBuy : c.buy}
                <ArrowRight size={16} />
              </button>
            ) : <button className="lp-pill is-primary" type="button" disabled>{isByok ? (lang === "zh" ? "买断自选模型版" : "Get lifetime BYOK") : c.buy}<ArrowRight size={16} /></button>}
          </div>
          <p className="cm-channel-note">
            {isByok && ownsByok ? (lang === "zh" ? "当前账号的 BYOK 永久授权已开通。" : "Lifetime BYOK access is active for your account.")
              : selectedBuyable ? (selectedCurrency === "CNY" ? c.channelReadyCny : c.channelReadyUsd) : c.channelUnavailable}
            {selectedBuyable && <>{" "}<Link to="/activate">{lang === "zh" ? "查看订单与开通" : "Orders and activation"}</Link></>}
          </p>
          {isByok && <p className="cm-byok-scope">{lang === "zh" ? "运营期间保留现有核心工作流的 BYOK 使用权。模型费用向服务商支付，托管模型与转写等平台服务另购。" : "Access covers existing core workflows while Greenroom operates. Model usage is billed by your provider; hosted models and transcription are sold separately."}</p>}
          {error && <p className="cm-error cm-page-error" role="alert">{error}</p>}
        </section>

      <div ref={studentRef}>
        {studentMode && <StudentVerification next={authReturnPath} onStatus={onStudentStatus} />}
      </div>
    </div>
  );
}
