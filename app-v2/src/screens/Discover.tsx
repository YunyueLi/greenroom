import { writeAccountCache } from "../lib/local-owner";
/* Discover: official employer job search, filtering, and fit-ranked results. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { Search, Plus, ExternalLink, X, Loader2, TriangleAlert, Check, ChevronDown, Send, SlidersHorizontal, MoreHorizontal } from "lucide-react";
import { useLang } from "../i18n";
import { useApp, usePhoneViewport } from "../components/shell/app-context";
import { Button, EmptyState, Segmented, Select, FitScore, IconButton } from "../components/primitives";
import { OpportunityIdentity } from "../components/OpportunityIdentity";
import { getSession } from "../lib/auth";
import { ApiError } from "../lib/api";
import {
  dedupeJobHits,
  buildSourceAuditRows,
  passesFilters,
  jobLang,
  jobLocationIdentity,
  preloadPinyin,
  summarizeSourceGroups,
  sourceIncomplete,
  SOURCES,
  CN_SOURCE_IDS,
  INTL_SOURCE_IDS,
  type SourceId,
  type JobHit,
  type JobFilters,
  type JobFactField,
  type JobLang,
  type SourceReport,
  type SourceStatus,
} from "../lib/job-sources";
import {
  buildJobSearchPlan,
  createFailedSearchExecution,
  createSearchLoginContinuation,
  finalizeJobSearchHits,
  isSearchExecutionState,
  mergeJobSearchReceipts,
  pendingJobSearchUnits,
  recoverLegacyJobSearchExecution,
  resolveSearchLoginContinuation,
  runJobSearchPlan,
  recordPostProcessingUsage,
  shouldFinalizeJobSearch,
  sourceReportsFromReceipts,
  upgradeSearchExecutionFanout,
  type JobSearchReceipt,
  type SearchExecutionState,
} from "../lib/job-search";
import {
  planSearch,
  clearJobSearchResumeAssessment,
  dedupeSearchTargets,
  type MatchedHit,
  type SearchPlan,
} from "../lib/job-match";
import { jobSearchResumeMatches } from "../lib/job-search-contract";
import { cancelRun, startRun, useRun } from "../lib/runs";
import {
  addOpportunity,
  newOpportunity,
  companyMark,
  currentResumeArtifact,
  getWorkspace,
  useCurrentResumeArtifact,
  saveJobSearch,
  saveJobSearchDraft,
  saveJobSearchCheckpoint,
  updateJobSearchTerms,
  markJobTaken,
  useJobSearch,
  JOB_SEARCH_RESULT_CONTRACT_VERSION,
} from "../data/store";
import { useWorkspace } from "../data/demo-i18n";
import { errText } from "../lib/err-text";
import { AutoApplyDialog } from "../components/AutoApply";
import { JobLocationPicker } from "../components/JobLocationPicker";
import type { JobLocationValue } from "../data/job-locations";
import type { Opportunity } from "../data/types";
import "../styles/discover.css";

type Phase = "idle" | "plan" | "search" | "hydrate" | "score" | "done";
type Tally = { id: SourceId; label: string; count: number; status: SourceStatus };
/** “custom”表示用户已手动调整来源，不是可直接选择的地区选项。 */
type Region = "cn" | "intl" | "all" | "custom";
/** “all”同时保留中英文岗位，并在结果区分组展示。 */
type LangTier = JobLang | "all";
type SaveIntent = "save" | "apply";
type DuplicateChoice = "same" | "not-duplicate" | "save-separately";
type PendingReview = {
  /** 核对开始时的原始岗位。所有候选合并都由它重算，确保最终确认前可以无损反悔。 */
  baseHit: MatchedHit;
  hit: MatchedHit;
  intent: SaveIntent;
  rootIntent: SaveIntent;
  fieldChoices: Partial<Record<JobFactField, string>>;
  confirmedFields: Partial<Record<JobFactField, boolean>>;
  duplicateChoices: Record<string, DuplicateChoice>;
  mergedHitIds: string[];
  queuedHits: MatchedHit[];
  reviewedHitIds: string[];
  primaryOpportunity?: Opportunity;
};

const CONFLICT_LABEL_KEYS: Record<string, string> = {
  company: "disc_conflict_company",
  role: "disc_conflict_role",
  location: "disc_conflict_location",
  remote: "disc_conflict_remote",
  employmentType: "disc_conflict_employment",
  comp: "disc_conflict_comp",
  postedAt: "disc_conflict_posted",
  deadlineAt: "disc_conflict_deadline",
  url: "disc_conflict_url",
  applyUrl: "disc_conflict_apply_url",
};
const DUPLICATE_LABEL_KEYS: Record<DuplicateChoice, "disc_review_duplicate_same" | "disc_review_duplicate_not_duplicate" | "disc_review_duplicate_save_separately"> = {
  same: "disc_review_duplicate_same",
  "not-duplicate": "disc_review_duplicate_not_duplicate",
  "save-separately": "disc_review_duplicate_save_separately",
};
const SOURCE_STATUS_KEYS: Record<SourceStatus, string> = {
  success: "disc_source_status_success",
  "zero-results": "disc_source_status_zero",
  "source-insufficient": "disc_source_status_insufficient",
  exhausted: "disc_source_status_exhausted",
  partial: "disc_source_status_partial",
  stale: "disc_source_status_not_run",
  timeout: "disc_source_status_timeout",
  "http-error": "disc_source_status_error",
  "network-error": "disc_source_status_error",
  "parse-error": "disc_source_status_error",
  "schema-error": "disc_source_status_error",
  canceled: "disc_source_status_canceled",
};

function needsJobReview(hit: JobHit): boolean {
  return Object.keys(hit.conflicts ?? {}).length > 0 || (hit.duplicateCandidateIds?.length ?? 0) > 0;
}

function createPendingReview(
  hit: MatchedHit,
  intent: SaveIntent,
  context?: Pick<PendingReview, "rootIntent" | "queuedHits" | "reviewedHitIds" | "primaryOpportunity">,
): PendingReview {
  return {
    baseHit: hit,
    hit,
    intent,
    rootIntent: context?.rootIntent ?? intent,
    fieldChoices: {},
    confirmedFields: {},
    duplicateChoices: {},
    mergedHitIds: [hit.id],
    queuedHits: context?.queuedHits ?? [],
    reviewedHitIds: context?.reviewedHitIds ?? [],
    primaryOpportunity: context?.primaryOpportunity,
  };
}

function reviewSources(hit: JobHit, field: JobFactField, value: string): string[] {
  const labels = (hit.sourceRefs ?? [])
    .filter((ref) => ref.values?.[field] === value)
    .map((ref) => ref.sourceLabel)
    .filter(Boolean);
  if (!labels.length && String(hit[field] ?? "") === value && hit.sourceLabel) labels.push(hit.sourceLabel);
  return [...new Set(labels)];
}

const MERGED_JOB_FACT_FIELDS: JobFactField[] = [
  "company", "role", "location", "remote", "employmentType", "comp", "postedAt", "deadlineAt", "url", "applyUrl",
];

/** 用户确认候选属于同一岗位后，保留两边所有来源、事实值和稳定身份；不做赢家通吃。 */
function mergeReviewedSameJobs(primary: MatchedHit, candidates: MatchedHit[]): MatchedHit {
  if (!candidates.length) return primary;
  const all = [primary, ...candidates];
  const identities = [...new Set(all.flatMap((hit) => [hit.stableIdentity, ...(hit.stableIdentities ?? [])]).filter(Boolean))] as string[];
  const refs = new Map<string, NonNullable<JobHit["sourceRefs"]>[number]>();
  const factValues: NonNullable<JobHit["factValues"]> = {};
  const addFact = (field: JobFactField, value: unknown) => {
    const text = typeof value === "string" ? value.trim() : "";
    if (!text) return;
    factValues[field] = [...new Set([...(factValues[field] ?? []), text])];
  };
  for (const hit of all) {
    const hitRecord = hit as unknown as Record<string, unknown>;
    for (const field of MERGED_JOB_FACT_FIELDS) {
      addFact(field, hitRecord[field]);
      for (const value of hit.conflicts?.[field] ?? []) addFact(field, value);
      for (const value of hit.factValues?.[field] ?? []) addFact(field, value);
    }
    const sourceRefs = hit.sourceRefs?.length ? hit.sourceRefs : [{
      source: hit.source,
      sourceLabel: hit.sourceLabel,
      id: hit.id,
      url: hit.url,
      applyUrl: hit.applyUrl,
      values: Object.fromEntries(MERGED_JOB_FACT_FIELDS.flatMap((field) => {
        const value = hitRecord[field];
        return typeof value === "string" && value.trim() ? [[field, value]] : [];
      })),
    }];
    for (const ref of sourceRefs) refs.set(`${ref.source}|${ref.id}|${ref.url}`, ref);
    for (const ref of sourceRefs) {
      for (const [field, value] of Object.entries(ref.values ?? {})) addFact(field as JobFactField, value);
    }
  }
  const mergedIds = new Set(all.map((hit) => hit.id));
  const duplicateCandidateIds = [...new Set(all.flatMap((hit) => hit.duplicateCandidateIds ?? []))]
    .filter((id) => !mergedIds.has(id));
  const longest = (values: Array<string | undefined>) => values.filter(Boolean).sort((a, b) => (b?.length ?? 0) - (a?.length ?? 0))[0];
  const strongest = all.slice().sort((a, b) => b.score - a.score)[0];
  const conflicts = Object.fromEntries(Object.entries(factValues)
    .filter(([, values]) => (values?.length ?? 0) > 1)) as NonNullable<JobHit["conflicts"]>;
  return {
    ...primary,
    company: primary.company || candidates.find((hit) => hit.company)?.company || "",
    role: primary.role || candidates.find((hit) => hit.role)?.role || "",
    location: primary.location || candidates.find((hit) => hit.location)?.location || "",
    remote: primary.remote || candidates.find((hit) => hit.remote)?.remote,
    comp: primary.comp || candidates.find((hit) => hit.comp)?.comp,
    employmentType: primary.employmentType || candidates.find((hit) => hit.employmentType)?.employmentType,
    deadlineAt: primary.deadlineAt || candidates.find((hit) => hit.deadlineAt)?.deadlineAt,
    applyUrl: primary.applyUrl || candidates.find((hit) => hit.applyUrl)?.applyUrl,
    postedAt: primary.postedAt || candidates.find((hit) => hit.postedAt)?.postedAt,
    jd: longest(all.map((hit) => hit.jd)),
    snippet: longest(all.map((hit) => hit.snippet)) ?? "",
    tags: [...new Set(all.flatMap((hit) => hit.tags))],
    sourceRefs: [...refs.values()],
    stableIdentity: primary.stableIdentity || identities[0],
    stableIdentities: identities,
    factValues,
    conflicts: Object.keys(conflicts).length ? conflicts : undefined,
    duplicateCandidateIds: duplicateCandidateIds.length ? duplicateCandidateIds : undefined,
    score: strongest.score,
    why: strongest.why,
    gap: strongest.gap,
    hardGaps: strongest.hardGaps,
  };
}

/**
 * 重复选择始终是最终保存前的草稿。每次从原始岗位重建当前核对图，因此从“同一岗位”
 * 切回另外两项时，候选带入的来源、身份、事实、冲突和递归重复关系都会准确撤销。
 */
function chooseDuplicateForReview(
  current: PendingReview,
  candidateId: string,
  choice: DuplicateChoice,
  hits: MatchedHit[],
): PendingReview {
  const nextChoices = { ...current.duplicateChoices, [candidateId]: choice };
  const visibleIds = new Set(current.baseHit.duplicateCandidateIds ?? []);
  const mergedIds = new Set([current.baseHit.id]);
  const mergedCandidates: MatchedHit[] = [];
  const queue = [...visibleIds];
  while (queue.length) {
    const id = queue.shift()!;
    if (nextChoices[id] !== "same" || mergedIds.has(id)) continue;
    const candidate = hits.find((hit) => hit.id === id);
    if (!candidate) continue;
    mergedIds.add(id);
    mergedCandidates.push(candidate);
    for (const nestedId of candidate.duplicateCandidateIds ?? []) {
      if (nestedId === current.baseHit.id || visibleIds.has(nestedId)) continue;
      visibleIds.add(nestedId);
      queue.push(nestedId);
    }
  }
  const duplicateChoices = Object.fromEntries(
    [...visibleIds].flatMap((id) => nextChoices[id] ? [[id, nextChoices[id]]] : []),
  ) as Record<string, DuplicateChoice>;
  const rebuilt = mergeReviewedSameJobs(current.baseHit, mergedCandidates);
  const merged: MatchedHit = {
    ...rebuilt,
    duplicateCandidateIds: visibleIds.size ? [...visibleIds] : undefined,
  };
  const fieldChoices = { ...current.fieldChoices };
  const confirmedFields = { ...current.confirmedFields };
  for (const field of MERGED_JOB_FACT_FIELDS) {
    const before = [...(current.hit.conflicts?.[field] ?? [])].sort().join("\u0000");
    const after = [...(merged.conflicts?.[field] ?? [])].sort().join("\u0000");
    if (before === after) continue;
    delete fieldChoices[field];
    delete confirmedFields[field];
  }
  return {
    ...current,
    hit: merged,
    fieldChoices,
    confirmedFields,
    duplicateChoices,
    mergedHitIds: [...mergedIds],
  };
}

function pendingReviewRemainingCount(review: PendingReview): number {
  const fields = Object.keys(review.hit.conflicts ?? {}) as JobFactField[];
  const missingFields = fields.filter((field) => !review.fieldChoices[field] || !review.confirmedFields[field]).length;
  const missingDuplicates = (review.hit.duplicateCandidateIds ?? [])
    .filter((id) => !review.duplicateChoices[id]).length;
  return missingFields + missingDuplicates;
}

/* 岗位语言属于当前设备的浏览偏好，不属于需要跨设备同步的求职资料。 */
const LANG_KEY = "gr_disc_lang";
const SEARCH_LOGIN_CONTINUATION_KEY = "gr_disc_search_login_continuation";
function savedLangTier(uiLang: string): LangTier {
  try {
    const s = localStorage.getItem(LANG_KEY);
    if (s === "zh" || s === "en" || s === "all") return s;
  } catch {
    /* 无法读取本地偏好时使用界面语言。 */
  }
  return uiLang === "zh" ? "zh" : "en";
}

/* 经验范围采用常见招聘平台的分档。地点使用完整的国家、省州和城市目录。
   薪资筛选由 compFloor 统一换算后比较国内外常见薪资格式。 */
const COMPS = [20, 30, 40, 50, 70, 100];
const YEARS: { k: string; band: [number, number] }[] = [
  { k: "disc_y_fresh", band: [0, 1] },
  { k: "disc_y_1_3", band: [1, 3] },
  { k: "disc_y_3_5", band: [3, 5] },
  { k: "disc_y_5_10", band: [5, 10] },
  { k: "disc_y_10", band: [10, 99] },
];

const SOURCE_STATUSES = new Set<SourceStatus>([
  "success", "zero-results", "source-insufficient", "exhausted", "partial", "stale", "timeout", "http-error", "network-error", "parse-error", "schema-error", "canceled",
]);

function savedSourceReports(value: unknown): SourceReport[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is SourceReport => {
    if (!row || typeof row !== "object") return false;
    const source = row as Partial<SourceReport>;
    return typeof source.id === "string" && typeof source.label === "string"
      && typeof source.groupId === "string" && typeof source.status === "string"
      && SOURCE_STATUSES.has(source.status as SourceStatus);
  });
}

function savedSearchReceipts(value: unknown): JobSearchReceipt[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is JobSearchReceipt => !!row && typeof row === "object"
    && typeof (row as Partial<JobSearchReceipt>).attemptId === "string"
    && typeof (row as Partial<JobSearchReceipt>).queryId === "string"
    && Array.isArray((row as Partial<JobSearchReceipt>).sources));
}

function savedSearchPlan(value: unknown): SearchPlan | null {
  if (!value || typeof value !== "object") return null;
  const plan = value as Partial<SearchPlan>;
  return plan.version === "job-search-plan-v8"
    && typeof plan.id === "string"
    && Array.isArray(plan.queryEntries)
    && Array.isArray(plan.targets)
    && Array.isArray(plan.sources)
    && !!plan.filters
    && !!plan.budget
    ? plan as SearchPlan
    : null;
}

function checkpointSourceProgress(
  plan: SearchPlan,
  reports: SourceReport[],
  execution: SearchExecutionState,
): { done: number; total: number; page: number } {
  const pending = [
    ...execution.queue.filter((unit) => !execution.completedUnitIds[unit.id]),
    ...execution.deferredUnits,
  ];
  const enabled = plan.sources.length ? plan.sources : SOURCES.map((source) => source.id);
  const rows = buildSourceAuditRows(reports, enabled, pending);
  return {
    /* 一家公司拿到一份真实回执即计为已尝试；续页和失败状态在同一行继续展示。 */
    done: rows.filter((row) => !!row.report).length,
    total: rows.length,
    page: execution.page,
  };
}

/* 来源选择使用下拉菜单，避免低频设置占用主要搜索区域。触发器只显示当前范围；
   菜单内保留来源选择和简化状态，详细诊断不在普通用户界面展示。 */
function SourcePicker({
  sources,
  region,
  perSource,
  onRegion,
  onToggle,
}: {
  sources: SourceId[];
  region: Region;
  perSource: Tally[];
  onRegion: (r: Region) => void;
  onToggle: (id: SourceId, on: boolean) => void;
}) {
  const { t } = useLang();
  const anyFailed = perSource.some((p) => sourceIncomplete(p.status));
  const label =
    region === "cn"
      ? t("disc_src_cn_only")
      : region === "intl"
        ? t("disc_src_intl_only")
        : region === "all"
          ? t("disc_src_auto")
          : t("disc_src_n_on", { n: sources.length });
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="sel sel-sm disc-srcsel" aria-label={t("disc_sources")}>
          <span className="sel-l truncate">{label}</span>
          {anyFailed && <span className="disc-srcsel-warn" aria-hidden />}
          <ChevronDown size={13} className="sel-caret" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align="start" sideOffset={6}>
          <p className="disc-source-menu-note">{t("disc_source_menu_note")}</p>
          <div className="menu-head">
            <Segmented ariaLabel={t("ui_job_region")}
              size="sm"
              value={region === "custom" ? ("custom" as Region) : region}
              onChange={(r) => onRegion(r as Region)}
              options={[
                { value: "cn" as Region, label: t("disc_rg_cn") },
                { value: "intl" as Region, label: t("disc_rg_intl") },
                { value: "all" as Region, label: t("disc_rg_all") },
              ]}
            />
          </div>
          <div className="menu-sep" />
          {SOURCES.map((s) => {
            const on = sources.includes(s.id);
            const tally = perSource.find((p) => p.id === s.id);
            return (
              <DropdownMenu.CheckboxItem
                key={s.id}
                className="menu-item"
                checked={on}
                /* 选择后保持菜单打开，支持连续调整多个来源。 */
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={() => onToggle(s.id, on)}
              >
                <span className="menu-item-check">
                  <DropdownMenu.ItemIndicator>
                    <Check size={14} />
                  </DropdownMenu.ItemIndicator>
                </span>
                <span className="grow">{s.label}</span>
                {tally &&
                  (sourceIncomplete(tally.status) ? (
                    <em className="disc-src-n is-bad">
                      {t("disc_source_unavailable")}
                    </em>
                  ) : (
                    <em className="disc-src-n">{tally.count}</em>
                  ))}
              </DropdownMenu.CheckboxItem>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Discover() {
  useEffect(() => {
    void preloadPinyin();
  }, []);
  const { t, lang } = useLang();
  const nav = useNavigate();
  const { toast, openResume } = useApp();
  const resumeArtifact = useCurrentResumeArtifact();
  const resume = resumeArtifact?.text ?? "";
  const resumeArtifactId = resumeArtifact?.artifactId ?? null;
  const { opportunities } = useWorkspace();
  const phone = usePhoneViewport();
  const canSearch = !!getSession();

  /* 进入页面恢复已核验结果；匹配是否完成不影响岗位的可用性。 */
  const saved = useJobSearch();
  const verifiedSaved = saved?.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION ? saved : undefined;
  const verifiedPlan = savedSearchPlan(verifiedSaved?.plan);
  const savedMatchesResume = jobSearchResumeMatches(verifiedSaved?.resumeArtifactId, resumeArtifactId)
    && !!verifiedPlan
    && jobSearchResumeMatches(verifiedPlan.resumeArtifactId, resumeArtifactId);
  const savedHitsForResume = savedMatchesResume
    ? (verifiedSaved?.hits as MatchedHit[] | undefined) ?? []
    : clearJobSearchResumeAssessment((verifiedSaved?.hits as MatchedHit[] | undefined) ?? []);
  const storedVisibleDraft = verifiedSaved?.draft && typeof verifiedSaved.draft === "object" ? verifiedSaved.draft : undefined;
  const storedVisibleDraftPlan = savedSearchPlan(storedVisibleDraft?.plan);
  const storedDraftMatchesResume = !!storedVisibleDraftPlan
    && jobSearchResumeMatches(storedVisibleDraft?.resumeArtifactId, resumeArtifactId)
    && jobSearchResumeMatches(storedVisibleDraftPlan.resumeArtifactId, resumeArtifactId);
  const storedVisibleDraftExecution = storedDraftMatchesResume && storedVisibleDraftPlan
    && isSearchExecutionState(storedVisibleDraft?.execution, storedVisibleDraftPlan.id)
    ? upgradeSearchExecutionFanout(
        storedVisibleDraftPlan,
        storedVisibleDraft.execution,
        savedSearchReceipts(storedVisibleDraft.receipts),
      )
    : null;
  const visibleCheckpoint = verifiedSaved;
  /* 旧中断草稿仍用于精确恢复；新运行在每批来源核验后发布岗位，不再等待匹配。 */
  const [phase, setPhase] = useState<Phase>(() =>
    visibleCheckpoint?.hits?.length || visibleCheckpoint?.sources?.length || storedVisibleDraftExecution ? "done" : "idle");
  const [plan, setPlan] = useState<SearchPlan | null>(() => storedVisibleDraftExecution ? storedVisibleDraftPlan : savedMatchesResume ? verifiedPlan : null);
  const [terms, setTerms] = useState<string[]>(() => dedupeSearchTargets(saved?.pendingTerms ?? saved?.terms ?? []));
  const [draft, setDraft] = useState("");
  const termInputRef = useRef<HTMLInputElement>(null);
  const loginContinuationHandledRef = useRef(false);
  const legacyMigrationHandledRef = useRef(false);
  /* 岗位语言和数据来源独立控制，避免以来源地区代替岗位语言判断。 */
  const [langTier, setLangTier] = useState<LangTier>(() => savedLangTier(lang));
  const [region, setRegion] = useState<Region>("all");
  const [sources, setSources] = useState<SourceId[]>(SOURCES.map((s) => s.id));
  const [location, setLocation] = useState<JobLocationValue | null>(null);
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [minComp, setMinComp] = useState(0);
  const [yearsIdx, setYearsIdx] = useState(-1);
  const [hits, setHits] = useState<MatchedHit[]>(() => savedHitsForResume);
  const [perSource, setPerSource] = useState<Tally[]>(() => summarizeSourceGroups(savedSourceReports(verifiedSaved?.sources)));
  const [sourceReports, setSourceReports] = useState<SourceReport[]>(
    () => savedSourceReports(visibleCheckpoint?.sources),
  );
  const [queryTotal, setQueryTotal] = useState(0);
  const [progress, setProgress] = useState({ a: 0, b: 0 });
  const [sourceProgress, setSourceProgress] = useState({ done: 0, total: 0, page: 1 });
  const [completedTerms, setCompletedTerms] = useState<string[]>([]);
  const [matchNote, setMatchNote] = useState("");
  const [minScore, setMinScore] = useState(0);
  const [showRejected, setShowRejected] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(20);
  const [searchExecution, setSearchExecution] = useState<SearchExecutionState | null>(() => {
    if (storedVisibleDraftExecution) return storedVisibleDraftExecution;
    if (!savedMatchesResume) return null;
    const savedPlan = savedSearchPlan(verifiedSaved?.plan);
    return savedPlan && isSearchExecutionState(verifiedSaved?.execution, savedPlan.id)
      ? upgradeSearchExecutionFanout(savedPlan, verifiedSaved.execution, savedSearchReceipts(verifiedSaved.receipts))
      : null;
  });
  const nextSearchPage = searchExecution && (searchExecution.status === "ready"
    || ((searchExecution.status === "partial" || searchExecution.status === "limit-reached")
      && searchExecution.nextIndex < searchExecution.queue.length))
    ? searchExecution.page
    : undefined;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [err, setErr] = useState("");
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState<Opportunity | null>(null);
  const [pendingReview, setPendingReview] = useState<PendingReview | null>(null);
  const activeSearchResumeRef = useRef<{ artifactId: string | null } | null>(null);
  const searchActivity = useRun("search:jobs");
  const busy = searchActivity?.phase === "running";
  const activeStep = searchActivity?.steps.findIndex((step) => step.state === "active") ?? -1;
  const effectivePhase: Phase = busy
    ? searchActivity?.kind === "fit" ? "score" : activeStep <= 0
      ? "plan"
      : activeStep === 1
        ? "search"
        : activeStep === 2
          ? "hydrate"
          : "score"
    : phase;
  const elapsed = busy
    ? Math.max(0, Math.floor((clock - (searchActivity?.startedAt ?? clock)) / 1000))
    : 0;
  const activityErr = searchActivity?.phase === "failed" ? errText(searchActivity.error, t) : "";
  const shownErr = err || activityErr;

  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [busy]);

  /* 编辑正文或切换简历会产生新的 artifactId。运行中的旧任务立即取消；即使取消与
     网络回调竞速，存储层的 CAS 仍会拒绝它继续写草稿或晋升正式结果。 */
  useEffect(() => {
    if (!busy) {
      activeSearchResumeRef.current = null;
      return;
    }
    if (activeSearchResumeRef.current
      && activeSearchResumeRef.current.artifactId !== resumeArtifactId) cancelRun("search:jobs");
  }, [busy, resumeArtifactId]);

  /* 页面重新挂载、刷新或云同步后恢复正式快照。草稿的计划与执行位置仍用于续跑，
     但草稿岗位不进入结果区，避免取消或失败后把未完成结果误报成已交付结果。 */
  useEffect(() => {
    if (busy || !visibleCheckpoint?.hits) return;
    const nextPlan = storedVisibleDraftExecution ? storedVisibleDraftPlan : savedMatchesResume ? verifiedPlan : null;
    const nextReceipts = storedVisibleDraftExecution
      ? savedSearchReceipts(storedVisibleDraft?.receipts)
      : savedSearchReceipts(visibleCheckpoint.receipts);
    const rawExecution = storedVisibleDraftExecution
      ? storedVisibleDraft?.execution
      : visibleCheckpoint.execution;
    const nextExecution = nextPlan && isSearchExecutionState(rawExecution, nextPlan.id)
      ? upgradeSearchExecutionFanout(nextPlan, rawExecution, nextReceipts)
      : null;
    const nextReports = savedSourceReports(storedVisibleDraftExecution ? storedVisibleDraft?.sources : visibleCheckpoint.sources);
    setHits(savedMatchesResume
      ? visibleCheckpoint.hits as MatchedHit[]
      : clearJobSearchResumeAssessment(visibleCheckpoint.hits as MatchedHit[]));
    setPlan(nextPlan);
    setSearchExecution(nextExecution);
    setSourceReports(nextReports);
    setPerSource(summarizeSourceGroups(nextReports));
    setPhase(visibleCheckpoint.hits.length || nextReports.length || nextExecution ? "done" : "idle");
    if (storedVisibleDraft && nextPlan && nextExecution && rawExecution !== nextExecution) {
      saveJobSearchDraft(storedVisibleDraft.terms, storedVisibleDraft.hits, {
        plan: nextPlan,
        execution: nextExecution,
        receipts: nextReceipts,
        sources: storedVisibleDraft.sources,
        hydration: storedVisibleDraft.hydration,
        resumeArtifactId,
      });
    }
  }, [busy, verifiedSaved?.at, verifiedSaved?.draft?.at, resumeArtifactId]);

  const filters: JobFilters = {
    location: location || undefined,
    remoteOnly: remoteOnly || undefined,
    minComp: minComp || undefined,
    years: yearsIdx >= 0 ? YEARS[yearsIdx].band : undefined,
    /* “all”不限制检索语言，结果阶段再按语言分组。 */
    lang: langTier === "all" ? undefined : langTier,
  };

  /* 早期 v3 搜索只落了岗位数组。保留结果，但补上一份明确 stale 的新计划与执行队列，
     让刷新、重登和云同步之后都能从可解释状态继续，而不是靠用户盲点“加载更多”。 */
  useEffect(() => {
    const legacyTerms = dedupeSearchTargets(verifiedSaved?.terms ?? []);
    /* draft 是新版本明确保存的执行检查点，不是需要迁移的旧形状。搜索框待提交目标也
       不能冒充上一轮结果的查询词，否则会把旧结果错误改签给新关键词并清掉草稿。 */
    if (legacyMigrationHandledRef.current || !verifiedSaved || verifiedSaved.draft || !legacyTerms.length) return;
    const storedPlan = savedSearchPlan(verifiedSaved.plan);
    const storedExecution = storedPlan && isSearchExecutionState(verifiedSaved.execution, storedPlan.id)
      ? verifiedSaved.execution
      : null;
    const hasReceipts = Array.isArray(verifiedSaved.receipts);
    const hasSources = Array.isArray(verifiedSaved.sources);
    const storedMatchesResume = jobSearchResumeMatches(verifiedSaved.resumeArtifactId, resumeArtifactId)
      && !!storedPlan
      && jobSearchResumeMatches(storedPlan.resumeArtifactId, resumeArtifactId);
    if (storedMatchesResume && storedExecution && hasReceipts && hasSources) return;
    legacyMigrationHandledRef.current = true;
    const recovered = recoverLegacyJobSearchExecution(
      legacyTerms,
      sources,
      filters,
      savedSourceReports(verifiedSaved.sources),
      resumeArtifactId,
    );
    setPlan(recovered.plan);
    setSearchExecution(recovered.execution);
    setSourceReports(recovered.sources);
    setPerSource(summarizeSourceGroups(recovered.sources));
    /* 云同步可能在页面挂载后才送达旧搜索记录。同一轮 effect 中 setHits 尚未生效，
       必须直接保存刚收到的权威结果，不能用上一帧 state 覆盖完整快照。 */
    const migratedHits = jobSearchResumeMatches(verifiedSaved.resumeArtifactId, resumeArtifactId)
      ? verifiedSaved.hits as MatchedHit[]
      : clearJobSearchResumeAssessment(verifiedSaved.hits as MatchedHit[]);
    saveJobSearch(legacyTerms, migratedHits, { ...recovered, resumeArtifactId });
  }, [verifiedSaved, sources, filters, resumeArtifactId]);

  const pickLang = (v: LangTier) => {
    setLangTier(v);
    try {
      writeAccountCache(LANG_KEY, v);
    } catch {
      /* 本地偏好保存失败不影响搜索。 */
    }
  };

  /* 切换地区时同步选择相应来源；手动调整来源后标记为自定义范围。 */
  const pickRegion = (r: Region) => {
    setRegion(r);
    setSources(r === "cn" ? CN_SOURCE_IDS : r === "intl" ? INTL_SOURCE_IDS : SOURCES.map((s) => s.id));
  };
  const toggleSource = (id: SourceId, on: boolean) => {
    const next = on ? sources.filter((x) => x !== id) : [...sources, id];
    setSources(next);
    const same = (a: SourceId[]) => a.length === next.length && a.every((x) => next.includes(x));
    setRegion(same(CN_SOURCE_IDS) ? "cn" : same(INTL_SOURCE_IDS) ? "intl" : same(SOURCES.map((s) => s.id)) ? "all" : "custom");
  };

  const clearJobFilters = () => {
    setLocation(null);
    setRemoteOnly(false);
    setMinComp(0);
    setYearsIdx(-1);
    pickLang("all");
    setRegion("all");
    setSources(SOURCES.map((source) => source.id));
  };
  const clearResultFilters = () => {
    clearJobFilters();
    setMinScore(0);
  };
  const replaceTerms = (next: string[]) => {
    if (busy) cancelRun("search:jobs");
    const unique = dedupeSearchTargets(next);
    setTerms(unique);
    updateJobSearchTerms(unique);
  };
  const clearTerms = () => {
    if (busy) cancelRun("search:jobs");
    replaceTerms([]);
    setDraft("");
    setPlan(null);
    setSearchExecution(null);
    setCompletedTerms([]);
    setErr("");
    setPhase(hits.length ? "done" : "idle");
    window.requestAnimationFrame(() => termInputRef.current?.focus());
  };
  const activeFilterCount = [!!location, remoteOnly, minComp > 0, yearsIdx >= 0, langTier !== "all", region !== "all"].filter(Boolean).length;

  /* 立即重新搜索时通过参数覆盖尚未完成渲染更新的来源和语言状态。 */
  const run = useCallback((
    srcOverride?: SourceId[],
    langOverride?: LangTier,
    mergeExisting = false,
    continuation?: SearchExecutionState,
    cnSourceOverride?: string[],
  ) => {
    /* Hook state is captured at the click boundary. The body and artifact id travel together for
       the whole async run; no later step is allowed to re-read a different active resume. */
    const frozenResume = { text: resume, artifactId: resumeArtifactId };
    activeSearchResumeRef.current = { artifactId: frozenResume.artifactId };
    const useSources = srcOverride ?? sources;
    const useLang = langOverride ?? langTier;
    const useFilters: JobFilters = {
      ...filters,
      lang: useLang === "all" ? undefined : useLang,
      cnSources: cnSourceOverride?.length ? cnSourceOverride : undefined,
    };
    setErr("");
    setMatchNote("");
    setClock(Date.now());
    setCompletedTerms([]);
    setSourceProgress({ done: 0, total: 0, page: continuation?.page ?? 1 });
    if (!mergeExisting) {
      setVisibleLimit(20);
      setSearchExecution(null);
    }
    // 搜索期间保留现有结果；新结果完成后再整体替换。
    startRun({
      key: "search:jobs",
      kind: "search",
      title: t("disc_task_title"),
      steps: [t("disc_plan"), t("disc_task_search")],
      link: { kind: "screen", id: "/app/discover", label: t("nav_discover") },
      job: async (ctl) => {
        const staleRunError = () => new DOMException(t("disc_login_resume_expired"), "AbortError");
        const publishCheckpoint = (
          q: string[],
          rows: MatchedHit[],
          checkpoint: { plan?: unknown; execution?: unknown; receipts?: unknown[]; sources?: unknown[]; hydration?: unknown[] },
        ) => {
          if (!ctl.commit(() => saveJobSearchCheckpoint(q, rows, { ...checkpoint, resumeArtifactId: frozenResume.artifactId }))) {
            throw staleRunError();
          }
          if (rows.length) { publishedHits = rows; publishedReports = savedSourceReports(checkpoint.sources); }
        };
        const persistResult = (
          q: string[],
          rows: MatchedHit[],
          completed: { plan?: unknown; execution?: unknown; receipts?: unknown[]; sources?: unknown[]; hydration?: unknown[] },
        ) => {
          if (!ctl.commit(() => saveJobSearch(q, rows, { ...completed, resumeArtifactId: frozenResume.artifactId }))) {
            throw staleRunError();
          }
          publishedHits = rows; publishedReports = savedSourceReports(completed.sources);
        };
        // 核验通过的岗位先发布；匹配分析只补充已发布结果，失败或取消不撤回岗位。
        const candidateCommittedPlan = savedSearchPlan(verifiedSaved?.plan);
        const committedMatchesResume = jobSearchResumeMatches(verifiedSaved?.resumeArtifactId, frozenResume.artifactId)
          && !!candidateCommittedPlan
          && jobSearchResumeMatches(candidateCommittedPlan.resumeArtifactId, frozenResume.artifactId);
        const committedHits = Array.isArray(verifiedSaved?.hits)
          ? committedMatchesResume
            ? verifiedSaved.hits as MatchedHit[]
            : clearJobSearchResumeAssessment(verifiedSaved.hits as MatchedHit[])
          : [];
        const committedPlan = committedMatchesResume ? candidateCommittedPlan : null;
        const committedReceipts = savedSearchReceipts(verifiedSaved?.receipts);
        const committedExecution = committedPlan && isSearchExecutionState(verifiedSaved?.execution, committedPlan.id)
          ? upgradeSearchExecutionFanout(committedPlan, verifiedSaved.execution, committedReceipts)
          : null;
        const committedReports = savedSourceReports(verifiedSaved?.sources);
        let publishedHits = committedHits;
        let publishedReports = committedReports;
        let latestCheckpoint: {
          plan: SearchPlan;
          execution: SearchExecutionState;
          receipts: JobSearchReceipt[];
          sources: SourceReport[];
          hits: MatchedHit[];
        } | null = null;
        try {
          let q = terms;
          let searchPlan = plan && jobSearchResumeMatches(plan.resumeArtifactId, frozenResume.artifactId)
            ? plan
            : null;
          ctl.step(0);
          if (!q.length) {
            /* 没有手动目标时从简历生成；两者均缺失则要求补充搜索目标。 */
            if (!frozenResume.text.trim()) throw new Error(t("disc_need_term"));
            setPhase("plan");
            searchPlan = await planSearch(frozenResume.text, ctl.signal, useSources, useFilters, frozenResume.artifactId);
            setPlan(searchPlan);
            q = searchPlan.targets.map((target) => target.target);
            setTerms(q);
          }

          const storedDraft = !mergeExisting && verifiedSaved?.draft && typeof verifiedSaved.draft === "object"
            ? verifiedSaved.draft
            : undefined;
          const draftPlan = savedSearchPlan(storedDraft?.plan);
          const draftReceipts = savedSearchReceipts(storedDraft?.receipts);
          const draftExecution = draftPlan && isSearchExecutionState(storedDraft?.execution, draftPlan.id)
            ? upgradeSearchExecutionFanout(draftPlan, storedDraft.execution, draftReceipts)
            : null;
          const compatibleDraft = !!draftPlan && !!draftExecution
            && jobSearchResumeMatches(storedDraft?.resumeArtifactId, frozenResume.artifactId)
            && jobSearchResumeMatches(draftPlan.resumeArtifactId, frozenResume.artifactId)
            && Array.isArray(storedDraft?.terms)
            && storedDraft.terms.length === q.length
            && storedDraft.terms.every((term, index) => term === q[index])
            && draftPlan.sources.length === useSources.length
            && draftPlan.sources.every((source, index) => source === useSources[index])
            && JSON.stringify(draftPlan.filters) === JSON.stringify(useFilters);
          if (compatibleDraft) searchPlan = draftPlan;
          const compatibleContinuation = continuation && searchPlan
            && jobSearchResumeMatches(searchPlan.resumeArtifactId, frozenResume.artifactId)
            && continuation.planId === searchPlan.id
            ? continuation
            : undefined;
          const draftRetryExecution = compatibleDraft && draftPlan
            ? createFailedSearchExecution(draftPlan, draftReceipts, draftExecution)
            : null;
          const draftHasQueuedWork = !!draftExecution && (draftExecution.status === "ready"
            || draftExecution.status === "limit-reached"
            || (draftExecution.status === "partial" && draftExecution.nextIndex < draftExecution.queue.length));
          const effectiveContinuation = compatibleContinuation ?? (compatibleDraft
            ? draftHasQueuedWork ? draftExecution ?? undefined : draftRetryExecution ?? draftExecution ?? undefined
            : undefined);

          const exactPlan = !!searchPlan
            && jobSearchResumeMatches(searchPlan.resumeArtifactId, frozenResume.artifactId)
            && searchPlan.translationComplete
            && searchPlan.targets.length === q.length
            && searchPlan.targets.every((target, index) => target.target === q[index])
            && searchPlan.sources.length === useSources.length
            && searchPlan.sources.every((source, index) => source === useSources[index])
            && JSON.stringify(searchPlan.filters) === JSON.stringify(useFilters)
            && (!effectiveContinuation || effectiveContinuation.planId === searchPlan.id);
          const compiled = exactPlan
            ? searchPlan!
            : await buildJobSearchPlan(q, useSources, useFilters, ctl.signal, undefined, frozenResume.artifactId);
          if (!exactPlan) {
            searchPlan = {
              ...compiled,
              read: searchPlan?.read ?? "",
              titles: searchPlan?.titles?.length ? searchPlan.titles : compiled.titles,
              keywords: searchPlan?.keywords ?? [],
            };
            setPlan(searchPlan);
          }
          const executablePlan = searchPlan as SearchPlan;

          ctl.step(1);
          setPhase("search");
          /* 所有搜索都使用事务性草稿：增量任务以正式快照为基线；普通新搜索如果存在
             同一计划的中断草稿，就从草稿的精确 work item 继续。 */
          const base = mergeExisting
            ? committedHits
            : compatibleDraft && Array.isArray(storedDraft?.hits) ? storedDraft.hits as MatchedHit[] : [];
          const priorReceipts = mergeExisting
            ? savedSearchReceipts(verifiedSaved?.receipts)
            : compatibleDraft ? draftReceipts : [];
          let all: MatchedHit[] = base;
          let receipts = priorReceipts;
          let resumeExecution = effectiveContinuation;
          if (compatibleDraft && draftExecution) {
            const restoredReports = sourceReportsFromReceipts(receipts, all);
            latestCheckpoint = {
              plan: executablePlan,
              execution: effectiveContinuation ?? draftExecution,
              receipts,
              sources: restoredReports,
              hits: all,
            };
          }
          let pageExecution: Awaited<ReturnType<typeof runJobSearchPlan>>;
          let previousCheckpoint = "";
          const runBoundary = {
            deadlineAt: Date.now() + executablePlan.budget.deadlineMs,
            resetRequestCost: true,
          };
          /* 一次用户触发会自动跑完整个持久队列与后续页。每个内部窗口仍按计划预算、
             截止时间和并发限制结算，并在每条回执后落盘；刷新或重登可从精确 work item
             恢复。只有取消、不可推进或已穷尽才离开，不再要求用户反复盲点“加载更多”。 */
          while (true) {
            const roundBase = all;
            const baseById = new Map(roundBase.map((hit) => [hit.id, hit]));
            const receiptsBeforeRound = receipts;
            pageExecution = await runJobSearchPlan(
              executablePlan,
              ctl.signal,
              (receipt, partial) => {
                setQueryTotal(partial.plan.queries.length);
                setCompletedTerms((cur) => [...new Set([...cur, ...(receipt.queries?.length ? receipt.queries : [receipt.query])])]);
                const preview = dedupeJobHits([...roundBase, ...partial.hits])
                  .map((h) => {
                    const prior = baseById.get(h.id);
                    return prior
                      ? {
                          ...h,
                          score: prior.score,
                          why: prior.why,
                          gap: prior.gap,
                          hardGaps: prior.hardGaps,
                          resumeArtifactId: prior.resumeArtifactId,
                        }
                      : { ...h, score: -1, why: "", gap: "" };
                  });
                const partialReceipts = mergeJobSearchReceipts(receiptsBeforeRound, partial.receipts);
                const partialReports = sourceReportsFromReceipts(partialReceipts, preview);
                const checkpoint = {
                  plan: partial.plan,
                  execution: partial.execution,
                  receipts: partialReceipts,
                  sources: partialReports,
                  hits: preview,
                };
                latestCheckpoint = checkpoint;
                setHits(preview);
                setSourceReports(partialReports);
                setPerSource(summarizeSourceGroups(partialReports));
                setSearchExecution(partial.execution);
                setSourceProgress(checkpointSourceProgress(partial.plan, partialReports, partial.execution));
                publishCheckpoint(q, preview, checkpoint);
              },
              resumeExecution,
              runBoundary,
            );
            runBoundary.resetRequestCost = false;
            all = dedupeJobHits([...roundBase, ...pageExecution.hits]).map((hit) => {
              const prior = baseById.get(hit.id);
              return prior
                ? {
                    ...hit,
                    score: prior.score,
                    why: prior.why,
                    gap: prior.gap,
                    hardGaps: prior.hardGaps,
                    resumeArtifactId: prior.resumeArtifactId,
                  }
                : { ...hit, score: -1, why: "", gap: "" };
            });
            receipts = mergeJobSearchReceipts(receiptsBeforeRound, pageExecution.receipts);
            const reports = sourceReportsFromReceipts(receipts, all);
            latestCheckpoint = {
              plan: executablePlan,
              execution: pageExecution.execution,
              receipts,
              sources: reports,
              hits: all,
            };
            setHits(all);
            setSourceReports(reports);
            setPerSource(summarizeSourceGroups(reports));
            setSearchExecution(pageExecution.execution);
            setSourceProgress(checkpointSourceProgress(executablePlan, reports, pageExecution.execution));
            publishCheckpoint(q, all, latestCheckpoint);
            const pending = pageExecution.execution.status === "ready"
              || pageExecution.execution.status === "limit-reached"
              || (pageExecution.execution.status === "partial" && pageExecution.execution.nextIndex < pageExecution.execution.queue.length);
            if (!pending || pageExecution.requestFailures?.length) break;
            if (Date.now() >= runBoundary.deadlineAt) break;
            const checkpoint = `${pageExecution.execution.page}:${pageExecution.execution.nextIndex}:${pageExecution.execution.queue.length}:${pageExecution.execution.totalRequestCost}`;
            if (checkpoint === previousCheckpoint) break;
            previousCheckpoint = checkpoint;
            resumeExecution = pageExecution.execution;
          }
          const reports = sourceReportsFromReceipts(receipts, all);
          const queuedWork = pageExecution!.execution.status === "ready"
            || pageExecution!.execution.status === "limit-reached"
            || (pageExecution!.execution.status === "partial"
              && pageExecution!.execution.nextIndex < pageExecution!.execution.queue.length);
          const failedContinuation = !queuedWork ? createFailedSearchExecution(executablePlan, receipts, pageExecution!.execution) : null;
          const resumableExecution = queuedWork ? pageExecution!.execution : failedContinuation;
          const execution = { ...pageExecution!, hits: all, receipts, sources: reports };
          setSourceReports(reports);
          setPerSource(summarizeSourceGroups(reports));
          setSearchExecution(resumableExecution ?? pageExecution!.execution);
          if (ctl.signal.aborted) throw ctl.signal.reason ?? new DOMException("搜索已取消", "AbortError");
          if (!shouldFinalizeJobSearch(execution)) {
            latestCheckpoint = {
              plan: executablePlan,
              execution: resumableExecution ?? pageExecution!.execution,
              receipts,
              sources: reports,
              hits: all,
            };
            publishCheckpoint(q, all, latestCheckpoint);
            setSourceProgress(checkpointSourceProgress(executablePlan, reports, latestCheckpoint.execution));
            setPhase("done");
            return t("disc_partial_results", {
              n: buildSourceAuditRows(reports, useSources, latestCheckpoint.execution.queue).filter((source) => source.state !== "complete").length,
            });
          }
          if (!all.length) {
            persistResult(q, [], execution);
            setHits([]);
            setPhase("done");
            return t("disc_task_empty");
          }

          persistResult(q, all, execution);
          setHits(all);
          setSearchExecution(resumableExecution ?? execution.execution);
          setPhase("done");
          return t("disc_found", { n: all.length });
        } catch (e) {
          const checkpoint = latestCheckpoint;
          const artifactStillCurrent = jobSearchResumeMatches(
            currentResumeArtifact(getWorkspace())?.artifactId ?? null,
            frozenResume.artifactId,
          );
          setHits(artifactStillCurrent ? publishedHits : clearJobSearchResumeAssessment(publishedHits));
          setPlan(artifactStillCurrent ? checkpoint?.plan ?? committedPlan : null);
          setSearchExecution(artifactStillCurrent ? checkpoint?.execution ?? committedExecution : null);
          setSourceReports(publishedReports);
          setPerSource(summarizeSourceGroups(publishedReports));
          if (!ctl.signal.aborted && !(e instanceof ApiError && e.kind === "aborted")) {
            setErr(errText(e, t));
          }
          setPhase(checkpoint || committedHits.length || committedReports.length ? "done" : "idle");
          throw e;
        }
      },
    });
  }, [resume, resumeArtifactId, sources, terms, location, remoteOnly, minComp, yearsIdx, langTier, plan, verifiedSaved, t]);

  // Matching can be resumed independently: never re-fetch sources just to fill missing scores.
  const assess = () => {
    const saved = getWorkspace().jobSearch;
    const assessmentPlan = savedSearchPlan(saved?.plan);
    const frozenResume = { text: resume, artifactId: resumeArtifactId };
    if (!saved || !assessmentPlan || !isSearchExecutionState(saved.execution, assessmentPlan.id)
      || !frozenResume.text.trim() || !saved.hits.length) return;
    const assessmentExecution = saved.execution;
    activeSearchResumeRef.current = { artifactId: frozenResume.artifactId };
    setMatchNote("");
    setErr("");
    setClock(Date.now());
    setProgress({ a: 0, b: 1 });
    startRun({
      key: "search:jobs", kind: "fit", title: t("disc_assess"), steps: [t("disc_task_score")],
      link: { kind: "screen", id: "/app/discover", label: t("nav_discover") },
      job: async ctl => {
        let expectedAt = saved.at;
        const publish = (rows: MatchedHit[], hydration: unknown[], execution = assessmentExecution) => ctl.commit(() => {
          if (getWorkspace().jobSearch?.at !== expectedAt || !saveJobSearch(saved.terms, rows, {
            plan: assessmentPlan, execution, receipts: saved.receipts, sources: saved.sources,
            hydration, resumeArtifactId: frozenResume.artifactId,
          })) throw new DOMException("搜索结果已更新", "AbortError");
          expectedAt = getWorkspace().jobSearch!.at;
          setHits(rows);
        });
        ctl.step(0);
        try {
          const result = await finalizeJobSearchHits(assessmentPlan, saved.hits as MatchedHit[], frozenResume,
            ctl.signal, saved.hits as MatchedHit[], (a, b, rows, hydration) => {
              setProgress({ a, b }); publish(rows, hydration);
            });
          publish(result.hits, result.hydration, recordPostProcessingUsage(assessmentExecution, result.usage));
          const incomplete = result.hits.some(hit => hit.score < 0);
          setMatchNote(incomplete ? t("disc_match_incomplete") : "");
          setPhase("done");
          return incomplete ? t("disc_match_incomplete") : t("disc_task_done", { n: result.scoredCount, x: result.excludedCount });
        } catch (error) {
          setPhase("done");
          if (ctl.signal.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
          setMatchNote(t("disc_match_incomplete"));
          return t("disc_match_incomplete");
        }
      },
    });
  };

  /* 登录前保存搜索身份和执行位置；返回后仅在身份一致时继续原搜索。 */
  useEffect(() => {
    if (!canSearch || busy || loginContinuationHandledRef.current) return;
    loginContinuationHandledRef.current = true;
    let raw: unknown = null;
    try {
      const stored = sessionStorage.getItem(SEARCH_LOGIN_CONTINUATION_KEY);
      if (stored) raw = JSON.parse(stored);
      sessionStorage.removeItem(SEARCH_LOGIN_CONTINUATION_KEY);
    } catch {
      try { sessionStorage.removeItem(SEARCH_LOGIN_CONTINUATION_KEY); } catch { /* 会话存储不可用。 */ }
      return;
    }
    if (!raw) return;
    const resumeFromDraft = !!storedVisibleDraftExecution && storedVisibleDraftPlan?.id === plan?.id;
    const retryExecution = (raw as { action?: unknown }).action === "retry" && plan
      ? createFailedSearchExecution(plan, resumeFromDraft
          ? savedSearchReceipts(storedVisibleDraft?.receipts)
          : savedSearchReceipts(verifiedSaved?.receipts), resumeFromDraft ? storedVisibleDraftExecution : verifiedSaved?.execution)
      : null;
    const continuation = resolveSearchLoginContinuation(
      raw,
      plan,
      retryExecution ?? searchExecution,
      resumeArtifactId,
    );
    if (!continuation) {
      toast(t("disc_login_resume_expired"));
      return;
    }
    void run(undefined, undefined, !resumeFromDraft, continuation.execution);
  }, [busy, canSearch, plan, run, searchExecution, resumeArtifactId, t, toast, verifiedSaved?.receipts]);

  const goToLogin = (action?: "continue" | "retry", executionOverride?: SearchExecutionState | null) => {
    if (action) {
      const continuation = createSearchLoginContinuation(
        plan,
        executionOverride ?? searchExecution,
        action,
        resumeArtifactId,
      );
      if (continuation) {
        try { sessionStorage.setItem(SEARCH_LOGIN_CONTINUATION_KEY, JSON.stringify(continuation)); } catch { /* 不影响登录流程。 */ }
      }
    }
    nav(`/login?next=${encodeURIComponent("/app/discover")}`);
  };

  /* 只有已通过真实性校验、且不存在未确认冲突的岗位会进入这个提交函数。 */
  const saveOpportunity = (h: MatchedHit, review?: Opportunity["jobReview"]) => {
    /* 结果出来后用户可能已经切换或修改简历。旧结果继续留在搜索页供核对，但不能被
       收进管线并伪装成当前简历的分数。 */
    if (!jobSearchResumeMatches(h.resumeArtifactId, resumeArtifactId)) {
      toast(t("disc_login_resume_expired"));
      return undefined;
    }
    const searchMatch = h.score >= 0 ? {
      score: Math.max(0, h.score),
      label: t("disc_match_basis"),
      note: h.why || h.sourceLabel,
      gap: h.gap || undefined,
      assessedAt: new Date().toISOString(),
      resumeArtifactId: h.resumeArtifactId,
    } : undefined;
    const o = newOpportunity(
      {
        company: h.company,
        role: h.role,
        jd: h.jd ?? h.snippet,
        justNow: t("just_now"),
        sourceLabel: h.sourceLabel,
        stageLabel: t("opp_needs_parse"),
      },
      {
        location: h.location,
        remote: h.remote,
        comp: h.comp ?? "",
        url: h.url,
        jobStableIdentity: h.stableIdentity,
        jobStableIdentities: [...new Set([h.stableIdentity, ...(h.stableIdentities ?? [])].filter(Boolean))] as string[],
        jobApplyUrl: h.applyUrl,
        jobDeadlineAt: h.deadlineAt,
        jobEmploymentType: h.employmentType,
        jobSourceRefs: h.sourceRefs,
        jobFactValues: h.factValues,
        jobReview: review,
        stage: "sourced",
        // 搜索结果与机会管线共用这一条可解释匹配记录；完整 JD 分析后可整体替换。
        fit: searchMatch?.score ?? 0,
        fitFactors: searchMatch ? [searchMatch] : [],
        jobMatch: searchMatch,
        tags: h.tags,
        nextAction: { label: t("opp_needs_parse"), verb: "" },
        risk: h.gap ? { level: "medium", label: h.gap } : { level: "low", label: "" },
      }
    );
    addOpportunity(o);
    setAdded((s) => new Set(s).add(h.id));
    markJobTaken(h.id);
    toast(t("opp_added"), {
      tone: "success",
      action: { label: t("open_word"), onClick: () => nav(`/app/opportunity/${o.id}`) },
    });
    return o;
  };

  const normalizeSavedIdentity = (value: unknown) => String(value ?? "").normalize("NFKC").trim().toLocaleLowerCase();
  const opportunityKey = (company?: string | null, role?: string | null, location?: string | null) =>
    `${[company, role].map(normalizeSavedIdentity).join("|").replace(/\s+/g, "")}|${jobLocationIdentity(location)}`;
  const findSavedOpportunity = (hit: JobHit) => {
    const hitIdentities = new Set([hit.stableIdentity, ...(hit.stableIdentities ?? [])].filter(Boolean));
    return opportunities.find((opportunity) => {
      const opportunityIdentities = [opportunity.jobStableIdentity, ...(opportunity.jobStableIdentities ?? [])].filter(Boolean);
      if (hitIdentities.size && opportunityIdentities.length) {
        return opportunityIdentities.some((identity) => hitIdentities.has(identity));
      }
      return opportunityKey(opportunity.company, opportunity.role, opportunity.location)
        === opportunityKey(hit.company, hit.role, hit.location);
    });
  };

  /* 冲突字段或疑似重复必须先经过显式核对，不能从结果行直接写入机会管线。 */
  const requestSave = (h: MatchedHit, intent: SaveIntent = "save") => {
    const mine = findSavedOpportunity(h);
    if (mine) {
      if (intent === "apply") setApplying(mine);
      else nav(`/app/opportunity/${mine.id}`);
      return;
    }
    if (needsJobReview(h)) {
      setPendingReview(createPendingReview(h, intent));
      return;
    }
    const savedOpportunity = saveOpportunity(h);
    if (intent === "apply" && savedOpportunity) setApplying(savedOpportunity);
  };

  const confirmReviewedSave = () => {
    if (!pendingReview) return;
    const { hit, fieldChoices, confirmedFields, duplicateChoices } = pendingReview;
    const conflictFields = Object.keys(hit.conflicts ?? {}) as JobFactField[];
    const duplicateIds = hit.duplicateCandidateIds ?? [];
    if (conflictFields.some((field) => !fieldChoices[field] || !confirmedFields[field])
      || duplicateIds.some((id) => !duplicateChoices[id])) return;
    const resolved = { ...hit, ...fieldChoices, conflicts: undefined, duplicateCandidateIds: undefined } as MatchedHit;
    const sameCandidates = duplicateIds
      .filter((id) => duplicateChoices[id] === "same")
      .map((id) => hits.find((entry) => entry.id === id))
      .filter((candidate): candidate is MatchedHit => !!candidate);
    const mergedWithEvidence = mergeReviewedSameJobs(resolved, sameCandidates);
    const merged = {
      ...mergedWithEvidence,
      ...fieldChoices,
      conflicts: undefined,
      duplicateCandidateIds: undefined,
    } as MatchedHit;
    const reviewedAt = new Date().toISOString();
    const review: NonNullable<Opportunity["jobReview"]> = { reviewedAt, fieldChoices, duplicateChoices };
    const mine = findSavedOpportunity(merged);
    const savedOpportunity = mine ?? saveOpportunity(merged, review);
    const reviewedHitIds = [...new Set([...pendingReview.reviewedHitIds, ...pendingReview.mergedHitIds])];
    const queuedById = new Map(pendingReview.queuedHits.map((candidate) => [candidate.id, candidate]));
    for (const id of duplicateIds) {
      if (duplicateChoices[id] !== "save-separately" || reviewedHitIds.includes(id)) continue;
      const candidate = hits.find((entry) => entry.id === id);
      if (candidate && !findSavedOpportunity(candidate)) queuedById.set(candidate.id, candidate);
    }
    const remaining = [...queuedById.values()].filter((candidate) => !reviewedHitIds.includes(candidate.id));
    const [next, ...queuedHits] = remaining;
    const primaryOpportunity = pendingReview.primaryOpportunity ?? savedOpportunity;
    if (next) {
      /* “分别保存”只是把候选加入核对队列，绝不沿用当前岗位的选择或审查记录。
         下一条必须重新完成自己的字段冲突和所有疑似重复关系。 */
      setPendingReview(createPendingReview(next, "save", {
        rootIntent: pendingReview.rootIntent,
        queuedHits,
        reviewedHitIds,
        primaryOpportunity,
      }));
      return;
    }
    setPendingReview(null);
    if (pendingReview.rootIntent === "apply" && primaryOpportunity) setApplying(primaryOpportunity);
  };

  /* 兼容缺少公司或岗位名称的历史数据，确保标识生成始终使用字符串。 */
  const onBoard = new Set(opportunities.map((o) => opportunityKey(o.company, o.role, o.location)));
  const taken = verifiedSaved?.taken ?? {};
  /* 筛选立即应用于现有结果，并作为下一次搜索的条件。 */
  const hardRejected = hits.filter((h) => h.hardGaps?.length);
  const eligibleHits = hits.filter((h) => !h.hardGaps?.length);
  const shown = eligibleHits.filter((h) => (h.score < 0 || h.score >= minScore) && passesFilters(h, filters));
  const shownRejected = hardRejected.filter((h) => passesFilters(h, filters));
  const committedResultPlan = savedSearchPlan(verifiedSaved?.plan);
  const showingDraft = !!storedVisibleDraftExecution && storedVisibleDraftPlan?.id === plan?.id;
  const retryPlan = showingDraft ? storedVisibleDraftPlan : committedResultPlan;
  const failedRetryExecution = retryPlan
    ? createFailedSearchExecution(
        retryPlan,
        savedSearchReceipts(showingDraft ? storedVisibleDraft?.receipts : verifiedSaved?.receipts),
        showingDraft ? storedVisibleDraftExecution : verifiedSaved?.execution,
      )
    : null;
  const pendingSourceUnits = pendingJobSearchUnits(searchExecution, failedRetryExecution);
  const sourceAuditRows = buildSourceAuditRows(
    !busy && showingDraft ? savedSourceReports(storedVisibleDraft?.sources) : sourceReports,
    sources,
    pendingSourceUnits,
  );
  const safetyPaused = searchExecution?.status === "limit-reached"
    && searchExecution.nextIndex < searchExecution.queue.length;
  const incompleteSearch = sourceAuditRows.some((source) => source.state !== "complete");
  const incompleteSourceCount = sourceAuditRows.filter((source) => source.state !== "complete").length;
  const continuableSourceCount = sourceAuditRows.filter((source) => source.state === "continuable").length;
  const endedIncompleteSourceCount = sourceAuditRows.filter((source) => source.state === "ended-incomplete").length;
  const insufficientSourceCount = sourceAuditRows.filter((source) => source.status === "source-insufficient").length;
  const termTotal = Math.max(completedTerms.length, queryTotal, terms.length || plan?.queries.length || 1);
  /* 收起数量仅统计可由“清除筛选”恢复的条件；岗位语言由独立选项控制。 */
  const inTier = eligibleHits.filter((h) => !filters.lang || jobLang(h) === filters.lang);
  const narrowed = inTier.length - shown.length;
  /* 中英文结果分别统计和展示，确保数量较少的语言分组仍然清晰可见。 */
  const shownZh = shown.filter((h) => jobLang(h) === "zh");
  const shownEn = shown.filter((h) => jobLang(h) !== "zh");
  /* 仅在同时展示两种语言时增加分组标题，单一语言保持简洁。 */
  const groups: { lang: JobLang; rows: MatchedHit[] }[] =
    langTier === "all"
      ? [
          { lang: "zh" as JobLang, rows: shownZh },
          { lang: "en" as JobLang, rows: shownEn },
        ].filter((g) => g.rows.length)
      : [{ lang: langTier, rows: shown }];
  const loadMoreJobs = () => {
    setVisibleLimit((n) => n + 20);
  };
  /* 两个语言分组共用同一行结构，保证内容和操作保持一致。 */
  const row = (h: MatchedHit) => {
    const existing = findSavedOpportunity(h);
    const have = added.has(h.id) || taken[h.id] || !!existing || onBoard.has(opportunityKey(h.company, h.role, h.location));
    const rejected = !!h.hardGaps?.length;
    const requiresReview = needsJobReview(h);
    const { companyShort, markHue } = companyMark(h.company);
    const workMode = /remote|远程|居家|hybrid|混合/i.test(h.remote ?? "") ? h.remote : "";

    return (
      <article
        key={h.id}
        className={`ls-opp disc-result${rejected ? " is-rejected" : ""}${requiresReview ? " needs-review" : ""}`}
        role="listitem"
        data-job-result
        data-job-id={h.id}
      >
        <OpportunityIdentity
          company={h.company}
          role={h.role}
          companyShort={companyShort}
          markHue={markHue}
          url={h.url}
          secondary={<span className="ls-opp-context disc-result-location" title={[h.location, workMode, h.comp].filter(Boolean).join("，")}>
            {requiresReview ? <span className="disc-review-state"><TriangleAlert size={12} />{t("disc_review_required")}</span>
              : [h.location, workMode, h.comp].filter(Boolean).map((value, index) => <span key={index}>{value}</span>)}
          </span>}
          trailing={<>
            <FitScore value={Math.max(0, h.score)} bar={false} unknown={h.score < 0} />
        <span className="disc-result-actions">
          {existing ? (
            <IconButton className="disc-save" label={t("disc_open_opportunity")} title={t("disc_open_opportunity")} onClick={() => nav(`/app/opportunity/${existing.id}`)}>
              <Check size={16} />
            </IconButton>
          ) : have ? null : (
            <IconButton className="disc-save"
              label={t(requiresReview ? "disc_review_before_save" : rejected ? "disc_add_anyway" : "disc_add")}
              title={t(requiresReview ? "disc_review_before_save" : rejected ? "disc_add_anyway" : "disc_add")}
              onClick={() => requestSave(h)}>
              {requiresReview ? <TriangleAlert size={16} /> : <Plus size={16} />}
            </IconButton>
          )}
          {!!h.url && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <IconButton label={t("pt_row_more")}>
                  <MoreHorizontal size={15} />
                </IconButton>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="menu" align="end" sideOffset={6}>
                  {!rejected && !have && (
                    <DropdownMenu.Item className="menu-item" onSelect={() => requestSave(h, "apply")}>
                      {requiresReview ? <TriangleAlert size={14} /> : <Send size={14} />}
                      <span className="grow">{t(requiresReview ? "disc_review_before_apply" : "disc_apply")}</span>
                    </DropdownMenu.Item>
                  )}
                  <DropdownMenu.Item asChild>
                    <a className="menu-item" href={h.url} target="_blank" rel="noreferrer noopener">
                      <ExternalLink size={14} /> <span className="grow">{t("disc_open")}</span>
                    </a>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </span>
          </>}
        />
      </article>
    );
  };

  const scoreFilter = (
  <Select
    size="sm"
    ariaLabel={t("disc_min_aria")}
    value={String(minScore)}
    onChange={(value) => setMinScore(Number(value))}
    options={[
      { value: "0", label: t("disc_threshold_all") },
      { value: "45", label: t("disc_threshold", { n: 45 }) },
      { value: "60", label: t("disc_threshold", { n: 60 }) },
      { value: "70", label: t("disc_threshold", { n: 70 }) },
    ]}
  />
  );

  const filterFields = (
    <div className="disc-filter-fields">
      <div className="disc-filter-primary">
        <JobLocationPicker value={location} onChange={setLocation} />
        <Select
          size="sm"
          ariaLabel={t("disc_years")}
          value={String(yearsIdx)}
          onChange={(v) => setYearsIdx(Number(v))}
          options={[
            { value: "-1", label: t("disc_years_any") },
            ...YEARS.map((y, i) => ({ value: String(i), label: t(y.k) })),
          ]}
        />
        <Select
          size="sm"
          ariaLabel={t("disc_comp")}
          value={String(minComp)}
          onChange={(v) => setMinComp(Number(v))}
          options={[
            { value: "0", label: t("disc_comp_any") },
            ...COMPS.map((n) => ({ value: String(n), label: t("disc_comp_n", { n }) })),
          ]}
        />
        <button
          className={`disc-src${remoteOnly ? " is-on" : ""}`}
          aria-pressed={remoteOnly}
          onClick={() => setRemoteOnly(!remoteOnly)}
        >
          {t("disc_remote_only")}
        </button>
      </div>
      {phone ? (
        <details className="disc-filter-advanced">
          <summary>
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{t("disc_search_settings")}</span>
            <small>{langTier === "all" ? t("disc_lg_all") : langTier === "zh" ? t("disc_lg_zh") : t("disc_lg_en")}</small>
            <ChevronDown size={14} className="disc-filter-advanced-caret" aria-hidden="true" />
          </summary>
          <div className="disc-filter-secondary">
            <div className="disc-filter-field">
              <span>{t("disc_job_language")}</span>
              <Select
                size="sm"
                ariaLabel={t("disc_job_language")}
                value={langTier}
                onChange={(v) => pickLang(v as LangTier)}
                options={[
                  { value: "all", label: t("disc_lg_all") },
                  { value: "zh", label: t("disc_lg_zh") },
                  { value: "en", label: t("disc_lg_en") },
                ]}
              />
            </div>
            <div className="disc-filter-field">
              <span>{t("disc_sources")}</span>
              <SourcePicker
                sources={sources}
                region={region}
                perSource={perSource}
                onRegion={pickRegion}
                onToggle={toggleSource}
              />
            </div>
            <p>{t("disc_source_advanced_note")}</p>
          </div>
        </details>
      ) : (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button type="button" className="disc-filter-advanced-btn">
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>{t("disc_search_settings")}</span>
              <small>{langTier === "all" ? t("disc_lg_all") : langTier === "zh" ? t("disc_lg_zh") : t("disc_lg_en")}</small>
              <ChevronDown size={14} className="disc-filter-advanced-caret" aria-hidden="true" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="disc-filter-secondary-pop"
              align="end"
              sideOffset={8}
              collisionPadding={16}
              aria-label={t("disc_search_settings")}
            >
              <div className="disc-filter-field">
                <span>{t("disc_job_language")}</span>
                <Select
                  size="sm"
                  ariaLabel={t("disc_job_language")}
                  value={langTier}
                  onChange={(v) => pickLang(v as LangTier)}
                  options={[
                    { value: "all", label: t("disc_lg_all") },
                    { value: "zh", label: t("disc_lg_zh") },
                    { value: "en", label: t("disc_lg_en") },
                  ]}
                />
              </div>
              <div className="disc-filter-field">
                <span>{t("disc_sources")}</span>
                <SourcePicker
                  sources={sources}
                  region={region}
                  perSource={perSource}
                  onRegion={pickRegion}
                  onToggle={toggleSource}
                />
              </div>
              <p>{t("disc_source_advanced_note")}</p>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );

  /* 简历用于生成搜索目标和匹配分析，但不是使用关键词搜索的前置条件。 */
  return (
    <div className="page discover">

      {/* 搜索是页面主任务；筛选在桌面直接显示，在手机进入独立面板。 */}
      <section className="disc-controls">
        <div className="disc-control-head">
          <label className="disc-control-label" htmlFor="disc-role-input">{t("disc_target_roles")}</label>
          {(terms.length > 0 || draft.length > 0) && (
            <button type="button" className="disc-terms-clear" onClick={clearTerms}>
              {t("disc_clear_terms")}
            </button>
          )}
        </div>
        <div className="disc-hunt">
          <div className="disc-chips disc-terms">
            {terms.map((w) => (
              <span key={w} className="disc-chip">
                {w}
                <button
                  type="button"
                  className="disc-chip-x"
                  onClick={() => replaceTerms(terms.filter((x) => x !== w))}
                  aria-label={t("disc_remove_term", { term: w })}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            {/* 自动生成搜索目标的说明放在输入框占位文本中。 */}
            <input
              ref={termInputRef}
              id="disc-role-input"
              className="disc-chip-in"
              value={draft}
              aria-label={t("disc_keywords")}
              placeholder={terms.length ? t("disc_kw_add") : t("disc_kw_ph")}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.trim()) {
                  replaceTerms([...new Set([...terms, draft.trim()])]);
                  setDraft("");
                }
              }}
            />
          </div>
          {busy ? (
            <div className="disc-run-status">
              <span className="disc-phase" role="status" aria-live="polite">
                <Loader2 size={14} className="spin" />
                {effectivePhase === "plan"
                  ? t("disc_plan")
                  : effectivePhase === "search"
                    ? sourceProgress.total
                      ? t("disc_search_source_progress", { p: sourceProgress.page, a: sourceProgress.done, b: sourceProgress.total, s: elapsed })
                      : t("disc_search_progress", { a: completedTerms.length, b: termTotal, s: elapsed })
                    : effectivePhase === "hydrate"
                      ? t("disc_hydrating", { s: elapsed })
                      : t("disc_score_progress", { a: progress.a, b: progress.b, s: elapsed })}
              </span>
              <Button size="sm" variant="ghost" onClick={() => cancelRun("search:jobs")}>
                {t("cancel")}
              </Button>
            </div>
          ) : !canSearch ? (
            <Button
              size="md"
              variant="primary"
              icon={<Search size={15} />}
              onClick={() => goToLogin(nextSearchPage ? "continue" : undefined)}
            >
              {hits.length
                ? t(nextSearchPage ? "disc_login_to_continue" : "disc_login_to_refresh")
                : t("disc_login_to_search")}
            </Button>
          ) : (
            <Button
              size="md"
              variant="primary"
              icon={<Search size={15} />}
              onClick={() => void run()}
              disabled={!sources.length}
            >
              {hits.length ? t("disc_again") : t("disc_run")}
            </Button>
          )}
        </div>

        <div className="disc-search-options">
        {phone ? (
          <Dialog.Root open={filtersOpen} onOpenChange={setFiltersOpen}>
            <Dialog.Trigger asChild>
              <button type="button" className="disc-filter-trigger">
                <SlidersHorizontal size={16} />
                <span>{t("disc_filters")}</span>
                {activeFilterCount > 0 && <span className="disc-filter-count">{activeFilterCount}</span>}
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="disc-filter-scrim" />
              <Dialog.Content className="disc-filter-sheet">
                <header className="disc-filter-sheet-head">
                  <Dialog.Title>{t("disc_filter_title")}</Dialog.Title>
                  <Dialog.Close asChild>
                    <button className="aip-hbtn" aria-label={t("close")}><X size={17} /></button>
                  </Dialog.Close>
                </header>
                <div className="disc-filter-sheet-body">
                  {filterFields}
                  {!resume.trim() && <button type="button" className="disc-resume-link" onClick={() => { setFiltersOpen(false); openResume(); }} title={t("disc_no_resume_note")}>
                    <Plus size={14} aria-hidden="true" />{t("disc_paste_resume")}
                  </button>}
                </div>
                {(minComp > 0 || yearsIdx >= 0) && <p className="disc-src-note">{t("disc_soft_filter")}</p>}
                <footer className="disc-filter-sheet-foot">
                  <Button size="md" variant="ghost" onClick={clearJobFilters}>{t("disc_clear_filters")}</Button>
                  <Button size="md" variant="primary" onClick={() => setFiltersOpen(false)}>{t("disc_apply_filters")}</Button>
                </footer>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        ) : (
          <div className="disc-filters">{filterFields}</div>
        )}
        {phone && hits.length > 0 && <div className="disc-match-filter">{scoreFilter}</div>}
        {!phone && !resume.trim() && (
          <button type="button" className="disc-resume-link" onClick={openResume} title={t("disc_no_resume_note")}>
            <Plus size={14} aria-hidden="true" />{t("disc_paste_resume")}
          </button>
        )}
        </div>
        {/* 仅在启用薪资或经验筛选时说明：缺少相应字段的岗位不会被排除。 */}
        {!phone && (minComp > 0 || yearsIdx >= 0) && <p className="disc-src-note">{t("disc_soft_filter")}</p>}
      </section>

      {/* 结果数量、完整性和恢复共用一栏；来源细节按需查看，不挤占岗位列表。 */}
      {(hits.length > 0 || effectivePhase === "done" || !!shownErr) && (
        <div className="disc-bar">
          <div className="disc-bar-main">
            <strong>
              {langTier === "all"
                ? t("disc_found_langs", { a: shownZh.length, b: shownEn.length })
                : t("disc_found", { n: shown.length })}
            </strong>
            {!busy && (sourceAuditRows.length > 0 || !!shownErr) && (
              <Popover.Root>
                <Popover.Trigger asChild>
                  <button type="button" className={`disc-source-trigger${shownErr ? " is-bad" : incompleteSearch ? " is-partial" : ""}`}>
                    {(shownErr || incompleteSearch) && <TriangleAlert size={13} aria-hidden="true" />}
                    <span role={shownErr ? "alert" : "status"}>
                      {t(shownErr ? "disc_search_interrupted" : incompleteSearch ? "disc_sources_partial" : "disc_sources_complete")}
                    </span>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content className="disc-source-panel" align="start" sideOffset={8} collisionPadding={16} aria-label={t("disc_source_audit_title")}>
                    <header className="disc-source-panel-head">
                      <strong>{t("disc_source_audit_title")}</strong>
                      <Popover.Close className="aip-hbtn" aria-label={t("close")}><X size={16} /></Popover.Close>
                    </header>
                    {verifiedSaved?.at && (
                      <p className="disc-source-updated">{t("disc_saved_at", { t: new Date(verifiedSaved.at).toLocaleString(lang === "zh" ? "zh-CN" : "en-US") })}</p>
                    )}
                    {sourceAuditRows.length > 0 && <p className="disc-source-audit-summary">
                      {t("disc_source_audit_summary", {
                        complete: sourceAuditRows.length - incompleteSourceCount,
                        total: sourceAuditRows.length,
                        pending: continuableSourceCount,
                        ended: endedIncompleteSourceCount,
                      })}
                    </p>}
                    {(shownErr || safetyPaused || incompleteSearch) && <p className="disc-source-explanation">
                      {shownErr ? shownErr
                        : safetyPaused && searchExecution ? t("disc_search_safety_paused", { n: searchExecution.queue.length - searchExecution.nextIndex })
                        : insufficientSourceCount > 0 ? t("disc_source_insufficient", { n: insufficientSourceCount })
                        : t("disc_partial_results", { n: incompleteSourceCount })}
                    </p>}
                    <div className="disc-source-audit-list" role="list">
                      {sourceAuditRows.map((source) => (
                        <div className="disc-source-audit-row" role="listitem" data-source-id={source.id} key={source.id}>
                          <span className="disc-source-audit-name" title={source.label}>{source.label}</span>
                          <span className="disc-source-audit-page">{t("disc_source_page", { n: source.page })}</span>
                          <span className="disc-source-audit-status">
                            <span>{t(SOURCE_STATUS_KEYS[source.status])}</span>
                            {source.pending && <small>{t("disc_source_status_pending")}</small>}
                          </span>
                        </div>
                      ))}
                    </div>
                    {!shownErr && (safetyPaused || nextSearchPage) && failedRetryExecution && (
                      <Popover.Close asChild>
                        <Button size="sm" variant="ghost" onClick={() => canSearch
                          ? void run(undefined, undefined, !showingDraft, failedRetryExecution)
                          : goToLogin("retry", failedRetryExecution)}>
                          {t(canSearch ? "disc_retry_failed" : "disc_login_to_retry")}
                        </Button>
                      </Popover.Close>
                    )}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            )}
            {!busy && (shownErr || safetyPaused || !!nextSearchPage || !!failedRetryExecution) && (
              <button type="button" className="disc-recovery" onClick={() => {
                if (shownErr) { void run(); return; }
                const retry = !safetyPaused && !nextSearchPage;
                const execution = retry ? failedRetryExecution : searchExecution;
                if (!execution) return;
                if (!canSearch) { goToLogin(retry ? "retry" : "continue", execution); return; }
                void run(undefined, undefined, !showingDraft, execution);
              }}>
                {shownErr ? t("disc_retry") : t(safetyPaused || nextSearchPage
                  ? canSearch ? "disc_continue_search" : "disc_login_to_continue"
                  : canSearch ? "disc_retry_failed" : "disc_login_to_retry")}
              </button>
            )}
            {effectivePhase === "done" && langTier === "zh" && shownZh.length < 8 && !shownErr && !incompleteSearch && (
              <button type="button" className="disc-clear" title={shownZh.length ? t("disc_thin_zh", { n: shownZh.length }) : t("disc_none_zh")}
                onClick={() => { pickLang("en"); void run(undefined, "en"); }}>
                {t("disc_see_en")}
              </button>
            )}
          </div>
            {!busy && resume.trim() && hits.some(hit => hit.score < 0) && <button type="button" className="disc-assess" onClick={assess}>{t("disc_assess")}</button>}
            {matchNote && <span className="disc-match-note" role="status">{matchNote}</span>}
            {shownRejected.length > 0 && (
              <button type="button" className="disc-clear disc-exclusions" aria-expanded={showRejected}
                title={t("disc_hidden_hard", { n: shownRejected.length })}
                onClick={() => setShowRejected((value) => !value)}>
                {t(showRejected ? "disc_hide_hard" : "disc_exclusions", { n: shownRejected.length })}
              </button>
            )}
            {(!phone || narrowed > 0) && <div className="disc-bar-tools">
              {narrowed > 0 && (
                <button className="disc-clear" onClick={clearResultFilters}>
                  {t("disc_narrowed", { n: narrowed })}
                </button>
              )}
              {!phone && scoreFilter}
            </div>}
        </div>
      )}

      {effectivePhase === "done" && !hits.length && !shownErr && !incompleteSearch && (
        <EmptyState icon={<Search size={20} />} title={t("disc_none")} />
      )}
      {effectivePhase === "idle" && !hits.length && !shownErr && (
        <EmptyState
          art="/art/empty-discover.png"
          artWebp="/art/empty-discover.webp"
          title={t("disc_idle_h")}
          sub={t(canSearch ? "disc_idle_sub_ready" : "disc_idle_sub")}
        />
      )}

      {/* 匹配分析分批完成；等待首批结果时显示与最终列表一致的占位结构。 */}
      {(effectivePhase === "hydrate" || effectivePhase === "score") && !hits.length && (
        <div className="ls-opps opportunity-card-grid disc-results" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="ls-opp disc-result is-skeleton">
                <span className="sk sk-logo" />
                <div className="ls-opp-copy">
                  <span className="sk sk-line sk-w60" />
                  <span className="sk sk-line sk-w40" />
                </div>
                <span className="sk sk-line sk-w40" />
              </div>
            ))}
        </div>
      )}

      {!!hits.length && (
        <>
          {/* 同时查看中英文岗位时分组展示，避免数量较少的中文岗位被英文结果淹没。 */}
          {groups.map((g) => (
            <section key={g.lang} className="disc-group">
              {groups.length > 1 && (
                <h2 className="disc-group-h">
                  {t(g.lang === "zh" ? "disc_group_zh" : "disc_group_en", { n: g.rows.length })}
                </h2>
              )}
                <div className="ls-opps opportunity-card-grid disc-results rise-list" role="list">
                  {g.rows.slice(0, visibleLimit).map(row)}
                </div>
            </section>
          ))}
          {groups.some((group) => group.rows.length > visibleLimit) && (
            <div className="disc-more">
              {groups.some((group) => group.rows.length > visibleLimit) && (
                <Button size="sm" variant="secondary" onClick={loadMoreJobs}>
                  {t("disc_more_results")}
                </Button>
              )}
            </div>
          )}
          {showRejected && shownRejected.length > 0 && (
            <section className="disc-group disc-rejected-group">
              <h2 className="disc-group-h">{t("disc_rejected_group", { n: shownRejected.length })}</h2>
                <div className="ls-opps opportunity-card-grid disc-results" role="list">
                  {shownRejected.slice(0, visibleLimit).map(row)}
                </div>
              {shownRejected.length > visibleLimit && (
                <div className="disc-more">
                  <Button size="sm" variant="secondary" onClick={() => setVisibleLimit((n) => n + 20)}>
                    {t("disc_more")}
                  </Button>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {applying && (
        <AutoApplyDialog o={applying} open={!!applying} onOpenChange={(b) => !b && setApplying(null)} />
      )}
      <Dialog.Root open={!!pendingReview} onOpenChange={(open) => !open && setPendingReview(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="dlg-overlay" />
          <Dialog.Content className="dlg disc-review-dialog" aria-describedby="disc-review-description">
            <div className="dlg-head">
              <Dialog.Title className="dlg-title">{t("disc_review_title")}</Dialog.Title>
              <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
                <X size={16} />
              </Dialog.Close>
            </div>
            {pendingReview && (
              <>
                <div className="dlg-body disc-review-body">
                  <Dialog.Description id="disc-review-description" className="disc-review-description">
                    {t("disc_review_description")}
                  </Dialog.Description>
                  <div className="ls-opps">
                    <div className="ls-opp disc-review-opportunity">
                      {(() => {
                        const mark = companyMark(pendingReview.hit.company);
                        return (
                          <OpportunityIdentity
                            company={pendingReview.hit.company}
                            role={pendingReview.hit.role}
                            companyShort={mark.companyShort}
                            markHue={mark.markHue}
                            url={pendingReview.hit.url}
                            trailing={<FitScore value={Math.max(0, pendingReview.hit.score)} bar={false} unknown={pendingReview.hit.score < 0} />}
                          />
                        );
                      })()}
                    </div>
                  </div>
                  {Object.keys(pendingReview.hit.conflicts ?? {}).length > 0 && (
                    <section className="disc-review-section">
                      <h3>{t("disc_review_conflicts")}</h3>
                      <div className="disc-review-facts">
                        {Object.entries(pendingReview.hit.conflicts ?? {}).map(([field, values]) => values?.length ? (
                          <fieldset className="disc-review-field" key={field}>
                            <legend>{t(CONFLICT_LABEL_KEYS[field] ?? "disc_conflict_other")}</legend>
                            <span className="disc-review-proposed">{t("disc_review_proposed_value")}: {String(pendingReview.hit[field as JobFactField] ?? "—")}</span>
                            <div className="disc-review-options">
                              {values.map((value) => {
                                const sources = reviewSources(pendingReview.hit, field as JobFactField, value);
                                return (
                                  <label key={value}>
                                    <input
                                      type="radio"
                                      name={`review-${field}`}
                                      value={value}
                                      checked={pendingReview.fieldChoices[field as JobFactField] === value}
                                      onChange={() => setPendingReview((current) => current ? {
                                        ...current,
                                        fieldChoices: { ...current.fieldChoices, [field]: value },
                                        confirmedFields: { ...current.confirmedFields, [field]: true },
                                      } : current)}
                                    />
                                    <span><strong>{value}</strong><small>{sources.length ? sources.join("，") : t("disc_review_source_unknown")}</small></span>
                                  </label>
                                );
                              })}
                            </div>
                          </fieldset>
                        ) : null)}
                      </div>
                    </section>
                  )}
                  {!!pendingReview.hit.duplicateCandidateIds?.length && (
                    <section className="disc-review-section">
                      <h3>{t("disc_review_duplicates")}</h3>
                      <ul className="disc-review-duplicates">
                        {pendingReview.hit.duplicateCandidateIds.map((id) => {
                          const candidate = hits.find((hit) => hit.id === id);
                          return (
                            <li key={id}>
                              {candidate ? (
                                <span className="disc-review-duplicate-copy">
                                  <strong>{candidate.company}</strong>
                                  <small>{candidate.role}{candidate.location ? `，${candidate.location}` : ""}</small>
                                </span>
                              ) : <span>{t("disc_review_duplicate_unknown")}</span>}
                              {candidate?.url && <a href={candidate.url} target="_blank" rel="noreferrer noopener">{t("disc_open")}</a>}
                              <div className="disc-review-duplicate-options" role="radiogroup" aria-label={`${candidate?.company ?? ""} ${candidate?.role ?? ""}`}>
                                {(["same", "not-duplicate", "save-separately"] as const).map((choice) => (
                                  <label key={choice}>
                                    <input
                                      type="radio"
                                      name={`duplicate-${id}`}
                                      value={choice}
                                      checked={pendingReview.duplicateChoices[id] === choice}
                                      onChange={() => setPendingReview((current) => current
                                        ? chooseDuplicateForReview(current, id, choice, hits)
                                        : current)}
                                    />
                                    <span>{t(DUPLICATE_LABEL_KEYS[choice])}</span>
                                  </label>
                                ))}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                  <a className="disc-review-source" href={pendingReview.hit.url} target="_blank" rel="noreferrer noopener">
                    <ExternalLink size={14} /> {t("disc_review_open_source")}
                  </a>
                </div>
                <div className="dlg-foot disc-review-foot">
                  {pendingReviewRemainingCount(pendingReview) > 0 && (
                    <span className="disc-review-remaining" role="status">
                      {t("disc_review_remaining", { n: pendingReviewRemainingCount(pendingReview) })}
                    </span>
                  )}
                  <Dialog.Close asChild>
                    <Button variant="ghost">{t("cancel")}</Button>
                  </Dialog.Close>
                  <Button
                    variant="primary"
                    onClick={confirmReviewedSave}
                    disabled={pendingReviewRemainingCount(pendingReview) > 0}
                  >
                    {t(pendingReview.intent === "apply" ? "disc_review_confirm_apply" : "disc_review_confirm_save")}
                  </Button>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
