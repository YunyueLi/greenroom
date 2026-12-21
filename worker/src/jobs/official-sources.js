/*
 * 企业官方岗位目录与读取适配器。
 *
 * 这层只读取 config/job-source-catalog.json 里已核验的公司入口。用户输入只会成为
 * 搜索词，绝不会成为 host、tenant 或路径；因此它不是通用代理，也不会猜招聘系统
 * token。岗位只在查询时读取，返回给客户端后也不在 Worker 建立岗位库。
 */

export const OFFICIAL_JOB_DIRECTORY_MODE = "official-directory-v1";
export const OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION = "official-job-v7";
export const OFFICIAL_JOB_DIRECTORY_PAGE_SIZE = 8;
export const OFFICIAL_JOB_SOURCE_PAGE_SIZE = 5;

const PLATFORM_IDS = new Set([
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "workable",
  "recruitee",
  "workday",
  "personio",
]);
const ACCESS_MODES = new Set(["public-api", "public-feed", "public-page-protocol"]);
const HEALTH = new Set(["healthy", "degraded", "disabled"]);
const TRACKING_PARAM = /^(?:utm_.+|ref|referrer|source|src|campaign|trk|gh_src|lever-source|lever-origin)$/i;
const NON_JOB_PATH_PARTS = new Set(["apply", "application", "careers", "jobs", "openings", "open-roles", "positions", "roles"]);
const JOB_FACT_KEYS = ["company", "role", "location", "remote", "employmentType", "postedAt", "deadlineAt", "comp", "url", "applyUrl"];

function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isHttps(value) {
  try { return new URL(String(value || "")).protocol === "https:"; } catch { return false; }
}

function isoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)
    && Number.isFinite(Date.parse(value));
}

/** 启动与测试共用的目录完整性检查；不合格目录不能降级成“零岗位”。 */
export function validateOfficialSourceCatalog(catalog) {
  const errors = [];
  if (!isRecord(catalog) || catalog.version !== "job-source-catalog-v2") {
    return ["catalog.version must be job-source-catalog-v2"];
  }
  if (!Array.isArray(catalog.platforms) || !Array.isArray(catalog.companies)) {
    return ["catalog.platforms and catalog.companies must be arrays"];
  }
  const platformIds = new Set();
  for (const platform of catalog.platforms) {
    const prefix = `platform:${String(platform?.id || "missing")}`;
    if (!isRecord(platform) || !PLATFORM_IDS.has(platform.id)) errors.push(`${prefix}: unsupported id`);
    if (platformIds.has(platform?.id)) errors.push(`${prefix}: duplicate id`);
    platformIds.add(platform?.id);
    if (typeof platform?.label !== "string" || !platform.label.trim()) errors.push(`${prefix}: missing label`);
    if (!ACCESS_MODES.has(platform?.accessMode)) errors.push(`${prefix}: invalid accessMode`);
    if (!isoDate(platform?.verifiedAt)) errors.push(`${prefix}: invalid verifiedAt`);
    if (!HEALTH.has(platform?.health)) errors.push(`${prefix}: invalid health`);
    if (platform?.documentationUrl !== undefined && !isHttps(platform.documentationUrl)) errors.push(`${prefix}: invalid documentationUrl`);
    const caps = platform?.capabilities;
    for (const key of ["list", "detail", "applyUrl", "fullJd", "pagination"]) {
      if (!isRecord(caps) || typeof caps[key] !== "boolean") errors.push(`${prefix}: capabilities.${key} must be boolean`);
    }
    if (platform?.id === "recruitee" && !isoDate(platform?.expiresAt)) errors.push(`${prefix}: public feed expiry must be explicit`);
  }
  for (const id of PLATFORM_IDS) {
    if (!platformIds.has(id)) errors.push(`platform:${id}: missing`);
  }

  const companyIds = new Set();
  const channelIds = new Set();
  for (const company of catalog.companies) {
    const prefix = `company:${String(company?.id || "missing")}`;
    if (!isRecord(company) || typeof company.id !== "string" || !/^[a-z0-9-]+$/.test(company.id)) errors.push(`${prefix}: invalid id`);
    if (companyIds.has(company?.id)) errors.push(`${prefix}: duplicate id`);
    companyIds.add(company?.id);
    if (typeof company?.name !== "string" || !company.name.trim()) errors.push(`${prefix}: missing name`);
    if (!Array.isArray(company?.domains) || !company.domains.length) errors.push(`${prefix}: missing domains`);
    if (!isHttps(company?.officialCareerUrl)) errors.push(`${prefix}: invalid officialCareerUrl`);
    if (!Number.isFinite(company?.priority)) errors.push(`${prefix}: priority must be numeric`);
    if (!Array.isArray(company?.channels) || !company.channels.length) {
      errors.push(`${prefix}: missing channels`);
      continue;
    }
    for (const channel of company.channels) {
      const cp = `${prefix}/channel:${String(channel?.id || "missing")}`;
      if (!isRecord(channel) || typeof channel.id !== "string" || !channel.id.trim()) errors.push(`${cp}: invalid id`);
      if (channelIds.has(channel?.id)) errors.push(`${cp}: duplicate id`);
      channelIds.add(channel?.id);
      if (!platformIds.has(channel?.platformId)) errors.push(`${cp}: unknown platform`);
      if (typeof channel?.tenant !== "string" || !channel.tenant.trim()) errors.push(`${cp}: missing tenant`);
      if (channel?.platformId === "personio" && !/^[a-z0-9-]+$/.test(channel?.tenant || "")) {
        errors.push(`${cp}: invalid Personio tenant`);
      }
      if (!isoDate(channel?.verifiedAt)) errors.push(`${cp}: invalid verifiedAt`);
      if (!HEALTH.has(channel?.health)) errors.push(`${cp}: invalid health`);
      if (!isHttps(channel?.evidenceUrl)) errors.push(`${cp}: invalid evidenceUrl`);
      if (channel?.platformId === "workday") {
        if (typeof channel.host !== "string" || !channel.host.endsWith(".myworkdayjobs.com")) errors.push(`${cp}: invalid Workday host`);
        if (typeof channel.site !== "string" || !channel.site.trim()) errors.push(`${cp}: missing Workday site`);
        if (channel.host && channel.tenant && !channel.host.toLowerCase().startsWith(`${channel.tenant.toLowerCase()}.`)) {
          errors.push(`${cp}: Workday host and tenant differ`);
        }
      } else if (channel?.host || channel?.site) {
        errors.push(`${cp}: only Workday may declare host/site`);
      }
    }
  }
  /* 目录只能保存入口与健康事实，不能悄悄长成岗位镜像。 */
  const serialized = JSON.stringify(catalog);
  if (/"(?:jobs|jobCount|seen)"\s*:/.test(serialized)) errors.push("catalog must not store job rows or job counts");
  return errors;
}

export function canonicalOfficialJobUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:") return "";
    url.username = "";
    url.password = "";
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    if (!/\/(?:job|jobs|o|j)(?:\/|$)/i.test(url.pathname)) url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

function safePart(value, min = 1) {
  const part = String(value || "").trim();
  return part.length >= min && part.length <= 180 && /^[\p{L}\p{N}._-]+$/u.test(part);
}

/** 网页发现链路也复用这里的平台身份判定，避免再维护第二份平台 URL 表。 */
export function officialJobIdentity(value) {
  const href = canonicalOfficialJobUrl(value);
  if (!href) return null;
  const url = new URL(href);
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean).map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const lower = parts.map((part) => part.toLowerCase());
  let provider = "";
  let tenant = "";
  let jobId = "";
  if (/^(?:boards|job-boards)\.greenhouse\.io$/.test(host)
    && lower.length === 3 && lower[1] === "jobs" && /^\d+$/.test(parts[2])) {
    [provider, tenant, jobId] = ["greenhouse", parts[0], parts[2]];
  } else if (host === "jobs.lever.co" && parts.length === 2 && safePart(parts[1], 4)
    && !NON_JOB_PATH_PARTS.has(lower[1])) {
    [provider, tenant, jobId] = ["lever", parts[0], parts[1]];
  } else if (host === "jobs.ashbyhq.com" && parts.length === 2 && safePart(parts[1], 4)
    && !NON_JOB_PATH_PARTS.has(lower[1])) {
    [provider, tenant, jobId] = ["ashby", parts[0], parts[1]];
  } else if (host === "jobs.smartrecruiters.com" && parts.length >= 2 && parts.length <= 3 && safePart(parts[1], 4)) {
    [provider, tenant, jobId] = ["smartrecruiters", parts[0], parts[1]];
  } else if (/\.recruitee\.com$/.test(host) && lower.length === 2 && lower[0] === "o" && safePart(parts[1], 4)) {
    [provider, tenant, jobId] = ["recruitee", host.split(".")[0], parts[1]];
  } else if (/\.myworkdayjobs\.com$/.test(host)) {
    const jobIndex = lower.indexOf("job");
    const candidate = parts.at(-1) || "";
    if (jobIndex >= 1 && jobIndex < parts.length - 1 && safePart(candidate, 4)) {
      [provider, tenant, jobId] = ["workday", host.split(".")[0], candidate];
    }
  } else if (host === "apply.workable.com" && lower.length === 3 && lower[1] === "j" && safePart(parts[2], 4)) {
    [provider, tenant, jobId] = ["workable", parts[0], parts[2]];
  } else if (/^[a-z0-9-]+\.jobs\.personio\.de$/.test(host)
    && lower.length === 2 && lower[0] === "job" && /^\d+$/.test(parts[1])) {
    [provider, tenant, jobId] = ["personio", host.split(".")[0], parts[1]];
  }
  return provider ? { href, provider, tenant, jobId } : null;
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanText(value, limit = 60_000) {
  return decodeEntities(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|li|div|h[1-6]|section)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, limit);
}

function text(value, limit = 500) {
  return cleanText(value, limit).replace(/\s+/g, " ").trim();
}

function normalized(value) {
  return text(value, 500).normalize("NFKC").toLowerCase();
}

function queryTerms(value) {
  const input = normalized(value);
  if (!input) return [];
  if (/\p{Script=Han}/u.test(input)) return [input.replace(/\s+/g, "")];
  return input.split(/[^a-z0-9+#]+/).filter((part) => part.length >= 2);
}

function tokenMatches(left, right) {
  if (left === right) return true;
  if (left.length < 4 || right.length < 4) return false;
  return left === `${right}s` || right === `${left}s`;
}

function findOrderedTerms(haystack, needles) {
  let cursor = 0;
  for (const needle of needles) {
    const index = haystack.findIndex((token, offset) => offset >= cursor && tokenMatches(token, needle));
    if (index < 0) return false;
    cursor = index + 1;
  }
  return true;
}

function withoutCompanyIdentity(terms, company) {
  const identities = [company.name, ...(company.aliases || []), ...(company.domains || [])]
    .map(queryTerms)
    .filter((parts) => parts.length && parts.every((part) => !/\p{Script=Han}/u.test(part)))
    .sort((a, b) => b.length - a.length);
  for (const identity of identities) {
    for (let start = 0; start <= terms.length - identity.length; start += 1) {
      if (identity.every((part, offset) => tokenMatches(terms[start + offset], part))) {
        return [...terms.slice(0, start), ...terms.slice(start + identity.length)];
      }
    }
  }
  return terms;
}

function matchesQuery(role, company, variants) {
  const roleText = normalized(role);
  const compactHay = normalized(`${role} ${company.name}`).replace(/\s+/g, "");
  const roleTokens = queryTerms(roleText);
  return variants.some((variant) => {
    const terms = queryTerms(variant);
    if (!terms.length) return false;
    if (terms.some((term) => /\p{Script=Han}/u.test(term))) {
      return terms.every((term) => compactHay.includes(term));
    }
    const roleTerms = withoutCompanyIdentity(terms, company);
    return !roleTerms.length || findOrderedTerms(roleTokens, roleTerms);
  });
}

function normalizeQueryGroups(queryGroups, queryVariants) {
  const raw = Array.isArray(queryGroups) && queryGroups.length
    ? queryGroups
    : [{ id: "query", variants: Array.isArray(queryVariants) ? queryVariants : [queryVariants] }];
  const groups = [];
  const seen = new Set();
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = text(item.id, 120);
    const variants = [...new Set((Array.isArray(item.variants) ? item.variants : [])
      .map((value) => text(value, 160)).filter(Boolean))].slice(0, 4);
    if (!id || !variants.length || seen.has(id)) continue;
    seen.add(id);
    groups.push({ id, variants });
  }
  return groups;
}

function matchedQueryIds(role, company, queryGroups) {
  return queryGroups.filter((group) => matchesQuery(role, company, group.variants)).map((group) => group.id);
}

function upstreamSearchQuery(variants) {
  return variants.find((variant) => variant && !/\p{Script=Han}/u.test(variant))
    || variants.find(Boolean)
    || "";
}

function matchesLocation(value, remote, location) {
  if (!location) return true;
  const hay = normalized(`${locationName(value)} ${remote === true ? "remote 远程" : remote || ""}`);
  if (!hay) return false;
  if (typeof location === "string") {
    const needle = normalized(location);
    return !needle || hay.includes(needle);
  }
  if (!isRecord(location)) return true;
  const terms = [...new Set([
    ...(Array.isArray(location.matchTerms) ? location.matchTerms : []),
    location.cityName,
    location.regionName,
    location.countryName,
    location.cityCode,
    location.regionCode,
    location.countryCode,
  ].map(normalized).filter(Boolean))];
  if (!terms.length) return true;
  const tokens = new Set(hay.split(/[^\p{L}\p{N}+#]+/u).filter(Boolean));
  const matching = terms.filter((term) => /^[a-z0-9]{1,3}$/i.test(term) ? tokens.has(term) : hay.includes(term));
  const territoryOnly = location.scope === "country"
    && String(location.countryCode || "").toUpperCase() === "CN"
    && /香港|hong\s*kong|澳门|macao|macau|台湾|taiwan/i.test(hay)
    && !matching.some((term) => ![normalized(location.countryCode), normalized(location.countryName), "中国", "china"].includes(term));
  return matching.length > 0 && !territoryOnly;
}

function companyMentions(company, variants) {
  const identities = [company.name, ...(company.aliases || []), ...(company.domains || [])]
    .map(normalized).filter(Boolean);
  return variants.some((variant) => {
    const q = normalized(variant);
    return identities.some((identity) => q.includes(identity)
      || (q.length >= 4 && identity.length >= 5 && identity.includes(q)));
  });
}

function asIso(value) {
  if (!value) return undefined;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function asDeadlineIso(value) {
  if (!value) return undefined;
  const raw = String(value).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? Date.parse(`${raw}T23:59:59.999Z`)
    : Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function salaryText(value) {
  if (!value) return undefined;
  if (typeof value === "string") return text(value, 240) || undefined;
  if (!isRecord(value)) return undefined;
  if (typeof value.compensationTierSummary === "string") return text(value.compensationTierSummary, 240) || undefined;
  const min = Number(value.min ?? value.minValue);
  const max = Number(value.max ?? value.maxValue);
  if (!Number.isFinite(min) && !Number.isFinite(max)) return undefined;
  return [value.currency || value.currencyCode, Number.isFinite(min) ? min : "", Number.isFinite(max) ? `–${max}` : "", value.period || value.interval]
    .filter((part) => part !== "").join(" ").trim() || undefined;
}

function stablePart(value) {
  return normalized(value).replace(/[^\p{L}\p{N}._-]+/gu, "").slice(0, 180);
}

function sourceCursor(offset = 0, matchOffset = 0) {
  return `s1.${Math.max(0, Math.floor(offset))}.${Math.max(0, Math.floor(matchOffset))}`;
}

function parseSourceCursor(value) {
  if (!value) return { offset: 0, matchOffset: 0 };
  const match = /^s1\.(\d{1,7})\.(\d{1,3})$/.exec(String(value));
  if (!match) throw new SourceReadError("schema-error", "invalid source cursor");
  return { offset: Number(match[1]), matchOffset: Number(match[2]) };
}

function listPage(rows, cursor) {
  const { offset } = parseSourceCursor(cursor);
  const selected = rows.slice(offset, offset + OFFICIAL_JOB_SOURCE_PAGE_SIZE);
  const nextOffset = offset + selected.length;
  const hasMore = nextOffset < rows.length;
  return { selected, hasMore, nextCursor: hasMore ? sourceCursor(nextOffset) : undefined };
}

function upstreamPage(rows, cursor, total, upstreamCount, pageLimit) {
  const state = parseSourceCursor(cursor);
  const matched = rows;
  const selected = matched.slice(state.matchOffset, state.matchOffset + OFFICIAL_JOB_SOURCE_PAGE_SIZE);
  const nextMatchOffset = state.matchOffset + selected.length;
  if (nextMatchOffset < matched.length) {
    return { selected, hasMore: true, nextCursor: sourceCursor(state.offset, nextMatchOffset), offset: state.offset };
  }
  const consumed = Math.max(0, upstreamCount);
  const nextOffset = state.offset + consumed;
  const hasUpstreamMore = Number.isFinite(total) ? nextOffset < total : upstreamCount >= pageLimit;
  return {
    selected,
    hasMore: hasUpstreamMore,
    nextCursor: hasUpstreamMore ? sourceCursor(nextOffset, 0) : undefined,
    offset: state.offset,
  };
}

function deadlineExpired(value, fetchedAt) {
  if (!value) return false;
  const raw = String(value);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? Date.parse(`${raw}T23:59:59.999Z`)
    : Date.parse(raw);
  return Number.isFinite(parsed) && parsed < Date.parse(fetchedAt);
}

function jobIdentityMatchesSource(identity, rawId) {
  if (!identity) return false;
  if (identity.provider === "employer") return true;
  const expected = stablePart(rawId);
  const actual = stablePart(identity.jobId);
  if (!expected || !actual) return false;
  if (identity.provider === "smartrecruiters") {
    return actual === expected || actual.startsWith(`${expected}-`);
  }
  if (identity.provider === "workday") {
    return actual === expected || actual.endsWith(`_${expected}`);
  }
  return actual === expected;
}

function officialCompanyDetailIdentity(value, company, rawId) {
  const href = canonicalOfficialJobUrl(value);
  if (!href) return null;
  const url = new URL(href);
  const host = url.hostname.replace(/^www\./, "");
  const companyBound = (company.domains || []).some((domain) => {
    const normalizedDomain = String(domain).toLowerCase().replace(/^www\./, "");
    return host === normalizedDomain || host.endsWith(`.${normalizedDomain}`);
  });
  if (!companyBound) return null;
  let hay;
  try {
    hay = decodeURIComponent(`${url.pathname}${url.search}`).toLowerCase();
  } catch {
    return false;
  }
  const id = String(rawId || "").toLowerCase();
  return /(?:^|\/)(?:job|jobs|careers|positions)(?:\/|$)/i.test(url.pathname)
    && (!id || hay.includes(id)) ? { href, provider: "employer", tenant: company.id, jobId: id } : null;
}

function jobUrlBinding(value, platform, channel, company, rawId) {
  const identity = officialJobIdentity(value) || officialCompanyDetailIdentity(value, company, rawId);
  if (!identity) return null;
  if (identity.provider === "employer") return identity;
  return identity.provider === platform.id
    && normalized(identity.tenant) === normalized(channel.tenant)
    && jobIdentityMatchesSource(identity, rawId) ? identity : null;
}

/* Workable 的公开账户接口只列已发布岗位，响应的 name + shortcode 绑定账户与单岗。
   /j/{shortcode} 是官方短链接，但离开这份账户响应不能推断 tenant，因此不扩展
   officialJobIdentity。接口及短链接契约：Workable Help article 115012771647，
   2026-09-08 核验；固定响应形态见 workable-ndax-public-account.json 回归 fixture。 */
function workableAccountJobIdentity(value, platform, channel, company, accountName, rawId, application = false) {
  if (platform.id !== "workable" || typeof accountName !== "string" || !accountName.trim()
    || ![company.name, ...(company.aliases || [])].some((name) => normalized(name) === normalized(accountName))
    || typeof rawId !== "string" || !/^[a-z0-9]{4,180}$/i.test(rawId)) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "https://apply.workable.com" || url.username || url.password || url.hash) return null;
    const match = /^\/(?:([^/]+)\/)?j\/([a-z0-9]{4,180})(\/apply)?\/?$/i.exec(url.pathname);
    if (!match || (!application && match[3]) || (match[1] && normalized(match[1]) !== normalized(channel.tenant))
      || stablePart(match[2]) !== stablePart(rawId)) return null;
    return { href: canonicalOfficialJobUrl(value), provider: "workable", tenant: channel.tenant, jobId: rawId };
  } catch {
    return null;
  }
}

function applyUrlMatchesJob(applyUrl, jobIdentity, platform, channel, company, rawId, workableAccountName) {
  const canonical = canonicalOfficialJobUrl(applyUrl);
  if (!canonical) return false;
  const application = new URL(canonical);
  const job = new URL(jobIdentity.href);
  if (application.origin === job.origin
    && (application.pathname === job.pathname || application.pathname.startsWith(`${job.pathname.replace(/\/$/, "")}/`))) return true;
  const identity = jobUrlBinding(canonical, platform, channel, company, rawId)
    || workableAccountJobIdentity(canonical, platform, channel, company, workableAccountName, rawId, true);
  return !!identity && identity.jobId === jobIdentity.jobId;
}

function jobFact({ platform, channel, company, rawId, role, location, remote, employmentType, postedAt, deadlineAt, compensation, jobUrl, applyUrl, jd, fetchedAt, workableAccountName }) {
  const sourceId = stablePart(rawId);
  const boundIdentity = jobUrlBinding(jobUrl, platform, channel, company, rawId)
    || workableAccountJobIdentity(jobUrl, platform, channel, company, workableAccountName, rawId);
  const canonicalUrl = boundIdentity?.href || "";
  const canonicalApplyUrl = canonicalOfficialJobUrl(applyUrl || jobUrl);
  const description = cleanText(jd);
  const parsedDeadline = asDeadlineIso(deadlineAt);
  if (!sourceId || !text(role, 180) || !canonicalUrl || !canonicalApplyUrl || description.length < 40
    || (deadlineAt && !parsedDeadline)
    || !applyUrlMatchesJob(canonicalApplyUrl, boundIdentity, platform, channel, company, rawId, workableAccountName)
    || deadlineExpired(parsedDeadline, fetchedAt)) return null;
  const stableIdentity = `${platform.id}:${stablePart(channel.tenant)}:${sourceId}`;
  const source = {
    platformId: platform.id,
    platformLabel: platform.label,
    companyId: company.id,
    channelId: channel.id,
    accessMode: platform.accessMode,
    verifiedAt: channel.verifiedAt,
  };
  const fact = {
    id: `ats:${stableIdentity}`,
    stableIdentity,
    platformId: platform.id,
    companyId: company.id,
    channelId: channel.id,
    company: company.name,
    role: text(role, 180),
    location: text(location, 240),
    remote: remote === true ? "Remote" : typeof remote === "string" ? text(remote, 80) : undefined,
    employmentType: text(employmentType, 100) || undefined,
    postedAt: asIso(postedAt),
    deadlineAt: parsedDeadline,
    comp: salaryText(compensation),
    url: canonicalUrl,
    applyUrl: canonicalApplyUrl,
    jd: description,
    snippet: text(description, 320),
    fetchedAt,
    source,
    verification: {
      platformBound: true,
      tenantBound: boundIdentity.provider !== "employer",
      companyBound: true,
      detailPage: true,
      deadline: parsedDeadline ? "open" : "not-provided",
    },
  };
  return {
    ...fact,
    sourceRefs: [{
      id: fact.id,
      url: fact.url,
      applyUrl: fact.applyUrl,
      source,
      values: Object.fromEntries(JOB_FACT_KEYS.flatMap((key) => fact[key] ? [[key, String(fact[key])]] : [])),
    }],
  };
}

class SourceReadError extends Error {
  constructor(status, detail, requestCount = 0) {
    super(detail || status);
    this.status = status;
    this.detail = detail;
    this.requestCount = requestCount;
  }
}

async function jsonRequest(fetcher, url, init, timeoutMs, parentSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const relay = () => controller.abort();
  if (parentSignal?.aborted) controller.abort();
  else parentSignal?.addEventListener("abort", relay, { once: true });
  try {
    let response;
    try {
      response = await fetcher(url, { ...init, signal: controller.signal, headers: { Accept: "application/json", ...(init?.headers || {}) } });
    } catch (error) {
      if (parentSignal?.aborted) throw new SourceReadError("canceled", "request canceled", 1);
      if (timedOut) throw new SourceReadError("timeout", "upstream timeout", 1);
      throw new SourceReadError("network-error", text(error?.message, 120) || "network error", 1);
    }
    if (!response.ok) throw new SourceReadError("http-error", `HTTP ${response.status}`, 1);
    try { return { data: await response.json(), requestCount: 1 }; }
    catch { throw new SourceReadError("parse-error", "invalid JSON", 1); }
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", relay);
  }
}

async function textRequest(fetcher, url, init, timeoutMs, parentSignal, maxBytes = 5_000_000) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const relay = () => controller.abort();
  if (parentSignal?.aborted) controller.abort();
  else parentSignal?.addEventListener("abort", relay, { once: true });
  try {
    let requestCount = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response;
      try {
        requestCount += 1;
        response = await fetcher(url, {
          ...init,
          signal: controller.signal,
          headers: { Accept: "application/xml, text/xml;q=0.9", ...(init?.headers || {}) },
        });
      } catch (error) {
        if (parentSignal?.aborted) throw new SourceReadError("canceled", "request canceled", requestCount);
        if (timedOut) throw new SourceReadError("timeout", "upstream timeout", requestCount);
        throw new SourceReadError("network-error", text(error?.message, 120) || "network error", requestCount);
      }
      if (response.status === 429 && attempt === 0) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const backoffMs = Number.isFinite(retryAfter)
          ? Math.max(250, Math.min(2_000, retryAfter * 1_000))
          : 500;
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        if (parentSignal?.aborted) throw new SourceReadError("canceled", "request canceled", requestCount);
        if (timedOut) throw new SourceReadError("timeout", "upstream timeout", requestCount);
        continue;
      }
      if (!response.ok) throw new SourceReadError("http-error", `HTTP ${response.status}`, requestCount);
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > maxBytes) throw new SourceReadError("schema-error", "XML feed exceeds size limit", requestCount);
      const data = await response.text();
      if (data.length > maxBytes) throw new SourceReadError("schema-error", "XML feed exceeds size limit", requestCount);
      return { data, requestCount };
    }
    throw new SourceReadError("http-error", "HTTP 429", requestCount);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", relay);
  }
}

function requireArray(value, path) {
  if (!Array.isArray(value)) throw new SourceReadError("schema-error", `${path} must be an array`);
  return value.filter(isRecord);
}

function locationName(value) {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return "";
  return value.fullLocation || value.name || [value.city, value.region, value.country].filter(Boolean).join(", ");
}

function sourceResult(platform, company, channel, fetchedAt, status, rawCount, matchedCount, returnedCount, requestCount, detail, hasMore = false, nextCursor) {
  return {
    id: `ats:${company.id}:${channel.id}`,
    platformId: platform.id,
    companyId: company.id,
    channelId: channel.id,
    label: `${company.name} · ${platform.label}`,
    status,
    rawCount,
    matchedCount,
    returnedCount,
    requestCount,
    fetchedAt,
    lastSuccessAt: ["success", "zero-results"].includes(status) ? fetchedAt : undefined,
    coverage: hasMore ? "continuable" : "complete",
    hasMore,
    nextCursor,
    detail,
  };
}

async function readGreenhouse(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor } = context;
  const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(channel.tenant)}`;
  const list = await request(`${base}/jobs`);
  const rows = requireArray(list.jobs, "jobs");
  const matching = rows.filter((row) => matchesQuery(row.title, company, variants)
    && matchesLocation(row.location, /remote/i.test(locationName(row.location)), location));
  const page = listPage(matching, cursor);
  const details = await Promise.allSettled(page.selected.map((row) => request(`${base}/jobs/${encodeURIComponent(row.id)}?questions=false`)));
  const jobs = details.flatMap((result) => {
    if (result.status !== "fulfilled") return [];
    const row = result.value;
    const job = jobFact({
      platform, channel, company, rawId: row.id, role: row.title,
      location: locationName(row.location), remote: /remote/i.test(locationName(row.location)),
      postedAt: row.first_published, deadlineAt: row.application_deadline,
      jobUrl: row.absolute_url, applyUrl: row.absolute_url, jd: row.content, fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: rows.length, matchedCount: matching.length, detailFailures: details.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

async function readLever(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor } = context;
  const state = parseSourceCursor(cursor);
  const limit = 100;
  const rows = requireArray(await request(`https://api.lever.co/v0/postings/${encodeURIComponent(channel.tenant)}?mode=json&limit=${limit}&skip=${state.offset}`), "postings");
  const matching = rows.filter((row) => matchesQuery(row.text, company, variants)
    && matchesLocation(row.categories?.location || row.categories?.allLocations?.join(", "), row.workplaceType, location));
  const page = upstreamPage(matching, cursor, undefined, rows.length, limit);
  const jobs = page.selected.flatMap((row) => {
    const sections = [row.descriptionPlain, ...(Array.isArray(row.lists) ? row.lists.map((item) => item?.content) : []), row.additionalPlain];
    const job = jobFact({
      platform, channel, company, rawId: row.id, role: row.text,
      location: locationName(row.categories?.location || row.categories?.allLocations?.join(", ")),
      remote: row.workplaceType, employmentType: row.categories?.commitment,
      postedAt: Number.isFinite(row.createdAt) ? new Date(row.createdAt).toISOString() : undefined,
      compensation: row.salaryRange, jobUrl: row.hostedUrl, applyUrl: row.applyUrl,
      jd: sections.filter(Boolean).join("\n\n"), fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: rows.length, matchedCount: matching.length, detailFailures: page.selected.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

async function readAshby(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor } = context;
  const payload = await request(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(channel.tenant)}?includeCompensation=true`);
  const rows = requireArray(payload.jobs, "jobs").filter((row) => row.isListed !== false);
  const matching = rows.filter((row) => matchesQuery(row.title, company, variants)
    && matchesLocation(row.location || row.address?.postalAddress, row.isRemote === true ? true : row.workplaceType, location));
  const page = listPage(matching, cursor);
  const jobs = page.selected.flatMap((row) => {
    const job = jobFact({
      platform, channel, company, rawId: row.id, role: row.title,
      location: locationName(row.location || row.address?.postalAddress), remote: row.isRemote === true ? true : row.workplaceType,
      employmentType: row.employmentType, postedAt: row.publishedAt,
      deadlineAt: row.deadlineAt || row.applicationDeadline || row.closeAt, compensation: row.compensation,
      jobUrl: row.jobUrl, applyUrl: row.applyUrl, jd: row.descriptionHtml || row.descriptionPlain, fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: rows.length, matchedCount: matching.length, detailFailures: page.selected.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

async function readSmartRecruiters(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor, upstreamQuery } = context;
  const state = parseSourceCursor(cursor);
  const query = upstreamQuery ?? upstreamSearchQuery(variants);
  const limit = 100;
  const payload = await request(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(channel.tenant)}/postings?limit=${limit}&offset=${state.offset}&q=${encodeURIComponent(query)}`);
  const rows = requireArray(payload.content, "content");
  const matching = rows.filter((row) => matchesQuery(row.name, company, variants)
    && matchesLocation(row.location, row.location?.remote ? true : row.location?.hybrid ? "Hybrid" : undefined, location));
  const page = upstreamPage(matching, cursor, Number(payload.totalFound), rows.length, limit);
  const details = await Promise.allSettled(page.selected.map((row) => request(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(channel.tenant)}/postings/${encodeURIComponent(row.id)}`)));
  const jobs = details.flatMap((result) => {
    if (result.status !== "fulfilled") return [];
    const row = result.value;
    if (row.active === false || row.visibility && row.visibility !== "PUBLIC") return [];
    const sections = Object.values(row.jobAd?.sections || {}).flatMap((section) => isRecord(section) ? [section.title, section.text] : []);
    const job = jobFact({
      platform, channel, company, rawId: row.id, role: row.name,
      location: locationName(row.location), remote: row.location?.remote ? true : row.location?.hybrid ? "Hybrid" : undefined,
      employmentType: row.typeOfEmployment?.label, postedAt: row.releasedDate,
      deadlineAt: row.expirationDate || row.applicationDeadline,
      jobUrl: row.postingUrl, applyUrl: row.applyUrl, jd: sections.join("\n\n"), fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: Number.isFinite(payload.totalFound) ? payload.totalFound : rows.length, matchedCount: matching.length, detailFailures: details.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

async function readWorkable(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor } = context;
  const payload = await request(`https://www.workable.com/api/accounts/${encodeURIComponent(channel.tenant)}?details=true`);
  const rows = requireArray(payload.jobs, "jobs");
  if (typeof payload.name !== "string" || !payload.name.trim()
    || ![company.name, ...(company.aliases || [])].some((name) => normalized(name) === normalized(payload.name))) {
    throw new SourceReadError("schema-error", "catalog company differs from Workable account");
  }
  // 此公开接口的 state 是地区（如 Alberta），不是 SPI /jobs 的发布状态。
  // 公开列表是发布证据；若上游仍明确给出非公开状态，不得把它当作地区放行。
  const matching = rows.filter((row) => !["draft", "closed", "archived"].includes(normalized(row.state)) && row.confidential !== true
    && matchesQuery(row.title, company, variants)
    && matchesLocation(row.locations?.map(locationName).filter(Boolean).join("; ") || [row.city, row.state, row.country].filter(Boolean).join(", "), row.telecommuting, location));
  const page = listPage(matching, cursor);
  const jobs = page.selected.flatMap((row) => {
    const jobUrls = [row.shortlink, row.url].filter((value) => value !== undefined && value !== null && value !== "");
    if (!jobUrls.length || jobUrls.some((url) => !workableAccountJobIdentity(url, platform, channel, company, payload.name, row.shortcode))
      || (row.application_url !== undefined && row.application_url !== null && row.application_url !== ""
        && !workableAccountJobIdentity(row.application_url, platform, channel, company, payload.name, row.shortcode, true))) return [];
    const job = jobFact({
      platform, channel, company, rawId: row.shortcode, role: row.title, workableAccountName: payload.name,
      location: row.locations?.map(locationName).filter(Boolean).join("; ") || [row.city, row.state, row.country].filter(Boolean).join(", "),
      remote: row.telecommuting === true, employmentType: row.employment_type,
      postedAt: row.published_on || row.created_at, deadlineAt: row.application_deadline || row.expires_at,
      compensation: row.salary,
      jobUrl: row.shortlink || row.url, applyUrl: row.application_url, jd: row.description, fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: rows.length, matchedCount: matching.length, detailFailures: page.selected.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

async function readRecruitee(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor } = context;
  const payload = await request(`https://${encodeURIComponent(channel.tenant)}.recruitee.com/api/offers/`);
  const rows = requireArray(payload.offers, "offers").filter((row) => !row.status || row.status === "published");
  const matching = rows.filter((row) => matchesQuery(row.title || row.translations?.en?.title, company, variants)
    && matchesLocation(row.location, row.remote ? true : row.hybrid ? "Hybrid" : undefined, location));
  const page = listPage(matching, cursor);
  const jobs = page.selected.flatMap((row) => {
    const translated = row.translations?.en || {};
    const job = jobFact({
      platform, channel, company,
      rawId: row.slug || officialJobIdentity(row.careers_url)?.jobId || row.guid || row.id,
      role: row.title || translated.title, location: row.location,
      remote: row.remote ? true : row.hybrid ? "Hybrid" : undefined,
      employmentType: row.employment_type_code, postedAt: row.published_at, deadlineAt: row.close_at,
      compensation: row.salary, jobUrl: row.careers_url,
      applyUrl: row.careers_apply_url || row.careers_url,
      jd: [row.description || translated.description, row.requirements || translated.requirements].filter(Boolean).join("\n\n"), fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: rows.length, matchedCount: matching.length, detailFailures: page.selected.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

async function readWorkday(context) {
  const { request, platform, company, channel, variants, location, fetchedAt, cursor, upstreamQuery } = context;
  const state = parseSourceCursor(cursor);
  const base = `https://${channel.host}/wday/cxs/${encodeURIComponent(channel.tenant)}/${encodeURIComponent(channel.site)}`;
  const limit = 20;
  const payload = await request(`${base}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appliedFacets: {}, limit, offset: state.offset, searchText: upstreamQuery ?? upstreamSearchQuery(variants) }),
  });
  const rows = requireArray(payload.jobPostings, "jobPostings");
  const matching = rows.filter((row) => matchesQuery(row.title, company, variants)
    && matchesLocation(row.locationsText || row.location, row.remoteType, location));
  const page = upstreamPage(matching, cursor, Number(payload.total), rows.length, limit);
  const details = await Promise.allSettled(page.selected.map((row) => request(`${base}${String(row.externalPath || "")}`)));
  const jobs = details.flatMap((result, index) => {
    if (result.status !== "fulfilled") return [];
    const info = result.value.jobPostingInfo;
    if (!isRecord(info) || info.canApply === false || info.posted === false) return [];
    const externalPath = page.selected[index]?.externalPath;
    const jobUrl = info.externalUrl || (externalPath ? `https://${channel.host}/${channel.site}${externalPath}` : "");
    const job = jobFact({
      platform, channel, company, rawId: info.jobReqId || info.jobPostingId || info.id,
      role: info.title, location: info.location || info.jobRequisitionLocation?.descriptor,
      employmentType: info.timeType, postedAt: info.startDate,
      deadlineAt: info.endDate || info.applicationDeadline,
      jobUrl, applyUrl: jobUrl, jd: info.jobDescription, fetchedAt,
    });
    return job ? [job] : [];
  });
  return { jobs, rawCount: Number.isFinite(payload.total) ? payload.total : rows.length, matchedCount: matching.length, detailFailures: details.length - jobs.length, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

function xmlTag(block, tag) {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  if (!match) return "";
  return decodeEntities(match[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")).trim();
}

function personioDescription(block) {
  const container = xmlTag(block, "jobDescriptions");
  const sections = [...container.matchAll(/<jobDescription(?:\s[^>]*)?>([\s\S]*?)<\/jobDescription>/gi)]
    .map((match) => [text(xmlTag(match[1], "name"), 180), cleanText(xmlTag(match[1], "value"))].filter(Boolean).join("\n"))
    .filter(Boolean);
  return sections.join("\n\n");
}

async function readPersonio(context) {
  const { requestText, platform, company, channel, variants, location, fetchedAt, cursor } = context;
  const xml = await requestText(`https://${encodeURIComponent(channel.tenant)}.jobs.personio.de/xml?language=en`);
  if (!/^\s*<\?xml[\s\S]*<workzag-jobs(?:\s|>)/i.test(xml)) {
    throw new SourceReadError("schema-error", "invalid Personio XML feed");
  }
  const rows = [...xml.matchAll(/<position(?:\s[^>]*)?>([\s\S]*?)<\/position>/gi)].map((match) => match[1]);
  const matching = rows.filter((row) => matchesQuery(xmlTag(row, "name"), company, variants)
    && matchesLocation(xmlTag(row, "office"), /remote/i.test(xmlTag(row, "office")), location));
  const page = listPage(matching, cursor);
  const jobs = page.selected.flatMap((row) => {
    const id = xmlTag(row, "id");
    const office = xmlTag(row, "office");
    const jobUrl = `https://${channel.tenant}.jobs.personio.de/job/${encodeURIComponent(id)}`;
    const employmentType = [xmlTag(row, "employmentType"), xmlTag(row, "schedule")].filter(Boolean).join(" · ");
    const job = jobFact({
      platform, channel, company, rawId: id, role: xmlTag(row, "name"), location: office,
      remote: /remote/i.test(office), employmentType, postedAt: xmlTag(row, "createdAt"),
      jobUrl, applyUrl: jobUrl, jd: personioDescription(row), fetchedAt,
    });
    return job ? [job] : [];
  });
  return {
    jobs,
    rawCount: rows.length,
    matchedCount: matching.length,
    detailFailures: page.selected.length - jobs.length,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
  };
}

const READERS = {
  greenhouse: readGreenhouse,
  lever: readLever,
  ashby: readAshby,
  smartrecruiters: readSmartRecruiters,
  workable: readWorkable,
  recruitee: readRecruitee,
  workday: readWorkday,
  personio: readPersonio,
};

/** 单个公司官方入口读取；暴露出来供无网络夹具验证各类协议。 */
export async function readOfficialSource({ platform, company, channel, queryVariants, queryGroups, location, cursor, fetcher = fetch, signal, timeoutMs = 9_000, now = () => new Date() }) {
  const fetchedAt = now().toISOString();
  const groups = normalizeQueryGroups(queryGroups, queryVariants);
  const variants = [...new Set(groups.flatMap((group) => group.variants))];
  let requestCount = 0;
  const request = async (url, init) => {
    try {
      const result = await jsonRequest(fetcher, url, init, timeoutMs, signal);
      requestCount += result.requestCount;
      return result.data;
    } catch (error) {
      requestCount += error instanceof SourceReadError ? error.requestCount : 0;
      throw error;
    }
  };
  const requestText = async (url, init) => {
    try {
      const result = await textRequest(fetcher, url, init, timeoutMs, signal);
      requestCount += result.requestCount;
      return result.data;
    } catch (error) {
      requestCount += error instanceof SourceReadError ? error.requestCount : 0;
      throw error;
    }
  };
  try {
    const reader = READERS[platform.id];
    if (!reader) throw new SourceReadError("schema-error", "unsupported platform");
    if (!groups.length) throw new SourceReadError("schema-error", "missing query groups");
    /* 多目标时必须读取公开列表再本地匹配，不能把第一个目标塞进上游 q 参数后
       假装其余目标也被搜索过。单目标仍保留供应商侧查询优化。 */
    const upstreamQuery = groups.length === 1 ? upstreamSearchQuery(variants) : "";
    const out = await reader({ request, requestText, platform, company, channel, variants, queryGroups: groups, upstreamQuery, location, cursor, fetchedAt });
    const jobs = out.jobs.map((job) => ({
      ...job,
      matchedQueryIds: matchedQueryIds(job.role, company, groups),
    })).filter((job) => job.matchedQueryIds.length > 0);
    const status = out.detailFailures > 0
      ? jobs.length ? "partial" : "source-insufficient"
      : jobs.length ? "success" : "zero-results";
    return {
      jobs,
      source: { ...sourceResult(platform, company, channel, fetchedAt, status, out.rawCount, out.matchedCount, jobs.length, requestCount,
        out.detailFailures ? `${out.detailFailures} matching job details were unavailable or failed verification` : undefined,
        !!out.hasMore, out.nextCursor), cursor: cursor || undefined },
    };
  } catch (error) {
    const failure = error instanceof SourceReadError ? error : new SourceReadError("network-error", text(error?.message, 120));
    return {
      jobs: [],
      source: {
        ...sourceResult(platform, company, channel, fetchedAt, failure.status, 0, 0, 0, requestCount, failure.detail),
        cursor: cursor || undefined,
        coverage: "unknown",
      },
    };
  }
}

function mergeOfficialJob(left, right) {
  const conflicts = {};
  const sourceRefs = [...new Map([
    ...(left.sourceRefs || [{ id: left.id, url: left.url, applyUrl: left.applyUrl, source: left.source }]),
    ...(right.sourceRefs || [{ id: right.id, url: right.url, applyUrl: right.applyUrl, source: right.source }]),
  ].map((item) => [`${item.id}|${item.url}`, item])).values()];
  for (const key of JOB_FACT_KEYS) {
    const values = [...new Set([
      ...(left.conflicts?.[key] || []),
      ...(right.conflicts?.[key] || []),
      ...sourceRefs.map((ref) => ref.values?.[key]),
      left[key],
      right[key],
    ].filter(Boolean))];
    if (values.length > 1) conflicts[key] = values;
  }
  return {
    ...left,
    matchedQueryIds: [...new Set([...(left.matchedQueryIds || []), ...(right.matchedQueryIds || [])])],
    jd: left.jd.length >= right.jd.length ? left.jd : right.jd,
    snippet: left.jd.length >= right.jd.length ? left.snippet : right.snippet,
    sourceRefs,
    conflicts: Object.keys(conflicts).length ? conflicts : undefined,
  };
}

export function dedupeOfficialJobs(rows) {
  const output = [];
  const byStable = new Map();
  const byUrl = new Map();
  for (const row of rows) {
    const url = canonicalOfficialJobUrl(row?.url);
    const stable = String(row?.stableIdentity || "");
    const index = byStable.get(stable) ?? byUrl.get(url);
    if (index === undefined) {
      byStable.set(stable, output.length);
      byUrl.set(url, output.length);
      output.push(row);
      continue;
    }
    output[index] = mergeOfficialJob(output[index], row);
    byStable.set(stable, index);
    byUrl.set(url, index);
  }
  return output;
}

function cursorFingerprint(queryGroups, location, channelIds = []) {
  const input = JSON.stringify({ queryGroups, location: location || "", channelIds: [...channelIds].sort() });
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function encodeDirectoryCursor(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `od1.${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

function decodeDirectoryCursor(value, fingerprint, entries) {
  if (!value) return null;
  try {
    const raw = String(value);
    if (raw.length > 12_000 || !raw.startsWith("od1.")) throw new Error("shape");
    const encoded = raw.slice(4).replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    const known = new Set(entries.map((entry) => entry.channel.id));
    if (!isRecord(parsed) || parsed.v !== 1 || parsed.f !== fingerprint
      || !Number.isInteger(parsed.index) || parsed.index < 0 || parsed.index > entries.length
      || !Number.isInteger(parsed.page) || parsed.page < 2 || parsed.page > 10_000
      || !Array.isArray(parsed.pending) || parsed.pending.length > entries.length) throw new Error("state");
    const seen = new Set();
    const pending = parsed.pending.map((item) => {
      if (!isRecord(item) || typeof item.id !== "string" || !known.has(item.id) || seen.has(item.id)
        || typeof item.cursor !== "string" || !/^s1\.\d{1,7}\.\d{1,3}$/.test(item.cursor)) throw new Error("pending");
      seen.add(item.id);
      return { id: item.id, cursor: item.cursor };
    });
    return { index: parsed.index, page: parsed.page, pending };
  } catch {
    throw new SourceReadError("schema-error", "invalid or mismatched directory cursor");
  }
}

function directoryCoverage(state, totalChannels) {
  const remainingChannels = Math.max(0, totalChannels - state.index);
  const hasMore = remainingChannels > 0 || state.pending.length > 0;
  return {
    state: hasMore ? "continuable" : "complete",
    totalChannels,
    startedChannels: state.index,
    pendingChannels: state.pending.length,
    remainingChannels,
  };
}

/**
 * 读取一页已核验入口及其岗位续页。游标只保存目录内 channel id 与数字进度，不能注入
 * host、tenant 或路径；每轮同时推进未完成入口和新入口，避免大公司长期阻塞整个目录。
 */
export async function searchOfficialJobDirectory({ catalog, queryVariants, queryGroups, location, channelIds = [], sourceCursors = {}, page = 1, cursor, pageSize = OFFICIAL_JOB_DIRECTORY_PAGE_SIZE, fetcher = fetch, signal, timeoutMs, now }) {
  const catalogErrors = validateOfficialSourceCatalog(catalog);
  if (catalogErrors.length) {
    return {
      jobs: [],
      sources: [{
        id: "ats:catalog", platformId: "catalog", companyId: "catalog", channelId: "catalog",
        label: "官方招聘来源目录", status: "schema-error", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 0, fetchedAt: (now?.() || new Date()).toISOString(),
        detail: catalogErrors.slice(0, 3).join("; "),
      }],
      page: Math.max(1, Number(page) || 1), hasMore: false, nextCursor: undefined, requestCount: 0,
      coverage: { state: "unknown", totalChannels: 0, startedChannels: 0, pendingChannels: 0, remainingChannels: 0 },
    };
  }
  const groups = normalizeQueryGroups(queryGroups, queryVariants);
  const variants = [...new Set(groups.flatMap((group) => group.variants))];
  if (!groups.length) {
    return {
      jobs: [],
      sources: [{
        id: "ats:catalog", platformId: "catalog", companyId: "catalog", channelId: "catalog",
        label: "官方招聘来源目录", status: "schema-error", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 0, fetchedAt: (now?.() || new Date()).toISOString(),
        detail: "missing query groups", coverage: "unknown", hasMore: false,
      }],
      page: Math.max(1, Number(page) || 1), hasMore: false, nextCursor: undefined, requestCount: 0,
      coverage: { state: "unknown", totalChannels: 0, startedChannels: 0, pendingChannels: 0, remainingChannels: 0 },
    };
  }
  const platforms = new Map(catalog.platforms.map((platform) => [platform.id, platform]));
  const companies = catalog.companies
    .filter((company) => company.channels.some((channel) => channel.health === "healthy"))
    .slice()
    .sort((a, b) => Number(companyMentions(b, variants)) - Number(companyMentions(a, variants))
      || b.priority - a.priority || a.id.localeCompare(b.id));
  const allEntries = companies.flatMap((company) => company.channels
    .filter((channel) => channel.health === "healthy")
    .map((channel) => ({ company, channel })));
  const requestedChannels = [...new Set((Array.isArray(channelIds) ? channelIds : [])
    .map((value) => text(value, 120)).filter(Boolean))].sort();
  const requestedSet = new Set(requestedChannels);
  const entries = requestedChannels.length
    ? allEntries.filter((entry) => requestedSet.has(entry.channel.id))
    : allEntries;
  if (requestedChannels.length && entries.length !== requestedChannels.length) {
    const fetchedAt = (now?.() || new Date()).toISOString();
    const known = new Set(entries.map((entry) => entry.channel.id));
    return {
      jobs: [],
      sources: [{
        id: "ats:catalog", platformId: "catalog", companyId: "catalog", channelId: "catalog",
        label: "官方招聘来源目录", status: "schema-error", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 0, fetchedAt, coverage: "unknown",
        detail: `unknown channel: ${requestedChannels.filter((id) => !known.has(id)).join(",")}`,
      }],
      page: Math.max(1, Number(page) || 1), hasMore: false, nextCursor: undefined, requestCount: 0,
      coverage: { state: "unknown", totalChannels: entries.length, startedChannels: 0, pendingChannels: 0, remainingChannels: entries.length },
    };
  }
  const fingerprint = cursorFingerprint(groups, location, requestedChannels);
  let state;
  try {
    const seededPending = Object.entries(isRecord(sourceCursors) ? sourceCursors : {}).map(([id, sourceCursor]) => ({ id, cursor: sourceCursor }));
    const known = new Set(entries.map((entry) => entry.channel.id));
    if (seededPending.some((item) => !known.has(item.id) || typeof item.cursor !== "string" || !/^s1\.\d{1,7}\.\d{1,3}$/.test(item.cursor))) {
      throw new SourceReadError("schema-error", "invalid source cursor");
    }
    state = decodeDirectoryCursor(cursor, fingerprint, entries) || (seededPending.length ? {
      index: entries.length,
      page: Math.max(1, Math.floor(Number(page) || 1)),
      pending: seededPending,
    } : {
      index: Math.min(entries.length, (Math.max(1, Math.floor(Number(page) || 1)) - 1) * pageSize),
      page: Math.max(1, Math.floor(Number(page) || 1)),
      pending: [],
    });
  } catch (error) {
    const fetchedAt = (now?.() || new Date()).toISOString();
    return {
      jobs: [],
      sources: [{
        id: "ats:catalog", platformId: "catalog", companyId: "catalog", channelId: "catalog",
        label: "官方招聘来源目录", status: error.status || "schema-error", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 0, fetchedAt, coverage: "unknown", detail: error.detail || "invalid cursor",
      }],
      page: Math.max(1, Number(page) || 1), hasMore: false, nextCursor: undefined, requestCount: 0,
      coverage: { state: "unknown", totalChannels: entries.length, startedChannels: 0, pendingChannels: 0, remainingChannels: entries.length },
    };
  }
  const hasUnseen = state.index < entries.length;
  const pendingCapacity = state.pending.length && hasUnseen ? Math.max(1, Math.floor(pageSize / 2)) : pageSize;
  const selectedPending = state.pending.slice(0, pendingCapacity);
  const remainingPending = state.pending.slice(selectedPending.length);
  const newCapacity = Math.max(0, pageSize - selectedPending.length);
  const selectedNew = entries.slice(state.index, state.index + newCapacity);
  const nextIndex = state.index + selectedNew.length;
  const byChannel = new Map(entries.map((entry) => [entry.channel.id, entry]));
  const batch = [
    ...selectedPending.map((pending) => ({ ...byChannel.get(pending.id), cursor: pending.cursor })),
    ...selectedNew.map((entry) => ({ ...entry, cursor: undefined })),
  ].filter((entry) => entry.company && entry.channel);
  if (!batch.length) {
    const coverage = directoryCoverage({ index: nextIndex, pending: remainingPending }, entries.length);
    return {
      jobs: [],
      sources: [{
        id: "ats:catalog", platformId: "catalog", companyId: "catalog", channelId: "catalog",
        label: "官方招聘来源目录", status: "exhausted", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 0, fetchedAt: (now?.() || new Date()).toISOString(),
      }],
      page: state.page, hasMore: false, nextCursor: undefined, requestCount: 0, coverage,
    };
  }
  const settled = new Array(batch.length);
  const readEntry = async (index) => {
    const { company, channel, cursor: sourcePageCursor } = batch[index];
    settled[index] = await readOfficialSource({
      platform: platforms.get(channel.platformId), company, channel, cursor: sourcePageCursor,
      queryVariants: variants, queryGroups: groups, location, fetcher, signal, timeoutMs, now,
    });
  };
  const personioIndexes = [];
  const otherIndexes = [];
  batch.forEach((entry, index) => (entry.channel.platformId === "personio" ? personioIndexes : otherIndexes).push(index));
  const readInBatches = async (indexes, concurrency) => {
    for (let index = 0; index < indexes.length; index += concurrency) {
      await Promise.all(indexes.slice(index, index + concurrency).map(readEntry));
    }
  };
  /* 一个 Worker invocation 同时等待的外部连接不能超过平台上限。普通来源最多六并发；
     Personio 的匿名 XML feed 进一步收紧为两个并发。两个队列顺序执行，因此不会把
     各自的并发数相加后突破全局连接上限。 */
  await readInBatches(otherIndexes, 6);
  await readInBatches(personioIndexes, 2);
  const continued = settled.flatMap((result) => result.source.hasMore && result.source.nextCursor
    ? [{ id: result.source.channelId, cursor: result.source.nextCursor }]
    : []);
  const nextPending = [...new Map([...remainingPending, ...continued].map((item) => [item.id, item])).values()];
  const nextState = { index: nextIndex, page: state.page + 1, pending: nextPending };
  const coverage = directoryCoverage(nextState, entries.length);
  const hasMore = coverage.state === "continuable";
  return {
    jobs: dedupeOfficialJobs(settled.flatMap((result) => result.jobs)),
    sources: settled.map((result) => result.source),
    page: state.page,
    hasMore,
    nextCursor: hasMore ? encodeDirectoryCursor({ v: 1, f: fingerprint, ...nextState }) : undefined,
    requestCount: settled.reduce((sum, result) => sum + result.source.requestCount, 0),
    coverage,
  };
}
