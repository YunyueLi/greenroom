#!/usr/bin/env node
/* ============================================================================
   国内官方招聘源的实网验收
   ----------------------------------------------------------------------------
   这份脚本不读快照，也不拿标题冒充职位正文。它复用 127.0.0.1:9222 上常驻的
   无头浏览器确认本地应用可用，再把 Worker 临时打成内存模块，逐家调用真实上游。

   跑法：开发服务器保持在 localhost:5347，然后 node scripts/check-cn-jobs.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const { build } = await import(pathToFileURL(req.resolve("esbuild")).href);
const BASE = process.env.GR_BASE || "http://localhost:5347";

/* 用只活在本进程里的 Cloudflare AUTH_SERVICE 桩提供测试身份。国内岗位代理已经是
   登录后能力；实网验收不能借匿名旁路，更不该读取开发者的真实登录令牌。 */
const AUTH_BASE = "https://auth.check-cn-jobs.test";
const AUTH_TOKEN = "check-cn-jobs-token";
const AUTH = `Bearer ${AUTH_TOKEN}`;
const cnJobsEnv = {
  APP_MODE: "staging",
  AUTH_PROVIDER: "cloudflare",
  AUTH_BASE_URL: AUTH_BASE,
  AUTH_SERVICE: {
    async identity(token) {
      if (token !== AUTH_TOKEN) return null;
      return {
        userId: "11111111-2222-3333-4444-555555555555",
        email: "check-cn-jobs@example.test",
        aal: "aal1",
        sessionId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      };
    },
    async userEmail() { return "check-cn-jobs@example.test"; },
  },
};
const networkFetch = globalThis.fetch;
let tencentFixture = "";
globalThis.fetch = async (input, init) => {
  if (String(input).includes("careers.tencent.com/tencentcareer/api/post/Query") && tencentFixture) {
    if (tencentFixture === "failure") throw new TypeError("fixture network failure");
    return Response.json({ Data: { Posts: [
      { PostId: {}, RecruitPostName: [], PostURL: 42, Responsibility: "", Requirement: "" },
      {
        PostId: "short-56", RecruitPostName: "产品经理", CountryName: "中国", LocationName: "深圳",
        PostURL: "https://careers.tencent.com/jobdesc.html?postId=short-56",
        Responsibility: "岗位职责：负责 AI 产品规划和跨团队推进。",
        Requirement: "任职要求：本科，具备产品经验。",
      },
    ] } });
  }
  return networkFetch(input, init);
};

const PROBES = [
  { id: "tencent", company: "腾讯", q: "产品经理" },
  { id: "netease", company: "网易", q: "产品经理" },
  { id: "meituan", company: "美团", q: "产品经理" },
  { id: "jd", company: "京东", q: "产品经理" },
  { id: "xiaomi", company: "小米", q: "产品经理" },
  { id: "oppo", company: "OPPO", q: "产品经理" },
  { id: "vivo", company: "vivo", q: "产品经理" },
  { id: "huawei", company: "华为", q: "工程师" },
  { id: "sangfor", company: "深信服", q: "产品经理" },
  { id: "dahua", company: "大华股份", q: "工程师" },
  { id: "horizon", company: "地平线", q: "产品经理" },
  { id: "yonyou", company: "用友", q: "工程师" },
  { id: "qihoo360", company: "360集团", q: "产品经理" },
  { id: "cmb", company: "招商银行", q: "产品经理" },
  { id: "huatai", company: "华泰证券", q: "产品经理" },
  { id: "lixiang", company: "理想汽车", q: "产品经理" },
];
const FIELDS = [
  "id", "company", "role", "location", "remote", "desc", "url",
  "postedAt", "years", "team", "category", "jdQuality",
];

const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

let browser;
let page;
try {
  browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9222", defaultViewport: null });
  page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const local = await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });

  console.log("\n一、本地验收环境");
  // 防止脚本绕开仓库约定，在开发服务器没有运行时仍误报通过。
  ok(Boolean(local && local.status() < 400), "localhost:5347 上的应用能打开", `HTTP ${local?.status() ?? "无响应"}`);

  const bundled = await build({
    entryPoints: [join(ROOT, "worker", "src", "index.js")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
  });
  const workerUrl = "data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64");
  const worker = (await import(workerUrl)).default;

  console.log("\n二、字段形状、正文质量与失败游标");
  tencentFixture = "shape";
  const shapeResponse = await worker.fetch(new Request(
    "https://greenroom.test/api/cn-jobs?q=shape-fixture&src=tencent",
    { headers: { Authorization: AUTH } },
  ), cnJobsEnv, {});
  const shapeData = await shapeResponse.json();
  ok(shapeData.jobs?.length === 1 && shapeData.jobs[0]?.jdQuality === "partial",
    "非法字段不会穿透，56 字短正文不会冒充完整 JD", JSON.stringify(shapeData.jobs?.map((job) => job.jdQuality)));
  ok(shapeData.sources?.[0]?.partialJdCount === 1 && shapeData.sources?.[0]?.completeJdCount === 0,
    "来源回执独立记录不完整正文", JSON.stringify(shapeData.sources?.[0]));
  ok(shapeData.sources?.[0]?.requestCount === 1,
    "单接口来源回执记录真实上游请求数", JSON.stringify(shapeData.sources?.[0]));

  tencentFixture = "failure";
  const failureResponse = await worker.fetch(new Request(
    "https://greenroom.test/api/cn-jobs?q=failure-fixture&src=tencent",
    { headers: { Authorization: AUTH } },
  ), cnJobsEnv, {});
  const failureData = await failureResponse.json();
  ok(failureData.sources?.[0]?.status === "network-error" && failureData.sources?.[0]?.hasMore === false,
    "失败只允许重试当前来源，不伪造下一页", JSON.stringify(failureData.sources?.[0]));
  ok(failureData.sources?.[0]?.requestCount === 1,
    "失败回执也结算已尝试的上游请求", JSON.stringify(failureData.sources?.[0]));
  tencentFixture = "";

  console.log("\n三、逐家请求官方招聘接口");
  for (const probe of PROBES) {
    const started = Date.now();
    try {
      const request = new Request(
        `https://greenroom.test/api/cn-jobs?q=${encodeURIComponent(probe.q)}&src=${probe.id}`,
        { headers: { Authorization: AUTH } }
      );
      /* 测试使用 staging，不创建第三种运行模式；身份由上面的进程内 AUTH_SERVICE 桩提供。 */
      const response = await worker.fetch(request, cnJobsEnv, {});
      const data = await response.json();
      const jobs = Array.isArray(data.jobs) ? data.jobs : [];
      const source = Array.isArray(data.sources) ? data.sources[0] : null;
      const elapsed = Date.now() - started;

      console.log(`\n${probe.company}（${probe.q}）`);
      // 防止 Worker 路由或响应序列化坏掉，却只检查上游接口而漏报。
      ok(response.ok, "Worker 返回成功状态", `HTTP ${response.status}`);
      // 防止 src 参数失效后混入别家公司，让一家有结果掩盖另一家已经失效。
      ok(data.sources?.length === 1 && source?.id === probe.id, "只返回指定来源", source?.id || "无来源");
      // 防止上游异常被包装成空数组后，看起来仍像一次正常搜索。
      ok(["success", "partial"].includes(source?.status), "来源有明确成功或部分完成终态", source?.status || "无状态");
      ok(typeof source?.fetchedAt === "string" && source.fetchedAt.length > 10, "来源记录抓取时间");
      ok(typeof source?.observedAt === "string" && typeof source?.contentFetchedAt === "string" && typeof source?.lastSuccessAt === "string", "观察时间、内容取得时间和最近成功时间分开记录");
      // 防止接口改版、岗位下线或筛选参数失效后，名单还保留一条空壳来源。
      ok(jobs.length > 0, "真实请求返回岗位", `${jobs.length} 条，${elapsed} ms`);
      // 防止界面展示的来源条数和实际返回条数不一致。
      ok(source?.count === jobs.length, "来源计数与岗位数组一致", `${source?.count ?? "无"}/${jobs.length}`);
      ok(source?.rawCount >= source?.usableCount && source?.usableCount >= source?.filteredCount && source?.filteredCount === jobs.length,
        "原始、可用、过滤后计数逐层记录", `${source?.rawCount}/${source?.usableCount}/${source?.filteredCount}`);
      ok(source?.page === 1 && typeof source?.hasMore === "boolean", "页码与是否还有下一页明确返回");
      ok(Number.isInteger(source?.requestCount) && source.requestCount >= 1,
        "来源回执记录实际列表/详情 fanout", String(source?.requestCount));
      if (["sangfor", "dahua", "horizon", "yonyou", "qihoo360", "cmb", "huatai", "lixiang"].includes(probe.id) && jobs.length) {
        ok(source.requestCount > 1, "多接口来源不再只按一次浏览器 fetch 计费", String(source.requestCount));
      }
      // 防止新增映射漏掉约定字段，后续匹配、排序或展示拿到 undefined。
      ok(jobs.every((job) => FIELDS.every((field) => Object.hasOwn(job, field))), "每条岗位的结构字段与正文质量齐全");
      // 防止只接到标题或空壳记录；这些字段是岗位卡片和后续分析的最低输入。
      ok(
        jobs.every((job) => job.id && job.company && job.role && job.location && job.desc && job.url),
        "标识、公司、岗位、地点、正文和链接都有内容"
      );
      // 上游只有短摘要时允许保留岗位，但必须标 partial，后续正文补全不能把它当完整 JD。
      ok(jobs.every((job) => String(job.desc).trim().length > 0), "岗位至少保留上游可用正文，完整性由 jdQuality 独立判断");
      ok(jobs.every((job) => ["complete", "partial"].includes(job.jdQuality)), "短正文与完整正文不会混为一谈");
      ok((source?.completeJdCount ?? 0) + (source?.partialJdCount ?? 0) === jobs.length,
        "来源回执分别统计完整与不完整正文", `${source?.completeJdCount ?? 0}+${source?.partialJdCount ?? 0}/${jobs.length}`);
      // 防止拼错详情页路由，用户点岗位后落到站内相对路径或无效协议。
      ok(jobs.every((job) => /^https?:\/\//.test(job.url)), "岗位链接是完整的 HTTP(S) 地址");
      // 防止映射时误用分类或页码作 id，导致同一页多条岗位互相覆盖。
      ok(new Set(jobs.map((job) => job.id)).size === jobs.length, "本页岗位标识不重复");
      // 防止公司常量写串，结果卡片归到错误公司名下。
      ok(jobs.every((job) => job.company === probe.company), "公司名与来源一致", jobs[0]?.company || "无岗位");
    } catch (error) {
      console.log(`\n${probe.company}（${probe.q}）`);
      // 防止单家抛异常时整份脚本提前退出，后面的失效来源得不到检查。
      ok(false, "真实请求和解析可以完成", String(error?.message || error).slice(0, 180));
    }
  }

  console.log("\n四、无关关键词与上游模糊匹配不会冒充命中");
  const xiaomiNoise = await worker.fetch(new Request(
    "https://greenroom.test/api/cn-jobs?q=" + encodeURIComponent("不存在职位词XYZ987") + "&src=xiaomi",
    { headers: { Authorization: AUTH } },
  ), cnJobsEnv, {});
  const xiaomiNoiseData = await xiaomiNoise.json();
  ok(xiaomiNoise.ok && xiaomiNoiseData.jobs?.length === 0,
    "小米上游即使返回无关岗位，也会在本地严格按标题过滤", JSON.stringify(xiaomiNoiseData.sources?.[0]));
  ok(xiaomiNoiseData.sources?.[0]?.status === "zero-results" && xiaomiNoiseData.sources?.[0]?.hasMore === false,
    "无关首屏直接形成可终止的零结果，不会连续扫描数十页");

  console.log("\n五、默认全目录与真实下一页");
  const allResponse = await worker.fetch(new Request(
    "https://greenroom.test/api/cn-jobs?q=" + encodeURIComponent("工程师"),
    { headers: { Authorization: AUTH } },
  ), cnJobsEnv, {});
  const allData = await allResponse.json();
  ok(allResponse.ok && allData.sources?.length === PROBES.length, "不传 src 时执行完整 16 家目录", `${allData.sources?.length ?? 0}/${PROBES.length}`);
  ok(new Set(allData.sources?.map((source) => source.id)).size === PROBES.length, "默认目录没有重复或遗漏来源");
  ok(allData.sources?.every((source) => Number.isInteger(source.requestCount) && source.requestCount >= 0),
    "完整目录逐来源返回实际请求成本");

  const pageOne = await worker.fetch(new Request(
    "https://greenroom.test/api/cn-jobs?q=" + encodeURIComponent("工程师") + "&src=tencent&page=1",
    { headers: { Authorization: AUTH } },
  ), cnJobsEnv, {});
  const pageTwo = await worker.fetch(new Request(
    "https://greenroom.test/api/cn-jobs?q=" + encodeURIComponent("工程师") + "&src=tencent&page=2",
    { headers: { Authorization: AUTH } },
  ), cnJobsEnv, {});
  const [one, two] = await Promise.all([pageOne.json(), pageTwo.json()]);
  const oneIds = new Set((one.jobs || []).map((job) => job.id));
  ok(pageOne.ok && pageTwo.ok && two.sources?.[0]?.page === 2, "第二页真实执行并回传 page=2");
  ok((two.jobs || []).length > 0 && (two.jobs || []).some((job) => !oneIds.has(job.id)), "第二页包含第一页没有的新岗位", `${one.jobs?.length ?? 0} + ${two.jobs?.length ?? 0}`);
} finally {
  if (page) await page.close();
  if (browser) await browser.disconnect();
  globalThis.fetch = networkFetch;
}

console.log(
  fails.length
    ? `\n国内招聘源验收未通过：${fails.length} 条\n` + fails.map((f) => "  · " + f).join("\n")
    : `\n国内招聘源验收通过：默认全目录、${PROBES.length} 家官方招聘页、真实第二页、字段形状与正文质量分级均通过。`
);
process.exit(fails.length ? 1 : 0);
