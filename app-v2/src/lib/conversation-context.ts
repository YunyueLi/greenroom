import type { ChatMsg, ChatThread, ChatContextCheckpoint } from "../data/chat";
import type { AgentMsg } from "./gen";
import { stringifyCloudJson } from "./cloud-json";
import { chatLinkReference } from "./chat-links";

// Codex compact.rs: durable transcript, replaceable context checkpoint, recent turns.
// Budgets belong to Greenroom's existing model route; no vendor-specific compact endpoint.
export const CONTEXT_CHARS = 24_000;
const CONTEXT_MESSAGES = 40;
const RECENT_CHARS = 12_000;
const RECENT_MESSAGES = 20;
const BATCH_CHARS = 48_000;
export const SUMMARY_CHARS = 6_000;
export interface HistoryItem { id: string; turnId?: string; message: AgentMsg; applicationContext?: true }

export function conversationHistory(msgs: ChatMsg[], skipId: string): HistoryItem[] {
  const all = msgs.filter(
    (m) =>
      m.id !== skipId &&
      (m.text.trim() || m.steps?.length || m.files?.length || m.links?.length || m.ask || m.plan?.steps.length)
  );
  const keep = all.length && all[all.length - 1].role === "user" ? all.slice(0, -1) : all;
  const tail: HistoryItem[] = [];
  for (let i = keep.length - 1; i >= 0; i--) {
    const m = keep[i];
    /* 只记做成的那些不够。说了没做的那一轮 steps 是空的，历史里只剩一句
       「已经改好了」，没有任何东西说明它没发生；下一轮模型读到自己那句话，会推断
       「我改过了，是他没看到」，于是原样再说一遍——用户越催它越确信。
       做砸的（failed）同理：工具真跑了但失败，下一轮看起来也像什么都没发生。 */
    const steps = m.steps ?? [];
    const ok = steps.filter((s) => s.state === "done" && !s.undone);
    const bad = steps.filter((s) => s.state === "failed" || s.state === "missed" || s.state === "canceled");
    const lifecycle = m.role === "assistant" && m.state && m.state !== "completed"
      ? `本轮状态：${m.state}`
      : "";
    const undone = steps.filter(s => s.undone);
    const bits = [
      undone.length ? `已撤销：${undone.map(s => s.label).join("；")}` : "",
      ok.length ? `做过：${ok.map((s) => s.label + (s.detail ? `——${s.detail}` : "")).join("；")}` : "",
      bad.length ? `没做成：${bad.map((s) => s.label + (s.detail ? `——${s.detail}` : "")).join("；")}` : "",
      m.role === "assistant" && m.noWrite
        ? "这一轮你一件工具都没调，他的工作台没有任何改动——上面这段话里说「已经…好了」的部分并没有发生"
        : "",
      lifecycle,
    ].filter(Boolean);
    /* 原始材料属于这条会话。不能只留下文件名，让下一轮重新索取已保存的正文。
       长材料由下面统一的检查点预算管理，不在这里逐件静默截断。 */
    const files = m.files?.length
      ? m.files.map((file) => typeof file === "string" ? `附件：${file}`
        : `附件：${file.name}${file.text ? `\n${file.text}` : ""}`).join("\n\n")
      : "";
    const choice = m.ask
      ? [
          `询问过：${m.ask.question}`,
          m.ask.picked ? `用户选择：${m.ask.picked}` : "用户尚未选择",
        ].join("\n")
      : "";
    const plan = m.plan?.steps.length
      ? [
          "计划进度：",
          ...m.plan.steps.map((step, index) => `${index + 1}. [${m.plan?.done.includes(index) ? "已完成" : "待处理"}] ${step}`),
        ].join("\n")
      : "";
    const turnId = m.turnId ?? m.id;
    const rows: HistoryItem[] = [];
    const content = [m.text.trim(), files].filter(Boolean).join("\n");
    if (content) rows.push({ id: m.id, turnId, message: { role: m.role, content } });
    // Like Codex's contextual user messages, application state is context, not an
    // assistant reply. Reuse the existing checkpoint envelope; do not fabricate
    // historical tool calls when the transcript only retained their receipts.
    if (bits.length || m.links?.length || choice || plan) {
      rows.push({ id: `${m.id}:context`, turnId, applicationContext: true, message: { role: "user", content: JSON.stringify({
        conversation_checkpoint: {
          source_message_id: m.id,
          execution: bits.length ? bits : undefined,
          results: m.links?.length ? m.links.map(chatLinkReference).join("\n\n") : undefined,
          choice: choice || undefined,
          plan: plan || undefined,
        },
      }) } });
    }
    tail.unshift(...rows);
  }
  return tail;
}


export async function contextDigest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stringifyCloudJson(value));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function parseContextSummary(text: string): string {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || !("summary" in value)
    || typeof value.summary !== "string" || !value.summary.trim() || value.summary.length > SUMMARY_CHARS) {
    throw new Error("Invalid context checkpoint");
  }
  return value.summary.trim();
}

/** Application state is separate from, and newer than, authored conversation text. */
function modelMessages(items: HistoryItem[]): AgentMsg[] {
  return [...items.filter(item => !item.applicationContext), ...items.filter(item => item.applicationContext)]
    .map(item => item.message);
}

export interface CompactionInput { previous: string; messages: AgentMsg[] }
/** A checkpoint is derived data. Edits/undo/merge must validate against its exact source prefix. */
export async function prepareConversationContext(
  thread: ChatThread, skipId: string,
  opts: {
    signal: AbortSignal;
    compact: (input: CompactionInput, digest: string) => Promise<string>;
    save: (checkpoint: ChatContextCheckpoint) => Promise<void>;
  },
): Promise<AgentMsg[]> {
  const items = conversationHistory(thread.msgs, skipId);
  let covered = 0;
  let summary = "";
  const saved = thread.context;
  if (saved?.version === 1 && typeof saved.summary === "string" && saved.summary.trim() && saved.summary.length <= SUMMARY_CHARS) {
    const index = items.findIndex(item => item.id === saved.throughId);
    if (index >= 0 && await contextDigest(items.slice(0, index + 1)) === saved.digest) {
      covered = index + 1;
      summary = saved.summary;
    }
  }
  const size = (rows: HistoryItem[]) => rows.reduce((n, row) => n + row.message.content.length, 0);
  while (items.length - covered > CONTEXT_MESSAGES || size(items.slice(covered)) + summary.length > CONTEXT_CHARS) {
    opts.signal.throwIfAborted();
    // Preserve complete recent turns. The current user request is appended by the caller.
    let end = items.length;
    let recentSize = 0;
    while (end > covered) {
      let start = end - 1;
      while (start > covered && items[start].turnId && items[start - 1].turnId === items[start].turnId) start--;
      const nextSize = recentSize + size(items.slice(start, end));
      if (nextSize > RECENT_CHARS || items.length - start > RECENT_MESSAGES) break;
      recentSize = nextSize;
      end = start;
    }
    if (end === covered) break;
    // Old threads are folded in bounded batches; each successful checkpoint survives interruption.
    let batchEnd = covered;
    let chars = summary.length;
    while (batchEnd < end) {
      let groupEnd = batchEnd + 1;
      while (groupEnd < end && items[groupEnd].turnId === items[batchEnd].turnId) groupEnd++;
      const next = chars + JSON.stringify(items.slice(batchEnd, groupEnd).map(item => item.message)).length;
      if (next > BATCH_CHARS && batchEnd > covered) break;
      if (next > 300_000) throw new Error("Conversation message exceeds model input limit");
      chars = next;
      batchEnd = groupEnd;
    }
    if (batchEnd === covered) throw new Error("Conversation message exceeds context budget");
    const prefix = items.slice(0, batchEnd);
    const digest = await contextDigest(prefix);
    const nextSummary = parseContextSummary(await opts.compact({ previous: summary, messages: modelMessages(items.slice(covered, batchEnd)) }, digest));
    opts.signal.throwIfAborted();
    const checkpoint: ChatContextCheckpoint = {
      version: 1, throughId: prefix[prefix.length - 1].id, digest,
      summary: nextSummary, at: new Date().toISOString(),
    };
    await opts.save(checkpoint);
    covered = batchEnd;
    summary = nextSummary;
  }
  opts.signal.throwIfAborted();
  return [
    ...(summary ? [{ role: "user" as const, content: JSON.stringify({ conversation_checkpoint: summary }) }] : []),
    ...modelMessages(items.slice(covered)),
  ];
}
