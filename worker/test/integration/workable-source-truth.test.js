import { describe, expect, it } from "vitest";
import catalog from "../../../config/job-source-catalog.json";
import fixture from "../fixtures/workable-ndax-public-account.json";
import { officialJobIdentity, readOfficialSource, searchOfficialJobDirectory } from "../../src/jobs/official-sources.js";

const company = catalog.companies.find((entry) => entry.id === "ndax");
const channel = company.channels.find((entry) => entry.platformId === "workable");
const platform = catalog.platforms.find((entry) => entry.id === "workable");
const now = () => new Date("2026-09-08T01:00:00.000Z");
const productManager = fixture.payload.jobs.find((row) => row.shortcode === "FB5DC09498");
const payloadWith = (changes = {}) => ({ name: fixture.payload.name, jobs: [{ ...structuredClone(productManager), ...changes }] });
const reader = (payload, overrides = {}) => readOfficialSource({
  platform, company, channel, queryVariants: ["Ndax"], now,
  fetcher: async (url) => {
    expect(url).toBe(fixture.evidence.sourceUrl);
    return Response.json(payload);
  },
  ...overrides,
});

describe("Workable 公开账户的真实来源回归", () => {
  it("保留 Ndax 的 Alberta 地区岗位，并按原 shortcode/短链接完整续读 9 个公开岗位", async () => {
    const original = structuredClone(fixture.payload);
    expect(original.jobs.filter((job) => job.state === "Alberta")).toHaveLength(8);
    const first = await reader(original);
    expect(first.source).toMatchObject({ status: "success", rawCount: 9, matchedCount: 9, returnedCount: 5, requestCount: 1, hasMore: true });
    const second = await reader(original, { cursor: first.source.nextCursor });
    expect(second.source).toMatchObject({ status: "success", returnedCount: 4, requestCount: 1, hasMore: false });
    const jobs = [...first.jobs, ...second.jobs];
    expect(new Set(jobs.map((job) => job.stableIdentity)).size).toBe(9);
    expect(jobs.map((job) => job.role)).toEqual(original.jobs.map((job) => job.title));
    for (const [index, job] of jobs.entries()) {
      const row = original.jobs[index];
      expect(job).toMatchObject({
        id: `ats:workable:ndax:${row.shortcode.toLowerCase()}`,
        company: "Ndax Canada Inc.", companyId: "ndax", channelId: "ndax-workable", platformId: "workable",
        url: row.shortlink, applyUrl: row.application_url,
        jd: row.description, source: { companyId: "ndax", channelId: "ndax-workable" },
        verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true, deadline: "not-provided" },
        matchedQueryIds: ["query"],
      });
      // 相同短链接脱离已核验账户响应后，仍不能由网页发现路径推断归属。
      expect(officialJobIdentity(row.shortlink)).toBeNull();
    }
    expect(jobs.find((job) => job.role === "Product Manager")?.location).toBe("Calgary, Alberta, Canada");
    expect(original).toEqual(fixture.payload);
  });

  it("真实公开字段通过目录的同一准入路径，保持官方岗位与 source receipt 关联", async () => {
    const result = await searchOfficialJobDirectory({
      catalog, channelIds: [channel.id], queryVariants: ["Product Manager"], now,
      fetcher: async (url) => {
        expect(url).toBe(fixture.evidence.sourceUrl);
        return Response.json(fixture.payload);
      },
    });
    expect(result.sources).toEqual([expect.objectContaining({ companyId: "ndax", channelId: "ndax-workable", status: "success", returnedCount: 1 })]);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({
      role: "Product Manager", url: "https://apply.workable.com/j/FB5DC09498", applyUrl: "https://apply.workable.com/j/FB5DC09498/apply",
      verification: { platformBound: true, tenantBound: true, companyBound: true, detailPage: true },
      sourceRefs: [expect.objectContaining({ id: "ats:workable:ndax:fb5dc09498", url: "https://apply.workable.com/j/FB5DC09498" })],
    });
  });

  it.each([undefined, null, "", 123, "Another company"])("账户名称 %s 没有证实目录归属时拒绝整个响应", async (name) => {
    const result = await reader({ ...payloadWith(), name });
    expect(result.source).toMatchObject({ status: "schema-error", returnedCount: 0, requestCount: 1, coverage: "unknown" });
    expect(result.jobs).toEqual([]);
  });

  it("允许目录中明确记录的公司别名", async () => {
    const result = await reader({ ...payloadWith(), name: "Ndax" });
    expect(result.source.status).toBe("success");
    expect(result.jobs[0].companyId).toBe("ndax");
  });

  it.each(["draft", "closed", "archived"])("明确 %s 的记录不会被当作地区放行", async (state) => {
    const result = await reader(payloadWith({ state }));
    expect(result.source).toMatchObject({ status: "zero-results", rawCount: 1, matchedCount: 0, returnedCount: 0 });
    expect(result.jobs).toEqual([]);
  });

  it("明确 confidential 的记录不进入公开结果", async () => {
    const result = await reader(payloadWith({ confidential: true }));
    expect(result.source.status).toBe("zero-results");
    expect(result.jobs).toEqual([]);
  });

  it.each([
    ["岗位链接错租户", { shortlink: "https://apply.workable.com/another-company/j/FB5DC09498" }],
    ["第二岗位链接错租户", { url: "https://apply.workable.com/another-company/j/FB5DC09498" }],
    ["岗位链接错 shortcode", { shortlink: "https://apply.workable.com/j/BE0FFD69D0" }],
    ["岗位链接来自其他站点", { shortlink: "https://jobs.example.com/j/FB5DC09498" }],
    ["岗位链接使用 HTTP", { shortlink: "http://apply.workable.com/j/FB5DC09498" }],
    ["岗位链接含凭据", { shortlink: "https://untrusted@apply.workable.com/j/FB5DC09498" }],
    ["岗位链接是列表页", { shortlink: "https://apply.workable.com/ndax" }],
    ["岗位链接是申请页", { shortlink: "https://apply.workable.com/j/FB5DC09498/apply" }],
    ["岗位链接多余路径", { shortlink: "https://apply.workable.com/j/FB5DC09498/unrelated" }],
    ["岗位链接含 hash", { shortlink: "https://apply.workable.com/j/FB5DC09498#another-job" }],
    ["申请链接错租户", { application_url: "https://apply.workable.com/another-company/j/FB5DC09498/apply" }],
    ["申请链接错 shortcode", { application_url: "https://apply.workable.com/j/BE0FFD69D0/apply" }],
    ["申请链接来自其他站点", { application_url: "https://jobs.example.com/j/FB5DC09498/apply" }],
    ["申请链接多余路径", { application_url: "https://apply.workable.com/j/FB5DC09498/apply/unrelated" }],
    ["缺少系统 shortcode 不使用自定义 code 替代", { shortcode: undefined, code: "FB5DC09498" }],
    ["系统 shortcode 非法", { shortcode: "../FB5DC09498" }],
    ["JD 不足", { description: "short" }],
    ["岗位已过期", { application_deadline: "2026-09-01" }],
  ])("%s 时保留 source-insufficient，不制造可保存岗位", async (_label, changes) => {
    const result = await reader(payloadWith(changes));
    expect(result.source).toMatchObject({ status: "source-insufficient", rawCount: 1, matchedCount: 1, returnedCount: 0, requestCount: 1 });
    expect(result.jobs).toEqual([]);
  });

  it("完整 tenant URL 与账户短申请链接指向同一 shortcode 时可互通", async () => {
    const result = await reader(payloadWith({
      shortlink: "https://apply.workable.com/ndax/j/FB5DC09498", url: "https://apply.workable.com/ndax/j/FB5DC09498",
    }));
    expect(result.source.status).toBe("success");
    expect(officialJobIdentity(result.jobs[0].url)).toMatchObject({ provider: "workable", tenant: "ndax", jobId: "FB5DC09498" });
  });

  it("混合响应只交付通过校验的记录，并保留部分失败而非声称全部完成", async () => {
    const payload = payloadWith();
    payload.jobs.push({ ...payload.jobs[0], shortcode: "BE0FFD69D0" });
    const result = await reader(payload);
    expect(result.source).toMatchObject({ status: "partial", rawCount: 2, matchedCount: 2, returnedCount: 1, requestCount: 1 });
    expect(result.jobs.map((job) => job.stableIdentity)).toEqual(["workable:ndax:fb5dc09498"]);
  });

  it("其他来源不能借用 Workable 短链接的账户准入", async () => {
    const result = await readOfficialSource({
      platform: catalog.platforms.find((entry) => entry.id === "ashby"), company,
      channel: { ...channel, platformId: "ashby" }, queryVariants: ["Product Manager"], now,
      fetcher: async () => Response.json({ jobs: [{ id: "FB5DC09498", title: "Product Manager", jobUrl: productManager.shortlink,
        applyUrl: productManager.application_url, descriptionHtml: productManager.description, isListed: true }] }),
    });
    expect(result.source.status).toBe("source-insufficient");
    expect(result.jobs).toEqual([]);
  });
});
