/* ============================================================================
   Atlas crosswalk — 目录岗位族 → 运转图环节 的显式对照桥
   ----------------------------------------------------------------------------
   两套数据（roles.ts 目录 / atlas.ts 运转图）过去靠 SOC + 名字模糊匹配相连，
   377 个目录岗位里只有 60 个能对上。这张表把它换成显式映射：每个目录岗位族
   （catalog family）指定它在本行业运转图里的归属环节（atlas slot）。个别岗位
   与本族其他岗位不在同一环节时，用 ROLE_SLOT 覆盖。

   · 键按「目录行业 id」隔离 —— design / data 这类族名与环节名会跨行业重名。
   · 有了它，运转图任一环节都能列出「这个环节的岗位」，目录任一岗位也能稳定
     跳进运转图找到自己的位置；不再靠猜。
   · 大三（互联网 internet / 金融 finance / 游戏 game）映射到各自重画后的原生
     环节，见文件末尾。
   ============================================================================ */

/** 目录行业 id → { 岗位族 id → 运转图环节(slot) id } */
export const FAMILY_SLOT: Record<string, Record<string, string>> = {
  /* ---- 2026.08.03 补：二十个新细分行业的岗位族落到各自运转图的环节 ----
     不写这张表，这批岗位在作战室里能看到行业图、但落不到任何环节，
     上下游与面试情报全取不到。 */
  aviation: { "avi-flight": "airborne", "avi-maint": "ready", "avi-ops": "plan", "avi-ground": "turnaround", "avi-freight": "turnaround", "avi-sq": "arrival", "avi-ga": "airborne" },
  shipping: { "ship-deck": "deck", "ship-engine": "engine", "ship-mgmt": "shore", "ship-port": "port", "ship-agency": "book", "ship-marine-adm": "qa" },
  mining: { "min-geo": "explore", "min-mine": "extract", "min-proc": "process", "min-em": "extract", "min-safe": "extract", "min-surv": "design" },
  metallurgy: { "met-coke": "prep", "met-iron": "iron", "met-nf": "steel", "met-cast": "cast", "met-roll": "roll", "met-matl": "finish", "met-ref": "prep" },
  "utilities-supply": { "uti-gas": "network", "uti-heat": "plant", "uti-water": "plant", "uti-net": "network", "uti-cs": "service" },
  "aerospace-defense": { "asd-space": "overall", "asd-gnc": "gnc", "asd-tt": "elec", "asd-radar": "elec", "asd-weapon": "struct", "asd-uav": "overall", "asd-qa": "qa" },
  tooling: { "tol-design": "design", "tol-make": "machine", "tol-forming": "produce", "tol-cnc": "machine", "tol-sheet": "machine", "tol-proto": "tryout", "tol-pm": "produce" },
  textile: { "tex-spin": "spin", "tex-dye": "dye", "tex-fabric": "fabric", "tex-pattern": "pattern", "tex-prod": "sew", "tex-test": "fabric" },
  "paper-print": { "pap-pulp": "pulp", "pap-board": "board", "pap-pkg": "design", "pap-print": "press", "pap-post": "post", "pap-qa": "post" },
  furniture: { "fur-design": "measure", "fur-custom": "measure", "fur-panel": "make", "fur-soft": "make", "fur-finish": "finish", "fur-prod": "finish", "fur-light": "make" },
  "aesthetic-med": { "aes-clinical": "treat", "aes-consult": "lead", "aes-ops": "retention", "aes-mktg": "traffic", "aes-dental": "treat", "aes-eye": "treat", "aes-checkup": "visit" },
  "mental-health": { "mnt-clinical": "session", "mnt-ops": "intake", "mnt-rd": "assess", "mnt-corp": "match" },
  pet: { "pet-med": "treat", "pet-food": "exam", "pet-retail": "groom", "pet-train": "recheck" },
  leisure: { "lei-scenic": "experience", "lei-agency": "product", "lei-stay": "arrive", "lei-cinema": "book", "lei-venue": "experience" },
  /* ---- 大三：映射到重画后的全职能价值链原生环节 ---------------------------- */
  internet: {
    product: "product",
    design: "design",
    eng: "build",
    algo: "intel",
    data: "intel",
    ops: "operate",
    mktg: "growth",
    sales: "commercial",
    corp: "platform",
    pmo: "platform",
    /* ---- 2026.07.31 覆盖度审计新增的族 ----
       不加这几行，这些岗位在作战室里能看到行业图、但落不到任何环节，
       上下游与面试情报全取不到。 */
    service: "operate",
    trust: "operate",
    admin: "platform",
    entit: "platform",
    pubaff: "platform",
    devrel: "growth",
  },
  game: {
    "game-design": "design",
    "game-art": "art",
    "game-eng": "code",
    "game-audio": "audio",
    "game-pub": "publish",
    "game-pm": "build",
    "game-qa": "qa",
  },
  finance: {
    /* 2026.07.31 新增三族：银行运营与线上渠道归风控合规与运营那一环（清算、账务、
       消保都在这一层），机构科技与券商中后台同理走中后台。 */
    "bank-ops": "control",
    "fin-instech": "control",
    "sec-mid": "control",
    "bank-retail": "distribute",
    "sec-wealth": "distribute",
    "bank-corp": "originate",
    "sec-ibd": "originate",
    "sec-research": "research",
    "buy-side": "invest",
    quant: "invest",
    "bank-markets": "trade",
    insurance: "underwrite",
    fintech: "originate",
    "fin-ops": "control",
    accounting: "assure",
  },

  /* ---- 其余行业：目录粗族 → 现有运转图环节（图不动） --------------------- */
  /* 数据标注与模型安全都在工具链那一层：前者产训练数据，后者做评测与拦截。 */
  "ai-infra": { "aii-research": "l3-model", "aii-eng": "l4-tools", "aii-app": "l5-app", "aii-anno": "l4-tools", "aii-safety": "l4-tools" },
  cloud: { "cld-dev": "l3-paas", "cld-sre": "l2-iaas", "cld-sa": "l5-solution" },
  enterprise: { "ent-solution": "onboard", "ent-delivery": "onboard", "ent-success": "adopt" },
  /* 电子/通信/半导体：目录岗跳「总览=电子信息产业链」图（electronics）的环节；
     运营商分层图（telecom）的名册走 MAP_ROSTER.telecom（见下）。 */
  /* 终端互联网服务、智能家居平台、运营商增值业务都归「网络运营与服务」那一环——
     它们卖的是跑在设备之上的服务，不是设备本身。 */
  /* 这一行填的必须是 telecom 这张图（运营商分层：接入网、核心网、支撑系统、业务与
     服务）的环节 id。原来填的是 electronics 那张产业链图的 id，而作战室解析岗位时
     用的是行业 id 对应的图，于是 66 个岗位落不到任何环节、上下游与情报全取不到。 */
  telecom: { "tel-hw": "l1-access", "tel-rd": "l2-core", "tel-mfg": "l1-access", "tel-net": "l3-oss", "tel-svc": "l4-service", "tel-iot": "l4-service", "tel-mgmt": "l3-oss", "tel-inet": "l4-service", "tel-iotp": "l4-service", "tel-carrier": "l4-service" },
  "prof-services": { "consult-strategy": "scope", "consult-tech": "impl", "consult-ops": "deliver", "ps-acct": "deliver", "ps-tic": "deliver" },
  fintech: { "fte-pay": "f1-rails", "fte-risk": "f3-risk", "fte-eng": "f4-api" },
  insurance: { "ins-actuarial": "pricing", "ins-uw": "underwriting", "ins-channel": "distribution", "ins-health": "pricing" },
  legal: { "law-litigation": "advocacy", "law-corporate": "draft", "law-compliance": "research" },
  adtech: { "ad-creative": "creative", "ad-account": "account", "ad-media": "media", "ad-pr": "strategy" },
  /* 传媒总览改挂 media-overview(策划/制作/分发/变现);各细分轨名册走 MAP_ROSTER。 */
  "media-cat": { "media-content": "produce", "media-video": "produce", "media-talent": "monetize", "media-news": "plan", "media-sports": "distribute", "media-ent": "monetize", "media-stage": "produce", "media-esports": "distribute", "media-pub": "plan", "media-photo": "produce" },
  /* 同上：consumer 这张图的环节是洞察、开发、供应、品牌、渠道、零售、复购，原来填的
     traffic / convert / fulfill / select / optimize 一个都不存在。 */
  "consumer-cat": { "cons-brand": "brand", "cons-sales": "channel", "cons-scm": "source", "cons-rd": "develop", "cons-design": "develop", "cons-retail": "retail", "cons-mgmt": "insight" },
  retail: { "ret-store": "sell", "ret-merch": "select", "ret-digital": "data" },
  hospitality: { "hos-ops": "serve", "hos-platform": "book", "hos-fnb": "serve", "hos-store": "serve", "hos-chain": "arrive" },
  trade: { "trd-foreign": "dev", "trd-sourcing": "source", "trd-ops": "ship" },
  /* 医药大目录跳「总览=医药产业链」图（pharma-overview）的环节；各细分轨名册走
     MAP_ROSTER（见下）。 */
  "pharma-cat": { "pharma-commercial": "commercial", "pharma-rd": "clinical", "pharma-reg": "register", "pharma-device": "research", "pharma-mfg": "register", "pharma-digital": "clinical" },
  healthcare: { "hc-clinical": "treat", "hc-tech": "diagnose", "hc-ops": "intake", "hc-private": "intake", "hc-rehab": "nursing" },
  manufacturing: { "mfg-rd": "design", "mfg-prod": "make", "mfg-scm": "source", "mfg-material": "design", "mfg-market": "deliver", "mfg-aero": "make", "mfg-auto": "make", "mfg-mgmt": "make", "mfg-surface": "make", "mfg-ship": "make" },
  semiconductor: { "semi-design": "rtl", "semi-fab": "fab", "semi-app": "test" },
  automotive: { "auto-smart": "electrical", "auto-veh": "powertrain", "auto-body": "chassis", "auto-mfg": "build", "auto-scm": "build", "auto-quality": "qa", "auto-market": "interior", "auto-swbiz": "electrical" },
  energy: { "egy-power": "trans", "egy-new": "gen", "egy-eng": "dist", "egy-battery": "gen", "egy-env": "dist", "egy-chem": "gen", "egy-petro": "gen", "egy-market": "retail", "egy-air": "dist", "egy-chemops": "gen" },
  logistics: { "log-ops": "warehouse", "log-scm": "intake", "log-tech": "warehouse", "log-platform": "linehaul", "log-express": "lastmile", "log-freight": "linehaul", "log-comm": "delivery", "log-line": "lastmile" },
  construction: { "bld-eng": "design", "bld-construct": "build", "bld-cost": "qa", "bld-mep": "mep", "bld-re": "build", "bld-commercial": "trades", "bld-green": "structure", "bld-infra": "structure", "bld-svc": "trades" },
  agriculture: { "agr-farm": "grow", "agr-tech": "inputs", "agr-food": "process", "agr-feed": "inputs", "agr-livestock": "grow" },
  /* 同上：edu-k12 这张图的环节只有获客、转化、授课、续费四个，原来填的 tutor /
     enroll / outcome / assess / advise 在图上都不存在，41 个岗位因此落不到环节。 */
  "education-cat": { "edu-content": "teach", "edu-teach": "teach", "edu-service": "convert", "edu-careers": "renew", "edu-ops": "acquire", "edu-product": "teach", "edu-mgmt": "renew", "edu-voc": "teach", "edu-early": "teach" },
  "hr-services": { "hrs-core": "sourcing" },
  public: { "pub-policy": "review", "pub-affairs": "intake", "pub-inst": "deliver", "pub-social": "feedback", "pub-ngo": "deliver", "pub-utility": "deliver" },
};

/** 单岗位覆盖（roleId 全局唯一）—— 当某岗位与本族默认环节不同。 */
export const ROLE_SLOT: Record<string, string> = {
  // 互联网：数据开发偏工程侧、增长分析偏运营
  "net-eng-datadev": "intel",
  "net-data-growth": "operate",
  // 金融：投行内核/质控属风控，投后属投资，募资 IR 属分销
  "fin-ibd-ic": "control",
  "fin-buy-postinv": "invest",
  "fin-buy-ir": "distribute",
  "fin-ins-tech": "originate",
  "fin-ft-riskmodel": "control",
  // 游戏：技术美术在程序线，市场在发行
  "game-eng-ta": "code",
  /* 电子：政企客户经理属业务与服务段。原来写的 service 是 electronics 那张图的环节
     id，而作战室解析到的是 telecom 这张运营商分层图，于是这一个岗位落不到环节。 */
  "tel-kam": "l4-service",
  // 医药总览：研发/注册/服务侧岗位从族默认里拨到正确段
  "pharma-drugrd": "research",
  "pharma-devrd": "research",
  "pharma-swrd": "research",
  "pharma-reagent": "research",
  "pharma-instr": "research",
  "pharma-ra": "register",
  "pharma-pv": "register",
  "pharma-mw": "register",
  "pharma-access": "register",
  "pharma-sales": "commercial",
  "pharma-app": "care",
  "pharma-fse": "care",
};

/** 解析一个目录岗位在其行业运转图里的归属环节 slot id（无则 null）。 */
export function slotForRole(
  roleId: string,
  familyId: string,
  catIndustryId: string
): string | null {
  return ROLE_SLOT[roleId] ?? FAMILY_SLOT[catIndustryId]?.[familyId] ?? null;
}

/* ============================================================================
   业务赛道运转图的环节花名册（MAP_ROSTER）
   ----------------------------------------------------------------------------
   social / locallife 是互联网 umbrella 下的纯业务形态图，没有独立 catalog 行业，
   但仍该有「这个环节的岗位」。它们的岗位库就是互联网这张共享职能表——下表按 mapId ×
   环节，显式挑出每个业务环节最相关的互联网目录岗位（把「行业赛道 × 职能」矩阵落到实
   处）。赛道特化岗（创作者 / 达人运营、城市经理、骑手运营…）本就是图自身的席位，此处只
   补共享职能岗的名册；履约配送这类几乎无对应通用职能的环节名册从简（图自身席位承载）。
   键（mapId）对应 atlas.ts 的图 id；值全部是 roles.ts 里真实存在的互联网岗位 id。
   ============================================================================ */
export const MAP_ROSTER: Record<string, Record<string, string[]>> = {
  /* ================= 总览 / 单域图的显式名册（此前靠 family 回退，见文件头） =========
     回退按「岗位族 → 环节」整族搬运，结果是一个环节堆二十个岗、隔壁环节空着；
     owner 目录与图不同源时（电商自营的 owner 是整本消费/零售目录）还会把线下门店岗
     搬进线上转化环节。下面逐图按「这个环节真的由谁在干」写实。 ================== */

  /* 消费 / 零售 总览 · chain · owner=consumer-cat（38 岗全覆盖）
     此前这条轨指向电商自营飞轮，名册只能靠按族回退硬凑；现在总览有自己的链，
     一岗一环节落到它真正干活的那一段。 */
  consumer: {
    insight: ["cons-insight", "cons-merch", "cons-catdir"],
    develop: ["cons-foodrd", "cons-formula", "cons-sensory", "cons-hwstruct", "cons-hwelec", "cons-designer", "cons-pattern", "cons-print", "cons-jewdesign", "cons-fabric", "cons-pkg"],
    source: ["cons-purchase", "cons-supply", "cons-plan", "cons-reg", "cons-warehouse"],
    brand: ["cons-brand-mgr", "cons-mkt", "cons-content", "cons-pr", "cons-growth"],
    channel: ["cons-channel", "cons-ka", "cons-distributor", "cons-franchise", "cons-salesmgr"],
    retail: ["cons-store", "cons-visual", "cons-ecom", "cons-live", "cons-training"],
    repeat: ["cons-member", "cons-service", "cons-gm", "cons-mt"],
  },

  /* 离散制造 · chain · owner=manufacturing（44 岗全覆盖） */
  manufacturing: {
    design: ["mfg-mech", "mfg-nonstd", "mfg-elecdesign", "mfg-cae", "mfg-hydraulic", "mfg-instrrd", "mfg-matrd", "mfg-matapp", "mfg-aerostruct", "mfg-aeroengine", "mfg-marine", "mfg-rdhead"],
    plan: ["mfg-pmc", "mfg-planner", "mfg-ie", "mfg-lean"],
    source: ["mfg-scm", "mfg-purchase", "mfg-sqe"],
    make: ["mfg-prod", "mfg-process", "mfg-plc", "mfg-equip", "mfg-robot", "mfg-roboapp", "mfg-integrate", "mfg-mes", "mfg-smart", "mfg-matproc", "mfg-aeroassy", "mfg-plant"],
    quality: ["mfg-quality", "mfg-test", "mfg-metrology", "mfg-analysis", "mfg-failure", "mfg-vision", "mfg-airworthy", "mfg-ehs"],
    warehouse: ["mfg-warehouse"],
    deliver: ["mfg-sales", "mfg-service", "mfg-fae", "mfg-pmkt"],
  },

  /* 医疗诊疗 · hub · owner=healthcare（16 岗全覆盖，每岗只落一个主环节） */
  healthcare: {
    intake: ["hc-ops", "hc-marketing"],
    consult: ["hc-doctor", "hc-tcm", "hc-psych"],
    diagnose: ["hc-tech", "hc-lab", "hc-imaging"],
    treat: ["hc-pharm", "hc-rehab"],
    nursing: ["hc-nurse", "hc-nutrition"],
    discharge: ["hc-medrecord", "hc-quality"],
    followup: ["hc-internet", "hc-health"],
  },

  /* 游戏研发 · pipeline · owner=game（44 岗全覆盖，族与线天然同构） */
  gamedev: {
    design: ["game-des-lead", "game-des-system", "game-des-num", "game-des-level", "game-des-narrative", "game-des-gameplay", "game-des-exec"],
    art: ["game-art-lead", "game-art-concept", "game-art-3d", "game-art-char", "game-art-anim", "game-art-vfx", "game-art-ui", "game-art-concept-des"],
    code: ["game-eng-lead", "game-eng-client", "game-eng-server", "game-eng-engine", "game-eng-graphics", "game-eng-tools", "game-eng-ai", "game-eng-net", "game-eng-ta"],
    audio: ["game-audio-sfx", "game-audio-music", "game-audio-eng"],
    publish: ["game-pub-publish", "game-pub-ops", "game-pub-gameops", "game-pub-overseas", "game-pub-ua", "game-pub-monetize", "game-pub-community", "game-pub-cs", "game-pub-esports", "game-pub-streamer", "game-pub-loc", "game-pub-channel", "game-pub-mktg"],
    build: ["game-pm-pm", "game-pm-producer"],
    qa: ["game-qa-test", "game-qa-sdet"],
  },

  /* AI 基础设施 · stack · owner=ai-infra（16 岗全覆盖，按栈层而非族） */
  "ai-infra": {
    "l1-chip": ["aii-gpu"],
    "l2-cloud": ["aii-framework", "aii-infer"],
    "l3-model": ["aii-llm", "aii-ml", "aii-cv", "aii-nlp", "aii-multimodal", "aii-eval"],
    "l4-tools": ["aii-mlops", "aii-data"],
    "l5-app": ["aii-pm", "aii-solution", "aii-agent", "aii-prompt", "aii-bd"],
  },

  /* 电商自营 · flywheel · owner=consumer-cat
     这张图画的是线上自营电商，不是整本消费/零售目录。回退曾把 销售/渠道、KA、
     经销商管理、门店店长 搬进「转化体验」——那是线下零售的活。名册只收真正在
     电商飞轮上转的岗；线下门店 / 产品研发 / 服装设计等岗在 retail 与各消费子行业
     图里各就各位。 */
  ecommerce: {
    select: ["cons-merch", "cons-purchase", "cons-reg"],
    pricing: ["cons-catdir", "cons-plan"],
    traffic: ["cons-mkt", "cons-content", "cons-growth", "cons-brand-mgr", "cons-pr"],
    convert: ["cons-ecom", "cons-live", "cons-member"],
    fulfill: ["cons-supply", "cons-warehouse", "cons-service"],
    optimize: ["cons-insight", "cons-gm"],
  },

  /* 管理咨询 · funnel · owner=prof-services
     prof-services 目录同时装着会计审计（ps-acct）与检测认证/知产（ps-tic），
     那两族有自己的图（accounting-firm / tic-cert）并各有名册；这张只收咨询三族。 */
  consulting: {
    sell: ["cons-partner", "cons-dd"],
    scope: ["cons-strategy", "cons-em"],
    staff: ["cons-hr"],
    deliver: ["cons-analyst", "cons-consultant", "cons-research", "cons-ops", "cons-fin", "cons-scm", "cons-data"],
    present: ["cons-risk", "cons-esg"],
    impl: ["cons-it", "cons-erp", "cons-cloud", "cons-sec"],
  },

  /* 生物医药研发 · chain · 无 owner 目录（mapId 不等于任何目录的 mapId）
     名册从 pharma-cat（生物医药 / 医疗，41 岗）里按研发链取药端岗位；器械 / IVD、
     数字医疗等族在 pharma-overview 图里。 */
  biopharma: {
    discovery: ["pharma-drugrd", "pharma-medchem", "pharma-bio", "pharma-bioinfo"],
    preclinical: ["pharma-pharmacol", "pharma-cmc", "pharma-formulation", "pharma-validation"],
    phase1: ["pharma-cpm", "pharma-cra", "pharma-crc"],
    phase23: ["pharma-stat", "pharma-dm", "pharma-mw", "pharma-rwe"],
    regulatory: ["pharma-ra", "pharma-pv", "pharma-qms", "pharma-affairs", "pharma-gmp"],
    launch: ["pharma-msl", "pharma-ma", "pharma-pm", "pharma-access", "pharma-mr", "pharma-ka", "pharma-salesmgr", "pharma-bd", "pharma-minfo"],
  },

  /* 教育培训 · hub · owner=education-cat（49 岗全覆盖）
     回退把「教研族」整族放进授课、把真正上课的老师放进辅导答疑，颠倒了。 */
  education: {
    enroll: ["edu-counselor", "edu-telesales", "edu-ground", "edu-planner", "edu-growth", "edu-newmedia", "edu-brand", "edu-community", "edu-fran"],
    assess: ["edu-academic", "edu-item", "edu-testeng", "edu-datops", "edu-ai"],
    teach: ["edu-teacher", "edu-lead", "edu-preteacher", "edu-childcare", "edu-special", "edu-oral", "edu-vocteacher", "edu-coach", "edu-faculty", "edu-rd", "edu-id", "edu-courseware", "edu-intlcurr", "edu-editor", "edu-subjectlead", "edu-teachtrain"],
    tutor: ["edu-ta", "edu-advisor", "edu-parent", "edu-user"],
    advise: ["edu-studyabroad", "edu-admission", "edu-visa", "edu-principal", "edu-director", "edu-campus", "edu-head", "edu-hr"],
    outcome: ["edu-career", "edu-corpcoop", "edu-pm", "edu-learnpd", "edu-ue", "edu-fe", "edu-be"],
  },

  /* 半导体 · chain · owner=semiconductor（18 岗全覆盖，按设计流程而非族） */
  semiconductor: {
    spec: ["semi-arch"],
    rtl: ["semi-digital", "semi-analog"],
    verify: ["semi-verify", "semi-dft"],
    pd: ["semi-pd", "semi-layout"],
    tapeout: ["semi-integration", "semi-material"],
    fab: ["semi-process", "semi-device", "semi-equip", "semi-yield"],
    test: ["semi-test", "semi-package", "semi-producteng", "semi-fae", "semi-sales"],
  },

  /* 订阅制 SaaS · flywheel · owner=enterprise（16 岗全覆盖，按飞轮段而非族） */
  saas: {
    acquire: ["ent-sdr", "ent-ae", "ent-presales"],
    onboard: ["ent-impl", "ent-sa", "ent-pmo", "ent-training"],
    adopt: ["ent-csm", "ent-support", "ent-consultant"],
    expand: ["ent-account", "ent-renewal"],
    advocate: ["ent-partner"],
    data: ["ent-pm", "ent-ux", "ent-revops"],
  },

  /* 互联网 / IT · flywheel · owner=internet（125 岗全覆盖；族与环节本就同构） */
  internet: {
    product: ["net-pd-c", "net-pd-b", "net-pd-data", "net-pd-ai", "net-pd-strategy", "net-pd-biz", "net-pd-hw", "net-pd-designer", "net-pd-ba", "net-pd-head"],
    design: ["net-des-ui", "net-des-ux", "net-des-visual", "net-des-graphic", "net-des-brand", "net-des-motion", "net-des-uxr", "net-des-id", "net-des-head"],
    build: ["net-eng-fe", "net-eng-be", "net-eng-ios", "net-eng-android", "net-eng-harmony", "net-eng-fullstack", "net-eng-client", "net-eng-qa", "net-eng-sdet", "net-eng-autotest", "net-eng-sre", "net-eng-devops", "net-eng-arch", "net-eng-sec", "net-eng-pentest", "net-eng-soc", "net-eng-net", "net-eng-dba", "net-eng-embed", "net-eng-av", "net-eng-graphics", "net-eng-support", "net-eng-head"],
    intel: ["net-algo-rec", "net-algo-search", "net-algo-ads", "net-algo-nlp", "net-algo-cv", "net-algo-speech", "net-algo-llm", "net-algo-mlplat", "net-algo-rl", "net-algo-risk", "net-algo-mining", "net-algo-research", "net-data-analyst", "net-data-ds", "net-data-de", "net-data-bi", "net-data-gov", "net-data-biz", "net-eng-datadev"],
    operate: ["net-ops-content", "net-ops-user", "net-ops-campaign", "net-ops-monetize", "net-ops-group", "net-ops-community", "net-ops-newmedia", "net-ops-strategy", "net-ops-product", "net-ops-ecom", "net-ops-live", "net-ops-private", "net-ops-overseas", "net-ops-gov", "net-ops-data", "net-ops-merchant", "net-ops-platform", "net-ops-head"],
    growth: ["net-mktg-brand", "net-mktg-mkt", "net-mktg-growth", "net-mktg-sem", "net-mktg-seo", "net-mktg-event", "net-mktg-pr", "net-mktg-content", "net-mktg-social", "net-mktg-aso", "net-mktg-mediabuy", "net-mktg-head", "net-ops-growth", "net-data-growth"],
    commercial: ["net-sales-rep", "net-sales-ka", "net-sales-channel", "net-sales-bd", "net-sales-sa", "net-sales-presales", "net-sales-postsales", "net-sales-csm", "net-sales-head"],
    platform: ["net-corp-recruit", "net-corp-hrbp", "net-corp-cb", "net-corp-td", "net-corp-od", "net-corp-hrssc", "net-corp-hrd", "net-corp-fpa", "net-corp-acct", "net-corp-tax", "net-corp-audit", "net-corp-treasury", "net-corp-legal", "net-corp-ip", "net-corp-strategy", "net-corp-corpdev", "net-corp-scm", "net-corp-proc", "net-pmo-pm", "net-pmo-pmo", "net-pmo-agile", "net-pmo-impl", "net-pmo-delivery"],
  },

  /* 金融 · stack · owner=finance（49 岗全覆盖） */
  finance: {
    assure: ["fin-acct-audit", "fin-acct-tax", "fin-acct-fdd", "fin-acct-corp", "fin-acct-cfo"],
    control: ["fin-ops-risk", "fin-ops-approve", "fin-ops-compliance", "fin-ops-back", "fin-ibd-ic", "fin-ft-riskmodel"],
    underwrite: ["fin-ins-actuary", "fin-ins-underwrite", "fin-ins-claims", "fin-ins-product", "fin-ins-tech"],
    research: ["fin-res-analyst", "fin-res-chief", "fin-res-assoc"],
    invest: ["fin-buy-analyst", "fin-buy-pm", "fin-buy-pevc", "fin-buy-postinv", "fin-quant-qr", "fin-quant-qd", "fin-quant-trader"],
    trade: ["fin-mkt-trader", "fin-mkt-treasury", "fin-mkt-sales"],
    originate: ["fin-corp-rm", "fin-corp-credit", "fin-corp-txb", "fin-corp-cib", "fin-ibd-sponsor", "fin-ibd-exec", "fin-ibd-orig", "fin-ibd-ecm", "fin-ibd-ma", "fin-ft-pay", "fin-ft-product", "fin-ft-eng", "fin-ft-blockchain"],
    distribute: ["fin-retail-rm", "fin-retail-wealth", "fin-retail-card", "fin-wealth-broker", "fin-wealth-advisor", "fin-wealth-pb", "fin-buy-ir"],
  },

  /* 广告 / 营销代理 · pipeline · owner=adtech（17 岗全覆盖，按流水线段而非族） */
  agency: {
    account: ["ad-account-mgr", "ad-accountdir", "ad-brand"],
    strategy: ["ad-planner", "ad-pr", "ad-relations"],
    creative: ["ad-creative-dir", "ad-art", "ad-copy", "ad-content"],
    production: ["ad-project", "ad-event", "ad-kol"],
    media: ["ad-media", "ad-perf", "ad-programmatic"],
    build: ["ad-dataad"],
    qa: ["ad-accountdir"],
  },

  /* 企业软件 / 云平台 · stack · owner=cloud（15 岗全覆盖） */
  cloud: {
    "l1-dc": ["cld-network"],
    "l2-iaas": ["cld-platform", "cld-storage", "cld-security", "cld-sre", "cld-observability"],
    "l3-paas": ["cld-container", "cld-devops", "cld-bigdata"],
    "l4-saas": ["cld-pm", "cld-finops"],
    "l5-solution": ["cld-sa", "cld-migrate", "cld-presales", "cld-sales"],
  },

  /* 物流履约 · chain · owner=logistics（33 岗全覆盖） */
  logistics: {
    intake: ["log-plan", "log-som", "log-sales", "log-solution", "log-ka", "log-bid", "log-booking", "log-customs"],
    warehouse: ["log-warehouse", "log-sorting", "log-inventory", "log-coldchain", "log-automation", "log-hub", "log-overseas"],
    linehaul: ["log-transport", "log-fleet", "log-carrier", "log-oceanair", "log-forwarder", "log-network"],
    lastmile: ["log-terminal", "log-driver", "log-match", "log-bd"],
    delivery: ["log-timeliness", "log-pm", "log-algo", "log-wms", "log-data", "log-scmanalyst", "log-sourcing", "log-director"],
  },

  /* 能源电力 · chain · owner=energy（42 岗全覆盖） */
  energy: {
    gen: ["egy-newdev", "egy-pv", "egy-wind", "egy-storage", "egy-plantdesign", "egy-plantops", "egy-inverter", "egy-petro", "egy-refine", "egy-oilstore", "egy-chemrd", "egy-chemproc", "egy-chemequip", "egy-chemhse", "egy-matbatt", "egy-cell", "egy-pack", "egy-battequip", "egy-batttest", "egy-recycle"],
    trans: ["egy-elec", "egy-dispatch", "egy-grid", "egy-transmission", "egy-relay", "egy-epc", "egy-commission"],
    dist: ["egy-ehs", "egy-envassess", "egy-envproc", "egy-solidwaste", "egy-monitor"],
    retail: ["egy-trade", "egy-sales", "egy-integrated", "egy-carbon", "egy-carbontrade", "egy-invest", "egy-chemsales"],
  },

  /* 保险 · chain · owner=insurance（16 岗全覆盖） */
  insurance: {
    pricing: ["ins-actuary", "ins-product", "ins-reserve", "ins-reinsurance"],
    underwriting: ["ins-uw", "ins-medical"],
    policy: ["ins-ops", "ins-tech", "ins-invest"],
    distribution: ["ins-broker", "ins-bancass", "ins-agentmgmt", "ins-marketing"],
    claims: ["ins-claim", "ins-survey", "ins-antifraud"],
  },

  /* 农业与食品 · chain · owner=agriculture（16 岗全覆盖） */
  agriculture: {
    inputs: ["agr-seed", "agr-input", "agr-vet"],
    grow: ["agr-agronomy", "agr-fishery"],
    harvest: ["agr-tech", "agr-drone", "agr-remote"],
    process: ["agr-foodrd"],
    pack: ["agr-qa", "agr-safety"],
    distribute: ["agr-supply", "agr-trade", "agr-brand"],
  },

  /* 建筑工程 · pipeline · owner=construction（41 岗全覆盖）
     地产开发 / 商业地产 / 工程咨询三族属甲方与资管侧，落在总承包统筹与验收段。 */
  construction: {
    design: ["bld-arch", "bld-drawing", "bld-landscape", "bld-interior", "bld-facade", "bld-bim", "bld-cdesign", "bld-designmgr"],
    structure: ["bld-struct", "bld-civil", "bld-geotech", "bld-infra"],
    mep: ["bld-mepdesign", "bld-hvac", "bld-plumbing", "bld-elec"],
    trades: ["bld-safety", "bld-green", "bld-consult"],
    build: ["bld-pm", "bld-chiefeng", "bld-engmgr", "bld-procure", "bld-contract", "bld-cost", "bld-recost", "bld-dev", "bld-report", "bld-leasing", "bld-cplan", "bld-mall", "bld-asset", "bld-reit", "bld-marketing", "bld-property"],
    qa: ["bld-settle", "bld-supervisor", "bld-crm"],
  },

  /* 汽车整车制造 · pipeline · owner=automotive（42 岗全覆盖） */
  automotive: {
    body: ["auto-bodyeng", "auto-stamp", "auto-weld"],
    powertrain: ["auto-tri", "auto-cell", "auto-bms", "auto-motor", "auto-pack", "auto-charge", "auto-battsafe", "auto-thermal"],
    chassis: ["auto-chassis", "auto-nvh", "auto-vehicle"],
    electrical: ["auto-ad", "auto-cockpit", "auto-embedded", "auto-calib", "auto-data", "auto-sim", "auto-adtest", "auto-funcsafe", "auto-cybersec"],
    interior: ["auto-interior"],
    build: ["auto-mfg", "auto-tooling", "auto-prod", "auto-proto", "auto-supply", "auto-purchase", "auto-partdev", "auto-logistics", "auto-pm"],
    qa: ["auto-qe", "auto-sqe", "auto-dv", "auto-iatf", "auto-sales", "auto-product", "auto-aftersales", "auto-chargeops", "auto-usedcar"],
  },

  /* 支付与金融科技 · stack · owner=fintech（16 岗全覆盖） */
  fintech: {
    "f1-rails": ["fte-arch", "fte-be"],
    "f2-ledger": ["fte-settle", "fte-crossborder"],
    "f3-risk": ["fte-riskstrategy", "fte-riskmodel", "fte-fraud", "fte-security", "fte-compliance", "fte-collection", "fte-quant"],
    "f4-api": ["fte-pay", "fte-product", "fte-credit"],
    "f5-exp": ["fte-merchant", "fte-data"],
  },

  /* 法律 / 律所 · funnel · owner=legal（16 岗全覆盖） */
  legal: {
    intake: ["law-inhouse", "law-compliance", "law-antitrust"],
    research: ["law-paralegal", "law-data", "law-esg"],
    draft: ["law-nonlit", "law-capital", "law-ip", "law-secretary"],
    advocacy: ["law-litigation", "law-criminal", "law-labor"],
    closing: ["law-ma", "law-realestate", "law-foreign"],
  },

  /* 贸易 / 外贸 / 跨境 · chain · owner=trade（16 岗全覆盖） */
  trade: {
    dev: ["trd-sales", "trd-cross", "trd-amazon", "trd-dtc", "trd-bd", "trd-market"],
    source: ["trd-sourcing", "trd-category", "trd-compliance"],
    produce: ["trd-qc", "trd-merchandiser"],
    ship: ["trd-customs", "trd-intl", "trd-oversea"],
    settle: ["trd-doc", "trd-finance"],
  },

  /* 人力资源服务 · funnel · owner=hr-services（15 岗全覆盖） */
  "hr-services": {
    brief: ["hrs-bd", "hrs-sales", "hrs-account", "hrs-consultant"],
    sourcing: ["hrs-sourcer", "hrs-research", "hrs-headhunter"],
    screening: ["hrs-rpo", "hrs-delivery"],
    submit: ["hrs-flex", "hrs-payroll"],
    close: ["hrs-bpo", "hrs-cs", "hrs-saas", "hrs-implement"],
  },

  /* 旅游 / 酒店 / 本地生活 · hub · owner=hospitality（16 岗全覆盖） */
  hospitality: {
    book: ["hos-ota", "hos-revenue", "hos-travel", "hos-content", "hos-merchant"],
    arrive: ["hos-frontoffice"],
    serve: ["hos-hotel", "hos-housekeeping", "hos-fnb", "hos-chef", "hos-local", "hos-event"],
    depart: ["hos-supply"],
    loyalty: ["hos-guest", "hos-expansion", "hos-franchise"],
  },

  /* 零售 / 连锁 · chain · owner=retail（16 岗全覆盖） */
  retail: {
    select: ["ret-buyer", "ret-category", "ret-private"],
    display: ["ret-vm", "ret-planning", "ret-scm"],
    sell: ["ret-storemgr", "ret-supervisor", "ret-opsmgr", "ret-expansion", "ret-loss", "ret-training", "cons-salesmgr", "cons-franchise", "cons-training", "cons-mt"],
    member: ["ret-member", "ret-retailecom"],
    data: ["ret-omni", "ret-data"],
  },

  /* 政府 / 非营利 / 公共 · chain · owner=public（37 岗全覆盖） */
  public: {
    intake: ["pub-petition", "pub-community", "pub-relief", "pub-elder", "pub-child", "pub-disable", "pub-volunteer"],
    review: ["pub-civil", "pub-policy", "pub-secretary", "pub-budget", "pub-stat", "pub-institution", "pub-sci", "pub-inspect", "pub-advocacy", "pub-foundation"],
    deliver: ["pub-enforce", "pub-egov", "pub-emergency", "pub-hr", "pub-foreign", "pub-library", "pub-culture", "pub-weather", "pub-ngo", "pub-fundraise", "pub-caseworker", "pub-utility", "pub-transit"],
    feedback: ["pub-supervise", "pub-audit", "pub-evaluate"],
  },

  /* ---- 电子/通信/半导体：总览产业链 + 四个子行业轨的名册（telecom 大目录
     + 折叠的 semiconductor 目录里的真实岗位）---- */
  electronics: {
    chip: ["semi-digital", "semi-analog", "semi-verify", "semi-layout", "semi-pd", "semi-fae"],
    component: ["el-pe", "el-smt", "el-sqe", "el-pmc", "el-sourcing", "el-test", "semi-test", "tel-scmdir"],
    device: ["hw-pm", "hw-id", "hw-structure", "hw-hardware", "hw-pcb", "hw-embedded", "hw-test", "hw-npi", "hw-signal", "tel-hwdir", "tel-projeng"],
    equipment: ["tel-wireless", "tel-core", "tel-rf", "tel-optical", "tel-pm", "tel-iot", "tel-v2x", "tel-satellite"],
    service: ["tel-plan", "tel-opt", "tel-noc", "tel-kam", "tel-presales", "tel-datacom", "tel-edge"],
  },
  "smart-hardware": {
    define: ["hw-pm"],
    "id-design": ["hw-id", "hw-acoustic"],
    structure: ["hw-structure"],
    ee: ["hw-hardware", "hw-pcb", "hw-signal"],
    fw: ["hw-embedded"],
    build: ["hw-npi", "el-pe"],
    qa: ["hw-test", "el-sqe", "el-reliability"],
  },
  netequip: {
    plan: ["tel-pm", "tel-plan"],
    rd: ["tel-wireless", "tel-core", "tel-proto", "tel-rf", "tel-optical", "tel-baseband"],
    verify: ["hw-test", "el-test"],
    bid: ["tel-kam", "tel-bidding", "tel-presales"],
    deliver: ["tel-opt", "tel-delivery", "tel-transmission"],
    support: ["tel-noc", "tel-datacom"],
  },
  components: {
    intake: ["hw-npi", "el-test"],
    source: ["el-pmc", "el-sourcing"],
    smt: ["el-smt"],
    assemble: ["el-pe", "hw-structure"],
    quality: ["el-sqe", "el-reliability"],
    ship: ["el-pmc"],
  },
  telecom: {
    "l1-access": ["tel-plan", "tel-opt", "tel-wireless"],
    "l2-core": ["tel-core", "tel-transmission", "tel-datacom"],
    "l3-oss": ["tel-noc", "tel-security"],
    "l4-service": ["tel-pm", "tel-kam", "tel-presales", "tel-iot"],
  },

  /* ---- 政府/非营利/公共：名册取自公共大目录（pub-*）---- */
  "gov-agency": {
    research: ["pub-policy", "pub-secretary", "pub-stat"],
    decide: ["pub-civil", "pub-hr", "pub-budget"],
    execute: ["pub-enforce", "pub-emergency"],
    supervise: ["pub-supervise", "pub-audit"],
  },
  "pub-institution": {
    plan: ["pub-institution", "pub-civil"],
    resource: ["pub-secretary", "pub-hr", "pub-budget"],
    serve: ["pub-sci", "pub-inspect", "pub-library", "pub-culture", "pub-weather"],
    assess: ["pub-supervise", "pub-audit"],
  },
  "pub-nonprofit": {
    fundraise: ["pub-fundraise", "pub-foundation", "pub-volunteer"],
    design: ["pub-ngo", "pub-advocacy"],
    deliver: ["pub-caseworker", "pub-community", "pub-relief", "pub-child", "pub-disable"],
    evaluate: ["pub-evaluate"],
  },

  /* ---- 物流/供应链：名册取自物流大目录（log-*）---- */
  "log-platform": {
    shipper: ["log-bd", "log-sales"],
    carrier: ["log-carrier", "log-driver"],
    match: ["log-match"],
    dispatch: ["log-transport", "log-fleet"],
    product: ["log-pm", "log-algo", "log-data"],
  },
  "log-scm": {
    forecast: ["log-plan", "log-scmanalyst"],
    plan: ["log-som"],
    source: ["log-sourcing", "log-inventory"],
    fulfill: ["log-warehouse", "log-wms"],
  },
  "log-crossborder": {
    collect: ["log-forwarder", "log-sorting"],
    customs: ["log-customs", "log-booking"],
    linehaul: ["log-oceanair"],
    warehouse: ["log-overseas"],
    lastmile: ["log-terminal"],
  },

  /* ---- 教育：名册取自教育大目录（edu-*）---- */
  "edu-k12": {
    acquire: ["edu-growth", "edu-brand", "edu-newmedia", "edu-ground"],
    convert: ["edu-counselor", "edu-telesales", "edu-planner"],
    teach: ["edu-teacher", "edu-lead", "edu-ta", "edu-coach"],
    renew: ["edu-advisor", "edu-academic", "edu-community", "edu-parent"],
  },
  "edu-vocational": {
    develop: ["edu-rd", "edu-id", "edu-teachtrain"],
    recruit: ["edu-counselor", "edu-telesales", "edu-ground"],
    teach: ["edu-vocteacher", "edu-ta"],
    employ: ["edu-career", "edu-corpcoop", "edu-admission"],
  },
  "edu-preschool": {
    enroll: ["edu-counselor", "edu-principal", "edu-brand"],
    care: ["edu-preteacher", "edu-childcare", "edu-special", "edu-coach"],
    family: ["edu-parent", "edu-advisor"],
  },
  "edu-tech": {
    content: ["edu-rd", "edu-id", "edu-courseware", "edu-item"],
    product: ["edu-pm", "edu-learnpd", "edu-ue", "edu-fe", "edu-be"],
    acquire: ["edu-growth", "edu-community", "edu-newmedia"],
    data: ["edu-datops", "edu-ai", "edu-testeng"],
  },

  /* ---- 咨询/专业服务：名册取自专业服务大目录（cons- 与 ps- 前缀岗位）---- */
  "accounting-firm": {
    engage: ["ps-auditmgr", "cons-fin", "ps-tas", "ps-bookkeep"],
    audit: ["ps-auditor", "ps-tax", "ps-internal"],
    review: ["ps-auditmgr", "ps-valuation"],
    report: ["cons-partner", "ps-forensic"],
  },
  "tic-cert": {
    intake: ["cons-fin", "ps-tester"],
    test: ["ps-tester", "ps-certifier", "ps-metrology"],
    review: ["ps-certifier", "ps-iplaw"],
    issue: ["ps-patent", "ps-trademark"],
  },

  /* ---- 广告/传媒/文体：名册取自传媒大目录（media-*）---- */
  "media-overview": {
    plan: ["media-newsplan", "media-rights", "media-copy"],
    produce: ["media-producer", "media-editor", "media-shortvideo", "media-film", "media-director"],
    distribute: ["media-publish", "media-newmedia", "media-contentops"],
    monetize: ["media-mcn", "media-promote", "media-commerce", "media-anchor"],
  },
  film: {
    dev: ["media-film", "media-copy"],
    art: ["media-vfx", "media-director"],
    shoot: ["media-camera", "media-director"],
    post: ["media-editing", "media-vfx"],
    build: ["media-producer"],
    qa: ["media-reviewer"],
  },
  "media-news": {
    topic: ["media-newsplan", "media-reporter"],
    edit: ["media-editor", "media-newseditor"],
    review: ["media-reviewer"],
    publish: ["media-publish", "media-newmedia"],
  },
  "media-ent": {
    plan: ["media-rights", "media-ip"],
    produce: ["media-entprod", "media-producer", "media-live"],
    promote: ["media-promote", "media-ticketing"],
    tour: ["media-mcn", "media-agent"],
  },
  "media-sports": {
    rights: ["media-sportsbiz", "media-ip"],
    operate: ["media-sportsop", "media-sportsevent", "media-venue"],
    sponsor: ["media-sportsbiz", "media-commerce"],
    fans: ["media-shortvideo", "media-fandom", "media-sportsagent"],
  },

  /* ---- 能源/电力/化工/环保：名册取自能源大目录（egy-*）---- */
  "energy-overview": {
    resource: ["egy-newdev", "egy-petro"],
    convert: ["egy-elec", "egy-chemproc", "egy-refine"],
    transmit: ["egy-dispatch", "egy-grid", "egy-storage", "egy-oilstore"],
    use: ["egy-sales", "egy-integrated"],
  },
  "ne-solar": {
    module: ["egy-pv"],
    develop: ["egy-newdev", "egy-plantdesign"],
    epc: ["egy-epc"],
    grid: ["egy-grid", "egy-inverter"],
    om: ["egy-plantops"],
  },
  "ne-storage": {
    design: ["egy-storage"],
    integrate: ["egy-pack", "egy-elec", "egy-inverter"],
    commission: ["egy-grid", "egy-commission"],
    om: ["egy-plantops"],
  },
  "ne-battery": {
    material: ["egy-matbatt"],
    cell: ["egy-cell", "egy-battequip"],
    pack: ["egy-pack"],
    quality: ["egy-batttest", "egy-recycle"],
  },
  "env-protect": {
    assess: ["egy-envassess", "egy-monitor"],
    design: ["egy-envproc", "egy-carbon"],
    build: ["egy-epc"],
    operate: ["egy-envproc", "egy-solidwaste"],
  },
  "chem-ind": {
    rd: ["egy-chemrd"],
    pilot: ["egy-chemproc"],
    produce: ["egy-chemproc", "egy-chemequip", "egy-chemhse"],
    sell: ["egy-chemsales", "egy-sales"],
  },
  petro: {
    explore: ["egy-petro"],
    develop: ["egy-petro", "egy-oilstore"],
    refine: ["egy-refine", "egy-chemproc"],
    sell: ["egy-sales", "egy-integrated"],
  },

  /* ---- 建筑/房地产：名册取自建筑大目录（bld-*）---- */
  "re-develop": {
    land: ["bld-dev"],
    plan: ["bld-report", "bld-designmgr"],
    build: ["bld-engmgr", "bld-recost", "bld-pm"],
    sell: ["bld-marketing"],
    deliver: ["bld-property", "bld-crm"],
  },
  "arch-design": {
    concept: ["bld-arch", "bld-interior"],
    arch: ["bld-arch", "bld-drawing", "bld-landscape"],
    struct: ["bld-struct"],
    mep: ["bld-mepdesign"],
    build: ["bld-bim", "bld-facade"],
    qa: ["bld-supervisor"],
  },
  "mep-eng": {
    design: ["bld-mepdesign", "bld-hvac", "bld-plumbing", "bld-elec"],
    procure: ["bld-procure"],
    /* 机电施工安装那个岗位随「只留线上面试用得上的岗位」一起删了。这两环真实存在，
       改挂到留下来的管理与验收岗：现场安装由施工项目管理统筹，调试验收由项目总工与
       监理签认。 */
    install: ["bld-pm"],
    commission: ["bld-chiefeng", "bld-supervisor"],
  },
  "cost-consult": {
    intake: ["bld-consult"],
    prepare: ["bld-cost", "bld-procure"],
    review: ["bld-settle", "bld-contract"],
    deliver: ["bld-supervisor"],
  },
  "comm-re": {
    lease: ["bld-leasing", "bld-cplan"],
    operate: ["bld-mall"],
    traffic: ["bld-marketing", "bld-cdesign"],
    revenue: ["bld-property", "bld-crm"],  // 租务收缴与租户关系
    asset: ["bld-asset", "bld-reit"],
  },

  /* ---- 消费/零售：名册取自消费大目录（cons-*）---- */
  "cons-food": {
    develop: ["cons-foodrd", "cons-sensory"],
    reg: ["cons-reg"],
    produce: ["cons-supply", "cons-plan"],
    distribute: ["cons-channel", "cons-distributor"],
    sell: ["cons-brand-mgr", "cons-ecom", "cons-ka"],
  },
  "cons-apparel": {
    plan: ["cons-merch", "cons-designer"],
    material: ["cons-fabric", "cons-print"],
    produce: ["cons-pattern", "cons-supply"],
    launch: ["cons-visual", "cons-content"],
    sell: ["cons-store", "cons-ecom"],
  },
  "cons-home": {
    develop: ["cons-designer", "cons-pkg"],
    supply: ["cons-supply", "cons-purchase"],
    retail: ["cons-store", "cons-ecom", "cons-merch"],
    install: ["cons-service"],
  },
  "cons-appliance": {
    rd: ["cons-hwstruct", "cons-hwelec", "cons-pkg"],
    make: ["cons-supply", "cons-plan"],
    channel: ["cons-channel", "cons-ka", "cons-ecom"],
    service: ["cons-service"],
  },
  "cons-beauty": {
    formula: ["cons-formula", "cons-reg", "cons-sensory"],
    oem: ["cons-supply", "cons-purchase"],
    content: ["cons-content", "cons-live"],
    channel: ["cons-ecom", "cons-ka"],
    data: ["cons-brand-mgr", "cons-insight"],
  },
  "cons-jewelry": {
    design: ["cons-jewdesign", "cons-print"],
    craft: ["cons-pattern", "cons-purchase"],
    store: ["cons-store", "cons-visual"],
    member: ["cons-member", "cons-mkt"],
  },

  /* ---- 先进制造/工业：名册取自制造大目录（mfg-*）---- */
  "mfg-equipment": {
    scheme: ["mfg-sales", "mfg-fae"],
    design: ["mfg-nonstd", "mfg-elecdesign", "mfg-cae"],
    make: ["mfg-mech", "mfg-ie", "mfg-process"],
    commission: ["mfg-service", "mfg-robot"],
    deliver: ["mfg-service"],
  },
  "mfg-automation": {
    scheme: ["mfg-ie", "mfg-integrate"],
    mech: ["mfg-nonstd", "mfg-mech"],
    elec: ["mfg-elecdesign"],
    sw: ["mfg-plc", "mfg-mes"],
    build: ["mfg-prod", "mfg-roboapp"],
    qa: ["mfg-robot", "mfg-vision"],
  },
  "mfg-electrical": {
    rd: ["mfg-elecdesign", "mfg-mech", "mfg-cae"],
    pilot: ["mfg-test"],
    produce: ["mfg-prod", "mfg-quality"],
    sell: ["mfg-sales", "mfg-fae"],
  },
  "mfg-instrument": {
    rd: ["mfg-instrrd", "mfg-cae"],
    make: ["mfg-quality", "mfg-metrology", "mfg-prod"],
    sell: ["mfg-sales"],
    service: ["mfg-service", "mfg-fae"],
  },
  "mfg-materials": {
    formulate: ["mfg-matrd"],
    pilot: ["mfg-matproc", "mfg-analysis"],
    produce: ["mfg-matproc", "mfg-prod"],
    qualify: ["mfg-matapp", "mfg-failure", "mfg-quality"],
  },
  "mfg-aero": {
    overall: ["mfg-aerostruct", "mfg-airworthy"],
    structure: ["mfg-aerostruct", "mfg-cae"],
    power: ["mfg-aeroengine"],
    avionics: ["mfg-elecdesign"],
    build: ["mfg-aeroassy"],
    qa: ["mfg-test"],
  },

  /* ---- 汽车/智能网联：名册取自汽车大目录（auto-*）---- */
  "auto-ev": {
    cell: ["auto-cell"],
    pack: ["auto-tri", "auto-pack"],
    drive: ["auto-bms", "auto-motor", "auto-charge"],
    integrate: ["auto-vehicle", "auto-thermal"],
    validate: ["auto-dv", "auto-battsafe"],
  },
  "auto-adas": {
    collect: ["auto-data"],
    label: ["auto-data"],
    train: ["auto-ad", "auto-funcsafe"],
    simulate: ["auto-sim"],
    road: ["auto-adtest", "auto-calib"],
    deploy: ["auto-cockpit", "auto-embedded", "auto-cybersec"],
  },
  "auto-parts": {
    nominate: ["auto-pm"],
    develop: ["auto-partdev", "auto-vehicle"],
    validate: ["auto-dv", "auto-sqe"],
    supply: ["auto-supply", "auto-purchase", "auto-logistics"],
    quality: ["auto-qe", "auto-iatf"],
  },

  /* ---- 生物医药/医疗：名册取自医药大目录（pharma-*）+ 折叠的医院目录（hc-*）---- */
  "pharma-overview": {
    research: ["pharma-drugrd", "pharma-medchem", "pharma-bio", "pharma-cmc", "pharma-devrd", "pharma-reagent"],
    clinical: ["pharma-cpm", "pharma-cra", "pharma-crc", "pharma-dm", "pharma-stat", "pharma-rwe"],
    register: ["pharma-ra", "pharma-pv", "pharma-gmp", "pharma-qms", "pharma-mw", "pharma-affairs", "pharma-qc", "pharma-production", "pharma-devproc"],
    commercial: ["pharma-pm", "pharma-mr", "pharma-msl", "pharma-access", "pharma-salesmgr", "pharma-bd"],
    care: ["hc-doctor", "hc-pharm", "pharma-app", "pharma-dtx"],
  },
  "md-device": {
    define: ["pharma-pm"],
    develop: ["pharma-devrd", "pharma-swrd"],
    verify: ["pharma-clineval", "pharma-cra"],
    register: ["pharma-ra"],
    produce: ["pharma-qms"],
    install: ["pharma-app", "pharma-sales", "pharma-fse"],
  },
  "md-ivd": {
    develop: ["pharma-reagent", "pharma-instr"],
    register: ["pharma-ra"],
    install: ["pharma-fse", "pharma-sales"],
    reagent: ["pharma-app"],
    service: ["pharma-fse"],
    reputation: ["pharma-pm"],
  },
  "md-cro": {
    win: ["pharma-bd"],  // 商务承接
    startup: ["pharma-cpm"],
    operate: ["pharma-cra", "pharma-crc"],
    data: ["pharma-dm", "pharma-stat"],
    deliver: ["pharma-mw"],
  },
  "md-commercial": {
    access: ["pharma-access"],
    medical: ["pharma-pm", "pharma-msl", "pharma-ma"],
    field: ["pharma-mr"],
    keyaccount: ["pharma-ka"],
    prescribe: ["hc-doctor", "hc-pharm"],
  },

  /* ---- 金融细分：名册取自金融大目录里的真实岗位（fin-*）---- */
  bank: {
    acquire: ["fin-retail-rm", "fin-retail-wealth", "fin-retail-card", "fin-corp-rm", "fin-corp-txb"],
    diligence: ["fin-corp-credit"],
    approve: ["fin-ops-approve", "fin-ops-risk", "fin-ops-compliance"],
    disburse: ["fin-ops-back", "fin-ft-eng"],
    postloan: ["fin-corp-credit", "fin-ops-risk"],
  },
  securities: {
    pitch: ["fin-ibd-orig", "fin-res-analyst", "fin-res-chief"],
    dd: ["fin-ibd-exec", "fin-ibd-ma", "fin-res-assoc"],
    ic: ["fin-ibd-ic", "fin-ops-compliance"],
    filing: ["fin-ibd-sponsor"],
    issue: ["fin-ibd-ecm", "fin-mkt-sales", "fin-wealth-broker"],
  },
  funds: {
    research: ["fin-buy-analyst", "fin-quant-qr", "fin-res-analyst"],
    decide: ["fin-buy-pm"],
    trade: ["fin-mkt-trader", "fin-quant-trader", "fin-quant-qd"],
    risk: ["fin-ops-risk"],
    report: ["fin-ops-back"],
    raise: ["fin-buy-ir"],
  },
  investment: {
    sourcing: ["fin-buy-pevc", "fin-buy-ir"],
    screening: ["fin-buy-analyst"],
    dd: ["fin-acct-fdd"],
    ic: ["fin-buy-pm"],  // 投委会拍板
    close: ["fin-acct-corp", "fin-ops-back"],  // 基金财务 + 交割运营
    portfolio: ["fin-buy-postinv"],
    exit: ["fin-ibd-ecm"],  // 退出 / 资本市场
  },
  trust: {
    source: ["fin-corp-rm", "fin-corp-credit"],  // 项目获取
    dd: ["fin-acct-fdd", "fin-ops-risk"],
    setup: ["fin-wealth-pb", "fin-wealth-advisor"],
    manage: ["fin-ops-back"],
    exit: ["fin-ops-compliance"],
  },
  wealth: {
    kyc: ["fin-wealth-pb", "fin-ops-compliance"],
    plan: ["fin-wealth-advisor", "fin-buy-analyst"],
    implement: ["fin-wealth-broker", "fin-ops-back"],
    review: ["fin-buy-postinv"],  // 检视再平衡
    legacy: ["fin-ins-product"],
  },
  bigdata: {
    "l1-ingest": ["net-data-de", "net-eng-datadev"],
    "l2-store": ["net-data-de", "net-eng-dba", "net-eng-arch"],
    "l3-compute": ["net-eng-datadev", "net-data-de", "net-algo-mlplat"],
    "l4-serve": ["net-data-analyst", "net-data-bi", "net-data-ds", "net-algo-mining"],
    "l5-product": ["net-pd-data", "net-data-gov", "net-data-growth"],
  },
  iot: {
    "l1-device": ["net-eng-embed"],
    "l2-edge": ["net-eng-net", "net-eng-embed"],
    "l3-cloud": ["net-eng-be", "net-eng-arch", "net-data-de", "net-eng-sec"],
    "l4-app": ["net-pd-b", "net-eng-fullstack"],
  },
  infosec: {
    identify: ["net-eng-pentest", "net-eng-sec"],
    protect: ["net-eng-sec", "net-eng-arch"],
    detect: ["net-eng-soc", "net-eng-sec", "net-algo-risk"],
    respond: ["net-eng-soc", "net-eng-sec"],
    recover: ["net-eng-devops", "net-eng-sre"],
    govern: ["net-eng-sec"],
  },
  social: {
    supply: ["net-ops-community", "net-ops-newmedia"],
    produce: ["net-ops-content", "net-mktg-content", "net-des-visual", "net-des-motion", "net-eng-av"],
    distribute: ["net-algo-rec", "net-algo-search", "net-algo-nlp", "net-algo-cv", "net-algo-risk"],
    consume: ["net-ops-user", "net-ops-growth", "net-pd-c", "net-des-ux", "net-des-uxr"],
    monetize: ["net-ops-monetize", "net-ops-live", "net-pd-biz", "net-algo-ads", "net-mktg-mediabuy", "net-mktg-social"],
    reflow: ["net-data-analyst", "net-data-ds", "net-ops-data", "net-data-bi"],
  },
  locallife: {
    supply: ["net-sales-bd", "net-sales-rep", "net-sales-ka", "net-sales-channel"],
    onboard: ["net-ops-merchant", "net-ops-ecom", "net-ops-product", "net-pd-b"],
    traffic: ["net-mktg-mediabuy", "net-ops-campaign", "net-mktg-sem", "net-ops-growth"],
    match: ["net-pd-strategy", "net-algo-search", "net-ops-strategy", "net-algo-rec"],
    fulfill: ["net-corp-scm", "net-ops-platform"],
    retain: ["net-ops-user", "net-ops-private", "net-algo-risk"],
    data: ["net-data-analyst", "net-data-ds", "net-ops-data"],
  },
  /* 新零售(全渠道 hub)无 owner 目录 —— 同 social/locallife 范式:名册走互联网目录的
     白领岗(才归互联网职能族、目录才显示全),门店/买手的零售味留在运转图席位里。 */
  newretail: {
    sourcing: ["net-ops-product", "net-ops-merchant"],
    store: ["net-ops-platform", "net-ops-campaign"],
    instant: ["net-ops-ecom", "net-ops-live"],
    private: ["net-ops-private", "net-ops-group", "net-ops-community"],
    omni: ["net-ops-user", "net-ops-growth", "net-pd-b", "net-corp-scm"],
    data: ["net-ops-data", "net-data-analyst"],
  },
};

/** 运转图席位 → 目录岗位的显式链接。
    详情页要「一页两段」（上段=岗位本身的职级纵深，下段=它在运转图里的位置），
    就得知道一个席位对应目录里的哪个岗。仍走显式对照、不做名字猜测：候选只在
    该席位所在环节的名册里取，逐条人工过。
    748 个席位里 349 个有对应；其余没有，而且这不是遗漏——两套数据的粒度本来
    不同：运转图画的是「这条价值链上谁在干活」，含数控机床操作员、挂号接待员、
    叉车工这类一线与支持岗，也含副总裁、董事这类以职级命名的席位；目录收的是
    「能搜索、能看职级阶梯的岗位名」。没有对应的席位，详情页只出下半段。 */
export const SEAT_CAT: Record<string, Record<string, string>> = {
  consumer: {
    "cs-merch": "cons-merch",  // 商品企划 / 买手 → 买手 / 商品企划
    "cs-insight": "cons-insight",  // 消费者洞察 → 消费者洞察 / 市场研究
    "cs-rd": "cons-foodrd",  // 产品研发（配方 / 结构） → 食品研发
    "cs-design": "cons-designer",  // 设计 / 版型 → 服装 / 家居设计师
    "cs-pkg": "cons-pkg",  // 包装 / 工业设计 → 包装 / 工业设计
    "cs-purchase": "cons-purchase",  // 采购 / 寻源 → 采购
    "cs-plan": "cons-plan",  // 计划 / PMC → 计划 / PMC
    "cs-qa": "cons-reg",  // 品控 / 法规 QA → 法规 / 品控 QA
    "cs-brand": "cons-brand-mgr",  // 品牌经理 → 品牌经理
    "cs-content": "cons-content",  // 内容 / 达人种草 → 内容营销 / 直播
    "cs-ka": "cons-ka",  // KA / 渠道销售 → KA / 大客户
    "cs-distributor": "cons-distributor",  // 经销商管理 → 经销商管理
    "cs-store": "cons-store",  // 门店店长 / 零售运营 → 门店店长 / 零售运营
    "cs-ecom": "cons-ecom",  // 电商 / 直播运营 → 电商运营
    "cs-vm": "cons-visual",  // 陈列 / 视觉营销 → 陈列 / 视觉营销
    "cs-member": "cons-member",  // 会员 / 私域运营 → 会员 / 私域运营
    "cs-service": "cons-service",  // 售后 / 安装服务 → 售后 / 安装服务
    "cs-gm": "cons-gm",  // 品牌总经理 / 操盘手 → 品牌总经理 / 操盘手
  },
  manufacturing: {
    "mfg-mech-eng": "mfg-mech",  // 机械工程师 → 机械设计工程师
  },
  healthcare: {
    "hc-physician": "hc-doctor",  // 全科医生 → 医生 / 医师
    "hc-rn": "hc-nurse",  // 注册护士 → 护士 / 护理
    "hc-lpn": "hc-nurse",  // 执业实用护士 → 护士 / 护理
    "hc-radtech": "hc-tech",  // 影像技师 → 医技（影像 / 检验）
    "hc-pharmacist": "hc-pharm",  // 药师 → 药师
  },
  gamedev: {
    "gm-designer": "game-des-system",  // 游戏策划 / 系统设计 → 系统策划
    "gm-level": "game-des-level",  // 关卡设计师 → 关卡策划
    "gm-narrative": "game-des-narrative",  // 叙事设计师 → 文案 / 剧情策划
    "gm-concept": "game-art-concept",  // 概念美术 / 原画 → 原画
    "gm-anim": "game-art-anim",  // 动画师 → 动作 / 动画
    "gm-engine": "game-eng-graphics",  // 引擎 / 图形程序 → 图形程序
    "gm-audio": "game-audio-sfx",  // 音频设计师 → 音效设计
    "gm-pub": "game-pub-publish",  // 游戏发行 → 游戏发行
    "gm-ua": "game-pub-ua",  // 买量投放 / 广告优化 → 买量投放 / 广告优化师
    "gm-liveops": "game-pub-gameops",  // 游戏运营 / Liveops → 游戏运营
    "gm-esports": "game-pub-esports",  // 电竞 / 社区运营 → 电竞运营
    "gm-producer": "game-pm-producer",  // 制作人 / Producer → 游戏制作人 / Producer
  },
  "ai-infra": {
    "ai-rs": "aii-llm",  // 研究科学家 → 大模型算法研究员
    "ai-mle": "aii-ml",  // 机器学习工程师 → 机器学习工程师
    "ai-pm": "aii-pm",  // AI 产品经理 → AI 产品经理
  },
  ecommerce: {
    "ec-buyer": "cons-purchase",  // 买手 / 采购 → 采购
  },
  consulting: {
    "co-partner": "cons-partner",  // 合伙人 → 合伙人
    "co-em": "cons-em",  // 项目经理 → 项目经理
    "co-analyst": "cons-analyst",  // 分析师 → 咨询分析师
    "co-impl": "cons-erp",  // 实施顾问 → ERP / 系统实施顾问
  },
  biopharma: {
    "bio-med-chem": "pharma-medchem",  // 药物化学家 → 药物化学 / CADD
    "bio-comp-bio": "pharma-bioinfo",  // 计算生物学家 → 生物信息 / 计算
    "bio-ai-discovery": "pharma-drugrd",  // AI 药物发现科学家 → 药物研发科学家
    "bio-pharm-tox": "pharma-pharmacol",  // 药理毒理学家 → 药理 / 毒理
    "bio-cmc": "pharma-cmc",  // CMC 工艺开发 → CMC / 工艺开发
    "bio-clin-ops": "pharma-crc",  // 临床运营 / CRA → 临床协调员
    "bio-biostat": "pharma-stat",  // 生物统计师 → 生物统计 / 统计编程
    "bio-cdm": "pharma-dm",  // 临床数据管理 → 数据管理
    "bio-ra": "pharma-ra",  // 注册事务 → 注册
    "bio-msl": "pharma-msl",  // 医学联络官 (MSL) → 医学联络官
    "bio-market-access": "pharma-access",  // 市场准入 → 市场准入
  },
  education: {
    "edu-trainer": "edu-vocteacher",  // 培训讲师 → 职业技能讲师
    "edu-curriculum": "edu-rd",  // 教研 / 课程设计 → 教研
    "edu-ta": "edu-ta",  // 助教 → 助教 / 答疑老师
    "edu-career": "edu-career",  // 升学 / 就业指导 → 就业指导
  },
  film: {
    "film-writer": "media-film",  // 编剧 → 编剧 / 影视
    "film-director": "media-director",  // 导演 → 导演 / 制片
    "film-producer": "media-producer",  // 制片人 → 内容制作
    "film-dop": "media-camera",  // 摄影指导 → 摄影 / 摄像
    "film-editor": "media-editing",  // 剪辑师 → 剪辑 / 后期
  },
  semiconductor: {
    "sc-architect": "semi-arch",  // 芯片架构师 → 芯片架构师
    "sc-digital-de": "semi-digital",  // 数字 IC 设计工程师 → 数字 IC 设计
    "sc-analog-de": "semi-analog",  // 模拟 IC 设计工程师 → 模拟 IC 设计
    "sc-dv": "semi-verify",  // 验证工程师（DV） → 验证工程师
    "sc-pd": "semi-pd",  // 物理设计工程师（后端） → 物理设计 / PR
    "sc-process": "semi-process",  // 工艺 / 器件工程师 → 工艺工程师
    "sc-yield": "semi-yield",  // 良率工程师 → 良率工程师
    "sc-test": "semi-test",  // 测试工程师 → 封装测试
  },
  saas: {
    "saas-impl": "ent-impl",  // 实施顾问 → 实施顾问
    "saas-csm": "ent-csm",  // 客户成功经理 → 客户成功经理
    "saas-pm": "ent-pm",  // 产品经理 → SaaS 产品经理
  },
  internet: {
    "in-pm-c": "net-pd-c",  // C 端产品经理 → C 端产品经理
    "in-ux": "net-des-ux",  // 交互设计师 / UX → UX / 交互设计师
    "in-be": "net-eng-be",  // 后端开发 → 后端开发
    "in-algo": "net-algo-search",  // 推荐 / 搜索算法 → 搜索算法
    "in-ops-user": "net-ops-user",  // 用户运营 → 用户运营
    "in-sales": "net-sales-rep",  // 销售 / 客户经理 → 销售代表
  },
  social: {
    "so-content-ops": "net-ops-content",  // 内容运营 → 内容运营
    "so-rec-algo": "net-algo-rec",  // 推荐算法工程师 → 推荐算法
    "so-pm-c": "net-pd-c",  // C 端产品经理 → C 端产品经理
    "so-growth": "net-ops-growth",  // 用户增长 → 增长运营
    "so-ad-pm": "net-pd-biz",  // 商业产品经理（广告产品） → 商业产品经理
    "so-live-ops": "net-ops-live",  // 直播运营 → 直播运营
    "so-data": "net-data-ds",  // 数据分析师 / 科学家 → 数据科学家
  },
  locallife: {
    "ll-bd": "net-sales-bd",  // 地推 / 商务拓展（BD） → BD 商务拓展
    "ll-merchops": "net-ops-merchant",  // 商家运营 → 商家运营
    "ll-catops": "net-ops-ecom",  // 品类运营 → 电商运营
    "ll-scm": "net-corp-scm",  // 供应链 / 仓配（前置仓） → 供应链
    "ll-data": "net-data-analyst",  // 数据分析师 → 数据分析师
  },
  newretail: {
    "nr-online": "net-ops-ecom",  // 线上商城 / 电商运营 → 电商运营
    "nr-private": "net-ops-group",  // 私域 / 社群运营 → 社群运营
    "nr-data": "net-data-analyst",  // 零售数据分析 → 数据分析师
  },
  finance: {
    "fi-audit": "fin-acct-audit",  // 审计师 → 审计师
    "fi-corpfin": "fin-acct-corp",  // 企业财务 / FP&A → 企业财务
    "fi-risk": "fin-ops-risk",  // 风险管理 → 风险管理
    "fi-compliance": "fin-ops-compliance",  // 合规 / 反洗钱 → 合规 / 反洗钱
    "fi-actuary": "fin-ins-actuary",  // 精算师 → 精算师
    "fi-underwriter": "fin-ins-underwrite",  // 核保 → 核保
    "fi-claims": "fin-ins-claims",  // 理赔 → 理赔
    "fi-research": "fin-res-analyst",  // 行业分析师 → 行业分析师
    "fi-chief": "fin-res-chief",  // 首席分析师 → 首席分析师
    "fi-pm": "fin-buy-pm",  // 基金经理 → 基金经理
    "fi-buy": "fin-buy-analyst",  // 买方研究员 → 买方研究员
    "fi-quant": "fin-quant-qr",  // 量化研究员 → 量化研究员
    "fi-trader": "fin-mkt-trader",  // 交易员 → 交易员
    "fi-salestrading": "fin-mkt-sales",  // 销售交易 → 销售交易
    "fi-ibd": "fin-ibd-exec",  // 投行承做 → 投行承做 / 执行
    "fi-corprm": "fin-corp-rm",  // 对公客户经理 → 对公客户经理
    "fi-fintech": "fin-ft-product",  // 金融产品 / 金融科技 → 金融产品经理
    "fi-pb": "fin-wealth-pb",  // 私人银行家 → 私人银行家
    "fi-wealth": "fin-retail-wealth",  // 理财经理 → 理财经理
    "fi-advisor": "fin-wealth-advisor",  // 投资顾问 / 经纪 → 投资顾问
  },
  agency: {
    "ad-account-lead": "ad-accountdir",  // 客户总监 → 客户总监
    "ad-copywriter": "ad-copy",  // 文案 → 文案
    "ad-art-director": "ad-art",  // 美术指导 → 美术指导 / 设计
    "ad-media-buyer": "ad-media",  // 媒介投放 → 媒介 / 投放
  },
  cloud: {
    "cl-sre": "cld-sre",  // 站点可靠性工程师 SRE → SRE / 稳定性
    "cl-sec": "cld-security",  // 云安全工程师 → 云安全
    "cl-sa": "cld-sa",  // 解决方案架构师 → 云解决方案架构师
  },
  bigdata: {
    "bd-ingest": "net-data-de",  // 数据采集 / 埋点工程师 → 数据工程师 / 数仓
    "bd-rt": "net-data-de",  // 实时计算工程师 → 数据工程师 / 数仓
    "bd-dba": "net-eng-dba",  // 大数据运维 / DBA → 数据库 DBA
    "bd-dev": "net-eng-datadev",  // 大数据开发工程师 → 数据开发工程师
    "bd-analyst": "net-data-analyst",  // 数据分析师 → 数据分析师
    "bd-bi": "net-data-bi",  // BI 工程师 → BI 工程师
    "bd-ds": "net-data-ds",  // 数据科学家 → 数据科学家
    "bd-product": "net-pd-data",  // 数据产品经理 → 数据产品经理
    "bd-govern": "net-data-gov",  // 数据治理 / 质量 → 数据治理
  },
  iot: {
    "iot-data": "net-data-de",  // IoT 数据工程师 → 数据工程师 / 数仓
    "iot-sec": "net-eng-sec",  // IoT 安全工程师 → 安全工程师
  },
  infosec: {
    "sec-pentest": "net-eng-pentest",  // 渗透测试 / 红队 → 渗透测试 / 红队
    "sec-appsec": "net-eng-sec",  // 安全开发 / AppSec → 安全工程师
  },
  logistics: {
    "lg-dispatcher": "log-transport",  // 运输调度员 → 运输 / 调度
  },
  energy: {
    "en-elec-eng": "egy-elec",  // 电力系统工程师 → 电气工程师
  },
  insurance: {
    "ins-actuary": "ins-actuary",  // 精算师 → 精算师
    "ins-underwriter": "ins-uw",  // 核保员 → 核保
    "ins-adjuster": "ins-claim",  // 理赔核定员 → 理赔 / 核赔
  },
  construction: {
    "cn-architect": "bld-arch",  // 建筑师 → 建筑设计师
    "cn-struct": "bld-struct",  // 结构工程师 → 结构工程师
    "cn-pm": "bld-pm",  // 项目经理 → 施工 / 项目管理
  },
  automotive: {
    "au-body": "auto-bodyeng",  // 车身工程师 → 车身工程师
    "au-chassis": "auto-chassis",  // 底盘工程师 → 底盘工程师
    "au-pm": "auto-prod",  // 生产经理 → 生产管理
  },
  telecom: {
    "tel-rf": "tel-opt",  // 无线网络优化工程师 → 网络优化
  },
  fintech: {
    "fin-recon": "fte-settle",  // 清结算对账会计 → 清结算
    "fin-risk": "fte-riskstrategy",  // 风控策略专家 → 风控策略
    "fin-pm": "fte-pay",  // 支付产品经理 → 支付产品
  },
  legal: {
    "lw-paralegal": "law-paralegal",  // 律师助理 / paralegal → 律师助理 / 法务专员
    "lw-litigator": "law-litigation",  // 诉讼律师 → 诉讼律师
    "lw-compliance": "law-compliance",  // 合规 / 利冲 → 合规
    "lw-ip": "law-ip",  // 知识产权律师 → 知识产权
  },
  trade: {
    "td-sales": "trd-sales",  // 外贸业务员 → 外贸业务员
    "td-cross": "trd-cross",  // 跨境电商运营 → 跨境电商运营
    "td-sourcing": "trd-sourcing",  // 采购 / 买手 → 采购 / 买手
    "td-merch": "trd-merchandiser",  // 跟单 → 跟单 / 船务
    "td-qc": "trd-qc",  // 验货 / QC → 验货 / QC
    "td-intl": "trd-intl",  // 国际物流 / 货代 → 国际物流 / 货代
    "td-finance": "trd-finance",  // 外贸财务 / 结汇 → 外贸金融 / 信保
  },
  "hr-services": {
    "hr-headhunter": "hrs-headhunter",  // 猎头顾问 → 猎头顾问
    "hr-rpo": "hrs-rpo",  // RPO 顾问 → RPO 顾问
  },
  hospitality: {
    "hs-reservation": "hos-revenue",  // 预订 / 收益管理 → 收益管理
    "hs-ota": "hos-ota",  // OTA 运营 → OTA 运营
    "hs-frontdesk": "hos-frontoffice",  // 前厅 / 接待 → 前厅 / 宾客服务
    "hs-hotelmgr": "hos-hotel",  // 酒店运营管理 → 酒店运营管理
    "hs-fnb": "hos-fnb",  // 餐饮运营 / 店长 → 餐饮运营 / 店长
    "hs-local": "hos-local",  // 本地生活运营 → 本地生活运营
    "hs-housekeeping": "hos-housekeeping",  // 客房 / 后勤 → 客房 / 工程
  },
  retail: {
    "rt-buyer": "ret-buyer",  // 买手 / 采购 → 买手 / 采购
    "rt-category": "ret-category",  // 品类管理 → 品类管理
    "rt-vm": "ret-vm",  // 陈列 / VM → 陈列 / VM
    "rt-storemgr": "ret-storemgr",  // 店长 / 门店经理 → 店长 / 门店经理
    "rt-supervisor": "ret-supervisor",  // 督导 / 区域经理 → 督导 / 区域经理
    "rt-member": "ret-member",  // 会员运营 → 会员 / 私域运营
    "rt-omni": "ret-omni",  // 全渠道 / 零售数字化 → 全渠道运营
  },
  public: {
    "pb-civil": "pub-civil",  // 公务员 / 科员 → 公务员 / 公共管理
    "pb-policy": "pub-policy",  // 政策研究 → 政策研究
    "pb-officer": "pub-ngo",  // 项目 / 业务办理 → 公益 / 项目官员
    "pb-ngo": "pub-ngo",  // 公益 / 项目官员 → 公益 / 项目官员
  },
  bank: {
    "bk-retail-rm": "fin-retail-wealth",  // 零售客户经理 / 理财经理 → 理财经理
    "bk-corp-rm": "fin-corp-rm",  // 对公客户经理 → 对公客户经理
    "bk-credit": "fin-corp-credit",  // 信贷经理（尽调） → 信贷经理
    "bk-approver": "fin-ops-approve",  // 授信审批官 → 信贷审批
    "bk-risk": "fin-ops-risk",  // 风险管理 → 风险管理
    "bk-aml": "fin-ops-compliance",  // 合规 / 反洗钱 → 合规 / 反洗钱
  },
  securities: {
    "sec-orig": "fin-ibd-orig",  // 承揽（项目开发） → 承揽
    "sec-exec": "fin-ibd-exec",  // 投行承做 → 投行承做 / 执行
    "sec-ic": "fin-ibd-ic",  // 内核 / 质控 → 内核 / 质控
    "sec-sponsor": "fin-ibd-sponsor",  // 保荐代表人 → 保荐代表人
    "sec-ecm": "fin-ibd-ecm",  // 承销 / 资本市场 → 承销 / 资本市场部
    "sec-research": "fin-res-analyst",  // 卖方行业分析师 → 行业分析师
    "sec-st": "fin-mkt-sales",  // 销售交易 / 配售 → 销售交易
  },
  funds: {
    "fd-analyst": "fin-buy-analyst",  // 行业研究员 → 买方研究员
    "fd-quant": "fin-quant-qr",  // 量化研究员 → 量化研究员
    "fd-pm": "fin-buy-pm",  // 基金经理 → 基金经理
    "fd-trader": "fin-mkt-trader",  // 交易员 → 交易员
    "fd-risk": "fin-ops-risk",  // 风控 / 绩效 → 风险管理
  },
  wealth: {
    "wm-pb": "fin-wealth-pb",  // 私人银行家 → 私人银行家
    "wm-ic": "fin-wealth-advisor",  // 投资顾问 / 投研 → 投资顾问
  },
  electronics: {
    "ov-ic": "semi-digital",  // 数字 IC 设计工程师 → 数字 IC 设计
    "ov-fae": "semi-fae",  // 现场应用工程师（FAE） → 现场应用工程师 / FAE
    "ov-pe": "el-pe",  // 工艺工程师（PE） → 工艺工程师（PE）
    "ov-sqe": "el-sqe",  // 供应商质量工程师（SQE） → 质量工程师（QE/SQE）
    "ov-hw": "hw-hardware",  // 硬件工程师 → 硬件工程师
    "ov-plan": "tel-plan",  // 网络规划工程师 → 网络规划工程师
    "ov-kam": "tel-kam",  // 政企客户经理 → 政企客户经理
  },
  "smart-hardware": {
    "shw-pm": "hw-pm",  // 硬件产品经理 → 硬件产品经理
    "shw-id": "hw-id",  // 工业设计师（ID） → 工业设计师（ID）
    "shw-mech": "hw-structure",  // 结构工程师 → 结构工程师
    "shw-ee": "hw-hardware",  // 硬件工程师 → 硬件工程师
    "shw-layout": "hw-pcb",  // PCB Layout 工程师 → PCB Layout 工程师
    "shw-fw": "hw-embedded",  // 嵌入式软件工程师 → 嵌入式软件工程师
    "shw-te": "hw-test",  // 硬件测试工程师 → 硬件测试工程师
  },
  netequip: {
    "neq-am": "tel-kam",  // 客户经理 → 政企客户经理
  },
  components: {
    "cmp-npi": "hw-npi",  // NPI 工程师 → NPI 工程师
    "cmp-pmc": "el-pmc",  // 生产计划（PMC） → 生产计划（PMC）
    "cmp-buyer": "el-sourcing",  // 电子物料采购 → 电子物料采购
    "cmp-smt": "el-smt",  // SMT 工程师 → SMT 工程师
    "cmp-pe": "el-pe",  // 工艺工程师（PE） → 工艺工程师（PE）
    "cmp-qe": "el-sqe",  // 质量工程师（QE/SQE） → 质量工程师（QE/SQE）
  },
  "pharma-overview": {
    "pho-drugrd": "pharma-drugrd",  // 药物研发科学家 → 药物研发科学家
    "pho-devrd": "pharma-devrd",  // 医疗器械研发工程师 → 医疗器械研发工程师
    "pho-cpm": "pharma-cpm",  // 临床项目经理 → 临床项目经理
    "pho-cra": "pharma-cra",  // 临床监查员（CRA） → 临床监查员
    "pho-ra": "pharma-ra",  // 注册专员（RA） → 注册
    "pho-pm": "pharma-pm",  // 医药产品经理 → 医药产品经理
    "pho-mr": "pharma-mr",  // 医药代表 → 医药代表
    "pho-doctor": "hc-doctor",  // 临床医生 → 医生 / 医师
    "pho-pharm": "hc-pharm",  // 医院药师 → 药师
  },
  "md-device": {
    "mdv-rd": "pharma-devrd",  // 器械研发工程师 → 医疗器械研发工程师
    "mdv-sw": "pharma-swrd",  // 医疗软件工程师 → 医疗软件工程师
    "mdv-clin": "pharma-clineval",  // 临床评价专员 → 临床评价专员
    "mdv-ra": "pharma-ra",  // 器械注册（RA） → 注册
    "mdv-qa": "pharma-qms",  // 质量体系（QA） → 质量体系 / QA
    "mdv-app": "pharma-app",  // 临床应用专员 → 临床应用专员
    "mdv-sales": "pharma-sales",  // 器械销售 → 器械 / IVD 销售
  },
  "md-ivd": {
    "ivd-rd": "pharma-reagent",  // 试剂研发工程师 → 试剂研发工程师
    "ivd-instr": "pharma-instr",  // 仪器研发工程师 → 仪器研发工程师
    "ivd-ra": "pharma-ra",  // IVD 注册专员 → 注册
    "ivd-fse": "pharma-fse",  // 装机工程师 / FSE → 装机工程师 / FSE
    "ivd-sales": "pharma-sales",  // IVD 销售 → 器械 / IVD 销售
  },
  "md-cro": {
    "cro-pm": "pharma-cpm",  // CRO 项目经理 → 临床项目经理
    "cro-cra": "pharma-cra",  // 临床监查员（CRA） → 临床监查员
    "cro-crc": "pharma-crc",  // 临床协调员（CRC） → 临床协调员
    "cro-dm": "pharma-dm",  // 数据管理（DM） → 数据管理
    "cro-stat": "pharma-stat",  // 统计与编程（SP） → 生物统计 / 统计编程
    "cro-mw": "pharma-mw",  // 医学写作 → 医学写作
  },
  "md-commercial": {
    "mcm-pm": "pharma-pm",  // 产品经理 → 医药产品经理
    "mcm-access": "pharma-access",  // 市场准入经理 → 市场准入
    "mcm-msl": "pharma-msl",  // 医学联络官（MSL） → 医学联络官
    "mcm-rep": "pharma-mr",  // 医药代表 → 医药代表
    "mcm-kam": "pharma-ka",  // 大客户经理（KA） → 大客户经理 / KA
  },
  "auto-ev": {
    "aev-cell": "auto-cell",  // 电芯研发工程师 → 电芯研发工程师
    "aev-bms": "auto-bms",  // BMS 软件工程师 → BMS 软件工程师
    "aev-motor": "auto-motor",  // 电驱 / 电控工程师 → 电驱 / 电控工程师
    "aev-integrate": "auto-vehicle",  // 整车集成工程师 → 整车集成
  },
  "auto-adas": {
    "ada-data": "auto-data",  // 数据闭环工程师 → 智驾数据工程师
    "ada-sim": "auto-sim",  // 仿真工程师 → 仿真工程师
    "ada-test": "auto-adtest",  // 智驾测试工程师 → 智驾测试工程师
  },
  "auto-parts": {
    "apt-pm": "auto-pm",  // 项目经理（定点） → 项目经理（定点）
    "apt-dv": "auto-dv",  // 试验 / DV 工程师 → 试验 / DV 工程师
    "apt-sqe": "auto-sqe",  // 供应商质量工程师（SQE） → 供应商质量工程师
    "apt-qe": "auto-qe",  // 质量工程师 → 质量工程师
  },
  "mfg-equipment": {
    "eqp-sales": "mfg-sales",  // 销售工程师 → 销售工程师
    "eqp-elec": "mfg-elecdesign",  // 电气设计工程师 → 电气设计工程师
    "eqp-service": "mfg-service",  // 设备安装 / 售后 → 设备安装 / 售后
  },
  "mfg-automation": {
    "atm-sim": "mfg-ie",  // 工艺仿真工程师 → 工业工程师 / IE
    "atm-robot": "mfg-robot",  // 机器人调试工程师 → 机器人调试工程师
  },
  "mfg-electrical": {
    "elq-pilot": "mfg-test",  // 试验 / 型式试验工程师 → 试验 / 测试工程师
    "elq-sales": "mfg-sales",  // 行业销售 / 渠道 → 销售工程师
    "elq-quality": "mfg-quality",  // 质量工程师 → 质量工程师
  },
  "mfg-instrument": {
    "inm-rd": "mfg-instrrd",  // 仪器研发工程师 → 仪器研发工程师
    "inm-sales": "mfg-sales",  // 仪器销售 → 销售工程师
    "inm-app": "mfg-fae",  // 应用工程师 → 技术支持 / FAE
  },
  "mfg-materials": {
    "nmat-rd": "mfg-matrd",  // 材料研发工程师 → 材料研发工程师
  },
  "mfg-aero": {
    "aero-struct": "mfg-aerostruct",  // 结构 / 强度工程师 → 航空结构 / 强度工程师
    "aero-assy": "mfg-aeroassy",  // 总装工艺工程师 → 总装工艺工程师
    "aero-test": "mfg-test",  // 试飞 / 试验工程师 → 试验 / 测试工程师
  },
  "cons-food": {
    "fnb-rd": "cons-foodrd",  // 食品研发工程师 → 食品研发
    "fnb-qa": "cons-reg",  // 法规 / 品控（QA） → 法规 / 品控 QA
    "fnb-scm": "cons-supply",  // 供应链 / 生产 → 供应链
    "fnb-tm": "cons-brand-mgr",  // 品类 / 品牌经理 → 品牌经理
    "fnb-ecom": "cons-ecom",  // 电商运营 → 电商运营
  },
  "cons-apparel": {
    "apr-visual": "cons-visual",  // 陈列 / 视觉营销 → 陈列 / 视觉营销
    "apr-retail": "cons-store",  // 零售 / 店长 → 门店店长 / 零售运营
  },
  "cons-home": {
    "hfn-supply": "cons-supply",  // 供应链 / 生产 → 供应链
    "hfn-store": "cons-store",  // 门店 / 零售运营 → 门店店长 / 零售运营
    "hfn-ecom": "cons-ecom",  // 家居电商运营 → 电商运营
  },
  "cons-appliance": {
    "hap-struct": "cons-hwstruct",  // 家电结构工程师 → 家电结构工程师
    "hap-elec": "cons-hwelec",  // 家电电控工程师 → 家电电控工程师
  },
  "cons-beauty": {
    "cos-formula": "cons-formula",  // 配方师 → 配方师（美妆）
    "cos-oem": "cons-supply",  // 供应链 / 代工管理 → 供应链
    "cos-live": "cons-ecom",  // 直播 / 电商运营 → 电商运营
  },
  "cons-jewelry": {
    "jwl-design": "cons-jewdesign",  // 珠宝设计师 → 珠宝设计师
    "jwl-craft": "cons-purchase",  // 采购 / 镶嵌工艺 → 采购
    "jwl-store": "cons-store",  // 门店 / 珠宝顾问 → 门店店长 / 零售运营
  },
  "re-develop": {
    "red-invest": "bld-dev",  // 投资拓展 → 房地产开发 / 投拓
    "red-marketing": "bld-marketing",  // 地产营销 / 策划 → 地产营销 / 策划
    "red-property": "bld-property",  // 交付 / 物业 → 物业运营
  },
  "arch-design": {
    "acd-lead": "bld-arch",  // 项目负责人 / 主创建筑师 → 建筑设计师
    "acd-concept": "bld-arch",  // 方案 / 概念设计师 → 建筑设计师
    "acd-arch": "bld-arch",  // 建筑设计师 → 建筑设计师
    "acd-struct": "bld-struct",  // 结构工程师 → 结构工程师
    "acd-mep": "bld-mepdesign",  // 机电设计师 → 机电设计师
    "acd-bim": "bld-bim",  // BIM 工程师 → BIM 工程师
  },
  "mep-eng": {
    "mpe-design": "bld-mepdesign",  // 机电深化设计 → 机电设计师
    "mpe-procure": "bld-procure",  // 机电采购 → 招采
    "mpe-install": "bld-pm",  // 机电施工安装 → 施工项目管理（原对应岗位已删）
    "mpe-commission": "bld-chiefeng",  // 调试与验收 → 项目总工
  },
  "cost-consult": {
    "cca-cost": "bld-cost",  // 造价工程师 → 造价工程师
    "cca-supervisor": "bld-supervisor",  // 监理工程师 → 监理工程师
  },
  "comm-re": {
    "cmre-leasing": "bld-leasing",  // 招商经理 → 招商经理
    "cmre-ops": "bld-mall",  // 商业运营经理 → 商业运营
    "cmre-asset": "bld-asset",  // 资产管理 → 资产管理
  },
  "energy-overview": {
    "eno-dev": "egy-newdev",  // 能源项目开发 → 新能源开发
    "eno-power": "egy-elec",  // 电气 / 发电工程师 → 电气工程师
    "eno-storage": "egy-storage",  // 储能 / 系统工程师 → 储能工程师
    "eno-sales": "egy-sales",  // 能源销售 / 售电 → 能源销售 / 售电
  },
  "ne-solar": {
    "pvs-dev": "egy-newdev",  // 电站开发工程师 → 新能源开发
    "pvs-epc": "egy-epc",  // EPC 项目经理 → EPC 项目经理
    "pvs-grid": "egy-grid",  // 并网工程师 → 并网工程师
  },
  "ne-storage": {
    "ess-design": "egy-storage",  // 储能系统工程师 → 储能工程师
    "ess-bms": "egy-elec",  // BMS / PCS 工程师 → 电气工程师
    "ess-commission": "egy-commission",  // 储能调试工程师 → 调试工程师
  },
  "ne-battery": {
    "pwb-material": "egy-matbatt",  // 电池材料工程师 → 电池材料工程师
    "pwb-cell": "egy-cell",  // 电芯工艺工程师 → 电芯工艺工程师
  },
  "env-protect": {
    "env-assess": "egy-envassess",  // 环评工程师 → 环评工程师
  },
  "chem-ind": {
    "chm-rd": "egy-chemrd",  // 化工研发工程师 → 化工研发工程师
    "chm-sales": "egy-chemsales",  // 化工销售 / 技术服务 → 化工销售
  },
  petro: {
    "pgc-drill": "egy-petro",  // 钻采 / 油田工程师 → 石油 / 油气工程师
    "pgc-refine": "egy-refine",  // 炼化工艺工程师 → 炼化工艺工程师
  },
  "media-overview": {
    "mdo-distribute": "media-newmedia",  // 分发 / 新媒体运营 → 新媒体运营
  },
  "media-news": {
    "nwp-reviewer": "media-reviewer",  // 审校 / 编审 → 审校 / 编审
  },
  "media-ent": {
    "entm-promote": "media-promote",  // 宣发 / 营销 → 宣发 / 营销
  },
  "media-sports": {
    "spt-operate": "media-sportsop",  // 赛事运营 → 赛事运营
    "spt-biz": "media-sportsbiz",  // 体育商务 / 赞助 → 体育商务 / 赞助
  },
  "accounting-firm": {
    "acf-manager": "ps-auditmgr",  // 审计经理 → 审计经理
    "acf-auditor": "ps-auditor",  // 审计员 → 审计员
    "acf-tax": "ps-tax",  // 税务顾问 → 税务顾问
    "acf-partner": "cons-partner",  // 签字合伙人 → 合伙人
  },
  "tic-cert": {
    "tic-tester": "ps-tester",  // 检测工程师 → 检测工程师
    "tic-auditor": "ps-certifier",  // 认证审核员 → 认证审核员
    "tic-patent": "ps-patent",  // 专利代理师 → 专利代理师
  },
  "edu-k12": {
    "k12-counselor": "edu-counselor",  // 课程顾问 → 课程顾问 / 招生
    "k12-teacher": "edu-teacher",  // 学科 / 素质老师 → 学科老师 / 辅导
    "k12-advisor": "edu-advisor",  // 班主任 / 学管师 → 班主任 / 学管师
  },
  "edu-vocational": {
    "vct-teacher": "edu-vocteacher",  // 培训讲师 → 职业技能讲师
    "vct-career": "edu-career",  // 就业指导 / 服务 → 就业指导
  },
  "edu-preschool": {
    "pre-teacher": "edu-preteacher",  // 幼师 → 幼师
    "pre-nurse": "edu-childcare",  // 保育员 / 保健 → 保育员 / 保健
  },
  "edu-tech": {
    "edt-rd": "edu-rd",  // 教研 / 内容 → 教研
    "edt-pm": "edu-pm",  // 教育产品经理 → 教育产品经理
    "edt-growth": "edu-growth",  // 教育运营 / 投放 → 教育运营 / 投放
    "edt-data": "edu-datops",  // 学习数据分析 → 学习数据分析
  },
  "log-platform": {
    "lgp-carrier": "log-carrier",  // 运力运营 → 运力运营
    "lgp-product": "log-pm",  // 平台产品 / 算法 → 物流产品经理
  },
  "log-scm": {
    "scmg-som": "log-som",  // S&OP 经理 → S&OP 经理
  },
  "log-crossborder": {
    "cbl-customs": "log-customs",  // 关务 / 报关 → 关务 / 报关
    "cbl-overseas": "log-overseas",  // 海外仓运营 → 海外仓运营
  },
  "gov-agency": {
    "gvo-policy": "pub-policy",  // 政策研究 → 政策研究
    "gvo-secretary": "pub-secretary",  // 综合文秘 → 综合文秘
    "gvo-supervise": "pub-supervise",  // 督查 / 考核 → 督查 / 考核
  },
  "pub-nonprofit": {
    "npo-comms": "pub-fundraise",  // 公益传播 → 筹款 / 公益传播
    "npo-program": "pub-ngo",  // 项目官员 → 公益 / 项目官员
    "npo-deliver": "pub-caseworker",  // 项目执行 / 社工 → 社工 / 个案
    "npo-evaluate": "pub-evaluate",  // 评估 / 影响力 → 公益评估 / 影响力
  },
};
