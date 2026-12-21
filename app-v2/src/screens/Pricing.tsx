import "../styles/commercialization.css";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { SiteFoot } from "../components/SiteFoot";
import { SiteNav } from "../components/SiteNav";
import { PlanSelection } from "../components/commerce/PlanSelection";
import { ACTION_TOTAL } from "../lib/credits";
import { useCreditShortfall } from "../lib/credit-shortfall";
import { catalogSpec, buyUrl, type Sku } from "../lib/pay";
import { usePlanPurchase, money, salePrice, listPrice } from "../lib/use-plan-purchase";

const TOPUPS: Sku[] = ["topup_1k", "topup_3k", "topup_5k"];
const FAQ = ["pl_q_fail", "pl_q_refund"] as const;

export function Pricing() {
  const purchase = usePlanPurchase("pricing");
  const { t, lang, c, cfg, account, currency, channel, signedIn, member, busy, buy, upgradeSku } = purchase;
  const shortfall = useCreditShortfall(account?.userId);
  const [navSolid, setNavSolid] = useState(false);

  useEffect(() => {
    const read = () => setNavSolid(window.scrollY > 56);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);

  return (
    <div className="lp pl-page cm-pricing">
      <SiteNav solid={navSolid} current="plans" />
      <main className="pl-body cm-price-body">
        <header className="cm-price-hero">
          <h1 className="lp-h1">
            {lang === "zh" ? <>{c.pageTitle.split("，")[0]}，<br />{c.pageTitle.split("，").slice(1).join("，")}</> : c.pageTitle}
          </h1>
          <p>{c.pageSub}</p>
          <div className="cm-price-start"><Link className="lp-pill is-primary" to={signedIn ? "/app" : "/signup?next=%2Fapp"}>{lang === "zh" ? "免费开始" : "Start free"}<ArrowRight size={16} /></Link><span>{lang === "zh" ? "新账号含 300 Credits，14 天有效" : "300 Credits for new accounts, valid for 14 days"}</span></div>
        </header>

        <section className="cm-product-scope" aria-label={lang === "zh" ? "完整工作流" : "The complete workflow"}>
          <div className="cm-scope-grid">
            {c.scopeItems.map((item, index) => (
              <article className="cm-scope-card" key={item.label}>
                <div className="cm-scope-banner">
                  <img src={`/art/features/${["opportunities", "materials", "interviews", "workflow"][index]}.webp`} alt="" width="1536" height="1024" decoding="async" />
                  <h2>{item.label}</h2>
                </div>
                <p>{item.body}</p>
                <ul>{item.points.map(point=><li key={point}>{point}</li>)}</ul>
                <Link className="cm-scope-action" to={["/app/discover", "/app/studio", "/app/mock", "/app"][index]}>{item.action}<ArrowRight size={16} aria-hidden="true" /></Link>
              </article>
            ))}
          </div>
        </section>

        <PlanSelection purchase={purchase} />

        <section className="cm-materials" aria-labelledby="cm-materials-title">
          <div>
            <h2 id="cm-materials-title">{c.materialTitle}</h2>
            <p>{c.materialBody}</p>
          </div>
          <ul>{c.materialItems.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>

        {upgradeSku && (
          <section className="cm-context-offer" aria-labelledby="cm-upgrade-title">
            <div>
              <h2 id="cm-upgrade-title">{c.upgradeTitle}</h2>
              <p>{c.upgradeBody}</p>
            </div>
            <div className="cm-context-price">
              <strong>{money(currency, salePrice(currency, catalogSpec(cfg, upgradeSku)))}</strong>
              <button className="lp-pill is-primary" type="button" disabled={busy !== null || !channel || !buyUrl(cfg, channel, upgradeSku)} onClick={() => void buy(upgradeSku)}>{c.upgradeBuy}</button>
            </div>
          </section>
        )}

        {shortfall && (
          <section className="cm-context-offer is-refill" aria-labelledby="cm-refill-title">
            <div>
              <h2 id="cm-refill-title">{c.refillTitle}</h2>
              <p>{c.refillBody}</p>
              <small>{lang === "zh" ? `本次任务尚缺 ${shortfall.shortfall} Credits。` : `This task is short by ${shortfall.shortfall} credits.`}</small>
            </div>
            <div className="cm-context-price">
              <strong>{money(currency, salePrice(currency, catalogSpec(cfg, "refill_300")))}</strong>
              <button
                className="lp-pill is-primary"
                type="button"
                disabled={busy !== null || !channel || !buyUrl(cfg, channel, "refill_300")}
                onClick={() => void buy("refill_300", { shortfall_token: shortfall.token })}
              >{c.refillBuy}</button>
            </div>
          </section>
        )}

        <section className="cm-topups" aria-labelledby="cm-topups-title">
          <header>
            <h2 id="cm-topups-title">{c.topupTitle}</h2>
            <p id="cm-topups-note">{c.topupSub}</p>
          </header>
          <div className="cm-topup-grid">
            {TOPUPS.map((sku) => {
              const spec = catalogSpec(cfg, sku);
              const sale = salePrice(currency, spec);
              const list = listPrice(currency, spec);
              const available = !!channel && !!buyUrl(cfg, channel, sku);
              return (
                <article className="cm-topup" key={sku}>
                  <div><strong>{spec.credits.toLocaleString()}</strong><span>{c.credits}</span></div>
                  <p><strong>{money(currency, sale)}</strong>{list > sale && <s>{money(currency, list)}</s>}</p>
                  <button className="cm-button" type="button" aria-describedby="cm-topups-note" disabled={busy !== null || !available || !member} onClick={() => void buy(sku)}>{c.topupBuy}<ArrowRight size={14} aria-hidden="true" /></button>
                </article>
              );
            })}
          </div>
        </section>

        <section className="cm-costs" aria-labelledby="cm-cost-title">
          <header>
            <h2 id="cm-cost-title">{c.costTitle}</h2>
            <p>{c.costSub}</p>
          </header>
          <ul>
            {ACTION_TOTAL.map((row) => (
              <li key={row.k}>
                <span><strong>{t(row.k)}</strong>{row.note && <small>{t(row.note)}</small>}</span>
                <span>{row.credits === 0 ? t("cr_free") : `${row.credits.toLocaleString()} ${t(row.from ? "cr_unit_from" : row.credits === 1 ? "cr_unit_one" : "cr_unit")}`}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="cm-refund" aria-labelledby="cm-refund-title">
          <div><h2 id="cm-refund-title">{c.refundTitle}</h2><p>{c.refundBody}</p></div>
          <Link to="/activate">{lang === "zh" ? "管理订单" : "Manage orders"} <ArrowRight size={14} /></Link>
        </section>

        <section className="pl-faq-block" aria-labelledby="pl-faq-title">
          <h2 className="lp-h2" id="pl-faq-title">{t("pl_faq")}</h2>
          <dl className="pl-faq">
            {FAQ.map((question) => (
              <div className="pl-faq-row" key={question}>
                <dt>{t(question)}</dt>
                <dd>{t(`${question}_a`)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <SiteFoot />
    </div>
  );
}
