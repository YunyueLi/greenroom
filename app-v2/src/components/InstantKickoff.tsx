import { useState } from "react";
import { ArrowRight, Check, ChevronDown, X } from "lucide-react";
import { currentResumeArtifact, getWorkspace, setResumeText } from "../data/store";
import { useLang } from "../i18n";
import { useApp } from "./shell/app-context";
import { Button } from "./primitives";

/**
 * 60-second Resume + Target JD instant kickoff strip on CommandHome.
 * Smoothly expands in place without replacing existing navigation or suggestions.
 */
export function InstantKickoff() {
  const { t, lang } = useLang();
  const { setAskSeed } = useApp();
  const existingResume = currentResumeArtifact(getWorkspace())?.text?.trim() ?? "";
  const [open, setOpen] = useState(false);
  const [replaceResume, setReplaceResume] = useState(!existingResume);
  const [resumeDraft, setResumeDraft] = useState("");
  const [jdDraft, setJdDraft] = useState("");

  const hasResume = !!existingResume || !!resumeDraft.trim();
  const canLaunch = hasResume && !!jdDraft.trim();

  const launch = () => {
    if (!canLaunch) return;
    if (resumeDraft.trim()) {
      setResumeText(resumeDraft.trim(), "import");
    }
    const jd = jdDraft.trim();
    const prompt =
      lang === "zh"
        ? `请基于我的简历和下方目标岗位，一次性完成：1）解析岗位并保存到机会管线；2）核对真实匹配度与短板；3）产出针对该岗位的简历改写建议与核心高频面试题。\n\n目标岗位：\n${jd}`
        : `Using my resume and the target role below, please: 1) parse and save this opportunity to my pipeline; 2) diagnose fit and real gaps; 3) prepare tailored resume suggestions and top 3 hard interview questions.\n\nTarget role:\n${jd}`;
    setAskSeed(prompt);
    setOpen(false);
    setJdDraft("");
  };

  if (!open) {
    return (
      <div className="kickoff-bar">
        <button type="button" className="kickoff-trigger" onClick={() => setOpen(true)}>
          <span className="kickoff-trigger-dot" aria-hidden="true" />
          <span className="kickoff-trigger-title">{t("kickoff_btn")}</span>
          <span className="kickoff-trigger-sub">{t("kickoff_sub")}</span>
          <ChevronDown size={14} className="kickoff-trigger-chev" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <section className="kickoff-card" aria-label={t("kickoff_btn")}>
      <div className="kickoff-head">
        <div className="kickoff-head-copy">
          <span className="kickoff-head-title">{t("kickoff_btn")}</span>
          <span className="kickoff-head-sub">{t("kickoff_sub")}</span>
        </div>
        <button
          type="button"
          className="kickoff-close"
          onClick={() => setOpen(false)}
          aria-label={t("close")}
        >
          <X size={15} />
        </button>
      </div>

      <div className="kickoff-grid">
        <div className="kickoff-pane">
          <div className="kickoff-label-row">
            <label htmlFor="kickoff-resume" className="kickoff-label">
              {t("kickoff_resume_l")}
            </label>
            {existingResume && (
              <button
                type="button"
                className="kickoff-toggle"
                onClick={() => setReplaceResume((v) => !v)}
              >
                {replaceResume ? t("kickoff_use_saved") : t("kickoff_replace")}
              </button>
            )}
          </div>
          {existingResume && !replaceResume ? (
            <div className="kickoff-saved">
              <span className="kickoff-saved-mark" aria-hidden="true">
                <Check size={12} strokeWidth={2.4} />
              </span>
              <span className="kickoff-saved-text">{t("kickoff_saved_ok")}</span>
            </div>
          ) : (
            <textarea
              id="kickoff-resume"
              className="kickoff-ta"
              rows={3}
              value={resumeDraft}
              onChange={(e) => setResumeDraft(e.target.value)}
              placeholder={t("kickoff_resume_ph")}
            />
          )}
        </div>

        <div className="kickoff-pane">
          <div className="kickoff-label-row">
            <label htmlFor="kickoff-jd" className="kickoff-label">
              {t("kickoff_jd_l")}
            </label>
          </div>
          <textarea
            id="kickoff-jd"
            className="kickoff-ta"
            rows={3}
            value={jdDraft}
            onChange={(e) => setJdDraft(e.target.value)}
            placeholder={t("kickoff_jd_ph")}
          />
        </div>
      </div>

      <div className="kickoff-foot">
        <span className="kickoff-hint">{t("kickoff_hint")}</span>
        <Button variant="primary" size="sm" trailing={<ArrowRight size={14} />} onClick={launch} disabled={!canLaunch}>
          {t("kickoff_go")}
        </Button>
      </div>
    </section>
  );
}
