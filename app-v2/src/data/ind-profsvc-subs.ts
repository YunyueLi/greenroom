import type { Industry } from "./atlas";

/* ============================================================================
   运转图 · 咨询/专业服务 细分子行业（2026.07 按 07.14 拍板三层架构）
   ----------------------------------------------------------------------------
   两张新图：财务/审计/税务（chain，独立复核）、检测认证/知产（chain）。咨询挂
   consulting、人力资源服务挂 hr-services、法律挂 legal。
   ============================================================================ */

/* ---- 财务 / 审计 / 税务 —— 承接到出报告的独立复核链 ---- */
export const accountingFirm: Industry = {
  id: "accounting-firm",
  name: { zh: "财务 / 审计 / 税务", en: "Accounting & audit" },
  archetype: "chain",
  tagline: {
    zh: "会计师事务所靠独立性立身：承接项目、现场审计执行、独立复核、签字出报告，复核和签字是不能走过场的关口；报告质量和口碑回流到承接。",
    en: "An accounting firm lives on independence: win the engagement, perform fieldwork, review independently, sign and issue; review and signature are gates you can't rubber-stamp; report quality loops into new work.",
  },
  frame: "审计执业流程 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：会计师事务所的通例审计执业链", en: "Industry-wide: the generic audit-practice chain" } },
  loop: { from: "report", to: "engage", label: { zh: "报告质量与口碑 → 回流下一年承接", en: "report quality & reputation → next-year engagements" } },
  slots: [
    { id: "engage", label: { zh: "承接立项", en: "Engage" }, note: { zh: "承接、独立性评估与计划", en: "acceptance, independence, planning" } },
    { id: "audit", label: { zh: "审计执行", en: "Fieldwork" }, note: { zh: "现场审计与底稿", en: "fieldwork and workpapers" } },
    { id: "review", label: { zh: "复核审定", en: "Review" }, note: { zh: "项目经理与合伙人复核", en: "manager and partner review" } },
    { id: "report", label: { zh: "签字出报告", en: "Report" }, note: { zh: "签字、出报告与沟通", en: "sign, issue, communicate" } },
  ],
  roles: [
    { id: "acf-manager", name: { zh: "审计经理", en: "Audit Manager" }, title: "Accountants and Auditors", soc: "13-2011", slot: "engage", tier: "senior", turns: { zh: "承接项目、定计划、带团队", en: "Wins work, plans it, leads the team" }, conf: "high",
      interview: { screens: { zh: "风险评估和项目管理", en: "Risk assessment and project management" },
        asks: [{ zh: "客户催着出报告但底稿没做完你怎么办", en: "The client pushes for the report but fieldwork isn't done — now what" }],
        insider: { zh: "强的人按风险分配工时，弱的人平均铺人", en: "Strong ones allocate hours by risk, weak ones spread evenly" } } },
    { id: "acf-auditor", name: { zh: "审计员", en: "Auditor" }, title: "Accountants and Auditors", soc: "13-2011", slot: "audit", tier: "junior", turns: { zh: "把审计程序执行成扎实底稿", en: "Executes procedures into solid workpapers" }, conf: "high",
      interview: { screens: { zh: "审计程序和底稿功底", en: "Audit procedures and workpaper craft" },
        asks: [{ zh: "函证回函异常你怎么处理", en: "A confirmation reply looks off — your handling" }],
        insider: { zh: "强的人对异常穷追到底，弱的人打勾了事", en: "Strong ones chase anomalies down, weak ones just tick the box" } } },
    { id: "acf-tax", name: { zh: "税务顾问", en: "Tax Advisor" }, title: "Tax Examiner / Advisor", soc: "13-2081", slot: "audit", tier: "mid", support: true, turns: { zh: "把税务风险和筹划做清楚", en: "Clarifies tax risk and planning" }, conf: "medium",
      interview: { screens: { zh: "税法熟悉和筹划边界", en: "Tax-law fluency and planning limits" },
        asks: [{ zh: "客户要激进筹划你怎么把握", en: "The client wants aggressive planning — how do you draw the line" }],
        insider: { zh: "强的人守住合规底线，弱的人替客户冒险", en: "Strong ones hold the compliance line, weak ones take the client's risk" } } },
    { id: "acf-review", name: { zh: "质控复核经理", en: "QC Review Manager" }, title: "Accountants and Auditors (Review)", soc: "13-2011", slot: "review", tier: "senior", support: true, turns: { zh: "把底稿和结论的问题审出来", en: "Catches issues in workpapers and conclusions" }, conf: "medium",
      interview: { screens: { zh: "复核独立性和职业怀疑", en: "Review independence and professional skepticism" },
        asks: [{ zh: "发现重大错报但客户施压你怎么办", en: "A material misstatement, but the client pressures you — now what" }],
        insider: { zh: "强的人复核先看高风险科目，弱的人从头翻", en: "Strong ones review high-risk accounts first, weak ones read cover to cover" } } },
    { id: "acf-partner", name: { zh: "签字合伙人", en: "Signing Partner" }, title: "Accountants and Auditors (Partner)", soc: "13-2011", slot: "report", tier: "senior", turns: { zh: "对报告独立判断并签字负责", en: "Judges independently and signs the report" }, conf: "medium",
      interview: { screens: { zh: "独立判断和执业责任", en: "Independent judgment and professional accountability" },
        asks: [{ zh: "你签过的最难的一个判断是什么", en: "The hardest judgment you've signed off on" }],
        insider: { zh: "好合伙人对底稿和判断都负责，不只签字", en: "Good partners own both the workpapers and the judgment, not just the signature" } } },
  ],
  handoffs: [
    { from: "acf-manager", to: "acf-auditor", gives: { zh: "审计计划与分工", en: "Audit plan and assignments" }, src: "SIPOC", conf: "high" },
    { from: "acf-tax", to: "acf-auditor", gives: { zh: "税务风险提示", en: "Tax-risk notes" }, src: "manual", conf: "medium" },
    { from: "acf-auditor", to: "acf-review", gives: { zh: "完成的审计底稿", en: "Completed workpapers" }, src: "SIPOC", conf: "high" },
    { from: "acf-review", to: "acf-auditor", gives: { zh: "复核意见退回补充", en: "Review notes sent back" }, src: "manual", conf: "high", loop: true },
    { from: "acf-review", to: "acf-partner", gives: { zh: "审定的底稿与结论", en: "Reviewed workpapers and conclusions" }, src: "SIPOC", conf: "medium" },
    { from: "acf-partner", to: "OUT", gives: { zh: "签字出具的审计报告", en: "A signed audit report" }, src: "SIPOC", conf: "high" },
    { from: "acf-partner", to: "acf-manager", gives: { zh: "报告质量与口碑回流承接", en: "Report quality and reputation to engagement" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "acf-auditor", to: "acf-manager", note: { zh: "审计员升项目经理", en: "auditor → manager" } },
    { from: "acf-manager", to: "acf-partner", note: { zh: "经理晋升合伙人", en: "manager → partner" } },
    { from: "acf-tax", to: "acf-manager", note: { zh: "税务转审计管理", en: "tax → audit management" } },
  ],
};

/* ---- 检测认证 / 知产 —— 受理到发证链 ---- */
export const ticCert: Industry = {
  id: "tic-cert",
  name: { zh: "检测认证 / 知产", en: "Testing, certification & IP" },
  archetype: "chain",
  tagline: {
    zh: "第三方检测认证靠公信力：接样受理、检测或审核、复核出证，知产代理走申请到授权；公正性是这门生意的根基，证书口碑回流到承接。",
    en: "Third-party TIC lives on credibility: intake, test or audit, review and certify; IP agency runs from filing to grant; impartiality is the foundation, and certificate reputation loops into new work.",
  },
  frame: "TIC 与知产流程 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：检测认证与知产代理的通例流程", en: "Industry-wide: the generic TIC and IP-agency flow" } },
  loop: { from: "issue", to: "intake", label: { zh: "证书 / 授权口碑 → 回流承接", en: "certificate/grant reputation → new intake" } },
  slots: [
    { id: "intake", label: { zh: "接样 / 受理", en: "Intake" }, note: { zh: "受理、报价与立项", en: "acceptance, quote, setup" } },
    { id: "test", label: { zh: "检测 / 审核", en: "Test / Audit" }, note: { zh: "实验室检测或现场审核", en: "lab testing or on-site audit" } },
    { id: "review", label: { zh: "复核", en: "Review" }, note: { zh: "技术复核与公正性把关", en: "technical review and impartiality" } },
    { id: "issue", label: { zh: "出证 / 授权", en: "Issue" }, note: { zh: "出具报告证书或知产授权", en: "issue report/cert or IP grant" } },
  ],
  roles: [
    { id: "tic-intake", name: { zh: "业务受理与项目管理", en: "Intake & Project Coordinator" }, title: "Compliance Officer", soc: "13-1041", slot: "intake", tier: "junior", turns: { zh: "把委托变成能执行的检测 / 认证项目", en: "Commissions → executable TIC projects" }, conf: "medium",
      interview: { screens: { zh: "受理规范和标准判断", en: "Intake discipline and standard selection" },
        asks: [{ zh: "客户不清楚要测什么你怎么帮定", en: "The client isn't sure what to test — how do you scope it" }],
        insider: { zh: "强的人一开始就把适用标准定准，弱的人测完才发现错", en: "Strong ones lock the right standard up front, weak ones find out after testing" } } },
    { id: "tic-tester", name: { zh: "检测工程师", en: "Test Engineer" }, title: "Laboratory Technician", soc: "19-4099", slot: "test", tier: "mid", turns: { zh: "按标准把检测做准做全", en: "Runs tests accurately and completely to standard" }, conf: "high",
      interview: { screens: { zh: "检测规范和数据可靠性", en: "Test standards and data reliability" },
        asks: [{ zh: "两次检测结果不一致你怎么查", en: "Two test runs disagree — your hunt" }],
        insider: { zh: "强的人清楚不确定度来源，弱的人只报读数", en: "Strong ones know the sources of uncertainty, weak ones just report readings" } } },
    { id: "tic-auditor", name: { zh: "认证审核员", en: "Certification Auditor" }, title: "Compliance Auditor", soc: "13-1041", slot: "test", tier: "mid", support: true, turns: { zh: "到现场审核体系是否符合标准", en: "Audits systems on site against the standard" }, conf: "medium",
      interview: { screens: { zh: "审核独立性和证据意识", en: "Audit independence and evidence" },
        asks: [{ zh: "企业造假应付审核你怎么发现", en: "A company fakes it for the audit — how do you catch it" }],
        insider: { zh: "强的人靠现场证据不听汇报，弱的人看资料", en: "Strong ones rely on floor evidence, weak ones on presentations" } } },
    { id: "tic-review", name: { zh: "技术复核", en: "Technical Reviewer" }, title: "Quality Reviewer", soc: "13-1041", slot: "review", tier: "senior", support: true, turns: { zh: "把报告的技术与公正性审住", en: "Guards the report's technical and impartiality quality" }, conf: "medium",
      interview: { screens: { zh: "技术复核和公正性把关", en: "Technical review and impartiality" },
        asks: [{ zh: "复核发现数据支撑不足你怎么办", en: "Review finds data doesn't support the conclusion — now what" }],
        insider: { zh: "强的人守住不出错证，弱的人图快放行", en: "Strong ones refuse to issue a flawed certificate, weak ones pass for speed" } } },
    { id: "tic-patent", name: { zh: "专利代理师", en: "Patent Agent" }, title: "Patent Agent", slot: "issue", tier: "mid", emerging: true, turns: { zh: "把技术方案写成能授权的专利", en: "Tech solutions written into grantable patents" }, conf: "medium",
      interview: { screens: { zh: "撰写质量和授权前景判断", en: "Drafting quality and grant-prospect judgment" },
        asks: [{ zh: "权利要求怎么写既宽又稳", en: "How do you write claims both broad and defensible" }],
        insider: { zh: "强的人权利要求层次分明，弱的人一味写宽", en: "Strong ones layer claims, weak ones just write broad" } } },
    { id: "tic-issue", name: { zh: "认证决定与发证", en: "Certification Decision & Issuance" }, title: "Certification Officer", soc: "13-1041", slot: "issue", tier: "senior", turns: { zh: "做认证决定、签发检测报告与认证证书", en: "Make the certification decision, issue reports & certificates" }, conf: "high",
      interview: { screens: { zh: "发证独立性和判定尺度", en: "Issuance independence and decision threshold" },
        asks: [{ zh: "复核过了但你对结论存疑要不要发证", en: "It passed review but you doubt the conclusion — do you still issue" }],
        insider: { zh: "强的人敢压住有疑问的证书，弱的人签字了事", en: "Strong ones hold a doubtful certificate, weak ones just sign" } } },
  ],
  handoffs: [
    { from: "tic-intake", to: "tic-tester", gives: { zh: "受理的检测项目与标准", en: "Accepted test project and standards" }, src: "SIPOC", conf: "medium" },
    { from: "tic-intake", to: "tic-auditor", gives: { zh: "受理的认证审核项目", en: "Accepted certification project" }, src: "SIPOC", conf: "medium" },
    { from: "tic-tester", to: "tic-review", gives: { zh: "检测数据与报告草稿", en: "Test data and draft report" }, src: "SIPOC", conf: "high" },
    { from: "tic-auditor", to: "tic-review", gives: { zh: "审核发现与结论", en: "Audit findings and conclusions" }, src: "SIPOC", conf: "medium" },
    { from: "tic-review", to: "tic-issue", gives: { zh: "审定成果 → 认证决定 / 发证", en: "Reviewed output → certification decision" }, src: "SIPOC", conf: "high" },
    { from: "tic-issue", to: "OUT", gives: { zh: "出具的报告与证书", en: "Issued reports and certificates" }, src: "SIPOC", conf: "high" },
    { from: "tic-patent", to: "OUT", gives: { zh: "申请授权的知产", en: "Filed and granted IP" }, src: "SIPOC", conf: "medium" },
    { from: "tic-review", to: "tic-intake", gives: { zh: "证书口碑回流承接", en: "Certificate reputation to intake" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "tic-tester", to: "tic-review", note: { zh: "检测升技术复核", en: "tester → reviewer" } },
    { from: "tic-auditor", to: "tic-review", note: { zh: "审核员转技术复核", en: "auditor → reviewer" } },
    { from: "tic-intake", to: "tic-tester", note: { zh: "受理转检测", en: "intake → testing" } },
  ],
};
