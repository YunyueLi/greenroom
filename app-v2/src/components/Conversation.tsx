import { ConversationLayout, ConversationMessage } from "./ConversationView";
/* ============================================================================
   对话
   ----------------------------------------------------------------------------
   指挥台上那条线程。摆法不是凭感觉排的，照的是几处已经把这件事做对了的地方：

   · 结构照 assistant-ui 那套分件：滚动区（自动跟到底）、每条消息自己的动作条
     （复制 / 重答 / 改问）、不在底部时才出现的「回到最新」、线程列表折进标题栏。
   · 「这一轮做了什么」逐条留痕，读过什么、改过什么当场可见——Manus 把这条做成了
     一整块工作面板，这里只需要几行，因为产物本来就沉淀在别的屏。
   · 动过工作台的那一步自带撤销。研究里用户对 agent 最大的不安是「它替我做了什么
     我不知道、也收不回」（arXiv 2509.14528）。
   · 产物不留在对话里。建出来的机会只在这里留一张可点的卡，东西本身在管线和作战室。
   ============================================================================ */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Copy,
  Paperclip,
  Pencil,
  RotateCcw,
  Undo2,
  X,
} from "lucide-react";
import { GreenroomMark } from "./Brand";
import { Button } from "./primitives";
import { Prose } from "./Prose";
import { chatLinkPath } from "../lib/chat-links";
import { Composer } from "./Composer";
import { useLang } from "../i18n";
import { errTag, errText } from "../lib/err-text";
import { ApiError, retryable } from "../lib/api";
import { cancelRun } from "../lib/runs";
import { insertComposerText, richClipboardText } from "../lib/composer-input";
import {
  ask,
  recoverTurnReplayInput,
  reconcileRemoteTurn,
  truncateFromSafely,
  retryTurn,
  stopTurn,
  undoStep,
} from "../lib/agent";
import {
  patchStep,
  dropLinks,
  getChat,
  linksRemovedByUndo,
  pickAsk,
  reconcileInterruptedTurn,
  useCurrentThread,
  type ChatMsg,
  type ChatPlan,
  type ChatStep,
  type ChatThread,
  chatFileName,
} from "../data/chat";
import { useApp } from "./shell/app-context";

/** 钉住那一句时，它头顶留多少。太贴顶像被截断，太多又浪费一屏。 */
const PIN_GAP = 12;
/** 刷新后的自动观察以服务端终态为边界；组件卸载会停止本页观察，重新聚焦或联网会重启。 */

/* PR #189 以前，工具触发的岗位导入会先在原回复里留下写入步骤，再由旧活动桥追加一条
   “解析这份招聘信息”助手消息。数据本身要保留，但展示上应仍是一轮。只折叠上线时间前、
   紧跟机会写入且形状完全符合旧桥的记录；新活动不会命中这个时间边界。 */
const LEGACY_DETACHED_RUN_CUTOFF = Date.parse("2026-08-25T12:51:34Z");
const LEGACY_JOB_RUN_TITLE = /^(?:解析这份招聘信息|Read this job posting)(?:\s*·|$)/i;

function foldLegacyDetachedRuns(messages: readonly ChatMsg[]): ChatMsg[] {
  const visible: ChatMsg[] = [];
  for (const msg of messages) {
    const previous = visible[visible.length - 1];
    const legacyTime = Date.parse(msg.at);
    const previousWroteOpportunity = previous?.steps?.some(
      (step) => step.undo?.kind === "opp-add" || step.undo?.kind === "opp-patch",
    );
    const legacyRun =
      previous?.role === "assistant" &&
      msg.role === "assistant" &&
      Number.isFinite(legacyTime) &&
      legacyTime <= LEGACY_DETACHED_RUN_CUTOFF &&
      LEGACY_JOB_RUN_TITLE.test(msg.text.trim()) &&
      msg.state !== "running" &&
      !msg.ask &&
      !msg.plan &&
      !!msg.steps?.length &&
      msg.steps.every((step) => step.tool === "mail" && !step.undo && !step.runKey) &&
      !!previousWroteOpportunity;
    if (!legacyRun) {
      visible.push(msg);
      continue;
    }

    const links = [...(previous.links ?? []), ...(msg.links ?? [])].filter(
      (link, index, all) =>
        all.findIndex((item) => item.kind === link.kind && item.id === link.id && item.tab === link.tab) === index,
    );
    visible[visible.length - 1] = {
      ...previous,
      steps: [...(previous.steps ?? []), ...(msg.steps ?? [])],
      ...(links.length ? { links } : {}),
      ...(previous.error || msg.error ? { error: previous.error || msg.error } : {}),
      ...(previous.ms != null || msg.ms != null ? { ms: Math.max(previous.ms ?? 0, msg.ms ?? 0) } : {}),
    };
  }
  return visible;
}

/* ---- 一条消息 ----------------------------------------------------------------- */

/** 跑着的秒表。中英单位不同，所以单位从外面给。 */
function Elapsed({ unit }: { unit: string }) {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="num tnum">
      {s}
      {unit}
    </span>
  );
}

/**
 * 这一轮做了什么。
 *
 * 上一版是一行一个勾。勾是任务清单的语言（做完 / 没做完），而这里要说的是
 * 「工作发生过，按这个顺序」。所以改成一条竖线把几步串起来，线上是空心圆：
 * 走过的填实，正在走的那一个亮着，线自己在那一段往下淌——一眼看得出进行到哪儿。
 *
 * 三条规矩：
 *
 * · 头一行永远在，写清做了几件、用了多久。只报步骤不报耗时是这类界面最常见的
 *   一处偷懒——卡住的时候人看不出是卡在哪一步。
 * · 跑的时候展开（正在动的东西要看得见），跑完自动收起（结束后人只想看答案）。
 *   他手动点开的，就一直开着，不再自作主张收回去。
 * · 动过工作台的步骤仍然留在原位且随时可展开撤销，但完成后不强制摊开。Codex 的
 *   历史执行项也是完成即归档；把每次改动永久展开，会让结果淹没在过程里。
 */
function Trace({
  entries,
  ms,
  streaming,
  changesOnly,
  liveRunKey,
  onUndo,
}: {
  entries: { step: ChatStep; index: number }[];
  ms?: number;
  streaming?: boolean;
  changesOnly?: boolean;
  liveRunKey?: string;
  onUndo: (index: number) => void;
}) {
  const { t } = useLang();
  const steps = entries.map(({ step }) => step);
  /* null = 还没表过态，跟着这一轮的状态走；true/false = 他自己点过 */
  const [want, setWant] = useState<boolean | null>(null);
  const wasStreaming = useRef(!!streaming);
  const open = want ?? !!streaming;
  /* 收起时仍保留真改动与撤销；读取、推理和后台分析步骤退到摘要里。这样不牺牲
     可追责性，也不会让已完成的过程继续挤占结果。 */
  const shownEntries = open ? entries : entries.filter(({ step }) => !!step.undo);
  const secs = ms != null ? Math.max(1, Math.round(ms / 1000)) : null;

  /* 生成结束时统一回到收起态。运行中手动收起仍然有效；结束后再手动展开，
     就由用户自己控制，不再自动合上。 */
  useEffect(() => {
    if (wasStreaming.current && !streaming) setWant(null);
    wasStreaming.current = !!streaming;
  }, [streaming]);

  const stateKey = (state: ChatStep["state"]) =>
    state === "running"
      ? "trace_state_running"
      : state === "done"
        ? "trace_state_done"
        : state === "failed"
          ? "trace_state_failed"
          : "trace_state_missed";

  return (
    <div className={`chat-trace ${open ? "is-open" : ""} ${streaming ? "is-live" : ""}`}>
      <div className="chat-trace-headrow">
        <button
          className="chat-trace-h"
          aria-expanded={open}
          disabled={!steps.length}
          onClick={() => setWant(!open)}
        >
          <span className="chat-trace-caret-slot" aria-hidden>
            {steps.length ? <ChevronRight className="chat-trace-caret" size={12} /> : null}
          </span>
          <span className="chat-trace-t">
            {streaming ? (
              <>
                {t(steps.length ? "trace_working" : "chat_thinking")} <Elapsed unit={t("secs_unit")} />
              </>
            ) : changesOnly ? (
              t("trace_changes", { n: steps.length })
            ) : secs != null ? (
              t("trace_did_secs", { n: steps.length, s: secs })
            ) : (
              t("trace_did", { n: steps.length })
            )}
          </span>
        </button>
        {liveRunKey ? (
          <button className="chat-trace-stop" onClick={() => cancelRun(liveRunKey)}>
            <X size={11} /> {t("cancel")}
          </button>
        ) : null}
      </div>
      {shownEntries.length > 0 && (
        <ol className="chat-trace-list">
          {shownEntries.map(({ step: s, index }) => (
            <li key={index} className={`chat-trace-step is-${s.state}`}>
              <span className="chat-trace-dot" aria-hidden />
              <span className="chat-trace-row">
                <span className="chat-trace-label">
                  <span className="sr-only">{t(stateKey(s.state))}：</span>
                  {s.label}
                </span>
                {s.detail && <span className="chat-trace-detail truncate">{s.detail}</span>}
                {s.undo && !s.undone && !s.undoBlocked && (
                  <button className="chat-trace-undo" onClick={() => onUndo(index)}>
                    <Undo2 size={11} /> {t("chat_undo")}
                  </button>
                )}
                {s.undone && <span className="chat-trace-undone">{t("chat_undone")}</span>}
                {s.undoBlocked && <span className="chat-trace-undone">{t("chat_undo_blocked")}</span>}
              </span>
              {/* 改了简历原文这类工具：把换掉的那句和换上去的那句原样摆出来。他要核对的
                  恰好是这两行。理由另起一行并标明是助手的说法——它给的理由和已经发生的
                  事实不是一档东西。 */}
              {s.diff && (
                <span className="chat-trace-diff">
                  <span className="chat-diff-row is-before">
                    <span className="chat-diff-tag">{t("diff_before")}</span>
                    <span className="chat-diff-text">{s.diff.before}</span>
                  </span>
                  <span className="chat-diff-row is-after">
                    <span className="chat-diff-tag">{t("diff_after")}</span>
                    <span className="chat-diff-text">{s.diff.after || t("diff_removed")}</span>
                  </span>
                </span>
              )}
              {s.why && (
                <span className="chat-trace-diff">
                  <span className="chat-diff-row is-why">
                    <span className="chat-diff-tag">{t("diff_why")}</span>
                    <span className="chat-diff-text">{s.why}</span>
                  </span>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * 计划是接下来要做什么，不是已经发生过的工具记录。
 * 运行中默认展开，让用户随时看见目前进度；完成后只收成一行摘要，仍然常驻在回答上方。
 */
function Plan({ plan, streaming }: { plan: ChatPlan; streaming?: boolean }) {
  const { t } = useLang();
  const [want, setWant] = useState<boolean | null>(null);
  const wasStreaming = useRef(!!streaming);
  const open = want ?? !!streaming;
  const done = new Set(plan.done);
  const current = streaming ? plan.steps.findIndex((_, i) => !done.has(i)) : -1;

  useEffect(() => {
    if (wasStreaming.current && !streaming) setWant(null);
    wasStreaming.current = !!streaming;
  }, [streaming]);

  return (
    <div className={`chat-plan ${open ? "is-open" : ""}`}>
      <button className="chat-plan-h" aria-expanded={open} onClick={() => setWant(!open)}>
        <ChevronRight className="chat-plan-caret" size={12} aria-hidden />
        <span className="chat-plan-title">{t("chat_plan")}</span>
        <span className="chat-plan-progress num tnum">
          {done.size}/{plan.steps.length}
        </span>
      </button>
      {open ? (
        <ol className="chat-plan-list">
          {plan.steps.map((step, i) => {
            const complete = done.has(i);
            const active = i === current;
            return (
              <li key={i} className={`chat-plan-step ${complete ? "is-done" : ""} ${active ? "is-active" : ""}`}>
                <span className="chat-plan-mk" aria-hidden>
                  {complete ? <Check size={11} /> : <span className="chat-plan-dot" />}
                </span>
                <span>{step}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}

/* 就地改问的编辑框。照 ChatGPT：回车发送、Shift+回车换行、Esc 取消，
   高度跟着内容长，取消什么都不改。 */
function MsgEdit({
  text,
  onCancel,
  onSend,
  busy,
}: {
  text: string;
  onCancel: () => void;
  onSend: (v: string) => void;
  busy?: boolean;
}) {
  const { t } = useLang();
  const [val, setVal] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const grow = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 320) + "px";
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    grow();
    el.focus();
    /* 光标落在末尾，不全选——全选之后随手一个字就把原话冲掉了 */
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const send = () => {
    const v = val.trim();
    if (v) onSend(v);
  };
  return (
    <div className="chat-edit">
      <textarea
        ref={ref}
        className="chat-edit-in"
        value={val}
        disabled={busy}
        rows={1}
        onChange={(e) => {
          setVal(e.target.value);
          grow();
        }}
        onPaste={(e) => {
          const rich = richClipboardText(e.clipboardData.getData("text/html"));
          if (!rich) return;
          e.preventDefault();
          const target = e.currentTarget;
          const next = insertComposerText(val, rich, target.selectionStart, target.selectionEnd);
          setVal(next.text);
          requestAnimationFrame(() => {
            target.focus();
            target.setSelectionRange(next.caret, next.caret);
            grow();
          });
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="chat-edit-acts">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          {t("cancel")}
        </Button>
        <Button variant="primary" size="sm" onClick={send} disabled={busy || !val.trim()} aria-busy={busy}>
          {t("chat_edit_send")}
        </Button>
      </div>
    </div>
  );
}

function Turn({
  thread,
  msg,
  isLast,
  onRegen,
  onEdit,
  editing,
  onEditCancel,
  onEditSend,
  editBusy,
  onPick,
  regenBusy,
}: {
  thread: ChatThread;
  msg: ChatMsg;
  isLast: boolean;
  onRegen: () => void;
  onEdit: () => void;
  editing: boolean;
  onEditCancel: () => void;
  onEditSend: (text: string) => void;
  editBusy?: boolean;
  /** 他点了反问里的某个选项：当他这么答了一句 */
  onPick: (label: string) => void;
  regenBusy: boolean;
}) {
  const { t } = useLang();
  const { prefs } = useApp();
  const showTrace = prefs.showTrace;
  const turnRunning = msg.state === "running";
  const turnCanceling = msg.state === "canceling" || msg.cancelIntent?.state === "pending";
  const runLive = (msg.steps ?? []).some((step) => step.state === "running" && !!step.runKey);
  const liveRunKey = (msg.steps ?? []).find((step) => step.state === "running" && step.runKey)?.runKey;
  const traceEntries = (msg.steps ?? [])
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => !msg.plan || step.tool !== "plan" || !!step.undo || !!step.runKey)
    .filter(({ step }) => showTrace || !!step.undo || (runLive && !!step.runKey));
  const traceLive = turnRunning || runLive;
  const nav = useNavigate();
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<{ name: string; src: string } | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* 剪贴板被拦下：用户还能自己选中复制 */
    }
  };

  if (msg.role === "user") {
    /* 改问就在这条消息自己的位置上改（照 ChatGPT）。原来点一下就把这句连同它之后的
       全部删掉、把原文塞回底部输入框——人还没决定改什么，问题就先没了，也没法退回来，
       而且改的地方离它本来在的位置隔着半屏。 */
    if (editing) {
      return (
        <div className={`chat-turn is-me is-editing ${isLast ? "is-last" : ""}`} data-msg={msg.id}>
          <MsgEdit text={msg.text} onCancel={onEditCancel} onSend={onEditSend} busy={editBusy} />
        </div>
      );
    }
    const hasFiles = !!msg.files?.length;
    return (
      <ConversationMessage role="user" className={hasFiles ? "has-files" : ""} last={isLast} messageId={msg.id}>
        <div className="chat-me-content">
          {msg.files?.length ? (
            <div className={`chat-me-files ${msg.files.length > 1 ? "has-many" : ""}`}>
              {msg.files.map((f, i) => {
                const name = chatFileName(f);
                const thumbnail = typeof f === "string" ? "" : (f.thumbnail ?? "");
                return thumbnail ? (
                  <button
                    key={i}
                    className="chat-image-thumb"
                    type="button"
                    title={name}
                    aria-label={t("attach_preview", { name })}
                    onClick={() => setPreview({ name, src: thumbnail })}
                  >
                    <img src={thumbnail} alt={name} />
                  </button>
                ) : (
                  <span key={i} className="hc-attach-chip is-static">
                    <Paperclip size={12} />
                    <span className="truncate">{name}</span>
                  </span>
                );
              })}
            </div>
          ) : null}
          {msg.text.trim() ? (
            <div className="chat-me-body">
              <Prose text={msg.text} className="chat-me-text" lineClass="chat-line" />
            </div>
          ) : null}
        </div>
        {msg.text.trim() ? (
          <div className="chat-acts">
            <button className="chat-act" onClick={onEdit}>
              <Pencil size={12} /> {t("chat_edit")}
            </button>
          </div>
        ) : null}
        <Dialog.Root open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
          <Dialog.Portal>
            <Dialog.Overlay className="chat-image-overlay" />
            <Dialog.Content className="chat-image-viewer" aria-describedby={undefined}>
              <Dialog.Title className="sr-only">{preview?.name ?? t("attach_img_name")}</Dialog.Title>
              {preview ? <img src={preview.src} alt={preview.name} /> : null}
              <Dialog.Close className="chat-image-close" aria-label={t("close")}>
                <X size={17} />
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </ConversationMessage>
    );
  }

  /* 计划已经有自己的常驻区域，不再重复出现在工具记录里。计划工具本身没成功时没有
     msg.plan，那条失败记录仍然留在过程区，用户才看得见哪里没成。 */
  const showProcess = traceEntries.length > 0 || (showTrace && traceLive);
  return (
    <ConversationMessage
      role="assistant"
      last={isLast}
      messageId={msg.id}
      author={
        <>
          <GreenroomMark size={18} />
          <span className="chat-who-t">Greenroom</span>
        </>
      }
    >
      {/* 需要用户决定时，选择本身就是这一轮的主行动，必须先于执行记录。 */}
      {msg.ask ? (
        <div className="chat-ask">
          <div className="chat-ask-q">{msg.ask.question}</div>
          <div className="chat-ask-opts">
            {msg.ask.options.map((o) => (
              <button
                key={o.label}
                className={`chat-ask-opt ${msg.ask?.picked === o.label ? "is-picked" : ""}`}
                disabled={turnRunning || !!msg.ask?.picked}
                onClick={() => onPick(o.label)}
              >
                <span className="chat-ask-opt-l">{o.label}</span>
                {o.hint && <span className="chat-ask-opt-h">{o.hint}</span>}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* 正文持续增长时只会向下延伸，不再改写执行记录的位置。 */}
      {showProcess ? (
        <Trace
          entries={traceEntries}
          ms={msg.ms}
          streaming={traceLive}
          changesOnly={!showTrace}
          liveRunKey={liveRunKey}
          onUndo={(i) => {
            const u = msg.steps?.[i]?.undo;
            if (!u) return;
            if (!undoStep(u)) {
              patchStep(thread.id, msg.id, i, { undoBlocked: true });
              return;
            }
            patchStep(thread.id, msg.id, i, { undone: true });
            dropLinks(thread.id, msg.id, linksRemovedByUndo(u));
          }}
        />
      ) : null}

      {/* Plan 是任务承诺和当前进度，独立于“显示 AI 工作过程”偏好，始终留在正文上方。 */}
      {msg.plan?.steps.length ? <Plan plan={msg.plan} streaming={turnRunning} /> : null}

      {msg.text.trim() ? (
        <Prose
          text={msg.text}
          className={`chat-gr-text ${turnRunning ? "is-live" : ""}`}
          lineClass="chat-line"
          streaming={turnRunning}
        />
      ) : null}

      {/* 正文里说了「已经改好」，而这一轮一件写入工具都没调成，追问一次仍不动手。
          单独一条提示，不伪造成一条步骤——假步骤和这个问题本身是一类病。
          位置在正文与过程条之间，且不受「显示 AI 工作过程」那个开关管：
          关掉过程条的人更需要这一句，他连步骤区都看不到。 */}
      {msg.noWrite ? <p className="chat-nowrite">{t("chat_no_write")}</p> : null}
      {turnCanceling ? (
        <p className="chat-terminal">
          {t(msg.cancelIntent?.reason === "timeout" ? "chat_timeout_settling" : "chat_canceling")}
        </p>
      ) : msg.state === "canceled" && !msg.error ? (
        <p className="chat-terminal">{t("chat_canceled")}</p>
      ) : null}

      {msg.links?.length ? (
        <div className="chat-links">
          {msg.links.map((l) => (
            <button
              key={l.kind + l.id}
              className="chat-link"
              onClick={() => nav(chatLinkPath(l))}
            >
              <span className="chat-link-main">{l.label}</span>
              {l.sub && <span className="chat-link-sub">{l.sub}</span>}
              <ArrowRight size={12} />
            </button>
          ))}
        </div>
      ) : null}

      {msg.error && (
        <div className="chat-err" role="alert">
          <CircleAlert size={13} />
          <span className="grow">{errText(msg.error, t) || t("err_server")}</span>
          <button className="chat-act" onClick={onRegen} disabled={regenBusy || turnCanceling} aria-busy={regenBusy}>
            <RotateCcw size={12} /> {t("chat_retry")}
          </button>
        </div>
      )}

      {!turnRunning && !turnCanceling && !msg.error && msg.text.trim() && (
        <div className="chat-acts">
          <button className="chat-act" onClick={copy}>
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? t("copied") : t("copy_result")}
          </button>
          {isLast && (
            <button className="chat-act" onClick={onRegen} disabled={regenBusy} aria-busy={regenBusy}>
              <RotateCcw size={12} /> {t("chat_regen")}
            </button>
          )}
        </div>
      )}
    </ConversationMessage>
  );
}

/* ---- 整条对话 ---------------------------------------------------------------- */

export function Conversation({
  emptyState,
  emptyBelow,
  placeholder,
}: {
  /** 一句都还没说时摆在输入框上方的东西（招呼、日期这类） */
  emptyState?: React.ReactNode;
  /** 一句都还没说时摆在输入框下方的东西（几条能直接说出口的建议） */
  emptyBelow?: React.ReactNode;
  placeholder?: string;
} = {}) {
  const { t, lang } = useLang();
  const thread = useCurrentThread();
  const { setAskSeed } = useApp();
  const viewRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  /** 正在就地改的那条消息。null = 没有人在改。 */
  const [editId, setEditId] = useState<string | null>(null);
  const editInFlight = useRef<string | null>(null);
  const [editingSendingId, setEditingSendingId] = useState<string | null>(null);
  const recovering = useRef(new Set<string>());
  const regenInFlight = useRef<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [recoveryCycle, setRecoveryCycle] = useState(0);

  const msgs = foldLegacyDetachedRuns(thread?.msgs ?? []);
  const last = msgs[msgs.length - 1];
  const running = last?.state === "running";

  const interruptedKey = (thread?.msgs ?? [])
    .filter((msg) => msg.role === "assistant" && msg.state === "interrupted" && (msg.operationIds?.length || msg.userOperationId || msg.workflowId))
    .map((msg) => `${msg.turnId}:${msg.userOperationId || ""}:${msg.operationIds?.join(",") || `workflow:${msg.workflowId}`}`)
    .join("|");
  useEffect(() => {
    if (!thread || !interruptedKey) return;
    let canceled = false;
    for (const msg of thread.msgs) {
      if (
        msg.role !== "assistant"
        || msg.state !== "interrupted"
        || !msg.turnId
        || (!msg.operationIds?.length && !msg.userOperationId && !msg.workflowId)
      ) continue;
      if (recovering.current.has(msg.turnId)) continue;
      recovering.current.add(msg.turnId);
      void (async () => {
        try {
          let waitMs = 500;
          while (!canceled) {
            try {
              const result = await reconcileRemoteTurn(thread, msg, t, lang);
              if (result !== "pending") return;
            } catch (error) {
              if (error instanceof ApiError && !retryable(error.kind)) {
                reconcileInterruptedTurn(thread.id, msg.turnId!, "failed", "", errTag(error));
                return;
              }
              /* 网络抖动不创造终态；持久身份仍在，页面存续期间继续退避核对。 */
            }
            if (canceled) return;
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            waitMs = Math.min(10_000, Math.round(waitMs * 1.6));
          }
        } finally {
          recovering.current.delete(msg.turnId!);
        }
      })();
    }
    return () => { canceled = true; };
  }, [thread?.id, interruptedKey, recoveryCycle, t, lang]);

  useEffect(() => {
    const retryRecovery = () => {
      if (recovering.current.size === 0) setRecoveryCycle((cycle) => cycle + 1);
    };
    const retryVisible = () => {
      if (document.visibilityState === "visible") retryRecovery();
    };
    window.addEventListener("online", retryRecovery);
    window.addEventListener("focus", retryRecovery);
    document.addEventListener("visibilitychange", retryVisible);
    return () => {
      window.removeEventListener("online", retryRecovery);
      window.removeEventListener("focus", retryRecovery);
      document.removeEventListener("visibilitychange", retryVisible);
    };
  }, []);

  const len = msgs.length;
  const tailLen = last?.text.length ?? 0;
  const stepsLen = last?.steps?.length ?? 0;

  /* 发出去之后，把自己刚说的那句钉在视线上沿，回复在它下面整片空间里长出来。
     原来是一直贴底跟随：回复永远被挤在输入框上方那条缝里，人得追着字往下看，
     而最该被读的东西反倒离视线舒适区最远。ChatGPT 和 Codex 都是钉住这一句。

     钉住要靠一块会算的尾部留白：这一轮内容不够一屏时把它撑够，那条消息才滚得到顶；
     内容长过一屏之后这块自动归零，回到普通的滚动。不补这一块的话，短回复根本
     滚不上去，钉住就成了空话。 */
  const [tailH, setTailH] = useState(0);
  const tailRef = useRef(0);
  const lastUserId = useMemo(() => [...msgs].reverse().find((m) => m.role === "user")?.id, [msgs]);
  const pinned = useRef<string | null>(null);

  /* 换一条线程、或者这条线程被清空（「新对话」就是换一条空的）时，把这块留白归零。
     不归零的话它会留在空屏里：招呼被顶到最上面、输入框被压到最下面，中间空出一大片，
     而空屏本该是招呼、建议、输入框三样挨在一起竖着居中。

     这一段必须写在下面「钉住」那段之前——布局副作用按声明顺序执行，晚一步的话
     新线程第一次钉住会拿上一条线程的旧高度去算。 */
  const empty = msgs.length === 0;
  useLayoutEffect(() => {
    pinned.current = null;
    tailRef.current = 0;
    setTailH(0);
  }, [thread?.id, empty]);
  /* 只在「又说了一句话」的那一刻算一次，然后这一轮里不再动它。
     第一版把 tailH 同时放进依赖数组又在里面 setTailH：回复流式长出来时高度一直在
     变，两边互相追，React 判定更新不收敛，整屏掉进错误页（第二轮长回复必崩）。
     一轮只算一次也够用——垫块是独立元素，回复长出来会把它往下推，
     钉住的那句不动，正是要的效果。 */
  useLayoutEffect(() => {
    const el = viewRef.current;
    if (!el || !lastUserId || pinned.current === lastUserId) return;
    const node = el.querySelector<HTMLElement>(`[data-msg="${lastUserId}"]`);
    if (!node) return;
    pinned.current = lastUserId;
    const top = node.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    /* 这条消息往下的真实内容高度（扣掉上一轮垫的那块，不然越垫越高） */
    const below = el.scrollHeight - tailRef.current - top;
    const want = Math.max(0, el.clientHeight - below - PIN_GAP * 2);
    tailRef.current = want;
    setTailH(want);
    el.scrollTop = top - PIN_GAP;
    setAtBottom(true);
  }, [lastUserId]);

  /* 进来和换线程时直接落在最新一轮上。不做这一下，刷新回来停在对话顶部，
     要自己滚到底才看得到刚才那句答复。等一帧，让字排完再量高度。 */
  const tid = thread?.id;
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const f = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
      setAtBottom(true);
    });
    return () => cancelAnimationFrame(f);
  }, [tid]);

  const onScroll = () => {
    const el = viewRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  const toBottom = () => {
    const el = viewRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  };

  if (!thread) return null;

  /** 重答：把这条助手轮以后的都去掉，拿它前面那句用户话重跑 */
  const regen = async (msgId: string) => {
    if (regenInFlight.current) return;
    const i = msgs.findIndex((m) => m.id === msgId);
    if (i < 1) return;
    const q = msgs[i - 1];
    if (q.role !== "user") return;
    regenInFlight.current = msgId;
    setRegeneratingId(msgId);
    try {
      const originalTurnId = msgs[i].turnId;
      let currentThread = getChat().threads.find((item) => item.id === thread.id);
      let currentMsg = currentThread?.msgs.find(
        (item) => item.id === msgId || (!!originalTurnId && item.role === "assistant" && item.turnId === originalTurnId),
      );
      if (!currentThread || !currentMsg) return;
      if (currentMsg.state === "failed" && currentMsg.turnId) {
        await retryTurn(thread.id, currentMsg.turnId, t, lang);
        return;
      }
      try {
        if (
          currentMsg.state === "interrupted"
          && currentMsg.turnId
          && (currentMsg.operationIds?.length || currentMsg.userOperationId || currentMsg.workflowId)
        ) {
          const reconciled = await reconcileRemoteTurn(currentThread, currentMsg, t, lang);
          if (reconciled === "completed") return;
          currentThread = getChat().threads.find((item) => item.id === thread.id);
          currentMsg = currentThread?.msgs.find(
            (item) => item.id === msgId || (!!originalTurnId && item.role === "assistant" && item.turnId === originalTurnId),
          );
          if (!currentThread || !currentMsg) return;
          if (reconciled === "pending") return;
          if (currentMsg.state === "failed" && currentMsg.turnId) {
            await retryTurn(thread.id, currentMsg.turnId, t, lang);
            return;
          }
        }
      } catch {
        /* 对账的网络失败不能变成未处理 Promise，也不能删掉旧轮再发起新的收费操作。
           原有 interrupted 投影继续留在界面上，用户可在网络恢复后再次重试。 */
        return;
      }
      const latestThread = getChat().threads.find((item) => item.id === thread.id);
      const latestQuestion = latestThread?.msgs.find((item) => item.id === q.id);
      if (!latestQuestion || latestQuestion.role !== "user") return;
      const replay = originalTurnId
        ? await recoverTurnReplayInput(originalTurnId, latestQuestion.files)
        : { attachments: [], attachmentReads: {} };
      if (!replay || !await truncateFromSafely(thread.id, msgId)) return;
      await ask({
        threadId: thread.id,
        question: latestQuestion.text,
        t,
        lang,
        userMsgId: latestQuestion.id,
        attachments: replay.attachments,
        attachmentReads: replay.attachmentReads,
      });
    } finally {
      if (regenInFlight.current === msgId) regenInFlight.current = null;
      setRegeneratingId((current) => current === msgId ? null : current);
    }
  };

  /** 改问：只是把这条消息切成可编辑，什么都还没动。真正的替换在 editSend 里。 */
  /** 他点了反问里的某个选项：把选择固定住，然后当他这么答了一句。 */
  const pick = (msgId: string, label: string) => {
    if (!thread) return;
    pickAsk(thread.id, msgId, label);
    void ask({ threadId: thread.id, question: label, t, lang });
  };

  const editSend = async (msgId: string, text: string) => {
    if (editInFlight.current) return;
    editInFlight.current = msgId;
    setEditingSendingId(msgId);
    try {
      const current = getChat().threads.find((item) => item.id === thread.id)?.msgs
        .find((message) => message.id === msgId);
      if (!current || current.role !== "user") return;
      const replay = current.turnId
        ? await recoverTurnReplayInput(current.turnId, current.files)
        : { attachments: [], attachmentReads: {} };
      if (!replay || !await truncateFromSafely(thread.id, msgId)) return;
      setEditId(null);
      await ask({
        threadId: thread.id,
        question: text,
        t,
        lang,
        attachments: replay.attachments,
        attachmentReads: replay.attachmentReads,
      });
    } finally {
      if (editInFlight.current === msgId) editInFlight.current = null;
      setEditingSendingId((current) => current === msgId ? null : current);
    }
  };

  /* 桌面空屏将招呼与输入框放在视觉中心；手机空屏由首页样式复用完整对话布局，
     能力卡纵向展开，输入框保持在底部。两端使用同一个 Conversation，只调整信息层级。 */
  const blank = msgs.length === 0;

  return (
    <ConversationLayout
      blank={blank}
      viewRef={viewRef}
      onScroll={onScroll}
      below={emptyBelow}
      scrollControl={
        !atBottom && (
          <button className="chat-tobottom" aria-label={t("chat_to_bottom")} onClick={toBottom}>
            <ArrowDown size={14} />
          </button>
        )
      }
      dock={
        <Composer
          variant="dock"
          placeholder={placeholder ?? t("chat_dock_ph")}
          running={running}
          onStop={() => stopTurn(thread.id, last?.turnId)}
          onSent={toBottom}
          /* 输入框长高会挤掉上面的可视高度，滚动位置不动的话最后一句就被推出视野。
               人本来在底部就重新贴回底部；他自己翻上去看旧内容时不要动他。 */
          onGrow={() => {
            if (atBottom) toBottom();
          }}
        />
      }
    >
      {msgs.length === 0 && emptyState}
      {msgs.map((m, i) => (
        <Turn
          key={m.id}
          thread={thread}
          msg={m}
          isLast={i === msgs.length - 1}
          onRegen={() => void regen(m.id)}
          onEdit={() => setEditId(m.id)}
          editing={editId === m.id}
          onEditCancel={() => setEditId(null)}
          onEditSend={(text) => void editSend(m.id, text)}
          editBusy={editingSendingId === m.id}
          onPick={(label) => pick(m.id, label)}
          regenBusy={regeneratingId !== null}
        />
      ))}
      {/* 钉住那一句用的垫块。高度是算出来的，内容够长时是 0 */}
      {/* 一句都还没说时这块留白没有意义，而它一旦留下来就会把空屏撑开 */}
      {!empty && tailH > 0 && <div style={{ height: tailH }} aria-hidden />}
    </ConversationLayout>
  );
}
