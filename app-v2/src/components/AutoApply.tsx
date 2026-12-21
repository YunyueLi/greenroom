/* ============================================================================
   代填申请表：过程和那一屏「你自己看一眼」
   ----------------------------------------------------------------------------
   引擎在 lib/auto-apply.ts，这里只做两件事：把它跑到哪一步显示出来，以及填完之后
   把每一格摊开让人过目。

   为什么一定要有「过目」这一屏：投出去是不可撤销的。模型填的每一格都可能错——
   名字取错了、地点选了同名的另一个城市、某道自定义问题理解偏了。所以填完不是终点，
   摊开来给他看才是；他改一格就重填一格，最后由**他自己**在真页面上按提交。

   这一屏上刻意没有「提交」按钮，一颗都没有。不是没做，是不能有：扩展的命令白名单
   里根本没有点击，最后那一下只能发生在他自己手里。终点动作写的是「切到那一页」。
   ============================================================================ */

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Check, TriangleAlert, Loader2, Pencil, ArrowUpRight, ShieldCheck, RefreshCw } from "lucide-react";
import { useLang } from "../i18n";
import { useApp } from "./shell/app-context";
import { Button, Pill } from "./primitives";
import { ensureAutoApply, BLOCK_KEY, type ApplyRun, type ApplyState, type ApplyCell } from "../lib/auto-apply";
import { extAccess, extAskAccess, extInstallUrl } from "../lib/ext";
import { updateOpportunity } from "../data/store";
import { stageChange } from "./StageMenu";
import type { Opportunity } from "../data/types";
import "../styles/auto-apply.css";

/* 卡住的每一种说哪一句，见 lib/auto-apply.ts 的 BLOCK_KEY：对话里的代填工具用的
   是同一张表，两个门面对同一种卡住不能有两种说法。 */

const STAGE_KEY: Record<string, string> = {
  opening: "ap_s_opening",
  reading: "ap_s_reading",
  thinking: "ap_s_thinking",
  filling: "ap_s_filling",
  attaching: "ap_s_attaching",
};

const STEP_KEYS = ["ap_step_access", "ap_step_open", "ap_step_read", "ap_step_fill", "ap_step_review"];
type GrantPhase = "idle" | "opening" | "waiting" | "resuming" | "timeout";
type UserStepPhase = "idle" | "opening" | "waiting" | "checking" | "resuming" | "timeout";

function hiringHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

/** 一格。值可以就地改，改完重填那一格 */
function Cell({ c, onFix }: { c: ApplyCell; onFix: (n: number, v: string) => Promise<boolean> }) {
  const { t } = useLang();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.value);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(c.value), [c.value]);

  const save = async () => {
    setSaving(true);
    await onFix(c.n, draft);
    setSaving(false);
    setEditing(false);
  };

  return (
    <div className={`ap-cell is-${c.state}`}>
      <div className="ap-cell-l">
        <span className="ap-cell-label">{c.label}</span>
        {c.required && <span className="ap-cell-req">{t("ap_required")}</span>}
      </div>
      <div className="ap-cell-v">
        {editing ? (
          <div className="ap-edit">
            {/* 有选项的一律只让选，不让打字：打错一个字母就是 no-option，
                而他并不知道人家的选项原文长什么样 */}
            {c.options.length ? (
              <select className="ap-sel" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={c.label}>
                <option value="">{t("ap_pick_one")}</option>
                {c.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input className="ap-in" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={c.label} />
            )}
            <Button size="sm" variant="primary" disabled={saving} onClick={() => void save()}>
              {saving ? t("ap_filling_one") : t("ap_fill_again")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t("cancel")}
            </Button>
          </div>
        ) : (
          <>
            <span className="ap-cell-val">{c.value || <span className="faint">{t("ap_empty")}</span>}</span>
            <button className="ap-fix" onClick={() => setEditing(true)} aria-label={t("ap_change")}>
              <Pencil size={12} /> {t("ap_change")}
            </button>
          </>
        )}
        {/* 「这一格为什么填这个」。模型填的东西必须交代来处，不然他没法判断对不对 */}
        {!editing && c.why && <p className="ap-why">{c.why}</p>}
        {c.state === "failed" && c.reason && <p className="ap-bad">{t(c.reason)}</p>}
        {c.state === "skipped" && <p className="ap-bad">{c.reason ? t(c.reason) : t("ap_skipped")}</p>}
      </div>
    </div>
  );
}

export function AutoApplyDialog({
  o,
  open,
  onOpenChange,
}: {
  o: Opportunity;
  open: boolean;
  onOpenChange: (b: boolean) => void;
}) {
  const { t, lang } = useLang();
  const { toast } = useApp();
  const run = useRef<ApplyRun | null>(null);
  const offRun = useRef<(() => void) | null>(null);
  const grantTicket = useRef(0);
  const userStepTicket = useRef(0);
  const userStepChecking = useRef(false);
  const [s, setS] = useState<ApplyState | null>(null);
  const [grantPhase, setGrantPhase] = useState<GrantPhase>("idle");
  const [userStepPhase, setUserStepPhase] = useState<UserStepPhase>("idle");

  const attach = (next: ApplyRun) => {
    offRun.current?.();
    run.current = next;
    const state = next.state();
    setS(state);
    if (!(state.stage === "blocked" && state.blocks.some((b) => b === "account" || b === "captcha" || b === "page-stalled"))) {
      setUserStepPhase("idle");
    }
    offRun.current = next.subscribe(setS);
  };

  useEffect(() => {
    if (!open) return;
    /* 有在跑的就接管，没有才起。从对话里说「帮我投这条」时，工具已经把流程跑起来
       了，这一屏要显示的是**那一次**，不是另起一次。 */
    attach(ensureAutoApply(o));
    /* 只摘订阅，不取消。
       ----------------------------------------------------------------------
       原来这里写的是 `void r.cancel()`：收起这一屏等于把整次代填作废、把后台那一页
       关掉。配上模态遮罩，他在这几十秒里既不能去看别的，也不能收起来等——想干别的
       只有一条路，就是让这次代填白跑。
       现在收起只是收起：活动照跑，活动条上留着一行，随时点回来。真的不投由页脚
       那颗「取消」负责，它才会把后台那一页收掉。 */
    return () => {
      grantTicket.current++;
      userStepTicket.current++;
      offRun.current?.();
      offRun.current = null;
    };
  }, [open, o.id]);

  /**
   * 打开浏览器自己的授权页后轮询真实权限；一旦允许，自动创建新运行并接回当前面板。
   * 原来只开授权页，不再看权限，也不重启 blocked 的旧运行，用户只能回来手动停止、
   * 再点一次入口。轮询只问权限状态，不读任何网页，最长五分钟后如实给重试入口。
   */
  const grantAndResume = async () => {
    const ticket = ++grantTicket.current;
    setGrantPhase("opening");
    try {
      const asked = await extAskAccess();
      if (ticket !== grantTicket.current) return;
      setGrantPhase(asked.granted ? "resuming" : "waiting");
      const until = Date.now() + 5 * 60_000;
      while (Date.now() < until && ticket === grantTicket.current) {
        const access = await extAccess().catch(() => ({ granted: false }));
        if (access.granted) {
          setGrantPhase("resuming");
          attach(ensureAutoApply(o));
          setGrantPhase("idle");
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 800));
      }
      if (ticket === grantTicket.current) setGrantPhase("timeout");
    } catch {
      if (ticket === grantTicket.current) setGrantPhase("timeout");
    }
  };

  /** 不投了：停手，把我们开的那一页收掉，再关这一屏 */
  const cancelAll = async () => {
    userStepTicket.current++;
    await run.current?.cancel();
    run.current = null;
    onOpenChange(false);
  };

  /**
   * 招聘站登录/验证码完成后，只读检查原标签页；门消失了就把同一标签页交给新一轮继续。
   * 账号、密码、短信码从不进入 Greenroom，也不会因为检查而刷新或重开页面。
   */
  const checkUserStep = async (ticket: number, announce: boolean): Promise<boolean> => {
    if (ticket !== userStepTicket.current || userStepChecking.current) return false;
    userStepChecking.current = true;
    if (announce) setUserStepPhase("checking");
    try {
      const next = await run.current?.resumeAfterUserStep();
      if (ticket !== userStepTicket.current) return false;
      if (!next) {
        if (announce) setUserStepPhase("timeout");
        return false;
      }
      setUserStepPhase("resuming");
      attach(next);
      return true;
    } catch {
      if (ticket === userStepTicket.current && announce) setUserStepPhase("timeout");
      return false;
    } finally {
      userStepChecking.current = false;
    }
  };

  const openUserStep = async () => {
    const ticket = ++userStepTicket.current;
    setUserStepPhase("opening");
    try {
      /* 明确由用户触发后才把招聘页切到前台，不在后台任务中突然抢焦点。 */
      await run.current?.takeOver();
      if (ticket !== userStepTicket.current) return;
      setUserStepPhase("waiting");

      const until = Date.now() + 10 * 60_000;
      const onReturn = () => {
        if (document.visibilityState === "visible") void checkUserStep(ticket, false);
      };
      window.addEventListener("focus", onReturn);
      document.addEventListener("visibilitychange", onReturn);
      try {
        while (Date.now() < until && ticket === userStepTicket.current) {
          if (await checkUserStep(ticket, false)) return;
          await new Promise((resolve) => window.setTimeout(resolve, 1_500));
        }
        if (ticket === userStepTicket.current) setUserStepPhase("timeout");
      } finally {
        window.removeEventListener("focus", onReturn);
        document.removeEventListener("visibilitychange", onReturn);
      }
    } catch {
      if (ticket === userStepTicket.current) setUserStepPhase("timeout");
    }
  };

  const retryUserStep = () => {
    const ticket = ++userStepTicket.current;
    void checkUserStep(ticket, true);
  };

  const st = s?.stage ?? "idle";
  const busy = st === "opening" || st === "reading" || st === "thinking" || st === "filling" || st === "attaching";
  const cells = s?.cells ?? [];
  const left = s?.counts.left ?? 0;
  const noPermission = st === "blocked" && (s?.blocks ?? []).includes("no-permission");
  const accountBlocked = st === "blocked" && (s?.blocks ?? []).includes("account");
  const captchaBlocked = st === "blocked" && (s?.blocks ?? []).includes("captcha");
  const pageStalled = st === "blocked" && (s?.blocks ?? []).includes("page-stalled");
  const userStepBlock = accountBlocked ? "account" : captchaBlocked ? "captcha" : pageStalled ? "page-stalled" : "";
  const userStepTitle = userStepBlock === "account" ? "ap_account_h" : userStepBlock === "captcha" ? "ap_captcha_h" : "ap_entry_h";
  const userStepBody = userStepBlock === "account" ? "ap_account_body" : userStepBlock === "captcha" ? "ap_captcha_body" : "ap_entry_body";
  const userStepOpen = userStepBlock === "account" ? "ap_account_open" : userStepBlock === "captcha" ? "ap_captcha_open" : "ap_entry_open";
  const siteHost = hiringHost(s?.formUrl || s?.url || o.jobApplyUrl || o.url || "");
  const step = grantPhase !== "idle" || noPermission
    ? 0
    : userStepBlock
      ? 2
    : st === "opening"
      ? 1
      : st === "reading" || st === "thinking"
        ? 2
        : st === "filling" || st === "attaching"
          ? 3
          : st === "review" || st === "handed" || st === "submitted"
            ? 4
            : 0;
  const statusKey = (s?.blocks ?? []).includes("no-extension")
    ? "ap_state_disconnected"
    : grantPhase !== "idle" || noPermission
      ? "ap_state_waiting_access"
      : accountBlocked
        ? "ap_state_waiting_login"
        : captchaBlocked
          ? "ap_state_waiting_verification"
          : pageStalled
            ? "ap_state_waiting_you"
      : busy
        ? "ap_state_processing"
        : st === "review" || st === "handed"
          ? "ap_state_waiting_you"
          : st === "submitted"
            ? "ap_state_done"
            : st === "blocked" || st === "failed"
              ? "ap_state_failed"
              : "ap_state_processing";
  const statusTone = st === "submitted"
    ? "done"
    : st === "failed" || (st === "blocked" && !noPermission && !userStepBlock)
      ? "bad"
      : noPermission || userStepBlock || st === "review" || st === "handed"
        ? "wait"
        : "work";

  /**
   * 把那一页交到他手里。
   *
   * 这一步**不写「已投递」**。2026-08-21 之前写了，而那一刻表单还摆在屏幕上、提交键
   * 一次没被按过：产品说了一件没发生的事，举证责任落在用户身上——他得先发现产品报错
   * 了，才知道要去改。现在只记「填好交给你了」，这一屏留着问一句「投了没有」。
   *
   * 这一屏也不关。原来交接完就关掉，他答不了那一句，产品也就永远不知道结果。
   */
  const handOff = async () => {
    await run.current?.handOff();
    updateOpportunity(o.id, { handedAt: new Date().toISOString(), jobApplyUrl: s?.formUrl || s?.url || o.jobApplyUrl });
    toast(t("ap_handed"), { tone: "success" });
  };

  /** 他自己说投了。这是「已投递」的第一种依据。 */
  const confirmApplied = async (by: "user" | "page") => {
    /* 走 stageChange 那条路，不自己写 stage：时间线和「更新于」都在那里一起写。
       原来这一处绕开了它，于是管线上那一列会一直显示旧时间，时间线里也没有这一笔。 */
    stageChange(o, "applied", t, lang);
    updateOpportunity(o.id, { appliedBy: by });
    await run.current?.finish();
    toast(t(by === "page" ? "ap_submitted" : "ap_marked_applied"), { tone: "success" });
    onOpenChange(false);
  };

  /** 他说还没投。把「填好了」这个记号撤掉，回到没有结论的状态。 */
  const notYet = async () => {
    updateOpportunity(o.id, { handedAt: undefined });
    await run.current?.finish();
    onOpenChange(false);
  };

  return (
    /* 非模态：代填要跑几十秒，中途还可能撞上验证码要他自己去过。这段时间他得能去
       看简历、去改经历、去问对话一句。模态遮罩把这些全挡了。 */
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Dialog.Portal>
        <Dialog.Content
          className="dlg dlg-apply"
          aria-describedby={undefined}
          /* 非模态下 Radix 默认仍会在按 Esc、点外面时关闭。关闭现在等于「收起」，
             不伤这次运行，所以让它关；但焦点不要抢回触发按钮，他多半已经在看别处了。 */
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">{t("ap_title", { v: o.company })}</Dialog.Title>
            <span className={`ap-state is-${statusTone}`} role="status">{t(statusKey)}</span>
            <Dialog.Close className="dlg-x" aria-label={t("ap_minimize")}>
              <X size={16} />
            </Dialog.Close>
          </div>

          <div className="dlg-body ap-body">
            <ol className="ap-steps" aria-label={t("ap_progress")}>
              {STEP_KEYS.map((key, i) => (
                <li key={key} className={`${i < step || st === "submitted" ? "is-done" : ""} ${i === step && st !== "submitted" ? "is-now" : ""}`}>
                  <span>{i < step || st === "submitted" ? <Check size={11} /> : i + 1}</span>
                  {t(key)}
                </li>
              ))}
            </ol>
            {busy && (
              <p className="ap-stage" role="status" aria-live="polite">
                <Loader2 size={15} className="spin" />
                {t(STAGE_KEY[st] ?? "ap_s_opening")}
              </p>
            )}

            {/* 登录和人机验证是可恢复的人工步骤，不是失败。把第三方域名、凭据边界、
                保留进度和恢复方式一次说清；用户明确点击后才把招聘页切到前台。 */}
            {!!userStepBlock && (
              <section className="ap-user-step" aria-labelledby="ap-user-step-title">
                <div className="ap-user-step-main">
                  <span className="ap-user-step-icon" aria-hidden="true">
                    <ShieldCheck size={18} />
                  </span>
                  <div className="ap-user-step-copy">
                    <h3 id="ap-user-step-title">
                      {t(userStepTitle, { host: siteHost })}
                    </h3>
                    <code className="ap-site-host">{siteHost}</code>
                    <p>{t(userStepBody)}</p>
                  </div>
                </div>

                <div className="ap-user-step-actions">
                  {userStepPhase === "idle" ? (
                    <Button variant="primary" size="md" onClick={() => void openUserStep()}>
                      <ArrowUpRight size={15} />
                      {t(userStepOpen)}
                    </Button>
                  ) : userStepPhase === "opening" || userStepPhase === "resuming" ? (
                    <Button variant="primary" size="md" disabled>
                      <Loader2 size={15} className="spin" />
                      {t(userStepPhase === "resuming" ? "ap_userstep_resuming" : userStepOpen)}
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="md"
                      disabled={userStepPhase === "checking"}
                      onClick={retryUserStep}
                    >
                      {userStepPhase === "checking" ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                      {t("ap_userstep_check")}
                    </Button>
                  )}
                </div>

                {userStepPhase !== "idle" && (
                  <p
                    className={`ap-user-step-status${userStepPhase === "timeout" ? " is-timeout" : ""}`}
                    role="status"
                    aria-live="polite"
                  >
                    {t(
                      userStepPhase === "resuming"
                        ? "ap_userstep_resuming"
                        : userStepPhase === "timeout"
                          ? "ap_userstep_timeout"
                          : "ap_userstep_waiting"
                    )}
                  </p>
                )}
              </section>
            )}

            {/* 卡住：每一种说清是什么、下一步做什么。没装助手、没启用适配这两种
                最常见，各给一条能直接点过去的路 */}
            {st === "blocked" &&
              (s?.blocks ?? []).filter((b) => b !== "account" && b !== "captcha" && b !== "page-stalled").map((b) => (
                <div key={b} className="ap-block">
                  <TriangleAlert size={15} />
                  <span className="grow">{t(BLOCK_KEY[b] ?? "ap_b_noform")}</span>
                  {/* 缺扩展就在这儿给下载。把人支去设置里翻，等于让他中途下车 */}
                  {/* 装了但还没允许访问网页：给一颗按钮，助手自己开授权页，
                      他在那上面点一下就行。不要让他自己去浏览器设置里翻。 */}
                  {b === "no-permission" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={grantPhase === "opening" || grantPhase === "waiting" || grantPhase === "resuming"}
                      onClick={() => void grantAndResume()}
                    >
                      {t(grantPhase === "waiting" ? "ap_grant_waiting" : grantPhase === "resuming" ? "ap_grant_resuming" : grantPhase === "timeout" ? "ap_grant_retry" : "ap_grant")}
                    </Button>
                  )}
                  {(b === "no-extension" || b === "old-extension") && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        window.location.href = extInstallUrl();
                      }}
                    >
                      {t(b === "old-extension" ? "ap_update_ext" : "mod_get_ext")}
                    </Button>
                  )}
                </div>
              ))}

            {st === "failed" && (
              <div className="ap-block">
                <TriangleAlert size={15} />
                <span className="grow">{s?.error ? t(s.error) : t("ap_failed")}</span>
              </div>
            )}

            {grantPhase === "waiting" && <p className="ap-grant-note">{t("ap_grant_opened")}</p>}
            {grantPhase === "timeout" && <p className="ap-grant-note is-bad">{t("ap_grant_timeout")}</p>}

            {/* 交接之后：问一句投了没有。
                「已投递」这三个字必须有出处——他自己说的，或者那一页自己显示了提交
                成功。产品自己不猜。页面已经报了提交成功时，这里就只剩确认一下。 */}
            {(st === "handed" || st === "submitted") && (
              <div className={`ap-handed${st === "submitted" ? " is-sent" : ""}`}>
                <p className="ap-handed-h">{t(st === "submitted" ? "ap_page_sent" : "ap_handed_h")}</p>
                <p className="ap-handed-sub">{t(st === "submitted" ? "ap_page_sent_sub" : "ap_handed_ask")}</p>
                <div className="ap-handed-acts">
                  <Button variant="primary" size="md" onClick={() => void confirmApplied(st === "submitted" ? "page" : "user")}>
                    <Check size={15} /> {t("ap_handed_yes")}
                  </Button>
                  <Button variant="secondary" size="md" onClick={() => void notYet()}>
                    {t("ap_handed_no")}
                  </Button>
                </div>
              </div>
            )}

            {!!cells.length && (
              <>
                <div className="ap-count">
                  <strong>{t("ap_filled", { n: s?.counts.filled ?? 0, m: s?.counts.total ?? 0 })}</strong>
                  {left > 0 && <Pill tone="amber">{t("ap_left", { n: left })}</Pill>}
                </div>
                <div className="ap-cells">
                  {cells.map((c) => (
                    <Cell key={c.n} c={c} onFix={async (n, v) => (await run.current?.fillOne(n, v)) ?? false} />
                  ))}
                </div>
              </>
            )}

            {!!(s?.attachments ?? []).length && (
              <div className="ap-atts">
                {(s?.attachments ?? []).map((a) => (
                  <span key={a.n} className={`ap-att${a.ok ? " is-ok" : ""}`}>
                    {a.ok ? <Check size={13} /> : <TriangleAlert size={13} />}
                    {a.label}
                    {a.ok ? `　${a.name}` : `　${t(a.reason)}`}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="dlg-foot ap-foot">
            {/* 这里永远不会有「提交」。终点是把那一页交到他手里 */}
            {st !== "handed" && st !== "submitted" && <span className="ap-note">{t("ap_you_submit")}</span>}
            {/* 两颗分开，因为它们是两件事。原来只有一颗「取消」，而叉号做的又是同一
                件事——想先去干点别的，只能让这次代填作废。 */}
            <Button variant="ghost" size="md" onClick={() => onOpenChange(false)}>
              {t("ap_minimize")}
            </Button>
            <Button variant="ghost" size="md" onClick={() => void cancelAll()}>
              {t("ap_cancel_run")}
            </Button>
            {/* 只有真的有一页可以交给他时才让点。卡在「没装助手」上时那一页根本没开，
                点了只会报一个他看不懂的错——「还有几格要你自己填」是唯一一种
                卡住了但那一页确实开着的情况。 */}
            {!userStepBlock && st !== "handed" && st !== "submitted" && (
              <Button
                variant="primary"
                size="md"
                disabled={
                  st !== "review" &&
                  !(st === "blocked" && s?.tabId != null && (s?.blocks ?? []).some((b) => ["needs-you", "no-form", "timeout", "no-adapter"].includes(b)))
                }
                onClick={() => {
                  const manual = st === "blocked" && !(s?.blocks ?? []).includes("needs-you");
                  if (manual) {
                    void run.current?.takeOver();
                    toast(t("ap_take_over_hint"), { tone: "success" });
                  } else void handOff();
                }}
              >
                <ArrowUpRight size={15} /> {t(st === "blocked" && !(s?.blocks ?? []).includes("needs-you") ? "ap_take_over" : "ap_handoff")}
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
