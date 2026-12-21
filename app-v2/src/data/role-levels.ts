/* ============================================================================
   Role levels — 同岗不同级：面试考察重点 + 跃迁维度
   ----------------------------------------------------------------------------
   标准级（levels.ts）已经承载了 scope / autonomy / ambiguity / impact 四维的
   逐级差异；这里只补两件事：
     • focus —— 该职级在面试里真正被考察什么（对求职者最有用的一栏）。
     • leap  —— 相对下一级"跃迁的那一两维"，这样相邻级的差异不会写成套话
       （研究里的关键技巧：抓住 scope×autonomy×ambiguity 中真正跳变的那一维）。
   解析顺序：specKey → familyId → track，逐级兜底，保证每个岗位都能解析到内容。
   ============================================================================ */

import type { BL } from "./atlas";

const b = (zh: string, en: string): BL => ({ zh, en });

export interface LevelNote {
  /** 该级面试真正考察什么 */
  focus: BL;
  /** 相对下一级跃迁了哪一维（ic1 / fin1 等最低级无需） */
  leap?: BL;
}

/* key = track（ic / mgmt / finance）或 familyId；内层 key = 标准级 id */
export const LEVEL_NOTES: Record<string, Partial<Record<string, LevelNote>>> = {
  /* ---- IC 通用兜底 ---- */
  ic: {
    ic1: { focus: b("专业基本功扎实，能把自己做过的事讲清楚、经得起追问", "Solid fundamentals; can clearly explain and defend own work") },
    ic2: {
      focus: b("能独立交付中等复杂度的任务、会定位并解决问题、有方案权衡意识", "Independent mid-complexity delivery, problem-solving, trade-off sense"),
      leap: b("从“照着需求做”跃迁到“方案自己设计”", "From executing specs to designing the approach"),
    },
    ic3: {
      focus: b("开放式的方案设计与关键取舍、把模糊问题结构化、带人与跨团队协作的案例", "Open-ended design and key trade-offs, structuring ambiguity, leadership and cross-team stories"),
      leap: b("从“独立交付”跃迁到“定义该做什么 + 带小团队”", "From delivering to defining what to do, and leading a small group"),
    },
    ic4: {
      focus: b("组织级的策略与方向、跨团队影响力与冲突化解、“定义并解决了什么大问题”", "Org-level strategy and direction, cross-team influence, ‘what big problem did you define and solve’"),
      leap: b("scope 从“团队”到“跨团队”，问题从“厘清”到“自己发现”", "Scope team→cross-team; problems from framing to discovering"),
    },
    ic5: {
      focus: b("多团队战略取舍、关键押注的判断、与高管和横向组织的对齐", "Multi-team strategy, betting judgment, aligning execs and peers"),
      leap: b("从“跨团队执行”到“设定部门级技术策略”", "From cross-team execution to setting department strategy"),
    },
    ic6: {
      focus: b("无先例下的决策、组织方向、公司级影响的实例", "Deciding without precedent, org direction, company-level impact"),
      leap: b("scope 从“部门”到“事业部 / 公司”", "Scope department→business-unit / company"),
    },
    ic7: {
      focus: b("行业级问题定义、被业界征询的深度与广度", "Industry-level problems, the depth the field consults"),
      leap: b("影响力从“公司”到“行业”", "Impact company→industry"),
    },
  },

  /* ---- 管理线兜底 ---- */
  mgmt: {
    m1: { focus: b("从“自己做好”到“让团队做好”，任务分配、反馈与带教", "From doing to enabling — delegation, feedback, coaching") },
    m2: {
      focus: b("团队目标与绩效、招聘、如何处理低绩效与团队冲突", "Team goals, hiring, handling low performers and conflict"),
      leap: b("从“带执行”到“对一个团队的人与结果负责”", "From leading work to owning a team's people and results"),
    },
    m3: {
      focus: b("管理经理、跨团队资源与优先级、组织节奏", "Managing managers, cross-team resources and cadence"),
      leap: b("从“一个团队”到“多个团队 / 经理”", "From one team to managing managers"),
    },
    m4: {
      focus: b("对组织结果负责、战略落地、搭班子与用人", "Owning org outcomes, executing strategy, building the bench"),
      leap: b("从“执行节奏”到“定义组织该做什么”", "From cadence to defining what the org should do"),
    },
    m5: {
      focus: b("跨组织战略、长周期与模糊目标下的押注", "Cross-org strategy, long-horizon ambiguous bets"),
      leap: b("从“一个组织”到“多个组织”", "From one org to several"),
    },
    m6: {
      focus: b("一条业务线的成败、对上对下对齐、资源博弈", "A line's success, aligning up and down, resourcing"),
      leap: b("从“职能组织”到“一条完整业务线”", "From a function to a full business line"),
    },
    m7: { focus: b("公司级取舍与方向、跨线协同", "Company-level trade-offs and direction") },
  },

  /* ---- 金融线兜底 ---- */
  finance: {
    fin1: { focus: b("建模与估值基本功、细致度与抗压、对行业的理解", "Modeling/valuation fundamentals, rigor under pressure, sector sense") },
    fin2: {
      focus: b("复核产出的质量、多方协调、复杂交易结构的把握", "Quality control, coordination, complex deal structures"),
      leap: b("从“做底稿”到“对交付物质量负责”", "From building models to owning deliverable quality"),
    },
    fin3: {
      focus: b("独立带项目全流程、客户沟通、把控节奏与交割", "Running deals end-to-end, client comms, driving to close"),
      leap: b("从“执行”到“项目管理与客户对接”", "From execution to deal management and clients"),
    },
    fin4: {
      focus: b("sourcing 与机会判断、投委会说服力、直接面对客户的能力", "Sourcing and judgment, IC persuasion, semi-client-facing"),
      leap: b("从“把项目做成”到“判断该做哪些项目”", "From closing deals to choosing which to chase"),
    },
    fin5: {
      focus: b("拉单与客户关系、收入 / carry 记录、对一块业务负责", "Origination and relationships, revenue/carry track record"),
      leap: b("从“判断机会”到“直接带来收入”", "From judging opportunities to bringing revenue"),
    },
  },

  /* ---- 主力岗位族专属覆盖（覆盖 focus，leap 沿用 track 兜底即可） ---- */
  eng: {
    ic2: { focus: b("独立完成一个功能从库表到上线、缓存/并发/索引的基本功、线上问题定位", "Owns a feature DB-to-prod; caching/concurrency/indexing; debugging") },
    ic3: { focus: b("端到端系统设计（可用性/一致性权衡、容灾、成本）、故障复盘、技术规范与 mentor", "End-to-end system design with trade-offs, incident review, standards and mentoring") },
    ic4: { focus: b("跨团队架构标准与平台演进、技术债与迁移治理、无先例架构决策", "Cross-team standards and platform evolution, migration governance, novel architecture") },
  },
  algo: {
    ic2: { focus: b("从业务指标拆解到特征与模型、离线指标、基本的效果调优", "Metric-to-feature-to-model, offline metrics, basic tuning") },
    ic3: { focus: b("离在线一致性、A/B 实验与效果归因、把业务目标翻译成建模目标", "Online-offline consistency, A/B and attribution, business-to-modeling objective") },
    ic4: { focus: b("多业务的算法策略与平台、模型与工程的系统性取舍", "Multi-business algorithm strategy and platform, model-vs-engineering trade-offs") },
  },
  product: {
    ic2: { focus: b("需求拆解与优先级、指标定义、把一个功能推到上线", "Requirement breakdown, prioritization, metrics, shipping a feature") },
    ic3: { focus: b("从模糊问题定义清晰的产品目标、跨端协作与取舍、用数据讲清价值", "Framing fuzzy problems into goals, cross-team trade-offs, data-backed value") },
    ic4: { focus: b("产品线策略、跨团队对齐、判断“不做什么”", "Product-line strategy, cross-team alignment, deciding what NOT to build") },
  },
  ops: {
    /* 下面 op1–op5 是「通用轨」这条阶梯（运营 / 销售 / 市场 / 服务这些没有正式职称的
       岗位走它）。上面的 ic 级是互联网运营族的覆盖，两套级别 id 不同，互不干扰。 */
    op1: { focus: b("手上的活干净、数据看得懂、出了异常知道找谁；能讲清一件自己从头跟到尾的事", "Clean execution, reads the numbers, escalates properly; can walk through one thing owned end to end") },
    op2: {
      focus: b("把流程理顺、带两三个人、指标能拆成每天做什么", "Tidies the process, leads a couple of people, breaks targets into daily actions"),
      leap: b("从“做好自己那份”到“把一段流程和几个人管起来”", "From own output to owning a process and a few people"),
    },
    op3: {
      focus: b("对一块业务的指标负责、会在人力与预算之间取舍、讲得出一次翻盘或止损", "Owns a business line's numbers, trades off headcount and budget, has a turnaround or cut-loss story"),
      leap: b("从“管一段流程”到“对一块业务的结果负责”", "From owning a process to owning a line's results"),
    },
    op4: {
      focus: b("管多条线或多个区域、定策略与考核口径、跨部门推得动事", "Runs multiple lines or regions, sets strategy and metrics, moves other teams"),
      leap: b("从“一块业务”到“多条线并行”，从执行到定规则", "From one line to several, from executing to setting the rules"),
    },
    op5: {
      focus: b("对整个盘子负责、能在增长与成本之间拍板、搭得起团队", "Owns the whole book, calls growth-versus-cost, builds the org"),
      leap: b("从“多条线”到“整体盈亏与组织”", "From several lines to the whole P&L and organization"),
    },
    ic2: { focus: b("独立操盘一个运营动作、把活动/内容跑出数据、复盘迭代", "Owns an ops motion, drives numbers, reviews and iterates") },
    ic3: { focus: b("从“执行活动”到“设计增长/运营机制”、数据驱动的策略闭环", "From running campaigns to designing growth mechanisms, data-driven loops") },
    ic4: { focus: b("跨业务的运营策略与资源统筹、把运营做成可复用的方法", "Cross-business ops strategy, turning ops into repeatable systems") },
  },
  data: {
    ic3: { focus: b("指标体系设计、因果与实验、把分析结论变成业务决策", "Metric systems, causal inference and experiments, analysis-to-decision") },
  },
  design: {
    ic3: { focus: b("系统化设计与体验度量、跨端一致性、用设计推动产品决策", "Design systems and experience metrics, cross-platform consistency, design-led influence") },
  },
  mktg: {
    ic2: { focus: b("独立跑一个渠道 / 活动的投放与转化、会看漏斗复盘", "Runs a channel or campaign, reads the funnel and iterates") },
    ic3: { focus: b("从单点投放到搭增长 / 品牌策略、跨渠道预算分配与 ROI 负责", "From tactics to growth/brand strategy, owns budget allocation and ROI") },
    ic4: { focus: b("跨业务的市场策略与品牌资产、带团队做规模化增长", "Cross-business marketing strategy, brand equity, scaled growth") },
  },
  sales: {
    ic2: { focus: b("独立走完线索到签约、讲得清打法与客户异议处理", "Owns lead-to-close, articulates the play and handles objections") },
    ic3: { focus: b("啃下大客户 / 复杂单、搭销售打法、管好 pipeline", "Lands key/complex accounts, builds the playbook and pipeline") },
    ic4: { focus: b("带团队背规模化营收、渠道与生态策略", "Leads a team to scaled revenue, channel and ecosystem strategy") },
  },
  /* ---- 游戏主战场 ---- */
  "game-eng": {
    ic2: { focus: b("独立实现一个玩法 / 系统模块、性能与内存意识、能定位崩溃", "Owns a gameplay/system module, perf/memory sense, crash debugging") },
    ic3: { focus: b("客户端或服务端架构、同步 / 性能 / 热更方案、带小组、立规范", "Client/server architecture, sync/perf/hotfix, leads a squad and standards") },
    ic4: { focus: b("引擎 / 框架级技术方向、跨端跨项目复用、攻最难的性能与稳定", "Engine/framework direction, cross-project reuse, hardest perf/stability") },
  },
  "game-design": {
    ic2: { focus: b("独立产出一个系统 / 关卡 / 数值方案并上线调优", "Owns a system/level/numbers design and tunes it live") },
    ic3: { focus: b("定义玩法核心体验、数值经济体系、跨模块统筹与验证", "Defines the core loop, the economy, cross-system coherence") },
  },
  "game-pub": {
    ic2: { focus: b("独立操盘一次版本 / 活动上线、买量或运营数据出结果", "Runs a version/event launch, drives UA or ops numbers") },
    ic3: { focus: b("定义一款产品的发行 / 运营策略、长线数据与商业化闭环、出海打法", "Owns a title's publishing/ops strategy, LTV loop, going-global play") },
  },
  "game-pm": {
    ic3: { focus: b("定义产品方向与立项、统筹研发发行节奏、对留存与流水负责", "Owns product direction and production, retention and revenue") },
  },
  /* ---- 金融主战场（金融 track，focus 覆盖、leap 沿用 fin 兜底）---- */
  "sec-ibd": {
    fin1: { focus: b("建模估值的准确与速度、行业与公司基本面、材料的严谨", "Modeling/valuation accuracy and speed, fundamentals, deck rigor") },
    fin2: { focus: b("复核分析师产出、把控交易执行细节、协调律所与财务等多方", "QCs junior work, drives execution detail, coordinates counsel/accounting") },
    fin3: { focus: b("独立推进项目全流程与客户沟通、判断交易可行性与节奏", "Runs deals end-to-end, client comms, judges feasibility and tempo") },
  },
  "sec-research": {
    fin1: { focus: b("数据与模型基本功、读懂财报与产业链、勤奋度", "Data/model fundamentals, reads filings and value chains, diligence") },
    fin2: { focus: b("独立覆盖公司、出有观点的研报、路演讲清逻辑", "Covers names solo, opinionated notes, clear roadshow logic") },
    fin3: { focus: b("定义行业框架与核心假设、市场影响力、前瞻判断", "Sets the sector framework and key calls, market influence, foresight") },
  },
  "buy-side": {
    fin2: { focus: b("独立覆盖并给出买卖建议、对组合贡献与回撤负责的意识", "Covers names with buy/sell calls, portfolio contribution and drawdown sense") },
    fin3: { focus: b("形成可复制的投资框架、跨行业配置观点、对业绩负责", "A repeatable investing framework, allocation views, owns P&L") },
    fin4: { focus: b("管理组合 / 产品、募资与投资人沟通、长期业绩记录", "Manages a book/fund, IR and fundraising, long-run track record") },
  },

  /* ---- 2026.07.31 覆盖度审计补：下面八条轨原来一条说明都没有 ----
     解析顺序是 track → family → specKey，而这几条轨在表里根本没有条目，于是走这些
     阶梯的岗位（专业技术职称、医护、教师、公职、银行分支、咨询、律师、审计）在界面上
     一级说明都拿不到——1176 个岗位属于这种情况，「同岗不同级要求不同」在非互联网行业
     等于没有落地。 */
  title: {
    ti1: { focus: b("专业基础与规范意识：图纸、标准、规程照着做得对；讲清项目里自己动手的那部分", "Fundamentals and standards discipline; can explain the part actually done by hand") },
    ti2: {
      focus: b("独立担一个专业模块：会查规范、会算、会试，讲得出一个自己定的技术方案和依据", "Owns a module: reads codes, calculates, tests; can defend a chosen approach"),
      leap: b("从“照标准做”跃迁到“方案自己定并说得出依据”", "From working to standard to choosing the approach and justifying it"),
    },
    ti3: {
      focus: b("复杂项目的技术负责与疑难处置、审图与带徒；主持过什么、拿过什么成果", "Technical lead on complex projects, troubleshooting, reviews and mentoring; what was led and produced"),
      leap: b("从“负责一个模块”到“主持整个专业与解决别人解决不了的问题”", "From a module to owning the discipline and the problems others can't solve"),
    },
    ti4: {
      focus: b("关键技术攻关与技术路线判断、参与标准制定、成果的行业分量", "Breakthrough work and technology-path calls, standards work, industry weight of results"),
      leap: b("影响力从“一家单位”到“行业”", "Impact from one organization to the field"),
    },
  },
  health: {
    he1: { focus: b("基本功与规范操作：病历、交接、常规处置；在上级指导下的判断边界清楚", "Fundamentals and protocol: records, handover, routine care; knows the limits of own judgment") },
    he2: {
      focus: b("独立门诊与处置、常见病诊疗把握；讲得清一个自己处理的疑难病例与依据", "Independent clinic and treatment; can walk through a difficult case and the reasoning"),
      leap: b("从“上级看着做”到“独立担诊疗责任”", "From supervised to carrying clinical responsibility"),
    },
    he3: {
      focus: b("疑难病例与技术骨干、专科方向、带教与临床研究", "Difficult cases and technical anchor, subspecialty direction, teaching and research"),
      leap: b("从“把常见病看好”到“接别人接不下的病例并带人”", "From routine competence to taking referrals and developing others"),
    },
    he4: {
      focus: b("学科方向与疑难会诊、成果与在同行中的位置", "Department direction, consultations, standing among peers"),
      leap: b("从“个人技术过硬”到“定学科方向”", "From personal skill to setting the department's direction"),
    },
  },
  fininst: {
    fi1: { focus: b("合规操作与业务熟练度：差错率、单据规范、服务与销售意识", "Compliant, fluent operations: error rate, documentation, service and sales instinct") },
    fi2: {
      focus: b("自己的客户与指标、产品配置能力、能识别出风险并按流程上报", "Own book and targets, product fit, spots risk and escalates properly"),
      leap: b("从“把业务办对”到“对一批客户和一组指标负责”", "From processing correctly to owning clients and targets"),
    },
    fi3: {
      focus: b("带团队完成指标、管授权与风险、处理客诉与合规检查", "Leads a team to target, manages authority and risk, handles complaints and audits"),
      leap: b("从“自己的客户”到“一个团队的产能与风险”", "From own clients to a team's output and risk"),
    },
    fi4: {
      focus: b("一个经营单位的盈亏、资产质量与队伍建设；讲得出一次不良处置", "A unit's P&L, asset quality, team building; a real workout story"),
      leap: b("从“带团队”到“对一个经营单位的盈亏负责”", "From leading a team to owning a unit's P&L"),
    },
    fi5: {
      focus: b("区域战略与市场地位、守得住合规底线、能搭班子", "Regional strategy and market position, holds the compliance line, builds the bench"),
      leap: b("从“一个网点”到“一个区域或一条全行业务线”", "From a branch to a region or a firm-wide line"),
    },
  },
  edu: {
    ed1: { focus: b("课堂基本功：教案、板书与作业批改、带班常规立得住", "Classroom fundamentals: lesson plans, delivery, marking, routine management") },
    ed2: {
      focus: b("独立带课与带班、教学效果拿得出数据、家校沟通处理得住", "Teaches and manages a class independently, results, parent communication"),
      leap: b("从“跟着上课”到“独立对一个班的成绩负责”", "From assisting to owning a class's outcomes"),
    },
    ed3: {
      focus: b("教研与课程建设、公开课与带教、课题与教学成果", "Curriculum and pedagogy work, demo lessons, mentoring, research and awards"),
      leap: b("从“教好自己的班”到“建课程、带老师”", "From teaching well to building curriculum and developing teachers"),
    },
    ed4: {
      focus: b("学科建设方向、成果影响力与在同行中的位置", "Sets the subject's direction, influence and standing"),
      leap: b("从“带教研组”到“定学科方向”", "From leading a group to setting the subject's direction"),
    },
  },
  civil: {
    civ1: { focus: b("办文办会的规范与执行力、政策条文熟悉度、材料写得清楚", "Process discipline, familiarity with the rules, clear written work") },
    civ2: {
      focus: b("独立承办与起草、把上级要求落成能执行的方案、协调得动相关单位", "Handles cases and drafts independently, turns directives into workable plans, coordinates"),
      leap: b("从“承办具体事务”到“把一个业务口的事办起来”", "From handling tasks to running a portfolio"),
    },
    civ3: {
      focus: b("主持一个处室、在政策与资源约束下决策、担得住责任", "Runs a division, decides under policy and resource limits, carries accountability"),
      leap: b("从“办事”到“主持一个部门并对结果负责”", "From executing to running a department and owning results"),
    },
    civ4: {
      focus: b("统筹一条战线的施政、平衡多方诉求、把握全局节奏", "Steers a line of governance, balances stakeholders, sets the pace"),
      leap: b("从“一个处室”到“一个厅局或一个领域”", "From a division to a bureau or a whole domain"),
    },
    civ5: {
      focus: b("重大决策拍板、无先例情况下的全局判断", "Makes major calls, judgment without precedent at scale"),
      leap: b("从“一个领域”到“一方或一域的方向”", "From a domain to the direction of a region"),
    },
  },
  consult: {
    cs1: { focus: b("结构化拆问题、桌面研究与建模速度、案例面试里推理讲得出声", "Structures problems, desk research and modeling speed, reasons out loud in case interviews") },
    cs2: {
      focus: b("独立负责一个模块、访谈拿得到东西、假设验证得起来", "Owns a workstream, gets value out of interviews, tests hypotheses"),
      leap: b("从“做分析”到“负责一块内容并对结论负责”", "From analysis to owning a workstream and its conclusions"),
    },
    cs3: {
      focus: b("带项目、管客户预期与团队产出、讲得出一次难缠客户怎么处理", "Runs projects, manages client expectations and team output, a hard-client story"),
      leap: b("从“负责模块”到“带整个项目和客户关系”", "From a workstream to the whole project and the client"),
    },
    cs4: {
      focus: b("承揽与客户关系、拿得出自己的行业观点、带得动多个项目", "Sells work, owns client relationships, has a point of view, runs several projects"),
      leap: b("从“交付项目”到“把活拿进来”", "From delivering to winning the work"),
    },
    cs5: {
      focus: b("卖单能力与行业地位、对合伙人层面的经营负责", "Origination and standing, accountable at partnership level"),
      leap: b("从“带项目”到“对一块业务的经营与人负责”", "From projects to owning a practice and its people"),
    },
  },
  legal: {
    le1: { focus: b("检索、文书与流程扎实、法条与判例熟悉、细节不出错", "Solid research, drafting, process; knows the statutes and cases; no slips") },
    le2: {
      focus: b("独立承办案件、出得了意见书、开庭与谈判撑得住", "Handles matters independently, writes opinions, holds up in hearings and negotiation"),
      leap: b("从“辅助办案”到“独立对案件结果负责”", "From assisting to owning the outcome"),
    },
    le3: {
      focus: b("复杂案件与专业方向、带团队与质量把关", "Complex matters, a specialty, leads and reviews others' work"),
      leap: b("从“办得了案”到“接复杂案子并带人”", "From competence to complex matters and developing others"),
    },
    le4: {
      focus: b("案源与团队、专业口碑与客户信任", "Origination, a team, reputation and client trust"),
      leap: b("从“办案能手”到“自己带客户和团队”", "From practitioner to owning clients and a team"),
    },
  },
  audit: {
    au1: { focus: b("底稿规范、抽样与凭证核对、准则基础扎实", "Working-paper discipline, sampling and vouching, solid standards knowledge") },
    au2: {
      focus: b("独立负责科目、发现问题并跟到底、与客户对得上话", "Owns accounts, finds and follows through on issues, talks to the client"),
      leap: b("从“照底稿做”到“对一个科目的结论负责”", "From filling papers to owning an account's conclusion"),
    },
    au3: {
      focus: b("带项目组、复核底稿、疑难会计判断讲得出依据", "Runs the team, reviews papers, defends difficult accounting judgments"),
      leap: b("从“负责科目”到“带项目并对整套底稿负责”", "From accounts to running the engagement"),
    },
    au4: {
      focus: b("多项目与质量控制、风险客户的取舍、疑难事项定调", "Multiple engagements and quality control, client-risk calls, sets the position"),
      leap: b("从“带一个项目”到“管一批项目的质量与风险”", "From one engagement to a portfolio's quality and risk"),
    },
    au5: {
      focus: b("签字责任与客户关系、对事务所的业务与声誉负责", "Signing responsibility and client relationships, accountable for the practice"),
      leap: b("从“管项目”到“担签字责任并对经营负责”", "From managing engagements to signing and owning the practice"),
    },
  },
};

/** 解析一个岗位在某标准级的面试考察点：track 兜底 → family 覆盖 → specKey 覆盖，
    逐层合并（这样 family 只改 focus 时，仍能保留 track 的 leap）。 */
export function levelNote(
  role: { track: string; familyId: string; specKey?: string },
  stdId: string
): LevelNote | undefined {
  const merged = {
    ...LEVEL_NOTES[role.track]?.[stdId],
    ...LEVEL_NOTES[role.familyId]?.[stdId],
    ...(role.specKey ? LEVEL_NOTES[role.specKey]?.[stdId] : undefined),
  };
  return merged.focus ? (merged as LevelNote) : undefined;
}
