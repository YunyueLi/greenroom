import "../../styles/commercialization.css";
import { useEffect, useState } from "react";
import { Link2, Share2 } from "lucide-react";
import { useLang } from "../../i18n";
import { useAccount } from "../../lib/auth";
import { commerceCopy } from "../../lib/commercialization-copy";
import { getReferralSummary, type ReferralSummary } from "../../lib/pay";

export function ReferralPanel({ hideHeading = false }: { hideHeading?: boolean } = {}) {
  const { lang } = useLang();
  const c = commerceCopy(lang);
  const account = useAccount();
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [loading, setLoading] = useState(!!account);
  const [notice, setNotice] = useState("");
  const defaultRewards = {
    experience: { invitee: 200, inviter: 100 },
    month: { invitee: 300, inviter: 300 },
    pass: { invitee: 500, inviter: 800 },
    annual: { invitee: 1_000, inviter: 1_500 },
  };
  const rewards = {
    experience: summary?.rules.rewards.experience ?? defaultRewards.experience,
    month: summary?.rules.rewards.month ?? defaultRewards.month,
    pass: summary?.rules.rewards.pass ?? defaultRewards.pass,
    annual: summary?.rules.rewards.annual ?? defaultRewards.annual,
  };
  const rewardRows = [
    { key: "experience", label: c.referralFirstTask, issued: c.referralTaskIssued },
    { key: "month", label: c.referralMonthPurchase, issued: c.referralPurchaseIssued },
    { key: "pass", label: c.referralPassPurchase, issued: c.referralPurchaseIssued },
    { key: "annual", label: c.referralAnnualPurchase, issued: c.referralPurchaseIssued },
  ] as const;

  useEffect(() => {
    let active = true;
    if (!account) {
      setSummary(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void getReferralSummary().then((value) => {
      if (!active) return;
      setSummary(value);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [account?.userId]);

  const copy = async () => {
    if (!summary?.share_url) return;
    try {
      await navigator.clipboard.writeText(summary.share_url);
      setNotice(c.copied);
    } catch {
      setNotice(c.copyFailed);
    }
  };

  const share = async () => {
    if (!summary?.share_url) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Greenroom", text: c.referralIntro, url: summary.share_url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copy();
  };

  return (
    <section className="cm-referral" aria-labelledby="cm-referral-title">
      <div className="cm-section-head">
        <div>
          <h3 id="cm-referral-title" className={hideHeading ? "sr-only" : undefined}>{c.referralTitle}</h3>
          <p>{c.referralIntro}</p>
        </div>
        {!hideHeading && <Share2 size={22} aria-hidden="true" />}
      </div>

      <section className="cm-referral-rewards" aria-labelledby="cm-referral-rewards-title">
        <h4 id="cm-referral-rewards-title">{c.referralRewardsTitle}</h4>
        <div className="cm-referral-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{c.referralRewardTrigger}</th>
                <th scope="col">{c.referralRewardInvitee}</th>
                <th scope="col">{c.referralRewardInviter}</th>
                <th scope="col">{c.referralRewardIssued}</th>
              </tr>
            </thead>
            <tbody>
              {rewardRows.map((row) => (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  <td data-label={c.referralRewardInvitee}>{rewards[row.key].invitee.toLocaleString()} Credits</td>
                  <td data-label={c.referralRewardInviter}>{rewards[row.key].inviter.toLocaleString()} Credits</td>
                  <td data-label={c.referralRewardIssued}>{row.issued}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="cm-smallprint">{c.referralRules}</p>
      </section>

      {!account ? (
        <p className="cm-referral-login">{c.referralLogin}</p>
      ) : loading ? (
        <p className="cm-muted" aria-busy="true">{lang === "zh" ? "正在生成邀请链接…" : "Creating your referral link…"}</p>
      ) : summary ? (
        <>
          <div className="cm-referral-link">
            <div>
              <span>{c.referralCode}</span>
              <strong>{summary.code}</strong>
            </div>
            <button className="cm-button" type="button" onClick={() => void copy()}>
              <Link2 size={15} /> {c.copyLink}
            </button>
            {typeof navigator !== "undefined" && "share" in navigator && (
              <button className="cm-button is-primary" type="button" onClick={() => void share()}>
                <Share2 size={15} /> {c.shareLink}
              </button>
            )}
          </div>
          <input className="cm-share-url" readOnly value={summary.share_url} aria-label={c.copyLink} onFocus={(event) => event.currentTarget.select()} />
          {notice && <p className="cm-notice" role="status">{notice}</p>}
          <dl className="cm-referral-stats">
            <div><dt>{c.referralAccepted}</dt><dd>{summary.referred.accepted}</dd></div>
            <div><dt>{c.referralExperienced}</dt><dd>{summary.referred.experienced}</dd></div>
            <div><dt>{c.referralEarned}</dt><dd>{summary.earned_credits.toLocaleString()}</dd></div>
          </dl>
        </>
      ) : (
        <p className="cm-error" role="alert">{c.offline}</p>
      )}
    </section>
  );
}
