import { useLang } from "../i18n";
import { FitRing } from "./primitives";
import type { FitGate, FitResult } from "../lib/resume-fit";
import "../styles/fit.css";

const GATE_KEY = {
  years: "rfit_gate_years",
  degree: "rfit_gate_degree",
  location: "rfit_gate_location",
} as const;
const GATE_STATE = {
  pass: "rfit_gate_pass",
  fail: "rfit_gate_fail",
  unknown: "rfit_gate_unknown",
} as const;

function Gates({ gates }: { gates: FitGate[] }) {
  const { t } = useLang();
  if (!gates.length) return null;
  return (
    <div className="rfit-gates">
      {gates.map((g) => (
        <span key={g.kind} className={`rfit-gate is-${g.state}`}>
          <span className="rfit-gate-k">{t(GATE_KEY[g.kind])}</span>
          <span className="rfit-gate-need">{g.need}</span>
          <span className="rfit-gate-s">{t(GATE_STATE[g.state])}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * 匹配度那一块，单独拎得出来。
 *
 * 主会话如果要把这个数摆到作战室的岗位卡上，用这个，不要只取 `fit.score` 自己画一个
 * 数字——那样又回到「一个光秃秃的百分比」了。
 */
export function FitSummary({ fit }: { fit: FitResult }) {
  const { t } = useLang();
  if (fit.score === null) {
    return (
      <div className="rfit-unknown">
        <div className="rfit-unknown-h">{t("rfit_unknown_h")}</div>
        <p className="rfit-unknown-d">{t("rfit_unknown_d")}</p>
      </div>
    );
  }
  const top = fit.gaps[0];
  return (
    <div className="rfit-sum">
      <div className="rfit-sum-head">
        <FitRing value={fit.score} size={56} />
        <div className="rfit-sum-side">
          <div className="rfit-basis">
            {t("rfit_basis", {
              n: fit.basis.n,
              a: fit.basis.nStrong,
              b: fit.basis.nPartial,
              c: fit.basis.nGap,
            })}
          </div>
          {fit.basis.cap && (
            <div className="rfit-cap">{t(fit.basis.cap === "must-gap" ? "rfit_cap_must" : "rfit_cap_gate")}</div>
          )}
          <div className="rfit-from">{t(fit.from === "reuse" ? "rfit_from_reuse" : "rfit_from_model")}</div>
        </div>
      </div>
      <Gates gates={fit.gates} />
      {/* 数字旁边永远摆着依据：最大的缺口一句话说清，下面再逐条摊开 */}
      {top && (
        <p className="rfit-top-gap">
          <span className="rfit-top-gap-l">{t("rfit_top_gap")}</span>
          {top.requirement}
        </p>
      )}
    </div>
  );
}
