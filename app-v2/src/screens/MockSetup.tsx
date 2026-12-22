import "../styles/interview-setup.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, Layers, Hash, MessageSquare, Flame, Play, RotateCcw, ArrowRight, Mic, FileText } from "lucide-react";
import { useWorkspace } from "../data/demo-i18n";
import { useResumeText, useTailored } from "../data/store";
import { useLang } from "../i18n";
import { Button, EmptyState, Segmented } from "../components/primitives";
import { WebpImage } from "../components/WebpImage";
import { useApp } from "../components/shell/app-context";
import { startPrep } from "../lib/prep-run";
import { startParse } from "../lib/parse-run";
import {
  InterviewOpportunityPicker,
  OpportunityReadinessPanel,
  type OpportunityReadinessActions,
} from "../components/InterviewOpportunityPicker";
import {
  firstReadyOpportunity,
  opportunityPool,
  opportunityReadiness,
  type OpportunityReadiness,
} from "../lib/opportunity-readiness";
import type { Opportunity, RoundEntry } from "../data/types";

type Persona = "behavioral" | "technical" | "stress" | "case";
type Mode = "text" | "voice";
type Len = "quick" | "standard" | "full";
type Focus = "structure" | "specifics" | "delivery" | "pressure";

const FOCI: { id: Focus; icon: ReactNode }[] = [
  { id: "structure", icon: <Layers size={15} /> },
  { id: "specifics", icon: <Hash size={15} /> },
  { id: "delivery", icon: <MessageSquare size={15} /> },
  { id: "pressure", icon: <Flame size={15} /> },
];

/* Read the local practice history (written by MockRoom on debrief). Practice is a
   loop you come back to, so the setup leads with progress, not a flight plan. */
function readProgress() {
  try {
    const runs = parseInt(localStorage.getItem("gr_mock_runs") ?? "", 10);
    const last = parseInt(localStorage.getItem("gr_mock_last") ?? "", 10);
    if (Number.isFinite(runs) && runs > 0) return { runs, last: Number.isFinite(last) ? last : null };
  } catch {
    /* ignore */
  }
  return null;
}

/* 题量三挡各自会出多少题。 */
function countFor(len: Len, pool: number) {
  return len === "quick" ? Math.min(3, pool) : len === "standard" ? Math.min(5, pool) : pool;
}

/* ============================================================================
   模拟练习：他有空的时候安排的一场练习。
   ----------------------------------------------------------------------------
   这一屏和实战助手（LiveSetup）合并过一次，现在拆回来了，别再并回去。
   合并的理由是「两屏是同构的两张配置壳，合成一个入口，进来只回答练习还是上场」。
   那个理由只看了版式，没看处境：练习是有空的时候安排的，实战助手是真面试开始前
   几分钟才打开的。合并之后，后一种情形进来先落在「练习」上，还得先切一下开关——
   在最不该添麻烦的时刻添了一道麻烦。两件事的紧迫程度差这么远，就不该共用一个入口。

   目标只有一个：**让他真的开始练**，一个决定之内进场。挑哪一场、练几道、盯什么
   重点都有默认，什么都不动也能开始。

   §屏上的题数只有一个来源
   -----------------------
   这一屏原来印着两种题数：机会行右边写「8 题」（这条机会一共攒了几道预测题），底部
   发车条写「5 道题」（这一场实际会问几道）。两个数指的不是一件事，摆在同一屏上读起来
   就是自相矛盾——1440 上实测同时出现七个不同的数。
   现在权威来源只有一个：**发车条上的「这一场问几道」**（`mw_sum_len`，也就是
   `countFor` 算出来的 total，正是 start() 交给面试间的那个 count）。机会行上那个
   库存数去掉了：它是「攒了多少」，不是「这一场练多少」，而人在这一屏要的是后者。
   往这一屏再加题数之前先想清楚加的是哪一种，check-room 的「题数只有一个数」在拦。

   §核心配置直接可见
   -----------------
   重点与作答方式决定反馈口径，属于这场练习的主信息，不藏进折叠。四项都有推荐默认值，
   所以用户仍然可以不做额外决定直接开始；直接展示的价值是让默认透明、调整一步可达，
   而不是先用摘要转述一次，再要求用户展开才能操作。
   ============================================================================ */

interface Plan {
  pool: Opportunity[];
  opp: Opportunity;
  oppId: string;
  setOppId: (id: string) => void;
  persona: Persona;
  setPersona: (p: Persona) => void;
  mode: Mode;
  setMode: (m: Mode) => void;
  len: Len;
  setLen: (l: Len) => void;
  focus: Focus[];
  toggleFocus: (f: Focus) => void;
  total: number;
  estMin: number;
  progress: { runs: number; last: number | null } | null;
  readiness: OpportunityReadiness;
  readinessFor: (opportunity: Opportunity) => OpportunityReadiness;
  readinessActions: OpportunityReadinessActions;
  lastReport?: { opportunity: Opportunity; round: RoundEntry };
  start: () => void;
  openLastReport: () => void;
}

export function MockSetup() {
  const nav = useNavigate();
  const loc = useLocation();
  const { t } = useLang();
  const { opportunities } = useWorkspace();
  const resumeText = useResumeText();
  const tailored = useTailored();
  const { setAiOpen, toast } = useApp();
  const materials = { resumeText, tailored };
  /* 与简历工作室、实战助手共用同一批未关闭机会。是否能开始由材料完整度决定，
     不再通过“有没有题”把机会静默藏掉。 */
  const pool = opportunityPool(opportunities);
  const navState = loc.state as {
    oppId?: string;
    mockIssue?: string;
    persona?: Persona;
    mode?: Mode;
    count?: number;
    focus?: Focus[];
  } | null;
  const incoming = navState?.oppId;
  const issueShown = useRef(false);
  useEffect(() => {
    if (!["missing-session", "return-to-setup"].includes(navState?.mockIssue ?? "") || issueShown.current) return;
    issueShown.current = true;
    toast(t(navState?.mockIssue === "return-to-setup" ? "mock_return_to_setup" : "mock_room_unavailable"), { tone: "error" });
  }, [navState?.mockIssue, t, toast]);
  const initial =
    (incoming && pool.find((o) => o.id === incoming)) || firstReadyOpportunity(opportunities, materials, "mock");
  const [oppId, setOppId] = useState(initial?.id ?? "");
  const [persona, setPersona] = useState<Persona>(
    navState?.persona && ["behavioral", "technical", "stress", "case"].includes(navState.persona)
      ? navState.persona
      : "behavioral",
  );
  const [mode, setMode] = useState<Mode>(navState?.mode === "voice" ? "voice" : "text");
  const [len, setLen] = useState<Len>(
    navState?.count ? (navState.count <= 3 ? "quick" : navState.count <= 5 ? "standard" : "full") : "standard",
  );
  const [focus, setFocus] = useState<Focus[]>(
    Array.isArray(navState?.focus)
      ? navState.focus.filter((f) => FOCI.some((item) => item.id === f)).slice(0, 2)
      : ["structure"],
  );
  const progress = readProgress();
  const lastReport = opportunities
    .flatMap((opportunity) =>
      opportunity.rounds.filter((round) => round.kind === "mock").map((round) => ({ opportunity, round })),
    )
    .sort((a, b) => (Date.parse(b.round.date) || 0) - (Date.parse(a.round.date) || 0))[0];

  const opp = pool.find((o) => o.id === oppId) ?? pool[0];
  const readinessFor = (opportunity: Opportunity) => opportunityReadiness(opportunity, materials, "mock");
  const readiness = opp ? readinessFor(opp) : null;
  const total = opp ? countFor(len, opp.questions.length) : 0;
  const estMin = Math.max(6, total * 3);

  // Pick up to two focus areas — your coach watches these especially closely.
  const toggleFocus = (f: Focus) =>
    setFocus((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : cur.length >= 2 ? [cur[1], f] : [...cur, f]));

  function start() {
    if (!opp || !readiness?.canStart) return;
    nav("/app/mock/room", { state: { oppId: opp.id, persona, mode, count: total, focus, startNow: true } });
  }

  if (!opp) {
    const noOpps = opportunities.length === 0;
    return (
      <div className="page live-setup mock-warm is-empty-stage">
        <div className="ls-wrap">
          <EmptyState
            art="/art/empty-interview.png"
            artWebp="/art/empty-interview.webp"
            title={t(noOpps ? "mock_no_opp_h" : "mock_no_q")}
            sub={noOpps ? t("mock_no_opp_sub") : undefined}
            action={
              <Button variant="primary" size="md" onClick={() => nav("/app/pipeline", { state: { addOpen: true } })}>
                {t("add_role")}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const plan: Plan = {
    pool,
    opp,
    oppId: opp.id,
    setOppId,
    persona,
    setPersona,
    mode,
    setMode,
    len,
    setLen,
    focus,
    toggleFocus,
    total,
    estMin,
    progress,
    lastReport,
    start,
    readiness: readiness!,
    readinessFor,
    readinessActions: {
      resume: () => nav("/app/studio"),
      jd: () => nav(`/app/pipeline?edit=${encodeURIComponent(opp.id)}`),
      analysis: () => {
        startParse(opp, t, setAiOpen);
      },
      questions: () => {
        startPrep(opp, t, setAiOpen);
      },
    },
    openLastReport: () => {
      if (lastReport) nav(`/app/opportunity/${lastReport.opportunity.id}?tab=debrief`);
    },
  };

  return <MockSetupView plan={plan} />;
}

function MockSetupView({ plan }: { plan: Plan }) {
  const { t } = useLang();
  const { total, estMin, progress } = plan;
  return (
    <div className="page live-setup mock-warm">
      <div className="ls-wrap">
        <div className="ls-grid">
          <div className="ls-main">
            <section className="ls-block mw-pick">
              <h2 className="mw-h">{t("mw_pick")}</h2>
              <InterviewOpportunityPicker
                opportunities={plan.pool}
                value={plan.oppId}
                onChange={plan.setOppId}
                ariaLabel={t("mw_pick")}
                readiness={plan.readinessFor}
              />
              <OpportunityReadinessPanel readiness={plan.readiness} actions={plan.readinessActions} />
            </section>

            {/* 重点与作答方式决定这场练习的反馈口径，属于主流程，不藏进折叠。
                用户进来即可看见默认值，也能直接调整，不多付出一次展开操作。 */}
            <section className="ls-block mw-config">
              <h2 className="mw-h">{t("mw_tune")}</h2>
              <div className="mw-tune">
                <div>
                  <h2 className="mw-h">
                    {t("mw_focus_h")} <span className="mw-h-sub faint">{t("mw_focus_sub")}</span>
                  </h2>
                  <div className="mw-focus">
                    {FOCI.map((f) => (
                      <button
                        key={f.id}
                        aria-pressed={plan.focus.includes(f.id)}
                        className={`mw-chip ${plan.focus.includes(f.id) ? "is-on" : ""}`}
                        onClick={() => plan.toggleFocus(f.id)}
                      >
                        {f.icon} {t("focus_" + f.id)}
                        {plan.focus.includes(f.id) && <Check size={13} className="mw-chip-check" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mw-settings">
                    <div className="mw-set">
                      <span className="mw-set-l">{t("mock_persona")}</span>
                      <Segmented
                        ariaLabel={t("mock_persona")}
                        size="sm"
                        value={plan.persona}
                        onChange={plan.setPersona}
                        options={[
                          { value: "behavioral", label: t("persona_behavioral") },
                          { value: "technical", label: t("persona_technical") },
                          { value: "stress", label: t("persona_stress") },
                          { value: "case", label: t("persona_case") },
                        ]}
                      />
                    </div>
                    <div className="mw-set">
                      <span className="mw-set-l">{t("mock_mode")}</span>
                      <Segmented
                        ariaLabel={t("mock_mode")}
                        size="sm"
                        value={plan.mode}
                        onChange={plan.setMode}
                        options={[
                          { value: "text", label: t("mode_text") },
                          { value: "voice", label: t("mode_voice") },
                        ]}
                      />
                    </div>
                    <div className="mw-set">
                      <span className="mw-set-l">{t("mock_length")}</span>
                      <Segmented
                        ariaLabel={t("mock_length")}
                        size="sm"
                        value={plan.len}
                        onChange={plan.setLen}
                        options={[
                          { value: "quick", label: t("len_quick") },
                          { value: "standard", label: t("len_standard") },
                          { value: "full", label: t("len_full") },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <aside className="ls-side">
            <div className="ls-safety">
              <div className="ls-safety-h">
                <Mic size={16} />
                {t("mock_guide_title")}
              </div>
              <p>{t("mock_guide_intro")}</p>
              <WebpImage
                className="ls-second-art"
                webp="/art/empty-interview.webp"
                fallback="/art/empty-interview.png"
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <p>{t("mock_guide_voice")}</p>
            </div>
            <div className="ls-safety">
              <div className="ls-safety-h">
                <FileText size={16} />
                {t("mock_guide_report_title")}
              </div>
              <p>{t("mock_guide_report")}</p>
            </div>
            {progress && progress.last != null && (
              <p className="mw-recap">
                <RotateCcw size={14} />
                {t("mw_recap_line", { s: progress.last })}
              </p>
            )}

            {plan.lastReport && (
              <button className="mw-last-report" onClick={plan.openLastReport}>
                <span className="mw-last-report-k faint">{t("mock_last_report")}</span>
                <span className="mw-last-report-main">
                  <b>{plan.lastReport.round.title}</b>
                  <span className="faint">
                    {t("mock_last_for", {
                      co: plan.lastReport.opportunity.company,
                      role: plan.lastReport.opportunity.role,
                    })}
                  </span>
                </span>
                <span className="mw-last-report-open">
                  {t("mock_open_report")} <ArrowRight size={14} />
                </span>
              </button>
            )}
          </aside>
        </div>
        <div className="ls-launch mw-launch">
          <div className="mw-go-meta">
            <span className="mw-go-len">{t("mw_sum_len", { n: total, min: estMin })}</span>
            <span className="mw-go-sub faint">{t("mw_report_promise")}</span>
          </div>
          <Button
            variant="primary"
            size="lg"
            icon={<Play size={17} />}
            onClick={plan.start}
            disabled={!plan.readiness.canStart}
          >
            {t("mw_start")}
          </Button>
        </div>
      </div>
    </div>
  );
}
