import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";

const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";

async function search(query, headers = {}) {
  return SELF.fetch(`${API}/api/job-search`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ query, location: "Shanghai, China" }),
  });
}

describe("企业官方岗位实时搜索", () => {
  it("腾讯官方接口的 Posts=null、Count=0 是合法零结果，不误报结构错误", async () => {
    const headers = await bearer({ sub: USER });
    await resetCounters();
    const response = await SELF.fetch(`${API}/api/cn-jobs?q=truth-tencent-zero-${crypto.randomUUID()}&src=tencent`, { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      sources: [{ id: "tencent", status: "zero-results", rawCount: 0, requestCount: 1 }],
    });
    expect((await counters()).officialJobCalls).toBe(1);
  });

  it("官方正文较短只记录 JD 质量，不把已完成来源误报为可重试 partial", async () => {
    const headers = await bearer({ sub: USER });
    await resetCounters();
    const response = await SELF.fetch(`${API}/api/cn-jobs?q=truth-tencent-short-jd-${crypto.randomUUID()}&src=tencent`, { headers });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.jobs).toHaveLength(1);
    expect(body.jobs[0]).toMatchObject({ id: "tencent:short-jd-1", jdQuality: "partial" });
    expect(body.sources).toEqual([expect.objectContaining({
      id: "tencent",
      status: "success",
      partialJdCount: 1,
      requestCount: 1,
    })]);
    expect((await counters()).officialJobCalls).toBe(1);
  });

  it("独立职责与要求字段保留结构语义，不再被正文标签正则误判为 partial", async () => {
    const headers = await bearer({ sub: USER });
    const response = await SELF.fetch(`${API}/api/cn-jobs?q=truth-tencent-complete-jd-${crypto.randomUUID()}&src=tencent`, { headers });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.jobs).toHaveLength(1);
    expect(body.jobs[0]).toMatchObject({ jdQuality: "complete" });
    expect(body.jobs[0].desc).toContain("岗位职责\n");
    expect(body.jobs[0].desc).toContain("任职要求\n");
    expect(body.sources[0]).toMatchObject({ completeJdCount: 1, partialJdCount: 0 });
  });

  it("小米上游忽略关键词时严格按标题过滤，并终止无关页而非伪造命中", async () => {
    const headers = await bearer({ sub: USER });
    const response = await SELF.fetch(`${API}/api/cn-jobs?q=truth-xiaomi-impossible-${crypto.randomUUID()}&src=xiaomi`, { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      sources: [{ id: "xiaomi", status: "zero-results", rawCount: 1, count: 0, hasMore: false }],
    });
  });

  it("要求登录，未登录时不会调用有成本的搜索服务", async () => {
    await resetCounters();
    const response = await search("product manager");
    expect(response.status).toBe(401);
    expect((await response.json()).error).toBe("login");
    expect((await counters()).modelCalls).toBe(0);
  });

  it("目录模式实时读取已核验官方入口，不调用模型，并返回逐公司回执与下一页", async () => {
    const headers = await bearer({ sub: USER });
    await resetCounters();
    const response = await SELF.fetch(`${API}/api/job-search`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        mode: "official-directory-v1",
        query: `product manager ${crypto.randomUUID()}`,
        queryVariants: ["product manager"],
        page: 1,
      }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      resultStatus: "success",
      contractVersion: "official-job-v7",
      page: 1,
      hasMore: true,
      requestCount: 15,
    });
    expect(body.nextCursor).toMatch(/^od1\./);
    expect(body.coverage).toMatchObject({ state: "continuable" });
    expect(body.jobs).toHaveLength(8);
    expect(body.sources).toHaveLength(8);
    expect(body.jobs.every((job) => job.jd && job.applyUrl && job.stableIdentity
      && job.verification?.companyBound && job.verification?.detailPage)).toBe(true);
    const count = await counters();
    expect(count.modelCalls).toBe(0);
    expect(count.officialJobCalls).toBe(15);
    expect(count.unknownCalls).toBe(0);
  });

  it("企业官方目录与旧模型搜索分别限流，不让旧搜索上限中断正常的多公司读取", async () => {
    const previousDirectoryLimiter = env.JOB_DIRECTORY_RATE_LIMITER;
    const previousLegacyLimiter = env.JOB_SEARCH_RATE_LIMITER;
    let directoryChecks = 0;
    let legacyChecks = 0;
    env.JOB_DIRECTORY_RATE_LIMITER = {
      limit: async () => {
        directoryChecks += 1;
        return { success: true };
      },
    };
    env.JOB_SEARCH_RATE_LIMITER = {
      limit: async () => {
        legacyChecks += 1;
        return { success: false };
      },
    };
    try {
      const headers = await bearer({ sub: USER });
      const response = await SELF.fetch(`${API}/api/job-search`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          mode: "official-directory-v1",
          query: `product manager ${crypto.randomUUID()}`,
          queryVariants: ["product manager"],
          page: 1,
        }),
      });
      expect(response.status).toBe(200);
      expect(directoryChecks).toBe(1);
      expect(legacyChecks).toBe(0);
    } finally {
      env.JOB_DIRECTORY_RATE_LIMITER = previousDirectoryLimiter;
      env.JOB_SEARCH_RATE_LIMITER = previousLegacyLimiter;
    }
  });

  it("模型能力缺失时官方目录仍可用，旧网页发现模式独立失败关闭", async () => {
    const previousKey = env.MODEL_API_KEY;
    delete env.MODEL_API_KEY;
    try {
      const headers = await bearer({ sub: USER });
      await resetCounters();
      const official = await SELF.fetch(`${API}/api/job-search`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({
          mode: "official-directory-v1",
          query: `product manager ${crypto.randomUUID()}`,
          queryVariants: ["product manager"],
          page: 1,
        }),
      });
      expect(official.status).toBe(200);
      expect(await official.json()).toMatchObject({ contractVersion: "official-job-v7" });

      const legacy = await search(`product manager ${crypto.randomUUID()}`, headers);
      expect(legacy.status).toBe(503);
      expect((await legacy.json()).error).toBe("service-unconfigured");
      expect((await counters()).modelCalls).toBe(0);
    } finally {
      env.MODEL_API_KEY = previousKey;
    }
  });

  it("目录页越界时明确返回 exhausted，不伪装成真实零岗位", async () => {
    const headers = await bearer({ sub: USER });
    const response = await SELF.fetch(`${API}/api/job-search`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        mode: "official-directory-v1",
        query: `product manager ${crypto.randomUUID()}`,
        queryVariants: ["product manager"],
        page: 100,
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resultStatus: "exhausted",
      jobs: [],
      hasMore: false,
      sources: [{ status: "exhausted" }],
    });
  });

  it("只接收有搜索引用的官方岗位链接，并短暂复用同一查询", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const query = `product manager ${crypto.randomUUID()}`;
    await resetCounters();

    const first = await search(query, headers);
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody).toMatchObject({
      resultStatus: "success",
      contractVersion: "verified-job-v3",
      rejectedCount: 1,
      requestCount: 1,
      cache: { hit: false },
      jobs: [{
        role: "Senior Product Manager, AI",
        company: "Acme",
        location: "Shanghai, China",
        url: "https://jobs.lever.co/acme/abc-123",
      }],
    });
    expect(firstBody.jobs).toHaveLength(1);
    expect(firstBody.jobs[0].id).toMatch(/^ats:lever:acme:/);
    expect((await counters()).modelCalls).toBe(1);

    const second = await search(query, headers);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ requestCount: 0, cache: { hit: true } });
    expect((await counters()).modelCalls).toBe(1);

    const usage = await env.DB.prepare(
      "SELECT calls,tok_in,tok_out FROM usage WHERE user_id=? AND day=? AND endpoint='job-search'",
    ).bind(USER, new Date().toISOString().slice(0, 10)).first();
    expect(usage).toBeNull();
  });

  it("拒绝六个招聘平台的搜索、集合、文章和校园列表，不生成可保存岗位", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-negative-platforms ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      jobs: [],
      resultStatus: "source-insufficient",
      rejectedCount: 6,
      contractVersion: "verified-job-v3",
    });
    expect(JSON.stringify(body.jobs)).not.toMatch(/gaoxiaojob|zhaopin|51job|lipind|niuqizp|nowcoder/i);
  });

  it("雇主自有域名的搜索、列表、分类和查询参数也不能冒充单岗详情", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-employer-list-pages ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      resultStatus: "source-insufficient",
      rejectedCount: 3,
      contractVersion: "verified-job-v3",
    });
  });

  it("未知网站即使域名、公司名、引用和详情路径相互一致也不能冒充官网", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-unknown-fake-official ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      resultStatus: "source-insufficient",
      rejectedCount: 1,
    });
  });

  it("官方 ATS 的租户与公司不一致时不能错误归属", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-ats-tenant-mismatch ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      resultStatus: "source-insufficient",
      rejectedCount: 1,
    });
  });

  it("同一官方岗位的不同追踪参数规范化为一个可保存结果", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-tracking-duplicates ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ resultStatus: "success", rejectedCount: 0 });
    expect(body.jobs).toEqual([expect.objectContaining({
      id: "ats:lever:acme:tracking2002",
      company: "Acme",
      url: "https://jobs.lever.co/acme/tracking-2002",
    })]);
  });

  it("模型 JSON 非法时不把引用降级提升为岗位", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-invalid-json ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      resultStatus: "source-insufficient",
      rejectedCount: 1,
    });
  });

  it("官方 ATS 已关闭岗位也不能进入可保存结果", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-expired-job ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jobs: [],
      resultStatus: "source-insufficient",
      rejectedCount: 1,
    });
  });

  it("只有确实没有候选证据时才报告零结果", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-zero-results ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ jobs: [], resultStatus: "zero-results", rejectedCount: 0 });
  });

  it("不再读取旧契约缓存中的可疑岗位", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const query = `product manager ${crypto.randomUUID()}`;
    const oldParams = new URLSearchParams({ q: query.toLocaleLowerCase(), l: "shanghai, china" });
    await caches.default.put(
      new Request(`${API}/__cache/job-search?${oldParams.toString()}`),
      Response.json({ jobs: [{ company: "nowcoder", role: "岗位合集", url: "https://www.nowcoder.com/jobs" }] }),
    );
    await resetCounters();
    const response = await search(query, headers);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.contractVersion).toBe("verified-job-v3");
    expect(body.jobs).toHaveLength(1);
    expect(body.jobs[0].company).toBe("Acme");
    expect((await counters()).modelCalls).toBe(1);
  });

  it("保留严格的官方 ATS 单岗页，并按官方身份和规范链接去重", async () => {
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    const headers = await bearer({ sub: USER });
    const response = await search(`truth-positive-mix ${crypto.randomUUID()}`, headers);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.resultStatus).toBe("success");
    expect(body.jobs).toHaveLength(7);
    expect(new Set(body.jobs.map((job) => job.id)).size).toBe(7);
    expect(body.jobs.map((job) => job.url)).toEqual(expect.arrayContaining([
      "https://jobs.lever.co/acme/lever-1001",
      "https://boards.greenhouse.io/acme/jobs/1002",
      "https://jobs.ashbyhq.com/acme/91220c2e-3a1f-4f55-8a80-123456789abc",
      "https://jobs.smartrecruiters.com/Acme/1004-product-manager",
      "https://acme.recruitee.com/o/product-manager-1005",
      "https://acme.wd3.myworkdayjobs.com/en-US/External/job/Shanghai/product-manager_R-1006",
      "https://apply.workable.com/acme/j/ABC1007",
    ]));
    expect(body.jobs.every((job) => job.company === "Acme")).toBe(true);
  });
});
