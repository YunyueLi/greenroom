/* ============================================================================
   岗位来源
   ----------------------------------------------------------------------------
   企业官网实时搜索与不开放跨域的国内官网经自有 Worker 读取公开岗位数据。
   请求只含岗位查询，不含简历或用户材料。列表结果只接受企业官方招聘页，或目录中
   已核验且能绑定到具体公司租户的官方招聘系统岗位页；聚合站与社区帖子不能建机会。

   简历与匹配判断仍留在客户端，岗位查询服务不接收用户材料。Moka 是一个窄例外：
   只在用户明确给出单条公开职位链接
   时，经自有 Worker 按固定 app.mokahr.com 协议取正文；不接收任意网址，也不批量搜索。

   不绕过登录、验证码或反爬，也不把招聘平台的受限页面伪装成稳定数据源。公开网页
   搜索用于发现岗位，候选结果始终保留官方页面链接；用户选中的岗位才进入工作台。

   命中的岗位只是候选，排序和判断在 job-match.ts 里做。
   ============================================================================ */

import { ApiError, getBackend, hostedJson } from "./api";
import { canonicalCompanyName } from "./company-identity";
import {
  OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION,
  OFFICIAL_JOB_DIRECTORY_MODE,
  type OfficialJobDirectoryResponse,
  type OfficialJobQueryGroup,
} from "./job-search-contract";
import type { JobLocationValue } from "../data/job-locations";
import sourceCatalog from "../../../config/job-source-catalog.json";

type PinyinFn = typeof import("pinyin-pro")["pinyin"];
let loadedPinyin: PinyinFn | null = null;
let pinyinLoadTask: Promise<PinyinFn | null> | null = null;

export function preloadPinyin(): Promise<PinyinFn | null> {
  if (loadedPinyin) return Promise.resolve(loadedPinyin);
  pinyinLoadTask ??= import("pinyin-pro")
    .then((mod) => {
      loadedPinyin = mod.pinyin;
      return loadedPinyin;
    })
    .catch(() => null);
  return pinyinLoadTask;
}

const CN_PLACE_ROMAN: ReadonlyArray<[string, string]> = [
  ["乌鲁木齐", "wulumuqi"], ["呼和浩特", "huhehaote"], ["石家庄", "shijiazhuang"],
  ["哈尔滨", "haerbin"], ["黑龙江", "heilongjiang"], ["内蒙古", "neimenggu"],
  ["北京", "beijing"], ["上海", "shanghai"], ["深圳", "shenzhen"], ["广州", "guangzhou"],
  ["杭州", "hangzhou"], ["成都", "chengdu"], ["南京", "nanjing"], ["武汉", "wuhan"],
  ["西安", "xian"], ["苏州", "suzhou"], ["重庆", "chongqing"], ["天津", "tianjin"],
  ["厦门", "xiamen"], ["长沙", "changsha"], ["郑州", "zhengzhou"], ["合肥", "hefei"],
  ["青岛", "qingdao"], ["大连", "dalian"], ["宁波", "ningbo"], ["无锡", "wuxi"],
  ["珠海", "zhuhai"], ["东莞", "dongguan"], ["佛山", "foshan"], ["济南", "jinan"],
  ["福州", "fuzhou"], ["沈阳", "shenyang"], ["长春", "changchun"], ["昆明", "kunming"],
  ["贵阳", "guiyang"], ["南宁", "nanning"], ["海口", "haikou"], ["太原", "taiyuan"],
  ["南昌", "nanchang"], ["兰州", "lanzhou"], ["银川", "yinchuan"], ["西宁", "xining"],
  ["拉萨", "lasa"], ["香港", "hongkong"], ["澳门", "macau"], ["台湾", "taiwan"],
  ["台北", "taibei"], ["新竹", "xinzhu"], ["高雄", "gaoxiong"], ["三亚", "sanya"],
  ["常州", "changzhou"], ["南通", "nantong"], ["嘉兴", "jiaxing"], ["温州", "wenzhou"],
  ["绍兴", "shaoxing"], ["金华", "jinhua"], ["台州", "taizhou"], ["徐州", "xuzhou"],
  ["扬州", "yangzhou"], ["镇江", "zhenjiang"], ["盐城", "yancheng"], ["泰州", "taizhou"],
  ["惠州", "huizhou"], ["中山", "zhongshan"], ["江门", "jiangmen"], ["泉州", "quanzhou"],
  ["烟台", "yantai"], ["潍坊", "weifang"], ["洛阳", "luoyang"], ["芜湖", "wuhu"],
  ["廊坊", "langfang"], ["保定", "baoding"], ["唐山", "tangshan"], ["绵阳", "mianyang"],
  ["宜昌", "yichang"], ["襄阳", "xiangyang"], ["岳阳", "yueyang"], ["赣州", "ganzhou"],
  ["桂林", "guilin"], ["遵义", "zunyi"], ["广东", "guangdong"], ["浙江", "zhejiang"],
  ["江苏", "jiangsu"], ["四川", "sichuan"], ["湖北", "hubei"], ["湖南", "hunan"],
  ["福建", "fujian"], ["山东", "shandong"], ["河南", "henan"], ["河北", "hebei"],
  ["安徽", "anhui"], ["陕西", "shanxi"], ["辽宁", "liaoning"], ["吉林", "jilin"],
  ["江西", "jiangxi"], ["广西", "guangxi"], ["云南", "yunnan"], ["贵州", "guizhou"],
  ["山西", "shanxi"], ["甘肃", "gansu"], ["海南", "hainan"], ["新疆", "xinjiang"],
  ["宁夏", "ningxia"], ["青海", "qinghai"], ["西藏", "xizang"], ["远程", "remote"],
];

export type SourceId = "cn" | "ats";

/**
 * 一次来源请求的终态。零结果和失败是两件不同的事；partial 表示同一来源的多个
 * 查询变体里只有一部分完成。这个枚举同时给找岗位页面和对话助手使用，不能各自
 * 再猜一次“空数组到底是什么意思”。
 */
export type SourceStatus =
  | "success"
  | "zero-results"
  | "source-insufficient"
  | "exhausted"
  | "partial"
  | "stale"
  | "timeout"
  | "http-error"
  | "network-error"
  | "parse-error"
  | "schema-error"
  | "canceled";

export interface SourceReport {
  /** 细来源的稳定 id。国内企业为 cn:tencent；国际企业为 ats:company:channel。 */
  id: string;
  /** 页面来源开关使用的上层分组。 */
  groupId: SourceId;
  /** ATS 目录内具体招聘入口；用于独立分页、失败恢复与审计。 */
  channelId?: string;
  label: string;
  status: SourceStatus;
  /** 上游交回多少条；过滤后的条数单独记，不能混为一个数字。 */
  fetchedCount: number;
  keptCount: number;
  rawCount?: number;
  usableCount?: number;
  filteredCount?: number;
  completeJdCount?: number;
  partialJdCount?: number;
  requestCount?: number;
  fetchedAt: string;
  /** 本轮查看来源的时间；缓存命中时不冒充内容取得时间。 */
  observedAt?: string;
  /** 当前内容实际取得或缓存写入的时间。 */
  contentFetchedAt?: string;
  /** 来源最近一次确认成功的时间。 */
  lastSuccessAt?: string;
  /** 索引型来源的构建时间；实时来源不填。 */
  indexedAt?: string;
  cache?: { hit: boolean; mixed?: boolean; storedAt?: string; ageSeconds?: number };
  page?: number;
  /** 本次细来源页的输入游标；批量目录失败时据此只重放这一家公司。 */
  cursor?: string;
  /** 未取得可信公司回执的请求失败；必须重放原批次，不能猜测公司游标。 */
  retryScope?: "request";
  hasMore?: boolean;
  nextCursor?: string;
  adapter?: string;
  /** HTTP 状态或不含敏感数据的短原因，只用于诊断。 */
  detail?: string;
  /** 重试和多语种变体的历史事实；当前状态恢复成功也不抹掉此前失败。 */
  attempts?: Array<{
    /** 同一个 work item 内稳定递增；旧存档可没有。 */
    attemptNumber?: number;
    /** 跨保存/恢复稳定的请求尝试 id；旧存档可没有。 */
    attemptId?: string;
    status: SourceStatus;
    observedAt: string;
    page?: number;
    nextCursor?: string;
    lastSuccessAt?: string;
    requestCount?: number;
    detail?: string;
  }>;
}

/** 一条岗位是用哪种语言写的。判法见 detectJobLang——判的是岗位，不是来源。 */
export type JobLang = "zh" | "en";
export type JobFactField = "company" | "role" | "location" | "remote" | "employmentType" | "comp" | "postedAt" | "deadlineAt" | "url" | "applyUrl";

export interface JobSourceFactRef {
  source: SourceId | "board";
  sourceLabel: string;
  id: string;
  url: string;
  applyUrl?: string;
  /** 该来源实际给出的字段值；核对时据此把“值”与“来源”配对。 */
  values?: Partial<Record<JobFactField, string>>;
}

export interface JobHit {
  /** 跨来源稳定：来源 + 原始 id */
  id: string;
  source: SourceId | "board";
  sourceLabel: string;
  company: string;
  role: string;
  location: string;
  remote?: string;
  comp?: string;
  url: string;
  /** 官方系统单独给出申请入口时保留；没有时与 url 相同。 */
  applyUrl?: string;
  /** 官方岗位事实；只在来源明确给出时填写。 */
  employmentType?: string;
  deadlineAt?: string;
  stableIdentity?: string;
  /** 人工确认“同一岗位”后保留合并前的全部稳定身份。 */
  stableIdentities?: string[];
  platformId?: string;
  companyId?: string;
  channelId?: string;
  /** 一次官方入口读取可能命中多个搜索目标；保留服务端逐目标匹配事实。 */
  matchedQueryIds?: string[];
  /** ISO */
  postedAt?: string;
  tags: string[];
  /** 列表上显示的一小段，纯文本 */
  snippet: string;
  /** 原文全文，有就带上——生成时省一次抓取 */
  jd?: string;
  /** 正文完整性独立于来源请求成功。列表成功不代表岗位要求已经完整取得。 */
  jdQuality?: "complete" | "partial" | "missing";
  /** 去重后仍保留每个来源的身份和最终链接，不做整条赢家通吃。 */
  sourceRefs?: JobSourceFactRef[];
  /** 多来源字段互相冲突时保留全部非空值，界面可解释而不是静默丢弃。 */
  conflicts?: Partial<Record<JobFactField, string[]>>;
  /** 合并岗位的全部非空事实值；主字段只是用户最终选定的展示值。 */
  factValues?: Partial<Record<JobFactField, string[]>>;
  /** 只有弱语义相似、没有稳定身份的跨源岗位不自动合并，只互相标成待人工确认。 */
  duplicateCandidateIds?: string[];
  /** 服务端对官方平台、租户、公司、详情页与截止日期的逐项准入事实。 */
  verification?: {
    platformBound: true;
    tenantBound: boolean;
    companyBound: true;
    detailPage: true;
    deadline: "open" | "not-provided";
  };
  /** 这条岗位是中文写的还是英文写的。搜回来时判一次存下（detectJobLang），
      分档、分组、排序都读它——判定要扫全文，放进比较函数里就是几十万次重算。 */
  lang?: JobLang;
}

/* ---- 工具 ------------------------------------------------------------------ */

/** 有的源把公司名从地址里切出来，百分号编码原样带回来（实测「1St%20Formations」）。
    解不开就照原样，不能因为一个名字丢掉整条岗位。 */
export function cleanName(s: string): string {
  const t = s.trim();
  if (!t.includes("%")) return t;
  try {
    return decodeURIComponent(t).trim();
  } catch {
    return t;
  }
}

/** 招聘信息几乎都是 HTML。用 DOM 解析而不是正则——正则遇到嵌套标签和实体就露怯。 */
export function stripHtml(html: string): string {
  if (!html) return "";
  if (typeof DOMParser === "undefined") return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const doc = new DOMParser().parseFromString(html, "text/html");
  // 列表项之间要有换行，不然「三年经验五年经验本科」糊成一句读不了
  doc.querySelectorAll("li, p, br, div, h1, h2, h3, h4").forEach((el) => el.after("\n"));
  return (doc.body.textContent ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function clip(s: string, n = 220): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
}

/** 来源请求成功只说明拿到了记录；正文是否足够做匹配要独立判。 */
export function assessJdQuality(value?: string): NonNullable<JobHit["jdQuality"]> {
  const text = stripHtml(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "missing";
  const hasResponsibilities = /岗位职责|工作职责|职位描述|工作内容|你将|responsibilit|what you(?:'|’)ll do|the role/i.test(text);
  const hasRequirements = /任职要求|岗位要求|职位要求|资格要求|我们希望|requirement|qualification|what you bring|what we(?:'|’)re looking for/i.test(text);
  return text.length >= 180 && hasResponsibilities && hasRequirements ? "complete" : "partial";
}

interface JsonSuccess<T> {
  ok: true;
  data: T;
  fetchedAt: string;
}

interface JsonFailure {
  ok: false;
  status: Exclude<SourceStatus, "success" | "zero-results" | "exhausted" | "partial" | "stale">;
  fetchedAt: string;
  detail?: string;
}

type JsonResult<T> = JsonSuccess<T> | JsonFailure;

export class JobSourceError extends Error {
  readonly status: JsonFailure["status"];
  readonly fetchedAt: string;
  readonly detail?: string;

  constructor(failure: JsonFailure) {
    super(failure.detail || failure.status);
    this.name = "JobSourceError";
    this.status = failure.status;
    this.fetchedAt = failure.fetchedAt;
    this.detail = failure.detail;
  }
}

/**
 * 所有岗位 JSON 请求共用这一条传输契约。调用方可以选择“失败即来源失败”或
 * “补读失败就保留已有岗位”，但不能再把 HTTP、超时和解析错误压成同一个 null。
 */
async function fetchJson<T>(url: string, signal?: AbortSignal, ms = 12_000): Promise<JsonResult<T>> {
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, ms);
  const relay = () => ac.abort();
  signal?.addEventListener("abort", relay, { once: true });
  const fetchedAt = new Date().toISOString();
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { Accept: "application/json" } });
    if (!r.ok) return { ok: false, status: "http-error", fetchedAt, detail: `HTTP ${r.status}` };
    try {
      return { ok: true, data: (await r.json()) as T, fetchedAt };
    } catch {
      return { ok: false, status: "parse-error", fetchedAt };
    }
  } catch (error) {
    if (signal?.aborted) return { ok: false, status: "canceled", fetchedAt };
    if (timedOut) return { ok: false, status: "timeout", fetchedAt };
    return {
      ok: false,
      status: "network-error",
      fetchedAt,
      detail: error instanceof Error ? error.message.slice(0, 120) : undefined,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", relay);
  }
}

async function requireJson<T>(url: string, signal?: AbortSignal, ms = 12_000): Promise<JsonSuccess<T>> {
  const result = await fetchJson<T>(url, signal, ms);
  if (!result.ok) throw new JobSourceError(result);
  return result;
}

async function optionalJson<T>(url: string, signal?: AbortSignal, ms = 12_000): Promise<JsonSuccess<T> | null> {
  const result = await fetchJson<T>(url, signal, ms);
  return result.ok ? result : null;
}

function requiredArray<T>(data: unknown, field: string | null, fetchedAt: string): T[] {
  const value = field === null ? data : data && typeof data === "object" ? (data as Record<string, unknown>)[field] : undefined;
  if (!Array.isArray(value)) {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: field ? `missing ${field}[]` : "expected array" });
  }
  return value as T[];
}

type RequiredJobField = {
  key: string;
  kind: "id" | "string" | "url" | "named-object" | "landing-page-object";
};

type OptionalJobField = {
  key: string;
  kind: "string" | "boolean" | "number" | "string-array" | "string-or-string-array" | "named-object-array" | "url";
};

const field = (key: string, kind: RequiredJobField["kind"]): RequiredJobField => ({ key, kind });
const optionalField = (key: string, kind: OptionalJobField["kind"]): OptionalJobField => ({ key, kind });

function validHttpUrl(value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !!url.hostname;
  } catch {
    return false;
  }
}

function validRequiredField(row: Record<string, unknown>, rule: RequiredJobField): boolean {
  const value = row[rule.key];
  if (rule.kind === "id") {
    return (typeof value === "string" && !!value.trim())
      || (typeof value === "number" && Number.isFinite(value));
  }
  if (rule.kind === "string") return typeof value === "string" && !!value.trim();
  if (rule.kind === "url") return validHttpUrl(value);
  if (rule.kind === "named-object") {
    return !!value && typeof value === "object" && !Array.isArray(value)
      && typeof (value as { name?: unknown }).name === "string"
      && !!(value as { name: string }).name.trim();
  }
  return !!value && typeof value === "object" && !Array.isArray(value)
    && validHttpUrl((value as { landing_page?: unknown }).landing_page);
}

function validOptionalField(row: Record<string, unknown>, rule: OptionalJobField): boolean {
  const value = row[rule.key];
  if (value === undefined || value === null) return true;
  if (rule.kind === "string") return typeof value === "string";
  if (rule.kind === "boolean") return typeof value === "boolean";
  if (rule.kind === "number") return typeof value === "number" && Number.isFinite(value);
  if (rule.kind === "url") return validHttpUrl(value);
  if (rule.kind === "string-array") return Array.isArray(value) && value.every((item) => typeof item === "string");
  if (rule.kind === "string-or-string-array") {
    return typeof value === "string" || (Array.isArray(value) && value.every((item) => typeof item === "string"));
  }
  return Array.isArray(value) && value.every((item) => !!item && typeof item === "object" && !Array.isArray(item)
    && typeof (item as { name?: unknown }).name === "string");
}

function optionalKindLabel(kind: OptionalJobField["kind"]): string {
  if (kind === "number") return "a finite number";
  if (kind === "string-array") return "a string array";
  if (kind === "string-or-string-array") return "a string or string array";
  if (kind === "named-object-array") return "an array of { name: string }";
  if (kind === "url") return "an HTTP URL";
  return `a ${kind}`;
}

function validateOptionalJobFields(
  rows: Record<string, unknown>[],
  path: string,
  fetchedAt: string,
  optional: OptionalJobField[],
): void {
  rows.forEach((row, index) => {
    const invalid = optional.find((rule) => !validOptionalField(row, rule));
    if (invalid) {
      throw new JobSourceError({
        ok: false,
        status: "schema-error",
        fetchedAt,
        detail: `${path}[${index}].${invalid.key} must be ${optionalKindLabel(invalid.kind)}`,
      });
    }
  });
}

function validateOptionalObjectField(
  value: Record<string, unknown>,
  path: string,
  fetchedAt: string,
  optional: OptionalJobField[],
): void {
  const invalid = optional.find((rule) => !validOptionalField(value, rule));
  if (invalid) {
    throw new JobSourceError({
      ok: false,
      status: "schema-error",
      fetchedAt,
      detail: `${path}.${invalid.key} must be ${optionalKindLabel(invalid.kind)}`,
    });
  }
}

function requiredJobItems<T extends Record<string, unknown>>(
  data: unknown,
  field: string | null,
  fetchedAt: string,
  required: RequiredJobField[],
): T[] {
  const rows = requiredArray<T>(data, field, fetchedAt);
  const invalid = rows.findIndex((row) => !row || typeof row !== "object" || Array.isArray(row)
    || required.some((rule) => !validRequiredField(row, rule)));
  if (invalid >= 0) {
    throw new JobSourceError({
      ok: false,
      status: "schema-error",
      fetchedAt,
      detail: `${field ?? "response"}[${invalid}] invalid required fields: ${required.map((rule) => `${rule.key}:${rule.kind}`).join(", ")}`,
    });
  }
  return rows;
}

/* 来源分组只保留企业官方入口。岗位语言由 detectJobLang 按岗位本身判断。 */
export const SOURCES = sourceCatalog.groups as { id: SourceId; label: string; note: string; region: "cn" | "intl"; adapter: string; pagination: string; refresh: string }[];

/**
 * 可执行的 ATS 细来源。浏览器只保存目录中的稳定 channel id，不保存租户、host 或路径；
 * Worker 会再次用同一版本目录校验，不能借此请求任意第三方地址。
 */
export const OFFICIAL_ATS_CHANNEL_IDS = sourceCatalog.companies.flatMap((company) => company.channels
  .filter((channel) => channel.health === "healthy")
  .map((channel) => channel.id));

export interface SourceAuditIdentity {
  id: string;
  groupId: SourceId;
  label: string;
  channelId?: string;
  cnSourceId?: string;
}

/** 来源审计使用目录中的公司级稳定身份；UI 不再拿查询/分页回执行数冒充来源数。 */
export const SOURCE_AUDIT_IDENTITIES: SourceAuditIdentity[] = [
  ...sourceCatalog.cnSources.map((source) => ({
    id: `cn:${source.id}`,
    groupId: "cn" as const,
    label: source.label,
    cnSourceId: source.id,
  })),
  ...sourceCatalog.companies.flatMap((company) => company.channels
    .filter((channel) => channel.health === "healthy")
    .map((channel) => ({
      id: `ats:${company.id}:${channel.id}`,
      groupId: "ats" as const,
      label: `${company.name} · ${sourceCatalog.platforms.find((platform) => platform.id === channel.platformId)?.label ?? channel.platformId}`,
      channelId: channel.id,
    }))),
];

export function atsAuditIdentity(channelId: string): SourceAuditIdentity | undefined {
  return SOURCE_AUDIT_IDENTITIES.find((source) => source.groupId === "ats" && source.channelId === channelId);
}

/** 把 Worker 回执中的平台级 id 收口到前端目录的公司 / channel 级稳定身份。 */
export function sourceAuditIdentityForReport(report: Pick<SourceReport, "id" | "groupId" | "channelId">): SourceAuditIdentity | undefined {
  if (report.groupId === "ats" && report.channelId) return atsAuditIdentity(report.channelId);
  return SOURCE_AUDIT_IDENTITIES.find((source) => source.id === report.id);
}

export interface SourceAuditRow extends SourceAuditIdentity {
  status: SourceStatus;
  page: number;
  state: "complete" | "continuable" | "ended-incomplete";
  pending: boolean;
  fetchedCount: number;
  keptCount: number;
  report?: SourceReport;
}

/**
 * 把回执折叠到目录中的唯一公司来源，并补出尚未执行的入口。pendingUnits 只描述
 * 当前执行队列，不复制搜索状态；来源终态仍以 SourceReport 为唯一事实。
 */
export function buildSourceAuditRows(
  reports: SourceReport[],
  enabled: SourceId[],
  pendingUnits: Array<{ sourceId: SourceId; channelId?: string; channelIds?: string[]; cnSourceId?: string; page?: number; cursor?: string; sourceCursor?: string }> = [],
): SourceAuditRow[] {
  const byId = new Map(reports.map((report) => [sourceAuditIdentityForReport(report)?.id ?? report.id, report]));
  return SOURCE_AUDIT_IDENTITIES
    .filter((source) => enabled.includes(source.groupId))
    .map((source) => {
      const report = byId.get(source.id);
      const queued = pendingUnits.filter((unit) => unit.sourceId === source.groupId && (
        source.groupId === "ats"
          ? (unit.channelId === source.channelId || unit.channelIds?.includes(source.channelId ?? ""))
          : !unit.cnSourceId || unit.cnSourceId === source.cnSourceId
      ));
      const page = Math.max(report?.page ?? 1, ...queued.map((unit) => unit.page ?? 1));
      const status = report?.status ?? "stale";
      /* 只有执行器实际给出的 work item 才能叫“可继续”。来源失败、证据不足或取消
         本身不等于还有队列；否则明细会承诺一个根本不存在的按钮。 */
      const pending = queued.some((unit) => source.groupId !== "ats"
        || !!unit.sourceCursor
        || unit.channelId === source.channelId
        || !report
        || !!report.hasMore);
      return {
        ...source,
        status,
        page,
        state: pending ? "continuable" : sourceIncomplete(status) ? "ended-incomplete" : "complete",
        pending,
        fetchedCount: report?.fetchedCount ?? 0,
        keptCount: report?.keptCount ?? 0,
        report,
      };
    });
}

interface SourceRun {
  hits: JobHit[];
  /** 企业目录适配器把内部细来源原样交回。 */
  reports?: SourceReport[];
  /** 这一适配器为本轮实际发出的上游请求数。 */
  requestCount?: number;
  /** 目录批次游标独立于任一细来源游标。 */
  continuation?: SearchOutcome["continuation"];
}

function sourcePageReport(
  id: SourceId,
  status: SourceStatus,
  rawCount: number,
  page: number,
  hasMore: boolean,
  detail?: string,
  fetchedAt = new Date().toISOString(),
  filteredCount = rawCount,
): SourceReport {
  const definition = SOURCES.find((source) => source.id === id);
  return {
    id,
    groupId: id,
    label: definition?.label ?? id,
    status,
    rawCount,
    usableCount: rawCount,
    filteredCount,
    fetchedCount: filteredCount,
    keptCount: 0,
    fetchedAt,
    observedAt: fetchedAt,
    contentFetchedAt: fetchedAt,
    lastSuccessAt: status === "success" || status === "zero-results" || status === "partial" ? fetchedAt : undefined,
    page,
    hasMore,
    nextCursor: hasMore ? String(page + 1) : undefined,
    adapter: definition?.adapter,
    detail,
  };
}

/* ---- 国内大厂 ----------------------------------------------------------------
   这几家一个都不允许跨域，浏览器直连全是 Failed to fetch，所以走我们自己的
   worker 转一道（worker/src/index.js 的 /api/cn-jobs）。它只读、只转发公开的
   招聘列表，不带简历或其他求职材料；为防止匿名请求放大，仍要求登录。
   ---------------------------------------------------------------------------- */

interface CnJob {
  id: string; company: string; role: string; location: string;
  remote?: string; desc?: string; url: string; postedAt?: string;
  jdQuality?: JobHit["jdQuality"];
}

interface CnSourceReceipt {
  id: string;
  label: string;
  count?: number;
  status?: SourceStatus;
  failed?: boolean;
  fetchedAt?: string;
  observedAt?: string;
  contentFetchedAt?: string;
  lastSuccessAt?: string;
  detail?: string;
  rawCount?: number;
  usableCount?: number;
  filteredCount?: number;
  completeJdCount?: number;
  partialJdCount?: number;
  requestCount?: number;
  hasMore?: boolean;
  nextCursor?: string;
  page?: number;
  cache?: { hit: boolean; storedAt?: string; ageSeconds?: number };
}

const CN_RECEIPT_STATUSES = new Set<SourceStatus>([
  "success", "zero-results", "source-insufficient", "exhausted", "partial", "stale", "timeout", "http-error", "network-error", "parse-error", "schema-error", "canceled",
]);

function validOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function validateCnReceipt(value: unknown, index: number, fetchedAt: string): asserts value is CnSourceReceipt {
  if (!value || typeof value !== "object") {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}] must be an object` });
  }
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || !row.id.trim()) {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].id must be a non-empty string` });
  }
  if (typeof row.label !== "string" || !row.label.trim()) {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].label must be a non-empty string` });
  }
  if (typeof row.status !== "string" || !CN_RECEIPT_STATUSES.has(row.status as SourceStatus)) {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].status is invalid` });
  }
  for (const key of ["count", "rawCount", "usableCount", "filteredCount", "completeJdCount", "partialJdCount", "requestCount", "page"] as const) {
    if (row[key] !== undefined && (!Number.isFinite(row[key]) || Number(row[key]) < 0)) {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].${key} must be a non-negative number` });
    }
  }
  if (row.hasMore !== undefined && typeof row.hasMore !== "boolean") {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].hasMore must be boolean` });
  }
  if (row.failed !== undefined && typeof row.failed !== "boolean") {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].failed must be boolean` });
  }
  for (const key of ["fetchedAt", "observedAt", "contentFetchedAt", "lastSuccessAt", "detail", "nextCursor"] as const) {
    if (!validOptionalString(row[key])) {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].${key} must be a string` });
    }
  }
  if (row.cache !== undefined) {
    if (!row.cache || typeof row.cache !== "object" || Array.isArray(row.cache)) {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].cache must be an object` });
    }
    const cache = row.cache as Record<string, unknown>;
    if (typeof cache.hit !== "boolean") {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].cache.hit must be boolean` });
    }
    if (!validOptionalString(cache.storedAt)) {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].cache.storedAt must be a string` });
    }
    if (cache.ageSeconds !== undefined && (!Number.isFinite(cache.ageSeconds) || Number(cache.ageSeconds) < 0)) {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn sources[${index}].cache.ageSeconds must be a non-negative number` });
    }
  }
}

async function fromCn(q: string, signal?: AbortSignal, city?: string, page = 1, cnSources?: string[]): Promise<SourceRun> {
  if (!q.trim()) return { hits: [], reports: [] };
  const { data: d, fetchedAt } = await hostedJson<{ jobs?: CnJob[]; sources?: CnSourceReceipt[] }>(
    `/api/cn-jobs?q=${encodeURIComponent(q)}&page=${page}${city ? `&city=${encodeURIComponent(city)}` : ""}` +
      `${cnSources?.length ? `&src=${encodeURIComponent(cnSources.join(","))}` : ""}`,
    { signal },
  );
  if (!Array.isArray(d.sources) || !d.sources.length || !Array.isArray(d.jobs)) {
    throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: "missing jobs[] or source receipts" });
  }
  d.sources.forEach((source, index) => validateCnReceipt(source, index, fetchedAt));
  const rows = requiredJobItems<CnJob & Record<string, unknown>>(d, "jobs", fetchedAt, [field("id", "id"), field("company", "string"), field("role", "string"), field("url", "url")]);
  rows.forEach((job, index) => {
    for (const key of ["location", "remote", "desc", "postedAt"] as const) {
      if (!validOptionalString(job[key])) {
        throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn jobs[${index}].${key} must be a string` });
      }
    }
    if (job.jdQuality !== undefined && !["complete", "partial", "missing"].includes(job.jdQuality)) {
      throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `cn jobs[${index}].jdQuality is invalid` });
    }
  });
  const hits = rows.map((j) => ({
    id: j.id,
    source: "cn" as const,
    sourceLabel: j.company,
    company: j.company,
    role: j.role,
    location: j.location || "",
    remote: j.remote || undefined,
    url: j.url,
    postedAt: j.postedAt || undefined,
    tags: [],
    snippet: stripHtml(j.desc ?? "").slice(0, 260),
    jd: j.desc ? stripHtml(j.desc) : undefined,
    jdQuality: j.jdQuality ?? assessJdQuality(j.desc),
  })).filter((h) => h.role && h.url);
  return {
    hits,
    reports: d.sources.map((source) => ({
      id: `cn:${source.id}`,
      groupId: "cn" as const,
      label: source.label,
      status: source.status ?? (source.failed ? "network-error" : (source.count ?? 0) > 0 ? "success" : "zero-results"),
      fetchedCount: source.count ?? 0,
      keptCount: 0,
      rawCount: source.rawCount,
      usableCount: source.usableCount,
      filteredCount: source.filteredCount,
      completeJdCount: source.completeJdCount,
      partialJdCount: source.partialJdCount,
      requestCount: source.requestCount,
      fetchedAt: source.fetchedAt || fetchedAt,
      observedAt: source.observedAt || source.fetchedAt || fetchedAt,
      contentFetchedAt: source.contentFetchedAt || source.cache?.storedAt || source.fetchedAt || fetchedAt,
      lastSuccessAt: source.lastSuccessAt,
      page: source.page ?? page,
      hasMore: source.hasMore,
      nextCursor: source.nextCursor,
      cache: source.cache,
      adapter: `cn:${source.id}`,
      detail: source.detail,
    })),
    requestCount: d.sources.every((source) => Number.isFinite(source.requestCount))
      ? d.sources.reduce((sum, source) => sum + (source.requestCount ?? 0), 0)
      : estimateJobSearchRequests(q, ["cn"], { lang: detectJobLang({ role: q }), cnSources: d.sources.map((source) => source.id) }, page),
  };
}

/* ---- 语种 --------------------------------------------------------------------
   语种是岗位自己的属性，不是来源的属性。

   2026.08.12 之前是按来源猜的：cn 源算中文，另外七个算英文。这个做法有两层错。
   一层是判错：同一个源里两种语言都有——外企在中国招的岗位用中文写，中国公司招的
   海外岗位用英文写，企业官网与公开岗位源里两种都不少。另一层更要紧：语种既然只是
   来源的标签，界面上就没地方摆它，用户唯一能碰到的开关是「勾哪几个源」，
   于是他一放宽来源，二十多万条英文岗位立刻灌满整屏，而他从没要过英文岗。
   ---------------------------------------------------------------------------- */

/* 用 Script 属性而不是码位区间：日文假名、韩文谚文也要算进来，
   这几种文字对中文用户和对英文用户的可读性是同一档。 */
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const LATIN_CHAR = /[A-Za-z]/;

/** 一段文字里 CJK 占多少。n 是参与计算的字符数——太少就不足以下判断。 */
function cjkShare(s: string): { share: number; n: number } {
  let cjk = 0;
  let latin = 0;
  for (const ch of s) {
    if (CJK_CHAR.test(ch)) cjk++;
    else if (LATIN_CHAR.test(ch)) latin++;
  }
  const n = cjk + latin;
  return { share: n ? cjk / n : 0, n };
}

/* 判到「中文」的门槛。中文岗位正文里 CJK 通常在七成以上，英文岗位正文里只有
   地名、公司名那么几个汉字，一成都不到——中间这一大片本来就是空的，
   所以门槛定在两成还是三成都不敏感。 */
const ZH_BODY = 0.2;
/* 只有标题可判时门槛抬高：标题短，一个「上海」就能把占比顶上去。 */
const ZH_TITLE = 0.35;
/* 正文短于这个数当作没有正文。实时网页搜索通常只有结果摘要，打开官方页后再补全文。 */
const BODY_MIN = 60;

/**
 * 这条岗位是中文写的还是英文写的。
 *
 * 只看标题会栽在「Senior Product Manager - 上海」上：标题几乎全是英文，正文是
 * 整篇中文，它是一条中文岗，中文用户看得懂也投得了。所以正文够长就以正文为主、
 * 标题占三成；标题仍要留一份权重，是因为反过来的情况也有——中文标题配一段
 * 英文模板正文，那条在列表上是以中文示人的。
 */
export function detectJobLang(h: Pick<JobHit, "role"> & Partial<Pick<JobHit, "snippet" | "jd">>): JobLang {
  const title = cjkShare(h.role ?? "");
  const body = cjkShare(h.jd || h.snippet || "");
  if (body.n >= BODY_MIN) return body.share * 0.7 + title.share * 0.3 >= ZH_BODY ? "zh" : "en";
  return title.share >= ZH_TITLE ? "zh" : "en";
}

/** 判过就用判过的，没判过现判一次。存下来的那一份见 JobHit.lang。 */
export function jobLang(h: JobHit): JobLang {
  return h.lang ?? detectJobLang(h);
}

/* ---- 筛选 --------------------------------------------------------------------
   照头部招聘网站的那几档来：地点、经验、工作性质。薪资只有部分源给得出，
   给不出的不能当成「不符合」筛掉——那样等于把大半结果误杀。
   ---------------------------------------------------------------------------- */

export interface JobFilters {
  /** 国家/省州/城市任一粒度的结构化地点。空 = 不限 */
  location?: JobLocationValue;
  /** 对话工具只拿到一段地点文字时使用；页面仍使用上面的三级结构目录。 */
  locationText?: string;
  /** 仅用于失败子来源精确重试；普通搜索留空即执行完整国内目录。 */
  cnSources?: string[];
  /** 只要远程 */
  remoteOnly?: boolean;
  /** 年薪下限（人民币万元）。源上没写薪资的不筛掉，只是排在后面 */
  minComp?: number;
  /** 岗位要求的经验年限区间 [下限, 上限]，和岗位自己写的区间有重叠就算命中 */
  years?: [number, number];
  /** 只看这几家公司 */
  companies?: string[];
  /** 岗位本身的语种。不传 = 两种都要 */
  lang?: JobLang;
}

/* 地区：国内那一个源和七个海外源分开。这一对现在只管「去哪儿收岗位」，
   不再兼着当语种开关用——想只看中文岗位，用 filters.lang，别去关来源：
   海外源里也有中文岗位，关掉等于把它们一起扔了。 */
export const CN_SOURCE_IDS: SourceId[] = SOURCES.filter((s) => s.region === "cn").map((s) => s.id);
export const INTL_SOURCE_IDS: SourceId[] = SOURCES.filter((s) => s.region === "intl").map((s) => s.id);

const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const oneNum = (s: string): number => (/^\d+$/.test(s) ? Number(s) : (CN_NUM[s] ?? NaN));

/**
 * 从招聘信息里读出它要求的经验年限区间。写法五花八门：
 * 「3-5年」「5年以上」「至少三年」「应届」「3+ years」「minimum of 5 years」。
 * 读不出来返回 null——读不出来不等于不符合，这种一律留着（见 passesFilters）。
 */
export function yearsBand(text: string): [number, number] | null {
  if (!text) return null;
  const t = text.slice(0, 4000);
  if (/应届|校园招聘|校招|毕业生|实习生|new ?grad|graduate program|internship/i.test(t)) return [0, 1];
  if (/经验不限|不限经验|年限不限/.test(t)) return [0, 99];
  const range =
    t.match(/(\d{1,2}|[一二三四五六七八九十两])\s*[-–~至到]\s*(\d{1,2}|[一二三四五六七八九十两])\s*年/) ??
    t.match(/(\d{1,2})\s*[-–~]\s*(\d{1,2})\s*(?:\+\s*)?years?/i);
  if (range) {
    const a = oneNum(range[1]);
    const b = oneNum(range[2]);
    if (!isNaN(a) && !isNaN(b) && a <= b) return [a, b];
  }
  const min =
    t.match(/(\d{1,2}|[一二三四五六七八九十两])\s*年(?:以上|及以上|或以上)/) ??
    t.match(/(?:至少|不少于|不低于|超过)\s*(\d{1,2}|[一二三四五六七八九十两])\s*年/) ??
    t.match(/(\d{1,2})\s*\+\s*years?/i) ??
    t.match(/(?:at least|minimum of|min\.?|over)\s*(\d{1,2})\s*years?/i);
  if (min) {
    const a = oneNum(min[1]);
    if (!isNaN(a)) return [a, 99];
  }
  return null;
}

/** 从「US$21万」「¥90万-110万」「25-40k·15薪」这类写法里抠出年薪下限（万元）。 */
export function compFloor(s: string): number | null {
  if (!s) return null;
  const t = s.replace(/\s/g, "");
  const usd = /US\$|\$|USD/i.test(t);
  const rate = usd ? 7.2 : 1;
  /* 「25-40k」这类月薪：k 是千，乘 12 或写明的薪数 */
  const k = t.match(/(\d+(?:\.\d+)?)\s*[-–~]?\s*(\d+(?:\.\d+)?)?k/i);
  if (k) {
    const lo = parseFloat(k[1]);
    const months = parseFloat(t.match(/(\d+)\s*薪/)?.[1] ?? "12");
    return (lo * months * rate) / 10; // 千 → 万
  }
  const wan = t.match(/(\d+(?:\.\d+)?)\s*万/);
  if (wan) return parseFloat(wan[1]) * rate;
  return null;
}

/**
 * 一条岗位过不过筛。贯穿始终的一条：**写了才筛，没写就留着**。
 * 薪资和经验年限在招聘信息里不写是常态，按「不符合」筛掉会误杀大半——
 * 筛选是用来收窄的，不是用来把结果清空的。
 */
export function passesFilters(h: JobHit, f: JobFilters): boolean {
  /* 语种是这里唯一一条「没写也要筛」的：语种不是招聘方填的字段，是我们从
     岗位本身读出来的，读得出结论就一定有结论，不存在「没写」这一档。 */
  if (f.lang && jobLang(h) !== f.lang) return false;
  const location = f.location;
  if (location) {
    /* 国内官网来源已知全部是中国大陆岗位，而单条 location 通常只写
       「北京」「深圳」，不会再写国家。只选中国大陆时可以依据来源确定保留；
       选到省市后仍必须按真实地点匹配。 */
    const knownMainland = location.scope === "country" && location.countryCode === "CN" && h.source === "cn";
    if (!knownMainland) {
      const hay = `${h.location} ${h.remote ?? ""}`.normalize("NFKC").toLocaleLowerCase();
      const tokens = new Set(hay.split(/[^\p{L}\p{N}+#]+/u).filter(Boolean));
      const matchingTerms = location.matchTerms.filter((raw) => {
        const term = raw.normalize("NFKC").trim().toLocaleLowerCase();
        if (!term) return false;
        return /^[a-z0-9]{1,3}$/i.test(term) ? tokens.has(term) : hay.includes(term);
      });
      /* “Hong Kong, China” 不能因为 China 被算作中国大陆；但“深圳 / 香港”
         这种确实含大陆城市的多地点岗位仍应保留。 */
      const mainlandTerritoryOnly = location.scope === "country"
        && location.countryCode === "CN"
        && /香港|hong\s*kong|澳门|macao|macau|台湾|taiwan/i.test(hay)
        && !matchingTerms.some((raw) => ![
          location.countryCode,
          location.countryName,
          "中国",
          "china",
        ].some((generic) => raw.toLocaleLowerCase() === generic.toLocaleLowerCase()));
      const hit = matchingTerms.length > 0 && !mainlandTerritoryOnly;
      if (!hit) return false;
    }
  }
  if (f.locationText) {
    const needle = f.locationText.normalize("NFKC").trim().toLocaleLowerCase();
    const hay = `${h.location} ${h.remote ?? ""}`.normalize("NFKC").toLocaleLowerCase();
    if (needle && !hay.includes(needle)) return false;
  }
  if (f.remoteOnly && !/remote|远程|居家/i.test(`${h.remote ?? ""} ${h.location}`)) return false;
  if (f.companies?.length) {
    const c = h.company.toLowerCase();
    if (!f.companies.some((x) => c.includes(x.toLowerCase()))) return false;
  }
  if (f.minComp) {
    const floor = compFloor(h.comp ?? "");
    if (floor !== null && floor < f.minComp) return false;
  }
  if (f.years) {
    const b = yearsBand(`${h.role}\n${h.jd ?? h.snippet}`);
    if (b && (b[0] > f.years[1] || b[1] < f.years[0])) return false;
  }
  return true;
}

export interface SearchOutcome {
  hits: JobHit[];
  /** 每个真实来源的完成事实；零结果、失败和部分完成不能互相冒充。 */
  sources: SourceReport[];
  /** 中英各留下多少条。界面上分开写、分开摆，不许混着灌 */
  byLang: { zh: number; en: number };
  /** 本轮真实发出的来源请求数；执行预算以它结算，不用静态估算冒充事实。 */
  requestCount: number;
  /** 官方目录批次的续页事实；与逐公司 SourceReport 分开，避免把一家公司
      的续页错误投影到同批所有来源。 */
  continuation?: { hasMore: boolean; nextCursor?: string };
}

/**
 * 一轮检索的整体软截止时间。所有来源并行执行，到时后保留已返回的结果，
 * 并将未完成的来源标记为本轮失败，不再让单个慢来源拖住整个页面。
 */
export const SEARCH_DEADLINE_MS = 35_000;

/** 保存态与搜索态共用同一地点身份，既不把“上海 / Shanghai”拆开，也不把北京合进去。 */
export function jobLocationIdentity(value: unknown): string {
  const cleaned = (typeof value === "string" ? value : "").normalize("NFKC").toLocaleLowerCase()
    .replace(/\b(?:china|people'?s republic of china|prc|cn)\b/gi, " ")
    .replace(/(?:中国大陆|中国|大陆)/g, " ")
    .replace(/(?:特别行政区|自治区|自治州|地区|省|市|区|县)/g, " ");
  let mapped = cleaned;
  for (const [han, roman] of CN_PLACE_ROMAN) {
    if (mapped.includes(han)) mapped = mapped.replaceAll(han, ` ${roman} `);
  }
  const romanized = loadedPinyin
    ? mapped.replace(/[\p{Script=Han}]+/gu, (chunk) => loadedPinyin!(chunk, { toneType: "none", type: "array" }).join(""))
    : mapped;
  return romanized
    .replace(/hong\s*kong|xianggang/gi, "hongkong")
    .replace(/macao|macau|aomen/gi, "macau")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

/** 同一个岗位常在几个源上都有；同岗位的不同城市不能被错误合并。 */
export function dedupeJobHits(hits: JobHit[]): JobHit[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9一-龥]+/g, "");
  const normLocation = jobLocationIdentity;
  const canonicalUrl = (value: string) => {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:utm_|ref$|referrer$|source$|gh_src$|lever-source$)/i.test(key)) url.searchParams.delete(key);
      }
      url.hostname = url.hostname.toLowerCase();
      url.pathname = url.pathname.replace(/\/+$/, "") || "/";
      if (!/\/(?:job|jobs)\//i.test(url.hash)) url.hash = "";
      return url.toString().replace(/\/$/, "");
    } catch {
      return "";
    }
  };
  const authority = (_hit: JobHit) => 3;
  const factFields: JobFactField[] = ["company", "role", "location", "remote", "employmentType", "comp", "postedAt", "deadlineAt", "url", "applyUrl"];
  const sourceRefs = (hit: JobHit): JobSourceFactRef[] => hit.sourceRefs?.length ? hit.sourceRefs : [{
    source: hit.source,
    sourceLabel: hit.sourceLabel,
    id: hit.id,
    url: hit.url,
    applyUrl: hit.applyUrl,
    values: Object.fromEntries(factFields.flatMap((field) => hit[field] ? [[field, String(hit[field])]] : [])),
  }];
  const officialKey = (hit: JobHit) => {
    if (hit.stableIdentity) return `id:${hit.stableIdentity}`;
    if (!hit.id) return "";
    const stripped = hit.id.replace(/^(?:ats|board):/i, "");
    if (hit.source === "ats" || hit.source === "board" || /^(?:gh|lv|ab|sr|rc|wd):/i.test(stripped)) return `id:${stripped}`;
    if (hit.source === "cn") return `id:cn:${stripped}`;
    return "";
  };
  const officialUrlKey = (hit: JobHit) => {
    const value = canonicalUrl(hit.url);
    if (!value) return "";
    return hit.source === "ats" || hit.source === "board" || hit.source === "cn" ? `url:${value}` : "";
  };
  const merge = (left: JobHit, right: JobHit): JobHit => {
    const leftAuthority = authority(left);
    const rightAuthority = authority(right);
    const conflicts: JobHit["conflicts"] = {};
    const choose = (key: keyof NonNullable<JobHit["conflicts"]>, a?: string, b?: string) => {
      const av = a?.trim() ?? "";
      const bv = b?.trim() ?? "";
      const evidence = [...new Set([
        ...(left.conflicts?.[key] ?? []),
        ...(right.conflicts?.[key] ?? []),
        ...sourceRefs(left).map((ref) => ref.values?.[key]).filter((value): value is string => !!value),
        ...sourceRefs(right).map((ref) => ref.values?.[key]).filter((value): value is string => !!value),
        av,
        bv,
      ].filter(Boolean))];
      if (evidence.length > 1) conflicts[key] = evidence;
      if (!av) return bv;
      if (!bv || av === bv) return av;
      return rightAuthority > leftAuthority ? bv : av;
    };
    const leftJd = left.jd ?? "";
    const rightJd = right.jd ?? "";
    const qualityRank = { missing: 0, partial: 1, complete: 2 } as const;
    const leftQuality = left.jdQuality ?? (leftJd ? "complete" : "missing");
    const rightQuality = right.jdQuality ?? (rightJd ? "complete" : "missing");
    const useRightJd = qualityRank[rightQuality] > qualityRank[leftQuality]
      || (rightQuality === leftQuality && rightJd.length > leftJd.length);
    const refs = [...new Map([...sourceRefs(left), ...sourceRefs(right)].map((ref) => [`${ref.source}|${ref.id}|${canonicalUrl(ref.url)}`, ref])).values()];
    const company = choose("company", canonicalCompanyName(left.company, left.url), canonicalCompanyName(right.company, right.url));
    const role = choose("role", left.role, right.role);
    const equivalentLocation = normLocation(left.location) === normLocation(right.location);
    if (equivalentLocation && (left.conflicts?.location?.length || right.conflicts?.location?.length)) {
      conflicts.location = [...new Set([
        ...(left.conflicts?.location ?? []),
        ...(right.conflicts?.location ?? []),
        ...sourceRefs(left).map((ref) => ref.values?.location).filter((value): value is string => !!value),
        ...sourceRefs(right).map((ref) => ref.values?.location).filter((value): value is string => !!value),
      ])];
    }
    const location = equivalentLocation
      ? (left.location.length >= right.location.length ? left.location : right.location)
      : choose("location", left.location, right.location);
    return {
      ...left,
      company,
      role,
      location,
      remote: choose("remote", left.remote, right.remote) || undefined,
      employmentType: choose("employmentType", left.employmentType, right.employmentType) || undefined,
      comp: choose("comp", left.comp, right.comp) || undefined,
      postedAt: choose("postedAt", left.postedAt, right.postedAt) || undefined,
      deadlineAt: choose("deadlineAt", left.deadlineAt, right.deadlineAt) || undefined,
      url: choose("url", left.url, right.url),
      applyUrl: choose("applyUrl", left.applyUrl, right.applyUrl) || undefined,
      tags: [...new Set([...left.tags, ...right.tags])],
      matchedQueryIds: [...new Set([...(left.matchedQueryIds ?? []), ...(right.matchedQueryIds ?? [])])],
      snippet: left.snippet.length >= right.snippet.length ? left.snippet : right.snippet,
      jd: (useRightJd ? rightJd : leftJd) || undefined,
      jdQuality: useRightJd ? rightQuality : leftQuality,
      sourceRefs: refs,
      conflicts: Object.keys(conflicts).length ? conflicts : undefined,
    };
  };
  const best = new Map<string, JobHit>();
  const aliases = new Map<string, string>();
  for (const h of hits) {
    if (!h.company || !h.role) continue;
    const semanticBase = `${norm(canonicalCompanyName(h.company, h.url))}|${norm(h.role)}|${normLocation(h.location || "")}`;
    const semanticCandidates = [...best.entries()].filter(([, candidate]) => {
      const candidateBase = `${norm(canonicalCompanyName(candidate.company, candidate.url))}|${norm(candidate.role)}|${normLocation(candidate.location || "")}`;
      return semanticBase === candidateBase && candidate.id !== h.id;
    });
    const keys = [`source:${h.source}:${h.id}`, officialKey(h), officialUrlKey(h)].filter(Boolean);
    const existingKey = keys.map((key) => aliases.get(key)).find(Boolean);
    const primary = existingKey || keys[0] || `unique:${h.source}:${h.id}:${best.size}`;
    if (!primary) continue;
    const cur = best.get(primary);
    best.set(primary, cur ? merge(cur, h) : { ...h, sourceRefs: sourceRefs(h), jdQuality: h.jdQuality ?? (h.jd ? "complete" : "missing") });
    for (const key of keys) aliases.set(key, primary);
    if (!cur && semanticCandidates.length) {
      const candidateIds = semanticCandidates.map(([, candidate]) => candidate.id);
      const inserted = best.get(primary)!;
      best.set(primary, { ...inserted, duplicateCandidateIds: [...new Set([...(inserted.duplicateCandidateIds ?? []), ...candidateIds])] });
      for (const [candidateKey, candidate] of semanticCandidates) {
        best.set(candidateKey, { ...candidate, duplicateCandidateIds: [...new Set([...(candidate.duplicateCandidateIds ?? []), h.id])] });
      }
    }
  }
  return [...best.values()];
}

export function sourceFailed(status: SourceStatus): boolean {
  return status === "timeout" || status === "http-error" || status === "network-error"
    || status === "parse-error" || status === "schema-error" || status === "source-insufficient" || status === "canceled";
}

export function sourceIncomplete(status: SourceStatus): boolean {
  return status === "partial" || status === "stale" || sourceFailed(status);
}

/**
 * 只返回值得原样重试的传输或解析失败。过期索引由后台刷新；已经过真实性准入
 * 且被拒绝的来源不足也不混进用户手动重试。
 */
export function incompleteSourceRetrySelection(reports: SourceReport[]): {
  reports: SourceReport[];
  sourceIds: SourceId[];
  cnSourceIds: string[];
} {
  /* 来源不足表示候选页已经被真实性准入拒绝；原样重试只会重复消费模型调用，
     不把它混入可恢复的超时、网络或解析失败。 */
  const supported = new Set<string>(SOURCES.map((source) => source.id));
  const incomplete = reports.filter((report) => supported.has(report.groupId)
    && report.status !== "stale"
    && report.status !== "source-insufficient"
    && sourceIncomplete(report.status));
  return {
    reports: incomplete,
    sourceIds: [...new Set(incomplete.map((report) => report.groupId))],
    cnSourceIds: incomplete
      .filter((report) => report.groupId === "cn")
      .map((report) => report.id.replace(/^cn:/, "")),
  };
}

const maxIso = (...values: Array<string | undefined>): string | undefined => values.filter(Boolean).sort().at(-1);

function reportAttempts(report: SourceReport): NonNullable<SourceReport["attempts"]> {
  return report.attempts?.length ? report.attempts : [{
    status: report.status,
    observedAt: report.observedAt ?? report.fetchedAt,
    page: report.page,
    nextCursor: report.nextCursor,
    lastSuccessAt: report.lastSuccessAt,
    detail: report.detail,
  }];
}

function aggregateSourceStatus(reports: SourceReport[]): SourceStatus {
  const statuses = reports.map((report) => report.status);
  const incomplete = statuses.filter(sourceIncomplete);
  const complete = statuses.filter((status) => !sourceIncomplete(status));
  if (incomplete.length && complete.length) return "partial";
  if (incomplete.length) return new Set(incomplete).size === 1 ? incomplete[0] : "partial";
  if (statuses.includes("success")) return "success";
  if (statuses.includes("zero-results")) return "zero-results";
  return "exhausted";
}

/**
 * 来源事实按交换律合并：输入顺序不改变状态、时间或缓存结论。
 * 旧页的 hasMore 不会覆盖新页终点，缓存年龄也不持久化为会变陈旧的数字。
 */
export function mergeSourceReportFacts(left: SourceReport, right: SourceReport): SourceReport {
  const reports = [left, right];
  const status = aggregateSourceStatus(reports);
  const maxPage = Math.max(left.page ?? 1, right.page ?? 1);
  const latestPageReports = reports.filter((report) => (report.page ?? 1) === maxPage);
  const canAdvance = !sourceIncomplete(status)
    && latestPageReports.some((report) => report.status !== "exhausted" && !!report.hasMore);
  const cacheStates = reports.flatMap((report) => report.cache ? [report.cache] : []);
  const anyCacheHit = cacheStates.some((cache) => cache.hit);
  const anyLive = cacheStates.some((cache) => !cache.hit) || reports.some((report) => !report.cache);
  const attempts = [...new Map(
    reports.flatMap(reportAttempts)
      .map((attempt) => [
        attempt.attemptId
          ? `${attempt.attemptId}|${attempt.observedAt}|${attempt.status}|${attempt.detail ?? ""}`
          : `${attempt.observedAt}|${attempt.page ?? 1}|${attempt.status}|${attempt.detail ?? ""}`,
        attempt,
      ]),
  ).values()].sort((a, b) => `${a.observedAt}|${a.status}`.localeCompare(`${b.observedAt}|${b.status}`));
  return {
    ...left,
    status,
    rawCount: (left.rawCount ?? left.fetchedCount) + (right.rawCount ?? right.fetchedCount),
    usableCount: (left.usableCount ?? left.fetchedCount) + (right.usableCount ?? right.fetchedCount),
    filteredCount: (left.filteredCount ?? left.fetchedCount) + (right.filteredCount ?? right.fetchedCount),
    completeJdCount: (left.completeJdCount ?? 0) + (right.completeJdCount ?? 0),
    partialJdCount: (left.partialJdCount ?? 0) + (right.partialJdCount ?? 0),
    requestCount: (left.requestCount ?? 0) + (right.requestCount ?? 0),
    fetchedCount: left.fetchedCount + right.fetchedCount,
    keptCount: left.keptCount + right.keptCount,
    fetchedAt: maxIso(left.fetchedAt, right.fetchedAt)!,
    observedAt: maxIso(left.observedAt ?? left.fetchedAt, right.observedAt ?? right.fetchedAt),
    contentFetchedAt: maxIso(left.contentFetchedAt, right.contentFetchedAt),
    lastSuccessAt: maxIso(left.lastSuccessAt, right.lastSuccessAt),
    indexedAt: maxIso(left.indexedAt, right.indexedAt),
    cache: cacheStates.length ? {
      hit: anyCacheHit,
      mixed: cacheStates.some((cache) => cache.mixed) || (anyCacheHit && anyLive),
      storedAt: maxIso(...cacheStates.map((cache) => cache.storedAt)),
    } : undefined,
    page: maxPage,
    hasMore: canAdvance,
    nextCursor: canAdvance
      ? latestPageReports.map((report) => report.nextCursor).filter(Boolean).sort().at(-1)
      : undefined,
    detail: [...new Set(reports.flatMap((report) => report.detail ? [report.detail] : []))].sort().join("; ") || undefined,
    attempts,
  };
}

export interface SourceGroupSummary {
  id: SourceId;
  label: string;
  count: number;
  status: SourceStatus;
}

/** 页面开关只认来源组；状态仍由细来源事实派生，不另存一份 failed 布尔值。 */
export function summarizeSourceGroups(reports: SourceReport[]): SourceGroupSummary[] {
  return SOURCES.map((source) => {
    const rows = reports.filter((report) => report.groupId === source.id);
    const complete = rows.filter((report) => !sourceIncomplete(report.status));
    const incomplete = rows.filter((report) => sourceIncomplete(report.status));
    const status: SourceStatus = !rows.length
      ? "canceled"
      : incomplete.length && complete.length
        ? "partial"
        : incomplete.length
          ? incomplete[0].status
          : rows.some((report) => report.keptCount > 0)
            ? "success"
            : "zero-results";
    return {
      id: source.id,
      label: source.label,
      count: rows.reduce((sum, report) => sum + report.keptCount, 0),
      status,
    };
  }).filter((row) => reports.some((report) => report.groupId === row.id));
}

/**
 * 查询翻译不再由本文件维护有限岗位词典。搜索计划会把模型生成、逐条校验并持久化的
 * 完整等价词交进来；这里仅负责选择目标语种，不擅自删词、拆词或排除任何职业。
 */
function cleanQueryVariant(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 160)
    : "";
}

function queryFor(q: string, lang: JobLang, supplied: string[] = []): string {
  const original = cleanQueryVariant(q);
  if (!original) return q;
  const originalIsZh = /\p{Script=Han}/u.test(original);
  if ((lang === "zh") === originalIsZh) return original;
  const candidates = supplied.map(cleanQueryVariant).filter(Boolean);
  const equivalent = candidates.find((candidate) => lang === "zh"
    ? /\p{Script=Han}/u.test(candidate)
    : /[a-z]/i.test(candidate) && !/\p{Script=Han}/u.test(candidate));
  return equivalent ?? original;
}

/** 交给官方招聘系统的每个查询变体都必须保留用户原文，且只接受完整查询等价词。 */
export function multilingualQueryVariants(query: string, supplied: string[] = []): string[] {
  const original = cleanQueryVariant(query);
  if (!original) return [];
  return [...new Set([original, ...supplied.map(cleanQueryVariant).filter(Boolean)])];
}

/** 官方目录与搜索计划共用同一组已审计变体，避免页面和助手各自猜翻译。 */
export function officialQueryVariants(query: string, supplied: string[] = []): string[] {
  return multilingualQueryVariants(query, supplied);
}

/** 计划预算按真实上游工作量计数，而不是只数浏览器 fetch 次数。 */
export function estimateJobSearchRequests(
  query: string,
  sources: SourceId[],
  filters: JobFilters = {},
  page = 1,
  queryVariants: string[] = [],
): number {
  const wanted: JobLang[] = filters.lang ? [filters.lang] : ["zh", "en"];
  const variants = [...new Set(wanted.map((lang) => queryFor(query.trim(), lang, queryVariants)))];
  const cnCost = (ids: string[]) => ids.reduce((sum, id) => {
    if (["dahua", "horizon", "yonyou", "qihoo360", "cmb", "huatai", "lixiang"].includes(id)) return sum + 5;
    if (id === "sangfor") return sum + 2;
    return sum + 1;
  }, 0);
  return sources.reduce((sum, id) => {
    const definition = SOURCES.find((source) => source.id === id);
    if (page > 1 && definition?.pagination === "none") return sum;
    /* 企业目录一页固定最多八家公司；按最慢的 Lever 六个列表页计算，上界为 48。
       翻译词会在同一个 Worker 请求里一起过滤，不能再乘一次语言变体。 */
    if (id === "ats") return sum + 48;
    const upstreamPerVariant = id === "cn"
      ? cnCost(filters.cnSources?.length ? filters.cnSources : sourceCatalog.cnSources.map((source) => source.id))
      : 1;
    return sum + upstreamPerVariant * variants.length;
  }, 0);
}

/* 「经理」「manager」这类后缀几乎每个岗位名里都有，拿它去比对等于不比：
   搜「产品经理」会把客户成功经理、区域经理、商务经理全带回来。所以比对时
   把后缀剥掉，只看核心词——「产品」「product」。 */
const SUFFIX = /(经理|主管|专员|总监|负责人|工程师|顾问|助理|实习生|manager|engineer|director|lead|specialist|analyst|associate|intern|senior|junior|staff|principal)/gi;

/* 一个检索词的一种说法。原词一组，翻译过去的词另一组。
   为什么必须分组而不是混成一个词袋：混在一起之后「组内要求全中」就永远不成立——
   中文岗位名里不会出现 product，英文岗位名里不会出现产品。混着放只能退回
   「任一命中就算」，那正是搜 data scientist 回来一千三百条的原因。 */
interface TermGroup {
  words: string[];
  /** 中日韩没有词边界，只能按子串比；拉丁词必须按词比 */
  cjk: boolean;
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** 中英文交界处的排版空格不改变岗位核心词；英文词间空格仍是词边界。 */
function normalizeRelevanceText(value: string): string {
  return value.normalize("NFKC").toLowerCase()
    .replace(/([\p{Script=Latin}\p{N}+#])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu, "$1")
    .replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])\s+(?=[\p{Script=Latin}\p{N}+#])/gu, "$1");
}

/** 把一串词拆成核心词。剥后缀是为了让「产品经理」能对上「支付产品经理」。 */
function splitCore(s: string): string[] {
  s = normalizeRelevanceText(s);
  const cut = (x: string) =>
    [...new Set(x.split(/[\s,/、，·|·()（）]+/).map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2))];
  const stripped = cut(s.replace(SUFFIX, " "));
  /* 检索词整个都是后缀词时（「engineer」「工程师」这种）剥完一个不剩，
     而空数组会被当成「不必筛」一律放行——搜 engineer 回来七千条，第一条是
     日语的实习工作坊。剥空了就退回原词，宁可筛得松，不能整个不筛。 */
  return stripped.length ? stripped : cut(s);
}

/* 导出给 scripts/check-relevance.mjs 用。这两个是相关性的全部判断，
   验收脚本直接对着它们跑，不必先发一轮真实搜索才知道筛得对不对。 */
export function termGroups(q: string, supplied: string[] = []): TermGroup[] {
  const out: TermGroup[] = [];
  const add = (s: string) => {
    const words = splitCore(s);
    if (!words.length) return;
    const key = words.join(" ");
    if (out.some((g) => g.words.join(" ") === key)) return;
    out.push({ words, cjk: CJK.test(s) });
  };
  add(q);
  /* 两个方向的译词都加着：判相关性和搜什么是两件事，比对时两种说法都该认。
     少了英文那一组，搜「产品经理」认不出 product manager；少了中文那一组，
     搜「product manager」认不出「产品经理」——那一档就只剩零星几条岗位名里
     恰好混了拉丁词的。 */
  add(queryFor(q, "en", supplied));
  add(queryFor(q, "zh", supplied));
  return out;
}

/** 把一段文字切成可比对的拉丁词。留住 + 和 #，不然 c++ 和 c# 会被切没。 */
function latinTokens(s: string): Set<string> {
  return new Set(s.toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean));
}

/* 一个核心词在一段文字里算不算命中。
   拉丁词按整词比，不用子串——子串是上一版最伤的一个洞：搜 civil engineer，
   「engineer」被当后缀剥掉只剩 civil，然后拿 civil 去字符串里找，命中了
   Anthropic 的 Federal Civilian Sales，前五条里四条是这种。
   只额外放过单复数（nurse / nurses）。不做前缀匹配——civil 是 civilian 的前缀，
   放开前缀等于把这个洞原样放回来。 */
function wordHit(w: string, toks: Set<string>, hay: string, cjk: boolean): boolean {
  if (cjk) return hay.includes(w);
  return toks.has(w) || toks.has(w + "s") || (w.endsWith("s") && toks.has(w.slice(0, -1)));
}

/**
 * 这条岗位和检索词有多沾边。0 = 不沾。
 * 分档而不是给布尔值，是因为要拿它排序——只有前六十条会进模型打分，
 * 那六十个名额必须给最对得上的，不能按日期发。
 */
export function scoreHit(h: JobHit, groups: TermGroup[]): number {
  if (!groups.length) return 100;
  const role = normalizeRelevanceText(h.role || "");
  const co = normalizeRelevanceText(h.company || "");
  const roleToks = latinTokens(role);
  const coToks = latinTokens(co);
  let best = 0;
  for (const g of groups) {
    const inRole = g.words.filter((w) => wordHit(w, roleToks, role, g.cjk)).length;
    const inCo = g.words.filter((w) => wordHit(w, coToks, co, g.cjk)).length;
    const n = g.words.length;
    let s = 0;
    if (inRole === n) {
      s = 100;
      /* 整个检索词原样出现在岗位名里，比逐词都中更硬 */
      if (role.includes(g.words.join(" "))) s += 20;
    } else if (inRole > 0 && inRole + inCo >= n) {
      // 一部分落在公司名上，比如搜「腾讯 产品」
      s = 60;
    } else if (inRole > 0) {
      s = Math.round((30 * inRole) / n);
    }
    if (s > best) best = s;
  }
  return best;
}

/** 托管传输失败不是企业来源回执；执行器据此暂停队列，保留原 ApiError 诊断。 */
export function isJobSearchRequestFailure(error: unknown): error is ApiError {
  return error instanceof ApiError
    && (error.kind === "rate-limit" || error.kind === "overloaded" || error.kind === "offline");
}

/** 全部源并行跑，一个挂了不影响别的。 */
export async function searchJobs(
  query: string,
  sources: SourceId[] = SOURCES.map((s) => s.id),
  signal?: AbortSignal,
  filters: JobFilters = {},
  deadlineMs = SEARCH_DEADLINE_MS,
  page = 1,
  cursor?: string,
  sourceTarget?: {
    channelId?: string;
    channelIds?: string[];
    cnSourceId?: string;
    sourceCursor?: string;
    queryVariants?: string[];
    queryGroups?: Array<{ id: string; query: string; variants: string[] }>;
  },
): Promise<SearchOutcome> {
  const q = query.trim();
  /* 旧缓存或外部调用可能绕过 TypeScript，把已经淘汰的聚合源 id 传进来。
     运行时再次按当前目录收口，绝不能把未知 id 偷偷当成企业官网执行。 */
  const supportedSourceIds = new Set<SourceId>(SOURCES.map((source) => source.id));
  const activeSources = sources.filter((id): id is SourceId => supportedSourceIds.has(id));
  /* 这一轮要哪几种语言的岗位。不指定就两种都要——但两种都要不等于混着摆，
     摆法由界面按 byLang 分段（见 Discover）。 */
  const wanted: JobLang[] = filters.lang ? [filters.lang] : ["zh", "en"];
  /* 每种语言各有自己的检索词。已有岗位源可分别查询中英文；企业官网走有成本的网页
     搜索，只提交用户这次的原始目标一次，不能因内部翻译再次计费。 */
  const suppliedVariants = officialQueryVariants(q, sourceTarget?.queryVariants);
  const variants = [...new Set(wanted.map((l) => queryFor(q, l, suppliedVariants)))];
  const deadline = new AbortController();
  let expired = false;
  const relay = () => deadline.abort(signal?.reason);
  if (signal?.aborted) relay();
  else signal?.addEventListener("abort", relay, { once: true });
  const timer = setTimeout(() => {
    expired = true;
    deadline.abort();
  }, Math.max(1, deadlineMs));
  let settled: { id: SourceId; hits: JobHit[]; reports: SourceReport[]; requestCount: number; continuation?: SearchOutcome["continuation"] }[];
  try {
    settled = await Promise.all(
      activeSources.flatMap((id) => {
        const sourceVariants = id === "ats" ? variants.slice(0, 1) : variants;
        return sourceVariants.map(async (qv) => {
          try {
            /* 城市能传给对方接口的就传（国内那条走 worker，腾讯认城市编号，
               筛得准也省流量）；传不了的取回来再筛，两条路结果形状一样。 */
            const cnCity = filters.location?.countryCode === "CN" && filters.location.scope === "city"
              ? filters.location.cityName
              : filters.locationText;
            const officialLocation = filters.location || filters.locationText || "";
            const definition = SOURCES.find((source) => source.id === id);
            const terminal = page > 1 && definition?.pagination === "none";
            const run: SourceRun = terminal
              ? { hits: [], reports: [{
                  id, groupId: id, label: definition.label, status: "exhausted", fetchedCount: 0, keptCount: 0,
                  fetchedAt: new Date().toISOString(), page, hasMore: false, adapter: definition.adapter,
                  detail: "source has no pagination capability",
              }], requestCount: 0 }
              : id === "cn" ? await fromCn(
                  qv,
                  deadline.signal,
                  cnCity,
                  page,
                  sourceTarget?.cnSourceId ? [sourceTarget.cnSourceId] : filters.cnSources,
                )
              : await fromAts(
                  qv,
                  deadline.signal,
                  page,
                  officialLocation,
                  cursor,
                  sourceTarget?.channelIds ?? (sourceTarget?.channelId ? [sourceTarget.channelId] : undefined),
                  suppliedVariants,
                  sourceTarget?.queryGroups,
                  sourceTarget?.sourceCursor,
                );
            if (!run.reports?.length) {
              throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt: new Date().toISOString(), detail: "adapter returned no source receipt" });
            }
            const reports = run.reports;
            const requestCount = run.requestCount ?? (id === "cn"
              ? estimateJobSearchRequests(
                  qv,
                  ["cn"],
                  {
                    ...filters,
                    lang: filters.lang ?? detectJobLang({ role: qv }),
                    cnSources: sourceTarget?.cnSourceId ? [sourceTarget.cnSourceId] : filters.cnSources,
                  },
                  page,
                  suppliedVariants,
                )
              : terminal ? 0 : 1);
            return { id, hits: run.hits, reports, requestCount, continuation: run.continuation };
          } catch (error) {
            /* 身份、余额或服务配置问题不是某个数据源“暂时失败”。吞成来源空结果会让
               页面继续跑完并显示“没找到”，用户既不知道要登录，也无法续接原搜索。 */
            if (error instanceof ApiError && new Set([
              "login", "no-credits", "refund-pending", "budget", "unconfigured",
              "credits-unreadable", "feature-off", "job-search-rate-limit",
            ]).has(error.kind)) throw error;
            /* 托管请求整体失败没有任何企业来源回执，不能把当前八个入口记成失败后
               继续耗尽余下目录。复用执行器的控制错误路径：allSettled 保留同批成功，
               当前请求保持待执行，用户继续时重放同一批次/页码/游标。
               保留 ApiError 原对象的 kind/status/message，界面只经 errText 显示产品文案。
               本地单源截止仍生成 timeout；Worker 返回的企业失败回执也不进此分支。
               分类沿用 api.ts 与 Codex d52478c 的 RetryOn（429/5xx/transport），
               目录 attempts:0 由持久执行队列控制恢复，不在适配器内额外重试。 */
            if (!expired && isJobSearchRequestFailure(error)) throw error;
            const sourceError = error instanceof JobSourceError ? error : null;
            const status: SourceStatus = sourceError?.status === "canceled" && expired
              ? "timeout"
              : sourceError?.status ?? (expired ? "timeout"
                : error instanceof ApiError && error.kind !== "offline" ? "http-error"
                : "network-error");
            const failedChannelIds = id === "ats"
              ? sourceTarget?.channelIds ?? (sourceTarget?.channelId ? [sourceTarget.channelId] : [])
              : [];
            const failedReports: SourceReport[] = failedChannelIds.length
              ? failedChannelIds.map((channelId) => ({
                  id: atsAuditIdentity(channelId)?.id ?? `ats:channel:${channelId}`,
                  groupId: "ats" as const,
                  channelId,
                  label: atsAuditIdentity(channelId)?.label ?? channelId,
                  status,
                  fetchedCount: 0,
                  keptCount: 0,
                  fetchedAt: sourceError?.fetchedAt ?? new Date().toISOString(),
                  page,
                  cursor: sourceTarget?.sourceCursor,
                  retryScope: sourceTarget?.sourceCursor ? undefined : "request" as const,
                  hasMore: false,
                  detail: sourceError?.detail,
                }))
              : [{
                  id: id === "cn" && sourceTarget?.cnSourceId ? `cn:${sourceTarget.cnSourceId}` : id,
                  groupId: id,
                  channelId: undefined,
                  label: id === "cn" && sourceTarget?.cnSourceId
                    ? sourceCatalog.cnSources.find((source) => source.id === sourceTarget.cnSourceId)?.label ?? sourceTarget.cnSourceId
                    : SOURCES.find((source) => source.id === id)?.label ?? id,
                  status,
                  fetchedCount: 0,
                  keptCount: 0,
                  fetchedAt: sourceError?.fetchedAt ?? new Date().toISOString(),
                  page,
                  hasMore: false,
                  detail: sourceError?.detail,
                }];
            return {
              id,
              hits: [] as JobHit[],
              /* 上游没有返回回执时无法知道实际发出了多少请求。零表示未知事实，
                 不能把预算估算值冒充已经发生的请求数。 */
              requestCount: 0,
              reports: failedReports,
            };
          }
        });
      })
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", relay);
  }
  if (signal?.aborted) {
    throw signal.reason instanceof Error ? signal.reason : new DOMException("检索已取消", "AbortError");
  }
  const groups = sourceTarget?.queryGroups?.length
    ? sourceTarget.queryGroups.flatMap((query) => termGroups(query.query, query.variants))
    : termGroups(q, suppliedVariants);
  /* 相关度先算出来存着，别在排序比较函数里现算——比较函数会被调 O(n log n) 次，
     几万条的时候那是几十万次分词。语种同理，判一次挂在岗位上。 */
  const scored = settled
    /* 先归一再过滤、打分和去重。放在最后只能修正展示，用户搜「腾讯」时
       原公司名是「微信」的岗位仍会在 passesFilters 这一步被错误丢掉。 */
    .flatMap((s) =>
      s.hits.map((h) => ({
        s: s.id,
        h: { ...h, company: canonicalCompanyName(h.company, h.url), lang: detectJobLang(h), jdQuality: assessJdQuality(h.jd) },
      }))
    )
    .filter((x) => passesFilters(x.h, filters))
    .map((x) => ({ ...x, score: scoreHit(x.h, groups) }));

  /* 两档留法。够用时只留「核心词全中」那一档，宁缺毋滥；不够时才放宽到部分命中。
     只掐硬门槛不行——冷门检索词会一条不剩；只放宽也不行——data scientist 会回来
     一千三百条，头几条是软件工程经理。所以按结果多少自己决定松紧。 */
  const STRONG = 60;
  /* 三条完全命中的岗位已经足够形成可信首屏；继续混入只命中一个核心词的结果，
     会让 data scientist 出现 data engineer。只有强命中不足三条时才有限放宽。 */
  const MIN_KEEP = 3;
  const keep = (rows: typeof scored) => {
    const strong = rows.filter((x) => x.score >= STRONG);
    return strong.length >= MIN_KEEP ? strong : rows.filter((x) => x.score > 0);
  };
  /* 松紧按语种各算各的。合在一起算，英文那边随手就凑够十二条强命中，于是整份从严，
     中文这边差一点的那几条被一起掐掉——中文本来就没几条，这一掐就见底了。 */
  const kept = [
    ...keep(scored.filter((x) => x.h.lang === "zh")),
    ...keep(scored.filter((x) => x.h.lang === "en")),
  ];

  /* 排序：先相关度，再中文优先（这是个中文产品，一样对得上时中文岗位排前面），
     最后按发布时间。前六十条要进模型打分，这个顺序决定那六十个名额给谁。
     「都要」那一档还会在界面上按语种分段，这里的顺序决定的是段内的先后。 */
  const zh = (h: JobHit) => (h.lang === "zh" ? 1 : 0);
  const ordered = dedupeJobHits(
    kept
      .slice()
      .sort(
        (a, b) =>
          b.score - a.score ||
          zh(b.h) - zh(a.h) ||
          (Date.parse(b.h.postedAt ?? "") || 0) - (Date.parse(a.h.postedAt ?? "") || 0)
      )
      .map((x) => x.h)
  );
  const keptIds = new Set(ordered.map((h) => h.id));
  const reportParts = settled.flatMap((run) => run.reports.map((report) => ({ report, hits: run.hits })));
  const reports = new Map<string, SourceReport>();
  for (const { report: part, hits: runHits } of reportParts) {
    const cur = reports.get(part.id);
    const keptCount = runHits.filter((hit) => {
      if (!keptIds.has(hit.id)) return false;
      if (part.groupId === "cn") return hit.source === "cn" && hit.sourceLabel === part.label;
      return hit.source === part.groupId;
    }).length;
    if (!cur) {
      reports.set(part.id, { ...part, keptCount });
      continue;
    }
    reports.set(part.id, mergeSourceReportFacts(cur, { ...part, keptCount }));
  }
  return {
    hits: ordered,
    sources: [...reports.values()],
    requestCount: settled.reduce((sum, run) => sum + run.requestCount, 0),
    continuation: settled.find((run) => run.continuation)?.continuation,
    byLang: {
      zh: ordered.filter((h) => h.lang === "zh").length,
      en: ordered.filter((h) => h.lang !== "zh").length,
    },
  };
}

/* ---- 公司招聘系统 ------------------------------------------------------------ */

export type BoardKind = "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "recruitee" | "workday";

/** 公司名转成招聘系统里的代号：小写去空格。多数公司就是这么设的。 */
export function boardToken(company: string): string {
  return company.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}
/**
 * 企业官方岗位按查询实时读取，不在 Greenroom 内维护全量岗位库。
 * 页面与对话助手都会进入 searchJobs → fromAts 这条链；后端只扫描唯一目录中当前页
 * 的已核验公司入口，并逐公司返回成功、合法零结果或失败回执。
 */
async function fromAts(
  query: string,
  signal?: AbortSignal,
  page = 1,
  location: JobLocationValue | string = "",
  cursor?: string,
  channelIds?: string[],
  suppliedVariants: string[] = [],
  suppliedQueryGroups?: Array<{ id: string; query: string; variants: string[] }>,
  sourceCursor?: string,
): Promise<SourceRun> {
  const q = query.trim();
  if (!q) return { hits: [], reports: [] };
  const queryVariants = officialQueryVariants(q, suppliedVariants);
  const queryGroups: OfficialJobQueryGroup[] = suppliedQueryGroups?.length
    ? suppliedQueryGroups.map((group) => ({ id: group.id, variants: officialQueryVariants(group.query, group.variants) }))
    : [{ id: "query", variants: queryVariants }];
  const { data: d, fetchedAt } = await hostedJson<OfficialJobDirectoryResponse>(
    "/api/job-search",
    {
      method: "POST",
      body: {
        mode: OFFICIAL_JOB_DIRECTORY_MODE,
        query: q,
        queryVariants,
        queryGroups,
        location,
        page,
        cursor,
        channelIds: channelIds?.length ? channelIds : undefined,
        sourceCursors: sourceCursor && channelIds?.length === 1 ? { [channelIds[0]]: sourceCursor } : undefined,
      },
      signal,
      attempts: 0,
    },
  );
  const rows = requiredJobItems<Record<string, unknown>>(d, "jobs", fetchedAt, [
    field("id", "id"), field("stableIdentity", "string"), field("platformId", "string"),
    field("companyId", "string"), field("channelId", "string"), field("role", "string"),
    field("company", "string"), field("url", "url"), field("applyUrl", "url"),
    field("jd", "string"), field("fetchedAt", "string"),
  ]);
  validateOptionalJobFields(rows, "jobs", fetchedAt, [
    optionalField("location", "string"), optionalField("remote", "string"), optionalField("snippet", "string"),
    optionalField("postedAt", "string"), optionalField("deadlineAt", "string"),
    optionalField("employmentType", "string"), optionalField("comp", "string"),
  ]);
  validateOptionalObjectField(d as unknown as Record<string, unknown>, "response", fetchedAt, [
    optionalField("searchedAt", "string"), optionalField("requestCount", "number"),
    optionalField("contractVersion", "string"), optionalField("page", "number"),
    optionalField("hasMore", "boolean"), optionalField("nextCursor", "string"),
  ]);
  const contractMatches = d.contractVersion === OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION;
  const requestedChannels = new Set(channelIds ?? []);
  const returnedChannels = Array.isArray(d.sources)
    ? d.sources.map((source) => source?.channelId).filter((value): value is string => typeof value === "string")
    : [];
  const receiptsMatch = contractMatches && Array.isArray(d.sources) && d.sources.length > 0
    && returnedChannels.length === d.sources.length
    && new Set(returnedChannels).size === returnedChannels.length
    && (!requestedChannels.size || (
      // The opaque directory cursor resumes only unfinished channels. Initial
      // requests require every receipt; continuations require a unique subset
      // within the original request, without decoding server-owned cursor state.
      (Boolean(cursor) || returnedChannels.length === requestedChannels.size)
      && returnedChannels.every((channelId) => requestedChannels.has(channelId))
    ));
  if (receiptsMatch) {
    rows.forEach((row, index) => {
      const source = row.source;
      const verification = row.verification;
      const sourceRefs = row.sourceRefs;
      const conflicts = row.conflicts;
      const matchedQueryIds = row.matchedQueryIds;
      const httpsUrl = (value: unknown) => {
        try { return typeof value === "string" && new URL(value).protocol === "https:"; } catch { return false; }
      };
      const validRef = (value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return false;
        const ref = value as Record<string, unknown>;
        const refSource = ref.source;
        if (typeof ref.id !== "string" || !httpsUrl(ref.url) || (ref.applyUrl !== undefined && !httpsUrl(ref.applyUrl))
          || !refSource || typeof refSource !== "object" || Array.isArray(refSource)
          || typeof (refSource as Record<string, unknown>).platformLabel !== "string") return false;
        if (ref.values === undefined) return true;
        return !!ref.values && typeof ref.values === "object" && !Array.isArray(ref.values)
          && Object.entries(ref.values as Record<string, unknown>).every(([key, value]) =>
            (["company", "role", "location", "remote", "employmentType", "comp", "postedAt", "deadlineAt", "url", "applyUrl"] as string[]).includes(key)
              && typeof value === "string");
      };
      const validConflicts = conflicts === undefined || (!!conflicts && typeof conflicts === "object" && !Array.isArray(conflicts)
        && Object.entries(conflicts as Record<string, unknown>).every(([key, value]) =>
          (["company", "role", "location", "remote", "employmentType", "comp", "postedAt", "deadlineAt", "url", "applyUrl"] as string[]).includes(key)
            && Array.isArray(value) && value.length > 1 && value.every((item) => typeof item === "string" && !!item.trim())));
      if (!source || typeof source !== "object" || Array.isArray(source)
        || typeof (source as Record<string, unknown>).platformLabel !== "string"
        || typeof (source as Record<string, unknown>).platformId !== "string"
        || typeof (source as Record<string, unknown>).companyId !== "string"
        || typeof (source as Record<string, unknown>).channelId !== "string"
        || row.channelId !== (source as Record<string, unknown>).channelId
        || !returnedChannels.includes(String(row.channelId))
        || (!!requestedChannels.size && !requestedChannels.has(String((source as Record<string, unknown>).channelId)))
        || !verification || typeof verification !== "object" || Array.isArray(verification)
        || (verification as Record<string, unknown>).platformBound !== true
        || typeof (verification as Record<string, unknown>).tenantBound !== "boolean"
        || (verification as Record<string, unknown>).companyBound !== true
        || (verification as Record<string, unknown>).detailPage !== true
        || !["open", "not-provided"].includes(String((verification as Record<string, unknown>).deadline || ""))
        || !httpsUrl(row.url) || !httpsUrl(row.applyUrl)
        || !Array.isArray(matchedQueryIds) || !matchedQueryIds.length
        || new Set(matchedQueryIds).size !== matchedQueryIds.length
        || matchedQueryIds.some((id) => typeof id !== "string" || !queryGroups.some((group) => group.id === id))
        || (sourceRefs !== undefined && (!Array.isArray(sourceRefs) || !sourceRefs.length || !sourceRefs.every(validRef)))
        || !validConflicts) {
        throw new JobSourceError({ ok: false, status: "schema-error", fetchedAt, detail: `jobs[${index}] lacks official verification evidence` });
      }
    });
  }
  const hits = (receiptsMatch ? rows : []).map((row) => {
    const j = row as unknown as OfficialJobDirectoryResponse["jobs"][number];
    return {
      id: j.id,
      source: "ats" as const,
      sourceLabel: j.source?.platformLabel || "官方招聘页",
      company: j.company,
      role: j.role,
      location: j.location || "",
      remote: j.remote,
      comp: j.comp,
      url: j.url,
      applyUrl: j.applyUrl,
      employmentType: j.employmentType,
      postedAt: j.postedAt || undefined,
      deadlineAt: j.deadlineAt,
      stableIdentity: j.stableIdentity,
      platformId: j.platformId,
      companyId: j.companyId,
      channelId: j.channelId,
      matchedQueryIds: Array.isArray(j.matchedQueryIds)
        ? j.matchedQueryIds.filter((id) => queryGroups.some((group) => group.id === id))
        : undefined,
      tags: [],
      snippet: stripHtml(j.snippet || "").slice(0, 260),
      jd: stripHtml(j.jd),
      jdQuality: assessJdQuality(j.jd),
      verification: j.verification,
      conflicts: j.conflicts,
      sourceRefs: j.sourceRefs?.map((ref) => ({
        source: "ats" as const,
        sourceLabel: ref.source.platformLabel,
        id: ref.id,
        url: ref.url,
        applyUrl: ref.applyUrl,
        values: ref.values,
      })),
    };
  });
  const searchedAt = d.searchedAt || fetchedAt;
  const validStatuses = new Set<SourceStatus>([
    "success", "zero-results", "source-insufficient", "exhausted", "partial", "stale",
    "timeout", "http-error", "network-error", "parse-error", "schema-error", "canceled",
  ]);
  const reports: SourceReport[] = receiptsMatch
    ? d.sources.map((source) => ({
        id: source.id,
        groupId: "ats",
        channelId: source.channelId,
        label: source.label,
        status: validStatuses.has(source.status as SourceStatus) ? source.status as SourceStatus : "schema-error",
        fetchedCount: source.rawCount,
        keptCount: 0,
        rawCount: source.rawCount,
        usableCount: source.returnedCount,
        filteredCount: source.matchedCount,
        completeJdCount: hits.filter((hit) => hit.channelId === source.channelId && hit.jdQuality === "complete").length,
        partialJdCount: hits.filter((hit) => hit.channelId === source.channelId && hit.jdQuality === "partial").length,
        fetchedAt: source.fetchedAt || fetchedAt,
        observedAt: fetchedAt,
        contentFetchedAt: source.fetchedAt || searchedAt,
        lastSuccessAt: source.lastSuccessAt,
        page,
        cursor: source.cursor,
        hasMore: !!source.hasMore,
        nextCursor: source.nextCursor,
        cache: d.cache ? {
          hit: !!d.cache.hit,
          storedAt: d.cache.storedAt || searchedAt,
          ageSeconds: Number.isFinite(d.cache.ageSeconds) ? d.cache.ageSeconds : undefined,
        } : undefined,
        requestCount: source.requestCount,
        adapter: source.platformId,
        detail: [source.detail, `coverage:${source.coverage}`, d.coverage ? `directory:${d.coverage.state} ${d.coverage.startedChannels}/${d.coverage.totalChannels}` : ""]
          .filter(Boolean).join(" · ") || undefined,
      }))
    : [];
  if (!reports.length) {
    reports.push({ ...sourcePageReport(
      "ats",
      "schema-error",
      0,
      page,
      false,
      contractMatches ? "official directory source receipts mismatch" : "official directory contract mismatch",
      fetchedAt,
      0,
    ), retryScope: "request" });
  }
  return {
    hits,
    reports,
    requestCount: Number.isFinite(d.requestCount) ? d.requestCount : 1,
    continuation: receiptsMatch
      ? { hasMore: !!d.hasMore, nextCursor: d.nextCursor }
      : { hasMore: false },
  };
}

/* ---- 从链接取回一个岗位 ------------------------------------------------------- */

/**
 * 贴链接就想生成，问题是招聘页面基本都不允许网页跨域读。
 * 但如果这个链接是上面那几套招聘系统的，就能换算成它们的接口地址——那几个是开放的。
 * 认不出来的链接返回 null，界面退回「请把页面内容贴过来」。
 */
export function apiUrlForJobPage(pageUrl: string): { api: string; kind: BoardKind } | null {
  let u: URL;
  try {
    u = new URL(pageUrl);
  } catch {
    return null;
  }
  const seg = u.pathname.split("/").filter(Boolean);
  const h = u.hostname.replace(/^www\./, "");

  // boards.greenhouse.io/<co>/jobs/<id> 与 job-boards.greenhouse.io/<co>/jobs/<id>
  if (/greenhouse\.io$/.test(h) && seg.length >= 3 && seg[1] === "jobs")
    return { api: `https://boards-api.greenhouse.io/v1/boards/${seg[0]}/jobs/${seg[2]}?questions=false`, kind: "greenhouse" };
  // jobs.lever.co/<co>/<uuid>
  if (h === "jobs.lever.co" && seg.length >= 2)
    return { api: `https://api.lever.co/v0/postings/${seg[0]}/${seg[1]}`, kind: "lever" };
  // jobs.ashbyhq.com/<co>/<uuid>
  if (h === "jobs.ashbyhq.com" && seg.length >= 1)
    return { api: `https://api.ashbyhq.com/posting-api/job-board/${seg[0]}?includeCompensation=true`, kind: "ashby" };
  // jobs.smartrecruiters.com/<co>/<id>
  if (h === "jobs.smartrecruiters.com" && seg.length >= 2)
    return { api: `https://api.smartrecruiters.com/v1/companies/${seg[0]}/postings/${seg[1]}`, kind: "smartrecruiters" };
  // <co>.recruitee.com/o/<slug>
  if (/\.recruitee\.com$/.test(h) && seg[0] === "o")
    return { api: `https://api.recruitee.com/c/${h.split(".")[0]}/careers/offers/${seg[1]}`, kind: "recruitee" };
  // <tenant>.wd*.myworkdayjobs.com/<locale>/<site>/job/<path>
  const jobIndex = seg.indexOf("job");
  if (/\.myworkdayjobs\.com$/.test(h) && jobIndex >= 1) {
    const tenant = h.split(".")[0];
    const site = seg[jobIndex - 1];
    const externalPath = seg.slice(jobIndex).map(encodeURIComponent).join("/");
    return {
      api: `https://${h}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}/${externalPath}`,
      kind: "workday",
    };
  }
  return null;
}

/**
 * 更常见的形态：公司把招聘系统嵌在自己的域名下，岗位 id 挂在查询参数上
 * （stripe.com/jobs/search?gh_jid=7954688）。这种链接里没有招聘系统的公司代号，
 * 但代号绝大多数就是域名的主体（stripe.com → stripe），试一下就知道。
 */
function embeddedJob(pageUrl: string): { kind: BoardKind; token: string; id: string } | null {
  let u: URL;
  try {
    u = new URL(pageUrl);
  } catch {
    return null;
  }
  const token = boardToken(u.hostname.replace(/^www\./, "").split(".").slice(-2)[0] ?? "");
  if (!token) return null;
  const gh = u.searchParams.get("gh_jid");
  if (gh) return { kind: "greenhouse", token, id: gh };
  const ashby = u.searchParams.get("ashby_jid");
  if (ashby) return { kind: "ashby", token, id: ashby };
  return null;
}

export interface FetchedJob {
  company: string;
  role: string;
  location: string;
  jd: string;
  url: string;
}

/**
 * 自有域名嵌招聘系统的那种链接：先按域名猜出公司代号，去它的招聘板里按 id 找。
 * 猜错了（代号和域名不一样）就返回 null，界面退回手动粘贴——不硬试第二遍，
 * 一个链接连打十个接口对人家的服务不礼貌，对用户也只是多等几秒还是没结果。
 */
async function fromEmbedded(pageUrl: string, signal?: AbortSignal): Promise<{ job: FetchedJob } | null> {
  const e = embeddedJob(pageUrl);
  if (!e) return null;
  if (e.kind === "greenhouse") {
    const result = await optionalJson<Record<string, unknown>>(
      `https://boards-api.greenhouse.io/v1/boards/${e.token}/jobs/${e.id}`, signal, 15_000);
    const d = result?.data;
    if (!d?.title) return null;
    const html = String(d.content ?? "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    return {
      job: {
        company: String(d.company_name ?? e.token), role: String(d.title),
        location: String((d.location as { name?: string })?.name ?? ""),
        jd: stripHtml(html), url: pageUrl,
      },
    };
  }
  const result = await optionalJson<{ jobs?: Record<string, unknown>[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${e.token}`, signal, 15_000);
  const d = result?.data;
  const j = (d?.jobs ?? []).find((x) => String(x.id) === e.id);
  if (!j) return null;
  return {
    job: {
      company: e.token, role: String(j.title ?? ""), location: String(j.location ?? ""),
      jd: stripHtml(String(j.descriptionHtml ?? j.descriptionPlain ?? "")), url: pageUrl,
    },
  };
}

/**
 * 给一批岗位补上职位全文。
 *
 * 搜索列表不强求携带完整招聘正文；实时网页搜索通常只给标题、地点、链接和短摘要。
 * 但判匹配和建机会都要读全文，所以在「进模型打分」之前只给真正会被打分的候选补全，
 * 一条一个请求，仍然读取企业公开的招聘页面或招聘系统接口。
 *
 * 拿不到的不当失败——那条岗位照旧留在列表里，只是判匹配时依据少一点。
 * 宁可少一份依据，也不能因为一次取数失败把一条真岗位从他眼前拿掉。
 */
export interface JobHydrationReceipt {
  jobId: string;
  status: "already-complete" | "success" | "partial" | "failed" | "not-attempted";
  fetchedAt: string;
  detail?: string;
}

export interface JobHydrationOutcome {
  hits: JobHit[];
  receipts: JobHydrationReceipt[];
  requestCount: number;
  unprocessedCount: number;
}

export async function hydrateJdsWithReceipts(
  hits: JobHit[],
  signal?: AbortSignal,
  maxJobs = 60,
): Promise<JobHydrationOutcome> {
  const eligible = hits.filter((h) => assessJdQuality(h.jd) !== "complete" && h.url);
  const need = eligible.slice(0, maxJobs);
  const unprocessedCount = Math.max(0, eligible.length - need.length);
  let requestCount = 0;
  const receipts: JobHydrationReceipt[] = hits
    .filter((hit) => assessJdQuality(hit.jd) === "complete")
    .map((hit) => ({ jobId: hit.id, status: "already-complete", fetchedAt: new Date().toISOString() }));
  receipts.push(...eligible.slice(maxJobs).map((hit) => ({
    jobId: hit.id,
    status: "not-attempted" as const,
    fetchedAt: new Date().toISOString(),
    detail: `hydration budget ${maxJobs} reached`,
  })));
  if (!need.length) return { hits, receipts, requestCount, unprocessedCount };
  const got = new Map<string, string>();
  const WIDTH = 12;
  for (let i = 0; i < need.length; i += WIDTH) {
    if (signal?.aborted) break;
    const batch = await Promise.all(
      need.slice(i, i + WIDTH).map(async (h) => {
        try {
          requestCount++;
          const j = await fetchJobByUrl(h.url, signal);
          if (j?.jd) {
            const quality = assessJdQuality(j.jd);
            receipts.push({ jobId: h.id, status: quality === "complete" ? "success" : "partial", fetchedAt: new Date().toISOString(), detail: quality === "partial" ? "JD is still incomplete" : undefined });
            return [h.id, j.jd] as const;
          }
          receipts.push({ jobId: h.id, status: "failed", fetchedAt: new Date().toISOString(), detail: "adapter returned no JD" });
          return null;
        } catch (error) {
          receipts.push({
            jobId: h.id,
            status: "failed",
            fetchedAt: new Date().toISOString(),
            detail: error instanceof Error ? error.message.slice(0, 120) : "unknown hydration failure",
          });
          return null;
        }
      })
    );
    for (const r of batch) if (r) got.set(r[0], r[1]);
  }
  const hydrated = hits.map((h) => {
    const jd = got.get(h.id);
    if (!jd || (h.jd && assessJdQuality(jd) === "partial" && h.jd.length >= jd.length)) return { ...h, jdQuality: assessJdQuality(h.jd) };
    const next = { ...h, jd, jdQuality: assessJdQuality(jd), snippet: h.snippet || clip(jd) };
    /* 正文回来了就重判一次语种。搜索列表可能只有标题，那一刻只能按标题判；正文
       才是判得准的那一份依据（「Senior Product Manager - 上海」配
       整篇中文正文就是这么翻案的）。判出来变了，界面上那一段跟着变，是对的。 */
    return { ...next, lang: detectJobLang(next) };
  });
  return { hits: hydrated, receipts, requestCount, unprocessedCount };
}

export async function hydrateJds(hits: JobHit[], signal?: AbortSignal): Promise<JobHit[]> {
  return (await hydrateJdsWithReceipts(hits, signal)).hits;
}

/** Moka 的单岗位页把 job id 放在 hash 里，浏览器直读 HTML 看不到动态正文。
    只把这个严格形状交给自有后端的单链接读取器；其他未知 URL 不会被转发。 */
function isMokaJobPage(pageUrl: string): boolean {
  try {
    const u = new URL(pageUrl);
    return u.protocol === "https:"
      && u.hostname === "app.mokahr.com"
      && /^\/apply\/[A-Za-z0-9_-]+\/\d+\/?$/.test(u.pathname)
      && /^#\/job\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(u.hash);
  } catch {
    return false;
  }
}

function isWorkdayJobPage(pageUrl: string): boolean {
  try {
    const u = new URL(pageUrl);
    return u.protocol === "https:" && !u.port
      && /^[a-z0-9-]+(?:\.wd\d+)?\.myworkdayjobs\.com$/i.test(u.hostname)
      && /\/(?:[a-z]{2}-[A-Z]{2}\/)?[^/]+\/job\//.test(u.pathname);
  } catch {
    return false;
  }
}

function isTencentJobPage(pageUrl: string): boolean {
  try {
    const u = new URL(pageUrl);
    return u.protocol === "https:" && u.hostname === "careers.tencent.com" && !u.port
      && u.pathname === "/jobdesc.html" && /^\d{6,24}$/.test(u.searchParams.get("postId") || "");
  } catch {
    return false;
  }
}

/** 认得出的链接就取回全文。取不到返回 null，由调用方明确报告失败而不是保存半成品。 */
export async function fetchJobByUrl(pageUrl: string, signal?: AbortSignal): Promise<FetchedJob | null> {
  if (isMokaJobPage(pageUrl) || isWorkdayJobPage(pageUrl) || isTencentJobPage(pageUrl)) {
    try {
      const { data: job } = await hostedJson<FetchedJob>(
        `/api/job-link?url=${encodeURIComponent(pageUrl)}`,
        { signal, attempts: 0 },
      );
      return job?.role && job.jd?.trim().length >= 40 ? { ...job, url: pageUrl } : null;
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
      return null;
    }
  }
  const m = apiUrlForJobPage(pageUrl) ?? (await fromEmbedded(pageUrl, signal));
  if (!m) return null;
  if ("job" in m) return m.job;
  const result = await optionalJson<Record<string, unknown>>(m.api, signal, 15_000);
  const d = result?.data;
  if (!d) return null;
  const token = new URL(pageUrl).pathname.split("/").filter(Boolean)[0] ?? "";

  if (m.kind === "greenhouse") {
    const html = String(d.content ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    return {
      company: String(d.company_name ?? token), role: String(d.title ?? ""),
      location: String((d.location as { name?: string })?.name ?? ""), jd: stripHtml(html), url: pageUrl,
    };
  }
  if (m.kind === "lever") {
    const cats = (d.categories ?? {}) as Record<string, string>;
    return {
      company: token, role: String(d.text ?? ""), location: cats.location ?? "",
      jd: stripHtml(String(d.descriptionPlain ?? d.description ?? "")), url: pageUrl,
    };
  }
  if (m.kind === "ashby") {
    // Ashby 没有单条接口，整块板子取回来再按 id 找
    const id = new URL(pageUrl).pathname.split("/").filter(Boolean)[1];
    const j = ((d.jobs as Record<string, unknown>[]) ?? []).find((x) => String(x.id) === id);
    if (!j) return null;
    return {
      company: token, role: String(j.title ?? ""), location: String(j.location ?? ""),
      jd: stripHtml(String(j.descriptionHtml ?? j.descriptionPlain ?? "")), url: pageUrl,
    };
  }
  if (m.kind === "smartrecruiters") {
    const sections = (((d.jobAd as Record<string, unknown>)?.sections ?? {}) as Record<string, { text?: string }>);
    const jd = ["companyDescription", "jobDescription", "qualifications", "additionalInformation"]
      .map((k) => stripHtml(sections[k]?.text ?? "")).filter(Boolean).join("\n\n");
    const loc = (d.location ?? {}) as Record<string, string>;
    return {
      company: String((d.company as { name?: string })?.name ?? token), role: String(d.name ?? ""),
      location: [loc.city, loc.country].filter(Boolean).join(", "), jd, url: pageUrl,
    };
  }
  if (m.kind === "workday") {
    const info = (d.jobPostingInfo ?? {}) as Record<string, unknown>;
    const hiring = (d.hiringOrganization ?? {}) as Record<string, unknown>;
    return {
      company: String(hiring.name ?? new URL(pageUrl).hostname.split(".")[0]),
      role: String(info.title ?? ""),
      location: String(info.location ?? info.locationName ?? ""),
      jd: stripHtml(String(info.jobDescription ?? "")),
      url: pageUrl,
    };
  }
  // recruitee
  const o = ((d.offer ?? d) as Record<string, unknown>);
  return {
    company: token, role: String(o.title ?? ""),
    location: [o.city, o.country].filter(Boolean).join(", "),
    jd: stripHtml(String(o.description ?? "") + "\n" + String(o.requirements ?? "")), url: pageUrl,
  };
}
