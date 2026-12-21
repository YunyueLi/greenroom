/** Fictional workspace shared by isolated layout and mock interview checks. */
const RESUME_TEXT = [
  "林一帆",
  /* 刻意缺电话与邮箱，让真实诊断渲染“交付 2”角标。这个状态专门覆盖用户截图中
     角标挤压标题的回归，不靠测试脚本临时伪造 DOM。 */
  "杭州",
  "",
  "工作经历",
  "",
  "青柠出行｜AI 产品经理（智能客服方向）｜2024.03 – 至今",
  "- 负责客服系统的 agent 化改造：从按钮式机器人改成大模型 agent，管需求、评测与上线节奏；",
  "- 先搭 1,200 条真实会话评测集、再让模型进场，三档灰度放量；自助解决率 31% → 52%，客服人力成本下降 18%；",
  "- 直接带 3 人（产品 1 + 运营 2），虚线协同算法 3 人；高风险单（涉钱、涉安全）设计为主动不接，全量转人工。",
  "",
  "鲸跃科技｜增长产品经理｜2021.07 – 2024.02",
  "- 内容社区 App 增长线：先做注册转化，后搭建增长实验体系（实验模板 + 指标字典 + 双周评审会）；",
  "- 实验吞吐月均 3 个 → 11 个，注册转化累计提升 9.4%（最大单实验贡献 2.1%）。",
  "",
  "巷口（本地生活创业公司）｜产品助理｜2020.06 – 2021.06",
  "- 第一份工作，覆盖门店运营工具从 0 到 1；公司 2021 年关停。",
  "",
  "教育经历",
  "",
  "浙江大学｜信息管理与信息系统 · 本科｜2016.09 – 2020.06",
  "",
  "其他",
  "- 语言：普通话（母语）、英语（CET-6，可读写工作文档）",
].join("\n");

/* 机会带一条就够：材料工作室的版本切换要有一个「定制版本」可选，右栏的证据卡才
   不是空的。字段照 data/types.ts 的 Opportunity 铺满——少一个数组，界面上某处
   .map 就会炸，而页面一崩这个脚本报的是「页面打不开」，查起来绕远路。 */
export const FIXTURE_OPP = {
  id: "opp-xinglan",
  company: "星澜科技",
  companyShort: "星澜",
  markHue: "#2e6ee6",
  role: "AI 产品经理",
  location: "杭州 · 混合办公",
  source: "内推",
  stage: "interviewing",
  fit: 72,
  fitFactors: [{ label: "agent 产品经验", score: 84, note: "客服 agent 从 0 到 1，指标口径完整" }],
  comp: "40–55 万",
  updated: "今天",
  nextAction: { label: "准备第二轮", verb: "准备" },
  risk: { level: "medium", label: "评测体系是缺口" },
  tags: ["AI 产品", "对话系统"],
  jd: "负责 AI 客服产品线，从需求定义、方案设计、模型评测到灰度放量；建立效果、成本与安全指标，并协同算法、工程和运营完成持续迭代。",
  requirements: [
    { requirement: "带过大模型产品从 0 到 1", weight: "must", status: "strong", evidence: "青柠出行客服 agent" },
    { requirement: "能搭评测体系", weight: "must", status: "partial", evidence: "只做过人工抽检" },
  ],
  research: [],
  questions: [{ q: "评测集怎么搭的", why: "招聘要求把它列成重点", depth: "core", ready: false }],
  rounds: [],
  artifacts: [],
  timeline: [{ date: "2026-08-01", event: "内推投递" }],
};

/** 一份结构完整、能过 store.ts 的 isWorkspace() 的工作区。 */
export function resumeFixture() {
  return JSON.stringify({
    /* store.ts 的 SCHEMA_VERSION。那边 +1 了这里必须跟着改 */
    v: 4,
    savedAt: "2026-08-12T02:00:00.000Z",
    opportunities: [FIXTURE_OPP],
    stories: [],
    bullets: {},
    activeSetId: "rs-layout-base",
    resumeSets: [{
      id: "rs-layout-base",
      resumeFileId: "rs-layout-base",
      name: "版式验收简历",
      kind: "base",
      language: "zh",
      revision: 1,
      at: "2026-08-12T02:00:00.000Z",
      text: RESUME_TEXT,
    }],
    /* 有自己的简历就等于动过工作区。留 false 会被当成「还全是示例道具」 */
    touched: true,
  });
}

