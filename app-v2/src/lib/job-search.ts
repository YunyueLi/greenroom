import {
  SOURCES,
  atsAuditIdentity,
  dedupeJobHits,
  estimateJobSearchRequests,
  hydrateJdsWithReceipts,
  isJobSearchRequestFailure,
  mergeSourceReportFacts,
  OFFICIAL_ATS_CHANNEL_IDS,
  officialQueryVariants,
  searchJobs,
  sourceIncomplete,
  sourceAuditIdentityForReport,
  sourceFailed,
  type JobFilters,
  type JobHit,
  type JobHydrationReceipt,
  type SearchOutcome,
  type SourceId,
  type SourceReport,
  type SourceStatus,
} from "./job-sources";
import {
  attachHardGaps,
  candidateProfile,
  scoreHits,
  type MatchedHit,
  compileJobSearchPlan,
  type SearchPlan,
} from "./job-match";
import {
  jobSearchResumeMatches,
  type JobSearchResumeArtifactId,
} from "./job-search-contract";
import { secureRandomUuid } from "./secure-id";
import { OFFICIAL_JOB_DIRECTORY_PAGE_SIZE } from "./job-search-contract";
import type { ApiError } from "./api";

export { buildJobSearchPlan, compileJobSearchPlan } from "./job-match";

export interface JobSearchReceipt {
  attemptId: string;
  attemptNumber: number;
  unitId: string;
  executionId: string;
  planId: string;
  queryId: string;
  query: string;
  /** 批量官方目录一次读取覆盖的全部查询；旧回执可只有上面的单值字段。 */
  queryIds?: string[];
  queries?: string[];
  /** 本次官方目录请求实际使用的受控多语种查询；用于审计召回意图。 */
  queryVariants?: string[];
  targetIds: string[];
  sourceId: SourceId;
  page: number;
  /** 该次尝试开始时的精确来源游标；失败后只恢复这一细来源。 */
  cursor?: string;
  channelId?: string;
  channelIds?: string[];
  status: "complete" | "partial";
  count: number;
  requests: number;
  startedAt: string;
  finishedAt: string;
  sources: SourceReport[];
}

export interface SearchExecutionUnit {
  id: string;
  queryId: string;
  /** 官方目录批次同时服务的原始目标查询。 */
  queryIds?: string[];
  sourceId: SourceId;
  /** ATS 目录内具体招聘入口；每个入口拥有独立游标、页数和失败状态。 */
  channelId?: string;
  /** 一次目录调用最多八个已核验入口；失败仍按 SourceReport 拆回单入口。 */
  channelIds?: string[];
  /** 国内官方目录内具体公司来源；失败重试时只执行这一家公司。 */
  cnSourceId?: string;
  page: number;
  /** 自上次用户确认继续以来，该细来源自动推进的页数。 */
  segmentPage: number;
  /** 官方目录返回的不可解释续页令牌；只原样交还同一查询。 */
  cursor?: string;
  /** 单入口失败重试使用的细来源游标，不得拿目录游标代替。 */
  sourceCursor?: string;
}

export interface SearchExecutionState {
  version: "job-search-execution-v2";
  /** 缺少此字段的是按 query × company 展开的旧队列，加载时必须先做一次确定性升级。 */
  fanoutVersion?: "official-company-v1";
  id: string;
  planId: string;
  page: number;
  queue: SearchExecutionUnit[];
  /** 达到单来源安全页数后暂存，其他来源继续；不会从执行状态中丢失。 */
  deferredUnits: SearchExecutionUnit[];
  nextIndex: number;
  /** 当前一次用户触发的预算消耗；续跑时归零。 */
  requestCost: number;
  /** 整个持久队列累计的真实上游请求成本。 */
  totalRequestCost: number;
  hydrationRequestCost: number;
  scoringRequestCost: number;
  unprocessedHydration: number;
  unprocessedScoring: number;
  hasMoreByUnit: Record<string, boolean>;
  nextCursorByUnit: Record<string, string>;
  /** 本轮已经结束尝试的 work item；失败事实保留在回执中，由独立入口重试。 */
  completedUnitIds: Record<string, boolean>;
  /** 每个 query/source/page work item 已执行的次数；恢复后继续递增。 */
  attemptsByUnit: Record<string, number>;
  status: "ready" | "running" | "partial" | "exhausted" | "limit-reached";
  startedAt: string;
  updatedAt: string;
}

export interface SearchLoginContinuation {
  version: "job-search-login-continuation-v2";
  action: "continue" | "retry";
  planId: string;
  executionId: string;
  resumeArtifactId: JobSearchResumeArtifactId;
}

/**
 * 登录前只记录稳定身份，不复制整份搜索结果或游标。登录返回后必须与工作区里仍保存的
 * plan/execution 同时匹配，才能继续同一次任务；任何一项变化都拒绝误续跑。
 */
export function createSearchLoginContinuation(
  plan: SearchPlan | null | undefined,
  execution: SearchExecutionState | null | undefined,
  action: SearchLoginContinuation["action"],
  resumeArtifactId: JobSearchResumeArtifactId,
): SearchLoginContinuation | null {
  if (!plan || !jobSearchResumeMatches(plan.resumeArtifactId, resumeArtifactId)
    || !isSearchExecutionState(execution, plan.id)) return null;
  if (execution.nextIndex >= execution.queue.length) return null;
  return {
    version: "job-search-login-continuation-v2",
    action,
    planId: plan.id,
    executionId: execution.id,
    resumeArtifactId,
  };
}

export function resolveSearchLoginContinuation(
  value: unknown,
  plan: SearchPlan | null | undefined,
  execution: SearchExecutionState | null | undefined,
  resumeArtifactId: JobSearchResumeArtifactId,
): { action: SearchLoginContinuation["action"]; execution: SearchExecutionState } | null {
  if (!value || typeof value !== "object" || !plan || !isSearchExecutionState(execution, plan.id)) return null;
  const intent = value as Partial<SearchLoginContinuation>;
  if (intent.version !== "job-search-login-continuation-v2"
    || (intent.action !== "continue" && intent.action !== "retry")
    || intent.planId !== plan.id
    || intent.executionId !== execution.id
    || !jobSearchResumeMatches(intent.resumeArtifactId, resumeArtifactId)
    || !jobSearchResumeMatches(plan.resumeArtifactId, resumeArtifactId)
    || execution.nextIndex >= execution.queue.length) return null;
  return { action: intent.action, execution };
}

export interface PlannedSearchOutcome extends SearchOutcome {
  plan: SearchPlan;
  receipts: JobSearchReceipt[];
  execution: SearchExecutionState;
  /** 仅供本轮调用方诊断；不伪造成来源回执，不写入用户可见文案或工作区存档。 */
  requestFailures?: Array<{ unitId: string; error: ApiError }>;
  nextPage?: number;
  exhausted: boolean;
  limitReached: boolean;
  budget: {
    usedRequests: number;
    totalRequests: number;
    remainingRequests: number;
    hydrationRequests: number;
    scoringRequests: number;
    unprocessedHydration: number;
    unprocessedScoring: number;
  };
}

export interface FinalizedJobSearch {
  hits: MatchedHit[];
  scoredCount: number;
  excludedCount: number;
  hydration: JobHydrationReceipt[];
  usage: {
    hydrationRequests: number;
    scoringRequests: number;
    unprocessedHydration: number;
    unprocessedScoring: number;
  };
}

export interface CompletedJobSearchOutcome extends PlannedSearchOutcome {
  hits: MatchedHit[];
  hydration: JobHydrationReceipt[];
  scoredCount: number;
  excludedCount: number;
}

/** 来源未穷尽不妨碍交付已核实岗位；只有确定的零结果才可替换已有快照。
 * 两个入口在来源核验后即可发布；正文与匹配是后续补充，仍须检查取消与写入归属。 */
export function shouldFinalizeJobSearch(
  outcome: Pick<PlannedSearchOutcome, "hits" | "sources" | "execution">,
): boolean {
  if (outcome.hits.length > 0) return true;
  const pending = outcome.execution.queue.some((unit) => !outcome.execution.completedUnitIds[unit.id])
    || outcome.execution.deferredUnits.length > 0;
  return !pending && !outcome.sources.some((source) => sourceIncomplete(source.status));
}

/** 一轮匹配从开始到落盘只使用这一份冻结快照，正文与身份不可拆开重读。 */
export interface JobSearchResumeSnapshot {
  text: string;
  artifactId: JobSearchResumeArtifactId;
}

function matchFingerprint(hit: JobHit): string {
  return [hit.company, hit.role, hit.location, hit.jd ?? "", hit.snippet ?? ""].join("\u0000");
}

/** 独立匹配分析的正文补全、硬门槛、评分流水线；不属于岗位检索的交付门槛。 */
export async function finalizeJobSearchHits(
  plan: SearchPlan,
  hits: JobHit[],
  resume: JobSearchResumeSnapshot,
  signal?: AbortSignal,
  previous: MatchedHit[] = [],
  onScore?: (done: number, total: number, partial: MatchedHit[], hydration: JobHydrationReceipt[]) => void,
  remainingBudget = plan.budget.maxRequests,
): Promise<FinalizedJobSearch> {
  const profile = candidateProfile(
    resume.text,
    [...plan.queries, ...plan.titles],
    new Date().getFullYear(),
    plan.targets.map((target) => target.structure),
  );
  const gated = attachHardGaps(hits, profile);
  const rejected = gated.filter((hit) => hit.hardGaps?.length);
  const eligible = gated.filter((hit) => !hit.hardGaps?.length);
  const hydrationLimit = Math.max(0, Math.min(plan.budget.maxHydrationRequests, remainingBudget));
  const hydration = await hydrateJdsWithReceipts(eligible, signal, hydrationLimit);
  const hydrated = attachHardGaps(hydration.hits, profile);
  const hydratedRejected = hydrated.filter((hit) => hit.hardGaps?.length);
  const ready = hydrated.filter((hit) => !hit.hardGaps?.length);
  const excluded = [...new Map([...rejected, ...hydratedRejected].map((hit) => [hit.id, hit])).values()]
    .slice(0, 80)
    .map((hit) => ({ ...hit, score: 0, why: "", gap: "", resumeArtifactId: resume.artifactId } as MatchedHit));
  const previousById = new Map(previous.map((hit) => [hit.id, hit]));
  const stable = ready.flatMap((hit) => {
    const prior = previousById.get(hit.id);
    return prior && prior.score >= 0
      && jobSearchResumeMatches(prior.resumeArtifactId, resume.artifactId)
      && matchFingerprint(prior) === matchFingerprint(hit)
      ? [{ ...hit, score: prior.score, why: prior.why, gap: prior.gap, hardGaps: prior.hardGaps, resumeArtifactId: resume.artifactId }]
      : [];
  });
  const stableIds = new Set(stable.map((hit) => hit.id));
  const toScore = ready.filter((hit) => !stableIds.has(hit.id));
  let scoreUsage = { requests: 0, unprocessed: 0 };
  const bindResume = (hit: MatchedHit): MatchedHit => ({ ...hit, resumeArtifactId: resume.artifactId });
  const scored = resume.text.trim()
    ? await scoreHits(
      resume.text,
      toScore,
      (done, total, partial) => {
        const assessed = new Map([...stable, ...partial.map(bindResume)].map(hit => [hit.id, hit]));
        // A completed batch enriches the published list; it must not remove waiting jobs.
        const visible = ready.map(hit => assessed.get(hit.id)
          ?? bindResume({ ...hit, score: -1, why: "", gap: "" }));
        onScore?.(done, total, [...visible, ...excluded], hydration.receipts);
      },
      signal,
      undefined,
      {
        maxRequests: Math.max(0, Math.min(plan.budget.maxScoringRequests, remainingBudget - hydration.requestCount)),
        concurrency: plan.budget.scoringConcurrency,
        onUsage: (usage) => { scoreUsage = usage; },
      },
    ).then((rows) => rows.map(bindResume))
    : toScore.map((hit) => ({ ...hit, score: -1, why: "", gap: "" } as MatchedHit));
  const boundScored = scored.map(bindResume);
  return {
    hits: [...stable, ...boundScored, ...excluded],
    scoredCount: stable.length + boundScored.filter(hit => hit.score >= 0).length,
    excludedCount: excluded.length,
    hydration: hydration.receipts,
    usage: {
      hydrationRequests: hydration.requestCount,
      scoringRequests: scoreUsage.requests,
      unprocessedHydration: hydration.unprocessedCount,
      unprocessedScoring: scoreUsage.unprocessed,
    },
  };
}

export function recordPostProcessingUsage(
  execution: SearchExecutionState,
  usage: FinalizedJobSearch["usage"],
): SearchExecutionState {
  const extra = usage.hydrationRequests + usage.scoringRequests;
  return {
    ...execution,
    requestCost: execution.requestCost + extra,
    totalRequestCost: execution.totalRequestCost + extra,
    hydrationRequestCost: usage.hydrationRequests,
    scoringRequestCost: usage.scoringRequests,
    unprocessedHydration: usage.unprocessedHydration,
    unprocessedScoring: usage.unprocessedScoring,
    updatedAt: new Date().toISOString(),
  };
}

/** 页面与助手共同消费的最终对象：补全、打分、语言统计、预算和续跑状态一次收口。 */
export function completeJobSearchOutcome(
  searched: PlannedSearchOutcome,
  finalized: FinalizedJobSearch,
): CompletedJobSearchOutcome {
  const execution = recordPostProcessingUsage(searched.execution, finalized.usage);
  return {
    ...searched,
    hits: finalized.hits,
    byLang: {
      zh: finalized.hits.filter((hit) => hit.lang === "zh").length,
      en: finalized.hits.filter((hit) => hit.lang !== "zh").length,
    },
    execution,
    budget: {
      ...searched.budget,
      usedRequests: execution.requestCost,
      totalRequests: execution.totalRequestCost,
      remainingRequests: Math.max(0, searched.plan.budget.maxRequests - execution.requestCost),
      hydrationRequests: execution.hydrationRequestCost,
      scoringRequests: execution.scoringRequestCost,
      unprocessedHydration: execution.unprocessedHydration,
      unprocessedScoring: execution.unprocessedScoring,
    },
    hydration: finalized.hydration,
    scoredCount: finalized.scoredCount,
    excludedCount: finalized.excludedCount,
  };
}

function mergeReports(parts: SourceReport[], hits: JobHit[]): SourceReport[] {
  const keptIds = new Set(hits.map((hit) => hit.id));
  const merged = new Map<string, SourceReport>();
  for (const part of parts) {
    const cur = merged.get(part.id);
    if (!cur) {
      merged.set(part.id, { ...part, keptCount: 0 });
      continue;
    }
    merged.set(part.id, mergeSourceReportFacts(cur, { ...part, keptCount: 0 }));
  }
  return [...merged.values()].map((report) => ({
    ...report,
    keptCount: hits.filter((hit) => {
      if (!keptIds.has(hit.id)) return false;
      if (report.groupId === "cn") return hit.source === "cn" && hit.sourceLabel === report.label;
      return hit.source === report.groupId;
    }).length,
  }));
}

export function mergeJobSearchReceipts(previous: JobSearchReceipt[], next: JobSearchReceipt[]): JobSearchReceipt[] {
  const byAttempt = new Map(previous.map((receipt) => [receipt.attemptId, receipt]));
  for (const receipt of next) byAttempt.set(receipt.attemptId, receipt);
  return [...byAttempt.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

function retryableSourceFailure(source: SourceReport): boolean {
  return (source.status === "partial" || sourceFailed(source.status))
    && source.status !== "source-insufficient";
}

function requestRetryKey(receipt: JobSearchReceipt): string {
  return `${receipt.sourceId}|${[...(receipt.channelIds ?? (receipt.channelId ? [receipt.channelId] : []))].sort().join(",")}|${receipt.page}|${receipt.cursor ?? ""}`;
}

function compareSearchAttempts(left: JobSearchReceipt, right: JobSearchReceipt): number {
  return (left.attemptNumber || 0) - (right.attemptNumber || 0) || left.finishedAt.localeCompare(right.finishedAt);
}

/** A successful replay resolves a request failure even when the opaque cursor
 * returns receipts only for the remaining companies. Keep the raw attempts in
 * storage, but do not leave synthetic failures on already exhausted companies. */
function currentRequestReceipts(receipts: JobSearchReceipt[]): JobSearchReceipt[] {
  const scopeKey = (receipt: JobSearchReceipt) => `${receipt.planId}|${(receipt.queryIds ?? [receipt.queryId]).slice().sort().join(",")}|${requestRetryKey(receipt)}`;
  const successful = new Map<string, JobSearchReceipt>();
  for (const receipt of receipts) {
    if (receipt.sources.length && !receipt.sources.some((source) => source.retryScope === "request")) {
      const key = scopeKey(receipt);
      const previous = successful.get(key);
      if (!previous || compareSearchAttempts(previous, receipt) <= 0) successful.set(key, receipt);
    }
  }
  return receipts.filter((receipt) => {
    if (!receipt.sources.some((source) => source.retryScope === "request")) return true;
    const completed = successful.get(scopeKey(receipt));
    return !completed || compareSearchAttempts(completed, receipt) < 0;
  });
}

/**
 * 未完整来源只重建精确 query/source/channel/page/cursor work item。详情部分失败与硬失败
 * 都从原页恢复；成功的其他入口不进入队列，也不会因同属一个上层来源组而全部重跑。
 */
export function createFailedSearchExecution(
  plan: SearchPlan,
  receipts: JobSearchReceipt[],
  previousExecution?: unknown,
): SearchExecutionState | null {
  const latest = new Map<string, { queryId: string; receipt: JobSearchReceipt; source: SourceReport }>();
  for (const receipt of currentRequestReceipts(receipts).slice().sort(compareSearchAttempts)) {
    if (receipt.planId !== plan.id) continue;
    for (const originalSource of receipt.sources) {
      if (originalSource.groupId !== receipt.sourceId) continue;
      const auditIdentity = sourceAuditIdentityForReport(originalSource);
      const source = {
        ...originalSource,
        id: auditIdentity?.id ?? originalSource.id,
        label: auditIdentity?.label ?? originalSource.label,
      };
      const receiptQueryIds = receipt.queryIds?.length ? receipt.queryIds : [receipt.queryId];
      for (const queryId of receiptQueryIds) {
        const key = source.retryScope === "request"
          ? `${queryId}|request:${requestRetryKey(receipt)}`
          : `${queryId}|${receipt.sourceId}|${source.id}|${source.page ?? receipt.page}`;
        latest.set(key, { queryId, receipt, source });
      }
    }
  }
  const queryOrder = new Map(plan.queryEntries.map((query, index) => [query.id, index]));
  const retryGroups = new Map<string, { receipt: JobSearchReceipt; source: SourceReport; queryIds: Set<string> }>();
  for (const { queryId, receipt, source } of latest.values()) {
    if (!retryableSourceFailure(source)) continue;
    const channelId = receipt.sourceId === "ats" ? source.channelId ?? receipt.channelId : undefined;
    const sourceCursor = receipt.sourceId === "ats" ? source.cursor : receipt.cursor;
    const key = receipt.sourceId === "ats" && source.retryScope === "request"
      ? `request:${requestRetryKey(receipt)}`
      : receipt.sourceId === "ats"
      ? `${receipt.sourceId}|${channelId ?? source.id}|${source.page ?? receipt.page}|${sourceCursor ?? ""}`
      : `${queryId}|${receipt.sourceId}|${source.id}|${source.page ?? receipt.page}|${receipt.cursor ?? ""}`;
    const current = retryGroups.get(key);
    if (current) {
      current.queryIds.add(queryId);
      if (compareSearchAttempts(current.receipt, receipt) <= 0) {
        current.receipt = receipt;
        current.source = source;
      }
    } else retryGroups.set(key, { receipt, source, queryIds: new Set([queryId]) });
  }
  const retryEntries = [...retryGroups.values()];
  if (!retryEntries.length) return null;
  const units = retryEntries.map(({ receipt, source, queryIds: rawQueryIds }) => {
    const queryIds = [...rawQueryIds].sort((a, b) => (queryOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (queryOrder.get(b) ?? Number.MAX_SAFE_INTEGER));
    const wholeRequest = receipt.sourceId === "ats" && source.retryScope === "request";
    const channelId = receipt.sourceId === "ats" && !wholeRequest ? source.channelId ?? receipt.channelId : undefined;
    const page = source.page ?? receipt.page;
    return {
      id: wholeRequest ? receipt.unitId : receipt.sourceId === "ats" && channelId
        ? `official:${executionUnitHash([...queryIds, channelId])}:p${page}`
        : `${receipt.queryId}:${receipt.sourceId}${receipt.sourceId === "cn" ? `:${source.id.replace(/^cn:/, "")}` : ""}:p${page}`,
      queryId: queryIds[0],
      queryIds: receipt.sourceId === "ats" ? queryIds : undefined,
      sourceId: receipt.sourceId,
      channelId,
      channelIds: wholeRequest ? receipt.channelIds ?? (receipt.channelId ? [receipt.channelId] : undefined) : channelId ? [channelId] : undefined,
      cnSourceId: receipt.sourceId === "cn" ? source.id.replace(/^cn:/, "") : undefined,
      page,
      segmentPage: 1,
      cursor: wholeRequest || receipt.sourceId !== "ats" ? receipt.cursor : undefined,
      sourceCursor: receipt.sourceId === "ats" && !wholeRequest ? source.cursor : undefined,
    } satisfies SearchExecutionUnit;
  });
  const execution = createSearchExecution(plan, Math.min(...units.map((unit) => unit.page)), units);
  /* 重试开始新的本轮预算，但仍属于原计划。累计值已经包含来源回执和正文/评分
     usage，只从同计划的有效执行继承；不能只加总来源回执或估算缺失的请求数。 */
  if (isSearchExecutionState(previousExecution, plan.id) && previousExecution.totalRequestCost >= 0) {
    execution.totalRequestCost = previousExecution.totalRequestCost;
  }
  execution.attemptsByUnit = Object.fromEntries(retryEntries.map(({ receipt, source, queryIds }, index) => [
    units[index].id,
    Math.max(receipt.attemptNumber, ...receipts
      .filter((candidate) => (candidate.queryIds?.length ? candidate.queryIds : [candidate.queryId])
        .some((queryId) => queryIds.has(queryId))
        && candidate.sourceId === receipt.sourceId
        && candidate.sources.some((candidateSource) => {
          const identity = sourceAuditIdentityForReport(candidateSource)?.id ?? candidateSource.id;
          return identity === source.id && (candidateSource.page ?? candidate.page) === (source.page ?? receipt.page);
        }))
      .map((candidate) => candidate.attemptNumber)),
  ]));
  /* 登录页会卸载找岗位界面。失败重试的执行队列由持久回执重建，因此身份必须由
     work item 与当前尝试号确定，不能使用随机 UUID，否则登录回来无法核对同一任务。 */
  const retryIdentity = units.map((unit) => `${unit.id}:a${execution.attemptsByUnit[unit.id] ?? 0}`).sort().join("|");
  let hash = 2166136261;
  for (const char of retryIdentity) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  execution.id = `${plan.id}:retry:${(hash >>> 0).toString(36)}`;
  return execution;
}

/** 页面与助手使用同一份待执行范围：未完成队列、安全上限暂存页和精确失败重试。 */
export function pendingJobSearchUnits(
  execution?: SearchExecutionState | null,
  failedExecution?: SearchExecutionState | null,
): SearchExecutionUnit[] {
  return [
    ...(execution ? [
      ...execution.queue.filter((unit) => !execution.completedUnitIds[unit.id]),
      ...execution.deferredUnits,
    ] : []),
    ...(failedExecution?.queue ?? []),
  ].filter((unit, index, rows) => rows.findIndex((candidate) => candidate.id === unit.id) === index);
}

export function sourceReportsFromReceipts(receipts: JobSearchReceipt[], hits: JobHit[]): SourceReport[] {
  const chosen = new Map<string, { at: string; attemptNumber: number; attemptId: string; source: SourceReport }>();
  const attemptHistory = new Map<string, NonNullable<SourceReport["attempts"]>>();
  const currentReceipts = new Set(currentRequestReceipts(receipts));
  for (const receipt of receipts) {
    for (const originalSource of receipt.sources) {
      const rawAttempts = originalSource.attempts?.length ? originalSource.attempts : [{
        status: originalSource.status,
        observedAt: originalSource.observedAt ?? originalSource.fetchedAt,
        page: originalSource.page,
        nextCursor: originalSource.nextCursor,
        lastSuccessAt: originalSource.lastSuccessAt,
        detail: originalSource.detail,
      }];
      const auditIdentity = sourceAuditIdentityForReport(originalSource);
      const source: SourceReport = {
        ...originalSource,
        id: auditIdentity?.id ?? originalSource.id,
        label: auditIdentity?.label ?? originalSource.label,
        attempts: rawAttempts.map((attempt) => ({
          ...attempt,
          attemptId: attempt.attemptId ?? receipt.attemptId,
          attemptNumber: attempt.attemptNumber ?? receipt.attemptNumber,
          nextCursor: attempt.nextCursor ?? originalSource.nextCursor,
          lastSuccessAt: attempt.lastSuccessAt ?? originalSource.lastSuccessAt,
          requestCount: attempt.requestCount ?? originalSource.requestCount ?? receipt.requests,
        })),
      };
      const sourcePageKey = `${source.id}:p${source.page ?? receipt.page}`;
      attemptHistory.set(sourcePageKey, [
        ...(attemptHistory.get(sourcePageKey) ?? []),
        ...(source.attempts ?? []),
      ]);
      if (!currentReceipts.has(receipt)) continue;
      for (const queryId of receipt.queryIds?.length ? receipt.queryIds : [receipt.queryId]) {
        const key = `${queryId}:${sourcePageKey}`;
        const current = chosen.get(key);
        if (!current || current.attemptNumber < receipt.attemptNumber
          || (current.attemptNumber === receipt.attemptNumber && current.at <= receipt.finishedAt)) {
          chosen.set(key, { at: receipt.finishedAt, attemptNumber: receipt.attemptNumber, attemptId: receipt.attemptId, source });
        }
      }
    }
  }
  /* 同一批回执会覆盖多个 queryId，但物理读取只发生一次；先按 attempt/source 去重，
     防止来源计数因为查询数而膨胀，再把该来源的完整尝试历史挂回审计行。 */
  const selected = [...new Map([...chosen.values()].map((entry) => [
    `${entry.attemptId}|${entry.source.id}|${entry.source.page ?? 1}`,
    entry,
  ])).values()];
  const reports = selected.map(({ source }) => {
    const history = attemptHistory.get(`${source.id}:p${source.page ?? 1}`) ?? [];
    const attempts = [...new Map(history.map((attempt) => [
      attempt.attemptId
        ? `${attempt.attemptId}|${attempt.observedAt}|${attempt.status}|${attempt.detail ?? ""}`
        : `${attempt.observedAt}|${attempt.page ?? 1}|${attempt.status}|${attempt.detail ?? ""}`,
      attempt,
    ])).values()].sort((a, b) => (a.attemptNumber ?? 0) - (b.attemptNumber ?? 0)
      || `${a.observedAt}|${a.status}`.localeCompare(`${b.observedAt}|${b.status}`));
    return { ...source, attempts };
  });
  return mergeReports(reports, hits);
}

function sourceIds(plan: SearchPlan): SourceId[] {
  return plan.sources.length ? plan.sources : SOURCES.map((source) => source.id);
}

function unitQueryIds(unit: SearchExecutionUnit): string[] {
  return unit.queryIds?.length ? unit.queryIds : [unit.queryId];
}

function unitChannelIds(unit: SearchExecutionUnit): string[] {
  return unit.channelIds?.length ? unit.channelIds : unit.channelId ? [unit.channelId] : [];
}

function executionUnitHash(parts: string[]): string {
  let hash = 2166136261;
  for (const char of parts.join("|")) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

function officialExecutionUnits(plan: SearchPlan, page: number, channelIds = OFFICIAL_ATS_CHANNEL_IDS): SearchExecutionUnit[] {
  const queryIds = plan.queryEntries.filter((query) => query.reason === "original").map((query) => query.id);
  if (!queryIds.length) return [];
  const units: SearchExecutionUnit[] = [];
  for (let index = 0; index < channelIds.length; index += OFFICIAL_JOB_DIRECTORY_PAGE_SIZE) {
    const channels = channelIds.slice(index, index + OFFICIAL_JOB_DIRECTORY_PAGE_SIZE);
    units.push({
      id: `official:${executionUnitHash([...queryIds, ...channels])}:p${page}`,
      queryId: queryIds[0],
      queryIds,
      sourceId: "ats",
      channelId: channels.length === 1 ? channels[0] : undefined,
      channelIds: channels,
      page,
      segmentPage: 1,
    });
  }
  return units;
}

function nextPageUnit(unit: SearchExecutionUnit): SearchExecutionUnit {
  const page = unit.page + 1;
  return {
    ...unit,
    id: `${unit.id.replace(/:p\d+$/, "")}:p${page}`,
    page,
    segmentPage: (unit.segmentPage ?? 1) + 1,
  };
}

export function createSearchExecution(plan: SearchPlan, page = 1, units?: SearchExecutionUnit[]): SearchExecutionState {
  const plannedUnits: SearchExecutionUnit[] = [];
  if (!units) {
    for (const sourceId of sourceIds(plan)) {
      if (sourceId === "ats") {
        plannedUnits.push(...officialExecutionUnits(plan, page));
        continue;
      }
      for (const query of plan.queryEntries) {
        /* 国内来源仍按原始目标执行；官方 ATS 目录在上面把全部原始目标合成一批。 */
        if (query.reason !== "original") continue;
        {
          plannedUnits.push({
            id: `${query.id}:${sourceId}:p${page}`,
            queryId: query.id,
            sourceId,
            page,
            segmentPage: 1,
          });
        }
      }
    }
  }
  const queue = (units ?? plannedUnits).map((unit) => ({
    ...unit,
    queryIds: unit.queryIds?.length ? [...unit.queryIds] : undefined,
    channelIds: unit.channelIds?.length ? [...unit.channelIds] : undefined,
    segmentPage: unit.segmentPage ?? 1,
  }));
  const now = new Date().toISOString();
  return {
    version: "job-search-execution-v2",
    fanoutVersion: "official-company-v1",
    id: `${plan.id}:p${page}:${secureRandomUuid()}`,
    planId: plan.id,
    page,
    queue,
    deferredUnits: [],
    nextIndex: 0,
    requestCost: 0,
    totalRequestCost: 0,
    hydrationRequestCost: 0,
    scoringRequestCost: 0,
    unprocessedHydration: 0,
    unprocessedScoring: 0,
    hasMoreByUnit: {},
    nextCursorByUnit: {},
    completedUnitIds: {},
    attemptsByUnit: {},
    status: queue.length ? "ready" : "exhausted",
    startedAt: now,
    updatedAt: now,
  };
}

const MIGRATION_TERMINAL_SOURCE_STATUSES = new Set<SourceStatus>([
  "success", "zero-results", "exhausted", "source-insufficient",
]);

/**
 * 把 v2 早期的 query × company 队列升级成 company 批次。旧回执仍是事实源：只有
 * 某个入口对全部原始目标都已有无续页终态，才跳过该入口；只完成部分目标的公司会
 * 从公开列表第一页读一次并同时匹配全部目标。已有候选、回执和累计请求数由调用方
 * 原样保留，迁移只重写尚未完成的 work item。
 */
export function upgradeSearchExecutionFanout(
  plan: SearchPlan,
  execution: SearchExecutionState,
  receipts: JobSearchReceipt[],
): SearchExecutionState {
  if (execution.fanoutVersion === "official-company-v1") return execution;
  const originalQueryIds = plan.queryEntries
    .filter((query) => query.reason === "original")
    .map((query) => query.id);
  const latest = new Map<string, { at: string; terminal: boolean }>();
  for (const receipt of receipts) {
    if (receipt.planId !== plan.id || receipt.sourceId !== "ats") continue;
    const coveredQueries = receipt.queryIds?.length ? receipt.queryIds : [receipt.queryId];
    for (const source of receipt.sources) {
      const channelId = source.channelId ?? receipt.channelId;
      if (!channelId) continue;
      const terminal = MIGRATION_TERMINAL_SOURCE_STATUSES.has(source.status) && !source.hasMore;
      for (const queryId of coveredQueries) {
        const key = `${queryId}|${channelId}`;
        const current = latest.get(key);
        if (!current || current.at <= receipt.finishedAt) latest.set(key, { at: receipt.finishedAt, terminal });
      }
    }
  }
  const incompleteChannels = sourceIds(plan).includes("ats")
    ? OFFICIAL_ATS_CHANNEL_IDS.filter((channelId) => originalQueryIds.some((queryId) => !latest.get(`${queryId}|${channelId}`)?.terminal))
    : [];
  const outstandingOtherUnits = [...execution.queue, ...(execution.deferredUnits ?? [])]
    .filter((unit, index, rows) => unit.sourceId !== "ats"
      && !execution.completedUnitIds?.[unit.id]
      && rows.findIndex((candidate) => candidate.id === unit.id) === index)
    .map((unit) => ({ ...unit }));
  const queue = [
    ...officialExecutionUnits(plan, 1, incompleteChannels),
    ...outstandingOtherUnits,
  ];
  const now = new Date().toISOString();
  return {
    ...createSearchExecution(plan, queue.length ? Math.min(...queue.map((unit) => unit.page)) : execution.page, queue),
    /* 登录续接保存的是 execution id；原地迁移不能无故让同一任务身份失效。 */
    id: execution.id,
    fanoutVersion: "official-company-v1",
    totalRequestCost: execution.totalRequestCost,
    startedAt: execution.startedAt,
    updatedAt: now,
    status: queue.length ? "ready" : "exhausted",
  };
}

/**
 * v3 结果契约早期只保存 terms/hits/taken。无法凭空猜出当时已经扫到哪一页，因此迁移
 * 必须明确标成 stale，并从一份新的、可持久化执行队列重新开始；已有岗位继续保留，
 * 后续运行按稳定身份去重。这比把缺失的来源状态伪装成“已完成”更诚实。
 */
export function recoverLegacyJobSearchExecution(
  terms: string[],
  sources: SourceId[],
  filters: JobFilters,
  previousSources: SourceReport[] = [],
  resumeArtifactId?: JobSearchResumeArtifactId,
): { plan: SearchPlan; execution: SearchExecutionState; receipts: JobSearchReceipt[]; sources: SourceReport[] } {
  const plan = compileJobSearchPlan(terms, sources, filters, {}, false, resumeArtifactId);
  const execution = createSearchExecution(plan);
  const now = new Date().toISOString();
  const reports = [...previousSources];
  for (const sourceId of sourceIds(plan)) {
    if (reports.some((report) => report.groupId === sourceId)) continue;
    const definition = SOURCES.find((source) => source.id === sourceId);
    reports.push({
      id: `${sourceId}:legacy-recovery`,
      groupId: sourceId,
      label: definition?.label ?? sourceId,
      status: "stale",
      fetchedCount: 0,
      keptCount: 0,
      fetchedAt: now,
      observedAt: now,
      page: 1,
      hasMore: true,
      detail: "legacy search state lacked resumable receipts",
    });
  }
  return { plan, execution, receipts: [], sources: reports };
}

export function isSearchExecutionState(value: unknown, planId?: string): value is SearchExecutionState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<SearchExecutionState>;
  return state.version === "job-search-execution-v2"
    && typeof state.id === "string"
    && typeof state.planId === "string"
    && (!planId || state.planId === planId)
    && Number.isInteger(state.page)
    && Array.isArray(state.queue)
    && Array.isArray(state.deferredUnits)
    && Number.isInteger(state.nextIndex)
    && state.nextIndex! >= 0
    && Number.isFinite(state.requestCost)
    && Number.isFinite(state.totalRequestCost)
    && (!state.nextCursorByUnit || typeof state.nextCursorByUnit === "object")
    && (!state.completedUnitIds || typeof state.completedUnitIds === "object")
    && (!state.attemptsByUnit || typeof state.attemptsByUnit === "object");
}

function timeoutOutcome(unit: SearchExecutionUnit, label: string, requestCount: number): SearchOutcome {
  const now = new Date().toISOString();
  const channels = unitChannelIds(unit);
  const sources: SourceReport[] = channels.length
    ? channels.map((channelId) => ({
        id: atsAuditIdentity(channelId)?.id ?? `ats:channel:${channelId}`,
        groupId: "ats",
        channelId,
        label: atsAuditIdentity(channelId)?.label ?? channelId,
        status: "timeout",
        fetchedCount: 0,
        keptCount: 0,
        fetchedAt: now,
        page: unit.page,
        cursor: unit.sourceCursor,
        retryScope: unit.sourceCursor ? undefined : "request",
        hasMore: false,
        detail: "plan deadline reached",
      }))
    : [{
        id: unit.sourceId,
        groupId: unit.sourceId,
        channelId: unit.channelId,
        label,
        status: "timeout",
        fetchedCount: 0,
        keptCount: 0,
        fetchedAt: now,
        page: unit.page,
        hasMore: false,
        detail: "plan deadline reached",
      }];
  return {
    hits: [],
    byLang: { zh: 0, en: 0 },
    sources,
    requestCount,
  };
}

function reportAllowsNextPage(report: SourceReport): boolean {
  return !!report.hasMore && !!report.nextCursor && [
    "success", "zero-results", "partial", "source-insufficient",
  ].includes(report.status);
}

export interface SearchBatchProgress {
  unit: SearchExecutionUnit;
  sources: SourceReport[];
  continuation?: SearchOutcome["continuation"];
}

export interface SearchRunBoundary {
  /** 同一次用户触发的绝对截止时间；多页自动续跑不能重置它。 */
  deadlineAt: number;
  /** 首次调用重置本次触发的请求成本；同一触发的后续页设为 false。 */
  resetRequestCost?: boolean;
}

/**
 * 按稳定的执行单元标识记录本批结果。无论单个来源是否成功，本次尝试均已结束；
 * 失败信息由回执保留，后续可单独重试，不阻塞其他来源。
 */
export function applySearchBatchProgress(
  execution: SearchExecutionState,
  results: SearchBatchProgress[],
): void {
  for (const result of results) {
    /* 单个来源失败不能把整轮搜索卡在原地。当前尝试已经结束，先继续执行其他来源；
       失败事实保留在 receipt 中，用户主动重试时只重跑这些来源。 */
    execution.completedUnitIds[result.unit.id] = true;
    const next = result.sources.find((report) => reportAllowsNextPage(report) && report.nextCursor);
    const hasMore = result.continuation ? result.continuation.hasMore : !!next;
    const nextCursor = result.continuation?.nextCursor ?? next?.nextCursor;
    execution.hasMoreByUnit[result.unit.id] = hasMore && !!nextCursor;
    if (hasMore && nextCursor) execution.nextCursorByUnit[result.unit.id] = nextCursor;
    else delete execution.nextCursorByUnit[result.unit.id];
  }
  const firstPending = execution.queue.findIndex((unit) => !execution.completedUnitIds[unit.id]);
  execution.nextIndex = firstPending < 0 ? execution.queue.length : firstPending;
}

/**
 * 直接执行唯一的 SearchPlan。队列和 nextIndex 会持久化；预算或截止时间中断后，
 * 下一次从准确 work item 继续，不会重新从第一个查询/来源开始。
 */
export async function runJobSearchPlan(
  plan: SearchPlan,
  signal?: AbortSignal,
  onReceipt?: (receipt: JobSearchReceipt, partial: PlannedSearchOutcome) => void,
  previousExecution?: SearchExecutionState,
  boundary?: SearchRunBoundary,
): Promise<PlannedSearchOutcome> {
  const execution: SearchExecutionState = isSearchExecutionState(previousExecution, plan.id)
    ? {
      ...previousExecution,
      queue: [...previousExecution.queue],
      deferredUnits: [...(previousExecution.deferredUnits ?? [])],
      hasMoreByUnit: { ...previousExecution.hasMoreByUnit },
      nextCursorByUnit: { ...(previousExecution.nextCursorByUnit ?? {}) },
      completedUnitIds: {
        ...(previousExecution.completedUnitIds
          ?? Object.fromEntries(previousExecution.queue
            .slice(0, previousExecution.nextIndex)
            .map((unit) => [unit.id, true]))),
      },
      attemptsByUnit: { ...(previousExecution.attemptsByUnit ?? {}) },
      requestCost: boundary?.resetRequestCost === false ? previousExecution.requestCost : 0,
      hydrationRequestCost: 0,
      scoringRequestCost: 0,
      unprocessedHydration: 0,
      unprocessedScoring: 0,
      status: "running" as const,
    }
    : { ...createSearchExecution(plan), status: "running" as const };
  const receipts: JobSearchReceipt[] = [];
  const rounds: SearchOutcome[] = [];
  const requestFailures: NonNullable<PlannedSearchOutcome["requestFailures"]> = [];
  let deadlineReached = false;
  let budgetReached = false;
  const deadline = new AbortController();
  const relay = () => deadline.abort(signal?.reason);
  if (signal?.aborted) relay();
  else signal?.addEventListener("abort", relay, { once: true });
  const deadlineMs = boundary ? Math.max(1, boundary.deadlineAt - Date.now()) : plan.budget.deadlineMs;
  const timer = setTimeout(() => {
    deadlineReached = true;
    deadline.abort(new DOMException("搜索计划达到总截止时间", "TimeoutError"));
  }, deadlineMs);

  const snapshot = (): PlannedSearchOutcome => {
    const hits = dedupeJobHits(rounds.flatMap((round) => round.hits));
    const mergedSources = mergeReports(rounds.flatMap((round) => round.sources), hits);
    const checkpointStatus: SearchExecutionState["status"] = execution.status === "running" ? "partial" : execution.status;
    const checkpoint = {
      ...execution,
      status: checkpointStatus,
      queue: [...execution.queue],
      deferredUnits: [...execution.deferredUnits],
      hasMoreByUnit: { ...execution.hasMoreByUnit },
      nextCursorByUnit: { ...execution.nextCursorByUnit },
      completedUnitIds: { ...execution.completedUnitIds },
      attemptsByUnit: { ...execution.attemptsByUnit },
    };
    return {
      hits,
      sources: mergedSources,
      byLang: {
        zh: hits.filter((hit) => hit.lang === "zh").length,
        en: hits.filter((hit) => hit.lang !== "zh").length,
      },
      requestCount: receipts.reduce((sum, receipt) => sum + receipt.requests, 0),
      plan,
      receipts: [...receipts],
      execution: checkpoint,
      ...(requestFailures.length ? { requestFailures: [...requestFailures] } : {}),
      nextPage: checkpointStatus === "ready" || (checkpointStatus === "partial" && execution.nextIndex < execution.queue.length)
        ? execution.page
        : undefined,
      exhausted: checkpointStatus === "exhausted",
      limitReached: checkpointStatus === "limit-reached",
      budget: {
        usedRequests: execution.requestCost,
        totalRequests: execution.totalRequestCost,
        remainingRequests: Math.max(0, plan.budget.maxRequests - execution.requestCost),
        hydrationRequests: execution.hydrationRequestCost,
        scoringRequests: execution.scoringRequestCost,
        unprocessedHydration: execution.unprocessedHydration,
        unprocessedScoring: execution.unprocessedScoring,
      },
    };
  };

  try {
    while (execution.nextIndex < execution.queue.length) {
      if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new DOMException("检索已取消", "AbortError");
      const batch: Array<{ unit: SearchExecutionUnit; cost: number }> = [];
      let batchCost = 0;
      let scanIndex = execution.nextIndex;
      while (batch.length < plan.budget.sourceConcurrency && scanIndex < execution.queue.length) {
        const unit = execution.queue[scanIndex];
        scanIndex += 1;
        if (execution.completedUnitIds[unit.id]) continue;
        const queries = unitQueryIds(unit).map((id) => plan.queryEntries.find((entry) => entry.id === id));
        if (queries.some((query) => !query)) throw new Error(`SearchPlan 缺少查询 ${unitQueryIds(unit).join(",")}`);
        /* 官方目录每个入口最多一次列表 + 五条详情；一个批次最多八个入口。预算按
           最坏上界准入，完成后仍只累计 Worker 回执的真实请求数。 */
        const channels = unitChannelIds(unit);
        const cost = unit.sourceId === "ats" && channels.length
          ? channels.length * 6
          : estimateJobSearchRequests(
              queries[0]!.text,
              [unit.sourceId],
              unit.cnSourceId ? { ...plan.filters, cnSources: [unit.cnSourceId] } : plan.filters,
              unit.page,
              queries[0]!.variants,
            );
        if (execution.requestCost + batchCost + cost > plan.budget.maxRequests) {
          budgetReached = true;
          break;
        }
        batch.push({ unit, cost });
        batchCost += cost;
      }
      if (!batch.length) break;

      const settledResults = await Promise.allSettled(batch.map(async ({ unit, cost }) => {
        const queries = unitQueryIds(unit).map((id) => plan.queryEntries.find((entry) => entry.id === id)!);
        const query = queries[0];
        const attemptNumber = (execution.attemptsByUnit[unit.id] ?? 0) + 1;
        const startedAt = new Date().toISOString();
        let round: SearchOutcome;
        try {
          round = await searchJobs(
            query.text,
            [unit.sourceId],
            deadline.signal,
            plan.filters,
            undefined,
            unit.page,
            unit.cursor,
            {
              channelId: unit.channelId,
              channelIds: unitChannelIds(unit),
              cnSourceId: unit.cnSourceId,
              sourceCursor: unit.sourceCursor,
              queryVariants: query.variants,
              queryGroups: unit.sourceId === "ats"
                ? queries.map((entry) => ({ id: entry.id, query: entry.text, variants: entry.variants }))
                : undefined,
            },
          );
        } catch (error) {
          if (signal?.aborted && !deadlineReached) throw error;
          if (!deadlineReached) throw error;
          round = timeoutOutcome(unit, SOURCES.find((source) => source.id === unit.sourceId)?.label ?? unit.sourceId, cost);
        }
        const finishedAt = new Date().toISOString();
        const receipt: JobSearchReceipt = {
          attemptId: `${execution.id}:${unit.id}:a${attemptNumber}`,
          attemptNumber,
          unitId: unit.id,
          executionId: execution.id,
          planId: plan.id,
          queryId: query.id,
          query: query.text,
          queryIds: queries.map((entry) => entry.id),
          queries: queries.map((entry) => entry.text),
          queryVariants: [...new Set(queries.flatMap((entry) => officialQueryVariants(entry.text, entry.variants)))],
          targetIds: [...new Set(queries.flatMap((entry) => entry.targetIds))],
          sourceId: unit.sourceId,
          page: unit.page,
          cursor: unit.cursor,
          channelId: unit.channelId,
          channelIds: unitChannelIds(unit),
          status: round.sources.some((source) => sourceIncomplete(source.status)) ? "partial" : "complete",
          count: round.hits.length,
          requests: round.requestCount,
          startedAt,
          finishedAt,
          sources: round.sources,
        };
        return { unit, cost: round.requestCount, round, receipt };
      }));

      let rejected: unknown;
      for (const [index, settled] of settledResults.entries()) {
        if (settled.status === "rejected") {
          if (!signal?.aborted && !deadlineReached && isJobSearchRequestFailure(settled.reason)) {
            requestFailures.push({ unitId: batch[index].unit.id, error: settled.reason });
          } else rejected ??= settled.reason;
          continue;
        }
        const result = settled.value;
        rounds.push(result.round);
        receipts.push(result.receipt);
        execution.attemptsByUnit[result.unit.id] = result.receipt.attemptNumber;
        execution.requestCost += result.cost;
        execution.totalRequestCost += result.cost;
        applySearchBatchProgress(execution, [{
          unit: result.unit,
          sources: result.round.sources,
          continuation: result.round.continuation,
        }]);
        execution.updatedAt = result.receipt.finishedAt;
        onReceipt?.(result.receipt, snapshot());
      }
      /* Promise.all 会在第一个取消响应到达时抛出，导致同批已完成公司的回执也被
         丢弃。allSettled 先逐条结算成功响应，再把取消/鉴权等控制错误交还上层。 */
      if (rejected !== undefined) throw rejected;
      /* 请求未取得企业回执时保留原 work item，不推进游标、不估算已发生的成本。
         同批成功照常结算后返回 partial，让入口最终处理并交付已核实岗位；登录、
         取消等控制错误仍抛出。下一次仅从保留的待执行单元继续。 */
      if (requestFailures.length || deadlineReached) break;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", relay);
  }

  if (execution.nextIndex < execution.queue.length) {
    execution.status = "partial";
    execution.updatedAt = new Date().toISOString();
    if (!deadlineReached && !budgetReached) execution.status = "partial";
    return snapshot();
  }

  const hadIncomplete = receipts.some((receipt) => receipt.status === "partial");
  const nextUnits = execution.queue
    .filter((unit) => execution.hasMoreByUnit[unit.id])
    .map((unit) => ({ ...nextPageUnit(unit), cursor: execution.nextCursorByUnit[unit.id], sourceCursor: undefined }));
  const runnableNextUnits = nextUnits.filter((unit) => unit.segmentPage <= plan.budget.maxPagesPerSource);
  const newlyDeferred = nextUnits
    .filter((unit) => unit.segmentPage > plan.budget.maxPagesPerSource)
    .map((unit) => ({ ...unit, segmentPage: 1 }));
  const deferredUnits = [...execution.deferredUnits, ...newlyDeferred];
  if (runnableNextUnits.length) {
    const totalRequestCost = execution.totalRequestCost;
    const requestCost = execution.requestCost;
    Object.assign(execution, createSearchExecution(
      plan,
      Math.min(...runnableNextUnits.map((unit) => unit.page)),
      runnableNextUnits,
    ));
    execution.totalRequestCost = totalRequestCost;
    execution.requestCost = requestCost;
    execution.deferredUnits = deferredUnits;
  } else if (deferredUnits.length) {
    const totalRequestCost = execution.totalRequestCost;
    const requestCost = execution.requestCost;
    Object.assign(execution, createSearchExecution(
      plan,
      Math.min(...deferredUnits.map((unit) => unit.page)),
      deferredUnits,
    ));
    execution.totalRequestCost = totalRequestCost;
    execution.requestCost = requestCost;
    execution.status = "limit-reached";
    execution.updatedAt = new Date().toISOString();
  } else {
    execution.status = hadIncomplete ? "partial" : "exhausted";
    execution.updatedAt = new Date().toISOString();
  }
  return snapshot();
}
