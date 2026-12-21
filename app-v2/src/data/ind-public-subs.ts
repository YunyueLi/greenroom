import type { Industry } from "./atlas";

/* ============================================================================
   运转图 · 政府/非营利/公共 细分子行业（2026.07 按 07.14 拍板三层架构）
   ----------------------------------------------------------------------------
   三张新图：政府机关（chain，督查回流）、事业单位（chain）、非营利/公益
   （chain，影响力回流）。总览挂已有 publicSector（图 id public）。
   ============================================================================ */

/* ---- 政府机关 —— 政策研究到基层执行链 ---- */
export const govAgency: Industry = {
  id: "gov-agency",
  name: { zh: "政府机关", en: "Government agency" },
  archetype: "chain",
  tagline: {
    zh: "行政运转从政策到落地：政策研究、发文决策、基层执行、督查反馈，一条自上而下的链；督查发现的问题回流到决策与政策修订。",
    en: "Administration runs top-down from policy to the ground: research, decide and issue, execute at the grassroots, supervise; what supervision finds loops back into decisions and policy revision.",
  },
  frame: "行政流程 · O*NET SOC · 政策执行链",
  scope: { kind: "industry", note: { zh: "行业全景：政府机关的通例政策执行链", en: "Industry-wide: the generic policy-execution chain" } },
  loop: { from: "supervise", to: "decide", label: { zh: "督查发现的问题 → 回流决策与政策修订", en: "supervision findings → decisions and policy revision" } },
  slots: [
    { id: "research", label: { zh: "政策研究", en: "Research" }, note: { zh: "调研、政策研究与起草", en: "research, policy study, drafting" } },
    { id: "decide", label: { zh: "发文决策", en: "Decide" }, note: { zh: "决策、发文与部署", en: "decision, issuance, deployment" } },
    { id: "execute", label: { zh: "基层执行", en: "Execute" }, note: { zh: "落实、办事与服务", en: "implementation and public service" } },
    { id: "supervise", label: { zh: "督查反馈", en: "Supervise" }, note: { zh: "督查、考核与反馈", en: "supervision, review, feedback" } },
  ],
  roles: [
    { id: "gvo-policy", name: { zh: "政策研究", en: "Policy Researcher" }, title: "Policy Analyst", soc: "19-3094", slot: "research", tier: "mid", turns: { zh: "把调研做成能落地的政策建议", en: "Research → actionable policy proposals" }, conf: "medium",
      interview: { screens: { zh: "调研深度和政策可行性", en: "Research depth and policy feasibility" },
        asks: [{ zh: "政策理想但基层难落地你怎么权衡", en: "A sound policy that's hard to implement — how do you weigh it" }],
        insider: { zh: "强的人政策带着落地路径，弱的人只讲原则", en: "Strong ones bring an implementation path, weak ones state principles" } } },
    { id: "gvo-secretary", name: { zh: "综合文秘", en: "Administrative Secretary" }, title: "Administrative Officer", soc: "43-6011", slot: "research", tier: "junior", support: true, turns: { zh: "把材料和会务撑起来", en: "Runs documents and meetings" }, conf: "high",
      interview: { screens: { zh: "文字功底和综合协调", en: "Writing and coordination" },
        asks: [{ zh: "多头材料同时催你怎么排", en: "Many documents due at once — how do you prioritize" }],
        insider: { zh: "强的人材料一次过，弱的人反复改", en: "Strong ones get documents right the first time, weak ones cycle revisions" } } },
    { id: "gvo-civil", name: { zh: "主办科员", en: "Civil Servant" }, title: "Government Administrator", soc: "11-1031", slot: "decide", tier: "mid", turns: { zh: "把决策变成部署与发文", en: "Decisions → deployment and issuance" }, conf: "medium",
      interview: { screens: { zh: "行政判断和统筹能力", en: "Administrative judgment and coordination" },
        asks: [{ zh: "多部门意见不一你怎么统", en: "Departments disagree — how do you align them" }],
        insider: { zh: "强的人平衡各方把事推成，弱的人卡在会签", en: "Strong ones balance parties and get it done, weak ones stall at sign-off" } } },
    { id: "gvo-execute", name: { zh: "基层办事员", en: "Frontline Officer" }, title: "Public Service Officer", soc: "43-4061", slot: "execute", tier: "junior", turns: { zh: "把政策落到办事和服务", en: "Turns policy into service at the window" }, conf: "high",
      interview: { screens: { zh: "执行力和群众沟通", en: "Execution and public communication" },
        asks: [{ zh: "政策和群众诉求冲突你怎么处理", en: "Policy clashes with a citizen's needs — your handling" }],
        insider: { zh: "强的人把执行难点反馈上去，弱的人只按流程", en: "Strong ones feed execution pain upward, weak ones just follow the process" } } },
    { id: "gvo-supervise", name: { zh: "督查考核", en: "Supervision & Review" }, title: "Compliance Officer", soc: "13-1041", slot: "supervise", tier: "mid", turns: { zh: "把执行的问题督查出来", en: "Surfaces execution problems through review" }, conf: "medium",
      interview: { screens: { zh: "督查独立性和问题定位", en: "Supervision independence and problem-finding" },
        asks: [{ zh: "督查发现问题但涉及关系你怎么办", en: "You find a problem but relationships are involved — now what" }],
        insider: { zh: "强的人对事不对人，弱的人和稀泥", en: "Strong ones judge the issue not the person, weak ones smooth it over" } } },
  ],
  handoffs: [
    { from: "gvo-policy", to: "gvo-civil", gives: { zh: "政策建议与起草稿", en: "Policy proposals and drafts" }, src: "SIPOC", conf: "medium" },
    { from: "gvo-secretary", to: "gvo-civil", gives: { zh: "会务与材料支撑", en: "Meeting and document support" }, src: "ONET", conf: "high" },
    { from: "gvo-civil", to: "gvo-execute", gives: { zh: "决策部署与发文", en: "Decisions and issued documents" }, src: "SIPOC", conf: "medium" },
    { from: "gvo-execute", to: "gvo-supervise", gives: { zh: "执行情况与结果", en: "Execution status and results" }, src: "manual", conf: "medium" },
    { from: "gvo-supervise", to: "OUT", gives: { zh: "落实到位的公共事务", en: "Public affairs properly delivered" }, src: "SIPOC", conf: "medium" },
    { from: "gvo-supervise", to: "gvo-civil", gives: { zh: "督查问题回流决策修订", en: "Supervision findings to decisions" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "gvo-secretary", to: "gvo-civil", note: { zh: "文秘转主办公务员", en: "secretary → civil servant" } },
    { from: "gvo-execute", to: "gvo-civil", note: { zh: "基层转机关主办", en: "frontline → agency officer" } },
    { from: "gvo-policy", to: "gvo-civil", note: { zh: "政策研究转行政主办", en: "policy → administration" } },
  ],
};

/* ---- 事业单位 —— 立项到考核链 ---- */
export const pubInstitution: Industry = {
  id: "pub-institution",
  name: { zh: "事业单位", en: "Public institution" },
  archetype: "chain",
  tagline: {
    zh: "事业单位提供编制内的公共服务：职责立项、资源保障、服务提供、考核评估；考核结果回流到立项和资源配置。",
    en: "Public institutions deliver mandated public services: mandate and plan, secure resources, deliver service, review; review outcomes loop into mandate and resourcing.",
  },
  frame: "事业单位运转 · O*NET SOC · 公共服务",
  scope: { kind: "industry", note: { zh: "行业全景：事业单位的通例服务提供链", en: "Industry-wide: the generic public-institution service chain" } },
  loop: { from: "assess", to: "plan", label: { zh: "考核结果 → 回流立项与资源配置", en: "review outcomes → mandate and resourcing" } },
  slots: [
    { id: "plan", label: { zh: "职责立项", en: "Mandate & plan" }, note: { zh: "职责、立项与计划", en: "mandate, projects, planning" } },
    { id: "resource", label: { zh: "资源保障", en: "Resource" }, note: { zh: "预算、人员与资源", en: "budget, staffing, resources" } },
    { id: "serve", label: { zh: "服务提供", en: "Serve" }, note: { zh: "面向公众的服务交付", en: "public service delivery" } },
    { id: "assess", label: { zh: "考核评估", en: "Assess" }, note: { zh: "绩效考核与评估", en: "performance review" } },
  ],
  roles: [
    { id: "psi-lead", name: { zh: "事业单位管理", en: "Institution Administrator" }, title: "Public Administrator", soc: "11-1031", slot: "plan", tier: "senior", turns: { zh: "把职责立项成可执行的计划", en: "Mandate → executable plans" }, conf: "medium",
      interview: { screens: { zh: "公共服务判断和统筹", en: "Public-service judgment and coordination" },
        asks: [{ zh: "职责多资源少你怎么排优先级", en: "Many duties, few resources — how do you prioritize" }],
        insider: { zh: "强的人按公众受益排序，弱的人按上级偏好", en: "Strong ones prioritize by public benefit, weak ones by superiors' preference" } } },
    { id: "psi-admin", name: { zh: "综合人事财务", en: "Administration & HR/Finance" }, title: "Administrative Officer", soc: "43-6011", slot: "resource", tier: "mid", support: true, turns: { zh: "把预算、人员与资源保障到位", en: "Secures budget, staffing, resources" }, conf: "high",
      interview: { screens: { zh: "行政保障和规范意识", en: "Administrative support and compliance" },
        asks: [{ zh: "预算紧张你怎么保核心服务", en: "Budget is tight — how do you protect core services" }],
        insider: { zh: "强的人把资源投到服务一线，弱的人平摊", en: "Strong ones put resources on the service front line, weak ones spread thin" } } },
    { id: "psi-service", name: { zh: "公共服务岗", en: "Public Service Staff" }, title: "Public Service Officer", soc: "43-4061", slot: "serve", tier: "mid", turns: { zh: "把服务提供给公众", en: "Delivers service to the public" }, conf: "high",
      interview: { screens: { zh: "服务能力和群众沟通", en: "Service capability and public communication" },
        asks: [{ zh: "群众对服务不满你怎么改进", en: "The public is dissatisfied — how do you improve" }],
        insider: { zh: "强的人从投诉里改流程，弱的人解释了事", en: "Strong ones fix processes from complaints, weak ones just explain" } } },
    { id: "psi-assess", name: { zh: "绩效考核", en: "Performance Reviewer" }, title: "Compliance Officer", soc: "13-1041", slot: "assess", tier: "mid", support: true, turns: { zh: "把服务成效考核出来", en: "Reviews service effectiveness" }, conf: "medium",
      interview: { screens: { zh: "考核方法和结果运用", en: "Review methods and use of results" },
        asks: [{ zh: "考核流于形式你怎么改", en: "Reviews become a formality — how do you fix it" }],
        insider: { zh: "强的人把考核结果用于改进，弱的人只填表", en: "Strong ones use results to improve, weak ones just fill forms" } } },
  ],
  handoffs: [
    { from: "psi-lead", to: "psi-admin", gives: { zh: "立项计划与资源需求", en: "Plans and resource needs" }, src: "SIPOC", conf: "medium" },
    { from: "psi-admin", to: "psi-service", gives: { zh: "到位的预算与资源", en: "Budget and resources in place" }, src: "ONET", conf: "high" },
    { from: "psi-service", to: "psi-assess", gives: { zh: "服务交付与数据", en: "Service delivery and data" }, src: "manual", conf: "medium" },
    { from: "psi-assess", to: "OUT", gives: { zh: "达标的公共服务", en: "Public services meeting standard" }, src: "SIPOC", conf: "medium" },
    { from: "psi-assess", to: "psi-lead", gives: { zh: "考核结果回流立项", en: "Review outcomes to mandate" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "psi-service", to: "psi-lead", note: { zh: "服务岗转管理", en: "service → administration" } },
    { from: "psi-admin", to: "psi-lead", note: { zh: "综合转管理", en: "admin → administration" } },
    { from: "psi-service", to: "psi-assess", note: { zh: "服务转绩效考核", en: "service → performance review" } },
  ],
};

/* ---- 非营利 / 公益 —— 募资到影响力评估链 ---- */
export const pubNonprofit: Industry = {
  id: "pub-nonprofit",
  name: { zh: "非营利 / 公益", en: "Nonprofit" },
  archetype: "chain",
  tagline: {
    zh: "公益组织靠影响力和信任循环：募资筹款、项目设计、执行落地、影响力评估；影响力报告和受益反馈回流到募资与项目设计。",
    en: "A nonprofit runs on impact and trust: fundraise, design programs, deliver, evaluate impact; impact reports and beneficiary feedback loop back into fundraising and design.",
  },
  frame: "公益项目流程 · O*NET SOC · 影响力闭环",
  scope: { kind: "industry", note: { zh: "行业全景：公益 / 社会组织的通例项目链", en: "Industry-wide: the generic nonprofit program chain" } },
  loop: { from: "evaluate", to: "fundraise", label: { zh: "影响力报告与受益反馈 → 回流募资", en: "impact reports & beneficiary feedback → fundraising" } },
  slots: [
    { id: "fundraise", label: { zh: "募资筹款", en: "Fundraise" }, note: { zh: "筹款、捐赠与资助申请", en: "fundraising, donations, grants" } },
    { id: "design", label: { zh: "项目设计", en: "Design" }, note: { zh: "公益项目设计与立项", en: "program design and setup" } },
    { id: "deliver", label: { zh: "执行落地", en: "Deliver" }, note: { zh: "项目执行与服务", en: "program delivery and service" } },
    { id: "evaluate", label: { zh: "影响力评估", en: "Evaluate" }, note: { zh: "成效评估与影响力报告", en: "outcome and impact evaluation" } },
  ],
  roles: [
    { id: "npo-fundraise", name: { zh: "筹款官员", en: "Fundraising Officer" }, title: "Fundraiser", soc: "13-1131", slot: "fundraise", tier: "mid", turns: { zh: "把使命讲成捐赠与资助", en: "Turns the mission into donations and grants" }, conf: "high",
      interview: { screens: { zh: "筹款能力和捐赠人经营", en: "Fundraising and donor cultivation" },
        asks: [{ zh: "大额捐赠人流失你怎么挽回", en: "A major donor lapses — how do you win them back" }],
        insider: { zh: "强的人靠影响力数据打动捐赠人，弱的人靠情怀", en: "Strong ones move donors with impact data, weak ones with sentiment" } } },
    { id: "npo-comms", name: { zh: "公益传播", en: "Communications Officer" }, title: "Public Relations Specialist", soc: "27-3031", slot: "fundraise", tier: "mid", support: true, turns: { zh: "把项目和影响力传播出去", en: "Communicates programs and impact" }, conf: "medium",
      interview: { screens: { zh: "传播能力和公信力把控", en: "Communications and credibility" },
        asks: [{ zh: "公益传播怎么避免消费苦难", en: "How do you communicate without exploiting suffering" }],
        insider: { zh: "强的人守住受益人尊严，弱的人博眼球", en: "Strong ones protect beneficiaries' dignity, weak ones chase attention" } } },
    { id: "npo-program", name: { zh: "项目官员", en: "Program Officer" }, title: "Social & Community Service Manager", soc: "11-9151", slot: "design", tier: "mid", turns: { zh: "把需求设计成有效的公益项目", en: "Needs → effective programs" }, conf: "medium",
      interview: { screens: { zh: "项目设计和需求判断", en: "Program design and needs assessment" },
        asks: [{ zh: "捐赠人意愿和真实需求不符你怎么办", en: "Donor wishes diverge from real needs — now what" }],
        insider: { zh: "强的人从受益人真实需求设计，弱的人照捐赠人偏好", en: "Strong ones design from beneficiary needs, weak ones from donor preference" } } },
    { id: "npo-deliver", name: { zh: "项目执行社工", en: "Program Delivery & Social Worker" }, title: "Social Worker", soc: "21-1029", slot: "deliver", tier: "junior", turns: { zh: "把项目落到受益人身上", en: "Delivers the program to beneficiaries" }, conf: "high",
      interview: { screens: { zh: "执行力和一线服务", en: "Execution and frontline service" },
        asks: [{ zh: "项目落地和预期有差你怎么调", en: "Delivery diverges from plan — how do you adjust" }],
        insider: { zh: "强的人把一线情况如实反馈，弱的人报喜不报忧", en: "Strong ones report the field honestly, weak ones only good news" } } },
    { id: "npo-evaluate", name: { zh: "影响力评估", en: "Impact Evaluator" }, title: "Program Evaluator", soc: "19-3011", slot: "evaluate", tier: "mid", support: true, turns: { zh: "把项目成效评估成影响力报告", en: "Program outcomes → an impact report" }, conf: "medium",
      interview: { screens: { zh: "评估方法和成效衡量", en: "Evaluation methods and outcome measurement" },
        asks: [{ zh: "怎么衡量一个公益项目真的有用", en: "How do you measure whether a program truly helps" }],
        insider: { zh: "强的人做前后对比和归因，弱的人只报数量", en: "Strong ones do before-after and attribution, weak ones report headcount" } } },
  ],
  handoffs: [
    { from: "npo-fundraise", to: "npo-program", gives: { zh: "筹到的资金与资助", en: "Raised funds and grants" }, src: "SIPOC", conf: "high" },
    { from: "npo-comms", to: "npo-fundraise", gives: { zh: "传播带来的捐赠线索", en: "Donor leads from communications" }, src: "manual", conf: "medium" },
    { from: "npo-program", to: "npo-deliver", gives: { zh: "设计好的公益项目", en: "Designed programs" }, src: "SIPOC", conf: "medium" },
    { from: "npo-deliver", to: "npo-evaluate", gives: { zh: "执行数据与受益反馈", en: "Delivery data and beneficiary feedback" }, src: "manual", conf: "medium" },
    { from: "npo-evaluate", to: "OUT", gives: { zh: "产生影响力的公益项目", en: "Programs that create impact" }, src: "SIPOC", conf: "medium" },
    { from: "npo-evaluate", to: "npo-fundraise", gives: { zh: "影响力报告回流募资", en: "Impact reports to fundraising" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "npo-deliver", to: "npo-program", note: { zh: "执行转项目设计", en: "delivery → program design" } },
    { from: "npo-comms", to: "npo-fundraise", note: { zh: "传播转筹款", en: "communications → fundraising" } },
    { from: "npo-program", to: "npo-evaluate", note: { zh: "项目转评估", en: "program → evaluation" } },
  ],
};
