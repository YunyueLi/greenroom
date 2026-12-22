import { useMemo, useSyncExternalStore } from "react";
import type { Lang } from "../i18n";
import { useLang } from "../i18n";
import * as demo from "./demo";
import { getWorkspace, getVersion, subscribe, statsFor, yieldToReal, type Workspace } from "./store";
import type { NextAction } from "./types";

/* 用户填过的名字与头衔覆盖示例人物；没填的字段保持示例值，免得界面出现空白姓名。
   首字母跟着名字重算，否则改成中文名后头像上还挂着「AR」。 */
function pickProfile(w: Workspace): { name?: string; title?: string; initials?: string } {
  const p = w.profile;
  if (!p?.name?.trim() && !p?.title?.trim()) return {};
  const out: { name?: string; title?: string; initials?: string } = {};
  if (p.name?.trim()) {
    const n = p.name.trim();
    out.name = n;
    const latin = n.split(/\s+/).filter((x) => /^[A-Za-z]/.test(x));
    out.initials = latin.length >= 2 ? (latin[0][0] + latin[1][0]).toUpperCase() : n.slice(0, 2).toUpperCase();
  }
  if (p.title?.trim()) out.title = p.title.trim();
  return out;
}

/* 示例内容的中文版本。键是 demo.ts 里那条一模一样的英文串，查不到就原样透出——
   所以覆盖可以是局部的，不会渲染出半截。

   这张表不只是翻译，它同时是**中文那一套示例的公司阵容**。示例机会在英文界面里是
   Databricks、Cloudflare、Canva 这些海外公司，在中文界面里换成腾讯、阿里巴巴、
   小红书。两套各自成立：中文用户看到的地点是深圳杭州上海，薪资是人民币档位，
   岗位描述讲的是那家中国公司真在做的事。名字两边都取自 lib/company-logo.ts 的
   BY_NAME 表，所以两种语言下图标都取得到。

   **这张表只用在示例内容上**（见下面的 build）。用户自己录的机会不走它——否则一个
   真在投 Databricks 的人，把界面切成中文会看到「腾讯」，那是灾难性的。 */
const ZH: Record<string, string> = {
  // candidate（人名不翻译，原样透出）
  "AI Product Manager": "AI 产品经理",
  "Agent products, growth, applied ML": "Agent 产品、增长与应用 ML",
  "Agent products · growth · applied ML": "Agent 产品、增长与应用 ML",
  "Remote (GMT+8)": "远程（GMT+8）",
  "Remote · GMT+8": "远程（GMT+8）",

  /* 公司。左边是英文界面的那家，右边是中文界面的那家——两边是各自成立的一套示例，
     不是译名。挑的时候只从 BY_NAME 表里选，选表外的公司图标取不到，白挑。 */
  Databricks: "腾讯",
  Cloudflare: "阿里巴巴",
  Canva: "小红书",
  OpenAI: "月之暗面",
  Twilio: "小米",
  "Goldman Sachs": "中金公司",
  Airbnb: "美团",
  Shopify: "京东",
  GitHub: "百度",
  Salesforce: "蚂蚁集团",
  Coinbase: "招商银行",
  /* 候选人自己的东家。人是虚构的，履历也是虚构的；这里只是把「他在哪家公司做的」
     写成一个真实存在的名字——真简历本来就是这么写的。 */
  Notion: "字节跳动",
  /* 图标取不到时才露出来的短标 */
  DB: "腾讯",
  CF: "阿里",
  CV: "小红",
  OA: "Kimi",
  TW: "小米",
  GS: "中金",
  AB: "美团",
  SH: "京东",
  GH: "百度",
  SF: "蚂蚁",
  CB: "招行",

  // 岗位名。中文那套按中国公司的招聘惯例写，不照英文直译
  "Staff Product Manager, Mosaic AI": "大模型平台产品专家",
  "Senior Product Manager, Workers": "云平台高级产品经理",
  "Group Product Manager, AI": "AI 产品负责人",
  "Platform Product Manager": "模型平台产品经理",
  "Voice AI Product Manager": "语音助手产品经理",
  "Vice President, Growth Equity": "成长期股权投资 VP",
  "Growth Product Manager": "增长产品经理",
  "Commerce AI Product Manager": "电商 AI 产品经理",
  "Developer Tools Product Manager": "开发者工具产品经理",
  "Agentforce Product Manager": "企业 AI 产品经理",
  "Institutional Product Manager": "机构业务产品经理",

  // 岗位族名（经历库的「适合投」标签，不是机会上的岗位名）
  "Agent Platform PM": "Agent 平台 PM",
  "Senior Platform PM": "资深平台 PM",
  "AI Product Lead": "AI 产品负责人",
  "Model Strategy PM": "模型策略 PM",
  "Realtime AI PM": "实时 AI PM",
  "AI Investor (VP)": "AI 投资人（VP）",
  "Growth PM": "增长 PM",
  "Applied AI PM": "应用 AI PM",
  "Developer Tools PM": "开发者工具 PM",
  "B2B AI PM": "B2B AI PM",
  "AI PM (Bio)": "AI PM（生物）",

  // 地点。中文那套落在这些公司真有办公室的城市
  "Singapore, Hybrid": "深圳，混合办公",
  "Singapore · Hybrid": "深圳，混合办公",
  "Remote (APAC)": "杭州，现场办公",
  "Sydney, On-site": "上海，现场办公",
  "Sydney · On-site": "上海，现场办公",
  "San Francisco, On-site": "北京，现场办公",
  "San Francisco · On-site": "北京，现场办公",
  "Remote (Global)": "北京，现场办公",
  "Remote · Global": "北京，现场办公",
  "Remote (US)": "北京，混合办公",
  "Remote · US": "北京，混合办公",
  "Remote (Americas)": "北京，混合办公",
  "Remote · Americas": "北京，混合办公",
  "Remote (US/EU)": "北京，现场办公",
  "Remote · US/EU": "北京，现场办公",
  "Remote (North America)": "深圳，现场办公",
  "Remote · North America": "深圳，现场办公",
  "Singapore, On-site": "杭州，现场办公",
  "Singapore · On-site": "杭州，现场办公",
  "Hong Kong": "香港",
  /* 下面三条保留以兼容旧本地示例数据 */
  "Shanghai, On-site": "上海，现场办公",
  "Shanghai · On-site": "上海，现场办公",
  Remote: "远程",
  "Beijing, Hybrid": "北京，混合办公",
  "Beijing · Hybrid": "北京，混合办公",
  Hangzhou: "杭州",

  // sources
  "Recruiter (in-house sourcer)": "内部招聘（主动接洽）",
  "Recruiter · in-house sourcer": "内部招聘（主动接洽）",
  "Referral (former colleague)": "内推（前同事）",
  "Referral · former colleague": "内推（前同事）",
  "Applied (careers page)": "主动投递（官网）",
  "Applied · careers page": "主动投递（官网）",
  "Recruiter (inbound)": "猎头（主动联系）",
  "Recruiter · inbound": "猎头（主动联系）",
  Inbound: "对方主动联系",
  "Network (warm intro)": "人脉（熟人引荐）",
  "Network · warm intro": "人脉（熟人引荐）",
  Applied: "主动投递",
  "Job alert": "岗位订阅",

  // 薪资。中文那套换成这些公司的人民币档位
  "S$180–220k + equity": "¥90万–120万 + 股票",
  "US$210k + RSUs": "¥100万 + 股票",
  "A$260–300k": "¥90万–110万",
  "US$230k+": "¥80万–100万",
  "US$195k": "¥70万–90万",
  "Base + carry": "底薪 + 业绩分成",
  "US$170–200k": "¥70万–85万",
  Undisclosed: "未披露",
  "US$180k": "¥65万–80万",
  "S$150–180k": "¥65万",

  // relative time
  "18 min ago": "18 分钟前",
  "1 hour ago": "1 小时前",
  "2 hours ago": "2 小时前",
  Yesterday: "昨天",
  "1 day ago": "1 天前",
  "2 days ago": "2 天前",
  "3 days ago": "3 天前",
  "4 days ago": "4 天前",
  "5 days ago": "5 天前",
  Today: "今天",
  "6 days ago": "6 天前",
  "1 week ago": "1 周前",
  "2 weeks ago": "2 周前",
  "3 weeks ago": "3 周前",
  New: "新",
  /* Absolute dates were leaking English into the Chinese UI: a timeline read
     "Jun 24 / Jun 27 / Jul 01", and a deadline read「截止 Today 18:00」. Chinese
     wants 月/日, so every date the demo can render gets a mapping. */
  "Today 18:00": "今天 18:00",
  "due today": "今天到期",
  "Jun 10": "6月10日",
  "Jun 20": "6月20日",
  "Jun 24": "6月24日",
  "Jun 27": "6月27日",
  "Jun 28": "6月28日",
  "Jul 01": "7月1日",
  "Jul 03": "7月3日",
  "Jul 04": "7月4日",
  "Jul 05": "7月5日",
  "Jul 06": "7月6日",
  "Jul 08": "7月8日",
  "Jul 12": "7月12日",

  /* ══ 中文那一套示例的正文 ═══════════════════════════════════════════════════
     公司换了，跟着公司走的东西也得换：岗位描述、要求清单、调研结论、预测题、
     面试轮次、产物名、时间线。留着上一家的业务细节就露馅了。 */

  // 岗位描述
  "Own the agent surface of Mosaic AI: the framework teams build agents with, and the evaluation that tells them whether an agent is good enough to ship. You'll define the eval story end-to-end, drive tool-use reliability, and partner with research on the harness. Staff-level ownership expected.":
    "负责大模型平台的智能体这一块：团队用来搭智能体的框架，以及告诉他们「这个智能体能不能上线」的那套评测。你要端到端把评测这条线定下来、推动工具调用的可靠性，并和研究团队一起做 harness。期望 staff 级的 ownership。",
  "Own the developer surface of the Workers platform: SDKs, the API, the docs, and the self-serve funnel that turns a first deploy into a team. Senior IC role, high autonomy.":
    "负责云平台面向开发者的那一层：SDK、开放接口、文档，以及把「第一次调通」变成「一个团队在用」的自助漏斗。资深 IC 岗，自主度高。",
  "Lead the AI product group for the consumer editor. Own the roadmap, manage a squad of 4 PMs, partner with the ML team.":
    "带社区侧的 AI 产品组。负责路线图，管 4 个产品经理，和算法团队一起做。",
  "Shape what the API platform exposes: capability, cost and safety trade-offs, and how research work reaches developers.":
    "决定模型平台对外开放什么：能力、成本、安全之间怎么取舍，以及研究成果怎么送到开发者手里。",
  "Own the realtime voice surface: sub-second turn-taking, streaming responses, and what the caller hears while the model is still thinking.":
    "负责实时语音这一块：亚秒级的轮次切换、流式回复，以及模型还在想的时候用户听到什么。",
  "Source and diligence AI companies for the growth fund. Build a thesis, run diligence, support portfolio companies.":
    "为成长期基金找项目、做尽调。搭投资逻辑、推尽调、支持已投企业。",
  "Own activation and retention for the guest app. Design experiments, own the funnel.":
    "负责用户端的激活与留存。设计实验，守住漏斗。",
  "Embed AI into the merchant workflow. Ship features that stick.":
    "把 AI 嵌进商家的日常流程里。做出商家会持续使用的功能。",
  "Own the command line and local development experience for the AI coding assistant.":
    "负责 AI 编程助手的命令行和本地开发体验。",
  "Own an enterprise agent workflow product. Deep customer discovery, long sales cycles.":
    "负责一条面向企业的智能体工作流产品。要深入做客户调研，销售周期长。",
  "Product manager for the institutional trading platform.":
    "负责机构业务的交易平台产品：机构客户的下单、清算与风控界面。",

  // 契合度分项（示例机会那几条）
  "Led a 6-person pod; the role is scoped at staff level": "带过 6 人小组；这个岗位是按 staff 级设的",
  "GMT+8, hybrid out of the Singapore office works": "同在国内时区，深圳混合办公可行",
  "Strong on platform + developer tooling": "平台和开发者工具都扎实",
  "Dev-tools adjacent, some ramp": "开发者工具是相邻领域，要花点时间上手",
  "Senior scope matches": "资深岗位，职责范围对得上",
  "Above band, meaningful stock": "高于档位，股票也给得实在",
  "Fully remote, US-hours overlap needed": "杭州现场办公，和海外团队有时差",
  "Strong on applied ML product": "应用型 ML 产品做得扎实",
  "Consumer AI, your home turf": "消费级 AI，你的主场",
  "Group role, people management": "组级岗位，要带产品经理",
  "Band unclear, likely below the Cloudflare offer": "薪资档位不明，多半低于阿里那份 offer",
  "On-site Sydney": "上海现场办公",
  "Model-layer roadmap is adjacent, not core": "模型层路线图是相邻领域，不是主场",
  "Frontier lab, strong interest": "前沿实验室，很想去",
  "Top-of-market": "市场最高档",
  "On-site San Francisco; I'm GMT+8": "北京现场办公，要搬过去",
  "Realtime + latency product sense": "实时和延迟的产品判断",
  "Live voice assist, adjacent to your own live work": "实时语音辅助，和你那个实时项目相邻",
  Competitive: "有竞争力",
  "Remote-friendly": "北京混合办公",
  "Operator → investor transition": "从操盘手转投资人",
  "Deep AI product judgement": "对 AI 产品判断力深",
  "VP level": "VP 级",
  "Base lower, carry upside": "底薪偏低，业绩分成有上行",
  "Hong Kong, some travel": "香港，需要出差",
  "Growth loops, activation": "增长循环、激活",
  "Consumer marketplace": "消费级交易平台",
  "Mid-senior": "中高级",
  Market: "市场水平",
  "Remote, US-anchored": "北京混合办公",
  "Applied AI, general": "应用 AI，比较通用",
  "Commerce workflows are new to me": "电商工作流对我是新的",
  Unknown: "未知",
  "Fully remote role": "北京混合办公",
  "Dev tools, CLI, SDK": "开发者工具、命令行、SDK",
  "Developer productivity": "研发效率",
  "Remote, US/EU hours": "北京现场办公",
  "Enterprise motion is a stretch": "企业侧的打法是个跨度",
  "Enterprise AI": "企业 AI",
  Senior: "资深",
  "On-site Singapore": "杭州现场办公",
  "Trading domain gap": "缺交易业务背景",
  "No markets background": "没有金融市场背景",
  "Remote role": "深圳现场办公",

  // 要求清单（示例机会那几条）
  "Built the pass^k eval harness at Notion; cut silent failures 63%": "在字节跳动搭了 pass^k 评测 harness；静默失败降 63%",
  "Worked with applied research, not a core model team": "和应用研究团队合作过，不是核心模型团队",
  "Developer platform PM": "开发者平台 PM",
  "Owned SDK + API surface at Notion": "在字节跳动负责 SDK 与开放接口",
  "Self-serve growth": "自助增长",
  "Built the activation loop, +38% D7": "搭了激活循环，D7 +38%",
  "US-hours collaboration": "跨时区协作",
  "GMT+8; overlap possible but partial": "常驻国内，和海外团队只能部分重叠",
  "Consumer AI product": "消费级 AI 产品",
  "Growth loop for a 2M MAU consumer surface": "为一块 200 万 MAU 的消费级界面做过增长循环",
  "People management": "带人",
  "Led 6 ICs; no PM-of-PMs yet": "带过 6 个 IC；还没带过产品经理",
  "Roadmap ownership": "路线图 ownership",
  "Owned the annual roadmap at Notion": "在字节跳动负责年度路线图",
  "Model roadmap judgement": "模型路线图的判断力",
  "Strong on harness/eval, lighter on base-model strategy": "harness 与评测很强，基模策略偏弱",
  "Research → product translation": "研究到产品的转化",
  "Turned eval research into a shipped harness": "把评测研究做成了上线的 harness",
  "Realtime / streaming product": "实时 / 流式产品",
  "Built a streaming teleprompter at 900ms p95": "做过一个流式提词器，p95 900 毫秒",
  "Latency trade-offs": "延迟取舍",
  "Owned the latency budget end-to-end": "端到端负责延迟预算",
  "AI product judgement": "AI 产品判断力",
  "Shipped and scaled agent products": "做过并扩大过 agent 产品",
  "Thesis / market sizing": "投资逻辑 / 市场估算",
  "Informal; no published thesis": "只有零散想法，没有成文的投资逻辑",
  "Activation / retention": "激活 / 留存",
  "+38% D7 via onboarding redesign": "重做新手引导，D7 +38%",

  // 调研结论
  "Agent framework and eval ship together": "智能体框架和评测是同一条产品线",
  "Their published agent story is eval-first: the framework, the traces and the evaluation live in one product surface, governed through the catalog. Lead with how you design an eval, not with model choice.":
    "他们公开的做法是评测优先：框架、调用链路、评测放在同一个产品界面里，统一做治理。开场要讲怎么设计评测，不要先讲模型选型。",
  "The pitch is the data layer, not a base model": "对外讲的是云和数据这一层，不是自研基模",
  "Public positioning keeps the moat at data governance plus evaluation rather than owning a frontier model. My harness story sits on that thesis instead of arguing with it.":
    "公开表述一直把优势放在数据治理与评测上，而不是自研前沿基模。我的 harness 故事正好落在这套说法里，不用跟他们争。",
  "Interviewer: head of the platform group": "面试官：平台组负责人",
  "Infrastructure background. Pushes on failure modes and 'what breaks at 10x'. Prefers candidates who open with the eval rather than the model.":
    "基础设施出身。爱追问失败模式和「放大 10 倍先崩在哪」。偏爱先讲评测、而不是先讲模型的候选人。",
  "Offer on the table": "offer 已经拿到",
  "US$210k base plus RSUs. Strong for the level.":
    "¥100 万加股票，在这个职级里算强。这份是目前手里最实的一张牌，要拿它去和腾讯那条线比。",
  "Growth runs on templates, not ad spend": "增长靠内容供给，不靠投放",
  "Their consumer growth has always leaned on creator-supplied templates and community distribution rather than paid acquisition. Frame my growth work around creative supply, not ROAS.":
    "他们的消费级增长一直靠创作者供给的内容和社区分发，不是买量。我要把增长经历讲成创意供给，别讲 ROAS。",
  "Confirm the scope first": "先把职责范围问清楚",
  "The posting reads model-layer; the recruiter call sounded closer to the application layer. Worth confirming before I spend a week prepping — this is the foot-in-the-door risk.":
    "招聘信息读着在模型层，猎头电话里听着更像应用层。花一周备战之前先确认——这是那种「先进去再说」的风险。",
  "Product docs": "产品文档",
  "Company blog": "公司博客",
  "Recruiter brief": "猎头简报",
  Referral: "内推",
  "My own read": "我自己的判断",

  // 预测面试题
  "Head of platform (core screen)": "平台组负责人的核心考察",
  "Head of platform · core screen": "平台组负责人的核心考察",
  "Head of platform (depth probe)": "平台组负责人的深度追问",
  "Head of platform · depth probe": "平台组负责人的深度追问",
  "How do you grow without a paid budget?": "不投钱怎么做增长？",
  "Growth philosophy": "增长理念",
  "How do you manage PMs vs ICs?": "带产品经理和带 IC 有什么不同？",
  "Management screen": "管理能力考察",
  "Where do you draw the line between model and harness?": "模型和 harness 的边界你划在哪？",
  "Scope fit": "职责匹配",
  "What's your AI thesis for the next 18 months?": "你未来 18 个月的 AI 投资逻辑是什么？",
  "Core screen": "核心考察",

  // 面试轮次
  "Strong signal. The hiring manager flagged R2 as a live eval-design case. Liked the harness framing; wants less model talk.":
    "信号很好。用人经理提前说了 R2 是现场的评测设计 case；认可 harness 的讲法，希望少讲模型。",
  "Got pushed on 'what breaks at 10x' — I was thin. Prep this.": "被追问「放大 10 倍先崩在哪」——这一问我答得不够扎实，要专门准备。",
  "Offer received": "收到 offer",
  "US$210k + RSUs. Expires Jul 12. Weigh it against the Databricks pipeline.":
    "¥100 万加股票，7 月 12 日到期。要和腾讯那条线一起权衡。",
  "Hiring manager screen": "用人经理初筛",
  "Good rapport. Wants to see people-management depth in the panel. Growth-without-paid resonated.":
    "聊得投缘。希望在多对一环节看到带人的深度。不靠投放做增长这一段对上了。",
  "Rejected at screen": "初筛被拒",
  "Domain mismatch — they wanted a markets background. Lesson: filter for domain-critical roles earlier.":
    "领域不匹配——他们要的是有金融市场背景的人。教训：这类硬卡领域的岗位，要更早筛掉。",

  // 产物
  "Databricks resume variant": "腾讯版简历",
  "Canva resume variant": "小红书版简历",
  "OpenAI resume variant": "月之暗面版简历",
  "Offer letter": "录用通知",
  "Comp comparison": "薪资对比",
  "Base resume": "基础简历",

  // 时间线
  "Sourced by an in-house recruiter": "公司内部招聘专员接洽",
  "Referred by a former colleague": "前同事内推",
  "Final panel": "终面多对一",
  "R1 passed": "过了一面",
  Sourced: "被接洽",
  "Inbound match": "对方主动匹配",
  "Warm intro": "熟人引荐",
  Matched: "匹配到",
  "From job alert": "来自岗位订阅",
  "No reply for 9 days": "9 天没有回音",
  Rejected: "被拒",

  // 风险
  "US-hours overlap; short decision window": "跨时区协作多；决策窗口很短",
  "Scope may sit at the model layer, not where my proof is": "职责可能落在模型层，而我的证据不在那一层",
  "Thin proof for commerce workflows": "电商工作流方向的证据偏薄",
  "Rejected at screen, trading domain gap": "初筛被拒，缺金融业务背景",

  // atlas — function / industry axes & roles not covered above
  Product: "产品",
  Investing: "投资",
  Engineering: "技术",
  Research: "研究",
  Design: "设计",
  Data: "数据",
  Marketing: "市场",
  Policy: "政策",
  "AI infra": "AI 基础设施",
  "AI infrastructure": "AI 基础设施",
  "Frontier AI": "前沿 AI",
  "AI apps": "AI 应用",
  "Platform / Dev-tools PM": "平台 / 开发者工具 PM",
  "AI Investor": "AI 投资人",
  "Data Product PM": "数据产品 PM",
  "AI Safety PM": "AI 安全 PM",
  "When is multi-agent wrong?": "什么时候不该用 multi-agent？",

  // atlas — map roles (fictional cast)
  "Eval Researcher": "评测研究员",
  "ML Engineering Lead": "ML 工程负责人",
  "Solutions Architect": "解决方案架构师",
  "Research Scientist": "研究科学家",
  "AI Policy Lead": "AI 政策负责人",
  "AI Product Designer": "AI 产品设计师",
  "Product Data Analyst": "产品数据分析师",
  "Community Lead": "社区负责人",
  "Sector Analyst": "行业分析师",
  "benchmarks, task design, pass^k": "基准、任务设计、pass^k",
  "serving, latency, training pipelines": "推理服务、延迟、训练管线",
  "enterprise integration, POCs": "企业集成、POC",
  "post-training, reasoning, agents": "后训练、推理、agent",
  "regulation, standards, gov relations": "监管、标准、政府关系",
  "streaming states, trust, disclosure": "流式状态、信任、披露",
  "metrics trees, experiment reads": "指标树、实验解读",
  "creators, feedback loops, events": "创作者、反馈循环、活动",
  "coverage, memos, expert calls": "行业覆盖、备忘录、专家访谈",
  "Benchmark design": "基准设计",
  "Statistical rigor": "统计严谨性",
  "Systems trade-offs": "系统取舍",
  "Incident scars": "事故经验",
  "Customer-language translation": "会讲客户的语言",
  "Demo craft": "demo 功力",
  "Taste in problems": "选问题的品味",
  "Honesty about negative results": "对负面结果诚实",
  "Regulatory fluency": "熟悉监管",
  "Coalition building": "结盟能力",
  "Craft eye": "工艺眼光",
  "Designing for uncertainty": "为不确定性设计",
  "Metric skepticism": "对指标的怀疑心",
  "Story from noise": "从噪音里讲出故事",
  "Taste in people": "识人品味",
  "Signal from noise": "噪音中取信号",
  "Synthesis speed": "归纳速度",
  "Contrarian evidence": "反共识证据",
  "Not leaderboard chasing — designing tasks that predict real use.": "刷榜没意义——要设计能预测真实使用的任务。",
  "It's a reliability job wearing an ML costume.": "这是份穿着 ML 外衣的可靠性工作。",
  "Selling is teaching; the demo is the product.": "销售即教学；demo 就是产品。",
  "Output is judgement under compute constraints, not papers.": "产出是算力约束下的判断，论文只是副产品。",
  "The job is translation, not lobbying.": "这份工作是翻译，做说客没用。",
  "AI design is choreographing states you don't control.": "AI 设计是在编排你控制不了的状态。",
  "The deliverable is a decision, not a dashboard.": "交付物是一个决策，看板只是载体。",
  "Community is a product surface, not a support channel.": "社区是产品界面，不该当客服渠道用。",
  "The memo is a decision instrument, not a report.": "备忘录是决策工具，写成报告就废了。",
  "Design an eval that resists gaming": "设计一个抗刷分的评测",
  "When does a benchmark die?": "一个基准什么时候会死掉？",
  "Walk through a serving outage": "复盘一次推理服务事故",
  "Cut inference cost 10x": "把推理成本砍到十分之一",
  "Rescue a failing POC": "救活一个快挂的 POC",
  "A result you failed to reproduce": "讲一个你没能复现的结果",
  "Brief a regulator in 10 minutes": "用 10 分钟给监管者讲明白",
  "Design the loading state for a 20s answer": "给一个 20 秒的回答设计加载态",
  "A metric that lied to you": "讲一个骗过你的指标",
  "Cold-start a creator community": "冷启动一个创作者社区",
  "Kill a hyped deal in one page": "用一页纸毙掉一个被吹爆的案子",

  // atlas — per-role level ladder notes (per function family)
  "Ship well-scoped features end to end": "把界定清楚的功能端到端做上线",
  "Own a lane and its roadmap": "守一条线，定它的路线图",
  "Set direction, grow PMs, own outcomes": "定方向、带 PM、对结果负责",
  "Deliver tasks with guidance": "在指导下交付任务",
  "Own systems and unblock others": "守系统，替别人拆障碍",
  "Set technical direction, own reliability": "定技术方向，对可靠性负责",
  "Run studies designed with a mentor": "跑和导师一起设计的研究",
  "Own a research question": "守住一个研究问题",
  "Set the research agenda": "定研究议程",
  "Execute flows within a system": "在设计系统内做好流程",
  "Own a surface's design quality": "对一个界面的设计质量负责",
  "Set the craft bar and direction": "定工艺标准和设计方向",
  "Answer well-posed questions": "答好已界定的问题",
  "Own metrics for a product area": "守一块业务的指标",
  "Shape decisions with data strategy": "用数据策略影响决策",
  "Execute campaigns and content": "执行活动与内容",
  "Own a channel and its numbers": "守一个渠道和它的数字",
  "Set positioning and budget bets": "定市场定位，决定预算押注",
  "Run the playbook reliably": "照着手册把事跑稳",
  "Own a program end to end": "端到端守一个项目",
  "Design how the team operates": "设计团队的运转方式",
  "Qualify and support deals": "筛线索、辅助成单",
  "Own a quota and a patch": "背指标、守片区",
  "Own key accounts and the team number": "守大客户和团队数字",
  "Track and summarize the landscape": "跟踪并综述政策图景",
  "Own a policy area and its relationships": "守一个政策领域和它的关系网",
  "Set regulatory strategy": "定监管策略",
  "Source and screen within a thesis": "在既定投资逻辑下找项目、筛项目",
  "Own coverage and drive diligence": "守覆盖领域、推动尽调",
  "Own the thesis and the check": "对投资逻辑和那张支票负责",

  // atlas — collaboration edge relations
  Evals: "评测",
  Shipping: "交付",
  Roadmap: "路线图",
  Metrics: "指标",
  "Deal flow": "案源",
  Revenue: "营收",
  Feedback: "反馈",
  "Live ops": "长线运营",

  // atlas — expanded industries & functions
  Operations: "运营",
  Sales: "销售",
  Gaming: "游戏",
  Fintech: "金融科技",
  "Enterprise SaaS": "企业 SaaS",
  "Healthcare AI": "医疗 AI",
  "E-commerce": "电商",
  "Media & Creators": "媒体与创作者",
  Robotics: "机器人",

  "AI Content Marketer": "AI 内容营销",
  "narrative, launches, distribution": "叙事、发布、分发",
  "Writing that ships": "能上线的文字",
  "Channel instincts": "渠道直觉",
  "Distribution is designed, not sprayed.": "分发是设计出来的，不是撒出来的。",
  "Launch with zero budget": "零预算做一次发布",

  // atlas — expanded cast: venture + gaming
  "Portfolio Operations": "投后运营",
  "talent, GTM support, metrics": "人才、GTM 支持、指标",
  "Operator empathy": "操盘手同理心",
  "Leverage instincts": "杠杆直觉",
  "Value-add is a product with its own roadmap.": "投后赋能是一个有自己路线图的产品。",
  "Help 30 companies with one team": "用一个团队服务 30 家公司",
  "Game Producer": "游戏制作人",
  "milestones, scope, cross-craft": "里程碑、范围、跨工种",
  "Scope judgement": "砍范围的判断力",
  "Cross-discipline fluency": "跨工种沟通力",
  "Producing is removing blockers; budgets are the design tool.": "制作人的工作是拆障碍，预算就是设计工具。",
  "Ship a slipping milestone": "把一个要延期的里程碑救上线",
  "Cut scope without killing the vision": "砍范围但不砍愿景",
  "Systems Designer": "系统策划",
  "economies, progression, balance": "经济、成长线、平衡",
  "Systems intuition": "系统直觉",
  "Player empathy": "玩家同理心",
  "Balance is a feel decision expressed in spreadsheets.": "平衡是用表格表达的手感决策。",
  "Design a progression curve": "设计一条成长曲线",
  "Fix a broken economy": "修一个崩了的游戏经济",
  "UA / Growth Lead": "UA / 增长负责人",
  "creatives, LTV/CAC, channel mix": "素材、LTV/CAC、渠道组合",
  "Creative volume thinking": "素材量产思维",
  "Unit economics": "单位经济学",
  "UA is a creative production problem wearing a media hat.": "UA 是戴着投放帽子的素材生产问题。",
  "Scale UA when CPI doubles": "CPI 翻倍时怎么继续放量",
  "Build a creative testing pipeline": "搭一条素材测试管线",
  "Live Ops Manager": "长线运营经理",
  "events, retention, community pulse": "活动、留存、社区脉搏",
  "Cadence discipline": "节奏纪律",
  "Data-to-event loop": "数据到活动的闭环",
  "Live ops is a promise cadence; events are just the surface.": "长线运营是一种承诺节奏，活动只是表层。",
  "Design a 90-day event calendar": "设计一份 90 天活动日历",
  "Technical Artist": "技术美术",
  "pipelines, shaders, performance": "管线、着色器、性能",
  "Bridge instincts": "桥梁直觉",
  "Perf budgets": "性能预算",
  "TA is a translation role between beauty and frame rate.": "TA 是美术与帧率之间的翻译。",
  "Cut the frame cost of a hero effect": "把一个主视觉特效的帧耗砍下来",
  "Monetization PM": "商业化 PM",
  "pricing, battle pass, offers": "定价、通行证、礼包",
  "Price-psychology fluency": "价格心理学",
  "Ethical lines": "分寸感",
  "Monetization design is retention design read backwards.": "商业化设计是倒着读的留存设计。",
  "Design a battle pass for retention": "为留存设计一个通行证",
  "Fix pay-to-win complaints": "化解 pay-to-win 的口碑危机",

  // atlas — expanded cast: fintech + enterprise saas
  "Risk PM": "风控 PM",
  "fraud models, thresholds, losses": "反欺诈模型、阈值、损失",
  "Loss-curve literacy": "损失曲线素养",
  "Adversarial thinking": "对抗性思维",
  "Risk is a product with a P&L; thresholds are its UX.": "风控是一个有损益表的产品，阈值就是它的 UX。",
  "Set a fraud threshold with a 2% loss budget": "在 2% 损失预算下定欺诈阈值",
  "Quant Researcher": "量化研究员",
  "signals, backtests, execution": "信号、回测、执行",
  "Backtest skepticism": "对回测的怀疑心",
  "Regime awareness": "市场状态意识",
  "A backtest is a hypothesis; live PnL is the experiment.": "回测是假设，实盘 PnL 才是实验。",
  "A signal that died in production": "讲一个上线就失效的信号",
  "Payments PM": "支付 PM",
  "rails, auth rates, reconciliation": "通道、成功率、对账",
  "Failure-path obsession": "对失败路径的执念",
  "Regulatory map": "监管地图",
  "Payments is 99 edge cases and one happy path.": "支付是 99 个边缘情况加一条 happy path。",
  "Raise auth rate by 2 points": "把支付成功率提 2 个点",
  "Compliance Lead": "合规负责人",
  "KYC/AML, audits, controls": "KYC/AML、审计、控制",
  "Control design": "内控设计",
  "Regulator empathy": "监管者同理心",
  "Compliance done well is a product feature; done late, a fine.": "合规做得早是产品能力，做得晚是罚单。",
  "Automate a manual KYC review": "把一段人工 KYC 审核自动化",
  "workflows, admin, security reviews": "工作流、管理端、安全审查",
  "Buyer vs user separation": "买家与用户的区分",
  "Security-review fluency": "熟悉安全审查",
  "The buyer, the admin and the user are three products in one.": "买家、管理员、用户是揉在一起的三个产品。",
  "Survive a security questionnaire": "扛过一份安全问卷",
  "Design seat-based pricing": "设计按席位的定价",
  "Customer Success Manager": "客户成功经理",
  "onboarding, renewals, champions": "上手、续约、内部拥护者",
  "Churn-signal reading": "流失信号解读",
  "Champion building": "培养内部拥护者",
  "CS is revenue work in a service costume.": "客户成功是穿着服务外衣的营收工作。",
  "Save an at-risk renewal": "救回一单快黄的续约",
  "Enterprise AE": "企业客户经理",
  "pipeline, POCs, procurement": "管线、POC、采购流程",
  "Discovery quality": "需求挖掘质量",
  "Multi-threading": "多头对接",
  "Enterprise selling is project-managing other people's decisions.": "企业销售是把别人的决策当项目来管。",
  "Unstick a stalled procurement": "解开一单卡死的采购",
  "Implementation Consultant": "交付实施顾问",
  "integrations, data migration, go-live": "集成、数据迁移、上线",
  "Scope control": "范围控制",
  "Migration scars": "有迁移实战经验",
  "Go-live dates slip on data quality, never on code.": "上线延期都栽在数据质量上，很少栽在代码上。",
  "Rescue a red implementation": "救一个红灯交付项目",

  // atlas — expanded cast: healthcare + media + ecommerce + robotics
  "Clinical AI PM": "临床 AI PM",
  "evidence, workflow fit, safety": "循证、工作流契合、安全",
  "Clinical-workflow empathy": "临床工作流同理心",
  "Evidence literacy": "循证素养",
  "Clinician adoption beats model accuracy every time.": "医生肯用，永远比模型准更重要。",
  "Get an AI tool into rounds": "把一个 AI 工具带进查房",
  "Design a clinical validation": "设计一次临床验证",
  "Regulatory Affairs Lead": "注册事务负责人",
  "FDA/CE pathways, submissions": "FDA/CE 路径、申报",
  "Pathway strategy": "路径策略",
  "Documentation rigor": "文档严谨性",
  "Regulatory is a design constraint; bolted on late, it kills timelines.": "监管是设计约束，后补的话时间线必炸。",
  "Pick 510(k) vs De Novo": "选 510(k) 还是 De Novo",
  "Medical Data Scientist": "医学数据科学家",
  "EHR data, cohorts, bias": "EHR 数据、队列、偏差",
  "Label skepticism": "对标签的怀疑心",
  "Bias detection": "偏差检测",
  "EHR data records billing; treating it as truth breaks models.": "EHR 记的是收费行为，拿它当事实建模必翻车。",
  "Build a clean cohort from messy EHR": "从脏 EHR 里建一个干净队列",
  "Digital Health Ops": "数字医疗运营",
  "care programs, adherence, staffing": "照护项目、依从性、排班",
  "Program metrics": "项目指标",
  "Care-team empathy": "照护团队同理心",
  "In care delivery, ops is the product.": "在医疗服务里，运营本身就是产品。",
  "Lift program adherence 20%": "把项目依从性提 20%",
  "AI Video PM": "AI 视频 PM",
  "gen pipelines, editing UX, rights": "生成管线、剪辑体验、版权",
  "Latency-quality taste": "延迟与质量的取舍感",
  "Rights literacy": "版权素养",
  "Gen video ships on cost curves; product timing is a bet on them.": "生成视频跟着成本曲线走，产品时机就是对曲线下注。",
  "Design an AI editing flow": "设计一条 AI 剪辑流程",
  "Creator Operations": "创作者运营",
  "programs, payouts, retention": "项目、分成、留存",
  "Creator empathy": "创作者同理心",
  "Program design": "项目设计",
  "Creators are supply with feelings; churn is emotional first.": "创作者是有情绪的供给侧，流失先发生在情绪上。",
  "Design a mid-tier creator program": "为腰部创作者设计一个扶持项目",
  "Content Strategist": "内容策略",
  "formats, calendars, distribution": "形式、日历、分发",
  "Format instincts": "形式直觉",
  "Series thinking": "栏目化思维",
  "Strategy is choosing formats you can sustain.": "策略是选你养得起的内容形式。",
  "Build a 90-day content engine": "搭一套 90 天的内容引擎",
  "Brand Designer": "品牌设计师",
  "identity, systems, motion": "品牌识别、系统、动效",
  "System thinking": "系统化思维",
  "Craft range": "工艺宽度",
  "A brand is a decision system; logos are its output.": "品牌是一套决策系统，logo 只是输出。",
  "Refresh a brand without losing equity": "翻新品牌但不丢资产",
  "E-commerce PM": "电商产品经理",
  "search, recs, conversion": "搜索、推荐、转化",
  "Funnel instincts": "漏斗直觉",
  "Ranking trade-offs": "排序取舍",
  "Conversion is won in ranking and lost in latency.": "转化赢在排序，输在延迟。",
  "Raise add-to-cart 1 point": "把加购率提 1 个点",
  "Merchandising Manager": "商品运营经理",
  "assortment, campaigns, margins": "选品、大促、毛利",
  "Margin discipline": "毛利纪律",
  "Trend reading": "趋势嗅觉",
  "Merchandising is portfolio management at SKU speed.": "商品运营是以 SKU 速度做的组合管理。",
  "Plan a big-promo assortment": "排一场大促的选品",
  "Supply Chain Analyst": "供应链分析师",
  "forecasting, inventory, logistics": "预测、库存、物流",
  "Forecast humility": "对预测的谦逊",
  "Bottleneck hunting": "找瓶颈",
  "Inventory is a bet; forecasting sets the stakes.": "库存是一笔赌注，预测决定赌注大小。",
  "Fix a stockout cascade": "止住一次连环断货",
  "Performance Marketing Lead": "效果营销负责人",
  "ROAS, attribution, creative": "ROAS、归因、素材",
  "Attribution skepticism": "对归因的怀疑心",
  "Creative iteration": "素材迭代",
  "Attribution models are opinions; incrementality is evidence.": "归因模型是观点，增量实验才是证据。",
  "Prove a channel is incremental": "证明一个渠道有增量",
  "Robotics PM": "机器人 PM",
  "autonomy levels, safety cases, pilots": "自主等级、安全论证、试点",
  "Safety-case thinking": "安全论证思维",
  "Pilot design": "试点设计",
  "Demos are easy; deployments are the product.": "Demo 容易，部署才是产品。",
  "Design a warehouse pilot": "设计一个仓储试点",
  "Embodied AI Researcher": "具身智能研究员",
  "manipulation, sim-to-real, VLA": "操作、sim-to-real、VLA",
  "Sim-to-real instincts": "sim-to-real 直觉",
  "Data strategy": "数据策略",
  "The bottleneck is data collection, not model size.": "瓶颈在数据采集，模型大小排第二。",
  "Close a sim-to-real gap": "抹平一个 sim-to-real 差距",
  "Hardware Lead": "硬件负责人",
  "actuators, BOM cost, reliability": "执行器、BOM 成本、可靠性",
  "Cost-down discipline": "降本纪律",
  "Failure analysis": "失效分析",
  "Reliability is designed in units of cents.": "可靠性是用一分一分钱设计出来的。",
  "Cut BOM 30% without recalls": "BOM 降 30% 且零召回",

  // next-action verbs
  Prepare: "准备",
  Compare: "对比",
  Draft: "起草",
  Review: "查看",
  Decide: "决策",
  Schedule: "排期",
  Tailor: "定制",
  Archive: "归档",

  // next-action labels
  "R2 eval-design case still unprepped": "R2 的 eval 设计题尚未准备",
  "Offer expires Jul 12, decision needed": "offer 7 月 12 日到期，需要决定",
  "Panel scheduling, pick 3 slots": "多对一面试排期，需选定 3 个时段",
  "Recruiter call, clarify scope vs harness": "跟猎头厘清：模型层还是应用层",
  "Tailor resume to realtime + latency": "把简历往实时与低延迟方向改",
  "Draft investment thesis sample": "起草一份投资逻辑样稿",
  "Tailor resume + apply": "定制简历 + 投递",
  "Review match, decide keep or drop": "查看匹配报告，决定是否跟进",
  "Review match, looks decent": "查看匹配报告，分数尚可",
  "Follow up, 9 days without a reply": "已 9 天没有回复，需要跟进",
  "Closed, domain mismatch": "已关闭，领域不匹配",

  // risk labels
  "They probe eval design hard": "面试官会深挖 eval 设计",
  "On-site relocation; comp band unconfirmed": "现场办公，得搬家；薪资档位未确认",
  "Clear fit; move fast before it fills": "匹配度高，尽早投递",
  "Operator-to-investor framing needs work": "从操盘手转投资人的叙事还得打磨",
  "Straightforward fit": "岗位直接对口，风险不大",
  "Adjacent, worth a look": "相邻领域，值得一看",
  "Enterprise gap; gone quiet": "企业侧有短板；对方没动静了",

  // tags
  Agents: "Agent",
  Platform: "平台",
  Eval: "Eval",
  "Dev tools": "开发者工具",
  Growth: "增长",
  Consumer: "消费级",
  Hybrid: "混合办公",
  Frontier: "前沿",
  Model: "模型",
  "Senior IC": "资深 IC",
  Venture: "风投",
  AI: "AI",
  VP: "VP",
  Realtime: "实时",
  Latency: "延迟",
  "Applied AI": "应用 AI",
  SaaS: "SaaS",
  CLI: "CLI",
  B2B: "B2B",
  Enterprise: "企业",
  "On-site": "现场办公",
  Closed: "已关闭",
  "Consumer AI": "消费级 AI",
  "People mgmt": "带人",
  Lead: "负责人",
  Offer: "offer",

  // fit factor labels
  "Hard skills": "硬技能",
  Domain: "领域",
  Seniority: "资历",
  Comp: "薪资",
  Location: "地点",

  // hero fit factor notes
  "Direct match on agent eval, tool-use reliability, harness design": "Agent 评测、tool-use 可靠性、harness 设计，直接命中",
  "Shipped an agent platform to 40k weekly runs": "把一个 agent 平台做到每周 4 万次运行",
  "Band overlaps; equity refresh unclear": "薪资档位重叠；期权 refresh 情况不明",

  // hero jd + requirements
  "Agent evaluation & failure taxonomy": "Agent 评测与失败分类体系",
  "Tool-use reliability at scale": "规模化的 tool-use 可靠性",
  "Three-layer tool reliability model shipped to prod": "三层工具可靠性模型已上线生产",
  "Platform / 0→1 product ownership": "平台 / 0→1 产品 ownership",
  "Took agent platform 0→40k weekly runs": "把 agent 平台从 0 做到每周 4 万次运行",
  "Research partnership": "与研究团队协作",
  "Staff-level org influence": "Staff 级的组织影响力",
  "Led 6, influenced ~30; no formal staff title": "带 6 人、影响约 30 人；没有正式 staff title",
  "Enterprise deployment": "企业级部署",
  "Consumer + prosumer, limited enterprise": "消费级 + 专业消费级，企业经验有限",

  // hero research

  // hero questions
  "How would you evaluate an agent product end-to-end?": "你会怎么端到端评测一个 agent 产品？",
  "Walk me through a failure taxonomy you actually shipped.": "讲一个你真正上线过的失败分类体系。",
  "Where does tool-use reliability break at 10x, and what do you build first?": "放大 10 倍时 tool-use 可靠性先崩在哪，你先建什么？",
  "Platform scaling": "平台规模化",
  "When is multi-agent the wrong call?": "什么情况下 multi-agent 是错的选择？",
  "Judgement check": "判断力考察",
  "Tell me about a time you cut scope under pressure.": "讲一次你在压力下砍需求的经历。",
  Behavioral: "行为面",

  // hero rounds
  "Recruiter + hiring manager screen": "猎头 + 用人经理初筛",
  "Opened with the agent platform story — landed well.": "用 agent 平台的故事开场——效果不错。",
  "Next: R2 case, then panel.": "下一步：R2 case，然后多对一面试。",
  "Eval-design case prep": "eval 设计题备战",
  "Case: design the eval for a coding agent from scratch. Anchor on task success, separate user outcome vs model metric, close the loop with failure taxonomy.":
    "Case：从零为一个 coding agent 设计评测。锚定任务成功、把用户结果和模型指标分开、用失败分类体系闭环。",

  // hero artifacts
  "Fit report": "匹配报告",
  /* 「求职信」示例条目已从种子里去掉（产品没有写求职信这件事）；
     这条译名留着，老用户本地存的工作区里还有那一行，不留就显示成英文 */
  "Cover note": "求职信",
  "Company research": "公司调研",
  "R2 eval-case script": "R2 eval 设计题逐字稿",

  // hero timeline
  "Resume tailored + submitted": "简历定制 + 投递",
  "R1 screen passed": "通过 R1 初筛",
  // "R2 eval case" is mapped once in the live section below (the timeline used to
  // say "R2 eval case — today"; the current-node styling already says "today")

  // command home agent runs (targetSub roles "Realtime AI PM" / "Developer Tools PM"
  // are mapped once above with the other role names)
  "Tailoring resume": "定制简历中",
  "Parse JD → requirements": "解析招聘信息，拆成要求",
  "Match to master profile": "匹配简历",
  "Rewrite 4 bullets for realtime": "为实时方向重写 4 条要点",
  "Draft fit report": "起草匹配报告",
  "Researching company": "调研公司中",
  "Search recent news (12 sources)": "搜索近期新闻（12 个来源）",
  "Extract funding, team, moat": "提取融资、团队、护城河",
  "Confirm before saving to room": "存入作战室前确认",

  // command home next actions
  "R2 eval-design case": "R2 eval 设计 case",
  "high-depth interviewer": "面试官问得深",
  "Prep incomplete": "备战未完成",
  "Offer expires": "offer 到期",
  "Decision needed": "需要决策",
  "Follow-up overdue": "跟进逾期",
  "No response for 9 days": "9 天没有回复",
  "Search jobs on your resume": "按你的简历搜岗位",
  "Open job feeds, judged against you": "多个公开招聘源，逐条对照你的简历判断",
  "Search": "搜索",

  // command chips
  "Paste a job posting": "贴一段招聘信息",
  "Find jobs matching my resume": "按我的简历找岗位",
  "Prep tomorrow's interview": "准备明天的面试",
  "Go live": "开启实时",

  // atlas
  "eval design, tool reliability, harness": "eval 设计、tool 可靠性、harness",
  "Eval-first thinking": "eval 优先的思维",
  "Failure taxonomy depth": "失败分类体系的深度",
  "Platform judgement": "平台判断力",
  "Candidates lead with model choice; interviewers want eval design first.":
    "候选人一上来讲模型选型；面试官想先看 eval 设计。",
  "Evaluate an agent product end-to-end": "端到端评测一个 agent 产品",
  "What breaks at 10x?": "放大 10 倍先崩在哪？",
  "roadmap, capability vs cost, safety": "路线图、能力 vs 成本、安全",
  "Research→product translation": "研究→产品的转化",
  "Cost/quality trade-offs": "成本/质量的取舍",
  "It's not about training models — it's about betting roadmap under uncertainty.":
    "重点不是训模型，是在不确定里押路线图。",
  "Prioritize capability vs cost vs safety": "在能力 / 成本 / 安全之间排优先级",
  "How do you translate a research result into a bet?": "你怎么把一个研究结果转成一次押注？",
  "activation, loops, retention": "激活、循环、留存",
  "Loop thinking": "循环思维",
  "Experiment rigor": "实验的严谨度",
  "Growth ≠ ad spend; interviewers probe the product loop.": "增长 ≠ 投广告；面试官会追问产品循环。",
  "Grow with zero paid budget": "零付费预算做增长",
  "Design an activation experiment": "设计一个激活实验",
  "latency, streaming UX, on-device": "延迟、流式体验、端侧",
  "Latency as product": "把延迟当产品",
  "Streaming UX": "流式体验",
  "Latency is treated as infra; it's a product decision.": "延迟常被当基建；其实是产品决策。",
  "Latency vs quality trade-off": "延迟 vs 质量的取舍",
  "Design a streaming interaction": "设计一次流式交互",
  "SDK, API, self-serve": "SDK、API、自助",
  "Second-order users": "二阶用户",
  "API design sense": "API 设计的品味",
  "The customer is the developer, not the end user.": "客户是开发者，不是终端用户。",
  "Who's your real customer?": "你真正的客户是谁？",
  "Prioritize platform vs app": "在平台和应用间排优先级",
  "thesis, sourcing, diligence": "投资逻辑、找项目、尽调",
  "Thesis clarity": "投资逻辑的清晰度",
  "Market sizing": "市场估算",
  "Founder read": "读创始人",
  "Operators over-index on product; investors want market + timing.": "操盘手过度关注产品；投资人要市场 + 时机。",
  "Your 18-month AI thesis": "你未来 18 个月的 AI 投资逻辑",
  "How do you size this market?": "你怎么估这个市场？",
  "pipelines, quality, evals data": "数据管线、质量、评测数据",
  "Data quality intuition": "对数据质量的直觉",
  "Eval data design": "评测数据的设计",
  "Not analytics — it's the data product others build on.": "不是分析——是别人在上面搭东西的数据产品。",
  "How do you measure data quality?": "你怎么衡量数据质量？",
  "red-team, policy, evals": "红队、政策、评测",
  "Threat modeling": "威胁建模",
  "Policy fluency": "熟悉政策",
  "It's product work, not just policy.": "这是产品活，不只是写政策。",
  "Design a red-team eval": "设计一个红队评测",
  "Trade safety vs capability": "在安全和能力间取舍",

  // live
  "R2 eval case": "R2 eval 设计 case",
  "This Mac": "本机",
  "Thanks for making time. Let's get into it.": "谢谢你抽时间，我们开始吧。",
  "So — how would you evaluate an agent product, end to end?": "那，你会怎么端到端评测一个 agent 产品？",
  "How would you evaluate an agent product, end to end?": "你会怎么端到端评测一个 agent 产品？",
  "Start with the eval, not the model — define task success first, then close the loop with a failure taxonomy.":
    "先讲 eval，别先讲模型——先定义任务成功，再用失败分类体系闭环。",
  "Define task success from the user outcome, not a model metric.": "从用户结果定义任务成功，而不是模型指标。",
  "Separate user-outcome eval from model-quality eval — they drift apart.": "把用户结果评测和模型质量评测分开——它们会越走越偏。",
  "Instrument the failure taxonomy so you can see how it breaks, not just that it broke.":
    "把失败分类体系埋点，让你看到它怎么崩的，而不只是崩了。",
  "At Notion the pass^k harness cut silent failures 63%.": "在字节跳动，pass^k harness 把静默失败降了 63%。",
  "The reliability model was three layers: input, tool-call, and recovery.": "可靠性模型分三层：输入、tool-call、恢复。",
  "10x bottleneck was tool-call fan-out — I'd build eval sampling there first.":
    "放大 10 倍的瓶颈是 tool-call 扇出——我会先在那里做评测采样。",
  "Where does reliability hurt most for you today — tool calls or recovery?":
    "你们现在可靠性最疼的地方是哪——tool call 还是恢复？",
  "Q4 eval": "Q4 评测",
  "Agent Harness": "Agent Harness",
  "Agent PM": "Agent PM",

  // atlas — added roles (depth)
  "Inference PM": "推理 PM",
  "latency, cost/token, serving SLAs": "延迟、每 token 成本、服务 SLA",
  "Cost-latency trade-offs": "成本-延迟权衡",
  "Capacity planning": "容量规划",
  "Serving is a product surface, not an ops afterthought.": "推理服务是产品界面，不是运维的附带项。",
  "Halve cost/token without hurting p95": "在不伤 p95 的前提下把每 token 成本砍半",
  "Design an autoscaling SLA": "设计一套自动扩缩容的 SLA",
  "DevRel Lead": "开发者关系负责人",
  "docs, samples, developer funnel": "文档、示例、开发者漏斗",
  "Developer empathy": "开发者同理心",
  "Funnel instrumentation": "漏斗埋点",
  "DevRel is a product-feedback channel wearing a marketing badge.": "开发者关系是挂着市场名头的产品反馈通道。",
  "Turn docs into a conversion funnel": "把文档做成一条转化漏斗",
  "RLHF Lead": "RLHF 负责人",
  "preference data, reward models, alignment": "偏好数据、奖励模型、对齐",
  "Reward-hacking awareness": "对奖励作弊的警觉",
  "Annotation quality": "标注质量",
  "The reward model is the product; the policy just serves it.": "奖励模型才是产品，策略只是为它服务。",
  "Catch a reward-hacking failure early": "尽早抓出一次奖励作弊",
  "Red Team Lead": "红队负责人",
  "adversarial testing, jailbreaks, disclosure": "对抗测试、越狱、漏洞披露",
  "Adversarial mindset": "对抗思维",
  "Responsible disclosure": "负责任的披露",
  "Red-teaming is a product process, not a launch gate.": "红队是持续的产品流程，不是上线前的一道闸。",
  "Stand up a continuous red-team loop": "搭一套持续红队的闭环",
  "Retention PM": "留存 PM",
  "habit loops, notifications, churn": "习惯回路、通知、流失",
  "Loop design": "回路设计",
  "Notification restraint": "通知克制",
  "Retention is earned in the first session, not won back later.": "留存是第一次使用里挣来的，不是事后挽回的。",
  "Design a D1→D30 habit loop": "设计一条 D1→D30 的习惯回路",
  "Cut churn without dark patterns": "不靠套路把流失降下来",
  "Monetization Lead": "商业化负责人",
  "paywalls, pricing, LTV": "付费墙、定价、LTV",
  "Pricing psychology": "定价心理学",
  "Paywall placement": "付费墙位置",
  "Design a paywall that lifts LTV, not regret": "设计一道抬 LTV、不让人后悔的付费墙",
  "fraud models, limits, disputes": "反欺诈模型、额度、争议处理",
  "Precision-recall trade-offs": "查准-查全权衡",
  "False-positive cost": "误报成本",
  "Every fraud win is a false-positive tax on good users.": "每拦下一笔欺诈，都是对好用户征的一次误报税。",
  "Tune a fraud threshold under a budget": "在预算约束下调一个反欺诈阈值",
  "Clinical Product Manager": "临床产品经理",
  "clinician workflows, EHR, safety": "临床工作流、EHR、安全",
  "Workflow realism": "对工作流的现实感",
  "Safety-first framing": "安全优先的讲法",
  "Adoption dies in the click count, not the model.": "落地死在点击次数上，不在模型上。",
  "Fit a model into a clinic without adding clicks": "把模型塞进临床流程且不增加点击",
  "RevOps Lead": "RevOps 负责人",
  "pipeline, forecasting, tooling": "管线、预测、工具化",
  "Forecast discipline": "预测纪律",
  "Systems thinking": "系统思维",
  "RevOps is the org's data model, not its spreadsheet janitor.": "RevOps 是组织的数据模型，不是表格清洁工。",
  "Make a forecast the board can trust": "做一个董事会敢信的预测",
  "Creator Product Manager": "创作者产品经理",
  "creator tools, payouts, discovery": "创作者工具、分成、分发",
  "Two-sided-market instincts": "双边市场直觉",
  "You ship for creators; consumers are the by-product.": "你为创作者做产品，消费者是副产品。",
  "Balance payouts against discovery": "在分成与分发之间取平衡",
  // Story Memory (经历记忆) — the 4 demo stories' fields
  "Agent evaluation harness": "Agent 评测 harness",
  "Consumer growth loop": "消费级增长循环",
  "Realtime interview cockpit": "实时面试驾驶舱",
  "SDK & API platform": "SDK 与 API 平台",
  "Side project": "个人项目",
  "Model Strategy": "模型策略",
  "Product Lead": "产品负责人",
  "Live products": "实时类产品",
  "Platform PM": "平台 PM",
  "Can read as too technical for generalist PM panels": "在通才型 PM 面试里可能显得太偏技术",
  "Metrics source needs to be current-framed": "指标口径需按现状重新说明",
  "Built the eval + harness layer for an internal agent platform, 0→40k weekly runs.": "为内部 agent 平台搭了评测与 harness 层，从 0 做到每周 4 万次运行。",
  "Introduced a pass^k evaluation and a shipped failure taxonomy.": "引入 pass^k 评测，并上线了一套失败分类体系。",
  "Cut silent tool-use failures by 63% over two quarters.": "两个季度里把静默的工具调用失败降低了 63%。",
  "Redesigned onboarding + activation for a 2M MAU consumer AI surface.": "为一款 200 万 MAU 的消费级 AI 产品重做了新手引导与激活。",
  "Built a content-driven growth loop (creative supply, not paid).": "搭了一套内容驱动的增长循环（靠创意供给，不靠投放）。",
  "+38% D7 retention; +21% activation.": "D7 留存 +38%，激活 +21%。",
  "Shipped a streaming teleprompter with 900ms p95 answer latency.": "上线了一个流式提词器，回答延迟 p95 为 900 毫秒。",
  "Physical second-device design for screen-share safety.": "用独立的第二台设备保证投屏安全。",
  "Structured-outline answers, not scripts.": "给的是结构化提纲式回答，不是照读的稿子。",
  "Owned the SDK + public API surface for the agent platform.": "负责 agent 平台的 SDK 与公开 API。",
  "Ran the self-serve activation funnel end-to-end.": "端到端跑通了自助激活漏斗。",
  "weekly runs": "每周运行数",
  "fewer silent failures": "静默失败减少",
  "tool reliability model": "工具可靠性模型",
  "D7 retention": "D7 留存",
  "activation": "激活",
  "p95 latency": "p95 延迟",
  "privacy model": "隐私模型",
  "self-serve activation": "自助激活",
  "internal dashboard": "内部看板",
  "eval report Q2": "Q2 评测报告",
  "design doc": "设计文档",
  "growth review": "增长复盘",
  "product metrics": "产品指标",
  "A/B readout": "A/B 结果",
  "trace logs": "链路日志",
  "design": "设计",
  "funnel": "漏斗",
  "Lead with the eval, not the model. The moat was making agents legible when they fail.": "先讲评测，别先讲模型。护城河是让 agent 在出错时也能被看懂。",
  "Growth as a product loop, not a spend problem. Creative supply was the lever.": "把增长当成产品循环来做，别当成花钱的问题。创意供给才是真正的杠杆。",
  "Latency is a product decision, not just infra. The outline format is the insight.": "延迟是产品决策，不只是基础设施问题。关键在于提纲式的呈现。",
  "Platform PM is about the second-order users — the developers building on you.": "平台 PM 面向的是开发者——在你的产品之上做开发的人。",
  "Don't dive into MLA/attention internals — it signals wrong lane for a PM role.": "别扎进 MLA、注意力机制这些底层，那会让你显得不像 PM。",
  "Don't overclaim causal attribution — bound it to the experiment.": "别把因果归因说过头，限定在实验范围内。",
  "Don't frame it as a cheating tool — frame it as private live assistance.": "别把它说成作弊工具，它是私密的实时辅助。",
  "Don't conflate platform metrics with the consumer app's.": "别把平台的指标和消费级应用的指标混为一谈。",
  "What breaks at 10x? Have a concrete bottleneck ready.": "放大 10 倍会先垮在哪里？准备一个具体的瓶颈例子。",
  "How did you measure success vs the model's own metric?": "你怎么衡量成功，跟模型自己的指标有什么区别？",
  "How would you grow with zero paid budget?": "零投放预算你怎么做增长？",
  "What's the loop, exactly?": "这个循环具体是怎么转的？",
  "How do you keep it invisible on screen share?": "投屏时你怎么让它不被看到？",
  "Latency vs quality trade-off?": "延迟和质量怎么权衡？",
  "How do you prioritize platform vs app?": "平台和应用之间你怎么排优先级？",
};

function tr(v: string): string {
  return ZH[v] ?? v;
}
function deep<T>(x: T): T {
  if (typeof x === "string") return tr(x) as unknown as T;
  if (Array.isArray(x)) return x.map(deep) as unknown as T;
  if (x && typeof x === "object") {
    const o: Record<string, unknown> = {};
    for (const k in x as Record<string, unknown>) o[k] = deep((x as Record<string, unknown>)[k]);
    return o as T;
  }
  return x;
}

/* 「最关键的下一步」：用户有了自己的机会，就从真机会里推，不再摆示例人物的日程。
   规则很朴素——面试中的排最前，其余按契合度；只取还开着、且真有下一步的。
   文案直接按语言给，不走 deep() 那条翻译路：机会里的公司名和动作是用户的内容。 */
function realNextActions(w: Workspace, lang: Lang): NextAction[] {
  const zh = lang === "zh";
  const open = w.opportunities.filter((o) => !o.sample && o.stage !== "closed" && o.nextAction.label);
  const RANK: Partial<Record<string, number>> = { interviewing: 0, offer: 1, screening: 2, applied: 3 };
  const sorted = [...open].sort((a, b) => (RANK[a.stage] ?? 9) - (RANK[b.stage] ?? 9) || b.fit - a.fit);
  return sorted.slice(0, 4).map((o) => ({
    id: "na-" + o.id,
    when: o.stage === "interviewing" ? (zh ? "现在" : "Now") : zh ? "接下来" : "Next",
    tag: o.stage === "interviewing" ? ("now" as const) : ("soon" as const),
    company: o.company,
    title: o.nextAction.label,
    meta: o.role,
    flag: o.risk.level === "high" ? (zh ? "高风险" : "High risk") : undefined,
    flagTone: o.risk.level === "high" ? ("warn" as const) : undefined,
    verb: o.nextAction.verb || (zh ? "去做" : "Do it"),
    agentic: o.nextAction.agentic,
    oppId: o.id,
  }));
}

/* 机会与经历现在从工作区来（可写、能留住），其余仍是演示场景的道具，照旧从
   demo.ts 直接读。

   翻译**只作用在示例内容上**，逐条按 sample 记号判断。原来是整份 bundle 一起过
   一遍字典，那时字典里只有示例自造的英文短语，用户的东西撞不上。现在字典里有
   Databricks、Cloudflare 这些真公司名（中文那套示例要把它们换成腾讯、阿里巴巴），
   整份过一遍就会把用户自己在跟的那家 Databricks 也改掉——他把界面切成中文，
   看到的是「腾讯」。所以这条线必须画清楚：字典管示例，用户的记录一个字不碰。 */
function build(lang: Lang) {
  const w = getWorkspace();
  const real = realNextActions(w, lang);
  const zh = lang === "zh";
  /** 示例道具过字典；用户自己的东西原样返回 */
  const d = <T,>(x: T): T => (zh ? deep(x) : x);
  const sample = <T extends { sample?: boolean }>(x: T): T => (x.sample ? d(x) : x);
  /* 工作区空的时候退回 demo.heroOpp——那一条身上没有 sample 记号（记号是种子时打的），
     所以这里单独判一次，别让它漏过翻译 */
  const heroRaw = w.opportunities[0] ?? { ...demo.heroOpp, sample: true };
  return {
    // 名字与头衔用户填过就用他的——界面上那是他自己，不该永远是示例人物
    me: { ...d(demo.me), ...pickProfile(w) },
    stats: statsFor(w.opportunities),
    // 示例排在真数据后面（见 store.yieldToReal）。概览数字仍按全部算——
    // 让位是排序问题，不是把示例从统计里抹掉
    opportunities: yieldToReal(w.opportunities).map(sample),
    // 兜底不是摆设:TS 默认把 arr[0] 当成一定有值,空数组时这里运行期是 undefined,
    // 建档页和作战室拿它直接取 .id/.fit,会当场炸
    heroOpp: sample(heroRaw),
    stories: yieldToReal(w.stories).map(sample),
    agentRuns: d(demo.agentRuns),
    // 有真数据就用真机会推出来的下一步；示例日程只在纯示例世界里摆
    nextActions: real.length ? real : d(demo.nextActions),
    nextActionsSample: real.length === 0,
    commandChips: d(demo.commandChips),
    liveTranscript: d(demo.liveTranscript),
    liveAnswer: d(demo.liveAnswer),
    liveConfig: { ...d(demo.liveConfig), role: sample(heroRaw).company },
  };
}

export type Bundle = ReturnType<typeof build>;

/* 每次改动都整份重翻一遍中文太费，按（数据版本 × 语言）缓存，没改动就复用上次的 */
let cache: { key: string; value: Bundle } | null = null;
function view(lang: Lang): Bundle {
  const key = `${getVersion()}|${lang}`;
  if (!cache || cache.key !== key) cache = { key, value: build(lang) };
  return cache.value;
}

export function useWorkspace(): Bundle {
  const v = useSyncExternalStore(subscribe, getVersion, getVersion);
  const { lang } = useLang();
  return useMemo(() => view(lang), [v, lang]);
}
