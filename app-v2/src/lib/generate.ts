/* ============================================================================
   贴一段招聘信息 → 一条准备好的机会
   ----------------------------------------------------------------------------
   在这之前「新建机会」只是把公司名、岗位名、原文三样存下来，契合度是 0，要求、
   预测问题、调研全是空的——界面上一整套结构等着填，没人填。这里把它填上。

   分两次调用，不是一次要完：
     第一次只做抽取——从原文里把公司、岗位、地点、薪资、硬性要求拆出来。这一步
     不许带判断，温度压到最低，错了后面全错。
     第二次做判断——拿着抽取结果和简历，逐条比对、算契合度、预测会被问什么。

   分开还有个好处：抽取快，几秒就能把公司名和岗位名回填到界面上，用户看得见进展，
   而不是对着一个转圈等半分钟。

   **预测题和调研不在这里出。** 它们原来和逐条判断挤在同一次调用里，占掉那一步一半
   的输出量（判断那一步实测两千 token，拆掉之后一千出头），而托管方那一档每秒只出
   三十到六十个字——等于每个人建机会都要为「可能不看的两块内容」多等二十秒。现在它们
   归 lib/prep-run.ts，点开「面试」或「调研」那一栏时才跑，一次出齐两块。

   反编造这条和逐字稿一脉相承：原文里没有的薪资、地点、团队规模一律留空，宁可
   界面上是空的，也不能让人拿一个编出来的数字去面试。
   ============================================================================ */

import { genJson } from "./gen";
import {
  ApiError,
  beginHostedUserOperation,
  childHostedOperation,
  completeHostedUserOperation,
  createHostedOperation,
  type HostedOperationRef,
} from "./api";
import { resumeDigest, updateOpportunity, companyMark, getWorkspace } from "../data/store";
import type { Opportunity, RequirementMatch, PredictedQuestion, ResearchItem, FitFactor } from "../data/types";
import { errTag } from "./err-text";

/* ---- 第一步：抽取 ------------------------------------------------------------ */

export interface Extracted {
  company: string;
  role: string;
  location: string;
  remote: string;
  comp: string;
  team: string;
  tags: string[];
  requirements: { requirement: string; weight: "must" | "strong" | "nice" }[];
}


/* ---- 第二步：判断 ------------------------------------------------------------ */

export interface Judged {
  fit: number;
  fitFactors: FitFactor[];
  requirements: RequirementMatch[];
  risk: { level: "low" | "medium" | "high"; label: string };
  nextAction: { label: string; verb: string; agentic?: boolean };
}

/* ---- 按需那一步：预测题与调研 ------------------------------------------------ */

export interface Prepped {
  questions: PredictedQuestion[];
  research: ResearchItem[];
}


/* ---- 组装 ------------------------------------------------------------------- */

export type Step = "extract" | "judge" | "done";

export interface GenerateInput {
  /** 招聘信息原文 */
  jd: string;
  /** 岗位链接，有就记下来 */
  url?: string;
  /** 用户自己补的背景（内推人、听说的情况） */
  notes?: string;
  /** 用户已经填了的，抽取结果不覆盖 */
  company?: string;
  role?: string;
  /** 招聘系统适配器已确认的地点，优先于模型再抽取。 */
  location?: string;
  /** 判断开始时冻结的候选人材料及其成品身份；晚到结果据此显示为过期而非当前分。 */
  resume?: string;
  resumeArtifactId?: string | null;
}

/* 两步的 requirements 是同名不同物：抽取阶段只有「要求 + 权重」，判断阶段多了命中
   情况和佐证。成品取后者，前者已经并进去了。 */
export interface Generated extends Omit<Extracted, "requirements">, Judged {
  jd: string;
  url?: string;
}

/**
 * 跑完两步，返回可以直接铺进机会里的全套内容。
 * onStep 每进一步喊一声，界面拿去显示进度；抽取完会把公司名和岗位名先回传。
 */
export async function generate(
  input: GenerateInput,
  onStep: (step: Step, partial?: Partial<Extracted>) => void,
  signal?: AbortSignal,
  suppliedOperation?: HostedOperationRef,
): Promise<Generated> {
  const jd = input.jd.trim();
  /* 说给用户听的那句话在字典里（err_jd_short），这里只标类型 */
  if (jd.length < 40) throw new ApiError("jd-too-short", "jd shorter than 40 chars");

  onStep("extract");
  /* 抽取和判断是同一次“解析岗位”，不是两次可分别扣费的用户动作。调用方没有带
     Agent 父身份时也先建一个父操作，再为两个模型请求派生稳定子身份。 */
  const operation = suppliedOperation ?? createHostedOperation("jd-generate");
  if (!suppliedOperation) await beginHostedUserOperation(operation, "jd", undefined, signal);
  const head = [input.company && `公司：${input.company}`, input.role && `岗位：${input.role}`, input.url && `链接：${input.url}`]
    .filter(Boolean)
    .join("\n");
  const extractOperation = childHostedOperation(operation, "extract");
  const ex = await genJson<Extracted>("jd.extract", { head: head ? head + "\n\n" : "", jd }, {
    signal,
    timeoutMs: 90_000,
    ...extractOperation,
  });

  // 用户手填的优先：他知道自己在投哪家，模型从原文里认出来的可能是招聘平台的名字
  const extracted: Extracted = {
    company: (input.company || ex.company || "").trim(),
    role: (input.role || ex.role || "").trim(),
    location: (input.location || ex.location || "").trim(),
    remote: (ex.remote || "").trim(),
    comp: (ex.comp || "").trim(),
    team: (ex.team || "").trim(),
    tags: Array.isArray(ex.tags) ? ex.tags.filter(Boolean).slice(0, 6) : [],
    requirements: Array.isArray(ex.requirements) ? ex.requirements.filter((r) => r?.requirement) : [],
  };
  /* 文本粘贴、链接取回和图片识别最后都会走到这里。两项身份字段缺任一项都停止，
     不让不同入口各自用一套宽松规则，把「空公司 · 空岗位」落成正式机会。 */
  if (!extracted.company || !extracted.role) {
    throw new ApiError("jd-identity-missing", "company or role could not be confirmed");
  }
  onStep("judge", extracted);

  const judgeOperation = childHostedOperation(operation, "judge");
  const jd_judged = await genJson<Judged>("jd.judge", { brief: buildBrief(extracted, jd, input.notes, input.resume) }, {
    signal,
    timeoutMs: 180_000,
    ...judgeOperation,
  });

  onStep("done");
  if (!suppliedOperation) await completeHostedUserOperation(operation, signal);
  return { ...extracted, ...normalizeJudged(jd_judged, extracted), jd, url: input.url };
}

/**
 * 给模型看的那份材料。判断那一步（jd.judge）和按需出题那一步（jd.prep）共用。
 *
 * 共用不是为了省几行：两边看的材料一旦不一样，出来的东西就对不上——预测题里冒出
 * 逐条判断里没有的要求，或者调研引用了判断时没给过的薪资。这是同一次面试的两半。
 */
export function buildBrief(ex: Extracted, jd: string, notes?: string, frozenResume?: string): string {
  const resume = frozenResume ?? resumeDigest();
  const reqList = ex.requirements.map((r, i) => `${i + 1}. [${r.weight}] ${r.requirement}`).join("\n");
  return [
    `# 岗位\n${ex.company} — ${ex.role}`,
    ex.location && `地点：${ex.location}`,
    ex.comp && `薪资：${ex.comp}`,
    `\n# 岗位要求\n${reqList || "（没抽出结构化要求，直接看下面原文）"}`,
    `\n# 招聘信息原文\n${jd.slice(0, 6000)}`,
    notes?.trim() && `\n# 候选人补充的背景\n${notes.trim()}`,
    `\n# 候选人材料\n${resume || "（候选人还没提供简历或经历——所有要求一律判 gap，并在 research 里第一条提醒他先补材料）"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** 模型偶尔会漏字段、给出界面渲染不了的值。这里兜住，缺的就当没有，不让页面崩。 */
function normalizeJudged(j: Partial<Judged>, ex: Extracted): Judged {
  const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const weights = new Map(ex.requirements.map((r) => [r.requirement, r.weight]));
  return {
    fit: clamp(j.fit),
    fitFactors: (Array.isArray(j.fitFactors) ? j.fitFactors : [])
      .filter((f) => f?.label)
      .map((f) => ({ label: String(f.label), score: clamp(f.score), note: String(f.note ?? "") })),
    requirements: (Array.isArray(j.requirements) ? j.requirements : [])
      .filter((r) => r?.requirement)
      .map((r) => ({
        requirement: String(r.requirement),
        weight: (["must", "strong", "nice"].includes(r.weight) ? r.weight : weights.get(r.requirement) ?? "strong") as RequirementMatch["weight"],
        status: (["strong", "partial", "gap"].includes(r.status) ? r.status : "partial") as RequirementMatch["status"],
        evidence: r.evidence ? String(r.evidence) : undefined,
      })),
    risk: {
      level: (["low", "medium", "high"].includes(j.risk?.level ?? "") ? j.risk!.level : "medium") as "low" | "medium" | "high",
      label: String(j.risk?.label ?? ""),
    },
    nextAction: {
      label: String(j.nextAction?.label ?? ""),
      verb: String(j.nextAction?.verb ?? ""),
      agentic: j.nextAction?.agentic === true,
    },
  };
}

/** 出预测题和调研。点开那两栏时才跑，一次出齐两块。 */
export async function generatePrep(brief: string, signal?: AbortSignal): Promise<Prepped> {
  const raw = await genJson<Partial<Prepped>>("jd.prep", { brief }, { signal, timeoutMs: 180_000 });
  const generatedOn = new Date().toISOString().slice(0, 10);
  return {
    questions: (Array.isArray(raw.questions) ? raw.questions : [])
      .filter((q) => q?.q)
      .map((q) => ({
        q: String(q.q),
        why: String(q.why ?? ""),
        depth: (["warm-up", "core", "senior"].includes(q.depth as string) ? q.depth : "core") as PredictedQuestion["depth"],
        ready: q.ready === true,
      })),
    research: (Array.isArray(raw.research) ? raw.research : [])
      .filter((r) => r?.title)
      .map((r) => ({
        title: String(r.title),
        body: String(r.body ?? ""),
        // 这几条是模型读原文推出来的，不是查证过的事实，标注清楚出处与可信度
        source: { label: "基于招聘信息生成", kind: "jd" as const, date: generatedOn, confidence: "medium" as const },
      })) as ResearchItem[],
  };
}

/* ---- 后台生成 ---------------------------------------------------------------- */

/** 把生成结果铺回那条机会。后台生成和运行卡那条路共用，两边铺的字段不能不一样。 */
export function applyGenerated(oppId: string, g: Generated, input: GenerateInput): void {
  const company = g.company || input.company || "";
  const current = getWorkspace().opportunities.find((o) => o.id === oppId);
  const stageOrder: Opportunity["stage"][] = ["sourced", "matched", "tailored", "applied", "screening", "interviewing", "offer", "closed"];
  /* 重新评估只更新分析结果，不把已经走到 Offer/面试的机会拨回“已匹配”。 */
  const stage = current && stageOrder.indexOf(current.stage) > stageOrder.indexOf("matched") ? current.stage : "matched";
  /* 截止日由用户设置，模型重新分析 JD 时没有权限抹掉。展示文本也和 ISO 一起保留。 */
  const nextAction = current?.dueAt
    ? { ...g.nextAction, ...(current.nextAction.due ? { due: current.nextAction.due } : {}) }
    : g.nextAction;
  updateOpportunity(oppId, {
    company,
    // 空壳阶段公司名还没抽出来，标记是按空字符串算的，跟着真名字重算
    ...companyMark(company),
    role: g.role || input.role || "",
    ...(g.url || input.url ? { url: g.url || input.url } : {}),
    ...(input.notes?.trim() ? { note: input.notes.trim() } : {}),
    location: g.location,
    remote: g.remote || undefined,
    comp: g.comp,
    tags: g.tags,
    fit: g.fit,
    fitFactors: g.fitFactors,
    jobMatch: {
      score: g.fit,
      label: "Resume match",
      note: g.fitFactors[0]?.note ?? "",
      assessedAt: new Date().toISOString(),
      resumeArtifactId: input.resumeArtifactId ?? null,
    },
    requirements: g.requirements,
    /* 预测题和调研不在这一步写。重新评估一条已经出过题的机会时，这里不写就等于
       保留他手上那一份——盖成空的等于把他点开过、看过的东西悄悄清掉。 */
    risk: g.risk,
    nextAction,
    stage,
    matchedAt: new Date().toISOString(),
    generating: false,
    genError: undefined,
  });
}

/**
 * 先落一条空壳机会、让人立刻进得去，生成在后台跑，好了再把这条填满。
 *
 * 为什么不等：入职引导第一次进来就干等几十秒是最劝退的设计，何况还可能失败。
 * 先给一条标着「生成中」的机会，人可以立刻去看别的，回来它就满了。
 *
 * 不返回 Promise 也不抛错——调用方已经走了。成败都写回那条机会：成了铺满内容，
 * 败了留下原因，界面据此给重试入口，而不是留一条永远空着的机会。
 */
export function generateInto(oppId: string, input: GenerateInput): void {
  void (async () => {
    try {
      const operation = createHostedOperation(`jd-initial:${oppId}`, {
        operationId: `jd-initial:${oppId}`,
        userOperationId: `jd-initial:${oppId}`,
      });
      await beginHostedUserOperation(operation, "jd");
      const g = await generate(input, () => {}, undefined, operation);
      await completeHostedUserOperation(operation);
      applyGenerated(oppId, g, input);
    } catch (e) {
      updateOpportunity(oppId, {
        generating: false,
        genError: errTag(e),
      });
    }
  })();
}
