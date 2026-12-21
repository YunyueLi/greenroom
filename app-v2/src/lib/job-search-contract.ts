/** 客户端只信任与当前真实性准入版本一致的岗位搜索响应与恢复批次。 */
export const JOB_SEARCH_RESULT_CONTRACT_VERSION = "verified-job-v3" as const;

/**
 * The exact resume deliverable used by one search run. `null` means the user
 * explicitly ran the search without a resume artifact; `undefined` is reserved
 * for legacy, unbound records and must never compare as compatible.
 */
export type JobSearchResumeArtifactId = string | null;

export function jobSearchResumeMatches(
  saved: unknown,
  current: JobSearchResumeArtifactId,
): saved is JobSearchResumeArtifactId {
  return (saved === null || typeof saved === "string") && saved === current;
}

/** 企业官方来源目录的独立传输契约；它不改变工作区搜索结果的持久化版本。 */
export const OFFICIAL_JOB_DIRECTORY_MODE = "official-directory-v1" as const;
export const OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION = "official-job-v7" as const;
/** 与 Worker 的受控目录页大小一致；客户端据此构造有界批次，不能复制魔法数字。 */
export const OFFICIAL_JOB_DIRECTORY_PAGE_SIZE = 8;

export interface OfficialJobQueryGroup {
  id: string;
  variants: string[];
}

export type OfficialJobFactKey = "company" | "role" | "location" | "remote" | "employmentType" | "postedAt" | "deadlineAt" | "comp" | "url" | "applyUrl";

export type OfficialPlatformId =
  | "greenhouse"
  | "lever"
  | "ashby"
  | "smartrecruiters"
  | "workable"
  | "recruitee"
  | "workday";

export interface OfficialJobFact {
  id: string;
  stableIdentity: string;
  platformId: OfficialPlatformId;
  companyId: string;
  channelId: string;
  company: string;
  role: string;
  location: string;
  remote?: string;
  employmentType?: string;
  postedAt?: string;
  deadlineAt?: string;
  comp?: string;
  url: string;
  applyUrl: string;
  jd: string;
  snippet: string;
  /** 该岗位命中的计划查询；一次读取可同时服务多个目标，但不会混淆命中依据。 */
  matchedQueryIds: string[];
  fetchedAt: string;
  source: {
    platformId: OfficialPlatformId;
    platformLabel: string;
    companyId: string;
    channelId: string;
    accessMode: "public-api" | "public-feed" | "public-page-protocol";
    verifiedAt: string;
  };
  verification: {
    platformBound: true;
    tenantBound: boolean;
    companyBound: true;
    detailPage: true;
    deadline: "open" | "not-provided";
  };
  sourceRefs?: Array<{
    id: string;
    url: string;
    applyUrl?: string;
    source: OfficialJobFact["source"];
    values?: Partial<Record<OfficialJobFactKey, string>>;
  }>;
  conflicts?: Partial<Record<OfficialJobFactKey, string[]>>;
}

export interface OfficialSourceResult {
  id: string;
  platformId: OfficialPlatformId | "catalog";
  companyId: string;
  channelId: string;
  label: string;
  status: string;
  rawCount: number;
  matchedCount: number;
  returnedCount: number;
  requestCount: number;
  fetchedAt: string;
  lastSuccessAt?: string;
  coverage: "complete" | "continuable" | "unknown";
  hasMore: boolean;
  /** 本次读取该细来源时使用的精确来源游标；失败重试不复用目录级游标。 */
  cursor?: string;
  nextCursor?: string;
  detail?: string;
}

export interface OfficialDirectoryCoverage {
  state: "complete" | "continuable" | "unknown";
  totalChannels: number;
  startedChannels: number;
  pendingChannels: number;
  remainingChannels: number;
}

export interface OfficialJobDirectoryResponse {
  jobs: OfficialJobFact[];
  sources: OfficialSourceResult[];
  page: number;
  hasMore: boolean;
  nextCursor?: string;
  coverage: OfficialDirectoryCoverage;
  requestCount: number;
  resultStatus: "success" | "partial" | "zero-results" | "source-insufficient" | "exhausted";
  contractVersion: typeof OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION;
  searchedAt: string;
  cache?: { hit?: boolean; storedAt?: string; ageSeconds?: number };
}
