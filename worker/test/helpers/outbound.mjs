// 测试期间 Worker 的一切对外请求都落到这里，一个字节也不许真的出去。
//
// 挂法见 vitest.config.js 的 miniflare.outboundService。为什么不用池子的 fetchMock：
// @cloudflare/vitest-pool-workers 0.22 已经不再导出它（0.x 有），出站改由这个函数接。
//
// 除了当假上游，它还按类别记调用次数。理由：fail-closed 测试不能只看最终状态码或者
// 「响应里没有 choices」来间接判断——那两样都可能因为别的原因成立。要证明门禁发生在
// 昂贵或敏感副作用之前，唯一硬的证据是「上游一次都没被调到」。计数通过
// TEST_UPSTREAM 服务绑定读回，见 counters.js。
import { JWKS } from "./jwt.mjs";
import { fakeAuthUser } from "./auth-upstream.mjs";

const ZERO = () => ({
  modelCalls: 0,
  providerStatusCalls: 0,
  jwksCalls: 0,
  paymentProviderCalls: 0,
  asrCalls: 0,
  jobPageCalls: 0,
  officialJobCalls: 0,
  supabaseCalls: 0,
  unknownCalls: 0,
});

let counters = ZERO();
const log = [];
const modelRequests = [];
const modelCredentialKinds = [];

/** 按 host 与 path 归类。归不上的进 unknownCalls，测试里看到它非零就说明有意外外呼。 */
function classify(url) {
  const h = url.hostname;
  const p = url.pathname;
  if (p.endsWith("/.well-known/jwks.json")) return "jwksCalls";
  if (/supabase/i.test(h) || p.startsWith("/rest/v1") || p.startsWith("/auth/v1")) return "supabaseCalls";
  if (p.endsWith("/chat/completions")) return "modelCalls";
  if (p === "/api/v1/key" || p === "/user/balance") return "providerStatusCalls";
  if (/afdian|creem|paddle/i.test(h)) return "paymentProviderCalls";
  if (/dashscope|aliyuncs|maas/i.test(h) || p.includes("/inference")) return "asrCalls";
  if (["boards-api.greenhouse.io", "api.lever.co", "api.ashbyhq.com", "api.smartrecruiters.com", "www.workable.com", "api.recruitee.com"].includes(h)
    || h.endsWith(".recruitee.com")) return "officialJobCalls";
  if (h === "careers.tencent.com" && url.searchParams.get("keyword")?.startsWith("truth-tencent-")) return "officialJobCalls";
  if (h === "hr.xiaomi.com" && url.searchParams.get("keyword")?.startsWith("truth-xiaomi-")) return "officialJobCalls";
  if (h === "careers.tencent.com" && p === "/tencentcareer/api/post/ByPostId") return "jobPageCalls";
  if (h === "app.mokahr.com" || h.endsWith(".myworkdayjobs.com")) return "jobPageCalls";
  return "unknownCalls";
}

export async function fakeUpstream(request) {
  const url = new URL(request.url);
  const p = url.pathname;
  const kind = classify(url);
  counters[kind] += 1;
  log.push(`${kind} ${request.method} ${url.href}`);

  if (kind === "jwksCalls") return Response.json(JWKS);

  if (url.hostname === "careers.tencent.com") {
    const keyword = url.searchParams.get("keyword") || "";
    if (keyword.startsWith("truth-tencent-zero")) {
      return Response.json({ Code: 200, Data: { Count: 0, Posts: null } });
    }
    if (keyword.startsWith("truth-tencent-short-jd")) {
      return Response.json({
        Code: 200,
        Data: {
          Count: 1,
          Posts: [{
            PostId: "short-jd-1",
            RecruitPostName: "Product Manager",
            CountryName: "中国",
            LocationName: "上海",
            Responsibility: "负责产品规划与交付。",
            Requirement: "三年以上产品经验。",
            PostURL: "https://careers.tencent.com/jobdesc.html?postId=short-jd-1",
          }],
        },
      });
    }
    if (keyword.startsWith("truth-tencent-complete-jd")) {
      return Response.json({
        Code: 200,
        Data: {
          Count: 1,
          Posts: [{
            PostId: "2072623740965007360",
            RecruitPostName: "Product Manager",
            CountryName: "中国",
            LocationName: "上海",
            Responsibility: "负责产品战略、需求调研、方案设计、跨团队交付、上线复盘、数据分析和用户体验持续优化；建立产品路线图并对业务结果负责；持续研究行业趋势与竞品变化，把用户问题转化为可验证的产品假设，并推动研发、设计、运营共同完成迭代。",
            Requirement: "本科及以上学历，五年以上产品管理经验；熟悉复杂平台产品、项目管理和数据分析；具备清晰沟通、协作推进与结构化判断能力；能够独立完成需求优先级判断、指标设计、风险识别与复盘，并基于证据做出取舍。",
            PostURL: "https://careers.tencent.com/jobdesc.html?postId=2072623740965007360",
          }],
        },
      });
    }
  }

  if (url.hostname === "hr.xiaomi.com" && url.pathname.endsWith("/searchJobPage")) {
    return Response.json({ code: 0, data: {
      pageSize: 20, pageNum: 1, pageTotal: 40, total: 800,
      list: [{
        jobPostId: "noise-1",
        title: "Android内存优化工程师",
        cityZhNames: ["北京"],
        description: "负责 Android 内存优化、监控和线上问题治理。",
        requirement: "本科及以上学历，五年以上 Android 开发经验。",
      }],
    } });
  }

  if (p === "/auth/v1/user") return fakeAuthUser(request);

  /* Supabase 一律回 200。不这样做的话 supabaseKeepalive 会按它自己的退避重试
     （5+10+15+20 秒 × 三项检查，最长约 150 秒），测试直接超时——顺便说，那个放大
     正是台账里 /keepalive 那条问题，归 GR-EDGE-001。 */
  if (kind === "supabaseCalls") return Response.json({ ok: true }, { status: 200 });

  if (kind === "modelCalls") {
    let body = {};
    try { body = await request.json(); } catch {}
    modelRequests.push(body);
    const auth = request.headers.get("authorization");
    modelCredentialKinds.push(auth === "Bearer test-byok-key-1234567890" ? "byok" : auth === "Bearer test-model-key" ? "platform" : "other");
    if (auth === "Bearer test-byok-rejected-1234567890") return Response.json({ error: { message: "Synthetic rejected credential" } }, { status: 401 });
    const messages = JSON.stringify(body.messages || []);
    const isOpenRouter = url.hostname === "openrouter.ai" || url.hostname.endsWith(".openrouter.ai");
    const usage = isOpenRouter
      ? { prompt_tokens: 10, completion_tokens: 5, cost: 0.00001 }
      : { prompt_tokens: 10, completion_tokens: 5 };
    if (body.messages?.length === 1 && body.messages[0].content === "Reply with OK.") {
      return Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }], usage });
    }
    if (messages.includes("cost-tracking-estimated")) delete usage.cost;
    if (messages.includes("cost-tracking-zero")) usage.cost = 0;
    if (messages.includes("cost-tracking-cache-hit")) {
      delete usage.cost;
      usage.prompt_tokens = 1000;
      usage.prompt_cache_hit_tokens = 800;
      usage.prompt_cache_miss_tokens = 200;
      usage.completion_tokens = 100;
    }
    const webSearch = Array.isArray(body.tools)
      ? body.tools.find((tool) => tool && tool.type === "openrouter:web_search")
      : null;
    if (webSearch) {
      const parameters = webSearch.parameters || {};
      if (body.stream !== false || body.max_tool_calls !== 1 || parameters.max_uses !== 1
        || parameters.max_results > 20 || parameters.max_total_results > 20
        || !Array.isArray(parameters.excluded_domains) || !parameters.excluded_domains.includes("indeed.com")) {
        return Response.json({ error: { code: "unsafe-web-search-shape" } }, { status: 400 });
      }
      const webResponse = (content, annotations = []) => Response.json({
        model: "test-model",
        provider: "Test Provider",
        choices: [{ message: { role: "assistant", content, annotations } }],
        usage: { ...usage, server_tool_use: { web_search_requests: 1 } },
      });
      const citation = (url, title, content) => ({
        type: "url_citation",
        url_citation: { url, title, content },
      });
      if (messages.includes("truth-zero-results")) {
        return webResponse(JSON.stringify({ jobs: [] }));
      }
      if (messages.includes("truth-invalid-json")) {
        return webResponse("I found one job but did not return JSON", [
          citation(
            "https://jobs.lever.co/acme/abc-123",
            "Senior Product Manager, AI | Acme",
            "Senior Product Manager, AI at Acme. Shanghai, China.",
          ),
        ]);
      }
      if (messages.includes("truth-expired-job")) {
        const job = {
          url: "https://jobs.lever.co/acme/closed-1009",
          role: "Closed Product Manager",
          company: "Acme",
          location: "Shanghai, China",
        };
        return webResponse(JSON.stringify({ jobs: [job] }), [citation(
          job.url,
          "Closed Product Manager | Acme",
          "This job is no longer accepting applications. Shanghai, China.",
        )]);
      }
      if (messages.includes("truth-negative-platforms")) {
        const jobs = [
          ["https://www.gaoxiaojob.com/jobs/search/10001", "高校人才网招聘信息汇总", "高校人才网"],
          ["https://www.zhaopin.com/jobs/10002", "AI 产品经理招聘搜索", "智联招聘"],
          ["https://jobs.51job.com/shanghai/jobs/10003.html", "上海产品经理职位列表", "前程无忧"],
          ["https://www.lipind.com/job/10004", "2026 校园招聘集合", "猎聘端"],
          ["https://www.niuqizp.com/jobs/10005", "名企校招职位合集", "牛企招聘"],
          ["https://www.nowcoder.com/jobs/detail/10006", "互联网大厂求职攻略与岗位", "牛客"],
        ].map(([url, role, company]) => ({ url, role, company, location: "上海", snippet: role }));
        return webResponse(JSON.stringify({ jobs }), jobs.map((job) => citation(
          job.url,
          `${job.role} | ${job.company}`,
          `${job.role}，上海。`,
        )));
      }
      if (messages.includes("truth-employer-list-pages")) {
        const jobs = [
          ["https://careers.acme.com/jobs?keyword=AI&job_id=3001", "Acme job search"],
          ["https://careers.acme.com/position/list/3002", "Acme position list"],
          ["https://careers.acme.com/careers/jobs/3003/category", "Acme careers category"],
        ].map(([url, role]) => ({ url, role, company: "Acme", location: "Shanghai, China", snippet: role }));
        return webResponse(JSON.stringify({ jobs }), jobs.map((job) => citation(
          job.url,
          `${job.role} | Acme`,
          `${job.role} at Acme. Shanghai, China.`,
        )));
      }
      if (messages.includes("truth-unknown-fake-official")) {
        const job = {
          url: "https://jobs.fakeboard.com/jobs/1234",
          role: "AI Product Manager",
          company: "Fakeboard",
          location: "Shanghai, China",
        };
        return webResponse(JSON.stringify({ jobs: [job] }), [citation(
          job.url,
          "AI Product Manager | Fakeboard",
          "AI Product Manager at Fakeboard. Shanghai, China.",
        )]);
      }
      if (messages.includes("truth-ats-tenant-mismatch")) {
        const job = {
          url: "https://jobs.lever.co/acme/mismatch-2001",
          role: "AI Product Manager",
          company: "OtherCo",
          location: "Shanghai, China",
        };
        return webResponse(JSON.stringify({ jobs: [job] }), [citation(
          job.url,
          "AI Product Manager | OtherCo",
          "AI Product Manager at OtherCo. Shanghai, China.",
        )]);
      }
      if (messages.includes("truth-tracking-duplicates")) {
        const jobs = [
          ["https://jobs.lever.co/acme/tracking-2002?utm_source=first", "AI Product Manager"],
          ["https://jobs.lever.co/acme/tracking-2002?ref=second", "AI Product Manager"],
        ].map(([url, role]) => ({ url, role, company: "Acme", location: "Shanghai, China" }));
        return webResponse(JSON.stringify({ jobs }), jobs.map((job) => citation(
          job.url,
          `${job.role} | Acme`,
          `${job.role} at Acme. Shanghai, China.`,
        )));
      }
      if (messages.includes("truth-positive-mix")) {
        const jobs = [
          ["https://jobs.lever.co/acme/lever-1001?utm_source=test", "Lever Product Manager"],
          ["https://jobs.lever.co/acme/lever-1001?ref=duplicate", "Lever Product Manager"],
          ["https://boards.greenhouse.io/acme/jobs/1002", "Greenhouse Product Manager"],
          ["https://jobs.ashbyhq.com/acme/91220c2e-3a1f-4f55-8a80-123456789abc", "Ashby Product Manager"],
          ["https://jobs.smartrecruiters.com/Acme/1004-product-manager", "SmartRecruiters Product Manager"],
          ["https://acme.recruitee.com/o/product-manager-1005", "Recruitee Product Manager"],
          ["https://acme.wd3.myworkdayjobs.com/en-US/External/job/Shanghai/product-manager_R-1006", "Workday Product Manager"],
          ["https://apply.workable.com/acme/j/ABC1007", "Workable Product Manager"],
        ].map(([url, role]) => ({ url, role, company: "Acme", location: "Shanghai, China", snippet: role }));
        return webResponse(JSON.stringify({ jobs }), jobs.map((job) => citation(
          job.url,
          `${job.role} | Acme`,
          `${job.role} at Acme. Shanghai, China.`,
        )));
      }
      return Response.json({
        model: "test-model",
        provider: "Test Provider",
        choices: [{
          message: {
            role: "assistant",
            content: JSON.stringify({
              jobs: [
                {
                  url: "https://jobs.lever.co/acme/abc-123?utm_source=test",
                  role: "Senior Product Manager, AI",
                  company: "Acme",
                  location: "Shanghai, China",
                  postedAt: "2026-09-01",
                  snippet: "Lead AI product strategy and execution.",
                },
                /* 不在 annotations 里的生成链接必须被 Worker 丢弃。 */
                {
                  url: "https://careers.example.com/jobs/invented-999",
                  role: "Invented Role",
                  company: "Example",
                },
              ],
            }),
            annotations: [
              {
                type: "url_citation",
                url_citation: {
                  url: "https://jobs.lever.co/acme/abc-123?utm_source=test",
                  title: "Senior Product Manager, AI | Acme",
                  content: "Lead AI product strategy and execution. Shanghai, China.",
                },
              },
              /* 聚合站即使混进搜索结果，也不能进入产品结果。 */
              {
                type: "url_citation",
                url_citation: {
                  url: "https://www.indeed.com/viewjob?jk=copied",
                  title: "Copied job listing",
                  content: "Copied from another site.",
                },
              },
            ],
          },
        }],
        usage: { ...usage, server_tool_use: { web_search_requests: 1 } },
      });
    }
    if (messages.includes("greenroom 面试准备工作台生成一个新岗位")) {
      const setup = [
        "SLUG: acme-product-manager",
        "===FILE:jobs/acme-product-manager/job.md===",
        "---",
        "type: job",
        "---",
        "# Acme · Product Manager",
        "A complete test posting",
        "===FILE:jobs/acme-product-manager/intel.md===",
        "# Acme · Product Manager · 岗位情报（首稿）",
        "待核实",
        "===END===",
      ].join("\n");
      return Response.json({
        model: "test-model",
        choices: [{ message: { role: "assistant", content: setup }, finish_reason: "stop" }],
        usage,
      });
    }
    if (messages.includes("live-http-failure")) {
      return Response.json({ error: { code: "provider_unavailable" } }, { status: 503 });
    }
    if (body.stream) {
      if (messages.includes("mock-private-scaffold-fixture")) {
        const chunks = ["你好。\n", "## 面试任务\n", "内部参考：不要输出给候选人。</parameter>"];
        return new Response(chunks.map(content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join("")
          + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\ndata: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("story-schema-")) {
        const invalid = messages.includes("story-schema-invalid") && (!messages.includes("story-schema-invalid-then-valid") || counters.modelCalls === 1);
        const text = JSON.stringify({ stories: invalid ? [null] : [{ title: "需求复核", org: "星澜科技", period: "2025", facts: ["建立需求复核流程。"], metrics: [] }] });
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-choice-boundary")) {
        const question = messages.includes("operation-choice-boundary-other") ? "选择另一分析方向" : "选择分析方向";
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "choice-boundary", function: {
            name: "ask_user", arguments: JSON.stringify({ question, options: ["技术", "产品"] }),
          } }] } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-two-round-parent")) {
        const hasToolResult = (body.messages || []).some((message) => message.role === "tool");
        const frames = hasToolResult
          ? [
              `data: ${JSON.stringify({ choices: [{ delta: { content: "最终答复" } }] })}\n\n`,
              `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
              "data: [DONE]\n\n",
            ]
          : [
              `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "parent-call-1", function: { name: "read_resume", arguments: "{}" } }] } }] })}\n\n`,
              `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }], usage })}\n\n`,
              "data: [DONE]\n\n",
            ];
        return new Response(frames.join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-cancel-before-first")) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 500);
          request.signal.addEventListener("abort", () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
        if (request.signal.aborted) return new Response("canceled", { status: 499 });
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { content: "不应交付" } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-cancel-midstream")) {
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(
              `data: ${JSON.stringify({ choices: [{ delta: { content: "已经交付的半段" } }] })}\n\n`,
            ));
            const abort = () => {
              try { controller.error(new DOMException("canceled", "AbortError")); } catch {}
            };
            if (request.signal.aborted) abort();
            else request.signal.addEventListener("abort", abort, { once: true });
          },
        }), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-json-clean-eof") && counters.modelCalls === 1) {
        return new Response(
          `data: ${JSON.stringify({ choices: [{ delta: { content: '{"company":"Looks valid"}' } }] })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      if (messages.includes("operation-json-clean-eof")) {
        const text = '{"company":"Greenroom","role":"Product Manager","location":"","remote":"","comp":"","team":"","tags":[],"requirements":[]}';
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-agent-clean-eof") && counters.modelCalls === 1) {
        return new Response(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "看似完整但没有协议终止" } }] })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      if (messages.includes("operation-half-tool-args") && counters.modelCalls === 1) {
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-half", function: { name: "create_opportunity", arguments: '{"jd":"half' } }] } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("jd-pricing-extract")) {
        const text = '{"company":"Greenroom","role":"Product Manager","location":"","remote":"","comp":"","team":"","tags":[],"requirements":[]}';
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("jd-pricing-judge")) {
        const text = '{"requirements":[],"fitFactors":[],"fit":50,"risk":{"level":"medium","label":"test"},"nextAction":{"label":"test","verb":"test","agentic":false}}';
        return new Response([
          `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("operation-invalid-then-valid")) {
        const text = counters.modelCalls === 1
          ? '{"company":"被截断"'
          : '{"company":"Greenroom","role":"Product Manager","location":"","remote":"","comp":"","team":"","tags":[],"requirements":[]}';
        const frames = [
          `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
          "data: [DONE]\n\n",
        ].join("");
        return new Response(frames, { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("live-slow-prefix-reroutes")) {
        /* 实时请求必须从第一趟就按吞吐排序；第一次线路只吐一个符号后卡住，第二次必须
           带 ignore 换掉它。这个夹具同时锁住路由参数与“可读首句”健康检查。 */
        if (body.provider?.sort !== "throughput") {
          return Response.json({ error: { code: "missing-throughput-sort" } }, { status: 400 });
        }
        if (body.provider?.ignore?.includes("slow-provider")) {
          const frames = [
            `data: ${JSON.stringify({ provider: "Fast Provider", choices: [{ delta: { content: "【这么起】我先把最关键的结论讲清楚。" } }] })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
            "data: [DONE]\n\n",
          ].join("");
          return new Response(frames, { headers: { "content-type": "text/event-stream" } });
        }
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(
              `data: ${JSON.stringify({ provider: "Slow Provider", choices: [{ delta: { content: "【" } }] })}\n\n`,
            ));
          },
        }), { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("live-empty-completion")) {
        return new Response("data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
      }
      if (messages.includes("live-incomplete-after-partial")) {
        return new Response(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "【这么起】我先把最关键的结论讲清楚。" } }] })}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      /* 第一帧只有一个字符，后续帧等上游 reader 再次索取才给。用它锁定生产回归：
         Worker 返回 200 后即使浏览器暂时还没 read()，也必须继续排空上游并闭合生命周期。 */
      if (messages.includes("live-first-token-then-rest")) {
        let step = 0;
        return new Response(new ReadableStream({
          pull(controller) {
            if (step === 0) {
              step += 1;
              controller.enqueue(new TextEncoder().encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: "【" } }] })}\n\n`,
              ));
              return;
            }
            if (step === 1) {
              step += 1;
              controller.enqueue(new TextEncoder().encode([
                `data: ${JSON.stringify({ choices: [{ delta: { content: "这么起】我先用一句话概括。" } }] })}\n\n`,
                `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
                "data: [DONE]\n\n",
              ].join("")));
              controller.close();
            }
          },
        }), { headers: { "content-type": "text/event-stream" } });
      }
      /* 交付一帧后保持打开：测试会在读到首帧后主动 cancel，证明客户端不能拿到
         部分答案再通过取消逃费。 */
      if (messages.includes("stream-break-after-partial")) {
        let step = 0;
        return new Response(new ReadableStream({
          pull(controller) {
            if (step === 0) {
              step += 1;
              controller.enqueue(new TextEncoder().encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: "部分" } }] })}\n\n`,
              ));
              return;
            }
            return new Promise(() => {});
          },
        }), { headers: { "content-type": "text/event-stream" } });
      }
      const frames = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: "好" } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage })}\n\n`,
        "data: [DONE]\n\n",
      ].join("");
      return new Response(frames, { headers: { "content-type": "text/event-stream" } });
    }
    return Response.json({
      model: body.model || "test-model",
      choices: [{ message: { role: "assistant", content: "好" }, finish_reason: "stop" }],
      usage,
    });
  }

  if (kind === "providerStatusCalls") {
    if (p === "/user/balance") {
      return Response.json({
        is_available: true,
        balance_infos: [
          {
            currency: "CNY",
            total_balance: "128.50",
            granted_balance: "8.50",
            topped_up_balance: "120.00",
          },
        ],
      });
    }
    return Response.json({
      data: {
        usage: 1.25,
        usage_daily: 0.02,
        usage_weekly: 0.31,
        usage_monthly: 0.76,
        limit: 10,
        limit_remaining: 9.24,
        limit_reset: "monthly",
        expires_at: "2027-12-31T23:59:59Z",
      },
    });
  }

  if (kind === "paymentProviderCalls") {
    // 客户门户：两家的响应形状不同，各回一份能被 creemPortal / paddlePortal 认出来的。
    if (p.endsWith("/customers/billing")) {
      return new Response(JSON.stringify({ customer_portal_link: "https://creem.io/my-orders/login/test_token" }),
        { status: 200, headers: { "content-type": "application/json" } });
    }
    if (p.endsWith("/portal-sessions")) {
      return new Response(JSON.stringify({ data: { urls: { general: { overview: "https://customer-portal.paddle.com/cpl_test?action=overview&token=pga_test" } } } }),
        { status: 200, headers: { "content-type": "application/json" } });
    }
    // 其余支付接口不给默认响应：需要的测试自己按 host 断言计数。
    return new Response(`unmocked payment path: ${url.href}`, { status: 599 });
  }

  if (kind === "officialJobCalls") {
    if (url.hostname === "api.ashbyhq.com" && p === "/posting-api/job-board/openai") {
      return Response.json({
        jobs: [{
          id: "ashby-product-101", title: "Product Manager", isListed: true,
          location: "San Francisco", publishedAt: "2026-09-01",
          jobUrl: "https://jobs.ashbyhq.com/openai/ashby-product-101",
          applyUrl: "https://jobs.ashbyhq.com/openai/ashby-product-101/application",
          descriptionHtml: "<p>Lead product strategy and execution with engineering.</p><p>Requirements include five years of product management.</p>",
        }],
      });
    }
    const greenhouse = /^\/v1\/boards\/([^/]+)\/jobs(?:\/([^/]+))?$/.exec(p);
    if (url.hostname === "boards-api.greenhouse.io" && greenhouse) {
      const tenant = greenhouse[1];
      const id = greenhouse[2] || "101";
      if (!greenhouse[2]) return Response.json({ jobs: [{ id, title: "Product Manager" }] });
      return Response.json({
        id, title: "Product Manager", company_name: tenant,
        location: { name: "Remote" }, first_published: "2026-09-01",
        absolute_url: `https://job-boards.greenhouse.io/${tenant}/jobs/${id}`,
        content: "&lt;p&gt;Lead product strategy and delivery with engineering.&lt;/p&gt;&lt;p&gt;Requirements include five years of product management experience.&lt;/p&gt;",
      });
    }
    return new Response(`unmocked official job path: ${url.href}`, { status: 599 });
  }

  if (kind === "jobPageCalls") {
    if (url.hostname === "careers.tencent.com" && p === "/tencentcareer/api/post/ByPostId") {
      const postId = url.searchParams.get("postId") || "";
      return Response.json({ Code: 200, Data: {
        PostId: postId,
        RecruitPostName: "高级产品经理",
        CountryName: "中国",
        LocationName: "深圳",
        Responsibility: "负责支付产品战略规划、需求分析、跨团队交付、上线复盘与用户体验持续优化。",
        Requirement: "本科及以上学历，五年以上产品经验，熟悉支付、清结算和风险控制，具备跨团队协作与数据分析能力。",
      } });
    }
    if (url.hostname.endsWith(".myworkdayjobs.com")) {
      if (request.method !== "GET" || !p.startsWith("/wday/cxs/")) {
        return new Response(`unmocked Workday path: ${url.href}`, { status: 599 });
      }
      return Response.json({
        jobPostingInfo: {
          title: "Senior Product Manager, AI Applications",
          location: "Shanghai, China",
          jobDescription: "<p>Lead AI application product strategy and execution across the full product lifecycle.</p>",
        },
        hiringOrganization: { name: "NVIDIA" },
      });
    }
    if (request.method === "GET" && p === "/apply/moonshot/148506") {
      if (!request.headers.get("cookie")?.includes("moka-apply=test")) {
        return new Response(null, {
          status: 302,
          headers: { Location: p, "Set-Cookie": "moka-apply=test; Path=/; HttpOnly" },
        });
      }
      const init = {
        org: { id: "moonshot", name: "月之暗面" },
        siteId: "148506",
        aesIv: "1234567890abcdef",
      };
      const value = JSON.stringify(init).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      return new Response(`<!doctype html><input id="init-data" type="hidden" value="${value}">`, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (request.method === "POST" && p === "/api/outer/ats-apply/website/job") {
      const body = await request.json();
      if (body.orgId !== "moonshot" || body.siteId !== "148506" || !body.jobId) {
        return Response.json({ error: "bad fixture request" }, { status: 400 });
      }
      return Response.json({
        necromancer: "fedcba0987654321",
        data: "sYmoGo704gatRrtpB6FBSpTOdy3AVJ3GTF/d955zeWVbnwPkknnmK/ku9CuYOfCyrLG7T2xN+w0MJxnGLGvBdi1k4xVVCxBz3T4gUpWOBX3Z2WLyBJKZI027PwzUvnH0CvvYXQGO4yYA48V8a3UmH8wv6uvpwW/1GbHcRFy/vyYwi1iFMsLRuANJ5NIrKn4lZec4akTHmIS5QefA5RQEt8H6ug0br6+RRL6Cmb1HcZgI9r5EyOAdLMnCj3qaEZQcxm2QWIukF24mgiD7Xqz/7zGmvsgbjKu+86gl1OrSab4M/n4df8kQEEKcPIqzrW+O6YH+PqMD0ySF8y+tInizs6SEok0uU9rF1pBqVs2BvztqrrZbFOwAWOqlRSUnWAG3dKt2cU7pB2AilNwYGoj/59Y4r4OAHRa5oUo6t1ppTawwEghJfs/6Zq8QVZX2/o/IS/0lbv3LTueF6q+mh+zVegUXo9woh42UuJn8JpMGmPPKJJZchvwT6fjoRTPlqMFlr5aQU3VZ/lZtaO+IA8WEyw==",
      });
    }
    return new Response(`unmocked Moka path: ${url.href}`, { status: 599 });
  }

  // ASR 没有默认响应。拿到 599 就说明这条路走到了不该走的地方。
  return new Response(`unmocked outbound: ${url.href}`, { status: 599 });
}

/** 计数与调用日志的读写口，挂成 TEST_UPSTREAM 服务绑定。 */
export async function countersService(request) {
  const url = new URL(request.url);
  if (url.pathname === "/reset") {
    counters = ZERO();
    log.length = 0;
    modelRequests.length = 0;
    modelCredentialKinds.length = 0;
    return Response.json({ ok: true });
  }
  return Response.json({ ...counters, log: [...log], modelRequests: [...modelRequests], modelCredentialKinds: [...modelCredentialKinds] });
}
