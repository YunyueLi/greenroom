/* ============================================================================
   Levels — 职级纵深 (seniority ladders + cross-company 对标)
   ----------------------------------------------------------------------------
   同一个岗位内部的资历阶梯。世上没有统一的工程师职级矩阵，所以这里学 Levels.fyi
   的三层解耦：
     ① 抽象标准级 (STANDARD_LEVELS) —— 唯一骨架，按行业实际的晋升制度分成十二条
        通道（科技 IC、管理、投行 Title、咨询、事务所、金融机构内部职级、公职、
        职称、医护、教师、法律、综合）。
     ② 公司特定代码 (COMPANY_LEVELS) —— 阿里 P7 / 字节 L3 / Google L5 …，只通过
        std 字段挂靠到抽象级，从不硬编码「P7=L5」。
     ③ 岗位×职级内容 (见 roles.ts 的 family-level 生成) —— 每级"要求完全不同"。

   数据诚实：
   • 公司自己的职级"代码序列"多为官方/半公开事实；把它们放进同一条抽象阶梯做
     跨公司对标，本质是社区经验值，会随市场浮动 —— 一律标 conf:"community"，
     界面统一提示"非官方"。真正的官方制度事实放进 note。
   • 2023–25 国内大厂集体"去 P 化 / 隐藏职级"：新旧代码并存，legacy 存旧代码
     （社区仍用它对标）。
   来源：Levels.fyi SWE Level Framework、Radford Job Architecture、各公司公告、
   脉脉/知乎社区对标（详见 handoff 文档引用）。
   ============================================================================ */

import type { BL } from "./atlas";

export type Track =
  | "ic" // 科技 IC（工程师序列，带大厂对标）
  | "mgmt" // 管理线
  | "finance" // 投行 / 投资 Title 制（分析师 → 董事总经理）
  | "consult" // 咨询公司（分析师 → 顾问 → 项目经理 → 合伙人，up-or-out）
  | "audit" // 会计师事务所 / 财务专业（审计助理 → 经理 → 合伙人）
  | "fininst" // 银行 / 保险 / 券商分支机构的内部职级（客户经理 → 支行行长）
  | "civil" // 公务员 / 事业 / 公职（职级职务并行）
  | "title" // 专业技术职称（工程 / 农业 / 研究：助理 → 中级 → 副高 → 正高）
  | "health" // 医护卫生职称（住院医师 → 主治 → 副主任 → 主任）
  | "edu" // 教师职称（助教 → 讲师 → 副教授 → 教授）
  | "legal" // 法律 / 律师（助理 → 律师 → 资深 → 合伙人）
  | "ops"; // 中性通用（运营 / 销售 / 市场 / 服务，无正式职称）
/** 跨公司对标可信度：官方制度 vs 社区经验对标 */
export type MappingConf = "official" | "community";

const b = (zh: string, en: string): BL => ({ zh, en });

/** 抽象标准级 —— 唯一骨架。所有对标只经 id 中转。 */
export interface StandardLevel {
  id: string; // "ic3" / "m4" / "fin3"
  track: Track;
  ordinal: number; // 通道内排序（1..n）
  name: BL; // 高级 / Senior
  title: BL; // 规范全称：高级工程师 / Senior Engineer
  yoe: string; // 参考年限区间（仅参考）
  terminal?: boolean; // 职业终点级（多数人稳定归宿，无 up-or-out）
  rarity?: BL; // 稀缺度提示（Staff+ 占比等）
  /** 五维区分中最能定义该级的四维（YOE 单列在 yoe） */
  scope: BL;
  autonomy: BL;
  ambiguity: BL;
  impact: BL;
  radford?: string; // 对接行业标准框架 P3 / M4
  archetypes?: BL[]; // Staff+ 的角色原型（Will Larson）
}

/** 公司特定职级代码 → 抽象级映射 */
export interface CompanyLevel {
  company: string; // → Company.id
  code: string; // 现行代码 P7 / L5 / E5 / 63–64
  legacy?: string; // 旧代码（阿里 P7 段的旧 P、字节 2-2）
  std: string; // → StandardLevel.id
  conf: MappingConf;
  note?: BL; // 官方事实 / 特例提示（Amazon 错位、P8 天花板…）
}

export interface Company {
  id: string;
  name: BL;
  region: "cn" | "us";
  /** 该公司职级用哪条抽象通道对标（互联网大厂走 ic） */
  track: Track;
  /** 全公司级别的口径提示（去 P 化、隐藏职级…） */
  note?: BL;
}

/* ============================================================================
   ① 抽象标准级
   ============================================================================ */

/** IC（个人贡献者）线 —— 七级。Senior(ic3) 是职业终点级。 */
export const IC_LEVELS: StandardLevel[] = [
  {
    id: "ic1", track: "ic", ordinal: 1,
    name: b("初级", "Junior"), title: b("初级工程师", "Junior Engineer"), yoe: "0–2", radford: "P1",
    scope: b("分配到的单个子任务", "A single assigned task"),
    autonomy: b("需要较多指导，产出要有人复核", "Needs guidance; output is reviewed"),
    ambiguity: b("需求明确，照着实现", "Requirements are given; execute"),
    impact: b("完成分配到的工作", "Completes the work assigned"),
  },
  {
    id: "ic2", track: "ic", ordinal: 2,
    name: b("中级", "Mid"), title: b("工程师", "Engineer"), yoe: "2–5", radford: "P2",
    scope: b("一个完整的功能或组件", "A complete feature or component"),
    autonomy: b("中低复杂度的任务可独立交付", "Delivers moderate work independently"),
    ambiguity: b("方案由自己设计", "Designs the approach"),
    impact: b("端到端交付完整功能", "Ships complete features end-to-end"),
  },
  {
    id: "ic3", track: "ic", ordinal: 3, terminal: true,
    name: b("高级", "Senior"), title: b("高级工程师", "Senior Engineer"), yoe: "5–9", radford: "P3",
    scope: b("一块业务 / 一个小团队的方向", "A domain, or a small team's direction"),
    autonomy: b("自己定义任务，带小团队，做评审也带人", "Defines tasks; leads a small group, reviews, mentors"),
    ambiguity: b("模糊问题的边界由自己厘清", "Frames ambiguous problems"),
    impact: b("让一个系统或团队整体更强", "Levels up a whole system or team"),
    rarity: b("多数人的稳定终点级，没有晋升时限压力", "The terminal level for most — no up-or-out pressure"),
  },
  {
    id: "ic4", track: "ic", ordinal: 4,
    name: b("资深", "Staff"), title: b("资深工程师", "Staff Engineer"), yoe: "8–13", radford: "P4",
    scope: b("跨 3–5 个团队", "Across 3–5 teams"),
    autonomy: b("自己定义“该解决什么问题”", "Defines what problems are worth solving"),
    ambiguity: b("问题本身由自己发现", "Discovers the problems"),
    impact: b("让多个团队一起更高效，靠的是杠杆，不是亲力亲为", "Multiplies many teams; leverage over doing it yourself"),
    rarity: b("通常占同岗位不到 10%", "Typically <10% at this level"),
    archetypes: [b("技术负责人", "Tech Lead"), b("架构师", "Architect"), b("攻坚者", "Solver"), b("高管副手", "Right Hand")],
  },
  {
    id: "ic5", track: "ic", ordinal: 5,
    name: b("专家", "Senior Staff"), title: b("高级专家", "Senior Staff Engineer"), yoe: "12–16", radford: "P5",
    scope: b("一个部门 / 一条大产品线", "A department or major product line"),
    autonomy: b("设定多团队的策略方向", "Sets multi-team strategy"),
    ambiguity: b("在目标冲突下做取舍", "Trades off under conflicting goals"),
    impact: b("影响业务与整体策略", "Shapes business and overall strategy"),
  },
  {
    id: "ic6", track: "ic", ordinal: 6,
    name: b("首席专家", "Principal"), title: b("首席工程师", "Principal Engineer"), yoe: "15–20", radford: "P6",
    scope: b("整个事业部 / 跨部门", "A business unit, across orgs"),
    autonomy: b("设定组织级方向", "Sets organizational direction"),
    ambiguity: b("在无先例的情况下决策", "Decides without precedent"),
    impact: b("影响公司级的决策", "Drives company-level decisions"),
  },
  {
    id: "ic7", track: "ic", ordinal: 7,
    name: b("研究员", "Fellow"), title: b("杰出工程师 / 院士", "Distinguished Engineer / Fellow"), yoe: "18+",
    scope: b("全公司乃至整个行业", "Company-wide, even the industry"),
    autonomy: b("完全自主，被行业征询", "Fully autonomous; an authority the field consults"),
    ambiguity: b("定义行业级的问题", "Defines industry-level problems"),
    impact: b("影响一个领域的走向", "Shapes the direction of a field"),
    rarity: b("公司自定，全公司往往个位数", "Company-defined; often single digits company-wide"),
  },
];

/** 管理线 —— 与 IC 线在同一级带上薪酬对等，Senior 以上双线可横跳。 */
export const MGMT_LEVELS: StandardLevel[] = [
  {
    id: "m1", track: "mgmt", ordinal: 1, radford: "M1",
    name: b("主管", "Team Lead"), title: b("团队主管", "Team Lead"), yoe: "≈ 高级+",
    scope: b("3–8 名个人贡献者", "3–8 individual contributors"),
    autonomy: b("带执行，兼顾自己动手", "Leads execution, still hands-on"),
    ambiguity: b("把团队目标拆成可执行任务", "Breaks team goals into work"),
    impact: b("一个小团队的交付", "A small team's delivery"),
  },
  {
    id: "m2", track: "mgmt", ordinal: 2, radford: "M2",
    name: b("经理", "Manager"), title: b("团队经理", "Engineering Manager"), yoe: "≈ 资深",
    scope: b("一个完整团队", "A full team"),
    autonomy: b("对团队的目标、绩效与人负责", "Owns the team's goals, performance, people"),
    ambiguity: b("平衡业务优先级与团队健康", "Balances priorities and team health"),
    impact: b("一个团队的产出与成长", "A team's output and growth"),
  },
  {
    id: "m3", track: "mgmt", ordinal: 3, radford: "M3",
    name: b("高级经理", "Senior Manager"), title: b("高级经理", "Senior Manager"), yoe: "—",
    scope: b("管理多个经理或一个大团队", "Manages managers or a large team"),
    autonomy: b("设定跨团队的执行节奏", "Sets cross-team execution"),
    ambiguity: b("在多目标间统筹资源", "Coordinates across competing goals"),
    impact: b("一个中型组织的交付", "A mid-size org's delivery"),
  },
  {
    id: "m4", track: "mgmt", ordinal: 4, radford: "M4",
    name: b("总监", "Director"), title: b("总监", "Director"), yoe: "—",
    scope: b("一个组织（30–100+ 人）", "An org of 30–100+"),
    autonomy: b("对一个职能/业务的结果负责", "Owns a function or business outcome"),
    ambiguity: b("定义组织该做什么", "Defines what the org should do"),
    impact: b("一个业务方向", "A business direction"),
  },
  {
    id: "m5", track: "mgmt", ordinal: 5, radford: "M5",
    name: b("高级总监", "Senior Director"), title: b("高级总监", "Senior Director"), yoe: "—",
    scope: b("多个组织", "Multiple orgs"),
    autonomy: b("设定跨组织战略", "Sets cross-org strategy"),
    ambiguity: b("长周期、模糊目标下决策", "Long-horizon, ambiguous bets"),
    impact: b("多条业务线", "Several business lines"),
  },
  {
    id: "m6", track: "mgmt", ordinal: 6, radford: "M6",
    name: b("副总裁", "VP"), title: b("副总裁", "Vice President"), yoe: "—",
    scope: b("一条业务线（数百人）", "A business line (hundreds)"),
    autonomy: b("对一条线的成败负责", "Owns a line's success"),
    ambiguity: b("在公司战略层面取舍", "Trades off at company strategy level"),
    impact: b("公司一条主线的结果", "A company's major line"),
  },
  {
    id: "m7", track: "mgmt", ordinal: 7,
    name: b("高级副总裁", "SVP → CTO"), title: b("高级副总裁 / CTO", "SVP / EVP / CTO"), yoe: "—",
    scope: b("全公司职能", "The whole function, company-wide"),
    autonomy: b("公司级最高负责人之一", "Among the company's top owners"),
    ambiguity: b("定义公司方向", "Defines company direction"),
    impact: b("公司存续级决策", "Company-defining decisions"),
  },
];

/** 投行 / 投资线 —— Title 制，与 IC 逻辑不同：up-or-out 更强、薪酬阶梯更陡。
    以投行五级为脊，兼容买方、券商研究、量化、PE·VC 的等价 Title。
    只给真在这套 Title 里的岗位用：投行、卖方研究、买方投研、量化、投资类岗位。
    银行网点、保险、事务所、咨询各有自己的一套，见下面三条。 */
export const FINANCE_LEVELS: StandardLevel[] = [
  {
    id: "fin1", track: "finance", ordinal: 1,
    name: b("分析师", "Analyst"), title: b("分析师", "Analyst"), yoe: "0–3",
    scope: b("执行层：建模、材料、行业与公司研究", "Execution: modeling, decks, research"),
    autonomy: b("交付物在经理手里过一道再出手", "Deliverables go through an Associate before they ship"),
    ambiguity: b("任务边界清晰", "Well-scoped tasks"),
    impact: b("一个项目的底稿与分析", "A deal's underlying work"),
  },
  {
    id: "fin2", track: "finance", ordinal: 2,
    name: b("经理", "Associate"), title: b("经理 / Associate", "Associate"), yoe: "3–6",
    scope: b("复核分析师的活儿，协调法务财务，做复杂建模", "Reviews analyst work, coordinates legal and finance, builds the complex models"),
    autonomy: b("独立管理交付物质量", "Owns deliverable quality"),
    ambiguity: b("把董事总经理的意图落成能执行的方案", "Turns partner intent into an executable plan"),
    impact: b("一个项目的执行质量", "A deal's execution quality"),
  },
  {
    id: "fin3", track: "finance", ordinal: 3,
    name: b("副总裁", "VP"), title: b("副总裁", "Vice President"), yoe: "6–10",
    scope: b("项目管理、承上启下、客户对接", "Deal management, client-facing"),
    autonomy: b("独立推进项目全流程", "Runs deals end-to-end"),
    ambiguity: b("协调多方、把控节奏", "Coordinates parties, controls tempo"),
    impact: b("项目能否顺利交割", "Whether deals close"),
  },
  {
    id: "fin4", track: "finance", ordinal: 4,
    name: b("董事 / 总监", "Director & Principal"), title: b("执行董事 / 董事 / Principal", "Executive Director / Principal"), yoe: "10–15",
    scope: b("开始直接面对客户，揽项目、在投委会有分量", "Semi-client-facing; brings in deals, has a voice on the IC"),
    autonomy: b("独立带客户关系与部分获客", "Owns relationships and some origination"),
    ambiguity: b("判断哪些机会值得投入", "Judges which opportunities to chase"),
    impact: b("部分收入与项目来源", "Part of revenue and pipeline"),
  },
  {
    id: "fin5", track: "finance", ordinal: 5,
    name: b("董事总经理", "MD & Partner"), title: b("董事总经理 / 合伙人", "Managing Director / Partner"), yoe: "15+",
    scope: b("拉单、客户关系，背收入指标与业绩分成", "Origination, relationships, a revenue number and a share of the carry"),
    autonomy: b("对一块业务的收入负责", "Owns a book of business"),
    ambiguity: b("在市场层面下注", "Bets at the market level"),
    impact: b("直接决定机构收入", "Directly drives the firm's revenue"),
  },
];

/** 咨询公司 —— 分析师 → 顾问 → 项目经理 → 副合伙人 → 合伙人。
    与投行同为 up-or-out，但每一级的活儿不一样：投行按项目分工，咨询按工作模块分工，
    往上是「能不能自己带客户、能不能自己揽活」。 */
export const CONSULT_LEVELS: StandardLevel[] = [
  {
    id: "cs1", track: "consult", ordinal: 1,
    name: b("分析师", "Analyst"), title: b("咨询分析师", "Business Analyst"), yoe: "0–2",
    scope: b("执行层：取数、建模、访谈记录与材料", "Execution: data, models, interview notes, decks"),
    autonomy: b("在项目经理指导下完成分到的模块", "Delivers an assigned module under the EM"),
    ambiguity: b("任务边界清晰", "Well-scoped tasks"),
    impact: b("一个分析模块的质量", "The quality of one analysis module"),
  },
  {
    id: "cs2", track: "consult", ordinal: 2,
    name: b("顾问", "Consultant"), title: b("咨询顾问", "Consultant"), yoe: "2–4",
    scope: b("独立负责一个工作模块", "Owns a workstream"),
    autonomy: b("自己拆解模块，直接面对客户中层", "Structures the workstream; faces client managers"),
    ambiguity: b("把一个问题拆成能做的分析", "Turns a question into analysis that can be run"),
    impact: b("一条工作流的结论", "A workstream's conclusion"),
  },
  {
    id: "cs3", track: "consult", ordinal: 3,
    name: b("项目经理", "Engagement Manager"), title: b("项目经理", "Engagement Manager"), yoe: "4–7",
    scope: b("一个项目的日常管理与客户对接", "A project's day-to-day and client contact"),
    autonomy: b("独立带团队跑完整个项目", "Runs a project end-to-end with a team"),
    ambiguity: b("把客户模糊的诉求变成项目结构", "Turns a vague ask into a project structure"),
    impact: b("一个项目的交付质量", "A project's delivery"),
  },
  {
    id: "cs4", track: "consult", ordinal: 4,
    name: b("副合伙人 / 总监", "Associate Partner"), title: b("副合伙人 / 董事", "Associate Partner / Principal"), yoe: "7–11",
    scope: b("多个项目与一条客户关系", "Several projects and a client relationship"),
    autonomy: b("独立带客户关系，参与售前", "Owns relationships; joins pursuits"),
    ambiguity: b("判断哪些机会值得投人投时间", "Judges which pursuits are worth the team's time"),
    impact: b("部分收入与项目来源", "Part of revenue and pipeline"),
  },
  {
    id: "cs5", track: "consult", ordinal: 5,
    name: b("合伙人", "Partner"), title: b("合伙人", "Partner"), yoe: "11+",
    scope: b("一块业务和自己的客户组合", "A practice and a book of clients"),
    autonomy: b("对收入与团队负全责", "Owns revenue and the team"),
    ambiguity: b("在市场层面下注", "Bets at the market level"),
    impact: b("直接决定公司收入", "Directly drives firm revenue"),
  },
];

/** 会计师事务所 / 财务专业 —— 审计助理 → 高级审计员 → 经理 → 高级经理 → 合伙人。
    与投行、咨询的区别在签字责任：往上不只是揽活，还要为出去的报告担责。
    多数人在经理这一级离开去甲方，所以经理是稳定归宿而不是中转站。 */
export const AUDIT_LEVELS: StandardLevel[] = [
  {
    id: "au1", track: "audit", ordinal: 1,
    name: b("审计助理", "Associate"), title: b("审计助理 / 助理会计师", "Audit Associate"), yoe: "0–2",
    scope: b("执行层：抽凭、底稿、函证", "Execution: sampling, workpapers, confirmations"),
    autonomy: b("在项目负责人指导下做底稿", "Prepares workpapers under supervision"),
    ambiguity: b("任务边界清晰", "Well-scoped tasks"),
    impact: b("一个科目的底稿质量", "One account's workpapers"),
  },
  {
    id: "au2", track: "audit", ordinal: 2,
    name: b("高级审计员", "Senior Associate"), title: b("高级审计员 / 高级顾问", "Senior Associate"), yoe: "2–5",
    scope: b("带新人做完一组科目", "Runs a set of accounts with juniors"),
    autonomy: b("独立完成现场执行", "Owns the fieldwork"),
    ambiguity: b("判断异常该追到哪一步", "Decides how far to chase an anomaly"),
    impact: b("一段现场工作的质量", "The quality of a field engagement"),
  },
  {
    id: "au3", track: "audit", ordinal: 3, terminal: true,
    name: b("经理", "Manager"), title: b("审计经理 / 项目经理", "Audit Manager"), yoe: "5–8",
    scope: b("一个客户的项目管理与复核", "Manages and reviews a client engagement"),
    autonomy: b("独立对客户与出报告负责", "Owns the client and the report"),
    ambiguity: b("在准则与客户诉求之间取舍", "Balances the standards against what the client wants"),
    impact: b("一份报告能不能签发", "Whether a report can be issued"),
    rarity: b("很多人在这一级转去甲方财务，是稳定归宿", "Many move to industry finance from here — a settled level"),
  },
  {
    id: "au4", track: "audit", ordinal: 4,
    name: b("高级经理", "Senior Manager"), title: b("高级经理", "Senior Manager"), yoe: "8–12",
    scope: b("多个客户与团队排班", "Several clients and staffing"),
    autonomy: b("独立带客户关系与团队", "Owns relationships and the team"),
    ambiguity: b("判断哪些业务该接、哪些该推", "Judges which engagements to take and which to decline"),
    impact: b("一组客户的收入与风险", "Revenue and risk across a client group"),
  },
  {
    id: "au5", track: "audit", ordinal: 5,
    name: b("合伙人", "Partner"), title: b("合伙人 / 签字合伙人", "Partner"), yoe: "12+",
    scope: b("一块业务，带签字责任", "A practice, with signing responsibility"),
    autonomy: b("对收入与执业风险负全责", "Owns revenue and professional risk"),
    ambiguity: b("在市场与执业风险之间下注", "Bets between market and professional risk"),
    impact: b("签字即担责，直接决定所里收入", "Signs the opinion; drives the firm's revenue"),
  },
];

/** 银行 / 保险 / 券商分支机构 —— 内部职级制，不是 Title 制。
    这条线的往上走是「带的人更多、经营单位更大」，不是「Title 更高」；
    多数人稳定在主办 / 高级客户经理这一级，管理岗有职数、要竞聘。 */
export const FININST_LEVELS: StandardLevel[] = [
  {
    id: "fi1", track: "fininst", ordinal: 1,
    name: b("客户经理 / 专员", "Officer"), title: b("客户经理 / 业务专员", "Relationship Officer"), yoe: "0–3",
    scope: b("一线执行：维护客户、办单笔业务、管台账", "Front line: clients, single transactions, records"),
    autonomy: b("按流程办，超权限就上报", "Works to procedure; escalates past their limit"),
    ambiguity: b("规则和权限都写得很清楚", "Rules and limits are spelled out"),
    impact: b("自己手上的客户与业务量", "Their own clients and volume"),
  },
  {
    id: "fi2", track: "fininst", ordinal: 2, terminal: true,
    name: b("高级客户经理 / 主办", "Senior Officer"), title: b("高级客户经理 / 主办", "Senior Relationship Manager"), yoe: "3–7",
    scope: b("主办一批客户或一块业务", "Leads a client book or a business line"),
    autonomy: b("独立出方案，带新人", "Structures deals; coaches juniors"),
    ambiguity: b("在合规与业务之间找得出方案", "Finds a way through between compliance and the deal"),
    impact: b("一批客户的存量与增量", "A book's balance and its growth"),
    rarity: b("多数人的稳定归宿，管理岗要另外竞聘", "Where most settle — management posts are competed for separately"),
  },
  {
    id: "fi3", track: "fininst", ordinal: 3,
    name: b("团队主管", "Team Head"), title: b("团队主管 / 支行副行长", "Team Head / Deputy Branch Manager"), yoe: "7–12",
    scope: b("一个团队，或一个网点的一块业务", "A team, or one line at a branch"),
    autonomy: b("分配指标与资源", "Allocates targets and resources"),
    ambiguity: b("在指标压力下排优先级", "Prioritizes under target pressure"),
    impact: b("一个团队的完成率", "A team's attainment"),
  },
  {
    id: "fi4", track: "fininst", ordinal: 4,
    name: b("支行行长 / 部门负责人", "Branch Manager"), title: b("支行行长 / 总部部门负责人", "Branch Manager / Department Head"), yoe: "12–18",
    scope: b("一家网点，或总部一个部门", "A branch, or a department at HQ"),
    autonomy: b("对一个经营单位负责", "Owns a P&L unit"),
    ambiguity: b("在本地市场与风险之间取舍", "Trades off the local market against risk"),
    impact: b("一个经营单位的盈亏", "A unit's P&L"),
  },
  {
    id: "fi5", track: "fininst", ordinal: 5,
    name: b("分行 / 区域负责人", "Regional Head"), title: b("分行行长 / 区域负责人", "Regional Head"), yoe: "18+",
    scope: b("一个区域，或一条全行业务线", "A region, or a firm-wide line"),
    autonomy: b("对一个区域负全责", "Owns a region outright"),
    ambiguity: b("战略级判断", "Strategy-level judgment"),
    impact: b("一个区域的市场地位", "A region's standing in the market"),
  },
];

/** 公务员 / 事业 / 公职 —— 职务与职级并行。 */
export const CIVIL_LEVELS: StandardLevel[] = [
  { id: "civ1", track: "civil", ordinal: 1, name: b("科员", "Clerk"), title: b("科员 / 办事员", "Clerk / Staff"), yoe: "0–3",
    scope: b("承办具体事务、办文办会", "Handle specific tasks, paperwork, meetings"), autonomy: b("在领导指导下执行", "Executes under direction"), ambiguity: b("按规程与批示办", "Follows rules and instructions"), impact: b("把一项具体工作办妥", "Gets a specific task done") },
  { id: "civ2", track: "civil", ordinal: 2, terminal: true, name: b("主任科员", "Senior Clerk"), title: b("一级 / 二级主任科员", "Principal Staff Member"), yoe: "3–10",
    scope: b("牵头一个业务口 / 科室事务", "Owns a portfolio or section"), autonomy: b("独立承办、起草方案", "Handles cases and drafts plans independently"), ambiguity: b("把上级要求落实成可执行方案", "Turns directives into workable plans"), impact: b("一个业务口的运转", "How a function runs"),
    rarity: b("多数基层公务员的稳定归宿（职级并行下靠年限考核提升待遇）", "Where most civil servants settle — rank-based pay progression") },
  { id: "civ3", track: "civil", ordinal: 3, name: b("县处级", "Division Head"), title: b("处长 / 县处级", "Division Director"), yoe: "10–20",
    scope: b("一个处室 / 一条线", "A division or a line of work"), autonomy: b("主持一个部门的工作", "Runs a department"), ambiguity: b("在政策与资源约束下决策", "Decides under policy and resource limits"), impact: b("一个部门的施政结果", "A department's outcomes") },
  { id: "civ4", track: "civil", ordinal: 4, name: b("厅局级", "Bureau Head"), title: b("厅长 / 局长", "Bureau Director"), yoe: "20–30",
    scope: b("一个厅局 / 一个领域", "A bureau or a whole domain"), autonomy: b("统筹一条战线的施政", "Steers a line of governance"), ambiguity: b("平衡多方诉求与全局", "Balances stakeholders and the whole"), impact: b("一个地区 / 领域的治理", "Governance of a region or domain") },
  { id: "civ5", track: "civil", ordinal: 5, name: b("省部级+", "Provincial & Ministerial"), title: b("省部级及以上", "Provincial / Ministerial+"), yoe: "30+",
    scope: b("一个省 / 一个部委", "A province or ministry"), autonomy: b("重大决策拍板", "Makes major calls"), ambiguity: b("无先例的全局判断", "Judgment without precedent, at scale"), impact: b("一方或一域的方向", "The direction of a region or field"),
    rarity: b("极少数", "Very few") },
];

/** 专业技术职称 —— 工程 / 农业 / 研究等（助理 → 中级 → 副高 → 正高）。 */
export const TITLE_LEVELS: StandardLevel[] = [
  { id: "ti1", track: "title", ordinal: 1, name: b("助理级", "Assistant"), title: b("助理工程师 / 初级职称", "Assistant Engineer / Junior"), yoe: "0–4",
    scope: b("承担分配到的专业技术任务", "Assigned technical tasks"), autonomy: b("在中高级指导下完成", "Works under senior guidance"), ambiguity: b("任务明确、照标准做", "Clear tasks, to standard"), impact: b("完成分配的技术工作", "Completes assigned technical work") },
  { id: "ti2", track: "title", ordinal: 2, terminal: true, name: b("中级", "Intermediate"), title: b("工程师 / 中级职称", "Engineer / Intermediate"), yoe: "4–10",
    scope: b("独立负责一个专业模块 / 项目", "Owns a module or project"), autonomy: b("独立承担专业技术工作", "Independent technical work"), ambiguity: b("自主设计技术方案", "Designs the technical approach"), impact: b("一个模块 / 项目的技术质量", "A module or project's quality"),
    rarity: b("多数专业技术人员的稳定级", "Where most technical staff settle") },
  { id: "ti3", track: "title", ordinal: 3, name: b("副高级", "Senior"), title: b("高级工程师 / 副高级职称", "Senior Engineer / Associate Senior"), yoe: "10–18",
    scope: b("主持较复杂项目、指导下级", "Leads complex projects, mentors"), autonomy: b("定义技术路线、把关方案", "Sets technical direction, reviews"), ambiguity: b("攻克复杂技术难题", "Cracks hard technical problems"), impact: b("一条产品线 / 专业方向", "A product line or technical direction") },
  { id: "ti4", track: "title", ordinal: 4, name: b("正高级", "Chief"), title: b("正高级工程师 / 教授级高工 / 研究员", "Professor-level Senior Engineer"), yoe: "18+",
    scope: b("本单位 / 本领域技术权威", "An authority in the org or field"), autonomy: b("把握技术方向、领衔攻关", "Owns technical direction, leads breakthroughs"), ambiguity: b("在无先例的情况下定义技术路线", "Defines the path without precedent"), impact: b("一个领域的技术高度", "The technical ceiling of a field"),
    rarity: b("金字塔尖，占比很低", "The tip of the pyramid, a small share") },
];

/** 医护卫生职称 —— 医师 / 护士 / 医技（初级 → 中级 → 副高 → 正高）。 */
export const HEALTH_LEVELS: StandardLevel[] = [
  { id: "he1", track: "health", ordinal: 1, name: b("初级（师 / 士）", "Junior"), title: b("住院医师 / 护士 / 技士", "Resident / Nurse / Technician"), yoe: "0–5",
    scope: b("在上级指导下承担诊疗 / 护理", "Care under supervision"), autonomy: b("需上级把关", "Reviewed by seniors"), ambiguity: b("按规范与医嘱执行", "Follows protocols and orders"), impact: b("具体患者的执行环节", "The hands-on care of patients") },
  { id: "he2", track: "health", ordinal: 2, terminal: true, name: b("中级", "Attending"), title: b("主治医师 / 主管护师 / 技师", "Attending / Charge Nurse"), yoe: "5–12",
    scope: b("独立接诊 / 主管一组患者", "Independently manages a patient load"), autonomy: b("独立诊疗决策", "Makes clinical decisions"), ambiguity: b("处理常见复杂情况", "Handles common complex cases"), impact: b("一组患者的诊疗质量", "The care quality of a caseload"),
    rarity: b("临床一线的中坚与稳定级", "The backbone of frontline care") },
  { id: "he3", track: "health", ordinal: 3, name: b("副高", "Associate Chief"), title: b("副主任医师 / 副主任护师", "Associate Chief Physician"), yoe: "12–20",
    scope: b("处理疑难重症、指导下级", "Handles hard cases, mentors"), autonomy: b("主持科室专业工作", "Leads a specialty's clinical work"), ambiguity: b("疑难病例的判断", "Judgment on difficult cases"), impact: b("一个亚专科的水平", "The level of a sub-specialty") },
  { id: "he4", track: "health", ordinal: 4, name: b("正高", "Chief"), title: b("主任医师 / 主任护师", "Chief Physician"), yoe: "20+",
    scope: b("专科权威、学科建设", "A specialty authority, builds the discipline"), autonomy: b("把握学科方向", "Owns the discipline's direction"), ambiguity: b("疑难罕见病的最终判断", "The final call on rare, hard cases"), impact: b("一个学科的高度", "The ceiling of a discipline"),
    rarity: b("极少数", "Very few") },
];

/** 教师职称 —— 高校 / 中小学（助教 → 讲师 → 副教授 → 教授）。 */
export const EDU_LEVELS: StandardLevel[] = [
  { id: "ed1", track: "edu", ordinal: 1, name: b("助教 / 初级", "Assistant"), title: b("助教 / 三级、二级教师", "Teaching Assistant"), yoe: "0–4",
    scope: b("承担教学任务、协助教研", "Teaches, assists on curriculum"), autonomy: b("在指导下备课授课", "Prepares and teaches under guidance"), ambiguity: b("按大纲教学", "Teaches to the syllabus"), impact: b("一门课 / 一个班的教学", "A course or class") },
  { id: "ed2", track: "edu", ordinal: 2, terminal: true, name: b("讲师 / 一级", "Lecturer"), title: b("讲师 / 一级教师", "Lecturer / First-grade Teacher"), yoe: "4–10",
    scope: b("独立承担课程与教研", "Owns courses and curriculum work"), autonomy: b("独立设计课程与教学", "Designs courses and teaching"), ambiguity: b("因材施教、改进教法", "Adapts and improves pedagogy"), impact: b("一门课程的质量与口碑", "A course's quality and reputation"),
    rarity: b("教师队伍的中坚", "The core of the faculty") },
  { id: "ed3", track: "edu", ordinal: 3, name: b("副教授 / 高级", "Associate Professor"), title: b("副教授 / 高级教师", "Associate Professor"), yoe: "10–18",
    scope: b("领衔课程建设 / 学科教研", "Leads curriculum and discipline work"), autonomy: b("定义教学与研究方向", "Sets teaching and research direction"), ambiguity: b("课程改革与学术攻关", "Reform and academic problems"), impact: b("一个学科的教学科研", "A discipline's teaching and research") },
  { id: "ed4", track: "edu", ordinal: 4, name: b("教授 / 正高", "Professor"), title: b("教授 / 正高级教师", "Professor / Senior Master Teacher"), yoe: "18+",
    scope: b("学科带头人、学术权威", "Discipline lead, academic authority"), autonomy: b("把握学科与人才培养方向", "Owns the discipline and talent direction"), ambiguity: b("开创性研究与育人", "Original research and mentoring"), impact: b("一个学科 / 一批人才", "A discipline and a generation of talent"),
    rarity: b("金字塔尖", "The tip of the pyramid") },
];

/** 法律 / 律师 —— 助理 → 律师 → 资深 → 合伙人。 */
export const LEGAL_LEVELS: StandardLevel[] = [
  { id: "le1", track: "legal", ordinal: 1, name: b("律师助理 / 实习", "Paralegal & Trainee"), title: b("律师助理 / 实习律师", "Paralegal / Trainee Lawyer"), yoe: "0–3",
    scope: b("检索、文书、案头支持", "Research, drafting, case support"), autonomy: b("在律师指导下作业", "Works under a lawyer's direction"), ambiguity: b("任务明确", "Well-scoped tasks"), impact: b("一个案子的案头工作", "The desk work of a case") },
  { id: "le2", track: "legal", ordinal: 2, terminal: true, name: b("律师", "Associate"), title: b("执业律师", "Practicing Lawyer"), yoe: "3–8",
    scope: b("独立承办案件 / 项目", "Owns cases or matters"), autonomy: b("独立出方案、见客户", "Advises and meets clients independently"), ambiguity: b("把法律风险落实成可执行方案", "Turns legal risk into workable plans"), impact: b("一个案子 / 项目的质量", "A case or matter's quality"),
    rarity: b("执业主体", "The bulk of practitioners") },
  { id: "le3", track: "legal", ordinal: 3, name: b("资深律师 / 授薪合伙人", "Senior & Salaried Partner"), title: b("资深律师 / 授薪合伙人", "Senior Associate / Salaried Partner"), yoe: "8–15",
    scope: b("带团队办大案、把控质量", "Leads teams on major matters"), autonomy: b("主导复杂交易与诉讼", "Drives complex deals and litigation"), ambiguity: b("重大疑难的判断与谈判", "Judgment and negotiation on hard matters"), impact: b("一个专业领域的战力", "A practice area's capability") },
  { id: "le4", track: "legal", ordinal: 4, name: b("权益合伙人", "Equity Partner"), title: b("权益合伙人", "Equity Partner"), yoe: "15+",
    scope: b("创收、客户关系、律所经营", "Origination, clients, firm management"), autonomy: b("对一块业务的创收负责", "Owns a book of business"), ambiguity: b("市场层面的判断与拓展", "Market-level judgment and growth"), impact: b("直接决定律所收入", "Directly drives firm revenue"),
    rarity: b("金字塔尖", "The tip of the pyramid") },
];

/** 中性通用 —— 运营 / 销售 / 市场 / 供应链 / 服务等无正式职称的岗位。 */
export const OPS_LEVELS: StandardLevel[] = [
  { id: "op1", track: "ops", ordinal: 1, name: b("初级 / 专员", "Junior"), title: b("专员 / 初级", "Specialist / Junior"), yoe: "0–2",
    scope: b("承担分配到的具体事务", "Assigned tasks"), autonomy: b("在指导下执行", "Executes under guidance"), ambiguity: b("任务明确", "Clear tasks"), impact: b("完成分配的工作", "Completes assigned work") },
  { id: "op2", track: "ops", ordinal: 2, name: b("中级 / 资深专员", "Mid"), title: b("资深专员 / 中级", "Senior Specialist"), yoe: "2–5",
    scope: b("独立负责一块业务 / 一个渠道", "Owns a slice of business or a channel"), autonomy: b("独立交付", "Delivers independently"), ambiguity: b("自主设计打法", "Designs the playbook"), impact: b("一块业务的结果", "The result of a business slice") },
  { id: "op3", track: "ops", ordinal: 3, terminal: true, name: b("高级 / 主管", "Senior & Supervisor"), title: b("高级 / 主管", "Senior / Team Lead"), yoe: "5–9",
    scope: b("一条业务线 / 一个小团队", "A line of business or a small team"), autonomy: b("定目标、带小团队", "Sets goals, leads a small team"), ambiguity: b("把模糊目标拆成打法", "Turns fuzzy goals into plays"), impact: b("一条线的成败", "A line's success or failure"),
    rarity: b("多数人的稳定级", "Where most settle") },
  { id: "op4", track: "ops", ordinal: 4, name: b("资深 / 经理", "Manager"), title: b("经理", "Manager"), yoe: "9–15",
    scope: b("多条线 / 一个部门", "Multiple lines or a department"), autonomy: b("统筹资源与团队", "Marshals resources and teams"), ambiguity: b("在资源约束下取舍", "Trades off under constraints"), impact: b("一个部门的结果", "A department's results") },
  { id: "op5", track: "ops", ordinal: 5, name: b("负责人 / 总监", "Head & Director"), title: b("负责人 / 总监", "Head / Director"), yoe: "15+",
    scope: b("一个业务板块", "A business area"), autonomy: b("对一块业务负全责", "Owns a business end-to-end"), ambiguity: b("方向级判断", "Direction-level judgment"), impact: b("一个板块的成败", "The fate of a business area") },
];

export const STANDARD_LEVELS: StandardLevel[] = [
  ...IC_LEVELS, ...MGMT_LEVELS, ...FINANCE_LEVELS, ...CONSULT_LEVELS, ...AUDIT_LEVELS, ...FININST_LEVELS,
  ...CIVIL_LEVELS, ...TITLE_LEVELS, ...HEALTH_LEVELS, ...EDU_LEVELS, ...LEGAL_LEVELS, ...OPS_LEVELS,
];
export const STD_BY_ID: Record<string, StandardLevel> = Object.fromEntries(
  STANDARD_LEVELS.map((l) => [l.id, l])
);
export const LEVELS_BY_TRACK: Record<Track, StandardLevel[]> = {
  ic: IC_LEVELS,
  mgmt: MGMT_LEVELS,
  finance: FINANCE_LEVELS,
  consult: CONSULT_LEVELS,
  audit: AUDIT_LEVELS,
  fininst: FININST_LEVELS,
  civil: CIVIL_LEVELS,
  title: TITLE_LEVELS,
  health: HEALTH_LEVELS,
  edu: EDU_LEVELS,
  legal: LEGAL_LEVELS,
  ops: OPS_LEVELS,
};

/* ============================================================================
   过了中坚级的「两条路」分叉 —— 按轨道定制，取代写死的「专家 / 业务·BU 负责人」。
   specialistLevelId 存在 → 专业路线可点击跳到该级；缺省 → 两条都是说明。
   finance / mgmt 不设分叉（本身就是一条线性 Title / 管理阶梯）。
   ============================================================================ */
export interface ForkLane { label: BL; dest: BL; desc: BL; }
export interface ForkDef {
  intro: BL;
  specialistLevelId?: string;
  specialist: ForkLane;
  manager: ForkLane;
}
export const TRACK_FORK: Partial<Record<Track, ForkDef>> = {
  ic: {
    intro: b("过了资深，往上是两条能力不同的路，不是谁都走同一个方向。", "Past Staff the path forks into two different kinds of ability — not everyone goes the same way."),
    specialistLevelId: "ic5",
    specialist: { label: b("专业路线", "Specialist"), dest: b("专家 / 领域专家", "Expert"), desc: b("把一个领域做到最懂，靠的是深度。", "Master one domain end-to-end — depth.") },
    manager: { label: b("管理路线", "Management"), dest: b("带团队 → 经理 / 总监 → 业务 / BU 负责人", "Lead → Manager/Director → Business head"), desc: b("扛团队与业务结果，靠的是管理与综合能力，这是另一种成长，不是岗位深度。", "Owning teams and outcomes — a different axis: management, not depth.") },
  },
  title: {
    intro: b("过了中级，往上是两条不同的路。", "Past the mid grade, two different paths open up."),
    specialistLevelId: "ti4",
    specialist: { label: b("专业深耕", "Deep specialist"), dest: b("高级 → 正高级职称（专家 / 总工）", "Senior → Chief title (expert / chief engineer)"), desc: b("把专业做到本领域权威，靠的是技术深度。", "Become the authority in your field — technical depth.") },
    manager: { label: b("技术管理", "Technical management"), dest: b("技术负责人 / 总工 → 部门 / 院所负责人", "Tech lead / chief engineer → dept head"), desc: b("带团队扛项目与技术方向，靠的是管理与统筹。", "Owning teams, projects, and direction — management.") },
  },
  health: {
    intro: b("主治之后，是两条不同的路。", "After the attending grade, two different paths."),
    specialistLevelId: "he4",
    specialist: { label: b("临床 / 专业深耕", "Clinical depth"), dest: b("副主任 → 主任医师（专科权威）", "Associate Chief → Chief Physician"), desc: b("把一个专科做到最精，靠的是临床与学术深度。", "Master a specialty — clinical and academic depth.") },
    manager: { label: b("医疗管理", "Medical management"), dest: b("科主任 → 医务 / 护理部 → 院长", "Dept chief → medical affairs → hospital head"), desc: b("管科室与医院运转，靠的是管理与协调。", "Running departments and the hospital.") },
  },
  edu: {
    intro: b("讲师之后，是两条不同的路。", "After the lecturer grade, two different paths."),
    specialistLevelId: "ed4",
    specialist: { label: b("教学科研深耕", "Teaching & research"), dest: b("副教授 → 教授（学科带头人）", "Associate Professor → Professor"), desc: b("把教学与研究做到学科前沿，靠的是学术深度。", "Push teaching and research to the frontier — depth.") },
    manager: { label: b("教学管理", "Academic management"), dest: b("教研组长 → 系主任 / 校长", "Dept chair → head / principal"), desc: b("管教研与办学，靠的是管理与统筹。", "Running academics and the institution.") },
  },
  legal: {
    intro: b("执业几年后，是两条不同的路。", "A few years into practice, two different paths."),
    specialistLevelId: "le4",
    specialist: { label: b("专业深耕", "Deep specialist"), dest: b("资深专家律师 / 顾问", "Senior expert counsel"), desc: b("把一个专业领域做到最强，靠的是专业深度。", "Become the strongest in a practice area — depth.") },
    manager: { label: b("合伙经营", "Partnership"), dest: b("授薪合伙人 → 权益合伙人 → 管委会", "Salaried → equity partner → management"), desc: b("靠创收、客户与经营，是另一种能力。", "Origination, clients, and running the firm.") },
  },
  ops: {
    intro: b("过了高级，往上是两条不同的路。", "Past the senior grade, two different paths."),
    specialistLevelId: "op5",
    specialist: { label: b("专业深耕", "Deep specialist"), dest: b("资深专家（顾问型）", "Senior expert (advisory)"), desc: b("把一块业务做到最懂，靠的是专业深度。", "Master a business area — depth.") },
    manager: { label: b("带团队", "Management"), dest: b("主管 → 经理 → 部门负责人", "Supervisor → Manager → Dept head"), desc: b("扛团队与业务结果，靠的是管理与综合能力。", "Owning teams and outcomes — management.") },
  },
  fininst: {
    intro: b("做到主办之后，是两条不同的路。管理岗有职数，不是干得好就自然轮到。", "Past the senior-officer grade, two different paths — management posts are limited, not automatic."),
    specialist: { label: b("业务深耕", "Stay in the business"), dest: b("资深客户经理 → 产品专家 / 授信审批人", "Senior RM → product specialist / credit approver"), desc: b("靠客户和专业活着，收入跟着业绩走，不占管理职数。", "Live off clients and expertise; pay follows performance, no management slot needed.") },
    manager: { label: b("管理岗", "Management"), dest: b("团队主管 → 支行行长 → 分行负责人", "Team head → branch manager → regional head"), desc: b("扛团队与经营指标，岗位有职数、要竞聘。", "Own a team and its numbers — the posts are limited and competed for.") },
  },
  civil: {
    intro: b("主任科员之后，是两条不同的晋升逻辑（职务与职级并行）。", "Past senior clerk, two parallel systems (post and rank)."),
    specialist: { label: b("职级（非领导）", "Rank track"), dest: b("一级主任科员 → 调研员 → 巡视员", "Principal → Researcher → Inspector rank"), desc: b("综合管理类职级并行，靠年限与考核提升待遇，不占领导职数。", "Rank-based pay progression by tenure — no leadership slot needed.") },
    manager: { label: b("领导职务", "Leadership post"), dest: b("科长 → 处长 → 厅长", "Section → Division → Bureau chief"), desc: b("领导职务靠岗位空缺与选拔任用，职数有限、竞争上岗。", "Leadership posts are scarce, filled by selection.") },
  },
};

/* 走科技 IC（工程师序列 + 大厂对标）的岗位族——非此则按行业/职能落到领域职级轨。
   fintech 里的支付产品、风控建模、区块链研发都是产品与工程岗，跟着 IC 走。 */
export const TECH_FAMILIES = new Set([
  "eng", "algo", "data", "game-eng", "quant", "fte-eng", "fte-risk", "fte-pay", "fte-data", "fintech",
]);

/** 金融板块内部各族用哪一套职级制度。
    原来整个板块共用投行的分析师→董事总经理，于是零售银行的个人客户经理、保险理赔、
    检测认证的岗位点开都是「副总裁」「董事总经理」，级别说明还写着建模与投委会——
    这些人根本不在那套 Title 里。按各行的真实制度分开：
      finance  投行 / 卖方研究 / 买方投研 / 量化 / 投资类岗位（真的是 Title 制）
      consult  咨询公司（up-or-out，到合伙人）
      audit    会计师事务所与财务专业（有签字责任）
      fininst  银行、保险、券商分支机构的内部职级
      title    检测、计量、认证（走专业技术职称）
    知识产权那几个岗位在族里跟检测混在一起，单独在 roles.ts 上声明 legal。 */
const FIN_FAMILY_TRACK: Record<string, Track> = {
  // 真 Title 制
  "sec-ibd": "finance", "sec-research": "finance", "buy-side": "finance", quant: "finance",
  "egy-market": "finance", "bld-commercial": "finance",
  // 咨询
  "consult-strategy": "consult", "consult-tech": "consult", "consult-ops": "consult",
  // 事务所 / 财务专业
  accounting: "audit", "ps-acct": "audit",
  // 金融机构内部职级
  "bank-retail": "fininst", "bank-corp": "fininst", "bank-markets": "fininst",
  "sec-wealth": "fininst", "fin-ops": "fininst",
  insurance: "fininst", "ins-uw": "fininst", "ins-channel": "fininst", "ins-actuarial": "fininst",
  // 检测 / 认证 / 计量：专业技术职称，跟金融没关系
  "ps-tic": "title",
};

/** 把一个岗位落到正确的职级轨。声明了 mgmt 等具体轨的保留；声明 finance 的按族细分
    （金融板块里并存好几套制度）；默认 ic 的按行业/族归位，真科技岗留 ic（带大厂
    对标），非科技岗落到领域轨（公务员/职称/医护/教育/法律/中性）。 */
export function levelTrackFor(sector: string, familyId: string, declared: Track): Track {
  if (declared === "finance") return FIN_FAMILY_TRACK[familyId] ?? "finance";
  if (declared !== "ic") return declared;
  if (sector === "tech" || TECH_FAMILIES.has(familyId)) return "ic";
  if (sector === "public") {
    if (familyId.startsWith("edu-")) return "edu";
    if (familyId.startsWith("hrs-")) return "ops";
    if (familyId === "pub-ngo") return "ops";
    return "civil";
  }
  if (sector === "health") {
    if (familyId === "hc-ops" || familyId === "pharma-commercial") return "ops";
    if (familyId === "pharma-rd") return "title";
    return "health";
  }
  if (familyId.startsWith("law-")) return "legal";
  if (sector === "industry") {
    if (familyId === "bld-re" || familyId === "log-ops") return "ops";
    return "title";
  }
  if (sector === "finance") return FIN_FAMILY_TRACK[familyId] ?? "fininst";
  if (sector === "consumer") return "ops";
  return "ops";
}

/* ============================================================================
   ② 公司职级
   ============================================================================ */

export const COMPANIES: Company[] = [
  // ---- 中国 ----
  { id: "alibaba", name: b("阿里巴巴", "Alibaba"), region: "cn", track: "ic", note: b("2023 起淘天取消 P 序列对外显示，改 14–28 层数字；P8（28 级）以上不再设职级，改组织任命。", "Since 2023 the P-series is hidden, replaced by levels 14–28; above P8 there are no levels — leadership appointments instead.") },
  { id: "bytedance", name: b("字节跳动", "ByteDance"), region: "cn", track: "ic", note: b("2024–25 由 1-1~5-2 改为 L1–L10，期权归属由 4 年缩短至 3 年。", "Migrated from 1-1…5-2 to L1–L10 in 2024–25; equity vesting cut from 4 to 3 years.") },
  { id: "tencent", name: b("腾讯", "Tencent"), region: "cn", track: "ic", note: b("2019 改为 4–17 共 14 级线性职级；2022 起在企业微信隐藏职级。", "Moved to a linear 4–17 scale in 2019; levels hidden in WeCom since 2022.") },
  { id: "meituan", name: b("美团", "Meituan"), region: "cn", track: "ic" },
  { id: "baidu", name: b("百度", "Baidu"), region: "cn", track: "ic", note: b("民间常以“百度 T6 ≈ 阿里 P7”对标。", "Community anchor: Baidu T6 ≈ Alibaba P7.") },
  { id: "jd", name: b("京东", "JD.com"), region: "cn", track: "ic" },
  { id: "netease", name: b("网易", "NetEase"), region: "cn", track: "ic" },
  { id: "kuaishou", name: b("快手", "Kuaishou"), region: "cn", track: "ic", note: b("2023 把 K/M 双序列并为单序列 E（Excellence），E6–E15。", "Merged its dual tracks into a single E (Excellence) scale in 2023, E6–E15.") },
  { id: "didi", name: b("滴滴", "DiDi"), region: "cn", track: "ic" },
  { id: "xiaomi", name: b("小米", "Xiaomi"), region: "cn", track: "ic" },
  // ---- 海外 ----
  { id: "google", name: b("Google", "Google"), region: "us", track: "ic" },
  { id: "meta", name: b("Meta", "Meta"), region: "us", track: "ic", note: b("up-or-out 只到 E5（Senior），E6 起晋升为可选。", "Up-or-out ends at E5 (Senior); E6+ is optional.") },
  { id: "amazon", name: b("Amazon", "Amazon"), region: "us", track: "ic", note: b("有名的“错位一级”：Amazon L5 只是中级，L6 才≈Google L5。", "Famously offset by one: Amazon L5 is mid; L6 ≈ Google L5.") },
  { id: "apple", name: b("Apple", "Apple"), region: "us", track: "ic", note: b("JD 上不印级别，级别对应的薪资全靠众包推断。", "Levels are not printed on JDs; level-to-pay is crowdsourced.") },
  { id: "microsoft", name: b("Microsoft", "Microsoft"), region: "us", track: "ic" },
  { id: "nvidia", name: b("NVIDIA", "NVIDIA"), region: "us", track: "ic" },
  { id: "netflix", name: b("Netflix", "Netflix"), region: "us", track: "ic", note: b("历史上刻意扁平、只有一个 Senior 级；2024 才引入分级。", "Historically flat with a single Senior level; introduced tiers only in 2024.") },
];
export const COMPANY_BY_ID: Record<string, Company> = Object.fromEntries(
  COMPANIES.map((c) => [c.id, c])
);

/* 公司代码 → 抽象级。跨公司放进同一阶梯是社区经验对标，一律 conf:"community"。
   现行代码放 code，旧代码放 legacy（社区仍用旧代码对标）。 */
export const COMPANY_LEVELS: CompanyLevel[] = [
  // 阿里（旧 P 为社区对标锚点，新数字层级放 note）
  { company: "alibaba", code: "P4–P5", std: "ic1", conf: "community", note: b("新 14–19 层", "new levels 14–19") },
  { company: "alibaba", code: "P6", std: "ic2", conf: "community", note: b("新 20–22 层", "new 20–22") },
  { company: "alibaba", code: "P7", std: "ic3", conf: "community", note: b("技术专家；行业最常用的对标锚点，新 23–25 层", "‘技术专家’, the common anchor; new 23–25") },
  { company: "alibaba", code: "P8", std: "ic4", conf: "community", note: b("高级专家；新 26–28 层，其上改组织任命", "‘高级专家’; new 26–28, nothing above") },
  { company: "alibaba", code: "P9", std: "ic5", conf: "community", note: b("研究员", "‘研究员’") },
  { company: "alibaba", code: "P10", std: "ic6", conf: "community" },
  // 字节（新 L 为主，旧代码放 legacy）
  { company: "bytedance", code: "L1", legacy: "1-1 / 1-2", std: "ic1", conf: "community" },
  { company: "bytedance", code: "L2–L3", legacy: "2-1", std: "ic2", conf: "community" },
  { company: "bytedance", code: "L3", legacy: "2-2", std: "ic3", conf: "community", note: b("旧 2-2 是社区最常引用的 Senior 锚", "old 2-2 is the common Senior anchor") },
  { company: "bytedance", code: "L4", legacy: "3-1", std: "ic4", conf: "community" },
  { company: "bytedance", code: "L5", legacy: "3-2", std: "ic5", conf: "community" },
  { company: "bytedance", code: "L6", legacy: "4-1", std: "ic6", conf: "community" },
  // 腾讯（现行 4–17）
  { company: "tencent", code: "6–8", std: "ic1", conf: "community", note: b("工程师", "Engineer") },
  { company: "tencent", code: "9", std: "ic2", conf: "community" },
  { company: "tencent", code: "10", std: "ic3", conf: "community", note: b("高级工程师", "Senior Engineer") },
  { company: "tencent", code: "11–12", std: "ic4", conf: "community", note: b("专家工程师；T4 段全司稀少", "‘专家’; rare company-wide") },
  { company: "tencent", code: "13", std: "ic5", conf: "community" },
  { company: "tencent", code: "14+", std: "ic6", conf: "community" },
  // 美团
  { company: "meituan", code: "L5–L6", std: "ic1", conf: "community" },
  { company: "meituan", code: "L6–L7", std: "ic2", conf: "community" },
  { company: "meituan", code: "L7–L8", std: "ic3", conf: "community" },
  { company: "meituan", code: "L8–L9", std: "ic4", conf: "community" },
  { company: "meituan", code: "L9–L10", std: "ic5", conf: "community" },
  { company: "meituan", code: "L10+", std: "ic6", conf: "community" },
  // 百度
  { company: "baidu", code: "T4–T5", std: "ic1", conf: "community" },
  { company: "baidu", code: "T5", std: "ic2", conf: "community" },
  { company: "baidu", code: "T6", std: "ic3", conf: "community", note: b("≈ 阿里 P7", "≈ Alibaba P7") },
  { company: "baidu", code: "T7", std: "ic4", conf: "community", note: b("T7 起带团队", "team lead from T7") },
  { company: "baidu", code: "T8", std: "ic5", conf: "community" },
  { company: "baidu", code: "T9+", std: "ic6", conf: "community" },
  // 京东
  { company: "jd", code: "T5–T6", std: "ic1", conf: "community" },
  { company: "jd", code: "T6", std: "ic2", conf: "community" },
  { company: "jd", code: "T7", std: "ic3", conf: "community", note: b("≈ 阿里 P7", "≈ Alibaba P7") },
  { company: "jd", code: "T8", std: "ic4", conf: "community" },
  // 网易
  { company: "netease", code: "P2", std: "ic1", conf: "community" },
  { company: "netease", code: "P3 / P4", std: "ic2", conf: "community" },
  { company: "netease", code: "P5", std: "ic3", conf: "community" },
  { company: "netease", code: "P6", std: "ic4", conf: "community" },
  { company: "netease", code: "P7", std: "ic5", conf: "community" },
  { company: "netease", code: "P8", std: "ic6", conf: "community", note: b("首席科学家", "chief scientist") },
  // 快手（E 序列）
  { company: "kuaishou", code: "E6", std: "ic1", conf: "community" },
  { company: "kuaishou", code: "E7", std: "ic2", conf: "community" },
  { company: "kuaishou", code: "E8", std: "ic3", conf: "community", note: b("≈ 阿里 P7", "≈ Alibaba P7") },
  { company: "kuaishou", code: "E9", std: "ic4", conf: "community" },
  { company: "kuaishou", code: "E10", std: "ic5", conf: "community" },
  { company: "kuaishou", code: "E11+", std: "ic6", conf: "community" },
  // 滴滴
  { company: "didi", code: "D5", std: "ic1", conf: "community" },
  { company: "didi", code: "D6–D7", std: "ic2", conf: "community" },
  { company: "didi", code: "D8", std: "ic3", conf: "community" },
  { company: "didi", code: "D9", std: "ic4", conf: "community" },
  { company: "didi", code: "D10", std: "ic5", conf: "community" },
  { company: "didi", code: "D11", std: "ic6", conf: "community", note: b("杰出工程师", "distinguished") },
  // 小米
  { company: "xiaomi", code: "13–14", std: "ic1", conf: "community" },
  { company: "xiaomi", code: "15", std: "ic2", conf: "community" },
  { company: "xiaomi", code: "16–17", std: "ic3", conf: "community" },
  { company: "xiaomi", code: "18", std: "ic4", conf: "community" },
  { company: "xiaomi", code: "19–20", std: "ic5", conf: "community" },
  { company: "xiaomi", code: "21–22", std: "ic6", conf: "community" },

  // ---- 海外 ----
  // Google
  { company: "google", code: "L3", std: "ic1", conf: "community", note: b("SWE II", "SWE II") },
  { company: "google", code: "L4", std: "ic2", conf: "community", note: b("SWE III", "SWE III") },
  { company: "google", code: "L5", std: "ic3", conf: "community", note: b("Senior，海外对标锚点", "Senior — the overseas anchor") },
  { company: "google", code: "L6", std: "ic4", conf: "community", note: b("Staff", "Staff") },
  { company: "google", code: "L7", std: "ic5", conf: "community" },
  { company: "google", code: "L8", std: "ic6", conf: "community" },
  { company: "google", code: "L9–L11", std: "ic7", conf: "community", note: b("Distinguished / Fellow", "Distinguished / Fellow") },
  // Meta
  { company: "meta", code: "E3", std: "ic1", conf: "community" },
  { company: "meta", code: "E4", std: "ic2", conf: "community" },
  { company: "meta", code: "E5", std: "ic3", conf: "community", note: b("Senior", "Senior") },
  { company: "meta", code: "E6", std: "ic4", conf: "community", note: b("Staff，约 15%", "Staff, ~15%") },
  { company: "meta", code: "E7", std: "ic5", conf: "community" },
  { company: "meta", code: "E8", std: "ic6", conf: "community" },
  { company: "meta", code: "E9 / E10", std: "ic7", conf: "community", note: b("Distinguished / Fellow", "Distinguished / Fellow") },
  // Amazon（错位一级）
  { company: "amazon", code: "L4", std: "ic1", conf: "community", note: b("SDE I", "SDE I") },
  { company: "amazon", code: "L5", std: "ic2", conf: "community", note: b("SDE II 仍是中级，不是资深", "SDE II — still mid, not senior") },
  { company: "amazon", code: "L6", std: "ic3", conf: "community", note: b("SDE III，才≈Google L5", "SDE III; only here ≈ Google L5") },
  { company: "amazon", code: "L7", std: "ic4", conf: "community", note: b("Principal", "Principal") },
  { company: "amazon", code: "L8", std: "ic6", conf: "community", note: b("Senior Principal", "Senior Principal") },
  { company: "amazon", code: "L10 / L11", std: "ic7", conf: "community", note: b("Distinguished", "Distinguished") },
  // Apple
  { company: "apple", code: "ICT2", std: "ic1", conf: "community" },
  { company: "apple", code: "ICT3", std: "ic2", conf: "community" },
  { company: "apple", code: "ICT4", std: "ic3", conf: "community", note: b("Senior", "Senior") },
  { company: "apple", code: "ICT5", std: "ic4", conf: "community" },
  { company: "apple", code: "ICT5 / ICT6", std: "ic5", conf: "community" },
  { company: "apple", code: "ICT6", std: "ic6", conf: "community" },
  // Microsoft
  { company: "microsoft", code: "59–60", std: "ic1", conf: "community", note: b("SDE", "SDE") },
  { company: "microsoft", code: "61–62", std: "ic2", conf: "community", note: b("SDE II", "SDE II") },
  { company: "microsoft", code: "63–64", std: "ic3", conf: "community", note: b("Senior SDE", "Senior SDE") },
  { company: "microsoft", code: "65", std: "ic4", conf: "community", note: b("Principal 起点", "Principal band") },
  { company: "microsoft", code: "66–67", std: "ic5", conf: "community", note: b("Principal", "Principal") },
  { company: "microsoft", code: "67–68", std: "ic6", conf: "community", note: b("Partner", "Partner") },
  { company: "microsoft", code: "70 / 80", std: "ic7", conf: "community", note: b("Distinguished / Technical Fellow", "Distinguished / Technical Fellow") },
  // NVIDIA
  { company: "nvidia", code: "IC1 / IC2", std: "ic1", conf: "community" },
  { company: "nvidia", code: "IC3", std: "ic2", conf: "community" },
  { company: "nvidia", code: "IC4", std: "ic3", conf: "community", note: b("Senior", "Senior") },
  { company: "nvidia", code: "IC5", std: "ic4", conf: "community" },
  { company: "nvidia", code: "IC6", std: "ic5", conf: "community" },
  { company: "nvidia", code: "IC6 / IC7", std: "ic6", conf: "community" },
  { company: "nvidia", code: "IC7 / IC8", std: "ic7", conf: "community" },
  // Netflix（历史扁平）
  { company: "netflix", code: "E1 / E2", std: "ic1", conf: "community" },
  { company: "netflix", code: "Senior", std: "ic3", conf: "community", note: b("历史上唯一的 IC 级，主体在此", "historically the single IC level") },
  { company: "netflix", code: "Staff", std: "ic4", conf: "community" },
  { company: "netflix", code: "Principal", std: "ic6", conf: "community" },
];

/** 按抽象级分组的公司代码 —— 对标表逐行渲染用 */
export const COMPANY_LEVELS_BY_STD: Record<string, CompanyLevel[]> = (() => {
  const m: Record<string, CompanyLevel[]> = {};
  for (const cl of COMPANY_LEVELS) (m[cl.std] ??= []).push(cl);
  return m;
})();
