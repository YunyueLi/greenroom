import { describe, expect, it } from "vitest";
import sourceCatalog from "../../../config/job-source-catalog.json";
import {
  OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION,
  canonicalOfficialJobUrl,
  dedupeOfficialJobs,
  officialJobIdentity,
  readOfficialSource,
  searchOfficialJobDirectory,
  validateOfficialSourceCatalog,
} from "../../src/jobs/official-sources.js";

const platforms = new Map(sourceCatalog.platforms.map((platform) => [platform.id, platform]));
const NOW = () => new Date("2026-09-03T12:00:00.000Z");
const jd = "About the role. You will lead product strategy and delivery with engineering. Requirements include five years of product management experience.";
const json = (body, status = 200) => Response.json(body, { status });
const xml = (body, status = 200, headers = {}) => new Response(body, {
  status,
  headers: { "content-type": "application/xml", ...headers },
});
const personioFeed = (positions) => `<?xml version="1.0" encoding="UTF-8"?><workzag-jobs>${positions.join("")}</workzag-jobs>`;
const personioPosition = ({ id = 101, role = "Product Manager", office = "Berlin", description = jd } = {}) => `<position>
  <id>${id}</id><office>${office}</office><department>Product</department><name>${role}</name>
  <jobDescriptions><jobDescription><name>About the role</name><value><![CDATA[<p>${description}</p>]]></value></jobDescription></jobDescriptions>
  <employmentType>permanent</employmentType><schedule>full-time</schedule><createdAt>2026-09-01T08:00:00+00:00</createdAt>
</position>`;

function company(platformId, extra = {}) {
  return {
    company: { id: `test-${platformId}`, name: `Test ${platformId}`, domains: ["example.com"] },
    channel: { id: `test-${platformId}-channel`, platformId, tenant: `test-${platformId}`, verifiedAt: "2026-09-03", health: "healthy", ...extra },
    platform: platforms.get(platformId),
  };
}

describe("官方岗位来源目录", () => {
  it("当前目录记录八类平台、214 个已核验公司入口，但不宣称覆盖全部市场", () => {
    expect(validateOfficialSourceCatalog(sourceCatalog)).toEqual([]);
    expect(sourceCatalog.version).toBe("job-source-catalog-v2");
    expect(sourceCatalog.groups.map((group) => group.id)).toEqual(["cn", "ats"]);
    expect(sourceCatalog.platforms.map((platform) => platform.id).sort()).toEqual([
      "ashby", "greenhouse", "lever", "personio", "recruitee", "smartrecruiters", "workable", "workday",
    ]);
    expect(sourceCatalog.companies).toHaveLength(214);
    expect(sourceCatalog.companies.flatMap((company) => company.channels)).toHaveLength(214);
    expect(sourceCatalog.companies.flatMap((company) => company.channels).every((channel) => channel.health === "healthy")).toBe(true);
    expect(Object.fromEntries(sourceCatalog.platforms.map((platform) => [
      platform.id,
      sourceCatalog.companies.flatMap((company) => company.channels)
        .filter((channel) => channel.platformId === platform.id).length,
    ]))).toEqual({
      greenhouse: 77,
      lever: 9,
      ashby: 55,
      smartrecruiters: 28,
      workable: 10,
      recruitee: 4,
      workday: 26,
      personio: 5,
    });
    expect(JSON.stringify(sourceCatalog)).not.toMatch(/"(?:jobs|jobCount|seen)"\s*:/);
    expect(OFFICIAL_JOB_DIRECTORY_CONTRACT_VERSION).toBe("official-job-v7");
    expect(platforms.get("workable").accessMode).toBe("public-page-protocol");
  });

  it("目录损坏时报告 schema-error，不冒充零结果", async () => {
    const result = await searchOfficialJobDirectory({ catalog: { ...sourceCatalog, platforms: [] }, queryVariants: ["product manager"], now: NOW });
    expect(result.jobs).toEqual([]);
    expect(result.sources[0]).toMatchObject({ status: "schema-error", requestCount: 0 });
  });

  it("识别八类单岗页，并规范化追踪参数；Recruitee slug 不要求包含数字", () => {
    const cases = [
      ["https://boards.greenhouse.io/acme/jobs/1234?utm_source=x", "greenhouse"],
      ["https://jobs.lever.co/acme/abcd-1234?ref=x", "lever"],
      ["https://jobs.ashbyhq.com/acme/abcd-1234", "ashby"],
      ["https://jobs.smartrecruiters.com/Acme/1234-product-manager?trid=x", "smartrecruiters"],
      ["https://acme.recruitee.com/o/product-manager", "recruitee"],
      ["https://acme.wd5.myworkdayjobs.com/en-US/External/job/City/product-manager_R-1", "workday"],
      ["https://apply.workable.com/acme/j/ABC1234/", "workable"],
      ["https://acme.jobs.personio.de/job/101?utm_source=x", "personio"],
    ];
    for (const [url, provider] of cases) expect(officialJobIdentity(url)?.provider).toBe(provider);
    expect(canonicalOfficialJobUrl(cases[0][0])).toBe("https://boards.greenhouse.io/acme/jobs/1234");
  });

  it.each([
    ["greenhouse", async (url) => url.includes("/jobs/101")
      ? json({ id: 101, title: "Product Manager", company_name: "Test greenhouse", location: { name: "Shanghai" }, first_published: "2026-09-01", absolute_url: "https://boards.greenhouse.io/test-greenhouse/jobs/101?utm_source=x", content: jd })
      : json({ jobs: [{ id: 101, title: "Product Manager" }, { id: 102, title: "Accountant" }] })],
    ["lever", async () => json([{ id: "lever-101", text: "Product Manager", descriptionPlain: jd, categories: { location: "London", commitment: "Full-time" }, hostedUrl: "https://jobs.lever.co/test-lever/lever-101", applyUrl: "https://jobs.lever.co/test-lever/lever-101/apply", createdAt: Date.parse("2026-09-01") }])],
    ["ashby", async () => json({ jobs: [
      { id: "hidden-101", title: "Product Manager", isListed: false, jobUrl: "https://jobs.ashbyhq.com/test-ashby/hidden-101", applyUrl: "https://jobs.ashbyhq.com/test-ashby/hidden-101/application", descriptionHtml: jd },
      { id: "ashby-101", title: "Product Manager", isListed: true, location: "San Francisco", employmentType: "FullTime", publishedAt: "2026-09-01", jobUrl: "https://jobs.ashbyhq.com/test-ashby/ashby-101", applyUrl: "https://jobs.ashbyhq.com/test-ashby/ashby-101/application", descriptionHtml: jd, compensation: { compensationTierSummary: "$100K – $140K" } },
    ] })],
    ["smartrecruiters", async (url) => /postings\/sr-101$/.test(url)
      ? json({ id: "sr-101", name: "Product Manager", active: true, visibility: "PUBLIC", location: { fullLocation: "Paris, France", hybrid: true }, typeOfEmployment: { label: "Full-time" }, releasedDate: "2026-09-01", postingUrl: "https://jobs.smartrecruiters.com/test-smartrecruiters/sr-101-product-manager", applyUrl: "https://jobs.smartrecruiters.com/test-smartrecruiters/sr-101-product-manager?oga=true", jobAd: { sections: { description: { title: "Description", text: jd } } } })
      : json({ totalFound: 1, content: [{ id: "sr-101", name: "Product Manager" }] })],
    ["workable", async () => json({ name: "Test workable", jobs: [{ title: "Product Manager", shortcode: "WORK101", employment_type: "Full-time", telecommuting: true, locations: [{ city: "Calgary", country: "Canada" }], shortlink: "https://apply.workable.com/test-workable/j/WORK101", application_url: "https://apply.workable.com/test-workable/j/WORK101/apply", published_on: "2026-09-01", description: jd }] })],
    ["recruitee", async () => json({ offers: [{ id: 101, status: "published", title: "Product Manager", location: "Milan, Italy", hybrid: true, employment_type_code: "fulltime_permanent", published_at: "2026-09-01", careers_url: "https://test-recruitee.recruitee.com/o/product-manager", careers_apply_url: "https://test-recruitee.recruitee.com/o/product-manager/c/new", description: jd }] })],
    ["workday", async (url) => url.endsWith("/jobs")
      ? json({ total: 1, jobPostings: [{ title: "Product Manager", externalPath: "/job/City/Product-Manager_WD101" }] })
      : json({ jobPostingInfo: { id: "wd-internal", title: "Product Manager", jobDescription: jd, location: "Austin, TX", startDate: "2026-09-01", timeType: "Full time", jobReqId: "WD101", jobPostingId: "Product-Manager_WD101", canApply: true, posted: true, externalUrl: "https://test-workday.wd5.myworkdayjobs.com/Test/job/City/Product-Manager_WD101" } })],
    ["personio", async () => xml(personioFeed([personioPosition()]))],
  ])("%s 适配器返回稳定身份、完整 JD、官方岗位与申请链接", async (platformId, fetcher) => {
    const spec = platformId === "workday"
      ? company(platformId, { host: "test-workday.wd5.myworkdayjobs.com", site: "Test" })
      : company(platformId);
    const result = await readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher, now: NOW });
    expect(result.source.status).toBe("success");
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({
      id: expect.stringMatching(`^ats:${platformId}:`),
      platformId,
      companyId: `test-${platformId}`,
      role: "Product Manager",
      jd: expect.stringContaining("product strategy"),
      url: expect.stringMatching(/^https:\/\//),
      applyUrl: expect.stringMatching(/^https:\/\//),
      fetchedAt: "2026-09-03T12:00:00.000Z",
    });
    if (platformId === "ashby") expect(result.source.rawCount).toBe(1);
  });

  it("Personio 仅使用目录 tenant，支持续页，并对 429 只做一次有界退避", async () => {
    const spec = company("personio");
    const rows = Array.from({ length: 6 }, (_, index) => personioPosition({ id: index + 1, role: `Product Manager ${index + 1}` }));
    let requests = 0;
    const fetcher = async (input) => {
      requests += 1;
      expect(String(input)).toBe("https://test-personio.jobs.personio.de/xml?language=en");
      if (requests === 1) return xml("rate limited", 429, { "retry-after": "0" });
      return xml(personioFeed(rows));
    };
    const first = await readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher, now: NOW });
    expect(first.jobs).toHaveLength(5);
    expect(first.source).toMatchObject({ requestCount: 2, hasMore: true, coverage: "continuable" });
    const second = await readOfficialSource({
      ...spec, queryVariants: ["product manager"], cursor: first.source.nextCursor,
      fetcher: async () => xml(personioFeed(rows)), now: NOW,
    });
    expect(second.jobs.map((job) => job.id)).toEqual(["ats:personio:test-personio:6"]);
    expect(second.source).toMatchObject({ hasMore: false, coverage: "complete" });
    expect(JSON.stringify(sourceCatalog)).not.toContain("personio.recruitee.com");
  });

  it("Personio 非法 tenant 在请求前被目录校验拒绝", async () => {
    const broken = company("personio", { tenant: "../unknown" });
    const catalog = {
      ...sourceCatalog,
      companies: [{ ...broken.company, priority: 1, officialCareerUrl: "https://example.com", channels: [{ ...broken.channel, evidenceUrl: "https://example.com/feed" }] }],
    };
    expect(validateOfficialSourceCatalog(catalog)).toContain("company:test-personio/channel:test-personio-channel: invalid Personio tenant");
  });

  it("一家公司失败不抹掉另一家成功结果，并保留独立回执", async () => {
    const fetcher = async (input) => {
      const url = String(input);
      if (url.includes("/anthropic/")) throw new TypeError("offline");
      if (url.includes("/openai")) return json({ jobs: [{ id: "openai-101", title: "Product Manager", isListed: true, jobUrl: "https://jobs.ashbyhq.com/openai/openai-101", applyUrl: "https://jobs.ashbyhq.com/openai/openai-101/application", descriptionHtml: jd }] });
      throw new Error(`unexpected ${url}`);
    };
    const result = await searchOfficialJobDirectory({ catalog: sourceCatalog, queryVariants: ["product manager"], page: 1, pageSize: 2, fetcher, now: NOW });
    expect(result.jobs).toHaveLength(1);
    expect(result.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ companyId: "openai", status: "success" }),
      expect.objectContaining({ companyId: "anthropic", status: "network-error" }),
    ]));
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toMatch(/^od1\./);
    expect(result.coverage).toMatchObject({
      state: "continuable",
      totalChannels: sourceCatalog.companies.flatMap((entry) => entry.channels).filter((entry) => entry.health === "healthy").length,
    });
  });

  it("指定细来源时只读取该 channel，成功入口不会被失败入口的重试重跑", async () => {
    const seen = [];
    const fetcher = async (input) => {
      const url = String(input);
      seen.push(url);
      if (!url.includes("api.ashbyhq.com/posting-api/job-board/openai")) {
        throw new Error(`unexpected ${url}`);
      }
      return json({ jobs: [{
        id: "openai-101", title: "Product Manager", isListed: true,
        jobUrl: "https://jobs.ashbyhq.com/openai/openai-101",
        applyUrl: "https://jobs.ashbyhq.com/openai/openai-101/application",
        descriptionHtml: jd,
      }] });
    };
    const result = await searchOfficialJobDirectory({
      catalog: sourceCatalog,
      queryVariants: ["product manager"],
      channelIds: ["openai-ashby"],
      fetcher,
      now: NOW,
    });
    expect(seen).toHaveLength(1);
    expect(result.jobs).toHaveLength(1);
    expect(result.sources).toEqual([
      expect.objectContaining({ channelId: "openai-ashby", companyId: "openai", status: "success" }),
    ]);
    expect(result.coverage).toMatchObject({ state: "complete", totalChannels: 1, startedChannels: 1 });
  });

  it("多词职位查询要求词序一致，不把 Manager, Product 误报成 Product Manager", async () => {
    const spec = company("ashby");
    const fetcher = async () => json({ jobs: [
      { id: "good-101", title: "Senior Product Marketing Manager", isListed: true, jobUrl: "https://jobs.ashbyhq.com/test-ashby/good-101", applyUrl: "https://jobs.ashbyhq.com/test-ashby/good-101/application", descriptionHtml: jd },
      { id: "bad-101", title: "Engineering Manager, Product & Business", isListed: true, jobUrl: "https://jobs.ashbyhq.com/test-ashby/bad-101", applyUrl: "https://jobs.ashbyhq.com/test-ashby/bad-101/application", descriptionHtml: jd },
    ] });
    const result = await readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher, now: NOW });
    expect(result.jobs.map((job) => job.role)).toEqual(["Senior Product Marketing Manager"]);
  });

  it("按公司名查询时剥离公司身份词，并返回该公司真实岗位而不是假零结果", async () => {
    const spec = company("ashby");
    const fetcher = async () => json({ jobs: [{
      id: "company-101", title: "Research Engineer", isListed: true,
      jobUrl: "https://jobs.ashbyhq.com/test-ashby/company-101",
      applyUrl: "https://jobs.ashbyhq.com/test-ashby/company-101/application",
      descriptionHtml: jd,
    }] });
    const result = await readOfficialSource({ ...spec, queryVariants: ["Test ashby"], fetcher, now: NOW });
    expect(result.source.status).toBe("success");
    expect(result.jobs.map((job) => job.role)).toEqual(["Research Engineer"]);
  });

  it("结构化地点在截取前三条前生效，并复用国家省州城市目录的别名", async () => {
    const spec = company("ashby");
    const fetcher = async () => json({ jobs: [
      { id: "london-101", title: "Product Manager", isListed: true, location: "London, UK", jobUrl: "https://jobs.ashbyhq.com/test-ashby/london-101", applyUrl: "https://jobs.ashbyhq.com/test-ashby/london-101/application", descriptionHtml: jd },
      { id: "shanghai-101", title: "Product Manager", isListed: true, location: "Shanghai, China", jobUrl: "https://jobs.ashbyhq.com/test-ashby/shanghai-101", applyUrl: "https://jobs.ashbyhq.com/test-ashby/shanghai-101/application", descriptionHtml: jd },
    ] });
    const location = { scope: "city", countryCode: "CN", countryName: "中国", cityName: "上海", matchTerms: ["上海", "Shanghai"] };
    const result = await readOfficialSource({ ...spec, queryVariants: ["product manager"], location, fetcher, now: NOW });
    expect(result.jobs.map((job) => job.location)).toEqual(["Shanghai, China"]);
  });

  it("单个官方入口通过游标继续返回全部匹配岗位，不再静默截断前三条", async () => {
    const spec = company("ashby");
    const jobs = Array.from({ length: 6 }, (_, index) => ({
      id: `ashby-${index + 1}`,
      title: `Product Manager ${index + 1}`,
      isListed: true,
      jobUrl: `https://jobs.ashbyhq.com/test-ashby/ashby-${index + 1}`,
      applyUrl: `https://jobs.ashbyhq.com/test-ashby/ashby-${index + 1}/application`,
      descriptionHtml: jd,
    }));
    const fetcher = async () => json({ jobs });

    const first = await readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher, now: NOW });
    expect(first.jobs).toHaveLength(5);
    expect(first.source).toMatchObject({ hasMore: true, coverage: "continuable" });
    expect(first.source.nextCursor).toEqual(expect.any(String));

    const second = await readOfficialSource({
      ...spec,
      queryVariants: ["product manager"],
      cursor: first.source.nextCursor,
      fetcher,
      now: NOW,
    });
    expect(second.jobs.map((job) => job.id)).toEqual(["ats:ashby:test-ashby:ashby-6"]);
    expect(second.source).toMatchObject({ hasMore: false, coverage: "complete" });
  });

  it("目录游标贯通单个公司的岗位续页，并拒绝被另一条查询复用", async () => {
    const minimal = {
      ...sourceCatalog,
      companies: [sourceCatalog.companies.find((entry) => entry.id === "openai")],
    };
    const jobs = Array.from({ length: 6 }, (_, index) => ({
      id: `openai-${index + 1}`,
      title: `Product Manager ${index + 1}`,
      isListed: true,
      jobUrl: `https://jobs.ashbyhq.com/openai/openai-${index + 1}`,
      applyUrl: `https://jobs.ashbyhq.com/openai/openai-${index + 1}/application`,
      descriptionHtml: jd,
    }));
    const fetcher = async () => json({ jobs });

    const first = await searchOfficialJobDirectory({
      catalog: minimal,
      queryVariants: ["product manager"],
      pageSize: 1,
      fetcher,
      now: NOW,
    });
    expect(first.jobs).toHaveLength(5);
    expect(first).toMatchObject({ hasMore: true, coverage: { state: "continuable", pendingChannels: 1 } });
    expect(first.nextCursor).toMatch(/^od1\./);

    const second = await searchOfficialJobDirectory({
      catalog: minimal,
      queryVariants: ["product manager"],
      cursor: first.nextCursor,
      pageSize: 1,
      fetcher,
      now: NOW,
    });
    expect(second.jobs.map((job) => job.id)).toEqual(["ats:ashby:openai:openai-6"]);
    expect(second).toMatchObject({ hasMore: false, coverage: { state: "complete", pendingChannels: 0, remainingChannels: 0 } });

    const mismatched = await searchOfficialJobDirectory({
      catalog: minimal,
      queryVariants: ["research engineer"],
      cursor: first.nextCursor,
      pageSize: 1,
      fetcher,
      now: NOW,
    });
    expect(mismatched.jobs).toEqual([]);
    expect(mismatched.sources[0]).toMatchObject({ status: "schema-error" });
  });

  it("SmartRecruiters 可续读第 100 条之后的真实岗位", async () => {
    const spec = company("smartrecruiters");
    const seenOffsets = [];
    const fetcher = async (input) => {
      const url = new URL(String(input));
      if (/postings\/sr-late$/.test(url.pathname)) {
        return json({
          id: "sr-late",
          name: "AI Product Manager",
          active: true,
          visibility: "PUBLIC",
          location: { fullLocation: "Paris, France" },
          postingUrl: "https://jobs.smartrecruiters.com/test-smartrecruiters/sr-late-ai-product-manager",
          applyUrl: "https://jobs.smartrecruiters.com/test-smartrecruiters/sr-late-ai-product-manager?oga=true",
          jobAd: { sections: { description: { text: jd } } },
        });
      }
      const offset = Number(url.searchParams.get("offset") || 0);
      seenOffsets.push(offset);
      return offset === 0
        ? json({ totalFound: 101, content: Array.from({ length: 100 }, (_, index) => ({ id: `other-${index}`, name: "Accountant" })) })
        : json({ totalFound: 101, content: [{ id: "sr-late", name: "AI Product Manager" }] });
    };

    const first = await readOfficialSource({ ...spec, queryVariants: ["AI product manager"], fetcher, now: NOW });
    expect(first.jobs).toEqual([]);
    expect(first.source.hasMore).toBe(true);
    const second = await readOfficialSource({ ...spec, queryVariants: ["AI product manager"], cursor: first.source.nextCursor, fetcher, now: NOW });
    expect(second.jobs.map((job) => job.role)).toEqual(["AI Product Manager"]);
    expect(seenOffsets).toEqual([0, 100]);
  });

  it("Workday 可续读首批 20 条之后的真实岗位", async () => {
    const spec = company("workday", { host: "test-workday.wd5.myworkdayjobs.com", site: "Test" });
    const seenOffsets = [];
    const fetcher = async (input, init = {}) => {
      const url = String(input);
      if (!url.endsWith("/jobs")) {
        return json({ jobPostingInfo: {
          title: "AI Product Manager",
          jobDescription: jd,
          jobReqId: "WD-LATE",
          canApply: true,
          posted: true,
          externalUrl: "https://test-workday.wd5.myworkdayjobs.com/Test/job/City/AI-Product-Manager_WD-LATE",
        } });
      }
      const body = JSON.parse(String(init.body || "{}"));
      seenOffsets.push(body.offset);
      return body.offset === 0
        ? json({ total: 21, jobPostings: Array.from({ length: 20 }, (_, index) => ({ title: "Accountant", externalPath: `/job/City/Accountant_${index}` })) })
        : json({ total: 21, jobPostings: [{ title: "AI Product Manager", externalPath: "/job/City/AI-Product-Manager_WD-LATE" }] });
    };

    const first = await readOfficialSource({ ...spec, queryVariants: ["AI product manager"], fetcher, now: NOW });
    expect(first.jobs).toEqual([]);
    expect(first.source.hasMore).toBe(true);
    const second = await readOfficialSource({ ...spec, queryVariants: ["AI product manager"], cursor: first.source.nextCursor, fetcher, now: NOW });
    expect(second.jobs.map((job) => job.role)).toEqual(["AI Product Manager"]);
    expect(seenOffsets).toEqual([0, 20]);
  });

  it.each([
    ["平台不一致", "https://jobs.lever.co/test-ashby/job-101", undefined],
    ["租户不一致", "https://jobs.ashbyhq.com/another-company/job-101", undefined],
    ["截止日期已过", "https://jobs.ashbyhq.com/test-ashby/job-101", "2026-09-02"],
  ])("缺少可信绑定时拒绝岗位：%s", async (_label, jobUrl, deadlineAt) => {
    const spec = company("ashby");
    const fetcher = async () => json({ jobs: [{
      id: "job-101",
      title: "Product Manager",
      isListed: true,
      jobUrl,
      applyUrl: `${jobUrl}/application`,
      deadlineAt,
      descriptionHtml: jd,
    }] });
    const result = await readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher, now: NOW });
    expect(result.jobs).toEqual([]);
    expect(result.source.status).toBe("source-insufficient");
  });

  it.each([
    ["Ashby 列表路径", "open-roles", "https://jobs.ashbyhq.com/test-ashby/open-roles", undefined],
    ["Lever 上游 ID 与 URL 不一致", "lever-real-101", "https://jobs.lever.co/test-lever/lever-other-101", undefined],
    ["非法截止日期", "job-101", "https://jobs.ashbyhq.com/test-ashby/job-101", "2026-99-99"],
    ["无法解析截止日期", "job-101", "https://jobs.ashbyhq.com/test-ashby/job-101", "not-a-date"],
  ])("生产反例不会被标成已核验开放岗位：%s", async (_label, id, jobUrl, deadlineAt) => {
    const platformId = jobUrl.includes("lever.co") ? "lever" : "ashby";
    const spec = company(platformId);
    const payload = platformId === "lever"
      ? [{ id, text: "Product Manager", descriptionPlain: jd, hostedUrl: jobUrl, applyUrl: `${jobUrl}/apply` }]
      : { jobs: [{ id, title: "Product Manager", isListed: true, jobUrl, applyUrl: `${jobUrl}/application`, deadlineAt, descriptionHtml: jd }] };
    const result = await readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher: async () => json(payload), now: NOW });
    expect(result.jobs).toEqual([]);
    expect(result.source.status).toBe("source-insufficient");
  });

  it("degraded 入口留在目录健康台账中，但实时查询不会反复消耗请求并制造永久 partial", async () => {
    const minimal = {
      ...sourceCatalog,
      companies: sourceCatalog.companies
        .filter((row) => ["openai", "coinbase", "asana"].includes(row.id))
        .map((row) => row.id === "openai" ? row : {
          ...row,
          channels: row.channels.map((channel) => ({ ...channel, health: "degraded" })),
        }),
    };
    const seen = [];
    const fetcher = async (input) => {
      seen.push(String(input));
      return json({ jobs: [] });
    };
    const result = await searchOfficialJobDirectory({ catalog: minimal, queryVariants: ["product manager"], fetcher, now: NOW });
    expect(result.sources.map((source) => source.companyId)).toEqual(["openai"]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("/openai");
  });

  it("单次目录读取遵守 Worker 六连接上限，Personio 进一步限制为两个并发", async () => {
    const measure = async (catalog, body) => {
      let active = 0;
      let maximum = 0;
      const fetcher = async () => {
        active += 1;
        maximum = Math.max(maximum, active);
        await new Promise((resolve) => setTimeout(resolve, 15));
        active -= 1;
        return body();
      };
      await searchOfficialJobDirectory({
        catalog,
        queryVariants: ["product manager"],
        pageSize: 8,
        fetcher,
        now: NOW,
      });
      return maximum;
    };
    const ordinary = {
      ...sourceCatalog,
      companies: sourceCatalog.companies.filter((row) => row.channels.some((channel) => channel.platformId === "ashby")).slice(0, 8),
    };
    const personio = {
      ...sourceCatalog,
      companies: sourceCatalog.companies.filter((row) => row.channels.some((channel) => channel.platformId === "personio")).slice(0, 4),
    };
    expect(await measure(ordinary, () => json({ jobs: [] }))).toBe(6);
    expect(await measure(personio, () => xml(personioFeed([])))).toBe(2);
  });

  it("取消信号会终止进行中的官方入口读取并留下 canceled 回执", async () => {
    const spec = company("ashby");
    const controller = new AbortController();
    const fetcher = async (_input, init = {}) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    });
    const task = readOfficialSource({ ...spec, queryVariants: ["product manager"], fetcher, signal: controller.signal, now: NOW });
    controller.abort();
    const result = await task;
    expect(result.source.status).toBe("canceled");
    expect(result.source.requestCount).toBe(1);
  });

  it.each(["smartrecruiters", "workday"])("%s 上游优先使用已翻译的拉丁查询词", async (platformId) => {
    const spec = platformId === "workday"
      ? company(platformId, { host: "test-workday.wd5.myworkdayjobs.com", site: "Test" })
      : company(platformId);
    let upstreamQuery = "";
    const fetcher = async (input, init = {}) => {
      if (platformId === "smartrecruiters") {
        upstreamQuery = new URL(String(input)).searchParams.get("q") || "";
        return json({ totalFound: 0, content: [] });
      }
      upstreamQuery = JSON.parse(String(init.body || "{}")).searchText || "";
      return json({ total: 0, jobPostings: [] });
    };
    const result = await readOfficialSource({ ...spec, queryVariants: ["产品经理", "product manager"], fetcher, now: NOW });
    expect(upstreamQuery).toBe("product manager");
    expect(result.source.status).toBe("zero-results");
  });

  it("只按同一稳定身份或同一规范官方 URL 自动合并", () => {
    const base = {
      id: "ats:lever:acme:job-1", stableIdentity: "lever:acme:job-1", platformId: "lever",
      companyId: "acme", channelId: "acme-lever", company: "Acme", role: "Product Manager",
      location: "Shanghai", url: "https://jobs.lever.co/acme/job-1?utm_source=a",
      applyUrl: "https://jobs.lever.co/acme/job-1/apply", jd, snippet: jd, fetchedAt: "2026-09-03T12:00:00Z",
      source: { platformId: "lever" },
    };
    const same = { ...base, url: "https://jobs.lever.co/acme/job-1?ref=b", jd: `${jd} More detail.` };
    const different = { ...base, id: "ats:lever:acme:job-2", stableIdentity: "lever:acme:job-2", url: "https://jobs.lever.co/acme/job-2", applyUrl: "https://jobs.lever.co/acme/job-2/apply" };
    const rows = dedupeOfficialJobs([base, same, different]);
    expect(rows).toHaveLength(2);
    expect(rows[0].jd).toContain("More detail");
  });

  it("连续三来源合并保留全部字段冲突、来源值与中间事实", () => {
    const base = {
      id: "ats:ashby:acme:job-1", stableIdentity: "ashby:acme:job-1", platformId: "ashby",
      companyId: "acme", channelId: "acme-ashby", company: "Acme", role: "Product Manager",
      location: "上海", remote: "Hybrid", employmentType: "Full-time", postedAt: "2026-09-01T00:00:00.000Z",
      deadlineAt: "2026-09-10T23:59:59.999Z", comp: "CNY 40k", url: "https://jobs.ashbyhq.com/acme/job-1",
      applyUrl: "https://jobs.ashbyhq.com/acme/job-1/application", jd, snippet: jd, fetchedAt: "2026-09-03T12:00:00Z",
      source: { platformId: "ashby", platformLabel: "Ashby" },
    };
    const withRef = (row) => ({ ...row, sourceRefs: [{ id: row.id, url: row.url, applyUrl: row.applyUrl, source: row.source, values: Object.fromEntries(["company", "role", "location", "remote", "employmentType", "postedAt", "deadlineAt", "comp", "url", "applyUrl"].map((key) => [key, row[key]])) }] });
    const second = { ...base, id: "ats:ashby:acme:job-1-b", location: "上海市", employmentType: "Permanent", deadlineAt: "2026-09-12T23:59:59.999Z", applyUrl: "https://jobs.ashbyhq.com/acme/job-1/apply", source: { platformId: "ashby", platformLabel: "Ashby mirror" } };
    const third = { ...base, id: "ats:ashby:acme:job-1-c", location: "Shanghai", employmentType: "Employee", deadlineAt: "2026-09-15T23:59:59.999Z", applyUrl: "https://jobs.ashbyhq.com/acme/job-1/application/new", source: { platformId: "ashby", platformLabel: "Ashby detail" } };
    const [merged] = dedupeOfficialJobs([withRef(base), withRef(second), withRef(third)]);
    expect(merged.sourceRefs).toHaveLength(3);
    expect(merged.conflicts.location).toEqual(["上海", "上海市", "Shanghai"]);
    expect(merged.conflicts.employmentType).toEqual(["Full-time", "Permanent", "Employee"]);
    expect(merged.conflicts.deadlineAt).toHaveLength(3);
    expect(merged.conflicts.applyUrl).toHaveLength(3);
    expect(merged.sourceRefs[1].values.location).toBe("上海市");
  });
});
