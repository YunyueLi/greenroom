#!/usr/bin/env node

import sourceCatalog from "../config/job-source-catalog.json" with { type: "json" };
import { validateOfficialSourceCatalog } from "../worker/src/jobs/official-sources.js";

const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...rest] = arg.replace(/^--/, "").split("=");
  return [key, rest.join("=") || "true"];
}));
const concurrency = Math.max(1, Math.min(24, Number(args.get("concurrency") || 8)));
const timeoutMs = Math.max(1_000, Math.min(60_000, Number(args.get("timeout-ms") || 15_000)));
const platformFilter = args.get("platform");
const companyFilter = args.get("company");
const includeNonHealthy = args.has("all");

const schemaErrors = validateOfficialSourceCatalog(sourceCatalog);
if (schemaErrors.length) {
  for (const error of schemaErrors) console.error(`schema-error\t${error}`);
  process.exit(1);
}

function expectedEvidenceUrl(channel) {
  const tenant = encodeURIComponent(channel.tenant);
  if (channel.platformId === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${tenant}/jobs`;
  if (channel.platformId === "lever") return `https://api.lever.co/v0/postings/${tenant}`;
  if (channel.platformId === "ashby") return `https://api.ashbyhq.com/posting-api/job-board/${tenant}`;
  if (channel.platformId === "smartrecruiters") return `https://api.smartrecruiters.com/v1/companies/${tenant}/postings`;
  if (channel.platformId === "workable") return `https://www.workable.com/api/accounts/${tenant}?details=true`;
  if (channel.platformId === "recruitee") return `https://${channel.tenant}.recruitee.com/api/offers/`;
  if (channel.platformId === "workday") return `https://${channel.host}/wday/cxs/${tenant}/${encodeURIComponent(channel.site)}/jobs`;
  if (channel.platformId === "personio") return `https://${tenant}.jobs.personio.de/xml?language=en`;
  return "";
}

function activeRows(platformId, payload) {
  if (platformId === "greenhouse") return Array.isArray(payload?.jobs) ? payload.jobs.length : -1;
  if (platformId === "lever") return Array.isArray(payload) ? payload.length : -1;
  if (platformId === "ashby") return Array.isArray(payload?.jobs)
    ? payload.jobs.filter((job) => job?.isListed !== false).length : -1;
  if (platformId === "smartrecruiters") return Number.isFinite(payload?.totalFound)
    && Array.isArray(payload?.content) ? payload.totalFound : -1;
  if (platformId === "workable") return Array.isArray(payload?.jobs) ? payload.jobs.length : -1;
  if (platformId === "recruitee") return Array.isArray(payload?.offers)
    ? payload.offers.filter((offer) => offer?.status === "published").length : -1;
  if (platformId === "workday") return Number.isFinite(payload?.total)
    && Array.isArray(payload?.jobPostings) ? payload.total : -1;
  return -1;
}

async function verify({ company, channel }) {
  const expectedUrl = expectedEvidenceUrl(channel);
  if (channel.evidenceUrl !== expectedUrl) {
    return { company, channel, ok: false, detail: `non-canonical evidenceUrl; expected ${expectedUrl}` };
  }
  const workday = channel.platformId === "workday";
  const personio = channel.platformId === "personio";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(channel.evidenceUrl, {
      method: workday ? "POST" : "GET",
      headers: {
        accept: personio ? "application/xml, text/xml;q=0.9" : "application/json",
        "content-type": "application/json",
        "user-agent": "GreenroomSourceCatalogValidator/1.0",
      },
      body: workday ? JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: "" }) : undefined,
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) return { company, channel, ok: false, detail: `HTTP ${response.status}` };
    const count = personio
      ? await response.text().then((xml) => /^\s*<\?xml[\s\S]*<workzag-jobs(?:\s|>)/i.test(xml)
        ? [...xml.matchAll(/<position(?:\s|>)/gi)].length : -1)
      : activeRows(channel.platformId, await response.json());
    if (count < 0) return { company, channel, ok: false, detail: `unexpected ${personio ? "XML" : "JSON"} schema` };
    if (count === 0) return { company, channel, ok: false, detail: "no active public jobs" };
    const caveats = [];
    if (channel.platformId === "workday" && count >= 2_000) caveats.push("possible upstream total cap");
    if (channel.note) caveats.push(channel.note);
    return { company, channel, ok: true, count, caveats };
  } catch (error) {
    const detail = error?.name === "AbortError" ? `timeout after ${timeoutMs}ms` : String(error?.message || error);
    return { company, channel, ok: false, detail };
  } finally {
    clearTimeout(timer);
  }
}

const entries = sourceCatalog.companies.flatMap((company) => company.channels.map((channel) => ({ company, channel })))
  .filter(({ company, channel }) => (includeNonHealthy || channel.health === "healthy")
    && (!platformFilter || channel.platformId === platformFilter)
    && (!companyFilter || company.id === companyFilter));

if (!entries.length) {
  console.error("No catalog channels matched the supplied filters.");
  process.exit(1);
}

const results = new Array(entries.length);
let cursor = 0;
await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
  while (cursor < entries.length) {
    const index = cursor++;
    results[index] = await verify(entries[index]);
  }
}));

for (const result of results) {
  const status = result.ok ? "healthy" : "failed";
  const caveat = result.caveats?.length ? `; caveat: ${result.caveats.join("; ")}` : "";
  const detail = result.ok
    ? `${result.count} public rows reported (non-empty health check only; not a completeness claim)${caveat}`
    : result.detail;
  console.log(`${status}\t${result.channel.platformId}\t${result.company.id}\t${detail}\t${result.channel.evidenceUrl}`);
}

const failures = results.filter((result) => !result.ok);
const byPlatform = Object.fromEntries(sourceCatalog.platforms.map((platform) => [
  platform.id,
  results.filter((result) => result.channel.platformId === platform.id && result.ok).length,
]));
console.log(JSON.stringify({ checked: results.length, healthy: results.length - failures.length, failed: failures.length, byPlatform }));
if (failures.length) process.exit(1);
