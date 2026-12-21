// 用户给出一条公开 Moka 岗位链接时，Worker 按页面公开协议取回完整正文。
// 假上游复现了真实页面的一次同路径 cookie 跳转，以及 AES-CBC 加密的职位响应；
// 测试环境不会访问真实招聘站。
import { SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";

const API = "https://greenroom-api.ungetsu.net";
const JOB = "https://app.mokahr.com/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da";

beforeEach(resetCounters);

describe("单条 Moka 岗位链接", () => {
  it("未登录访问在任何出站请求前返回 401", async () => {
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(JOB)}`);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "login" });
    const seen = await counters();
    expect(seen.jobPageCalls).toBe(0);
    expect(seen.unknownCalls).toBe(0);
  });

  it("跟随同路径 cookie 跳转、解密正文并返回可保存字段", async () => {
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(JOB)}`, { headers: await bearer() });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age=300");
    const job = await res.json();
    expect(job).toMatchObject({
      company: "月之暗面",
      role: "AI Operations Builder",
      location: "北京市 · 海淀区；上海市 · 黄浦区",
      url: JOB,
    });
    expect(job.jd).toContain("负责 AI 产品运营与增长");
    expect(job.jd).toContain("搭建 Agent Workflow");
    expect(job.jd).not.toContain("<li>");
    const seen = await counters();
    expect(seen.jobPageCalls).toBe(3);
    expect(seen.unknownCalls).toBe(0);
  });

  it.each([
    "http://app.mokahr.com/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da",
    "https://app.mokahr.com.evil.example/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da",
    "https://127.0.0.1/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da",
    "https://app.mokahr.com/apply/moonshot/148506#/jobs/not-a-uuid",
  ])("非法或越界地址在任何出站请求前被拒绝：%s", async (bad) => {
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(bad)}`, { headers: await bearer() });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad-job-url" });
    const seen = await counters();
    expect(seen.jobPageCalls).toBe(0);
    expect(seen.unknownCalls).toBe(0);
  });
});

describe("单条 Workday 岗位链接", () => {
  const WORKDAY = "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Shanghai-China/Senior-Product-Manager_JR200001";

  it("只访问同租户 CXS 详情接口并返回完整正文", async () => {
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(WORKDAY)}`, { headers: await bearer() });
    expect(res.status).toBe(200);
    const job = await res.json();
    expect(job).toMatchObject({ company: "NVIDIA", role: "Senior Product Manager, AI Applications", location: "Shanghai, China", url: WORKDAY });
    expect(job.jd).toContain("full product lifecycle");
    const seen = await counters();
    expect(seen.jobPageCalls).toBe(1);
    expect(seen.unknownCalls).toBe(0);
  });

  it.each([
    "http://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Shanghai/Role_JR1",
    "https://nvidia.wd5.myworkdayjobs.com.evil.example/en-US/NVIDIAExternalCareerSite/job/Shanghai/Role_JR1",
    "https://user@nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Shanghai/Role_JR1",
    "https://127.0.0.1/en-US/NVIDIAExternalCareerSite/job/Shanghai/Role_JR1",
  ])("非法 Workday 地址在出站前拒绝：%s", async (bad) => {
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(bad)}`, { headers: await bearer() });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad-job-url" });
    const seen = await counters();
    expect(seen.jobPageCalls).toBe(0);
    expect(seen.unknownCalls).toBe(0);
  });
});

describe("单条腾讯岗位链接", () => {
  const TENCENT = "https://careers.tencent.com/jobdesc.html?postId=2072623740965007360";

  it("只按严格岗位 ID 从腾讯公开详情接口补齐职责与要求", async () => {
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(TENCENT)}`, { headers: await bearer() });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      company: "腾讯",
      role: "高级产品经理",
      location: "中国 · 深圳",
      jd: expect.stringContaining("岗位职责"),
      url: TENCENT,
    });
    expect((await counters()).jobPageCalls).toBe(1);
  });

  it.each([
    "http://careers.tencent.com/jobdesc.html?postId=2072623740965007360",
    "https://careers.tencent.com/jobdesc.html?postId=../../etc/passwd",
    "https://evil.example/jobdesc.html?postId=2072623740965007360",
  ])("非法腾讯地址在出站前拒绝：%s", async (bad) => {
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/job-link?url=${encodeURIComponent(bad)}`, { headers: await bearer() });
    expect(res.status).toBe(400);
    expect((await counters()).jobPageCalls).toBe(0);
  });
});
