/* ============================================================================
   生活服务补充 · 医美与消费医疗 / 养老与康养 / 心理健康
   ----------------------------------------------------------------------------
   2026.07.31 覆盖度审计的三个整块缺口。原目录只有「医疗健康 / 医院」一条公立医院
   线，把医美、口腔、眼科视光、体检这一整片自费消费医疗压成了零；「养老」二字只在
   公共服务里作为一个社会服务岗出现过一次，机构院长、照护师、长护险评估师无处可去；
   心理健康则整个挤在 hc-psych 一个席位里，咨询师、督导、EAP 顾问、测评研发全没有
   对口去向。这三个行业的咨询师岗高薪高流动、面试问题高度结构化，正是本产品的典型
   用户，所以单独立行业而不是继续折叠。

   数据口径：BOSS 直聘 / 猎聘 / 58 同城 的真实在招岗位名为主源，行业锚 国标
   GB/T 4754-2017，职责一句话按真实职责写，不套模板。
   暂无运转图：这三个行业还没画 atlas.ts 里的运转图，所以不给 mapId——界面会只出
   目录视图，不出运转图切换器（见 atlas-explore 的 flowAvail 判断），不会报错也不
   留空白。运转图与面试情报随后补。
   ============================================================================ */

import { b, F, R, type CatIndustry } from "./roles-kit";

/* ---- ① 医美与消费医疗 —— 自费端的诊疗 + 转化双轨 ---- */
const aestheticMed: CatIndustry = {
  id: "aesthetic-med",
  name: b("医美与消费医疗", "Aesthetics & Consumer Health"),
  sector: "life",
  gist: b("医美、口腔、眼科视光与体检的诊疗和经营", "Aesthetics, dental, eye care and health screening — care and business"),
  online: 1,
  mapId: "aesthetic-med",
  foldedInto: "pharma-cat",
  families: [
    F("aes-clinical", b("诊疗", "Clinical"), b("面诊、手术、注射与术后护理的执行", "Consults, surgery, injectables, post-op care")),
    F("aes-consult", b("咨询与转化", "Consultation & conversion"), b("把询单变成到院面诊和签单成交", "Turns leads into visits and signed treatments")),
    F("aes-ops", b("机构运营", "Clinic operations"), b("排班、耗材成本与全院业绩", "Scheduling, supply cost, clinic performance")),
    F("aes-mktg", b("市场与投放", "Marketing & growth"), b("平台投放、渠道合作与老客复购", "Platform ads, channel partners, repeat customers")),
    F("aes-dental", b("口腔", "Dental"), b("正畸、种植、修复的诊疗与门诊经营", "Ortho, implants, prosthodontics, clinic business")),
    F("aes-eye", b("眼科与视光", "Ophthalmology & optometry"), b("屈光手术、验光配镜与近视管理", "Refractive surgery, optometry, myopia control")),
    F("aes-checkup", b("体检与健康管理机构", "Health screening"), b("团检获客、检中执行与检后随访", "Group sales, exam delivery, follow-up")),
  ],
  roles: [
    // 诊疗
    R("aes-plastic", b("整形外科医生", "Plastic Surgeon"), "aes-clinical", b("面诊设计手术方案并主刀，负责术中与术后安全", "Plans and performs surgery; owns intra- and post-op safety"), ["整形医生", "整形外科医师", "医美医生", "美容外科", "主诊医师", "双眼皮医生"], { track: "health" }),
    R("aes-derm", b("皮肤科与激光治疗医师", "Dermatology & Laser Physician"), "aes-clinical", b("操作激光光电做皮肤治疗，处理术后红肿与色沉", "Runs laser and energy-based skin treatments, manages reactions"), ["激光医生", "光电医生", "皮肤科医师", "医美皮肤科", "皮肤美容医师", "光电治疗师"], { track: "health" }),
    R("aes-injector", b("注射治疗师", "Injectables Practitioner"), "aes-clinical", b("做玻尿酸、肉毒素注射，定层次剂量与面部设计", "Delivers filler and botulinum injections, plans depth and dose"), ["注射医生", "微整医生", "玻尿酸注射", "肉毒素注射", "微整形医师", "注射美容"], { track: "health" }),
    R("aes-nurse", b("医美护士", "Aesthetic Nurse"), "aes-clinical", b("术前准备、手术台上配合，术后换药与随访", "Preps patients, assists in theatre, dresses wounds, follows up"), ["整形外科护士", "医美护理", "手术室护士", "巡回护士", "美容护士"], { track: "health" }),
    R("aes-skincare", b("皮肤管理师", "Skin Care Therapist"), "aes-clinical", b("做清洁、导入、面部护理等非侵入项目并教家护", "Runs non-invasive facials and coaches home care"), ["皮肤管理", "美容师", "面部护理师", "皮肤护理师", "皮管师"], {}),
    // 咨询与转化
    R("aes-consultant", b("医美咨询师（面咨）", "Aesthetic Consultant"), "aes-consult", b("接待到院客人，讲方案报价并促成当天成交", "Meets walk-ins, presents plans and prices, closes on the day"), ["面咨", "医美咨询", "现场咨询师", "医美顾问", "美学顾问", "面诊咨询"], { hot: true }),
    R("aes-netconsult", b("网电咨询", "Online & Phone Consultant"), "aes-consult", b("接线上咨询和来电，把询单约成到院面诊", "Handles chats and calls, books leads into clinic visits"), ["网咨", "网络咨询师", "电话咨询师", "在线咨询师", "网电咨询专员", "线上咨询"], { hot: true }),
    // 机构运营
    R("aes-opsmgr", b("机构运营经理", "Clinic Operations Manager"), "aes-ops", b("排医生班次、管耗材成本，盯到院转化与客单价", "Runs doctor scheduling and supply cost, watches conversion and ticket size"), ["医美运营经理", "门店运营经理", "医美运营主管", "医美机构运营", "客服部主管"], { track: "mgmt" }),
    R("aes-dean", b("医美院长", "Clinic Managing Director"), "aes-ops", b("管全院营收、医生团队与执业合规，对利润负责", "Owns clinic revenue, the medical team, licensing compliance and profit"), ["医美机构院长", "院长", "门店院长", "医美总经理", "医美机构负责人"], { track: "mgmt" }),
    // 市场与投放
    R("aes-channel", b("渠道拓展", "Channel Development"), "aes-mktg", b("签美容院、工作室等渠道带客到院，结算分成", "Signs salon and studio partners, brings clients, settles commission"), ["渠道医美", "医美渠道", "异业合作", "美容院渠道", "渠道拓展经理", "渠道专员"], {}),
    R("aes-ad", b("投放与市场推广", "Media Buying & Marketing"), "aes-mktg", b("在新氧、抖音、搜索上买量，按到院成本核算效果", "Buys traffic on Soyoung, Douyin and search; measures cost per visit"), ["医美投放", "信息流投放", "sem", "新媒体推广", "医美市场", "线上推广"], { hot: true }),
    R("aes-private", b("私域与复购运营", "CRM & Retention"), "aes-mktg", b("经营老客社群和企微，做回访、活动与二次消费", "Runs member communities and WeCom, drives repeat spend"), ["私域运营", "医美私域", "客户关系维护", "复购运营", "社群运营", "老客运营"], { alsoIn: ["aes-ops"] }),
    // 口腔
    R("aes-dentist", b("口腔医生（正畸、种植、修复）", "Dentist"), "aes-dental", b("出治疗方案并完成正畸、种植、冠桥修复的临床操作", "Plans and performs ortho, implant and prosthodontic treatment"), ["牙医", "正畸医生", "种植牙医生", "口腔修复医生", "口腔全科医生", "口腔医师"], { track: "health" }),
    R("aes-dental-consult", b("口腔咨询师", "Dental Treatment Coordinator"), "aes-dental", b("向患者讲方案和费用，跟单到缴费与按期复诊", "Explains treatment and cost, follows through to payment and recall"), ["口腔咨询", "牙科咨询师", "治疗协调员", "口腔顾问", "口腔销售"], { hot: true }),
    R("aes-dental-nurse", b("四手护士", "Dental Assistant"), "aes-dental", b("椅旁四手配合、器械消毒与椅位周转", "Four-handed chairside assist, sterilization, chair turnover"), ["口腔护士", "牙科助理", "四手操作", "口腔医助", "口腔助理", "椅旁助手"], { track: "health" }),
    R("aes-dental-mgr", b("门诊经理", "Clinic Manager"), "aes-dental", b("管门诊业绩、椅位效率与医患投诉，带咨询护理团队", "Owns clinic revenue, chair utilization, complaints and the team"), ["口腔门诊经理", "诊所经理", "口腔门店经理", "运营院长", "门诊主任"], { track: "mgmt" }),
    // 眼科与视光
    R("aes-ophthal", b("眼科医生", "Ophthalmologist"), "aes-eye", b("看眼病并做屈光、白内障手术，术前定手术方案", "Treats eye disease, performs refractive and cataract surgery"), ["眼科医师", "屈光手术医生", "白内障医生", "眼科大夫", "视光医师"], { track: "health" }),
    R("aes-optom", b("验光师", "Optometrist"), "aes-eye", b("做视力检查与医学验光，出配镜和近视控制方案", "Runs eye exams and refraction, prescribes lenses and myopia control"), ["视光师", "眼镜验光员", "医学验光师", "眼镜店验光", "验光配镜", "视光顾问"], { track: "health" }),
    R("aes-eye-nurse", b("眼科护士", "Ophthalmic Nurse"), "aes-eye", b("配合术前检查、手术室护理与术后滴药宣教", "Preps exams, assists in theatre, teaches post-op eye drops"), ["眼科护理", "眼科手术护士", "屈光手术护士", "眼科医助"], { track: "health" }),
    R("aes-optical-mgr", b("视光中心店长", "Optical Store Manager"), "aes-eye", b("管门店业绩、验光配镜流程与镜片库存，带店员出单", "Runs store sales, the exam-to-glasses flow, stock and staff"), ["眼镜店店长", "视光中心负责人", "眼镜店负责人", "配镜中心店长", "眼镜店经理"], { track: "mgmt" }),
    // 体检与健康管理机构
    R("aes-checkup-ops", b("体检中心运营", "Screening Center Operations"), "aes-checkup", b("排检前流程与人流动线，控体检人次和报告时效", "Plans exam flow and throughput, watches volume and report turnaround"), ["体检运营", "体检中心运营主管", "健康体检运营", "体检流程管理", "分诊导检"], {}),
    R("aes-group-sales", b("团检销售", "Corporate Screening Sales"), "aes-checkup", b("谈企业和单位的团体体检合同，定套餐与价格", "Wins corporate screening contracts, sets packages and pricing"), ["团检顾问", "体检销售", "企业客户经理", "健康体检销售", "团检业务", "大客户销售"], {}),
    R("aes-chief-physician", b("主检医师", "Chief Examining Physician"), "aes-checkup", b("汇总各科结果出总检结论，把阳性发现分诊到复查", "Consolidates results into a final report and triages positive findings"), ["总检医师", "体检医师", "内科体检医生", "主检大夫", "体检报告审核"], { track: "health" }),
    R("aes-checkup-cs", b("检前检后客服", "Screening Client Service"), "aes-checkup", b("检前预约提醒，检后解读报告并约复查", "Books and reminds before the exam, explains reports and books follow-ups"), ["体检客服", "报告解读客服", "检后随访", "体检预约客服", "体检回访"], {}),
  ],
};

/* ---- ③ 心理健康 —— 咨询、精神诊疗、测评与企业校园服务 ---- */
const mentalHealth: CatIndustry = {
  id: "mental-health",
  name: b("心理健康", "Mental Health"),
  sector: "life",
  gist: b("心理咨询、精神诊疗、测评研发与企业校园服务", "Counseling, psychiatry, assessment R&D, workplace and campus services"),
  online: 2,
  mapId: "mental-health",
  foldedInto: "pharma-cat",
  families: [
    F("mnt-clinical", b("临床与咨询", "Clinical & counseling"), b("一对一咨询、精神科诊疗与危机处置", "One-on-one counseling, psychiatry, crisis response")),
    F("mnt-ops", b("机构与平台运营", "Practice & platform ops"), b("预约排期、咨询师管理与平台内容", "Booking, counselor management, platform content")),
    F("mnt-rd", b("测评与研发", "Assessment & content R&D"), b("测评工具、课程与培训内容的研发", "Assessment tools, courses, training content")),
    F("mnt-corp", b("企业与校园服务", "Workplace & campus"), b("驻企 EAP 与学校心理健康服务", "On-site EAP and school mental-health services")),
  ],
  roles: [
    // 临床与咨询
    R("mnt-counselor", b("心理咨询师", "Counselor"), "mnt-clinical", b("接个体来访做每周一次的谈话咨询并写个案记录", "Sees clients weekly for talk therapy and keeps case notes"), ["心理咨询师", "二级心理咨询师", "三级心理咨询师", "沙盘", "认知行为治疗", "个体咨询", "心理顾问"], { track: "health", hot: true }),
    R("mnt-therapist", b("心理治疗师", "Psychotherapist"), "mnt-clinical", b("在医院心理科做心理治疗，配合精神科的用药方案", "Delivers psychotherapy in hospital alongside medication plans"), ["心理治疗", "医院心理科", "精神卫生中心治疗师", "团体治疗师", "心理治疗技师"], { track: "health" }),
    R("mnt-psychiatrist", b("精神科医生", "Psychiatrist"), "mnt-clinical", b("门诊做诊断和开药，管住院病人的治疗方案", "Diagnoses and prescribes in clinic, manages inpatient treatment"), ["精神科医师", "精神心理科医生", "心理科医生", "精神卫生医师", "精神科大夫"], { track: "health" }),
    R("mnt-psynurse", b("精神科护士", "Psychiatric Nurse"), "mnt-clinical", b("看护住院病人、盯服药到口，处理冲动与自伤风险", "Watches inpatients, ensures meds are taken, manages self-harm risk"), ["精神病院护士", "精神卫生护士", "心理科护士", "封闭病房护士", "精神专科护士"], { track: "health" }),
    R("mnt-child", b("儿童青少年心理咨询", "Child & Adolescent Counselor"), "mnt-clinical", b("处理学生厌学、情绪与家庭关系，同时做家长工作", "Works with students on school refusal, mood and family, plus parent sessions"), ["青少年心理咨询师", "儿童心理咨询", "游戏治疗师", "亲子咨询师", "厌学休学咨询", "家庭治疗师"], { track: "health", hot: true }),
    R("mnt-supervisor", b("督导师", "Clinical Supervisor"), "mnt-clinical", b("带咨询师看个案，点出技术与反移情问题并把关伦理", "Reviews cases with counselors, flags technique, transference and ethics"), ["心理督导", "个案督导", "团体督导", "督导老师", "咨询督导"], { track: "health" }),
    R("mnt-crisis", b("危机干预", "Crisis Intervention"), "mnt-clinical", b("接自杀风险来电和现场，评估风险并转介住院或警方", "Takes suicide-risk calls and scenes, assesses risk, refers on"), ["心理援助热线", "危机干预热线", "自杀干预", "热线接线员", "心理热线咨询师", "危机干预师"], {}),
    R("mnt-psyrehab", b("精神康复与社区心理服务", "Psychosocial Rehabilitation"), "mnt-clinical", b("带康复者做技能训练和社区融入，跟随访与用药依从", "Runs skills training and reintegration, tracks follow-up and adherence"), ["精神康复师", "社区精神卫生", "康复辅导员", "社区心理服务", "严重精神障碍管理"], {}),
    // 机构与平台运营
    R("mnt-centermgr", b("心理咨询中心主管", "Practice Manager"), "mnt-ops", b("管咨询室排期、咨询师团队与机构收入，盯伦理合规", "Runs room scheduling, the counselor team, revenue and ethics compliance"), ["心理机构负责人", "咨询中心主管", "心理中心经理", "心理服务中心负责人", "心理机构主管"], { track: "mgmt" }),
    R("mnt-assistant", b("咨询助理与预约客服", "Intake Coordinator"), "mnt-ops", b("接来访初诉求，配咨询师、排咨询时段并收费", "Handles intake, matches counselors, schedules sessions and collects fees"), ["心理咨询助理", "预约客服", "来访接待", "咨询预约", "个案助理", "接待咨询师"], {}),
    R("mnt-advisor", b("心理课程顾问", "Course Advisor"), "mnt-ops", b("向想入行的人介绍培训课程，跟进报名与续费", "Sells training programs to aspiring counselors, follows enrollment and renewal"), ["心理咨询顾问", "课程顾问", "心理课程销售", "心理培训销售", "心理咨询师培训顾问"], { hot: true }),
    R("mnt-counselorops", b("咨询师运营", "Counselor Network Ops"), "mnt-ops", b("招募筛选平台咨询师，审资质、排接单量并管口碑", "Recruits and vets platform counselors, manages credentials and ratings"), ["咨询师招募", "师资运营", "咨询师管理", "专家运营", "咨询师供给运营"], {}),
    R("mnt-content", b("心理平台内容运营", "Platform Content Ops"), "mnt-ops", b("定科普文章和短视频选题，把内容变成咨询预约", "Plans articles and short videos that convert into bookings"), ["心理内容运营", "心理科普运营", "心理新媒体运营", "心理公众号运营", "心理内容策划"], {}),
    // 测评与研发
    R("mnt-assess", b("心理测评研发", "Assessment Developer"), "mnt-rd", b("编题、跑信效度分析，把量表做成可用的测评产品", "Writes items, runs reliability and validity, ships assessment products"), ["心理测评", "量表研发", "心理测量", "测评产品研发", "心理测评师", "题库研发"], {}),
    R("mnt-trainer", b("心理培训讲师", "Training Facilitator"), "mnt-rd", b("讲咨询技术和科普课程，带工作坊与体验小组", "Teaches counseling skills and public courses, runs workshops and groups"), ["心理讲师", "心理培训师", "工作坊带领者", "心理科普讲师", "心理课程研发"], {}),
    // 企业与校园服务
    R("mnt-eap", b("企业员工帮助计划（EAP）顾问", "EAP Consultant"), "mnt-corp", b("给客户企业做员工咨询、讲座和危机处理并出年度报告", "Delivers employee counseling, talks and crisis support for client firms"), ["eap顾问", "eap咨询师", "员工帮助计划", "驻场心理顾问", "组织心理顾问", "eap项目经理"], { hot: true }),
    R("mnt-school", b("学校心理教师", "School Counselor"), "mnt-corp", b("上心理健康课、做全校普测与个别辅导，处理危机上报", "Teaches wellbeing classes, screens students, counsels, escalates crises"), ["心理健康教师", "中小学心理老师", "高校心理老师", "心理教师", "专职心理老师", "德育心理教师"], { track: "edu" }),
  ],
};

export const NEW_INDUSTRIES_CAREMED: CatIndustry[] = [aestheticMed, mentalHealth];
