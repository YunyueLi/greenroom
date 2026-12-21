/* ============================================================================
   Atlas — Industry Operating Maps ("行业运转图")
   ----------------------------------------------------------------------------
   Each industry is drawn in the STRUCTURAL ARCHETYPE that actually fits it —
   never one template. Grounded in value-configuration theory
   (Stabell & Fjeldstad, SMJ 1998: chain / shop / network) + a 7-industry study.

   Data honesty (the thing the last round got wrong):
   • Nodes are REAL occupations — anchored to BLS / O*NET SOC codes where they
     exist. Emerging roles with no clean SOC are flagged (`emerging`, low conf).
   • Edges are NOT hand-drawn "collaboration". Each handoff is derived through a
     middle layer — role → activity → deliverable → next role — using process
     reference frameworks (SCOR / APQC PCF / SIPOC / O*NET DWA). Every edge
     carries {source, confidence}.
   • Career-mobility ("who can become whom") is a SEPARATE lane, never mixed
     into the operating flow.

   Bilingual inline (zh-first). No dependency on the demo ZH translate map.
   ============================================================================ */

// Additional industries live in sibling files (kept out of this 1k-line hub).
// Type-only dependency the other way, so there is no runtime cycle.
import { logistics, energy } from "./ind-logistics-energy";
import { insurance, agriculture } from "./ind-insurance-agri";
import { construction, automotive } from "./ind-construction-auto";
import { telecom, fintech } from "./ind-telecom-fintech";
import { legal, trade, hrServicesMap } from "./ind-legal-trade-hr";
import { hospitality, retail, publicSector } from "./ind-hospitality-retail-public";
import { bank, securities, funds, trust, wealth } from "./ind-finance-subs";
import { electronics, smartHardware, netequip, components } from "./ind-electronics-subs";
import { pharmaOverview, mdDevice, mdIvd, mdCro, mdCommercial } from "./ind-pharma-subs";
import { autoEv, autoAdas, autoParts } from "./ind-automotive-subs";
import { mfgEquipment, mfgAutomation, mfgElectrical, mfgInstrument, mfgMaterials, mfgAero } from "./ind-manufacturing-subs";
/* 2026.08.03 补齐：二十个新细分行业各自的运转图。形状按各行业真实运转方式分开选，
   不套模板——八张链式、五张飞轮、四张主体通路加枢纽、两张收敛管线、一张双边平台。 */
import { TRANSPORT_MAPS } from "./map-transport";
import { RESOURCE_MAPS } from "./map-resource";
import { LIGHTIND_MAPS } from "./map-lightind";
import { CAREMED_MAPS } from "./map-caremed";
import { LIFESVC_MAPS } from "./map-lifesvc";
import { consumerOverview, consFood, consApparel, consHome, consAppliance, consBeauty, consJewelry } from "./ind-consumer-subs";
import { reDevelop, archDesign, mepEng, costConsult, commRe } from "./ind-construction-subs";
import { energyOverview, neSolar, neStorage, neBattery, envProtect, chemInd, petro } from "./ind-energy-subs";
import { mediaOverview, mediaNews, mediaEnt, mediaSports } from "./ind-media-subs";
import { accountingFirm, ticCert } from "./ind-profsvc-subs";
import { eduK12, eduVocational, eduPreschool, eduTech } from "./ind-education-subs";
import { logPlatform, logScm, logCrossborder } from "./ind-logistics-subs";
import { govAgency, pubInstitution, pubNonprofit } from "./ind-public-subs";

export type Archetype =
  | "chain" // ① 线性价值链 — 单向、逐站加值
  | "pipeline" // ② 收敛式生产管线 — 多线并行汇聚 + hub + 回环
  | "stack" // ③ 分层技术栈 — 纵向层叠、价值向上
  | "funnel" // ④ 交易漏斗 × 杠杆金字塔
  | "hub" // ⑤ 主体通路 + 协调 hub
  | "flywheel" // ⑥ 循环飞轮 — 自强化闭环
  | "platform"; // ⑦ 双边平台 — 居中撮合两侧人群，跨边网络效应

export type Conf = "high" | "medium" | "low";
/** provenance of a handoff — which reference framework backs it */
export type SrcKind = "BLS" | "ONET" | "SCOR" | "APQC" | "SIPOC" | "JD" | "manual";
export type Tier = "junior" | "mid" | "senior";

export interface BL {
  zh: string;
  en: string;
}

/** interview intel for a seat — what it is actually screened on. Optional on the
    role; existing industries fill it via ATLAS_INTERVIEW (atlas-interview.ts),
    new industries embed it inline. Rail prefers inline, then the map. */
export interface AtlasInterview {
  /** what the interviewer is really filtering for in this seat */
  screens: BL;
  /** 2–4 high-frequency questions for this seat */
  asks: BL[];
  /** the tell that separates a strong hire from a weak one (内行视角) */
  insider: BL;
  /** optional — how a sharp interviewer drills deeper (追问链) */
  followups?: BL[];
}

export interface AtlasRole {
  id: string;
  name: BL;
  /** latin English title / common alias, shown in mono */
  title: string;
  /** O*NET-SOC code; absent ⇒ emerging occupation (no clean code) */
  soc?: string;
  /** which archetype slot this role sits in (stage / layer / lane / arc id) */
  slot: string;
  /** seniority axis — required for the funnel pyramid, optional elsewhere */
  tier?: Tier;
  /** one plain line: what it turns into what, and hands to whom */
  turns: BL;
  /** node-existence confidence (SOC-backed = high) */
  conf: Conf;
  /** no clean SOC, JD-derived — rendered with an honest "emerging" marker */
  emerging?: boolean;
  /** off the main spine: support loop / back-office / external advisor */
  support?: boolean;
  /** hub archetype only: where a support role sits relative to the spine —
      "branch" (a side-hung branch above, e.g. lab/imaging) or "back"
      (a back-office lane below, e.g. billing). Default "branch". */
  band?: "branch" | "back";
  /** interview intel — inline for new industries; existing roles resolve it
      through ATLAS_INTERVIEW keyed by id */
  interview?: AtlasInterview;
}

export interface AtlasHandoff {
  from: string;
  /** target role id, or "OUT" for an external endpoint (customer / client) */
  to: string;
  /** the deliverable handed over (SIPOC "who produces = whose input") */
  gives: BL;
  src: SrcKind;
  conf: Conf;
  /** feedback / return / cycle edge (QA rework, follow-up loop, exit→sourcing) */
  loop?: boolean;
}

export interface AtlasSlot {
  id: string;
  label: BL;
  /** one line: what this stage / layer / lane does in the flow */
  note?: BL;
  /** platform archetype only: which zone this slot's seats live in.
      "demand" = 需求侧，"supply" = 供给侧，default "platform" = 平台核心 */
  side?: "demand" | "supply" | "platform";
}

export interface AtlasMobility {
  from: string;
  to: string;
  note: BL;
}

export interface Industry {
  id: string;
  name: BL;
  archetype: Archetype;
  /** one line: how this industry actually runs */
  tagline: BL;
  /** the reference frame(s) that ground the flow skeleton, shown as provenance */
  frame: string;
  slots: AtlasSlot[];
  roles: AtlasRole[];
  handoffs: AtlasHandoff[];
  /** hub role id — pipeline producer / healthcare coordinator (radiates) */
  hub?: string;
  /** the deliverable that converges (pipeline) / the loop label (flywheel) */
  keystone?: BL;
  /** primary return loop between two slots (hub follow-up, funnel exit→sourcing).
      Read by the hub/funnel renderers instead of hard-coded slot ids. */
  loop?: { from: string; to: string; label: BL };
  /** hub archetype: the slot ids the coordinator radiates to (dashed spokes) */
  spokes?: string[];
  /** career transfer — SEPARATE from operating flow (rendered in its own lane) */
  mobility?: AtlasMobility[];
  /** 口径声明：这张图画的是「行业全景」还是「一家公司的运转范式」，混合要照实说 */
  scope?: { kind: "industry" | "company" | "hybrid"; note: BL };
  /** per-industry override of the archetype display label (e.g. 金融的分层不是
      技术栈，标「前中后台分层」) */
  archetypeLabel?: BL;
  /** stack archetype: override the two axis captions (default 能力向上 / 需求向下) */
  stackAxes?: { up: BL; down: BL };
  /** funnel archetype: override the leverage caption (default 越往后越资深) */
  leverNote?: BL;
  /** chain archetype: what the bottom micro-bars mean. "accumulate" (default) =
      逐站加值；"attrition" = 逐段淘汰（如新药研发，候选物越走越少） */
  chainMode?: "accumulate" | "attrition";
  /** platform archetype: names of the two external crowds the platform matches */
  sidesMeta?: { demand: BL; supply: BL };
}

/* short helper */
const b = (zh: string, en: string): BL => ({ zh, en });

/* provenance labels for handoff sources — shared by the seat rail and the
   on-map edge evidence popover */
export const FRAME_LABEL: Record<string, BL> = {
  BLS: b("美国劳工统计局职业矩阵", "BLS occupation matrix"),
  ONET: b("O*NET 职业信息", "O*NET occupation data"),
  SCOR: b("SCOR 模型", "SCOR model"),
  APQC: b("APQC 流程分类框架", "APQC Process Classification Framework"),
  SIPOC: b("SIPOC 框架", "SIPOC framework"),
  JD: b("公开招聘信息", "Public job postings"),
  manual: b("行业资料整理", "Industry research"),
};

/* ============================================================================
   ① 线性价值链 — 离散制造
   ============================================================================ */
const manufacturing: Industry = {
  id: "manufacturing",
  name: b("离散制造", "Discrete manufacturing"),
  archetype: "chain",
  tagline: b(
    "物料沿单向生产流程逐环节增值，依次完成产品设计、生产计划、采购、制造装配、质量检验、仓储与交付。",
    "Materials move through a one-way production flow, gaining value through design, planning, sourcing, manufacturing, quality control, warehousing, and delivery."
  ),
  frame: "SCOR · APQC PCF · SIPOC",
  scope: { kind: "industry", note: b("行业概览：展示离散制造从设计到交付的典型生产流程。", "Industry overview of a representative discrete-manufacturing process from design to delivery.") },
  slots: [
    { id: "design", label: b("设计", "Design"), note: b("把需求变成可制造的图纸、BOM 与工艺", "Turn needs into buildable drawings, BOM, process") },
    { id: "plan", label: b("计划", "Plan"), note: b("把订单变成主生产计划、物料需求与排程", "Orders → master schedule, material needs, dispatch") },
    { id: "source", label: b("采购", "Source"), note: b("把物料需求变成采购订单与来料", "Material needs → POs and incoming stock") },
    { id: "make", label: b("制造装配", "Make"), note: b("把原材料加工成零件、装配成成品", "Raw material → parts → assembled product") },
    { id: "quality", label: b("质量", "Quality"), note: b("只放行合格品", "Pass only conforming units downstream") },
    { id: "warehouse", label: b("仓储物流", "Warehouse"), note: b("收料入库、上料到工位、成品入库", "Receive, feed the line, stock finished goods") },
    { id: "deliver", label: b("交付", "Deliver"), note: b("把成品发运到客户手里", "Ship finished goods to the customer") },
  ],
  roles: [
    { id: "mfg-mech-eng", name: b("机械工程师", "Mechanical Engineer"), title: "Mechanical Engineer", soc: "17-2141", slot: "design", turns: b("把产品需求变成设计方案与工程参数", "Needs → design & engineering parameters"), conf: "high" },
    { id: "mfg-drafter", name: b("机械制图员", "Mechanical Drafter"), title: "Mechanical Drafter", soc: "17-3013", slot: "design", turns: b("把草图变成带尺寸与公差的正式图纸", "Sketches → dimensioned, tolerance drawings"), conf: "high" },
    { id: "mfg-ind-eng", name: b("工业（工艺）工程师", "Industrial Engineer"), title: "Industrial Engineer", soc: "17-2112", slot: "design", turns: b("把图纸变成工艺路线、标准工时与产线布局", "Drawings → routing, standard times, line layout"), conf: "high" },
    { id: "mfg-prod-mgr", name: b("生产运营经理", "Production Manager"), title: "Industrial Production Manager", soc: "11-3051", slot: "plan", turns: b("把订单与产能变成主生产计划", "Orders + capacity → master production plan"), conf: "high" },
    { id: "mfg-planner", name: b("生产计划调度员", "Production Planner"), title: "Production Planning & Expediting Clerk", soc: "43-5061", slot: "plan", turns: b("把主计划拆成物料需求、请购与派工排程", "Master plan → MRP, requisitions, dispatch"), conf: "high" },
    { id: "mfg-buyer", name: b("采购专员", "Purchasing Agent"), title: "Purchasing Agent", soc: "13-1023", slot: "source", turns: b("把物料需求变成采购订单", "Material needs → purchase orders"), conf: "high" },
    { id: "mfg-supervisor", name: b("一线生产主管", "Production Supervisor"), title: "First-Line Supervisor of Production", soc: "51-1011", slot: "make", turns: b("把日排程变成工位工单与现场执行", "Daily schedule → work orders & floor execution"), conf: "high" },
    { id: "mfg-cnc", name: b("数控机床操作员", "CNC Operator"), title: "CNC Tool Operator", soc: "51-9161", slot: "make", turns: b("把原材料加工成精密零件", "Raw material → precision parts"), conf: "high" },
    { id: "mfg-assembler", name: b("装配工", "Assembler"), title: "Team Assembler", soc: "51-2092", slot: "make", turns: b("把零部件装配成组件与成品", "Components → assembled product"), conf: "high" },
    { id: "mfg-inspector", name: b("质检员", "Quality Inspector"), title: "Inspector, Tester, Sorter", soc: "51-9061", slot: "quality", turns: b("把下线产品检成合格或不良", "Finished units → pass / reject"), conf: "high" },
    { id: "mfg-qc-mgr", name: b("质量管理经理", "Quality Manager"), title: "Quality Control Systems Manager", soc: "11-3051.01", slot: "quality", turns: b("把质量目标变成检验标准与控制计划", "Quality goals → inspection standards & control plan"), conf: "high" },
    { id: "mfg-inventory", name: b("收发货与库存管理员", "Inventory Clerk"), title: "Shipping, Receiving & Inventory Clerk", soc: "43-5071", slot: "warehouse", turns: b("把到货与成品变成入库库存与出库指令", "Goods → stocked inventory & pick orders"), conf: "high" },
    { id: "mfg-forklift", name: b("叉车操作员", "Forklift Operator"), title: "Industrial Truck & Tractor Operator", soc: "53-7051", slot: "warehouse", turns: b("把库存物料搬运到工位与发运区", "Move stock to the line and the dock"), conf: "high" },
    { id: "mfg-logistician", name: b("物流协调专员", "Logistician"), title: "Logistician", soc: "13-1081", slot: "deliver", turns: b("把成品库存变成发运到客户的货", "Finished stock → shipments to the customer"), conf: "high" },
    { id: "mfg-maintenance", name: b("设备维修技工", "Maintenance Mechanic"), title: "Industrial Machinery Mechanic", soc: "49-9041", slot: "make", support: true, turns: b("维持机床与产线设备可用（支持回路）", "Keep machines & lines running (support loop)"), conf: "high" },
  ],
  handoffs: [
    { from: "mfg-mech-eng", to: "mfg-drafter", gives: b("设计草图与工程参数", "Design sketch & parameters"), src: "ONET", conf: "high" },
    { from: "mfg-drafter", to: "mfg-ind-eng", gives: b("正式图纸 + 物料清单 BOM", "Formal drawings + BOM"), src: "SIPOC", conf: "medium" },
    { from: "mfg-ind-eng", to: "mfg-prod-mgr", gives: b("工艺路线、标准工时、产线布局", "Routing, standard times, line layout"), src: "SIPOC", conf: "medium" },
    { from: "mfg-prod-mgr", to: "mfg-planner", gives: b("主生产计划与产量目标", "Master plan & output targets"), src: "ONET", conf: "high" },
    { from: "mfg-planner", to: "mfg-buyer", gives: b("物料需求 MRP 与请购单", "MRP & requisitions"), src: "ONET", conf: "high" },
    { from: "mfg-buyer", to: "mfg-inventory", gives: b("采购订单 → 验收来料", "PO → received material"), src: "SCOR", conf: "high" },
    { from: "mfg-inventory", to: "mfg-forklift", gives: b("入库、待上线的原材料", "Stocked material, ready for the line"), src: "SIPOC", conf: "medium" },
    { from: "mfg-forklift", to: "mfg-cnc", gives: b("配送到工位的物料", "Material delivered to the station"), src: "ONET", conf: "medium" },
    { from: "mfg-planner", to: "mfg-supervisor", gives: b("派工单与日排程", "Work orders & daily schedule"), src: "ONET", conf: "high" },
    { from: "mfg-supervisor", to: "mfg-cnc", gives: b("工单与作业指导", "Work orders & instructions"), src: "ONET", conf: "high" },
    { from: "mfg-cnc", to: "mfg-assembler", gives: b("加工完成的零部件", "Machined parts"), src: "SCOR", conf: "medium" },
    { from: "mfg-assembler", to: "mfg-inspector", gives: b("待检的成品 / 半成品", "Units awaiting inspection"), src: "ONET", conf: "high" },
    { from: "mfg-qc-mgr", to: "mfg-inspector", gives: b("检验标准与质量控制计划", "Inspection standards & control plan"), src: "ONET", conf: "high" },
    { from: "mfg-inspector", to: "mfg-inventory", gives: b("检验合格放行的成品", "Passed, released finished goods"), src: "SCOR", conf: "high" },
    { from: "mfg-inventory", to: "mfg-logistician", gives: b("可发运成品与发货单", "Shippable goods & manifest"), src: "SCOR", conf: "medium" },
    { from: "mfg-logistician", to: "OUT", gives: b("发运 / 配送的成品", "Shipped product"), src: "SCOR", conf: "high" },
    { from: "mfg-maintenance", to: "mfg-cnc", gives: b("设备正常运行时间（支持）", "Equipment uptime (support)"), src: "SCOR", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "mfg-cnc", to: "mfg-supervisor", note: b("熟练技工经验足后带班", "Skilled operator → shift lead") },
    { from: "mfg-ind-eng", to: "mfg-prod-mgr", note: b("工艺工程师转生产管理", "Process engineer → production management") },
  ],
};

/* ============================================================================
   ⑤ 主体通路 + 协调 hub — 医疗诊疗
   ============================================================================ */
const healthcare: Industry = {
  id: "healthcare",
  name: b("医疗诊疗", "Healthcare delivery"),
  archetype: "hub",
  tagline: b(
    "患者沿诊疗主流程推进，并根据病情进入不同分支或复诊回路；协调岗位负责衔接各环节。",
    "Patients move through a primary care pathway, branching or returning for follow-up as their condition requires; coordinating roles connect each stage."
  ),
  frame: "O*NET · APQC Healthcare PCF · Patient journey",
  scope: { kind: "industry", note: b("行业概览：以综合医院的典型诊疗路径为参考。", "Industry overview based on a representative care pathway in a general hospital.") },
  slots: [
    { id: "intake", label: b("登记分诊", "Intake"), note: b("建档、定危急分级、决定去向", "Register, triage, route") },
    { id: "consult", label: b("初诊", "Consult"), note: b("问诊查体、下检查单与医嘱", "Examine, order tests & care") },
    { id: "diagnose", label: b("检查诊断", "Diagnose"), note: b("化验、影像，结果回传医生", "Labs & imaging, results back to the physician") },
    { id: "treat", label: b("治疗", "Treat"), note: b("下治疗医嘱、手术、用药", "Treatment orders, surgery, medication") },
    { id: "nursing", label: b("护理", "Nursing"), note: b("执行医嘱、床旁护理、交接班", "Execute orders, bedside care, handoff") },
    { id: "discharge", label: b("出院", "Discharge"), note: b("出院计划、随访衔接、社会需求", "Discharge plan, follow-up, social needs") },
    { id: "followup", label: b("随访转诊", "Follow-up"), note: b("复诊、转专科，常折回诊断/治疗", "Revisit, refer — often loops back") },
  ],
  roles: [
    { id: "hc-registrar", name: b("挂号接待员", "Registration Clerk"), title: "Registration Clerk", soc: "43-4171", slot: "intake", turns: b("建档、登记主诉与保险，交给分诊", "Register chief complaint & insurance → triage"), conf: "high" },
    { id: "hc-triage-rn", name: b("分诊护士", "Triage Nurse"), title: "Triage Nurse (RN)", soc: "29-1141", slot: "intake", turns: b("定危急分级、量生命体征、决定去向", "Set acuity, vitals, decide the route"), conf: "high" },
    { id: "hc-ma", name: b("医疗助理", "Medical Assistant"), title: "Medical Assistant", soc: "31-9092", slot: "consult", turns: b("领病人进诊室、录病史、抽血", "Room the patient, take history, draw blood"), conf: "high" },
    { id: "hc-physician", name: b("全科医生", "Family Physician"), title: "Family Medicine Physician", soc: "29-1215", slot: "consult", turns: b("问诊查体、下检查单、处方、转专科", "Examine, order tests, prescribe, refer"), conf: "high" },
    { id: "hc-np", name: b("执业护师", "Nurse Practitioner"), title: "Nurse Practitioner", soc: "29-1171", slot: "consult", turns: b("独立接诊、诊断、开方", "Independently assess, diagnose, prescribe"), conf: "high" },
    { id: "hc-pa", name: b("医师助理", "Physician Assistant"), title: "Physician Assistant", soc: "29-1071", slot: "consult", turns: b("监督下接诊、诊治、开方", "Assess & treat under supervision"), conf: "high" },
    { id: "hc-specialist", name: b("专科与外科医生", "Specialist & Surgeon"), title: "Specialist / Surgeon", soc: "29-1248", slot: "treat", turns: b("接转诊、做专科诊治或手术", "Take referrals, treat or operate"), conf: "high" },
    { id: "hc-rn", name: b("注册护士", "Registered Nurse"), title: "Registered Nurse", soc: "29-1141", slot: "nursing", turns: b("执行护理医嘱、床旁护理、交接班", "Execute care orders, bedside care, handoff"), conf: "high" },
    { id: "hc-lpn", name: b("执业实用护士", "LPN & LVN"), title: "Licensed Practical Nurse", soc: "29-2061", slot: "nursing", turns: b("基础护理、给药、监测，报告 RN", "Basic care, meds, monitoring → RN"), conf: "high" },
    { id: "hc-cna", name: b("护理助理", "Nursing Assistant"), title: "Nursing Assistant (CNA)", soc: "31-1131", slot: "nursing", turns: b("RN 委派的日常照护，反馈给 RN", "Delegated daily care → back to RN"), conf: "high" },
    { id: "hc-lab", name: b("医学检验技师", "Lab Technologist"), title: "Clinical Laboratory Technologist", soc: "29-2011", slot: "diagnose", support: true, turns: b("按医嘱化验，结果回传医生", "Run ordered labs → results to physician"), conf: "high" },
    { id: "hc-radtech", name: b("影像技师", "Radiologic Technologist"), title: "Radiologic Technologist", soc: "29-2034", slot: "diagnose", support: true, turns: b("按医嘱拍片，影像供判读回传", "Image on order → read & report back"), conf: "high" },
    { id: "hc-pharmacist", name: b("药师", "Pharmacist"), title: "Pharmacist", soc: "29-1051", slot: "treat", support: true, turns: b("审方、用药核对、发药指导", "Review Rx, reconcile meds, counsel"), conf: "high" },
    { id: "hc-pharmtech", name: b("药房技术员", "Pharmacy Technician"), title: "Pharmacy Technician", soc: "29-2052", slot: "treat", support: true, turns: b("药师指导下配药", "Fill under the pharmacist's direction"), conf: "high" },
    { id: "hc-swk", name: b("医务社工", "Medical Social Worker"), title: "Healthcare Social Worker", soc: "21-1022", slot: "discharge", turns: b("处理心理、经济与社会资源需求", "Handle psychosocial & financial needs"), conf: "high" },
    { id: "hc-casemgr", name: b("个案管理与护理协调", "Care Coordinator"), title: "Case Manager / Patient Navigator", soc: "29-2099.08", slot: "discharge", turns: b("横向统筹：转介、出院计划、随访预约", "Steer across stops: referrals, discharge, follow-up"), conf: "high" },
    { id: "hc-coder", name: b("病案编码师", "Medical Coder"), title: "Medical Records Specialist", soc: "29-2072", slot: "discharge", support: true, band: "back", turns: b("审病历、把诊断与操作编成码", "Audit records, code diagnoses & procedures"), conf: "high" },
    { id: "hc-biller", name: b("医疗计费员", "Medical Biller"), title: "Billing & Posting Clerk", soc: "43-3021", slot: "discharge", support: true, band: "back", turns: b("依编码生成账单与理赔", "Coded record → bills & claims"), conf: "high" },
    { id: "hc-followup", name: b("慢病随访护士", "Follow-up & Chronic Care Nurse"), title: "Care Management Nurse", soc: "29-1141", slot: "followup", turns: b("出院后随访、慢病管理、复诊与转诊衔接", "Post-discharge follow-up, chronic care, revisit & referral"), conf: "high" },
  ],
  hub: "hc-casemgr",
  spokes: ["intake", "discharge", "followup", "treat"],
  loop: { from: "followup", to: "diagnose", label: b("复查异常 → 折回诊断 / 治疗", "abnormal revisit → back to diagnose / treat") },
  handoffs: [
    { from: "hc-registrar", to: "hc-triage-rn", gives: b("已建档病人 + 主诉 / 保险", "Registered patient + complaint / insurance"), src: "ONET", conf: "medium" },
    { from: "hc-triage-rn", to: "hc-physician", gives: b("分诊分级 + 生命体征", "Acuity + vitals"), src: "ONET", conf: "high" },
    { from: "hc-ma", to: "hc-physician", gives: b("已备诊病人 + 病史 / 生命体征", "Roomed patient + history / vitals"), src: "ONET", conf: "high" },
    { from: "hc-physician", to: "hc-lab", gives: b("化验医嘱", "Lab order"), src: "SIPOC", conf: "high" },
    { from: "hc-physician", to: "hc-radtech", gives: b("影像检查医嘱", "Imaging order"), src: "ONET", conf: "high" },
    { from: "hc-physician", to: "hc-pharmacist", gives: b("处方", "Prescription"), src: "ONET", conf: "high" },
    { from: "hc-pharmacist", to: "hc-pharmtech", gives: b("配药指令", "Fill instruction"), src: "ONET", conf: "high" },
    { from: "hc-physician", to: "hc-rn", gives: b("治疗 / 护理医嘱（care plan）", "Treatment / care orders"), src: "ONET", conf: "high" },
    { from: "hc-physician", to: "hc-specialist", gives: b("专科转诊", "Specialist referral"), src: "ONET", conf: "high" },
    { from: "hc-rn", to: "hc-cna", gives: b("委派的日常照护", "Delegated daily care"), src: "ONET", conf: "high" },
    { from: "hc-lab", to: "hc-physician", gives: b("化验结果（异常则回环）", "Lab results (abnormal ⇒ loop)"), src: "ONET", conf: "high", loop: true },
    { from: "hc-radtech", to: "hc-physician", gives: b("影像判读", "Read imaging"), src: "ONET", conf: "high", loop: true },
    { from: "hc-casemgr", to: "hc-swk", gives: b("社会 / 心理需求转介", "Psychosocial referral"), src: "ONET", conf: "high" },
    { from: "hc-casemgr", to: "hc-physician", gives: b("出院计划 + 随访预约 + 用药衔接", "Discharge plan + follow-up + med reconciliation"), src: "ONET", conf: "high" },
    { from: "hc-casemgr", to: "hc-biller", gives: b("核对支付能力、衔接理赔", "Coverage & claims coordination"), src: "ONET", conf: "medium" },
    { from: "hc-rn", to: "hc-physician", gives: b("复查发现的新问题（折回诊断 / 治疗）", "Findings on revisit (loop to diagnose / treat)"), src: "manual", conf: "medium", loop: true },
    { from: "hc-physician", to: "hc-coder", gives: b("完成的病历", "Completed chart"), src: "ONET", conf: "high" },
    { from: "hc-coder", to: "hc-biller", gives: b("诊断 / 操作编码", "Diagnosis / procedure codes"), src: "ONET", conf: "high" },
    { from: "hc-casemgr", to: "hc-followup", gives: b("出院后随访计划 + 转诊衔接", "Post-discharge follow-up plan + referral"), src: "manual", conf: "medium" },
    { from: "hc-followup", to: "hc-physician", gives: b("随访发现异常 → 折回诊断 / 治疗", "Abnormal on follow-up → back to diagnose / treat"), src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "hc-cna", to: "hc-lpn", note: b("护理助理考证晋升护士", "Aide → licensed nurse via credential") },
    { from: "hc-lpn", to: "hc-rn", note: b("LPN 进修成注册护士", "LPN → RN with further training") },
    { from: "hc-rn", to: "hc-casemgr", note: b("资深 RN 常兼任个案管理", "Senior RN → case management") },
    { from: "hc-rn", to: "hc-np", note: b("RN 深造成执业护师", "RN → NP with graduate training") },
  ],
};

/* ============================================================================
   ④ 交易漏斗 × 杠杆金字塔 — 投资机构（PE / VC）
   ============================================================================ */
const investment: Industry = {
  id: "investment",
  name: b("投资机构（PE / VC）", "Investment (PE & VC)"),
  archetype: "funnel",
  tagline: b(
    "投资项目从搜寻到退出依次经过初筛、尽职调查、投资决策、投后管理与退出，机会数量逐步收窄；团队职责随阶段由分析执行转向决策与募资。",
    "Investment opportunities narrow as they move from sourcing and screening through due diligence, approval, portfolio management, and exit; team responsibility shifts from analysis and execution to decision-making and fundraising."
  ),
  frame: "Deal lifecycle · Leverage pyramid · O*NET",
  scope: { kind: "industry", note: b("行业概览：展示私募股权与风险投资的典型项目周期。", "Industry overview of a representative private-equity and venture-capital investment cycle.") },
  slots: [
    { id: "sourcing", label: b("找项目", "Sourcing"), note: b("建立与维护 deal 管道", "Build & keep the deal pipeline") },
    { id: "screening", label: b("初筛", "Screening"), note: b("读 teaser、初见，快速 pass", "Read teasers, first meetings, fast pass") },
    { id: "dd", label: b("尽调", "Diligence"), note: b("商业、财务、法律多线尽调", "Commercial / financial / legal workstreams") },
    { id: "ic", label: b("投委会", "IC"), note: b("提交投资备忘录，批准或否决", "Memo to committee — approve or kill") },
    { id: "close", label: b("交割", "Close"), note: b("条款清单 → SPA → 放款", "Term sheet → SPA → funding") },
    { id: "portfolio", label: b("投后", "Portfolio"), note: b("价值创造、董事会、运营改造", "Value creation, board, operations") },
    { id: "exit", label: b("退出", "Exit"), note: b("卖出或 IPO，回报回流成 track record", "Sale / IPO — returns feed the next raise") },
  ],
  roles: [
    { id: "iv-analyst", name: b("投资分析师", "Analyst"), title: "Investment Analyst", soc: "13-2051", slot: "sourcing", tier: "junior", turns: b("把市场信息变成模型与备忘录初稿", "Market data → models & first memo draft"), conf: "high" },
    { id: "iv-associate", name: b("投资经理", "Associate"), title: "Investment Associate", soc: "13-2051", slot: "screening", tier: "junior", turns: b("把粗糙线索变成模型与尽调结论", "Raw leads → models & diligence findings"), conf: "high" },
    { id: "iv-vp", name: b("副总裁", "Vice President"), title: "Vice President", slot: "dd", tier: "mid", emerging: true, turns: b("把多条尽调收敛成可提交投委会的 deal", "Converge workstreams into a committee-ready deal"), conf: "medium" },
    { id: "iv-principal", name: b("投资董事", "Principal"), title: "Principal / Director", slot: "close", tier: "senior", emerging: true, turns: b("把关键谈判谈成、把被投公司往目标推", "Close key negotiations, drive the company"), conf: "medium" },
    { id: "iv-partner", name: b("合伙人与董事总经理", "Partner & MD"), title: "Partner / Managing Director", soc: "11-3031.03", slot: "ic", tier: "senior", turns: b("把关系与判断变成投委会决策与下期基金", "Relationships + judgment → IC decisions & the next fund"), conf: "high" },
    { id: "iv-sector", name: b("行业研究员", "Sector Analyst"), title: "Sector / Research Analyst", soc: "13-2051", slot: "sourcing", tier: "junior", support: true, turns: b("把行业信息变成投资主题与标的地图", "Sector reads → thesis & target map"), conf: "high" },
    { id: "iv-fdd", name: b("财务尽调与交易顾问", "Financial DD"), title: "Transaction Advisory (QoE)", soc: "13-2011", slot: "dd", tier: "mid", support: true, turns: b("把目标账目变成 QoE 报告", "Target books → quality-of-earnings report"), conf: "high" },
    { id: "iv-cdd", name: b("商业尽调顾问", "Commercial DD"), title: "Commercial DD Consultant", soc: "13-1111", slot: "dd", tier: "mid", support: true, turns: b("把市场与客户访谈变成商业尽调报告", "Market & customer work → commercial DD"), conf: "high" },
    { id: "iv-legal", name: b("交易法务", "Deal Counsel"), title: "Deal Counsel / Fund Legal", soc: "23-1011", slot: "dd", tier: "senior", support: true, turns: b("把法律风险变成尽调报告并起草 SPA", "Legal risk → DD report; draft the SPA"), conf: "high" },
    { id: "iv-oppartner", name: b("运营合伙人", "Operating Partner"), title: "Operating Partner", slot: "portfolio", tier: "senior", support: true, emerging: true, turns: b("把被投公司变成执行中的价值创造计划", "Portfolio company → a running value-creation plan"), conf: "medium" },
    { id: "iv-ir", name: b("投资者关系与募资", "Investor Relations"), title: "Investor Relations / Capital Formation", slot: "sourcing", tier: "senior", support: true, emerging: true, turns: b("把基金业绩变成 LP 信任与资本承诺，募来的钱从前端注入这条流水线", "Fund performance → LP trust & capital that powers the pipeline"), conf: "medium" },
    { id: "iv-controller", name: b("基金财务会计", "Fund Controller"), title: "Fund Controller", soc: "13-2011", slot: "close", tier: "mid", support: true, turns: b("把交割与召集分配变成 NAV 与出资人报表", "Calls & distributions → NAV & LP statements"), conf: "high" },
    { id: "iv-monitor", name: b("组合监控与估值分析师", "Portfolio Monitoring"), title: "Portfolio Monitoring Analyst", soc: "13-2051", slot: "portfolio", tier: "junior", support: true, turns: b("把经营数据变成季度估值与回报跟踪", "Operating data → quarterly valuation & returns"), conf: "high" },
    { id: "iv-exit", name: b("退出与资本市场", "Exits & Capital Markets"), title: "Exits & Capital Markets", slot: "exit", tier: "senior", turns: b("把成熟的被投公司卖出或推 IPO、兑现回报", "Sell or IPO mature portfolio companies, realize returns"), conf: "medium" },
  ],
  loop: { from: "exit", to: "sourcing", label: b("退出 track record → 募集下期基金", "exit track record → the next fund") },
  handoffs: [
    { from: "iv-sector", to: "iv-analyst", gives: b("投资主题 + 标的地图", "Thesis + target map"), src: "manual", conf: "high" },
    { from: "iv-analyst", to: "iv-associate", gives: b("deal pipeline + teaser 初筛", "Deal pipeline + teaser screen"), src: "manual", conf: "high" },
    { from: "iv-associate", to: "iv-vp", gives: b("财务模型 + 初步尽调结论", "Model + preliminary diligence"), src: "manual", conf: "high" },
    { from: "iv-fdd", to: "iv-vp", gives: b("QoE 报告 → 并入备忘录", "QoE report → into the memo"), src: "manual", conf: "high" },
    { from: "iv-cdd", to: "iv-vp", gives: b("商业尽调报告", "Commercial DD report"), src: "manual", conf: "high" },
    { from: "iv-legal", to: "iv-vp", gives: b("法律尽调报告 + 风险清单", "Legal DD + risk list"), src: "manual", conf: "high" },
    { from: "iv-vp", to: "iv-partner", gives: b("完整投资备忘录 → 投委会", "Full investment memo → committee"), src: "manual", conf: "high" },
    { from: "iv-partner", to: "iv-vp", gives: b("投委会决议 + 意向书 LOI", "IC decision + LOI"), src: "manual", conf: "high" },
    { from: "iv-partner", to: "iv-legal", gives: b("谈定的条款要点 → 起草交割文件", "Agreed terms → closing docs"), src: "manual", conf: "high" },
    { from: "iv-controller", to: "iv-oppartner", gives: b("已交割的组合公司", "Closed portfolio company"), src: "manual", conf: "high" },
    { from: "iv-oppartner", to: "iv-monitor", gives: b("价值创造计划 + 董事会目标", "Value-creation plan + board goals"), src: "manual", conf: "medium" },
    { from: "iv-monitor", to: "iv-exit", gives: b("组合成熟 / 估值达标 → 启动退出", "Mature & valued up → start the exit"), src: "manual", conf: "high" },
    { from: "iv-exit", to: "iv-ir", gives: b("退出回报 track record → 募集下期基金", "Exit returns & track record → the next fund"), src: "manual", conf: "high", loop: true },
    { from: "iv-controller", to: "iv-ir", gives: b("资本召集 / 分配核算 → LP 报表", "Capital calls / distributions → LP statements"), src: "manual", conf: "medium" },
  ],
  mobility: [
    { from: "iv-analyst", to: "iv-associate", note: b("分析师晋升投资经理", "Analyst → Associate") },
    { from: "iv-associate", to: "iv-vp", note: b("投资经理晋升副总裁", "Associate → VP") },
    { from: "iv-vp", to: "iv-principal", note: b("副总裁晋升董事", "VP → Principal") },
    { from: "iv-principal", to: "iv-partner", note: b("董事晋升合伙人", "Principal → Partner") },
  ],
};

/* ============================================================================
   ② 收敛式生产管线 — 游戏研发
   ============================================================================ */
const gamedev: Industry = {
  id: "gamedev",
  name: b("游戏研发", "Game development"),
  archetype: "pipeline",
  tagline: b(
    "策划、美术、研发与音频团队并行制作并集成为可发布版本；制作人统筹交付，质量团队推动缺陷整改，发行与运营持续驱动版本迭代。",
    "Design, art, engineering, and audio teams work in parallel and integrate their output into a release build; production coordinates delivery, quality assurance drives defect resolution, and publishing and live operations support ongoing iteration."
  ),
  frame: "Production pipeline · O*NET · ScreenSkills",
  scope: { kind: "industry", note: b("行业概览：展示中大型游戏工作室的典型制作流程。", "Industry overview of a representative production process in a mid-to-large game studio.") },
  slots: [
    { id: "design", label: b("策划线", "Design"), note: b("玩法、系统、数值、关卡、叙事", "Mechanics, systems, numbers, levels, narrative") },
    { id: "art", label: b("美术线", "Art"), note: b("概念、建模、动画、特效、技术美术", "Concept, model, animation, VFX, tech art") },
    { id: "code", label: b("程序线", "Engineering"), note: b("玩法与引擎、图形、网络、工具", "Gameplay, engine, graphics, net, tools") },
    { id: "audio", label: b("音频线", "Audio"), note: b("音效、配乐、中间件", "SFX, score, middleware") },
    { id: "publish", label: b("发行运营线", "Publishing & liveops"), note: b("上线、买量、运营、电竞、出海", "Launch, UA, liveops, esports, global") },
    { id: "build", label: b("集成上线", "Build & ship"), note: b("资产汇聚成版本，上线后成为活着的产品", "Assets converge into a build, ship a live product") },
    { id: "qa", label: b("QA", "QA"), note: b("测试、报缺陷、验证修复（回环）", "Test, report defects, verify fixes (loop)") },
  ],
  roles: [
    { id: "gm-designer", name: b("游戏系统策划", "Game Designer"), title: "Game Designer", soc: "15-1255.01", slot: "design", turns: b("定义核心玩法机制、系统与设计文档", "Define core mechanics, systems & the GDD"), conf: "high" },
    { id: "gm-level", name: b("关卡设计师", "Level Designer"), title: "Level Designer", slot: "design", emerging: true, turns: b("搭建关卡布局、白盒场景与节奏", "Build level layout, whitebox, pacing"), conf: "medium" },
    { id: "gm-narrative", name: b("叙事设计师", "Narrative Designer"), title: "Narrative Designer / Writer", soc: "27-3043", slot: "design", turns: b("编写剧情、对白与角色弧线", "Write story, dialogue & character arcs"), conf: "medium" },
    { id: "gm-concept", name: b("概念原画", "Concept Artist"), title: "Concept Artist", soc: "27-1014", slot: "art", turns: b("产出美术风格设定与视觉基调", "Set the visual style & direction"), conf: "medium" },
    { id: "gm-3d", name: b("3D 建模师", "3D Artist"), title: "3D Artist / Modeler", soc: "27-1014", slot: "art", turns: b("建模、贴图、材质", "Model, texture, material"), conf: "high" },
    { id: "gm-anim", name: b("动画师", "Animator"), title: "Animator", soc: "27-1014", slot: "art", turns: b("角色与场景动画、骨骼动作", "Character & scene animation, rigging"), conf: "high" },
    { id: "gm-techart", name: b("技术美术", "Technical Artist"), title: "Technical Artist", slot: "art", emerging: true, turns: b("着色器、资产优化、导入管线（美术↔引擎桥）", "Shaders, asset optimization, import pipeline"), conf: "medium" },
    { id: "gm-gameplay", name: b("玩法程序", "Gameplay Programmer"), title: "Gameplay Programmer", soc: "15-1252", slot: "code", turns: b("实现玩法逻辑、角色控制、AI、物理", "Implement gameplay, control, AI, physics"), conf: "high" },
    { id: "gm-engine", name: b("引擎与图形程序", "Engine Programmer"), title: "Engine / Graphics Programmer", soc: "15-1252", slot: "code", turns: b("维护引擎、渲染与工具链", "Maintain engine, rendering, tooling"), conf: "high" },
    { id: "gm-audio", name: b("音频设计师", "Audio Designer"), title: "Audio / Sound Designer", soc: "27-4014", slot: "audio", turns: b("音效、配乐与中间件事件", "SFX, score & middleware events"), conf: "medium" },
    { id: "gm-pub", name: b("游戏发行", "Game Publishing"), title: "Publishing Manager", slot: "publish", turns: b("统筹上线到推广的发行全流程", "Own launch-to-market publishing"), conf: "medium" },
    { id: "gm-ua", name: b("买量与广告优化", "User Acquisition"), title: "UA / Performance Marketer", slot: "publish", turns: b("采买流量、优化投放与 ROI", "Buy traffic, optimize UA and ROI"), conf: "medium" },
    { id: "gm-liveops", name: b("游戏运营（Liveops）", "Live Operations"), title: "Live Ops Manager", slot: "publish", turns: b("版本、活动、付费与数据的在线运营", "Version, events, monetization, data"), conf: "medium" },
    { id: "gm-esports", name: b("电竞与社区运营", "Esports & Community"), title: "Esports / Community Ops", slot: "publish", emerging: true, turns: b("赛事、主播与玩家社区经营", "Tournaments, streamers, community"), conf: "low" },
    { id: "gm-qa", name: b("QA 测试", "QA Tester"), title: "QA Analyst / Tester", soc: "15-1253", slot: "qa", turns: b("执行测试、记录缺陷、验证修复", "Test, log defects, verify fixes"), conf: "high" },
    { id: "gm-producer", name: b("游戏制作人", "Producer"), title: "Producer", slot: "build", emerging: true, turns: b("统筹排期、scope 与里程碑，跨线协调", "Own schedule, scope, milestones; coordinate lanes"), conf: "medium" },
  ],
  hub: "gm-producer",
  keystone: b("上线的游戏 / 流水", "The live game / revenue"),
  handoffs: [
    { from: "gm-designer", to: "gm-gameplay", gives: b("设计文档 / 机制规格 GDD", "Design doc / mechanics spec"), src: "ONET", conf: "high" },
    { from: "gm-level", to: "gm-gameplay", gives: b("关卡布局 / 白盒", "Level layout / whitebox"), src: "JD", conf: "high" },
    { from: "gm-narrative", to: "gm-designer", gives: b("剧本 / 对白脚本", "Script / dialogue"), src: "JD", conf: "high" },
    { from: "gm-concept", to: "gm-3d", gives: b("概念设定图 / 风格指南", "Concept sheets / style guide"), src: "JD", conf: "high" },
    { from: "gm-3d", to: "gm-anim", gives: b("已绑骨骼的模型", "Rigged models"), src: "manual", conf: "high" },
    { from: "gm-anim", to: "gm-techart", gives: b("动画序列资产", "Animation assets"), src: "JD", conf: "medium" },
    { from: "gm-techart", to: "gm-engine", gives: b("着色器 + 优化资产 + 导入管线", "Shaders + optimized assets + pipeline"), src: "JD", conf: "high" },
    { from: "gm-audio", to: "gm-gameplay", gives: b("音效资源 + 中间件事件", "Audio + middleware events"), src: "JD", conf: "high" },
    { from: "gm-gameplay", to: "gm-producer", gives: b("玩法逻辑 → 集成进 build", "Gameplay → into the build"), src: "manual", conf: "high" },
    { from: "gm-engine", to: "gm-producer", gives: b("引擎 / 资产 → 集成进 build", "Engine / assets → into the build"), src: "manual", conf: "high" },
    { from: "gm-producer", to: "gm-qa", gives: b("可测试的 build / 新版本", "A testable build"), src: "manual", conf: "high" },
    { from: "gm-qa", to: "gm-gameplay", gives: b("缺陷报告（打回返工）", "Defect report (loop back)"), src: "ONET", conf: "high", loop: true },
    { from: "gm-qa", to: "gm-3d", gives: b("美术缺陷（打回返工）", "Art defect (loop back)"), src: "ONET", conf: "high", loop: true },
    { from: "gm-designer", to: "gm-qa", gives: b("验收标准 / 测试用例", "Acceptance criteria / test cases"), src: "ONET", conf: "medium" },
    { from: "gm-producer", to: "gm-pub", gives: b("过检的版本 → 上线发行", "A QA-passed build → to market"), src: "manual", conf: "medium" },
    { from: "gm-pub", to: "gm-ua", gives: b("上线的产品 → 买量推广", "Launched product → user acquisition"), src: "JD", conf: "medium" },
    { from: "gm-ua", to: "gm-liveops", gives: b("导入的玩家 → 运营留存", "Acquired players → liveops"), src: "JD", conf: "low" },
    { from: "gm-esports", to: "gm-liveops", gives: b("赛事与社区热度 → 反哺运营", "Tournament & community buzz → liveops"), src: "manual", conf: "low" },
    { from: "gm-liveops", to: "gm-designer", gives: b("运营数据与玩家反馈（打回迭代）", "Liveops data & player feedback (loop back)"), src: "manual", conf: "low", loop: true },
  ],
  mobility: [
    { from: "gm-level", to: "gm-designer", note: b("关卡设计转系统设计", "Level → systems design") },
    { from: "gm-3d", to: "gm-techart", note: b("3D 美术转技术美术", "3D artist → technical artist") },
    { from: "gm-qa", to: "gm-gameplay", note: b("QA 转玩法程序", "QA → gameplay programming") },
    { from: "gm-ua", to: "gm-liveops", note: b("买量转综合运营", "UA → live operations") },
  ],
};

/* ============================================================================
   ③ 分层技术栈 — AI 基础设施
   ============================================================================ */
const aiInfra: Industry = {
  id: "ai-infra",
  name: b("AI 基础设施", "AI infrastructure"),
  archetype: "stack",
  tagline: b(
    "AI 基础设施由芯片、算力平台、基础模型、开发工具和应用逐层构成。底层能力向上支撑，上层需求向下反馈。",
    "AI infrastructure is organized across chips, compute platforms, foundation models, development tools, and applications. Lower layers provide capabilities upward, while application requirements flow back down."
  ),
  frame: "Layered stack · O*NET · current JDs",
  scope: { kind: "industry", note: b("行业概览：展示从芯片到应用、跨企业协作的产业分层。", "Industry overview of the cross-company layers from chips to applications.") },
  slots: [
    { id: "l1-chip", label: b("芯片 / 硬件", "Chip"), note: b("裸算力单元 + 驱动接口", "Raw compute + driver interface") },
    { id: "l2-cloud", label: b("算力平台", "Cloud"), note: b("可调度的 GPU 集群与平台", "Schedulable GPU clusters & platform") },
    { id: "l3-model", label: b("基础模型", "Model"), note: b("可复用的模型权重", "Reusable model weights") },
    { id: "l4-tools", label: b("工具链", "Tooling"), note: b("数据、部署、serving、Agent 框架", "Data, deploy, serving, agent frameworks") },
    { id: "l5-app", label: b("应用", "Application"), note: b("把模型能力变成用户用得上的东西", "Turn model capability into something users use") },
  ],
  roles: [
    { id: "ai-hw", name: b("AI 芯片硬件工程师", "Hardware Engineer"), title: "Computer Hardware Engineer", soc: "17-2061", slot: "l1-chip", turns: b("设计处理器、加速卡与电路板", "Design processors, accelerators, boards"), conf: "high" },
    { id: "ai-ee", name: b("半导体电子工程师", "Electronics Engineer"), title: "Electronics Engineer", soc: "17-2072", slot: "l1-chip", turns: b("器件、制程、封装等物理实现", "Devices, process, packaging"), conf: "high" },
    { id: "ai-infra-eng", name: b("AI 基础设施与集群工程师", "Infrastructure Engineer"), title: "AI-HPC Cluster Engineer", slot: "l2-cloud", emerging: true, turns: b("设计运维 GPU 集群、调度、网络存储", "Build & run GPU clusters, scheduling, storage"), conf: "medium" },
    { id: "ai-sre", name: b("站点可靠性工程师", "SRE"), title: "Site Reliability Engineer (ML)", slot: "l2-cloud", emerging: true, turns: b("保障算力平台稳定、监控、扩缩容", "Keep the platform stable, monitored, scaling"), conf: "medium" },
    { id: "ai-rs", name: b("研究科学家", "Research Scientist"), title: "Research Scientist", slot: "l3-model", emerging: true, turns: b("提出新算法、模型架构与原创思路", "New algorithms, architectures, original ideas"), conf: "low" },
    { id: "ai-re", name: b("研究工程师", "Research Engineer"), title: "Research Engineer", slot: "l3-model", emerging: true, turns: b("把研究想法搭成实验、跑通训练", "Turn ideas into experiments, land training runs"), conf: "low" },
    { id: "ai-mle", name: b("机器学习工程师", "ML Engineer"), title: "Machine Learning Engineer", slot: "l3-model", emerging: true, turns: b("把验证过的模型工程化、规模化部署", "Productionize & scale the validated model"), conf: "medium" },
    { id: "ai-de", name: b("数据工程师", "Data Engineer"), title: "Data Engineer", slot: "l4-tools", emerging: true, turns: b("建清洗好的数据与特征管线供训练", "Build clean data & feature pipelines"), conf: "medium" },
    { id: "ai-mlops", name: b("MLOps 工程师", "MLOps Engineer"), title: "MLOps Engineer", slot: "l4-tools", emerging: true, turns: b("模型版本、部署、监控、serving", "Model versioning, deploy, monitor, serving"), conf: "low" },
    { id: "ai-aie", name: b("AI 应用工程师", "AI Engineer"), title: "AI Engineer (LLM / RAG / Agent)", slot: "l5-app", emerging: true, turns: b("把 LLM 集成进产品（RAG / Agent）", "Integrate LLMs into products (RAG / agents)"), conf: "low" },
    { id: "ai-pm", name: b("AI 产品经理", "AI Product Manager"), title: "AI Product Manager", slot: "l5-app", emerging: true, turns: b("定义 AI 用例、可行性与 eval 指标", "Define use cases, feasibility & eval metrics"), conf: "medium" },
    { id: "ai-fde", name: b("前向部署工程师", "Forward Deployed Engineer"), title: "Forward Deployed Engineer", slot: "l5-app", emerging: true, turns: b("驻客户现场把模型定制落地到生产", "Land & customize models in production on-site"), conf: "low" },
  ],
  handoffs: [
    { from: "ai-ee", to: "ai-hw", gives: b("制程、器件与封装", "Process, devices, packaging"), src: "ONET", conf: "high" },
    { from: "ai-hw", to: "ai-infra-eng", gives: b("GPU / 加速器 + 驱动接口", "GPU / accelerator + driver interface"), src: "manual", conf: "high" },
    { from: "ai-infra-eng", to: "ai-sre", gives: b("搭好的 GPU 集群", "A built GPU cluster"), src: "JD", conf: "high" },
    { from: "ai-sre", to: "ai-re", gives: b("稳定可调度的算力平台", "Stable, schedulable compute"), src: "JD", conf: "high" },
    { from: "ai-de", to: "ai-rs", gives: b("清洗好的训练数据 / 特征", "Clean training data / features"), src: "JD", conf: "high" },
    { from: "ai-rs", to: "ai-re", gives: b("算法 / 模型架构设想", "Algorithm / architecture idea"), src: "manual", conf: "high" },
    { from: "ai-re", to: "ai-mle", gives: b("训练好的模型权重 checkpoint", "Trained checkpoint / weights"), src: "manual", conf: "medium" },
    { from: "ai-mle", to: "ai-mlops", gives: b("可部署的模型", "A deployable model"), src: "JD", conf: "high" },
    { from: "ai-mlops", to: "ai-aie", gives: b("推理服务 / API 端点", "Inference service / API endpoint"), src: "JD", conf: "high" },
    { from: "ai-aie", to: "ai-pm", gives: b("集成进产品的 AI 功能", "AI features wired into the product"), src: "JD", conf: "medium" },
    { from: "ai-pm", to: "ai-fde", gives: b("产品定义 / 用例 / 优先级", "Product definition / use cases"), src: "JD", conf: "medium" },
    { from: "ai-fde", to: "OUT", gives: b("落地的定制 AI 系统", "A landed, customized AI system"), src: "JD", conf: "medium" },
    { from: "ai-pm", to: "ai-mle", gives: b("模型能力需求 / eval 标准（需求向下）", "Capability needs / eval bar (demand down)"), src: "JD", conf: "medium", loop: true },
    { from: "ai-de", to: "ai-mlops", gives: b("特征库 / 数据版本", "Feature store / data versions"), src: "JD", conf: "medium" },
  ],
  mobility: [
    { from: "ai-re", to: "ai-rs", note: b("研究工程师转研究科学家", "Research engineer → scientist") },
    { from: "ai-mle", to: "ai-aie", note: b("ML 工程师转 AI 应用工程师", "MLE → AI engineer") },
    { from: "ai-de", to: "ai-mle", note: b("数据工程师转 ML 工程师", "Data engineer → MLE") },
  ],
};

/* ============================================================================
   ⑥ 循环飞轮 — 电商自营（1P 零售）
   ============================================================================ */
const ecommerce: Industry = {
  id: "ecommerce",
  name: b("电商自营", "E-commerce (1P retail)"),
  archetype: "flywheel",
  tagline: b(
    "更具竞争力的价格带动流量与销量，规模效应进一步降低单位成本；交易数据持续支持选品、定价与补货决策。",
    "Competitive pricing drives traffic and sales, while scale reduces unit costs. Transaction data continuously informs assortment, pricing, and replenishment decisions."
  ),
  frame: "Amazon flywheel (Collins/Bezos) · O*NET",
  scope: { kind: "company", note: b("企业视角：以自营电商为例，重点展示价格、规模与数据形成的经营飞轮。", "Company view of first-party e-commerce, focused on the operating flywheel created by pricing, scale, and data.") },
  keystone: b("顾客与规模增长", "Customer & scale growth"),
  slots: [
    { id: "select", label: b("选品扩容", "Selection"), note: b("引入货源与 SKU，喂给定价", "Bring in supply & SKUs → pricing") },
    { id: "pricing", label: b("定价", "Pricing"), note: b("把选品变成低价钩子，喂给流量", "Turn selection into a price hook → traffic") },
    { id: "traffic", label: b("流量获取", "Traffic"), note: b("把价盘变成到站顾客，喂给转化", "Turn the price into visitors → conversion") },
    { id: "convert", label: b("转化体验", "Conversion"), note: b("把访客变成订单与复购", "Turn visitors into orders & repeat") },
    { id: "fulfill", label: b("履约规模化", "Fulfillment"), note: b("规模越大单均成本越低，回流定价", "Scale lowers unit cost → back to pricing") },
    { id: "optimize", label: b("数据优化", "Optimization"), note: b("把成交数据回灌选品、定价、转化", "Feed sales data back to selection, pricing, conversion") },
  ],
  roles: [
    { id: "ec-buyer", name: b("买手采购", "Retail Buyer"), title: "Wholesale & Retail Buyer", soc: "13-1022", slot: "select", turns: b("按销量趋势选货下单", "Choose & order by demand trend"), conf: "high" },
    { id: "ec-vendor", name: b("品类与供应商经理", "Category Manager"), title: "Category / Vendor Manager", slot: "select", emerging: true, turns: b("谈判引入商品与进价，产出选品成本卡", "Negotiate supply & cost → selection & COGS"), conf: "medium" },
    { id: "ec-pricing", name: b("定价分析师", "Pricing Analyst"), title: "Pricing Analyst", slot: "pricing", emerging: true, turns: b("把进价、竞品、弹性变成有竞争力的售价", "Cost + competition + elasticity → price"), conf: "low" },
    { id: "ec-retailmedia", name: b("零售媒体与效果营销经理", "Retail Media Manager"), title: "Retail Media / Performance Manager", soc: "11-2021", slot: "traffic", emerging: true, turns: b("把低价好货变成站内广告与到站流量", "Deals → ads & on-site traffic"), conf: "medium" },
    { id: "ec-seo", name: b("搜索营销策略师", "Search Marketing Strategist"), title: "Search Marketing Strategist", soc: "13-1161.01", slot: "traffic", turns: b("做搜索可见度，把商品变成可被搜到的流量", "Search visibility → discoverable traffic"), conf: "high" },
    { id: "ec-pm", name: b("产品经理", "Product Manager"), title: "Product Manager", slot: "convert", emerging: true, turns: b("定义漏斗与功能，把流量转成订单与复购", "Define funnel & features → orders & repeat"), conf: "low" },
    { id: "ec-ux", name: b("用户体验设计师", "UX Designer"), title: "Web & Digital Interface Designer", soc: "15-1255", slot: "convert", turns: b("改详情页与结算，把访客点击变成成交", "Improve PDP & checkout → conversions"), conf: "high" },
    { id: "ec-logistics", name: b("物流分析师", "Logistics Analyst"), title: "Logistics Analyst", soc: "13-1081.02", slot: "fulfill", turns: b("优化仓配路径，把订单变成高效交付", "Optimize routes → efficient delivery"), conf: "high" },
    { id: "ec-ie", name: b("工业工程师（履约）", "Ops Engineer"), title: "Industrial Engineer", soc: "17-2112", slot: "fulfill", turns: b("优化作业流，把规模变成单均成本下降", "Optimize the FC → lower unit cost at scale"), conf: "high" },
    { id: "ec-fcmgr", name: b("履约运营经理", "Fulfillment Manager"), title: "Distribution Center Manager", soc: "11-3071", slot: "fulfill", turns: b("统管收发存运，把交付跑成稳定吞吐", "Run receive-store-ship as steady throughput"), conf: "high" },
    { id: "ec-instock", name: b("需求计划与库存分析", "In-Stock Manager"), title: "Demand Planner / In-Stock Manager", soc: "13-1081.02", slot: "optimize", turns: b("把成交与库存数据变成补货单，回灌选品", "Sales + inventory → restock, back to selection"), conf: "high" },
    { id: "ec-ds", name: b("数据科学家", "Data Scientist"), title: "Data Scientist", soc: "15-2051", slot: "optimize", turns: b("把行为数据训成预测、推荐与自动定价", "Behavior data → forecast, recs, auto-pricing"), conf: "high" },
    { id: "ec-swe", name: b("软件工程师（推荐与定价引擎）", "Software Engineer"), title: "Software Developer", soc: "15-1252", slot: "optimize", turns: b("把模型做成平台能力，让整环自动转", "Turn models into a platform the loop runs on"), conf: "high" },
  ],
  handoffs: [
    { from: "ec-buyer", to: "ec-vendor", gives: b("品类进货计划 / 选品建议", "Category buying plan / selection"), src: "ONET", conf: "high" },
    { from: "ec-vendor", to: "ec-pricing", gives: b("进价成本卡 COGS + 新 SKU 清单", "COGS card + new SKUs"), src: "JD", conf: "high" },
    { from: "ec-pricing", to: "ec-retailmedia", gives: b("可打的低价 / 促销价盘", "The price to advertise"), src: "manual", conf: "medium" },
    { from: "ec-seo", to: "ec-retailmedia", gives: b("SEO / 关键词与搜索可见度", "SEO & search visibility"), src: "ONET", conf: "high" },
    { from: "ec-retailmedia", to: "ec-ux", gives: b("到站流量 + 广告落地流", "On-site traffic + landing"), src: "manual", conf: "medium" },
    { from: "ec-ux", to: "ec-pm", gives: b("详情页 / 结算漏斗改版", "PDP / checkout revisions"), src: "ONET", conf: "high" },
    { from: "ec-pm", to: "ec-fcmgr", gives: b("成交订单流（待履约）", "Order flow to fulfill"), src: "manual", conf: "high" },
    { from: "ec-fcmgr", to: "ec-ie", gives: b("履约吞吐 + 成本数据", "Throughput + cost data"), src: "ONET", conf: "high" },
    { from: "ec-ie", to: "ec-pricing", gives: b("规模化后单均成本下降 → 可再降价", "Lower unit cost at scale → cut price again"), src: "manual", conf: "medium", loop: true },
    { from: "ec-logistics", to: "ec-instock", gives: b("库存周转 + 缺货 / 滞销信号", "Turnover + stockout / dead-stock signals"), src: "ONET", conf: "high" },
    { from: "ec-instock", to: "ec-vendor", gives: b("补货订单 + 该引入 / 淘汰 SKU", "Restock + which SKUs to add / cut"), src: "JD", conf: "high", loop: true },
    { from: "ec-ds", to: "ec-pricing", gives: b("价格弹性 / 自动调价模型", "Elasticity / auto-pricing model"), src: "manual", conf: "medium", loop: true },
    { from: "ec-ds", to: "ec-ux", gives: b("推荐引擎 + 个性化（提转化）", "Recommender + personalization"), src: "manual", conf: "medium", loop: true },
    { from: "ec-swe", to: "ec-ds", gives: b("把模型平台化、规模化运行", "Platformize & scale the models"), src: "manual", conf: "medium" },
  ],
  mobility: [
    { from: "ec-buyer", to: "ec-vendor", note: b("买手晋升品类经理", "Buyer → category manager") },
    { from: "ec-ds", to: "ec-pm", note: b("数据科学家转产品经理", "Data scientist → PM") },
    { from: "ec-ux", to: "ec-pm", note: b("设计师转产品经理", "Designer → PM") },
  ],
};

const consulting: Industry = {
  id: "consulting",
  name: { zh: "管理咨询", en: "Management consulting" },
  archetype: "funnel",
  tagline: {
    zh: "项目线索依次经过签约、范围界定、团队配置、分析交付、客户汇报与实施支持；人员配置随项目阶段形成清晰的分工层级。",
    en: "Engagement opportunities move through contracting, scoping, staffing, analysis, client presentation, and implementation support, with responsibilities clearly distributed by seniority at each stage."
  },
  frame: "APQC PCF · O*NET 13-1111 · 杠杆金字塔 (finder–minder–grinder)",
  scope: { kind: "industry", note: b("行业概览：展示管理咨询项目从签约到实施支持的典型周期。", "Industry overview of a representative consulting engagement from contracting through implementation support.") },
  slots: [
    { id: "sell", label: { zh: "售前赢单", en: "Sell" }, note: { zh: "把客户关系变成签约项目", en: "Turn relationships into signed engagements" } },
    { id: "scope", label: { zh: "立项定义", en: "Scope" }, note: { zh: "把模糊难题变成问题陈述与工作计划", en: "Turn a vague problem into a problem statement and workplan" } },
    { id: "staff", label: { zh: "组队", en: "Staff" }, note: { zh: "把用人需求变成配齐的团队", en: "Turn a resourcing need into a staffed team" } },
    { id: "deliver", label: { zh: "交付分析", en: "Deliver" }, note: { zh: "把数据与访谈变成分析结论", en: "Turn data and interviews into findings" } },
    { id: "present", label: { zh: "汇报交付", en: "Present" }, note: { zh: "把分析结论变成可决策的建议", en: "Turn findings into a decision-ready recommendation" } },
    { id: "impl", label: { zh: "落地支持", en: "Implement" }, note: { zh: "把建议变成客户端的实际改进", en: "Turn the recommendation into realized change" } }
  ],
  roles: [
    { id: "co-partner", name: { zh: "合伙人", en: "Partner" }, title: "Partner", soc: "13-1111", slot: "sell", tier: "senior", turns: { zh: "把客户关系与信任变成签约的咨询项目", en: "Turn client relationships and trust into signed engagements" }, conf: "high" },
    { id: "co-principal", name: { zh: "董事与副合伙人", en: "Principal" }, title: "Principal", soc: "13-1111", slot: "present", tier: "senior", turns: { zh: "把团队的分析变成客户能拍板的建议", en: "Turn the team's analysis into a recommendation the client can sign off on" }, conf: "high" },
    { id: "co-em", name: { zh: "项目经理", en: "Engagement Manager" }, title: "Engagement Manager", soc: "13-1111", slot: "scope", tier: "mid", turns: { zh: "把模糊的商业难题变成问题陈述、假设树与工作计划", en: "Turn a vague business problem into a problem statement, hypothesis tree, and workplan" }, conf: "high" },
    { id: "co-consultant", name: { zh: "咨询顾问", en: "Consultant" }, title: "Consultant", soc: "13-1111", slot: "deliver", tier: "mid", turns: { zh: "把工作计划里的模块变成结论与故事线初稿", en: "Turn workplan modules into conclusions and a draft storyline" }, conf: "high" },
    { id: "co-analyst", name: { zh: "分析师", en: "Business Analyst" }, title: "Business Analyst", soc: "13-1111", slot: "deliver", tier: "junior", turns: { zh: "把研究、数据与访谈变成分析结果与图表", en: "Turn research, data, and interviews into findings and charts" }, conf: "high" },
    { id: "co-impl", name: { zh: "实施顾问", en: "Implementation Consultant" }, title: "Implementation Consultant", soc: "13-1111", slot: "impl", tier: "mid", turns: { zh: "把纸面建议变成客户端跑起来的实际改进", en: "Turn a paper recommendation into change running at the client" }, conf: "high" },
    { id: "co-staffing", name: { zh: "人员调配经理", en: "Staffing Manager" }, title: "Staffing Manager", soc: "13-1071", slot: "staff", turns: { zh: "把项目的用人需求变成配齐技能的团队", en: "Turn a project's resourcing need into a skills-matched team" }, conf: "medium", support: true },
    { id: "co-research", name: { zh: "研究与知识分析师", en: "Research & Knowledge Analyst" }, title: "Research Analyst", soc: "13-1161", slot: "deliver", turns: { zh: "把公开信息与数据库变成行业与市场研究包", en: "Turn public sources and databases into an industry and market research pack" }, conf: "medium", support: true },
    { id: "co-data", name: { zh: "数据科学家", en: "Data Scientist" }, title: "Data Scientist", soc: "15-2051", slot: "deliver", turns: { zh: "把原始数据变成模型与量化洞察", en: "Turn raw data into models and quantified insight" }, conf: "medium", support: true },
    { id: "co-viz", name: { zh: "可视化与演示设计", en: "Visual Graphics Specialist" }, title: "Visual Graphics Specialist", soc: "27-1024", slot: "deliver", turns: { zh: "把粗糙结论变成清晰的图表与演示页", en: "Turn rough conclusions into clean charts and slides" }, conf: "medium", support: true },
    { id: "co-expert", name: { zh: "专家网络研究员", en: "Expert Network Associate" }, title: "Expert Network Associate", slot: "deliver", turns: { zh: "把访谈需求变成对口专家与访谈纪要", en: "Turn an interview need into matched experts and call notes" }, conf: "low", emerging: true, support: true }
  ],
  handoffs: [
    { from: "co-partner", to: "co-em", gives: { zh: "已签约的项目与商业问题", en: "Signed engagement and business question" }, src: "manual", conf: "medium" },
    { from: "co-em", to: "co-staffing", gives: { zh: "用人需求与技能画像", en: "Staffing request and skill profile" }, src: "JD", conf: "medium" },
    { from: "co-staffing", to: "co-consultant", gives: { zh: "配齐技能、可开工的项目团队", en: "A staffed team ready to start" }, src: "JD", conf: "low" },
    { from: "co-em", to: "co-consultant", gives: { zh: "问题陈述、假设树与工作计划", en: "Problem statement, hypothesis tree, and workplan" }, src: "manual", conf: "high" },
    { from: "co-consultant", to: "co-analyst", gives: { zh: "拆好的分析模块与数据需求", en: "Broken-down analysis modules and data asks" }, src: "manual", conf: "high" },
    { from: "co-research", to: "co-analyst", gives: { zh: "行业与市场研究包", en: "Industry and market research pack" }, src: "ONET", conf: "medium" },
    { from: "co-expert", to: "co-analyst", gives: { zh: "对口专家的访谈纪要", en: "Notes from matched-expert calls" }, src: "JD", conf: "low" },
    { from: "co-data", to: "co-analyst", gives: { zh: "数据模型与量化洞察", en: "Data models and quantified insight" }, src: "ONET", conf: "medium" },
    { from: "co-analyst", to: "co-consultant", gives: { zh: "分析结果与图表初稿", en: "Findings and draft charts" }, src: "manual", conf: "high" },
    { from: "co-viz", to: "co-consultant", gives: { zh: "精修图表与演示页", en: "Polished charts and slides" }, src: "JD", conf: "medium" },
    { from: "co-consultant", to: "co-em", gives: { zh: "模块结论与故事线初稿", en: "Module conclusions and a draft storyline" }, src: "manual", conf: "high" },
    { from: "co-em", to: "co-principal", gives: { zh: "完整故事线与建议初稿", en: "Full storyline and draft recommendation" }, src: "manual", conf: "medium" },
    { from: "co-principal", to: "co-partner", gives: { zh: "客户终稿建议与汇报材料", en: "Client-ready deck for the readout" }, src: "manual", conf: "medium" },
    { from: "co-partner", to: "OUT", gives: { zh: "交付给客户的战略建议与决策方案", en: "Strategic recommendation delivered to the client" }, src: "manual", conf: "high" },
    { from: "co-principal", to: "co-impl", gives: { zh: "落地路线图与责任分工", en: "Implementation roadmap and ownership" }, src: "manual", conf: "medium" },
    { from: "co-impl", to: "co-partner", gives: { zh: "客户成效与续约、新单线索", en: "Client results and renewal or referral leads" }, src: "manual", conf: "medium", loop: true }
  ],
  loop: { from: "impl", to: "sell", label: { zh: "交付见效 → 续约与新项目", en: "results delivered → renewals & new projects" } },
  mobility: [
    { from: "co-analyst", to: "co-consultant", note: { zh: "分析师积累 2–3 年、过考核升为顾问", en: "Analyst → consultant after 2–3 years" } },
    { from: "co-consultant", to: "co-em", note: { zh: "顾问能独立带模块后升项目经理（up-or-out）", en: "Consultant → engagement manager (up-or-out)" } },
    { from: "co-em", to: "co-partner", note: { zh: "约 5–10% 项目经理经董事一级晋升合伙人", en: "~5–10% of managers make partner" } },
    { from: "co-research", to: "co-consultant", note: { zh: "知识/研究支持岗转入顾问交付轨", en: "Research support → consultant track" } }
  ]
};

const saas: Industry = {
  id: "saas",
  name: { zh: "订阅制 SaaS", en: "Subscription SaaS" },
  archetype: "flywheel",
  tagline: {
    zh: "客户生命周期从获客延伸至上线、使用、续约、增购与推荐；产品数据和客户反馈持续支持留存与增长。",
    en: "The customer lifecycle extends from acquisition through onboarding, adoption, renewal, expansion, and advocacy. Product data and customer feedback continuously support retention and growth.",
  },
  frame: "SaaS 客户生命周期飞轮 · O*NET",
  scope: { kind: "company", note: b("企业视角：展示订阅制软件公司的完整客户生命周期。", "Company view of the full customer lifecycle in a subscription software business.") },
  keystone: { zh: "净收入留存 / ARR", en: "Net revenue retention / ARR" },
  slots: [
    { id: "acquire", label: { zh: "获客", en: "Acquire" }, note: { zh: "营销与销售把陌生人变成客户", en: "marketing & sales turn strangers into customers" } },
    { id: "onboard", label: { zh: "启用上手", en: "Onboard" }, note: { zh: "把签约客户配置上线", en: "get the signed account live" } },
    { id: "adopt", label: { zh: "采纳留存", en: "Adopt & retain" }, note: { zh: "让客户真正用起来、留下来", en: "drive real usage and retention" } },
    { id: "expand", label: { zh: "增购扩展", en: "Expand" }, note: { zh: "续约与增购把账户做大", en: "renew and upsell to grow the account" } },
    { id: "advocate", label: { zh: "口碑推荐", en: "Advocate" }, note: { zh: "满意客户带来转介绍", en: "happy customers refer new ones" } },
    { id: "data", label: { zh: "产品数据回流", en: "Product & data" }, note: { zh: "产品与数据反哺整个环", en: "product and data feed back into the loop" } },
  ],
  roles: [
    { id: "saas-mktg", name: { zh: "市场经理", en: "Marketing Manager" }, title: "Marketing Manager", soc: "11-2021", slot: "acquire", tier: "senior", turns: { zh: "定获客策略、分预算与定位", en: "Set acquisition strategy, budget, positioning" }, conf: "high" },
    { id: "saas-demandgen", name: { zh: "需求生成专员", en: "Demand Gen Specialist" }, title: "Marketing Specialist", soc: "13-1161", slot: "acquire", tier: "junior", turns: { zh: "做内容与投放，产出营销线索", en: "Run content & campaigns into leads" }, conf: "medium" },
    { id: "saas-sdr", name: { zh: "销售开发代表", en: "Sales Development Rep" }, title: "Sales Development Representative", slot: "acquire", tier: "junior", turns: { zh: "筛线索、约演示、递合格商机", en: "Qualify leads, book demos" }, conf: "low", emerging: true },
    { id: "saas-ae", name: { zh: "客户执行", en: "Account Executive" }, title: "Sales Representative (Services)", soc: "41-3091", slot: "acquire", tier: "mid", turns: { zh: "跟进商机、谈判成单", en: "Work deals to close" }, conf: "medium" },
    { id: "saas-se", name: { zh: "解决方案工程师", en: "Solutions Engineer" }, title: "Sales Engineer", soc: "41-9031", slot: "onboard", tier: "senior", support: true, turns: { zh: "做演示与 POC，攻技术验证", en: "Demos, POCs, technical wins" }, conf: "high" },
    { id: "saas-impl", name: { zh: "实施顾问", en: "Implementation Consultant" }, title: "Project Management Specialist", soc: "13-1082", slot: "onboard", tier: "mid", turns: { zh: "按项目把客户配置上线", en: "Configure and launch the account" }, conf: "medium" },
    { id: "saas-csm", name: { zh: "客户成功经理", en: "Customer Success Manager" }, title: "Customer Success Manager", slot: "adopt", tier: "mid", turns: { zh: "盯采纳与健康度、防流失", en: "Drive adoption and health, prevent churn" }, conf: "low", emerging: true },
    { id: "saas-pm", name: { zh: "产品经理", en: "Product Manager" }, title: "Product Manager", slot: "data", tier: "senior", turns: { zh: "把洞察与数据变成路线图", en: "Turn insight and data into a roadmap" }, conf: "medium" },
    { id: "saas-swe", name: { zh: "软件工程师", en: "Software Developer" }, title: "Software Developer", soc: "15-1252", slot: "data", tier: "mid", support: true, turns: { zh: "按需求造功能、埋数据", en: "Build features, instrument telemetry" }, conf: "high" },
    { id: "saas-ds", name: { zh: "数据科学家", en: "Data Scientist" }, title: "Data Scientist", soc: "15-2051", slot: "data", tier: "mid", turns: { zh: "把使用数据做成模型与洞察", en: "Usage data into models and insight" }, conf: "high" },
    { id: "saas-growth", name: { zh: "增长负责人", en: "Growth Lead" }, title: "Growth Lead", slot: "data", tier: "senior", turns: { zh: "用数据跑增长实验、驱动 PLG", en: "Run growth experiments, drive PLG" }, conf: "low", emerging: true },
    { id: "saas-am", name: { zh: "客户经理（续约）", en: "Account Manager" }, title: "Account Manager (Renewals)", slot: "expand", tier: "mid", turns: { zh: "做续约与增购、拉净留存", en: "Renewals and upsell, drive NRR" }, conf: "low", emerging: true },
    { id: "saas-advocacy", name: { zh: "客户口碑经理", en: "Customer Marketing Manager" }, title: "Customer Marketing Manager", soc: "13-1161", slot: "advocate", tier: "mid", turns: { zh: "把满意客户做成案例与转介绍", en: "Turn fans into case studies and referrals" }, conf: "low" },
  ],
  handoffs: [
    { from: "saas-mktg", to: "saas-demandgen", gives: { zh: "获客目标与定位", en: "Targets and positioning" }, src: "manual", conf: "medium" },
    { from: "saas-demandgen", to: "saas-sdr", gives: { zh: "营销合格线索 MQL", en: "Marketing-qualified leads" }, src: "JD", conf: "medium" },
    { from: "saas-sdr", to: "saas-ae", gives: { zh: "确认过的商机与会议", en: "Qualified opportunities & meetings" }, src: "JD", conf: "high" },
    { from: "saas-ae", to: "saas-se", gives: { zh: "技术验证需求", en: "Technical evaluation request" }, src: "JD", conf: "medium" },
    { from: "saas-ae", to: "saas-impl", gives: { zh: "已签约的新客户", en: "Closed-won account" }, src: "JD", conf: "medium" },
    { from: "saas-se", to: "saas-impl", gives: { zh: "技术方案与 POC 结果", en: "Solution design & POC results" }, src: "JD", conf: "low" },
    { from: "saas-impl", to: "saas-csm", gives: { zh: "完成上线的客户", en: "Live, onboarded account" }, src: "JD", conf: "medium" },
    { from: "saas-csm", to: "saas-am", gives: { zh: "健康、可扩展的客户", en: "Healthy account ready to expand" }, src: "manual", conf: "low" },
    { from: "saas-am", to: "saas-advocacy", gives: { zh: "满意的续约客户", en: "Renewed, happy customer" }, src: "manual", conf: "low" },
    { from: "saas-advocacy", to: "saas-mktg", gives: { zh: "客户案例与口碑素材", en: "Case studies & referrals" }, src: "manual", conf: "low", loop: true },
    { from: "saas-csm", to: "saas-pm", gives: { zh: "采纳障碍与流失原因", en: "Adoption blockers & churn reasons" }, src: "manual", conf: "medium", loop: true },
    { from: "saas-pm", to: "saas-swe", gives: { zh: "产品需求与优先级", en: "Specs and priorities" }, src: "JD", conf: "high" },
    { from: "saas-swe", to: "saas-ds", gives: { zh: "产品埋点数据", en: "Product telemetry" }, src: "manual", conf: "medium" },
    { from: "saas-ds", to: "saas-growth", gives: { zh: "分析结论与实验数据", en: "Analysis & experiment data" }, src: "manual", conf: "low" },
    { from: "saas-growth", to: "saas-demandgen", gives: { zh: "验证过的获客打法、PQL", en: "Proven acquisition plays, PQLs" }, src: "manual", conf: "low", loop: true },
    { from: "saas-pm", to: "saas-csm", gives: { zh: "新功能与采纳指引", en: "New features & enablement" }, src: "manual", conf: "low", loop: true },
  ],
  mobility: [
    { from: "saas-sdr", to: "saas-ae", note: { zh: "做满配额升 AE", en: "SDR → AE on quota" } },
    { from: "saas-csm", to: "saas-pm", note: { zh: "最懂客户痛点，转产品", en: "CSM → PM" } },
    { from: "saas-se", to: "saas-pm", note: { zh: "技术售前转产品", en: "SE → PM" } },
    { from: "saas-ds", to: "saas-growth", note: { zh: "数据转增长", en: "DS → growth" } },
  ],
};

const biopharma: Industry = {
  id: "biopharma",
  name: { zh: "生物医药研发", en: "Biopharma R&D" },
  archetype: "chain",
  tagline: {
    zh: "候选药物通过阶段闸门逐步筛选，依次完成药物发现、临床前研究、临床试验、注册申报和商业化。",
    en: "Drug candidates are progressively screened through stage gates spanning discovery, preclinical research, clinical trials, regulatory submission, and commercialization.",
  },
  frame: "新药研发 Stage-Gate · SIPOC · FDA 阶段划分",
  scope: { kind: "industry", note: b("行业概览：展示创新药研发从发现到商业化的典型阶段闸门。", "Industry overview of representative drug-development stage gates from discovery to commercialization.") },
  chainMode: "attrition",
  slots: [
    { id: "discovery", label: { zh: "药物发现", en: "Discovery" }, note: { zh: "把疾病机制变成候选分子", en: "Biology into candidate molecules" } },
    { id: "preclinical", label: { zh: "临床前", en: "Preclinical" }, note: { zh: "动物与工艺验证，申报进入人体", en: "Animal & process validation before humans" } },
    { id: "phase1", label: { zh: "I 期临床", en: "Phase I" }, note: { zh: "首次人体，看安全性与剂量", en: "First-in-human safety and dosing" } },
    { id: "phase23", label: { zh: "II/III 期临床", en: "Phase II/III" }, note: { zh: "大规模验证疗效", en: "Large-scale efficacy proof" } },
    { id: "regulatory", label: { zh: "注册申报", en: "Regulatory" }, note: { zh: "汇总全部证据申请上市", en: "Bundle evidence into a filing" } },
    { id: "launch", label: { zh: "上市与商业化", en: "Launch" }, note: { zh: "准入、定价与学术推广", en: "Access, pricing, and field medical" } },
  ],
  roles: [
    { id: "bio-target-bio", name: { zh: "靶点生物学家", en: "Target Biologist" }, title: "Biochemist / Biophysicist", soc: "19-1021", slot: "discovery", tier: "senior", turns: { zh: "把疾病机制变成可成药的靶点", en: "Turn disease biology into a druggable target" }, conf: "high" },
    { id: "bio-med-chem", name: { zh: "药物化学家", en: "Medicinal Chemist" }, title: "Chemist", soc: "19-2031", slot: "discovery", tier: "mid", turns: { zh: "把靶点变成有活性的候选分子", en: "Turn a target into active drug molecules" }, conf: "high" },
    { id: "bio-comp-bio", name: { zh: "计算生物学家", en: "Computational Biologist" }, title: "Bioinformatics Scientist", soc: "19-1029.01", slot: "discovery", tier: "mid", turns: { zh: "把组学数据变成靶点线索", en: "Turn omics data into target leads" }, conf: "high", support: true },
    { id: "bio-ai-discovery", name: { zh: "AI 药物发现科学家", en: "AI Drug Discovery Scientist" }, title: "AI Drug Discovery Scientist", slot: "discovery", tier: "mid", turns: { zh: "用 AI 生成并筛选候选分子", en: "Use AI to generate and screen molecules" }, conf: "low", emerging: true, support: true },
    { id: "bio-pharm-tox", name: { zh: "药理毒理学家", en: "Pharmacologist & Toxicologist" }, title: "Medical Scientist", soc: "19-1042", slot: "preclinical", tier: "senior", turns: { zh: "把候选分子验成安全有效的数据", en: "Test candidates into safety & efficacy data" }, conf: "high" },
    { id: "bio-cmc", name: { zh: "CMC 工艺开发", en: "CMC Process Development" }, title: "Chemical Engineer", soc: "17-2041", slot: "preclinical", tier: "mid", turns: { zh: "把实验室合成放大成可量产工艺", en: "Scale lab synthesis into a manufacturable process" }, conf: "high" },
    { id: "bio-med-director", name: { zh: "临床医学总监", en: "Clinical Medical Director" }, title: "Medical Scientist", soc: "19-1042", slot: "phase1", tier: "senior", turns: { zh: "把数据变成临床方案与医学判断", en: "Turn data into trial protocols and medical calls" }, conf: "medium" },
    { id: "bio-clin-ops", name: { zh: "临床运营（CRA）", en: "Clinical Operations (CRA)" }, title: "Clinical Research Coordinator", soc: "11-9121.01", slot: "phase1", tier: "mid", turns: { zh: "把方案落地成多中心试验数据", en: "Run protocols into multi-site trial data" }, conf: "high" },
    { id: "bio-biostat", name: { zh: "生物统计师", en: "Biostatistician" }, title: "Biostatistician", soc: "15-2041.01", slot: "phase23", tier: "mid", turns: { zh: "把临床数据变成疗效结论", en: "Turn trial data into efficacy conclusions" }, conf: "high", support: true },
    { id: "bio-cdm", name: { zh: "临床数据管理", en: "Clinical Data Manager" }, title: "Clinical Data Manager", soc: "15-2051.02", slot: "phase23", tier: "junior", turns: { zh: "把病例数据清洗成可分析数据库", en: "Clean case data into an analyzable database" }, conf: "high", support: true },
    { id: "bio-ra", name: { zh: "注册事务", en: "Regulatory Affairs" }, title: "Regulatory Affairs Specialist", soc: "13-1041.07", slot: "regulatory", tier: "mid", turns: { zh: "把全部证据汇编成上市申请", en: "Compile all evidence into a marketing application" }, conf: "high" },
    { id: "bio-msl", name: { zh: "医学联络官 (MSL)", en: "Medical Science Liaison" }, title: "Medical Scientist", soc: "19-1042", slot: "launch", tier: "senior", turns: { zh: "把临床证据传递给临床医生", en: "Carry clinical evidence to physicians" }, conf: "medium" },
    { id: "bio-market-access", name: { zh: "市场准入", en: "Market Access" }, title: "Market Access / HEOR", soc: "13-1161", slot: "launch", tier: "senior", turns: { zh: "把疗效价值变成医保准入与定价", en: "Turn clinical value into reimbursement and pricing" }, conf: "low" },
  ],
  handoffs: [
    { from: "bio-comp-bio", to: "bio-target-bio", gives: { zh: "候选靶点与通路假设（组学分析）", en: "Candidate targets from omics analysis" }, src: "ONET", conf: "medium" },
    { from: "bio-target-bio", to: "bio-med-chem", gives: { zh: "已验证的药物靶点及作用机制", en: "A validated, druggable target" }, src: "ONET", conf: "high" },
    { from: "bio-ai-discovery", to: "bio-med-chem", gives: { zh: "AI 生成的候选分子与成药性预测", en: "AI-generated candidate molecules" }, src: "JD", conf: "low" },
    { from: "bio-med-chem", to: "bio-pharm-tox", gives: { zh: "可推进的先导化合物系列", en: "A lead compound series" }, src: "ONET", conf: "high" },
    { from: "bio-med-chem", to: "bio-cmc", gives: { zh: "化合物合成路线与初始工艺", en: "Synthesis route to scale up" }, src: "ONET", conf: "medium" },
    { from: "bio-cmc", to: "bio-ra", gives: { zh: "生产工艺与质量数据（申报模块）", en: "CMC manufacturing and quality data" }, src: "manual", conf: "medium" },
    { from: "bio-pharm-tox", to: "bio-med-director", gives: { zh: "临床前安全有效性数据包（支持 IND）", en: "Preclinical safety package for the IND" }, src: "manual", conf: "high" },
    { from: "bio-med-director", to: "bio-clin-ops", gives: { zh: "临床试验方案与研究者手册", en: "Trial protocol and investigator brochure" }, src: "ONET", conf: "high" },
    { from: "bio-clin-ops", to: "bio-cdm", gives: { zh: "各研究中心的病例报告表数据", en: "Case report data from trial sites" }, src: "ONET", conf: "high" },
    { from: "bio-cdm", to: "bio-biostat", gives: { zh: "清洗锁定后的临床数据库", en: "A cleaned, locked clinical database" }, src: "ONET", conf: "high" },
    { from: "bio-biostat", to: "bio-med-director", gives: { zh: "疗效与安全性统计分析结果", en: "Statistical efficacy and safety results" }, src: "ONET", conf: "high" },
    { from: "bio-med-director", to: "bio-ra", gives: { zh: "临床研究报告与整体临床数据", en: "Clinical study report and data" }, src: "manual", conf: "high" },
    { from: "bio-ra", to: "bio-market-access", gives: { zh: "获批的产品标签与适应症", en: "Approved label and indication" }, src: "manual", conf: "medium" },
    { from: "bio-ra", to: "bio-msl", gives: { zh: "批准的临床证据与产品信息", en: "Approved clinical evidence to share" }, src: "manual", conf: "medium" },
    { from: "bio-market-access", to: "OUT", gives: { zh: "医保准入与定价（患者可及）", en: "Reimbursement and pricing for patient access" }, src: "manual", conf: "medium" },
    { from: "bio-med-director", to: "bio-target-bio", gives: { zh: "II/III 期失败反馈：靶点与机制需重评", en: "Phase II/III failure sends the target back" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "bio-clin-ops", to: "bio-ra", note: { zh: "临床监查熟悉法规后转注册", en: "monitor → regulatory" } },
    { from: "bio-comp-bio", to: "bio-ai-discovery", note: { zh: "计算生物转向 AI 药物发现", en: "comp bio → AI discovery" } },
    { from: "bio-med-chem", to: "bio-cmc", note: { zh: "药物化学转工艺放大", en: "med chem → process dev" } },
    { from: "bio-msl", to: "bio-market-access", note: { zh: "医学联络转市场准入商业侧", en: "MSL → market access" } },
  ],
};

const film: Industry = {
  id: "film",
  name: { zh: "影视 / 剧集制作", en: "Film & TV production" },
  archetype: "pipeline",
  tagline: {
    zh: "编剧、美术、摄制与后期团队并行推进，各项成果汇聚为成片，完成审核后发布。",
    en: "Writing, art, production, and post-production teams work in parallel. Their output converges into a final cut that is released after review and approval.",
  },
  frame: "script-to-screen · O*NET",
  scope: { kind: "industry", note: b("行业概览：展示影视项目从开发到审核发布的典型制作流程。", "Industry overview of a representative film-production process from development through approval and release.") },
  hub: "film-producer",
  keystone: { zh: "成片 / 上线", en: "The final cut / release" },
  slots: [
    { id: "dev", label: { zh: "剧本开发", en: "Development" }, note: { zh: "剧本、策划", en: "script & story" } },
    { id: "art", label: { zh: "美术", en: "Art" }, note: { zh: "美术、置景、造型", en: "design, sets, look" } },
    { id: "shoot", label: { zh: "摄制", en: "Production" }, note: { zh: "摄影、灯光、录音", en: "camera, light, sound" } },
    { id: "post", label: { zh: "后期", en: "Post" }, note: { zh: "剪辑、调色、视效、声音", en: "edit, color, VFX, sound" } },
    { id: "build", label: { zh: "汇聚成片", en: "Assembly" }, note: { zh: "各线交付、合成母版", en: "converge lines into the master" } },
    { id: "qa", label: { zh: "审片", en: "Review" }, note: { zh: "技审、送审、打回", en: "QC, approval, kickback" } },
  ],
  roles: [
    { id: "film-writer", name: { zh: "编剧", en: "Screenwriter" }, title: "Writer / Author", soc: "27-3043", slot: "dev", tier: "senior", turns: { zh: "写剧本，定人物与结构", en: "Write the script, set characters & structure" }, conf: "high" },
    { id: "film-director", name: { zh: "导演", en: "Director" }, title: "Director", soc: "27-2012", slot: "shoot", tier: "senior", turns: { zh: "把剧本翻成镜头，现场导戏", en: "Translate script into shots, direct on set" }, conf: "high" },
    { id: "film-producer", name: { zh: "制片人", en: "Producer" }, title: "Producer", soc: "27-2012", slot: "build", tier: "senior", turns: { zh: "立项、控预算排期、统筹各线交付成片", en: "Greenlight, own budget & schedule, converge all lines" }, conf: "high" },
    { id: "film-dop", name: { zh: "摄影指导", en: "Cinematographer" }, title: "Camera Operator (Film/Video)", soc: "27-4031", slot: "shoot", tier: "senior", turns: { zh: "设计镜头与影调，掌机拍摄", en: "Design shots & look, capture footage" }, conf: "high" },
    { id: "film-production-designer", name: { zh: "美术指导", en: "Production Designer" }, title: "Art Director", soc: "27-1011", slot: "art", tier: "senior", turns: { zh: "定整体视觉与场景概念", en: "Own the visual concept & environments" }, conf: "medium" },
    { id: "film-set-designer", name: { zh: "置景设计", en: "Set Designer" }, title: "Set & Exhibit Designer", soc: "27-1027", slot: "art", tier: "mid", turns: { zh: "按概念绘图、搭建实景", en: "Draft and build physical sets" }, conf: "high" },
    { id: "film-gaffer", name: { zh: "灯光师", en: "Gaffer" }, title: "Lighting Technician", soc: "27-4015", slot: "shoot", tier: "mid", turns: { zh: "按摄影方案布光与执行", en: "Rig and execute the lighting plan" }, conf: "high" },
    { id: "film-sound-recordist", name: { zh: "现场录音师", en: "Production Sound Mixer" }, title: "Sound Engineering Technician", soc: "27-4014", slot: "shoot", tier: "mid", turns: { zh: "现场收同期声", en: "Record production sound on set" }, conf: "medium" },
    { id: "film-vp-supervisor", name: { zh: "虚拟制作总监", en: "Virtual Production Supervisor" }, title: "Virtual Production / LED Volume Supervisor", slot: "shoot", tier: "senior", emerging: true, turns: { zh: "搭 LED 虚拟棚、实时渲染环境喂机内拍摄", en: "Run the LED volume, feed real-time environments in-camera" }, conf: "low" },
    { id: "film-editor", name: { zh: "剪辑师", en: "Film Editor" }, title: "Film & Video Editor", soc: "27-4032", slot: "post", tier: "senior", turns: { zh: "剪出叙事节奏，定剪", en: "Cut for pace, lock the edit" }, conf: "high" },
    { id: "film-colorist", name: { zh: "调色师", en: "Colorist" }, title: "Colorist", slot: "post", tier: "mid", emerging: true, turns: { zh: "统一影调、二级调色", en: "Unify the look, do the color grade" }, conf: "low" },
    { id: "film-vfx", name: { zh: "视效艺术家", en: "VFX Artist" }, title: "Special Effects Artist / Animator", soc: "27-1014", slot: "post", tier: "mid", turns: { zh: "做视效镜头与合成", en: "Create and composite VFX shots" }, conf: "high" },
    { id: "film-sound-designer", name: { zh: "声音设计与混录", en: "Sound Designer & Re-recording Mixer" }, title: "Sound Engineering Technician", soc: "27-4014", slot: "post", tier: "mid", turns: { zh: "做音效设计、终混", en: "Design sound, deliver the final mix" }, conf: "medium" },
    { id: "film-qc", name: { zh: "内容技审", en: "QC & Review" }, title: "QC / Delivery Reviewer", slot: "qa", tier: "mid", emerging: true, support: true, turns: { zh: "技术质检、内容审片、送审", en: "Tech QC, content review, submit for approval" }, conf: "low" },
  ],
  handoffs: [
    { from: "film-writer", to: "film-producer", gives: { zh: "剧本定稿 → 立项预算", en: "Locked script → greenlight & budget" }, src: "manual", conf: "high" },
    { from: "film-writer", to: "film-director", gives: { zh: "剧本 → 分镜解读", en: "Script → shot breakdown" }, src: "ONET", conf: "high" },
    { from: "film-director", to: "film-dop", gives: { zh: "导演意图 → 摄影方案", en: "Director's vision → camera plan" }, src: "manual", conf: "high" },
    { from: "film-director", to: "film-production-designer", gives: { zh: "导演意图 → 视觉美术", en: "Vision → visual design" }, src: "manual", conf: "high" },
    { from: "film-production-designer", to: "film-set-designer", gives: { zh: "美术概念 → 置景搭建", en: "Concept → set build" }, src: "ONET", conf: "high" },
    { from: "film-dop", to: "film-gaffer", gives: { zh: "打光方案 → 现场布光", en: "Lighting plan → rigging" }, src: "ONET", conf: "high" },
    { from: "film-vp-supervisor", to: "film-dop", gives: { zh: "LED 实时环境 → 机内成像", en: "Real-time LED env → in-camera image" }, src: "JD", conf: "low" },
    { from: "film-dop", to: "film-editor", gives: { zh: "拍摄素材 → 剪辑", en: "Footage → editing" }, src: "manual", conf: "high" },
    { from: "film-sound-recordist", to: "film-sound-designer", gives: { zh: "现场同期声 → 声音后期", en: "Production sound → sound post" }, src: "manual", conf: "medium" },
    { from: "film-editor", to: "film-vfx", gives: { zh: "剪辑镜头 → 视效制作", en: "Edit → VFX shots" }, src: "manual", conf: "high" },
    { from: "film-vfx", to: "film-editor", gives: { zh: "视效成品回填（打回）", en: "Finished VFX plates back (loop)" }, src: "manual", conf: "medium", loop: true },
    { from: "film-editor", to: "film-colorist", gives: { zh: "定剪 → 调色", en: "Locked cut → color grade" }, src: "manual", conf: "high" },
    { from: "film-colorist", to: "film-producer", gives: { zh: "调色母版 → 交付", en: "Graded master → delivery" }, src: "manual", conf: "high" },
    { from: "film-sound-designer", to: "film-producer", gives: { zh: "终混 → 成片合成", en: "Final mix → master" }, src: "manual", conf: "medium" },
    { from: "film-producer", to: "film-qc", gives: { zh: "成片 → 送审 / 技审", en: "Master → QC & approval" }, src: "manual", conf: "medium" },
    { from: "film-qc", to: "film-editor", gives: { zh: "审片意见 → 重剪（打回）", en: "QC notes → re-edit (loop)" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "film-gaffer", to: "film-dop", note: { zh: "灯光师积累现场经验后转摄影指导", en: "gaffer → cinematographer" } },
    { from: "film-set-designer", to: "film-production-designer", note: { zh: "美术组内晋升为美术指导", en: "set designer → production designer" } },
    { from: "film-editor", to: "film-director", note: { zh: "剪辑师熟悉叙事节奏后转导演", en: "editor → directing" } },
    { from: "film-vfx", to: "film-vp-supervisor", note: { zh: "视效师转虚拟制作技术岗", en: "VFX → virtual production" } },
  ],
};

const education: Industry = {
  id: "education",
  name: { zh: "教育培训", en: "Education & training" },
  archetype: "hub",
  tagline: {
    zh: "学员从报名、评估、授课和辅导进入升学或就业成果阶段；学业顾问负责跨环节协调，成果反馈支持后续招生与服务改进。",
    en: "Learners move from enrollment and assessment through instruction and advising to academic or employment outcomes. Academic advisers coordinate across stages, while outcome data informs future recruitment and service improvements.",
  },
  frame: "学员旅程 · O*NET · 招生→评估→授课→辅导→指导→出口",
  scope: { kind: "industry", note: b("行业概览：以教学与培训机构的典型学员路径为参考。", "Industry overview based on a representative learner journey in an education and training organization.") },
  hub: "edu-advisor",
  spokes: ["enroll", "teach", "advise", "outcome"],
  loop: { from: "outcome", to: "enroll", label: { zh: "出分上岸 → 口碑转介绍、续报", en: "results & referrals → re-enroll / retake" } },
  slots: [
    { id: "enroll", label: { zh: "招生入学", en: "Enroll" }, note: { zh: "获客、咨询转报名、建档", en: "leads → signup" } },
    { id: "assess", label: { zh: "评估分班", en: "Assess & place" }, note: { zh: "入学测、分班、排课", en: "placement & scheduling" } },
    { id: "teach", label: { zh: "授课", en: "Teach" }, note: { zh: "备课授课", en: "plan & deliver lessons" } },
    { id: "tutor", label: { zh: "辅导答疑", en: "Tutor" }, note: { zh: "课后补差、盯练习", en: "after-class support" } },
    { id: "advise", label: { zh: "升学生涯指导", en: "Advise" }, note: { zh: "学业顾问统筹全程", en: "advisor coordinates the journey" } },
    { id: "outcome", label: { zh: "就业升学结果", en: "Outcome" }, note: { zh: "上岸/录取/就业去向", en: "admission or placement result" } },
  ],
  roles: [
    { id: "edu-admissions", name: { zh: "招生课程顾问", en: "Admissions Counselor" }, title: "Admissions Counselor", soc: "21-1012", slot: "enroll", tier: "junior", turns: { zh: "把咨询转成报名、建学员档案", en: "Convert leads into enrollment" }, conf: "medium" },
    { id: "edu-teacher", name: { zh: "授课学科老师", en: "Teacher" }, title: "Secondary School Teacher", soc: "25-2031", slot: "teach", tier: "mid", turns: { zh: "备课授课、把课标教到学生手里", en: "Plan and deliver lessons" }, conf: "high" },
    { id: "edu-trainer", name: { zh: "培训讲师", en: "Instructor & Trainer" }, title: "Self-Enrichment Teacher", soc: "25-3021", slot: "teach", tier: "mid", turns: { zh: "技能、兴趣、成人非学历培训授课", en: "Run skill & enrichment classes" }, conf: "high" },
    { id: "edu-curriculum", name: { zh: "教研与课程设计", en: "Curriculum Designer" }, title: "Instructional Coordinator", soc: "25-9031", slot: "teach", tier: "senior", support: true, band: "branch", turns: { zh: "做教研，编课程与教案供教师使用", en: "Build curriculum & teaching materials" }, conf: "high" },
    { id: "edu-principal", name: { zh: "校长与教学总监", en: "School Administrator" }, title: "Education Administrator (K-12)", soc: "11-9032", slot: "teach", tier: "senior", support: true, band: "branch", turns: { zh: "管教师团队与教学质量、背招生营收目标", en: "Manage staff, quality & targets" }, conf: "high" },
    { id: "edu-ta", name: { zh: "助教", en: "Teaching Assistant" }, title: "Teaching Assistant", soc: "25-9042", slot: "tutor", tier: "junior", support: true, band: "branch", turns: { zh: "跟班盯作业、批改、强化课堂内容", en: "Assist class & reinforce learning" }, conf: "high" },
    { id: "edu-tutor", name: { zh: "一对一辅导老师", en: "Tutor" }, title: "Tutor", soc: "25-3041", slot: "tutor", tier: "junior", turns: { zh: "一对一 / 小班答疑补差、盯提分与备考", en: "1:1 tutoring & test prep" }, conf: "high" },
    { id: "edu-advisor", name: { zh: "学业顾问与班主任", en: "Academic Advisor" }, title: "Academic Advisor", soc: "21-1012", slot: "advise", tier: "mid", turns: { zh: "横向统筹学员全程、盯进度与续报", en: "Steer the whole student journey" }, conf: "high" },
    { id: "edu-psych", name: { zh: "学生心理咨询", en: "School Counselor" }, title: "School Psychologist", soc: "19-3034", slot: "advise", tier: "mid", support: true, band: "branch", turns: { zh: "处理学习动机、情绪与家校问题", en: "Handle motivation & wellbeing" }, conf: "high" },
    { id: "edu-career", name: { zh: "升学与就业指导", en: "Career Counselor" }, title: "Career Counselor", soc: "21-1012", slot: "outcome", tier: "mid", turns: { zh: "填志愿、找实习、对接就业与升学", en: "Place into school or job" }, conf: "high" },
    { id: "edu-online", name: { zh: "在线学习运营与设计", en: "Learning Experience Designer" }, title: "Learning Experience Designer", slot: "outcome", tier: "mid", support: true, band: "branch", emerging: true, turns: { zh: "做在线课程体验、自适应学习与续报留存", en: "Design online learning & retention" }, conf: "low" },
    { id: "edu-registrar", name: { zh: "教务运营", en: "Registrar & Academic Ops" }, title: "Education Administrator", soc: "11-9033", slot: "assess", tier: "mid", support: true, band: "back", turns: { zh: "排课、学籍与成绩、分班调度", en: "Scheduling, records & placement ops" }, conf: "medium" },
  ],
  handoffs: [
    { from: "edu-admissions", to: "edu-advisor", gives: { zh: "报名学员 + 需求档案", en: "Enrolled student + needs profile" }, src: "JD", conf: "high" },
    { from: "edu-advisor", to: "edu-registrar", gives: { zh: "分班排课需求", en: "Placement & scheduling request" }, src: "manual", conf: "medium" },
    { from: "edu-registrar", to: "edu-teacher", gives: { zh: "班级名单 + 课表", en: "Class roster + timetable" }, src: "ONET", conf: "high" },
    { from: "edu-curriculum", to: "edu-teacher", gives: { zh: "课程 + 教案", en: "Curriculum + lesson plans" }, src: "ONET", conf: "high" },
    { from: "edu-curriculum", to: "edu-trainer", gives: { zh: "培训大纲 + 课件", en: "Training syllabus + materials" }, src: "ONET", conf: "medium" },
    { from: "edu-principal", to: "edu-teacher", gives: { zh: "教学标准 + 质量把关", en: "Teaching standards & QA" }, src: "ONET", conf: "medium" },
    { from: "edu-teacher", to: "edu-ta", gives: { zh: "课堂任务 + 练习安排", en: "Classroom tasks & drills" }, src: "ONET", conf: "high" },
    { from: "edu-teacher", to: "edu-tutor", gives: { zh: "待补差学员名单", en: "Students needing tutoring" }, src: "ONET", conf: "high" },
    { from: "edu-ta", to: "edu-advisor", gives: { zh: "作业 + 出勤反馈", en: "Homework & attendance feedback" }, src: "ONET", conf: "medium", loop: true },
    { from: "edu-tutor", to: "edu-advisor", gives: { zh: "掌握度 + 提分反馈", en: "Mastery & progress feedback" }, src: "manual", conf: "medium", loop: true },
    { from: "edu-teacher", to: "edu-advisor", gives: { zh: "学情 + 成绩单", en: "Learning status & grades" }, src: "ONET", conf: "high", loop: true },
    { from: "edu-psych", to: "edu-advisor", gives: { zh: "动机 / 情绪评估", en: "Motivation & wellbeing read" }, src: "ONET", conf: "high" },
    { from: "edu-online", to: "edu-advisor", gives: { zh: "在线学习 + 留存数据", en: "Online-learning & retention data" }, src: "manual", conf: "low" },
    { from: "edu-advisor", to: "edu-career", gives: { zh: "升学 / 就业需求 + 学员画像", en: "Outcome goals + student profile" }, src: "JD", conf: "high" },
    { from: "edu-trainer", to: "edu-career", gives: { zh: "结课学员 + 技能证书", en: "Graduates + skill certificates" }, src: "manual", conf: "medium" },
    { from: "edu-career", to: "OUT", gives: { zh: "录取 / offer / 就业去向", en: "Admission / offer / placement" }, src: "BLS", conf: "high" },
  ],
  mobility: [
    { from: "edu-ta", to: "edu-teacher", note: { zh: "攒带班经验 + 考取教资后转正课教师", en: "TA → teacher via credential" } },
    { from: "edu-tutor", to: "edu-advisor", note: { zh: "辅导熟悉学员，转学业顾问", en: "tutor → advisor" } },
    { from: "edu-teacher", to: "edu-curriculum", note: { zh: "教学骨干转教研 / 课程设计", en: "teacher → curriculum design" } },
    { from: "edu-teacher", to: "edu-principal", note: { zh: "教而优则管，晋升教学主管 / 校长", en: "teacher → administrator" } },
  ],
};

const semiconductor: Industry = {
  id: "semiconductor",
  name: { zh: "半导体", en: "Semiconductors" },
  archetype: "chain",
  tagline: {
    zh: "芯片从需求与架构设计依次进入前端设计、验证、物理实现、流片、制造和封装测试；严格验证用于降低高成本流片失败的风险。",
    en: "Semiconductor development moves from requirements and architecture through front-end design, verification, physical implementation, tapeout, fabrication, packaging, and test. Rigorous verification reduces the risk of costly tapeout failures.",
  },
  frame: "SIPOC · O*NET SOC · RTL-to-GDSII 标准流程",
  scope: { kind: "industry", note: b("行业概览：展示从芯片设计到封装测试、跨企业协作的产业流程。", "Industry overview of the cross-company semiconductor process from design through packaging and test.") },
  slots: [
    { id: "spec", label: { zh: "架构与规格", en: "Architecture & spec" }, note: { zh: "需求变规格", en: "needs to spec" } },
    { id: "rtl", label: { zh: "前端设计", en: "Front-end (RTL)" }, note: { zh: "规格变 RTL", en: "spec to RTL" } },
    { id: "verify", label: { zh: "功能验证", en: "Verification" }, note: { zh: "过不去就打回", en: "gate before silicon" } },
    { id: "pd", label: { zh: "后端物理设计", en: "Physical design" }, note: { zh: "网表变版图", en: "netlist to layout" } },
    { id: "tapeout", label: { zh: "流片与 DFM", en: "Tapeout & DFM" }, note: { zh: "版图签核送厂", en: "sign-off to mask" } },
    { id: "fab", label: { zh: "晶圆制造", en: "Wafer fab" }, note: { zh: "掩模变晶圆", en: "mask to wafer" } },
    { id: "test", label: { zh: "封装与测试", en: "Assembly & test" }, note: { zh: "晶圆变成品", en: "wafer to shipped chip" } },
  ],
  roles: [
    { id: "sc-architect", name: { zh: "芯片架构师", en: "Chip Architect" }, title: "Computer Hardware Engineer", soc: "17-2061", slot: "spec", tier: "senior", turns: { zh: "把产品需求变成芯片架构和规格", en: "Turn product needs into chip architecture and specs" }, conf: "medium" },
    { id: "sc-digital-de", name: { zh: "数字 IC 设计工程师", en: "Digital IC Design Engineer" }, title: "Electronics Engineer (IC Design)", soc: "17-2072", slot: "rtl", tier: "mid", turns: { zh: "把规格写成可综合的 RTL 代码", en: "Write specs into synthesizable RTL" }, conf: "medium" },
    { id: "sc-analog-de", name: { zh: "模拟 IC 设计工程师", en: "Analog IC Design Engineer" }, title: "Electronics Engineer (Analog IC)", soc: "17-2072", slot: "rtl", tier: "senior", turns: { zh: "把指标画成模拟 / 射频电路", en: "Turn specs into analog/RF circuits" }, conf: "high" },
    { id: "sc-dv", name: { zh: "验证工程师（DV）", en: "Design Verification Engineer" }, title: "Design Verification Engineer", slot: "verify", tier: "mid", emerging: true, turns: { zh: "用测试平台把 RTL 的 bug 找出来", en: "Hunt RTL bugs with testbenches" }, conf: "low" },
    { id: "sc-pd", name: { zh: "物理设计工程师（后端）", en: "Physical Design Engineer" }, title: "Computer Hardware Engineer (Physical Design)", soc: "17-2061", slot: "pd", tier: "mid", turns: { zh: "把网表布局布线成可制造的版图", en: "Place and route netlist into a manufacturable layout" }, conf: "medium" },
    { id: "sc-dft", name: { zh: "DFT 工程师", en: "DFT Engineer" }, title: "Design-for-Test Engineer", slot: "pd", tier: "mid", support: true, emerging: true, turns: { zh: "给设计植入可测试结构，让芯片造出来能测", en: "Insert scan/BIST so silicon can be tested" }, conf: "low" },
    { id: "sc-signoff", name: { zh: "物理验证与 DFM 工程师", en: "Physical Verification & DFM Engineer" }, title: "Physical Verification / Tapeout Engineer", slot: "tapeout", tier: "mid", support: true, emerging: true, turns: { zh: "跑 DRC/LVS/DFM 把版图签核到能流片", en: "Run DRC/LVS/DFM to sign off for tapeout" }, conf: "low" },
    { id: "sc-process", name: { zh: "工艺与器件工程师", en: "Process & Device Engineer" }, title: "Manufacturing (Process) Engineer", soc: "17-2112.03", slot: "fab", tier: "mid", turns: { zh: "把工艺配方调到良率达标", en: "Tune process recipes to hit yield" }, conf: "medium" },
    { id: "sc-fab-tech", name: { zh: "晶圆制造技术员", en: "Semiconductor Processing Technician" }, title: "Semiconductor Processing Technician", soc: "51-9141", slot: "fab", tier: "junior", support: true, turns: { zh: "按配方在产线上跑晶圆", en: "Run wafers on the line per recipe" }, conf: "high" },
    { id: "sc-yield", name: { zh: "良率工程师", en: "Yield Engineer" }, title: "Manufacturing (Yield) Engineer", soc: "17-2112.03", slot: "fab", tier: "mid", support: true, turns: { zh: "分析缺陷把良率一点点抠上去", en: "Analyze defects to push yield up" }, conf: "low" },
    { id: "sc-package", name: { zh: "封装工程师", en: "Packaging Engineer" }, title: "Manufacturing (Packaging) Engineer", soc: "17-2112.03", slot: "test", tier: "mid", turns: { zh: "把裸片封装成能用的芯片", en: "Package bare die into usable chips" }, conf: "low" },
    { id: "sc-test", name: { zh: "测试工程师", en: "Test Engineer" }, title: "Electronics Engineer (Test)", soc: "17-2072", slot: "test", tier: "mid", turns: { zh: "用 ATE 把不合格的芯片筛掉", en: "Screen out bad chips on ATE" }, conf: "high" },
    { id: "sc-eda", name: { zh: "EDA 与 CAD 工程师", en: "EDA & CAD Engineer" }, title: "Computer Hardware Engineer (CAD)", soc: "17-2061", slot: "rtl", tier: "mid", support: true, turns: { zh: "搭好设计工具链和签核流程", en: "Build the EDA toolchain and signoff flows" }, conf: "low" },
  ],
  handoffs: [
    { from: "sc-architect", to: "sc-digital-de", gives: { zh: "架构与功能划分规格", en: "Architecture & block-level spec" }, src: "SIPOC", conf: "high" },
    { from: "sc-architect", to: "sc-analog-de", gives: { zh: "模拟模块指标要求", en: "Analog block requirements" }, src: "SIPOC", conf: "medium" },
    { from: "sc-digital-de", to: "sc-dv", gives: { zh: "待验证的 RTL 代码", en: "RTL to verify" }, src: "SIPOC", conf: "high" },
    { from: "sc-analog-de", to: "sc-pd", gives: { zh: "模拟 IP / 版图交付集成", en: "Analog IP delivered for integration" }, src: "SIPOC", conf: "medium" },
    { from: "sc-dv", to: "sc-digital-de", gives: { zh: "验证查出的 bug 打回修改", en: "Bugs bounced back to fix" }, src: "manual", conf: "high", loop: true },
    { from: "sc-dv", to: "sc-pd", gives: { zh: "功能签核通过的设计", en: "Functionally signed-off design" }, src: "SIPOC", conf: "high" },
    { from: "sc-dft", to: "sc-pd", gives: { zh: "可测试性结构（scan/BIST）植入", en: "Scan/BIST test structures inserted" }, src: "JD", conf: "medium" },
    { from: "sc-pd", to: "sc-signoff", gives: { zh: "布局布线后的 GDSII 版图", en: "Placed-and-routed GDSII layout" }, src: "SIPOC", conf: "high" },
    { from: "sc-signoff", to: "sc-process", gives: { zh: "流片 / 掩模数据送晶圆厂", en: "Tapeout/mask data to the fab" }, src: "SIPOC", conf: "high" },
    { from: "sc-process", to: "sc-fab-tech", gives: { zh: "工艺配方与流程指令", en: "Process recipes and run instructions" }, src: "ONET", conf: "high" },
    { from: "sc-fab-tech", to: "sc-package", gives: { zh: "制造完成的合格晶圆", en: "Finished good wafers" }, src: "SIPOC", conf: "high" },
    { from: "sc-package", to: "sc-test", gives: { zh: "封装成品送终测", en: "Packaged units for final test" }, src: "SIPOC", conf: "high" },
    { from: "sc-test", to: "OUT", gives: { zh: "出货的合格芯片", en: "Shipped good chips" }, src: "SIPOC", conf: "high" },
    { from: "sc-test", to: "sc-yield", gives: { zh: "测试良率与失效数据", en: "Test yield and failure data" }, src: "manual", conf: "medium" },
    { from: "sc-yield", to: "sc-process", gives: { zh: "良率分析回馈工艺调整", en: "Yield analysis fed back to tune process" }, src: "manual", conf: "medium", loop: true },
    { from: "sc-eda", to: "sc-pd", gives: { zh: "工具链与签核流程支持", en: "Toolchain and signoff-flow support" }, src: "JD", conf: "medium" },
  ],
  mobility: [
    { from: "sc-fab-tech", to: "sc-process", note: { zh: "产线技术员积累经验转工艺工程师", en: "line tech → process engineer" } },
    { from: "sc-dv", to: "sc-digital-de", note: { zh: "验证工程师转前端设计", en: "DV → front-end design" } },
    { from: "sc-digital-de", to: "sc-architect", note: { zh: "资深数字设计走向架构", en: "senior designer → architecture" } },
    { from: "sc-test", to: "sc-yield", note: { zh: "测试工程师转良率分析", en: "test → yield" } },
  ],
};

const agency: Industry = {
  id: "agency",
  name: { zh: "广告 / 营销代理", en: "Advertising & marketing agency" },
  archetype: "pipeline",
  tagline: {
    zh: "客户需求经由策略、创意、制作和媒介团队并行转化为完整营销项目，完成内部质量审核与客户确认后发布。",
    en: "Client requirements are developed in parallel by strategy, creative, production, and media teams, then integrated into a campaign for internal review, client approval, and launch.",
  },
  frame: "brief → strategy → creative + media → build → review loop → launch",
  scope: { kind: "industry", note: b("行业概览：展示广告代理项目从客户需求到发布与复盘的典型流程。", "Industry overview of a representative agency engagement from client requirements through launch and review.") },
  hub: "ad-account-lead",
  keystone: { zh: "上线的战役", en: "The campaign" },
  slots: [
    { id: "account", label: { zh: "客户管理", en: "Account" }, note: { zh: "对接客户，握住 brief、预算和排期", en: "own the client, brief, budget, timing" } },
    { id: "strategy", label: { zh: "策略规划", en: "Strategy" }, note: { zh: "把洞察变成创意 brief", en: "turn insight into a creative brief" } },
    { id: "creative", label: { zh: "创意", en: "Creative" }, note: { zh: "文案加美术，出概念和稿", en: "copy + art make the idea" } },
    { id: "production", label: { zh: "制作执行", en: "Production" }, note: { zh: "把创意做成能上线的物料", en: "turn the idea into real assets" } },
    { id: "media", label: { zh: "媒介与效果", en: "Media" }, note: { zh: "定媒介组合、投放、复盘", en: "plan, buy, and measure the media" } },
    { id: "build", label: { zh: "战役集成", en: "Build" }, note: { zh: "各线汇聚成可上线的 campaign", en: "all lines converge into one launchable campaign" } },
    { id: "qa", label: { zh: "审稿把关", en: "Review" }, note: { zh: "内部品控加客户签字，是回环的闸口", en: "internal QC + client sign-off; the loop gate" } },
  ],
  roles: [
    { id: "ad-account-lead", name: { zh: "客户总监", en: "Account Director" }, title: "Account Manager", soc: "11-2011", slot: "account", tier: "senior", turns: { zh: "握住客户、统筹各条线", en: "Own the client, align the lines" }, conf: "medium" },
    { id: "ad-researcher", name: { zh: "市场研究", en: "Market Researcher" }, title: "Market Research Analyst", soc: "13-1161", slot: "strategy", tier: "mid", support: true, turns: { zh: "摸受众和市场", en: "Read audience & market" }, conf: "high" },
    { id: "ad-strategist", name: { zh: "策略规划师", en: "Strategist" }, title: "Brand Strategist", soc: "13-1161", slot: "strategy", tier: "senior", turns: { zh: "提炼洞察、定策略", en: "Distill insight into strategy" }, conf: "medium" },
    { id: "ad-copywriter", name: { zh: "文案", en: "Copywriter" }, title: "Copywriter", soc: "27-3043", slot: "creative", tier: "mid", turns: { zh: "写文案和脚本", en: "Write the copy & scripts" }, conf: "high" },
    { id: "ad-art-director", name: { zh: "美术指导", en: "Art Director" }, title: "Art Director", soc: "27-1011", slot: "creative", tier: "senior", turns: { zh: "定视觉、带创意", en: "Set the look, lead the idea" }, conf: "high" },
    { id: "ad-designer", name: { zh: "设计师", en: "Designer" }, title: "Graphic Designer", soc: "27-1024", slot: "creative", tier: "junior", turns: { zh: "把方向做成稿", en: "Execute the visuals" }, conf: "high" },
    { id: "ad-producer", name: { zh: "制作", en: "Producer" }, title: "Producer", soc: "27-2012", slot: "production", tier: "mid", turns: { zh: "把创意做成物料", en: "Turn ideas into assets" }, conf: "medium" },
    { id: "ad-traffic", name: { zh: "流程统筹", en: "Traffic Manager" }, title: "Traffic Manager", slot: "build", tier: "mid", emerging: true, turns: { zh: "排期、催稿、把物料收齐集成", en: "Schedule, chase, assemble" }, conf: "low" },
    { id: "ad-media-planner", name: { zh: "媒介策划", en: "Media Planner" }, title: "Digital Media Planner", soc: "13-1161.01", slot: "media", tier: "mid", turns: { zh: "定媒介组合与排期", en: "Plan the media mix" }, conf: "medium" },
    { id: "ad-media-buyer", name: { zh: "媒介投放", en: "Media Buyer" }, title: "Media Buyer", slot: "media", tier: "mid", emerging: true, turns: { zh: "采买投放位、盯花费", en: "Buy & run the placements" }, conf: "low" },
    { id: "ad-analyst", name: { zh: "效果分析", en: "Performance Analyst" }, title: "Marketing Analyst", soc: "13-1161", slot: "media", tier: "mid", support: true, turns: { zh: "回收数据、算效果", en: "Pull data, measure results" }, conf: "medium" },
    { id: "ad-review", name: { zh: "审稿与客户审", en: "Review & Sign-off" }, title: "Client Review / QC", slot: "qa", tier: "senior", emerging: true, turns: { zh: "内部品控、客户签字", en: "QC and client sign-off" }, conf: "low" },
  ],
  handoffs: [
    { from: "ad-account-lead", to: "ad-strategist", gives: { zh: "客户 brief 与生意问题", en: "Client brief & business problem" }, src: "JD", conf: "medium" },
    { from: "ad-researcher", to: "ad-strategist", gives: { zh: "受众与市场洞察", en: "Audience & market insight" }, src: "ONET", conf: "medium" },
    { from: "ad-strategist", to: "ad-art-director", gives: { zh: "创意 brief 与策略方向", en: "Creative brief & direction" }, src: "JD", conf: "medium" },
    { from: "ad-copywriter", to: "ad-art-director", gives: { zh: "文案与脚本", en: "Copy & scripts" }, src: "ONET", conf: "medium" },
    { from: "ad-art-director", to: "ad-designer", gives: { zh: "视觉方向与设计规格", en: "Art direction & specs" }, src: "ONET", conf: "high" },
    { from: "ad-designer", to: "ad-producer", gives: { zh: "定稿视觉素材", en: "Final design assets" }, src: "ONET", conf: "medium" },
    { from: "ad-strategist", to: "ad-media-planner", gives: { zh: "传播策略与预算", en: "Media strategy & budget" }, src: "JD", conf: "medium" },
    { from: "ad-media-planner", to: "ad-media-buyer", gives: { zh: "媒介组合与排期", en: "Media mix & flighting" }, src: "ONET", conf: "medium" },
    { from: "ad-producer", to: "ad-traffic", gives: { zh: "成品物料", en: "Finished assets" }, src: "JD", conf: "medium" },
    { from: "ad-media-buyer", to: "ad-traffic", gives: { zh: "投放位与排期确认", en: "Booked placements" }, src: "JD", conf: "low" },
    { from: "ad-traffic", to: "ad-review", gives: { zh: "待审的战役包", en: "Campaign package for review" }, src: "JD", conf: "low" },
    { from: "ad-review", to: "ad-art-director", gives: { zh: "修改意见（打回）", en: "Revisions (loop)" }, src: "JD", conf: "medium", loop: true },
    { from: "ad-review", to: "ad-account-lead", gives: { zh: "客户签字确认", en: "Client sign-off" }, src: "JD", conf: "low" },
    { from: "ad-account-lead", to: "OUT", gives: { zh: "上线的战役", en: "Launched campaign" }, src: "JD", conf: "medium" },
    { from: "ad-media-buyer", to: "ad-analyst", gives: { zh: "投放实时数据", en: "Live performance data" }, src: "JD", conf: "medium" },
    { from: "ad-analyst", to: "ad-strategist", gives: { zh: "效果复盘（回流）", en: "Performance readout (loop)" }, src: "JD", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "ad-designer", to: "ad-art-director", note: { zh: "设计师做熟了升美术指导", en: "designer → art director" } },
    { from: "ad-media-planner", to: "ad-strategist", note: { zh: "媒介策划转品牌策略", en: "media planner → strategy" } },
    { from: "ad-analyst", to: "ad-media-planner", note: { zh: "效果分析转媒介策划", en: "analyst → media planning" } },
  ],
};

const cloud: Industry = {
  id: "cloud",
  name: { zh: "企业软件 / 云平台", en: "Enterprise software & cloud" },
  archetype: "stack",
  tagline: {
    zh: "企业软件与云平台由数据中心、IaaS、PaaS、SaaS 和行业解决方案逐层构成。底层能力向上支撑，上层需求向下传导。",
    en: "Enterprise software and cloud services are organized across data centers, IaaS, PaaS, SaaS, and industry solutions. Lower layers support the capabilities above, while requirements flow downward.",
  },
  frame: "分层技术栈 · O*NET/BLS SOC 2018 · 云厂商 JD",
  scope: { kind: "industry", note: b("行业概览：展示云服务商及其应用生态的分层协作。", "Industry overview of the layers shared by cloud providers and their application ecosystems.") },
  slots: [
    { id: "l1-dc", label: { zh: "数据中心 / 硬件网络", en: "Data center" }, note: { zh: "机房、服务器、网络布线", en: "facilities, servers, network fabric" } },
    { id: "l2-iaas", label: { zh: "IaaS 计算 / 存储 / 网络", en: "IaaS" }, note: { zh: "虚拟化的计算存储网络资源", en: "virtualized compute/storage/network" } },
    { id: "l3-paas", label: { zh: "PaaS 中间件 / 数据库 / 编排", en: "PaaS" }, note: { zh: "中间件、数据库、容器编排", en: "middleware, DB, orchestration" } },
    { id: "l4-saas", label: { zh: "SaaS 应用平台", en: "SaaS" }, note: { zh: "面向用户的应用与 API", en: "end-user apps & APIs" } },
    { id: "l5-solution", label: { zh: "行业解决方案 / 交付集成", en: "Solution" }, note: { zh: "面向行业客户的交付与集成", en: "delivery & integration for customers" } },
  ],
  roles: [
    { id: "cl-hw", name: { zh: "硬件与服务器工程师", en: "Hardware Engineer" }, title: "Computer Hardware Engineer", soc: "17-2061", slot: "l1-dc", tier: "senior", turns: { zh: "设计服务器、机架与加速卡", en: "Design servers, racks & accelerators" }, conf: "high" },
    { id: "cl-net", name: { zh: "网络架构师", en: "Network Architect" }, title: "Computer Network Architect", soc: "15-1241", slot: "l1-dc", tier: "senior", turns: { zh: "规划机房网络拓扑与带宽", en: "Plan DC network & bandwidth" }, conf: "high" },
    { id: "cl-dcops", name: { zh: "数据中心运维工程师", en: "Data Center Ops" }, title: "Systems Administrator", soc: "15-1244", slot: "l1-dc", tier: "mid", turns: { zh: "机房上架、系统与服务器运维", en: "Rack, install & run systems" }, conf: "medium" },
    { id: "cl-cloud", name: { zh: "云平台工程师", en: "Cloud Engineer" }, title: "Cloud Engineer", slot: "l2-iaas", tier: "mid", emerging: true, turns: { zh: "搭建运营 IaaS 计算存储", en: "Build & run IaaS compute/storage" }, conf: "low" },
    { id: "cl-sre", name: { zh: "站点可靠性工程师 SRE", en: "Site Reliability Engineer" }, title: "Site Reliability Engineer", slot: "l2-iaas", tier: "senior", emerging: true, turns: { zh: "守住服务可用性与 SLO", en: "Keep services up, own SLOs" }, conf: "low" },
    { id: "cl-sec", name: { zh: "云安全工程师", en: "Cloud Security Engineer" }, title: "Information Security Analyst", soc: "15-1212", slot: "l2-iaas", tier: "senior", turns: { zh: "设定安全基线与合规护栏", en: "Set security baseline & controls" }, conf: "high" },
    { id: "cl-plat", name: { zh: "平台与中间件工程师", en: "Platform Engineer" }, title: "Platform Engineer", slot: "l3-paas", tier: "senior", emerging: true, turns: { zh: "提供中间件与容器编排", en: "Run middleware & orchestration" }, conf: "low" },
    { id: "cl-dba", name: { zh: "数据库管理员 DBA", en: "Database Administrator" }, title: "Database Administrator", soc: "15-1242", slot: "l3-paas", tier: "senior", turns: { zh: "管数据库性能与可用性", en: "Tune DB performance & uptime" }, conf: "high" },
    { id: "cl-backend", name: { zh: "后端与全栈工程师", en: "Backend & Full-stack Dev" }, title: "Software Developer", soc: "15-1252", slot: "l4-saas", tier: "mid", turns: { zh: "开发 SaaS 应用与 API", en: "Build SaaS apps & APIs" }, conf: "high" },
    { id: "cl-pm", name: { zh: "SaaS 产品经理", en: "SaaS Product Manager" }, title: "Product Manager (SaaS)", slot: "l4-saas", tier: "senior", emerging: true, turns: { zh: "定产品需求与路线图", en: "Define product needs & roadmap" }, conf: "low" },
    { id: "cl-sa", name: { zh: "解决方案架构师", en: "Solutions Architect" }, title: "Sales Engineer", soc: "41-9031", slot: "l5-solution", tier: "senior", turns: { zh: "售前方案设计与技术选型", en: "Pre-sales solution design & sizing" }, conf: "medium" },
    { id: "cl-impl", name: { zh: "交付实施顾问", en: "Implementation Consultant" }, title: "Management Analyst", soc: "13-1111", slot: "l5-solution", tier: "mid", turns: { zh: "部署配置与上线交付", en: "Deploy, configure & go-live" }, conf: "medium" },
    { id: "cl-csm", name: { zh: "技术客户经理与客户成功", en: "Customer Success Manager" }, title: "Customer Success Manager", slot: "l5-solution", tier: "mid", support: true, emerging: true, turns: { zh: "客户采用、续费与增购", en: "Drive adoption & renewal" }, conf: "low" },
  ],
  handoffs: [
    { from: "cl-hw", to: "cl-dcops", gives: { zh: "物理服务器与机架硬件", en: "Physical servers & racks" }, src: "manual", conf: "high" },
    { from: "cl-net", to: "cl-cloud", gives: { zh: "网络与带宽底座", en: "Network fabric & bandwidth" }, src: "manual", conf: "high" },
    { from: "cl-dcops", to: "cl-cloud", gives: { zh: "就绪机房与物理算力", en: "Ready facility & compute" }, src: "manual", conf: "high" },
    { from: "cl-cloud", to: "cl-plat", gives: { zh: "弹性 IaaS 资源", en: "Elastic IaaS resources" }, src: "manual", conf: "high" },
    { from: "cl-cloud", to: "cl-sre", gives: { zh: "待运维的云资源池", en: "Cloud resource pool to operate" }, src: "manual", conf: "high" },
    { from: "cl-sre", to: "cl-plat", gives: { zh: "高可用底座与 SLO", en: "Reliable base & SLOs" }, src: "JD", conf: "medium" },
    { from: "cl-sec", to: "cl-plat", gives: { zh: "安全基线与合规护栏", en: "Security baseline & controls" }, src: "manual", conf: "medium" },
    { from: "cl-plat", to: "cl-dba", gives: { zh: "存储与容器编排底座", en: "Storage & orchestration base" }, src: "manual", conf: "medium" },
    { from: "cl-plat", to: "cl-backend", gives: { zh: "中间件、编排与运行时", en: "Middleware, orchestration, runtime" }, src: "manual", conf: "high" },
    { from: "cl-dba", to: "cl-backend", gives: { zh: "托管数据库与数据接口", en: "Managed DB & data access" }, src: "manual", conf: "high" },
    { from: "cl-backend", to: "cl-sa", gives: { zh: "SaaS 应用与开放 API", en: "SaaS app & open APIs" }, src: "manual", conf: "high" },
    { from: "cl-sa", to: "cl-impl", gives: { zh: "方案设计与技术选型", en: "Solution design & sizing" }, src: "manual", conf: "high" },
    { from: "cl-impl", to: "cl-csm", gives: { zh: "交付上线的系统", en: "Delivered live system" }, src: "JD", conf: "medium" },
    { from: "cl-csm", to: "OUT", gives: { zh: "客户采用、价值与续费", en: "Adoption, value & renewal" }, src: "JD", conf: "high" },
    { from: "cl-pm", to: "cl-plat", gives: { zh: "上层能力需求（需求向下）", en: "Upstream capability needs (demand down)" }, src: "JD", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "cl-dcops", to: "cl-cloud", note: { zh: "传统机房运维转云平台工程", en: "on-prem ops → cloud" } },
    { from: "cl-sre", to: "cl-plat", note: { zh: "SRE 沉淀为平台工程", en: "SRE → platform engineering" } },
    { from: "cl-backend", to: "cl-sa", note: { zh: "后端工程师转售前解决方案架构师", en: "backend → pre-sales SA" } },
    { from: "cl-impl", to: "cl-csm", note: { zh: "实施顾问转客户成功", en: "implementation → customer success" } },
  ],
};

/* ============================================================================
   ⑥ 循环飞轮 — 互联网 / IT（产品价值飞轮，覆盖全部职能族）
   ----------------------------------------------------------------------------
   互联网产品由建设、经营和支持三类职能共同推进：产品、设计、研发与数据团队负责
   产品建设，运营、增长与商业化团队负责持续经营，职能与交付团队提供基础支持。
   业务数据反馈至下一轮决策。八个环节对应目录里的十个岗位族，算法与数据合并为
   「算法数据」，职能与交付合并为「职能交付」，每个岗位族均对应一个原生环节。
   ============================================================================ */
const internet: Industry = {
  id: "internet",
  name: b("互联网 / IT", "Internet & IT"),
  archetype: "flywheel",
  tagline: b(
    "产品、设计、研发与数据团队共同完成产品建设；运营、增长和商业化团队推动持续经营；职能与交付团队提供基础支持，业务数据反馈至下一轮产品决策。",
    "Product, design, engineering, and data teams build the product; operations, growth, and commercial teams sustain it; corporate and delivery functions provide the foundation, while business data informs the next cycle of product decisions."
  ),
  frame: "产品价值飞轮 · O*NET · 在招 JD",
  scope: { kind: "industry", note: b("行业概览：展示八个核心职能环节及其代表岗位。", "Industry overview showing eight core functions and their representative roles.") },
  keystone: b("用户与收入复利", "Compounding users & revenue"),
  slots: [
    { id: "product", label: b("产品", "Product"), note: b("定义做什么、为谁做、怎么衡量", "Define what to build, for whom, measured how") },
    { id: "design", label: b("设计", "Design"), note: b("界面、交互与体验", "Interface, interaction, experience") },
    { id: "build", label: b("研发", "Engineering"), note: b("把需求变成可运行的系统", "Turn needs into running systems") },
    { id: "intel", label: b("算法与数据", "Algorithms & data"), note: b("模型与数据驱动产品与决策", "Models & data drive product and decisions") },
    { id: "operate", label: b("运营", "Operations"), note: b("拉新、促活、留存、变现的一线操盘", "Growth, engagement, retention, monetization on the ground") },
    { id: "growth", label: b("增长营销", "Growth & marketing"), note: b("品牌传播与规模化获客", "Brand reach and scalable acquisition") },
    { id: "commercial", label: b("商业化", "Commercial"), note: b("把产品变成签下的营收", "Turn the product into signed revenue") },
    { id: "platform", label: b("职能与交付", "Platform & delivery"), note: b("人、财、法、战略与项目交付反哺整环", "People, finance, legal, strategy, delivery feed the loop") },
  ],
  roles: [
    { id: "in-pm-c", name: b("C 端产品经理", "Consumer PM"), title: "Product Manager", soc: "11-2021", slot: "product", tier: "senior", turns: b("把用户需求变成产品规划与 PRD", "User needs → product plan and PRD"), conf: "high" },
    { id: "in-ux", name: b("交互设计师（UX）", "UX Designer"), title: "UX / Interaction Designer", soc: "27-1024", slot: "design", tier: "mid", turns: b("把 PRD 变成交互流程与体验", "PRD → interaction flows and experience"), conf: "high" },
    { id: "in-be", name: b("后端开发", "Backend Engineer"), title: "Back-End Developer", soc: "15-1252", slot: "build", tier: "mid", turns: b("把需求实现成服务端逻辑与接口", "Needs → server-side logic and APIs"), conf: "high" },
    { id: "in-algo", name: b("推荐与搜索算法", "Recommendation Engineer"), title: "Algorithm Engineer", soc: "15-2051", slot: "intel", tier: "senior", turns: b("用模型与数据驱动推荐、搜索与增长", "Models & data drive rec, search, growth"), conf: "high" },
    { id: "in-ops-user", name: b("用户运营", "User Operations"), title: "User / Product Operations", slot: "operate", tier: "mid", turns: b("拉新促活留存、把用户盘活", "Acquire, engage, retain the user base"), conf: "medium" },
    { id: "in-growth", name: b("增长负责人", "Growth Lead"), title: "Growth Lead", slot: "growth", tier: "senior", emerging: true, turns: b("跑增长实验、驱动规模化获客", "Run growth experiments, scale acquisition"), conf: "medium" },
    { id: "in-sales", name: b("销售客户经理", "Account Executive"), title: "Sales Representative", soc: "41-4012", slot: "commercial", tier: "mid", turns: b("把产品谈成签下的合同与营收", "Work products into signed revenue"), conf: "medium" },
    { id: "in-hrbp", name: b("职能中后台", "Corporate Functions"), title: "HR / Finance / Legal", soc: "13-1071", slot: "platform", tier: "mid", support: true, turns: b("人财法与项目交付，为业务配齐资源", "People, finance, legal, delivery — resourcing the business"), conf: "high" },
  ],
  handoffs: [
    { from: "in-pm-c", to: "in-ux", gives: b("需求与 PRD", "Requirements and PRD"), src: "JD", conf: "high" },
    { from: "in-ux", to: "in-be", gives: b("设计稿与交互规范", "Designs and interaction spec"), src: "JD", conf: "high" },
    { from: "in-be", to: "in-algo", gives: b("产品埋点与业务数据", "Product telemetry and business data"), src: "manual", conf: "medium" },
    { from: "in-algo", to: "in-ops-user", gives: b("上线的推荐 / 策略能力", "Live rec / strategy capability"), src: "manual", conf: "medium" },
    { from: "in-ops-user", to: "in-growth", gives: b("活跃与留存的用户盘", "An engaged, retained user base"), src: "manual", conf: "medium" },
    { from: "in-growth", to: "in-sales", gives: b("规模化流量与线索", "Scaled traffic and leads"), src: "manual", conf: "medium" },
    { from: "in-sales", to: "in-hrbp", gives: b("签下的营收 → 反哺组织", "Signed revenue → funds the org"), src: "manual", conf: "medium" },
    { from: "in-hrbp", to: "in-pm-c", gives: b("配齐的团队与预算，投入下一轮产品", "Staffed teams & budget into the next product turn"), src: "manual", conf: "medium", loop: true },
    { from: "in-algo", to: "in-pm-c", gives: b("数据洞察反哺产品决策", "Data insight loops back to product"), src: "manual", conf: "high", loop: true },
  ],
  mobility: [
    { from: "in-ops-user", to: "in-pm-c", note: b("用户运营最懂场景，转产品", "User ops → product") },
    { from: "in-algo", to: "in-growth", note: b("算法 / 数据转增长", "Algorithms / data → growth") },
  ],
};

/* ============================================================================
   ③ 分层技术栈 — 金融（前中后台分层，覆盖全部子行业族）
   ----------------------------------------------------------------------------
   金融横跨银行、证券、资管、保险，本不是一条价值链；但一家机构像分层的前中后台：
   前台分销获客/承做/交易在上层挣钱，中台研究/投资/承保在中间定价与担险，风控合规
   与财务审计在底座兜住整盘。客户需求向下传导，资本与风险承受力向上支撑。八层对应
   目录里的十二个子行业族，每族都有原生环节。
   ============================================================================ */
const finance: Industry = {
  id: "finance",
  name: b("金融", "Financial services"),
  archetype: "stack",
  tagline: b(
    "金融机构通常按前台、中台和后台分层协作：前台负责客户与交易，中台负责研究、投资、定价和承保，后台负责风险、合规、财务与审计。客户需求向下传导，资本与风险能力向上支撑。",
    "Financial institutions commonly coordinate across front, middle, and back offices. The front office manages clients and transactions; the middle office handles research, investment, pricing, and underwriting; the back office provides risk, compliance, finance, and audit controls."
  ),
  frame: "前中后台分层 · O*NET · 在招 JD",
  scope: { kind: "hybrid", note: b("综合视角：以金融机构的前台、中台与后台协作关系说明跨子行业职能。", "Combined view of cross-sector financial functions organized around front-, middle-, and back-office collaboration.") },
  archetypeLabel: b("前中后台分层", "Front / middle / back office"),
  stackAxes: { up: b("越往上越贴近收入", "revenue toward the top"), down: b("风控与账在底座兜住", "risk & the books hold the base") },
  slots: [
    { id: "assure", label: b("财务审计", "Finance & assurance"), note: b("核算、报表、审计、税务，管的是机构的账", "Accounting, reporting, audit, tax — the books") },
    { id: "control", label: b("风控合规", "Risk & compliance"), note: b("风险计量、授信审批、合规反洗钱", "Risk, credit approval, compliance & AML") },
    { id: "underwrite", label: b("承保", "Underwriting"), note: b("精算定价、核保、理赔，承担保险风险", "Actuarial pricing, underwriting, claims") },
    { id: "research", label: b("研究", "Research"), note: b("覆盖行业与公司、出研报与观点", "Cover sectors and names, publish views") },
    { id: "invest", label: b("投资", "Investing"), note: b("买方投研、组合决策与量化", "Buy-side research, portfolio decisions, quant") },
    { id: "trade", label: b("交易", "Trading"), note: b("做市、销售交易与资金司库", "Market-making, sales & trading, treasury") },
    { id: "originate", label: b("承做", "Origination"), note: b("投行承做、对公授信、金融产品设计", "IBD execution, corporate credit, product structuring") },
    { id: "distribute", label: b("分销获客", "Distribution"), note: b("零售/对公/财富的获客、经纪与募资", "Retail, corporate, wealth acquisition, brokerage & fundraising") },
  ],
  roles: [
    { id: "fi-audit", name: b("审计师", "Auditor"), title: "Auditor / Assurance", soc: "13-2011", slot: "assure", tier: "mid", turns: b("审财报、出鉴证意见", "Audit statements, issue assurance"), conf: "high" },
    { id: "fi-corpfin", name: b("企业财务（FP&A）", "Corporate Finance"), title: "Financial Analyst (FP&A)", soc: "13-2051", slot: "assure", tier: "mid", turns: b("核算、报表、资金与财务分析", "Accounting, reporting, treasury, FP&A"), conf: "high" },
    { id: "fi-risk", name: b("风险管理", "Risk Manager"), title: "Risk Manager", soc: "13-2054", slot: "control", tier: "senior", turns: b("风险计量、限额、模型与监控", "Risk measurement, limits, monitoring"), conf: "high" },
    { id: "fi-compliance", name: b("合规与反洗钱", "Compliance & AML"), title: "Compliance Officer", soc: "13-1041", slot: "control", tier: "mid", turns: b("合规审查、反洗钱监测与报送", "Compliance review, AML monitoring"), conf: "high" },
    { id: "fi-actuary", name: b("精算师", "Actuary"), title: "Actuary", soc: "15-2011", slot: "underwrite", tier: "senior", turns: b("定价、准备金与风险评估", "Pricing, reserving, risk assessment"), conf: "high" },
    { id: "fi-underwriter", name: b("核保", "Underwriter"), title: "Underwriter", soc: "13-2053", slot: "underwrite", tier: "mid", turns: b("审核风险、决定承保条件", "Assess risk, set terms"), conf: "high" },
    { id: "fi-claims", name: b("理赔", "Claims Adjuster"), title: "Claims Adjuster", soc: "13-1031", slot: "underwrite", tier: "junior", turns: b("审核赔案、勘查定损、赔付", "Review, assess, settle claims"), conf: "high" },
    { id: "fi-research", name: b("行业分析师", "Equity Research Analyst"), title: "Financial Analyst", soc: "13-2051", slot: "research", tier: "mid", turns: b("覆盖行业与公司、出研报路演", "Cover a sector, publish, roadshow"), conf: "high" },
    { id: "fi-chief", name: b("首席分析师", "Chief Analyst"), title: "Chief Analyst", slot: "research", tier: "senior", turns: b("团队负责人、核心观点输出", "Team head, top-of-house views"), conf: "medium" },
    { id: "fi-pm", name: b("基金经理", "Fund Manager"), title: "Portfolio Manager", soc: "13-2051", slot: "invest", tier: "senior", turns: b("负责组合投资决策与业绩", "Own portfolio decisions and returns"), conf: "high" },
    { id: "fi-buy", name: b("买方研究员", "Buy-side Analyst"), title: "Buy-side Analyst", soc: "13-2051", slot: "invest", tier: "mid", turns: b("覆盖个股、给投资建议", "Cover names, inform decisions"), conf: "high" },
    { id: "fi-quant", name: b("量化研究员", "Quant Researcher"), title: "Quantitative Analyst", soc: "15-2041", slot: "invest", tier: "senior", emerging: true, turns: b("Alpha 因子与策略研究", "Alpha factors and strategy research"), conf: "medium" },
    { id: "fi-trader", name: b("交易员", "Trader"), title: "Securities Trader", soc: "41-3031", slot: "trade", tier: "mid", turns: b("自营与做市交易、头寸管理", "Prop & market-making, position mgmt"), conf: "high" },
    { id: "fi-salestrading", name: b("销售交易", "Sales & Trading"), title: "Sales & Trading", soc: "41-3031", slot: "trade", tier: "mid", turns: b("向机构客户销售金融市场产品", "Sell markets products to institutions"), conf: "medium" },
    { id: "fi-ibd", name: b("投行承做", "IBD Execution"), title: "Investment Banking Associate", soc: "13-2099", slot: "originate", tier: "mid", turns: b("尽调、材料、申报、承销", "Diligence, materials, filing, underwriting"), conf: "high" },
    { id: "fi-corprm", name: b("对公客户经理", "Corporate Relationship Manager"), title: "Commercial Banker", soc: "13-2072", slot: "originate", tier: "mid", turns: b("开发企业客户、组织授信方案", "Win corporates, structure credit"), conf: "high" },
    { id: "fi-fintech", name: b("金融产品与金融科技", "FinTech Product"), title: "FinTech Product Manager", slot: "originate", tier: "mid", emerging: true, turns: b("支付、借贷、财富科技产品设计", "Payments, lending, wealth-tech products"), conf: "medium" },
    { id: "fi-pb", name: b("私人银行家", "Private Banker"), title: "Private Banker", soc: "13-2052", slot: "distribute", tier: "senior", turns: b("超高净值综合金融服务", "UHNW comprehensive services"), conf: "high" },
    { id: "fi-wealth", name: b("理财经理", "Wealth Advisor"), title: "Personal Financial Advisor", soc: "13-2052", slot: "distribute", tier: "mid", turns: b("为个人客户做资产配置与理财", "Asset allocation and wealth sales"), conf: "high" },
    { id: "fi-advisor", name: b("投资顾问与经纪", "Investment Advisor"), title: "Investment Advisor / Broker", soc: "41-3031", slot: "distribute", tier: "mid", turns: b("开发客户、提供投资建议与交易", "Win clients, advise, transact"), conf: "medium" },
  ],
  handoffs: [
    { from: "fi-advisor", to: "fi-corprm", gives: b("客户与资金 → 授信/承做需求", "Clients & funds → credit / deal need"), src: "manual", conf: "medium" },
    { from: "fi-corprm", to: "fi-ibd", gives: b("企业融资需求 → 承做执行", "Corporate financing need → execution"), src: "manual", conf: "medium" },
    { from: "fi-research", to: "fi-pm", gives: b("研究观点与个股覆盖", "Research views and coverage"), src: "manual", conf: "high" },
    { from: "fi-pm", to: "fi-trader", gives: b("投资决策 → 下单执行", "Investment decision → execution"), src: "manual", conf: "high" },
    { from: "fi-ibd", to: "fi-salestrading", gives: b("发行的证券 → 销售配售", "Issued securities → placement"), src: "manual", conf: "medium" },
    { from: "fi-advisor", to: "fi-underwriter", gives: b("保险获客 → 核保定价", "Insurance leads → underwriting"), src: "manual", conf: "low" },
    { from: "fi-risk", to: "fi-trader", gives: b("风险限额与授信约束（需求向下）", "Risk limits & credit constraints (demand down)"), src: "manual", conf: "high", loop: true },
    { from: "fi-risk", to: "fi-pm", gives: b("组合风险约束", "Portfolio risk constraints"), src: "manual", conf: "medium", loop: true },
    { from: "fi-trader", to: "fi-audit", gives: b("成交 → 结算入账与鉴证", "Trades → settlement & assurance"), src: "manual", conf: "medium" },
    { from: "fi-actuary", to: "fi-risk", gives: b("精算风险评估 → 风控", "Actuarial risk → risk control"), src: "manual", conf: "medium" },
  ],
  mobility: [
    { from: "fi-research", to: "fi-buy", note: b("卖方研究转买方", "Sell-side → buy-side research") },
    { from: "fi-buy", to: "fi-pm", note: b("买方研究员转基金经理", "Analyst → portfolio manager") },
    { from: "fi-ibd", to: "fi-pm", note: b("投行转买方投资", "IBD → buy-side investing") },
    { from: "fi-quant", to: "fi-trader", note: b("量化研究转交易", "Quant → trading") },
  ],
};

/* ============================================================================
   ⑥ 循环飞轮 — 社交内容 / 短视频（注意力飞轮，互联网子赛道）
   ----------------------------------------------------------------------------
   引擎不是电商的 GMV，而是注意力闭环：创作者供给内容 → 算法把内容分发给对的人 →
   用户时长与互动喂大流量 → 广告 / 打赏 / 内容电商把注意力变现 → 收益与数据回流
   激励创作者，于是内容更多、更准、更黏。席位取自抖音 / 快手 / 小红书 / B站 / 字节
   在招 JD，工程与数据席锚 O*NET。
   ============================================================================ */
const social: Industry = {
  id: "social",
  name: b("社交内容 / 短视频", "Social & short-video"),
  archetype: "flywheel",
  tagline: b(
    "创作者持续供给内容，分发算法连接用户，用户时长与互动形成流量，广告、打赏和内容电商实现商业化；收益与行为数据再次支持创作者和内容优化。",
    "Creators supply content, distribution algorithms connect it with users, and engagement generates traffic that is monetized through advertising, tipping, and content commerce. Revenue and behavioral data then support creators and improve future content."
  ),
  frame: "内容推荐飞轮 · O*NET · 在招 JD",
  scope: { kind: "company", note: b("企业视角：展示内容平台从供给、分发到商业化的数据闭环。", "Company view of a content platform's data loop from supply and distribution through monetization.") },
  keystone: b("DAU、使用时长与内容供给的复利增长", "Compounding growth across DAU, watch time, and content supply"),
  slots: [
    { id: "supply", label: b("创作者供给", "Creator supply"), note: b("招募扶持达人与 MCN，把创作者变成稳定内容供给，喂给内容生产", "Recruit & nurture creators/MCNs into steady supply → production") },
    { id: "produce", label: b("内容生产", "Content production"), note: b("把创作者变成源源不断的成片与直播，喂给推荐分发", "Turn creators into a stream of clips & lives → distribution") },
    { id: "distribute", label: b("推荐分发", "Recommendation"), note: b("把海量内容匹配给对的用户，喂给用户消费", "Match the content firehose to the right users → consumption") },
    { id: "consume", label: b("用户消费", "Consumption"), note: b("把分发变成时长、互动与关系链，喂给变现", "Turn reach into watch-time, interaction & social graph → monetization") },
    { id: "monetize", label: b("变现", "Monetization"), note: b("把注意力变成广告、打赏与内容电商收入，回流激励创作者", "Turn attention into ad, tipping & commerce revenue → back to creators") },
    { id: "reflow", label: b("收益与数据回流", "Reflow & incentives"), note: b("把收益与数据变成创作者激励、选题信号与模型燃料，回灌供给与分发", "Turn revenue & data into creator incentives, topic signals & model fuel → back to supply & distribution") },
  ],
  roles: [
    { id: "so-creator-ops", name: b("创作者与达人运营（MCN）", "Creator & Talent Ops"), title: "Creator & Talent Operations", slot: "supply", tier: "mid", emerging: true, turns: b("招募签约达人 / MCN，把创作者盘活成稳定内容供给", "Recruit & sign creators/MCNs into steady supply"), conf: "high" },
    { id: "so-content-ops", name: b("内容运营", "Content Ops"), title: "Content Operations", slot: "produce", tier: "junior", emerging: true, turns: b("定选题、做企划、催更，把供给变成源源不断的内容", "Set topics, plan, prompt updates → a steady content stream"), conf: "high" },
    { id: "so-media-eng", name: b("视频与多媒体工程师", "Multimedia Engineer"), title: "Software Developer (media / streaming)", soc: "15-1252", slot: "produce", tier: "mid", turns: b("把原始素材转码成多码率、可秒开的可分发内容", "Transcode raw footage into instant-play, multi-bitrate content"), conf: "high" },
    { id: "so-rec-algo", name: b("推荐算法工程师", "Recommendation Engineer"), title: "Data Scientist (recsys)", soc: "15-2051", slot: "distribute", tier: "senior", turns: b("用召回排序把海量内容匹配给对的用户", "Recall + rank to match the firehose to the right users"), conf: "high" },
    { id: "so-safety", name: b("内容审核与安全策略（风控）", "Trust & Safety"), title: "Content Moderation / T&S Strategy", slot: "distribute", tier: "mid", emerging: true, support: true, turns: b("审核与风控，把违规内容拦在分发之外", "Review & risk-control — keep violations out of distribution"), conf: "high" },
    { id: "so-community-ops", name: b("社区运营", "Community Ops"), title: "Community Operations", slot: "consume", tier: "mid", emerging: true, turns: b("运营话题与社区氛围，把消费沉淀成互动与关系链", "Run topics & vibe → interaction and a social graph"), conf: "high" },
    { id: "so-pm-c", name: b("C 端产品经理", "Consumer PM"), title: "Product Manager (consumer)", slot: "consume", tier: "senior", emerging: true, turns: b("定义 feed 与互动产品，把推荐变成停留与复访", "Define feed & interaction product → dwell and return"), conf: "high" },
    { id: "so-growth", name: b("用户增长", "Growth"), title: "User Growth Lead", slot: "consume", tier: "senior", emerging: true, turns: b("跑拉新促活，把消费盘做成规模化 DAU 与时长", "Run acquisition & activation → scaled DAU and watch-time"), conf: "medium" },
    { id: "so-ad-pm", name: b("商业产品经理（广告产品）", "Ads Product Manager"), title: "Product Manager (ads)", slot: "monetize", tier: "senior", emerging: true, turns: b("做广告产品与竞价，把流量变成可售卖的广告库存", "Build ad products & auction → sellable ad inventory"), conf: "high" },
    { id: "so-ad-ops", name: b("商业化与信息流广告运营", "Feed-Ads & Monetization Ops"), title: "Advertising / Marketing Specialist", soc: "13-1161", slot: "monetize", tier: "mid", emerging: true, turns: b("操盘信息流投放，把注意力卖成广告收入", "Run feed-ad delivery → attention sold as ad revenue"), conf: "high" },
    { id: "so-live-ops", name: b("直播运营", "Livestream Ops"), title: "Livestream Operations", slot: "monetize", tier: "mid", emerging: true, turns: b("运营主播 / 公会与直播场，把在线时长变成打赏与直播电商", "Run streamers/guilds & live sessions → tips and live commerce"), conf: "high" },
    { id: "so-data", name: b("数据分析师与科学家", "Data Analyst & Scientist"), title: "Data Scientist", soc: "15-2051", slot: "reflow", tier: "mid", turns: b("把行为与成交数据做成看板、信号与模型燃料，回灌全环", "Turn behavior & revenue data into dashboards, signals & model fuel"), conf: "high" },
  ],
  handoffs: [
    { from: "so-creator-ops", to: "so-content-ops", gives: b("签约达人 / MCN 的稳定内容供给", "Signed creators/MCNs as steady supply"), src: "JD", conf: "high" },
    { from: "so-content-ops", to: "so-media-eng", gives: b("成片与直播素材（待转码入库）", "Clips & live footage to ingest"), src: "manual", conf: "medium" },
    { from: "so-media-eng", to: "so-safety", gives: b("转码入库内容 → 送审", "Ingested content → for review"), src: "manual", conf: "medium" },
    { from: "so-safety", to: "so-rec-algo", gives: b("过审的合规内容池（违规拦截 / 降权）", "Cleared content pool (violations blocked / down-ranked)"), src: "JD", conf: "high" },
    { from: "so-media-eng", to: "so-rec-algo", gives: b("可分发内容 + 内容特征 / 标签", "Distributable content + features / tags"), src: "JD", conf: "high" },
    { from: "so-rec-algo", to: "so-pm-c", gives: b("个性化推荐流（把内容送到对的人）", "Personalized feed (content to the right people)"), src: "JD", conf: "high" },
    { from: "so-pm-c", to: "so-community-ops", gives: b("feed 与互动 / 关系链产品能力", "Feed + interaction / social-graph product"), src: "manual", conf: "medium" },
    { from: "so-community-ops", to: "so-growth", gives: b("活跃社区、互动与关系链沉淀", "An active community, interaction & social graph"), src: "manual", conf: "medium" },
    { from: "so-community-ops", to: "so-live-ops", gives: b("直播间流量与社区打赏氛围", "Live-room traffic & a tipping culture"), src: "manual", conf: "medium" },
    { from: "so-growth", to: "so-ad-ops", gives: b("规模化 DAU 与使用时长（可售卖的注意力）", "Scaled DAU & watch-time (sellable attention)"), src: "manual", conf: "medium" },
    { from: "so-pm-c", to: "so-ad-pm", gives: b("feed 广告位与消费场景（广告库存）", "Feed ad slots & surfaces (ad inventory)"), src: "JD", conf: "medium" },
    { from: "so-ad-pm", to: "so-ad-ops", gives: b("广告产品、竞价与定向能力", "Ad products, auction & targeting"), src: "JD", conf: "high" },
    { from: "so-ad-ops", to: "so-data", gives: b("广告变现收入与投放效果数据", "Ad revenue & delivery-performance data"), src: "manual", conf: "high" },
    { from: "so-live-ops", to: "so-data", gives: b("打赏流水与直播电商 GMV", "Tipping flow & live-commerce GMV"), src: "manual", conf: "medium" },
    { from: "so-data", to: "so-creator-ops", gives: b("收益分成 + 爆款数据看板 → 激励并招募更多创作者", "Revenue share + hit dashboards → reward & recruit more creators"), src: "JD", conf: "high", loop: true },
    { from: "so-data", to: "so-rec-algo", gives: b("用户行为 / 消费数据 → 回灌推荐模型", "User-behavior data → back into the recommender"), src: "manual", conf: "high", loop: true },
  ],
  mobility: [
    { from: "so-content-ops", to: "so-pm-c", note: b("内容运营最懂内容与用户，转 C 端产品", "Content ops → consumer PM") },
    { from: "so-creator-ops", to: "so-live-ops", note: b("达人运营转直播运营（都靠人 / 资源盘）", "Talent ops → livestream ops") },
    { from: "so-data", to: "so-rec-algo", note: b("数据分析转推荐算法（补强工程）", "Data analyst → recommendation engineer") },
  ],
};

/* ============================================================================
   ⑥ 循环飞轮 — 本地生活 · O2O 即时履约（双边密度飞轮，互联网子赛道）
   ----------------------------------------------------------------------------
   地推把商户和骑手拉进同一张城市网，订单越密、配送越快、每单越省，于是更多商户
   和用户被卷进来。区别于电商 GMV 与社交时长：地推 / 城市经理驱动、双边撮合、物理
   最后一公里履约、城市级网络效应。席位取自美团 / 滴滴 / 饿了么 / 叮咚 在招 JD 与
   talent 页，运筹与物流席锚 O*NET。
   ============================================================================ */
const locallife: Industry = {
  id: "locallife",
  name: b("本地生活与 O2O 即时履约", "Local Services & O2O On-Demand"),
  archetype: "platform",
  tagline: b(
    "平台连接消费者、商户与履约运力。供给丰富度改善选择与体验，订单密度提升经营效率，数据持续优化匹配、定价与履约。",
    "The platform connects consumers, merchants, and delivery capacity. Broader supply improves choice and experience, order density strengthens operating efficiency, and data continuously improves matching, pricing, and fulfilment."
  ),
  frame: "双边市场 · O*NET · 在招 JD",
  keystone: b("订单密度 × 履约效率", "Order density × fulfillment efficiency"),
  sidesMeta: { demand: b("用户 / 消费者", "Users"), supply: b("商户 / 骑手", "Merchants & riders") },
  scope: { kind: "company", note: b("企业视角：展示即时履约平台连接消费者、商户与运力的协作关系。", "Company view of how an on-demand platform connects consumers, merchants, and delivery capacity.") },
  slots: [
    { id: "supply", label: b("供给拓展", "Supply expansion"), side: "supply", note: b("地推、BD、城市经理扫街签商户、招运力，把城市供给做厚 → 交给运营上架", "Ground BD & city managers sign merchants and recruit capacity → listing") },
    { id: "onboard", label: b("上架经营", "Listing & merchandising"), side: "supply", note: b("商家运营和品类运营把店铺、菜单、品类结构做起来 → 交给流量营销", "Merchant & category ops build storefronts, menus, assortment → marketing") },
    { id: "traffic", label: b("流量营销", "Traffic & marketing"), side: "demand", note: b("用补贴、活动、搜索推荐把用户和需求灌进来 → 交给撮合", "Subsidies, campaigns, search/reco pour in demand → matching") },
    { id: "match", label: b("撮合交易", "Two-sided matching"), side: "platform", note: b("交易产品和算法在双边之间定价、分单、排序，把需求撮合成订单 → 交给履约", "Product & algorithms price, assign, rank → orders → fulfillment") },
    { id: "fulfill", label: b("履约配送", "Fulfillment & last-mile"), side: "platform", note: b("骑手运力、站点调度、前置仓仓配把订单实时送达 → 沉淀出体验与评价", "Riders, dispatch & forward warehouses deliver in real time → experience & reviews") },
    { id: "retain", label: b("评价复购", "Reviews & repeat"), side: "platform", note: b("客服、风控、安全守住评价与体验的可信度，把满意沉淀成复购 → 回流成数据", "CS, risk & safety keep reviews trustworthy → repeat orders → data") },
    { id: "data", label: b("数据回流", "Data & density loop"), side: "platform", note: b("数据刻画订单密度与供需缺口，反哺分单与定价、指导去哪补商户和运力", "Data maps density & gaps, feeds dispatch/pricing & where to add supply") },
  ],
  roles: [
    { id: "ll-citymgr", name: b("城市经理", "City General Manager"), title: "General and Operations Manager (City GM)", soc: "11-1021", slot: "supply", tier: "senior", turns: b("一座城的商户、运力、GMV 一肩挑，把城市网络从零做到密", "Own a city's merchants, capacity and GMV — from zero to dense"), conf: "high" },
    { id: "ll-bd", name: b("地推与商务拓展（BD）", "Field BD & Ground Sales"), title: "Sales Representative, Services (BD)", soc: "41-3091", slot: "supply", tier: "junior", turns: b("扫街拜访把线下商户搬上平台，供给的第一公里", "Cold-walk to put brick-and-mortar merchants online"), conf: "high" },
    { id: "ll-merchops", name: b("商家运营", "Merchant Operations"), title: "Merchant Operations Manager", slot: "onboard", tier: "mid", turns: b("帮商户把店铺、菜单、活动经营起来，让供给变成能下单的商品", "Help merchants run storefronts → orderable goods"), conf: "high" },
    { id: "ll-catops", name: b("品类运营", "Category Operations"), title: "Category / Merchandising Manager", slot: "onboard", tier: "mid", turns: b("统筹品类结构、选品和毛利，决定货架上有什么、主推什么", "Own assortment, selection and margin"), conf: "medium" },
    { id: "ll-growth", name: b("营销与流量运营", "Marketing & Growth Operations"), title: "Marketing Specialist (Growth)", soc: "13-1161", slot: "traffic", tier: "mid", turns: b("用补贴、活动、搜索推荐把用户和需求灌进来，也盯着复购", "Pour in demand with subsidies, campaigns, reco — watch repeat"), conf: "medium" },
    { id: "ll-txpm", name: b("交易与履约产品经理", "Marketplace & Fulfillment PM"), title: "Product Manager, Marketplace & Fulfillment", slot: "match", tier: "senior", turns: b("设计下单、撮合、定价的产品链路，把双边供需接上", "Design ordering, matching & pricing flows"), conf: "high" },
    { id: "ll-algo", name: b("调度定价与 ETA 算法工程师", "Dispatch & Pricing & ETA Engineer"), title: "Operations Research Analyst (Dispatch)", soc: "15-2031", slot: "match", tier: "senior", turns: b("用运筹和机器学习实时分单、定价、算 ETA，把双边市场配平", "OR & ML for real-time assignment, pricing, ETA"), conf: "high" },
    { id: "ll-capops", name: b("运力与履约运营", "Fulfillment & Capacity Operations"), title: "Logistician / Delivery Operations Manager", soc: "13-1081", slot: "fulfill", tier: "mid", turns: b("管站点、调运力、盯时效，把配送跑成稳定的履约吞吐", "Run stations, balance capacity, guard SLA"), conf: "high" },
    { id: "ll-riderops", name: b("骑手运营", "Rider & Courier Operations"), title: "Courier Workforce Operations Manager", slot: "fulfill", tier: "mid", turns: b("拉新、培训、关怀、留存骑手，蓄住运力池这个履约底盘", "Recruit, train, retain riders — the capacity pool"), conf: "high" },
    { id: "ll-scm", name: b("供应链与仓配（前置仓）", "Supply Chain & Forward-Warehouse"), title: "Transportation, Storage & Distribution Manager", soc: "11-3071", slot: "fulfill", tier: "mid", emerging: true, turns: b("把前置仓库存备到离用户最近，是即时零售自营的供给与履约节点", "Stock forward warehouses closest to users"), conf: "medium" },
    { id: "ll-trust", name: b("客服风控与安全", "Customer Service & Risk & Trust & Safety"), title: "Trust, Safety & Risk Operations Specialist", slot: "retain", tier: "mid", support: true, turns: b("处理投诉、查刷单作弊、守评价可信度，把体验和信任沉成复购", "Handle complaints, catch fraud, keep reviews honest"), conf: "medium" },
    { id: "ll-data", name: b("数据分析师", "Data Analyst"), title: "Data Scientist / Business Analyst", soc: "15-2051", slot: "data", tier: "mid", turns: b("把订单密度、供需缺口、履约时效算清楚，回流指导撮合和拓展", "Quantify density, gaps, SLA — steer matching & expansion"), conf: "high" },
  ],
  handoffs: [
    { from: "ll-bd", to: "ll-merchops", gives: b("扫街签下的新商户 → 交给运营上架经营", "Newly signed merchants → ops to list and activate"), src: "JD", conf: "high" },
    { from: "ll-merchops", to: "ll-growth", gives: b("上架好的店铺和商品 → 有货可推，喂给流量", "Live storefronts & goods → fed to traffic"), src: "manual", conf: "medium" },
    { from: "ll-catops", to: "ll-growth", gives: b("品类结构与主推品 → 营销活动的弹药", "Assortment & hero SKUs → ammunition for campaigns"), src: "manual", conf: "medium" },
    { from: "ll-growth", to: "ll-txpm", gives: b("灌进来的用户流量与需求 → 进入下单撮合", "Incoming traffic & demand → order matching"), src: "manual", conf: "medium" },
    { from: "ll-txpm", to: "ll-algo", gives: b("交易链路与规则 → 算法在其上做分单、定价、排序", "Transaction flows & rules → algorithms run on top"), src: "manual", conf: "medium" },
    { from: "ll-algo", to: "ll-capops", gives: b("实时分单与 ETA → 站点和运力按调度执行配送", "Real-time assignment & ETAs → stations execute delivery"), src: "JD", conf: "high" },
    { from: "ll-riderops", to: "ll-capops", gives: b("培训留存好的骑手运力池 → 供站点日常调度", "A trained, retained rider pool → daily dispatch"), src: "JD", conf: "high" },
    { from: "ll-scm", to: "ll-capops", gives: b("前置仓前置库存 → 缩短即时零售的履约半径", "Pre-positioned stock → shorter fulfillment radius"), src: "JD", conf: "medium" },
    { from: "ll-capops", to: "ll-trust", gives: b("完成的订单与配送体验 → 沉淀成评价和投诉处理", "Completed orders & delivery experience → reviews"), src: "manual", conf: "medium" },
    { from: "ll-trust", to: "ll-data", gives: b("评价、投诉、风控信号 → 回流成可分析数据", "Reviews, complaints & risk signals → analyzable data"), src: "manual", conf: "medium" },
    { from: "ll-data", to: "ll-algo", gives: b("订单密度与供需数据 → 反哺分单 / 定价模型，履约更高效", "Density & supply-demand data → dispatch/pricing models"), src: "manual", conf: "medium", loop: true },
    { from: "ll-data", to: "ll-citymgr", gives: b("城市密度与缺口数据 → 指导下一轮开城、补商户和运力", "City density & gap data → where to open, add supply"), src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "ll-bd", to: "ll-citymgr", note: b("一线 BD 打出业绩，沿铁军路径晋升管一座城", "Frontline BD → city GM via the 'iron army' ladder") },
    { from: "ll-riderops", to: "ll-capops", note: b("骑手运营 / 站长带队做出时效，转区域运力与履约运营", "Rider-ops/station head → regional capacity ops") },
    { from: "ll-data", to: "ll-txpm", note: b("数据分析师摸透供需与密度，转交易 / 履约产品经理", "Data analyst → marketplace/fulfillment PM") },
  ],
};

/* Order matters: the default lands on a chain (the clearest baseline), and the
   very next industry is a hub — one click and the whole shape changes, which is
   the entire point ("one template can't fit"). */
/* ============================================================================
   ③ 分层技术栈 — 大数据平台（互联网子行业）
   ============================================================================ */
const bigdata: Industry = {
  id: "bigdata",
  name: b("大数据平台", "Big data platform"),
  archetype: "stack",
  tagline: b(
    "数据平台由采集接入、湖仓存储、计算建模、分析服务和数据产品逐层构成，数据治理与质量管理贯穿全流程。",
    "Data platforms are organized across ingestion, lakehouse storage, computation and modeling, analytics services, and data products, with governance and quality management spanning the full lifecycle."
  ),
  frame: "Modern data stack · O*NET · current JDs",
  scope: { kind: "company", note: b("企业视角：展示数据平台团队从采集到产品化的分层协作。", "Company view of a data-platform organization from ingestion through data products.") },
  slots: [
    { id: "l1-ingest", label: b("采集接入", "Ingest"), note: b("埋点、日志、CDC 实时接入", "Tracking, logs, CDC ingestion") },
    { id: "l2-store", label: b("存储 / 湖仓", "Lake & warehouse"), note: b("数据湖、数仓、实时存储", "Lake, warehouse, real-time store") },
    { id: "l3-compute", label: b("计算 / 数仓开发", "Compute & modeling"), note: b("ETL、数仓建模、离线与实时计算", "ETL, warehouse modeling, batch & stream") },
    { id: "l4-serve", label: b("分析 / 服务", "Analytics & serving"), note: b("指标、BI、数据服务 API", "Metrics, BI, data service APIs") },
    { id: "l5-product", label: b("数据产品", "Data product"), note: b("把数据能力做成产品与决策", "Turn data into products & decisions") },
  ],
  roles: [
    { id: "bd-ingest", name: b("数据采集与埋点工程师", "Data Ingestion Engineer"), title: "Data Engineer (Ingestion)", soc: "15-1243", slot: "l1-ingest", turns: b("建埋点与实时接入管线", "Build tracking & real-time ingestion"), conf: "medium" },
    { id: "bd-rt", name: b("实时计算工程师", "Streaming Engineer"), title: "Streaming Data Engineer", slot: "l1-ingest", emerging: true, turns: b("Flink / Kafka 实时数据流", "Flink / Kafka real-time streams"), conf: "low" },
    { id: "bd-platform", name: b("数据平台与湖仓工程师", "Data Platform Engineer"), title: "Data Platform Engineer", slot: "l2-store", emerging: true, turns: b("建数据湖仓与存储底座", "Build the lakehouse & storage layer"), conf: "medium" },
    { id: "bd-dba", name: b("大数据运维与 DBA", "Big Data Ops & DBA"), title: "Database Administrator", soc: "15-1242", slot: "l2-store", turns: b("保障集群与存储稳定、扩容", "Keep clusters & storage stable, scaling"), conf: "medium" },
    { id: "bd-warehouse", name: b("数仓与数据建模工程师", "Data Warehouse Engineer"), title: "Data Warehouse Engineer", soc: "15-1243", slot: "l3-compute", turns: b("分层建模，把原始数据做成主题域", "Layered modeling, raw data into subject domains"), conf: "high" },
    { id: "bd-dev", name: b("大数据开发工程师", "Big Data Developer"), title: "Big Data Developer", soc: "15-1252", slot: "l3-compute", turns: b("Spark / Hive 离线与实时数据开发", "Spark / Hive batch & stream development"), conf: "high" },
    { id: "bd-analyst", name: b("数据分析师", "Data Analyst"), title: "Data Analyst", soc: "15-2051", slot: "l4-serve", turns: b("从数据里挖出结论与建议", "Turn data into findings & recommendations"), conf: "high" },
    { id: "bd-bi", name: b("BI 工程师", "BI Engineer"), title: "Business Intelligence Analyst", soc: "15-2051", slot: "l4-serve", turns: b("建指标体系、报表与看板", "Build metrics, reports, dashboards"), conf: "high" },
    { id: "bd-ds", name: b("数据科学家", "Data Scientist"), title: "Data Scientist", soc: "15-2051", slot: "l4-serve", turns: b("建模预测，把数据变成模型", "Model & predict, data into models"), conf: "high" },
    { id: "bd-product", name: b("数据产品经理", "Data Product Manager"), title: "Data Product Manager", slot: "l5-product", emerging: true, turns: b("定义数据平台、指标与数据产品", "Define data platform, metrics, data products"), conf: "medium" },
    { id: "bd-govern", name: b("数据治理与质量", "Data Governance"), title: "Data Governance Specialist", slot: "l5-product", support: true, emerging: true, turns: b("元数据、数据质量、权限合规（贯穿全栈）", "Metadata, quality, access & compliance (cross-cutting)"), conf: "low" },
  ],
  handoffs: [
    { from: "bd-ingest", to: "bd-platform", gives: b("接入的原始数据流", "Ingested raw data"), src: "JD", conf: "medium" },
    { from: "bd-rt", to: "bd-platform", gives: b("实时数据流", "Real-time streams"), src: "JD", conf: "low" },
    { from: "bd-platform", to: "bd-dba", gives: b("湖仓存储底座", "The lakehouse storage layer"), src: "manual", conf: "medium" },
    { from: "bd-platform", to: "bd-warehouse", gives: b("可用的存储与算力", "Usable storage & compute"), src: "JD", conf: "high" },
    { from: "bd-warehouse", to: "bd-dev", gives: b("分层数仓模型", "Layered warehouse model"), src: "JD", conf: "high" },
    { from: "bd-dev", to: "bd-analyst", gives: b("加工好的主题宽表", "Curated subject tables"), src: "JD", conf: "high" },
    { from: "bd-dev", to: "bd-bi", gives: b("指标口径与数据集", "Metric definitions & datasets"), src: "JD", conf: "high" },
    { from: "bd-analyst", to: "bd-ds", gives: b("清洗特征 / 分析结论", "Clean features / findings"), src: "manual", conf: "medium" },
    { from: "bd-bi", to: "bd-product", gives: b("指标体系与看板", "Metrics & dashboards"), src: "manual", conf: "medium" },
    { from: "bd-ds", to: "bd-product", gives: b("模型与预测能力", "Models & predictions"), src: "manual", conf: "medium" },
    { from: "bd-product", to: "OUT", gives: b("数据产品 / 决策支持", "Data products / decision support"), src: "JD", conf: "medium" },
    { from: "bd-product", to: "bd-warehouse", gives: b("数据需求 / 指标口径（需求向下）", "Data needs / metric specs (demand down)"), src: "manual", conf: "medium", loop: true },
    { from: "bd-govern", to: "bd-warehouse", gives: b("数据质量与治理规范（贯穿）", "Quality & governance rules (cross-cutting)"), src: "manual", conf: "low" },
  ],
  mobility: [
    { from: "bd-dev", to: "bd-warehouse", note: b("大数据开发转数仓建模", "Dev → warehouse modeling") },
    { from: "bd-analyst", to: "bd-ds", note: b("分析师转数据科学", "Analyst → data scientist") },
    { from: "bd-analyst", to: "bd-product", note: b("分析师转数据产品", "Analyst → data PM") },
  ],
};

/* ============================================================================
   ③ 分层技术栈 — 物联网 / IoT（互联网子行业）
   ============================================================================ */
const iot: Industry = {
  id: "iot",
  name: b("物联网 / IoT", "Internet of Things"),
  archetype: "stack",
  tagline: b(
    "物联网体系由终端设备、边缘网关、云平台和行业应用逐层构成。数据向上汇聚，底层能力向上支撑，业务需求向下反馈。",
    "Internet of Things systems are organized across devices, edge gateways, cloud platforms, and industry applications. Data moves upward, lower-layer capabilities support the layers above, and business requirements flow back down."
  ),
  frame: "IoT reference stack · O*NET · current JDs",
  scope: { kind: "industry", note: b("行业概览：展示物联网从终端设备到行业应用的产业分层。", "Industry overview of the Internet of Things stack from devices to industry applications.") },
  slots: [
    { id: "l1-device", label: b("终端 / 硬件", "Device"), note: b("传感器、终端硬件与嵌入式固件", "Sensors, device hardware, embedded firmware") },
    { id: "l2-edge", label: b("边缘 / 网关", "Edge & gateway"), note: b("边缘计算、网关、无线通信", "Edge compute, gateway, wireless comms") },
    { id: "l3-cloud", label: b("云平台 / 连接", "Cloud platform"), note: b("设备接入、连接管理、时序数据", "Device onboarding, connectivity, time-series data") },
    { id: "l4-app", label: b("应用 / 解决方案", "Application"), note: b("行业方案、组态应用与产品", "Industry solutions, apps & products") },
  ],
  roles: [
    { id: "iot-embed", name: b("嵌入式固件工程师", "Embedded Engineer"), title: "Embedded Software Engineer", soc: "17-2061", slot: "l1-device", turns: b("写终端固件、驱动传感器与外设", "Write firmware, drive sensors & peripherals"), conf: "high" },
    { id: "iot-hw", name: b("硬件与终端工程师", "Hardware Engineer"), title: "Electronics Engineer", soc: "17-2072", slot: "l1-device", turns: b("设计终端电路板与器件选型", "Design device boards & select components"), conf: "high" },
    { id: "iot-edge", name: b("边缘计算工程师", "Edge Computing Engineer"), title: "Edge Computing Engineer", slot: "l2-edge", emerging: true, turns: b("把算力下沉到网关、本地处理", "Push compute to the edge / gateway"), conf: "low" },
    { id: "iot-comm", name: b("无线通信工程师", "Wireless Engineer"), title: "Radio / Comms Engineer", soc: "17-2072", slot: "l2-edge", turns: b("无线协议、组网与连接稳定性", "Wireless protocols, networking, connectivity"), conf: "medium" },
    { id: "iot-platform", name: b("IoT 云平台工程师", "IoT Platform Engineer"), title: "IoT Platform Engineer", slot: "l3-cloud", emerging: true, turns: b("建设备接入、连接与设备管理平台", "Build device onboarding & management platform"), conf: "medium" },
    { id: "iot-data", name: b("IoT 数据工程师", "IoT Data Engineer"), title: "IoT Data Engineer", soc: "15-1243", slot: "l3-cloud", turns: b("时序数据接入、规则引擎与告警", "Time-series ingestion, rules & alerting"), conf: "medium" },
    { id: "iot-app", name: b("IoT 应用开发", "IoT Application Developer"), title: "Application Developer", soc: "15-1252", slot: "l4-app", turns: b("组态、看板与行业应用开发", "Build dashboards & industry apps"), conf: "medium" },
    { id: "iot-solution", name: b("解决方案工程师", "Solutions Engineer"), title: "Solutions Engineer", soc: "41-9031", slot: "l4-app", turns: b("把 IoT 能力做成行业交付方案", "Turn IoT into industry solutions"), conf: "medium" },
    { id: "iot-pm", name: b("IoT 产品经理", "IoT Product Manager"), title: "IoT Product Manager", slot: "l4-app", emerging: true, turns: b("定义端到端 IoT 产品与场景", "Define end-to-end IoT products & use cases"), conf: "low" },
    { id: "iot-sec", name: b("IoT 安全工程师", "IoT Security Engineer"), title: "IoT Security Engineer", slot: "l3-cloud", support: true, emerging: true, turns: b("设备身份、固件与通信安全（贯穿）", "Device identity, firmware & comms security"), conf: "low" },
  ],
  handoffs: [
    { from: "iot-hw", to: "iot-embed", gives: b("终端硬件与器件", "Device hardware & components"), src: "ONET", conf: "high" },
    { from: "iot-embed", to: "iot-edge", gives: b("上报数据的终端固件", "Firmware reporting data"), src: "JD", conf: "medium" },
    { from: "iot-comm", to: "iot-edge", gives: b("联网能力与协议栈", "Connectivity & protocol stack"), src: "JD", conf: "medium" },
    { from: "iot-edge", to: "iot-platform", gives: b("边缘上报的数据流", "Edge-reported data streams"), src: "JD", conf: "medium" },
    { from: "iot-platform", to: "iot-data", gives: b("接入的设备数据", "Onboarded device data"), src: "JD", conf: "medium" },
    { from: "iot-data", to: "iot-app", gives: b("处理好的时序数据与事件", "Processed time-series & events"), src: "JD", conf: "medium" },
    { from: "iot-app", to: "iot-solution", gives: b("可用的应用与看板", "Working apps & dashboards"), src: "manual", conf: "medium" },
    { from: "iot-solution", to: "OUT", gives: b("交付的 IoT 行业方案", "Delivered IoT solution"), src: "JD", conf: "medium" },
    { from: "iot-pm", to: "iot-platform", gives: b("产品需求 / 场景（需求向下）", "Product needs / use cases (demand down)"), src: "JD", conf: "medium", loop: true },
    { from: "iot-sec", to: "iot-platform", gives: b("安全基线与设备身份（贯穿）", "Security baseline & device identity"), src: "manual", conf: "low" },
  ],
  mobility: [
    { from: "iot-embed", to: "iot-edge", note: b("嵌入式转边缘计算", "Embedded → edge computing") },
    { from: "iot-app", to: "iot-solution", note: b("应用开发转解决方案", "App dev → solutions") },
  ],
};

/* ============================================================================
   ⑤ 协调枢纽 — 信息安全 / SOC（互联网子行业）
   ============================================================================ */
const infosec: Industry = {
  id: "infosec",
  name: b("信息安全", "Cybersecurity"),
  archetype: "hub",
  tagline: b(
    "安全运营中心协调资产识别、风险防护、持续检测、事件响应和恢复改进，并依据 NIST 框架形成闭环。",
    "The security operations center coordinates asset identification, protection, continuous detection, incident response, and recovery improvement within the NIST framework."
  ),
  frame: "NIST CSF · O*NET · SOC playbook",
  scope: { kind: "company", note: b("企业视角：展示企业安全团队依据 NIST 框架开展协作的完整流程。", "Company view of an enterprise security organization operating across the NIST framework.") },
  slots: [
    { id: "identify", label: b("识别", "Identify"), note: b("资产盘点、风险与漏洞识别", "Asset inventory, risk & vuln identification") },
    { id: "protect", label: b("防护", "Protect"), note: b("安全架构、安全开发、加固", "Security architecture, secure dev, hardening") },
    { id: "detect", label: b("检测", "Detect"), note: b("监控、告警、威胁检测", "Monitoring, alerting, threat detection") },
    { id: "respond", label: b("响应", "Respond"), note: b("应急响应、取证、处置", "Incident response, forensics, containment") },
    { id: "recover", label: b("恢复", "Recover"), note: b("恢复业务、复盘与加固", "Restore, post-mortem, harden") },
    { id: "govern", label: b("治理合规", "Govern"), note: b("合规、风险管理与审计", "Compliance, risk mgmt, audit") },
  ],
  roles: [
    { id: "sec-riskid", name: b("风险与资产识别", "Risk & Asset Analyst"), title: "Information Security Analyst", soc: "15-1212", slot: "identify", turns: b("盘资产、评风险、定优先级", "Inventory assets, assess risk, prioritize"), conf: "high" },
    { id: "sec-pentest", name: b("渗透测试（红队）", "Penetration Tester"), title: "Penetration Tester", soc: "15-1212", slot: "identify", band: "branch", support: true, turns: b("主动攻击找漏洞、验证防护", "Attack to find gaps, validate defenses"), conf: "high" },
    { id: "sec-arch", name: b("安全架构师", "Security Architect"), title: "Security Architect", soc: "15-1212", slot: "protect", turns: b("设计纵深防御与安全基线", "Design defense-in-depth & baselines"), conf: "high" },
    { id: "sec-appsec", name: b("安全开发（AppSec）", "Application Security Engineer"), title: "Application Security Engineer", soc: "15-1252", slot: "protect", turns: b("把安全内建进研发流程", "Build security into the SDLC"), conf: "medium" },
    { id: "sec-soc", name: b("SOC 安全分析师", "SOC Analyst"), title: "SOC Analyst", soc: "15-1212", slot: "detect", turns: b("盯监控、分诊告警、升级事件", "Watch monitoring, triage alerts, escalate"), conf: "high" },
    { id: "sec-threat", name: b("威胁情报与检测工程", "Threat Detection Engineer"), title: "Threat Detection Engineer", slot: "detect", emerging: true, turns: b("建检测规则、追踪威胁情报", "Build detections, track threat intel"), conf: "low" },
    { id: "sec-ir", name: b("应急响应工程师", "Incident Responder"), title: "Incident Response Engineer", soc: "15-1212", slot: "respond", turns: b("处置入侵、遏制与根除", "Handle intrusions, contain & eradicate"), conf: "medium" },
    { id: "sec-forensic", name: b("数字取证", "Digital Forensics"), title: "Digital Forensics Analyst", soc: "15-1212", slot: "respond", support: true, band: "branch", turns: b("取证溯源、还原攻击链", "Forensics, reconstruct the kill chain"), conf: "medium" },
    { id: "sec-recover", name: b("恢复与加固工程师", "Recovery Engineer"), title: "Security Engineer (Recovery)", slot: "recover", emerging: true, turns: b("恢复业务、按复盘加固", "Restore service, harden from post-mortem"), conf: "low" },
    { id: "sec-ciso", name: b("安全运营负责人（CISO）", "Head of Security & CISO"), title: "Security Manager / CISO", soc: "11-3021", slot: "detect", turns: b("横向统筹安全运营、定策略与优先级", "Steer security ops across stops, set strategy"), conf: "medium" },
    { id: "sec-grc", name: b("合规与风险（GRC）", "GRC Specialist"), title: "Compliance / Risk Analyst", soc: "13-1041", slot: "govern", support: true, band: "back", turns: b("按等保、ISO 与隐私要求做合规治理", "Govern to 等保 / ISO / privacy compliance"), conf: "medium" },
    { id: "sec-audit", name: b("安全审计", "Security Auditor"), title: "IT Security Auditor", soc: "13-2011", slot: "govern", support: true, band: "back", turns: b("审计控制有效性、出整改项", "Audit control effectiveness, drive fixes"), conf: "medium" },
  ],
  hub: "sec-ciso",
  spokes: ["identify", "protect", "detect", "respond", "recover"],
  loop: { from: "recover", to: "identify", label: b("复盘 → 更新资产与防护", "post-mortem → update assets & protection") },
  keystone: b("持续的安全态势", "A continuous security posture"),
  handoffs: [
    { from: "sec-riskid", to: "sec-arch", gives: b("资产清单与风险优先级", "Asset inventory & risk priorities"), src: "manual", conf: "high" },
    { from: "sec-pentest", to: "sec-riskid", gives: b("发现的漏洞与攻击面", "Found vulns & attack surface"), src: "JD", conf: "high" },
    { from: "sec-arch", to: "sec-appsec", gives: b("安全基线与架构要求", "Baselines & architecture requirements"), src: "manual", conf: "medium" },
    { from: "sec-appsec", to: "sec-soc", gives: b("加固后的系统与埋点", "Hardened systems & telemetry"), src: "JD", conf: "medium" },
    { from: "sec-threat", to: "sec-soc", gives: b("检测规则与威胁情报", "Detections & threat intel"), src: "manual", conf: "medium" },
    { from: "sec-soc", to: "sec-ir", gives: b("确认的安全事件", "Confirmed security incident"), src: "JD", conf: "high" },
    { from: "sec-ir", to: "sec-forensic", gives: b("待取证的事件", "Incident for forensics"), src: "manual", conf: "medium" },
    { from: "sec-ir", to: "sec-recover", gives: b("已遏制的事件", "Contained incident"), src: "manual", conf: "medium" },
    { from: "sec-recover", to: "sec-riskid", gives: b("复盘结论 → 更新资产与防护", "Post-mortem → update assets"), src: "manual", conf: "low", loop: true },
    { from: "sec-grc", to: "sec-arch", gives: b("合规要求与控制项", "Compliance requirements & controls"), src: "manual", conf: "medium" },
    { from: "sec-audit", to: "sec-grc", gives: b("审计发现与整改项", "Audit findings & remediation"), src: "manual", conf: "medium" },
  ],
  mobility: [
    { from: "sec-soc", to: "sec-ir", note: b("SOC 分析师转应急响应", "SOC analyst → incident response") },
    { from: "sec-pentest", to: "sec-arch", note: b("渗透测试转安全架构", "Pentester → security architect") },
  ],
};

/* 新零售（全渠道）· hub —— 和电商飞轮/品牌零售链/本地生活平台都不同：命门是
   线上线下会员·库存·履约一体化的「全渠道中台」协同。门店是人流入口，中台把线上
   商城、即时零售/O2O、私域会员统起来，成交与会员数据回流成下一轮选品与复购。 */
const newRetail: Industry = {
  id: "newretail",
  name: { zh: "新零售", en: "New retail (omnichannel)" },
  archetype: "hub",
  tagline: {
    zh: "线下门店与线上渠道共同承接消费者需求，全渠道平台统一会员、库存和履约；交易与会员数据持续支持选品、补货和复购运营。",
    en: "Physical stores and digital channels jointly serve customer demand, while an omnichannel platform unifies membership, inventory, and fulfilment. Transaction and member data continuously inform assortment, replenishment, and retention.",
  },
  frame: "全渠道零售 · O*NET · 组货→门店→即时零售/O2O→私域→中台→数据复购",
  scope: { kind: "industry", note: b("行业概览：以典型全渠道零售企业为例，展示门店、线上渠道、会员、库存与履约协作。", "Industry overview of a representative omnichannel retailer, covering stores, digital channels, membership, inventory, and fulfilment.") },
  hub: "nr-omni",
  spokes: ["sourcing", "store", "instant", "private"],
  loop: { from: "data", to: "sourcing", label: { zh: "会员 + 动销数据 → 下一轮选品与补货", en: "member & sell-through data → next buying round" } },
  slots: [
    { id: "sourcing", label: { zh: "组货选品", en: "Sourcing & buying" }, note: { zh: "买手选品、组货、自有品牌", en: "buying, selection, own brand" } },
    { id: "store", label: { zh: "门店运营", en: "Store ops" }, note: { zh: "门店经营、督导、拓店（人流入口）", en: "store P&L, supervision, expansion" } },
    { id: "instant", label: { zh: "即时零售 / O2O", en: "Instant retail / O2O" }, note: { zh: "前置仓、到家、即时达", en: "dark stores, on-demand delivery" } },
    { id: "private", label: { zh: "私域会员", en: "Private domain & members" }, note: { zh: "社群、会员、复购", en: "community, membership, repurchase" } },
    { id: "omni", label: { zh: "全渠道中台", en: "Omnichannel core" }, note: { zh: "会员、库存、履约一体的数字化中台", en: "unified member/inventory/fulfilment core" } },
    { id: "data", label: { zh: "数据复购", en: "Data & repurchase" }, note: { zh: "动销与会员数据反哺选品补货", en: "sell-through & member data feed back" } },
  ],
  roles: [
    { id: "nr-merch", name: { zh: "商品企划买手", en: "Buyer & Merchandiser" }, title: "Merchandise Buyer", soc: "13-1022", slot: "sourcing", tier: "mid", turns: { zh: "选品组货、定 SKU 与自有品牌", en: "Select and plan the assortment" }, conf: "high" },
    { id: "nr-supply", name: { zh: "供应链与补货", en: "Supply & Replenishment" }, title: "Logistician", soc: "13-1081", slot: "sourcing", tier: "mid", support: true, band: "back", turns: { zh: "按动销补货、控库存周转", en: "Replenish against sell-through" }, conf: "medium" },
    { id: "nr-store", name: { zh: "门店运营经理", en: "Store Operations Manager" }, title: "Retail Store Manager", soc: "41-1011", slot: "store", tier: "mid", turns: { zh: "门店经营、成交与人货场", en: "Run store P&L and the floor" }, conf: "high" },
    { id: "nr-super", name: { zh: "区域督导与拓店", en: "Area Supervisor & Expansion" }, title: "District / Operations Manager", soc: "11-1021", slot: "store", tier: "senior", support: true, band: "branch", turns: { zh: "多店督导、选址拓店", en: "Supervise stores, expand sites" }, conf: "medium" },
    { id: "nr-instant", name: { zh: "即时零售运营（O2O）", en: "Instant-retail (O2O) Ops" }, title: "Instant-retail Operations", slot: "instant", tier: "mid", emerging: true, turns: { zh: "前置仓、到家履约与平台经营", en: "Dark-store & on-demand ops" }, conf: "low" },
    { id: "nr-online", name: { zh: "线上商城电商运营", en: "Online-store Operations" }, title: "E-commerce Operations", slot: "instant", tier: "mid", support: true, band: "branch", turns: { zh: "小程序 / 平台店铺经营", en: "Run mini-program & marketplace" }, conf: "medium" },
    { id: "nr-private", name: { zh: "私域与社群运营", en: "Private-domain Ops" }, title: "Community / Private-domain Ops", slot: "private", tier: "mid", emerging: true, turns: { zh: "企微社群、会员触达与转化", en: "Runs private groups & conversion" }, conf: "low" },
    { id: "nr-member", name: { zh: "会员运营（CRM）", en: "Membership & CRM" }, title: "CRM Manager", soc: "13-1161", slot: "private", tier: "mid", turns: { zh: "会员分层、复购与生命周期", en: "Member tiers, repurchase, lifecycle" }, conf: "medium" },
    { id: "nr-omni", name: { zh: "全渠道运营总监", en: "Omnichannel Director" }, title: "Omnichannel Retail Director", slot: "omni", tier: "senior", emerging: true, turns: { zh: "居中统人货场、把线上线下与会员打通", en: "Fuses channels, members and fulfilment" }, conf: "low" },
    { id: "nr-midplat", name: { zh: "数字化中台产品经理", en: "Retail Platform PM" }, title: "Retail Platform Product Manager", slot: "omni", tier: "senior", support: true, band: "branch", turns: { zh: "做会员 / 库存 / 履约一体的中台", en: "Build the unified retail core" }, conf: "medium" },
    { id: "nr-data", name: { zh: "零售数据分析", en: "Retail Data Analyst" }, title: "Data Analyst", soc: "15-2051", slot: "data", tier: "mid", turns: { zh: "动销、会员与门店数据反哺选品补货", en: "Sell-through & member analytics" }, conf: "high" },
  ],
  handoffs: [
    { from: "nr-merch", to: "nr-omni", gives: { zh: "选品 + 组货计划", en: "Assortment & buying plan" }, src: "JD", conf: "medium" },
    { from: "nr-supply", to: "nr-store", gives: { zh: "到货 + 补货", en: "Stock & replenishment" }, src: "SCOR", conf: "medium" },
    { from: "nr-omni", to: "nr-store", gives: { zh: "统一货盘 + 人货场标准", en: "Unified assortment & store standard" }, src: "manual", conf: "low" },
    { from: "nr-omni", to: "nr-instant", gives: { zh: "线上货盘 + 库存共享", en: "Online assortment + shared stock" }, src: "manual", conf: "low" },
    { from: "nr-omni", to: "nr-private", gives: { zh: "会员触点 + 权益", en: "Member touchpoints & perks" }, src: "manual", conf: "low" },
    { from: "nr-store", to: "nr-instant", gives: { zh: "门店即仓 / 就近履约", en: "Store-as-warehouse fulfilment" }, src: "manual", conf: "low" },
    { from: "nr-store", to: "nr-member", gives: { zh: "到店客 → 入会", en: "Walk-ins → members" }, src: "JD", conf: "medium" },
    { from: "nr-instant", to: "nr-member", gives: { zh: "到家客 → 复购", en: "On-demand buyers → repurchase" }, src: "manual", conf: "low" },
    { from: "nr-private", to: "nr-member", gives: { zh: "社群转化 → 会员", en: "Community → members" }, src: "manual", conf: "medium" },
    { from: "nr-member", to: "nr-data", gives: { zh: "会员行为 + 复购", en: "Member behavior & repurchase" }, src: "manual", conf: "medium", loop: true },
    { from: "nr-store", to: "nr-data", gives: { zh: "门店动销", en: "Store sell-through" }, src: "manual", conf: "high", loop: true },
    { from: "nr-instant", to: "nr-data", gives: { zh: "线上动销", en: "Online sell-through" }, src: "manual", conf: "medium", loop: true },
    { from: "nr-data", to: "nr-merch", gives: { zh: "选品补货洞察", en: "Buying & replenishment insight" }, src: "manual", conf: "medium", loop: true },
    { from: "nr-midplat", to: "nr-omni", gives: { zh: "中台能力 + 数据打通", en: "Platform capability & data plumbing" }, src: "manual", conf: "low" },
  ],
  mobility: [
    { from: "nr-store", to: "nr-super", note: b("店长带出多店经验 → 区域督导", "store manager → area supervisor") },
    { from: "nr-member", to: "nr-omni", note: b("会员 / 私域操盘 → 全渠道运营", "CRM lead → omnichannel director") },
    { from: "nr-online", to: "nr-instant", note: b("线上运营转即时零售 / O2O", "online ops → instant retail") },
  ],
};

export const INDUSTRIES: Industry[] = [
  manufacturing, // ① chain
  healthcare, // ⑤ hub
  investment, // ④ funnel
  gamedev, // ② pipeline
  aiInfra, // ③ stack
  ecommerce, // ⑥ flywheel
  consulting, // ④ funnel
  biopharma, // ① chain (stage-gate)
  education, // ⑤ hub
  film, // ② pipeline
  semiconductor, // ① chain
  saas, // ⑥ flywheel
  internet, // ⑥ flywheel (product value flywheel)
  social, // ⑥ flywheel (content / attention loop — internet sub-track)
  locallife, // ⑦ platform (two-sided matching — internet sub-track)
  newRetail, // ⑤ hub (全渠道零售 — internet sub-track)
  finance, // ③ stack (front/middle/back office)
  agency, // ② pipeline
  cloud, // ③ stack
  bigdata, // ③ stack (互联网子行业 · 大数据)
  iot, // ③ stack (互联网子行业 · 物联网)
  infosec, // ⑤ hub (互联网子行业 · 信息安全)
  // ---- scaled batch (sibling files) ----
  logistics, // ① chain
  energy, // ① chain
  insurance, // ① chain
  agriculture, // ① chain
  construction, // ② pipeline
  automotive, // ② pipeline
  telecom, // ③ stack
  fintech, // ③ stack
  legal, // ④ funnel（2026.07 复核改判：委托周期 × 杠杆金字塔）
  trade, // ① chain
  hrServicesMap, // ④ funnel
  hospitality, // ⑤ hub
  retail, // ① chain（2026.07 复核改判：链为主 + 数据回流边）
  publicSector, // ① chain
  // ---- 金融细分子行业（2026.07.20 按 07.14 拍板三层架构补齐）----
  bank, // ④ funnel（信贷漏斗 × 审批分层）
  securities, // ④ funnel（投行项目制 × 金字塔）
  funds, // ⑥ flywheel（业绩-募资复利环）
  trust, // ④ funnel（信托项目制）
  wealth, // ⑤ hub（客户资产旅程 + 顾问枢纽）
  // ---- 电子/通信/半导体细分子行业（2026.07 同一拍板；半导体/运营商挂已有图）----
  electronics, // ① chain（电子信息产业链总览，跨公司上下游）
  smartHardware, // ② pipeline（NPI 收敛管线 EVT/DVT/PVT）
  netequip, // ① chain（设备商研发-交付链）
  components, // ① chain（EMS 产线链）
  // ---- 生物医药/医疗细分子行业（2026.07 同一拍板；生物制药/医院挂已有图）----
  pharmaOverview, // ① chain（医药产业链总览）
  mdDevice, // ① chain（器械立项到装机取证链）
  mdIvd, // ⑥ flywheel（装机-试剂复购飞轮）
  mdCro, // ① chain（CRO 项目制交付链）
  mdCommercial, // ⑤ hub（产品经理统筹的商业化）
  // ---- 汽车/智能网联细分子行业（2026.07 同一拍板；总览/整车挂已有图）----
  autoEv, // ① chain（新能源三电，安全验证回流）
  autoAdas, // ⑥ flywheel（智能网联数据闭环）
  autoParts, // ① chain（Tier1 定点到量产供货）
  // ---- 先进制造/工业细分子行业（2026.07 同一拍板；总览挂 manufacturing、电子设备制造挂 components）----
  mfgEquipment, // ① chain（非标成套设备项目链）
  mfgAutomation, // ② pipeline（产线集成收敛管线）
  mfgElectrical, // ① chain（电气机械标准品研产销）
  mfgInstrument, // ① chain（仪器仪表研产销服）
  mfgMaterials, // ① chain（新材料研发到客户认证）
  mfgAero, // ② pipeline（航空航天船舶型号研制）
  // ---- 消费/零售总览 + 细分子行业（2026.07 同一拍板；贸易/零售总部/酒旅挂已有图）----
  consumerOverview, // ① chain（洞察→开发→供应→品牌→渠道→终端→复购，2026.07.27 新增：
  //   总览此前指向电商自营飞轮，盖不住食品/服装/家居/家电/美妆/珠宝/贸易/零售/酒旅）
  consFood, // ① chain（食品饮料研产销）
  consApparel, // ① chain（服装季节波段 + 快反回流）
  consHome, // ① chain（家居研产销装）
  consAppliance, // ① chain（家电研产销服）
  consBeauty, // ⑥ flywheel（美妆内容复购飞轮）
  consJewelry, // ① chain（珠宝设计到会员复购）
  // ---- 建筑/房地产细分子行业（2026.07 同一拍板；总览/建筑工程挂 construction）----
  reDevelop, // ① chain（房地产开发投拓到交付）
  archDesign, // ② pipeline（建筑设计多专业施工图）
  mepEng, // ① chain（机电工程深化到验收）
  costConsult, // ① chain（工程咨询造价承接到出成果）
  commRe, // ⑥ flywheel（商业地产招商运营资管）
  // ---- 能源/电力/新能源/化工/环保细分子行业（2026.07 同一拍板；电力挂 energy、风电挂光伏）----
  energyOverview, // ① chain·hybrid（能源产业全景）
  neSolar, // ① chain（光伏电站开发运维）
  neStorage, // ① chain（储能系统集成）
  neBattery, // ① chain（动力电池制造）
  envProtect, // ① chain（环保工程运营）
  chemInd, // ① chain（化工研产销）
  petro, // ① chain（石油石化上下游）
  // ---- 广告/传媒/文体细分子行业（2026.07 同一拍板；广告挂 agency、影视挂 film）----
  mediaOverview, // ① chain（内容产业策划到变现）
  mediaNews, // ① chain（新闻出版三审把关）
  mediaEnt, // ① chain（文娱演出企划到巡演）
  mediaSports, // ① chain（体育赛事版权到粉丝）
  // ---- 咨询/专业服务细分子行业（2026.07 同一拍板；咨询/人力/法律挂已有图）----
  accountingFirm, // ① chain（财务审计税务独立复核）
  ticCert, // ① chain（检测认证知产受理到发证）
  // ---- 教育细分子行业（2026.07 同一拍板；总览/学校教育挂 education）----
  eduK12, // ① chain（K12 素质获客到续费）
  eduVocational, // ① chain（职业培训课程到就业）
  eduPreschool, // ① chain（学前招生到家园共育）
  eduTech, // ⑥ flywheel（教育科技内容数据飞轮）
  // ---- 物流/供应链细分子行业（2026.07 同一拍板；总览/仓储挂 logistics）----
  logPlatform, // ⑦ platform（货运双边平台）
  logScm, // ① chain（供应链 S&OP 闭环）
  logCrossborder, // ① chain（跨境物流长链）
  // ---- 政府/非营利/公共细分子行业（2026.07 同一拍板；总览挂 public）----
  govAgency, // ① chain（政府机关政策执行）
  pubInstitution, // ① chain（事业单位立项到考核）
  pubNonprofit, // ① chain（非营利募资到影响力）,
  // 2026.08.03 补齐的二十张：交通运输 4、资源重工 4、轻工制造 4、消费医疗养老心理 3、生活服务 5
  ...TRANSPORT_MAPS,
  ...RESOURCE_MAPS,
  ...LIGHTIND_MAPS,
  ...CAREMED_MAPS,
  ...LIFESVC_MAPS
];

export const INDUSTRY_BY_ID: Record<string, Industry> = Object.fromEntries(
  INDUSTRIES.map((i) => [i.id, i])
);

/* archetype metadata — label + one-line "what this shape means", bilingual */
export const ARCHETYPE_META: Record<
  Archetype,
  { num: string; label: BL; gist: BL }
> = {
  chain: {
    num: "01",
    label: b("线性价值链", "Linear value chain"),
    gist: b("沿单向流程逐环节增值", "Value increases along a one-way process"),
  },
  pipeline: {
    num: "02",
    label: b("收敛式生产管线", "Convergent pipeline"),
    gist: b("多条专业线并行协作，最终汇聚交付", "Parallel workstreams converge into one deliverable"),
  },
  stack: {
    num: "03",
    label: b("分层技术栈", "Layered stack"),
    gist: b("底层能力向上支撑，上层需求向下传导", "Lower layers support upward; requirements flow downward"),
  },
  funnel: {
    num: "04",
    label: b("交易漏斗 × 杠杆金字塔", "Deal funnel × leverage pyramid"),
    gist: b("机会逐阶段收窄，团队按职责与职级分层", "Opportunities narrow by stage; responsibilities vary by seniority"),
  },
  hub: {
    num: "05",
    label: b("主体通路 + 协调枢纽", "Throughput + coordination hub"),
    gist: b("主体沿流程推进，协调岗位衔接各环节", "A coordinating role connects each stage of the primary pathway"),
  },
  flywheel: {
    num: "06",
    label: b("循环飞轮", "Cyclical flywheel"),
    gist: b("成果与数据持续反馈至下一轮", "Outcomes and data continuously inform the next cycle"),
  },
  platform: {
    num: "07",
    label: b("双边平台", "Two-sided platform"),
    gist: b("平台连接供需双方，并通过网络效应提升效率", "The platform connects supply and demand and benefits from network effects"),
  },
};

/* flat lens: every role across industries, for the searchable list view */
export interface FlatRole extends AtlasRole {
  industryId: string;
  industryName: BL;
  archetype: Archetype;
  slotLabel: BL;
}
export const ALL_ROLES: FlatRole[] = INDUSTRIES.flatMap((ind) =>
  ind.roles.map((r) => ({
    ...r,
    industryId: ind.id,
    industryName: ind.name,
    archetype: ind.archetype,
    slotLabel: ind.slots.find((s) => s.id === r.slot)?.label ?? b(r.slot, r.slot),
  }))
);

export { manufacturing, healthcare, investment, gamedev, aiInfra, ecommerce };
