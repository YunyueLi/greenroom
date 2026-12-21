import type { ListenSource } from "./listen";

/** 外放会同时收进面试官和候选人的声音，不能用静音自动判断谁在说话。 */
export function isMixedSource(source: ListenSource): boolean {
  return source === "speaker";
}

export const PAUSE_PRESETS = [1000, 1600, 2200] as const;
export type PausePreset = (typeof PAUSE_PRESETS)[number];

export function isPausePreset(value: number): value is PausePreset {
  return PAUSE_PRESETS.includes(value as PausePreset);
}

export type TriggerMode = "manual" | "phrase" | "auto";

/**
 * 外放永远不执行自动静音触发。旧版本若在本机保存了 auto，也在这里安全降级；
 * 用户切回标签页或系统音频时，原来的自动偏好仍然可用。
 */
export function effectiveTriggerMode(source: ListenSource, preferred: TriggerMode): TriggerMode {
  if (isMixedSource(source)) return preferred === "auto" ? "phrase" : preferred;
  return preferred === "phrase" ? "auto" : preferred;
}

const PHRASES = {
  zh: ["让我想想", "我想想哈", "我想一下", "我思考一下"],
  en: ["let me think", "give me a moment", "let me consider that"],
} as const;

export function wakePhrases(lang: "zh" | "en"): readonly string[] {
  return PHRASES[lang];
}

export interface PhraseMatch {
  /** 同一句最终转写里，口令之前仍属于面试官问题的内容。 */
  before: string;
  phrase: string;
}

export type TranscriptRoute =
  | { kind: "candidate"; text: string }
  | { kind: "wake"; question: string; phrase: string }
  | { kind: "collect"; text: string };

/** “下一问”是一次受约束的状态迁移，不是任意按钮都能写回 collecting。 */
export function canStartNextTurn(input: {
  phase: "collecting" | "answering";
  busy: boolean;
  answerStatus?: "generating" | "ready" | "failed";
}): boolean {
  return input.phase === "answering" && !input.busy && input.answerStatus !== "generating";
}

/**
 * 一段最终转写只能走三条路之一。这个纯函数是外放安全边界：回答阶段不可能返回
 * collect，因而候选人话语没有机会进入问题缓冲。
 */
export function routeTranscript(input: {
  source: ListenSource;
  phase: "collecting" | "answering";
  mode: TriggerMode;
  pending: string;
  text: string;
  incremental: boolean;
  lang: "zh" | "en";
}): TranscriptRoute {
  const text = input.text.trim();
  if (isMixedSource(input.source) && input.phase === "answering") return { kind: "candidate", text };
  if (isMixedSource(input.source) && effectiveTriggerMode(input.source, input.mode) === "phrase") {
    const combined = `${input.pending}${input.incremental ? "" : " "}${text}`.trim();
    const hit = matchWakePhrase(combined, input.lang);
    if (hit) return { kind: "wake", question: hit.before, phrase: hit.phrase };
  }
  return { kind: "collect", text };
}

/** 找出口令并把它从问题中剥掉，避免模型收到“让我想想”这类候选人话语。 */
export function matchWakePhrase(text: string, lang: "zh" | "en"): PhraseMatch | null {
  const haystack = text.trim();
  const normalized = haystack.toLocaleLowerCase();
  let found: { at: number; phrase: string } | null = null;
  for (const phrase of wakePhrases(lang)) {
    const at = normalized.indexOf(phrase.toLocaleLowerCase());
    if (at >= 0 && (!found || at < found.at)) found = { at, phrase };
  }
  if (!found) return null;
  return {
    before: haystack.slice(0, found.at).replace(/[，,。.!！?？;；:\s]+$/u, "").trim(),
    phrase: found.phrase,
  };
}
