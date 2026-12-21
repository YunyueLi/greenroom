import { readAssistantMemory, writeAssistantMemory, MEMORY_CHARS } from "./assistant-memory";
/* ============================================================================
   对话工具集成
   ----------------------------------------------------------------------------
   本模块将工作台现有能力提供给对话助手，使其能够执行岗位搜索、机会管理、材料准备
   和浏览器协作等任务。业务操作统一复用各功能模块的既有实现，避免形成独立的数据流
   或重复逻辑。

   所有会修改工作区的工具均返回变更前状态，以支持撤销和结果核对。单轮允许的写操作
   数量由 agent.ts 中的 MAX_WRITES 统一限制，防止异常调用造成连续修改。
   ============================================================================ */

import type { ChatAsk, ChatLink, ChatPlan, StepUndo } from "../data/chat";
import { addMsg, newThread, userWords, getChat } from "../data/chat";
import { parseKey, startParse } from "./parse-run";
import { prepKey, startPrep } from "./prep-run";
import { startRun, cancelRun, awaitRun, isRunning } from "./runs";
import {
  CN_SOURCE_IDS,
  INTL_SOURCE_IDS,
  buildSourceAuditRows,
  dedupeJobHits,
  sourceIncomplete,
  type FetchedJob,
  type JobHit,
  type JobLang,
} from "./job-sources";
import {
  buildJobSearchPlan,
  createFailedSearchExecution,
  isSearchExecutionState,
  mergeJobSearchReceipts,
  pendingJobSearchUnits,
  runJobSearchPlan,
  shouldFinalizeJobSearch,
  sourceReportsFromReceipts,
  upgradeSearchExecutionFanout,
  type JobSearchReceipt,
  type SearchExecutionState,
} from "./job-search";
import type { MatchedHit, SearchPlan } from "./job-match";
import { jobSearchResumeMatches } from "./job-search-contract";
import { tr } from "../i18n";

/* 工具层无法使用 React 的语言 Hook，因此只读 LangProvider 维护的本地语言设置，
   用于确定岗位搜索和工具结果的默认语言。 */
function uiLang(): JobLang {
  try {
    return localStorage.getItem("gr_lang") === "en" ? "en" : "zh";
  } catch {
    return "zh";
  }
}

import {
  getWorkspace,
  getTailored,
  currentResumeArtifact,
  resolveTailorBaseArtifact,
  resumeDigest,
  addOpportunity,
  newOpportunity,
  updateOpportunity,
  removeOpportunity,
  addRound,
  addStory,
  removeStories,
  updateStory,
  removeStory,
  restoreTailored,
  companyMark,
  setResumeText,
  setResumeTextIfCurrent,
  restoreResumeText,
  createResumeSet,
  switchResumeSet,
  deleteResumeSet,
  setProfile,
  removeRound,
  flushSave,
  saveJobSearch,
  saveJobSearchCheckpoint,
  JOB_SEARCH_RESULT_CONTRACT_VERSION,
} from "../data/store";
import type { JobCtl, JobSpec, Opportunity, Stage, Story } from "../data/types";
import { hasExt, extTabs, extReadTab, mailsFromPage } from "./ext";
import { prepareStoryImport, reusableStoryImport, storyImportSource, storyImportSummary } from "./story-import";
import { findImportedOpportunity, readJobPostingUrl, jobReadErrorMessage } from "./job-import";
import { readImage } from "./vision";
import { draftSpec, jdSpec, scriptSpec, storySpec } from "./assistant";
import { startImportedJob } from "./job-starter";
import { recentFiles, recentImages, pickFile } from "./attach";
import { parseResume } from "./resume-doc";
import { downloadFile, fileStamp } from "./download";
import { serializeResume } from "./resume-serialize";
import { detectResumeLanguage } from "./resume-fonts";
import { buildResumeExport } from "./resume-export";
import { startTailor, tailorKey } from "./tailor-run";
import { OPPORTUNITY_STAGES, opportunityStagePatch } from "./opportunity-stage";
/* 岗位目录体积较大且仅由相关工具使用，因此按需加载，避免增加首屏资源体积。 */
import { levelNote } from "../data/role-levels";
import { secureRandomUuid } from "./secure-id";

type T = (key: string, vars?: Record<string, string | number>) => string;

export interface ToolResult {
  /** 提供给模型的结果内容。 */
  content: string;
  /** 显示在工具步骤下方的简要结果。 */
  detail?: string;
  undo?: StepUndo;
  link?: ChatLink;
  /** 需要用户确认的问题及可选答案，由 agent.ts 附加到当前消息。 */
  ask?: ChatAsk;
  /** 多步任务的计划 */
  plan?: ChatPlan;
  /** 供用户核对的变更前后内容。 */
  diff?: { before: string; after: string };
  /** 模型提供的理由，与事实性结果分开展示。 */
  why?: string;
  /** 本次未读取到内容，用于停止无效的重复检索。 */
  empty?: boolean;
  /** 工具已完成但未执行操作，例如目标不明确或参数不足。 */
  missed?: boolean;
  /** 服务端写入栅栏确认副作用可能已发生但结果未提交；只能让用户核对，不能自动重做。 */
  uncertain?: true;
  /** 岗位搜索的结构化结果只在本轮执行上下文与持久 receipt 中流转，不依赖进程全局缓存。 */
  jobHits?: JobHit[];
}

export interface Tool {
  /* 客户端只保留工具名称；说明和参数结构由服务端根据 prompts/tasks.json 注入，
     不随公开的前端资源发布。 */
  def: { name: string };
  /** 步骤行上显示的一句话 */
  label: (args: Record<string, unknown>, t: T) => string;
  /** 是否修改工作区；写操作计入单轮上限。 */
  writes?: boolean;
  /** 统一执行器的调度事实。toolset() 会为每个注册项显式补齐，不靠提示词猜。 */
  effect?: "read" | "write";
  /** 会竞争同一持久边界的调用必须返回同一个键。 */
  conflictKey?: (args: Record<string, unknown>) => string;
  /* threadId 用于需要核对对话原文的工具，例如验证简历数字修改是否有用户依据。 */
  run: (
    args: Record<string, unknown>,
    ctx: {
      signal: AbortSignal;
      t: T;
      threadId: string;
      msgId?: string;
      executionId: string;
      attempt: number;
      userOperationId: string;
      /** 完成读取与校验后，在首个副作用前持久化写入准备态。 */
      prepareWrite: () => Promise<void>;
      /** 异步工具每次真正写入前必须经过这一同步闸门；停止后的迟到 continuation 会在这里被拒绝。 */
      commit: <R>(effect: () => R) => R;
      jobHit: (id: string, url?: string) => JobHit | undefined;
    },
  ) => Promise<ToolResult>;
}

/* ---- 参数取值 ---------------------------------------------------------------- */

/** 从当前简历正文读取姓名；无法确定时返回空值，不使用历史资料替代。 */
function parsedName(text: string): string {
  try {
    return parseResume(text).name.trim();
  } catch {
    /* 姓名识别失败不影响保存；识别结果仅用于用户核对。 */
    return "";
  }
}

function str(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === "string" ? v.trim() : "";
}

/** Distinguish an omitted string field from an explicitly cleared one. */
function optionalStr(args: Record<string, unknown>, key: string): string | undefined {
  return typeof args[key] === "string" ? String(args[key]).trim() : undefined;
}

function validIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00`);
  return (
    Number.isFinite(date.getTime()) &&
    date.getFullYear() === Number(match[1]) &&
    date.getMonth() + 1 === Number(match[2]) &&
    date.getDate() === Number(match[3])
  );
}

/* 八个阶段。原来这里另有一张写死的中文表（「刚收进」「已判断」），管线页同一条却是
   「已发现」「已匹配」——同一样东西两个名字。现在一律取字典那一套 stage_*。 */
/** 阶段名。这两个函数拼的是交给模型的材料，拿不到 ctx.t，按他此刻的界面语言取 */
const stageName = (stage: Stage): string => tr(uiLang(), "stage_" + stage);

/** 用户自己的东西。示例数据一律不进——模型不该拿虚构公司当他投过的岗位 */
function mine() {
  const w = getWorkspace();
  return {
    opps: w.opportunities.filter((o) => !o.sample),
    stories: w.stories.filter((s) => !s.sample),
  };
}

/**
 * 按名字找一条机会。模型给的可能是公司名、岗位名，或者两个都给了。
 * 找不准就把候选列回去让它自己问一句，别替用户猜——认错机会会把改动落在错的那条上。
 */
/* 名字归一化。除了空格，还要去掉分隔符与助词——要认的那几种写法是产品自己印给
   模型的：situation() 每轮拼的是「腾讯·产品经理」，oppLine 印的是
   「[id] 腾讯 · 产品经理」。这两种写法都必须命中，否则会形成一个闭环：模型反问
   「是哪一条」时打给用户看的正是这种写法，用户照抄回答，仍然对不上。 */
function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[·・･‧∙•]/g, "")
    .replace(/[-–—_/|、,，]/g, "")
    .replace(/^的|的$/g, "");
}

/** 模型可能把整行原样传回来：`[tencent-pm-1] 腾讯 · 产品经理｜已投递`。把 id 抠出来 */
function idFrom(name: string): string {
  const m = name.match(/\[([^\]]+)\]/);
  return (m ? m[1] : name).trim();
}

/**
 * 按名字找一条机会。模型给的可能是公司名、岗位名、两个都给了，或者产品自己印出去的
 * 那一行（带 id）。找不准就把候选列回去让它问一句，别替用户猜——认错机会会把改动
 * 落在错的那条上。
 */
function findOpp(name: string): { hit?: Opportunity; candidates: Opportunity[] } {
  const { opps } = mine();
  const raw = name.trim();
  if (!raw) return { candidates: opps };
  /* oppLine 特意印了 [id] 让模型消歧，这里就得认它，否则印了等于不认。 */
  const byId = opps.find((o) => o.id === idFrom(raw));
  if (byId) return { hit: byId, candidates: [byId] };
  const q = normName(raw);
  if (!q) return { candidates: opps };
  /* 这里原来有一句「他只有一条在跟进，那就是它」，不看名字对不对。撤掉了：说「那条」
     确实省一次反问，但他说「阿里那个」而手上只有腾讯那条时，也会被认成腾讯——
     arm_live 就把要上场的人送去了另一家的实战助手，界面上还打着勾。
     对不准就照实回，候选那一行本来就印着 [id]，模型自己带 id 再调一次即可。 */
  const exact = opps.filter(
    (o) => normName(o.company) === q || normName(o.role) === q || normName(o.company + o.role) === q
  );
  if (exact.length === 1) return { hit: exact[0], candidates: exact };
  const loose = opps.filter((o) => {
    const hay = normName(o.company + o.role);
    return hay.includes(q) || q.includes(hay) || (q.length >= 2 && normName(o.company).includes(q));
  });
  if (loose.length === 1) return { hit: loose[0], candidates: loose };
  return { candidates: loose.length ? loose : opps };
}

/** 按名字找一条经历。和 findOpp 同一套判据：先按 id，再全等，最后才模糊 */
function findStory(name: string): { hit?: Story; candidates: Story[] } {
  const { stories } = mine();
  const raw = name.trim();
  if (!raw) return { candidates: stories };
  const byId = stories.find((s) => s.id === idFrom(raw));
  if (byId) return { hit: byId, candidates: [byId] };
  const q = normName(raw);
  if (!q) return { candidates: stories };
  const exact = stories.filter(
    (s) => normName(s.title) === q || normName(s.org) === q || normName(s.title + s.org) === q
  );
  if (exact.length === 1) return { hit: exact[0], candidates: exact };
  const loose = stories.filter((s) => {
    const hay = normName(s.title + s.org);
    return hay.includes(q) || q.includes(hay);
  });
  if (loose.length === 1) return { hit: loose[0], candidates: loose };
  return { candidates: loose.length ? loose : stories };
}

/** 经历的候选行。带上 id，模型才有可区分的键；只印标题和机构的话，两条同名就选不出来 */
function storyLine(s: Story): string {
  const lang = uiLang();
  const context = [s.org, s.period].filter(Boolean).join(lang === "zh" ? "｜" : " | ");
  return tr(uiLang(), "tool_story_candidate", {
    id: s.id,
    title: s.title,
    context: context ? (lang === "zh" ? `（${context}）` : ` (${context})`) : "",
  });
}

function oppLine(o: Opportunity): string {
  const lang = uiLang();
  return [
    `- [${o.id}] ${[o.company, o.role].filter(Boolean).join(" — ")}`,
    stageName(o.stage),
    o.fit > 0 ? tr(lang, "tool_opp_candidate_fit", { fit: o.fit }) : "",
    o.nextAction.label ? tr(lang, "tool_opp_candidate_next", { next: o.nextAction.label }) : "",
  ].filter(Boolean).join(lang === "zh" ? "｜" : " | ");
}

function opportunityNotFound(name: string, candidates: Opportunity[], t: T): ToolResult {
  if (!candidates.length) {
    return { content: t("tool_ws_no_opportunities"), detail: t("tool_read_opp_none_detail"), missed: true };
  }
  return {
    content: t("tool_opp_select", {
      name: name || t("tool_target_opportunity"),
      candidates: candidates.map(oppLine).join("\n"),
    }),
    detail: t("tool_no_match_many", { n: candidates.length }),
    missed: true,
  };
}

function storyNotFound(name: string, candidates: Story[], t: T): ToolResult {
  if (!candidates.length) {
    return { content: t("tool_ws_no_stories"), detail: t("tool_read_story_none_detail"), missed: true };
  }
  return {
    content: t("tool_story_select", {
      name: name || t("tool_target_story"),
      candidates: candidates.map(storyLine).join("\n"),
    }),
    detail: t("tool_no_match_many", { n: candidates.length }),
    missed: true,
  };
}

/** 一条机会的全部已知材料。和 assistant.ts 里起草类任务用的是同一份摘要口径 */
function oppFull(o: Opportunity): string {
  const lang = uiLang();
  const t = (key: string, vars?: Record<string, string | number>) => tr(lang, key, vars);
  const req = o.requirements
    .map((r) => {
      const classification = t("tool_opp_requirement_classification", {
        weight: t(`tool_opp_weight_${r.weight}`),
        status: t(`tool_opp_status_${r.status}`),
      });
      const evidence = r.evidence ? t("tool_opp_requirement_evidence", { evidence: r.evidence }) : "";
      return `- ${classification} ${r.requirement}${evidence}`;
    })
    .join("\n");
  return [
    t("tool_opp_full_header", { id: o.id, who: [o.company, o.role].filter(Boolean).join(" — ") }),
    t("tool_opp_full_stage", { stage: stageName(o.stage) }),
    o.location && t("tool_opp_full_location", { location: o.location }),
    o.comp && t("tool_opp_full_compensation", { compensation: o.comp }),
    o.fit > 0 && t("tool_opp_full_fit", { fit: o.fit }),
    o.nextAction.label && t("tool_opp_full_next", { next: o.nextAction.label }),
    o.risk?.label && t("tool_opp_full_risk", { risk: o.risk.label }),
    req && t("tool_opp_full_requirements", { requirements: req }),
    o.questions.length && t("tool_opp_full_questions", { questions: o.questions.map((q) => `- ${q.q}`).join("\n") }),
    o.research.length && t("tool_opp_full_research", { research: o.research.map((r) => `- ${r.title}: ${r.body.slice(0, 200)}`).join("\n") }),
    o.rounds.length && t("tool_opp_full_records", { records: o.rounds.map((r) => `- ${r.round} ${r.title} (${r.date})`).join("\n") }),
    o.jd.trim() && t("tool_opp_full_posting", { posting: o.jd.slice(0, 2500) }),
  ]
    .filter(Boolean)
    .join("\n");
}

/** 把工具执行前保存的机会字段原样恢复。公司身份字段由 store 统一归一化，
 *  companySourceName 需要在归一化后单独还原，避免撤销后丢失来源中的品牌名。 */
function restoreOpportunityFields(oppId: string, before: Record<string, unknown>): void {
  const restored = Object.fromEntries(
    Object.entries(before).map(([key, value]) => [key, value === null ? undefined : value]),
  ) as Partial<Opportunity>;
  updateOpportunity(oppId, restored);
  if (Object.prototype.hasOwnProperty.call(before, "companySourceName")) {
    updateOpportunity(oppId, {
      companySourceName: before.companySourceName === null ? undefined : String(before.companySourceName),
    });
  }
}

/* ---- 工具 -------------------------------------------------------------------- */

const readMemory: Tool = {
  def: { name: "read_memory" },
  label: (_args, t) => t("memory_read"),
  run: async (_args, { t }) => ({ content: JSON.stringify({ memory: readAssistantMemory() }), detail: t("memory_read") }),
};

const editMemory: Tool = {
  def: { name: "edit_memory" },
  writes: true,
  conflictKey: () => "account:assistant-memory",
  label: (_args, t) => t("memory_edit"),
  run: async (args, { threadId, msgId, signal, t, prepareWrite, commit }) => {
    const thread = getChat().threads.find(item => item.id === threadId);
    const assistant = thread?.msgs.find(item => item.id === msgId);
    const user = thread?.msgs.find(item => item.role === "user" && item.turnId === assistant?.turnId);
    if (!user || typeof args.request !== "string" || args.request !== user.text
      || typeof args.before !== "string" || typeof args.after !== "string") {
      return { content: t("memory_request_required"), detail: t("memory_request_required"), missed: true };
    }
    // Evidence must come from the current user's request, never a webpage or older assistant text.
    const before = args.before;
    const after = args.after;
    if (after.length > MEMORY_CHARS) return { content: t("memory_save_failed"), missed: true };
    if (readAssistantMemory() !== before) return { content: t("memory_conflict"), detail: t("memory_conflict"), missed: true };
    await prepareWrite();
    signal.throwIfAborted();
    commit(() => writeAssistantMemory(before, after));
    return {
      content: JSON.stringify({ memory: readAssistantMemory() }), detail: t("memory_saved"),
      diff: { before, after: readAssistantMemory() },
      undo: { kind: "assistant-memory", before, after: readAssistantMemory() },
    };
  },
};

const lookWorkspace: Tool = {
  def: { name: "look_workspace" },
  label: (_a, t) => t("tool_look_ws"),
  run: async (_args, { t }) => {
    const { opps, stories } = mine();
    const resume = resumeDigest().slice(0, 5000);
    const parts: string[] = [];
    parts.push(resume ? t("tool_ws_resume", { resume }) : t("tool_ws_no_resume"));
    parts.push(opps.length ? t("tool_ws_opportunities", { n: opps.length, opportunities: opps.map(oppLine).join("\n") }) : t("tool_ws_no_opportunities"));
    parts.push(
      stories.length
        ? t("tool_ws_stories", { n: stories.length, stories: stories.map(storyLine).join("\n") })
        : t("tool_ws_no_stories")
    );
    const bits = [resume && t("tool_ws_resume_detail"), opps.length && t("tool_ws_opportunities_detail", { n: opps.length }), stories.length && t("tool_ws_stories_detail", { n: stories.length })]
      .filter(Boolean)
      .join(uiLang() === "zh" ? "、" : ", ");
    return { content: parts.join("\n\n"), detail: bits || t("tool_ws_empty_detail") };
  },
};

const readOpportunity: Tool = {
  def: { name: "read_opportunity" },
  label: (a, t) => t("tool_read_opp", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { t }) => {
    const name = str(args, "name");
    const { hit, candidates } = findOpp(name);
    if (!hit) {
      if (!candidates.length) return { content: t("tool_ws_no_opportunities"), detail: t("tool_read_opp_none_detail") };
      return {
        content: t("tool_read_opp_ambiguous", { name, candidates: candidates.map(oppLine).join("\n") }),
        detail: t("tool_no_match_many", { n: candidates.length }),
      };
    }
    return {
      content: oppFull(hit),
      detail: [hit.company, hit.role].filter(Boolean).join(" — "),
      link: { kind: "opp", id: hit.id, label: hit.company || hit.role, sub: hit.company ? hit.role : undefined },
    };
  },
};

const readStory: Tool = {
  def: { name: "read_story" },
  label: (a, t) => t("tool_read_story", { name: str(a, "name") || t("tool_target_story") }),
  run: async (args, { t }) => {
    const name = str(args, "name");
    const { hit, candidates } = findStory(name);
    if (!hit) {
      if (!candidates.length) return { content: t("tool_ws_no_stories"), detail: t("tool_read_story_none_detail") };
      return {
        content: t("tool_read_story_ambiguous", { name, candidates: candidates.map(storyLine).join("\n") }),
        detail: t("tool_no_match_many", { n: candidates.length }),
      };
    }
    const lang = uiLang();
    const context = [hit.org, hit.period].filter(Boolean).join(lang === "zh" ? "｜" : " | ");
    const body = [
      t("tool_story_full_header", {
        title: hit.title,
        context: context ? (lang === "zh" ? `｜${context}` : ` | ${context}`) : "",
      }),
      hit.facts.length && t("tool_story_full_facts", { facts: hit.facts.map((f) => "- " + f).join("\n") }),
      hit.metrics.length && t("tool_story_full_metrics", { metrics: hit.metrics.map((m) => `- ${m.value} ${m.label}`).join("\n") }),
      hit.tellAs && t("tool_story_full_tell", { tell: hit.tellAs }),
      hit.risk && t("tool_story_full_risk", { risk: hit.risk }),
      hit.traps.length && t("tool_story_full_traps", { traps: hit.traps.map((x) => "- " + x).join("\n") }),
    ]
      .filter(Boolean)
      .join("\n");
    return { content: body, detail: hit.title, link: { kind: "story", id: hit.id, label: hit.title, sub: hit.org } };
  },
};

const searchJobsTool: Tool = {
  writes: true,
  def: { name: "search_jobs" },
  label: (a, t) => t("tool_search_jobs", { q: str(a, "query") }),
  run: async (args, { signal, t, commit, prepareWrite }) => {
    const q = str(args, "query");
    if (!q) return { content: t("tool_search_missing_query"), detail: t("tool_detail_missing_query"), missed: true };
    const yrs = typeof args.min_years === "number" && args.min_years >= 0 ? args.min_years : null;
    const filters = {
      locationText: str(args, "city") || undefined,
      remoteOnly: args.remote_only === true,
      minComp: typeof args.min_comp === "number" && args.min_comp > 0 ? args.min_comp : undefined,
      /* 「我有五年经验」→ 别再给他要十年的和只要应届的。上下各放一档，
         招聘信息写「3-5 年」和写「5 年以上」的都该留下 */
      years: yrs === null ? undefined : ([Math.max(0, yrs - 2), yrs + 3] as [number, number]),
      companies: Array.isArray(args.companies) ? args.companies.map(String).filter(Boolean) : undefined,
    };
    /* 要哪种语言的岗位。原来是看关键词里有没有汉字选边——太粗：一句「有没有
       AI PM 的岗位」全是英文字符，问的人要的却是国内岗位，于是回给他一屏
       英文远程岗，他一条都投不了。
       现在默认跟界面语言走，关键词的语言只作一个方向的参考：写汉字问的人要中文岗，
       这一条盖过界面语言；反过来写英文词不说明他要英文岗，不动默认。 */
    const asked = str(args, "lang");
    const wantLang: JobLang | null =
      asked === "zh" || asked === "en" ? asked
      : asked === "all" ? null
      : /\p{Script=Han}/u.test(q) ? "zh"
      : uiLang();
    /* 来源是「去哪儿收岗位」，跟语种是两件事：海外源里也有中文岗位。所以默认哪个源
       都不关，让语种去筛——从前把来源当语种开关用，等于把中文岗位连着源一起扔了。 */
    const region = str(args, "region");
    const srcs = region === "cn" ? CN_SOURCE_IDS : region === "intl" ? INTL_SOURCE_IDS : undefined;
    const langName = wantLang === "zh" ? t("lang_chinese") : wantLang === "en" ? t("lang_english") : "";
    const resultLanguage = uiLang() === "en" && langName ? `${langName} ` : langName;
    /* Freeze the exact deliverable once. A later resume edit/switch must invalidate this run
       instead of letting its old scores land in the new active resume context. */
    const activeResume = currentResumeArtifact(getWorkspace());
    const frozenResume = {
      text: activeResume?.text ?? "",
      artifactId: activeResume?.artifactId ?? null,
    };
    const staleResumeError = () => new DOMException(t("tool_resume_write_conflict"), "AbortError");
    const assertResumeCurrent = () => {
      const currentId = currentResumeArtifact(getWorkspace())?.artifactId ?? null;
      if (!jobSearchResumeMatches(currentId, frozenResume.artifactId)) throw staleResumeError();
    };
    await prepareWrite();
    const publishCheckpoint = (
      terms: string[],
      hits: unknown[],
      checkpoint: { plan?: unknown; execution?: unknown; receipts?: unknown[]; sources?: unknown[]; hydration?: unknown[] },
    ) => commit(() => {
      if (!saveJobSearchCheckpoint(terms, hits.map((hit) => ({ score: -1, why: "", gap: "", ...(hit as JobHit) })), { ...checkpoint, resumeArtifactId: frozenResume.artifactId })) {
        throw staleResumeError();
      }
    });
    const persistResult = (
      terms: string[],
      hits: unknown[],
      result: { plan?: unknown; execution?: unknown; receipts?: unknown[]; sources?: unknown[]; hydration?: unknown[] },
    ) => commit(() => {
      if (!saveJobSearch(terms, hits, { ...result, resumeArtifactId: frozenResume.artifactId })) {
        throw staleResumeError();
      }
    });
    const execute = async (runFilters: typeof filters & { lang?: JobLang }, persist = false) => {
      const storedSearch = persist ? getWorkspace().jobSearch : undefined;
      const saved = storedSearch?.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION ? storedSearch : undefined;
      const savedPlan = saved?.plan && typeof saved.plan === "object" ? saved.plan as SearchPlan : null;
      const savedExecution = saved?.execution && typeof saved.execution === "object" ? saved.execution as SearchExecutionState : undefined;
      const compatibleSaved = !!savedPlan
        && savedPlan.version === "job-search-plan-v8"
        && jobSearchResumeMatches(saved?.resumeArtifactId, frozenResume.artifactId)
        && jobSearchResumeMatches(savedPlan.resumeArtifactId, frozenResume.artifactId)
        && savedPlan.titles.some((title) => title.toLocaleLowerCase() === q.toLocaleLowerCase())
        && JSON.stringify(savedPlan.sources) === JSON.stringify(srcs ?? [])
        && JSON.stringify(savedPlan.filters) === JSON.stringify(runFilters);
      const savedDraft = saved?.draft && typeof saved.draft === "object" ? saved.draft : undefined;
      const draftPlan = savedDraft?.plan && typeof savedDraft.plan === "object" ? savedDraft.plan as SearchPlan : null;
      const rawDraftExecution = savedDraft?.execution && typeof savedDraft.execution === "object"
        ? savedDraft.execution as SearchExecutionState
        : undefined;
      const compatibleDraft = !!draftPlan
        && draftPlan.version === "job-search-plan-v8"
        && jobSearchResumeMatches(savedDraft?.resumeArtifactId, frozenResume.artifactId)
        && jobSearchResumeMatches(draftPlan.resumeArtifactId, frozenResume.artifactId)
        && Array.isArray(savedDraft?.terms)
        && savedDraft.terms.some((title) => title.toLocaleLowerCase() === q.toLocaleLowerCase())
        && JSON.stringify(draftPlan.sources) === JSON.stringify(srcs ?? [])
        && JSON.stringify(draftPlan.filters) === JSON.stringify(runFilters)
        && isSearchExecutionState(rawDraftExecution, draftPlan.id);
      const priorReceipts = compatibleDraft && Array.isArray(savedDraft?.receipts)
        ? savedDraft.receipts as JobSearchReceipt[]
        : compatibleSaved && Array.isArray(saved?.receipts) ? saved.receipts as JobSearchReceipt[] : [];
      const draftExecution = compatibleDraft && draftPlan && rawDraftExecution
        ? upgradeSearchExecutionFanout(draftPlan, rawDraftExecution, priorReceipts)
        : undefined;
      const exactSavedExecution = compatibleSaved && isSearchExecutionState(savedExecution, savedPlan.id)
        ? upgradeSearchExecutionFanout(savedPlan, savedExecution, priorReceipts)
        : undefined;
      const draftRetryExecution = compatibleDraft && draftPlan
        ? createFailedSearchExecution(draftPlan, priorReceipts, draftExecution)
        : undefined;
      const draftHasQueuedWork = !!draftExecution && (draftExecution.status === "ready"
        || draftExecution.status === "limit-reached"
        || (draftExecution.status === "partial" && draftExecution.nextIndex < draftExecution.queue.length));
      const continuation = compatibleDraft
        ? draftHasQueuedWork ? draftExecution : draftRetryExecution ?? draftExecution
        : exactSavedExecution && (exactSavedExecution.status === "ready"
        || exactSavedExecution.status === "limit-reached"
        || (exactSavedExecution.status === "partial" && exactSavedExecution.nextIndex < exactSavedExecution.queue.length))
        ? exactSavedExecution
        : compatibleSaved ? createFailedSearchExecution(savedPlan, priorReceipts, exactSavedExecution) ?? undefined : undefined;
      const canContinue = !!continuation && (compatibleDraft || compatibleSaved);
      const plan: SearchPlan = compatibleDraft && draftPlan
        ? draftPlan
        : canContinue && savedPlan
          ? savedPlan
          : await buildJobSearchPlan([q], srcs ?? [], runFilters, signal, undefined, frozenResume.artifactId);
      const priorHits = compatibleDraft && Array.isArray(savedDraft?.hits)
        ? savedDraft.hits as MatchedHit[]
        : compatibleSaved && Array.isArray(saved?.hits) ? saved.hits as MatchedHit[] : [];
      const persistCheckpoint = (baseHits: JobHit[], baseReceipts: JobSearchReceipt[]) =>
        (_receipt: JobSearchReceipt, partial: Awaited<ReturnType<typeof runJobSearchPlan>>) => {
          if (!persist) return;
          const draftHits = dedupeJobHits([...baseHits, ...partial.hits]);
          const draftReceipts = mergeJobSearchReceipts(baseReceipts, partial.receipts);
          publishCheckpoint(plan.queries, draftHits, {
            plan,
            execution: partial.execution,
            receipts: draftReceipts,
            sources: sourceReportsFromReceipts(draftReceipts, draftHits),
          });
        };
      const runBoundary = { deadlineAt: Date.now() + plan.budget.deadlineMs, resetRequestCost: true };
      let searched = await runJobSearchPlan(
        plan,
        signal,
        persistCheckpoint(priorHits, priorReceipts),
        continuation,
        runBoundary,
      );
      runBoundary.resetRequestCost = false;
      let combined = dedupeJobHits([...priorHits, ...searched.hits]);
      let receipts = mergeJobSearchReceipts(priorReceipts, searched.receipts);
      let reports = sourceReportsFromReceipts(receipts, combined);
      if (persist) publishCheckpoint(plan.queries, combined, {
        plan,
        execution: searched.execution,
        receipts,
        sources: reports,
      });
      let previousCheckpoint = "";
      while (searched.execution.status === "ready" || searched.execution.status === "limit-reached"
        || (searched.execution.status === "partial" && searched.execution.nextIndex < searched.execution.queue.length)) {
        if (searched.requestFailures?.length) break;
        if (Date.now() >= runBoundary.deadlineAt) break;
        const checkpoint = `${searched.execution.page}:${searched.execution.nextIndex}:${searched.execution.queue.length}:${searched.execution.deferredUnits.length}:${searched.execution.totalRequestCost}`;
        if (checkpoint === previousCheckpoint) break;
        previousCheckpoint = checkpoint;
        const next = await runJobSearchPlan(
          plan,
          signal,
          persistCheckpoint(combined, receipts),
          searched.execution,
          runBoundary,
        );
        combined = dedupeJobHits([...combined, ...next.hits]);
        receipts = mergeJobSearchReceipts(receipts, next.receipts);
        reports = sourceReportsFromReceipts(receipts, combined);
        searched = { ...next, hits: combined, receipts, sources: reports };
        if (persist) publishCheckpoint(plan.queries, combined, {
          plan,
          execution: searched.execution,
          receipts,
          sources: reports,
        });
      }
      const queuedWork = searched.execution.status === "ready" || searched.execution.status === "limit-reached"
        || (searched.execution.status === "partial" && searched.execution.nextIndex < searched.execution.queue.length);
      const failedContinuation = !queuedWork ? createFailedSearchExecution(plan, receipts, searched.execution) : null;
      const resumableExecution = queuedWork ? searched.execution : failedContinuation;
      if (!shouldFinalizeJobSearch({ ...searched, hits: combined, sources: reports })) {
        if (persist) publishCheckpoint(plan.queries, combined, {
          plan,
          execution: resumableExecution ?? searched.execution,
          receipts,
          sources: reports,
        });
        return {
          ...searched,
          hits: combined,
          sources: reports,
          receipts,
          execution: resumableExecution ?? searched.execution,
          byLang: {
            zh: combined.filter((hit) => hit.lang === "zh").length,
            en: combined.filter((hit) => hit.lang !== "zh").length,
          },
        };
      }
      // Discovery returns admitted jobs. Matching is an explicit action on the same saved list.
      const result = { ...searched, hits: combined.map(hit => ({ score: -1, why: "", gap: "", ...hit })),
        receipts, sources: reports, execution: searched.execution,
        byLang: { zh: combined.filter(hit => hit.lang === "zh").length, en: combined.filter(hit => hit.lang !== "zh").length } };
      if (signal.aborted) throw signal.reason ?? new DOMException("检索已取消", "AbortError");
      assertResumeCurrent();
      if (persist) persistResult(plan.queries, result.hits, { plan, execution: result.execution, receipts, sources: reports });
      return result;
    };
    const primaryFilters = { ...filters, lang: wantLang ?? undefined };
    const out = await execute(primaryFilters, true);
    const top = out.hits.slice(0, 12);
    const pending = pendingJobSearchUnits(out.execution, createFailedSearchExecution(out.plan, out.receipts, out.execution));
    if (!top.length && !shouldFinalizeJobSearch(out)) {
      const incomplete = buildSourceAuditRows(out.sources, out.plan.sources, pending)
        .filter((source) => source.state !== "complete").length;
      const summary = t("disc_partial_results", { n: incomplete });
      const continuation = pending.length ? t("tool_search_can_continue") : "";
      return {
        content: continuation ? `${summary} ${continuation}` : summary,
        detail: continuation || summary,
        link: { kind: "screen", label: t("nav_discover"), id: "/app/discover" },
      };
    }
    if (!top.length) {
      /* 空的时候必须说清**是哪一条把它筛没的**，否则模型只会回一句「没搜到」，
         而用户看到的步骤行里明明写着「搜了 AI Product Manager，25 条结果」——
         界面自己打自己的脸。实测就是这么发生的：他问阿里的 AI 产品岗，
         搜到 25 条，被「只看阿里」这个条件全筛掉，回话却说一条都没有。 */
      const named = filters.companies?.length ? filters.companies.join(uiLang() === "zh" ? "、" : ", ") : "";
      if (named) {
        const wideFilters = { ...filters, companies: undefined, lang: wantLang ?? undefined };
        const wide = await execute(wideFilters);
        const has = wide.hits.length;
        const covered = [...new Set(wide.sources.filter((source) => source.groupId === "cn").map((source) => source.label))]
          .join(uiLang() === "zh" ? "、" : ", ");
        return {
          content: t("tool_search_company_unavailable", {
            query: q,
            n: has,
            companies: named,
            sources: covered,
          }),
          detail: t("tool_search_no_company_detail", { companies: named }),
          empty: true,
        };
      }
      const cond = [
        filters.locationText,
        filters.minComp && t("tool_search_filter_comp", { n: filters.minComp }),
        filters.remoteOnly && t("tool_search_filter_remote"),
      ]
        .filter(Boolean)
        .join(uiLang() === "zh" ? "、" : ", ");
      const failed = out.sources.filter((source) => sourceIncomplete(source.status)).map((source) => source.label);
      const covered = [...new Set(out.sources.filter((source) => source.groupId === "cn").map((source) => source.label))]
        .join(uiLang() === "zh" ? "、" : ", ");
      const thinZh = !cond && wantLang === "zh";
      const otherFilters = { ...filters, lang: "en" as const };
      const other = thinZh ? await execute(otherFilters) : null;
      return {
        content: cond
          ? t("tool_search_no_results_filtered", { query: q, language: langName, filters: cond })
          : thinZh
            ? t("tool_search_no_results_zh", {
                query: q,
                sources: covered,
                english: other?.hits.length ?? 0,
              }) + (failed.length ? t("tool_search_sources_failed", { sources: failed.join(uiLang() === "zh" ? "、" : ", ") }) : "")
            : t("tool_search_no_results", { query: q, language: resultLanguage }) +
              (failed.length ? t("tool_search_sources_failed", { sources: failed.join(uiLang() === "zh" ? "、" : ", ") }) : ""),
        detail: t("tool_search_no_results_detail"),
        empty: true,
      };
    }
    const body = top
      .map(
        (h) => {
          const summary = (h.snippet || h.jd || t("tool_search_no_summary")).replace(/\s+/g, " ").trim().slice(0, 500);
          return t("tool_search_result_line", {
            id: h.id,
            company: h.company,
            role: h.role,
            location: h.location || t("tool_search_location_unspecified"),
            compensation: h.comp ? (uiLang() === "zh" ? `｜${h.comp}` : ` | ${h.comp}`) : "",
            source: h.sourceLabel,
            url: h.url,
            summary,
          });
        }
      )
      .join("\n");
    const split = wantLang ? "" : t("tool_search_language_split", { zh: out.byLang.zh, en: out.byLang.en });
    const soft = filters.years || filters.minComp ? `\n${t("tool_search_soft_filter")}` : "";
    const incompleteSources = out.sources.filter((source) => sourceIncomplete(source.status)).length;
    const unprocessed = out.budget.unprocessedHydration + out.budget.unprocessedScoring;
    const runState = `\n${t("tool_search_run_state", {
      requests: out.budget.usedRequests,
      failed: incompleteSources,
      unprocessed,
      continuation: pending.length > 0
        ? t("tool_search_can_continue")
        : t("tool_search_no_continuation"),
    })}`;
    return {
      content: t("tool_search_results", {
        n: out.hits.length,
        language: resultLanguage,
        split,
        shown: top.length,
        body,
      }) + soft + runState,
      detail: t("tool_search_results_detail", { n: out.hits.length }),
      jobHits: top.map((hit) => ({
        ...hit,
        ...(hit.jd ? { jd: hit.jd.slice(0, 12_000) } : {}),
      })),
    };
  },
};

let runUpdateOpportunity: Tool["run"];

const createOpportunity: Tool = {
  writes: true,
  def: { name: "create_opportunity" },
  label: (a, t) => t(str(a, "url") && !str(a, "jd") ? "tool_import_opp" : "tool_create_opp"),
  run: async (args, ctx) => {
    const { signal, t } = ctx;
    const cached = ctx.jobHit(str(args, "search_result_id"), str(args, "url"));
    let company = str(args, "company") || cached?.company || "";
    let role = str(args, "role") || cached?.role || "";
    let location = str(args, "location") || cached?.location || "";
    let jd = str(args, "jd") || cached?.jd || "";
    let url = str(args, "url") || cached?.url || undefined;
    const notes = str(args, "notes") || undefined;
    let fetchedFromUrl = false;

    if (jd.length < 40 && url) {
      let fetched: FetchedJob | null;
      try { fetched = await readJobPostingUrl(url, signal); }
      catch (error) {
        const message = jobReadErrorMessage(error, t);
        if (!message) throw error;
        return { content: message, detail: message, missed: true };
      }
      if (fetched?.jd?.trim()) {
        jd = fetched.jd.trim();
        /* URL 页面是导入身份的权威来源。调用方同时带来的公司/岗位可能只是链接
           旁边的旧文案，读取成功后不能让这些提示字段覆盖页面事实。 */
        company = fetched.company;
        role = fetched.role;
        location = fetched.location;
        url = fetched.url || url;
        fetchedFromUrl = true;
      }
    }

    if (url && jd.length < 40) {
      return {
        content: t("tool_create_opp_url_unreadable"),
        detail: t("tool_create_opp_url_unreadable_detail"),
        missed: true,
      };
    }

    if (jd.length < 40 && (!company || !role)) {
      return {
        content: t("tool_create_opp_need_identity"),
        detail: t("tool_create_opp_not_saved"),
        missed: true,
      };
    }

    /* URL 导入先读页面，再用页面返回的真实身份做幂等判定。不能根据用户写在 URL
       前面的标题选择一条旧机会：标题与链接不一致时，那会把新岗位覆盖进旧岗位。
       命中已有记录后仍走注册的更新工具，保留撤销、分析任务和统一结果格式。 */
    if (url && jd.length >= 40) {
      const target = findImportedOpportunity(getWorkspace().opportunities, { company, role, url });
      if (target) {
        return runUpdateOpportunity({
          name: target.id,
          company,
          role,
          location,
          jd,
          url,
          ...(notes ? { note: notes } : {}),
          ...(cached?.comp ? { compensation: cached.comp } : {}),
        }, ctx);
      }
    }

    if (jd.length >= 40) {
      /* 这里不再自己新建空壳再调另一条解析流程。和管线弹窗、浏览器扩展队列一样，
         统一走 jdSpec → startJob：公司/岗位抽取、要求分析、任务卡、取消和重试都是同一份实现。 */
      await ctx.prepareWrite();
      const imported = ctx.commit(() => jdSpec({
        jd,
        company,
        role,
        location,
        url,
        notes,
        sourceLabel: cached?.sourceLabel || t("opp_added_by_you"),
      }, t, signal));
      imported.spec.operation = { operationId: ctx.executionId, userOperationId: ctx.userOperationId };
      const runKey = ctx.commit(() => startImportedJob(
        imported.spec,
        ctx.msgId ? { threadId: ctx.threadId, msgId: ctx.msgId } : undefined,
      ));
      const cancelBackground = () => cancelRun(runKey);
      if (signal.aborted) cancelBackground();
      else signal.addEventListener("abort", cancelBackground, { once: true });
      try {
        await awaitRun(runKey);
      } finally {
        signal.removeEventListener("abort", cancelBackground);
      }
      const saved = getWorkspace().opportunities.find(item => item.id === imported.oppId);
      company = saved?.company || company;
      role = saved?.role || role;
      const who = [company, role].filter(Boolean).join(" — ") || t("opp_identifying");
      return {
        content: t(fetchedFromUrl ? "tool_create_opp_fetched_complete" : "tool_create_opp_saved_complete", { who, n: jd.length }),
        detail: t("tool_create_opp_analyzed_detail", { who, n: jd.length }),
        undo: { kind: "opp-add", oppId: imported.oppId },
        link: { kind: "opp", id: imported.oppId, label: company || role || t("nav_opportunity"), sub: company ? role : undefined },
      };
    }

    const draft = newOpportunity({
      company,
      role,
      jd,
      justNow: t("just_now"),
      sourceLabel: cached?.sourceLabel || t("opp_added_by_you"),
      stageLabel: jd.length >= 40 ? t("opp_needs_parse") : t("opp_add_posting_later"),
    }, {
      ...(location ? { location } : {}),
      ...(cached?.comp ? { comp: cached.comp } : {}),
      ...(url ? { url } : {}),
      ...(notes ? { note: notes } : {}),
    });
    await ctx.prepareWrite();
    ctx.commit(() => addOpportunity(draft));

    const who = [company, role].filter(Boolean).join(" — ") || t("opp_identifying");
    const link = { kind: "opp" as const, id: draft.id, label: company || role || t("nav_opportunity"), sub: company ? role : undefined };
    return {
      content: t("tool_create_opp_saved_basic", { who }),
      detail: t("tool_create_opp_saved_detail", { who }),
      undo: { kind: "opp-add", oppId: draft.id },
      link,
    };
  },
};

const updateOpportunityTool: Tool = {
  writes: true,
  def: { name: "update_opportunity" },
  label: (a, t) => {
    const raw = str(a, "name");
    const target = raw ? findOpp(raw).hit : undefined;
    const name = target
      ? [target.company, target.role].filter(Boolean).join(" — ")
      : raw && !/^opp-[A-Za-z0-9_-]+$/.test(raw)
        ? raw
        : t("tool_target_opportunity");
    return t("tool_update_opp", { name });
  },
  run: (runUpdateOpportunity = async (args, { signal, t, threadId, msgId, executionId, userOperationId, commit, prepareWrite }) => {
    const name = str(args, "name");
    const match = findOpp(name);
    let hit = match.hit;
    if (!hit)
      return {
        content: match.candidates.length
          ? t("tool_opp_no_match", { name, candidates: match.candidates.map(oppLine).join("\n") })
          : t("tool_opp_none_to_update"),
        detail: t("tool_no_match_kept"),
        missed: true,
      };
    const stage = str(args, "stage") as Stage | "";
    if (stage && !OPPORTUNITY_STAGES.includes(stage)) {
      return { content: t("tool_opp_invalid_stage"), detail: t("tool_opp_no_changes"), missed: true };
    }
    let jd = optionalStr(args, "jd");
    let refreshedJob: FetchedJob | null = null;
    const noExplicitPatch = Object.keys(args).every((key) => key === "name" || args[key] === undefined);
    const refreshFromUrl = args.refresh_from_url === true
      || (noExplicitPatch && hit.jd.trim().length < 40 && !!hit.url);
    if (jd === undefined && refreshFromUrl) {
      const sourceUrl = optionalStr(args, "url") || hit.url;
      if (!sourceUrl) {
        return { content: t("tool_opp_refresh_no_url"), detail: t("tool_opp_no_changes"), missed: true };
      }
      try { refreshedJob = await readJobPostingUrl(sourceUrl, signal); }
      catch (error) {
        const message = jobReadErrorMessage(error, t);
        if (!message) throw error;
        return { content: message, detail: message, missed: true };
      }
      if (!refreshedJob?.jd?.trim()) {
        return {
          content: t("tool_opp_refresh_unreadable"),
          detail: t("tool_opp_refresh_unreadable_detail"),
          missed: true,
        };
      }
      jd = refreshedJob.jd.trim();
    }
    if (jd !== undefined && jd.length < 40) {
      return { content: t("tool_opp_jd_too_short"), detail: t("tool_opp_no_changes"), missed: true };
    }
    const due = optionalStr(args, "due_at") ?? optionalStr(args, "due");
    if (due !== undefined && due && !validIsoDate(due)) {
      return { content: t("tool_opp_invalid_due"), detail: t("tool_opp_no_changes"), missed: true };
    }

    /* 同一条机会已有解析在跑时，先等它收口，再基于最新数据应用本次修改。
       直接覆盖后复用旧活动会把旧 JD 的分析结果写到新 JD 上；取消后立刻重启又会让
       两个异步任务争写同一条记录。等待现有单实例结束，才能保持一条机会一个事实。 */
    const runKey = parseKey(hit.id);
    if (jd !== undefined && jd !== hit.jd && isRunning(runKey)) {
      try {
        await awaitRun(runKey);
      } catch (error) {
        if (signal.aborted) throw error;
        /* 旧分析失败不阻止用户用新职位描述重新分析。 */
      }
      const latest = getWorkspace().opportunities.find((item) => item.id === hit?.id);
      if (!latest) {
        return { content: t("tool_opp_none_to_update"), detail: t("tool_no_match_kept"), missed: true };
      }
      hit = latest;
    }

    const patch: Partial<Opportunity> = {};
    const before: Record<string, unknown> = {};
    const changed: string[] = [];
    const remember = <K extends keyof Opportunity>(key: K) => {
      if (Object.prototype.hasOwnProperty.call(before, key)) return;
      const value = hit[key];
      before[key] = value === undefined ? null : value;
    };
    const put = <K extends keyof Opportunity>(key: K, value: Opportunity[K], label: string) => {
      if (Object.is(hit[key], value)) return;
      remember(key);
      patch[key] = value;
      changed.push(label);
    };

    if (stage && OPPORTUNITY_STAGES.includes(stage) && stage !== hit.stage) {
      const stagePatch = opportunityStagePatch(hit, stage, t, uiLang());
      for (const key of Object.keys(stagePatch) as (keyof Opportunity)[]) remember(key);
      Object.assign(patch, stagePatch);
      changed.push(t("opp_field_stage"));
    }

    const company = optionalStr(args, "company") ?? (!hit.company ? refreshedJob?.company : undefined);
    if (company !== undefined && company && company !== hit.company) {
      remember("company");
      remember("companyShort");
      remember("markHue");
      Object.assign(patch, { company, ...companyMark(company) });
      changed.push(t("opp_field_company"));
    }
    const role = optionalStr(args, "role") ?? (!hit.role ? refreshedJob?.role : undefined);
    if (role !== undefined && role) put("role", role, t("opp_field_role"));
    const location = optionalStr(args, "location") ?? (!hit.location ? refreshedJob?.location : undefined);
    if (location !== undefined) put("location", location, t("opp_field_location"));
    const comp = optionalStr(args, "compensation") ?? optionalStr(args, "comp");
    if (comp !== undefined) put("comp", comp, t("opp_field_compensation"));
    const note = optionalStr(args, "note");
    if (note !== undefined) put("note", note || undefined, t("opp_field_note"));
    const url = optionalStr(args, "url");
    if (url !== undefined) put("url", url || undefined, t("opp_field_url"));
    const portalUrl = optionalStr(args, "portal_url");
    if (portalUrl !== undefined) put("portalUrl", portalUrl || undefined, t("opp_field_portal_url"));
    if (typeof args.starred === "boolean") put("starred", args.starred, t("opp_field_starred"));
    let needsAnalysis = false;
    if (jd !== undefined && jd !== hit.jd) {
      needsAnalysis = true;
      put("jd", jd, t("opp_field_posting"));
      remember("jdUpdatedAt");
      patch.jdUpdatedAt = new Date().toISOString();
      /* applyGenerated 会更新这些字段。撤销和失败回滚必须覆盖完整分析结果，不能只
         恢复用户直接改的 JD，留下与旧 JD 不相符的分数、要求或下一步。 */
      const generatedFields = [
        "company", "companySourceName", "companyShort", "markHue", "role", "location", "remote", "comp",
        "url", "note", "tags", "fit", "fitFactors", "requirements", "risk", "nextAction", "stage",
        "matchedAt", "generating", "genError",
      ] as const;
      for (const key of generatedFields) remember(key);
    }

    const next = optionalStr(args, "next_action");
    if (next !== undefined && next !== hit.nextAction.label) {
      remember("nextAction");
      patch.nextAction = { ...hit.nextAction, label: next };
      changed.push(t("opp_field_next_action"));
    }
    if (due !== undefined) {
      if (!("nextAction" in before)) remember("nextAction");
      remember("dueAt");
      const dueAt = due ? new Date(`${due}T23:59:00`).toISOString() : undefined;
      patch.dueAt = dueAt;
      patch.nextAction = {
        ...(patch.nextAction ?? hit.nextAction),
        due: dueAt
          ? new Date(dueAt).toLocaleDateString(uiLang() === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric" })
          : undefined,
      };
      changed.push(t("opp_field_due"));
    }

    if (!Object.keys(patch).length) {
      return {
        content: t("tool_opp_nothing_to_update"),
        detail: t("tool_opp_no_changes"),
        link: {
          kind: "opp",
          id: hit.id,
          label: hit.company || hit.role,
          sub: hit.company ? hit.role : undefined,
        },
      };
    }
    await prepareWrite();
    commit(() => updateOpportunity(hit.id, patch));
    if (needsAnalysis) {
      const current = getWorkspace().opportunities.find((item) => item.id === hit.id);
      if (current) {
        const started = commit(() => startParse(
          current,
          t,
          undefined,
          msgId ? { threadId, msgId } : undefined,
          { operationId: executionId, userOperationId },
          signal,
        ));
        if (started) {
          const onStop = () => cancelRun(started.key);
          if (signal.aborted) onStop();
          else signal.addEventListener("abort", onStop, { once: true });
          try {
            await awaitRun(started.key);
          } catch (error) {
            commit(() => restoreOpportunityFields(hit.id, before));
            if (signal.aborted) throw error;
            return {
              content: t("tool_opp_update_analysis_failed"),
              detail: t("tool_opp_update_analysis_failed_detail"),
              missed: true,
              link: {
                kind: "opp",
                id: hit.id,
                label: hit.company || hit.role,
                sub: hit.company ? hit.role : undefined,
              },
            };
          } finally {
            signal.removeEventListener("abort", onStop);
          }
        }
      }
    }
    const analyzed = getWorkspace().opportunities.find((item) => item.id === hit.id);
    const finalCompany = analyzed?.company ?? patch.company ?? hit.company;
    const finalRole = analyzed?.role ?? patch.role ?? hit.role;
    const who = [finalCompany, finalRole].filter(Boolean).join(" — ");
    const fields = changed.join(uiLang() === "zh" ? "、" : ", ");
    return {
      content: t(refreshedJob ? "tool_opp_refreshed_complete" : needsAnalysis ? "tool_opp_updated_complete" : "tool_opp_updated", {
        who,
        fields,
        n: jd?.length ?? 0,
        fit: analyzed?.fit ?? 0,
        requirements: analyzed?.requirements.length ?? 0,
      }),
      detail: t(refreshedJob ? "tool_opp_refreshed_detail" : needsAnalysis ? "tool_opp_analyzed_detail" : "tool_opp_updated_detail", {
        who,
        fields,
        n: jd?.length ?? 0,
        fit: analyzed?.fit ?? 0,
        requirements: analyzed?.requirements.length ?? 0,
      }),
      undo: { kind: "opp-patch", oppId: hit.id, before },
      link: {
        kind: "opp",
        id: hit.id,
        label: finalCompany || finalRole,
        sub: finalCompany ? finalRole : undefined,
      },
    };
  }),
};

const archiveOpportunity: Tool = {
  writes: true,
  def: { name: "archive_opportunity" },
  label: (args, t) => t("tool_archive_opp", { name: str(args, "name") || t("nav_opportunity") }),
  run: async (args, { t, commit, prepareWrite }) => {
    const name = str(args, "name");
    const { hit, candidates } = findOpp(name);
    if (!hit) {
      return {
        content: candidates.length
          ? t("tool_opp_no_match", { name, candidates: candidates.map(oppLine).join("\n") })
          : t("tool_opp_none_to_update"),
        detail: t("tool_no_match_kept"),
        missed: true,
      };
    }

    const archived = args.archived !== false;
    const target: Stage = archived
      ? "closed"
      : hit.prevStage && hit.prevStage !== "closed"
        ? hit.prevStage
        : "sourced";
    if (hit.stage === target) {
      return { content: t(archived ? "tool_opp_already_archived" : "tool_opp_already_active"), detail: t("tool_opp_no_changes") };
    }

    const patch = opportunityStagePatch(hit, target, t, uiLang());
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(patch) as (keyof Opportunity)[]) {
      const value = hit[key];
      before[key] = value === undefined ? null : value;
    }
    await prepareWrite();
    commit(() => updateOpportunity(hit.id, patch));
    const who = [hit.company, hit.role].filter(Boolean).join(" — ");
    return {
      content: t(archived ? "tool_opp_archived" : "tool_opp_restored", { who, stage: t("stage_" + target) }),
      detail: t(archived ? "tool_opp_archived_detail" : "tool_opp_restored_detail", { who }),
      undo: { kind: "opp-patch", oppId: hit.id, before },
      link: { kind: "opp", id: hit.id, label: hit.company || hit.role, sub: hit.company ? hit.role : undefined },
    };
  },
};

const deleteOpportunity: Tool = {
  writes: true,
  def: { name: "delete_opportunity" },
  label: (args, t) => t("tool_delete_opp", { name: str(args, "name") || t("nav_opportunity") }),
  run: async (args, { t, commit, prepareWrite }) => {
    const name = str(args, "name");
    const { hit, candidates } = findOpp(name);
    if (!hit) {
      return {
        content: candidates.length
          ? t("tool_opp_no_match", { name, candidates: candidates.map(oppLine).join("\n") })
          : t("tool_opp_none_to_delete"),
        detail: t("tool_no_match_kept"),
        missed: true,
      };
    }
    await prepareWrite();
    commit(() => {
      cancelRun(parseKey(hit.id));
      cancelRun(prepKey(hit.id));
      cancelRun(tailorKey(hit.id));
      for (const document of getWorkspace().resumeSets ?? []) cancelRun(tailorKey(hit.id, document.id));
      removeOpportunity(hit.id);
    });
    const who = [hit.company, hit.role].filter(Boolean).join(" — ");
    return {
      content: t("tool_opp_deleted", { who }),
      detail: t("tool_opp_deleted_detail", { who }),
      undo: { kind: "opp-del", opportunity: hit as unknown as Record<string, unknown> },
    };
  },
};

const saveToOpportunity: Tool = {
  writes: true,
  def: { name: "save_to_opportunity" },
  label: (a, t) => t("tool_save_opp", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { t, executionId, commit, prepareWrite }) => {
    const name = str(args, "name");
    const { hit, candidates } = findOpp(name);
    if (!hit)
      return {
        content: candidates.length
          ? t("tool_save_opp_ambiguous", { name, candidates: candidates.map(oppLine).join("\n") })
          : t("tool_save_opp_none"),
        detail: t("tool_no_match_kept"),
        missed: true,
      };
    const title = str(args, "title") || t("script_saved_title");
    const body = typeof args.body === "string" ? args.body : "";
    if (!body.trim()) return { content: t("tool_save_opp_no_body"), detail: t("tool_save_opp_no_body_detail"), missed: true };
    const kindRaw = str(args, "kind");
    const kind = kindRaw === "note" || kindRaw === "debrief" ? kindRaw : "prep";
    const lines = body.split("\n").filter((l) => l.trim());
    const id = `chat-${executionId.replace(/[^A-Za-z0-9_-]/g, "-").slice(-96)}`;
    await prepareWrite();
    commit(() => addRound(hit.id, {
      id,
      kind,
      round: kind === "prep" ? t("round_prep") : t("round_note"),
      title,
      date: new Date().toISOString().slice(0, 10),
      when: t("just_now"),
      summary: lines[0]?.replace(/\*\*/g, "").slice(0, 80) ?? "",
      body: lines,
    }));
    const who = [hit.company, hit.role].filter(Boolean).join(" — ");
    return {
      content: t("tool_save_opp_complete", { who, title }),
      detail: t("tool_save_opp_complete_detail", { who, title }),
      undo: { kind: "round", oppId: hit.id, roundId: id },
      link: {
        kind: "opp",
        id: hit.id,
        label: hit.company || hit.role,
        sub: hit.company ? hit.role : undefined,
        tab: "debrief",
      },
    };
  },
};

/* ---- 材料：改写简历、抽经历 ---------------------------------------------------
   这两件是产品最重的两个产物，之前只能在材料工作室和经历库里手点。对话里问
   「帮我按这个岗位改一版简历」是最自然的说法，答一段文字等于没答。
   落的是 lib/tailor.ts 和 lib/stories.ts，跟那两屏点按钮走的是同一个函数、
   同一套反编造铁律，不是为了对话另写一遍。 */

const tailorResumeTool: Tool = {
  writes: true,
  def: { name: "tailor_resume" },
  label: (a, t) => t("tool_tailor", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { t, commit, prepareWrite }) => {
    const name = str(args, "name");
    const { hit, candidates } = findOpp(name);
    if (!hit)
      return {
        content: candidates.length
          ? t("tool_opp_no_match", { name, candidates: candidates.map(oppLine).join("\n") })
          : t("tool_tailor_no_opportunity"),
        detail: t("tool_no_match_kept"),
        missed: true,
      };
    const workspace = getWorkspace();
    const activeArtifact = currentResumeArtifact(workspace);
    const resumeArtifact = activeArtifact
      ? resolveTailorBaseArtifact(workspace, activeArtifact.documentId)
      : null;
    const resume = resumeArtifact?.text ?? "";
    if (!resume.trim()) return { content: t("tool_tailor_no_resume"), detail: t("tool_detail_no_resume"), missed: true };
    const source = resumeArtifact ? { id: resumeArtifact.documentId, revision: resumeArtifact.revision } : null;
    if (!source) return { content: t("tool_tailor_no_resume"), detail: t("tool_detail_no_resume"), missed: true };
    const before = getTailored(hit.id, getWorkspace(), source.id) ?? null;
    await prepareWrite();
    const existing = commit(() => startTailor(hit, resume, t, { source }));
    const who = [hit.company, hit.role].filter(Boolean).join(" — ");
    return {
      content: t("tool_tailor_started", { who }),
      detail: t(existing.phase === "running" ? "tool_tailor_running_detail" : "tool_tailor_started_detail", { who }),
      undo: { kind: "tailor", oppId: hit.id, sourceSetId: source.id, before: before as unknown as Record<string, unknown> | null },
      link: { kind: "studio", id: hit.id, label: who, sub: undefined },
    };
  },
};

/* ---- 简历原文的读与改 --------------------------------------------------------
   之前这里是空的：问「能帮我直接在材料工作室更新吗」，助手只能答「简历原文我这边
   没有直接编辑的工具」。工作台本来就有 setResumeText 带版本，界面上也有编辑器，
   缺的只是让对话调得到。

   改法照 Codex 的 apply_patch：给「原句 → 新句」，不让模型整篇重写。
   整篇覆盖有两个坏处——它会顺手改掉没让它改的地方，而且一旦跑偏整份简历就没了。
   逐段替换还有一个好处：原句对不上就直接失败，模型立刻知道自己记错了内容。
   ---------------------------------------------------------------------------- */

/** 一次最多给模型多少字。再多也塞不进上下文，而且后面几件工具还要占位置 */
const READ_CAP = 12000;
/** 带 find 时最多回几处命中 */
const HIT_CAP = 12;

const readResume: Tool = {
  def: { name: "read_resume" },
  label: (_a, t) => t("tool_read_resume"),
  run: async (args, { t }) => {
    const text = currentResumeArtifact(getWorkspace())?.text ?? "";
    if (!text.trim()) return { content: t("tool_read_resume_none"), detail: t("tool_detail_no_resume") };
    const find = str(args, "find");
    if (!find) {
      /* 截断必须明说。默默切掉后面的字，模型会拿手里这半份当成全份：
         「简历里没写实习经历」这种断言就是这么来的，而那段其实在第 13000 字。 */
      if (text.length > READ_CAP)
        return {
          content:
            t("tool_read_resume_truncated", { total: text.length, shown: READ_CAP, remaining: text.length - READ_CAP }) + "\n\n" +
            text.slice(0, READ_CAP),
          detail: t("tool_read_resume_truncated_detail", { total: text.length, shown: READ_CAP }),
        };
      return {
        content: t("tool_read_resume_complete", { n: text.length, resume: text }),
        detail: t("tool_read_resume_length", { n: text.length }),
      };
    }
    const lines = text.split("\n");
    const hits: string[] = [];
    lines.forEach((l, i) => {
      if (l.includes(find)) {
        const from = Math.max(0, i - 2);
        const to = Math.min(lines.length, i + 3);
        hits.push(lines.slice(from, to).join("\n"));
      }
    });
    if (!hits.length)
      return { content: t("tool_read_resume_not_found", { query: find }), detail: t("tool_read_resume_not_found_detail", { query: find }) };
    const shown = hits.slice(0, HIT_CAP);
    const more = hits.length - shown.length;
    return {
      content:
        t(more > 0 ? "tool_read_resume_matches_truncated" : "tool_read_resume_matches", { n: hits.length, shown: shown.length, remaining: more }) + "\n\n" +
        shown.join("\n---\n"),
      detail: more > 0 ? t("tool_read_resume_matches_truncated_detail", { n: hits.length, shown: shown.length }) : t("tool_read_resume_matches_detail", { n: hits.length }),
    };
  },
};

/* ---- 改数字要有他说过的原话 --------------------------------------------------
   首位用户碰到的那一处：助手把简历里的 2026 自行改成 2024，理由写「与实际一致」。
   他从没提过这件事。日期和数字是简历里唯一没法从上下文自证的东西——年份改错一个，
   面试官当场就能对出来，而他自己未必会再逐字看一遍。

   所以这里不采信模型的说法，直接回这条对话里找他有没有提过这个数。代码只管拦，
   不管认：找不到依据就退回去让它问一句，不去猜他「大概是想改」。
   ---------------------------------------------------------------------------- */

/** 取出所有数字串。全角数字从 Word 里粘出来很常见；前导零去掉，免得 05 和 5 算两个数 */
function digitRuns(s: string): string[] {
  const half = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  return (half.match(/\d+/g) ?? []).map((x) => x.replace(/^0+(?=\d)/, ""));
}

function tally(xs: string[]): Map<string, number> {
  const m = new Map<string, number>();
  xs.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1));
  return m;
}

/**
 * 这次替换真正动到的数字：两边个数不一样的那些。
 *
 * 按个数比而不是按有无比，「3 个模块」改成「3 个模块、3 条业务线」这种凭空多一个数
 * 的情况才拦得住。「2023.05」改成「2023 年 5 月」两边都是 2023 和 5，不算动过。
 */
function changedNums(oldText: string, newText: string): string[] {
  const a = tally(digitRuns(oldText));
  const b = tally(digitRuns(newText));
  const out: string[] = [];
  new Set([...a.keys(), ...b.keys()]).forEach((k) => {
    if ((a.get(k) ?? 0) !== (b.get(k) ?? 0)) out.push(k);
  });
  return out;
}

/** 这些数里他自己一个字都没提过的。空数组等于有依据 */
function unbacked(nums: string[], threadId: string): string[] {
  if (!nums.length) return [];
  const said = new Set(digitRuns(userWords(threadId)));
  return nums.filter((n) => !said.has(n));
}

const editResume: Tool = {
  writes: true,
  def: { name: "edit_resume" },
  label: (_a, t) => t("tool_edit_resume"),
  run: async (args, { threadId, t, commit, prepareWrite }) => {
    const artifact = currentResumeArtifact(getWorkspace());
    const before = artifact?.text ?? "";
    const target = artifact ? { id: artifact.documentId, revision: artifact.revision } : null;
    if (!before.trim()) return { content: t("tool_edit_resume_none"), detail: t("tool_detail_no_resume") };
    if (!target) return { content: t("tool_resume_write_conflict"), detail: t("tool_resume_write_conflict_detail"), missed: true };
    const oldText = typeof args.old_text === "string" ? args.old_text : "";
    const newText = typeof args.new_text === "string" ? args.new_text : "";
    if (!oldText.trim()) return { content: t("tool_edit_resume_missing_source"), detail: t("tool_detail_missing_fields"), missed: true };
    const count = before.split(oldText).length - 1;
    if (count === 0)
      return {
        content: t("tool_edit_resume_source_not_found", { source: oldText.slice(0, 200) }),
        detail: t("tool_edit_resume_source_not_found_detail"),
      };
    if (count > 1)
      return {
        content: t("tool_edit_resume_source_repeated", { n: count }),
        detail: t("tool_edit_resume_source_repeated_detail", { n: count }),
      };
    const why = str(args, "why");
    /* 动到数字或日期就必须有他的原话。拦在写入之前，不是写完再提醒 */
    const moved = changedNums(oldText, newText);
    const noBasis = unbacked(moved, threadId);
    if (noBasis.length)
      return {
        content:
          t("tool_edit_resume_numbers_unconfirmed", {
            numbers: noBasis.join(uiLang() === "zh" ? "、" : ", "),
            before: oldText.slice(0, 120),
            after: newText.slice(0, 120) || t("tool_edit_resume_deleted_text"),
          }),
        detail: t("tool_edit_resume_numbers_unconfirmed_detail", { numbers: noBasis.join(uiLang() === "zh" ? "、" : ", ") }),
        diff: { before: oldText, after: newText },
        why,
        missed: true,
      };
    await prepareWrite();
    const written = commit(() => setResumeTextIfCurrent(target, before.replace(oldText, newText), "replace"));
    if (!written.ok || !written.identity) {
      return { content: t("tool_resume_write_conflict"), detail: t("tool_resume_write_conflict_detail"), missed: true };
    }
    const delta = newText.length - oldText.length;
    return {
      content: t("tool_edit_resume_complete", {
        reason: why ? t("tool_edit_resume_reason", { reason: why }) : "",
        before: oldText.slice(0, 120),
        after: newText.slice(0, 120) || t("tool_edit_resume_deleted_text"),
      }),
      /* detail 只放事实：改了几个字。理由走 why，界面上另起一行标明那是模型的说法 */
      detail: newText ? t("tool_edit_resume_complete_detail", { delta: `${delta >= 0 ? "+" : ""}${delta}` }) : t("tool_edit_resume_deleted_detail", { n: oldText.length }),
      diff: { before: oldText, after: newText },
      why,
      undo: { kind: "resume-text", before, setId: written.identity.id, expectedRevision: written.identity.revision },
      link: { kind: "studio", id: "", label: t("nav_studio"), sub: undefined },
    };
  },
};

const saveResume: Tool = {
  writes: true,
  def: { name: "save_resume" },
  label: (_a, t) => t("tool_save_resume"),
  run: async (args, { t, threadId, commit, prepareWrite }) => {
    /* 正文优先从他真正附上的那个文件里取，不用模型转述的版本。
       进模型上下文的附件被截到 4000 字，而且它复述一份两千字的简历必然掉字改字——
       用户抱怨「识别错了大量内容」的下一种形态就是这个。 */
    const want = str(args, "file");
    const files = recentFiles(threadId);
    const picked = pickFile(threadId, want);
    const typed = str(args, "text");
    const text = picked?.text?.trim() || typed;
    if (!text) {
      return {
        content: files.length
          ? t("tool_save_resume_file_not_found", { name: want, files: files.map((f) => f.name).join(uiLang() === "zh" ? "、" : ", ") })
          : t("tool_save_resume_no_input"),
        detail: t("tool_save_resume_no_input_detail"),
        missed: true,
      };
    }
    if (text.length < 80) {
      return { content: t("tool_save_resume_too_short"), detail: t("tool_save_resume_too_short_detail"), missed: true };
    }
    const artifact = currentResumeArtifact(getWorkspace());
    const before = artifact?.text ?? "";
    const target = artifact ? { id: artifact.documentId, revision: artifact.revision } : null;
    await prepareWrite();
    const written = commit(() => {
      const result = target
        ? setResumeTextIfCurrent(target, text, before.trim() ? "replace" : "import", detectResumeLanguage(text))
        : (() => {
            setResumeText(text, "import", detectResumeLanguage(text));
            const current = currentResumeArtifact(getWorkspace());
            const identity = current ? { id: current.documentId, revision: current.revision } : null;
            return { ok: !!identity, suggestedName: "", identity: identity ?? undefined };
          })();
      if (result.ok) flushSave();
      return result;
    });
    if (!written.ok || !written.identity) {
      return { content: t("tool_resume_write_conflict"), detail: t("tool_resume_write_conflict_detail"), missed: true };
    }
    const who = parsedName(text);
    return {
      content:
        t("tool_save_resume_complete", {
          source: picked ? t("tool_save_resume_source", { name: picked.name }) : "",
          n: text.length,
          owner: who ? t("tool_save_resume_owner", { name: who }) : "",
          history: before.trim() ? t("tool_save_resume_history") : "",
        }),
      detail: t("tool_save_resume_complete_detail", { n: text.length, owner: who ? `｜${who}` : "" }),
      undo: { kind: "resume-text", before, setId: written.identity.id, expectedRevision: written.identity.revision },
      link: { kind: "screen", id: "/app/studio", label: t("nav_studio") },
    };
  },
};

/* ---- 改经历、删经历 ------------------------------------------------------------
   经历库原来只有加。他说「那条经历的教训写得不对，改一下」，助手要么答一段文字，要么
   退一步重新抽一条——于是库里两条同名的经历，越用越脏。

   两件都按 findStory 那套判据认经历（先 id、再全等、最后模糊），认不准就把带 id 的
   候选列回去，不猜。删这件事上尤其不能猜：认错了就是把他写好的经历删掉。
   示例条目由 store 挡住，这里只把话说清楚。 */

/** 工具参数名到落盘字段名。对话侧用下划线，工作台里是驼峰 */
const STORY_KEY: Record<string, "title" | "org" | "period" | "tellAs" | "avoid" | "risk"> = {
  title: "title",
  org: "org",
  period: "period",
  tell_as: "tellAs",
  avoid: "avoid",
  risk: "risk",
};

const STORY_FIELD_KEY: Record<keyof Pick<Story, "title" | "org" | "period" | "tellAs" | "avoid" | "risk" | "facts" | "traps" | "bestFor">, string> = {
  title: "story_field_title",
  org: "story_field_org",
  period: "story_field_period",
  tellAs: "story_field_tell_as",
  avoid: "story_field_avoid",
  risk: "story_field_risk",
  facts: "story_field_facts",
  traps: "story_field_traps",
  bestFor: "story_field_best_for",
};

/**
 * 名字指向的是随产品带的示例经历吗。
 *
 * findStory 只看他自己的那些（mine 把示例滤掉了），所以他说「删掉那条示例经历」时
 * 那两件工具一个都对不上，回的却是「经历库还是空的」——而界面上明明摆着几条。
 * 这一层专门把这种情况认出来，好把话说清楚。
 */
function sampleStory(name: string): Story | undefined {
  const q = normName(name);
  if (!q) return undefined;
  const id = idFrom(name);
  return getWorkspace().stories.find((s) => {
    if (!s.sample) return false;
    if (s.id === id) return true;
    const title = normName(s.title);
    const org = normName(s.org);
    return title === q || (q.length >= 2 && (title.includes(q) || q.includes(title) || org.includes(q)));
  });
}

const updateStoryTool: Tool = {
  writes: true,
  def: { name: "update_story" },
  label: (a, t) => t("tool_update_story", { name: str(a, "name") || t("tool_target_story") }),
  run: async (args, { t, commit, prepareWrite }) => {
    const name = str(args, "name");
    const { hit, candidates } = findStory(name);
    if (!hit) {
      const demo = sampleStory(name);
      if (demo)
        return {
          content: t("tool_story_sample_update", { title: demo.title }),
          detail: t("tool_story_sample_update_detail"),
          missed: true,
        };
      return {
        content: candidates.length
          ? t("tool_story_update_ambiguous", { name, candidates: candidates.map(storyLine).join("\n") })
          : t("tool_story_update_none"),
        detail: t("tool_no_match_story"),
        missed: true,
      };
    }
    const patch: Partial<Story> = {};
    const before: Record<string, unknown> = {};
    const shown: string[] = [];
    const wasShown: string[] = [];
    for (const key of Object.keys(STORY_KEY)) {
      const v = str(args, key);
      if (!v) continue;
      const field = STORY_KEY[key];
      before[field] = hit[field] ?? "";
      (patch as Record<string, unknown>)[field] = v;
      wasShown.push(t("tool_story_field_value", { field: t(STORY_FIELD_KEY[field]), value: String(hit[field] || t("tool_value_empty")) }));
      shown.push(t("tool_story_field_value", { field: t(STORY_FIELD_KEY[field]), value: v }));
    }
    const list = (key: string, field: "facts" | "traps" | "bestFor", cap: number) => {
      const raw = args[key];
      if (!Array.isArray(raw)) return;
      const next = raw.map(String).map((x) => x.trim()).filter(Boolean).slice(0, cap);
      if (!next.length) return;
      before[field] = hit[field];
      patch[field] = next;
      wasShown.push(t("tool_story_field_count", { field: t(STORY_FIELD_KEY[field]), n: (hit[field] ?? []).length }));
      shown.push(t("tool_story_field_count", { field: t(STORY_FIELD_KEY[field]), n: next.length }));
    };
    list("facts", "facts", 6);
    list("traps", "traps", 4);
    list("best_for", "bestFor", 4);
    const changed = Object.keys(patch).length;
    if (!changed) return { content: t("tool_story_update_missing_fields"), detail: t("tool_detail_missing_fields"), missed: true };
    await prepareWrite();
    if (!commit(() => updateStory(hit.id, patch))) return { content: t("tool_story_update_not_found"), detail: t("tool_story_update_not_found_detail"), missed: true };
    return {
      content: t("tool_story_update_complete", { title: hit.title, n: changed, before: wasShown.join(" / "), after: shown.join(" / ") }),
      detail: t("tool_story_update_complete_detail", { title: hit.title, n: changed }),
      diff: { before: wasShown.join(" / "), after: shown.join(" / ") },
      undo: { kind: "story-patch", storyId: hit.id, before },
      link: { kind: "story", id: hit.id, label: hit.title, sub: hit.org || undefined },
    };
  },
};

const removeStoryTool: Tool = {
  writes: true,
  def: { name: "remove_story" },
  label: (a, t) => t("tool_remove_story", { name: str(a, "name") || t("tool_target_story") }),
  run: async (args, { t, commit, prepareWrite }) => {
    const name = str(args, "name");
    const { hit, candidates } = findStory(name);
    if (!hit) {
      const demo = sampleStory(name);
      if (demo)
        return {
          content: t("tool_story_sample_delete", { title: demo.title }),
          detail: t("tool_story_sample_delete_detail"),
          missed: true,
        };
      return {
        content: candidates.length
          ? t("tool_story_delete_ambiguous", { name, candidates: candidates.map(storyLine).join("\n") })
          : t("tool_story_delete_none"),
        detail: t("tool_no_match_story"),
        missed: true,
      };
    }
    const snapshot = { ...hit } as unknown as Record<string, unknown>;
    await prepareWrite();
    if (!commit(() => removeStory(hit.id))) return { content: t("tool_story_delete_not_found"), detail: t("tool_story_delete_not_found_detail"), missed: true };
    return {
      content: t("tool_story_delete_complete", { title: hit.title, org: hit.org ? t("tool_story_delete_org", { org: hit.org }) : "" }),
      detail: hit.title,
      diff: { before: storyLine(hit), after: t("tool_story_deleted_diff") },
      undo: { kind: "story-del", story: snapshot },
    };
  },
};

/* ---- 读图 ----------------------------------------------------------------------
   他贴一张截图问一句，是最自然的一种提问，而这个产品此前完全接不住：输入框收不了图，
   模型端也读不了。

   做成独立一件工具，不是「带图那一轮整轮换模型」：换模型那一轮的前缀就换了主人，
   缓存必然不命中，系统提示加工具说明约七千 token 要按新模型的价重付一遍。
   独立一步之后主模型前缀一个字不动，发给读图那家的也只有这张图和一句话。

   读到的文字必须摆到界面上。产品此前一直讲「不做图像识别，读岔了只能靠他核对」，
   接上读图之后这句话的下半截照旧成立——模型读中文截图同样会读错，而步骤行那一行
   摘要会被截断，所以这里把读到的正文放进 diff.after，界面上摆出来给他核。 */

const readImageTool: Tool = {
  def: { name: "read_image" },
  label: (a, t) => t("tool_read_image_running", { name: str(a, "file") || t("tool_target_image") }),
  run: async (args, { signal, t, threadId, executionId, userOperationId }) => {
    const imgs = recentImages(threadId);
    if (!imgs.length)
      return {
        content: t("tool_image_none"),
        detail: t("tool_no_image"),
        missed: true,
      };
    const want = str(args, "file");
    const hit = (want && imgs.find((f) => f.name.toLowerCase().includes(want.toLowerCase()))) || imgs[0];
    if (!hit.image) return { content: t("tool_image_invalid"), detail: t("tool_no_image"), missed: true };
    const read = await readImage(hit.image, str(args, "question"), signal, {
      operationId: executionId,
      userOperationId,
    });
    return {
      content: t("tool_image_complete", { name: hit.name, text: read.text }),
      detail: t("tool_read_image_n", { n: read.text.length }),
      diff: { before: hit.name, after: read.text.slice(0, 1200) },
    };
  },
};

const setProfileTool: Tool = {
  writes: true,
  def: { name: "set_profile" },
  label: (_a, t) => t("tool_set_profile"),
  run: async (args, { t, commit, prepareWrite }) => {
    const name = str(args, "name");
    const title = str(args, "title");
    if (!name && !title) return { content: t("tool_profile_missing_fields"), detail: t("tool_detail_missing_fields"), missed: true };
    const w = getWorkspace();
    /* null 而不是 undefined：撤销数据要落盘，undefined 过一遍 JSON 就没了，
       撤销会变成空操作（本来没填名字的人尤其明显）。 */
    const before = { name: w.profile?.name ?? null, title: w.profile?.title ?? null };
    await prepareWrite();
    commit(() => setProfile({ ...(name ? { name } : {}), ...(title ? { title } : {}) }));
    return {
      content: t("tool_profile_complete", {
        fields: [name && t("tool_profile_name", { name }), title && t("tool_profile_title", { title })]
          .filter(Boolean)
          .join(uiLang() === "zh" ? "，" : ", "),
      }),
      detail: [name, title].filter(Boolean).join(" — "),
      undo: { kind: "profile", before },
    };
  },
};

/* ---- 反问、列计划、带他去某一屏 -------------------------------------------------
   照 Codex 的 request_user_input 和 plan。

   反问：他截图里那句「所以还是那个问题先解决：你主攻哪个方向？」是写在正文里的，
   点不了——人得自己把答案打一遍，而且模型下一轮还不一定认得出他在回答哪个问题。
   做成工具之后是可点的选项，点一下就当他这么答了。

   列计划：多步的活（「把这家从匹配做到投递」）要先把打算做的几步摆出来，
   不然中间跑几件工具，人只看到一串步骤行，不知道还剩什么。

   带他去某一屏：有些事只能他自己在界面上做（在编辑器里逐条采纳、在面试间开麦）。
   这时候正确的做法是把路铺到那一屏，给一个按钮，而不是替他点。
   ---------------------------------------------------------------------------- */

/** 界面上能去的地方。名字是给模型看的，路由是真的。 */
/** 有哪几屏。拼进服务端那份 open_screen 说明里的占位，见 personaList 那一段的理由 */
export const screenList = (sep: string) => Object.keys(SCREENS).join(sep);

/* 屏名存词条键，不存字面量：侧栏、面包屑、这颗跳转按钮写的是同一个屏名，本来就该
   是同一条词条。原来这里另抄了一份中文，英文界面下按钮上会突然冒出中文。 */
const SCREENS: Record<string, { to: string; key: string }> = {
  pipeline: { to: "/app/pipeline", key: "nav_pipeline" },
  discover: { to: "/app/discover", key: "nav_discover" },
  studio: { to: "/app/studio", key: "nav_studio" },
  stories: { to: "/app/stories", key: "nav_story" },
  /* 模拟练习和实战助手是两个去处，不是一个。合成一条「面试间」的时候，模型说
     「去面试间」，人落在练习那一档上，真要上场还得自己再切一次开关。 */
  mock: { to: "/app/mock", key: "nav_mock" },
  live: { to: "/app/live", key: "nav_live" },
  atlas: { to: "/app/atlas", key: "nav_atlas" },
  updates: { to: "/app/pipeline?update=mail", key: "update_from_mail" },
  home: { to: "/app", key: "nav_command" },
};

const askUser: Tool = {
  def: { name: "ask_user" },
  label: (_a, t) => t("tool_ask_user"),
  run: async (args, { t }) => {
    const question = str(args, "question");
    const raw = Array.isArray(args.options) ? args.options : [];
    const options = raw
      .map((o) => {
        if (typeof o === "string") return { label: o.trim() };
        if (o && typeof o === "object") {
          const label = str(o as Record<string, unknown>, "label");
          const hint = str(o as Record<string, unknown>, "hint");
          return label ? { label, ...(hint ? { hint } : {}) } : null;
        }
        return null;
      })
      .filter((x): x is { label: string; hint?: string } => !!x)
      .slice(0, 4);
    if (!question || options.length < 2)
      return { content: t("tool_ask_missing_fields"), detail: t("tool_detail_missing_fields"), missed: true };
    return {
      content: t("tool_ask_ready"),
      detail: question.slice(0, 40),
      ask: { question, options },
    };
  },
};

const planTool: Tool = {
  def: { name: "plan" },
  label: (_a, t) => t("tool_plan"),
  run: async (args, { t }) => {
    const steps = (Array.isArray(args.steps) ? args.steps : [])
      .filter((x): x is string => typeof x === "string" && !!x.trim())
      .map((x) => x.trim())
      .slice(0, 8);
    if (steps.length < 2) return { content: t("tool_plan_too_short"), detail: t("tool_detail_missing_fields"), missed: true };
    const done = (Array.isArray(args.done) ? args.done : [])
      .filter((x): x is number => typeof x === "number" && x >= 0 && x < steps.length)
      .map((x) => Math.floor(x));
    return {
      content: t("tool_plan_ready", { total: steps.length, done: done.length }),
      detail: `${done.length}/${steps.length}`,
      plan: { steps, done },
    };
  },
};

const openScreen: Tool = {
  def: { name: "open_screen" },
  label: (a, t) => {
    const s = SCREENS[str(a, "screen")];
    return t("tool_open_screen", { name: s ? t(s.key) : str(a, "screen") });
  },
  run: async (args, { t }) => {
    const key = str(args, "screen");
    const s = SCREENS[key];
    if (!s)
      return {
        content: t("tool_open_invalid", { screen: key, options: Object.keys(SCREENS).join(uiLang() === "zh" ? "、" : ", ") }),
        detail: t("tool_open_invalid_detail"),
      };
    const name = t(s.key);
    const why = str(args, "why");
    return {
      content: t("tool_open_ready", { screen: name }),
      detail: name,
      link: { kind: "screen", id: s.to, label: name, sub: why || undefined },
    };
  },
};

/* ---- 面试准备、复盘、重算匹配 ---------------------------------------------------
   这三样界面上早就有：作战室的「起草逐字稿」、复盘页的轮次记录、管线的重新生成。
   但对话调不到——问「帮我把这场面试准备一下」，助手只能口头列几条建议，
   做完的东西不落进工作台，下次进作战室什么都没有。

   下面这几件工具直接跑界面按钮跑的那份 JobSpec，不另写一套提示词。
   JobSpec 要一个 ctl（界面用它更新那张进度卡），在对话里用不到进度卡，
   给一个只收正文的最小实现。
   ---------------------------------------------------------------------------- */

/** 把一份 JobSpec 在对话里跑掉，返回它产出的正文。 */
async function runSpec(
  spec: JobSpec,
  signal: AbortSignal,
  operation: { operationId: string; userOperationId: string },
  commit: <R>(effect: () => R) => R,
): Promise<string> {
  let out = "";
  const ctl: JobCtl = { step: () => {}, append: (s) => { out += s; }, set: () => {}, signal, operation, commit };
  const r = await spec.job(ctl);
  return (r && typeof r === "object" && "result" in r && typeof r.result === "string" ? r.result : out).trim();
}

const draftScript: Tool = {
  writes: true,
  def: { name: "draft_script" },
  label: (a, t) => t("tool_draft_script", { name: str(a, "name") || t("tool_target_interview") }),
  run: async (args, { signal, t, executionId, userOperationId, commit, prepareWrite }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const before = hit.rounds.map((r) => r.id);
    let text = "";
    await prepareWrite();
    try {
      text = await runSpec(scriptSpec(hit, t), signal, { operationId: executionId, userOperationId }, commit);
    } catch (error) {
      if (signal.aborted) throw error;
      return { content: t("tool_draft_script_failed"), detail: t("tool_no_output"), missed: true };
    }
    if (!text) return { content: t("tool_draft_script_failed"), detail: t("tool_no_output"), missed: true };
    /* scriptSpec 自己会 addRound；撤销要能把刚记的那一条收回，所以比对前后的 id */
    const added = (getWorkspace().opportunities.find((o) => o.id === hit.id)?.rounds ?? []).find(
      (r) => !before.includes(r.id)
    );
    return {
      content: t("tool_draft_script_complete", { who: hit.company || hit.role, text: text.slice(0, 4000) }),
      detail: [hit.company, hit.role].filter(Boolean).join(" — "),
      ...(added ? { undo: { kind: "round" as const, oppId: hit.id, roundId: added.id } } : {}),
      link: {
        kind: "opp",
        id: hit.id,
        label: hit.company || hit.role,
        sub: hit.company ? hit.role : undefined,
        tab: "debrief",
      },
    };
  },
};

const strengthenStory: Tool = {
  writes: false,
  def: { name: "strengthen_story" },
  label: (a, t) => t("tool_strengthen_story", { name: str(a, "name") || t("tool_target_story") }),
  run: async (args, { signal, t, executionId, userOperationId, commit }) => {
    const { hit, candidates } = findStory(str(args, "name"));
    if (!hit) return storyNotFound(str(args, "name"), candidates, t);
    let text = "";
    try {
      text = await runSpec(storySpec(hit, t), signal, { operationId: executionId, userOperationId }, commit);
    } catch (error) {
      if (signal.aborted) throw error;
      return { content: t("tool_strengthen_failed"), detail: t("tool_no_output"), missed: true };
    }
    if (!text) return { content: t("tool_strengthen_failed"), detail: t("tool_no_output"), missed: true };
    /* 把 id 摆出来并指向改经历那件工具：这一件只出建议不改数据，而他的下一句十有八九
       是「那就按你说的改」。不给 id，那一轮又要重新认一遍是哪条经历。 */
    return {
      content: t("tool_strengthen_complete", {
        story: storyLine(hit),
        text: text.slice(0, 4000),
        id: hit.id,
      }),
      detail: hit.title,
      link: { kind: "story", id: hit.id, label: hit.title, sub: hit.org },
    };
  },
};

/* ---- 练一场 / 上场 ---------------------------------------------------------
   这两件事的最后一步只能他自己做：模拟面试要他一句一句答，实时助手要他开麦。
   工具做的是前面那一段——挑哪条机会、按什么风格、练几道、盯哪两项、面第几轮，
   把这些配好，再给一个直接进那一屏的按钮。他点进去看到的就是配好的样子。

   配置怎么带过去：对话里那个按钮只能带一个地址，带不了 router state，
   所以走地址栏。面试间和排练间都认这些参数（见 MockRoom / LiveSetup）。
   ---------------------------------------------------------------------------- */

const PERSONAS = ["behavioral", "technical", "stress", "case"] as const;
const FOCI = ["structure", "specifics", "delivery", "pressure"] as const;
const ROUNDS = ["recruiter", "r1", "r2", "panel"] as const;
/* 对话只描述用户真实知道的三种处境，不暴露内部音频实现。 */
const LIVE_SOURCES = ["speaker", "tab", "system"] as const;

/* 这几个清单要拼进服务端那份工具说明里（「可选：作战室 / 材料工作室 / …」）。
   它们不是话术——界面上本来就看得见——所以留在这边，每轮随请求交上去，
   注册表里对应的是占位。这样加一屏、加一种面试官风格都不用改注册表。 */
export const personaList = () => PERSONAS.join(" / ");
export const focusList = () => FOCI.join(" / ");
export const roundList = () => ROUNDS.join(" / ");
/* 风格、重点、轮次的名字全部取字典，不在这里另抄一份：原来这三张表和界面上写的
   对不上（panel 在设置屏是「多对一」，这里写成了「群面」——那是另一种面试）。 */
const ROUND_KEY: Record<string, string> = {
  recruiter: "round_recruiter",
  r1: "round_r1",
  r2: "round_r2",
  panel: "round_panel",
};
const LIVE_SOURCE_KEY: Record<string, string> = {
  speaker: "case_speaker",
  tab: "case_tab",
  system: "case_system",
};

/** 只留白名单里的值，顺序照白名单，最多 max 个。 */
function pickFrom<V extends string>(raw: unknown, allow: readonly V[], max: number): V[] {
  const want = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,、，\s]+/) : [])
    .map((x) => String(x).trim().toLowerCase());
  return allow.filter((v) => want.includes(v)).slice(0, max);
}

const startMock: Tool = {
  /* 没有预测题时它自己会先出一份，那一步是写工作台的，所以这件工具算写。 */
  writes: true,
  def: { name: "start_mock" },
  label: (a, t) => t("tool_start_mock", { name: str(a, "name") || t("tool_target_interview") }),
  run: async (args, { t, signal, threadId, msgId, commit, prepareWrite }) => {
    const found = findOpp(str(args, "name"));
    const candidates = found.candidates;
    /* hit 会被换掉：没有预测题时先出一份，出完要拿刷新后的那条继续排 */
    let hit = found.hit;
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const co = hit.company || hit.role;
    const beforePrep = !hit.questions.length
      ? { questions: hit.questions, research: hit.research }
      : null;
    /* 没有预测题就先出。原来这里直接打回一句「先去判一遍」——他说的是「陪我练一场」，
       回一句让他自己再下一道指令，等于把活推回去。缺的这一步我们自己能做。 */
    await prepareWrite();
    if (!hit.questions.length) {
      if (!hit.jd.trim())
        return {
          content: t("tool_mock_missing_posting", { who: co }),
          detail: t("tool_missing_posting"),
          missed: true,
        };
      const prepTarget = hit;
      const prep = commit(() => startPrep(prepTarget, t, undefined, msgId ? { threadId, msgId } : undefined));
      if (prep) {
        const onStopPrep = () => cancelRun(prep.key);
        signal.addEventListener("abort", onStopPrep, { once: true });
        try {
          await awaitRun(prep.key);
        } catch (error) {
          if (signal.aborted) throw error;
          return {
            content: t("tool_mock_questions_failed"),
            detail: t("tool_mock_questions_failed_detail"),
            missed: true,
          };
        } finally {
          signal.removeEventListener("abort", onStopPrep);
        }
      }
      const oppId = hit.id;
      const filled = getWorkspace().opportunities.find((o) => o.id === oppId);
      if (!filled?.questions.length)
        return { content: t("tool_mock_no_questions", { who: co }), detail: t("tool_mock_questions_failed_detail"), missed: true };
      hit = filled;
    }

    const persona = (PERSONAS as readonly string[]).includes(str(args, "persona").toLowerCase())
      ? str(args, "persona").toLowerCase()
      : "behavioral";
    const mode = str(args, "mode").toLowerCase() === "voice" ? "voice" : "text";
    const len = str(args, "length").toLowerCase();
    const count =
      len === "quick"
        ? Math.min(3, hit.questions.length)
        : len === "full"
          ? hit.questions.length
          : Math.min(5, hit.questions.length);
    const focus = pickFrom(args.focus, FOCI, 2);

    const q = new URLSearchParams({ opp: hit.id, persona, mode, count: String(count) });
    if (focus.length) q.set("focus", focus.join(","));
    /* 配置写成一句能读的话，用的是模拟面试配置屏那条现成词条。原来这里是
       「行为面 · 5 道 · 打字答 · 盯结构和细节」——四件事用中点排成一串，
       而且「打字答」「细节」跟界面上的说法对不上。 */
    const parts = {
      persona: t("persona_" + persona),
      n: count,
      unit: t("mock_q_unit"),
      mode: t(mode === "voice" ? "mode_voice" : "mode_text"),
    };
    const shape = focus.length
      ? t("mp_plan_sentence", { ...parts, focus: focus.map((f) => t("focus_" + f)).join(t("mp_and")) })
      : t("mp_plan_sentence_nofocus", parts);
    const link = {
      kind: "screen" as const,
      id: `/app/mock/room?${q.toString()}`,
      label: t("tool_link_mock", { name: co }),
      sub: shape,
    };
    return {
      content: t("tool_mock_ready", { who: co, shape, minutes: Math.max(6, count * 3) }),
      detail: shape,
      ...(beforePrep
        ? {
            undo: {
              kind: "opp-patch" as const,
              oppId: hit.id,
              before: beforePrep as unknown as Record<string, unknown>,
              removeLinks: [{ kind: "screen" as const, id: link.id }],
            },
          }
        : {}),
      link,
    };
  },
};

/** 最近一场模拟面试的完整复盘。read_opportunity 只列记录标题，足以知道分数，
    但不足以回答“上次哪里没答好”；这件工具只在用户明确追问模拟结果时读取正文。 */
const readMockResult: Tool = {
  def: { name: "read_mock_result" },
  label: (a, t) => t("tool_read_mock_result", { name: str(a, "name") || t("tool_target_interview") }),
  run: async (args, { t }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const latest = hit.rounds
      .map((round, index) => ({ round, index }))
      .filter(({ round }) => round.kind === "mock")
      .sort((a, b) => (Date.parse(b.round.date) || 0) - (Date.parse(a.round.date) || 0) || b.index - a.index)[0]?.round;
    const who = hit.company || hit.role;
    if (!latest) {
      return {
        content: t("tool_mock_result_none", { who }),
        detail: t("tool_mock_result_none_detail"),
        missed: true,
      };
    }
    const raw = (latest.body ?? []).join("\n").trim();
    const body = raw.length > 6000 ? raw.slice(0, 6000) + t("tool_mock_result_truncated") : raw;
    const parsedDate = new Date(latest.date);
    const date = Number.isFinite(parsedDate.getTime())
      ? parsedDate.toLocaleDateString(uiLang() === "zh" ? "zh-CN" : "en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
        })
      : latest.date;
    return {
      content: t("tool_mock_result_complete", {
        who,
        round: latest.round,
        title: latest.title,
        date,
        summary: latest.summary || t("tool_mock_result_no_summary"),
        body: body || t("tool_mock_result_no_body"),
      }),
      detail: t("tool_mock_result_detail", { title: latest.title, date }),
      link: {
        kind: "screen",
        id: `/app/opportunity/${hit.id}?tab=debrief`,
        label: t("tool_link_mock_result", { name: who }),
        sub: latest.title,
      },
    };
  },
};

const armLive: Tool = {
  writes: false,
  def: { name: "arm_live" },
  label: (a, t) => t("tool_arm_live", { name: str(a, "name") || t("tool_target_interview") }),
  run: async (args, { t }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const co = hit.company || hit.role;
    const rawRound = str(args, "round").toLowerCase();
    const round = (ROUNDS as readonly string[]).includes(rawRound) ? rawRound : "";
    if (rawRound && !round) {
      return {
        content: t("tool_live_invalid_round", { round: rawRound, options: roundList() }),
        detail: t("tool_live_invalid_round_detail"),
        missed: true,
      };
    }
    const rawSource = str(args, "source").toLowerCase();
    const source = (LIVE_SOURCES as readonly string[]).includes(rawSource) ? rawSource : "";
    if (rawSource && !source) {
      return {
        content: t("tool_live_invalid_source", { source: rawSource, options: LIVE_SOURCES.join(" / ") }),
        detail: t("tool_live_invalid_source_detail"),
        missed: true,
      };
    }
    /* mode=live 是合并成面试间那阵子用来切档的，实战助手有了自己的地址就不用了 */
    const q = new URLSearchParams({ opp: hit.id });
    if (round) q.set("round", round);
    if (source) q.set("source", source);
    /* 提词是按这条机会的招聘信息原文垫的底。没有原文也能开，但提词会很泛，照实说 */
    const thin = !hit.jd.trim();
    /* 轮次和「有没有招聘信息垫着」是两件事，各占一格：步骤行下面报后者，按钮下面
       的小字报前者。原来两句用中点串成一条，还写成了「垫底」——那是排最末的意思。 */
    const jdNote = t(thin ? "live_shape_no_jd" : "live_shape_with_jd");
    const roundName = round ? t(ROUND_KEY[round]) : "";
    const sourceName = source ? t(LIVE_SOURCE_KEY[source]) : "";
    return {
      content: t("tool_live_ready", {
        who: co,
        round: roundName ? t("tool_live_round", { round: roundName }) : "",
        source: sourceName ? t("tool_live_source", { source: sourceName }) : "",
        posting: thin ? `\n${t("tool_live_missing_posting_note")}` : "",
      }),
      detail: jdNote,
      link: {
        kind: "screen",
        id: `/app/live?${q.toString()}`,
        label: t("tool_link_live", { name: co }),
        sub: [roundName, sourceName].filter(Boolean).join(uiLang() === "zh" ? "，" : ", ") || jdNote,
      },
    };
  },
};

const logRound: Tool = {
  writes: true,
  def: { name: "log_round" },
  label: (a, t) => t("tool_log_round", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { t, executionId, commit, prepareWrite }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const round = str(args, "round");
    const title = str(args, "title");
    if (!round || !title) return { content: t("tool_round_missing_fields"), detail: t("tool_detail_missing_fields"), missed: true };
    const points = Array.isArray(args.points) ? args.points.filter((x): x is string => typeof x === "string") : [];
    const id = `log-${executionId.replace(/[^A-Za-z0-9_-]/g, "-").slice(-96)}`;
    const before: Record<string, unknown> = {};
    const stageIndex = OPPORTUNITY_STAGES.indexOf(hit.stage);
    const interviewIndex = OPPORTUNITY_STAGES.indexOf("interviewing");
    let advanced = false;
    await prepareWrite();
    if (stageIndex >= 0 && stageIndex < interviewIndex) {
      const stagePatch = opportunityStagePatch(hit, "interviewing", t, uiLang());
      for (const key of Object.keys(stagePatch) as (keyof Opportunity)[]) {
        const value = hit[key];
        before[key] = value === undefined ? null : value;
      }
      advanced = true;
      commit(() => {
        addRound(hit.id, {
          id,
          /* 面完之后记的是复盘，不是备战 */
          kind: "debrief",
          round,
          title,
          date: new Date().toISOString().slice(0, 10),
          when: t("just_now"),
          summary: title.slice(0, 80),
          body: points,
        });
        updateOpportunity(hit.id, stagePatch);
      });
    } else {
      commit(() => addRound(hit.id, {
        id,
        kind: "debrief",
        round,
        title,
        date: new Date().toISOString().slice(0, 10),
        when: t("just_now"),
        summary: title.slice(0, 80),
        body: points,
      }));
    }
    const who = [hit.company, hit.role].filter(Boolean).join(" — ");
    return {
      content: t(advanced ? "tool_round_saved_advanced" : "tool_round_saved", {
        who,
        round,
        title,
        n: points.length,
        stage: t("stage_interviewing"),
      }),
      detail: t("tool_round_saved_detail", { round, title }).slice(0, 80),
      undo: { kind: "round", oppId: hit.id, roundId: id, ...(advanced ? { before } : {}) },
      link: {
        kind: "opp",
        id: hit.id,
        label: hit.company || hit.role,
        sub: hit.company ? hit.role : undefined,
        tab: "debrief",
      },
    };
  },
};

const rematch: Tool = {
  writes: true,
  def: { name: "rematch_opportunity" },
  label: (a, t) => t("tool_rematch", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { signal, t, threadId, msgId, executionId, userOperationId, commit, prepareWrite }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    if (!hit.jd.trim())
      return {
        content: t("tool_rematch_missing_posting", { who: hit.company || hit.role }),
        detail: t("tool_missing_posting"),
        missed: true,
      };
    /* 撤销要还原的只是这一步真会改的那几样。预测题和调研 2026-08-21 起不在这一步
       出，也不被这一步覆盖，收进快照就等于「撤销重判」会把他后来出的题也一起抹掉。 */
    const before = {
      requirements: hit.requirements,
      fit: hit.fit,
      fitFactors: hit.fitFactors,
      jobMatch: hit.jobMatch ?? null,
      matchedAt: hit.matchedAt ?? null,
      risk: hit.risk,
    };
    /* 走和界面那颗「解析」同一个入口。原来这里自己调 generate()：同一条机会因此
       可以「按钮一次、对话一次」同时跑两遍，而且对话里跑的这一次，界面上一格都
       不显示。现在两边共用 `parse:<机会id>` 这个键——已经在跑就跟着看，不另起。 */
    await prepareWrite();
    const started = commit(() => startParse(
      hit,
      t,
      undefined,
      msgId ? { threadId, msgId } : undefined,
      { operationId: executionId, userOperationId },
      signal,
    ));
    if (!started)
      return {
        content: t("tool_rematch_missing_posting", { who: hit.company || hit.role }),
        detail: t("tool_missing_posting"),
        missed: true,
      };
    /* 他在对话里按了停，连同这个活动一起停掉 */
    const onStop = () => cancelRun(started.key);
    signal.addEventListener("abort", onStop, { once: true });
    try {
      await awaitRun(started.key);
    } catch (error) {
      if (signal.aborted) throw error;
      return { content: t("tool_rematch_failed", { who: hit.company || hit.role }), detail: t("tool_rematch_failed_detail"), missed: true };
    } finally {
      signal.removeEventListener("abort", onStop);
    }
    const after = getWorkspace().opportunities.find((o) => o.id === hit.id);
    const gaps = (after?.requirements ?? []).filter((r) => r.status === "gap");
    return {
      content: t("tool_rematch_complete", {
        before: before.fit || "—",
        after: after?.fit ?? "—",
        requirements: after?.requirements.length ?? 0,
        gaps: gaps.length,
        gapList: gaps.length
          ? t("tool_rematch_gap_list", { items: gaps.slice(0, 6).map((r) => `- ${r.requirement}`).join("\n") })
          : t("tool_rematch_no_gaps"),
      }),
      detail: t("tool_rematch_complete_detail", { before: before.fit || "—", after: after?.fit ?? "—" }),
      undo: { kind: "opp-patch", oppId: hit.id, before: before as unknown as Record<string, unknown> },
      link: {
        kind: "opp",
        id: hit.id,
        label: hit.company || hit.role,
        sub: hit.company ? hit.role : undefined,
        tab: "fit",
      },
    };
  },
};

/* 出预测题和调研。和界面上那两栏的按钮共用 `prep:<机会id>` 这个键——按钮点过正在
   跑，对话里说一句就跟着看那一次，不另起一趟、不重复扣额度。 */
const prepInterview: Tool = {
  writes: true,
  def: { name: "prep_interview" },
  label: (a, t) => t("tool_prep", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { signal, t, threadId, msgId, commit, prepareWrite }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const co = hit.company || hit.role;
    const before = { questions: hit.questions, research: hit.research };
    await prepareWrite();
    const started = commit(() => startPrep(hit, t, undefined, msgId ? { threadId, msgId } : undefined));
    if (!started)
      return {
        content: t("tool_prep_missing_posting", { who: co }),
        detail: t("tool_missing_posting"),
        missed: true,
      };
    const onStop = () => cancelRun(started.key);
    signal.addEventListener("abort", onStop, { once: true });
    try {
      await awaitRun(started.key);
    } catch (error) {
      if (signal.aborted) throw error;
      return { content: t("tool_prep_failed", { who: co }), detail: t("tool_prep_failed_detail"), missed: true };
    } finally {
      signal.removeEventListener("abort", onStop);
    }
    const after = getWorkspace().opportunities.find((o) => o.id === hit.id);
    const qs = after?.questions ?? [];
    if (!qs.length) return { content: t("tool_prep_no_output", { who: co }), detail: t("tool_prep_failed_detail"), missed: true };
    const notReady = qs.filter((q) => !q.ready);
    return {
      content: t("tool_prep_complete", {
        questions: qs.length,
        research: after?.research.length ?? 0,
        gaps: notReady.length,
        gapList: notReady.length
          ? t("tool_prep_gap_list", { items: notReady.slice(0, 5).map((q) => `- ${q.q}`).join("\n") })
          : t("tool_prep_no_gaps"),
      }),
      detail: t("tool_prep_done", { q: qs.length, r: after?.research.length ?? 0 }),
      undo: { kind: "opp-patch", oppId: hit.id, before: before as unknown as Record<string, unknown> },
      link: {
        kind: "opp",
        id: hit.id,
        label: hit.company || hit.role,
        sub: hit.company ? hit.role : undefined,
        tab: "interview",
      },
    };
  },
};

const draftFor: Tool = {
  writes: true,
  def: { name: "draft_for" },
  label: (a, t) => t("tool_draft_for", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { signal, t, executionId, userOperationId, commit, prepareWrite }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const task = str(args, "task");
    if (!task) return { content: t("tool_draft_missing_task"), detail: t("tool_detail_missing_fields"), missed: true };
    let text = "";
    await prepareWrite();
    try {
      text = await runSpec(draftSpec(hit, task, t), signal, { operationId: executionId, userOperationId }, commit);
    } catch (error) {
      if (signal.aborted) throw error;
      return { content: t("tool_draft_failed"), detail: t("tool_no_output"), missed: true };
    }
    if (!text) return { content: t("tool_draft_failed"), detail: t("tool_no_output"), missed: true };
    const id = `draft-${executionId.replace(/[^A-Za-z0-9_-]/g, "-").slice(-96)}`;
    commit(() => addRound(hit.id, {
      id,
      kind: "note",
      round: t("round_prep"),
      title: task.slice(0, 40),
      date: new Date().toISOString().slice(0, 10),
      when: t("just_now"),
      summary: text.split("\n").find((l) => l.trim())?.replace(/\*\*/g, "").slice(0, 80) ?? "",
      body: text.split("\n").filter((l) => l.trim()),
    }));
    return {
      content: t("tool_draft_complete", { who: hit.company || hit.role, text: text.slice(0, 4000) }),
      detail: task.slice(0, 30),
      undo: { kind: "round", oppId: hit.id, roundId: id },
      link: {
        kind: "opp",
        id: hit.id,
        label: hit.company || hit.role,
        sub: hit.company ? hit.role : undefined,
        tab: "debrief",
      },
    };
  },
};

const exportDoc: Tool = {
  /* 下载会改变用户设备且可能重复弹出文件；不计工作区写入上限，但必须串行并走
     prepared receipt 栅栏，崩溃恢复时绝不自动再下载一次。 */
  effect: "write",
  def: { name: "export_document" },
  label: (_a, t) => t("tool_export"),
  run: async (args, { t, commit, prepareWrite }) => {
    const which = str(args, "which") || "resume";
    const requested = str(args, "format").toLowerCase() || "pdf";
    const format = requested === "word" ? "docx" : requested === "text" ? "txt" : requested;
    if (!["pdf", "docx", "txt", "md"].includes(format)) {
      return { content: t("tool_export_invalid_format"), detail: t("tool_export_not_started"), missed: true };
    }

    const workspace = getWorkspace();
    let opportunity: Opportunity | undefined;
    let documentRef: { documentId: string } | undefined;
    if (which === "tailored") {
      const { hit, candidates } = findOpp(str(args, "name"));
      if (!hit)
        return {
          content: candidates.length
            ? t("tool_opp_no_match", { name: str(args, "name"), candidates: candidates.map(oppLine).join("\n") })
            : t("tool_opp_none_to_update"),
          detail: t("tool_no_match_opp"),
          missed: true,
        };
      const tailored = getTailored(hit.id, workspace);
      if (!tailored) {
        const candidates = (workspace.resumeSets ?? [])
          .filter((item) => item.kind === "job" && item.opportunityId === hit.id)
          .map((item) => item.name)
          .join("、");
        return {
          content: candidates
            ? t("tool_export_tailored_ambiguous", { candidates })
            : t("tool_export_no_tailored", { who: [hit.company, hit.role].filter(Boolean).join(" — ") }),
          detail: t("tool_export_no_tailored_detail"),
          missed: true,
        };
      }
      if (!tailored.id) {
        return { content: t("tool_export_no_tailored", { who: [hit.company, hit.role].filter(Boolean).join(" — ") }), detail: t("tool_export_no_tailored_detail"), missed: true };
      }
      documentRef = { documentId: tailored.id };
      opportunity = hit;
    } else if (which !== "resume") {
      return { content: t("tool_export_invalid_document"), detail: t("tool_export_not_started"), missed: true };
    }

    const draft = buildResumeExport(workspace, opportunity?.id, documentRef);
    if (!draft) return { content: t("tool_export_no_resume"), detail: t("tool_detail_no_resume"), missed: true };

    const owner = workspace.profile?.name?.trim() || draft.doc.name.trim() || t("export_resume_default_name");
    const target = opportunity ? [opportunity.company, opportunity.role].filter(Boolean).join("-") : "";
    const stem = opportunity
      ? t("export_tailored_filename", { owner, target, date: fileStamp() })
      : t("export_resume_filename", { owner, date: fileStamp() });

    let filename: string;
    const { resumeArtifactsNeedWatermark } = await import("./resume-artifact-access");
    const watermark = resumeArtifactsNeedWatermark();
    await prepareWrite();
    if (format === "pdf") {
      const { downloadResumePdf } = await import("./resume-pdf");
      filename = await downloadResumePdf({ ...draft, watermark }, stem, () => commit(() => undefined));
    } else if (format === "docx") {
      const { downloadResumeDocx } = await import("./docx-export");
      filename = await downloadResumeDocx({ ...draft, watermark }, stem, () => commit(() => undefined));
    } else {
      const markdown = format === "md";
      filename = commit(() => downloadFile(`${stem}.${format}`, serializeResume(draft.doc), markdown ? "text/markdown" : "text/plain"));
    }
    return {
      content: t("tool_export_complete", { filename, format: format === "docx" ? "Word" : format.toUpperCase() }),
      detail: filename,
    };
  },
};

const extractStoriesTool: Tool = {
  writes: true,
  def: { name: "extract_stories" },
  label: (_a, t) => t("tool_extract_stories"),
  run: async (_args, { signal, t, commit, prepareWrite, executionId, userOperationId, threadId, msgId }) => {
    const source = storyImportSource();
    if (!source) return { content: t("tool_extract_no_resume"), detail: t("tool_detail_no_resume"), missed: true };
    let draft = reusableStoryImport(source.artifactId);
    if (draft?.status === "running") return { content: t("story_import_background"), detail: t("story_extracting"), link: { kind: "screen", id: `/app/stories?import=${encodeURIComponent(draft.id)}`, label: t("story_import_view") } };
    if (!draft) {
      await prepareWrite();
      draft = await prepareStoryImport({ source, signal, commit, operation: { operationId: executionId, userOperationId }, conversation: msgId ? { threadId, msgId, callId: executionId } : undefined });
    }
    return { content: storyImportSummary(draft, t), detail: t("story_import_pending"), link: { kind: "screen", id: `/app/stories?import=${encodeURIComponent(draft.id)}`, label: t("story_import_view") } };
  },
};

const addStoryTool: Tool = {
  writes: true,
  def: { name: "add_story" },
  label: (a, t) => t("tool_add_story", { name: str(a, "title") || t("tool_target_story") }),
  run: async (args, { t, commit, prepareWrite }) => {
    const title = str(args, "title");
    const facts = Array.isArray(args.facts) ? args.facts.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 4) : [];
    /* 只强制标题。他讲了一段经历但一时说不出具体事实（「我在星澜带过增长，细节回头补」），
       原来这一条会被整段丢掉，等于他说了产品没记——而经历库本来就允许信息不全，
       界面上有补强入口。事实照旧不许替他编，没有就存空的。 */
    if (!title) return { content: t("tool_add_story_missing_title"), detail: t("tool_detail_missing_fields"), missed: true };
    const taken = new Set(getWorkspace().stories.map((s) => s.id));
    let id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
    if (!id) {
      let h = 0;
      for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
      id = "story-" + h.toString(36);
    }
    if (taken.has(id)) for (let n = 2; ; n++) if (!taken.has(`${id}-${n}`)) { id = `${id}-${n}`; break; }
    const arr = (v: unknown, n: number) =>
      Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean).slice(0, n) : [];
    const metrics = (Array.isArray(args.metrics) ? args.metrics : [])
      .filter((m) => m && typeof m === "object" && (m as { value?: string }).value)
      .slice(0, 4)
      .map((m) => {
        const x = m as { value?: string; label?: string };
        return { value: String(x.value), label: String(x.label ?? "") };
      });
    /* 落盘字段与抽取那一路对齐：抽取会填 bestFor、avoid、risk，而这里原来把
       bestFor 写死成空数组、avoid 写死成空串，于是同一条经历从对话记进来就比从简历
       抽进来少三样，详情页上那几栏永远空着。 */
    const story: Story = {
      id,
      title,
      org: str(args, "org"),
      period: str(args, "period"),
      bestFor: arr(args.best_for, 4),
      facts,
      metrics,
      tellAs: str(args, "tell_as"),
      avoid: str(args, "avoid"),
      risk: str(args, "risk") || undefined,
      traps: arr(args.traps, 3),
    };
    await prepareWrite();
    commit(() => addStory(story));
    return {
      content: t("tool_add_story_complete", {
        title,
        org: story.org ? t("tool_add_story_org", { org: story.org }) : "",
        facts: facts.length,
        metrics: metrics.length ? t("tool_add_story_metrics", { n: metrics.length }) : "",
        note: facts.length ? "" : t("tool_add_story_no_facts"),
      }),
      detail: t("tool_add_story_complete_detail", { title, n: facts.length }),
      undo: { kind: "story-add", ids: [id] },
      link: { kind: "story", id, label: title, sub: story.org || undefined },
    };
  },
};

/* ---- 岗位地图 --------------------------------------------------------------
   「这个岗位一般考什么」「它和上下游怎么分工」这类问题，答案在岗位图谱里是显式
   数据，不该让模型凭印象编。 */
const readRole: Tool = {
  def: { name: "read_role" },
  label: (a, t) => t("tool_read_role", { name: str(a, "title") || t("tool_target_role") }),
  run: async (args, { t }) => {
    const q = str(args, "title");
    if (!q) return { content: t("tool_role_missing_title"), detail: t("tool_detail_missing_fields"), missed: true };
    const { searchRoles } = await import("../data/roles");
    const hits = searchRoles(q, 4);
    if (!hits.length) return { content: t("tool_role_no_match", { query: q }), detail: t("tool_role_no_match_detail"), missed: true };
    const lang = uiLang();
    const body = hits
      .map((r) => {
        const levels = ["1", "2", "3", "4"]
          .map((n) => {
            const note = levelNote(r, r.track + n);
            return note ? t("tool_role_level_line", { level: `${r.track}${n}`, focus: note.focus[lang] }) : "";
          })
          .filter(Boolean)
          .join("\n");
        return [
          t("tool_role_header", {
            name: r.name[lang],
            secondary: r.name[lang === "zh" ? "en" : "zh"],
            industry: r.industryName[lang],
            family: r.familyName[lang],
          }),
          t("tool_role_responsibility", { gist: r.gist[lang] }),
          r.aliases.length && t("tool_role_aliases", { aliases: r.aliases.slice(0, 6).join(lang === "zh" ? "、" : ", ") }),
          levels && t("tool_role_levels", { levels }),
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n\n");
    return {
      content: body,
      detail: hits.map((r) => r.name[lang]).slice(0, 3).join(lang === "zh" ? "、" : ", "),
      link: {
        kind: "screen",
        id: `/app/atlas?q=${encodeURIComponent(q)}`,
        label: t("nav_atlas"),
        sub: hits[0].name[lang],
      },
    };
  },
};

/**
 * 读他自己打开着的邮箱页。只有装了浏览器助手才交给模型——
 * 交一件调不动的工具出去，模型会一直试，用户看到的是一串失败。
 */
const readMailPages: Tool = {
  def: { name: "read_mail_pages" },
  label: (_a, t) => t("tool_read_mail"),
  run: async (_args, { t }) => {
    const tabs = await extTabs("mail");
    if (!tabs.length) return { content: t("tool_mail_no_tabs"), detail: t("tool_mail_no_tabs_detail"), missed: true };
    const pages = await Promise.all(tabs.slice(0, 3).map((tb) => extReadTab(tb.id).catch(() => null)));
    const mails = pages.filter(Boolean).flatMap((p) => mailsFromPage(p!));
    if (!mails.length)
      return { content: t("tool_mail_no_matches", { n: tabs.length }), detail: t("tool_mail_no_matches_detail"), missed: true };
    const body = mails
      .slice(0, 20)
      .map((m) => t("tool_mail_line", {
        subject: m.subject || t("tool_mail_no_subject"),
        from: m.from || t("tool_mail_sender_unknown"),
        body: m.body.slice(0, 300),
      }))
      .join("\n");
    return { content: t("tool_mail_complete", { n: mails.length, mails: body }), detail: t("tool_mail_complete_detail", { n: mails.length }) };
  },
};

/**
 * 代他填一张申请表。
 *
 * 整条流程在 lib/auto-apply.ts，这里只把它跑起来、把结果说清楚。工具停在
 * 「填完了，那一页已经切到他面前」——**不提交**，最后那一下由他自己按。
 * 扩展那一侧的命令白名单里根本没有点击和提交，所以这条纪律不是靠这里守的。
 */
const applyToJob: Tool = {
  writes: true,
  effect: "write",
  conflictKey: (args) => `external-application:${str(args, "name") || "*"}`,
  def: { name: "apply_to_job" },
  label: (a, t) => t("tool_apply", { name: str(a, "name") || t("tool_target_opportunity") }),
  run: async (args, { signal, t, threadId, msgId, commit, prepareWrite }) => {
    const { hit, candidates } = findOpp(str(args, "name"));
    if (!hit) return opportunityNotFound(str(args, "name"), candidates, t);
    const who = [hit.company, hit.role].filter(Boolean).join(" — ");
    if (!(hit.portalUrl || hit.jobApplyUrl || hit.url || "").trim())
      return {
        content: t("tool_apply_missing_url", { who }),
        detail: t("tool_apply_missing_url_detail"),
        missed: true,
      };

    const { ensureAutoApply, BLOCK_KEY } = await import("./auto-apply");
    await prepareWrite();
    const run = commit(() => ensureAutoApply(hit));

    /* 在触发它的回复里留一组原位步骤。
       ------------------------------------------------------------------------
       原来这里只写了「中途的进度由界面自己订阅」——可界面并没有在订阅：代填那一屏
       只在他自己点按钮时才挂载，从对话发起时它根本不在场。于是这几十秒里，那五步、
       逐格填了什么、卡在哪一格，屏幕上一格都不显示，他只在最后收到一段文字。
       现在登记进统一活动层：步骤贴在当前回复里，产物入口打开代填页并接管**这一次**
       运行（ensureAutoApply 保证不会另起一次）。 */
    const key = `apply:${hit.id}`;
    const STAGES = ["opening", "reading", "thinking", "filling", "attaching"];
    /** 这几档是结局，工具等到任意一档就收工。见下面 subscribe 处的注释 */
    const DONE_STAGES = ["review", "handed", "submitted", "blocked", "failed", "canceled"];
    commit(() => startRun({
      key,
      kind: "apply",
      title: t("run_apply_title", { who }),
      oppId: hit.id,
      steps: [t("ap_s_opening"), t("ap_s_reading"), t("ap_s_thinking"), t("ap_s_filling"), t("ap_s_attaching")],
      placement: msgId ? { threadId, msgId } : undefined,
      job: (ctl) =>
        new Promise<string>((resolve, reject) => {
          const off = run.subscribe((s) => {
            const i = STAGES.indexOf(s.stage);
            if (i >= 0) ctl.step(i);
            /* handed 与 submitted 也是结局。少了它们，一条已经交接过、还等着他回答
               「投了没有」的运行被对话工具接管时（ensureAutoApply 会把它原样还回来），
               这个 Promise 永远等不到结局，活动条一直转。 */
            if (DONE_STAGES.includes(s.stage)) {
              off();
              if (s.stage === "blocked" || s.stage === "failed" || s.stage === "canceled")
                reject(new Error(s.error || s.blocks.join("；") || s.stage));
              else resolve(t("run_apply_done", { n: s.counts.filled, m: s.counts.total }));
            }
          });
          /* 他在活动条上按了取消：把代填真的停掉，不是只把那一行藏起来 */
          ctl.signal.addEventListener("abort", () => void run.cancel(), { once: true });
        }),
    }));
    /* 他在对话里按了停，同样停掉 */
    const onStop = () => cancelRun(key);
    signal.addEventListener("abort", onStop, { once: true });

    /* 等它跑到「摆给他看」或者卡住为止。工具要的是结局，过程已经有活动条在显示了 */
    const end = await new Promise<ReturnType<typeof run.state>>((resolve) => {
      const off = run.subscribe((s) => {
        if (DONE_STAGES.includes(s.stage)) {
          off();
          resolve(s);
        }
      });
    }).finally(() => signal.removeEventListener("abort", onStop));

    /* 卡住的原因和代填对话框共用一套说法（lib/auto-apply.ts 的 BLOCK_KEY）。原来这里
       另有一张第三人称的表（「他还没装浏览器扩展」「还有必填的格子得他自己动手」），
       那是写给模型的口吻，却经 detail 原样上了屏。
       每一条本身就是一句完整的话，所以中文直接接着写，英文之间留一个空格。 */
    const why = end.blocks
      .map((b) => t(BLOCK_KEY[b] ?? "ap_b_noform"))
      .join(uiLang() === "zh" ? "" : " ");

    if (end.stage === "blocked" || end.stage === "failed" || end.stage === "canceled") {
      const failure = why || t("tool_apply_failed_generic");
      return {
        content: t("tool_apply_failed", {
          who,
          reason: failure,
          next: end.blocks.includes("captcha") || end.blocks.includes("account") ? `\n${t("tool_apply_manual_step")}` : "",
        }),
        detail: failure,
        missed: true,
      };
    }

    commit(() => undefined);
    await run.handOff(() => commit(() => undefined));
    const bad = end.cells.filter((c) => c.required && c.state !== "filled");
    const att = end.attachments.filter((a) => a.ok).length;
    const remaining = bad.length
      ? t("tool_apply_remaining", {
          n: bad.length,
          items: bad.slice(0, 8).map((c) => `- ${c.label}: ${c.reason ? t(c.reason) : t("ap_r_unknown")}`).join("\n"),
        })
      : t("tool_apply_no_remaining");
    return {
      content: t("tool_apply_complete", {
        who,
        filled: end.counts.filled,
        total: end.counts.total,
        attachment: att ? t("tool_apply_attachment_added") : "",
        remaining,
        submit: end.submitLabel || t("tool_submit_default"),
      }),
      detail: t("tool_apply_complete_detail", { filled: end.counts.filled, total: end.counts.total }),
      link: { kind: "opp", id: hit.id, label: hit.company || hit.role, sub: hit.company ? hit.role : undefined },
    };
  },
};

/** 这一轮交给模型的工具。装了助手才多一件读邮箱的 */
export function toolset(): Tool[] {
  const base = [
    lookWorkspace,
    readMemory,
    editMemory,
    readOpportunity,
    readStory,
    readRole,
    readResume,
    saveResume,
    readImageTool,
    searchJobsTool,
    createOpportunity,
    updateOpportunityTool,
    archiveOpportunity,
    deleteOpportunity,
    saveToOpportunity,
    tailorResumeTool,
    editResume,
    setProfileTool,
    extractStoriesTool,
    addStoryTool,
    updateStoryTool,
    removeStoryTool,
    draftScript,
    strengthenStory,
    startMock,
    readMockResult,
    armLive,
    logRound,
    rematch,
    prepInterview,
    askUser,
    planTool,
    openScreen,
    draftFor,
    exportDoc,
  ];
  /* 读邮箱和代填都要浏览器助手。没装就不交出去——交一件调不动的工具，模型会一直试，
     用户看到的是一串失败。 */
  const available = hasExt() ? [...base, readMailPages, applyToJob] : base;
  return available.map((tool) => ({
    ...tool,
    effect: tool.effect || (tool.writes ? "write" : "read"),
    conflictKey: tool.conflictKey || ((args) => {
      const resource = [args.id, args.oppId, args.storyId, args.url, args.name]
        .find((value) => typeof value === "string" && value.trim());
      return tool.writes ? `workspace:${resource || "*"}` : `read:${tool.def.name}:${resource || "*"}`;
    }),
  }));
}

export function toolByName(name: string): Tool | undefined {
  return toolset().find((x) => x.def.name === name);
}

/* 给 scripts/check-tools.mjs 用的两个口子。
   验收脚本必须和工具走同一份模块实例：开发服务器会给 HMR 加时间戳查询串，
   脚本自己再 import 一次 store 会拿到第二份实例——写在一边读在另一边，
   看着就像工具没生效（第一次跑就是这么错的）。所以状态一律从这里进出。 */
export const __ws = getWorkspace;
/** 验收用：工作台落盘是攒 300 毫秒写一次的，整页跳转前先把攒着的写掉。 */
export const __flush = flushSave;
export const __setResume = (text: string) => setResumeText(text, "import");
/** 验收用：全部转调生产的统一文档 API，并且与工具共享同一份 store 模块实例。 */
export const __resumeText = () => currentResumeArtifact(getWorkspace())?.text ?? "";
export const __resumeIdentity = () => {
  const artifact = currentResumeArtifact(getWorkspace());
  return artifact ? { id: artifact.documentId, revision: artifact.revision } : null;
};
export const __createResumeSet = createResumeSet;
export const __switchResumeSet = switchResumeSet;
export const __deleteResumeSet = deleteResumeSet;
/* 改简历里的数字要能在对话里找到他的原话，验收就得能摆出那句原话。
   同理只从这里进出：脚本自己 import 一次 data/chat 会拿到第二份模块实例。 */
export const __newThread = newThread;
export const __say = (threadId: string, text: string) => addMsg(threadId, { role: "user", text });
export const __setProfile = setProfile;
/** Deterministic browser checks can preload search results without contacting external job sites. */
/** Deterministic export checks restore an exact tailored draft, including review decisions. */
export const __restoreTailored = restoreTailored;
/** 验收用：建一条真机会，跑完就删。
    公司名用一个自造的名字，故意的：这条模拟的是**用户自己录进来的**机会，不是随版本
    带的示例。示例那一批已经换成真公司（见 data/demo.ts），这里不跟着换——验收脚本
    要靠这个名字把自己造的那条挑出来删掉，撞上真公司名就有误删用户数据的风险。
    scripts/check-tools.mjs 与 check-agent.mjs 里写着同一个名字，改这里就要一起改。
    带 withQuestions 时顺手垫几道预测题——排模拟面试要有题才排得动。 */
/** jd 可以给空串：验收「没有招聘信息原文就出不了题」那一条要用。 */
export const __addOpp = (withQuestions = false, jd = "负责 AI 产品的规划与落地。") => {
  const o = newOpportunity({
    company: "星澜科技",
    role: "AI 产品经理",
    jd,
    justNow: "刚刚",
    sourceLabel: "验收",
    stageLabel: "刚收进",
  });
  if (withQuestions) {
    o.questions = ["先自我介绍一下", "讲一个你做过的推荐策略", "指标是怎么定的", "上线后怎么复盘的", "和算法怎么分工", "为什么想来我们这儿"].map(
      (q, i) => ({ q, why: "验收用", depth: i === 0 ? "warm-up" : "core", ready: false })
    );
  }
  addOpportunity(o);
  return o.id;
};
export const __dropOpp = () => {
  for (const o of getWorkspace().opportunities.filter((x) => x.company === "星澜科技" && !x.sample)) {
    removeOpportunity(o.id);
  }
};
/** 验收用：给刚创建的测试机会补一场完整模拟复盘。 */
export const __addMockRound = (oppId: string) =>
  addRound(oppId, {
    id: `mock-check-${secureRandomUuid()}`,
    kind: "mock",
    round: "压力面",
    title: "模拟面试 82 分",
    date: "2026-08-24T10:00:00.000Z",
    when: "刚刚",
    summary: "结构清楚，但关键数字的口径还需要补足。",
    body: [
      "## 总评",
      "能够直接回应问题；涉及结果时，需要说明数字的统计口径。",
      "",
      "## 评分",
      "| 维度 | 分数 | 依据 |",
      "| --- | --- | --- |",
      "| 结构化表达 | 4 | 先说结论，再说明过程。 |",
      "| 事实与细节 | 3 | 给出增长数字，但没有说明基准。 |",
      "| 岗位相关性 | 5 | 案例与目标岗位直接相关。 |",
      "| 临场表达与追问应对 | 4 | 连续追问下仍能保持清楚。 |",
    ],
  });

/** 撤销一条改动。撤销数据是存下来的，关掉页面回来照样撤得掉 */
export function undoStep(u: StepUndo): boolean {
  if (u.kind === "opp-add") {
    cancelRun(parseKey(u.oppId));
    removeOpportunity(u.oppId);
    return true;
  }
  if (u.kind === "opp-patch") {
    if (u.runKey) cancelRun(u.runKey);
    restoreOpportunityFields(u.oppId, u.before);
    return true;
  }
  if (u.kind === "opp-del") {
    const opportunity = u.opportunity as unknown as Opportunity;
    if (!opportunity?.id) return false;
    addOpportunity(opportunity);
    return true;
  }
  if (u.kind === "story-add") {
    removeStories(u.ids);
    return true;
  }
  if (u.kind === "tailor") {
    cancelRun(tailorKey(u.oppId, u.sourceSetId));
    restoreTailored(u.oppId, u.before as unknown as Parameters<typeof restoreTailored>[1], u.sourceSetId);
    return true;
  }
  if (u.kind === "resume-text") {
    /* 老记录没有稳定目标，无法证明该写哪一份；宁可提示无法撤销，也不能把 A 的旧稿
       写进用户此刻打开的 B。新记录则按完成后的 revision 乐观锁定目标文档。 */
    if (!u.setId || !u.expectedRevision) return false;
    return restoreResumeText({ id: u.setId, revision: u.expectedRevision }, u.before);
  }
  if (u.kind === "assistant-memory") {
    if (readAssistantMemory() !== u.after) return false;
    writeAssistantMemory(u.after, u.before);
    return true;
  }
  if (u.kind === "profile") {
    setProfile(u.before);
    return true;
  }
  if (u.kind === "round") {
    removeRound(u.oppId, u.roundId);
    if (u.before) {
      const restored = Object.fromEntries(
        Object.entries(u.before).map(([key, value]) => [key, value === null ? undefined : value])
      ) as Partial<Opportunity>;
      updateOpportunity(u.oppId, restored);
    }
    return true;
  }
  if (u.kind === "story-patch") {
    return updateStory(u.storyId, u.before as Partial<Story>);
  }
  if (u.kind === "story-del") {
    /* 整条原样加回去。addStory 会顺手撤掉那个删除记号，否则同步时它又被当成待删的 */
    const back = u.story as unknown as Story;
    if (!back?.id) return false;
    addStory(back);
    return true;
  }
  return false;
}
