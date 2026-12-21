/* ============================================================================
   匹配度与按岗位重排：一个面板，两件事
   ----------------------------------------------------------------------------
   两件事摆在一起是有道理的：匹配度算完，紧接着的问题就是「那我这份稿子该怎么改」，
   而重排是其中不需要动一个字、也不会出错的那一半。分成两个入口，等于让他为同一件
   事点两次。

   面板不自己判断任何东西——数从 `lib/resume-fit.ts` 来，顺序从 `lib/resume-reorder.ts`
   来，这里只管展示和收集他的决定。两条纪律：

   · **不许只渲染 `score`。** 一个光秃秃的 73% 没有用。有数字的地方一定同时有
     「哪几条对上了」「最大的缺口是什么」。
   · **重排的采纳与撤回是对称的。** 采纳前把当前这份稿子和当前收起的那几段整个存下来，
     撤回就是把它们原样送回去——不重新算一遍逆序，不依赖计划还在不在。

   样式在 styles/fit.css，由这个文件自己引进来：入口挂在哪一屏由主会话决定，
   组件不该要求它先去 main.tsx 加一行。
   ============================================================================ */
import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Check, CircleDot, CircleAlert, ArrowUp, ArrowDown, EyeOff, Undo2, Gauge } from "lucide-react";
import { useLang } from "../i18n";
import { Button, ErrorNote } from "./primitives";
import { errText } from "../lib/err-text";
import { assessFit, type FitJob, type FitLine, type FitResult } from "../lib/resume-fit";
import { startRun, useRun } from "../lib/runs";
import { applyReorder, planReorder, type ReorderTarget } from "../lib/resume-reorder";
import type { ResumeDoc } from "../lib/resume-doc";
import "../styles/fit.css";

import { FitSummary } from "./FitSummary";
export { FitSummary } from "./FitSummary";

const WEIGHT_KEY = {
  must: "rfit_w_must",
  strong: "rfit_w_strong",
  nice: "rfit_w_nice",
} as const;

function Line({ l }: { l: FitLine }) {
  const { t } = useLang();
  return (
    <li className={`rfit-line is-${l.status}`}>
      <span className="rfit-line-ico">
        {l.status === "strong" ? (
          <Check size={14} />
        ) : l.status === "partial" ? (
          <CircleDot size={14} />
        ) : (
          <CircleAlert size={14} />
        )}
      </span>
      <div className="rfit-line-main">
        <div className="rfit-line-t">
          <span className={`rfit-w is-${l.weight}`}>{t(WEIGHT_KEY[l.weight])}</span>
          {l.requirement}
        </div>
        {l.evidence && <div className="rfit-line-d">{l.evidence}</div>}
      </div>
    </li>
  );
}

export function ResumeFit({
  open,
  onOpenChange,
  job,
  resume,
  doc,
  hidden,
  onApply,
}: {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  /** 目标岗位。没选就只给一句话，不给一个算不出东西的按钮 */
  job: FitJob | null;
  resume: string;
  /** 当前这份结构化稿子。重排只在它上面做 */
  doc: ResumeDoc;
  /** 这一版已经收起来的条目指纹 */
  hidden: ReadonlySet<string>;
  /** 采纳或撤回时回写：新的稿子 + 新的「收起来」全集。没有它就只看不改 */
  onApply?: (doc: ResumeDoc, hiddenKeys: string[]) => void;
}) {
  const { t } = useLang();
  const [fit, setFit] = useState<FitResult | null>(null);
  const [err, setErr] = useState("");
  /* 采纳前的原样。撤回就是把它送回去——最省事的一条路，也是唯一不依赖
     「计划还在不在、稿子中间有没有被改过」的一条 */
  const [snap, setSnap] = useState<{ doc: ResumeDoc; hidden: string[] } | null>(null);

  const jobKey = job ? `${job.company}｜${job.role}` : "";
  /* 自动算过的那个岗位。没有它，一旦自动那一次失败（err 有值而 fit 仍是 null），
     下面那个 effect 会立刻再跑一次，然后再失败——一个看不见的死循环，在只花本地
     计算的复用路径上不明显，真发请求时会一直烧下去。 */
  const [autoDone, setAutoDone] = useState("");
  /* 换岗位就把上一个岗位的结果清掉。留着会让他对着 A 岗位的分看 B 岗位的缺口 */
  useEffect(() => {
    setFit(null);
    setErr("");
    setSnap(null);
    setAutoDone("");
  }, [jobKey]);

  /* 比对挂在活动层上，键跟着这个岗位走：同一个岗位不会同时跑两遍，而他切去别的屏
     再回来，还看得见它在跑、也停得掉。原来进行态只是组件里的 busy，调用处也没传
     signal，离开这一屏请求照跑、无人认领。
     注意 assessFit 有一条不花调用的近路（机会生成时已经逐条判过的直接算），那条
     几毫秒就回来，活动条上一闪而过是对的——它确实发生过。 */
  const fitKey = job ? `fit:${jobKey}` : null;
  const fitRun = useRun(fitKey);
  const busy = fitRun?.phase === "running";
  const run = useMemo(
    () =>
      (fresh = false) => {
        if (!job || !resume.trim() || busy) return;
        setErr("");
        startRun({
          key: `fit:${jobKey}`,
          kind: "fit",
          title: t("run_fit_title", {
            who: [job.company, job.role].filter(Boolean).join(" — ") || t("nav_opportunity"),
          }),
          steps: [t("run_fit_s1")],
          job: async (ctl) => {
            try {
              const r = await assessFit(job, resume, {
                fresh,
                signal: ctl.signal,
              });
              setFit(r);
              /* 分数可能是 null（材料不够判不出来），那时只说跑完了，不报一个假的数 */
              return r.score === null ? t("run_fit_done_nil") : t("run_fit_done", { n: r.score });
            } catch (e) {
              if (!ctl.signal.aborted) setErr(errText(e, t));
              throw e;
            }
          },
        });
      },
    [job, jobKey, resume, t, busy],
  );

  /* 这条机会生成时已经逐条判过的，打开就直接算——那条路不发请求、不花 credits，
     还让他等一次点击没有道理。只有要真问模型的才留一颗按钮。 */
  const canReuse = !!job?.requirements?.length;
  useEffect(() => {
    if (!open || !canReuse || autoDone === jobKey) return;
    setAutoDone(jobKey);
    void run();
  }, [open, canReuse, autoDone, jobKey, run]);

  const target = useMemo<ReorderTarget | null>(
    () =>
      job
        ? {
            role: job.role,
            company: job.company,
            jd: job.jd,
            requirements: job.requirements,
          }
        : null,
    [job],
  );
  const plan = useMemo(
    () => (target ? planReorder(doc, target, { alreadyHidden: hidden }) : null),
    [doc, target, hidden],
  );
  const notes = useMemo(() => (plan ? plan.notes.filter((n) => n.from !== n.to || n.hidden) : []), [plan]);

  const apply = () => {
    if (!plan || !onApply) return;
    setSnap({ doc, hidden: [...hidden] });
    onApply(applyReorder(doc, plan), [...new Set([...hidden, ...plan.hide])]);
  };
  const undo = () => {
    if (!snap || !onApply) return;
    onApply(snap.doc, snap.hidden);
    setSnap(null);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg rfit" aria-describedby={undefined}>
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">
              {t("rfit_title")}
              {job && <span className="rfit-job">{`${job.company}｜${job.role}`}</span>}
            </Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
          </div>

          <div className="dlg-body rfit-body">
            {!job ? (
              <p className="rfit-note">{t("rfit_pick_job")}</p>
            ) : !resume.trim() ? (
              <p className="rfit-note">{t("rfit_need_resume")}</p>
            ) : (
              <>
                <section className="rfit-sec">
                  {err && <ErrorNote text={err} onRetry={() => void run(true)} retryLabel={t("rfit_again")} />}
                  {!fit && !err && (
                    <div className="rfit-start">
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Gauge size={14} />}
                        onClick={() => run()}
                        disabled={busy}
                      >
                        {busy ? t("rfit_working") : t("rfit_run")}
                      </Button>
                      <span className="rfit-note">{t("rfit_run_hint")}</span>
                    </div>
                  )}
                  {fit && (
                    <>
                      <FitSummary fit={fit} />
                      {!!fit.hits.length && (
                        <>
                          <h3 className="rfit-h">{t("rfit_hits_h")}</h3>
                          <ul className="rfit-list">
                            {fit.hits.map((l, i) => (
                              <Line key={`h${i}`} l={l} />
                            ))}
                          </ul>
                        </>
                      )}
                      <h3 className="rfit-h">{t("rfit_gaps_h")}</h3>
                      {fit.gaps.length ? (
                        <ul className="rfit-list">
                          {fit.gaps.map((l, i) => (
                            <Line key={`g${i}`} l={l} />
                          ))}
                        </ul>
                      ) : (
                        <p className="rfit-note">{t("rfit_no_gap")}</p>
                      )}
                      {/* 复用已有判断的那条路是本地算的，重算没有意义；真问过模型的才给重来 */}
                      {fit.from === "model" && (
                        <button className="rfit-again" onClick={() => run(true)} disabled={busy}>
                          {busy ? t("rfit_working") : t("rfit_again")}
                        </button>
                      )}
                    </>
                  )}
                </section>

                <section className="rfit-sec">
                  <h3 className="rfit-h">{t("rfit_sort_h")}</h3>
                  <p className="rfit-note">{t("rfit_sort_lede")}</p>
                  {snap ? (
                    <div className="rfit-applied">
                      <span className="rfit-applied-t">
                        <Check size={14} />
                        {t("rfit_sort_done")}
                      </span>
                      <button className="rfit-again" onClick={undo}>
                        <Undo2 size={13} />
                        {t("rfit_sort_undo")}
                      </button>
                    </div>
                  ) : !plan || !plan.changed ? (
                    <p className="rfit-note">{t("rfit_sort_none")}</p>
                  ) : (
                    <>
                      <div className="rfit-sort-sum">
                        {t("rfit_sort_sum", {
                          n: plan.moved,
                          m: plan.hide.length,
                        })}
                      </div>
                      <ul className="rfit-moves">
                        {notes.map((n) => (
                          <li key={n.key} className={`rfit-move ${n.hidden ? "is-hide" : ""}`}>
                            <span className="rfit-move-ico">
                              {n.hidden ? (
                                <EyeOff size={13} />
                              ) : n.to < n.from ? (
                                <ArrowUp size={13} />
                              ) : (
                                <ArrowDown size={13} />
                              )}
                            </span>
                            <div className="rfit-move-main">
                              <div className="rfit-move-t">{n.head}</div>
                              <div className="rfit-move-d">
                                {n.hidden
                                  ? t("rfit_no_hit")
                                  : n.hits.length
                                    ? t("rfit_hits_label") + "　" + n.hits.join("、")
                                    : t("rfit_no_hit")}
                              </div>
                            </div>
                            <span className="rfit-move-delta">
                              {n.hidden
                                ? t("rfit_will_hide")
                                : n.to < n.from
                                  ? t("rfit_moved_up", { n: n.from - n.to })
                                  : t("rfit_moved_down", { n: n.to - n.from })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {onApply && (
                        <Button variant="primary" size="sm" onClick={apply}>
                          {t("rfit_sort_apply")}
                        </Button>
                      )}
                    </>
                  )}
                </section>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
