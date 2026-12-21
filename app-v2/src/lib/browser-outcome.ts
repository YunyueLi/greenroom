/* ============================================================================
   浏览器动作结果
   ----------------------------------------------------------------------------
   浏览器发回「click 已执行」只说明命令送到了页面，不说明用户想要的结果发生了。
   这里把每次观察压成稳定页面指纹，并在动作后重新观察，直到看见可验证的页面变化。

   设计基线：browser-use fac707cc（2026-08-26 读取）用 URL、交互元素和页面正文建立
   页面状态，并明确要求下一步先判断上一动作是否真的达到目标；重复动作但页面不变时换
   策略。Greenroom 不照搬它的开放式 Agent，而把这一层做成确定性工作流：模型可以建议
   动作，是否成功、是否重试、何时交给用户由产品代码判断。
   ============================================================================ */

import type { ExtObservation, ExtObsItem } from "./ext";

export interface BrowserPageFingerprint {
  url: string;
  title: string;
  login: boolean;
  fillable: number;
  notices: string;
  controls: string;
  content: string;
}

export interface BrowserActionOutcome {
  changed: boolean;
  observation: ExtObservation;
  evidence: string[];
}

export interface BrowserActionObservation {
  evidence: string[];
  before: ExtObservation;
  after: ExtObservation;
}

import { fnv1aHex } from "./hash";
const clean = (value: unknown): string => String(value ?? "").replace(/\s+/g, " ").trim();

/** 小而稳定的非加密散列，只用来比较相邻两次页面状态，不进入日志或持久化。 */
function hash(value: string): string {
  return fnv1aHex(value);
}

function controlShape(item: ExtObsItem): string {
  return [
    item.role,
    clean(item.name),
    clean(item.group),
    clean(item.context),
    clean(item.inputType),
    clean(item.autocomplete),
    clean(item.value),
    (item.options ?? []).map(clean).join("\u001f"),
    item.required === true ? "required" : "",
    item.disabled === true ? "disabled" : "",
    clean(item.risk),
    item.entrySafe === true ? "entry-safe" : "",
  ].join("\u001e");
}

export function browserPageFingerprint(observation: ExtObservation): BrowserPageFingerprint {
  return {
    url: clean(observation.url),
    title: clean(observation.title),
    login: observation.login === true,
    fillable: Number(observation.fillable) || 0,
    notices: [...new Set(observation.notice ?? [])].sort().join("|"),
    controls: hash((observation.items ?? []).map(controlShape).join("\u001d")),
    content: hash(clean(observation.text).slice(0, 12_000)),
  };
}

export function browserPageChangeEvidence(before: ExtObservation, after: ExtObservation): string[] {
  const a = browserPageFingerprint(before);
  const b = browserPageFingerprint(after);
  const evidence: string[] = [];
  if (a.url !== b.url) evidence.push("url");
  if (a.title !== b.title) evidence.push("title");
  if (a.login !== b.login) evidence.push("login");
  if (a.fillable !== b.fillable) evidence.push("fillable");
  if (a.notices !== b.notices) evidence.push("notice");
  if (a.controls !== b.controls) evidence.push("controls");
  if (a.content !== b.content) evidence.push("content");
  return evidence;
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted || ms <= 0) return resolve();
    const timer = globalThis.setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        globalThis.clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

/**
 * 动作后做有界复检。读取失败不会覆盖最后一份可靠观察；页面没有变化就明确回 false。
 * `content` 单独变化可能只是页面时钟或轮播，不能据此认定进入了申请表；必须同时看到
 * URL、标题、登录态、阻塞信号、可填数量或交互控件结构之一发生变化。
 */
export async function waitForBrowserActionOutcome(
  observe: () => Promise<ExtObservation>,
  before: ExtObservation,
  opts: { signal?: AbortSignal; delays?: number[]; accept?: (change: BrowserActionObservation) => boolean } = {}
): Promise<BrowserActionOutcome> {
  const delays = opts.delays ?? [0, 250, 650, 1_200, 2_000];
  let latest = before;
  for (const delay of delays) {
    await wait(delay, opts.signal);
    if (opts.signal?.aborted) break;
    try {
      latest = await observe();
    } catch {
      continue;
    }
    const evidence = browserPageChangeEvidence(before, latest);
    const meaningful = evidence.filter((kind) => kind !== "content");
    const accepted = opts.accept ? opts.accept({ evidence, before, after: latest }) : meaningful.length > 0;
    if (accepted) return { changed: true, observation: latest, evidence };
  }
  return { changed: false, observation: latest, evidence: browserPageChangeEvidence(before, latest) };
}
