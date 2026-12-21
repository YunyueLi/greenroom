import type { Industry } from "./atlas";

/* ============================================================================
   运转图 · 教育 细分子行业（2026.07 按 07.14 拍板三层架构）
   ----------------------------------------------------------------------------
   四张新图：K12/素质教育（chain，续费回流）、职业培训（chain，就业回流）、
   学前教育（chain）、教育科技/教研（flywheel）。总览与学校教育挂已有 education。
   ============================================================================ */

/* ---- K12 / 素质教育 —— 获客到续费链 ---- */
export const eduK12: Industry = {
  id: "edu-k12",
  name: { zh: "K12 / 素质教育", en: "K12 & enrichment" },
  archetype: "chain",
  tagline: {
    zh: "培训机构靠续费活着：获客引流、试听转化、开班授课、学员服务、续费转介绍；续费率和口碑回流到获客，是这门生意的命脉。",
    en: "A training center lives on renewals: acquire, trial-convert, teach, serve, renew and refer; renewal rate and word-of-mouth loop back into acquisition — the lifeblood of the business.",
  },
  frame: "培训机构运营 · O*NET SOC · 招生-续费闭环",
  scope: { kind: "industry", note: { zh: "行业全景：素质 / 学科培训机构的通例招生-续费链", en: "Industry-wide: the generic enrollment-renewal chain" } },
  loop: { from: "renew", to: "acquire", label: { zh: "续费率与转介绍口碑 → 回流获客", en: "renewal rate & referrals → acquisition" } },
  slots: [
    { id: "acquire", label: { zh: "获客引流", en: "Acquire" }, note: { zh: "线上线下招生引流", en: "online/offline lead generation" } },
    { id: "convert", label: { zh: "试听转化", en: "Convert" }, note: { zh: "试听、咨询与报名", en: "trial, consult, sign-up" } },
    { id: "teach", label: { zh: "开班授课", en: "Teach" }, note: { zh: "教学交付与效果", en: "teaching delivery and outcomes" } },
    { id: "renew", label: { zh: "服务续费", en: "Renew" }, note: { zh: "学员服务、续费与转介绍", en: "service, renewal, referral" } },
  ],
  roles: [
    { id: "k12-market", name: { zh: "招生市场", en: "Enrollment Marketing" }, title: "Marketing Specialist", soc: "13-1161", slot: "acquire", tier: "mid", turns: { zh: "把预算变成有效的到访线索", en: "Budget → qualified leads and visits" }, conf: "medium",
      interview: { screens: { zh: "获客成本和渠道效率", en: "Lead cost and channel efficiency" },
        asks: [{ zh: "获客成本涨了一倍你怎么办", en: "Lead cost doubled — now what" }],
        insider: { zh: "强的人按转化率倒推渠道，弱的人只看线索量", en: "Strong ones judge channels by conversion, weak ones by lead volume" } } },
    { id: "k12-counselor", name: { zh: "课程顾问", en: "Course Counselor" }, title: "Sales Representative", soc: "41-3091", slot: "convert", tier: "junior", turns: { zh: "把试听家长转化成报名", en: "Turns trial parents into sign-ups" }, conf: "high",
      interview: { screens: { zh: "咨询转化和需求挖掘", en: "Consultative conversion and needs discovery" },
        asks: [{ zh: "家长犹豫价格你怎么促成", en: "A parent balks at price — how do you close" }],
        insider: { zh: "强的人讲孩子的问题和方案，弱的人只讲优惠", en: "Strong ones talk the child's needs and the plan, weak ones talk discounts" } } },
    { id: "k12-teacher", name: { zh: "学科与素质老师", en: "Teacher" }, title: "Teacher", soc: "25-3021", slot: "teach", tier: "mid", turns: { zh: "把课上好、把效果做出来", en: "Teaches well and produces results" }, conf: "high",
      interview: { screens: { zh: "教学效果和课堂掌控", en: "Teaching outcomes and classroom control" },
        asks: [{ zh: "学生进步慢家长质疑你怎么办", en: "Slow progress and a doubting parent — now what" }],
        insider: { zh: "强的人的课续报率高，弱的人只讲完知识点", en: "Strong ones keep high re-enrollment, weak ones just cover the syllabus" } } },
    { id: "k12-advisor", name: { zh: "班主任与学管师", en: "Learning Manager" }, title: "Education Coordinator", soc: "25-9031", slot: "renew", tier: "mid", turns: { zh: "把学员服务好、把续费拿下来", en: "Serves students and secures renewals" }, conf: "high",
      interview: { screens: { zh: "学员服务和续费转化", en: "Student service and renewal conversion" },
        asks: [{ zh: "续费季你怎么提前经营", en: "How do you work the renewal season in advance" }],
        insider: { zh: "强的人平时就攒续费理由，弱的人到期才催", en: "Strong ones build the renewal case all term, weak ones push at expiry" } } },
  ],
  handoffs: [
    { from: "k12-market", to: "k12-counselor", gives: { zh: "到访试听的线索", en: "Trial-visit leads" }, src: "JD", conf: "medium" },
    { from: "k12-counselor", to: "k12-teacher", gives: { zh: "报名开班的学员", en: "Enrolled students" }, src: "SIPOC", conf: "high" },
    { from: "k12-teacher", to: "k12-advisor", gives: { zh: "在读学员与学习效果", en: "Active students and their progress" }, src: "manual", conf: "high" },
    { from: "k12-advisor", to: "OUT", gives: { zh: "续费在读的学员", en: "Renewing, enrolled students" }, src: "SIPOC", conf: "high" },
    { from: "k12-advisor", to: "k12-market", gives: { zh: "续费与转介绍口碑回流获客", en: "Renewal & referral reputation to acquisition" }, src: "manual", conf: "high", loop: true },
  ],
  mobility: [
    { from: "k12-counselor", to: "k12-advisor", note: { zh: "顾问转学管", en: "counselor → learning manager" } },
    { from: "k12-teacher", to: "k12-advisor", note: { zh: "老师转学管", en: "teacher → learning manager" } },
    { from: "k12-counselor", to: "k12-market", note: { zh: "顾问转市场招生", en: "counselor → marketing" } },
  ],
};

/* ---- 职业培训 —— 课程到就业链 ---- */
export const eduVocational: Industry = {
  id: "edu-vocational",
  name: { zh: "职业培训", en: "Vocational training" },
  archetype: "chain",
  tagline: {
    zh: "职业培训以就业为出口：课程研发、招生、授课培训、就业服务，一条链跑通；就业率和薪资口碑回流到招生和课程研发。",
    en: "Vocational training aims at jobs: develop courses, recruit, teach, place; employment rate and salary reputation loop back into recruitment and course design.",
  },
  frame: "职业培训运营 · O*NET SOC · 就业闭环",
  scope: { kind: "industry", note: { zh: "行业全景：职业 / 技能培训的通例课程-就业链", en: "Industry-wide: the generic train-to-employ chain" } },
  loop: { from: "employ", to: "recruit", label: { zh: "就业率与薪资口碑 → 回流招生与课程", en: "employment rate & salary reputation → recruitment and courses" } },
  slots: [
    { id: "develop", label: { zh: "课程研发", en: "Develop" }, note: { zh: "对接岗位需求的课程", en: "job-aligned curriculum" } },
    { id: "recruit", label: { zh: "招生", en: "Recruit" }, note: { zh: "招生引流与咨询", en: "recruitment and consulting" } },
    { id: "teach", label: { zh: "授课培训", en: "Teach" }, note: { zh: "技能授课与实训", en: "skill teaching and practice" } },
    { id: "employ", label: { zh: "就业服务", en: "Employ" }, note: { zh: "推荐就业与跟踪", en: "placement and tracking" } },
  ],
  roles: [
    { id: "vct-rd", name: { zh: "课程研发", en: "Curriculum Developer" }, title: "Instructional Coordinator", soc: "25-9031", slot: "develop", tier: "mid", turns: { zh: "把岗位需求做成能就业的课程", en: "Job demand → a curriculum that lands jobs" }, conf: "medium",
      interview: { screens: { zh: "对接产业需求的课程设计", en: "Industry-aligned curriculum design" },
        asks: [{ zh: "课程和企业实际需求脱节你怎么改", en: "The course drifts from what employers need — your fix" }],
        insider: { zh: "强的人拿招聘 JD 反推课程，弱的人照老教材", en: "Strong ones reverse-engineer courses from job posts, weak ones reuse old material" } } },
    { id: "vct-recruit", name: { zh: "招生咨询", en: "Recruitment Counselor" }, title: "Sales Representative", soc: "41-3091", slot: "recruit", tier: "junior", turns: { zh: "把有转行需求的人招进来", en: "Recruits career-changers into programs" }, conf: "high",
      interview: { screens: { zh: "招生转化和真实承诺", en: "Recruitment conversion and honest promises" },
        asks: [{ zh: "学员问包不包就业你怎么答", en: "A student asks if a job is guaranteed — your answer" }],
        insider: { zh: "强的人如实讲就业数据，弱的人夸大承诺", en: "Strong ones cite real placement data, weak ones over-promise" } } },
    { id: "vct-teacher", name: { zh: "培训讲师", en: "Vocational Instructor" }, title: "Vocational Instructor", soc: "25-1194", slot: "teach", tier: "mid", turns: { zh: "把技能教到学员能上岗", en: "Teaches skills until students are job-ready" }, conf: "high",
      interview: { screens: { zh: "实操教学和就业导向", en: "Hands-on teaching and job orientation" },
        asks: [{ zh: "学员基础差你怎么教到能就业", en: "Weak-foundation students — how do you get them job-ready" }],
        insider: { zh: "强的人按岗位标准教，弱的人照 PPT 念", en: "Strong ones teach to the job standard, weak ones read slides" } } },
    { id: "vct-career", name: { zh: "就业指导服务", en: "Career Services" }, title: "Career Counselor", soc: "21-1012", slot: "employ", tier: "mid", turns: { zh: "把学员推荐就业并跟踪", en: "Places students and tracks outcomes" }, conf: "medium",
      interview: { screens: { zh: "企业资源和就业转化", en: "Employer network and placement" },
        asks: [{ zh: "学员迟迟没就业你怎么办", en: "A student can't land a job — now what" }],
        insider: { zh: "强的人平时攒企业资源，弱的人到毕业才找", en: "Strong ones build employer ties all along, weak ones scramble at graduation" } } },
  ],
  handoffs: [
    { from: "vct-rd", to: "vct-recruit", gives: { zh: "对接岗位的课程", en: "Job-aligned courses" }, src: "SIPOC", conf: "medium" },
    { from: "vct-recruit", to: "vct-teacher", gives: { zh: "报名的学员", en: "Enrolled students" }, src: "SIPOC", conf: "high" },
    { from: "vct-teacher", to: "vct-career", gives: { zh: "达到上岗水平的学员", en: "Job-ready graduates" }, src: "manual", conf: "high" },
    { from: "vct-career", to: "OUT", gives: { zh: "成功就业的学员", en: "Placed graduates" }, src: "SIPOC", conf: "medium" },
    { from: "vct-career", to: "vct-recruit", gives: { zh: "就业率与薪资口碑回流招生", en: "Placement & salary reputation to recruitment" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "vct-teacher", to: "vct-rd", note: { zh: "讲师转课程研发", en: "instructor → curriculum" } },
    { from: "vct-recruit", to: "vct-career", note: { zh: "招生转就业服务", en: "recruitment → career services" } },
    { from: "vct-career", to: "vct-rd", note: { zh: "就业懂需求转课程", en: "career services → curriculum" } },
  ],
};

/* ---- 学前教育 —— 招生到家园共育链 ---- */
export const eduPreschool: Industry = {
  id: "edu-preschool",
  name: { zh: "学前教育", en: "Early childhood" },
  archetype: "chain",
  tagline: {
    zh: "幼儿园围着孩子和家长转：招生入园、保育教学、家园共育，口碑和满意度回流到招生；安全和信任是这门生意的底线。",
    en: "A kindergarten revolves around child and parent: enroll, care and teach, co-educate with families; reputation and satisfaction loop into enrollment, and safety and trust are the floor.",
  },
  frame: "学前园所运营 · O*NET SOC · 家园共育",
  scope: { kind: "industry", note: { zh: "行业全景：幼儿园 / 学前机构的通例运营链", en: "Industry-wide: the generic early-childhood operation chain" } },
  loop: { from: "family", to: "enroll", label: { zh: "口碑与满意度 → 回流招生", en: "reputation & satisfaction → enrollment" } },
  slots: [
    { id: "enroll", label: { zh: "招生入园", en: "Enroll" }, note: { zh: "招生、参观与入园", en: "enrollment, tours, admission" } },
    { id: "care", label: { zh: "保育教学", en: "Care & teach" }, note: { zh: "保育、教学与安全", en: "care, teaching, safety" } },
    { id: "family", label: { zh: "家园共育", en: "Family co-edu" }, note: { zh: "家长沟通与满意度", en: "parent communication, satisfaction" } },
  ],
  roles: [
    { id: "pre-principal", name: { zh: "园长", en: "Kindergarten Principal" }, title: "Education Administrator", soc: "11-9031", slot: "enroll", tier: "senior", turns: { zh: "把园所招生、教学与安全统起来", en: "Runs enrollment, teaching, and safety" }, conf: "medium",
      interview: { screens: { zh: "园所管理和安全底线", en: "School management and the safety floor" },
        asks: [{ zh: "安全事故隐患你怎么防", en: "How do you prevent safety incidents" }],
        insider: { zh: "强的人把安全做成制度，弱的人靠盯人", en: "Strong ones systemize safety, weak ones rely on watching" } } },
    { id: "pre-teacher", name: { zh: "幼师", en: "Preschool Teacher" }, title: "Preschool Teacher", soc: "25-2011", slot: "care", tier: "mid", turns: { zh: "把孩子保育好、教学好", en: "Cares for and teaches the children well" }, conf: "high",
      interview: { screens: { zh: "保教能力和爱心耐心", en: "Care-and-teach skill, patience, warmth" },
        asks: [{ zh: "孩子哭闹不配合你怎么带", en: "A child won't settle — how do you handle it" }],
        insider: { zh: "强的人把每个孩子的特点记在心里，弱的人一刀切", en: "Strong ones know each child's traits, weak ones treat all alike" } } },
    { id: "pre-nurse", name: { zh: "保育员与保健", en: "Childcare & Health" }, title: "Childcare Worker", soc: "39-9011", slot: "care", tier: "junior", support: true, turns: { zh: "把孩子的生活照护和健康守好", en: "Guards children's daily care and health" }, conf: "high",
      interview: { screens: { zh: "生活照护和卫生保健", en: "Daily care and health" },
        asks: [{ zh: "传染病预防你怎么做", en: "How do you prevent infectious disease" }],
        insider: { zh: "强的人把卫生消毒做成习惯，弱的人应付检查", en: "Strong ones make hygiene routine, weak ones do it for inspections" } } },
    { id: "pre-family", name: { zh: "家长沟通与园务", en: "Family Liaison" }, title: "Education Coordinator", soc: "25-9031", slot: "family", tier: "mid", turns: { zh: "把家长关系和满意度经营好", en: "Cultivates parent relationships and satisfaction" }, conf: "medium",
      interview: { screens: { zh: "家长沟通和满意度经营", en: "Parent communication and satisfaction" },
        asks: [{ zh: "家长投诉你怎么处理", en: "A parent complaint — your handling" }],
        insider: { zh: "强的人日常就沟通不藏事，弱的人出事才解释", en: "Strong ones communicate daily and hide nothing, weak ones explain only after trouble" } } },
  ],
  handoffs: [
    { from: "pre-principal", to: "pre-teacher", gives: { zh: "入园的孩子与班级", en: "Enrolled children and classes" }, src: "SIPOC", conf: "medium" },
    { from: "pre-nurse", to: "pre-teacher", gives: { zh: "生活照护与健康保障", en: "Daily care and health support" }, src: "ONET", conf: "high" },
    { from: "pre-teacher", to: "pre-family", gives: { zh: "孩子在园的表现", en: "Each child's progress" }, src: "manual", conf: "high" },
    { from: "pre-family", to: "OUT", gives: { zh: "满意的家长与孩子", en: "Satisfied parents and children" }, src: "SIPOC", conf: "medium" },
    { from: "pre-family", to: "pre-principal", gives: { zh: "口碑与满意度回流招生", en: "Reputation & satisfaction to enrollment" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "pre-nurse", to: "pre-teacher", note: { zh: "保育员考证转幼师", en: "childcare → preschool teacher" } },
    { from: "pre-teacher", to: "pre-principal", note: { zh: "幼师晋升园长", en: "teacher → principal" } },
    { from: "pre-teacher", to: "pre-family", note: { zh: "幼师转家长沟通园务", en: "teacher → family liaison" } },
  ],
};

/* ---- 教育科技 / 教研 —— 内容产品数据飞轮 ---- */
export const eduTech: Industry = {
  id: "edu-tech",
  name: { zh: "教育科技 / 教研", en: "EdTech & curriculum" },
  archetype: "flywheel",
  tagline: {
    zh: "教育科技靠数据滚起来：教研做出好内容、产品化成学习工具、投放获客、学习数据回来反哺教研，学得好、口碑好、拉来更多用户。教研与数据是这门生意的飞轮。",
    en: "EdTech compounds on data: pedagogy makes good content, product turns it into tools, growth acquires users, learning data feeds pedagogy; better outcomes bring more users. Curriculum and data are the flywheel.",
  },
  frame: "教育科技闭环 · O*NET SOC · 学习数据回流",
  scope: { kind: "industry", note: { zh: "行业全景：教育科技公司「内容-产品-数据」的通例闭环", en: "Industry-wide: the generic content-product-data loop" } },
  keystone: { zh: "学习效果与续费", en: "Learning outcomes & renewal" },
  loop: { from: "data", to: "content", label: { zh: "学习数据与效果 → 反哺教研内容", en: "learning data & outcomes → curriculum" } },
  slots: [
    { id: "content", label: { zh: "教研内容", en: "Content" }, note: { zh: "课程体系与教研", en: "curriculum and pedagogy" } },
    { id: "product", label: { zh: "产品化", en: "Productize" }, note: { zh: "学习产品与工具", en: "learning products and tools" } },
    { id: "acquire", label: { zh: "获客投放", en: "Acquire" }, note: { zh: "运营、投放与增长", en: "ops, ads, growth" } },
    { id: "data", label: { zh: "学习数据", en: "Data" }, note: { zh: "学习行为与效果分析", en: "learning behavior and outcomes" } },
  ],
  roles: [
    { id: "edt-rd", name: { zh: "教研与内容", en: "Curriculum Designer" }, title: "Instructional Coordinator", soc: "25-9031", slot: "content", tier: "mid", turns: { zh: "把教学法做成可产品化的内容", en: "Pedagogy → productizable content" }, conf: "medium",
      interview: { screens: { zh: "教研深度和产品意识", en: "Pedagogical depth and product sense" },
        asks: [{ zh: "内容怎么设计才能被数据衡量", en: "How do you design content so data can measure it" }],
        insider: { zh: "强的人把学习目标拆成可埋点的步骤，弱的人只写教案", en: "Strong ones break goals into trackable steps, weak ones just write lesson plans" } } },
    { id: "edt-pm", name: { zh: "教育产品经理", en: "Education PM" }, title: "Product Manager", slot: "product", tier: "mid", emerging: true, turns: { zh: "把教研内容做成学习产品", en: "Curriculum → a learning product" }, conf: "medium",
      interview: { screens: { zh: "学习产品设计和效果导向", en: "Learning-product design and outcome focus" },
        asks: [{ zh: "用户活跃但学不会你怎么办", en: "Active users who don't learn — now what" }],
        insider: { zh: "强的人盯学习效果不只活跃，弱的人只做留存", en: "Strong ones watch learning outcomes not just DAU, weak ones only retention" } } },
    { id: "edt-growth", name: { zh: "教育运营与投放", en: "Growth & Ops" }, title: "Growth Manager", slot: "acquire", tier: "mid", emerging: true, turns: { zh: "把产品投放获客并转化", en: "Acquires and converts users" }, conf: "medium",
      interview: { screens: { zh: "获客效率和转化留存", en: "Acquisition efficiency and conversion" },
        asks: [{ zh: "投放能进人但转化差你怎么调", en: "Ads bring users but conversion is weak — how do you adjust" }],
        insider: { zh: "强的人按 LTV 定获客上限，弱的人只冲量", en: "Strong ones cap acquisition by LTV, weak ones chase volume" } } },
    { id: "edt-data", name: { zh: "学习数据分析", en: "Learning Data Analyst" }, title: "Data Analyst", soc: "15-2051", slot: "data", tier: "mid", turns: { zh: "把学习行为分析成教研依据", en: "Learning behavior → evidence for pedagogy" }, conf: "medium",
      interview: { screens: { zh: "从数据里看学习效果", en: "Reads learning outcomes from data" },
        asks: [{ zh: "怎么判断一个知识点讲得好不好", en: "How do you tell if a lesson taught well" }],
        insider: { zh: "强的人把数据结论落成内容改版，弱的人只出报表", en: "Strong ones turn findings into content revisions, weak ones just report" } } },
  ],
  handoffs: [
    { from: "edt-rd", to: "edt-pm", gives: { zh: "结构化的教研内容", en: "Structured curriculum content" }, src: "SIPOC", conf: "medium" },
    { from: "edt-pm", to: "edt-growth", gives: { zh: "上线的学习产品", en: "A live learning product" }, src: "SIPOC", conf: "medium" },
    { from: "edt-growth", to: "edt-data", gives: { zh: "获客用户与行为数据", en: "Acquired users and behavior data" }, src: "manual", conf: "medium" },
    { from: "edt-data", to: "edt-rd", gives: { zh: "学习效果数据反哺教研", en: "Learning-outcome data to curriculum" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "edt-data", to: "edt-pm", note: { zh: "数据转产品", en: "data → product" } },
    { from: "edt-rd", to: "edt-pm", note: { zh: "教研转产品", en: "curriculum → product" } },
    { from: "edt-growth", to: "edt-pm", note: { zh: "运营转产品", en: "growth → product" } },
  ],
};
