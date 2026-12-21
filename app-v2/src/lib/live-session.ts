import { ApiError, answerStream, getBackend, type AnswerInput, type HostedOperationRef } from "./api";
import type { Opportunity } from "../data/types";

/* ============================================================================
   实时提词的真实会话
   ----------------------------------------------------------------------------
   后端 /api/answer 的提示词是从一个真在用的自建提词器里长出来的，规则很具体：
   第一行必须是 `【这么起】` 加一句能立刻念出口的缓冲话（不超过 25 字，先讲出去
   争取思考时间），之后分点给骨架、关键词加粗。还带一套快捷指令——用户当场打
   「追问」「怎么接」「短」「深」，模型按上一条回答做调整。

   这一屏的答案卡是四段：一句话 / 现在说 / 追问再说 / 反问回去。前两段正好对上
   【这么起】和分点。后两段在后端那边本来就是「用户打个指令再要一次」，所以做成
   两个按钮，比静态摆在卡上更贴近它真实的用法。

   「有据 88%」这类置信度后端不产出，不编——真按钮真内容，没有的就不显示。
   ============================================================================ */

export type Turn = { role: "user" | "assistant"; content: string };

/** 后端的快捷指令，原样发过去即可（它们是提示词里约定的用户输入，不是我们发明的） */
export const SHORTCUTS = {
  pushed: "追问",
  askBack: "怎么接",
  shorter: "短",
  deeper: "深",
} as const;

export interface LiveCtx {
  opp: Opportunity | null;
  candidateName: string;
  /**
   * 逐字稿全文（这条机会下 kind==="prep" 的轮次正文）。
   *
   * 这里曾经塞的是 opp.jd。服务端把这个槽位标成「逐字稿知识库（你回答的唯一事实
   * 来源）」，于是模型把招聘要求当成他的经历复述出来——一个字都不是真的，而反编造
   * 红线还写着「只能用逐字稿里出现过的」，等于反过来授权它照 JD 编一份履历。
   * 岗位描述另有 jd 字段，两者不能混。
   */
  transcript?: string;
  /** 简历全文。有针对这条机会的定制版就用定制版 */
  resume?: string;
  /** 经历库：可当场说出口的事实与数字，每个数字带出处 */
  stories?: string;
  /** 岗位描述。是对方的要求，不是他的经历——服务端会照这个口径说明 */
  jd?: string;
  /** 岗位调研与预测问题 */
  intel?: string;
  /**
   * 这一轮是哪种面试（初筛 / R1 / R2 / 多对一）。设置屏上本来就让人选，选完却没人用。
   * 后端契约不能改，所以并进 personaName 一起交过去——它就是「在面哪一场」的上下文。
   */
  round?: string;
}

function wsOf(ctx: LiveCtx): AnswerInput["ws"] {
  const who = ctx.opp ? `${ctx.opp.company} — ${ctx.opp.role}` : "";
  const persona = [who, ctx.round].filter(Boolean).join(" — ");
  return {
    candidateName: ctx.candidateName || undefined,
    personaName: persona || undefined,
    transcript: ctx.transcript || undefined,
    resume: ctx.resume || undefined,
    stories: ctx.stories || undefined,
    jd: ctx.jd || undefined,
    intel: ctx.intel || undefined,
  };
}

/** 问一句，流式回。question 也可以是上面那几个快捷指令。 */
export async function ask(
  question: string,
  ctx: LiveCtx,
  history: Turn[],
  onDelta: (s: string) => void,
  signal?: AbortSignal,
  detail: "brief" | "deep" = "brief",
  operation?: Partial<HostedOperationRef>,
): Promise<string> {
  let full = "";
  for await (const chunk of answerStream({ question, detail, history, ws: wsOf(ctx) }, signal, operation)) {
    full += chunk;
    onDelta(chunk);
  }
  const answer = full.trim();
  /* 服务端契约是「成功流至少交付一段正文」。空串不是一种答案，更不能让界面把这一轮
     标成 ready 并锁住“下一问”。这里是最后一道不变量断言，不重试、不伪造内容。 */
  if (!answer) throw new ApiError("bad-reply", "empty live answer");
  return answer;
}

/* ---- 解析回答 --------------------------------------------------------------- */

export interface ParsedAnswer {
  /** 【这么起】后面那句，能立刻念出口的 */
  opener: string;
  /** 分点骨架，保留 **加粗** 标记由界面渲染 */
  points: string[];
  /** 一句都没分出来时的兜底原文 */
  raw: string;
  /** 模型判定只是寒暄或噪音，回了「（继续听…）」 */
  listening: boolean;
}

const BULLET = /^\s*(?:[-*•]|\d+[.、)])\s+/;

export function parseAnswer(text: string): ParsedAnswer {
  const raw = text.trim();
  const listening = /^（继续听/.test(raw) || /^\(still listening/i.test(raw);
  const lines = raw.split("\n");
  let opener = "";
  const points: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (!l) continue;
    const m = l.match(/^【这么起】\s*(.*)$/);
    if (m) {
      opener = m[1].trim();
      continue;
    }
    if (BULLET.test(l)) {
      points.push(l.replace(BULLET, "").trim());
      continue;
    }
    // 既不是标记行也不是分点：还在流里、或模型没分点。第一段当开场，其余归入分点
    if (!opener && points.length === 0) opener = l;
    else points.push(l);
  }
  return { opener, points, raw, listening };
}

/** 把 **加粗** 拆成片段，交给界面渲染成 <strong>；不引 Markdown 库 */
export function boldParts(s: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out.length ? out : [{ text: s, bold: false }];
}
