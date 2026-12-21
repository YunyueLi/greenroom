/* ============================================================================
   岗位搜索计划与匹配分析
   ----------------------------------------------------------------------------
   本模块根据简历和用户输入生成可执行的搜索目标，并对检索结果进行分批匹配分析。
   分批处理用于控制单次上下文规模和输出完整性，同时支持并发执行。

   每条结果保留匹配分数、主要依据和首要待确认事项，供用户快速比较和进一步核对。
   ============================================================================ */

import { genJson } from "./gen";
import { multilingualQueryVariants, yearsBand, type JobFilters, type JobHit, type SourceId } from "./job-sources";
import { ApiError } from "./api";
import {
  jobSearchResumeMatches,
  type JobSearchResumeArtifactId,
} from "./job-search-contract";

/* ---- 从简历里定搜索词 --------------------------------------------------------- */

export interface SearchPlan {
  version: "job-search-plan-v8";
  id: string;
  createdAt: string;
  /** 计划与续跑游标所属的精确简历成品；旧计划缺少该字段时一律不可续跑。 */
  resumeArtifactId?: JobSearchResumeArtifactId;
  /** 可直接执行的搜索词，按相关性排序。 */
  queries: string[];
  queryEntries: SearchQuery[];
  targets: SearchTarget[];
  sources: SourceId[];
  filters: JobFilters;
  budget: SearchBudget;
  /** true 表示每个原始目标都已完成一次通用双语等价词校验；等价词保存在 queryEntries。 */
  translationComplete: boolean;
  /** 根据简历确定的目标岗位名称。 */
  titles: string[];
  /** 用于判断岗位相关性的核心能力关键词。 */
  keywords: string[];
  /** 对候选人职业定位的简要概括。 */
  read: string;
}

export interface SearchTarget {
  id: string;
  target: string;
  queryIds: string[];
  structure: SearchTargetStructure;
}

export interface SearchTargetStructure {
  original: string;
  normalized: string;
  roleCategory: string;
  businessDirection: string[];
  levels: string[];
  industryOrFunction: string[];
  experience?: [number, number];
  education?: string;
  location?: string;
  languages: Array<"zh" | "en">;
  employmentTypes: Array<"full-time" | "part-time" | "contract" | "internship">;
  /** 兼容旧存档；新计划以 employmentTypes 为准。 */
  employment?: string;
}

export interface SearchQuery {
  id: string;
  text: string;
  targetIds: string[];
  reason: "original" | "translated" | "normalized" | "structured" | "reordered";
  /** 原始目标及其完整语义等价词；官方来源只执行一次，但会在同一请求内匹配这些变体。 */
  variants: string[];
  basis: {
    role: string[];
    businessDirection: string[];
    levels: string[];
    employmentTypes: SearchTargetStructure["employmentTypes"];
    languages: SearchTargetStructure["languages"];
  };
}

export interface SearchBudget {
  maxRequests: number;
  maxHydrationRequests: number;
  maxScoringRequests: number;
  maxPagesPerSource: number;
  sourceConcurrency: number;
  scoringConcurrency: number;
  deadlineMs: number;
}

const cleanSearch = (value: string) => value.normalize("NFKC").replace(/[，,、/|]+/g, " ").replace(/\s+/g, " ").trim();
const folded = (value: string) => value.toLocaleLowerCase();
const targetIdentity = (value: string) => folded(cleanSearch(value)).replace(/\s+/g, "");
const LATIN_WORD = /^[a-z][a-z0-9+#.-]*$/i;

/**
 * 同一个岗位名常因中英文之间是否留空格而重复出现，例如“AI产品经理”和
 * “AI 产品经理”。搜索输入和搜索计划必须共用同一套去重规则，避免用户看到重复
 * 标签，也避免对同一目标重复请求所有招聘来源。
 */
export function dedupeSearchTargets(values: string[]): string[] {
  const unique = new Map<string, string>();
  for (const value of values) {
    const cleaned = cleanSearch(value);
    const identity = targetIdentity(cleaned);
    if (identity && !unique.has(identity)) unique.set(identity, cleaned);
  }
  return [...unique.values()];
}

/** 分词只用于生成不丢字、不改序的规范写法；原始输入始终是第一查询。 */
function targetSegments(value: string): string[] {
  const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
  const raw = [...segmenter.segment(value)]
    .filter((part) => part.isWordLike)
    .map((part) => part.segment.trim())
    .filter(Boolean);
  return raw;
}

type RoleDefinition = { role: string; aliases: string[] };

/**
 * 这是岗位结构目录，不是删词表。只在命中完整职位短语时分类；未命中的目标归入
 * “其他”，原词仍完整进入检索，绝不裁成更泛的“经理/工程师”。
 */
const ROLE_CATEGORIES: RoleDefinition[] = [
  { role: "解决方案架构师", aliases: ["解决方案架构师", "solutionsarchitect", "solutionarchitect"] },
  { role: "产品经理", aliases: ["产品经理", "productmanager"] },
  { role: "测试工程师", aliases: ["测试工程师", "qaengineer", "testengineer"] },
  { role: "研发工程师", aliases: ["研发工程师", "developmentengineer", "r&dengineer"] },
  { role: "系统工程师", aliases: ["系统工程师", "systemsengineer", "systemengineer"] },
  { role: "软件工程师", aliases: ["软件工程师", "softwareengineer"] },
  { role: "算法工程师", aliases: ["算法工程师", "algorithmengineer", "machinelearningengineer"] },
  { role: "数据工程师", aliases: ["数据工程师", "dataengineer"] },
  { role: "前端工程师", aliases: ["前端工程师", "frontendengineer"] },
  { role: "后端工程师", aliases: ["后端工程师", "backendengineer"] },
  { role: "全栈工程师", aliases: ["全栈工程师", "fullstackengineer"] },
  { role: "游戏策划", aliases: ["游戏策划", "gamedesigner"] },
  { role: "游戏运营", aliases: ["游戏运营", "gameoperations"] },
  { role: "产品运营", aliases: ["产品运营", "productoperations"] },
  { role: "商业化", aliases: ["商业化", "monetization"] },
  { role: "架构师", aliases: ["架构师", "architect"] },
  { role: "研究员", aliases: ["研究员", "researchscientist", "researcher"] },
  { role: "分析师", aliases: ["分析师", "analyst"] },
  { role: "设计师", aliases: ["设计师", "designer"] },
  { role: "工程师", aliases: ["工程师", "engineer"] },
  { role: "运营", aliases: ["运营", "operations"] },
  { role: "销售", aliases: ["销售", "sales"] },
  { role: "产品", aliases: ["产品", "product"] },
  { role: "业务", aliases: ["业务", "business"] },
].map((entry) => ({ ...entry, aliases: [...entry.aliases].sort((a, b) => b.length - a.length) }));

const LEVELS: Array<{ level: string; aliases: string[] }> = [
  { level: "高级", aliases: ["高级", "senior", "sr.", "sr"] },
  { level: "资深", aliases: ["资深", "staff"] },
  { level: "专家", aliases: ["专家", "principal"] },
  { level: "首席", aliases: ["首席", "chief"] },
  { level: "负责人", aliases: ["负责人", "head", "lead"] },
  { level: "总监", aliases: ["总监", "director"] },
  { level: "副总裁", aliases: ["副总裁", "vicepresident", "vp"] },
  { level: "初级", aliases: ["初级", "junior", "jr.", "jr"] },
  { level: "应届", aliases: ["应届", "校招", "毕业生", "graduate"] },
];

const EMPLOYMENT_TYPES: Array<{ type: SearchTargetStructure["employmentTypes"][number]; aliases: string[] }> = [
  { type: "internship", aliases: ["实习生", "实习", "internship", "intern"] },
  { type: "part-time", aliases: ["兼职", "parttime"] },
  { type: "contract", aliases: ["合同工", "合同", "外包", "contractor", "contract"] },
  { type: "full-time", aliases: ["全职", "fulltime"] },
];

function compactTarget(value: string): string {
  return folded(value).replace(/[\s·_\-/]+/g, "");
}

function locateRole(compact: string): { role: string; alias: string; index: number } | undefined {
  let chosen: { role: string; alias: string; index: number } | undefined;
  for (const definition of ROLE_CATEGORIES) {
    for (const rawAlias of definition.aliases) {
      const alias = compactTarget(rawAlias);
      const index = compact.indexOf(alias);
      if (index < 0) continue;
      if (!chosen || alias.length > chosen.alias.length || (alias.length === chosen.alias.length && index < chosen.index)) {
        chosen = { role: definition.role, alias, index };
      }
    }
  }
  return chosen;
}

const ENGLISH_ROLE_LABELS: Record<string, string> = {
  solutionsarchitect: "solutions architect", solutionarchitect: "solution architect", productmanager: "product manager",
  qaengineer: "QA engineer", testengineer: "test engineer", developmentengineer: "development engineer",
  "r&dengineer": "R&D engineer", systemsengineer: "systems engineer", systemengineer: "system engineer",
  softwareengineer: "software engineer", algorithmengineer: "algorithm engineer", machinelearningengineer: "machine learning engineer",
  dataengineer: "data engineer", frontendengineer: "frontend engineer", backendengineer: "backend engineer",
  fullstackengineer: "full-stack engineer", gamedesigner: "game designer", gameoperations: "game operations",
  productoperations: "product operations", monetization: "monetization", architect: "architect", researchscientist: "research scientist",
  researcher: "researcher", analyst: "analyst", designer: "designer", engineer: "engineer", operations: "operations",
  sales: "sales", product: "product", business: "business",
};

function extractControlled<T extends string>(
  value: string,
  definitions: Array<{ value: T; aliases: string[] }>,
): { values: T[]; remainder: string } {
  const found: Array<{ value: T; index: number }> = [];
  let remainder = value;
  for (const definition of definitions) {
    for (const rawAlias of [...definition.aliases].sort((a, b) => b.length - a.length)) {
      const alias = compactTarget(rawAlias);
      let index = remainder.indexOf(alias);
      while (index >= 0) {
        found.push({ value: definition.value, index });
        remainder = `${remainder.slice(0, index)}${remainder.slice(index + alias.length)}`;
        index = remainder.indexOf(alias);
      }
    }
  }
  return {
    values: [...new Set(found.sort((a, b) => a.index - b.index).map((item) => item.value))],
    remainder,
  };
}

function joinSegments(parts: string[]): string {
  return parts.reduce((out, token) => {
    if (!out) return token;
    const previous = out.at(-1) ?? "";
    return `${out}${LATIN_WORD.test(previous) || LATIN_WORD.test(token) ? " " : ""}${token}`;
  }, "");
}

function parseTargetStructure(
  target: string,
  filters: JobFilters,
  suppliedVariants: string[] = [],
): { structure: SearchTargetStructure; segments: string[] } {
  const segments = targetSegments(target);
  const normalized = cleanSearch(joinSegments(segments));
  const compact = compactTarget(target);
  const role = locateRole(compact);
  const withoutRole = role ? `${compact.slice(0, role.index)}${compact.slice(role.index + role.alias.length)}` : compact;
  const levelResult = extractControlled(withoutRole, LEVELS.map((item) => ({ value: item.level, aliases: item.aliases })));
  const employmentResult = extractControlled(levelResult.remainder, EMPLOYMENT_TYPES.map((item) => ({ value: item.type, aliases: item.aliases })));
  const direction = employmentResult.remainder.replace(/^[^a-z0-9一-龥]+|[^a-z0-9一-龥]+$/g, "");
  const directionLabel = direction.replace(/^ai(?=$|[a-z一-龥])/i, "AI");
  const businessDirection = directionLabel && !/^\d+$/.test(directionLabel) ? [directionLabel] : [];
  const location = filters.location?.cityName || filters.location?.regionName || filters.location?.countryName || filters.locationText;
  const inferredLanguages: SearchTargetStructure["languages"] = [
    ...(/\p{Script=Han}/u.test(target) ? ["zh" as const] : []),
    ...(/[a-z]/i.test(target) ? ["en" as const] : []),
  ];
  const hasControlledEnglishVariant = multilingualQueryVariants(target, suppliedVariants)
    .some((variant) => variant !== target.trim() && !/\p{Script=Han}/u.test(variant));
  const languages: SearchTargetStructure["languages"] = filters.lang
    ? [filters.lang]
    : inferredLanguages.length || hasControlledEnglishVariant
      ? [...new Set([...inferredLanguages, ...(hasControlledEnglishVariant ? ["en" as const] : [])])]
      : ["zh", "en"];
  const roleCategory = role
    ? (!/\p{Script=Han}/u.test(target) && ENGLISH_ROLE_LABELS[role.alias] ? ENGLISH_ROLE_LABELS[role.alias] : role.role)
    : "其他";
  return {
    segments,
    structure: {
      original: target,
      normalized: normalized || target,
      roleCategory,
      businessDirection,
      levels: levelResult.values,
      industryOrFunction: [...new Set([...businessDirection, roleCategory])],
      experience: filters.years,
      location,
      languages,
      employmentTypes: employmentResult.values,
      employment: employmentResult.values[0],
    },
  };
}

function expandedQueries(
  target: string,
  filters: JobFilters,
  suppliedVariants: string[] = [],
): { text: string; reason: SearchQuery["reason"]; basis: SearchQuery["basis"] }[] {
  const parsed = parseTargetStructure(target, filters, suppliedVariants);
  const { segments, structure } = parsed;
  const basis = {
    role: [structure.roleCategory],
    businessDirection: structure.businessDirection,
    levels: structure.levels,
    employmentTypes: structure.employmentTypes,
    languages: structure.languages,
  };
  const candidates: { text: string; reason: SearchQuery["reason"]; basis: SearchQuery["basis"] }[] = [{ text: target, reason: "original", basis }];
  const add = (parts: string[], reason: SearchQuery["reason"]) => {
    if (!parts.length) return;
    const text = cleanSearch(joinSegments(parts));
    if (text && folded(text) !== folded(target) && !candidates.some((item) => folded(item.text) === folded(text))) {
      candidates.push({ text, reason, basis });
    }
  };
  /* 翻译只能来自完整覆盖输入的受控词汇表；无法覆盖任一中文片段时不会生成宽泛英文词。
     reason 与原目标结构一并写入计划，后续回执可以追溯该查询为何产生。 */
  for (const translated of multilingualQueryVariants(target, suppliedVariants).slice(1)) add([translated], "translated");
  if (structure.normalized && folded(structure.normalized) !== folded(target)) add(segments, "normalized");
  if (structure.roleCategory !== "其他") {
    const role = locateRole(compactTarget(target));
    const levelBeforeRole = !!role && LEVELS.some((definition) => definition.aliases.some((alias) => {
      const index = compactTarget(target).indexOf(compactTarget(alias));
      return index >= 0 && index < role.index;
    }));
    const roleAndLevel = levelBeforeRole
      ? [...structure.levels, structure.roleCategory]
      : [structure.roleCategory, ...structure.levels];
    add([...structure.businessDirection, ...structure.employmentTypes, ...roleAndLevel], "structured");
  }
  /* 只允许把尾部拉丁修饰词前置；所有原分词仍恰好出现一次，业务方向和岗位都不丢。 */
  const trailing = segments.at(-1);
  if (segments.length > 1 && trailing && LATIN_WORD.test(trailing) && segments.slice(0, -1).some((part) => !LATIN_WORD.test(part))) {
    add([trailing, ...segments.slice(0, -1)], "reordered");
  }
  return candidates.slice(0, 4);
}
function stableSearchId(prefix: string, value: string): string {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}

/** 查询词汇表有版本，计划保留每条扩展的目标和依据；执行记录只引用稳定 id。 */
export function compileJobSearchPlan(
  rawTargets: string[],
  sources: SourceId[] = [],
  filters: JobFilters = {},
  translatedTargetVariants: Record<string, string[]> = {},
  translationComplete = false,
  resumeArtifactId?: JobSearchResumeArtifactId,
): SearchPlan {
  const unique = dedupeSearchTargets(rawTargets);
  const officialSources = sources.filter((source): source is SourceId => source === "cn" || source === "ats");
  const queryMap = new Map<string, SearchQuery>();
  const targetDrafts = unique.map((target) => {
    const suppliedVariants = translatedTargetVariants[targetIdentity(target)] ?? [];
    const variants = multilingualQueryVariants(target, suppliedVariants);
    const targetId = stableSearchId("target", targetIdentity(target));
    const parsed = parseTargetStructure(target, filters, variants);
    const candidates = expandedQueries(target, filters, variants);
    const queryIds: string[] = [];
    for (const candidate of candidates) {
      const key = folded(candidate.text);
      const id = stableSearchId("query", key);
      const current = queryMap.get(key);
      if (current) {
        if (!current.targetIds.includes(targetId)) current.targetIds.push(targetId);
        current.variants = [...new Set([...current.variants, ...(candidate.reason === "original" ? variants : [])])];
      } else {
        queryMap.set(key, {
          id,
          text: candidate.text,
          targetIds: [targetId],
          reason: candidate.reason,
          variants: candidate.reason === "original" ? variants : multilingualQueryVariants(candidate.text),
          basis: candidate.basis,
        });
      }
      queryIds.push(id);
    }
    return { id: targetId, target, queryIds: [...new Set(queryIds)], structure: parsed.structure };
  });
  const queryEntries = [...queryMap.values()];
  const createdAt = new Date().toISOString();
  return {
    version: "job-search-plan-v8",
    id: stableSearchId("plan", `v8|${unique.map(targetIdentity).join("|")}|${officialSources.join(",")}|${JSON.stringify(filters)}|${JSON.stringify(translatedTargetVariants)}${resumeArtifactId === undefined ? "" : `|resume:${resumeArtifactId ?? "none"}`}`),
    createdAt,
    ...(resumeArtifactId !== undefined ? { resumeArtifactId } : {}),
    read: "",
    titles: unique,
    keywords: [],
    queries: queryEntries.map((entry) => entry.text),
    queryEntries,
    targets: targetDrafts,
    sources: officialSources,
    filters,
    translationComplete,
    budget: {
      /* 214 个官方入口按每入口“列表 1 + 最多 5 条详情”的安全上界一次容纳。
         实际消耗仍只累计 Worker 回执，120 秒截止或用户取消会先留下检查点。 */
      maxRequests: 1_500,
      maxHydrationRequests: 60,
      maxScoringRequests: 10,
      maxPagesPerSource: 20,
      sourceConcurrency: 4,
      scoringConcurrency: 2,
      deadlineMs: 120_000,
    },
  };
}

export type JobQueryTranslator = (
  targets: string[],
  signal?: AbortSignal,
) => Promise<Record<string, string[]>>;

/** 模型只翻完整查询，不拆职位核心；输入原文必须原样回传，避免错位套用译词。 */
export const translateJobSearchTargets: JobQueryTranslator = async (rawTargets, signal) => {
  const targets = dedupeSearchTargets(rawTargets);
  if (!targets.length) return {};
  const reply = await genJson<{ items?: Array<{ source?: unknown; zh?: unknown; en?: unknown }> }>(
    "job.translate_queries",
    { brief: JSON.stringify({ queries: targets }) },
    { signal },
  );
  const items = Array.isArray(reply.items) ? reply.items : [];
  const result: Record<string, string[]> = {};
  for (const target of targets) {
    const item = items.find((candidate) => typeof candidate.source === "string"
      && targetIdentity(candidate.source) === targetIdentity(target));
    if (!item) throw new ApiError("bad-reply", `岗位查询“${target}”缺少双语等价词`);
    const variants = [item.zh, item.en]
      .filter((value): value is string => typeof value === "string")
      .map(cleanSearch)
      .filter((value) => value && value.length <= 160 && targetIdentity(value) !== targetIdentity(target));
    const needsEnglish = /\p{Script=Han}/u.test(target);
    const hasEquivalent = variants.some((variant) => needsEnglish
      ? /[a-z]/i.test(variant) && !/\p{Script=Han}/u.test(variant)
      : /\p{Script=Han}/u.test(variant));
    if (!hasEquivalent) throw new ApiError("bad-reply", `岗位查询“${target}”没有完整的目标语种等价词`);
    result[targetIdentity(target)] = variants;
  }
  return result;
};

/** 页面与对话助手共用的通用查询计划入口；译词随计划落盘，恢复时不再次猜测。 */
export async function buildJobSearchPlan(
  rawTargets: string[],
  sources: SourceId[] = [],
  filters: JobFilters = {},
  signal?: AbortSignal,
  translator: JobQueryTranslator = translateJobSearchTargets,
  resumeArtifactId?: JobSearchResumeArtifactId,
): Promise<SearchPlan> {
  const unique = dedupeSearchTargets(rawTargets);
  const translations = await translator(unique, signal);
  return compileJobSearchPlan(unique, sources, filters, translations, true, resumeArtifactId);
}


export async function planSearch(
  resume: string,
  signal?: AbortSignal,
  sources: SourceId[] = [],
  filters: JobFilters = {},
  resumeArtifactId?: JobSearchResumeArtifactId,
): Promise<SearchPlan> {
  const p = await genJson<Partial<Pick<SearchPlan, "queries" | "titles" | "keywords" | "read">>>("job.plan", { brief: "简历：\n\n" + resume.slice(0, 8000) }, { signal });
  const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean).slice(0, n) : []);
  const titles = arr(p.titles, 24);
  const queries = arr(p.queries, 24);
  const plan = await buildJobSearchPlan(queries.length ? queries : titles, sources, filters, signal, undefined, resumeArtifactId);
  return { ...plan, read: String(p.read ?? ""), titles, keywords: arr(p.keywords, 30) };
}

/* ---- 给搜回来的岗位打分 -------------------------------------------------------- */

export interface Scored {
  /** JobHit.id */
  id: string;
  score: number;
  /** 匹配分数的主要依据。 */
  why: string;
  /** 首要待确认事项；没有时为空。 */
  gap: string;
}

export type HardGapKind = "role" | "experience" | "graduation" | "degree";
export interface HardGap {
  kind: HardGapKind;
  required?: number | string;
  actual?: number | string;
}

export interface CandidateProfile {
  graduationYear?: number;
  maxYears?: number;
  degree?: number;
  roleFamilies: string[];
}

export type MatchedHit = JobHit & Scored & {
  hardGaps?: HardGap[];
  /** 这条匹配结论所依据的简历成品；缺少时不得作为任何简历的缓存复用。 */
  resumeArtifactId?: JobSearchResumeArtifactId;
};

/** 保留岗位来源事实，但清掉只对某份简历成立的分数、解释与硬门槛。 */
export function clearJobSearchResumeAssessment(hits: MatchedHit[]): MatchedHit[] {
  return hits.map((hit) => ({
    ...hit,
    score: -1,
    why: "",
    gap: "",
    hardGaps: undefined,
    resumeArtifactId: undefined,
  }));
}

const ROLE_FAMILIES: [string, RegExp][] = [
  ["ml", /算法|机器学习|深度学习|人工智能|大模型|智能体|推荐系统|计算机视觉|自然语言|\b(?:machine learning|data scientist|ai engineer|llm|nlp)\b/i],
  ["data", /数据分析|商业分析|数据工程|\b(?:data analyst|business analyst|data engineer)\b/i],
  ["product", /产品(?:经理|负责人|运营)|\bproduct (?:manager|lead|operations)\b/i],
  ["sales", /销售|商务拓展|客户经理|渠道|\b(?:sales|account executive|business development)\b/i],
  ["support", /客服|客户成功|技术支持|\b(?:customer service|customer success|technical support)\b/i],
  ["frontend", /前端|客户端|\b(?:front[- ]?end|ios|android)\b/i],
  ["backend", /后端|服务端|全栈|\b(?:back[- ]?end|full[- ]?stack)\b/i],
  ["design", /设计师|用户体验|交互设计|视觉设计|\b(?:product designer|ux|ui designer)\b/i],
  ["marketing", /市场|品牌|营销|公关|\b(?:marketing|brand|public relations)\b/i],
  ["finance", /财务|会计|审计|投资|风控|\b(?:finance|accountant|auditor|investment|risk)\b/i],
  ["hr", /人力资源|招聘|组织发展|\b(?:human resources|recruiter|talent acquisition)\b/i],
  ["legal", /法务|律师|合规|\b(?:legal|counsel|attorney|compliance)\b/i],
];

const DEGREE = { associate: 1, bachelor: 2, master: 3, doctor: 4 } as const;

function families(text: string): string[] {
  return ROLE_FAMILIES.filter(([, pattern]) => pattern.test(text)).map(([id]) => id);
}

/** 从用户自己的简历和明确搜索词读硬条件。不确定就留空，绝不拿猜测淘汰岗位。 */
export function candidateProfile(
  resume: string,
  desiredRoles: string[],
  nowYear = new Date().getFullYear(),
  targetStructures: SearchTargetStructure[] = [],
): CandidateProfile {
  const text = resume.slice(0, 12_000);
  const years = [...text.matchAll(/(?:预计|预期|将于)?\s*(20\d{2})\s*年?\s*(?:毕业|毕业生|应届)|(?:毕业时间|毕业年份|class of)\s*[:：]?\s*(20\d{2})/gi)]
    .map((m) => Number(m[1] || m[2]))
    .filter((n) => n >= nowYear - 10 && n <= nowYear + 10);
  const graduationYear = years.length ? Math.max(...years) : undefined;
  const explicitYears = [...text.matchAll(/(?:拥有|具备|累计|工作经验)\s*(\d{1,2})\s*年|(?:over|more than)\s*(\d{1,2})\s*years?\s+(?:of )?experience/gi)]
    .map((m) => Number(m[1] || m[2]))
    .filter(Number.isFinite);
  const maxYears = graduationYear && graduationYear >= nowYear
    ? 1
    : explicitYears.length
      ? Math.max(...explicitYears)
      : undefined;
  const degree = /博士|ph\.?d|doctorate/i.test(text)
    ? DEGREE.doctor
    : /硕士|研究生|master/i.test(text)
      ? DEGREE.master
      : /本科|学士|bachelor/i.test(text)
        ? DEGREE.bachelor
        : /大专|专科|associate degree/i.test(text)
          ? DEGREE.associate
          : undefined;
  return {
    graduationYear,
    maxYears,
    degree,
    roleFamilies: [...new Set(families([
      ...desiredRoles,
      ...targetStructures.flatMap((structure) => [structure.roleCategory, ...structure.businessDirection, ...structure.industryOrFunction]),
    ].join(" ")))],
  };
}

function requiredDegree(text: string): number | undefined {
  if (/(?:博士|ph\.?d|doctorate)(?:学历|学位)?\s*(?:及以上|以上|required|必须|要求)/i.test(text)) return DEGREE.doctor;
  if (/(?:硕士|研究生|master)(?:学历|学位)?\s*(?:及以上|以上|required|必须|要求)/i.test(text)) return DEGREE.master;
  if (/(?:本科|学士|bachelor)(?:学历|学位)?\s*(?:及以上|以上|required|必须|要求)/i.test(text)) return DEGREE.bachelor;
  return undefined;
}

function cohortYears(text: string): number[] {
  const out = [...text.matchAll(/(20\d{2})\s*届|class of\s*(20\d{2})/gi)].map((m) => Number(m[1] || m[2]));
  const range = text.match(/(20\d{2})\s*(?:[-–~至到\/]|和)\s*(20\d{2})\s*(?:届|年毕业)/);
  if (range) for (let y = Number(range[1]); y <= Number(range[2]); y++) out.push(y);
  return [...new Set(out.filter(Number.isFinite))];
}

/** 硬门槛只做确定性排除；没有明确证据的一律交给后面的软排序。 */
export function hardGapsFor(h: JobHit, profile: CandidateProfile): HardGap[] {
  const gaps: HardGap[] = [];
  const text = `${h.role}\n${h.jd ?? h.snippet ?? ""}`;
  const jobFamilies = families(h.role);
  if (profile.roleFamilies.length && jobFamilies.length && !jobFamilies.some((x) => profile.roleFamilies.includes(x))) {
    gaps.push({ kind: "role", required: jobFamilies.join(","), actual: profile.roleFamilies.join(",") });
  }
  const band = yearsBand(text);
  if (profile.maxYears !== undefined && band && band[0] > profile.maxYears) {
    gaps.push({ kind: "experience", required: band[0], actual: profile.maxYears });
  }
  const cohorts = cohortYears(text);
  if (profile.graduationYear && cohorts.length && !cohorts.includes(profile.graduationYear)) {
    gaps.push({ kind: "graduation", required: cohorts.join("/"), actual: profile.graduationYear });
  }
  const degree = requiredDegree(text);
  if (degree && profile.degree && degree > profile.degree) {
    gaps.push({ kind: "degree", required: degree, actual: profile.degree });
  }
  return gaps;
}

export function attachHardGaps(hits: JobHit[], profile: CandidateProfile): (JobHit & { hardGaps?: HardGap[] })[] {
  return hits.map((hit) => {
    const hardGaps = hardGapsFor(hit, profile);
    return hardGaps.length ? { ...hit, hardGaps } : hit;
  });
}


function brief(h: JobHit): string {
  return [
    `id: ${h.id}`,
    `${h.company} — ${h.role}`,
    h.location && `地点：${h.location}`,
    h.comp && `薪资：${h.comp}`,
    h.snippet && `摘要：${h.snippet}`,
    h.jd && h.jd.length > (h.snippet?.length ?? 0) && `要求：${h.jd.slice(0, 700)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * 一批多少条。导出是因为订阅页要照这个数算「找一轮岗位大概花多少」——
 * 一批一次调用，批数直接决定价钱。这个数改了价目就得跟着改，所以只能有一处。
 */
export const SCORE_BATCH = 8;

export interface ScoreBudgetOptions {
  maxRequests: number;
  concurrency: number;
  onRequest?: () => void;
  onUsage?: (usage: { requests: number; unprocessed: number }) => void;
}

class ScoreBudgetReached extends Error {}

/**
 * 一批一批打分，批与批之间并行。
 * onBatch 每批出结果就喊一声，界面可以边出边排序，不用等全部跑完。
 */
export async function scoreHits(
  resume: string,
  hits: JobHit[],
  onBatch?: (done: number, total: number, partial: MatchedHit[]) => void,
  signal?: AbortSignal,
  batchSize = SCORE_BATCH,
  budget: ScoreBudgetOptions = { maxRequests: Number.POSITIVE_INFINITY, concurrency: 2 },
): Promise<MatchedHit[]> {
  if (!hits.length) return [];
  const batches: JobHit[][] = [];
  for (let i = 0; i < hits.length; i += batchSize) batches.push(hits.slice(i, i + batchSize));

  const head = "候选人简历：\n\n" + resume.slice(0, 6000) + "\n\n---\n\n";
  let done = 0;
  let nextBatch = 0;
  let requests = 0;
  let unprocessed = 0;
  const partial: MatchedHit[] = [];
  const results: MatchedHit[][] = new Array(batches.length);
  const runBatch = async (batch: JobHit[], batchIndex: number) => {
      let attempted = false;
      /* 一批的输出量按条数走：每条要写 id、分数、一句理由、一句短板，
         预算给紧了 JSON 会被截断在半路，整批解析失败、全掉进「没评上分」。
         实测搜一次六十条里四十八条没分，就是这么来的。 */
      const ask = () => {
        if (requests >= budget.maxRequests) throw new ScoreBudgetReached("scoring request budget reached");
        requests++;
        attempted = true;
        budget.onRequest?.();
        return genJson<{ items?: Partial<Scored>[] }>(
          "job.score",
          { brief: head + "待判断的岗位：\n\n" + batch.map(brief).join("\n\n---\n\n") },
          { signal }
        );
      };
      let one: MatchedHit[];
      try {
        let r: { items?: Partial<Scored>[] };
        try {
          r = await ask();
        } catch (e) {
          /* 截断、多带一句解释这类失败重来一次多半就好。整批标成「没评上分」
             对用户是最差的结果——他看着一屏灰字，不知道为什么，也没得重试。 */
          if (signal?.aborted) throw e;
          r = await ask();
        }
        const byId = new Map((r.items ?? []).filter((x) => x?.id).map((x) => [String(x.id), x]));
        one = batch.map((h) => {
          const s = byId.get(h.id);
          return {
            ...h,
            score: Math.max(0, Math.min(100, Math.round(Number(s?.score) || 0))),
            why: String(s?.why ?? ""),
            gap: String(s?.gap ?? ""),
          };
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        if (!attempted && e instanceof ScoreBudgetReached) unprocessed += batch.length;
        // 这一批判断失败就标成未评分（-1），界面照样列出来，不要整次搜索白跑
        one = batch.map((h) => ({ ...h, score: -1, why: "", gap: "" }));
      } finally {
        done++;
      }
      partial.push(...one!);
      onBatch?.(done, batches.length, partial.slice().sort((a, b) => b.score - a.score));
      results[batchIndex] = one!;
  };
  const workers = Array.from({ length: Math.max(1, Math.min(Math.floor(budget.concurrency) || 1, batches.length)) }, async () => {
    while (nextBatch < batches.length) {
      const index = nextBatch++;
      await runBatch(batches[index], index);
    }
  });
  await Promise.all(workers);
  budget.onUsage?.({ requests, unprocessed });
  return results.flat().sort((a, b) => b.score - a.score);
}
