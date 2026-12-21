import MOE from "../data/moe-schools-2026.json" with { type: "json" };
import ROR_EDUCATION_INDEX from "../data/ror-education-index.json" with { type: "json" };
import {
  ENC, DEC, ROR_URL, MAX_ROR_BYTES, constantTimeEqual, bytesToBase64Url, base64UrlToBytes,
  hmac, normalizeText, normalizeForMatch, normalizeDomain, deniedDomain,
} from "./shared.js";

async function signedInstitutionToken(env, institution) {
  const payload = {
    v: 1,
    source: institution.source,
    id: institution.id,
    name: institution.name,
    country: institution.country,
    locality: institution.locality || "",
    domains: (institution.domains || []).map(normalizeDomain).filter(Boolean).slice(0, 12),
    exp: Date.now() + 30 * 60 * 1000,
  };
  const encoded = bytesToBase64Url(ENC.encode(JSON.stringify(payload)));
  const signature = await hmac(env, "institution-token-v1", encoded);
  if (!signature) throw new Error("student verification secret unavailable");
  return `${encoded}.${signature}`;
}

async function verifiedInstitutionToken(env, token) {
  const [encoded, supplied, extra] = String(token || "").split(".");
  if (!encoded || !supplied || extra) return null;
  const wanted = await hmac(env, "institution-token-v1", encoded);
  if (!wanted || !constantTimeEqual(wanted, supplied)) return null;
  try {
    const parsed = JSON.parse(DEC.decode(base64UrlToBytes(encoded)));
    if (parsed.v !== 1 || !parsed.id || !parsed.name || !parsed.source ||
        !Number.isSafeInteger(parsed.exp) || parsed.exp < Date.now()) return null;
    return {
      source: String(parsed.source).slice(0, 40),
      id: String(parsed.id).slice(0, 120),
      name: normalizeText(parsed.name).slice(0, 200),
      country: String(parsed.country || "").toUpperCase().slice(0, 2),
      locality: normalizeText(parsed.locality).slice(0, 120),
      domains: (Array.isArray(parsed.domains) ? parsed.domains : [])
        .map(normalizeDomain).filter(Boolean).slice(0, 12),
    };
  } catch {
    return null;
  }
}

async function readResponseBytes(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function rorName(item, preferredLanguage = "") {
  const names = Array.isArray(item?.names) ? item.names : [];
  return names.find((name) => preferredLanguage && name.lang === preferredLanguage && name.types?.includes("label"))?.value
    || names.find((name) => name.types?.includes("ror_display"))?.value
    || names.find((name) => name.types?.includes("label"))?.value
    || "";
}

function rorInstitution(item, preferredLanguage = "") {
  if (!item || item.status !== "active" || !Array.isArray(item.types) || !item.types.includes("education")) return null;
  const location = item.locations?.[0]?.geonames_details || {};
  const id = String(item.id || "").replace(/^https:\/\/ror\.org\//, "");
  const name = normalizeText(rorName(item, preferredLanguage));
  if (!/^0[a-z0-9]{8}$/.test(id) || !name) return null;
  return {
    source: "ror-v2",
    id,
    name,
    country: String(location.country_code || "").toUpperCase(),
    countryName: normalizeText(location.country_name),
    locality: normalizeText(location.name),
    domains: (Array.isArray(item.domains) ? item.domains : []).map(normalizeDomain).filter(Boolean),
    names: (Array.isArray(item.names) ? item.names : []).map((entry) => normalizeText(entry.value)).filter(Boolean),
  };
}

/**
 * Search the current CC0 ROR education snapshot bundled with the Worker. This
 * keeps typeahead latency deterministic in every country; the live ROR API is
 * only a fallback for records added after the snapshot or queries absent from it.
 */
function indexedRorSearch(query, country) {
  const wanted = normalizeForMatch(query);
  if (!wanted) return [];
  const entries = Array.isArray(ROR_EDUCATION_INDEX.countries?.[country])
    ? ROR_EDUCATION_INDEX.countries[country]
    : [];
  return entries
    .map((entry) => {
      const display = normalizeForMatch(entry[1]);
      const aliases = String(entry[4] || "").split("|");
      let score = Number.POSITIVE_INFINITY;
      if (display === wanted) score = 0;
      else if (display.startsWith(wanted)) score = 1;
      else if (aliases.some((alias) => alias === wanted)) score = 2;
      else if (aliases.some((alias) => alias.startsWith(wanted))) score = 3;
      else if (aliases.some((alias) => alias.includes(wanted))) score = 4;
      return { entry, score };
    })
    .filter((candidate) => Number.isFinite(candidate.score))
    .sort((left, right) => left.score - right.score ||
      String(left.entry[1]).length - String(right.entry[1]).length ||
      String(left.entry[1]).localeCompare(String(right.entry[1]), "en", { sensitivity: "base" }))
    .slice(0, 10)
    .map(({ entry }) => ({
      source: "ror-v2",
      id: String(entry[0]),
      name: String(entry[1]),
      country,
      countryName: "",
      locality: String(entry[2] || ""),
      domains: Array.isArray(entry[3]) ? entry[3] : [],
      names: String(entry[4] || "").split("|").filter(Boolean),
    }));
}

async function rorSearch(query, country) {
  const target = new URL(ROR_URL);
  target.searchParams.set("query", query);
  target.searchParams.set(
    "filter",
    `types:education,locations.geonames_details.country_code:${country}`,
  );
  const request = new Request(target.toString(), { headers: { accept: "application/json" } });
  let response;
  let cached = false;
  try {
    const cache = globalThis.caches?.default;
    response = cache ? await cache.match(request) : null;
    cached = !!response;
    response ||= await fetch(target.toString(), {
      headers: { accept: "application/json", "user-agent": "Greenroom/1.0 student-institution-search" },
      signal: AbortSignal.timeout(3_500),
    });
  } catch {
    return { ok: false, institutions: [] };
  }
  if (!response.ok) return { ok: false, institutions: [] };
  const bytes = await readResponseBytes(response, MAX_ROR_BYTES);
  if (!bytes) return { ok: false, institutions: [] };
  if (!cached && globalThis.caches?.default) {
    const stored = new Response(bytes, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=86400",
      },
    });
    globalThis.caches.default.put(request, stored).catch(() => {});
  }
  try {
    const body = JSON.parse(DEC.decode(bytes));
    return {
      ok: true,
      institutions: (body.items || [])
        .map((item) => rorInstitution(item))
        .filter((institution) => institution?.country === country),
    };
  } catch {
    return { ok: false, institutions: [] };
  }
}

export async function searchStudentInstitutions(env, input) {
  const query = normalizeText(input.query).slice(0, 100);
  const legacyMarket = String(input.market || "").toLowerCase();
  const country = String(input.country || (legacyMarket === "cn" ? "CN" : "")).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return { ok: false, error: "bad-country" };
  const mainlandChina = country === "CN";
  if (query.length < 2) return { ok: false, error: "query-too-short" };
  /* 中国大陆学校以随包固定的教育部名录为唯一选择来源，不把搜索词发送给境外
     服务；海外学校才调用 ROR。中国申请的学籍证明以学信网或材料审核为准。 */
  const indexed = mainlandChina ? [] : indexedRorSearch(query, country);
  const ror = mainlandChina
    ? { ok: true, institutions: [] }
    : indexed.length ? { ok: true, institutions: indexed } : await rorSearch(query, country);
  let institutions;
  if (mainlandChina) {
    const normalized = normalizeForMatch(query);
    const local = MOE.institutions.filter((school) => normalizeForMatch(school.name).includes(normalized)).slice(0, 10);
    institutions = local.map((school) => {
      return {
        source: "moe-cn-2026",
        id: school.id,
        name: school.name,
        country: "CN",
        countryName: "中国大陆",
        locality: school.locality,
        level: school.level,
        domains: [],
        registry: null,
      };
    });
  } else {
    institutions = ror.institutions.slice(0, 10);
  }
  const output = [];
  for (const institution of institutions) {
    const schoolEmailDomains = (institution.domains || [])
      .map(normalizeDomain)
      .filter((domain) => domain && !deniedDomain(domain));
    output.push({
      id: institution.id,
      source: institution.source,
      name: institution.name,
      country: institution.country,
      country_name: institution.countryName || "",
      locality: institution.locality || "",
      level: institution.level || "",
      school_email_supported: schoolEmailDomains.length > 0,
      school_email_domains: schoolEmailDomains,
      institution_token: await signedInstitutionToken(env, institution),
    });
  }
  return { ok: true, institutions: output, source_available: mainlandChina ? true : ror.ok };
}


export { signedInstitutionToken, verifiedInstitutionToken };
