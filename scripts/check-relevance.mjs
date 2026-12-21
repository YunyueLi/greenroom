#!/usr/bin/env node
/* ============================================================================
   搜岗位相关性的验收
   ----------------------------------------------------------------------------
   2026.08.11 实测出来的三个洞，这份验收就是把它们焊住：

   一、子串匹配。搜 civil engineer，「engineer」被当后缀剥掉只剩 civil，然后拿
       civil 去字符串里找——命中了 Anthropic 的「Federal Civilian Sales」，
       前五条里四条是这种。
   二、多词只要中一个就放行。搜 data scientist 只看 data，回来一千三百条，
       排最前面的是 Figma 的软件工程经理和 Rubrik 的云数据保护产品经理。
   三、排序按日期。只有前六十条会进模型打分，按日期发等于把那六十个名额
       随机送人。

   还有一个更早的洞也一起守着：检索词整个是后缀词时（engineer / 工程师）核心词
   会被剥空，而空数组以前被当成「不必筛」一律放行——搜 engineer 回来七千条。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-relevance.mjs
   加 --live 会真发一轮搜索，验端到端（慢，要联网）
   ============================================================================ */

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { searchOfficialJobDirectory, OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION } from "../worker/src/jobs/official-sources.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";
const LIVE = process.argv.includes("--live");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

let browser, own = false;
if (process.env.GR_ISOLATED !== "1") {
  try {
    browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
  } catch { /* 无调试浏览器时使用下方独立测试进程。 */ }
}
if (!browser) {
  browser = await puppeteer.launch({
    executablePath: process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: "new",
  });
  own = true;
}

const page = await browser.newPage();
page.setDefaultTimeout(240_000);
await page.setCacheEnabled(false);
if (!LIVE) {
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    if (url.startsWith(new URL(BASE).origin + "/") || /^(data|blob):/.test(url)) void request.continue();
    else void request.abort();
  });
}
/* 托管岗位接口必须登录。这里只给客户端一枚不可用的固定测试令牌，所有请求仍由下方
   window.fetch 夹具截获，不会访问生产后端或写入真实账号。 */
await page.goto(BASE + "/privacy.html", { waitUntil: "domcontentloaded" });
await page.evaluate(() => localStorage.setItem("gr_session", JSON.stringify({
  access_token: "fixture-token",
  user_id: "00000000-0000-4000-8000-000000000001",
  expires_at: 4_102_444_800,
})));
await page.goto(BASE + "/app", { waitUntil: "networkidle2" });
await sleep(800);

{
  /* 使用生产 Worker 生成真实目录协议：首批八家公司，第二页只读两家，第三页
     只读一家。客户端必须保留原批次身份，却不能要求每页重复已完成公司的回执。 */
  const catalog = JSON.parse(readFileSync(join(ROOT, "config/job-source-catalog.json"), "utf8"));
  const companies = catalog.companies.filter((company) => company.channels[0].platformId === "ashby").slice(0, 8);
  const channelIds = companies.map((company) => company.channels[0].id);
  const fetcher = async (url) => {
    const company = companies.find((candidate) => String(url).includes(`/${candidate.channels[0].tenant}?`));
    if (!company) throw new Error("Unexpected official-directory fixture URL");
    const count = company === companies[0] ? 11 : company === companies[1] ? 6 : 0;
    return Response.json({ jobs: Array.from({ length: count }, (_, index) => ({
      id: `batch-pagination-${index}`,
      title: "Product Manager",
      location: "London",
      isListed: true,
      jobUrl: `https://jobs.ashbyhq.com/${company.channels[0].tenant}/batch-pagination-${index}`,
      applyUrl: `https://jobs.ashbyhq.com/${company.channels[0].tenant}/batch-pagination-${index}`,
      descriptionPlain: "Lead product strategy and delivery with engineering. Requirements include five years of product management experience.",
    })) });
  };
  const args = { catalog, channelIds, queryGroups: [{ id: "q1", variants: ["product manager"] }], fetcher };
  const responses = [];
  for (let pageNumber = 1; pageNumber <= 3; pageNumber += 1) {
    const result = await searchOfficialJobDirectory({ ...args, page: pageNumber, cursor: responses.at(-1)?.nextCursor });
    responses.push({ ...result, contractVersion: OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION,
      searchedAt: new Date().toISOString(), resultStatus: result.jobs.length ? "success" : "zero-results" });
  }
  const r = await page.evaluate(async ({ channelIds, responses }) => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const calls = [];
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        calls.push({ channelIds: body.channelIds, cursor: body.cursor, page: body.page });
        return Response.json(responses[body.page - 1]);
      };
      const base = search.compileJobSearchPlan(["product manager"], ["ats"], {}, {}, false, null);
      const plan = { ...base, queryEntries: [{ ...base.queryEntries[0], id: "q1", variants: ["product manager"] }] };
      const unit = search.createSearchExecution(plan).queue[0];
      let execution = search.createSearchExecution(plan, 1, [{ ...unit, channelIds }]);
      const pages = [];
      let hits = [];
      for (let index = 0; index < 3; index += 1) {
        const result = await search.runJobSearchPlan(plan, undefined, undefined, execution);
        execution = result.execution;
        hits = sources.dedupeJobHits([...hits, ...result.hits]);
        pages.push({ hits: result.hits.length, sources: result.sources.length,
          statuses: result.sources.map((source) => source.status), status: execution.status });
      }
      return { calls, pages, hits: hits.length };
    } finally { window.fetch = original; }
  }, { channelIds, responses });
  ok(responses.map((response) => response.sources.length).join(",") === "8,2,1"
    && r.calls.length === 3 && r.calls.every((call) => JSON.stringify(call.channelIds) === JSON.stringify(channelIds))
    && r.calls[1].cursor === responses[0].nextCursor && r.calls[2].cursor === responses[1].nextCursor
    && r.pages.map((result) => result.hits).join(",") === "10,6,1"
    && r.pages[2].status === "exhausted" && r.hits === 17,
  "八公司批次按实际待续来源缩减到两家和一家，真实岗位与终态完整保留", JSON.stringify(r));

  const boundaries = await page.evaluate(async ({ channelIds, responses }) => {
    const { searchJobs } = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const target = { channelIds, queryGroups: [{ id: "q1", query: "product manager", variants: ["product manager"] }] };
    const probe = async (response, cursor = responses[0].nextCursor) => {
      window.fetch = async () => Response.json(response);
      const result = await searchJobs("product manager", ["ats"], undefined, {}, undefined, cursor ? 2 : 1, cursor, target);
      return { hits: result.hits.length, rejected: result.sources.some((source) => source.status === "schema-error") };
    };
    try {
      const missingFirst = structuredClone(responses[0]);
      missingFirst.sources.pop();
      const unknownSource = structuredClone(responses[1]);
      unknownSource.sources[0].channelId = "unknown-ashby";
      const duplicateSource = structuredClone(responses[1]);
      duplicateSource.sources.push(duplicateSource.sources[0]);
      const missingJobReceipt = structuredClone(responses[1]);
      missingJobReceipt.sources = missingJobReceipt.sources.slice(0, 1);
      return {
        missingFirst: await probe(missingFirst, null),
        unknownSource: await probe(unknownSource),
        duplicateSource: await probe(duplicateSource),
        missingJobReceipt: await probe(missingJobReceipt),
      };
    } finally { window.fetch = original; }
  }, { channelIds, responses });
  ok(Object.values(boundaries).every((result) => result.hits === 0 && result.rejected),
  "续页容许来源子集仍拒绝首批漏回执、未知或重复来源及无本页回执的岗位", JSON.stringify(boundaries));

  const networkCursor = await page.evaluate(async ({ channelIds, responses }) => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const calls = [];
    let failed = false;
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body));
        calls.push(body);
        if (body.page === 2 && !failed) {
          failed = true;
          throw new TypeError("fixture-second-page-disconnected");
        }
        return Response.json(responses[body.page - 1]);
      };
      const base = search.compileJobSearchPlan(["product manager"], ["ats"], {}, {}, false, null);
      const plan = { ...base, queryEntries: [{ ...base.queryEntries[0], id: "q1", variants: ["product manager"] }] };
      const initial = search.createSearchExecution(plan, 1, [{ ...search.createSearchExecution(plan).queue[0], channelIds }]);
      const first = await search.runJobSearchPlan(plan, undefined, undefined, initial);
      const paused = await search.runJobSearchPlan(plan, undefined, undefined, first.execution);
      const resumed = await search.runJobSearchPlan(plan, undefined, undefined, JSON.parse(JSON.stringify(paused.execution)));
      const last = await search.runJobSearchPlan(plan, undefined, undefined, resumed.execution);
      const hits = sources.dedupeJobHits([...first.hits, ...resumed.hits, ...last.hits]);
      return { calls: calls.map(({ channelIds, page, cursor }) => ({ channelIds, page, cursor })),
        status: paused.execution.status, failed: paused.requestFailures?.[0]?.error.kind,
        sources: paused.sources.length, receipts: paused.receipts.length, cost: paused.requestCount,
        pending: paused.execution.queue.filter((unit) => !paused.execution.completedUnitIds[unit.id]).length,
        sameUnit: paused.execution.queue[0].id === first.execution.queue[0].id,
        hits: hits.length, final: last.execution.status };
    } finally { window.fetch = original; }
  }, { channelIds, responses });
  ok(networkCursor.status === "partial" && networkCursor.failed === "offline" && networkCursor.pending === 1
    && networkCursor.sources === 0 && networkCursor.receipts === 0 && networkCursor.cost === 0 && networkCursor.sameUnit
    && JSON.stringify(networkCursor.calls[1]) === JSON.stringify(networkCursor.calls[2])
    && networkCursor.calls[2].page === 2 && networkCursor.calls[2].cursor === responses[0].nextCursor
    && networkCursor.hits === 17 && networkCursor.final === "exhausted",
  "第二页整体断网暂停原请求：页码和不透明游标精确恢复，保留 17 个真实 Worker 岗位且不伪造来源或成本",
  JSON.stringify(networkCursor));

  const sourceReads = [];
  await page.exposeFunction("__grDirectoryRetryFixture", async (body) => {
    const result = await searchOfficialJobDirectory({ ...args, channelIds: body.channelIds,
      queryGroups: body.queryGroups, page: body.page, cursor: body.cursor, sourceCursors: body.sourceCursors,
      fetcher: async (url) => { sourceReads.push(String(url)); return fetcher(url); } });
    return { ...result, contractVersion: OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION,
      searchedAt: new Date().toISOString(), resultStatus: result.jobs.length ? "success" : "zero-results" };
  });
  const retried = await page.evaluate(async ({ channelIds }) => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const calls = [];
    let failedOnce = false;
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        calls.push({ channelIds: body.channelIds, cursor: body.cursor,
          sourceCursors: body.sourceCursors, page: body.page });
        if (body.page === 2 && !failedOnce) {
          failedOnce = true;
          return Response.json({ jobs: "invalid second-page payload" });
        }
        return Response.json(await window.__grDirectoryRetryFixture(body));
      };
      const base = search.compileJobSearchPlan(["product manager"], ["ats"], {}, {}, false, null);
      const plan = { ...base, queryEntries: [{ ...base.queryEntries[0], id: "q1", variants: ["product manager"] }] };
      const unit = search.createSearchExecution(plan).queue[0];
      const initial = search.createSearchExecution(plan, 1, [{ ...unit, channelIds }]);
      const first = await search.runJobSearchPlan(plan, undefined, undefined, initial);
      const interrupted = await search.runJobSearchPlan(plan, undefined, undefined, first.execution);
      let receipts = search.mergeJobSearchReceipts(first.receipts, interrupted.receipts);
      let execution = search.createFailedSearchExecution(plan, receipts);
      const retryQueue = execution?.queue.map((item) => ({ channelIds: item.channelIds,
        page: item.page, cursor: item.cursor, sourceCursor: item.sourceCursor }));
      let hits = first.hits;
      for (let attempt = 0; execution && attempt < 4; attempt += 1) {
        const result = await search.runJobSearchPlan(plan, undefined, undefined, execution);
        receipts = search.mergeJobSearchReceipts(receipts, result.receipts);
        hits = sources.dedupeJobHits([...hits, ...result.hits]);
        execution = result.execution.status === "ready" ? result.execution : null;
      }
      const reports = search.sourceReportsFromReceipts(receipts, hits);
      const replayReceipt = receipts.find((receipt) => receipt.page === 2
        && !receipt.sources.some((source) => source.retryScope === "request"));
      const interruptedReceipts = [...first.receipts, ...interrupted.receipts];
      const scopeGuards = replayReceipt ? {
        differentQuery: !!search.createFailedSearchExecution(plan, [...interruptedReceipts,
          { ...replayReceipt, queryId: "different-query", queryIds: ["different-query"] }]),
        differentPlan: !!search.createFailedSearchExecution(plan, [...interruptedReceipts,
          { ...replayReceipt, planId: "different-plan" }]),
      } : { differentQuery: false, differentPlan: false };
      /* 成功重放和整批失败的先后由同一请求的轮次决定。跨页面时钟可能倒退，
         同毫秒也可能完成两次请求；时间只在轮次相同时用于决胜。保留生产生成的
         查询、批次、页码、游标和来源回执，只改这两个排序字段来复现边界。 */
      const early = "2026-09-06T00:00:00.000Z";
      const late = "2026-09-06T00:01:00.000Z";
      const failedReceipt = interrupted.receipts[0];
      const orderingCases = [
        { name: "newerSuccessClockReversed", successAttempt: 4, failureAttempt: 3, successAt: early, failureAt: late, retry: false },
        { name: "newerFailureClockReversed", successAttempt: 3, failureAttempt: 4, successAt: late, failureAt: early, retry: true },
        { name: "newerSuccessSameMillisecond", successAttempt: 4, failureAttempt: 3, successAt: early, failureAt: early, retry: false },
        { name: "newerFailureSameMillisecond", successAttempt: 3, failureAttempt: 4, successAt: early, failureAt: early, retry: true },
        { name: "sameAttemptLaterSuccess", successAttempt: 4, failureAttempt: 4, successAt: late, failureAt: early, retry: false },
        { name: "sameAttemptLaterFailure", successAttempt: 4, failureAttempt: 4, successAt: early, failureAt: late, retry: true },
      ];
      const orderingGuards = replayReceipt && failedReceipt ? orderingCases.map((fixture) => {
        const success = { ...replayReceipt, attemptId: `ordering-success-${fixture.name}`,
          attemptNumber: fixture.successAttempt, finishedAt: fixture.successAt };
        const failure = { ...failedReceipt, attemptId: `ordering-failure-${fixture.name}`,
          attemptNumber: fixture.failureAttempt, finishedAt: fixture.failureAt };
        const outcomes = [[failure, success], [success, failure]].map((pair) => {
          const retry = search.createFailedSearchExecution(plan, [...first.receipts, ...pair]);
          return { retry: !!retry, queue: retry?.queue.map((item) => ({
            page: item.page, cursor: item.cursor, channelIds: item.channelIds,
          })) ?? [] };
        });
        return { name: fixture.name, expectedRetry: fixture.retry, outcomes };
      }) : [];
      return { calls, retryQueue, hits: hits.length, scopeGuards, orderingGuards,
        unchangedSources: channelIds.slice(2).map((channelId) => {
          const report = reports.find((source) => source.channelId === channelId);
          return { channelId, status: report?.status, hasMore: report?.hasMore };
        }),
        failedAfterRetry: !!search.createFailedSearchExecution(plan, receipts) };
    } finally { window.fetch = original; }
  }, { channelIds });
  await page.removeExposedFunction("__grDirectoryRetryFixture");
  const readCounts = Object.fromEntries(companies.map((company) => [company.channels[0].id,
    sourceReads.filter((url) => url.includes(`/${company.channels[0].tenant}?`)).length]));
  ok(retried.hits === 17 && !retried.failedAfterRetry
    && channelIds.slice(2).every((channelId) => readCounts[channelId] === 1),
  "批次第二页协议损坏后保留精确续页，只重读未完成公司并收齐岗位", JSON.stringify({ ...retried, readCounts }));
  ok(retried.unchangedSources.every((source) => source.status === "zero-results" && !source.hasMore)
    && Object.values(retried.scopeGuards).every(Boolean),
  "成功重放清除同请求的临时失败，保留已读完公司的终态且不清除其他计划或查询的失败",
  JSON.stringify({ unchangedSources: retried.unchangedSources, scopeGuards: retried.scopeGuards }));
  ok(retried.orderingGuards.length === 6 && retried.orderingGuards.every((fixture) =>
    fixture.outcomes.length === 2 && fixture.outcomes.every((outcome) => outcome.retry === fixture.expectedRetry
      && (!fixture.expectedRetry || (outcome.queue.length === 1 && outcome.queue[0].page === 2
        && outcome.queue[0].cursor === responses[0].nextCursor
        && JSON.stringify(outcome.queue[0].channelIds) === JSON.stringify(channelIds))))),
  "同请求重放按轮次判断新旧：时钟倒序和同毫秒均保留新失败、清除旧失败，同轮次才比较时间",
  JSON.stringify(retried.orderingGuards.map(({ name, expectedRetry, outcomes }) => ({
    name, expectedRetry, retries: outcomes.map((outcome) => outcome.retry),
  }))));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const calls = [];
    const response = (pageNumber, cursor, channelId) => ({
      jobs: [],
      sources: [{
        id: `ats:test:${channelId}`, platformId: "ashby", companyId: "test", channelId,
        label: "Test · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 1, fetchedAt: new Date().toISOString(),
        coverage: cursor ? "complete" : "partial", hasMore: !cursor,
        nextCursor: cursor ? undefined : "cursor-2",
      }],
      resultStatus: "zero-results", page: pageNumber, hasMore: !cursor,
      nextCursor: cursor ? undefined : "cursor-2",
      coverage: {
        state: cursor ? "complete" : "partial", totalChannels: 2,
        startedChannels: cursor ? 2 : 1, pendingChannels: 0, remainingChannels: cursor ? 0 : 1,
      },
      contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
    });
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        calls.push({ page: body.page, cursor: body.cursor, channelId: body.channelIds?.[0] });
        return new Response(JSON.stringify(response(body.page, body.cursor, body.channelIds?.[0])), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const resumeArtifactId = "resume-fixture-a@r1:hash-a";
      const base = search.compileJobSearchPlan(["product manager"], ["ats"], { lang: "en" }, {}, false, resumeArtifactId);
      const plan = { ...base, queryEntries: base.queryEntries.slice(0, 1), queries: base.queries.slice(0, 1), budget: { ...base.budget, sourceConcurrency: 1 } };
      const initial = search.createSearchExecution(plan);
      const batchUnit = initial.queue.find((unit) => unit.sourceId === "ats");
      const firstChannel = batchUnit.channelIds[0];
      const oneChannel = search.createSearchExecution(plan, 1, [{
        ...batchUnit,
        channelId: firstChannel,
        channelIds: [firstChannel],
      }]);
      const first = await search.runJobSearchPlan(plan, undefined, undefined, oneChannel);
      const savedIntent = search.createSearchLoginContinuation(plan, first.execution, "continue", resumeArtifactId);
      const restored = search.resolveSearchLoginContinuation(JSON.parse(JSON.stringify(savedIntent)), plan, first.execution, resumeArtifactId);
      const wrongPlan = { ...plan, id: `${plan.id}:changed` };
      const rejected = search.resolveSearchLoginContinuation(savedIntent, wrongPlan, first.execution, resumeArtifactId);
      const wrongResume = search.resolveSearchLoginContinuation(savedIntent, plan, first.execution, "resume-fixture-b@r1:hash-b");
      const second = await search.runJobSearchPlan(plan, undefined, undefined, restored?.execution);
      const third = await search.runJobSearchPlan(plan, undefined, undefined, second.execution);
      return {
        calls,
        first: { status: first.execution.status, nextIndex: first.execution.nextIndex, queue: first.execution.queue.map((unit) => unit.id) },
        second: { status: second.execution.status, page: second.execution.page, queue: second.execution.queue.map((unit) => unit.id) },
        third: { status: third.execution.status, page: third.execution.page },
        continuation: {
          action: restored?.action,
          sameExecution: restored?.execution.id === first.execution.id,
          rejected: rejected === null,
          wrongResumeRejected: wrongResume === null,
        },
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.calls.length === 2 && r.calls[0].page === 1 && r.calls[1].page === 2
      && r.calls[0].channelId === r.calls[1].channelId && r.calls[1].cursor === "cursor-2"
      && r.first.status === "ready" && r.first.nextIndex === 0 && r.first.queue.length === 1
      && r.second.status === "exhausted" && r.second.page === 2 && r.second.queue.length === 1
      && r.third.status === "exhausted"
      && r.continuation.action === "continue" && r.continuation.sameExecution
      && r.continuation.rejected && r.continuation.wrongResumeRejected,
  "企业官方目录按不透明游标续页，登录续接保持同一搜索身份", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const [insufficientIdentity, canceledIdentity, successIdentity] = sources.SOURCE_AUDIT_IDENTITIES
      .filter((source) => source.groupId === "cn")
      .slice(0, 3);
    const at = new Date().toISOString();
    const report = (identity, status, hasMore = false) => ({
      id: identity.id,
      groupId: identity.groupId,
      label: identity.label,
      status,
      fetchedCount: 0,
      keptCount: 0,
      fetchedAt: at,
      page: 1,
      hasMore,
    });
    const reports = [
      report(insufficientIdentity, "source-insufficient"),
      report(canceledIdentity, "canceled"),
      report(successIdentity, "success"),
    ];
    const endedRows = sources.buildSourceAuditRows(reports, ["cn"], []);
    const queuedRows = sources.buildSourceAuditRows(reports, ["cn"], [{
      id: "fixture-retry",
      sourceId: "cn",
      cnSourceId: insufficientIdentity.cnSourceId,
      page: 1,
    }]);
    const pick = (rows, id) => {
      const row = rows.find((entry) => entry.id === id);
      return { state: row?.state, pending: row?.pending };
    };
    return {
      insufficientEnded: pick(endedRows, insufficientIdentity.id),
      canceledEnded: pick(endedRows, canceledIdentity.id),
      successComplete: pick(endedRows, successIdentity.id),
      insufficientQueued: pick(queuedRows, insufficientIdentity.id),
    };
  });
  ok(r.insufficientEnded.state === "ended-incomplete" && !r.insufficientEnded.pending
      && r.canceledEnded.state === "ended-incomplete" && !r.canceledEnded.pending
      && r.successComplete.state === "complete" && !r.successComplete.pending
      && r.insufficientQueued.state === "continuable" && r.insufficientQueued.pending,
    "来源终态与可继续队列互斥：证据不足/取消不会虚构待继续，只有真实 work item 才可继续",
    JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const original = window.fetch;
    const response = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        return response({
        jobs: [],
        sources: [{
          id: `ats:test:${body.channelIds?.[0]}`, platformId: "ashby", companyId: "test", channelId: body.channelIds?.[0],
          label: "Test · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
          returnedCount: 0, requestCount: 1, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false,
        }],
        resultStatus: "zero-results", page: 1, hasMore: false,
        coverage: { state: "complete", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
        contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
        });
      };
      const emptyBase = search.compileJobSearchPlan(["product manager"], ["ats"], { lang: "en" });
      const emptyPlan = { ...emptyBase, queryEntries: emptyBase.queryEntries.slice(0, 1), queries: emptyBase.queries.slice(0, 1) };
      const emptyExecution = search.createSearchExecution(emptyPlan);
      const emptyBatch = emptyExecution.queue.find((unit) => unit.sourceId === "ats");
      const emptyChannel = emptyBatch.channelIds[0];
      const empty = await search.runJobSearchPlan(emptyPlan, undefined, undefined,
        search.createSearchExecution(emptyPlan, 1, [{
          ...emptyBatch,
          channelId: emptyChannel,
          channelIds: [emptyChannel],
        }]));

      window.fetch = async (input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        const cn = String(input).includes("/api/cn-jobs");
        return response({ jobs: [], contractVersion: "official-job-v7", sources: cn
          ? [{ id: "tencent", label: "腾讯", status: "network-error", count: 0, requestCount: 1, fetchedAt: new Date().toISOString(), page: 1, hasMore: false }]
          : body.channelIds.map((channelId) => ({ id: `ats:test:${channelId}`, platformId: "ashby", companyId: "test", channelId,
            label: channelId, status: "network-error", rawCount: 0, matchedCount: 0, returnedCount: 0,
            requestCount: 1, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false })) });
      };
      const failBase = search.compileJobSearchPlan(["product manager"], ["cn", "ats"], { lang: "en" });
      const failPlan = { ...failBase, queryEntries: failBase.queryEntries.slice(0, 1), queries: failBase.queries.slice(0, 1), budget: { ...failBase.budget, sourceConcurrency: 2 } };
      const failExecution = search.createSearchExecution(failPlan);
      const failed = await search.runJobSearchPlan(failPlan, undefined, undefined, search.createSearchExecution(failPlan, 1, [
        failExecution.queue.find((unit) => unit.sourceId === "cn"),
        failExecution.queue.find((unit) => unit.sourceId === "ats"),
      ]));
      return {
        empty: { hits: empty.hits.length, status: empty.execution.status, source: empty.sources[0]?.status },
        failed: { hits: failed.hits.length, status: failed.execution.status, sources: failed.sources.map((source) => source.status).sort(), pending: failed.execution.queue.length - failed.execution.nextIndex },
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.empty.hits === 0 && r.empty.status === "exhausted" && r.empty.source === "zero-results",
    "合法空结果形成可解释终态，不误报失败或留下假游标", JSON.stringify(r.empty));
  ok(r.failed.hits === 0 && r.failed.status === "partial" && r.failed.pending === 0
      && r.failed.sources.length > 0 && r.failed.sources.every((status) => status === "network-error"),
    "全部来源失败时结束本轮并保留失败事实，不反复阻塞后续搜索", JSON.stringify(r.failed));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const plan = search.compileJobSearchPlan(["product manager"], ["cn", "ats"], { lang: "en" });
    const execution = search.createSearchExecution(plan, 1, [
      { id: "a", queryId: plan.queryEntries[0].id, sourceId: "cn", page: 1 },
      { id: "b", queryId: plan.queryEntries[0].id, sourceId: "ats", page: 1 },
      { id: "c", queryId: plan.queryEntries[0].id, sourceId: "cn", page: 1 },
    ]);
    const report = (id, status, hasMore = false) => ({ id, groupId: id, label: id, status, fetchedCount: 0, keptCount: 0, fetchedAt: new Date().toISOString(), page: 1, hasMore, nextCursor: hasMore ? "cursor-2" : undefined });
    search.applySearchBatchProgress(execution, [
      { unit: execution.queue[0], sources: [report("cn", "timeout")] },
      { unit: execution.queue[1], sources: [report("ats", "success")] },
    ]);
    const afterMixed = { nextIndex: execution.nextIndex, completed: Object.keys(execution.completedUnitIds), queue: execution.queue.map((unit) => unit.id) };
    const multiple = search.createSearchExecution(plan, 1, execution.queue.slice(0, 2));
    search.applySearchBatchProgress(multiple, [
      { unit: multiple.queue[0], sources: [report("cn", "network-error")] },
      { unit: multiple.queue[1], sources: [report("ats", "schema-error")] },
    ]);
    const budget = search.createSearchExecution(plan, 1, execution.queue);
    search.applySearchBatchProgress(budget, [{ unit: budget.queue[0], sources: [report("cn", "success", true)] }]);
    return {
      afterMixed,
      multiple: { nextIndex: multiple.nextIndex, completed: Object.keys(multiple.completedUnitIds), queue: multiple.queue.map((unit) => unit.id) },
      budget: { nextIndex: budget.nextIndex, completed: Object.keys(budget.completedUnitIds), queue: budget.queue.map((unit) => unit.id), hasMoreA: budget.hasMoreByUnit.a },
      timeoutFailed: sources.sourceFailed("timeout"),
    };
  });
  ok(r.timeoutFailed && r.afterMixed.nextIndex === 2
      && JSON.stringify(r.afterMixed.completed) === JSON.stringify(["a", "b"])
      && JSON.stringify(r.afterMixed.queue) === JSON.stringify(["a", "b", "c"]),
  "A 超时、B 成功时均结算本次尝试，随后从未执行的 C 继续", JSON.stringify(r.afterMixed));
  ok(r.multiple.nextIndex === 2
      && JSON.stringify(r.multiple.completed) === JSON.stringify(["a", "b"])
      && JSON.stringify(r.multiple.queue) === JSON.stringify(["a", "b"]),
  "同批多个失败均结束本次尝试，由独立重试入口重新执行", JSON.stringify(r.multiple));
  ok(r.budget.nextIndex === 1 && JSON.stringify(r.budget.completed) === JSON.stringify(["a"])
      && JSON.stringify(r.budget.queue) === JSON.stringify(["a", "b", "c"]) && r.budget.hasMoreA === true,
  "预算中断只结算已执行 A，未执行 B/C 与 A 的下一页事实均保留", JSON.stringify(r.budget));
}

/** 拿一批（岗位名, 公司）去跑真实的打分函数，返回每条的分 */
const score = (q, rows, variants = []) =>
  page.evaluate(
    async ({ q, rows, variants }) => {
      const m = await import("/src/lib/job-sources.ts");
      const g = m.termGroups(q, variants);
      return {
        groups: g.map((x) => ({ words: x.words, cjk: x.cjk })),
        scores: rows.map(([role, company]) => m.scoreHit({ role, company: company ?? "" }, g)),
      };
    },
    { q, rows, variants }
  );

/* ---------------------------------------------------------------------------
   一、子串匹配那个洞
--------------------------------------------------------------------------- */
console.log("\n一、拉丁词按整词比，不按子串");
{
  const { groups, scores } = await score("civil engineer", [
    ["Civil Engineer", "OpenAI"],
    ["Senior Civil Engineer, Infrastructure", "Fervo"],
    ["Enterprise Account Executive, Federal Civilian Sales", "Anthropic"],
    ["Regional Director, Federal Sales (CIVILIAN)", "Cohesity"],
    ["Civilian Personnel Officer", "Some Agency"],
  ]);
  ok(
    groups.length >= 1 && groups[0].words.includes("civil"),
    "engineer 当后缀剥掉，核心词剩 civil",
    JSON.stringify(groups[0].words)
  );
  ok(scores[0] > 0 && scores[1] > 0, "真的土木岗都留下", `${scores[0]} / ${scores[1]}`);
  ok(
    scores[2] === 0 && scores[3] === 0 && scores[4] === 0,
    "civilian 不再被 civil 命中（这是 08.11 实测到的原样例）",
    `[${scores.slice(2).join(", ")}]`
  );
}
{
  /* 同一个洞的其他形态：两个字母的词最容易误伤 */
  const { scores } = await score("ai", [
    ["AI Product Manager", "Acme"],
    ["Maintenance Technician", "Acme"],
    ["Available Now: Retail Associate", "Acme"],
    ["Said Consulting Partner", "Acme"],
  ]);
  ok(scores[0] > 0, "AI 岗留下", String(scores[0]));
  ok(
    scores[1] === 0 && scores[2] === 0 && scores[3] === 0,
    "maintenance / available / said 里的 ai 不算命中",
    `[${scores.slice(1).join(", ")}]`
  );
}
{
  const { scores } = await score("c++", [["Senior C++ Engineer", "Acme"], ["Communications Lead", "Acme"]]);
  ok(scores[0] > 0, "c++ 没被分词切没", String(scores[0]));
  ok(scores[1] === 0, "c++ 不会误命中别的词");
}

/* ---------------------------------------------------------------------------
   二、多词要求全中
--------------------------------------------------------------------------- */
console.log("\n二、多个核心词要全中，不是任一中");
{
  const { groups, scores } = await score("data scientist", [
    ["Senior Data Scientist", "Monzo"],
    ["Lead Data Scientist", "Monzo"],
    ["Manager, Software Engineering - Data Platform", "Figma"],
    ["Staff Product Manager-Cloud Data Protection", "Rubrik"],
    ["Specialist Solutions Architect - Data Warehousing", "Databricks"],
  ]);
  ok(groups[0].words.length === 2, "两个核心词都留着（scientist 不是后缀词）", JSON.stringify(groups[0].words));
  ok(scores[0] >= 100 && scores[1] >= 100, "真的数据科学家岗给到最高档", `${scores[0]} / ${scores[1]}`);
  ok(
    scores[2] < 60 && scores[3] < 60 && scores[4] < 60,
    "只沾了 data 的进不了强档（这三条是 08.11 实测排在最前面的）",
    `[${scores.slice(2).join(", ")}]`
  );
}
{
  /* 单复数要放过，不然搜 nurse 会漏掉一半 */
  const { scores } = await score("nurse", [
    ["Registered Nurse", "Kaiser"],
    ["Nurses - Night Shift", "Kaiser"],
    ["Nursery Manager", "GardenCo"],
  ]);
  ok(scores[0] > 0 && scores[1] > 0, "nurse 和 nurses 都算命中", `${scores[0]} / ${scores[1]}`);
  ok(scores[2] === 0, "nursery 不算 nurse", String(scores[2]));
}

/* ---------------------------------------------------------------------------
   三、中文按子串比（中文没有词边界）
--------------------------------------------------------------------------- */
console.log("\n三、中文仍按子串比，且和英文分组");
{
  const { groups, scores } = await score("产品经理", [
    ["支付产品经理-高级产品经理", "腾讯"],
    ["Agent产品经理（B端）", "美团"],
    ["Product Manager, Payments", "Stripe"],
    ["人力资源平台部-AI应用开发工程师", "腾讯"],
  ], ["product manager"]);
  ok(groups.length === 2, "原词和译词分成两组", JSON.stringify(groups.map((g) => g.words)));
  ok(
    groups.some((g) => g.cjk) && groups.some((g) => !g.cjk),
    "一组标成中日韩、一组标成拉丁"
  );
  ok(scores[0] > 0 && scores[1] > 0, "中文岗位命中", `${scores[0]} / ${scores[1]}`);
  ok(scores[2] > 0, "英文岗位靠译词也命中——这是分组的意义", String(scores[2]));
  ok(scores[3] === 0, "人力资源那条 AI 工程师岗不再混进产品经理里", String(scores[3]));
}
{
  /* 分组必须分开判：混成一个词袋再要求全中，等于永远不匹配 */
  const { scores } = await score("护士", [
    ["Registered Nurse", "Kaiser"],
    ["急诊科护士", "某医院"],
    ["Software Engineer", "Acme"],
  ], ["nurse"]);
  ok(scores[0] > 0, "「护士」经模型生成完整等价词 nurse 后，英文岗位能命中", String(scores[0]));
  ok(scores[1] > 0, "中文护士岗命中", String(scores[1]));
  ok(scores[2] === 0, "不相干的岗位排除");
}

{
  const roles = ["AI 产品经理", "AI产品经理", "ＡＩ　产品经理", "AI 工程师", "AI 平台开发工程师", "Maintenance Technician"];
  const compact = await score("AI产品经理", roles.map((role) => [role, "OpenAI"]), ["AI Product Manager"]);
  const spaced = await score("AI 产品经理", roles.map((role) => [role, "OpenAI"]), ["AI Product Manager"]);
  ok(compact.scores.slice(0, 3).every((score) => score === 120)
    && JSON.stringify(compact) === JSON.stringify(spaced),
  "中英混排岗位的普通空格、全角空格和全角字母不降低相关度，查询与标题双向一致", JSON.stringify({ compact, spaced }));
  ok(compact.scores[3] < 60 && compact.scores[4] < 60 && compact.scores[5] === 0,
  "空格归一化不把 AI 工程师当成产品强匹配，也不把 OpenAI 公司与 maintenance 子串凑成命中", JSON.stringify(compact.scores));
  const reverseCompact = await score("产品AI经理", [["产品 AI经理", "OpenAI"], ["产品AI经理", "OpenAI"]]);
  ok(reverseCompact.scores[0] === 120 && reverseCompact.scores[1] === 120,
  "中文接英文的另一侧交界同样忽略排版空格", JSON.stringify(reverseCompact));
  const searched = await page.evaluate(async (roles) => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const at = new Date().toISOString();
    try {
      const query = "AI产品经理";
      const target = { channelIds: ["openai-ashby"], queryVariants: ["AI Product Manager"],
        queryGroups: [{ id: "spacing-query", query, variants: ["AI Product Manager"] }] };
      const jobs = roles.map((role, index) => ({
        id: `spacing-${index}`, stableIdentity: `ashby:openai:spacing-${index}`,
        platformId: "ashby", companyId: "openai", channelId: "openai-ashby", matchedQueryIds: ["spacing-query"],
        role, company: "OpenAI", location: "上海",
        url: `https://jobs.ashbyhq.com/openai/spacing-${index}`,
        applyUrl: `https://jobs.ashbyhq.com/openai/spacing-${index}/application`,
        jd: "岗位职责：负责人工智能产品规划、用户研究、需求分析与跨团队交付，推动数据指标改进和功能上线。任职要求：五年以上产品管理经验，能够与设计和工程团队合作，具备清晰的沟通和优先级判断能力。".repeat(3),
        fetchedAt: at, source: { platformId: "ashby", platformLabel: "Ashby", companyId: "openai", channelId: "openai-ashby" },
        verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
      }));
      const read = async (selected) => {
        window.fetch = async () => Response.json({
          jobs: selected, sources: [{ id: "ats:openai:openai-ashby", platformId: "ashby", companyId: "openai", channelId: "openai-ashby",
            label: "OpenAI · Ashby", status: "success", rawCount: selected.length, matchedCount: selected.length,
            returnedCount: selected.length, requestCount: 1, fetchedAt: at, coverage: "complete", hasMore: false }],
          contractVersion: "official-job-v7", page: 1, hasMore: false, requestCount: 1, searchedAt: at,
        });
        const result = await sources.searchJobs(query, ["ats"], undefined, { lang: "zh" }, undefined, 1, undefined, target);
        return { roles: result.hits.map((hit) => hit.role), ids: result.hits.map((hit) => hit.id),
          sourceStatus: result.sources[0].status, keptCount: result.sources[0].keptCount };
      };
      return { single: await read(jobs.slice(0, 1)), mixed: await read(jobs) };
    } finally { window.fetch = original; }
  }, roles);
  ok(searched.single.ids.join(",") === "spacing-0" && searched.single.sourceStatus === "success" && searched.single.keptCount === 1,
  "原始 AI产品经理查询保留 OpenAI 的 AI 产品经理成功岗位，完整中文 JD 经过生产 searchJobs", JSON.stringify(searched.single));
  ok(JSON.stringify(searched.mixed.ids) === JSON.stringify(["spacing-0", "spacing-1", "spacing-2"])
    && searched.mixed.keptCount === 3 && searched.mixed.sourceStatus === "success",
  "同批三条真实产品强匹配不再筛掉带空格岗位，也不混入无关 AI 工程师或 maintenance", JSON.stringify(searched.mixed));
}

/* ---------------------------------------------------------------------------
   四、检索词整个是后缀词，不能一律放行
--------------------------------------------------------------------------- */
console.log("\n四、检索词整个是后缀词时不放行一切");
for (const q of ["engineer", "工程师", "manager"]) {
  const { groups, scores } = await score(q, [
    [q === "工程师" ? "机械工程师" : "Mechanical Engineer", "Acme"],
    ["インターンシップ・ワークショップ", "SomeCo"],
    ["Barista", "Cafe"],
  ]);
  ok(groups[0].words.length > 0, `「${q}」剥空后退回原词，核心词非空`, JSON.stringify(groups[0].words));
  ok(scores[1] === 0 && scores[2] === 0, `「${q}」不再把不相干的全放进来`, `[${scores[1]}, ${scores[2]}]`);
}

/* ---------------------------------------------------------------------------
   五、排序按相关度，不按日期
--------------------------------------------------------------------------- */
console.log("\n五、排序按相关度");
{
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-sources.ts");
    const g = m.termGroups("data scientist");
    const rows = [
      { role: "Manager, Software Engineering - Data Platform", company: "Figma", postedAt: "2026-08-11" },
      { role: "Senior Data Scientist", company: "Monzo", postedAt: "2026-01-02" },
      { role: "Data Scientist", company: "Monzo", postedAt: "2025-12-01" },
    ];
    return rows
      .map((h) => ({ role: h.role, score: m.scoreHit(h, g), at: h.postedAt }))
      .sort((a, b) => b.score - a.score || Date.parse(b.at) - Date.parse(a.at));
  });
  ok(
    r[0].role.includes("Data Scientist") && r[1].role.includes("Data Scientist"),
    "两条真岗位排在最新的那条无关岗位前面",
    r.map((x) => `${x.role.slice(0, 22)}(${x.score})`).join(" > ")
  );
  ok(r[r.length - 1].score < r[0].score, "无关的那条排到最后");
}

/* ---------------------------------------------------------------------------
   六、留法的两档：够用时从严，不够时放宽
--------------------------------------------------------------------------- */
console.log("\n六、结果够多时从严，不够时放宽");
{
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-sources.ts");
    const g = m.termGroups("data scientist");
    /* 二十条强命中 + 五条弱命中：够用，应该只留强的 */
    const many = [
      ...Array.from({ length: 20 }, (_, i) => ({ role: `Data Scientist ${i}`, company: "Co" })),
      ...Array.from({ length: 5 }, (_, i) => ({ role: `Data Platform Manager ${i}`, company: "Co" })),
    ].map((h) => m.scoreHit(h, g));
    /* 两条强命中 + 五条弱命中：不够，应该放宽 */
    const few = [
      ...Array.from({ length: 2 }, (_, i) => ({ role: `Data Scientist ${i}`, company: "Co" })),
      ...Array.from({ length: 5 }, (_, i) => ({ role: `Data Platform Manager ${i}`, company: "Co" })),
    ].map((h) => m.scoreHit(h, g));
    return {
      manyStrong: many.filter((s) => s >= 60).length,
      manyWeak: many.filter((s) => s > 0 && s < 60).length,
      fewStrong: few.filter((s) => s >= 60).length,
      fewWeak: few.filter((s) => s > 0 && s < 60).length,
    };
  });
  ok(r.manyStrong === 20 && r.manyWeak === 5, "强弱两档分得开", JSON.stringify(r));
  ok(r.manyStrong >= 12, "强档够十二条时，界面只该看到强档", `强 ${r.manyStrong}`);
  ok(r.fewStrong < 12 && r.fewWeak > 0, "强档不够十二条时有弱档可以放宽", `强 ${r.fewStrong} 弱 ${r.fewWeak}`);
}

/* ---------------------------------------------------------------------------
   七、语种按岗位判，不按来源猜
   ---------------------------------------------------------------------------
   2026.08.12 之前语种是写死在来源上的：cn 源算中文，另外七个算英文。
   两层错，这一节各守一层：

   一层是判错。同一个源里两种语言都有——外企在中国招的岗位用中文写，中国公司招的
   海外岗位用英文写；企业官网与公开岗位源里两种都不少。按源贴的标签一定对不上。

   一层更要紧：语种既然只是来源的标签，界面上就没地方摆它，用户唯一能碰到的开关是
   「勾哪几个源」。他一放宽来源，二十多万条英文岗位立刻灌满整屏——用户原话是
   「现在搜的岗位大量全是英文的」。所以这一节还要守住：某一档下不许混进另一种语言，
   「都要」那一档两段的条数要和总数对得上。
--------------------------------------------------------------------------- */
console.log("\n七、语种按岗位本身判");

/** 拿一批岗位跑真实的语种判定，返回每条判成什么 */
const langs = (rows) =>
  page.evaluate(async (rows) => {
    const m = await import("/src/lib/job-sources.ts");
    return rows.map((h) => m.detectJobLang(h));
  }, rows);

{
  const rows = [
    /* 中英混排的正典：标题几乎全是英文，正文是整篇中文。只看标题必判错，
       而这种写法在外企的中国岗位上到处都是。 */
    {
      role: "Senior Product Manager - 上海",
      jd: "岗位职责：负责支付产品线的规划与落地，与研发、设计、运营协作推进版本迭代。任职要求：五年以上互联网产品经验，有支付或金融相关背景者优先，熟悉数据分析工具。",
    },
    /* 反过来的一条：中文标题配一段英文样板正文。它在列表上是以中文示人的 */
    {
      role: "高级产品经理",
      jd: "We are an equal opportunity employer. All qualified applicants will receive consideration for employment without regard to race, colour, religion, sex, or national origin.",
    },
    /* 纯英文岗位，正文里带一个中文地名——不能因为这几个字就判成中文岗 */
    {
      role: "Staff Product Manager, Payments",
      jd: "You will own the payments roadmap end to end, partnering with engineering and design. Offices in San Francisco, London and 北京. Ten years of experience preferred.",
    },
    /* 纯中文岗位，正文里夹着一串英文技术词——同样不能被这些词带偏 */
    {
      role: "数据分析师",
      jd: "职责：搭建指标体系，输出经营分析报告。要求：熟练使用 SQL、Python、Tableau，有 A/B test 经验，本科及以上学历，三年以上相关经验。",
    },
    /* 搜索列表没有正文时只能按标题判，两种都要判得对 */
    { role: "Machine Learning Engineer", snippet: "" },
    { role: "算法工程师（推荐方向）", snippet: "" },
  ];
  const got = await langs(rows);
  ok(got[0] === "zh", "英文标题配中文正文判成中文岗（只看标题会判错的那一条）", got[0]);
  ok(got[1] === "zh", "中文标题配英文样板正文判成中文岗", got[1]);
  ok(got[2] === "en", "英文岗位正文里的「北京」不足以翻案", got[2]);
  ok(got[3] === "zh", "中文岗位正文里的 SQL、Python 不足以翻案", got[3]);
  ok(got[4] === "en" && got[5] === "zh", "没有正文时按标题判，两种都判得对", `[${got[4]}, ${got[5]}]`);
}

{
  /* 三档各自的把关。用假岗位跑真实的 passesFilters，不必先发一轮真实搜索。 */
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-sources.ts");
    const rows = [
      { id: "1", role: "支付产品经理", company: "腾讯", location: "深圳", snippet: "负责支付产品的规划与迭代，五年以上经验。", tags: [], url: "u", source: "cn", sourceLabel: "腾讯" },
      { id: "2", role: "数据分析师", company: "美团", location: "北京", snippet: "搭建指标体系，输出经营分析报告。", tags: [], url: "u", source: "cn", sourceLabel: "美团" },
      { id: "3", role: "Product Manager, Growth", company: "Stripe", location: "SF", snippet: "Own the growth roadmap end to end.", tags: [], url: "u", source: "ats", sourceLabel: "企业官网" },
      { id: "4", role: "Senior Data Scientist", company: "Monzo", location: "London", snippet: "Build models that inform lending decisions.", tags: [], url: "u", source: "ats", sourceLabel: "企业官网" },
      { id: "5", role: "Staff Product Manager", company: "Figma", location: "NY", snippet: "Lead a product area.", tags: [], url: "u", source: "ats", sourceLabel: "企业官网" },
    ].map((h) => ({ ...h, lang: m.detectJobLang(h) }));
    const keep = (lang) => rows.filter((h) => m.passesFilters(h, lang ? { lang } : {}));
    return {
      zh: keep("zh").map((h) => h.lang),
      en: keep("en").map((h) => h.lang),
      all: keep(null).map((h) => h.lang),
    };
  });
  ok(r.zh.length === 2 && r.zh.every((l) => l === "zh"), "中文档位下一条英文岗都没有", `留下 ${r.zh.length} 条`);
  ok(r.en.length === 3 && r.en.every((l) => l === "en"), "英文档位下一条中文岗都没有", `留下 ${r.en.length} 条`);
  ok(r.all.length === 5, "「都要」那一档两种都留着", `留下 ${r.all.length} 条`);
  ok(
    r.all.filter((l) => l === "zh").length === r.zh.length &&
      r.all.filter((l) => l === "en").length === r.en.length,
    "「都要」下两段的条数各自对得上单档搜出来的数",
    `中 ${r.zh.length} + 英 ${r.en.length} = ${r.all.length}`
  );
}

{
  /* 翻译不许悄悄替换掉他搜的东西。中文档位下发出去的必须还是中文词——
     从前是「中文词发给英文源之前一律先翻」，搜「产品经理」于是回来满屏英文岗。
     翻译本身要留着：英文那一档正靠它把「产品经理」对上 product manager。 */
  const { groups } = await score("产品经理", [["Product Manager", "Stripe"]], ["product manager"]);
  ok(
    groups.some((g) => g.cjk && g.words.includes("产品")),
    "中文原词这一组还在（中文档位靠它搜、靠它比）",
    JSON.stringify(groups.map((g) => g.words))
  );
  ok(
    groups.some((g) => !g.cjk && g.words.includes("product")),
    "译词那一组也还在（英文档位靠它比）"
  );
}
{
  /* 反方向也要通。很多人打的是「product manager」，看的却是中文岗位——
     没有这个方向，中文档下搜英文词只回一条，因为中文岗位名里不会出现 product。 */
  const { groups, scores } = await score("product manager", [
    ["支付产品经理", "腾讯"],
    ["Product Manager, Payments", "Stripe"],
    ["资深财务专员", "网易"],
  ], ["产品经理"]);
  ok(
    groups.some((g) => g.cjk && g.words.includes("产品")),
    "英文检索词也翻出中文那一组",
    JSON.stringify(groups.map((g) => g.words))
  );
  ok(scores[0] > 0 && scores[1] > 0, "中文岗位和英文岗位都认得出", `${scores[0]} / ${scores[1]}`);
  ok(scores[2] === 0, "不沾边的中文岗位没有跟着一起进来", String(scores[2]));
}
{
  /* 官方目录的翻译只能增加等价写法，不能把行业、方向或职级裁掉。 */
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-sources.ts");
    return {
      aiProduct: m.officialQueryVariants("AI产品经理", ["AI product manager"]),
      gameProduct: m.officialQueryVariants("游戏产品经理", ["game product manager"]),
      gameCommercialization: m.officialQueryVariants("游戏商业化", ["game commercialization"]),
      exactRole: m.officialQueryVariants("产品经理", ["product manager"]),
    };
  });
  ok(JSON.stringify(r.aiProduct) === JSON.stringify(["AI产品经理", "AI product manager"]),
    "AI 产品经理只增加保留 AI 方向的英文等价词", JSON.stringify(r.aiProduct));
  ok(JSON.stringify(r.gameProduct) === JSON.stringify(["游戏产品经理", "game product manager"]),
    "受控领域词与职位词可组合为完整英文岗位意图", JSON.stringify(r.gameProduct));
  ok(JSON.stringify(r.gameCommercialization) === JSON.stringify(["游戏商业化", "game commercialization"]),
    "游戏与商业化按受控概念组合，不依赖某个完整中文短语的硬编码", JSON.stringify(r.gameCommercialization));
  ok(JSON.stringify(r.exactRole) === JSON.stringify(["产品经理", "product manager"]),
    "完整职位词仍可生成严格等价英文查询", JSON.stringify(r.exactRole));
}
{
  /* 翻译能力必须覆盖任意合法职业，不能靠维护一小张白领职位对照表。 */
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-search.ts");
    const targets = ["厨师", "焊工", "保洁", "司机", "服务员"];
    const equivalents = { "厨师": "chef", "焊工": "welder", "保洁": "cleaner", "司机": "driver", "服务员": "waiter" };
    const translator = async (items) => Object.fromEntries(items.map((item) => [item, [equivalents[item]]]));
    const plan = await m.buildJobSearchPlan(targets, ["cn", "ats"], {}, undefined, translator);
    return {
      complete: plan.translationComplete,
      variants: Object.fromEntries(plan.targets.map((target) => [
        target.target,
        plan.queryEntries.find((query) => query.id === target.queryIds[0])?.variants,
      ])),
    };
  });
  const sourceText = await page.evaluate(async () => (await fetch("/src/lib/job-sources.ts")).text());
  const prompt = JSON.parse(readFileSync(join(ROOT, "prompts", "tasks.json"), "utf8")).tasks["job.translate_queries"];
  ok(r.complete && Object.entries({ "厨师": "chef", "焊工": "welder", "保洁": "cleaner", "司机": "driver", "服务员": "waiter" })
      .every(([target, translated]) => JSON.stringify(r.variants[target]) === JSON.stringify([target, translated])),
    "通用模型翻译覆盖现场与服务类职业，不再存在职业白名单", JSON.stringify(r));
  ok(!sourceText.includes("const ZH_EN") && !sourceText.includes("const EN_ZH")
      && prompt?.system?.includes("覆盖所有合法职业") && prompt?.system?.includes("不得只翻核心职位"),
    "岗位源不再内置有限双语词典，后端提示要求完整保留职业限定");
}
{
  /* 反方向只认整条对得上的，不做子串。「data architect」里有 architect，
     照子串会翻成「建筑师」，中文那一档就端上来一屏建筑设计岗。 */
  const { groups } = await score("data architect", [["数据架构师", "腾讯"]]);
  ok(
    !groups.some((g) => g.cjk && g.words.includes("建筑师")),
    "英文词按子串乱翻的路堵死了（architect 不该变成建筑师）",
    JSON.stringify(groups.map((g) => g.words))
  );
}

{
  /* 排序不许把中文岗埋在英文岗底下。同分时中文在前——这是个中文产品。 */
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-sources.ts");
    const g = m.termGroups("产品经理", ["product manager"]);
    const rows = [
      { role: "Product Manager", company: "Stripe", postedAt: "2026-08-11" },
      { role: "产品经理", company: "腾讯", postedAt: "2026-01-02" },
    ].map((h) => ({ ...h, lang: m.detectJobLang(h), score: m.scoreHit(h, g) }));
    return rows
      .sort((a, b) => b.score - a.score || (b.lang === "zh" ? 1 : 0) - (a.lang === "zh" ? 1 : 0))
      .map((h) => `${h.role}:${h.lang}:${h.score}`);
  });
  ok(r[0].startsWith("产品经理"), "同分时中文岗排在英文岗前面，哪怕英文那条更新", r.join(" > "));
}

/* ---------------------------------------------------------------------------
   八、明确的硬性门槛先排除，不交给模型改判
--------------------------------------------------------------------------- */
console.log("\n八、学历、毕业年份、经验和岗位方向走确定性门槛");
{
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-match.ts");
    const profile = m.candidateProfile("预计 2027 年毕业，本科学历，主攻推荐算法与机器学习。", ["算法工程师"], 2026);
    const productStructure = m.compileJobSearchPlan(["国际化增长产品经理"]).targets[0].structure;
    const structuredProfile = m.candidateProfile("", ["未分类目标"], 2026, [productStructure]);
    const gaps = (role, jd) => m.hardGapsFor({ role, jd, company: "测试公司" }, profile).map((gap) => gap.kind);
    return {
      profile,
      suitable: gaps("算法实习生", "面向 2027 届，本科及以上，经验不限。"),
      role: gaps("销售经理", "面向 2027 届，本科及以上，经验不限。"),
      experience: gaps("算法工程师", "要求 3-5 年机器学习经验，本科及以上。"),
      graduation: gaps("算法实习生", "仅面向 2026 届，本科及以上。"),
      degree: gaps("算法研究员", "要求博士学历及以上，面向 2027 届。"),
      unknown: gaps("算法工程师", "负责推荐系统研发，有相关经验者优先。"),
      structuredFamilies: structuredProfile.roleFamilies,
      structuredMismatch: m.hardGapsFor({ role: "销售经理", jd: "负责销售", company: "测试公司" }, structuredProfile).map((gap) => gap.kind),
    };
  });
  ok(r.profile.graduationYear === 2027 && r.profile.degree === 2, "从简历确定毕业年份与学历", JSON.stringify(r.profile));
  ok(r.suitable.length === 0, "符合硬条件的岗位保留", JSON.stringify(r.suitable));
  ok(r.role.includes("role"), "明显不同的岗位方向排除", JSON.stringify(r.role));
  ok(r.experience.includes("experience"), "明确超过候选人年限的岗位排除", JSON.stringify(r.experience));
  ok(r.graduation.includes("graduation"), "明确限制其他毕业届别的岗位排除", JSON.stringify(r.graduation));
  ok(r.degree.includes("degree"), "明确要求更高学历的岗位排除", JSON.stringify(r.degree));
  ok(r.unknown.length === 0, "证据不足时不误伤，留给软排序", JSON.stringify(r.unknown));
  ok(r.structuredFamilies.includes("product") && r.structuredMismatch.includes("role"), "目标结构实际参与职位方向硬门槛，不是仅用于展示", JSON.stringify(r));
}

{
  const src = await page.evaluate(async () => (await fetch("/src/screens/Discover.tsx")).text());
  const agentSrc = await page.evaluate(async () => (await fetch("/src/lib/agent-tools.ts")).text());
  ok(src.includes("dedupeJobHits"), "页面复用统一岗位去重，不再维护第二份公司岗位键");
  ok(src.includes('cancelRun("search:jobs")'), "搜索可由全局任务真正取消");
  ok(src.includes("recordPostProcessingUsage") && src.includes("publish(result.hits, result.hydration,") && src.includes("receipts") && src.includes("sources") && src.includes("execution"), "评分批次连同计划、执行游标、来源与正文补全事实持续保存");
  ok(!src.includes("q.slice(0, 5)"), "不会静默丢掉第五个之后的目标岗位");
  ok(src.includes("只重试失败来源") || src.includes("disc_retry_failed"), "失败来源有局部重试入口");
  ok(src.includes("createFailedSearchExecution(") && src.includes("savedSearchReceipts(verifiedSaved?.receipts)")
      && src.includes("failedRetryExecution")
      && /buildSourceAuditRows\(\s*!busy && showingDraft \? savedSourceReports\(storedVisibleDraft\?\.sources\) : sourceReports,\s*sources,\s*pendingSourceUnits,?\s*\)/.test(src),
    "页面局部重试与未完整来源展示共用当前草稿或已提交结果的持久回执和唯一来源身份");
  ok(src.includes("createSearchLoginContinuation") && src.includes("resolveSearchLoginContinuation")
      && src.includes('/login?next=${encodeURIComponent("/app/discover")}'),
  "登录前保存同一搜索身份，登录返回找岗位页后按原游标准确续跑");
  ok(src.includes("disc_partial_results") && src.includes("FitScore"),
    "结果页显示面向用户的简洁提示与统一匹配分，不暴露来源内部状态");
  ok(!src.includes("disc_retry_sources_named") && !src.includes("disc_more_source_count")
      && !src.includes("disc_search_usage") && src.includes("disc_source_audit_title"),
    "默认界面不泄露请求、缓存和游标诊断，但可展开核对每个公司来源终态");
  ok(src.includes("slice(0, visibleLimit)"), "长列表分页展示，不一次渲染全部结果");
  ok(src.includes("while (true)") && src.includes("previousCheckpoint") && src.includes("resumeExecution = pageExecution.execution")
      && agentSrc.includes("while (searched.execution.status") && agentSrc.includes("previousCheckpoint"),
    "页面与对话助手一次触发都会自动续跑未完成队列和后续页，不要求反复点击加载更多");
  ok(!agentSrc.includes("finalizeJobSearchHits") && agentSrc.includes("saveJobSearchCheckpoint"), "对话搜索使用共享核验结果发布路径，不把匹配分析作为前置条件");
  ok(agentSrc.includes("storedSearch?.resultContract === JOB_SEARCH_RESULT_CONTRACT_VERSION"),
    "对话助手不会续用旧准入契约留下的岗位批次");
  ok(src.includes("jobSearchResumeMatches(storedDraft?.resumeArtifactId, frozenResume.artifactId)")
      && src.includes("jobSearchResumeMatches(draftPlan.resumeArtifactId, frozenResume.artifactId)")
      && agentSrc.includes("jobSearchResumeMatches(savedDraft?.resumeArtifactId, frozenResume.artifactId)")
      && agentSrc.includes("jobSearchResumeMatches(draftPlan.resumeArtifactId, frozenResume.artifactId)"),
    "页面与对话助手都只续跑同一份简历成品所属的搜索草稿");
  ok(
    agentSrc.includes("isSearchExecutionState(savedExecution, savedPlan.id)")
      && agentSrc.includes("runJobSearchPlan(")
      && agentSrc.includes("createFailedSearchExecution(savedPlan, priorReceipts, exactSavedExecution)")
      && agentSrc.includes("continuation")
      && agentSrc.includes("mergeJobSearchReceipts(priorReceipts, searched.receipts)")
      && agentSrc.includes("sourceReportsFromReceipts(receipts, combined)")
      && agentSrc.includes("persistCheckpoint")
      && agentSrc.includes("saveJobSearchCheckpoint"),
    "对话助手继续搜索时复用同一计划、精确游标和历史回执，不重新编译一轮",
  );
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const previous = [{
      id: "cn:tencent", groupId: "cn", label: "腾讯", status: "success",
      fetchedCount: 2, keptCount: 2, fetchedAt: "2026-09-03T00:00:00.000Z", page: 1, hasMore: false,
    }];
    const recovered = search.recoverLegacyJobSearchExecution(
      ["游戏商业化"], ["cn", "ats"], { lang: "zh" }, previous,
    );
    return {
      version: recovered.plan.version,
      queries: recovered.plan.queries,
      execution: recovered.execution.version,
      queue: recovered.execution.queue.length,
      receipts: recovered.receipts.length,
      keptTencent: recovered.sources.some((source) => source.id === "cn:tencent" && source.status === "success"),
      staleAts: recovered.sources.some((source) => source.groupId === "ats" && source.status === "stale" && source.hasMore),
    };
  });
  ok(r.version === "job-search-plan-v8" && r.execution === "job-search-execution-v2" && r.queue > 0
      && r.receipts === 0 && r.keptTencent && r.staleAts
      && r.queries.includes("游戏商业化"),
  "旧搜索结果恢复为可续跑计划：保留原词与已知来源，缺失来源标 stale，不伪造历史回执或译词", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const now = new Date().toISOString();
    const base = { fetchedCount: 0, keptCount: 0, fetchedAt: now };
    const selection = sources.incompleteSourceRetrySelection([
      { ...base, id: "cn:tencent", groupId: "cn", label: "腾讯", status: "partial" },
      { ...base, id: "cn:netease", groupId: "cn", label: "网易", status: "success" },
      { ...base, id: "remotive", groupId: "remotive", label: "Remotive", status: "network-error" },
      { ...base, id: "ats", groupId: "ats", label: "企业官网", status: "schema-error" },
      { ...base, id: "ats-insufficient", groupId: "ats", label: "企业官网", status: "source-insufficient" },
      { ...base, id: "jobicy", groupId: "jobicy", label: "Jobicy", status: "timeout" },
      { ...base, id: "index", groupId: "index", label: "索引", status: "stale" },
    ]);
    return {
      reports: selection.reports.map((report) => `${report.groupId}:${report.status}`),
      sourceIds: selection.sourceIds,
      cnSourceIds: selection.cnSourceIds,
    };
  });
  ok(JSON.stringify(r.reports) === JSON.stringify([
    "cn:partial", "ats:schema-error",
  ]) && JSON.stringify(r.sourceIds) === JSON.stringify(["cn", "ats"])
      && JSON.stringify(r.cnSourceIds) === JSON.stringify(["tencent"]),
  "只重试当前官方来源的可恢复错误；历史聚合源、成功、stale 和来源不足均不混入", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const resumeA = "resume-a@r1:hash-a";
    const resumeB = "resume-b@r1:hash-b";
    const plan = search.compileJobSearchPlan(["product manager"], ["ats"], { lang: "en" }, {}, false, resumeA);
    const hit = { id: "same", source: "ats", sourceLabel: "Ashby", company: "Acme", role: "Product Manager", location: "Shanghai", url: "https://jobs.ashbyhq.com/acme/1", tags: [], snippet: "Product Manager", jd: "Complete product manager job description" };
    const previous = [{ ...hit, score: 88, why: "已有匹配依据", gap: "已有缺口", resumeArtifactId: resumeA }];
    const finalized = await search.finalizeJobSearchHits(plan, [hit], { text: "", artifactId: resumeA }, undefined, previous);
    const changed = await search.finalizeJobSearchHits(
      search.compileJobSearchPlan(["product manager"], ["ats"], { lang: "en" }, {}, false, resumeB),
      [hit],
      { text: "产品经理简历已修改", artifactId: resumeB },
      undefined,
      previous,
      undefined,
      0,
    );
    return {
      score: finalized.hits[0]?.score,
      why: finalized.hits[0]?.why,
      gap: finalized.hits[0]?.gap,
      changedScore: changed.hits[0]?.score,
      changedArtifact: changed.hits[0]?.resumeArtifactId,
    };
  });
  ok(r.score === 88 && r.why === "已有匹配依据" && r.gap === "已有缺口", "同一简历成品加载更多或重试会保留未变化岗位的匹配依据", JSON.stringify(r));
  ok(r.changedScore === -1 && r.changedArtifact === "resume-b@r1:hash-b", "修改或切换简历后不复用上一份简历的岗位评分", JSON.stringify(r));
}

/* 2026-09-08：真实双目标、27 批目录在第 11 批（Oscar Health 起）遇到托管请求
   故障。用生产计划/执行器/适配器验证暂停边界，不把网关失败模拟成企业回执。 */
{
  const results = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const { ApiError } = await import("/src/lib/api.ts");
    const { errText, errTag } = await import("/src/lib/err-text.ts");
    const { tr } = await import("/src/i18n.tsx");
    const original = window.fetch;
    const at = "2026-09-08T00:00:00.000Z";
    const cnIdentities = sources.SOURCE_AUDIT_IDENTITIES.filter((source) => source.groupId === "cn");
    const reply = (body, failedChannel) => {
      const channelId = body.channelIds[0];
      const identity = sources.SOURCE_AUDIT_IDENTITIES.find((source) => source.channelId === channelId);
      const companyId = identity.id.split(":")[1];
      return {
        jobs: [{
          id: `request-fixture-${channelId}`, stableIdentity: `ashby:${companyId}:${channelId}`,
          platformId: "ashby", companyId, channelId,
          matchedQueryIds: body.queryGroups.map((group) => group.id),
          role: "AI产品经理", company: `Fixture ${companyId}`, location: "上海",
          url: `https://jobs.ashbyhq.com/${companyId}/${channelId}`,
          applyUrl: `https://jobs.ashbyhq.com/${companyId}/${channelId}/application`,
          jd: "岗位职责：负责人工智能产品规划、用户研究、需求分析与跨团队交付，推动数据指标改进和功能上线。任职要求：五年以上产品管理经验，能够与设计和工程团队合作，具备清晰的沟通和优先级判断能力。",
          fetchedAt: at,
          source: { platformId: "ashby", platformLabel: "Ashby", companyId, channelId },
          verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
        }],
        sources: body.channelIds.map((channelId, index) => {
          const identity = sources.SOURCE_AUDIT_IDENTITIES.find((source) => source.channelId === channelId);
          return { id: identity.id, platformId: "ashby", companyId: identity.id.split(":")[1], channelId,
            label: identity.label, status: channelId === failedChannel ? "network-error" : index ? "zero-results" : "success",
            rawCount: index ? 0 : 1, matchedCount: index ? 0 : 1, returnedCount: index ? 0 : 1,
            requestCount: 1, fetchedAt: at, coverage: "complete", hasMore: false,
            detail: channelId === failedChannel ? "fixture-enterprise-connection-reset" : undefined };
        }),
        contractVersion: "official-job-v7", searchedAt: at, page: body.page, hasMore: false,
        requestCount: body.channelIds.length,
        coverage: { state: "complete", totalChannels: body.channelIds.length, startedChannels: body.channelIds.length, pendingChannels: 0, remainingChannels: 0 },
      };
    };
    const cases = [];
    try {
      for (const mode of ["429", "503", "offline", "mixed-success", "enterprise-failure"]) {
        const plan = search.compileJobSearchPlan(["AI产品经理", "游戏商业化"], ["cn", "ats"], { lang: "zh" },
          { "ai产品经理": ["AI product manager"], "游戏商业化": ["game monetization"] }, true, null);
        const initial = search.createSearchExecution(plan);
        const official = initial.queue.filter((unit) => unit.sourceId === "ats");
        let latest = { plan, execution: initial, hits: [], sources: [], receipts: [] };
        let error, requestFailure, recovery = false;
        const calls = [], resumedCalls = [];
        const marker = `fixture-transport-${mode}`;
        const failedChannel = official[10].channelIds[1];
        window.fetch = async (input, init = {}) => {
          if (String(input).includes("/api/cn-jobs")) return Response.json({ jobs: [], sources: cnIdentities.map((source) => ({
            id: source.cnSourceId, label: source.label, status: "zero-results", count: 0,
            requestCount: 1, fetchedAt: at, page: 1, hasMore: false,
          })) });
          const body = JSON.parse(String(init.body || "{}"));
          (recovery ? resumedCalls : calls).push(body);
          const denied = !recovery && calls.length > 10 && mode !== "enterprise-failure"
            && !(mode === "mixed-success" && calls.length === 12);
          if (denied) {
            if (mode === "offline") { requestFailure = new TypeError(marker); throw requestFailure; }
            return Response.json({ error: marker }, { status: mode === "429" ? 429 : 503 });
          }
          return Response.json(reply(body, mode === "enterprise-failure" ? failedChannel : undefined));
        };
        try {
          latest = await search.runJobSearchPlan(plan, undefined, (_receipt, partial) => { latest = partial; });
        } catch (caught) { error = caught; }
        error ??= latest.requestFailures?.[0]?.error;
        const saved = JSON.parse(JSON.stringify(latest));
        const pending = saved.execution.queue.filter((unit) => !saved.execution.completedUnitIds[unit.id]);
        const finishedChannels = saved.receipts.flatMap((receipt) => receipt.channelIds || []);
        const audit = sources.buildSourceAuditRows(saved.sources, ["ats"], pending);
        const beforeRecovery = {
          calls: calls.length, firstDenied: calls[10]?.channelIds[0], officialBatches: official.length,
          pending: pending.length, completed: Object.keys(saved.execution.completedUnitIds).length,
          hits: saved.hits.length, hasA: saved.hits.some((hit) => hit.channelId === official[0].channelIds[0]),
          requestFailures: latest.requestFailures?.length ?? 0,
          failedSources: saved.sources.filter((source) => sources.sourceFailed(source.status)).length,
          continuableSources: audit.filter((source) => source.state === "continuable").length,
          diagnostic: error && { api: error instanceof ApiError, kind: error.kind, status: error.status,
            message: error.message, text: errText(error, (key) => tr("zh", key)), tag: errTag(error) },
          expectedMessage: mode === "offline" ? requestFailure?.message : JSON.stringify({ error: marker }),
        };
        recovery = true;
        const resumed = await search.runJobSearchPlan(saved.plan, undefined, undefined, saved.execution);
        const combinedHits = sources.dedupeJobHits([...saved.hits, ...resumed.hits]);
        const expectedRequests = pending.map((unit) => ({ channels: unit.channelIds, page: unit.page, cursor: unit.cursor }));
        const actualRequests = resumedCalls.map((body) => ({ channels: body.channelIds, page: body.page, cursor: body.cursor }));
        cases.push({ mode, before: beforeRecovery,
          resumed: { calls: resumedCalls.length, exactQueue: JSON.stringify(actualRequests) === JSON.stringify(expectedRequests),
            rereadCompleted: resumedCalls.some((body) => body.channelIds.some((channel) => finishedChannels.includes(channel))),
            hasA: combinedHits.some((hit) => hit.channelId === official[0].channelIds[0]), hits: combinedHits.length,
            status: resumed.execution.status },
          enterprise: saved.sources.find((source) => source.channelId === failedChannel),
        });
      }
      return cases;
    } finally { window.fetch = original; }
  });
  for (const result of results.filter((result) => result.mode !== "enterprise-failure")) {
    const mixed = result.mode === "mixed-success";
    ok(result.before.officialBatches === 27 && result.before.firstDenied === "oscar-health-greenhouse"
      && result.before.calls === 14 && result.before.pending === (mixed ? 16 : 17)
      && result.before.completed === (mixed ? 13 : 12) && result.before.failedSources === 0
      && result.before.requestFailures === (mixed ? 3 : 4)
      && result.before.continuableSources === (mixed ? 126 : 134)
      && result.before.hasA && result.before.hits === (mixed ? 11 : 10),
    `${result.mode}：第 11 批请求故障暂停后续目录，保留成功岗位及同批已成功回执`, JSON.stringify(result.before));
    ok(result.resumed.calls === result.before.pending && result.resumed.exactQueue
      && !result.resumed.rereadCompleted && result.resumed.hasA && result.resumed.hits === 27
      && result.resumed.status === "exhausted",
    `${result.mode}：序列化检查点只重试原待执行批次，已完成来源不重读且成功岗位不丢失`, JSON.stringify(result.resumed));
    ok(result.before.diagnostic?.api && result.before.diagnostic.kind === (result.mode === "offline" ? "offline" : result.mode === "429" ? "rate-limit" : "overloaded")
      && result.before.diagnostic.status === (result.mode === "offline" ? undefined : result.mode === "429" ? 429 : 503)
      && result.before.diagnostic.message === result.before.expectedMessage
      && !result.before.diagnostic.text.includes("fixture-transport") && !result.before.diagnostic.tag.includes("fixture-transport"),
    `${result.mode}：原始状态与诊断完整传递，界面及持久错误标签不泄露响应正文`);
  }
  const enterprise = results.find((result) => result.mode === "enterprise-failure");
  ok(enterprise.before.calls === 27 && !enterprise.before.diagnostic && enterprise.before.pending === 0
    && enterprise.before.failedSources === 1 && enterprise.enterprise.status === "network-error"
    && enterprise.enterprise.detail.includes("fixture-enterprise-connection-reset"),
  "真实企业单源失败仍继续其他 213 个入口，不误停为托管请求故障", JSON.stringify(enterprise.before));
}

{
  const results = await page.evaluate(async () => {
    const [store, search, sources, tools, i18n] = await Promise.all([
      import("/src/data/store.ts"), import("/src/lib/job-search.ts"), import("/src/lib/job-sources.ts"),
      import("/src/lib/agent-tools.ts"), import("/src/i18n.tsx"),
    ]);
    const originalWorkspace = store.getWorkspace();
    const originalFetch = window.fetch;
    const artifactId = store.currentResumeArtifact(originalWorkspace)?.artifactId ?? null;
    const results = [];
    try {
      for (const mode of ["chinese-fallback", "company-fallback"]) {
        store.replaceWorkspace(originalWorkspace);
        const lang = mode === "chinese-fallback" ? "zh" : "en";
        const companies = mode === "company-fallback" ? ["Fixture Company"] : undefined;
        const plan = search.compileJobSearchPlan(["Product Manager"], sources.INTL_SOURCE_IDS,
          { remoteOnly: false, companies, lang }, {}, true, artifactId);
        const initial = search.createSearchExecution(plan);
        const unit = initial.queue[0];
        const single = search.createSearchExecution(plan, 1, [unit]);
        const at = new Date().toISOString();
        store.saveJobSearch(plan.queries, [{ id: "protected-formal-snapshot" }], {
          plan, execution: { ...search.createSearchExecution(plan, 1, []), status: "exhausted" },
          sources: [], receipts: [], resumeArtifactId: artifactId,
        });
        store.saveJobSearchDraft(plan.queries, [], { plan, execution: single, sources: [], receipts: [], resumeArtifactId: artifactId });
        const calls = [];
        window.fetch = async (input, init = {}) => {
          const url = String(input instanceof Request ? input.url : input);
          if (!url.endsWith("/api/job-search")) throw new Error("Unexpected search expansion fixture: " + url);
          calls.push(JSON.parse(String(init.body)));
          return Response.json({ error: "fixture-zero-gateway-failure" }, { status: 503 });
        };
        const output = await tools.toolByName("search_jobs").run({ query: "Product Manager", lang, companies, region: "intl" }, {
          signal: new AbortController().signal, t: (key, vars) => i18n.tr("zh", key, vars), commit: (effect) => effect(),
        });
        const saved = store.getWorkspace().jobSearch;
        results.push({ mode, calls: calls.length, onlyOriginal: calls.every((body) => JSON.stringify(body.channelIds) === JSON.stringify(unit.channelIds)),
          content: output.content, link: output.link, empty: output.empty,
          protectedFormal: saved.hits[0]?.id === "protected-formal-snapshot", draft: !!saved.draft,
          pending: saved.draft.execution.queue.filter((item) => !saved.draft.execution.completedUnitIds[item.id]).length,
          failedSources: saved.draft.sources.filter((source) => sources.sourceFailed(source.status)).length,
          leakedDiagnostic: JSON.stringify(saved).includes("fixture-zero-gateway-failure"), at });
      }
      return results;
    } finally { window.fetch = originalFetch; store.replaceWorkspace(originalWorkspace); }
  });
  for (const result of results) ok(result.calls === 1 && result.onlyOriginal && result.protectedFormal && result.draft
    && result.pending === 1 && result.failedSources === 0 && !result.leakedDiagnostic && !result.empty
    && result.content.includes("暂时未完成") && result.content.includes("可继续检索")
    && !result.content.includes("fixture-zero-gateway-failure")
    && result.link?.kind === "screen" && result.link?.id === "/app/discover",
  `${result.mode}：助手请求暂停且零结果时不扩搜、不覆盖快照，提供真实继续入口`, JSON.stringify(result));
}

/* ---------------------------------------------------------------------------
   九、整体软截止时间
--------------------------------------------------------------------------- */
console.log("\n九、单个慢来源不再拖住整轮检索");
{
  const r = await page.evaluate(async () => {
    const original = window.fetch;
    window.fetch = (_url, init = {}) =>
      new Promise((_resolve, reject) => {
        const abort = () => reject(new DOMException("已取消", "AbortError"));
        if (init.signal?.aborted) abort();
        else init.signal?.addEventListener("abort", abort, { once: true });
      });
    try {
      const m = await import("/src/lib/job-sources.ts");
      const started = performance.now();
      const out = await m.searchJobs("product manager", ["ats"], undefined, { lang: "en" }, 40);
      return {
        elapsed: performance.now() - started,
        hits: out.hits.length,
        status: out.sources[0]?.status ?? "",
        deadline: m.SEARCH_DEADLINE_MS,
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.deadline === 35_000, "生产检索为公开招聘服务保留 35 秒响应时间", String(r.deadline));
  ok(r.elapsed < 500, "慢来源在测试截止时间到达后立即收尾", `${Math.round(r.elapsed)} ms`);
  ok(r.hits === 0 && r.status === "timeout", "超时来源明确标记为 timeout，不伪装成零结果", r.status);
}

console.log("\n十、复合目标会形成完整、可追溯的搜索计划");
{
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-search.ts");
    const targets = ["AI产品经理", "游戏商业化", "产品总监 AI", "游戏策划 高级", "AI应用产品", "游戏运营 总监", "战略产品经理", "创新业务负责人"];
    const equivalents = {
      "AI产品经理": "AI product manager",
      "游戏商业化": "game monetization",
      "产品总监 AI": "AI director of product",
      "游戏策划 高级": "senior game designer",
      "AI应用产品": "AI application product manager",
      "游戏运营 总监": "director of game operations",
      "战略产品经理": "strategic product manager",
      "创新业务负责人": "head of innovation business",
      "AI解决方案架构师": "AI solutions architect",
      "自动化测试工程师": "test automation engineer",
      "国际化增长产品经理": "international growth product manager",
      "机器学习平台高级研发工程师": "senior machine learning platform development engineer",
      "量化交易系统工程师": "quantitative trading systems engineer",
    };
    const identity = (value) => value.normalize("NFKC").toLocaleLowerCase().replace(/[，,、/|]+/g, " ").replace(/\s+/g, "").trim();
    const translator = async (items) => Object.fromEntries(items.map((item) => [identity(item), [equivalents[item]]]));
    const plan = await m.buildJobSearchPlan(targets, [], {}, undefined, translator);
    const architect = await m.buildJobSearchPlan(["AI解决方案架构师"], [], {}, undefined, translator);
    const complex = await Promise.all(["自动化测试工程师", "国际化增长产品经理", "机器学习平台高级研发工程师", "量化交易系统工程师"]
      .map((target) => m.buildJobSearchPlan([target], [], {}, undefined, translator)));
    return {
      version: plan.version,
      translationComplete: plan.translationComplete,
      targets: plan.targets.map((x) => x.target),
      queries: plan.queries,
      allHaveQueries: plan.targets.every((x) => x.queryIds.length > 0),
      allStable: plan.targets.every((x) => x.id && x.queryIds.every((id) => plan.queryEntries.some((query) => query.id === id))),
      targetQueries: Object.fromEntries(plan.targets.map((target) => [target.target, target.queryIds.map((id) => plan.queryEntries.find((query) => query.id === id)?.text)])),
      targetBases: Object.fromEntries(plan.targets.map((target) => [target.target, target.queryIds.map((id) => plan.queryEntries.find((query) => query.id === id)?.basis)])),
      structures: Object.fromEntries(plan.targets.map((target) => [target.target, target.structure])),
      architect: architect.queries,
      architectStructure: architect.targets[0]?.structure,
      complex: Object.fromEntries(complex.map((item) => [item.titles[0], item.queries])),
      complexStructures: Object.fromEntries(complex.map((item) => [item.titles[0], item.targets[0]?.structure])),
    };
  });
  ok(r.version === "job-search-plan-v8" && r.translationComplete && r.targets.length === 8 && r.allHaveQueries && r.allStable, "八个目标全部进入同一版本化计划，没有硬编码上限", `${r.targets.length} 个目标`);
  ok(r.queries.length >= 8, "原词全部保留，并可由通用岗位/领域规则扩展", `${r.queries.length} 个查询`);
  ok(JSON.stringify(r.targetQueries["AI产品经理"]) === JSON.stringify(["AI产品经理", "AI product manager", "AI 产品经理"]), "AI 产品目标保留原词并记录英文等价词与规范写法", JSON.stringify(r.targetQueries["AI产品经理"]));
  ok(JSON.stringify(r.targetQueries["游戏商业化"].slice(0, 2)) === JSON.stringify(["游戏商业化", "game monetization"]), "中文复合目标生成可追溯英文等价词且不裁掉业务方向", JSON.stringify(r.targetQueries["游戏商业化"]));
  ok(r.targetQueries["游戏策划 高级"].includes("游戏策划 高级") && r.targetQueries["游戏策划 高级"].includes("senior game designer"), "后置级别词不会改变或丢掉岗位语义", JSON.stringify(r.targetQueries["游戏策划 高级"]));
  ok(r.targetQueries["AI应用产品"].includes("AI应用产品") && r.targetQueries["AI应用产品"].includes("AI application product manager"), "AI 应用产品的领域与岗位始终同时保留", JSON.stringify(r.targetQueries["AI应用产品"]));
  ok(r.targetQueries["游戏运营 总监"].includes("游戏运营 总监") && r.targetQueries["游戏运营 总监"].includes("director of game operations"), "空格分隔的后置职级不再降级成泛岗位", JSON.stringify(r.targetQueries["游戏运营 总监"]));
  ok(r.targetQueries["产品总监 AI"].includes("AI 产品总监")
      && r.targetQueries["产品总监 AI"].includes("AI director of product")
      && r.targetQueries["产品总监 AI"].every((query) => /AI/i.test(query)
        && (query.includes("产品总监") || query.includes("director of product"))),
  "尾部拉丁方向可等价前置或完整翻译，但不删除方向或职级", JSON.stringify(r.targetQueries["产品总监 AI"]));
  ok(r.targetQueries["创新业务负责人"].includes("创新业务负责人") && r.targetQueries["创新业务负责人"].includes("head of innovation business"), "长中文目标不裁成另一岗位", JSON.stringify(r.targetQueries["创新业务负责人"]));
  ok(!Object.values(r.targetQueries).flat().some((query) => ["AI 经理", "总监 AI", "策划高级"].includes(query)), "原样八项不生成丢失职能或领域的失真查询", JSON.stringify(r.targetQueries));
  ok(r.architect.includes("AI解决方案架构师") && r.architect.includes("AI solutions architect") && !r.architect.some((query) => query === "解决方案架构师" || query === "AI 师" || query === "AI师"), "解决方案架构师保留 AI 方向与完整职位结构", JSON.stringify(r.architect));
  const complexEquivalent = {
    "自动化测试工程师": "test automation engineer",
    "国际化增长产品经理": "international growth product manager",
    "机器学习平台高级研发工程师": "senior machine learning platform development engineer",
    "量化交易系统工程师": "quantitative trading systems engineer",
  };
  ok(Object.entries(r.complex).every(([original, queries]) => queries[0] === original && queries.includes(complexEquivalent[original])), "复杂岗位原词始终是主查询，模型等价词完整保留方向、级别与岗位", JSON.stringify(r.complex));
  ok(Object.values(r.structures).every((structure) => structure.original && structure.roleCategory && Array.isArray(structure.businessDirection) && Array.isArray(structure.levels) && Array.isArray(structure.languages)), "每个目标保存有类型的职位、方向、级别与语言结构", JSON.stringify(r.architectStructure));
  const expectedStructures = {
    "AI产品经理": ["产品经理", ["AI"], []],
    "游戏商业化": ["商业化", ["游戏"], []],
    "产品总监 AI": ["产品", ["AI"], ["总监"]],
    "游戏策划 高级": ["游戏策划", [], ["高级"]],
    "AI应用产品": ["产品", ["AI应用"], []],
    "游戏运营 总监": ["游戏运营", [], ["总监"]],
    "战略产品经理": ["产品经理", ["战略"], []],
    "创新业务负责人": ["业务", ["创新"], ["负责人"]],
    "自动化测试工程师": ["测试工程师", ["自动化"], []],
    "国际化增长产品经理": ["产品经理", ["国际化增长"], []],
    "机器学习平台高级研发工程师": ["研发工程师", ["机器学习平台"], ["高级"]],
    "量化交易系统工程师": ["系统工程师", ["量化交易"], []],
  };
  const actualStructures = { ...r.structures, ...r.complexStructures };
  for (const [target, expected] of Object.entries(expectedStructures)) {
    const structure = actualStructures[target];
    ok(structure?.roleCategory === expected[0]
      && JSON.stringify(structure.businessDirection) === JSON.stringify(expected[1])
      && JSON.stringify(structure.levels) === JSON.stringify(expected[2]),
    `${target} 拆成受控职位、业务方向与级别`, JSON.stringify(structure));
  }
  ok(r.structures["AI产品经理"].languages.includes("zh") && r.structures["AI产品经理"].languages.includes("en")
    && Array.isArray(r.structures["AI产品经理"].employmentTypes), "语言与用工类型进入结构契约", JSON.stringify(r.structures["AI产品经理"]));
  ok(Object.values(r.targetQueries).every((queries) => queries.every((query) => typeof query === "string" && query.length > 0)),
    "结构查询组合只增加完整、可执行的查询", JSON.stringify(r.targetQueries));
  ok(Object.entries(r.structures).every(([target, structure]) => r.targetBases[target].every((basis) => basis.role.includes(structure.roleCategory)
    && JSON.stringify(basis.businessDirection) === JSON.stringify(structure.businessDirection)
    && JSON.stringify(basis.levels) === JSON.stringify(structure.levels))),
  "每条实际查询携带同一结构依据，可解释其职位、方向与级别", JSON.stringify(r.targetBases));
  console.log("  计划展开（原样输入 → 实际查询）　" + JSON.stringify(r.targetQueries));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const plan = search.compileJobSearchPlan(["AI产品经理", "AI 产品经理"], ["cn", "ats", "remotive"], {});
    const execution = search.createSearchExecution(plan);
    const reasonByQuery = new Map(plan.queryEntries.map((entry) => [entry.id, entry.reason]));
    const atsReasons = execution.queue
      .filter((unit) => unit.sourceId === "ats")
      .map((unit) => reasonByQuery.get(unit.queryId));
    const cnReasons = execution.queue
      .filter((unit) => unit.sourceId === "cn")
      .map((unit) => reasonByQuery.get(unit.queryId));
    return {
      targets: plan.targets,
      queryCount: plan.queryEntries.length,
      originalCount: plan.queryEntries.filter((entry) => entry.reason === "original").length,
      atsChannelCount: sources.OFFICIAL_ATS_CHANNEL_IDS.length,
      atsCoveredChannels: execution.queue
        .filter((unit) => unit.sourceId === "ats")
        .flatMap((unit) => unit.channelIds ?? (unit.channelId ? [unit.channelId] : [])).length,
      atsReasons,
      cnReasons,
      remotiveCount: execution.queue.filter((unit) => unit.sourceId === "remotive").length,
    };
  });
  ok(r.targets.length === 1 && r.targets[0]?.target === "AI产品经理"
      && r.atsReasons.length === Math.ceil(r.atsChannelCount / 8)
      && r.atsCoveredChannels === r.atsChannelCount
      && r.atsReasons.every((reason) => reason === "original")
      && r.cnReasons.length === r.originalCount && r.cnReasons.every((reason) => reason === "original")
      && r.remotiveCount === 0,
  "空格差异不会重复搜索；仅官方来源接收一次原始目标，聚合源被淘汰", JSON.stringify(r));
}

console.log("\n十一、实时来源边界、字段变化与跨来源去重");
{
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const seen = [];
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        seen.push(body);
        return new Response(JSON.stringify({
          jobs: [], sources: [{
            id: "ats:test:test", platformId: "ashby", companyId: "test", channelId: "test",
            label: "Test · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
            returnedCount: 0, requestCount: 1, fetchedAt: new Date().toISOString(),
            coverage: "complete", hasMore: false,
          }],
          resultStatus: "zero-results", page: 1, hasMore: false,
          coverage: { state: "complete", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
          contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const bilingualAts = await m.searchJobs("AI产品经理", ["ats"], undefined, {}, 1_000, 1, undefined, {
        queryVariants: ["AI product manager"],
      });
      const bilingualLiveCalls = seen.length;
      const ats = await m.searchJobs("product manager", ["ats"], undefined, { lang: "en" }, 1_000, 2);
      const beforeRetired = seen.length;
      const retired = await m.searchJobs("product manager", ["remotive"], undefined, { lang: "en" }, 1_000, 1);
      const deduped = m.dedupeJobHits([
        { id: "ats:1", source: "ats", sourceLabel: "企业官网", company: "Acme", role: "Product Manager", location: "Shanghai, China", url: "https://jobs.acme.com/pm?utm_source=a", postedAt: "2026-08-20T00:00:00Z", comp: "$100k", tags: ["official"], snippet: "" },
        { id: "board:2", source: "board", sourceLabel: "企业招聘页", company: "Acme", role: "Product Manager", location: "上海", url: "https://jobs.acme.com/pm?ref=x", postedAt: "2026-08-20T10:00:00Z", comp: "$100k", tags: ["verified"], snippet: "", jd: "完整正文" },
        { id: "ats:other", source: "ats", sourceLabel: "企业官网", company: "Acme", role: "Product Manager", location: "上海", url: "https://jobs.acme.com/pm-other", postedAt: "2026-08-21T00:00:00Z", tags: [], snippet: "不同编制" },
        { id: "ats:3", source: "ats", sourceLabel: "企业官网", company: "Acme", role: "Product Manager", location: "北京", url: "https://jobs.acme.com/pm-beijing", tags: [], snippet: "" },
        { id: "ats:data-1", source: "ats", sourceLabel: "企业官网", company: "Acme", role: "Data Product Manager", location: "上海", url: "https://jobs.acme.com/data-pm-1", postedAt: "2026-08-18T00:00:00Z", comp: "$110k", tags: [], snippet: "负责数据产品 A" },
        { id: "ats:data-2", source: "ats", sourceLabel: "Acme ATS 2", company: "Acme", role: "Data Product Manager", location: "上海", url: "https://careers.acme.cn/data-pm-2", postedAt: "2026-08-18T06:00:00Z", comp: "$110k", tags: [], snippet: "负责数据产品 B" },
      ]);
      const mergedShanghai = deduped.find((hit) => hit.role === "Product Manager" && /Shanghai|上海/.test(hit.location) && hit.sourceRefs?.length === 2);
      const threeWay = m.dedupeJobHits([
        { id: "ats:tri-a", stableIdentity: "ashby:acme:tri", source: "ats", sourceLabel: "职位页", company: "Acme", role: "Growth Lead", location: "上海", employmentType: "全职", deadlineAt: "2026-09-10", applyUrl: "https://jobs.ashbyhq.com/acme/tri/application", url: "https://jobs.ashbyhq.com/acme/tri", tags: [], snippet: "A" },
        { id: "ats:tri-b", stableIdentity: "ashby:acme:tri", source: "ats", sourceLabel: "列表页", company: "Acme", role: "Growth Lead", location: "北京", employmentType: "Permanent", deadlineAt: "2026-09-12", applyUrl: "https://jobs.ashbyhq.com/acme/tri/apply", url: "https://jobs.ashbyhq.com/acme/tri", tags: [], snippet: "B" },
        { id: "ats:tri-c", stableIdentity: "ashby:acme:tri", source: "ats", sourceLabel: "申请页", company: "Acme", role: "Growth Lead", location: "深圳", employmentType: "Employee", deadlineAt: "2026-09-15", applyUrl: "https://jobs.ashbyhq.com/acme/tri/application/new", url: "https://jobs.ashbyhq.com/acme/tri", tags: [], snippet: "C" },
      ])[0];
      return {
        bilingualLiveCalls,
        totalLiveCalls: seen.length,
        queryVariants: seen[0]?.queryVariants,
        liveStatus: bilingualAts.sources[0]?.status,
        atsStatus: ats.sources[0]?.status,
        atsHasMore: ats.sources[0]?.hasMore,
        retired: { calls: seen.length - beforeRetired, hits: retired.hits.length, sources: retired.sources.length },
        deduped: deduped.map((hit) => `${hit.company}|${hit.role}|${hit.location}`),
        mergedFields: { refs: mergedShanghai?.sourceRefs?.length, tags: mergedShanghai?.tags, jd: mergedShanghai?.jd },
        candidates: deduped.filter((hit) => hit.role === "Data Product Manager").map((hit) => ({ id: hit.id, candidates: hit.duplicateCandidateIds })),
        threeWay: { refs: threeWay?.sourceRefs?.length, conflicts: threeWay?.conflicts },
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.bilingualLiveCalls === 1 && r.totalLiveCalls === 2 && r.liveStatus === "zero-results"
      && JSON.stringify(r.queryVariants) === JSON.stringify(["AI产品经理", "AI product manager"]),
    "中文与英文都要时，企业官网只执行一次实时搜索并在同一请求保留意图", JSON.stringify(r));
  ok(r.atsStatus === "zero-results" && r.atsHasMore === false, "企业目录以服务端游标明确当前页已穷尽，不伪造下一页", JSON.stringify(r));
  ok(r.retired.calls === 0 && r.retired.hits === 0 && r.retired.sources === 0,
    "旧聚合源 id 在运行时也被拒绝，不会偷跑成企业官网请求", JSON.stringify(r.retired));
  ok(r.deduped.length === 5 && r.deduped.some((row) => row.endsWith("|北京")) && r.mergedFields.refs === 2,
    "只有同一官方 URL/ID 自动合并；同城不同编制、不同城市保留", JSON.stringify(r));
  ok(r.mergedFields.tags?.includes("official") && r.mergedFields.tags?.includes("verified") && r.mergedFields.jd === "完整正文",
    "确定同一官方身份后逐字段合并并保留来源", JSON.stringify(r.mergedFields));
  ok(r.candidates.length === 2 && r.candidates.every((row) => row.candidates?.length === 1), "同日同薪但 URL 与正文不同的 ATS 岗位也只标疑似重复，不静默合并", JSON.stringify(r.candidates));
  ok(r.threeWay.refs === 3 && r.threeWay.conflicts?.location?.length === 3
      && r.threeWay.conflicts?.employmentType?.length === 3
      && r.threeWay.conflicts?.deadlineAt?.length === 3
      && r.threeWay.conflicts?.applyUrl?.length === 3,
  "连续三来源合并保留地点、类型、截止日期、申请链接与已有冲突", JSON.stringify(r.threeWay));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    try {
      window.fetch = async () => new Response(JSON.stringify({
        jobs: [{
          id: "legacy:unverified",
          role: "AI Product Manager",
          company: "Fakeboard",
          url: "https://jobs.fakeboard.com/jobs/1234",
        }],
        searchedAt: new Date().toISOString(),
        requestCount: 1,
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      const result = await sources.searchJobs("AI Product Manager", ["ats"], undefined, { lang: "en" }, 1_000, 1);
      return { hits: result.hits.length, status: result.sources[0]?.status };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.hits === 0 && r.status === "schema-error",
    "旧 Worker 的非空响应没有当前契约版本时也不能被前端重新签成可保存岗位", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    try {
      window.fetch = async () => new Response(JSON.stringify({
        jobs: [{
          id: "ats:ashby:acme:101", stableIdentity: "ashby:acme:101",
          platformId: "ashby", companyId: "acme", channelId: "acme-ashby",
          matchedQueryIds: ["query"],
          role: "Product Manager", company: "Acme", location: "Shanghai",
          url: "https://jobs.ashbyhq.com/acme/101", applyUrl: "https://jobs.ashbyhq.com/acme/101/application",
          jd: "A complete product management role description with responsibilities, requirements, and collaboration details.",
          snippet: "A complete product role.", fetchedAt: new Date().toISOString(),
          source: { platformId: "ashby", platformLabel: "Ashby", companyId: "acme", channelId: "acme-ashby", accessMode: "public-api", verifiedAt: "2026-09-03" },
        }],
        sources: [], resultStatus: "success", page: 1, hasMore: false,
        contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      const result = await sources.searchJobs("Product Manager", ["ats"], undefined, { lang: "en" }, 1_000, 1);
      return { hits: result.hits.length, status: result.sources[0]?.status };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.hits === 0 && r.status === "schema-error",
    "岗位事实缺少逐公司来源回执时失败关闭，不出现岗位与来源状态矛盾", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    try {
      window.fetch = async () => Response.json({
        jobs: [],
        sources: [{
          id: "ats:acme:acme-ashby", platformId: "ashby", companyId: "acme", channelId: "acme-ashby",
          label: "Acme · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
          returnedCount: 0, requestCount: 1, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false,
        }],
        resultStatus: "zero-results", page: 1, hasMore: false,
        coverage: { state: "complete", totalChannels: 2, startedChannels: 2, pendingChannels: 0, remainingChannels: 0 },
        contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 2,
      });
      const result = await sources.searchJobs(
        "Product Manager",
        ["ats"],
        undefined,
        { lang: "en" },
        1_000,
        1,
        undefined,
        { channelIds: ["acme-ashby", "beta-greenhouse"] },
      );
      return { hits: result.hits.length, status: result.sources[0]?.status };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.hits === 0 && r.status === "schema-error",
    "公司批次少回任一来源回执时整批失败关闭，不把未知公司当作合法零结果", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    let calls = 0;
    try {
      window.fetch = async () => {
        calls += 1;
        throw new Error("retired source must not fetch");
      };
      const retired = ["remotive", "jobicy", "arbeitnow", "themuse", "remoteok", "hn"];
      const result = await sources.searchJobs("product manager", retired, undefined, { lang: "en" }, 1_000, 1);
      return { ids: sources.SOURCES.map((source) => source.id), calls, hits: result.hits.length, reports: result.sources.length };
    } finally {
      window.fetch = original;
    }
  });
  ok(JSON.stringify(r.ids) === JSON.stringify(["cn", "ats"]) && r.calls === 0 && r.hits === 0 && r.reports === 0,
    "可执行来源只剩国内官方招聘页与核验 ATS；聚合、社区来源无法调用", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const response = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    const runAts = async (body) => {
      window.fetch = async () => response(body);
      const result = await sources.searchJobs("product manager", ["ats"], undefined, { lang: "en" }, 1_000, 1);
      return { status: result.sources[0]?.status, detail: result.sources[0]?.detail };
    };
    try {
      const ats = await runAts({
        jobs: [{
          id: "ats:ashby:acme:job-1", stableIdentity: "ashby:acme:job-1", platformId: "ashby",
          companyId: "acme", channelId: "acme-ashby", role: "Product Manager", company: "Acme",
          matchedQueryIds: ["query"],
          location: "Remote", url: "https://jobs.ashbyhq.com/acme/job-1",
          applyUrl: "https://jobs.ashbyhq.com/acme/job-1/application", jd: "Complete role and requirements text long enough for transport validation.",
          fetchedAt: new Date().toISOString(), source: {
            platformId: "ashby", platformLabel: "Ashby", companyId: "acme", channelId: "acme-ashby",
            accessMode: "public-api", verifiedAt: new Date().toISOString(),
          }, verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
        }],
        sources: [{
          id: "ats:ashby:acme", platformId: "ashby", companyId: "acme", channelId: "acme-ashby",
          label: "Acme · Ashby", status: "success", rawCount: 1, matchedCount: 1, returnedCount: 1,
          requestCount: 1, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false,
        }],
        resultStatus: "success", page: 1, hasMore: false,
        coverage: { state: "complete", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
        contractVersion: "official-job-v7",
        searchedAt: 123, requestCount: 1,
      });
      return { ats };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.ats?.status === "schema-error" && r.ats?.detail?.includes("response.searchedAt"),
    "官方目录可选字段类型错误返回精确 schema-error", JSON.stringify(r.ats));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const response = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    try {
      window.fetch = async () => response({ jobs: [], sources: [{}] });
      const missingReceipt = await sources.searchJobs("产品经理", ["cn"], undefined, { lang: "zh" }, 1_000, 1);
      window.fetch = async () => response({
        jobs: [{ id: "cn:1", company: "测试公司", role: "产品经理", url: "https://jobs.example.com/1", location: { city: "北京" } }],
        sources: [{ id: "test", label: "测试来源", status: "success", count: 1, requestCount: 1, page: 1, hasMore: false }],
      });
      const badLocation = await sources.searchJobs("产品经理", ["cn"], undefined, { lang: "zh" }, 1_000, 1);
      return {
        missing: missingReceipt.sources[0],
        location: badLocation.sources[0],
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.missing?.id === "cn" && r.missing?.status === "schema-error" && r.missing?.detail?.includes("sources[0].id"),
    "国内来源回执缺字段时归为 cn schema-error，并指出精确字段，不生成 cn:undefined", JSON.stringify(r.missing));
  ok(r.location?.status === "schema-error" && r.location?.detail?.includes("jobs[0].location"),
    "国内岗位可选字段类型错误时转成可诊断 schema-error，不抛未捕获 TypeError", JSON.stringify(r.location));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const original = window.fetch;
    const seen = [];
    const officialEmpty = (channelId) => ({
      jobs: [],
      sources: [{
        id: `ats:test:${channelId}`, platformId: "ashby", companyId: "test", channelId,
        label: "Test · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 17, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false,
      }],
      resultStatus: "zero-results", page: 1, hasMore: false,
      coverage: { state: "complete", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
      contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 17,
    });
    try {
      window.fetch = async (_input, init = {}) => {
        seen.push(JSON.parse(String(init.body || "{}")));
        return new Response(JSON.stringify(officialEmpty(seen.at(-1)?.channelIds?.[0])), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const targets = ["product manager", "growth manager", "data scientist"];
      const base = search.compileJobSearchPlan(targets, ["ats"], { lang: "en" });
      const plan = { ...base, queryEntries: base.queryEntries.slice(0, 1), queries: base.queries.slice(0, 1), budget: { ...base.budget, maxRequests: 48, sourceConcurrency: 1 } };
      const all = search.createSearchExecution(plan);
      const three = search.createSearchExecution(plan, 1, all.queue.filter((unit) => unit.sourceId === "ats").slice(0, 3));
      const first = await search.runJobSearchPlan(plan, undefined, undefined, three);
      const firstIndex = first.execution.nextIndex;
      const expected = first.execution.queue[firstIndex]?.queryId;
      const second = await search.runJobSearchPlan(plan, undefined, undefined, first.execution);
      return { calls: seen.length, firstIndex, firstStatus: first.execution.status, expected, resumed: second.receipts[0]?.queryId, secondIndex: second.execution.nextIndex };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.calls === 2 && r.firstStatus === "partial" && r.firstIndex === 1 && r.resumed === r.expected && r.secondIndex === 2,
    "预算中断后按持久 work item 游标继续，不从队首重跑", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const seen = [];
    const officialPage = (pageNumber, cursor) => ({
      jobs: [],
      sources: [{
        id: "ats:test:test", platformId: "ashby", companyId: "test", channelId: "test",
        label: "Test · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 1, fetchedAt: new Date().toISOString(),
        coverage: cursor ? "complete" : "continuable", hasMore: !cursor,
        nextCursor: cursor ? undefined : "cursor-2",
      }],
      resultStatus: "zero-results", page: pageNumber, hasMore: !cursor,
      nextCursor: cursor ? undefined : "cursor-2",
      coverage: {
        state: cursor ? "complete" : "continuable", totalChannels: 2,
        startedChannels: cursor ? 2 : 1, pendingChannels: 0, remainingChannels: cursor ? 0 : 1,
      },
      contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
    });
    try {
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        seen.push({ page: body.page, cursor: body.cursor });
        return new Response(JSON.stringify(officialPage(body.page, body.cursor)), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const first = await sources.searchJobs("product manager", ["ats"], undefined, { lang: "en" }, 1_000, 1);
      const second = await sources.searchJobs("product manager", ["ats"], undefined, { lang: "en" }, 1_000, 2, first.sources[0]?.nextCursor);
      return {
        seen,
        first: { status: first.sources[0]?.status, hasMore: first.sources[0]?.hasMore, cursor: first.sources[0]?.nextCursor },
        second: { status: second.sources[0]?.status, hasMore: second.sources[0]?.hasMore },
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(JSON.stringify(r.seen) === JSON.stringify([{ page: 1 }, { page: 2, cursor: "cursor-2" }])
      && r.first.status === "zero-results" && r.first.hasMore === true && r.first.cursor === "cursor-2"
      && r.second.status === "zero-results" && r.second.hasMore === false,
    "企业目录只按服务端不透明游标续页，并在覆盖完成时明确终止", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const original = window.fetch;
    let calls = 0;
    const officialEmpty = (channelId) => ({
      jobs: [],
      sources: [{
        id: `ats:test:${channelId}`, platformId: "ashby", companyId: "test", channelId,
        label: "Test · Ashby", status: "zero-results", rawCount: 0, matchedCount: 0,
        returnedCount: 0, requestCount: 1, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false,
      }],
      resultStatus: "zero-results", page: 1, hasMore: false,
      coverage: { state: "complete", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
      contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
    });
    try {
      window.fetch = async (_input, init = {}) => {
        calls++;
        const body = JSON.parse(String(init.body || "{}"));
        const payload = officialEmpty(body.channelIds?.[0]);
        if (calls === 1) payload.sources[0].status = "network-error";
        return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const resumeArtifactId = "resume-fixture-a@r1:hash-a";
      const base = search.compileJobSearchPlan(["product manager"], ["ats"], { lang: "en" }, {}, false, resumeArtifactId);
      const plan = { ...base, queryEntries: base.queryEntries.slice(0, 1), queries: base.queries.slice(0, 1), budget: { ...base.budget, sourceConcurrency: 1 } };
      const initial = search.createSearchExecution(plan);
      const batchUnit = initial.queue.find((unit) => unit.sourceId === "ats");
      const firstChannel = batchUnit.channelIds[0];
      const oneChannel = search.createSearchExecution(plan, 1, [{
        ...batchUnit,
        channelId: firstChannel,
        channelIds: [firstChannel],
      }]);
      const first = await search.runJobSearchPlan(plan, undefined, undefined, oneChannel);
      const retryExecution = search.createFailedSearchExecution(plan, first.receipts);
      const recreatedRetryExecution = search.createFailedSearchExecution(plan, first.receipts);
      const loginIntent = search.createSearchLoginContinuation(plan, retryExecution, "retry", resumeArtifactId);
      const restoredLoginRetry = search.resolveSearchLoginContinuation(loginIntent, plan, recreatedRetryExecution, resumeArtifactId);
      const second = await search.runJobSearchPlan(plan, undefined, undefined, retryExecution);
      const receipts = search.mergeJobSearchReceipts(first.receipts, second.receipts);
      const sources = search.sourceReportsFromReceipts(receipts, second.hits);
      return {
        calls,
        firstStatus: first.sources[0]?.status,
        firstPending: first.execution.nextIndex < first.execution.queue.length,
        retryLoginStable: retryExecution?.id === recreatedRetryExecution?.id,
        retryLoginRestored: restoredLoginRetry?.execution.id === retryExecution?.id,
        secondStatus: second.sources[0]?.status,
        secondPage: second.receipts[0]?.page,
        execution: second.execution.status,
        attempts: sources[0]?.attempts?.map((attempt) => ({
          number: attempt.attemptNumber,
          id: attempt.attemptId,
          status: attempt.status,
          page: attempt.page,
          cursor: attempt.nextCursor,
          lastSuccessAt: attempt.lastSuccessAt,
          observedAt: attempt.observedAt,
          requests: attempt.requestCount,
        })),
        hits: second.hits.length,
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.calls === 2 && r.firstStatus === "network-error" && !r.firstPending && r.secondPage === 1,
    "官方目录返回企业连接失败后结束本轮，用户重试时重新执行同一来源的第一页", JSON.stringify(r));
  ok(r.retryLoginStable && r.retryLoginRestored,
    "失败来源的重试执行标识可确定性重建，登录返回后恢复同一批精确来源", JSON.stringify(r));
  ok(r.secondStatus === "zero-results" && r.execution === "exhausted" && r.hits === 0
      && JSON.stringify(r.attempts?.map((attempt) => attempt.status)) === JSON.stringify(["network-error", "zero-results"])
      && JSON.stringify(r.attempts?.map((attempt) => attempt.number)) === JSON.stringify([1, 2])
      && JSON.stringify(r.attempts?.map((attempt) => attempt.requests)) === JSON.stringify([1, 1])
      && r.attempts?.every((attempt) => attempt.id && attempt.page === 1 && attempt.observedAt)
      && r.attempts?.every((attempt) => attempt.cursor === undefined),
    "独立重试成功后保留前后两次官方目录的失败与完成记录", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    try {
      window.fetch = async () => new Response(JSON.stringify({
        jobs: [{
          id: "ats:ashby:acme:pm-1", stableIdentity: "ashby:acme:pm-1", platformId: "ashby",
          companyId: "acme", channelId: "acme-ashby", role: "Product Manager", company: "Acme",
          matchedQueryIds: ["query"],
          location: "Remote", comp: "USD 100000–150000", url: "https://jobs.ashbyhq.com/acme/pm-1",
          applyUrl: "https://jobs.ashbyhq.com/acme/pm-1/application",
          jd: "Complete product manager responsibilities and requirements for this verified role.",
          fetchedAt: new Date().toISOString(),
          source: { platformId: "ashby", platformLabel: "Ashby", companyId: "acme", channelId: "acme-ashby", accessMode: "public-api", verifiedAt: new Date().toISOString() },
          verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
          conflicts: { location: ["Remote", "New York"] },
        }],
        sources: [{
          id: "ats:ashby:acme", platformId: "ashby", companyId: "acme", channelId: "acme-ashby",
          label: "Acme · Ashby", status: "success", rawCount: 1, matchedCount: 1, returnedCount: 1,
          requestCount: 1, fetchedAt: new Date().toISOString(), coverage: "complete", hasMore: false,
        }],
        resultStatus: "success", page: 1, hasMore: false,
        coverage: { state: "complete", totalChannels: 1, startedChannels: 1, pendingChannels: 0, remainingChannels: 0 },
        contractVersion: "official-job-v7", searchedAt: new Date().toISOString(), requestCount: 1,
      }), { status: 200, headers: { "Content-Type": "application/json" } });
      const result = await sources.searchJobs("product manager", ["ats"], undefined, { lang: "en" }, 1_000, 1);
      const hit = result.hits[0];
      return { count: result.hits.length, comp: hit?.comp, conflict: hit?.conflicts?.location, verified: hit?.verification, source: hit?.sourceLabel };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.count === 1 && r.comp === "USD 100000–150000" && r.source === "Ashby" && r.verified?.detailPage === true,
    "核验岗位保留官方来源、薪资与逐项验证证据", JSON.stringify(r));
  ok(JSON.stringify(r.conflict) === JSON.stringify(["Remote", "New York"]),
    "官方目录返回的字段冲突进入岗位事实，供保存前强制核对", JSON.stringify(r.conflict));
}

{
  const r = await page.evaluate(async () => {
    const sources = await import("/src/lib/job-sources.ts");
    const report = (page, status, fetchedAt, cache, hasMore) => ({
      id: "cn:tencent", groupId: "cn", label: "腾讯", status, fetchedCount: 1, keptCount: 1,
      fetchedAt, observedAt: fetchedAt, page, cache, hasMore, nextCursor: hasMore ? String(page + 1) : undefined,
    });
    const a = report(1, "success", "2026-09-01T00:00:00.000Z", { hit: true, storedAt: "2026-09-01T00:00:00.000Z" }, true);
    const b = report(2, "zero-results", "2026-09-02T00:00:00.000Z", { hit: false, storedAt: "2026-09-02T00:00:00.000Z" }, false);
    const left = sources.mergeSourceReportFacts(a, b);
    const right = sources.mergeSourceReportFacts(b, a);
    const stable = (value) => JSON.stringify({
      status: value.status, fetchedAt: value.fetchedAt, page: value.page, hasMore: value.hasMore,
      nextCursor: value.nextCursor, cache: value.cache, attempts: value.attempts,
    });
    return {
      equal: stable(left) === stable(right),
      cache: left.cache,
      hasMore: left.hasMore,
      costs: [
        sources.estimateJobSearchRequests("产品经理", ["cn"], { lang: "zh", cnSources: ["tencent"] }),
        sources.estimateJobSearchRequests("产品经理", ["cn"], { lang: "zh", cnSources: ["tencent", "netease"] }),
        sources.estimateJobSearchRequests("产品经理", ["cn"], { lang: "zh" }),
      ],
      atsCost: sources.estimateJobSearchRequests("product manager", ["ats"], { lang: "en" }),
      qualities: [sources.assessJdQuality(""), sources.assessJdQuality("岗位职责：负责产品规划。任职要求：本科。"), sources.assessJdQuality("岗位职责：" + "负责产品规划和跨团队交付。".repeat(12) + "任职要求：本科以上，三年以上相关经验。")],
    };
  });
  ok(r.equal && r.cache?.mixed === true && r.cache?.storedAt === "2026-09-02T00:00:00.000Z" && r.hasMore === false,
    "来源与缓存事实按交换律合并，缓存年龄只保留 storedAt 动态派生", JSON.stringify(r));
  ok(JSON.stringify(r.costs) === JSON.stringify([1, 2, 45]), "国内来源预算包含列表与详情 fanout，按实际选择计算 1/2/45", JSON.stringify(r.costs));
  ok(r.atsCost === 48, "企业目录按八家公司最慢适配器上界预留 48 个请求", String(r.atsCost));
  ok(JSON.stringify(r.qualities) === JSON.stringify(["missing", "partial", "complete"]), "缺失、短摘要和完整 JD 分级，不把短正文当完整材料", JSON.stringify(r.qualities));
}

{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const original = window.fetch;
    let calls = 0;
    try {
      window.fetch = async () => {
        calls++;
        return new Response(JSON.stringify({
          jobs: [{ id: "cn:acme:71", url: "https://careers.acme.cn/jobs/71", role: "Product Manager", company: "Acme", location: "Remote", desc: "short list description", jdQuality: "partial" }],
          sources: [{ id: "acme", label: "Acme", status: "success", count: 1, requestCount: 1, page: 1, hasMore: false, fetchedAt: new Date().toISOString() }],
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const base = search.compileJobSearchPlan(["product manager"], ["cn"], { lang: "en", cnSources: ["acme"] });
      const plan = {
        ...base,
        queryEntries: base.queryEntries.slice(0, 1),
        queries: base.queries.slice(0, 1),
        budget: { ...base.budget, maxRequests: 1, maxHydrationRequests: 5, maxScoringRequests: 5, sourceConcurrency: 1 },
      };
      const searched = await search.runJobSearchPlan(plan);
      const finalized = await search.finalizeJobSearchHits(
        plan,
        searched.hits,
        { text: "五年产品经理经验", artifactId: null },
        undefined,
        [],
        undefined,
        0,
      );
      const completed = search.completeJobSearchOutcome(searched, finalized);
      return {
        calls,
        used: completed.budget.usedRequests,
        remaining: completed.budget.remainingRequests,
        hydration: completed.budget.hydrationRequests,
        scoring: completed.budget.scoringRequests,
        unprocessed: completed.budget.unprocessedHydration + completed.budget.unprocessedScoring,
        hits: completed.hits.length,
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.calls === 1 && r.used <= 1 && r.remaining === 0 && r.hydration === 0 && r.scoring === 0 && r.unprocessed >= 1 && r.hits === 1,
    "总预算为 1 时列表请求耗尽预算，正文补全和模型打分不越界，未处理岗位仍保留", JSON.stringify(r));
}

{
  const r = await page.evaluate(async () => {
    const match = await import("/src/lib/job-match.ts");
    const hits = Array.from({ length: 5 }, (_, index) => ({
      id: `budget-${index}`, source: "ats", sourceLabel: "Ashby", company: "Acme",
      role: "Product Manager", location: "Remote", url: `https://example.com/${index}`, tags: [], snippet: "Product Manager",
    }));
    let usage = null;
    const scored = await match.scoreHits("产品经理简历", hits, undefined, undefined, 2, {
      maxRequests: 0, concurrency: 2, onUsage: (value) => { usage = value; },
    });
    return { usage, scores: scored.map((hit) => hit.score) };
  });
  ok(r.usage?.requests === 0 && r.usage?.unprocessed === 5 && r.scores.every((score) => score === -1),
    "匹配判断受请求上限与并发预算约束，未处理岗位仍展示而不静默丢失", JSON.stringify(r));
}

console.log("\n十二、ATS 按公司批量读取、上限续接与失败恢复");
{
  const r = await page.evaluate(async () => {
    const search = await import("/src/lib/job-search.ts");
    const sources = await import("/src/lib/job-sources.ts");
    const original = window.fetch;
    const at = new Date().toISOString();
    const job = (channelId, index, matchedQueryIds) => ({
      id: `ats:ashby:${channelId}:job-${index}`,
      stableIdentity: `ashby:${channelId}:job-${index}`,
      platformId: "ashby",
      companyId: channelId,
      channelId,
      matchedQueryIds,
      role: `Product Manager ${index}`,
      company: `Company ${channelId}`,
      location: "Remote",
      url: `https://jobs.ashbyhq.com/${channelId}/job-${index}`,
      applyUrl: `https://jobs.ashbyhq.com/${channelId}/job-${index}/application`,
      jd: "Product manager responsibilities and requirements with complete verified role details.",
      snippet: "Product manager",
      fetchedAt: at,
      source: {
        platformId: "ashby", platformLabel: "Ashby", companyId: channelId, channelId,
        accessMode: "public-api", verifiedAt: at,
      },
      verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
    });
    const response = (rawChannelIds, pageNumber, count = 1, hasMore = false, matchedQueryIds = ["query"]) => {
      const channelIds = Array.isArray(rawChannelIds) ? rawChannelIds : [rawChannelIds];
      return ({
      jobs: channelIds.flatMap((channelId) => Array.from(
        { length: count },
        (_, index) => job(channelId, (pageNumber - 1) * count + index + 1, matchedQueryIds),
      )),
      sources: channelIds.map((channelId) => ({
        id: `ats:${channelId}:${channelId}`, platformId: "ashby", companyId: channelId, channelId,
        label: `${channelId} · Ashby`, status: count ? "success" : "zero-results",
        rawCount: count, matchedCount: count, returnedCount: count, requestCount: 1,
        fetchedAt: at, coverage: hasMore ? "continuable" : "complete", hasMore,
        nextCursor: hasMore ? `cursor-${pageNumber + 1}` : undefined,
      })),
      resultStatus: count ? "success" : "zero-results",
      page: pageNumber,
      hasMore,
      nextCursor: hasMore ? `cursor-${pageNumber + 1}` : undefined,
      coverage: { state: hasMore ? "continuable" : "complete", totalChannels: channelIds.length, startedChannels: channelIds.length, pendingChannels: hasMore ? channelIds.length : 0, remainingChannels: 0 },
      contractVersion: "official-job-v7",
      searchedAt: at,
      requestCount: channelIds.length,
    });
    };
    try {
      const targets = [
        "AI product manager", "game commercialization", "product director", "senior game designer",
        "AI application product manager", "director of game operations", "strategic product manager", "head of innovation",
      ];
      const plan = search.compileJobSearchPlan(targets, ["ats"], { lang: "en" });
      const initial = search.createSearchExecution(plan);
      const officialUnits = initial.queue.filter((unit) => unit.sourceId === "ats");
      const catalogExecution = search.createSearchExecution(plan, 1, officialUnits);
      const callsByChannel = {};
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        for (const channelId of body.channelIds || []) callsByChannel[channelId] = (callsByChannel[channelId] || 0) + 1;
        return Response.json(response(body.channelIds, body.page, 1, false, body.queryGroups?.map((group) => group.id)));
      };
      let execution = catalogExecution;
      let hits = [];
      let receipts = [];
      while (true) {
        const out = await search.runJobSearchPlan(plan, undefined, undefined, JSON.parse(JSON.stringify(execution)));
        hits = sources.dedupeJobHits([...hits, ...out.hits]);
        receipts = search.mergeJobSearchReceipts(receipts, out.receipts);
        execution = out.execution;
        if (!(execution.status === "ready" || (execution.status === "partial" && execution.nextIndex < execution.queue.length))) break;
      }

      const firstUnit = officialUnits[0];
      const firstChannel = firstUnit.channelIds[0];
      const one = search.createSearchExecution(plan, 1, [{ ...firstUnit, channelId: firstChannel, channelIds: [firstChannel] }]);
      const safetyCalls = [];
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        safetyCalls.push({ channelId: body.channelIds?.[0], page: body.page, cursor: body.cursor });
        return Response.json(response(body.channelIds?.[0], body.page, 0, body.page <= 20));
      };
      let paused = one;
      while (true) {
        const out = await search.runJobSearchPlan(
          { ...plan, budget: { ...plan.budget, maxRequests: 17, sourceConcurrency: 1, maxPagesPerSource: 20 } },
          undefined,
          undefined,
          JSON.parse(JSON.stringify(paused)),
        );
        paused = out.execution;
        if (paused.status === "limit-reached") break;
      }
      const savedCheckpoint = JSON.parse(JSON.stringify(paused));
      const resumed = await search.runJobSearchPlan(
        { ...plan, budget: { ...plan.budget, maxRequests: 17, sourceConcurrency: 1, maxPagesPerSource: 20 } },
        undefined,
        undefined,
        savedCheckpoint,
      );

      const retryUnits = officialUnits.slice(0, 2);
      const failedChannel = retryUnits[0].channelIds[3];
      const retryCounts = {};
      window.fetch = async (_input, init = {}) => {
        const body = JSON.parse(String(init.body || "{}"));
        const channelIds = body.channelIds || [];
        for (const channelId of channelIds) retryCounts[channelId] = (retryCounts[channelId] || 0) + 1;
        if (channelIds.includes(failedChannel) && retryCounts[failedChannel] === 1) {
          const partial = response(channelIds, body.page, 0, false, body.queryGroups?.map((group) => group.id));
          const failedSource = partial.sources.find((source) => source.channelId === failedChannel);
          failedSource.status = "partial";
          failedSource.detail = "one or more job details did not finish";
          partial.resultStatus = "partial";
          return Response.json(partial);
        }
        return Response.json(response(channelIds, body.page, 0, false, body.queryGroups?.map((group) => group.id)));
      };
      const failed = await search.runJobSearchPlan(
        { ...plan, budget: { ...plan.budget, maxRequests: 360, sourceConcurrency: 8 } },
        undefined,
        undefined,
        search.createSearchExecution(plan, 1, retryUnits),
      );
      const retryExecution = search.createFailedSearchExecution(plan, failed.receipts);
      const retried = await search.runJobSearchPlan(plan, undefined, undefined, retryExecution);
      return {
        catalogChannels: sources.OFFICIAL_ATS_CHANNEL_IDS.length,
        plan: {
          units: officialUnits.length,
          channels: officialUnits.reduce((sum, unit) => sum + unit.channelIds.length, 0),
          maxBatch: Math.max(...officialUnits.map((unit) => unit.channelIds.length)),
          queryCounts: [...new Set(officialUnits.map((unit) => unit.queryIds.length))],
        },
        catalog: {
          hits: hits.length,
          receipts: receipts.length,
          calls: Object.values(callsByChannel).reduce((sum, value) => sum + value, 0),
          eachOnce: Object.values(callsByChannel).every((value) => value === 1),
          status: execution.status,
        },
        safety: {
          status: savedCheckpoint.status,
          queuedPage: savedCheckpoint.queue[0]?.page,
          queuedChannel: savedCheckpoint.queue[0]?.channelId,
          queuedCursor: savedCheckpoint.queue[0]?.cursor,
          resumedPage: resumed.receipts[0]?.page,
          resumedChannel: resumed.receipts[0]?.channelId,
          finalStatus: resumed.execution.status,
          calls: safetyCalls.length,
          firstChannel,
        },
        retry: {
          failedChannel,
          queue: retryExecution?.queue.map((unit) => ({ channelId: unit.channelId, channelIds: unit.channelIds, page: unit.page, sourceCursor: unit.sourceCursor })),
          counts: retryCounts,
          receiptChannels: retried.receipts.map((receipt) => receipt.channelId),
        },
      };
    } finally {
      window.fetch = original;
    }
  });
  ok(r.catalogChannels === 214 && r.plan.units === 27 && r.plan.channels === 214
      && r.plan.maxBatch === 8 && JSON.stringify(r.plan.queryCounts) === JSON.stringify([8]),
    "八个目标只生成 27 个公司批次，每家公司读取一次后同时匹配全部目标", JSON.stringify(r.plan));
  ok(r.catalog.hits === 214 && r.catalog.receipts === 27
      && r.catalog.calls === 214 && r.catalog.eachOnce && r.catalog.status === "exhausted",
    "214 个官方公司入口全部完成且每家公司只读取一次", JSON.stringify(r.catalog));
  ok(r.safety.status === "limit-reached" && r.safety.queuedPage === 21
      && r.safety.queuedChannel === r.safety.firstChannel && r.safety.queuedCursor === "cursor-21"
      && r.safety.resumedPage === 21 && r.safety.resumedChannel === r.safety.firstChannel
      && r.safety.finalStatus === "exhausted" && r.safety.calls === 21,
  "单个细来源达到 20 页安全上限后保留第 21 页精确游标，并可显式继续", JSON.stringify(r.safety));
  ok(r.retry.queue?.length === 1 && r.retry.queue[0]?.channelId === r.retry.failedChannel
      && JSON.stringify(r.retry.queue[0]?.channelIds) === JSON.stringify([r.retry.failedChannel])
      && r.retry.receiptChannels.length === 1 && r.retry.receiptChannels[0] === r.retry.failedChannel
      && Object.entries(r.retry.counts).every(([channelId, count]) => count === (channelId === r.retry.failedChannel ? 2 : 1)),
    "一个公司入口部分完成时只从其精确检查点重试，批次内其他成功公司不重跑", JSON.stringify(r.retry));
}

/* ---------------------------------------------------------------------------
   十、真发一轮搜索（可选）
--------------------------------------------------------------------------- */
if (LIVE) {
  console.log("\n十二、端到端：真发一轮搜索");
  for (const q of ["data scientist", "civil engineer"]) {
    const r = await page.evaluate(async (q) => {
      const m = await import("/src/lib/job-sources.ts");
      const out = await m.searchJobs(q, m.INTL_SOURCE_IDS, undefined, { lang: "en" });
      const g = m.termGroups(q);
      return {
        n: out.hits.length,
        top: out.hits.slice(0, 5).map((h) => `${h.company}｜${h.role}`),
        weakInTop: out.hits.slice(0, 10).filter((h) => m.scoreHit(h, g) < 60).length,
      };
    }, q);
    console.log(`  「${q}」${r.n} 条`);
    for (const t of r.top) console.log(`    · ${t}`);
    ok(r.weakInTop === 0, `「${q}」前十条里没有弱命中`, `弱 ${r.weakInTop}`);
  }
  /* 端到端也要验语种：真发一轮，某一档的结果里不许出现另一种语言的岗位，
     两段的条数要和 byLang 报的数对得上——界面上写的就是这两个数。 */
  for (const [q, lang] of [["产品经理", "zh"], ["product manager", "en"]]) {
    const r = await page.evaluate(async ({ q, lang }) => {
      const m = await import("/src/lib/job-sources.ts");
      const out = await m.searchJobs(q, undefined, undefined, { lang });
      return {
        n: out.hits.length,
        byLang: out.byLang,
        wrong: out.hits.filter((h) => m.jobLang(h) !== lang).length,
        top: out.hits.slice(0, 5).map((h) => `${h.company}｜${h.role}`),
      };
    }, { q, lang });
    console.log(`  「${q}」（${lang} 档）${r.n} 条，中 ${r.byLang.zh} 英 ${r.byLang.en}`);
    for (const t of r.top) console.log(`    · ${t}`);
    ok(r.wrong === 0, `「${q}」${lang} 档里没有另一种语言的岗位`, `混进 ${r.wrong} 条`);
    ok(r.byLang.zh + r.byLang.en === r.n, `「${q}」两段条数加起来等于总数`, `${r.byLang.zh}+${r.byLang.en}=${r.n}`);
  }
}

await page.close();
if (own) await browser.close();
console.log(
  fails.length ? `\n相关性验收不通过，${fails.length} 条：\n  - ${fails.join("\n  - ")}` : "\n相关性验收通过。"
);
process.exit(fails.length ? 1 : 0);
