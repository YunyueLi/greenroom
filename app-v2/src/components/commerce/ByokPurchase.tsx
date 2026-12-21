import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, KeyRound } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useLang } from "../../i18n";
import { currentAccount, useAccount } from "../../lib/auth";
import { buyUrl, catalogSpec, defaultChannel, marketCurrency, startCheckout, usePayConfig } from "../../lib/pay";
import { Button } from "../ui/Button";
import "../../styles/byok-purchase.css";

export function ByokPurchase({ owned = false, available = true, compact = false }: { owned?: boolean; available?: boolean; compact?: boolean }) {
  const { lang } = useLang();
  const account = useAccount();
  const cfg = usePayConfig();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const zh = lang === "zh";
  const currency = marketCurrency(cfg, lang);
  const spec = catalogSpec(cfg, "byok_lifetime");
  const price = currency === "CNY" ? `¥${spec.cny}` : `US$${spec.usd.toFixed(2)}`;
  const channel = defaultChannel(cfg, lang);
  const ready = available && !!channel && !!buyUrl(cfg, channel, "byok_lifetime");
  async function buy() {
    if (!account) {
      navigate("/login?next=" + encodeURIComponent("/pricing#byok"));
      return;
    }
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError("");
    const result = await startCheckout("byok_lifetime", "creem", { return_path: "/app/settings/model" });
    inFlight.current = false;
    if (!mounted.current || currentAccount()?.userId !== account.userId) return;
    setBusy(false);
    if (result.ok) { location.href = result.url; return; }
    setError(result.error === "byok-already-owned"
      ? (zh ? "当前账户已拥有永久授权，可直接前往模型服务设置。" : "Your account already has lifetime access. Open model settings to continue.")
      : result.error === "purchase-already-started"
        ? (zh ? "已有结账正在进行，请完成或关闭原结账后稍后重试。" : "A checkout is already in progress. Complete it or try again after it expires.")
        : (zh ? "暂时无法打开结账，请稍后重试。" : "Checkout could not be opened. Please try again."));
  }
  return <section className={`byok-purchase${compact ? " is-compact" : ""}`} id="byok" aria-label={zh ? "BYOK 永久授权" : "BYOK lifetime access"}>
    <figure className="byok-purchase-art"><img src="/art/commerce/byok.webp" alt="" width="1200" height="1200" loading="lazy" /></figure>
    <div className="byok-purchase-copy">
    <div className="byok-purchase-head"><KeyRound size={20} aria-hidden="true" /><span>{zh ? "Greenroom 自选模型版" : "Greenroom BYOK Lifetime"}</span>{owned && <span className="byok-purchase-owned"><Check size={13} />{zh ? "已开通" : "Active"}</span>}</div>
    <h2>{zh ? "一次买断，用自己的模型持续准备" : "Your models. Your preparation. One purchase."}</h2>
    <p>{zh ? "在 Greenroom 持续运营期间，永久使用现有核心工作流的 BYOK 能力，连接你熟悉的模型服务商。" : "Lifetime BYOK access to existing core workflows while Greenroom operates. Connect the model providers you already use."}</p>
    <ul>
      <li>{zh ? "简历优化、岗位研究、模拟面试与面试辅助" : "Resume writing, job research, mock interviews and interview assistance"}</li>
      <li>{zh ? "模型费用直接向服务商支付，不消耗平台 Credits" : "Pay your model provider directly; no platform Credits for BYOK model calls"}</li>
      <li>{zh ? "托管模型、语音转写等平台服务按需另购" : "Hosted models, transcription and other platform services sold separately"}</li>
    </ul>
    <div className="byok-purchase-footer"><div className="byok-purchase-price"><strong>{price}</strong><span>{zh ? "一次购买，无自动续费" : "One payment. No renewal."}</span></div>
      {owned ? <Link className="byok-purchase-link" to="/app/settings/model">{zh ? "设置模型" : "Set up models"}<ArrowRight size={15} /></Link>
        : <Button variant="primary" trailing={<ArrowRight size={15} />} onClick={() => void buy()} loading={busy} disabled={!!account && (!ready || busy)}>{zh ? "买断 BYOK" : "Get lifetime BYOK"}</Button>}
    </div>
    <p className="byok-purchase-note">{zh ? "中国大陆 ¥68，其他地区 US$9.99，按地区独立定价。开通后 7 日内可申请退款，全额退款后撤销本单授权。" : "Mainland China: CNY 68. Elsewhere: US$9.99. Request a refund within 7 days of activation; a full refund revokes this license."}</p>
    {!owned && !ready && <p className="byok-purchase-note" role="status">{zh ? "此商品暂未开放结账。" : "Checkout for this product is not available yet."}</p>}
    {error && <p className="byok-purchase-error" role="alert">{error}</p>}
    </div>
  </section>;
}
