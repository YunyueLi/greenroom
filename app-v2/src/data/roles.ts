/* ============================================================================
   Roles — 岗位职级图谱 (comprehensive role catalog)
   ----------------------------------------------------------------------------
   这是「行业 → 岗位族 → 岗位」的完整目录，补齐了运转图（atlas.ts）装不下的长尾
   岗位。运转图只画价值流里的十来个关键席位；这里力求把一个行业的岗位真正铺全
   （尤其互联网 / 金融 / 游戏三大线上面试主战场）。

   数据口径：BOSS直聘 / 拉勾 / 猎聘 职位类目为岗位名主源，O*NET-SOC 校验职责，
   顶层行业锚 国标 GB/T 4754-2017 + LinkedIn Industry Taxonomy v2。

   • 每个岗位挂一条职级阶梯（track → levels.ts），承载"同岗不同级要求不同"。
   • aliases 是把真实 JD 标题映射进本树的关键（各平台叫法差异极大）。
   • 一岗多挂（alsoIn）：技术美术、产品运营、增长、解决方案架构师等跨族岗位。
   • mapId 把 catalog 行业链回运转图（atlas.ts），两个视角互通。
   ============================================================================ */

import type { BL } from "./atlas";
import { levelTrackFor, type Track } from "./levels";
import { b, F, R, type CatFamily, type CatRole, type CatIndustry } from "./roles-kit";
/* 2026.07.31 覆盖度审计补进来的二十个行业。分文件放：塞回本文件会到四千行，
   而且这几批是并行写的，分开互不冲突。 */
import { NEW_INDUSTRIES_TRANSPORT } from "./ind-transport";
import { NEW_INDUSTRIES_RESOURCE } from "./ind-resource";
import { NEW_INDUSTRIES_LIGHTIND } from "./ind-lightind";
import { NEW_INDUSTRIES_CAREMED } from "./ind-caremed";
import { NEW_INDUSTRIES_LIFESVC } from "./ind-lifesvc";

export type { CatFamily, CatRole, CatIndustry };

/** 大类分区 —— 用户找自己的领域时的第一层收敛 */
export const CATALOG_SECTORS: { key: string; label: BL }[] = [
  { key: "tech", label: b("科技与互联网", "Tech & internet") },
  { key: "finance", label: b("金融与专业服务", "Finance & professional") },
  { key: "consumer", label: b("消费与传媒", "Consumer, media & marketing") },
  { key: "health", label: b("医疗与生命科学", "Health & life sciences") },
  { key: "industry", label: b("制造与工业", "Manufacturing & industry") },
  /* 生活服务这一格只在数据层用：它让医美、养老、美业、宠物、文旅、居民服务这些
     行业的职级落到通用轨（见 levels.ts 的 levelTrackFor），界面上它们按大行业
     + 细分行业两层呈现，分区不出现在界面里。 */
  { key: "life", label: b("生活服务", "Consumer services") },
  { key: "public", label: b("教育与公共", "Education, HR & public") },
];

/* role helper —— 一行一个岗位，压掉样板 */
/* ============================================================================
   互联网 / IT —— 主战场，铺全 10 个岗位族
   ============================================================================ */
const internet: CatIndustry = {
  id: "internet",
  name: b("互联网 / IT", "Internet & IT"),
  sector: "tech",
  gist: b("互联网产品、软件研发、算法与数据、增长与运营", "Products, engineering, algorithms, data, growth and ops"),
  online: 2,
  mapId: "internet",
  // 互联网是「大行业」，扇开成一组「子行业」，每个子行业挂一张自己的运转图。默认「全职能
  // 总览」（123 岗按职能族铺满的产品价值飞轮，与左侧目录对得上），其后是各子行业：电商 /
  // 社交内容 / 本地生活是业务形态飞轮，SaaS 是订阅制，游戏 / 人工智能 / 云计算复用各自
  // 已建的运转图。（在线教育 / 广告营销 / 新零售 / 物联网 / 信息安全 / 大数据 运转图待建。）
  flowTracks: [
    { id: "internet", label: b("全职能总览", "All functions"), mapId: "internet" },
    { id: "ecommerce", label: b("电商", "E-commerce"), mapId: "ecommerce" },
    { id: "social", label: b("社交内容", "Social & content"), mapId: "social" },
    { id: "locallife", label: b("本地生活", "Local services"), mapId: "locallife" },
    { id: "newretail", label: b("新零售", "New retail"), mapId: "newretail" },
    { id: "saas", label: b("企业服务 / SaaS", "SaaS"), mapId: "saas" },
    { id: "gamedev", label: b("游戏", "Gaming"), mapId: "gamedev" },
    { id: "ai-infra", label: b("人工智能", "AI & LLMs"), mapId: "ai-infra" },
    { id: "cloud", label: b("云计算", "Cloud"), mapId: "cloud" },
    { id: "bigdata", label: b("大数据", "Big data"), mapId: "bigdata" },
    { id: "iot", label: b("物联网", "IoT"), mapId: "iot" },
    { id: "infosec", label: b("信息安全", "Cybersecurity"), mapId: "infosec" },
  ],
  families: [
    F("product", b("产品", "Product"), b("定义做什么、为谁做、怎么衡量", "Defines what to build, for whom, measured how")),
    F("eng", b("研发 / 技术", "Engineering"), b("把产品需求变成可运行的系统", "Turns product needs into running systems")),
    F("algo", b("算法", "Algorithms"), b("用模型驱动推荐、搜索、广告与智能", "Models behind recommendation, search, ads, AI")),
    F("data", b("数据", "Data"), b("用数据支撑决策与增长", "Turns data into decisions and growth")),
    F("design", b("设计", "Design"), b("产品的界面、交互与体验", "The product's interface, interaction, experience")),
    F("ops", b("运营", "Operations"), b("拉新、促活、留存、变现的一线操盘", "Growth, engagement, retention, monetization")),
    F("mktg", b("市场 / 营销", "Marketing"), b("品牌传播与规模化获客", "Brand reach and scalable acquisition")),
    F("sales", b("销售 / 商务", "Sales & BD"), b("把产品变成签下的合同与营收", "Turns product into signed revenue")),
    F("corp", b("职能 / 中后台", "Corporate functions"), b("人、财、法、战略等支撑体系", "People, finance, legal, strategy backbone")),
    F("pmo", b("项目 / 交付", "Project & delivery"), b("统筹进度、资源与客户交付", "Runs schedule, resources, delivery")),
    /* 下面六族是「每个行业都有、原来一个都搜不到」的那批（2026.07.31 覆盖度审计）。
       挂在互联网这一行业下，是因为它的职能族本来就在承担跨行业中后台的角色；别的
       行业公司里的同名岗位靠别名命中同一条。 */
    F("service", b("客户服务与体验", "Customer service & experience"), b("答复、工单、投诉与体验改进", "Replies, tickets, complaints, experience")),
    F("trust", b("内容安全与平台治理", "Trust & safety"), b("审核、反作弊、账号与交易安全", "Moderation, anti-abuse, account and transaction safety")),
    F("admin", b("行政与后勤", "Administration"), b("办公场地、资产、差旅与高管支持", "Workplace, assets, travel, executive support")),
    F("entit", b("企业信息化", "Enterprise IT"), b("公司自用的系统、数据与办公设备", "The company's own systems, data, devices")),
    F("pubaff", b("政府事务与公共政策", "Public affairs"), b("监管沟通、牌照资质与政策研究", "Regulator relations, licences, policy")),
    F("devrel", b("开发者关系与技术内容", "Developer relations"), b("面向开发者的生态、文档与社区", "Developer ecosystem, docs, community")),
  ],
  roles: [
    // 产品
    /* 光秃秃的「产品经理」挂在这里：十一个行业特化岗（保险产品、云产品经理…）各自
       都带了这个别名，谁都不是它的默认解，结果搜「产品经理」出来的是最先遇到的那个。
       不带任何限定词时它指的就是消费级产品经理，所以由这一条认领。 */
    R("net-pd-c", b("C 端产品经理", "Consumer PM"), "product", b("面向大众用户的产品规划与需求设计", "Plans consumer products and requirements"), ["产品经理", "用户产品", "移动产品", "app产品经理", "c端产品", "前台产品"], { hot: true, soc: "11-2021" }),
    R("net-pd-b", b("B 端产品经理", "Enterprise PM"), "product", b("面向企业客户或内部系统的产品设计", "Designs enterprise / internal-system products"), ["企业产品", "saas产品", "中台产品", "后台产品", "平台产品", "b端产品"], { hot: true }),
    R("net-pd-data", b("数据产品经理", "Data PM"), "product", b("设计数据平台、指标体系、报表与埋点", "Data platforms, metrics, reports, tracking"), ["数据产品", "bi产品", "埋点产品"], {}),
    R("net-pd-ai", b("AI 产品经理", "AI PM"), "product", b("规划 AI / 大模型能力的产品化落地", "Productizes AI / LLM capabilities"), ["算法产品", "大模型产品", "aigc产品", "智能产品"], { hot: true, emerging: true }),
    R("net-pd-strategy", b("策略产品经理", "Strategy PM"), "product", b("设计推荐 / 搜索 / 风控等策略机制并迭代效果", "Designs recsys / search / risk strategy mechanisms"), ["策略产品", "机制产品"], { hot: true }),
    R("net-pd-biz", b("商业产品经理", "Commercial PM"), "product", b("负责广告、交易、变现类产品", "Owns ads, transactions, monetization products"), ["商业化产品", "广告产品", "变现产品"], {}),
    R("net-pd-hw", b("硬件产品经理", "Hardware PM"), "product", b("定义智能硬件 / IoT 设备并推进落地", "Defines smart-hardware / IoT devices"), ["智能硬件产品", "iot产品"], {}),
    R("net-pd-designer", b("产品设计师", "Product Designer"), "product", b("兼顾产品逻辑与交互的设计岗", "Bridges product logic and interaction"), ["pd", "产品体验设计"], { alsoIn: ["design"] }),
    R("net-pd-ba", b("需求分析师", "Business Analyst"), "product", b("把业务需求转化为产品文档", "Turns business needs into product specs"), ["业务分析师", "ba"], {}),
    R("net-pd-head", b("产品总监", "Head of Product"), "product", b("产品线整体负责人", "Owns the whole product line"), ["产品负责人", "cpo"], { track: "mgmt" }),
    // 研发 / 技术
    R("net-eng-fe", b("前端开发", "Frontend Engineer"), "eng", b("负责 Web / H5 界面与交互实现", "Builds Web / H5 UI and interaction"), ["web前端", "h5", "javascript", "vue", "react"], { hot: true, soc: "15-1254" }),
    R("net-eng-be", b("后端开发", "Backend Engineer"), "eng", b("负责服务端逻辑与接口", "Owns server-side logic and APIs"), ["java", "go", "golang", "python", "php", ".net", "node", "服务端", "后端"], { hot: true, soc: "15-1252" }),
    R("net-eng-ios", b("iOS 开发", "iOS Engineer"), "eng", b("iOS 客户端开发", "Builds the iOS client"), ["ios开发", "objective-c", "swift"], {}),
    R("net-eng-android", b("Android 开发", "Android Engineer"), "eng", b("安卓客户端开发", "Builds the Android client"), ["android开发", "kotlin", "安卓"], {}),
    R("net-eng-harmony", b("鸿蒙开发", "HarmonyOS Engineer"), "eng", b("HarmonyOS 应用开发", "Builds HarmonyOS apps"), ["鸿蒙工程师", "arkts", "harmonyos"], { emerging: true }),
    R("net-eng-fullstack", b("全栈工程师", "Full-stack Engineer"), "eng", b("前后端都能开发", "Front and back end together"), ["full stack", "全栈"], {}),
    R("net-eng-client", b("C++ 客户端开发", "Client & C++ Engineer"), "eng", b("桌面 / 高性能客户端", "Desktop / high-performance client"), ["c++", "桌面客户端", "客户端"], {}),
    R("net-eng-qa", b("测试工程师（QA）", "QA Engineer"), "eng", b("功能与质量测试", "Functional and quality testing"), ["软件测试", "功能测试", "黑盒测试", "qa"], { soc: "15-1253" }),
    R("net-eng-sdet", b("测试开发", "SDET"), "eng", b("开发测试框架与工具", "Builds test frameworks and tools"), ["测开", "sdet"], {}),
    R("net-eng-autotest", b("自动化测试", "Automation Test"), "eng", b("自动化 / 性能 / 渗透测试", "Automation / performance / pen testing"), ["性能测试", "接口测试", "渗透测试"], {}),
    R("net-eng-sre", b("运维工程师（SRE）", "Operations & SRE"), "eng", b("保障系统稳定运行", "Keeps systems reliable"), ["运维工程师", "sre", "稳定性工程师", "ops"], {}),
    R("net-eng-devops", b("DevOps 工程师", "DevOps Engineer"), "eng", b("CI/CD 与研发效能", "CI/CD and engineering productivity"), ["研发效能", "运维开发", "平台工程"], {}),
    R("net-eng-arch", b("系统架构师", "System Architect"), "eng", b("系统整体技术架构设计", "Owns overall system architecture"), ["架构师", "技术架构"], {}),
    R("net-eng-sec", b("安全工程师", "Security Engineer"), "eng", b("网络 / 应用 / 数据安全防护", "Network / app / data security"), ["网络安全", "安全攻防", "甲方安全"], { hot: true, soc: "15-1212" }),
    /* 数据安全与隐私合规原来只有法务那一侧（法律行业的「数据合规」），技术侧做这件事
       的人搜不到自己 */
    R("net-eng-datasec", b("数据安全工程师", "Data Security Engineer"), "eng", b("数据分级、脱敏、加密与出境评估落地", "Classification, masking, encryption, transfer review"), ["数据安全", "隐私工程", "数据脱敏", "数据分类分级", "个人信息保护"], {}),
    R("net-eng-privacy", b("隐私合规", "Privacy Compliance"), "eng", b("按《个人信息保护法》做合规评估与整改", "Runs privacy assessments and remediation"), ["隐私合规", "个人信息保护", "合规评估", "grc", "数据合规（技术）"], {}),
    R("net-eng-pentest", b("渗透测试工程师", "Penetration Tester"), "eng", b("模拟攻击查找漏洞，验证防护有效性", "Attack to find gaps and validate defenses"), ["渗透测试", "红队", "安全测试", "白帽"], { soc: "15-1212" }),
    R("net-eng-soc", b("安全运营分析师（SOC）", "Security Operations Analyst"), "eng", b("值守监控告警、研判安全事件与应急协同", "Watch alerts, triage incidents, coordinate response"), ["soc分析师", "安全运营", "应急响应", "蓝队"], { soc: "15-1212" }),
    R("net-eng-net", b("网络工程师", "Network Engineer"), "eng", b("网络规划与维护", "Plans and maintains networks"), ["网工", "网络运维"], {}),
    R("net-eng-dba", b("数据库 DBA", "Database Administrator"), "eng", b("数据库管理与优化", "Manages and tunes databases"), ["dba", "数据库工程师"], {}),
    R("net-eng-embed", b("嵌入式开发", "Embedded Engineer"), "eng", b("嵌入式 / 固件开发", "Embedded / firmware development"), ["固件工程师", "单片机", "mcu", "驱动开发"], {}),
    R("net-eng-av", b("音视频开发", "Audio & Video Engineer"), "eng", b("音视频编解码与流媒体", "Codecs and streaming media"), ["流媒体", "编解码", "webrtc"], {}),
    R("net-eng-graphics", b("图形与引擎工程师", "Graphics & Engine Engineer"), "eng", b("渲染与图形引擎", "Rendering and graphics engines"), ["图形学", "渲染工程师", "引擎开发"], {}),
    R("net-eng-datadev", b("数据开发工程师", "Data Development"), "eng", b("数据仓库与数据管道开发", "Data warehouse and pipelines"), ["数据仓库", "etl工程师", "大数据开发"], { alsoIn: ["data"] }),
    R("net-eng-support", b("技术支持工程师", "Technical Support"), "eng", b("对内 / 对外技术支撑", "Internal / external technical support"), ["it支持", "运维支持"], {}),
    R("net-eng-head", b("技术经理", "Engineering Manager"), "eng", b("技术团队与研发管理", "Leads engineering teams"), ["研发经理", "技术负责人", "技术总监", "cto"], { track: "mgmt" }),
    // 算法
    R("net-algo-rec", b("推荐算法", "Recommendation Algorithm"), "algo", b("个性化推荐与排序模型", "Personalized ranking and recsys"), ["推荐系统", "排序", "rank"], { hot: true, soc: "15-2051" }),
    R("net-algo-search", b("搜索算法", "Search Algorithm"), "algo", b("搜索召回与相关性", "Search retrieval and relevance"), ["搜索引擎", "召回排序", "相关性"], { hot: true }),
    R("net-algo-ads", b("广告算法", "Ads Algorithm"), "algo", b("广告投放 CTR/CVR 预估与竞价", "Ad CTR/CVR prediction and bidding"), ["广告策略", "ctr预估", "计算广告"], { hot: true }),
    R("net-algo-nlp", b("NLP 算法", "NLP Engineer"), "algo", b("自然语言处理", "Natural language processing"), ["自然语言处理", "文本算法", "对话算法"], { hot: true }),
    R("net-algo-cv", b("计算机视觉 CV", "Computer Vision"), "algo", b("图像 / 视频理解", "Image and video understanding"), ["图像算法", "视觉算法", "图像识别", "cv"], { hot: true }),
    R("net-algo-speech", b("语音算法", "Speech Algorithm"), "algo", b("语音识别与合成", "Speech recognition and synthesis"), ["语音识别", "asr", "语音合成", "tts"], {}),
    R("net-algo-llm", b("大模型算法工程师", "LLM Engineer"), "algo", b("大模型训练 / 微调 / 应用", "LLM training, tuning, application"), ["大模型算法", "aigc算法", "多模态", "生成式ai", "llm"], { hot: true, emerging: true }),
    R("net-algo-mlplat", b("机器学习平台", "ML Platform (MLOps)"), "algo", b("算法工程化与训练平台", "Productionizes ML, training platform"), ["mlops", "算法工程", "mle", "机器学习工程师"], {}),
    R("net-algo-rl", b("强化学习", "Reinforcement Learning"), "algo", b("决策 / 控制类 RL", "Decision / control RL"), ["rl工程师", "强化学习"], { emerging: true }),
    R("net-algo-risk", b("风控算法", "Risk-control Algorithm"), "algo", b("反欺诈与风险模型", "Anti-fraud and risk models"), ["反欺诈", "信贷风控", "安全算法"], { alsoIn: ["data"] }),
    R("net-algo-mining", b("数据挖掘", "Data Mining"), "algo", b("从海量数据挖掘规律", "Mines patterns from data"), ["挖掘工程师", "用户画像算法"], { alsoIn: ["data"] }),
    R("net-algo-research", b("算法研究员", "Research Scientist"), "algo", b("前沿算法研究", "Frontier algorithm research"), ["研究员", "research scientist", "应用科学家"], { hot: true }),
    // 数据
    R("net-data-analyst", b("数据分析师", "Data Analyst"), "data", b("业务数据分析与洞察", "Business analysis and insight"), ["业务分析", "数据分析"], { hot: true, soc: "15-2051" }),
    R("net-data-ds", b("数据科学家", "Data Scientist"), "data", b("建模与统计驱动决策", "Modeling and statistics for decisions"), ["ds", "建模分析师"], { hot: true }),
    R("net-data-de", b("数据工程师", "Data Engineer"), "data", b("数据仓库与管道建设", "Builds warehouses and pipelines"), ["数仓工程师", "大数据开发", "etl", "数仓"], { alsoIn: ["eng"] }),
    R("net-data-bi", b("BI 工程师", "BI Engineer"), "data", b("报表与可视化体系", "Reporting and visualization"), ["bi分析师", "报表开发", "可视化"], {}),
    R("net-data-gov", b("数据治理", "Data Governance"), "data", b("数据质量、标准与资产管理", "Data quality, standards, assets"), ["数据管理", "元数据", "数据资产"], {}),
    R("net-data-growth", b("增长分析师", "Growth Analyst"), "data", b("面向增长的实验与漏斗分析", "Experiments and funnel analysis"), ["增长数据", "ab实验分析"], { alsoIn: ["ops"] }),
    R("net-data-biz", b("商业分析师", "Business Analyst"), "data", b("经营 / 战略数据分析", "Operating and strategy analysis"), ["ba", "经营分析", "商分"], {}),
    // 设计
    R("net-des-ui", b("UI 设计师", "UI Designer"), "design", b("界面视觉与控件设计", "Interface visuals and controls"), ["界面设计", "app设计", "gui"], { hot: true, soc: "27-1024" }),
    R("net-des-ux", b("交互设计师（UX）", "Interaction Designer"), "design", b("交互流程与体验设计", "Interaction flows and experience"), ["交互设计", "ux", "体验设计"], { hot: true }),
    R("net-des-visual", b("视觉设计师", "Visual Designer"), "design", b("品牌 / 运营视觉输出", "Brand and campaign visuals"), ["视觉", "运营设计"], {}),
    R("net-des-graphic", b("平面设计师", "Graphic Designer"), "design", b("平面物料设计", "Graphic collateral"), ["美工", "平面", "修图"], {}),
    R("net-des-brand", b("品牌设计师", "Brand Designer"), "design", b("品牌形象与 VI 系统", "Brand identity and VI"), ["品牌视觉", "vi设计"], { alsoIn: ["mktg"] }),
    R("net-des-motion", b("动效设计师", "Motion Designer"), "design", b("动效与动态视觉", "Motion and dynamic visuals"), ["motion", "动画设计", "c4d"], {}),
    R("net-des-uxr", b("用户研究员", "User Researcher"), "design", b("用户调研与可用性研究", "User research and usability"), ["用研", "uxr", "用户体验研究"], {}),
    R("net-des-id", b("工业设计师", "Industrial Designer"), "design", b("硬件外观与结构设计", "Hardware form and structure"), ["id设计", "产品造型"], {}),
    R("net-des-head", b("设计总监", "Design Director"), "design", b("设计团队负责人", "Leads the design team"), ["设计负责人", "创意总监"], { track: "mgmt" }),
    // 运营（重点铺全）
    /* 别名里原来挂着「内容审核」，把审核岗指到运营岗——两者是两条完全不同的职业线，
       审核在下面的「内容安全与平台治理」族里有自己的位置 */
    R("net-ops-content", b("内容运营", "Content Operations"), "ops", b("内容生产、编排与分发", "Produces, curates, distributes content"), ["图文运营", "内容运营专员", "栏目运营"], { hot: true }),
    R("net-ops-user", b("用户运营", "User Operations"), "ops", b("用户生命周期与分层运营", "User lifecycle and segmentation"), ["会员运营", "crm运营", "用户增长运营"], { hot: true }),
    R("net-ops-campaign", b("活动运营", "Campaign Operations"), "ops", b("策划执行线上线下活动", "Plans and runs campaigns"), ["活动策划", "运营活动"], { hot: true }),
    R("net-ops-monetize", b("商业化运营", "Monetization Operations"), "ops", b("变现与收入运营", "Monetization and revenue ops"), ["变现运营", "广告运营", "收入运营"], {}),
    R("net-ops-group", b("社群运营", "Community (group) Operations"), "ops", b("微信群 / 社群维护与转化", "Runs and converts private groups"), ["社群", "群运营"], {}),
    R("net-ops-community", b("社区运营", "Community (UGC) Operations"), "ops", b("论坛 / UGC 社区氛围与内容", "Forum / UGC community and vibe"), ["ugc运营", "氛围组", "版主运营"], {}),
    R("net-ops-newmedia", b("新媒体运营", "New Media Operations"), "ops", b("公众号 / 短视频 / 官方号运营", "Official accounts, short video"), ["公众号运营", "短视频运营", "双微一抖"], { hot: true }),
    R("net-ops-strategy", b("策略运营", "Strategy Operations"), "ops", b("用数据与规则驱动运营策略", "Data- and rule-driven ops strategy"), ["运营策略", "精细化运营"], { alsoIn: ["data"] }),
    R("net-ops-product", b("产品运营", "Product Operations"), "ops", b("围绕产品的功能与数据运营", "Feature and data ops around a product"), ["产品运营专员"], { alsoIn: ["product"] }),
    R("net-ops-ecom", b("电商运营", "E-commerce Operations"), "ops", b("店铺 / 平台经营（含跨境）", "Storefront / marketplace ops incl. cross-border"), ["天猫运营", "京东运营", "亚马逊运营", "跨境电商", "店铺运营", "品类运营"], { hot: true }),
    R("net-ops-live", b("直播运营", "Live-streaming Operations"), "ops", b("直播间策划与投流承接", "Livestream planning and traffic"), ["主播运营", "直播中控"], { hot: true }),
    R("net-ops-private", b("私域运营", "Private-domain Operations"), "ops", b("私域流量池搭建与转化", "Builds and converts private traffic"), ["私域", "企微运营", "会员私域"], {}),
    R("net-ops-overseas", b("海外运营", "Overseas Operations"), "ops", b("出海产品的本地化运营", "Localized ops for going global"), ["出海运营", "国际化运营", "global ops"], {}),
    R("net-ops-gov", b("政企运营", "Gov & Enterprise Operations"), "ops", b("政企客户与政务业务运营", "Government and enterprise ops"), ["政务运营", "g端运营", "大客户运营"], {}),
    R("net-ops-data", b("数据运营", "Data Operations"), "ops", b("用数据驱动运营决策", "Runs ops off data"), ["数据分析运营"], { alsoIn: ["data"] }),
    R("net-ops-growth", b("增长运营", "Growth Operations"), "ops", b("拉新、促活、留存与转化", "Acquisition, activation, retention"), ["用户增长", "增长黑客"], { hot: true, alsoIn: ["mktg", "data"] }),
    R("net-ops-merchant", b("商家运营", "Merchant Operations"), "ops", b("平台侧商家扶持与管理", "Supports and manages platform merchants"), ["b端商家运营", "招商运营"], {}),
    R("net-ops-platform", b("平台运营", "Platform Operations"), "ops", b("双边平台生态运营", "Two-sided platform ecosystem"), ["生态运营"], {}),
    R("net-ops-head", b("运营总监", "Head of Operations"), "ops", b("运营体系负责人", "Owns the ops org"), ["运营负责人"], { track: "mgmt" }),
    // 市场 / 营销
    R("net-mktg-brand", b("品牌市场", "Brand Marketing"), "mktg", b("品牌定位、传播与美誉度", "Brand positioning and reputation"), ["品牌营销", "品牌经理", "branding"], { hot: true }),
    R("net-mktg-mkt", b("市场营销", "Marketing"), "mktg", b("整合营销与市场推广", "Integrated marketing"), ["市场专员", "市场经理", "marketing"], {}),
    R("net-mktg-growth", b("增长黑客", "Growth Hacker"), "mktg", b("数据驱动的用户增长", "Data-driven user growth"), ["增长经理", "user growth"], { hot: true, alsoIn: ["ops"] }),
    R("net-mktg-sem", b("竞价推广（SEM）", "SEM"), "mktg", b("付费搜索投放与优化", "Paid search buying and tuning"), ["竞价推广", "百度推广", "付费流量"], {}),
    R("net-mktg-seo", b("SEO", "SEO"), "mktg", b("自然搜索排名优化", "Organic search optimization"), ["搜索优化", "自然流量"], {}),
    R("net-mktg-event", b("市场活动", "Event & Field Marketing"), "mktg", b("展会 / 发布会 / 市场活动执行", "Runs events and launches"), ["活动营销", "会展", "field marketing"], {}),
    /* 别名原来收了「政府关系」和「gr」，把找政府事务岗的人指到公关上——政府事务现在
       在「政府事务与公共政策」族里有自己的位置 */
    R("net-mktg-pr", b("公关 PR", "Public Relations"), "mktg", b("媒体关系与危机公关", "Media relations and crisis PR"), ["公关经理", "媒介公关", "危机公关", "媒体关系"], {}),
    R("net-mktg-content", b("内容营销", "Content Marketing"), "mktg", b("以内容驱动获客", "Content-led acquisition"), ["内容策划", "文案", "content marketing"], { alsoIn: ["ops"] }),
    R("net-mktg-social", b("社媒营销", "Social Media Marketing"), "mktg", b("社交平台营销运营", "Social platform marketing"), ["smm", "海外社媒", "红人营销"], {}),
    R("net-mktg-aso", b("ASO", "App Store Optimization"), "mktg", b("应用商店排名与转化优化", "App store ranking and conversion"), ["应用商店优化", "榜单优化"], {}),
    R("net-mktg-mediabuy", b("广告投放", "Media Buying"), "mktg", b("采买与投放广告资源", "Buys and places ad inventory"), ["投放", "媒介经理", "买量", "优化师", "媒介"], { hot: true }),
    R("net-mktg-head", b("市场总监", "CMO"), "mktg", b("市场体系负责人", "Owns the marketing org"), ["市场负责人", "cmo"], { track: "mgmt" }),
    // 销售 / 商务
    R("net-sales-rep", b("销售代表", "Sales Representative"), "sales", b("直接成交的一线销售", "Front-line closing sales"), ["销售专员", "销售顾问", "电话销售", "网络销售"], { soc: "41-4012" }),
    R("net-sales-ka", b("大客户销售（KA）", "Key Account"), "sales", b("服务大型 / 战略客户", "Serves strategic accounts"), ["ka经理", "大客户经理", "行业销售"], { hot: true }),
    R("net-sales-channel", b("渠道销售", "Channel Sales"), "sales", b("通过代理 / 渠道分销", "Sells through channels"), ["渠道经理", "代理商管理", "经销商"], {}),
    R("net-sales-bd", b("BD 商务拓展", "Business Development"), "sales", b("拓展合作与资源互换", "Grows partnerships and deals"), ["商务拓展", "bd经理", "招商"], { hot: true }),
    R("net-sales-sa", b("解决方案架构师", "Solution Architect"), "sales", b("面向客户设计系统方案", "Designs client-facing solutions"), ["方案架构", "sa", "售前架构师"], { alsoIn: ["eng"] }),
    R("net-sales-presales", b("售前工程师", "Pre-sales Engineer"), "sales", b("技术方案与应标支持", "Technical proposals and bids"), ["销售工程师", "技术销售", "解决方案工程师", "售前顾问"], { hot: true }),
    R("net-sales-postsales", b("售后工程师", "After-sales Engineer"), "sales", b("交付后维护与培训支持", "Post-delivery support and training"), ["技术支持", "售后服务"], {}),
    R("net-sales-csm", b("客户成功经理", "Customer Success Manager"), "sales", b("客户续费、增购与价值实现", "Renewal, upsell, value realization"), ["csm", "客户成功", "客户运营"], { hot: true }),
    R("net-sales-head", b("销售总监", "Sales Director"), "sales", b("销售体系负责人", "Owns the sales org"), ["销售负责人"], { track: "mgmt" }),
    // 职能 / 中后台
    R("net-corp-recruit", b("招聘", "Recruiter (TA)"), "corp", b("人才寻访与招聘交付", "Sources and hires talent"), ["招聘专员", "ta", "recruiter", "猎头"], { hot: true, soc: "13-1071" }),
    R("net-corp-hrbp", b("HRBP", "HR Business Partner"), "corp", b("贴身支持业务的人力伙伴", "People partner to a business"), ["人力bp", "业务hr"], { hot: true }),
    R("net-corp-cb", b("薪酬绩效（C&B）", "Compensation & Benefits"), "corp", b("薪酬福利与绩效体系", "Pay, benefits, performance systems"), ["c&b", "薪酬绩效", "total rewards"], {}),
    R("net-corp-td", b("培训发展", "Training & Development"), "corp", b("人才培养与培训", "Talent development"), ["td", "ld", "学习发展", "企业大学"], {}),
    R("net-corp-od", b("组织发展（OD）", "Organization Development"), "corp", b("组织设计、编制与效能", "Org design and effectiveness"), ["od", "组织效能"], {}),
    R("net-corp-hrssc", b("HRSSC", "HR Shared Service"), "corp", b("人力共享服务与事务", "HR shared services"), ["hr共享服务", "人事专员", "ssc"], {}),
    R("net-corp-hrd", b("人力资源总监（HRD）", "HR Director"), "corp", b("人力体系负责人", "Owns the HR org"), ["hrd", "hrm", "cho"], { track: "mgmt" }),
    R("net-corp-fpa", b("FP&A", "Financial Planning & Analysis"), "corp", b("财务预测、预算与经营分析", "Forecasting, budgeting, analysis"), ["财务分析", "经营分析", "财务bp"], {}),
    R("net-corp-acct", b("会计", "Accountant"), "corp", b("账务处理与核算", "Bookkeeping and accounting"), ["总账会计", "成本会计", "出纳"], { soc: "13-2011" }),
    R("net-corp-tax", b("税务", "Tax"), "corp", b("税务筹划与申报", "Tax planning and filing"), ["税务经理", "税务专员"], {}),
    R("net-corp-audit", b("审计", "Audit"), "corp", b("内部审计与内控", "Internal audit and controls"), ["内审", "内控"], {}),
    R("net-corp-treasury", b("资金管理", "Treasury & Financing"), "corp", b("融资与资金管理", "Financing and treasury"), ["资金经理", "treasury", "融资"], {}),
    R("net-corp-legal", b("法务合规", "Legal & Compliance"), "corp", b("合同、合规与法律事务", "Contracts, compliance, legal"), ["法务", "合规经理", "compliance"], {}),
    R("net-corp-ip", b("知识产权", "IP"), "corp", b("专利商标与 IP 保护", "Patents, trademarks, IP"), ["专利工程师", "商标"], {}),
    /* 下面五条补的是「甲方视角」。原来这几件事只有乙方那一侧有岗位：可持续发展只有
       咨询公司的顾问，董秘只有律所的角度，数据合规只有法务视角——真正在公司里做这些
       事的人搜不到自己。 */
    R("net-corp-esg", b("ESG 与可持续发展", "ESG & Sustainability"), "corp", b("核算碳排放、撰写可持续报告、应对评级问卷", "Measures emissions, writes reports, answers ratings"), ["esg经理", "可持续发展经理", "双碳专员", "碳中和", "社会责任", "esg报告"], {}),
    R("net-corp-boardsec", b("董秘办与信息披露", "Board Secretariat"), "corp", b("董事会与股东会文件、定期报告与披露", "Board and shareholder filings, disclosures"), ["证券事务代表", "董秘办", "信息披露", "董事会办公室", "ipo筹备"], {}),
    R("net-corp-empbrand", b("雇主品牌与校园招聘", "Employer Brand & Campus"), "corp", b("说明公司为什么值得加入，组织校园招聘项目", "Tells the employer story, runs campus hiring"), ["雇主品牌", "校园招聘", "校招经理", "employer branding", "校招项目"], {}),
    R("net-corp-er", b("员工关系", "Employee Relations"), "corp", b("处理劳动关系、纠纷与合规风险", "Handles labor relations, disputes, risk"), ["员工关系", "劳动关系", "er专员", "劳资纠纷"], {}),
    R("net-corp-hrdata", b("人力数据分析", "People Analytics"), "corp", b("用人力数据分析编制、流失与效能", "Models headcount, attrition, productivity"), ["人力数据分析", "people analytics", "hr数据", "组织效能分析"], {}),
    R("net-corp-strategy", b("战略", "Strategy"), "corp", b("公司 / 业务战略研究与规划", "Corporate and business strategy"), ["战略规划", "战略分析"], {}),
    R("net-corp-corpdev", b("战略投资", "Corporate Development"), "corp", b("对外投资与并购", "Investments and M&A"), ["战投", "投资经理", "corp dev", "ir", "投资者关系", "投融资"], {}),
    R("net-corp-scm", b("供应链", "Supply Chain"), "corp", b("供应链计划与协同", "Supply chain planning"), ["供应链管理", "计划", "物流"], {}),
    R("net-corp-proc", b("采购", "Procurement"), "corp", b("寻源与采购管理", "Sourcing and procurement"), ["采购专员", "sourcing", "寻源"], {}),
    // 项目 / 交付
    R("net-pmo-pm", b("项目经理", "Project Manager"), "pmo", b("统筹项目进度、资源与交付", "Runs schedule, resources, delivery"), ["项目管理", "pm", "研发项目经理"], { hot: true, soc: "11-3021" }),
    R("net-pmo-pmo", b("PMO", "Project Management Office"), "pmo", b("项目管理办公室与流程治理", "PMO and process governance"), ["项目管理办公室", "流程管理"], {}),
    R("net-pmo-agile", b("敏捷教练", "Agile Coach"), "pmo", b("推动敏捷研发落地", "Drives agile adoption"), ["scrum master", "敏捷专家"], {}),
    R("net-pmo-impl", b("实施顾问", "Implementation Consultant"), "pmo", b("软件 / 系统落地实施", "Deploys software / systems"), ["实施工程师", "交付顾问", "erp实施"], {}),
    R("net-pmo-delivery", b("交付经理", "Delivery Manager"), "pmo", b("对客户交付整体负责", "Owns client delivery"), ["交付负责人", "项目交付"], {}),
    // 客户服务与体验
    R("net-svc-agent", b("客服专员", "Customer Support Agent"), "service", b("接线上会话与来电，当场解决用户问题", "Handles chats and calls, resolves on the spot"), ["在线客服", "客服", "客户服务专员", "售后客服", "客服代表", "呼叫中心专员"], { hot: true, soc: "43-4051" }),
    R("net-svc-lead", b("客服主管", "Support Team Lead"), "service", b("负责一线班组，管理排班、话术与解决时效", "Runs a frontline team: shifts, scripts, resolution time"), ["客服组长", "客服班组长", "呼叫中心主管"], { track: "mgmt" }),
    R("net-svc-mgr", b("客服经理", "Customer Service Manager"), "service", b("对整体服务水平与人力成本负责", "Owns service levels and staffing cost"), ["客户服务经理", "服务运营经理", "呼叫中心经理", "客服总监"], { track: "mgmt" }),
    R("net-svc-ops", b("服务运营", "Service Operations"), "service", b("制定服务流程、工单规则与知识库", "Designs service flows, ticket rules, knowledge base"), ["工单运营", "服务流程", "客服运营", "服务支持运营"], {}),
    R("net-svc-qa", b("客服质检", "Support QA"), "service", b("抽检会话与录音，输出改进项与培训点", "Audits chats and calls, produces coaching points"), ["服务质检", "话务质检", "质检专员"], {}),
    R("net-svc-vox", b("客户体验", "Customer Experience"), "service", b("从投诉与调研中找出体验断点并推动改进", "Finds and fixes experience breakpoints"), ["用户体验运营", "voc", "客户体验管理", "体验设计运营", "满意度管理"], {}),
    R("net-svc-escal", b("投诉处理", "Complaint Resolution"), "service", b("处理升级投诉与监管转办件", "Handles escalations and regulator-forwarded cases"), ["升级投诉", "疑难投诉", "客诉处理", "消保投诉"], {}),
    R("net-svc-bot", b("智能客服训练师", "Conversational AI Trainer"), "service", b("优化机器人话术与知识，按会话数据补全缺口", "Tunes bot answers and knowledge from conversation data"), ["机器人训练师", "智能客服运营", "对话训练师", "ai训练师"], { emerging: true }),
    // 内容安全与平台治理
    R("net-trust-mod", b("内容审核", "Content Moderator"), "trust", b("按规则判定内容是否合规，标记违规", "Judges content against policy, flags violations"), ["审核专员", "内容审核专员", "审核员", "内容安全专员", "视频审核", "图文审核"], { hot: true }),
    R("net-trust-lead", b("审核主管", "Moderation Lead"), "trust", b("负责审核班组，管理准确率、时效与申诉复核", "Runs a moderation team: accuracy, latency, appeals"), ["审核组长", "内容审核主管", "审核团队负责人"], { track: "mgmt" }),
    R("net-trust-policy", b("内容安全策略", "Content Policy"), "trust", b("制定审核规则与处置尺度，跟进监管口径", "Writes moderation rules and enforcement thresholds"), ["审核策略", "内容策略", "社区规范", "平台规则", "内容风控策略"], {}),
    R("net-trust-gov", b("平台治理", "Platform Governance"), "trust", b("治理商家与创作者的违规，设定分级处置", "Governs merchant and creator violations, tiered penalties"), ["生态治理", "商家治理", "创作者治理", "违规治理", "平台规则运营"], {}),
    R("net-trust-anti", b("反作弊", "Anti-Abuse"), "trust", b("识别刷量、优惠套利与机器流量并封堵", "Detects fake traffic, farming, bots"), ["反刷量", "反欺诈运营", "黑产对抗", "作弊识别", "反爬"], {}),
    R("net-trust-trade", b("交易安全", "Transaction Safety"), "trust", b("识别欺诈交易与资金风险，控制损失", "Detects fraudulent transactions and funds risk"), ["交易风控", "支付风控运营", "欺诈识别", "资损防控"], {}),
    R("net-trust-acct", b("账号安全", "Account Security"), "trust", b("防盗号、防批量注册，处理账号申诉", "Prevents account theft and bulk registration"), ["账号风控", "登录风控", "实名与认证", "防盗号"], {}),
    R("net-trust-buzz", b("舆情监测", "Social Listening"), "trust", b("监测全网声量与负面舆情，输出预警与处置建议", "Watches sentiment, raises alerts and responses"), ["舆情分析", "舆情监控", "口碑监测", "社交聆听"], {}),
    // 行政与后勤
    R("net-adm-spec", b("行政专员", "Administrative Specialist"), "admin", b("办公日常、用品、门禁与会议支持", "Daily office, supplies, access, meeting support"), ["行政助理", "行政", "综合行政", "office admin", "行政后勤"], { hot: true, soc: "43-6014" }),
    R("net-adm-mgr", b("行政经理", "Administration Manager"), "admin", b("管理办公场地、供应商与行政预算", "Runs workplace, vendors, admin budget"), ["行政主管", "行政经理", "行政总监", "综合管理经理"], { track: "mgmt" }),
    R("net-adm-ea", b("高管助理", "Executive Assistant"), "admin", b("为高管安排日程、会议与出行，并对内协调", "Manages an executive's calendar, meetings, travel"), ["总裁办", "董事长助理", "总经理助理", "executive assistant", "总助", "ceo助理"], {}),
    R("net-adm-front", b("前台接待", "Receptionist"), "admin", b("来访接待、快递与前台事务", "Visitor reception, mail, front-desk duties"), ["前台", "接待员", "行政前台"], {}),
    R("net-adm-asset", b("固定资产管理", "Asset Administration"), "admin", b("盘点与调配电脑、工位等公司资产", "Tracks and allocates company assets"), ["资产管理", "固资管理", "设备资产", "耗材管理"], {}),
    R("net-adm-travel", b("差旅与用车管理", "Travel & Fleet"), "admin", b("管理差旅政策、机票酒店供应商与公务用车", "Runs travel policy, vendors, company cars"), ["差旅管理", "商旅管理", "用车管理", "机酒预订"], {}),
    // 企业信息化
    R("net-it-mgr", b("信息化经理", "IT Manager"), "entit", b("规划公司自用系统，管理预算与供应商", "Plans in-house systems, budget, vendors"), ["it经理", "信息中心主任", "信息化主管", "it负责人", "信息技术经理"], { track: "mgmt" }),
    R("net-it-digital", b("数字化转型经理", "Digital Transformation Manager"), "entit", b("推动业务流程系统化，落地数字化项目", "Moves business processes onto systems"), ["数字化经理", "数字化转型", "智能化项目经理", "数字化运营"], { hot: true }),
    R("net-it-erp", b("ERP 顾问（甲方）", "In-house ERP Analyst"), "entit", b("在本公司内部配置 ERP，对接业务需求", "Configures ERP in-house against business needs"), ["sap顾问", "erp专员", "erp运维", "业务系统顾问", "信息系统专员"], {}),
    R("net-it-support", b("IT 支持", "IT Support"), "entit", b("装机、装软件、修网络，解决同事的电脑问题", "Sets up devices, fixes desktop and network issues"), ["桌面运维", "it运维", "helpdesk", "技术支持（内部）", "网管", "it专员"], { soc: "15-1232" }),
    R("net-it-sysops", b("系统与网络管理", "Systems & Network Admin"), "entit", b("管理公司服务器、办公网与账号权限", "Runs servers, office network, access"), ["网络管理员", "系统管理员", "it系统运维", "域管理"], {}),
    R("net-it-mdm", b("主数据与数据治理", "Master Data Management"), "entit", b("统一物料、客户等主数据的口径与质量", "Unifies master data definitions and quality"), ["主数据管理", "mdm", "数据标准", "数据质量管理"], {}),
    R("net-it-bpm", b("业务流程管理", "Business Process Management"), "entit", b("梳理与优化跨部门流程并落实到系统", "Maps and improves cross-team processes"), ["流程优化", "bpm", "流程管理专员", "流程再造"], {}),
    // 政府事务与公共政策
    R("net-pa-gr", b("政府事务", "Government Relations"), "pubaff", b("对接主管部门，处理检查、约谈与报送", "Handles regulators: inspections, filings, meetings"), ["政府关系", "gr", "政企关系", "政务对接", "政府事务经理"], {}),
    R("net-pa-policy", b("公共政策研究", "Public Policy"), "pubaff", b("研究法规动向，评估对业务的影响", "Tracks regulation, assesses business impact"), ["政策研究", "公共政策", "监管研究", "政策分析"], {}),
    R("net-pa-license", b("牌照与资质", "Licensing"), "pubaff", b("申请与维护经营牌照、行政许可", "Obtains and maintains licences and permits"), ["资质管理", "许可申请", "牌照申请", "行政许可"], {}),
    R("net-pa-comm", b("公共事务传播", "Public Affairs Communications"), "pubaff", b("对外说明公司在公共议题上的立场", "Communicates the company's stance on public issues"), ["公共事务", "政策传播", "社会责任传播"], {}),
    // 开发者关系与技术内容
    R("net-dr-devrel", b("开发者关系", "Developer Relations"), "devrel", b("吸引开发者使用产品，把他们的问题带回团队", "Brings developers in, brings their problems back"), ["devrel", "开发者生态", "开发者运营", "技术布道师", "developer advocate", "开发者关系经理"], { emerging: true }),
    R("net-dr-docs", b("技术文档工程师", "Technical Writer"), "devrel", b("编写接口文档与上手指南，确保按文档能跑通", "Writes API docs and guides people can follow"), ["技术写作", "技术文档", "technical writer", "api文档", "文档工程师"], {}),
    R("net-dr-oss", b("开源运营", "Open Source Program"), "devrel", b("管理开源项目的发布、许可与外部贡献", "Runs releases, licensing, outside contributions"), ["开源社区", "ospo", "开源治理", "开源项目运营"], {}),
    R("net-dr-community", b("技术社区运营", "Technical Community"), "devrel", b("组织技术活动，维护社群与内容", "Runs tech events, community, content"), ["社区运营（技术）", "技术活动运营", "开发者社区", "meetup运营"], {}),
  ],
};

/* ============================================================================
   游戏 —— 研发有了，发行与运营也要铺全
   ============================================================================ */
const game: CatIndustry = {
  id: "game",
  name: b("游戏", "Gaming"),
  sector: "tech",
  gist: b("从立项研发到发行、运营、电竞的完整链路", "From build to publishing, ops, esports"),
  online: 2,
  mapId: "gamedev",
  foldedInto: "internet",
  families: [
    F("game-eng", b("程序研发", "Programming"), b("把玩法变成可运行的客户端与服务器", "Turns design into client and server")),
    F("game-design", b("策划", "Game Design"), b("设计玩法、系统、数值与关卡", "Designs gameplay, systems, numbers, levels")),
    F("game-art", b("美术", "Art"), b("角色、场景、动作与特效的视觉产出", "Characters, scenes, animation, VFX")),
    F("game-audio", b("音频", "Audio"), b("音效、音乐与音频集成", "Sound, music, audio integration")),
    F("game-qa", b("测试", "QA"), b("功能、体验与自动化测试", "Functional, experiential, automated QA")),
    F("game-pub", b("发行与运营", "Publishing & Ops"), b("上线、买量、运营、出海与电竞", "Launch, UA, ops, going global, esports")),
    F("game-pm", b("游戏产品", "Game Product"), b("产品方向与项目统筹", "Product direction and production")),
  ],
  roles: [
    // 程序
    R("game-eng-lead", b("主程", "Lead Programmer"), "game-eng", b("程序团队与技术方案负责人", "Leads the programming team"), ["主程序", "技术负责人"], {}),
    R("game-eng-client", b("客户端程序", "Client Programmer"), "game-eng", b("游戏客户端逻辑开发", "Builds the game client"), ["unity", "u3d", "ue", "ue4", "cocos"], { hot: true }),
    R("game-eng-server", b("服务端程序", "Server Programmer"), "game-eng", b("游戏服务器与后端开发", "Game servers and backend"), ["游戏后端", "后台程序", "gameserver"], { hot: true }),
    R("game-eng-engine", b("引擎程序", "Engine Programmer"), "game-eng", b("自研 / 定制游戏引擎", "In-house / custom engine"), ["引擎开发", "engine"], {}),
    R("game-eng-graphics", b("图形程序", "Graphics Programmer"), "game-eng", b("渲染管线与图形效果", "Render pipeline and graphics"), ["渲染程序", "rendering", "图形学"], {}),
    R("game-eng-tools", b("工具程序", "Tools Programmer"), "game-eng", b("研发工具链与编辑器", "Toolchain and editors"), ["工具开发", "pipeline", "编辑器开发"], {}),
    R("game-eng-ai", b("AI 程序", "Game AI Programmer"), "game-eng", b("NPC 行为与游戏 AI", "NPC behavior and game AI"), ["游戏ai", "行为树"], {}),
    R("game-eng-net", b("网络程序", "Network Programmer"), "game-eng", b("同步、帧同步与网络优化", "Sync and networking"), ["网络同步", "帧同步"], {}),
    R("game-eng-ta", b("技术美术（TA）", "Technical Artist"), "game-eng", b("连接美术与程序，做 Shader、表现与优化", "Bridges art and code — shaders, look, perf"), ["ta", "shader", "渲染美术"], { hot: true, alsoIn: ["game-art"] }),
    // 策划
    R("game-des-lead", b("主策划", "Lead Game Designer"), "game-design", b("玩法方向与策划团队负责人", "Owns gameplay direction"), ["主策", "游戏设计负责人"], {}),
    R("game-des-system", b("系统策划", "System Designer"), "game-design", b("设计游戏系统与规则模块", "Designs systems and rules"), ["系统设计", "机制策划"], { hot: true }),
    R("game-des-num", b("数值策划", "Numerical Designer"), "game-design", b("数值平衡与经济系统", "Balance and in-game economy"), ["数值", "平衡设计", "经济系统策划"], { hot: true }),
    R("game-des-level", b("关卡策划", "Level Designer"), "game-design", b("关卡与场景玩法搭建", "Builds levels and scenes"), ["关卡设计", "ld", "关卡编辑"], {}),
    R("game-des-narrative", b("文案与剧情策划", "Narrative Designer"), "game-design", b("世界观、剧情与文本", "Worldbuilding, story, text"), ["剧情策划", "叙事设计", "文案", "世界观策划"], {}),
    R("game-des-gameplay", b("玩法策划", "Gameplay Designer"), "game-design", b("核心玩法与战斗设计", "Core gameplay and combat"), ["战斗策划", "玩法设计"], { hot: true }),
    R("game-des-exec", b("执行策划", "Content Designer"), "game-design", b("配置表与内容落地执行", "Config tables and content execution"), ["内容策划", "脚本策划"], {}),
    // 美术
    R("game-art-lead", b("主美", "Art Director"), "game-art", b("美术风格与团队负责人", "Owns art style and team"), ["美术总监", "ad"], { track: "mgmt" }),
    R("game-art-concept", b("原画", "Concept & 2D Artist"), "game-art", b("角色 / 场景原画设定", "Character / scene concept art"), ["2d原画", "角色原画", "场景原画"], { hot: true }),
    R("game-art-3d", b("3D 建模", "3D Modeler"), "game-art", b("角色 / 场景三维建模", "3D character / scene modeling"), ["3d美术", "次世代建模", "材质"], { hot: true }),
    R("game-art-char", b("角色与场景美术", "Character & Environment Artist"), "game-art", b("分向的角色或场景资产", "Character or environment assets"), ["角色美术", "场景美术"], {}),
    R("game-art-anim", b("动画师", "Animator"), "game-art", b("角色与物体动画", "Character and object animation"), ["动作设计", "动画师", "rigging", "绑定", "动作"], {}),
    R("game-art-vfx", b("特效美术", "VFX Artist"), "game-art", b("技能与场景特效", "Skill and scene VFX"), ["特效", "vfx", "游戏特效"], {}),
    R("game-art-ui", b("UI 美术", "UI Artist"), "game-art", b("游戏界面美术", "Game UI art"), ["界面美术"], {}),
    R("game-art-concept-des", b("概念设计", "Concept Designer"), "game-art", b("世界观概念与视觉探索", "Concept and visual exploration"), ["概念美术", "概设"], {}),
    // 音频
    R("game-audio-sfx", b("音效设计", "Sound Designer"), "game-audio", b("游戏音效制作与集成", "Game SFX creation and integration"), ["音效", "sfx", "声音设计"], {}),
    R("game-audio-music", b("作曲", "Composer"), "game-audio", b("配乐与主题音乐", "Score and theme music"), ["作曲", "音乐制作", "bgm", "音乐"], {}),
    R("game-audio-eng", b("音频程序", "Audio Programmer"), "game-audio", b("音频引擎与中间件集成", "Audio engine and middleware"), ["音频引擎", "wwise", "fmod"], {}),
    // 测试
    R("game-qa-test", b("游戏测试（QA）", "Game QA"), "game-qa", b("游戏功能与体验测试", "Functional and experiential QA"), ["游戏测试", "qa", "体验测试"], {}),
    R("game-qa-sdet", b("测试开发", "Test Development"), "game-qa", b("自动化测试工具与框架", "Automation tools and frameworks"), ["测开", "自动化测试", "sdet"], {}),
    // 发行与运营（用户点名 —— 铺全）
    R("game-pub-publish", b("游戏发行", "Game Publishing"), "game-pub", b("统筹产品从上线到推广的发行全流程", "Owns launch-to-market publishing"), ["发行", "publishing", "发行制作人"], { hot: true }),
    R("game-pub-ops", b("发行运营", "Publishing Operations"), "game-pub", b("版本、活动、上线节奏的发行侧运营", "Version, event, launch-cadence ops"), ["发行运营专员", "pub ops"], { hot: true }),
    R("game-pub-gameops", b("游戏运营", "Game Operations"), "game-pub", b("在线运营、版本、活动与数据", "Live ops — version, events, data"), ["产品运营", "版本运营", "活动运营", "数据运营"], { hot: true }),
    R("game-pub-overseas", b("海外发行", "Overseas Publishing"), "game-pub", b("海外市场发行与本地化运营", "Overseas publishing and localized ops"), ["出海运营", "海外运营", "global publishing", "出海"], { hot: true }),
    R("game-pub-ua", b("买量与广告优化师", "User Acquisition"), "game-pub", b("采买流量、投放优化与 ROI", "Buys traffic, optimizes UA and ROI"), ["买量", "投放优化师", "ua", "广告优化师", "效果广告", "素材投放", "买量投放"], { hot: true }),
    R("game-pub-monetize", b("商业化", "Monetization"), "game-pub", b("游戏内付费、资源产出与收入规划", "In-game monetization and revenue"), ["商业化运营", "内购运营", "付费设计"], {}),
    R("game-pub-community", b("社区运营", "Community Operations"), "game-pub", b("玩家社区氛围、内容与口碑", "Player community, content, reputation"), ["玩家社区", "氛围运营", "官方号运营"], {}),
    R("game-pub-cs", b("玩家客服", "Player Support"), "game-pub", b("玩家问题处理与客诉", "Player issues and complaints"), ["客服", "gm", "玩家支持", "player support"], {}),
    R("game-pub-esports", b("电竞运营", "Esports Operations"), "game-pub", b("赛事策划、俱乐部与商业化运营", "Tournaments, clubs, commercialization"), ["赛事运营", "电竞", "esports", "赛事执行"], {}),
    R("game-pub-streamer", b("主播与达人运营", "Streamer & KOL Operations"), "game-pub", b("主播与达人资源合作和维护", "Streamer and KOL partnerships"), ["达人运营", "主播运营", "kol", "网红合作"], {}),
    R("game-pub-loc", b("本地化", "Localization"), "game-pub", b("文本 / 文化 / 支付的本地化适配", "Text, culture, payment localization"), ["本地化", "lqa", "翻译本地化", "localization"], {}),
    R("game-pub-channel", b("渠道运营", "Channel Operations"), "game-pub", b("应用商店 / 联运渠道对接", "App store and channel partnerships"), ["渠道商务", "联运", "平台商务"], {}),
    R("game-pub-mktg", b("游戏市场", "Game Marketing"), "game-pub", b("品牌传播与市场推广", "Brand and marketing"), ["市场运营", "品牌运营", "市场经理", "品牌"], { alsoIn: ["game-pm"] }),
    // 游戏产品
    R("game-pm-pm", b("游戏产品经理", "Game Product Manager"), "game-pm", b("负责产品方向、数据与商业化", "Owns product direction, data, monetization"), ["游戏产品"], {}),
    R("game-pm-producer", b("游戏制作人", "Producer"), "game-pm", b("项目整体统筹与成败负责人", "Owns the project end to end"), ["制作人", "producer", "执行制作人", "项目负责人"], { track: "mgmt" }),
  ],
};

/* ============================================================================
   金融 —— 走独立的 finance 职级轨（Analyst → MD），细分铺全
   ============================================================================ */
const finance: CatIndustry = {
  id: "finance",
  name: b("金融", "Financial Services"),
  sector: "finance",
  gist: b("银行、证券、基金、保险、投资与金融科技", "Banking, securities, funds, insurance, investing, fintech"),
  online: 2,
  mapId: "finance",
  flowTracks: [
    { id: "finance", label: b("总览", "Overview"), mapId: "finance" },
    { id: "bank", label: b("银行", "Banking"), mapId: "bank" },
    { id: "securities", label: b("证券 / 期货", "Securities"), mapId: "securities" },
    { id: "funds", label: b("基金 / 资管", "Funds & AM"), mapId: "funds" },
    { id: "investment", label: b("投资 / PE 与 VC", "PE & VC"), mapId: "investment" },
    { id: "trust", label: b("信托", "Trusts"), mapId: "trust" },
    { id: "wealth", label: b("财富管理", "Wealth"), mapId: "wealth" },
    { id: "fintech", label: b("金融科技 / 互金", "Fintech"), mapId: "fintech" },
    { id: "insurance", label: b("保险", "Insurance"), mapId: "insurance" },
  ],
  families: [
    F("bank-retail", b("零售银行", "Retail Banking"), b("面向个人客户的存贷、财富与卡业务", "Consumer deposits, lending, wealth, cards")),
    F("bank-corp", b("公司 / 交易银行", "Corporate Banking"), b("对公授信、现金管理与商行投行", "Corporate credit, cash mgmt, CIB")),
    F("bank-markets", b("金融市场 / 交易", "Global Markets"), b("自营做市、销售交易与资金", "Trading, sales, treasury")),
    F("sec-ibd", b("投行 IBD", "Investment Banking"), b("承揽承做承销：IPO、再融资、并购", "Origination to execution: IPO, M&A")),
    F("sec-research", b("卖方研究", "Sell-side Research"), b("覆盖行业与公司、出研报、路演", "Covers sectors, publishes, markets research")),
    F("sec-wealth", b("经纪 / 财富管理", "Brokerage & Wealth"), b("经纪、投顾与高净值财富", "Brokerage, advisory, HNW wealth")),
    F("buy-side", b("买方投研", "Buy-side Investing"), b("公私募、资管与 PE/VC 的投资决策", "Investment decisions across funds, AM, PE/VC")),
    F("quant", b("量化", "Quant"), b("因子策略、量化开发与交易", "Factors, quant dev, trading")),
    F("insurance", b("保险", "Insurance"), b("精算、核保、理赔与保险产品", "Actuary, underwriting, claims, products")),
    F("fintech", b("金融科技", "FinTech"), b("支付、风控建模、征信与区块链", "Payments, risk modeling, credit data, blockchain")),
    F("accounting", b("会计 / 审计", "Accounting & Audit"), b("四大与企业财务：审计、税务、咨询", "Big Four and corporate finance")),
    F("fin-ops", b("风控 / 合规 / 中后台", "Risk, Compliance & Ops"), b("风险计量、合规反洗钱与运营", "Risk, compliance, AML, operations")),
    /* ---- 2026.07.31 覆盖度审计补的三族 ----
       ①银行柜面与运营是银行招聘量最大的一块，原来一个岗都没有；②持牌机构的科技子公司
       （工银科技、建信金科、招银云创、平安科技、中电金信）是独立雇主，原有「金融科技」
       族说的是互金与支付，装不下它们；③券商中后台原来只有一个笼统的「金融运营」。 */
    F("bank-ops", b("银行运营与线上渠道", "Bank operations & digital channels"), b("柜面、清算、票据与手机银行", "Branch, clearing, bills, mobile banking")),
    F("fin-instech", b("金融机构科技", "Financial institution technology"), b("银行券商保险的科技子公司与信息科技部", "In-house and subsidiary technology units")),
    F("sec-mid", b("券商中后台", "Securities middle & back office"), b("经纪运营、机构业务、两融与托管清算", "Brokerage ops, institutional, margin, custody")),
  ],
  roles: [
    // 零售银行
    R("fin-retail-rm", b("个人客户经理", "Retail Relationship Manager"), "bank-retail", b("维护个人客户、销售存贷与代销产品", "Serves individuals, sells deposits/loans/products"), ["客户经理", "零售客户经理"], { track: "finance" }),
    R("fin-retail-wealth", b("理财经理", "Personal Banking Advisor"), "bank-retail", b("为个人客户做资产配置与理财销售", "Asset allocation and wealth sales"), ["财富顾问", "私人银行客户经理"], { track: "finance", hot: true }),
    R("fin-retail-card", b("信用卡营销", "Credit Card Sales"), "bank-retail", b("信用卡获客与分期营销", "Card acquisition and installment sales"), ["信用卡专员"], { track: "finance" }),
    // 公司 / 交易银行
    R("fin-corp-rm", b("对公客户经理", "Corporate Relationship Manager"), "bank-corp", b("开发维护企业客户、组织授信方案", "Wins corporates, structures credit"), ["公司客户经理", "对公客户经理"], { track: "finance", hot: true }),
    R("fin-corp-credit", b("信贷经理", "Credit & Loan Officer"), "bank-corp", b("贷款受理、尽调、发放与贷后", "Loan intake, diligence, disbursement"), ["信贷员", "信贷专员"], { track: "finance" }),
    R("fin-corp-txb", b("交易银行", "Transaction Banking"), "bank-corp", b("现金管理、贸易融资、供应链金融", "Cash mgmt, trade and supply-chain finance"), ["现金管理经理", "贸易融资", "现金管理"], { track: "finance" }),
    R("fin-corp-cib", b("商行投行", "Corporate & Investment Banking"), "bank-corp", b("债券承销、并购融资、结构化融资", "Bond underwriting, M&A and structured finance"), ["债务融资", "投行业务"], { track: "finance" }),
    // 金融市场
    R("fin-mkt-trader", b("交易员", "Trader"), "bank-markets", b("自营与做市交易、头寸管理", "Prop and market-making, position mgmt"), ["外汇交易员", "债券交易员", "fx"], { track: "finance", hot: true }),
    R("fin-mkt-treasury", b("司库", "Treasury"), "bank-markets", b("流动性、头寸与资产负债管理", "Liquidity, positions, ALM"), ["资金营运", "alm", "资金"], { track: "finance" }),
    R("fin-mkt-sales", b("销售交易", "Sales & Trading"), "bank-markets", b("向机构客户销售金融市场产品", "Sells markets products to institutions"), ["金融市场销售", "ficc销售"], { track: "finance" }),
    // 投行 IBD
    R("fin-ibd-sponsor", b("保荐代表人", "Sponsor Representative"), "sec-ibd", b("具签字资格、对项目质量负直接责任", "Signing authority; owns deal quality"), ["保代"], { track: "finance", hot: true }),
    R("fin-ibd-exec", b("投行承做", "IBD Execution"), "sec-ibd", b("尽调、材料制作、申报与持续督导", "Diligence, materials, filing, supervision"), ["投行承做", "ibd分析师", "ibd", "投行", "执行"], { track: "finance", hot: true }),
    R("fin-ibd-orig", b("承揽", "Origination"), "sec-ibd", b("拓展客户、承揽 IPO / 再融资 / 并购项目", "Wins IPO / refinancing / M&A mandates"), ["业务拓展", "承揽岗"], { track: "finance" }),
    R("fin-ibd-ecm", b("资本市场部", "Capital Markets (ECM/DCM)"), "sec-ibd", b("发行定价、簿记、销售", "Pricing, bookbuilding, placement"), ["资本市场部", "发行岗", "ecm", "dcm", "承销"], { track: "finance" }),
    R("fin-ibd-ma", b("并购", "M&A"), "sec-ibd", b("并购重组方案与执行", "M&A and restructuring"), ["并购重组", "m&a"], { track: "finance" }),
    R("fin-ibd-ic", b("内核质控", "Internal Control & QC"), "sec-ibd", b("项目风险独立审核", "Independent deal risk review"), ["内核岗", "质控岗"], { track: "finance" }),
    // 卖方研究
    R("fin-res-analyst", b("行业分析师", "Equity Research Analyst"), "sec-research", b("覆盖行业与公司、出研报、路演", "Covers a sector, publishes, roadshows"), ["卖方分析师", "研究员"], { track: "finance", hot: true }),
    R("fin-res-chief", b("首席分析师", "Chief Analyst"), "sec-research", b("团队负责人、核心观点输出", "Team head, top-of-house views"), ["首席", "行业首席"], { track: "finance" }),
    R("fin-res-assoc", b("研究助理", "Research Associate"), "sec-research", b("建模、数据与报告支持", "Modeling, data, report support"), ["研究助理"], { track: "finance" }),
    // 经纪 / 财富
    R("fin-wealth-broker", b("证券经纪人", "Securities Broker"), "sec-wealth", b("开发客户、交易佣金", "Wins clients, earns commission"), ["经纪人"], { track: "finance" }),
    R("fin-wealth-advisor", b("投资顾问", "Investment Advisor"), "sec-wealth", b("向客户提供投资建议与组合服务", "Advises clients on investing"), ["投顾"], { track: "finance", hot: true }),
    R("fin-wealth-pb", b("私人银行家", "Private Banker"), "sec-wealth", b("超高净值综合金融服务", "UHNW comprehensive services"), ["私行客户经理", "财富顾问", "家族办公室"], { track: "finance" }),
    // 买方投研
    R("fin-buy-analyst", b("买方研究员", "Buy-side Analyst"), "buy-side", b("覆盖行业个股、给投资建议", "Covers names, informs decisions"), ["行业研究"], { track: "finance", hot: true }),
    R("fin-buy-pm", b("基金经理", "Fund Manager (PM)"), "buy-side", b("负责组合投资决策与业绩", "Owns portfolio decisions and returns"), ["投资经理", "组合经理", "基金经理助理"], { track: "finance", hot: true }),
    R("fin-buy-pevc", b("投资经理（PE 与 VC）", "PE & VC Investment"), "buy-side", b("项目筛选、尽调、估值与投资决策", "Sourcing, diligence, valuation, decisions"), ["投资经理", "投资总监", "associate", "pe", "vc", "风险投资", "VC 投资经理"], { track: "finance", hot: true }),
    R("fin-buy-postinv", b("投后管理", "Post-investment"), "buy-side", b("被投企业赋能与退出管理", "Portfolio value-add and exits"), ["投后"], { track: "finance" }),
    R("fin-buy-ir", b("募资与投资者关系（IR）", "Fundraising & IR"), "buy-side", b("LP 募集与投资人关系", "LP fundraising and investor relations"), ["ir", "募资", "机构销售"], { track: "finance" }),
    // 量化
    R("fin-quant-qr", b("量化研究员", "Quant Researcher"), "quant", b("Alpha 因子与策略研究", "Alpha factors and strategy research"), ["qr", "策略研究员"], { track: "finance", hot: true }),
    R("fin-quant-qd", b("量化开发", "Quant Developer"), "quant", b("交易系统、回测框架、风控与 PNL", "Trading systems, backtesting, risk"), ["qd", "量化开发工程师", "c++"], { track: "ic", hot: true, alsoIn: ["fintech"] }),
    R("fin-quant-trader", b("量化交易员", "Quant Trader"), "quant", b("策略执行、做市、高频", "Execution, market-making, HFT"), ["高频交易员", "做市交易员"], { track: "finance" }),
    // 保险
    R("fin-ins-actuary", b("精算师", "Actuary"), "insurance", b("定价、准备金、风险评估与产品设计", "Pricing, reserving, risk, product design"), ["精算分析师"], { track: "finance", hot: true, soc: "15-2011" }),
    R("fin-ins-underwrite", b("核保", "Underwriter"), "insurance", b("审核风险、决定承保条件", "Assesses risk, sets terms"), ["核保员"], { track: "finance", soc: "13-2053" }),
    R("fin-ins-claims", b("理赔", "Claims Adjuster"), "insurance", b("审核赔案、勘查定损、赔付", "Reviews, assesses, settles claims"), ["理赔专员", "查勘定损"], { track: "finance" }),
    R("fin-ins-product", b("保险产品", "Insurance Product Manager"), "insurance", b("产品条款、费率与报备", "Terms, rates, filings"), ["产品经理", "健康险"], {}),
    R("fin-ins-tech", b("保险科技", "InsurTech"), "insurance", b("承保理赔系统、精算数据与风控建模", "Underwriting/claims systems and modeling"), ["保险科技开发", "精算科技"], { track: "ic", alsoIn: ["fintech"] }),
    // 金融科技
    R("fin-ft-pay", b("支付产品", "Payments"), "fintech", b("支付产品、清结算、商户与收单", "Payment products, settlement, acquiring"), ["支付产品经理", "清结算"], {}),
    R("fin-ft-riskmodel", b("风控建模", "Credit Risk Modeling"), "fintech", b("授信、反欺诈与评分卡建模", "Credit, anti-fraud, scorecard modeling"), ["信贷风控", "评分卡", "风控建模"], { track: "ic", hot: true, alsoIn: ["quant"] }),
    R("fin-ft-product", b("金融产品经理", "FinTech Product Manager"), "fintech", b("借贷、理财、财富科技产品设计", "Lending, wealth, fintech products"), ["产品经理", "征信产品"], { hot: true }),
    R("fin-ft-eng", b("金融科技工程", "FinTech Engineer"), "fintech", b("后端、大数据、算法工程", "Backend, big data, algorithms"), ["后端开发", "大数据", "算法工程师"], { track: "ic" }),
    R("fin-ft-blockchain", b("区块链研发", "Blockchain"), "fintech", b("联盟链、数字人民币、Web3 研发", "Consortium chains, CBDC, Web3"), ["区块链开发", "数字货币", "web3"], { track: "ic", emerging: true }),
    // 会计 / 审计
    R("fin-acct-audit", b("审计师", "Auditor"), "accounting", b("财报审计与上市 / 并购鉴证", "Financial audit and assurance"), ["审计", "assurance", "四大"], { track: "finance", hot: true, soc: "13-2011" }),
    R("fin-acct-tax", b("税务顾问", "Tax Consultant"), "accounting", b("税务咨询、合规申报、转让定价", "Tax advisory, filing, transfer pricing"), ["税务", "税务顾问"], { track: "finance" }),
    R("fin-acct-fdd", b("交易咨询（FDD）", "Transaction Services"), "accounting", b("财务尽调、估值、并购交易支持", "Financial diligence, valuation, deals"), ["fdd", "估值", "交易咨询"], { track: "finance" }),
    R("fin-acct-corp", b("企业财务", "Corporate Finance"), "accounting", b("核算、报表、FP&A 与资金管理", "Accounting, reporting, FP&A, treasury"), ["总账会计", "fp&a", "财务分析", "财务经理"], {}),
    R("fin-acct-cfo", b("财务总监（CFO）", "Finance Director"), "accounting", b("财务管理与战略财务", "Finance leadership and strategy"), ["财务负责人", "cfo"], { track: "mgmt" }),
    // 风控 / 合规 / 中后台
    R("fin-ops-risk", b("风险管理", "Risk Manager"), "fin-ops", b("风险计量、限额、模型与监控", "Risk measurement, limits, monitoring"), ["风控", "风险经理", "信用风险", "市场风险"], { track: "finance", hot: true }),
    R("fin-ops-approve", b("信贷审批", "Credit Approval"), "fin-ops", b("独立审批授信、把控信用风险", "Independently approves credit"), ["授信审批", "审批官"], { track: "finance" }),
    R("fin-ops-compliance", b("合规与反洗钱", "Compliance & AML"), "fin-ops", b("合规审查、反洗钱监测与报送", "Compliance review, AML monitoring"), ["aml", "kyc", "合规专员"], { track: "finance", hot: true }),
    R("fin-ops-back", b("金融运营", "Financial Operations"), "fin-ops", b("清算、结算、估值与份额登记", "Clearing, settlement, valuation, TA"), ["运营专员", "基金运营", "清算", "ta", "中后台"], {}),
    // 银行运营与线上渠道
    R("bank-ops-teller", b("银行柜员", "Bank Teller"), "bank-ops", b("办存取汇兑与开户，管现金与凭证", "Handles deposits, transfers, account opening, cash"), ["柜员", "综合柜员", "银行柜面", "对私柜员", "现金柜员"], { track: "fininst", soc: "43-3071" }),
    R("bank-ops-lobby", b("大堂经理", "Branch Lobby Manager"), "bank-ops", b("分流客户、做业务引导与现场营销", "Directs customers, guides, sells on the floor"), ["大堂经理", "客户服务经理（网点）", "网点大堂"], { track: "fininst" }),
    R("bank-ops-branch", b("网点运营主管", "Branch Operations Supervisor"), "bank-ops", b("管网点授权、账务差错与运营合规", "Owns authorizations, error handling, branch compliance"), ["运营主管", "会计主管", "网点运营", "营运主管"], { track: "fininst" }),
    R("bank-ops-bill", b("票据与国际业务", "Bills & Trade Finance"), "bank-ops", b("办票据贴现、信用证与结售汇", "Handles bills, letters of credit, FX settlement"), ["票据业务", "国际业务", "贸易融资操作", "信用证", "结售汇"], { track: "fininst" }),
    R("bank-ops-clear", b("清算与账务处理", "Clearing & Accounting Ops"), "bank-ops", b("跑清算批量、对账与账务差错处理", "Runs clearing batches, reconciliation, corrections"), ["清算岗", "账务处理", "对账", "运营中心", "后台运营"], { track: "fininst" }),
    R("bank-ops-custody", b("资产托管运营", "Custody Operations"), "bank-ops", b("托管资产的估值核算与份额登记", "Valuation, accounting, registration for custody"), ["托管运营", "估值核算", "份额登记", "托管清算"], {}),
    R("bank-ops-mobile", b("手机银行产品经理", "Mobile Banking PM"), "bank-ops", b("做手机银行的功能、转化与体验", "Owns mobile-banking features, conversion, experience"), ["手机银行产品", "信用卡app产品", "银行app产品经理", "线上渠道产品"], { hot: true }),
    R("bank-ops-open", b("开放银行产品经理", "Open Banking PM"), "bank-ops", b("把账户与支付能力做成接口对外输出", "Packages account and payment capability as APIs"), ["开放银行", "api开放平台", "场景金融产品", "银行开放平台"], {}),
    R("bank-ops-online", b("线上渠道与私域运营", "Digital Channel Operations"), "bank-ops", b("做手机银行与企业微信上的活客与转化", "Grows engagement and conversion on digital channels"), ["线上运营（银行）", "私域运营（银行）", "活客运营", "渠道运营（银行）"], {}),
    R("bank-ops-cs", b("消保与投诉处理", "Consumer Protection"), "bank-ops", b("处理消保投诉与监管转办，做整改闭环", "Handles complaints and regulator referrals"), ["消保", "消费者权益保护", "投诉处理（银行）", "监管投诉"], {}),
    // 金融机构科技
    R("fin-it-core", b("核心系统开发", "Core Banking Engineer"), "fin-instech", b("做存贷核算、支付清算这类核心系统", "Builds core ledger, payment and clearing systems"), ["核心系统", "银行核心", "核心研发", "分布式核心", "银行系统开发"], {}),
    R("fin-it-dev", b("金融机构软件研发", "Financial Software Engineer"), "fin-instech", b("在科技子公司里做业务系统研发", "Builds business systems inside a tech subsidiary"), ["金融科技研发", "科技子公司开发", "银行开发", "券商开发", "保险科技研发"], { hot: true }),
    R("fin-it-data", b("金融数据分析", "Financial Data Analyst"), "fin-instech", b("做客群分析、经营报表与监管报送取数", "Customer analytics, management and regulatory reporting"), ["银行数据分析", "数据分析（金融）", "经营分析（银行）", "监管报送"], {}),
    R("fin-it-pm", b("金融科技项目经理", "FinTech Project Manager"), "fin-instech", b("管系统建设项目的范围、进度与验收", "Runs system delivery scope, schedule, acceptance"), ["科技项目经理", "系统项目经理（金融）", "实施项目经理（金融）"], { track: "mgmt" }),
    R("fin-it-arch", b("金融系统架构师", "Financial Systems Architect"), "fin-instech", b("定系统架构与技术选型，管信创迁移", "Sets architecture and technology choices"), ["架构师（金融）", "系统架构（银行）", "技术架构（券商）", "信创迁移"], {}),
    R("fin-it-sec", b("金融信息安全", "Financial Information Security"), "fin-instech", b("按监管要求做等级保护与安全审计", "Meets regulatory security and audit requirements"), ["信息安全（金融）", "等级保护", "安全合规（银行）", "科技风险"], {}),
    // 券商中后台
    R("sec-mid-broker", b("经纪业务运营", "Brokerage Operations"), "sec-mid", b("管开户、账户与交易结算的日常运营", "Runs account opening, accounts, settlement"), ["经纪运营", "开户运营", "客户运营（券商）", "营业部运营"], {}),
    R("sec-mid-inst", b("机构业务", "Institutional Business"), "sec-mid", b("服务机构客户的交易、研究与资源对接", "Serves institutional clients across trading and research"), ["机构销售", "机构业务", "pb业务", "机构客户经理"], { track: "finance" }),
    R("sec-mid-margin", b("两融与衍生品运营", "Margin & Derivatives Ops"), "sec-mid", b("管两融账户、担保比例与场外衍生品台账", "Manages margin accounts, ratios, OTC books"), ["两融运营", "融资融券", "场外衍生品运营", "收益凭证"], {}),
    R("sec-mid-fi", b("债券承销与固收", "Fixed Income & DCM"), "sec-mid", b("做债券承销发行与固收业务执行", "Executes bond underwriting and fixed-income deals"), ["债券承销", "固收业务", "dcm", "债务融资"], { track: "finance" }),
    R("sec-mid-abs", b("资产证券化（ABS）", "Securitization"), "sec-mid", b("做资产证券化的结构设计与发行", "Structures and issues securitized products"), ["abs", "资产证券化", "结构融资", "reits业务"], { track: "finance" }),
    R("sec-mid-support", b("投研支持", "Research Support"), "sec-mid", b("给研究与投资团队做数据、模型与排版支持", "Supports research with data, models, production"), ["研究支持", "研究助理", "数据支持（券商）", "研报制作"], {}),
  ],
};

/* ============================================================================
   其余线上面试主战场 —— 核心岗位族（覆盖广度优先）
   ============================================================================ */
const profServices: CatIndustry = {
  id: "prof-services",
  name: b("咨询 / 专业服务", "Consulting & Professional"),
  sector: "finance",
  gist: b("战略、管理、数字化与财务的知识型对外服务", "Strategy, management, digital, financial advisory"),
  online: 2,
  mapId: "consulting",
  // 2026.07 按 07.14 拍板扩六轨：总览与咨询挂 consulting、人力挂 hr-services、法律
  // 挂 legal;财务审计税务/检测认证知产两张新图见 ind-profsvc-subs.ts。
  flowTracks: [
    { id: "prof-services", label: b("总览", "Overview"), mapId: "consulting" },
    { id: "consult-track", label: b("咨询", "Consulting"), mapId: "consulting" },
    { id: "accounting-firm", label: b("财务 / 审计 / 税务", "Accounting & audit"), mapId: "accounting-firm" },
    { id: "hr-services", label: b("人力资源服务", "HR services"), mapId: "hr-services" },
    { id: "legal", label: b("法律", "Legal"), mapId: "legal" },
    { id: "tic-cert", label: b("检测认证 / 知产", "TIC & IP"), mapId: "tic-cert" },
  ],
  families: [
    F("consult-strategy", b("战略 / 管理咨询", "Strategy & Management"), b("为高层解决最难的经营问题", "Solves executives' hardest problems")),
    F("consult-tech", b("数字化 / IT 咨询", "Digital & IT Consulting"), b("技术与系统的转型咨询", "Technology and systems transformation")),
    F("consult-ops", b("职能咨询", "Functional Consulting"), b("人力、财务与风险的专项咨询", "HR, finance, risk advisory")),
    F("ps-acct", b("财务 / 审计 / 税务", "Accounting & Audit"), b("审计执行、复核与税务", "Audit, review, tax")),
    F("ps-tic", b("检测认证 / 知产", "TIC & IP"), b("检测、认证审核与知产代理", "Testing, certification, IP agency")),
  ],
  roles: [
    // 战略 / 管理咨询
    R("cons-analyst", b("咨询分析师", "Business Analyst"), "consult-strategy", b("研究、建模与分析，项目执行层", "Research, modeling, analysis"), ["ba", "analyst", "咨询顾问"], { track: "finance", hot: true, soc: "13-1111" }),
    R("cons-consultant", b("咨询顾问", "Consultant"), "consult-strategy", b("独立负责模块、产出洞察与建议", "Owns workstreams, delivers insight"), ["consultant", "顾问", "战略顾问", "管理顾问"], { track: "finance", hot: true, soc: "13-1111" }),
    R("cons-em", b("项目经理", "Engagement Manager"), "consult-strategy", b("统筹整个项目与客户关系", "Runs the engagement and client"), ["项目经理", "project leader", "em"], { track: "finance", soc: "13-1111" }),
    R("cons-partner", b("合伙人", "Partner"), "consult-strategy", b("赢单、客户关系与业务负责", "Wins work, owns relationships and P&L"), ["principal", "副合伙人", "partner"], { track: "finance", soc: "13-1111" }),
    R("cons-strategy", b("战略咨询顾问", "Strategy Consultant"), "consult-strategy", b("公司战略、增长与市场进入", "Corporate strategy, growth, market entry"), ["战略咨询", "增长战略"], { track: "finance", soc: "13-1111" }),
    R("cons-ops", b("运营与流程咨询", "Operations Consultant"), "consult-strategy", b("运营改善、流程与降本", "Operations improvement, process, cost"), ["运营咨询", "流程优化", "精益"], { track: "finance", soc: "13-1111" }),
    R("cons-research", b("行业研究员", "Industry Researcher"), "consult-strategy", b("行业研究、专家访谈与数据", "Industry research, expert calls, data"), ["行业研究", "研究员", "专家网络"], { soc: "19-3094" }),
    R("cons-dd", b("商业尽调", "Commercial Due Diligence"), "consult-strategy", b("投前商业尽调与市场验证", "Pre-deal commercial DD and validation"), ["商业尽调", "cdd", "尽职调查"], { track: "finance", soc: "13-1111" }),
    // 数字化 / IT 咨询
    R("cons-it", b("数字化顾问", "Digital & IT Consultant"), "consult-tech", b("数字化转型、系统与技术实施咨询", "Digital transformation, systems advisory"), ["数字化顾问", "技术咨询"], { track: "finance", soc: "13-1111" }),
    R("cons-data", b("数据与 AI 咨询", "Data & AI Consultant"), "consult-tech", b("数据战略、分析与 AI 落地咨询", "Data strategy, analytics, AI advisory"), ["数据咨询", "ai咨询", "数据战略"], { emerging: true }),
    R("cons-erp", b("系统实施顾问（ERP）", "ERP Consultant"), "consult-tech", b("ERP 与业务系统实施顾问", "ERP and business-system implementation"), ["erp顾问", "sap", "系统实施"], { soc: "15-1211" }),
    R("cons-cloud", b("云与架构咨询", "Cloud & Architecture"), "consult-tech", b("云迁移与企业架构咨询", "Cloud migration and enterprise architecture"), ["云咨询", "架构咨询", "云迁移"], { soc: "15-1241" }),
    R("cons-sec", b("网络安全咨询", "Security Consultant"), "consult-tech", b("安全评估、合规与体系咨询", "Security assessment, compliance advisory"), ["安全咨询", "等保", "安全合规"], { soc: "15-1212" }),
    // 职能咨询
    R("cons-hr", b("人力资源咨询", "HR Consultant"), "consult-ops", b("组织、薪酬、绩效与人才咨询", "Org, comp, performance, talent advisory"), ["组织发展顾问", "薪酬咨询"], { track: "finance", soc: "13-1111" }),
    R("cons-fin", b("财务咨询", "Financial Advisory"), "consult-ops", b("财务、交易、风险与合规咨询", "Finance, deal, risk, compliance advisory"), ["财务顾问", "fa"], { track: "finance", soc: "13-1111" }),
    R("cons-scm", b("供应链咨询", "Supply Chain Consultant"), "consult-ops", b("供应链网络与运营咨询", "Supply-chain network and ops advisory"), ["供应链咨询", "运营咨询"], { track: "finance", soc: "13-1111" }),
    R("cons-risk", b("风险与内控咨询", "Risk & Controls"), "consult-ops", b("风险管理、内控与合规咨询", "Risk, internal control, compliance advisory"), ["风险咨询", "内控", "合规咨询"], { track: "finance", soc: "13-1041" }),
    R("cons-esg", b("可持续发展咨询（ESG）", "ESG Consultant"), "consult-ops", b("ESG、双碳与可持续发展咨询", "ESG, carbon, sustainability advisory"), ["esg咨询", "可持续", "双碳咨询", "可持续咨询"], { emerging: true }),
    // 财务 / 审计 / 税务
    R("ps-auditor", b("审计员", "Auditor"), "ps-acct", b("现场审计与底稿", "Fieldwork and workpapers"), ["审计", "审计助理", "audit"], { track: "finance", hot: true, soc: "13-2011" }),
    R("ps-auditmgr", b("审计经理", "Audit Manager"), "ps-acct", b("审计计划、复核与项目管理", "Audit planning, review, management"), ["审计经理", "审计项目经理"], { track: "finance", soc: "13-2011" }),
    R("ps-tax", b("税务顾问", "Tax Advisor"), "ps-acct", b("税务合规、筹划与咨询", "Tax compliance, planning, advisory"), ["税务", "税务师", "tax"], { track: "finance", soc: "13-2011" }),
    R("ps-valuation", b("资产评估", "Valuation"), "ps-acct", b("企业、资产与无形资产评估", "Business, asset, intangible valuation"), ["评估", "估值", "资产评估"], { track: "finance", soc: "13-2099" }),
    R("ps-internal", b("内部审计", "Internal Auditor"), "ps-acct", b("企业内审与风险控制", "In-house internal audit and controls"), ["内审", "内部审计", "风控审计"], { track: "finance", soc: "13-2011" }),
    R("ps-tas", b("交易服务 (TAS/FDD)", "Transaction Services"), "ps-acct", b("财务尽调与交易支持", "Financial due diligence and deal support"), ["财务尽调", "fdd", "交易服务"], { track: "finance", soc: "13-2099" }),
    R("ps-forensic", b("法务会计", "Forensic Accountant"), "ps-acct", b("舞弊调查与法务会计", "Fraud investigation and forensics"), ["法务会计", "舞弊审计", "反舞弊"], { track: "finance", soc: "13-2011" }),
    R("ps-bookkeep", b("代理记账", "Outsourced Accounting"), "ps-acct", b("代理记账与财务外包服务", "Bookkeeping and finance outsourcing"), ["代账", "财务外包", "记账"], { track: "finance", soc: "43-3031" }),
    // 检测认证 / 知产
    R("ps-tester", b("检测工程师", "Test Engineer"), "ps-tic", b("实验室检测与数据", "Lab testing and data"), ["检测", "实验室", "检验"], { soc: "19-4099" }),
    R("ps-certifier", b("认证审核员", "Certification Auditor"), "ps-tic", b("体系与产品认证审核", "System and product certification audit"), ["审核员", "认证", "体系审核"], { soc: "13-1041" }),
    R("ps-patent", b("专利代理师", "Patent Agent"), "ps-tic", b("专利撰写、申请与授权", "Patent drafting, filing, grant"), ["专利代理", "知产", "专利工程师"], { track: "legal" }),
    R("ps-trademark", b("商标代理", "Trademark Agent"), "ps-tic", b("商标注册、监测与维权", "Trademark filing, watch, enforcement"), ["商标代理", "商标", "知产代理"], { track: "legal" }),
    R("ps-iplaw", b("知产诉讼支持", "IP Litigation Support"), "ps-tic", b("知产诉讼、无效与检索支持", "IP litigation, invalidation, search"), ["知产诉讼", "专利无效", "ip"], { soc: "23-2011", track: "legal" }),
    R("ps-metrology", b("计量校准", "Metrology & Calibration"), "ps-tic", b("计量校准与量值溯源", "Metrology, calibration, traceability"), ["计量", "校准", "计量师"], { soc: "19-4099" }),
  ],
};

const enterprise: CatIndustry = {
  id: "enterprise",
  name: b("企业服务 / SaaS", "Enterprise & SaaS"),
  sector: "tech",
  gist: b("面向企业客户的软件、解决方案与交付", "Software, solutions and delivery for businesses"),
  online: 2,
  mapId: "saas",
  foldedInto: "internet",
  families: [
    F("ent-solution", b("解决方案", "Solutions"), b("面向客户设计产品方案", "Designs client solutions")),
    F("ent-delivery", b("实施 / 交付", "Implementation"), b("部署、配置与上线交付", "Deploys and delivers")),
    F("ent-success", b("客户成功 / 销售", "Success & Sales"), b("获客、留存、续费与增购", "Acquisition, retention, expansion")),
  ],
  roles: [
    R("ent-sa", b("解决方案架构师", "Solution Architect"), "ent-solution", b("面向客户设计产品解决方案", "Designs client-facing solutions"), ["方案顾问", "解决方案架构师", "sa"], { alsoIn: ["ent-success"] }),
    R("ent-presales", b("售前顾问", "Pre-sales Consultant"), "ent-solution", b("方案演示与技术答疑", "Demos and technical Q&A"), ["售前", "技术支持"], { hot: true }),
    R("ent-impl", b("实施顾问", "Implementation Consultant"), "ent-delivery", b("部署、配置与上线交付", "Deployment, config, go-live"), ["实施工程师", "交付经理"], {}),
    R("ent-csm", b("客户成功经理", "Customer Success Manager"), "ent-success", b("客户留存、续费与增购", "Retention, renewal, upsell"), ["csm", "客户成功经理"], { hot: true }),
    R("ent-sdr", b("销售开发代表（SDR）", "Sales Development Rep"), "ent-success", b("线索开发与销售转化", "Lead development and closing"), ["bd", "商务", "销售代表", "sdr"], { hot: true }),
    R("ent-pm", b("SaaS 产品经理", "SaaS Product Manager"), "ent-solution", b("B 端 SaaS 产品规划与设计", "B2B SaaS product planning"), ["saas产品", "b端产品", "产品经理"], { hot: true }),
    R("ent-ux", b("SaaS 产品设计", "SaaS Product Design"), "ent-solution", b("企业软件交互与体验设计", "Enterprise software UX"), ["ux", "b端设计", "交互设计"], { soc: "15-1255" }),
    R("ent-consultant", b("业务咨询顾问", "Business Consultant"), "ent-solution", b("客户业务诊断与方案咨询", "Client business diagnosis and advisory"), ["业务咨询", "顾问", "行业专家"], { soc: "13-1111" }),
    R("ent-pmo", b("交付项目经理", "Delivery Project Manager"), "ent-delivery", b("实施项目进度与交付管理", "Implementation project delivery"), ["项目经理", "交付经理", "pmo"], { soc: "13-1082" }),
    R("ent-support", b("技术支持", "Technical Support"), "ent-delivery", b("产品技术支持与运维", "Product support and operations"), ["技术支持", "运维", "support"], { soc: "15-1232" }),
    R("ent-training", b("客户培训", "Customer Training"), "ent-delivery", b("客户培训与产品赋能", "Customer training and enablement"), ["客户培训", "赋能", "培训"], { soc: "13-1151" }),
    R("ent-ae", b("客户经理", "Account Executive"), "ent-success", b("新签销售与商机推进", "New-business sales and pipeline"), ["ae", "客户经理", "销售"], { soc: "41-4011" }),
    R("ent-account", b("大客户销售（KA）", "Key Account Sales"), "ent-success", b("大客户拓展与关系经营", "Enterprise account growth"), ["大客户", "ka", "kae", "KA 销售"], { soc: "41-4011" }),
    R("ent-renewal", b("续费与增购运营", "Renewal & Expansion"), "ent-success", b("续费率与增购运营", "Renewal rate and expansion"), ["续费", "增购", "客户运营"], { soc: "41-3091" }),
    R("ent-revops", b("收入运营（RevOps）", "Revenue Operations"), "ent-success", b("销售与收入流程运营", "Sales and revenue process ops"), ["revops", "销售运营", "收入运营"], { soc: "13-1161" }),
    R("ent-partner", b("渠道生态", "Partnerships"), "ent-success", b("渠道伙伴与生态拓展", "Channel partners and ecosystem"), ["渠道", "生态", "合作伙伴"], { soc: "41-4011" }),
  ],
};

const education: CatIndustry = {
  id: "education-cat",
  name: b("教育", "Education"),
  sector: "public",
  gist: b("在线教育、教研教学与教育产品", "Online education, curriculum, teaching, product"),
  online: 2,
  mapId: "education",
  // 2026.07 按 07.14 拍板扩六轨：总览与学校教育挂已有 education 图;K12/职业培训/
  // 学前/教育科技四张新图见 ind-education-subs.ts。
  flowTracks: [
    { id: "education-cat", label: b("总览", "Overview"), mapId: "education" },
    { id: "edu-k12", label: b("K12 / 素质教育", "K12 & enrichment"), mapId: "edu-k12" },
    { id: "edu-vocational", label: b("职业培训", "Vocational"), mapId: "edu-vocational" },
    { id: "edu-preschool", label: b("学前", "Early childhood"), mapId: "edu-preschool" },
    { id: "edu-school", label: b("学校教育", "K12 schools"), mapId: "education" },
    { id: "edu-tech", label: b("教育科技 / 教研", "EdTech"), mapId: "edu-tech" },
  ],
  families: [
    F("edu-content", b("教研 / 内容", "Curriculum & Content"), b("课程体系、教研、命题与教辅内容", "Curriculum, pedagogy, assessment, materials")),
    F("edu-teach", b("教学 / 授课", "Teaching"), b("各学段各类型的授课、辅导与保教", "Teaching, tutoring and care across stages")),
    F("edu-service", b("招生 / 学员服务", "Enrollment & Student Service"), b("招生咨询、学习管理、教务与校区服务", "Enrollment, learning management, academic affairs, campus")),
    F("edu-careers", b("就业 / 升学 / 留学", "Careers & Admissions"), b("就业推荐、升学规划与留学申请", "Placement, admissions planning, study-abroad")),
    F("edu-ops", b("运营 / 增长", "Ops & Growth"), b("教育运营、投放、社群与数据", "Education ops, ads, community, data")),
    F("edu-product", b("产品 / 技术", "Product & Tech"), b("学习产品、教研工具与研发", "Learning products, edtech tools, engineering")),
    F("edu-mgmt", b("管理 / 职能", "Management & Corp"), b("校区园所管理、教学教研负责人与拓校", "Campus/school leadership, academic heads, expansion")),
    /* 2026.07.31 覆盖度审计补：职业教育与企业培训（B 端）、托育（0-3 岁）两片零覆盖。 */
    F("edu-voc", b("职业教育与企业培训", "Vocational & corporate training"), b("技能培训、考证与企业内训", "Skills, certification, corporate learning")),
    F("edu-early", b("托育（0-3 岁）", "Early childhood care"), b("托育服务、园所运营与家长沟通", "Infant care, centre operations, parent comms")),
  ],
  roles: [
    // 教研 / 内容
    R("edu-rd", b("教研", "Curriculum R&D"), "edu-content", b("课程体系与教学内容研发", "Curriculum and content R&D"), ["教研员", "教研老师"], { hot: true, soc: "25-9031" }),
    R("edu-id", b("教学设计", "Instructional Designer"), "edu-content", b("课程结构与学习体验设计", "Course structure and learning design"), ["课程设计师", "id", "教学设计", "课程设计"], {}),
    R("edu-editor", b("教辅内容编辑", "Content Editor"), "edu-content", b("讲义、题库与教辅内容编辑", "Notes, question banks, materials"), ["教辅编辑", "内容编辑"], {}),
    R("edu-item", b("命题教研", "Assessment Writer"), "edu-content", b("试题命制与题库标准化建设", "Item writing and question-bank standards"), ["命题老师", "题库", "测评教研", "题库教研"], { soc: "25-9031" }),
    R("edu-courseware", b("课件制作", "Courseware Producer"), "edu-content", b("图文、动画与音视频课程制作", "Text, animation and A/V courseware"), ["课件制作", "课程制作", "教育音视频"], {}),
    R("edu-intlcurr", b("国际课程教研", "Intl Curriculum"), "edu-content", b("AP / IB / A-Level 等国际课程研发", "AP / IB / A-Level curriculum"), ["国际课程", "ap", "ib", "alevel"], {}),
    R("edu-teachtrain", b("教师培训", "Teacher Trainer"), "edu-content", b("教师培训与教学教研标准化", "Teacher training and teaching standards"), ["师训", "教师培训", "教师发展"], { soc: "25-9031" }),
    R("edu-subjectlead", b("学科负责人", "Subject Lead"), "edu-content", b("学科教研统筹与教材主编", "Leads subject curriculum and materials"), ["学科负责人", "教材主编", "学科主管"], { track: "mgmt" }),
    // 教学 / 授课
    R("edu-teacher", b("学科老师", "Subject Teacher"), "edu-teach", b("线上线下学科授课与辅导", "Teaches and tutors a subject"), ["主讲老师", "辅导老师", "学科老师", "辅导"], { hot: true, soc: "25-3021" }),
    R("edu-lead", b("主讲名师", "Lead Instructor"), "edu-teach", b("头部主讲、大班课与名师课程", "Star instructor for large classes"), ["名师", "主讲", "头部老师"], { hot: true }),
    R("edu-ta", b("助教与答疑老师", "Teaching Assistant"), "edu-teach", b("课后答疑、作业批改与练习盯控", "After-class Q&A, grading, practice"), ["助教", "答疑老师", "辅导助教"], { soc: "25-9042" }),
    R("edu-preteacher", b("幼师", "Preschool Teacher"), "edu-teach", b("幼儿园保育与教学", "Kindergarten care and teaching"), ["幼儿园老师", "幼师", "学前教师"], { soc: "25-2011" }),
    R("edu-childcare", b("保育员", "Childcare & Health"), "edu-teach", b("幼儿生活照护与卫生保健", "Children's daily care and health"), ["保育员", "保健医", "生活老师", "保健"], { soc: "39-9011" }),
    R("edu-special", b("特教老师", "Special-Ed Teacher"), "edu-teach", b("特殊教育与融合教育", "Special and inclusive education"), ["特教", "融合教育", "康复老师"], { soc: "25-2059" }),
    R("edu-oral", b("外教与口语老师", "Language Teacher"), "edu-teach", b("外语口语与语言培训授课", "Foreign-language and oral teaching"), ["外教", "口语老师", "英语老师"], { soc: "25-1124" }),
    R("edu-vocteacher", b("职业技能讲师", "Vocational Instructor"), "edu-teach", b("职业技能实操授课与实训", "Hands-on vocational skill teaching"), ["培训讲师", "技能讲师", "实训老师"], { soc: "25-1194" }),
    R("edu-coach", b("素质艺体教练", "Enrichment Coach"), "edu-teach", b("编程、美术、音乐、体育等素质教学", "Coding, art, music, sports enrichment"), ["编程老师", "美术老师", "体育教练", "口才老师"], {}),
    R("edu-faculty", b("高校教师", "Higher-Ed Faculty"), "edu-teach", b("高等院校教学与科研", "University teaching and research"), ["高校教师", "讲师", "辅导员"], { soc: "25-1099" }),
    // 招生 / 学员服务
    R("edu-counselor", b("课程顾问", "Course Counselor"), "edu-service", b("试听转化与报名咨询", "Trial conversion and enrollment"), ["课程顾问", "招生顾问", "学习顾问", "招生"], { hot: true, soc: "41-3091" }),
    R("edu-telesales", b("电话招生", "Enrollment Telesales"), "edu-service", b("电话邀约与报名转化", "Phone outreach and conversion"), ["电销", "电话招生", "课程销售"], { soc: "41-9041" }),
    R("edu-ground", b("渠道招生", "Channel Recruiter"), "edu-service", b("地推、渠道与转介绍招生", "Ground, channel and referral recruiting"), ["地推", "渠道招生", "市场专员"], {}),
    R("edu-advisor", b("班主任与学管师", "Learning Manager"), "edu-service", b("学员服务、续费与学习管理", "Student service, renewal, management"), ["学管", "班主任", "辅导员"], { hot: true, soc: "25-9031" }),
    R("edu-planner", b("学习规划师", "Learning Planner"), "edu-service", b("学情诊断与长期学习规划", "Diagnoses and plans the learning path"), ["学习规划师", "规划师", "学业规划"], { hot: true }),
    R("edu-academic", b("教务", "Academic Affairs"), "edu-service", b("排课、考勤与教学事务管理", "Scheduling, attendance, academic ops"), ["教务", "教务老师", "排课"], { soc: "25-9031" }),
    R("edu-campus", b("校区长", "Campus Manager"), "edu-service", b("单校区招生、教学与经营统筹", "Runs a campus end to end"), ["校区长", "校区经理", "中心校长", "校区运营"], { track: "mgmt" }),
    R("edu-parent", b("家长运营", "Parent Liaison"), "edu-service", b("家长沟通、满意度与家园共育", "Parent communication and satisfaction"), ["家长运营", "家校沟通", "客户服务", "家园共育"], {}),
    // 就业 / 升学 / 留学
    R("edu-career", b("就业指导", "Career Services"), "edu-careers", b("职业培训的就业推荐与跟踪", "Placement and outcome tracking"), ["就业老师", "就业指导", "职业规划"], { soc: "21-1012" }),
    R("edu-studyabroad", b("留学顾问", "Study-Abroad Counselor"), "edu-careers", b("留学申请规划与院校选择", "Study-abroad planning and selection"), ["留学顾问", "留学规划", "海外申请"], { hot: true }),
    R("edu-admission", b("升学规划", "Admissions Planner"), "edu-careers", b("升学路径与志愿填报规划", "Admissions pathways and applications"), ["升学规划", "志愿填报", "生涯规划"], {}),
    R("edu-visa", b("文书与签证顾问", "Essay & Visa Advisor"), "edu-careers", b("留学申请文书与签证办理", "Application essays and visa"), ["文书老师", "签证", "留学文书"], {}),
    R("edu-corpcoop", b("校企合作", "Industry Partnership"), "edu-careers", b("校企合作与产教融合资源对接", "Builds employer and industry ties"), ["校企合作", "产教融合", "就业渠道"], { alsoIn: ["edu-content"] }),
    // 运营 / 增长
    R("edu-growth", b("教育增长运营", "Education Growth"), "edu-ops", b("获客投放与增长运营", "Acquisition, ads, growth ops"), ["教育运营", "投放", "增长运营"], {}),
    R("edu-community", b("社群运营", "Community Ops"), "edu-ops", b("学员社群、私域与转介绍运营", "Student community and private-domain ops"), ["社群运营", "私域运营", "班群"], { hot: true }),
    R("edu-newmedia", b("新媒体与短视频运营", "New-media Ops"), "edu-ops", b("公众号、短视频与直播获客", "Public accounts, short video, livestream"), ["新媒体运营", "短视频运营", "直播运营"], {}),
    R("edu-user", b("续费运营", "Retention Ops"), "edu-ops", b("用户生命周期、活跃与续费运营", "Lifecycle, engagement, renewal ops"), ["用户运营", "续费运营", "会员运营"], {}),
    R("edu-brand", b("品牌市场", "Brand Marketing"), "edu-ops", b("教育品牌传播与市场活动", "Education brand and marketing"), ["品牌", "市场经理", "市场营销"], { soc: "13-1161" }),
    R("edu-datops", b("学习数据分析", "Learning Data Analyst"), "edu-ops", b("学习行为与经营数据分析", "Learning behavior and business analytics"), ["数据分析", "学习数据", "bi"], { soc: "15-2051", alsoIn: ["edu-product"] }),
    // 产品 / 技术
    R("edu-pm", b("教育产品经理", "Education PM"), "edu-product", b("学习类产品规划与设计", "Plans and designs learning products"), ["产品经理", "教育产品", "在线教育产品"], { hot: true, alsoIn: ["edu-ops"] }),
    R("edu-learnpd", b("学习产品设计", "Learning Product Designer"), "edu-product", b("学习路径、激励与体验设计", "Learning-path, motivation, experience"), ["学习设计", "产品设计", "学习体验"], {}),
    R("edu-ue", b("学习体验设计（UX）", "Learning UX"), "edu-product", b("教育产品交互与视觉设计", "Interaction and visual design for edu products"), ["ux", "交互设计", "视觉设计"], { soc: "15-1255" }),
    R("edu-ai", b("AI 自适应学习", "Adaptive & AI Learning"), "edu-product", b("自适应学习与 AI 辅导能力研发", "Adaptive learning and AI tutoring"), ["自适应学习", "ai教育", "智能辅导", "大模型教育", "AI 学习"], { emerging: true }),
    R("edu-fe", b("前端开发", "Frontend Engineer"), "edu-product", b("教育产品前端与互动课件开发", "Edtech frontend and interactive courseware"), ["前端", "web前端", "h5"], { soc: "15-1254" }),
    R("edu-be", b("后端开发", "Backend Engineer"), "edu-product", b("教育平台服务端与直播系统", "Edtech backend and live systems"), ["后端", "java", "服务端"], { soc: "15-1252" }),
    R("edu-testeng", b("测评系统工程师", "Assessment-system Engineer"), "edu-product", b("测评、题库与教研工具系统开发", "Assessment and courseware tooling"), ["测评系统", "教研工具", "题库系统"], { alsoIn: ["edu-content"] }),
    // 管理 / 职能
    R("edu-principal", b("校长", "Principal"), "edu-mgmt", b("园所与校区整体管理", "Runs a school or kindergarten"), ["园长", "校长", "教学校长"], { track: "mgmt", soc: "11-9031" }),
    R("edu-director", b("教学总监", "Academic Director"), "edu-mgmt", b("教学教研体系整体负责人", "Owns teaching and curriculum system"), ["教学总监", "教研总监", "学术负责人"], { track: "mgmt" }),
    R("edu-head", b("机构负责人", "Head of Institution"), "edu-mgmt", b("机构或区域整体经营负责人", "Runs an institution or region"), ["校区总", "分校校长", "总经理"], { track: "mgmt" }),
    R("edu-fran", b("加盟拓校", "Franchise & Expansion"), "edu-mgmt", b("加盟招商与新校区拓展", "Franchise sales and new-campus expansion"), ["加盟", "拓校", "招商"], {}),
    R("edu-hr", b("师资招聘", "Faculty Recruiting"), "edu-mgmt", b("教师招聘与师资队伍建设", "Teacher recruiting and faculty building"), ["师资招聘", "教育hr", "招聘", "hr"], { soc: "13-1071" }),
    // 职业教育与企业培训
    R("edu-voc-trainer", b("企业内训师", "Corporate Trainer"), "edu-voc", b("开发内训课程并上台讲，跟进训后转化", "Builds and delivers in-house courses"), ["内训师", "企业培训师", "培训讲师", "讲师（企业）"], {}),
    R("edu-voc-consult", b("培训顾问", "Training Consultant"), "edu-voc", b("谈企业培训需求，出方案与报价", "Scopes corporate training needs and proposals"), ["培训顾问", "企业培训销售", "培训方案顾问", "学习顾问"], { hot: true }),
    R("edu-voc-univ", b("企业大学运营", "Corporate University Operations"), "edu-voc", b("搭课程体系与学习平台，管学时与认证", "Builds curriculum, platform, credit and certification"), ["企业大学", "学习发展运营", "培训运营", "学习平台运营"], {}),
    R("edu-voc-skill", b("职业技能培训销售", "Vocational Course Sales"), "edu-voc", b("卖技能与考证课程，做转化与续报", "Sells skills and certification courses"), ["课程销售", "招生顾问（职教）", "学习规划师", "技能培训销售"], { hot: true }),
    R("edu-voc-cert", b("考证与公考产品", "Certification & Civil Exam Products"), "edu-voc", b("跟考纲做课程与题库产品", "Builds courses and item banks to the syllabus"), ["公考产品", "考证产品", "题库产品", "教资产品", "考研产品"], {}),
    R("edu-voc-it", b("IT 培训讲师", "IT Instructor"), "edu-voc", b("讲编程与运维实战课，带项目实训", "Teaches programming and ops with projects"), ["it讲师", "编程讲师", "技术讲师", "实训讲师"], {}),
    R("edu-voc-bd", b("职业教育校企合作", "School-Enterprise Partnership"), "edu-voc", b("对接院校与企业做订单班与实训基地", "Builds school-enterprise programs"), ["校企合作", "产教融合", "订单班", "实训基地合作"], {}),
    // 托育（0-3 岁）
    R("edu-early-nurse", b("托育师", "Infant Care Educator"), "edu-early", b("照护与陪伴 0-3 岁婴幼儿的日常与游戏", "Cares for and engages infants and toddlers"), ["托育师", "育婴师（托育）", "保育员", "托班老师"], {}),
    R("edu-early-dean", b("托育中心园长", "Early Care Centre Director"), "edu-early", b("管托育机构的招生、师资与卫生合规", "Runs enrollment, staff, health compliance"), ["托育园长", "园长（托育）", "早教中心店长", "托育中心负责人"], { track: "mgmt" }),
    R("edu-early-ops", b("托育运营", "Early Care Operations"), "edu-early", b("做招生转化、家长沟通与课程排期", "Drives enrollment, parent comms, scheduling"), ["托育运营", "早教运营", "招生运营（托育）", "家长运营"], {}),
  ],
};

const media: CatIndustry = {
  id: "media-cat",
  name: b("广告 / 传媒", "Advertising & Media"),
  sector: "consumer",
  gist: b("广告营销、内容采编、短视频直播与经纪", "Advertising, editorial, short video, talent"),
  online: 1,
  mapId: "media-overview",
  // 2026.07 按 07.14 拍板扩六轨：总览挂新画的 media-overview、广告公关会展挂 agency、
  // 影视内容挂 film;新闻出版/文娱/体育三张新图见 ind-media-subs.ts。
  flowTracks: [
    { id: "media-cat", label: b("总览", "Overview"), mapId: "media-overview" },
    { id: "adtech", label: b("广告 / 公关 / 会展", "Advertising & PR"), mapId: "agency" },
    { id: "media-film", label: b("影视 / 内容制作", "Film & content"), mapId: "film" },
    { id: "media-news", label: b("新闻 / 出版", "News & publishing"), mapId: "media-news" },
    { id: "media-ent", label: b("文娱", "Entertainment"), mapId: "media-ent" },
    { id: "media-sports", label: b("体育", "Sports"), mapId: "media-sports" },
  ],
  families: [
    F("media-content", b("内容 / 编辑", "Content & Editorial"), b("采编、内容生产、审校、版权与文案", "Editorial, production, review, rights, copy")),
    F("media-video", b("视频 / 影视", "Video & Film"), b("短视频、直播、影视拍摄剪辑与特效", "Short video, livestream, film, editing, VFX")),
    F("media-talent", b("经纪 / 宣发", "Talent & Promotion"), b("达人艺人经纪、宣发、粉丝与商业化", "Talent, promotion, fandom, monetization")),
    F("media-news", b("新闻 / 出版", "News & Publishing"), b("采编把关、记者、出版与新媒体发行", "Editorial, reporting, publishing, new media")),
    F("media-sports", b("体育", "Sports"), b("赛事运营、体育商务、经纪与场馆", "Events, commercial, agency, venue")),
    F("media-ent", b("文娱 / 演艺", "Entertainment"), b("演艺制作、票务、IP 与现场演出", "Live production, ticketing, IP, performance")),
    /* 2026.07.31 覆盖度审计补：原有三十二个岗要覆盖影视、新闻、出版、体育、演艺、经纪
       六块，每块只四到六个，细分落不下来。这里把演艺现场、电竞、出版、摄影四片补开。 */
    F("media-stage", b("演艺现场技术与统筹", "Live production"), b("舞台技术、巡演与演出报批", "Stage tech, touring, permits")),
    F("media-esports", b("电竞", "Esports"), b("赛事执行、俱乐部与内容", "Event execution, clubs, content")),
    F("media-pub", b("图书出版", "Book publishing"), b("策划编辑、版权、印制与发行", "Acquisition, rights, print, distribution")),
    F("media-photo", b("商业摄影", "Commercial photography"), b("拍摄、修图与影楼门店", "Shooting, retouching, studio")),
  ],
  roles: [
    // 内容 / 编辑
    R("media-editor", b("编辑", "Editor"), "media-content", b("采编、内容生产与审核", "Editorial and moderation"), ["文字编辑", "记者", "journalist"], { soc: "27-3023" }),
    R("media-producer", b("内容制作", "Content Producer"), "media-content", b("图文、音视频内容制作", "Produces text and A/V content"), ["内容运营", "制片"], { hot: true, soc: "27-2012" }),
    R("media-reviewer", b("审校编审", "Copy Editor & Reviewer"), "media-content", b("内容审核、校对与导向把关", "Review, proofing, editorial control"), ["审校", "编审", "校对"], { soc: "27-3041" }),
    R("media-rights", b("版权采买", "Rights & Acquisition"), "media-content", b("版权采买与内容合作", "Rights buying and content deals"), ["版权", "内容采买"], { soc: "13-1199" }),
    R("media-contentops", b("内容运营", "Content Operations"), "media-content", b("内容策划、排期与社区运营", "Content planning, scheduling, community"), ["内容运营", "社区运营", "编辑运营"], { soc: "27-3031" }),
    R("media-copy", b("文案", "Copywriter"), "media-content", b("文案撰写与脚本创作", "Copywriting and scripting"), ["文案", "撰稿", "脚本"], { soc: "27-3043" }),
    // 视频 / 影视
    R("media-shortvideo", b("短视频与直播运营", "Short-video & Livestream"), "media-video", b("选题、拍摄剪辑、直播运营", "Topics, shooting, editing, livestream"), ["短视频运营", "主播运营"], { hot: true, emerging: true }),
    R("media-film", b("编剧", "Screenwriter"), "media-video", b("剧本创作与影视开发", "Screenwriting and film development"), ["编剧", "影视", "剧本", "film"], { soc: "27-3043" }),
    R("media-director", b("导演", "Director"), "media-video", b("影视综艺的导演与制片", "Directs and produces film/TV"), ["导演", "制片人", "监制", "制片", "producer"], { soc: "27-2012" }),
    R("media-camera", b("摄影摄像", "Camera Operator"), "media-video", b("拍摄、灯光与画面", "Shooting, lighting, framing"), ["摄影", "摄像", "灯光"], { soc: "27-4031" }),
    R("media-editing", b("剪辑后期", "Video Editor"), "media-video", b("剪辑、调色与后期制作", "Editing, grading, post-production"), ["剪辑", "后期", "调色"], { soc: "27-4032" }),
    R("media-vfx", b("视觉包装与特效", "VFX & Motion"), "media-video", b("特效、动效与视觉包装", "VFX, motion graphics, packaging"), ["特效", "动效", "包装", "cg"], { soc: "27-1014" }),
    R("media-anchor", b("主播", "Host & Creator"), "media-video", b("直播出镜与内容创作", "On-camera hosting and creation"), ["主播", "达人", "up主", "博主"], { emerging: true }),
    // 经纪 / 宣发
    R("media-mcn", b("达人运营（MCN）", "MCN & Creator Operations"), "media-talent", b("达人签约、孵化与商业化", "Signs and monetizes creators"), ["mcn", "达人运营", "红人运营", "creator ops"], { soc: "13-1011" }),
    R("media-agent", b("艺人经纪", "Talent Agent"), "media-talent", b("艺人签约、通告与经纪", "Talent signing and management"), ["艺人经纪", "经纪人", "宣传"], { soc: "13-1011" }),
    R("media-promote", b("宣发", "Promotion & Marketing"), "media-talent", b("内容宣发与票务营销", "Content promotion and ticketing"), ["宣发", "发行", "营销"], { soc: "11-2021" }),
    R("media-fandom", b("粉丝与社群运营", "Fandom Operations"), "media-talent", b("粉丝社群与用户运营", "Fan community and user ops"), ["粉丝运营", "饭圈", "社群"], { emerging: true }),
    R("media-commerce", b("内容商业化", "Content Monetization"), "media-talent", b("广告招商与内容变现", "Ad sales and content monetization"), ["商业化", "招商", "内容变现"], { soc: "41-3091" }),
    // 新闻 / 出版
    R("media-publish", b("出版发行", "Publishing & Distribution"), "media-news", b("出版发行与多渠道分发", "Publishing and multi-channel distribution"), ["出版", "发行", "策划编辑"], { soc: "27-3041" }),
    R("media-newsplan", b("新闻选题策划", "News Planner"), "media-news", b("选题策划与报题", "Topic planning and pitching"), ["选题策划", "内容策划", "新闻策划"], { soc: "27-3041" }),
    R("media-reporter", b("记者", "Reporter"), "media-news", b("一线采访与新闻报道", "Field reporting and news"), ["记者", "采访", "通讯员"], { soc: "27-3023" }),
    R("media-newseditor", b("新闻编辑", "News Editor"), "media-news", b("新闻编辑与内容把关", "News editing and control"), ["新闻编辑", "编辑"], { soc: "27-3041" }),
    R("media-newmedia", b("新媒体运营", "New-media Operations"), "media-news", b("公众号、账号矩阵与分发", "Accounts, matrix, distribution"), ["新媒体运营", "公众号", "账号运营"], { soc: "27-3031" }),
    // 体育
    R("media-sportsop", b("赛事运营", "Event Operations"), "media-sports", b("赛事组织与现场执行", "Event organization and delivery"), ["赛事运营", "体育运营"], { hot: true, soc: "13-1121" }),
    R("media-sportsbiz", b("体育商务", "Sports Commercial"), "media-sports", b("招商赞助与商业开发", "Sponsorship and commercial development"), ["体育商务", "赞助", "版权"], { soc: "13-1161" }),
    R("media-sportsevent", b("赛事执行", "Competition Delivery"), "media-sports", b("竞赛组织、裁判与保障", "Competition, officiating, logistics"), ["赛事执行", "竞赛", "竞训"], { soc: "13-1121" }),
    R("media-sportsagent", b("体育经纪", "Athlete Agent"), "media-sports", b("运动员经纪与商业代言", "Athlete representation and endorsement"), ["运动员经纪", "体育经纪", "运动员", "教练经纪"], { soc: "13-1011" }),
    /* 别名原来收了光秃秃的「健身」，把找教练岗的人指到场馆管理上——教练在生活服务
       的「健身与运动」族里 */
    R("media-venue", b("场馆运营", "Venue Operations"), "media-sports", b("体育场馆运营与赛事承接", "Sports venue ops and event hosting"), ["场馆运营", "体育场馆", "球馆运营"], { soc: "11-9199" }),
    // 文娱 / 演艺
    R("media-entprod", b("演艺制作人", "Live Producer"), "media-ent", b("演出、综艺与活动制作", "Live shows, variety, event production"), ["演出制作", "制作人", "统筹"], { soc: "27-2012" }),
    R("media-ticketing", b("票务运营", "Ticketing Operations"), "media-ent", b("票务、分销与现场运营", "Ticketing, distribution, on-site ops"), ["票务", "票务运营", "分销"], { soc: "13-1121" }),
    R("media-ip", b("IP 运营", "IP Operations"), "media-ent", b("IP 授权、衍生与运营", "IP licensing, derivatives, operations"), ["ip运营", "版权运营", "衍生品"], { soc: "13-1199" }),
    R("media-live", b("舞台演出", "Stage & Performance"), "media-ent", b("舞台演出、剧场与执行", "Stage performance, theater, delivery"), ["舞台", "剧场", "演出执行"], { soc: "27-4099" }),
    // 演艺现场技术与统筹
    R("media-stage-sm", b("舞台监督", "Stage Manager"), "media-stage", b("卡演出流程与换场，现场发号令", "Calls the show, runs cues and changeovers"), ["舞台监督", "演出统筹", "执行导演（演出）", "现场统筹"], {}),
    R("media-stage-light", b("灯光师", "Lighting Designer"), "media-stage", b("设计灯位与编程灯控，配合节目", "Designs rigs and programs lighting cues"), ["灯光师", "灯光设计", "灯控", "舞台灯光"], {}),
    R("media-stage-sound", b("音响师", "Sound Engineer"), "media-stage", b("调音与扩声，管返送与线路", "Mixes and manages PA, monitors, lines"), ["音响师", "调音师", "扩声", "音频工程师（演出）"], {}),
    R("media-stage-crew", b("场务与舞台技术", "Stage Crew"), "media-stage", b("搭台、装卸与现场设备保障", "Rigging, load-in/out, on-site equipment"), ["场务", "舞台技术", "装台", "搭建（演出）"], {}),
    R("media-stage-tour", b("巡演统筹", "Tour Manager"), "media-stage", b("排巡演行程、场地与团队后勤", "Plans routing, venues, crew logistics"), ["巡演统筹", "巡演经理", "演出经理", "路演统筹"], { track: "mgmt" }),
    R("media-stage-permit", b("演出报批", "Performance Permits"), "media-stage", b("办演出许可与内容报审", "Handles performance licences and content review"), ["演出报批", "演出审批", "文化审批", "演出许可"], {}),
    // 电竞
    R("media-esp-event", b("电竞赛事执行", "Esports Event Producer"), "media-esports", b("落地赛程、赛务与现场导播协同", "Runs schedules, competition ops, broadcast"), ["电竞赛事", "赛事执行（电竞）", "赛务", "电竞运营（赛事）"], { hot: true }),
    R("media-esp-club", b("电竞俱乐部经理", "Esports Club Manager"), "media-esports", b("管队伍日常、赞助履约与转会", "Runs the roster, sponsorships, transfers"), ["俱乐部经理", "电竞俱乐部管理", "战队经理"], { track: "mgmt" }),
    R("media-esp-player", b("选手管理", "Player Operations"), "media-esports", b("管选手训练、作息与合约", "Manages training, routine, contracts"), ["选手管理", "青训管理（电竞）", "队务", "选手运营"], {}),
    R("media-esp-caster", b("解说与主持", "Shoutcaster"), "media-esports", b("赛事解说与直播主持", "Casts matches and hosts broadcasts"), ["电竞解说", "解说", "赛事主持", "电竞主播"], {}),
    R("media-esp-biz", b("电竞商务", "Esports Business Development"), "media-esports", b("谈赞助、版权与联赛商业合作", "Sells sponsorship, rights, league deals"), ["电竞商务", "赞助商务（电竞）", "版权商务（电竞）"], {}),
    // 图书出版
    R("media-pub-editor", b("图书策划编辑", "Acquisitions Editor"), "media-pub", b("选题、签作者、跟稿到成书", "Acquires titles, signs authors, sees books through"), ["策划编辑", "图书编辑", "出版编辑", "选题策划"], {}),
    R("media-pub-copy", b("文字编辑与校对", "Copy Editor"), "media-pub", b("编校书稿的文字、体例与差错率", "Edits copy, style, error rate"), ["文字编辑", "校对", "责任编辑", "编校"], {}),
    R("media-pub-rights", b("版权引进与输出", "Rights Manager"), "media-pub", b("谈版权买卖与授权合约", "Negotiates rights buying and licensing"), ["版权经理", "版权引进", "版权输出", "版权贸易"], {}),
    R("media-pub-print", b("印制管理", "Print Production"), "media-pub", b("排印制计划、选纸与控印装质量", "Plans print runs, paper, binding quality"), ["印制", "生产编辑", "印务", "印制管理"], {}),
    R("media-pub-dist", b("发行渠道", "Book Distribution"), "media-pub", b("管书店、电商与馆配渠道的铺货", "Manages bookstore, online, library channels"), ["图书发行", "发行渠道", "馆配", "渠道发行"], {}),
    R("media-pub-digital", b("数字出版", "Digital Publishing"), "media-pub", b("做电子书与有声书的制作与分发", "Produces and distributes ebooks and audiobooks"), ["数字出版", "电子书运营", "有声书制作", "知识付费内容"], {}),
    // 商业摄影
    R("media-photo-comm", b("商业摄影师", "Commercial Photographer"), "media-photo", b("拍产品、人物与空间，交可用成片", "Shoots product, people, spaces to brief"), ["商业摄影师", "摄影师", "产品摄影", "人像摄影"], { hot: true }),
    R("media-photo-retouch", b("修图师", "Retoucher"), "media-photo", b("精修与调色，统一成片风格", "Retouches and grades to a consistent look"), ["修图师", "精修", "后期修图", "调色（图片）"], {}),
    R("media-photo-studio", b("儿童与婚纱摄影", "Portrait Studio Photographer"), "media-photo", b("在影楼拍儿童与婚纱，带客引导拍摄", "Shoots studio portraits and guides clients"), ["儿童摄影", "婚纱摄影", "影楼摄影", "跟拍"], {}),
    R("media-photo-assist", b("摄影助理", "Photo Assistant"), "media-photo", b("布灯、跟机与现场器材保障", "Sets lights, tethers, manages gear"), ["摄影助理", "灯光助理（摄影）", "器材助理", "跟机"], {}),
    // 赛事商务与俱乐部（补进原体育族）
    R("media-sports-spon", b("赛事招商", "Event Sponsorship Sales"), "media-sports", b("卖赛事赞助权益，做品牌方案", "Sells sponsorship packages to brands"), ["赛事招商", "体育赞助", "商务拓展（赛事）", "权益销售"], {}),
    R("media-sports-club", b("俱乐部运营", "Sports Club Operations"), "media-sports", b("管球队主场日、会员与周边", "Runs matchdays, membership, merchandise"), ["俱乐部运营", "球队运营", "主场运营", "球迷运营"], {}),
    R("media-sports-youth", b("青训教练", "Youth Academy Coach"), "media-sports", b("带青少年梯队训练与选材", "Coaches youth squads and scouting"), ["青训教练", "梯队教练", "青少年教练", "选材"], {}),
    R("media-sports-mktg", b("体育营销", "Sports Marketing"), "media-sports", b("做体育品牌活动与代言合作", "Runs sports campaigns and endorsements"), ["体育营销", "体育市场", "赛事营销", "运动品牌营销"], {}),
  ],
};

const consumer: CatIndustry = {
  id: "consumer-cat",
  name: b("消费 / 零售 / 生活服务", "Consumer, Retail & Services"),
  sector: "consumer",
  gist: b("品牌零售与贸易，以及健身、美业、宠物与文旅这类生活服务", "Brand, retail, trade, plus fitness, beauty, pets, leisure"),
  online: 1,
  mapId: "consumer",
  // 2026.07 按 07.14 拍板扩十轨：贸易挂 trade、零售总部挂 retail、旅游酒店挂
  // hospitality;六张新图见 ind-consumer-subs.ts。
  // 2026.07.27：总览此前指向「电商自营」飞轮——一张线上电商图盖不住食品/服装/
  // 家居/家电/美妆/珠宝/贸易/零售总部/酒旅。改挂新的 consumer 总览链，电商自营
  // 降为自己的一条子行业轨。
  flowTracks: [
    { id: "consumer-cat", label: b("总览", "Overview"), mapId: "consumer" },
    { id: "ecommerce", label: b("电商自营", "Owned e-commerce"), mapId: "ecommerce" },
    { id: "cons-food", label: b("食品饮料", "Food & bev"), mapId: "cons-food" },
    { id: "cons-apparel", label: b("服装 / 纺织", "Apparel"), mapId: "cons-apparel" },
    { id: "cons-home", label: b("家居", "Home"), mapId: "cons-home" },
    { id: "cons-appliance", label: b("家电", "Appliances"), mapId: "cons-appliance" },
    { id: "cons-beauty", label: b("日化 / 美妆", "Beauty"), mapId: "cons-beauty" },
    { id: "cons-jewelry", label: b("珠宝", "Jewelry"), mapId: "cons-jewelry" },
    { id: "trade", label: b("进出口贸易", "Trade"), mapId: "trade" },
    { id: "retail", label: b("品牌零售总部", "Retail HQ"), mapId: "retail" },
    { id: "hospitality", label: b("旅游 / 酒店", "Hospitality"), mapId: "hospitality" },
    /* 2026.08.03 覆盖度审计补进来的细分行业。它们还没画运转图，所以只给 catId：
       选中时目录换成这个子行业的岗位库，运转图开关不出现（见 atlas-explore）。 */
    { id: "pet", label: b("宠物", "Pet care"), mapId: "pet", catId: "pet" },
    { id: "leisure", label: b("文旅与娱乐场所", "Leisure & venues"), mapId: "leisure", catId: "leisure" },
  ],
  families: [
    F("cons-brand", b("品牌 / 市场", "Brand & Marketing"), b("品牌策略、内容、公关、增长与洞察", "Brand strategy, content, PR, growth, insight")),
    F("cons-sales", b("销售 / 渠道", "Sales & Channel"), b("经销商、KA、招商与区域销售", "Distributors, KA, franchising, regional sales")),
    F("cons-scm", b("供应链 / 电商", "Supply Chain & E-com"), b("计划、采购、仓储、电商与直播", "Planning, sourcing, warehousing, e-com, live")),
    F("cons-rd", b("产品研发 / 品控", "Product R&D & QA"), b("配方、结构、电控、包装与法规品控", "Formula, structure, control, packaging, QA")),
    F("cons-design", b("设计 / 商品企划", "Design & Merchandising"), b("设计、买手、版师与商品企划", "Design, buying, patterns, merchandising")),
    F("cons-retail", b("门店 / 零售运营", "Store & Retail Ops"), b("门店、陈列、售后、会员与培训", "Store, display, service, members, training")),
    F("cons-mgmt", b("管理 / 职能", "Management & Corp"), b("品类事业部与品牌操盘", "Category/BU leadership, brand GM")),
  ],
  roles: [
    // 品牌 / 市场
    R("cons-brand-mgr", b("品牌经理", "Brand Manager"), "cons-brand", b("品牌策略、产品与传播", "Brand strategy, product, comms"), ["品牌营销"], { hot: true, soc: "11-2021" }),
    R("cons-mkt", b("市场", "Marketing"), "cons-brand", b("市场推广、活动与用户增长", "Promotion, events, growth"), ["市场经理"], { soc: "11-2021" }),
    R("cons-content", b("内容与直播营销", "Content & Live Marketing"), "cons-brand", b("达人、内容与直播种草", "Creators, content, live seeding"), ["内容营销", "直播运营", "达人运营"], { hot: true, emerging: true }),
    R("cons-mt", b("管培生", "Management Trainee"), "cons-brand", b("轮岗培养的储备干部", "Rotational future leader"), ["mt", "储备干部"], { hot: true, soc: "11-9199" }),
    R("cons-pr", b("品牌公关", "PR & Communications"), "cons-brand", b("品牌公关与危机传播", "Brand PR and crisis comms"), ["公关", "品牌传播", "pr"], { soc: "27-3031" }),
    R("cons-growth", b("用户增长", "Growth Marketing"), "cons-brand", b("拉新、私域与增长运营", "Acquisition, private domain, growth"), ["用户增长", "增长", "会员增长"], { soc: "13-1161" }),
    R("cons-insight", b("消费者洞察", "Consumer Insights"), "cons-brand", b("消费者研究与市场洞察", "Consumer research and market insight"), ["消费者洞察", "市场研究", "用研"], { soc: "13-1161" }),
    // 销售 / 渠道
    R("cons-channel", b("渠道销售", "Channel Sales"), "cons-sales", b("经销商与终端渠道管理", "Distributor and retail channels"), ["渠道经理", "销售"], { soc: "41-4011" }),
    R("cons-ka", b("大客户经理（KA）", "Key Account Manager"), "cons-sales", b("商超与连锁大客户", "Supermarket and chain key accounts"), ["ka", "大客户", "商超"], { soc: "41-4011" }),
    R("cons-distributor", b("经销商管理", "Distributor Management"), "cons-sales", b("经销商开发、动销与库存", "Distributor development and sell-through"), ["经销商管理", "分销", "深度分销"], { soc: "41-4011" }),
    R("cons-franchise", b("招商加盟", "Franchise Development"), "cons-sales", b("加盟招商与门店拓展", "Franchise recruiting and expansion"), ["招商", "加盟", "拓展"], { soc: "41-4011" }),
    R("cons-salesmgr", b("区域销售经理", "Regional Sales Manager"), "cons-sales", b("区域销售团队与指标", "Regional sales team and targets"), ["区域经理", "销售经理", "大区"], { soc: "11-2022" }),
    // 供应链 / 电商
    R("cons-supply", b("供应链", "Supply Chain"), "cons-scm", b("计划、采购、仓储物流", "Planning, sourcing, logistics"), ["供应链经理", "s&op"], { soc: "11-3071" }),
    R("cons-ecom", b("电商运营", "E-commerce Operations"), "cons-scm", b("平台运营、内容与投放", "Marketplace ops, content, ads"), ["电商运营", "天猫运营", "抖音电商"], { hot: true, alsoIn: ["cons-brand"], soc: "13-1161" }),
    R("cons-live", b("直播电商运营", "Live-commerce Operations"), "cons-scm", b("直播间运营、选品与投流", "Livestream ops, selection, ad spend"), ["直播电商", "直播运营", "抖音直播"], { emerging: true }),
    R("cons-purchase", b("采购", "Procurement"), "cons-scm", b("原料与成品采购", "Raw-material and finished-goods buying"), ["采购", "采购经理", "buyer"], { soc: "13-1023" }),
    R("cons-plan", b("生产计划（PMC）", "Demand & Supply Planner"), "cons-scm", b("需求预测与生产计划", "Demand forecast and production plan"), ["计划", "pmc", "需求计划"], { soc: "13-1081" }),
    R("cons-warehouse", b("仓储物流", "Warehouse & Logistics"), "cons-scm", b("仓储、配送与履约", "Warehousing, delivery, fulfillment"), ["仓储", "物流", "履约"], { soc: "11-3071" }),
    // 产品研发 / 品控
    R("cons-foodrd", b("食品研发", "Food R&D"), "cons-rd", b("配方、打样与口味", "Formula, sampling, taste"), ["食品研发", "配方"], { soc: "19-1012" }),
    R("cons-formula", b("配方师（美妆）", "Cosmetic Formulator"), "cons-rd", b("化妆品配方与功效", "Cosmetic formula and efficacy"), ["配方师", "化妆品研发"], { soc: "19-2031" }),
    R("cons-reg", b("法规与品控（QA）", "Regulatory & QA"), "cons-rd", b("标签合规与品质控制", "Labeling compliance and QC"), ["品控", "qa", "法规", "品控 QA"], { soc: "13-1041" }),
    R("cons-hwstruct", b("家电结构工程师", "Appliance Mechanical Engineer"), "cons-rd", b("家电整机结构设计", "Appliance structural design"), ["家电结构", "结构工程师"], { soc: "17-2141" }),
    R("cons-hwelec", b("家电电控工程师", "Appliance Control Engineer"), "cons-rd", b("家电电控与智能功能", "Appliance controls and smart features"), ["家电电控", "电子工程师"], { soc: "17-2072" }),
    R("cons-pkg", b("包装与工业设计", "Packaging & Industrial Design"), "cons-rd", b("包装结构与产品外观设计", "Packaging and product ID"), ["包装设计", "工业设计", "结构包装"], { soc: "27-1021" }),
    R("cons-sensory", b("感官与功效评价", "Sensory & Efficacy"), "cons-rd", b("感官评价与功效测试", "Sensory evaluation and efficacy testing"), ["感官评价", "功效评价", "测评"], { soc: "19-1012" }),
    // 设计 / 商品企划
    R("cons-designer", b("服装与家居设计师", "Product Designer"), "cons-design", b("服装与家居产品设计", "Apparel and home product design"), ["服装设计", "家居设计", "设计师"], { soc: "27-1022" }),
    R("cons-merch", b("商品企划买手", "Buyer & Merchandiser"), "cons-design", b("商品企划与买手选品", "Merchandise planning and buying"), ["买手", "商品企划", "merchandiser"], { hot: true, soc: "13-1022" }),
    R("cons-fabric", b("面料开发跟单", "Fabric & Follow-up"), "cons-design", b("面料开发与生产跟单", "Fabric development and follow-up"), ["面料", "跟单"], { soc: "27-1022" }),
    R("cons-pattern", b("版师", "Pattern Maker"), "cons-design", b("样板制作与工艺", "Pattern making and construction"), ["版师", "打版", "工艺"], { soc: "51-6052" }),
    R("cons-print", b("图案花型设计", "Print & Pattern Design"), "cons-design", b("印花图案与花型设计", "Print and textile pattern design"), ["图案设计", "花型", "印花"], { soc: "27-1024" }),
    R("cons-jewdesign", b("珠宝设计师", "Jewelry Designer"), "cons-design", b("珠宝款式设计与起版", "Jewelry design and prototyping"), ["珠宝设计"], { soc: "27-1029" }),
    // 门店 / 零售运营
    R("cons-store", b("门店店长", "Store Manager"), "cons-retail", b("门店运营与成交", "Store operations and closing"), ["店长", "零售运营", "门店"], { soc: "41-1011" }),
    R("cons-visual", b("陈列与视觉营销", "Visual Merchandiser"), "cons-retail", b("陈列与视觉带动动销", "Display and visual velocity"), ["陈列", "视觉营销", "vm"], { soc: "27-1026" }),
    R("cons-service", b("售后安装服务", "After-Sales & Install"), "cons-retail", b("交付安装、维修与客诉", "Delivery, install, repair, complaints"), ["售后", "安装", "客服"], { soc: "43-4051" }),
    R("cons-member", b("会员与私域运营", "Membership & CRM"), "cons-retail", b("会员经营与私域复购", "Membership and private-domain repurchase"), ["会员运营", "私域", "crm"], { soc: "13-1161" }),
    R("cons-training", b("零售培训与储备店长", "Retail Training"), "cons-retail", b("店员培训与储备店长", "Staff training and store-manager pipeline"), ["零售培训", "储备店长", "培训"], { soc: "13-1151" }),
    // 管理 / 职能
    R("cons-catdir", b("品类与事业部总监", "Category Director"), "cons-mgmt", b("品类或事业部整体负责", "Owns a category or business unit"), ["品类总监", "事业部总经理"], { track: "mgmt", soc: "11-2021" }),
    R("cons-gm", b("品牌总经理", "Brand GM"), "cons-mgmt", b("品牌整体经营与操盘", "Owns brand P&L and operations"), ["总经理", "操盘手", "品牌负责人"], { track: "mgmt", soc: "11-1021" }),
  ],
};

const pharma: CatIndustry = {
  id: "pharma-cat",
  name: b("生物医药 / 医疗", "Pharma & Healthcare"),
  sector: "health",
  gist: b("研发临床、注册准入、器械 IVD、CRO 与商业化", "R&D, clinical, regulatory, devices, IVD, CRO, commercial"),
  online: 1,
  mapId: "pharma-overview",
  // 2026.07 按 07.14 拍板骨架扩七轨：总览=医药产业链新图；生物制药沿用 biopharma；
  // 医院医疗服务沿用 healthcare；其余四张新图见 ind-pharma-subs.ts。
  flowTracks: [
    { id: "pharma-cat", label: b("总览", "Overview"), mapId: "pharma-overview" },
    { id: "biopharma", label: b("生物制药", "Biopharma"), mapId: "biopharma" },
    { id: "md-device", label: b("医疗器械", "Devices"), mapId: "md-device" },
    { id: "md-ivd", label: b("体外诊断 IVD", "IVD"), mapId: "md-ivd" },
    { id: "md-cro", label: b("研发外包 CRO", "CRO"), mapId: "md-cro" },
    { id: "md-commercial", label: b("医药商业化", "Commercial"), mapId: "md-commercial" },
    { id: "healthcare", label: b("医院 / 医疗服务", "Hospitals"), mapId: "healthcare" },
    /* 2026.08.03 覆盖度审计补进来的细分行业。它们还没画运转图，所以只给 catId：
       选中时目录换成这个子行业的岗位库，运转图开关不出现（见 atlas-explore）。 */
    { id: "aesthetic-med", label: b("医美与消费医疗", "Aesthetic & consumer health"), mapId: "aesthetic-med", catId: "aesthetic-med" },
    { id: "mental-health", label: b("心理健康", "Mental health"), mapId: "mental-health", catId: "mental-health" },
  ],
  families: [
    F("pharma-rd", b("药物研发 / 临床", "Drug R&D & Clinical"), b("药物发现、药理、化学、生物药、临床与数据", "Discovery, pharmacology, chemistry, biologics, clinical, data")),
    F("pharma-reg", b("注册 / 药警 / 质量", "Regulatory, PV & Quality"), b("注册申报、药物警戒、GMP 质量与药事", "Registration, PV, GMP quality, drug affairs")),
    F("pharma-commercial", b("商业化 / 医学", "Commercial & Medical"), b("准入、推广、医学联络、产品市场与商务", "Access, promotion, MSL, marketing, BD")),
    F("pharma-device", b("器械 / IVD", "Devices & IVD"), b("器械与诊断的研发、工艺、应用与服务", "Device/IVD development, process, application, service")),
    F("pharma-mfg", b("生产 / CMC", "Manufacturing & CMC"), b("制剂工艺、生产、分析 QC 与验证", "Formulation, production, analytical QC, validation")),
    F("pharma-digital", b("数字医疗 / 数据", "Digital Health & Data"), b("真实世界研究、生信、数字疗法与医学信息", "RWE, bioinformatics, digital therapeutics, medical info")),
  ],
  roles: [
    // 商业化 / 医学
    R("pharma-mr", b("医药代表", "Medical Representative"), "pharma-commercial", b("向医生推广药品、维护学术关系", "Promotes drugs, maintains relations"), ["药代", "学术推广", "mr"], { soc: "41-4011" }),
    R("pharma-msl", b("医学联络官", "Medical Science Liaison"), "pharma-commercial", b("与专家做学术与循证交流", "Scientific exchange with experts"), ["医学联络官", "msl"], { hot: true, soc: "19-1042" }),
    R("pharma-ma", b("医学事务", "Medical Affairs"), "pharma-commercial", b("医学策略、学术内容与合规", "Medical strategy, content, compliance"), ["医学经理"], { soc: "19-1042" }),
    R("pharma-pm", b("医药产品经理", "Pharma Product Manager"), "pharma-commercial", b("品牌策略、定位与推广统筹", "Brand strategy, positioning, campaign"), ["产品经理", "市场经理", "品牌经理"], { hot: true, soc: "11-2021" }),
    R("pharma-access", b("市场准入", "Market Access"), "pharma-commercial", b("医保、卫生经济与挂网准入", "Reimbursement, HEOR, listing"), ["准入", "市场准入", "heor"], { hot: true, soc: "19-3011" }),
    R("pharma-ka", b("大客户经理（KA）", "Key Account Manager"), "pharma-commercial", b("重点医院进院与集采", "Flagship hospital listing and tenders"), ["ka", "大客户", "医院客户"], { soc: "41-4011" }),
    R("pharma-salesmgr", b("地区销售经理", "Sales Manager"), "pharma-commercial", b("区域销售团队与指标管理", "Regional sales team and targets"), ["地区经理", "销售经理", "dsm", "销售管理"], { soc: "11-2022" }),
    R("pharma-bd", b("商务拓展（BD）", "Business Development"), "pharma-commercial", b("授权引进、合作与商务", "Licensing, partnering, deals"), ["bd", "商务拓展", "license"], { soc: "13-1161" }),
    // 药物研发 / 临床
    R("pharma-drugrd", b("药物研发科学家", "Drug Discovery Scientist"), "pharma-rd", b("靶点、候选分子与临床前", "Targets, candidates, preclinical"), ["药物研发", "药物发现", "科学家"], { soc: "19-1042" }),
    R("pharma-pharmacol", b("药理毒理", "Pharmacology & Toxicology"), "pharma-rd", b("药效药理与安全性评价", "Pharmacology and safety evaluation"), ["药理", "毒理", "药效"], { soc: "19-1042" }),
    R("pharma-medchem", b("药物化学（CADD）", "Medicinal Chemistry"), "pharma-rd", b("先导化合物与计算辅助设计", "Lead compounds and CADD"), ["药物化学", "cadd", "合成"], { soc: "19-2031" }),
    R("pharma-bio", b("生物药研究", "Biologics Scientist"), "pharma-rd", b("抗体、细胞与生物大分子", "Antibodies, cells, biologics"), ["生物药", "抗体", "细胞治疗"], { soc: "19-1021" }),
    R("pharma-cmc", b("工艺开发（CMC）", "CMC & Process Development"), "pharma-rd", b("原料药与制剂工艺开发", "API and formulation process development"), ["cmc", "工艺开发", "制剂工艺"], { soc: "17-2041" }),
    R("pharma-cpm", b("临床项目经理", "Clinical Project Manager"), "pharma-rd", b("多中心临床试验的进度与质量", "Multi-site trial delivery"), ["临床项目经理", "cpm", "临床运营经理"], { soc: "11-9121" }),
    R("pharma-cra", b("临床监查员", "Clinical Research Associate"), "pharma-rd", b("监查临床试验执行与合规", "Monitors trial conduct"), ["临床监查", "cra"], { soc: "19-4061" }),
    R("pharma-crc", b("临床协调员", "Clinical Research Coordinator"), "pharma-rd", b("研究中心的受试者与流程协调", "Site subject and process coordination"), ["crc", "临床协调"], { soc: "19-4061" }),
    R("pharma-dm", b("数据管理", "Clinical Data Manager"), "pharma-rd", b("临床数据库设计与清理", "Trial database design and cleaning"), ["数据管理", "dm", "临床数据"], { soc: "15-2041" }),
    R("pharma-stat", b("生物统计", "Biostatistician & Programmer"), "pharma-rd", b("统计方案与结果分析", "Statistical plans and analysis"), ["生物统计", "统计编程", "sas"], { soc: "15-2041" }),
    R("pharma-mw", b("医学写作", "Medical Writer"), "pharma-rd", b("临床研究报告与申报文件", "Study reports and filing documents"), ["医学写作", "medical writer"], { soc: "27-3042" }),
    // 注册 / 药警 / 质量
    R("pharma-ra", b("注册", "Regulatory Affairs"), "pharma-reg", b("药品 / 器械注册申报与沟通", "Drug/device registration"), ["注册专员", "ra"], { hot: true, soc: "13-1041" }),
    R("pharma-pv", b("药物警戒", "Pharmacovigilance"), "pharma-reg", b("不良反应监测、评估与报告", "Adverse-event monitoring and reporting"), ["pv专员", "药物警戒"], { soc: "19-1042" }),
    R("pharma-qms", b("质量体系（QA）", "Quality Systems"), "pharma-reg", b("器械体系与量产放行", "QMS and production release"), ["质量体系", "qa", "体系工程师"], { soc: "13-1041" }),
    R("pharma-gmp", b("GMP 生产质量", "GMP Quality"), "pharma-reg", b("GMP 现场质量与偏差管理", "GMP floor quality and deviations"), ["gmp", "qa", "生产质量", "GMP 质量"], { soc: "13-1041" }),
    R("pharma-affairs", b("药事合规", "Drug Affairs & Compliance"), "pharma-reg", b("药事管理与合规体系", "Drug affairs and compliance"), ["药事", "合规", "医药合规"], { soc: "13-1041" }),
    // 器械 / IVD
    R("pharma-devrd", b("医疗器械研发工程师", "Device R&D Engineer"), "pharma-device", b("器械的软硬件与结构设计开发", "Device hardware, software, mechanics"), ["器械研发", "医疗器械工程师"], { hot: true, soc: "17-2031" }),
    R("pharma-swrd", b("医疗软件工程师", "Medical Software Engineer"), "pharma-device", b("按医疗软件规范开发", "Medical-grade software"), ["医疗软件", "62304"], { soc: "15-1252" }),
    R("pharma-devproc", b("器械工艺工程师", "Device Process Engineer"), "pharma-device", b("器械生产工艺与工装", "Device production process and tooling"), ["器械工艺", "生产工艺", "医疗器械生产", "生产"], { soc: "17-2112" }),
    R("pharma-clineval", b("临床评价专员", "Clinical Evaluation Specialist"), "pharma-device", b("器械临床评价与证据", "Device clinical evaluation"), ["临床评价", "临床评价专员"], { soc: "19-1042" }),
    R("pharma-reagent", b("试剂研发工程师", "Reagent R&D Scientist"), "pharma-device", b("IVD 检测试剂开发", "IVD assay development"), ["试剂研发", "诊断试剂"], { soc: "19-1021" }),
    R("pharma-instr", b("仪器研发工程师", "Instrument Engineer"), "pharma-device", b("IVD 仪器与光机电系统", "IVD analyzer systems"), ["仪器研发", "诊断仪器"], { soc: "17-2031" }),
    R("pharma-fse", b("装机工程师（FSE）", "Field Service Engineer"), "pharma-device", b("设备装机、调试与维保", "Install, commission, service"), ["fse", "售后工程师", "装机"], { soc: "49-9062" }),
    R("pharma-app", b("临床应用专员", "Clinical Application Specialist"), "pharma-device", b("设备与试剂的临床应用支持", "Clinical application support"), ["应用专员", "临床应用"], { soc: "29-2099" }),
    R("pharma-sales", b("器械与 IVD 销售", "Device & IVD Sales"), "pharma-device", b("设备进院、试剂与耗材销售", "Device placement and reagent sales"), ["器械销售", "ivd销售", "医疗销售"], { soc: "41-4011" }),
    // 生产 / CMC
    R("pharma-formulation", b("制剂工艺", "Formulation Scientist"), "pharma-mfg", b("剂型开发与制剂工艺", "Dosage form and formulation"), ["制剂", "剂型", "制剂研发"], { soc: "17-2041" }),
    R("pharma-production", b("生产车间管理", "Production Manager"), "pharma-mfg", b("原料药或制剂生产管理", "API or formulation production"), ["生产管理", "车间主任", "制药生产"], { soc: "11-3051" }),
    R("pharma-qc", b("质量控制（QC）", "Analytical QC"), "pharma-mfg", b("质量控制检验与方法开发", "QC testing and method development"), ["qc", "分析", "质量控制"], { soc: "19-4031" }),
    R("pharma-validation", b("验证工程师", "Validation Engineer"), "pharma-mfg", b("设备、工艺与清洁验证", "Equipment, process, cleaning validation"), ["验证", "工艺验证", "cqv"], { soc: "17-2112" }),
    // 数字医疗 / 数据
    R("pharma-rwe", b("真实世界研究", "RWE Scientist"), "pharma-digital", b("真实世界证据与流行病学", "Real-world evidence and epidemiology"), ["rwe", "真实世界", "流行病学"], { emerging: true }),
    R("pharma-bioinfo", b("生物信息", "Bioinformatics"), "pharma-digital", b("组学数据与计算生物", "Omics data and computational biology"), ["生信", "生物信息", "计算生物", "计算"], { soc: "15-2041" }),
    R("pharma-dtx", b("数字疗法", "Digital Therapeutics"), "pharma-digital", b("数字疗法与智慧医疗产品", "Digital therapeutics products"), ["数字疗法", "dtx", "智慧医疗"], { emerging: true }),
    R("pharma-minfo", b("医学信息", "Medical Information"), "pharma-digital", b("医学信息咨询与内容", "Medical information and content"), ["医学信息", "医学咨询"], { emerging: true }),
  ],
};

const hrServices: CatIndustry = {
  id: "hr-services",
  name: b("人力资源服务", "HR Services"),
  sector: "public",
  gist: b("猎头、RPO、灵活用工与 HR SaaS", "Headhunting, RPO, staffing, HR SaaS"),
  online: 2,
  mapId: "hr-services",
  foldedInto: "prof-services",
  families: [F("hrs-core", b("招聘服务", "Recruitment Services"), b("人才寻访、外包与灵活用工", "Sourcing, outsourcing, staffing"))],
  roles: [
    R("hrs-headhunter", b("猎头顾问", "Headhunter"), "hrs-core", b("中高端人才寻访与交付", "Sources and places senior talent"), ["猎头", "招聘顾问"], { hot: true }),
    R("hrs-rpo", b("RPO 顾问", "RPO Consultant"), "hrs-core", b("招聘流程外包交付", "Recruitment process outsourcing"), ["rpo顾问"], {}),
    R("hrs-flex", b("灵活用工", "Flexible Staffing"), "hrs-core", b("灵活用工与外包业务运营", "Flexible staffing operations"), ["灵工顾问", "外包"], {}),
    R("hrs-saas", b("HR SaaS 产品", "HR SaaS Product"), "hrs-core", b("人力资源系统产品规划", "HR SaaS product planning"), ["hr saas产品", "产品经理"], {}),
    R("hrs-sourcer", b("Sourcing 顾问", "Sourcing Specialist"), "hrs-core", b("人才寻访与简历搜寻", "Talent sourcing and search"), ["sourcing", "寻访", "简历搜寻"], {}),
    R("hrs-delivery", b("交付顾问", "Delivery Consultant"), "hrs-core", b("岗位交付与候选人推进", "Role delivery and candidate management"), ["交付顾问", "招聘交付"], {}),
    R("hrs-research", b("人才研究（Mapping）", "Talent Research"), "hrs-core", b("行业人才地图与研究", "Industry talent mapping"), ["人才研究", "人才地图", "mapping"], {}),
    R("hrs-payroll", b("薪酬外包与派遣", "Payroll & Dispatch"), "hrs-core", b("薪酬外包与劳务派遣运营", "Payroll outsourcing and dispatch"), ["薪酬外包", "派遣", "代发"], {}),
    R("hrs-bpo", b("人力共享服务（HR BPO）", "HR BPO"), "hrs-core", b("人力资源流程外包交付", "HR process outsourcing delivery"), ["hr bpo", "共享服务", "ssc"], {}),
    R("hrs-consultant", b("人力咨询", "HR Consultant"), "hrs-core", b("组织、薪酬与绩效咨询", "Org, comp, performance consulting"), ["人力咨询", "薪酬绩效", "组织发展"], { soc: "13-1111" }),
    R("hrs-implement", b("HR SaaS 实施", "HR SaaS Implementation"), "hrs-core", b("人力系统实施与配置", "HR system implementation"), ["实施顾问", "系统实施", "hr系统"], {}),
    R("hrs-cs", b("客户成功", "Customer Success"), "hrs-core", b("HR SaaS 客户留存与增购", "HR SaaS retention and expansion"), ["客户成功", "csm", "客户运营"], {}),
    R("hrs-sales", b("HR SaaS 销售", "HR SaaS Sales"), "hrs-core", b("人力科技产品销售", "HR-tech product sales"), ["saas销售", "销售", "bd"], { soc: "41-4011" }),
    R("hrs-bd", b("招聘商务拓展（BD）", "Recruitment BD"), "hrs-core", b("猎头与招聘业务拓展", "Headhunting and recruitment BD"), ["bd", "商务拓展", "客户开发", "招聘 BD"], { soc: "41-4011" }),
    R("hrs-account", b("大客户交付（KA）", "Key Account"), "hrs-core", b("大客户招聘交付与关系", "Key-account recruiting delivery"), ["大客户", "ka", "客户经理", "KA 交付"], {}),
  ],
};

const adtech: CatIndustry = {
  id: "adtech",
  name: b("广告 / 营销", "Advertising & Marketing"),
  sector: "consumer",
  gist: b("品牌传播、创意、投放与数字营销", "Brand, creative, media buying, digital marketing"),
  online: 2,
  mapId: "agency",
  foldedInto: "media-cat",
  families: [
    F("ad-creative", b("创意 / 内容", "Creative & Content"), b("创意、美术、文案与内容营销", "Creative, art, copy, content marketing")),
    F("ad-account", b("客户 / 策略", "Account & Strategy"), b("客户管理、品牌策略与项目", "Account management, brand strategy, project")),
    F("ad-media", b("媒介 / 投放", "Media & Performance"), b("媒介采买、效果投放与广告数据", "Media buying, performance, ad data")),
    F("ad-pr", b("公关 / 会展", "PR & Events"), b("公关传播、活动会展与达人营销", "PR, events, exhibitions, influencer")),
  ],
  roles: [
    // 创意 / 内容
    R("ad-creative-dir", b("创意总监", "Creative Director"), "ad-creative", b("创意概念与创意统筹", "Creative concept and direction"), ["创意", "创意总监", "art director"], { hot: true, soc: "27-3043" }),
    R("ad-art", b("美术指导", "Art Director"), "ad-creative", b("视觉美术与设计执行", "Visual art and design"), ["美术指导", "设计", "视觉"], { soc: "27-1024" }),
    R("ad-copy", b("文案", "Copywriter"), "ad-creative", b("广告文案与脚本创作", "Advertising copy and scripts"), ["文案", "copywriter", "撰稿"], { soc: "27-3043" }),
    R("ad-content", b("内容营销", "Content Marketing"), "ad-creative", b("社会化内容与话题营销", "Social content and campaigns"), ["内容营销", "social", "新媒体营销"], { soc: "27-3031" }),
    R("ad-planner", b("策略策划", "Strategy Planner"), "ad-account", b("品牌策略与传播方案", "Brand strategy and campaigns"), ["品牌策略", "策略"], { soc: "13-1161" }),
    // 客户 / 策略
    R("ad-account-mgr", b("客户执行（AE）", "Account Executive"), "ad-account", b("客户对接与项目落地", "Client servicing and delivery"), ["ae", "客户经理", "客户执行"], { soc: "11-2011" }),
    R("ad-accountdir", b("客户总监", "Account Director"), "ad-account", b("大客户关系与业务增长", "Key-client relationship and growth"), ["客户总监", "ad", "客户负责人"], { soc: "11-2011" }),
    R("ad-brand", b("品牌管理", "Brand Manager"), "ad-account", b("甲方品牌与营销管理", "Client-side brand and marketing"), ["品牌经理", "市场经理", "brand"], { soc: "11-2021" }),
    R("ad-project", b("项目制片", "Project & Production"), "ad-account", b("广告项目与拍摄制片", "Ad project and production"), ["项目经理", "制片", "统筹"], { soc: "13-1121" }),
    // 媒介 / 投放
    R("ad-media", b("媒介投放", "Media Buying"), "ad-media", b("媒介采买与投放优化", "Media buying and optimization"), ["媒介", "投放", "买量"], { hot: true, soc: "13-1161" }),
    R("ad-perf", b("效果优化师", "Performance Optimizer"), "ad-media", b("信息流与效果广告优化", "Feed and performance ad optimization"), ["优化师", "信息流", "效果广告", "投手"], { emerging: true }),
    R("ad-programmatic", b("程序化广告（RTB）", "Programmatic Trader"), "ad-media", b("程序化采买与 DSP 交易", "Programmatic buying and DSP"), ["程序化", "dsp", "rtb"], { emerging: true }),
    R("ad-dataad", b("广告数据分析", "Ad Data Analyst"), "ad-media", b("投放数据与归因分析", "Campaign data and attribution"), ["广告数据", "归因", "数据分析"], { soc: "15-2051" }),
    // 公关 / 会展
    R("ad-pr", b("公关经理", "PR Manager"), "ad-pr", b("品牌公关与危机传播", "Brand PR and crisis comms"), ["公关", "pr", "品牌公关"], { soc: "27-3031" }),
    R("ad-event", b("活动与会展策划", "Event & Exhibition"), "ad-pr", b("活动、会展与展会策划执行", "Events, exhibitions, delivery"), ["活动策划", "会展", "会务"], { soc: "13-1121" }),
    R("ad-kol", b("达人营销（KOL）", "Influencer Marketing"), "ad-pr", b("达人合作与红人营销", "Influencer partnerships and marketing"), ["kol", "达人营销", "红人"], { emerging: true }),
    R("ad-relations", b("媒体关系", "Media Relations"), "ad-pr", b("媒体资源与关系维护", "Media resources and relations"), ["媒体关系", "媒介关系", "媒体资源", "媒介"], { soc: "27-3031" }),
  ],
};

/* ============================================================================
   规模化补齐：过去只有「运转图」、没进目录的行业，现在全部并入主干（每个
   都带 mapId，运转图成为它的另一个视图，不再是孤儿）。覆盖线上面试相关的
   AI / 云 / 金融科技 / 电信，以及制造、医疗、汽车、半导体、能源、物流、建筑、
   保险、农业等实体行业。
   ============================================================================ */

/* ---- AI 基础设施 / 大模型 ---- */
const aiInfra: CatIndustry = {
  id: "ai-infra",
  name: b("人工智能 / 大模型", "AI & LLMs"),
  sector: "tech",
  gist: b("大模型研究、训练推理平台与 AI 应用落地", "Model research, training/inference platform, applied AI"),
  online: 2,
  mapId: "ai-infra",
  foldedInto: "internet",
  families: [
    F("aii-research", b("算法 / 大模型研究", "Research"), b("预训练、对齐、多模态与建模", "Pretraining, alignment, multimodal, modeling")),
    F("aii-eng", b("工程 / 平台", "Engineering & Platform"), b("训练推理、数据与算力平台", "Training/inference, data, compute platform")),
    F("aii-app", b("AI 产品 / 应用", "AI Product & Applied"), b("把大模型能力做成产品与方案", "Turns model capability into products")),
    F("aii-anno", b("数据标注与语料", "Data annotation"), b("标注、质检与语料采集清洗", "Labeling, QA, corpus collection")),
    F("aii-safety", b("模型安全与合规", "Model safety & compliance"), b("模型攻防、内容安全与算法备案", "Red-teaming, content safety, filings")),
  ],
  roles: [
    R("aii-llm", b("大模型算法研究员", "LLM Research Scientist"), "aii-research", b("预训练、对齐与多模态研究", "Pretraining, alignment, multimodal"), ["大模型", "llm", "预训练", "多模态", "研究员"], { hot: true }),
    R("aii-ml", b("机器学习工程师", "Machine Learning Engineer"), "aii-research", b("建模、训练与效果调优", "Modeling, training, tuning"), ["ml", "机器学习", "建模", "算法工程师"], { hot: true }),
    R("aii-infer", b("推理优化工程师", "Inference Optimization"), "aii-eng", b("推理引擎、量化与部署加速", "Inference engine, quantization, serving"), ["推理", "推理加速", "量化", "inference"], {}),
    R("aii-mlops", b("机器学习平台（MLOps）", "MLOps & ML Platform"), "aii-eng", b("训练推理平台与流水线", "Training/inference platform and pipelines"), ["mlops", "ml平台", "机器学习平台", "平台工程"], { hot: true }),
    R("aii-data", b("数据与标注工程", "Data & Annotation"), "aii-eng", b("数据管线、标注与 RLHF", "Data pipelines, labeling, RLHF"), ["数据工程", "标注", "rlhf", "数据闭环", "数据标注工程", "标注平台"], {}),
    R("aii-gpu", b("GPU 异构计算工程师", "GPU & Heterogeneous Computing"), "aii-eng", b("训练集群、GPU 调度与算力", "Training clusters, GPU scheduling"), ["gpu", "异构计算", "算力", "hpc"], {}),
    R("aii-pm", b("AI 产品经理", "AI Product Manager"), "aii-app", b("把大模型能力产品化", "Productizes model capability"), ["ai产品", "大模型产品", "aigc产品"], { hot: true }),
    R("aii-solution", b("AI 解决方案", "AI Solutions"), "aii-app", b("行业 AI 落地与交付", "Industry AI landing and delivery"), ["ai解决方案", "ai应用", "行业落地"], {}),
    R("aii-cv", b("计算机视觉算法", "Computer Vision"), "aii-research", b("视觉感知与图像算法", "Visual perception and image algorithms"), ["cv", "计算机视觉", "图像算法"], { soc: "15-2051" }),
    R("aii-nlp", b("自然语言与语音算法（NLP）", "NLP & Speech"), "aii-research", b("自然语言与语音算法", "NLP and speech algorithms"), ["nlp", "自然语言", "语音识别"], { emerging: true }),
    R("aii-multimodal", b("多模态生成算法", "Multimodal & Generative"), "aii-research", b("多模态与生成式模型", "Multimodal and generative models"), ["多模态", "aigc", "扩散模型"], { emerging: true }),
    R("aii-framework", b("训练框架工程师", "Training Framework"), "aii-eng", b("分布式训练框架与并行", "Distributed training frameworks"), ["训练框架", "分布式训练", "megatron", "分布式"], { soc: "15-1299" }),
    R("aii-eval", b("模型评测与对齐", "Evaluation & Alignment"), "aii-eng", b("模型评测与对齐工程", "Model evaluation and alignment"), ["评测", "对齐", "eval", "对齐工程"], { emerging: true }),
    R("aii-agent", b("Agent 应用工程", "Agent Engineering"), "aii-app", b("智能体与工具编排应用", "Agent and tool-orchestration apps"), ["agent", "智能体", "工作流编排"], { emerging: true }),
    R("aii-prompt", b("提示工程", "Prompt & Applied"), "aii-app", b("提示工程与应用侧算法", "Prompt engineering and applied algorithms"), ["提示工程", "prompt", "应用算法"], { emerging: true }),
    R("aii-bd", b("AI 商业化", "AI Commercialization"), "aii-app", b("AI 商业化与生态拓展", "AI commercialization and ecosystem"), ["ai商业化", "bd", "生态"], { soc: "13-1161" }),
    /* 「大模型应用工程师」原来搜不到：算法岗、Agent 岗、提示工程各自存在，但企业里
       最常挂出来的这个标题一个都对不上 */
    R("aii-appeng", b("大模型应用工程师", "LLM Application Engineer"), "aii-app", b("用大模型接口把业务功能做出来并调稳", "Builds and stabilizes features on model APIs"), ["大模型应用", "llm应用", "aigc开发", "大模型开发", "ai应用开发", "生成式ai工程师"], { hot: true, emerging: true }),
    R("aii-promptx", b("提示词工程师", "Prompt Engineer"), "aii-app", b("设计与迭代提示词，把效果调到可交付", "Designs and iterates prompts to a shippable bar"), ["提示词工程", "prompt engineer", "提示词优化", "指令工程"], { emerging: true }),
    // 数据标注与语料
    R("aii-anno-spec", b("数据标注专员", "Data Annotator"), "aii-anno", b("按规范给文本、图像或语音打标签", "Labels text, image or audio to spec"), ["标注专员", "数据标注", "打标员", "数据标注工程师", "标注师"], {}),
    R("aii-anno-pm", b("标注项目经理", "Annotation Project Manager"), "aii-anno", b("拆标注任务、控人力与交付周期", "Splits tasks, manages labor and delivery"), ["标注项目管理", "数据交付经理", "标注运营", "众包项目经理"], { track: "mgmt" }),
    R("aii-anno-qa", b("标注质检", "Annotation QA"), "aii-anno", b("抽检标注一致性，定验收标准", "Audits label consistency, sets acceptance"), ["标注质检", "数据质检", "一致性检验", "标注审核"], {}),
    R("aii-anno-corpus", b("语料采集与清洗", "Corpus Collection"), "aii-anno", b("采集、去重、脱敏与合规筛查语料", "Collects, dedupes, redacts, screens corpora"), ["语料工程", "数据采集", "数据清洗", "语料库建设"], {}),
    R("aii-anno-trainer", b("AI 训练师", "AI Trainer"), "aii-anno", b("喂反馈调模型表现，写标注与话术规范", "Feeds preferences and writes labeling rules"), ["ai训练师", "模型训练师", "人工反馈", "rlhf标注"], { emerging: true }),
    // 模型安全与合规
    R("aii-sec-eng", b("模型安全工程师", "Model Security Engineer"), "aii-safety", b("防提示注入、越狱与模型滥用", "Defends prompt injection, jailbreak, abuse"), ["ai安全", "大模型安全", "模型攻防", "llm安全", "对抗攻击"], { emerging: true }),
    R("aii-sec-red", b("AI 红队", "AI Red Team"), "aii-safety", b("主动攻模型找出有害输出与绕过路径", "Attacks the model to surface harms and bypasses"), ["ai红队", "红队测试（模型）", "越狱测试", "对抗测试", "ai对抗"], { emerging: true }),
    R("aii-sec-ethics", b("AI 伦理与合规", "AI Ethics & Compliance"), "aii-safety", b("评估模型风险，出治理与披露方案", "Assesses model risk, drafts governance"), ["ai伦理", "ai治理", "算法伦理", "负责任ai"], {}),
    R("aii-sec-filing", b("算法备案与合规", "Algorithm Filing"), "aii-safety", b("办算法与生成式服务备案，跟监管口径", "Handles algorithm and GenAI service filings"), ["算法备案", "大模型备案", "生成式ai备案", "合规备案"], {}),
    R("aii-sec-content", b("内容安全模型策略", "Content Safety Modeling"), "aii-safety", b("训分类器与规则，拦住违规生成", "Trains classifiers and rules to block violations"), ["内容安全策略（模型）", "安全模型", "风控模型（内容）", "违规识别模型"], {}),
  ],
};

/* ---- 云计算 / 基础架构 ---- */
const cloud: CatIndustry = {
  id: "cloud",
  name: b("云计算 / 基础架构", "Cloud & Infrastructure"),
  sector: "tech",
  gist: b("IaaS/PaaS 平台研发、稳定性与云上解决方案", "Platform R&D, reliability, cloud solutions"),
  online: 2,
  mapId: "cloud",
  foldedInto: "internet",
  families: [
    F("cld-dev", b("云研发", "Cloud R&D"), b("计算、存储、网络的平台研发", "Compute, storage, network platform")),
    F("cld-sre", b("SRE / 基础设施", "SRE & Infra"), b("稳定性、容量与云原生", "Reliability, capacity, cloud-native")),
    F("cld-sa", b("云产品 / 解决方案", "Product & Solutions"), b("云产品规划与架构落地", "Cloud product and architecture")),
  ],
  roles: [
    R("cld-platform", b("云平台研发", "Cloud Platform Engineer"), "cld-dev", b("IaaS/PaaS 平台与分布式系统", "IaaS/PaaS and distributed systems"), ["云计算研发", "分布式", "云平台"], { hot: true }),
    R("cld-storage", b("存储与数据库研发", "Storage & Database Engineer"), "cld-dev", b("分布式存储与数据库内核", "Distributed storage and DB kernels"), ["分布式存储", "数据库内核", "存储研发", "db engineer"], {}),
    R("cld-network", b("云网络研发", "Cloud Network Engineer"), "cld-dev", b("云网络、SDN 与负载均衡", "Cloud network, SDN, load balancing"), ["网络研发", "sdn", "负载均衡"], {}),
    R("cld-sre", b("稳定性工程师（SRE）", "Site Reliability Engineer"), "cld-sre", b("可用性、容量与故障处理", "Availability, capacity, incidents"), ["sre", "稳定性", "运维", "可用性"], { hot: true }),
    R("cld-devops", b("平台工程师（DevOps）", "DevOps & Platform Engineering"), "cld-sre", b("CI/CD、云原生与平台", "CI/CD, cloud-native, platform"), ["devops", "平台工程", "云原生", "k8s"], {}),
    R("cld-sa", b("云解决方案架构师", "Cloud Solution Architect"), "cld-sa", b("云上架构设计与迁移", "Cloud architecture and migration"), ["解决方案架构师", "云架构", "上云迁移"], { hot: true }),
    R("cld-pm", b("云产品经理", "Cloud Product Manager"), "cld-sa", b("云产品规划与商业化", "Cloud product planning"), ["云产品", "产品经理"], {}),
    R("cld-security", b("云安全", "Cloud Security"), "cld-dev", b("云平台安全与租户隔离", "Cloud platform security and isolation"), ["云安全", "安全研发", "租户隔离"], { soc: "15-1212" }),
    R("cld-bigdata", b("大数据平台研发", "Big Data Platform"), "cld-dev", b("数据湖仓与计算引擎", "Data lakehouse and compute engines"), ["大数据平台", "数据湖", "spark"], { soc: "15-1243" }),
    R("cld-container", b("容器平台（K8s）", "Container Platform"), "cld-sre", b("容器编排与云原生平台", "Container orchestration and cloud-native"), ["容器", "k8s", "云原生平台", "K8s 平台"], { soc: "15-1244" }),
    R("cld-observability", b("可观测性工程师", "Observability Engineer"), "cld-sre", b("监控、日志与链路追踪", "Monitoring, logging, tracing"), ["可观测", "监控", "apm", "链路追踪"], { soc: "15-1244" }),
    R("cld-finops", b("云成本管理（FinOps）", "FinOps"), "cld-sa", b("云成本优化与资源治理", "Cloud cost optimization and governance"), ["finops", "云成本", "成本优化"], { emerging: true }),
    R("cld-migrate", b("上云迁移", "Cloud Migration"), "cld-sa", b("上云迁移与交付实施", "Cloud migration and delivery"), ["上云迁移", "云交付", "实施", "交付"], { soc: "15-1199" }),
    R("cld-presales", b("云售前", "Cloud Pre-sales"), "cld-sa", b("云方案售前与技术支持", "Cloud pre-sales and technical support"), ["云售前", "方案", "技术支持"], { soc: "15-1199" }),
    R("cld-sales", b("云销售", "Cloud Sales"), "cld-sa", b("云产品销售与客户拓展", "Cloud sales and account growth"), ["云销售", "销售", "客户经理"], { soc: "41-4011" }),
  ],
};

/* ---- 金融科技 / 互联网金融 ---- */
const fintech: CatIndustry = {
  id: "fintech",
  name: b("金融科技 / 互金", "Fintech"),
  sector: "finance",
  gist: b("支付清结算、信贷风控与金融系统研发", "Payments, credit risk, financial systems"),
  online: 2,
  mapId: "fintech",
  foldedInto: "finance",
  families: [
    F("fte-pay", b("支付 / 清结算", "Payments & Settlement"), b("支付、收单、钱包与清结算", "Payments, acquiring, wallet, settlement")),
    F("fte-risk", b("信贷 / 风控", "Credit & Risk"), b("信贷产品、风控策略与反欺诈", "Credit products, risk strategy, anti-fraud")),
    F("fte-eng", b("金融研发 / 数据", "Engineering & Data"), b("高可用交易系统与风控数据", "High-availability systems, risk data")),
  ],
  roles: [
    R("fte-pay", b("支付产品", "Payments Product"), "fte-pay", b("支付、收单与钱包产品", "Payments, acquiring, wallet products"), ["支付产品", "收单", "钱包"], { hot: true }),
    R("fte-settle", b("清结算", "Clearing & Settlement"), "fte-pay", b("清算、结算与对账", "Clearing, settlement, reconciliation"), ["清结算", "对账", "结算"], {}),
    R("fte-credit", b("信贷产品", "Credit Product"), "fte-risk", b("消费金融与信贷产品设计", "Consumer finance and credit products"), ["信贷产品", "消费金融", "现金贷"], {}),
    R("fte-riskstrategy", b("风控策略", "Risk Strategy"), "fte-risk", b("贷前贷中贷后风险策略", "Pre/in/post-loan risk strategy"), ["风控策略", "风险策略", "策略分析"], { hot: true }),
    R("fte-riskmodel", b("风控建模", "Risk Modeling"), "fte-risk", b("评分卡与风险模型", "Scorecards and risk models"), ["风控建模", "评分卡", "风控算法"], { hot: true }),
    R("fte-fraud", b("反欺诈", "Anti-fraud"), "fte-risk", b("欺诈识别与业务安全", "Fraud detection and business security"), ["反欺诈", "业务安全", "风控"], {}),
    R("fte-be", b("金融后端研发", "Financial Backend"), "fte-eng", b("高可用交易系统研发", "High-availability trading systems"), ["后端", "java", "交易系统", "金融研发"], {}),
    R("fte-data", b("金融数据算法", "Financial Data & Algo"), "fte-eng", b("风控数据与建模平台", "Risk data and modeling platform"), ["数据挖掘", "金融算法", "数据"], {}),
    R("fte-merchant", b("商户与收单运营", "Merchant Operations"), "fte-pay", b("商户拓展与收单运营", "Merchant growth and acquiring ops"), ["商户运营", "收单", "聚合支付"], { soc: "13-1161" }),
    R("fte-crossborder", b("跨境支付", "Cross-border Payments"), "fte-pay", b("跨境收付与外汇合规", "Cross-border pay and FX compliance"), ["跨境支付", "外汇", "收款"], { soc: "13-2099" }),
    R("fte-product", b("金融产品经理", "Fintech Product Manager"), "fte-pay", b("金融科技产品规划设计", "Fintech product planning"), ["金融产品", "产品经理", "支付产品"], { hot: true }),
    R("fte-collection", b("贷后管理", "Collections Management"), "fte-risk", b("贷后管理与催收策略", "Post-loan management and collections"), ["贷后", "催收", "资产保全", "催收管理"], { soc: "13-2071" }),
    R("fte-arch", b("金融系统架构师", "Financial Architect"), "fte-eng", b("高并发交易系统架构", "High-concurrency trading architecture"), ["架构师", "高并发", "分布式", "金融架构"], { soc: "15-1252" }),
    R("fte-security", b("金融业务安全", "Fintech Security"), "fte-eng", b("交易安全与业务风控", "Transaction security and business risk"), ["业务安全", "金融安全", "风控引擎"], { soc: "15-1212" }),
    R("fte-compliance", b("金融合规", "Fintech Compliance"), "fte-eng", b("金融牌照与合规管理", "Financial licensing and compliance"), ["金融合规", "持牌", "反洗钱"], { soc: "13-1041" }),
    R("fte-quant", b("量化策略", "Quant & Data Mining"), "fte-eng", b("量化策略与数据挖掘", "Quant strategy and data mining"), ["量化", "数据挖掘", "策略"], { soc: "15-2051" }),
  ],
};

/* ---- 电信 / 通信 ---- */
const telecom: CatIndustry = {
  id: "telecom",
  name: b("电子 / 通信 / 半导体", "Electronics, Telecom & Semiconductors"),
  sector: "tech",
  gist: b("智能硬件研发、电子制造、通信设备与运营商网络", "Hardware R&D, electronics manufacturing, network gear, carriers"),
  online: 1,
  mapId: "electronics",
  // 2026.07 按 07.14 拍板骨架扩六轨：总览=产业链新图；半导体沿用已有图；运营商挂
  // 原 telecom 分层图；其余三张新图见 ind-electronics-subs.ts。
  flowTracks: [
    { id: "electronics", label: b("总览", "Overview"), mapId: "electronics" },
    { id: "semiconductor", label: b("半导体 / 芯片", "Semiconductors"), mapId: "semiconductor" },
    { id: "smart-hardware", label: b("智能硬件 / 消费电子", "Smart hardware"), mapId: "smart-hardware" },
    { id: "netequip", label: b("通信 / 网络设备", "Network equipment"), mapId: "netequip" },
    { id: "components", label: b("电子 / 硬件制造", "Electronics mfg."), mapId: "components" },
    { id: "carrier", label: b("运营商", "Carriers"), mapId: "telecom" },
  ],
  families: [
    F("tel-hw", b("智能硬件 / 终端研发", "Hardware & Devices"), b("整机定义、结构、硬件、嵌入式与测试", "Device definition, mechanics, hardware, embedded, test")),
    F("tel-rd", b("通信研发", "Comms R&D"), b("无线、核心网、射频、基带与光通信", "Wireless, core, RF, baseband, optical")),
    F("tel-mfg", b("电子制造 / 品质", "Manufacturing & Quality"), b("SMT、工艺、质量、计划、采购与测试", "SMT, process, quality, planning, sourcing, ATE")),
    F("tel-net", b("网络 / 运维", "Network & Ops"), b("网络规划、网优、传输、数通与运维", "Planning, optimization, transport, datacom, NOC")),
    F("tel-svc", b("通信产品 / 服务", "Product & Service"), b("产品、解决方案、售前、交付与政企客户", "Products, solutions, pre-sales, delivery, KA")),
    F("tel-iot", b("物联网 / 通信应用", "IoT & Applications"), b("物联网、车联网、卫星、边缘与通信安全", "IoT, V2X, satellite, edge, comms security")),
    F("tel-mgmt", b("管理 / 职能", "Management & Corp"), b("硬件研发管理、项目与供应链", "Hardware R&D leadership, program, supply chain")),
    /* ---- 2026.07.31 覆盖度审计补的三族：业务侧 ----
       原来这个行业只建了工程与制造侧，而互联网 / IT 那个行业是按纯互联网公司的组织
       建的。结果「手机厂商应用商店的产品运营」两边都不接——用户就是拿这个例子来问的。
       终端厂商（小米、OPPO、vivo、荣耀、传音、华为终端）、家电厂商的智能家居平台、
       运营商的互联网业务，都是硬件公司里的互联网部门，归在这里。 */
    F("tel-inet", b("终端互联网服务", "Device internet services"), b("应用商店、广告变现、浏览器与云服务", "App store, ad monetization, browser, cloud")),
    F("tel-iotp", b("智能家居与 IoT 平台", "Smart home & IoT platform"), b("设备云、家电应用与场景生态", "Device cloud, appliance apps, scene ecosystem")),
    F("tel-carrier", b("运营商互联网与增值业务", "Carrier digital services"), b("流量经营、会员权益与增值产品", "Traffic ops, membership, value-added products")),
  ],
  roles: [
    // 智能硬件 / 终端研发
    R("hw-pm", b("硬件产品经理", "Hardware Product Manager"), "tel-hw", b("定义整机产品与卖点", "Define the device and its selling points"), ["硬件产品", "智能硬件产品经理", "iot产品"], { hot: true }),
    R("hw-id", b("工业设计师（ID）", "Industrial Designer"), "tel-hw", b("外观造型与 CMF 设计", "Form, surface and CMF design"), ["id设计", "工业设计", "cmf"], { soc: "27-1021" }),
    R("hw-structure", b("结构工程师", "Mechanical Engineer"), "tel-hw", b("结构堆叠与整机装配", "Stack-up and mechanical assembly"), ["结构设计", "me", "堆叠"], { soc: "17-2141" }),
    R("hw-hardware", b("硬件工程师", "Hardware Engineer"), "tel-hw", b("原理图与电路设计", "Schematics and circuit design"), ["硬件开发", "电子工程师", "原理图"], { hot: true, soc: "17-2061" }),
    R("hw-pcb", b("PCB Layout 工程师", "PCB Layout Engineer"), "tel-hw", b("PCB 布局布线与出板", "PCB placement, routing, release"), ["layout", "pcb设计", "allegro"], { soc: "17-3023" }),
    R("hw-embedded", b("嵌入式软件工程师", "Embedded Software Engineer"), "tel-hw", b("固件、驱动与 RTOS", "Firmware, drivers, RTOS"), ["嵌入式", "单片机", "rtos", "驱动"], { hot: true, soc: "17-2061" }),
    R("hw-test", b("硬件测试工程师", "Hardware Test Engineer"), "tel-hw", b("整机测试与可靠性验证", "Device test and reliability"), ["硬件测试", "整机测试", "可靠性"], { soc: "17-2061" }),
    R("hw-npi", b("NPI 工程师", "NPI Engineer"), "tel-hw", b("新品导入与试产爬坡", "New product introduction and ramp"), ["npi", "新品导入", "试产"], { soc: "17-2112" }),
    R("hw-signal", b("信号完整性 SI/PI", "Signal Integrity Engineer"), "tel-hw", b("高速信号与电源完整性", "High-speed signal and power integrity"), ["信号完整性", "si", "pi", "高速"], { soc: "17-2061" }),
    R("hw-acoustic", b("声学与光学工程师", "Acoustic & Optical Engineer"), "tel-hw", b("声学、光学与摄像模组", "Acoustics, optics, camera modules"), ["声学", "光学", "摄像头"], { soc: "17-2199" }),
    // 通信研发
    R("tel-wireless", b("无线通信工程师", "Wireless Engineer"), "tel-rd", b("无线协议与基站研发", "Wireless protocol and base-station R&D"), ["无线通信", "5g", "基站"], { hot: true, soc: "17-2072" }),
    R("tel-core", b("核心网工程师", "Core Network Engineer"), "tel-rd", b("核心网与承载网研发", "Core and bearer network R&D"), ["核心网", "承载网"], { soc: "17-2072" }),
    R("tel-proto", b("通信协议软件", "Protocol Software"), "tel-rd", b("协议栈与通信嵌入式", "Protocol stacks and embedded"), ["协议栈", "通信软件"], { soc: "15-1252" }),
    R("tel-rf", b("射频与天线工程师", "RF & Antenna Engineer"), "tel-rd", b("射频前端与天线设计", "RF front-end and antenna design"), ["射频", "rf", "天线"], { soc: "17-2072" }),
    R("tel-baseband", b("基带算法工程师", "Baseband Algorithm"), "tel-rd", b("物理层与基带算法", "Physical-layer and baseband algorithms"), ["基带", "物理层", "通信算法"], { soc: "17-2072" }),
    R("tel-optical", b("光通信", "Optical Communications"), "tel-rd", b("光通信与光模块研发", "Optical comms and modules"), ["光通信", "光模块", "光器件"], { soc: "17-2072" }),
    // 电子制造 / 品质
    R("el-pe", b("工艺工程师（PE）", "Process Engineer"), "tel-mfg", b("制程工艺与良率改善", "Process tuning and yield"), ["pe", "制程", "工艺"], { soc: "17-2112" }),
    R("el-smt", b("SMT 工程师", "SMT Engineer"), "tel-mfg", b("贴片产线程序与稼动", "SMT line programs and uptime"), ["smt", "贴片", "钢网"], { soc: "17-2112" }),
    R("el-sqe", b("质量工程师（QE/SQE）", "Quality Engineer"), "tel-mfg", b("过程品质与供应商质量", "Process and supplier quality"), ["qe", "sqe", "品质"], { hot: true, soc: "17-2112" }),
    R("el-pmc", b("生产计划（PMC）", "Production Planner"), "tel-mfg", b("排产计划与物料管控", "Scheduling and material control"), ["pmc", "生产计划", "物控"], { soc: "13-1081" }),
    R("el-sourcing", b("电子物料采购", "Electronics Sourcing"), "tel-mfg", b("电子料采购与供应商管理", "Component sourcing and suppliers"), ["采购", "sourcing", "物料"], { soc: "13-1023" }),
    R("el-test", b("测试开发（ATE）", "Test Development"), "tel-mfg", b("测试程序与自动测试设备", "Test programs and ATE"), ["测试开发", "ate", "测试工程"], { soc: "17-2061" }),
    R("el-reliability", b("可靠性工程师", "Reliability Engineer"), "tel-mfg", b("可靠性与环境应力试验", "Reliability and environmental stress"), ["可靠性", "环境试验", "老化"], { soc: "17-2112" }),
    // 网络 / 运维
    R("tel-plan", b("网络规划工程师", "Network Planning Engineer"), "tel-net", b("无线与传输网络规划", "Radio and transport planning"), ["网络规划", "网规"], { soc: "17-2072" }),
    R("tel-opt", b("网络优化", "Network Optimization"), "tel-net", b("无线与传输网优", "Wireless and transport optimization"), ["网优", "网络优化", "rf优化"], { soc: "17-2072" }),
    R("tel-noc", b("网络运维（NOC）", "Network Operations"), "tel-net", b("网络监控与运维", "Network monitoring and ops"), ["noc", "网络运维", "网管"], { soc: "15-1231" }),
    R("tel-transmission", b("传输与光网络工程师", "Transmission Engineer"), "tel-net", b("传输与光网络工程", "Transmission and optical network"), ["传输", "光网络", "otn"], { soc: "17-2072" }),
    R("tel-datacom", b("数通网络工程师", "Datacom Engineer"), "tel-net", b("交换路由与数据通信", "Switching, routing, datacom"), ["数通", "网络工程师", "路由交换"], { soc: "15-1231" }),
    // 通信产品 / 服务
    R("tel-pm", b("通信产品经理", "Telecom Product"), "tel-svc", b("通信产品与解决方案", "Telecom products and solutions"), ["通信产品", "解决方案"], {}),
    R("tel-kam", b("政企客户经理", "Key Account Manager"), "tel-svc", b("政企大客户拓展与维系", "Government and enterprise accounts"), ["政企客户", "大客户经理", "kam"], { hot: true, soc: "41-4011" }),
    R("tel-presales", b("售前解决方案", "Pre-sales & Solutions"), "tel-svc", b("方案设计与技术投标支持", "Solution design and bid support"), ["售前", "解决方案", "技术支持"], { soc: "17-2199" }),
    R("tel-delivery", b("交付项目管理", "Delivery & Project"), "tel-svc", b("通信工程交付与项目管理", "Telecom project delivery"), ["交付", "项目管理", "工程交付"], { soc: "11-9021" }),
    R("tel-bidding", b("投标商务", "Bid & Commercial"), "tel-svc", b("集采投标与商务合约", "Tenders and commercial contracts"), ["投标", "商务", "集采"], { soc: "13-1023" }),
    // 物联网 / 通信应用
    R("tel-iot", b("物联网方案工程师", "IoT Solutions Engineer"), "tel-iot", b("物联网端管云方案", "IoT device-network-cloud solutions"), ["物联网", "iot", "aiot"], { emerging: true }),
    R("tel-v2x", b("车联网（V2X）", "V2X Engineer"), "tel-iot", b("车联网通信与路侧单元", "V2X communications and RSU"), ["车联网", "v2x", "c-v2x"], { emerging: true }),
    R("tel-satellite", b("卫星通信", "Satellite Communications"), "tel-iot", b("卫星通信与地面站", "Satellite comms and ground station"), ["卫星通信", "卫星互联网", "地面站"], { soc: "17-2011" }),
    R("tel-edge", b("边缘计算", "Edge & Compute Network"), "tel-iot", b("边缘计算与算力网络", "Edge computing and compute networks"), ["边缘计算", "mec", "算力网络"], { emerging: true }),
    R("tel-security", b("通信网络安全", "Telecom Security"), "tel-iot", b("通信网络与设备安全", "Network and device security"), ["网络安全", "通信安全", "安全"], { soc: "15-1212" }),
    // 管理 / 职能
    R("tel-hwdir", b("硬件研发总监", "Hardware R&D Director"), "tel-mgmt", b("硬件研发体系整体负责", "Owns hardware R&D organization"), ["硬件总监", "研发总监", "技术总监"], { track: "mgmt", soc: "11-9041" }),
    R("tel-projeng", b("硬件项目经理", "Hardware Program Manager"), "tel-mgmt", b("整机项目进度与跨部门协同", "Device program schedule and coordination"), ["项目经理", "硬件pm", "项目管理"], { soc: "13-1082" }),
    R("tel-scmdir", b("供应链与采购总监", "Supply Chain Director"), "tel-mgmt", b("电子供应链与采购整体负责", "Owns electronics supply chain"), ["供应链总监", "采购总监"], { track: "mgmt", soc: "11-3071" }),
    // 终端互联网服务
    R("tel-in-store", b("应用商店运营", "App Store Operations"), "tel-inet", b("排榜位、做专题、谈首发，把分发量做上去", "Runs rankings, features, launches to grow installs"), ["应用商店产品运营", "应用分发运营", "商店运营", "分发运营", "游戏联运运营", "appstore运营"], { hot: true }),
    R("tel-in-storepm", b("应用商店产品经理", "App Store Product Manager"), "tel-inet", b("做商店的搜索、推荐与开发者后台", "Builds store search, recommendations, developer console"), ["应用商店产品", "分发平台产品经理", "商店产品"], {}),
    R("tel-in-adrev", b("广告变现产品经理", "Ad Monetization PM"), "tel-inet", b("在自家流量里做广告位与变现效率", "Builds ad slots and monetization efficiency on owned traffic"), ["广告变现", "流量变现", "商业化产品经理（终端）", "广告平台产品", "adx产品"], { hot: true }),
    R("tel-in-browser", b("浏览器与信息流产品经理", "Browser & Feed PM"), "tel-inet", b("做预装浏览器与信息流的内容与留存", "Owns preinstalled browser and feed content, retention"), ["浏览器产品", "信息流产品", "内容分发产品", "资讯产品经理"], {}),
    R("tel-in-cloud", b("云服务产品经理", "Device Cloud PM"), "tel-inet", b("做账号、云相册与备份同步这类端云服务", "Owns account, cloud album, backup and sync"), ["手机云服务", "云空间产品", "账号与云服务", "云相册"], {}),
    R("tel-in-assist", b("智能助手产品经理", "Voice Assistant PM"), "tel-inet", b("做语音助手的技能、场景与调用体验", "Owns assistant skills, scenarios, invocation"), ["语音助手产品", "ai助手产品", "语音交互产品", "智慧助手"], { emerging: true }),
    R("tel-in-os", b("系统与生态产品经理", "OS & Ecosystem PM"), "tel-inet", b("定操作系统的功能与跨端生态规则", "Defines OS features and cross-device ecosystem rules"), ["操作系统产品经理", "os产品", "系统产品经理", "鸿蒙生态产品", "跨端生态"], {}),
    R("tel-in-devrel", b("开发者生态运营", "Developer Ecosystem"), "tel-inet", b("引入应用方接入、管适配与开发者激励", "Recruits apps, manages adaptation and incentives"), ["开发者关系（终端）", "开发者生态", "应用接入", "适配运营", "生态合作"], {}),
    R("tel-in-preload", b("预装与渠道商务", "Preload & Channel BD"), "tel-inet", b("谈预装、导流位与渠道分成", "Negotiates preloads, placements, revenue share"), ["预装商务", "预装合作", "渠道商务（终端）", "流量合作", "分成合作"], {}),
    R("tel-in-member", b("会员与增值服务运营", "Membership & VAS Ops"), "tel-inet", b("做会员权益、订阅与增值服务的转化", "Runs membership perks, subscription conversion"), ["会员运营（终端）", "增值服务运营", "订阅运营", "权益运营"], {}),
    R("tel-in-review", b("应用审核", "App Review"), "tel-inet", b("按上架规范审开发者提交的应用", "Reviews developer submissions against store policy"), ["应用审核", "上架审核", "开发者内容审核", "应用合规审核"], {}),
    // 智能家居与 IoT 平台
    R("tel-iotp-pm", b("智能家居产品经理", "Smart Home PM"), "tel-iotp", b("定智能家居的联动场景与用户体验", "Defines smart-home scenes and experience"), ["智能家居产品", "iot产品经理", "全屋智能产品", "智能硬件产品（平台）", "家电app产品"], { hot: true }),
    R("tel-iotp-cloud", b("设备云平台产品经理", "Device Cloud Platform PM"), "tel-iotp", b("做设备接入、控制与固件升级的平台能力", "Owns device onboarding, control, OTA platform"), ["设备云", "iot平台产品", "物联网平台产品", "设备接入平台"], {}),
    R("tel-iotp-app", b("家电应用运营", "Appliance App Operations"), "tel-iotp", b("做家电配套应用的活跃、内容与服务转化", "Grows appliance app engagement and service conversion"), ["家电app运营", "智能家居app运营", "用户运营（家电）", "设备激活运营"], {}),
    R("tel-iotp-scene", b("场景与内容运营", "Scene & Content Operations"), "tel-iotp", b("编智能场景模板，配合内容与节日玩法", "Builds scene templates and seasonal content"), ["场景运营", "智能场景", "内容运营（iot）", "玩法运营"], {}),
    R("tel-iotp-eco", b("生态品类接入", "Ecosystem Category BD"), "tel-iotp", b("引入第三方品类厂商接入自有平台", "Brings third-party categories onto the platform"), ["生态接入", "品类拓展（iot）", "生态合作bd", "第三方接入"], {}),
    R("tel-iotp-svc", b("远程售后服务运营", "Connected Service Operations"), "tel-iotp", b("用设备联网数据做远程诊断与上门派单", "Uses device data for remote diagnosis and dispatch"), ["远程诊断", "售后服务运营", "服务派单", "智能售后"], {}),
    // 运营商互联网与增值业务
    R("tel-car-traffic", b("流量经营", "Traffic Monetization"), "tel-carrier", b("做套餐外流量、存量用户的价值提升", "Grows data revenue and existing-user value"), ["流量经营", "存量经营", "套餐运营", "用户价值经营", "acu经营"], {}),
    R("tel-car-member", b("权益与会员运营", "Rights & Membership"), "tel-carrier", b("组合视频音乐等权益做捆绑与留存", "Bundles content rights for retention"), ["权益运营", "会员权益", "视频会员合作", "融合权益"], {}),
    R("tel-car-vas", b("增值业务产品经理", "Value-Added Services PM"), "tel-carrier", b("做彩铃、云盘、家庭组网这类增值产品", "Builds ringback, cloud drive, home network products"), ["增值业务", "vas产品", "彩铃产品", "云盘产品", "家庭产品"], {}),
    R("tel-car-5gmsg", b("5G 消息与富媒体产品", "5G Messaging PM"), "tel-carrier", b("做行业短信与富媒体消息的能力与接入", "Builds enterprise and rich messaging capability"), ["5g消息", "富媒体消息", "行业短信", "rcs"], { emerging: true }),
    R("tel-car-content", b("视频彩铃内容运营", "Video Ringback Content"), "tel-carrier", b("组织彩铃与短视频内容，做投放与版权", "Curates ringback and short-video content"), ["视频彩铃", "彩铃运营", "内容运营（运营商）", "版权合作"], {}),
    R("tel-car-channel", b("号卡与线上渠道运营", "SIM & Online Channel"), "tel-carrier", b("做线上开卡、异地卡与电商渠道转化", "Runs online SIM sales and channel conversion"), ["号卡运营", "线上渠道", "电商渠道（运营商）", "开卡转化", "互联网卡"], {}),
    R("tel-car-gov", b("政企数字化解决方案", "Enterprise Digital Solutions"), "tel-carrier", b("给政府与企业客户做数字化整体方案", "Builds digital solutions for government and enterprise"), ["政企解决方案", "行业解决方案（运营商）", "智慧城市方案", "政企数字化"], {}),
    R("tel-car-cloud", b("云业务产品经理", "Carrier Cloud PM"), "tel-carrier", b("做运营商云的产品组合与政企落地", "Shapes carrier-cloud portfolio for enterprise"), ["运营商云", "云产品（运营商）", "天翼云产品", "移动云产品"], {}),
  ],
};

/* ---- 生物医药 / 医疗 之外的：医疗健康（医院 / 临床 / 互联网医疗）---- */
const healthcare: CatIndustry = {
  id: "healthcare",
  name: b("医疗健康 / 医院", "Healthcare"),
  sector: "health",
  gist: b("临床诊疗、护理医技，以及医院与互联网医疗运营", "Clinical, nursing, allied health, hospital and digital-health ops"),
  online: 1,
  mapId: "healthcare",
  foldedInto: "pharma-cat",
  families: [
    F("hc-clinical", b("临床 / 护理", "Clinical & Nursing"), b("诊疗、手术与床旁护理", "Diagnosis, surgery, bedside nursing")),
    F("hc-tech", b("医技 / 药学", "Allied Health & Pharmacy"), b("影像检验与临床药学", "Imaging, labs, clinical pharmacy")),
    F("hc-ops", b("医院运营 / 互联网医疗", "Ops & Digital Health"), b("科室运营与在线医疗运营", "Hospital ops and digital-health ops")),
    /* 2026.07.31 覆盖度审计补：原有十六个岗全是公立医院口径，民营医院与消费医疗机构的
       运营岗一个没有；康复与照护也只有一个康复治疗师。 */
    F("hc-private", b("民营医疗机构运营", "Private clinic operations"), b("门诊经营、客户转化与渠道", "Clinic performance, conversion, channels")),
    F("hc-rehab", b("康复与照护", "Rehabilitation & care"), b("治疗师、技师与照护服务", "Therapists, technicians, caregiving")),
  ],
  roles: [
    R("hc-doctor", b("医生", "Physician"), "hc-clinical", b("门诊、住院与手术诊疗", "Outpatient, inpatient, surgery"), ["医生", "临床医师", "主治", "医师"], {}),
    R("hc-nurse", b("护士", "Nurse"), "hc-clinical", b("床旁护理与执行医嘱", "Bedside care, executing orders"), ["护士", "护理", "rn"], {}),
    R("hc-tech", b("医技（影像与检验）", "Allied Health Tech"), "hc-tech", b("影像、检验与病理", "Imaging, labs, pathology"), ["医技", "影像技师", "检验"], {}),
    R("hc-pharm", b("药师", "Pharmacist"), "hc-tech", b("处方审核与合理用药", "Prescription review, medication"), ["药师", "临床药学"], {}),
    R("hc-ops", b("医院运营", "Hospital Operations"), "hc-ops", b("科室运营与流程管理", "Department ops and process"), ["医院运营", "医务管理", "管理"], {}),
    R("hc-internet", b("互联网医疗运营", "Digital Health Ops"), "hc-ops", b("在线问诊与健康管理运营", "Online consult and health management"), ["互联网医疗", "健康管理", "在线问诊"], { hot: true }),
    R("hc-tcm", b("中医", "TCM Practitioner"), "hc-clinical", b("中医诊疗与康养", "TCM diagnosis and wellness"), ["中医", "中西医", "针灸推拿"], { soc: "29-1299" }),
    R("hc-rehab", b("康复治疗师", "Rehabilitation Therapist"), "hc-clinical", b("康复评估与治疗", "Rehab assessment and therapy"), ["康复", "康复治疗", "理疗"], { soc: "29-1123" }),
    R("hc-psych", b("心理与精神科", "Mental Health"), "hc-clinical", b("心理咨询与精神诊疗", "Counseling and psychiatry"), ["心理咨询", "精神科", "心理治疗"], { soc: "21-1014" }),
    R("hc-lab", b("检验病理", "Lab & Pathology"), "hc-tech", b("临床检验与病理诊断", "Clinical labs and pathology"), ["检验", "病理", "lis"], { soc: "29-2011" }),
    R("hc-imaging", b("影像诊断医师", "Radiologist"), "hc-tech", b("影像诊断与介入", "Imaging diagnosis and intervention"), ["影像诊断", "放射", "超声"], { soc: "29-1224" }),
    R("hc-nutrition", b("营养与公共卫生", "Nutrition & Public Health"), "hc-tech", b("临床营养与公共卫生", "Clinical nutrition and public health"), ["营养师", "公共卫生", "疾控"], { soc: "29-1031" }),
    R("hc-quality", b("医疗质量与院感", "Medical Quality & IPC"), "hc-ops", b("医疗质量与院感管理", "Medical quality and infection control"), ["医疗质量", "院感", "质控"], { soc: "13-1041" }),
    R("hc-medrecord", b("病案与医保管理", "Medical Records & Billing"), "hc-ops", b("病案编码与医保结算", "Medical coding and insurance billing"), ["病案", "医保", "drg"], { soc: "29-2072" }),
    R("hc-marketing", b("医院市场与患者运营", "Hospital Marketing"), "hc-ops", b("患者获客与市场运营", "Patient acquisition and marketing"), ["医院市场", "患者运营", "客服"], { soc: "11-2021" }),
    R("hc-health", b("健康管理师", "Health Manager"), "hc-ops", b("健康管理与慢病干预", "Health management and chronic care"), ["健康管理师", "慢病管理", "健康顾问"], { emerging: true }),
    // 民营医疗机构运营
    R("hc-priv-dean", b("民营医院院长", "Private Hospital Director"), "hc-private", b("对医院营收、医疗质量与合规整体负责", "Owns revenue, clinical quality, compliance"), ["民营医院院长", "医院院长", "执行院长", "医院总经理"], { track: "mgmt" }),
    R("hc-priv-ops", b("门诊运营经理", "Clinic Operations Manager"), "hc-private", b("管门诊量、复诊率与医生排班", "Runs visit volume, return rate, scheduling"), ["门诊运营", "诊所运营", "门诊经理（民营）", "运营经理（医疗）"], { track: "mgmt" }),
    R("hc-priv-consult", b("医疗客户咨询", "Patient Consultant"), "hc-private", b("接诊前咨询，讲清方案与费用促成就诊", "Pre-visit consulting on plan and price"), ["医疗咨询师", "健康顾问", "咨询师（医疗）", "导诊咨询"], {}),
    R("hc-priv-channel", b("医疗渠道拓展", "Healthcare Channel BD"), "hc-private", b("拓展转诊、体检与企业客户来源", "Builds referral, checkup, corporate sources"), ["渠道拓展（医疗）", "转诊合作", "商保合作", "企业客户（医疗）"], {}),
    R("hc-priv-brand", b("医疗市场推广", "Healthcare Marketing"), "hc-private", b("做科普内容与线上投放拉新客", "Runs education content and paid acquisition"), ["医疗市场", "医院市场推广", "科普运营", "医疗投放"], {}),
    // 康复与照护
    R("hc-rehab-pt", b("物理治疗师（PT）", "Physiotherapist"), "hc-rehab", b("用手法与器械做运动功能康复训练", "Restores movement with manual therapy and equipment"), ["物理治疗师", "pt", "运动治疗", "康复师"], { track: "health" }),
    R("hc-rehab-ot", b("作业治疗师（OT）", "Occupational Therapist"), "hc-rehab", b("训练日常生活与手功能，恢复自理能力", "Restores daily living and hand function"), ["作业治疗师", "ot", "手功能训练", "生活自理训练"], { track: "health" }),
    R("hc-rehab-st", b("言语与吞咽治疗师", "Speech Therapist"), "hc-rehab", b("做语言、发音与吞咽功能训练", "Treats speech, articulation, swallowing"), ["言语治疗师", "语言训练师", "吞咽治疗", "st治疗师"], { track: "health" }),
    R("hc-rehab-tech", b("康复技师", "Rehabilitation Technician"), "hc-rehab", b("操作理疗设备与辅具，配合治疗方案", "Operates modalities and assistive devices"), ["康复技师", "理疗师", "推拿技师", "针灸技师"], { track: "health" }),
    R("hc-rehab-aide", b("护工与照护员", "Nursing Aide"), "hc-rehab", b("协助住院与居家患者的翻身、进食与清洁", "Assists patients with mobility, feeding, hygiene"), ["护工", "照护员", "陪护", "医疗护理员"], {}),
  ],
};

/* ---- 先进制造 / 工业 ---- */
const manufacturing: CatIndustry = {
  id: "manufacturing",
  name: b("先进制造 / 工业", "Manufacturing"),
  sector: "industry",
  gist: b("机械与工艺研发、生产质量、供应链与设备", "Mechanical/process R&D, production, quality, supply"),
  online: 1,
  mapId: "manufacturing",
  // 2026.07 按 07.14 拍板扩八轨：总览挂已有 manufacturing 图、电子设备制造挂
  // components 图;其余六张新图见 ind-manufacturing-subs.ts。
  flowTracks: [
    { id: "manufacturing", label: b("总览", "Overview"), mapId: "manufacturing" },
    { id: "mfg-equipment", label: b("通用 / 专用设备", "Equipment"), mapId: "mfg-equipment" },
    { id: "mfg-automation", label: b("自动化设备", "Automation"), mapId: "mfg-automation" },
    { id: "mfg-electrical", label: b("电气机械", "Electrical"), mapId: "mfg-electrical" },
    { id: "mfg-instrument", label: b("仪器仪表", "Instruments"), mapId: "mfg-instrument" },
    { id: "mfg-electronics", label: b("电子设备制造", "Electronics mfg."), mapId: "components" },
    { id: "mfg-materials", label: b("新材料", "Materials"), mapId: "mfg-materials" },
    { id: "mfg-aero", label: b("航空航天 / 船舶", "Aerospace & marine"), mapId: "mfg-aero" },
    /* 2026.08.03 覆盖度审计补进来的细分行业。它们还没画运转图，所以只给 catId：
       选中时目录换成这个子行业的岗位库，运转图开关不出现（见 atlas-explore）。 */
    { id: "metallurgy", label: b("冶金钢铁与有色", "Metals & alloys"), mapId: "metallurgy", catId: "metallurgy" },
    { id: "aerospace-defense", label: b("军工与航天", "Defense & space"), mapId: "aerospace-defense", catId: "aerospace-defense" },
    { id: "tooling", label: b("模具、注塑与机加工", "Tooling & machining"), mapId: "tooling", catId: "tooling" },
    { id: "textile", label: b("纺织与服装制造", "Textiles & apparel mfg."), mapId: "textile", catId: "textile" },
    { id: "paper-print", label: b("造纸、包装与印刷", "Paper, packaging & print"), mapId: "paper-print", catId: "paper-print" },
    { id: "furniture", label: b("家具与轻工制造", "Furniture & light mfg."), mapId: "furniture", catId: "furniture" },
  ],
  families: [
    F("mfg-rd", b("研发 / 工艺", "R&D & Process"), b("机械、电气、控制、仪器、仿真与工艺研发", "Mechanical, electrical, controls, instruments, CAE, process")),
    F("mfg-prod", b("生产 / 质量", "Production & Quality"), b("排产、调试、试验、质量、计量与精益", "Scheduling, commissioning, test, quality, metrology, lean")),
    F("mfg-scm", b("供应链 / 设备", "Supply & Equipment"), b("采购、计划、物料、仓储与设备", "Sourcing, planning, materials, warehousing, equipment")),
    F("mfg-material", b("新材料研发", "Materials R&D"), b("配方、中试、分析测试与失效分析", "Formulation, scale-up, analysis, failure")),
    F("mfg-market", b("销售 / 售后", "Sales & Service"), b("销售工程、技术支持、市场与售后", "Sales engineering, FAE, marketing, service")),
    F("mfg-aero", b("航空航天 / 船舶", "Aerospace & Marine"), b("总体、结构、动力、适航与总装", "Overall, structure, propulsion, airworthiness, assembly")),
    F("mfg-auto", b("自动化 / 智能制造", "Automation & Smart Mfg"), b("机器人应用、视觉、MES、集成与数字化", "Robotics, vision, MES, integration, digital")),
    F("mfg-mgmt", b("管理 / 职能", "Management & Corp"), b("工厂、研发管理与安全环保", "Plant, R&D leadership, EHS")),
    /* 2026.07.31 覆盖度审计补：新材料族原有五个通用岗、不带材料体系；表面处理与热工
       这一整片（焊接、电镀、热处理、涂装）零覆盖；船舶只有一个「船舶设计工程师」。 */
    F("mfg-surface", b("表面处理与热工", "Surface & thermal treatment"), b("焊接、电镀、热处理与涂装", "Welding, plating, heat treatment, coating")),
    F("mfg-ship", b("船舶建造", "Shipbuilding"), b("船体、动力、电气与建造工艺", "Hull, propulsion, electrical, build process")),
  ],
  roles: [
    // 研发 / 工艺
    R("mfg-mech", b("机械设计工程师", "Mechanical Design Engineer"), "mfg-rd", b("结构与机械设计", "Structural and mechanical design"), ["机械设计", "结构工程师", "机械工程师"], { soc: "17-2141" }),
    R("mfg-nonstd", b("非标设备设计", "Machine Design Engineer"), "mfg-rd", b("非标与成套设备设计", "Non-standard equipment design"), ["非标设计", "设备设计"], { soc: "17-2141" }),
    R("mfg-elecdesign", b("电气设计工程师", "Electrical Design Engineer"), "mfg-rd", b("电控与电气原理设计", "Controls and electrical design"), ["电气设计", "电控设计"], { soc: "17-2072" }),
    R("mfg-plc", b("自动化工程师（PLC）", "PLC & Automation Engineer"), "mfg-rd", b("PLC、上位机与产线控制", "PLC, HMI, line control"), ["plc", "上位机", "自动化编程"], { hot: true, soc: "17-2072" }),
    R("mfg-instrrd", b("仪器研发工程师", "Instrument R&D Engineer"), "mfg-rd", b("精密仪器光机电软研发", "Precision instrument R&D"), ["仪器研发", "仪表研发"], { soc: "17-2199" }),
    R("mfg-ie", b("工业工程师（IE）", "Industrial Engineer"), "mfg-rd", b("工艺路线与效率优化", "Routing and efficiency"), ["ie", "工业工程", "精益"], { soc: "17-2112" }),
    R("mfg-cae", b("仿真工程师（CAE）", "CAE & Simulation Engineer"), "mfg-rd", b("结构、流体与多物理仿真", "Structural, fluid, multiphysics simulation"), ["cae", "仿真", "有限元", "fea", "CAE 工程师"], { soc: "17-2141" }),
    R("mfg-process", b("工艺工程师", "Process Engineer"), "mfg-rd", b("制造工艺开发与优化", "Manufacturing process development"), ["工艺工程师", "制程", "pe"], { soc: "17-2112" }),
    R("mfg-hydraulic", b("液压与气动工程师", "Hydraulics & Pneumatics"), "mfg-rd", b("液压气动系统设计", "Hydraulic and pneumatic system design"), ["液压", "气动", "液压设计"], { soc: "17-2141" }),
    // 生产 / 质量
    R("mfg-prod", b("生产管理", "Production Manager"), "mfg-prod", b("排产、现场与交付", "Scheduling, floor, delivery"), ["生产主管", "生产经理", "车间主任"], { soc: "11-3051" }),
    R("mfg-quality", b("质量工程师", "Quality Engineer"), "mfg-prod", b("质量控制与体系", "Quality control and systems"), ["质量工程师", "qe", "品质"], { hot: true, soc: "17-2112" }),
    R("mfg-sqe", b("供应商质量 SQE", "Supplier Quality Engineer"), "mfg-prod", b("供应商质量与来料管控", "Supplier quality and incoming control"), ["sqe", "供应商质量", "来料"], { soc: "17-2112" }),
    R("mfg-robot", b("机器人调试工程师", "Robotics Engineer"), "mfg-prod", b("机器人示教与产线调试", "Robot teaching and commissioning"), ["机器人", "调试工程师"], { soc: "17-2199" }),
    R("mfg-test", b("试验与测试工程师", "Test Engineer"), "mfg-prod", b("性能、型式与耐久试验", "Performance, type, durability testing"), ["试验工程师", "测试工程师"], { soc: "17-2112" }),
    R("mfg-metrology", b("计量检验", "Metrology & Inspection"), "mfg-prod", b("计量校准与来料成品检验", "Metrology, calibration, inspection"), ["计量", "检验", "qc"], { soc: "19-4099" }),
    R("mfg-pmc", b("生产计划 PMC", "Production Planner"), "mfg-prod", b("排产计划与物料齐套", "Production planning and material readiness"), ["pmc", "生产计划", "物控"], { soc: "13-1081" }),
    R("mfg-lean", b("精益改善", "Lean & CI Engineer"), "mfg-prod", b("精益生产与持续改善", "Lean production and continuous improvement"), ["精益", "持续改善", "六西格玛"], { soc: "17-2112" }),
    // 供应链 / 设备
    R("mfg-equip", b("设备工程师", "Equipment Engineer"), "mfg-scm", b("设备维护与自动化", "Maintenance and automation"), ["设备工程师", "设备维护", "维修"], { soc: "49-9041" }),
    R("mfg-scm", b("供应链管理", "Supply Chain & Procurement"), "mfg-scm", b("计划、采购与物料", "Planning, sourcing, materials"), ["供应链", "采购", "scm"], { soc: "13-1023" }),
    R("mfg-purchase", b("采购寻源", "Sourcing Specialist"), "mfg-scm", b("供应商开发与成本谈判", "Supplier development and cost"), ["采购", "寻源", "采购工程师"], { soc: "13-1023" }),
    R("mfg-planner", b("物料计划", "Materials Planner"), "mfg-scm", b("物料计划与库存", "Material planning and inventory"), ["物控", "计划", "mrp"], { soc: "13-1081" }),
    R("mfg-warehouse", b("仓储物流", "Warehouse & Logistics"), "mfg-scm", b("厂内仓储与物流", "In-plant warehousing and logistics"), ["仓储", "厂内物流", "wms"], { soc: "11-3071" }),
    // 新材料研发
    R("mfg-matrd", b("材料研发工程师", "Materials R&D Engineer"), "mfg-material", b("材料体系与配方研发", "Material systems and formulation"), ["材料研发", "配方"], { soc: "17-2131" }),
    R("mfg-matproc", b("材料工艺与中试", "Materials Process Engineer"), "mfg-material", b("中试放大与量产工艺", "Scale-up and production process"), ["中试", "材料工艺"], { soc: "17-2131" }),
    R("mfg-analysis", b("分析测试", "Analytical & Testing"), "mfg-material", b("材料表征与性能测试", "Material characterization and testing"), ["分析测试", "表征", "理化"], { soc: "19-4031" }),
    R("mfg-matapp", b("材料应用工程师", "Materials Application"), "mfg-material", b("材料应用验证与客户支持", "Application validation and support"), ["材料应用", "应用工程师"], { soc: "17-2131" }),
    R("mfg-failure", b("失效分析", "Failure Analysis"), "mfg-material", b("失效分析与可靠性", "Failure analysis and reliability"), ["失效分析", "可靠性", "fa"], { soc: "17-2131" }),
    // 销售 / 售后
    R("mfg-sales", b("销售工程师", "Sales Engineer"), "mfg-market", b("技术方案与项目销售", "Technical scheme and project sales"), ["销售工程师", "技术销售"], { soc: "41-4011" }),
    R("mfg-service", b("设备安装售后", "Field Service Engineer"), "mfg-market", b("现场安装、调试与售后", "Install, commission, after-sales"), ["售后", "安装", "现场服务"], { soc: "49-9041" }),
    R("mfg-fae", b("技术支持工程师（FAE）", "Field Application Engineer"), "mfg-market", b("售前技术支持与选型", "Pre-sales support and selection"), ["fae", "技术支持", "应用工程师"], { soc: "17-2141" }),
    R("mfg-pmkt", b("产品市场经理", "Product Marketing Manager"), "mfg-market", b("产品规划与市场推广", "Product planning and marketing"), ["产品经理", "市场经理", "产品市场"], { soc: "11-2021" }),
    // 航空航天 / 船舶
    R("mfg-aerostruct", b("航空结构与强度工程师", "Aerospace Structural Engineer"), "mfg-aero", b("结构设计与强度分析", "Structural design and strength"), ["航空结构", "强度", "结构工程师"], { soc: "17-2011" }),
    R("mfg-aeroassy", b("总装工艺工程师", "Final Assembly Engineer"), "mfg-aero", b("整机总装与集成工艺", "Final assembly and integration"), ["总装", "装配工艺"], { soc: "17-2112" }),
    R("mfg-aeroengine", b("航空发动机", "Propulsion Engineer"), "mfg-aero", b("发动机与推进系统", "Engine and propulsion systems"), ["航空发动机", "动力", "推进", "航空动力"], { soc: "17-2011" }),
    R("mfg-airworthy", b("适航认证", "Airworthiness & Certification"), "mfg-aero", b("适航审定与合规认证", "Airworthiness and compliance"), ["适航", "认证", "取证"], { soc: "17-2011" }),
    R("mfg-marine", b("船舶设计工程师", "Marine Engineer"), "mfg-aero", b("船舶总体与结构设计", "Ship overall and structural design"), ["船舶设计", "船舶工程", "轮机"], { soc: "17-2121" }),
    // 自动化 / 智能制造
    R("mfg-roboapp", b("机器人应用工程师", "Robotics Application"), "mfg-auto", b("机器人集成与应用开发", "Robot integration and applications"), ["机器人应用", "机器人集成"], { soc: "17-2199" }),
    R("mfg-vision", b("机器视觉", "Machine Vision Engineer"), "mfg-auto", b("视觉检测与算法应用", "Vision inspection and algorithms"), ["机器视觉", "视觉检测", "cv", "检测"], { soc: "17-2072" }),
    R("mfg-mes", b("数字化与 MES 工程师", "MES & Digital Engineer"), "mfg-auto", b("MES、工业互联网与数字化", "MES, IIoT, digitalization"), ["mes", "工业互联网", "数字化"], { soc: "15-1211" }),
    R("mfg-integrate", b("产线系统集成", "System Integration"), "mfg-auto", b("自动化产线集成与交付", "Automation line integration"), ["系统集成", "产线集成", "自动化集成"], { soc: "17-2112" }),
    R("mfg-smart", b("智能制造工程师", "Smart Manufacturing"), "mfg-auto", b("智能工厂规划与落地", "Smart-factory planning and rollout"), ["智能制造", "智能工厂", "工业4.0"], { emerging: true }),
    // 管理 / 职能
    R("mfg-plant", b("厂长", "Plant Manager"), "mfg-mgmt", b("工厂运营整体负责", "Owns plant operations"), ["厂长", "工厂经理", "运营总监", "工厂"], { track: "mgmt", soc: "11-3051" }),
    R("mfg-rdhead", b("研发总监", "R&D Director"), "mfg-mgmt", b("研发体系与技术路线负责", "Owns R&D and tech roadmap"), ["研发总监", "技术总监", "技术负责人"], { track: "mgmt", soc: "11-9041" }),
    R("mfg-ehs", b("安全环保（EHS）", "EHS Manager"), "mfg-mgmt", b("安全、环保与职业健康", "Safety, environment, occupational health"), ["ehs", "安全", "环保", "安环"], { soc: "13-1041" }),
    // 表面处理与热工
    R("mfg-weld", b("焊接工程师", "Welding Engineer"), "mfg-surface", b("定焊接工艺与参数，管焊工资质与探伤", "Sets weld procedures, manages qualification and NDT"), ["焊接工程师", "焊接工艺", "wps", "焊接技术", "无损检测（焊）"], {}),
    R("mfg-plating", b("电镀与阳极氧化", "Plating & Anodizing"), "mfg-surface", b("管电镀线的槽液、膜厚与外观不良", "Runs plating baths, thickness, appearance defects"), ["电镀工艺", "阳极氧化", "表面处理", "镀层"], {}),
    R("mfg-heat", b("热处理工程师", "Heat Treatment Engineer"), "mfg-surface", b("定淬火回火工艺，控硬度与变形", "Sets quench/temper cycles, controls hardness"), ["热处理", "淬火", "渗碳", "调质", "金相"], {}),
    R("mfg-paint", b("涂装工艺工程师", "Coating Process Engineer"), "mfg-surface", b("管喷涂线的前处理、膜厚与漆膜缺陷", "Runs pretreatment, film thickness, paint defects"), ["涂装工艺", "喷涂工艺", "粉末喷涂", "油漆工艺"], {}),
    // 新材料补材料体系
    R("mfg-polymer", b("高分子材料工程师", "Polymer Engineer"), "mfg-material", b("做塑料与橡胶的配方、改性与成型适配", "Formulates and modifies plastics and rubber"), ["高分子材料", "高分子", "塑料改性", "橡胶配方", "聚合物"], {}),
    R("mfg-composite", b("复合材料工程师", "Composites Engineer"), "mfg-material", b("做碳纤维与玻纤复合材料的成型与铺层", "Layup and molding of carbon/glass composites"), ["复合材料", "碳纤维", "玻璃钢", "预浸料", "铺层设计"], {}),
    R("mfg-rubber", b("橡塑改性与助剂", "Compounding & Additives"), "mfg-material", b("配母粒与助剂，解决加工与性能问题", "Compounds masterbatch and additives"), ["改性塑料", "母粒", "助剂", "共混"], {}),
    R("mfg-ceramic", b("陶瓷与粉末冶金", "Ceramics & Powder Metallurgy"), "mfg-material", b("做陶瓷与粉末冶金件的配方与烧结", "Formulation and sintering of ceramics and PM parts"), ["陶瓷材料", "粉末冶金", "烧结", "结构陶瓷"], {}),
    R("mfg-cement", b("水泥与玻璃工艺", "Cement & Glass Process"), "mfg-material", b("管窑炉与生产线的工艺参数与能耗", "Runs kiln/line process parameters and energy"), ["水泥工艺", "玻璃工艺", "窑炉", "无机非金属", "建材工艺"], {}),
    R("mfg-concrete", b("混凝土与外加剂", "Concrete & Admixtures"), "mfg-material", b("做混凝土配合比与外加剂适配", "Mix design and admixture compatibility"), ["混凝土", "外加剂", "配合比", "商砼"], {}),
    // 船舶建造
    R("mfg-ship-hull", b("船体结构工程师", "Hull Structure Engineer"), "mfg-ship", b("做船体分段结构设计与强度校核", "Designs hull blocks and checks strength"), ["船体结构", "船舶结构", "分段设计", "船体设计"], {}),
    R("mfg-ship-elec", b("船舶电气工程师", "Marine Electrical Engineer"), "mfg-ship", b("做船上配电、控制与通导系统", "Ship power, control, navigation systems"), ["船舶电气", "船电", "船舶自动化", "机舱自动化"], {}),
    R("mfg-ship-power", b("船舶动力与轮机设计", "Marine Propulsion Engineer"), "mfg-ship", b("做主机、轴系与管路系统设计", "Designs main engine, shafting, piping"), ["船舶动力", "轮机设计", "轴系", "管系设计"], {}),
    R("mfg-ship-build", b("船舶建造工艺", "Shipbuilding Process Engineer"), "mfg-ship", b("排分段建造与合拢工艺，控精度", "Plans block build and erection, controls accuracy"), ["船舶建造", "造船工艺", "分段合拢", "精度控制（船）"], {}),
    R("mfg-ship-coat", b("船舶焊接与涂装", "Marine Welding & Coating"), "mfg-ship", b("管船体焊接与涂装的工艺与验收", "Runs hull welding and coating to survey"), ["船舶焊接", "船体涂装", "船舶油漆", "焊接（船）"], {}),
    R("mfg-ship-survey", b("船检与验船师", "Ship Surveyor"), "mfg-ship", b("按船级社规范做检验与发证", "Inspects and certifies to class rules"), ["验船师", "船检", "船级社", "入级检验"], {}),
  ],
};

/* ---- 半导体 / 芯片 ---- */
const semiconductor: CatIndustry = {
  id: "semiconductor",
  name: b("半导体 / 芯片", "Semiconductor"),
  sector: "industry",
  gist: b("芯片设计、制造工艺与封测应用", "Chip design, fab process, packaging & test"),
  online: 1,
  mapId: "semiconductor",
  foldedInto: "telecom",
  families: [
    F("semi-design", b("芯片设计", "Chip Design"), b("数字、模拟、验证、版图、DFT 与架构", "Digital, analog, verification, layout, DFT, architecture")),
    F("semi-fab", b("制造 / 工艺", "Fab & Process"), b("晶圆工艺、器件、设备、良率与材料", "Wafer process, device, equipment, yield, materials")),
    F("semi-app", b("封测 / 应用", "Packaging, Test & FAE"), b("封装测试、产品工程、应用与销售", "Packaging/test, product engineering, FAE, sales")),
  ],
  roles: [
    R("semi-digital", b("数字 IC 设计", "Digital IC Design"), "semi-design", b("RTL 设计与前端", "RTL design and front-end"), ["数字ic", "rtl", "前端设计", "ic设计"], { hot: true, soc: "17-2061" }),
    R("semi-analog", b("模拟 IC 设计", "Analog IC Design"), "semi-design", b("模拟与射频电路设计", "Analog and RF circuit design"), ["模拟ic", "射频", "rfic", "电路设计"], { soc: "17-2072" }),
    R("semi-verify", b("验证工程师", "Design Verification"), "semi-design", b("芯片功能验证", "Functional verification"), ["ic验证", "dv", "验证"], { soc: "17-2061" }),
    R("semi-layout", b("版图设计", "Layout Engineer"), "semi-design", b("物理版图与后端", "Physical layout and back-end"), ["版图", "后端设计", "pr"], { soc: "17-2061" }),
    R("semi-dft", b("可测性设计（DFT）", "DFT Engineer"), "semi-design", b("可测性设计与 ATPG", "Design-for-test and ATPG"), ["dft", "可测性", "atpg"], { soc: "17-2061" }),
    R("semi-pd", b("物理设计（PR）", "Physical Design"), "semi-design", b("综合、布局布线与时序收敛", "Synthesis, PnR, timing closure"), ["物理设计", "pnr", "时序"], { soc: "17-2061" }),
    R("semi-arch", b("芯片架构师", "Chip Architect"), "semi-design", b("SoC 架构与规格定义", "SoC architecture and spec"), ["架构师", "soc架构", "芯片架构"], { track: "mgmt", soc: "17-2061" }),
    R("semi-process", b("工艺工程师", "Process Engineer"), "semi-fab", b("晶圆制造工艺", "Wafer fabrication process"), ["工艺工程师", "pie", "晶圆"], { soc: "17-2112" }),
    R("semi-device", b("器件与可靠性", "Device & Reliability"), "semi-fab", b("器件建模与可靠性", "Device modeling and reliability"), ["器件工程师", "可靠性"], { soc: "17-2199" }),
    R("semi-equip", b("设备工程师", "Equipment Engineer"), "semi-fab", b("晶圆厂设备维护与工艺", "Fab equipment maintenance and process"), ["设备工程师", "eqp", "机台"], { soc: "17-2112" }),
    R("semi-yield", b("良率工程师", "Yield Engineer"), "semi-fab", b("良率分析与改善", "Yield analysis and improvement"), ["良率", "yield", "ye"], { soc: "17-2112" }),
    R("semi-integration", b("工艺整合", "Process Integration"), "semi-fab", b("工艺整合与器件性能", "Process integration and device performance"), ["工艺整合", "pi", "整合"], { soc: "17-2112" }),
    R("semi-material", b("半导体材料", "Materials & Thin Film"), "semi-fab", b("半导体材料与薄膜工艺", "Semiconductor materials and thin film"), ["半导体材料", "薄膜", "靶材"], { soc: "17-2131" }),
    R("semi-test", b("封装测试", "Packaging & Test"), "semi-app", b("封装设计与测试", "Package design and test"), ["封测", "测试工程师", "封装"], { soc: "17-2061" }),
    R("semi-package", b("先进封装设计", "Advanced Packaging"), "semi-app", b("先进封装与 Chiplet", "Advanced packaging and chiplet"), ["先进封装", "chiplet", "2.5d", "3d封装"], { soc: "17-2141" }),
    R("semi-producteng", b("产品工程师", "Product Engineer"), "semi-app", b("量产导入与产品工程", "Production ramp and product engineering"), ["产品工程", "pe", "量产"], { soc: "17-2112" }),
    R("semi-fae", b("现场应用工程师（FAE）", "Field Application Engineer"), "semi-app", b("客户技术支持与选型", "Customer technical support"), ["fae", "应用工程师"], { soc: "17-2199" }),
    R("semi-sales", b("芯片销售", "Chip Sales & Marketing"), "semi-app", b("芯片销售、代理与市场", "Chip sales, distribution, marketing"), ["芯片销售", "半导体销售", "市场"], { soc: "41-4011" }),
  ],
};

/* ---- 汽车 / 智能网联 ---- */
const automotive: CatIndustry = {
  id: "automotive",
  name: b("汽车 / 智能网联", "Automotive"),
  sector: "industry",
  gist: b("智能驾驶与座舱、三电与整车、制造供应链", "ADAS/cockpit, powertrain, vehicle, manufacturing"),
  online: 1,
  mapId: "automotive",
  // 2026.07 按 07.14 拍板扩五轨：总览+整车研发制造挂已有 automotive 图；新能源
  // 三电/智能网联/汽车零部件三张新图见 ind-automotive-subs.ts。
  flowTracks: [
    { id: "automotive", label: b("总览", "Overview"), mapId: "automotive" },
    { id: "auto-ev", label: b("新能源 / 三电", "EV powertrain"), mapId: "auto-ev" },
    { id: "auto-adas", label: b("智能网联 / 自动驾驶", "ADAS"), mapId: "auto-adas" },
    { id: "auto-oem", label: b("整车研发制造", "Vehicle build"), mapId: "automotive" },
    { id: "auto-parts", label: b("汽车零部件", "Auto parts"), mapId: "auto-parts" },
  ],
  families: [
    F("auto-smart", b("智能网联 / 软件", "Intelligent & Software"), b("自动驾驶、座舱、数据、车规软件与安全", "Autonomy, cockpit, data, automotive software, safety")),
    F("auto-veh", b("三电 / 动力", "Powertrain & Battery"), b("电芯、电池、电驱电控、充电与热安全", "Cell, battery, e-drive, charging, thermal safety")),
    F("auto-body", b("整车 / 底盘车身", "Vehicle & Chassis"), b("整车集成、底盘、车身、NVH 与内外饰", "Vehicle integration, chassis, body, NVH, interior")),
    F("auto-mfg", b("制造 / 工艺", "Manufacturing"), b("冲压焊装涂装总装工艺与设备", "Stamping, welding, paint, assembly, tooling")),
    F("auto-scm", b("供应链 / 采购", "Supply Chain"), b("零部件采购、开发、成本与物流", "Parts sourcing, development, cost, logistics")),
    F("auto-quality", b("质量 / 项目", "Quality & Program"), b("定点、验证、质量、体系与试制", "Nomination, validation, quality, IATF, prototype")),
    F("auto-market", b("销售 / 售后", "Sales & Service"), b("整车销售、产品规划、售后与充电运营", "Vehicle sales, product planning, service, charging")),
    /* 2026.07.31 覆盖度审计补：原来这个行业只有工程侧，车企的软件产品与用户运营团队
       （车主应用、车机生态、直营门店、车主社区）无处安放。搜「OTA 运营」还会落到
       在线旅行社——车企说的 OTA 是整车软件升级，两个词同形不同义。 */
    F("auto-swbiz", b("软件产品与用户生态", "Software product & user ecosystem"), b("车主应用、车机生态、直营与社区", "Owner app, in-car ecosystem, direct sales, community")),
  ],
  roles: [
    // 智能网联 / 软件
    R("auto-ad", b("自动驾驶算法", "Autonomous Driving Algo"), "auto-smart", b("感知、规控与定位算法", "Perception, planning, localization"), ["自动驾驶", "感知", "规控", "slam", "adas"], { hot: true, emerging: true }),
    R("auto-cockpit", b("智能座舱软件", "Smart Cockpit Software"), "auto-smart", b("座舱系统与车机应用", "Cockpit systems and IVI apps"), ["智能座舱", "车机", "座舱软件", "车载"], { hot: true, soc: "15-1252" }),
    R("auto-embedded", b("汽车嵌入式", "Automotive Embedded"), "auto-smart", b("车规软件与域控 / MCU", "Automotive software, domain controller"), ["嵌入式", "车规", "域控", "autosar"], { soc: "17-2072" }),
    R("auto-calib", b("标定工程师", "Calibration Engineer"), "auto-smart", b("智驾与动力的整车标定", "ADAS and powertrain calibration"), ["标定", "calibration"], { soc: "17-2141" }),
    R("auto-data", b("智驾数据工程师", "AD Data Engineer"), "auto-smart", b("数据闭环采集、挖掘与管线", "Data-loop collection and mining"), ["数据闭环", "数据工程", "自动驾驶数据"], { hot: true, soc: "15-2051" }),
    R("auto-sim", b("仿真工程师", "Simulation Engineer"), "auto-smart", b("智驾仿真与场景库", "AD simulation and scenarios"), ["仿真", "场景", "simulation"], { soc: "17-2141" }),
    R("auto-adtest", b("智驾测试工程师", "AD Test Engineer"), "auto-smart", b("路测与接管分析", "Road test and disengagement analysis"), ["智驾测试", "路测", "接管"], { soc: "17-2112" }),
    R("auto-funcsafe", b("功能安全工程师", "Functional Safety Engineer"), "auto-smart", b("ISO 26262 功能安全与预期功能安全", "ISO 26262 functional safety and SOTIF"), ["功能安全", "iso26262", "sotif"], { soc: "17-2112" }),
    R("auto-cybersec", b("车载网络安全", "Vehicle Cybersecurity"), "auto-smart", b("车联网与整车信息安全", "Connected-vehicle and vehicle security"), ["车载安全", "车联网安全", "信息安全"], { soc: "15-1212" }),
    // 三电 / 动力
    R("auto-tri", b("三电工程师", "EV Powertrain Engineer"), "auto-veh", b("电池、电机与电控研发", "Battery, motor, control R&D"), ["三电", "电池", "电机", "电控", "bms"], { hot: true, soc: "17-2141" }),
    R("auto-cell", b("电芯研发工程师", "Cell R&D Engineer"), "auto-veh", b("电化学体系与电芯设计", "Cell chemistry and design"), ["电芯", "电化学", "锂电"], { soc: "17-2131" }),
    R("auto-bms", b("BMS 软件工程师", "BMS Software Engineer"), "auto-veh", b("电池管理与安全策略", "Battery management and safety"), ["bms", "电池管理"], { soc: "17-2072" }),
    R("auto-motor", b("电驱与电控工程师", "E-Drive Engineer"), "auto-veh", b("电机电控与逆变器", "Motor, inverter, control"), ["电驱", "电控", "电机控制"], { soc: "17-2072" }),
    R("auto-pack", b("电池 PACK 工程师", "Battery Pack Engineer"), "auto-veh", b("电池包结构与集成", "Battery-pack structure and integration"), ["电池包", "pack", "模组"], { soc: "17-2141" }),
    R("auto-charge", b("充电与 OBC 工程师", "Charging Engineer"), "auto-veh", b("车载充电与快充系统", "On-board charger and fast charging"), ["充电", "obc", "快充"], { soc: "17-2072" }),
    R("auto-battsafe", b("电池安全与热管理", "Battery Safety & Thermal"), "auto-veh", b("电池热失控与安全设计", "Thermal runaway and battery safety"), ["电池安全", "热失控", "热管理"], { soc: "17-2112" }),
    // 整车 / 底盘车身
    R("auto-vehicle", b("整车集成", "Vehicle Integration"), "auto-body", b("整车总布置与集成", "Vehicle packaging and integration"), ["整车工程师", "总布置", "整车集成"], { soc: "17-2141" }),
    R("auto-chassis", b("底盘工程师", "Chassis Engineer"), "auto-body", b("悬架、转向与制动", "Suspension, steering, braking"), ["底盘", "悬架", "制动"], { soc: "17-2141" }),
    R("auto-bodyeng", b("车身工程师", "Body Engineer"), "auto-body", b("车身结构与白车身", "Body structure and BIW"), ["车身", "白车身", "biw"], { soc: "17-2141" }),
    R("auto-nvh", b("NVH 工程师", "NVH Engineer"), "auto-body", b("噪声振动与声品质", "Noise, vibration, sound quality"), ["nvh", "噪声", "振动"], { soc: "17-2141" }),
    R("auto-interior", b("内外饰工程师", "Interior & Exterior"), "auto-body", b("内饰外饰设计与集成", "Interior and exterior design"), ["内饰", "外饰", "饰件"], { soc: "17-2141" }),
    R("auto-thermal", b("整车热管理", "Vehicle Thermal Mgmt"), "auto-body", b("整车热管理与空调系统", "Vehicle thermal and HVAC"), ["热管理", "空调", "冷却"], { soc: "17-2141" }),
    // 制造 / 工艺
    R("auto-mfg", b("制造工艺", "Manufacturing Process"), "auto-mfg", b("冲压焊装涂装总装工艺", "Stamping, welding, paint, assembly"), ["制造工艺", "工艺工程师", "总装"], { soc: "17-2112" }),
    R("auto-weld", b("焊装涂装工艺", "Welding & Paint Process"), "auto-mfg", b("焊装涂装线工艺与质量", "Welding and paint-line process"), ["焊装", "涂装", "工艺"], { soc: "17-2112" }),
    R("auto-stamp", b("冲压工艺", "Stamping Process"), "auto-mfg", b("冲压成形与模具工艺", "Stamping and die process"), ["冲压", "模具", "钣金"], { soc: "17-2112" }),
    R("auto-tooling", b("设备与工装工程师", "Equipment & Tooling"), "auto-mfg", b("产线设备与工装夹具", "Line equipment and fixtures"), ["设备", "工装", "夹具"], { soc: "17-2112" }),
    R("auto-prod", b("生产管理", "Production Manager"), "auto-mfg", b("整车 / 零部件排产与现场", "Vehicle/parts scheduling and floor"), ["生产管理", "车间主任", "制造经理"], { soc: "11-3051" }),
    // 供应链 / 采购
    R("auto-supply", b("汽车供应链", "Automotive Supply Chain"), "auto-scm", b("零部件供应与物料计划", "Parts supply and material planning"), ["供应链", "scm", "零部件"], { soc: "11-3071" }),
    R("auto-purchase", b("采购成本工程", "Purchasing & Cost"), "auto-scm", b("零部件采购与成本工程", "Parts purchasing and cost engineering"), ["采购", "成本工程", "cost"], { soc: "13-1023" }),
    R("auto-partdev", b("零部件开发", "Parts Development"), "auto-scm", b("零部件同步开发与定点", "Parts co-development and nomination"), ["零部件开发", "同步工程", "spe"], { soc: "17-2141" }),
    R("auto-logistics", b("汽车物流", "Automotive Logistics"), "auto-scm", b("入厂物流与整车物流", "Inbound and vehicle logistics"), ["汽车物流", "入厂物流", "整车物流"], { soc: "11-3071" }),
    // 质量 / 项目
    R("auto-pm", b("项目经理（定点）", "Program Manager"), "auto-quality", b("零部件定点项目管理", "Parts program management"), ["项目经理", "定点", "pm"], { soc: "13-1082" }),
    R("auto-sqe", b("供应商质量工程师", "Supplier Quality Engineer"), "auto-quality", b("APQP/PPAP 与供应商质量", "APQP/PPAP and supplier quality"), ["sqe", "供应商质量"], { hot: true, soc: "17-2112" }),
    R("auto-dv", b("试验验证工程师（DV）", "Validation Engineer"), "auto-quality", b("设计验证与耐久试验", "Design verification and durability"), ["dv", "试验", "耐久", "DV 工程师"], { soc: "17-2112" }),
    R("auto-qe", b("质量工程师", "Quality Engineer"), "auto-quality", b("过程质量与市场问题闭环", "Process quality and field issues"), ["质量工程师", "qe", "8d"], { soc: "17-2112" }),
    R("auto-iatf", b("质量体系 (IATF)", "Quality Systems"), "auto-quality", b("IATF 16949 体系与审核", "IATF 16949 systems and audit"), ["iatf", "体系", "质量体系"], { soc: "13-1041" }),
    R("auto-proto", b("试制工程师", "Prototype Engineer"), "auto-quality", b("样车试制与验证", "Prototype build and validation"), ["试制", "样车", "试装"], { soc: "17-2112" }),
    // 销售 / 售后
    R("auto-sales", b("汽车销售", "Vehicle Sales"), "auto-market", b("整车销售与渠道网络", "Vehicle sales and dealer network"), ["汽车销售", "渠道", "网络发展", "网络"], { soc: "41-4011" }),
    R("auto-product", b("产品规划", "Product Planning"), "auto-market", b("车型产品定义与规划", "Vehicle product definition and planning"), ["产品规划", "产品经理", "车型规划"], { soc: "11-2021" }),
    R("auto-aftersales", b("售后技术", "After-sales Technical"), "auto-market", b("售后技术支持与质量反馈", "After-sales support and field quality"), ["售后", "技术支持", "服务工程师"], { soc: "17-2141" }),
    R("auto-chargeops", b("充电运营", "Charging Network Ops"), "auto-market", b("充电桩网络建设与运营", "Charging network build and operations"), ["充电运营", "充电桩", "补能"], { emerging: true }),
    R("auto-usedcar", b("二手车与衍生业务", "Used Car & Aftermarket"), "auto-market", b("二手车、金融与衍生业务", "Used car, finance, aftermarket"), ["二手车", "汽车金融", "衍生"], { soc: "41-4011" }),
    // 软件产品与用户生态
    R("auto-sw-cockpitpm", b("智能座舱产品经理", "Smart Cockpit PM"), "auto-swbiz", b("定座舱交互、车机应用与语音场景", "Defines cockpit interaction, apps, voice scenarios"), ["座舱产品经理", "车机产品经理", "智能座舱产品", "车载产品经理", "hmi产品"], { hot: true }),
    R("auto-sw-app", b("车主应用产品经理", "Owner App PM"), "auto-swbiz", b("做车主手机应用的用车、补能与服务功能", "Builds owner-app control, charging, service features"), ["车主app产品", "车联网app产品", "用车产品经理", "app产品经理（车）"], {}),
    R("auto-sw-eco", b("车机应用生态运营", "In-car App Ecosystem"), "auto-swbiz", b("拉应用方上车、管适配与内容上架", "Onboards apps, manages adaptation and content"), ["车机生态", "车载应用生态", "生态运营（车）", "应用上车", "车载内容运营"], {}),
    R("auto-sw-ota", b("软件版本与 OTA 运营", "Software Release & OTA Ops"), "auto-swbiz", b("排定版本节奏、控灰度推送与升级成功率", "Plans releases, staged rollout, upgrade success"), ["ota运营", "整车ota", "软件版本管理", "升级运营", "灰度发布（车）"], {}),
    R("auto-sw-userops", b("车主用户运营", "Owner Engagement Ops"), "auto-swbiz", b("做车主活跃、权益与转介绍", "Grows owner engagement, perks, referrals"), ["车主运营", "用户运营（车企）", "车主权益", "老车主转介绍"], {}),
    R("auto-sw-community", b("车主社区运营", "Owner Community"), "auto-swbiz", b("运营车主社区的内容、活动与意见反馈", "Runs owner community content, events, feedback"), ["社区运营（车企）", "车友会", "车主社群", "内容社区运营（车）"], {}),
    R("auto-sw-direct", b("直营渠道运营", "Direct Retail Operations"), "auto-swbiz", b("管直营门店的客流、试驾与转化", "Runs store traffic, test drives, conversion"), ["直营运营", "直营门店运营", "门店运营（车企）", "商超店运营", "交付中心运营", "试驾运营"], {}),
    R("auto-sw-ecom", b("汽车电商运营", "Automotive E-commerce"), "auto-swbiz", b("做线上订车、选配与线索转化", "Runs online ordering, configuration, lead conversion"), ["线上销售运营", "订车运营", "选配运营", "线索运营（车）"], {}),
  ],
};

/* ---- 能源 / 电力 / 新能源 ---- */
const energy: CatIndustry = {
  id: "energy",
  name: b("能源 / 电力 / 新能源", "Energy & Power"),
  sector: "industry",
  gist: b("电力电网、新能源开发与工程运维", "Power/grid, renewables, engineering and O&M"),
  online: 1,
  mapId: "energy",
  // 2026.07 按 07.14 拍板扩九轨：总览挂新画的 energy-overview、电力能源挂已有
  // energy、风电挂光伏图;其余六张新图见 ind-energy-subs.ts。
  flowTracks: [
    { id: "energy-overview", label: b("总览", "Overview"), mapId: "energy-overview" },
    { id: "ne-solar", label: b("光伏", "Solar"), mapId: "ne-solar" },
    { id: "ne-storage", label: b("储能", "Storage"), mapId: "ne-storage" },
    { id: "ne-battery", label: b("动力电池", "Batteries"), mapId: "ne-battery" },
    { id: "ne-wind", label: b("风电", "Wind"), mapId: "ne-solar" },
    { id: "env-protect", label: b("环保", "Environmental"), mapId: "env-protect" },
    { id: "chem-ind", label: b("化工", "Chemicals"), mapId: "chem-ind" },
    { id: "egy-power-track", label: b("电力能源", "Power"), mapId: "energy" },
    { id: "petro", label: b("石油石化", "Oil & gas"), mapId: "petro" },
    /* 2026.08.03 覆盖度审计补进来的细分行业。它们还没画运转图，所以只给 catId：
       选中时目录换成这个子行业的岗位库，运转图开关不出现（见 atlas-explore）。 */
    { id: "mining", label: b("采矿与地质", "Mining & geology"), mapId: "mining", catId: "mining" },
    { id: "utilities-supply", label: b("燃气、供热与水务", "Gas, heat & water utilities"), mapId: "utilities-supply", catId: "utilities-supply" },
  ],
  families: [
    F("egy-power", b("电力 / 电网", "Power & Grid"), b("电气设计、输配电、继保、调度与交易", "Electrical design, T&D, protection, dispatch, trading")),
    F("egy-new", b("新能源", "Renewables"), b("光伏风电储能开发、设计、运营与电力电子", "Solar/wind/storage development, design, ops, power electronics")),
    F("egy-eng", b("工程 / 运维", "Engineering & O&M"), b("EPC、施工、调试、运维与安全", "EPC, install, commission, O&M, EHS")),
    F("egy-battery", b("动力电池", "Batteries"), b("材料、电芯、Pack、设备、测试与回收", "Materials, cells, packs, equipment, test, recycling")),
    F("egy-env", b("环保", "Environmental"), b("环评、治理工艺、固废、双碳与监测", "Assessment, treatment, solid waste, carbon, monitoring")),
    F("egy-chem", b("化工", "Chemicals"), b("化工研发、工艺、设备、安全与销售", "Chemical R&D, process, equipment, HSE, sales")),
    F("egy-petro", b("石油石化", "Oil & Gas"), b("勘探开发、钻采、炼化与储运", "Exploration, drilling, refining, storage & transport")),
    F("egy-market", b("能源销售 / 商务", "Energy Sales & Commercial"), b("售电、综合能源、碳交易与投资", "Power sales, integrated energy, carbon trading, investment")),
    /* 2026.07.31 覆盖度审计补：原来五个环保岗把「水、气、固」三条线压成一个「环保工艺与
       运营」，大气治理这条独立子行业零覆盖；化工族只有研产销白领五岗，漏掉了这个行业里
       人数最多的操作层。 */
    F("egy-air", b("大气与水务治理", "Air & water treatment"), b("脱硫脱硝、VOCs、除尘与水厂运营", "FGD, VOCs, dust, water plant operations")),
    F("egy-chemops", b("化工生产操作与仪电", "Chemical plant operations"), b("中控、外操、分析化验与仪表电气", "DCS, field ops, lab, instrumentation")),
  ],
  roles: [
    // 电力 / 电网
    R("egy-elec", b("电气工程师", "Electrical Engineer"), "egy-power", b("电气设计与电力系统", "Electrical design and power systems"), ["电气工程师", "电力系统"], { soc: "17-2071" }),
    R("egy-dispatch", b("电力调度", "Power Dispatch"), "egy-power", b("电网运行与调度", "Grid operation and dispatch"), ["电力调度", "电网运行"], { soc: "17-2071" }),
    R("egy-grid", b("并网工程师", "Grid Connection Engineer"), "egy-power", b("新能源并网与送出", "Renewable grid connection"), ["并网", "送出"], { soc: "17-2071" }),
    R("egy-transmission", b("输配电设计", "T&D Engineer"), "egy-power", b("输电、变电与配电设计", "Transmission, substation, distribution design"), ["输配电", "变电", "配电设计"], { soc: "17-2071" }),
    R("egy-relay", b("继电保护", "Relay Protection Engineer"), "egy-power", b("继电保护与自动化整定", "Relay protection and automation"), ["继电保护", "二次", "保护整定"], { soc: "17-2071" }),
    R("egy-trade", b("电力交易", "Power Trading"), "egy-power", b("电力市场交易与结算", "Power-market trading and settlement"), ["电力交易", "电力市场", "现货"], { soc: "13-2099" }),
    // 新能源
    R("egy-newdev", b("新能源开发", "Renewables Development"), "egy-new", b("光伏 / 风电项目开发", "Solar/wind project development"), ["新能源开发", "光伏", "风电", "项目开发"], { hot: true, soc: "11-9199" }),
    R("egy-pv", b("光伏系统设计", "PV System Engineer"), "egy-new", b("光伏系统设计与组件", "PV system design and modules"), ["光伏设计", "组件", "系统设计"], { soc: "17-2199" }),
    R("egy-storage", b("储能工程师", "Energy Storage Engineer"), "egy-new", b("储能系统设计与集成", "Storage system design and integration"), ["储能", "bms", "电化学"], { soc: "17-2199" }),
    R("egy-wind", b("风电工程师", "Wind Power Engineer"), "egy-new", b("风机、风场设计与运维", "Turbine, farm design and O&M"), ["风电", "风机", "风场"], { soc: "17-2199" }),
    R("egy-plantdesign", b("电站设计", "Plant Design Engineer"), "egy-new", b("发电站总体与电气设计", "Plant overall and electrical design"), ["电站设计", "总体设计"], { soc: "17-2071" }),
    R("egy-plantops", b("电站运营", "Plant Operations"), "egy-new", b("电站生产运营与发电量管理", "Plant operations and yield management"), ["电站运营", "场站", "生产运营"], { soc: "11-9199" }),
    R("egy-inverter", b("电力电子", "Power Electronics"), "egy-new", b("逆变器与变流器研发", "Inverter and converter R&D"), ["电力电子", "逆变器", "变流器"], { soc: "17-2072" }),
    // 工程 / 运维
    R("egy-epc", b("EPC 项目经理", "EPC Project Manager"), "egy-eng", b("电站 / 工程 EPC 建设", "Plant/project EPC construction"), ["epc", "工程项目经理"], { soc: "11-9021" }),
    R("egy-commission", b("调试工程师", "Commissioning Engineer"), "egy-eng", b("设备与系统并网调试", "Equipment and grid-tie commissioning"), ["调试", "并网调试", "启动"], { soc: "17-2071" }),
    R("egy-ehs", b("安全环保（EHS）", "EHS & Safety"), "egy-eng", b("安全、环保与健康", "Safety, environment, health"), ["ehs", "安全工程师", "环保"], { soc: "13-1041" }),
    // 动力电池
    R("egy-matbatt", b("电池材料工程师", "Battery Materials Engineer"), "egy-battery", b("正负极与电解液材料", "Cathode, anode, electrolyte"), ["电池材料", "正极", "负极"], { soc: "17-2131" }),
    R("egy-cell", b("电芯工艺工程师", "Cell Process Engineer"), "egy-battery", b("电芯工艺与制造", "Cell process and manufacturing"), ["电芯", "涂布", "卷绕"], { hot: true, soc: "17-2112" }),
    R("egy-pack", b("电池包与 BMS 工程师", "Pack & BMS Engineer"), "egy-battery", b("成组结构与电池管理", "Pack structure and BMS"), ["pack", "bms", "电池包"], { soc: "17-2072" }),
    R("egy-battequip", b("电池设备工程师", "Battery Equipment Engineer"), "egy-battery", b("电芯产线设备与工艺", "Cell-line equipment and process"), ["电池设备", "产线", "锂电设备"], { soc: "17-2112" }),
    R("egy-batttest", b("电池测试工程师", "Battery Test Engineer"), "egy-battery", b("电性能、安全与循环测试", "Electrical, safety, cycle testing"), ["电池测试", "电性能", "循环"], { soc: "17-2199" }),
    R("egy-recycle", b("电池回收", "Battery Recycling"), "egy-battery", b("退役电池回收与梯次利用", "Retired-battery recycling and reuse"), ["电池回收", "梯次利用", "再生"], { soc: "17-2081" }),
    // 环保
    R("egy-envassess", b("环评工程师", "Environmental Assessor"), "egy-env", b("环评与排放评估", "Impact and emission assessment"), ["环评", "环境影响评价"], { soc: "17-2081" }),
    R("egy-envproc", b("环保工艺与运营", "Treatment & Ops Engineer"), "egy-env", b("水气固治理工艺与运营", "Water/air/solid treatment and ops"), ["环保工艺", "水处理", "环保运营"], { soc: "17-2081" }),
    R("egy-solidwaste", b("固废危废处理", "Solid & Hazardous Waste"), "egy-env", b("固废危废处置与资源化", "Solid/hazardous waste treatment"), ["固废", "危废", "废弃物"], { soc: "17-2081" }),
    R("egy-carbon", b("碳管理", "Carbon Management"), "egy-env", b("碳核算、碳资产与双碳咨询", "Carbon accounting, assets, advisory"), ["双碳", "碳管理", "碳核算", "碳中和"], { emerging: true }),
    R("egy-monitor", b("环境监测", "Environmental Monitoring"), "egy-env", b("环境监测与在线监控", "Environmental monitoring and CEMS"), ["环境监测", "在线监测", "监测"], { soc: "19-4042" }),
    // 化工
    R("egy-chemrd", b("化工研发工程师", "Chemical R&D Engineer"), "egy-chem", b("配方与小试研发", "Formula and lab R&D"), ["化工研发", "配方"], { soc: "17-2041" }),
    R("egy-chemproc", b("化工工艺工程师", "Chemical Process Engineer"), "egy-chem", b("放大、生产与装置运行", "Scale-up, production, plant ops"), ["化工工艺", "工艺工程师", "装置"], { soc: "17-2041" }),
    R("egy-chemequip", b("化工设备工程师", "Chemical Equipment Engineer"), "egy-chem", b("静动设备与压力容器", "Static/rotating equipment, vessels"), ["化工设备", "压力容器", "静设备"], { soc: "17-2141" }),
    R("egy-chemhse", b("化工安全（HSE）", "Chemical HSE Engineer"), "egy-chem", b("化工过程安全与 HSE", "Process safety and HSE"), ["化工安全", "hse", "过程安全"], { soc: "13-1041" }),
    R("egy-chemsales", b("化工销售", "Chemical Sales"), "egy-chem", b("化工产品销售与技术服务", "Chemical product sales and support"), ["化工销售", "技术销售"], { soc: "41-4011" }),
    // 石油石化
    R("egy-petro", b("石油工程师", "Petroleum Engineer"), "egy-petro", b("勘探开发与油藏工程", "Exploration and reservoir engineering"), ["石油工程", "油藏", "油气", "油气工程师"], { soc: "17-2171" }),
    R("egy-refine", b("炼化工艺工程师", "Refining Process Engineer"), "egy-petro", b("炼油与化工加工", "Refining and processing"), ["炼化", "炼油", "石化"], { soc: "17-2041" }),
    R("egy-oilstore", b("油气储运", "Oil & Gas Storage & Transport"), "egy-petro", b("管道、储罐与油气储运", "Pipelines, tanks, storage & transport"), ["油气储运", "管道", "储罐"], { soc: "17-2171" }),
    // 能源销售 / 商务
    R("egy-sales", b("能源销售", "Energy Sales"), "egy-market", b("售电、售能与客户经营", "Power sales and accounts"), ["售电", "能源销售", "电力销售"], { soc: "41-4011" }),
    R("egy-integrated", b("综合能源服务", "Integrated Energy Services"), "egy-market", b("综合能源方案与用能服务", "Integrated energy solutions and services"), ["综合能源", "用能服务", "能源管理"], { soc: "11-9199" }),
    R("egy-carbontrade", b("碳交易", "Carbon Trading"), "egy-market", b("碳配额与碳资产交易", "Carbon allowance and asset trading"), ["碳交易", "carbon", "碳资产"], { emerging: true }),
    R("egy-invest", b("能源投资", "Energy Investment"), "egy-market", b("能源项目投资与并购", "Energy project investment and M&A"), ["能源投资", "项目投资", "投融资"], { track: "finance", soc: "13-2051" }),
    // 大气与水务治理
    R("egy-air-eng", b("大气治理工程师", "Air Pollution Control Engineer"), "egy-air", b("设计与调试废气治理设施，达标排放", "Designs and commissions flue-gas systems to spec"), ["大气治理", "废气治理", "环保工程师（大气）", "烟气治理"], {}),
    R("egy-air-fgd", b("脱硫脱硝", "FGD & DeNOx"), "egy-air", b("管脱硫脱硝装置的运行与药剂消耗", "Runs FGD/DeNOx units and reagent cost"), ["脱硫", "脱硝", "超低排放", "scr"], {}),
    R("egy-air-voc", b("VOCs 治理", "VOCs Control"), "egy-air", b("做有机废气收集与催化燃烧治理", "Collects and treats volatile organic emissions"), ["vocs", "有机废气", "催化燃烧", "rto"], {}),
    R("egy-air-dust", b("除尘与工业通风", "Dust & Ventilation"), "egy-air", b("设计除尘系统与车间通风", "Designs dust collection and plant ventilation"), ["除尘", "布袋除尘", "工业通风", "粉尘治理"], {}),
    R("egy-water-net", b("供排水管网工程师", "Water Network Engineer"), "egy-air", b("负责管网压力、漏损与改造工程", "Manages pressure, leakage, network upgrades"), ["管网工程师", "供水管网", "排水管网", "漏损控制"], {}),
    R("egy-water-mem", b("膜工艺工程师", "Membrane Process Engineer"), "egy-air", b("做反渗透与超滤系统的工艺与运维", "Designs and runs RO/UF systems"), ["膜工艺", "反渗透", "超滤", "中水回用"], {}),
    R("egy-env-soil", b("土壤与地下水修复", "Soil & Groundwater Remediation"), "egy-env", b("做场地调查、风险评估与修复施工", "Site investigation, risk assessment, remediation"), ["土壤修复", "场地调查", "地下水修复", "风险评估（场地）"], {}),
    R("egy-env-bid", b("环保工程投标", "Environmental Bid Engineer"), "egy-env", b("编环保工程标书、算方案与报价", "Prepares environmental bids and pricing"), ["环保投标", "技术标", "标书编制（环保）", "环保商务"], {}),
    R("egy-env-sales", b("环保设备销售", "Environmental Equipment Sales"), "egy-env", b("卖环保设备与治理方案给工业客户", "Sells equipment and treatment solutions"), ["环保销售", "环保设备销售", "水处理销售", "环保方案销售"], {}),
    R("egy-env-epc", b("环保工程项目经理", "Environmental EPC Manager"), "egy-env", b("管环保工程的设计、施工与调试交付", "Runs environmental EPC delivery"), ["环保项目经理", "环保epc", "工程项目经理（环保）", "调试负责人"], { track: "mgmt" }),
    // 化工生产操作与仪电
    R("egy-chemops-inst", b("化工仪表工程师", "Instrumentation Engineer"), "egy-chemops", b("管仪表、阀门与自控系统的维护与改造", "Maintains instruments, valves, control systems"), ["仪表工程师", "自动化仪表", "仪控", "dcs维护", "仪电"], {}),
    R("egy-chemops-elec", b("化工电气工程师", "Plant Electrical Engineer"), "egy-chemops", b("管高低压配电、电机与防爆用电安全", "Manages power distribution, motors, explosion-proof safety"), ["电气工程师（化工）", "配电", "电气维护", "防爆电气"], {}),
    R("egy-chem-coal", b("煤化工工艺", "Coal Chemical Process"), "egy-chem", b("做甲醇、合成氨、烯烃这类煤化工工艺", "Methanol, ammonia, olefins process work"), ["煤化工", "甲醇工艺", "合成氨", "气化工艺"], {}),
    R("egy-chem-fine", b("精细化工合成", "Fine Chemical Synthesis"), "egy-chem", b("做小批量高附加值产品的合成与放大", "Synthesis and scale-up of fine chemicals"), ["精细化工", "有机合成", "小试中试", "合成工艺"], {}),
    R("egy-chem-coating", b("涂料与胶粘剂研发", "Coatings & Adhesives R&D"), "egy-chem", b("配涂料、油墨与胶粘剂并解决施工问题", "Formulates coatings, inks, adhesives"), ["涂料研发", "胶粘剂", "油墨研发", "配方工程师（涂料）"], {}),
    R("egy-chem-surf", b("表面活性剂与日化原料", "Surfactants & HPC Ingredients"), "egy-chem", b("做表面活性剂与日化原料的配方与应用", "Formulates surfactants and personal-care ingredients"), ["表面活性剂", "日化原料", "洗涤剂配方", "应用工程师（日化）"], {}),
  ],
};

/* ---- 物流 / 供应链 ---- */
const logistics: CatIndustry = {
  id: "logistics",
  name: b("交通运输 / 物流", "Transport & Logistics"),
  sector: "industry",
  gist: b("仓储运输、供应链计划，以及民航、铁路与航运", "Warehousing, transport, planning, aviation, rail, shipping"),
  online: 1,
  mapId: "logistics",
  // 2026.07 按 07.14 拍板扩五轨：总览与仓储运营挂已有 logistics 图;物流科技平台/
  // 供应链管理/跨境物流三张新图见 ind-logistics-subs.ts。
  flowTracks: [
    { id: "logistics", label: b("总览", "Overview"), mapId: "logistics" },
    { id: "log-platform", label: b("物流科技平台", "Platform"), mapId: "log-platform" },
    { id: "log-scm", label: b("供应链管理", "Supply chain"), mapId: "log-scm" },
    { id: "log-crossborder", label: b("跨境物流", "Cross-border"), mapId: "log-crossborder" },
    { id: "log-warehouse-track", label: b("仓储运营", "Warehousing"), mapId: "logistics" },
    /* 2026.08.03 覆盖度审计补进来的细分行业。它们还没画运转图，所以只给 catId：
       选中时目录换成这个子行业的岗位库，运转图开关不出现（见 atlas-explore）。 */
    { id: "aviation", label: b("民航", "Civil aviation"), mapId: "aviation", catId: "aviation" },
    { id: "shipping", label: b("航运、港口与水运", "Shipping & ports"), mapId: "shipping", catId: "shipping" },
  ],
  families: [
    F("log-ops", b("仓储 / 运输运营", "Warehouse & Transport"), b("仓库作业、运输调度、冷链与海外仓", "Warehouse, dispatch, cold-chain, overseas hub")),
    F("log-scm", b("供应链计划", "Supply Planning"), b("需求预测、S&OP、库存、采购与分析", "Forecasting, S&OP, inventory, sourcing, analysis")),
    F("log-tech", b("物流科技 / 产品", "Logistics Tech"), b("供应链系统、调度算法、数据与自动化", "Supply-chain systems, routing, data, automation")),
    F("log-platform", b("平台 / 货运运营", "Platform & Freight Ops"), b("货主运力拓展、撮合与司机运营", "Shipper/carrier growth, matching, driver ops")),
    F("log-express", b("快递 / 快运", "Express & Parcel"), b("网点、分拨、末端与时效管理", "Networks, hubs, last-mile, on-time management")),
    F("log-freight", b("货代 / 国际货运", "Freight Forwarding"), b("报关、货代操作、海空运与订舱", "Customs, forwarding, ocean/air, booking")),
    F("log-comm", b("商务 / 客户", "Sales & Customer"), b("物流销售、方案设计、大客户与招投标", "Sales, solution design, KA, bidding")),
    /* 2026.07.31 覆盖度审计补：公路运输与客运、即时配送、邮政快递一线三片原来没有——
       这几片是这个行业里人数最多的那一层。 */
    F("log-line", b("运输一线与末端", "Line-haul & last mile"), b("道路运输、即时配送与快递末端", "Road transport, on-demand delivery, last mile")),
  ],
  roles: [
    // 仓储 / 运输运营
    R("log-warehouse", b("仓储运营", "Warehouse Operations"), "log-ops", b("仓库作业与库存管理", "Warehouse operations and inventory"), ["仓储", "仓库主管", "wms"], { soc: "11-3071" }),
    R("log-transport", b("运输调度", "Transport & Dispatch"), "log-ops", b("干线、配送与调度", "Line-haul, delivery, dispatch"), ["运输", "调度", "车队管理"], { soc: "13-1081" }),
    R("log-overseas", b("海外仓运营", "Overseas Warehouse Ops"), "log-ops", b("海外仓入库、分拨与本地协调", "Overseas inbound, sorting, coordination"), ["海外仓", "跨境仓储"], { soc: "11-3071" }),
    R("log-sorting", b("分拣与操作主管", "Sortation Supervisor"), "log-ops", b("分拣、装卸与现场操作", "Sortation, loading, floor operations"), ["分拣主管", "操作主管", "现场操作"], { soc: "53-1047" }),
    R("log-coldchain", b("冷链运营", "Cold-chain Operations"), "log-ops", b("冷链仓储与温控配送", "Cold-chain storage and temperature-controlled delivery"), ["冷链", "生鲜物流", "温控"], { soc: "11-3071" }),
    R("log-fleet", b("车队管理", "Fleet Manager"), "log-ops", b("自有车队调度与成本管理", "Fleet dispatch and cost management"), ["车队管理", "运力管理"], { soc: "11-3071" }),
    R("log-director", b("物流运营总监", "Logistics Director"), "log-ops", b("区域或全国物流运营负责人", "Regional or national logistics operations lead"), ["运营总监", "物流总监", "区域负责人"], { track: "mgmt", soc: "11-3071" }),
    // 供应链计划
    R("log-plan", b("供应链计划", "Supply Chain Planner"), "log-scm", b("需求预测与库存计划", "Demand forecasting and inventory"), ["供应链计划", "s&op", "计划"], { soc: "13-1081" }),
    R("log-som", b("S&OP 经理", "S&OP Manager"), "log-scm", b("产销协同与计划统筹", "Sales & operations planning"), ["s&op", "供应链经理", "计划经理"], { hot: true, soc: "11-3071" }),
    R("log-inventory", b("库存管理", "Inventory Manager"), "log-scm", b("库存周转、呆滞与补货", "Inventory turns, aging, replenishment"), ["库存管理", "库控", "补货"], { soc: "13-1081" }),
    R("log-sourcing", b("物流采购", "Sourcing & Procurement"), "log-scm", b("物流采购与供应商管理", "Logistics procurement and supplier management"), ["采购", "寻源", "供应商管理"], { soc: "13-1023" }),
    R("log-scmanalyst", b("供应链分析", "Supply Chain Analyst"), "log-scm", b("成本、时效与网络分析", "Cost, lead-time, network analysis"), ["供应链分析", "物流分析", "网络优化"], { soc: "13-1081" }),
    // 物流科技 / 产品
    R("log-pm", b("物流产品经理", "Logistics Product Manager"), "log-tech", b("供应链 / 物流系统产品", "Supply-chain/logistics systems"), ["物流产品", "供应链产品", "产品经理"], { hot: true }),
    R("log-algo", b("物流算法", "Logistics Algorithm"), "log-tech", b("路径优化与调度算法", "Routing and scheduling optimization"), ["物流算法", "路径优化", "运筹"], { soc: "15-2031" }),
    R("log-wms", b("系统实施 (WMS/TMS)", "WMS/TMS Implementation"), "log-tech", b("仓配运输系统实施与配置", "Warehouse/transport system rollout"), ["wms实施", "tms", "系统实施"], { soc: "15-1211" }),
    R("log-data", b("物流数据分析", "Logistics Data Analyst"), "log-tech", b("运营数据与看板分析", "Operations data and dashboards"), ["数据分析", "物流数据", "bi"], { soc: "15-2051" }),
    R("log-automation", b("智能仓自动化", "Warehouse Automation"), "log-tech", b("自动化设备、AGV 与智能仓规划", "Automation, AGV, smart-warehouse planning"), ["自动化", "agv", "智能仓", "智能物流"], { emerging: true }),
    // 平台 / 货运运营
    R("log-bd", b("货运商务拓展（BD）", "Freight BD"), "log-platform", b("货主拓展与货源经营", "Shipper growth and freight sourcing"), ["货运销售", "货主拓展", "平台bd", "货运 BD", "平台销售"], { soc: "41-4011" }),
    R("log-carrier", b("运力运营", "Carrier Operations"), "log-platform", b("司机与车队运营留存", "Driver and fleet ops, retention"), ["运力运营", "司机运营", "车队"], { soc: "11-3071" }),
    R("log-match", b("撮合与定价运营", "Matching & Pricing"), "log-platform", b("两侧撮合与运价运营", "Two-sided matching and freight pricing"), ["撮合运营", "定价运营", "交易运营"], { soc: "13-1111" }),
    R("log-driver", b("司机增长运营", "Driver Growth"), "log-platform", b("司机招募、激励与活跃", "Driver acquisition, incentives, activity"), ["司机增长", "司机运营", "众包"], { soc: "13-1081" }),
    // 快递 / 快运
    R("log-network", b("网点与加盟运营", "Network Operations"), "log-express", b("快递网点与加盟商运营", "Express outlets and franchisee ops"), ["网点运营", "加盟管理", "快递网点"], { soc: "11-3071" }),
    R("log-hub", b("分拨中心运营", "Sorting Hub Operations"), "log-express", b("转运中心分拨与产能", "Transfer-center sortation and capacity"), ["分拨中心", "转运中心", "枢纽运营"], { soc: "53-1047" }),
    R("log-terminal", b("末端与驿站运营", "Last-mile & Station"), "log-express", b("末端网格、驿站与代收", "Last-mile grid, stations, pickup points"), ["末端配送", "驿站", "快递员管理"], { soc: "43-5071" }),
    R("log-timeliness", b("时效质控", "Service Quality Manager"), "log-express", b("时效、破损与客诉质控", "On-time, damage, complaint control"), ["时效管理", "质控", "客诉", "质控管理"], { soc: "13-1081" }),
    // 货代 / 国际货运
    R("log-customs", b("关务报关", "Customs Broker"), "log-freight", b("报关、清关与贸易合规", "Customs clearance and trade compliance"), ["关务", "报关", "清关"], { soc: "13-1041" }),
    R("log-forwarder", b("货代操作", "Freight Forwarder"), "log-freight", b("国际货运代理与操作", "International freight forwarding ops"), ["货代", "国际货代", "operation"], { soc: "43-5011" }),
    R("log-oceanair", b("海空运操作", "Ocean & Air Ops"), "log-freight", b("海运空运订舱与操作", "Ocean/air booking and operations"), ["海运操作", "空运操作", "船代", "海运"], { soc: "43-5011" }),
    R("log-booking", b("订舱单证", "Booking & Documentation"), "log-freight", b("订舱、制单与单证审核", "Booking, documentation, checking"), ["订舱", "单证", "制单"], { soc: "43-5011" }),
    // 商务 / 客户
    R("log-sales", b("物流销售", "Logistics Sales"), "log-comm", b("物流方案销售与大客户", "Logistics sales and key accounts"), ["物流销售", "大客户", "ka销售"], { soc: "41-4011" }),
    R("log-solution", b("解决方案设计", "Solution Designer"), "log-comm", b("供应链方案设计与投标支持", "Supply-chain solution design and bid support"), ["解决方案", "方案设计", "售前"], { soc: "13-1081" }),
    R("log-ka", b("大客户运营（KA）", "Key Account Operations"), "log-comm", b("大客户履约与关系运营", "Key-account fulfillment and relationship"), ["客户运营", "ka运营", "客户经理", "customer ops"], { soc: "41-4011" }),
    R("log-bid", b("招投标", "Bid & Tender"), "log-comm", b("物流招投标与商务合约", "Logistics tenders and commercial contracts"), ["招投标", "投标", "商务"], { soc: "13-1023" }),
    // 运输一线与末端
    R("log-line-danger", b("危险品运输管理", "Dangerous Goods Transport"), "log-line", b("管危运资质、押运与应急预案", "Manages permits, escorts, emergency plans"), ["危险品运输", "危运管理", "危化品物流", "押运管理"], {}),
    R("log-line-bus", b("道路客运运营", "Intercity Bus Operations"), "log-line", b("排班线路与车辆，管客座率与安全", "Schedules routes and buses, load factor, safety"), ["客运运营", "班线管理", "长途客运", "汽车站运营"], {}),
    R("log-line-driver", b("驾驶员管理与运输安全", "Driver & Safety Management"), "log-line", b("管司机资质、行为与事故预防", "Manages driver qualification, behavior, prevention"), ["驾驶员管理", "运输安全", "车队管理", "安全员（运输）"], {}),
    R("log-line-ride", b("网约车与出租车运营", "Ride-hailing Operations"), "log-line", b("管运力供给、合规与司机激励", "Manages supply, compliance, driver incentives"), ["网约车运营", "出租车运营", "运力运营", "司机运营"], {}),
    R("log-line-instant", b("同城即时配送运营", "On-demand Delivery Operations"), "log-line", b("盯单量与运力匹配，控超时与取消", "Balances orders and couriers, controls delays"), ["即时配送", "同城配送", "履约运营", "外卖配送运营"], {}),
    R("log-line-rider", b("骑手运营", "Courier Fleet Operations"), "log-line", b("招募与留存骑手，管排班与奖惩", "Recruits and retains couriers, shifts, incentives"), ["骑手运营", "运力招募", "众包运营", "骑手管理"], {}),
    R("log-line-station", b("配送站站长", "Delivery Station Manager"), "log-line", b("管站点人效、时效与客诉", "Runs station productivity, timeliness, complaints"), ["站长", "站点长", "配送站长", "网点负责人"], { track: "mgmt" }),
    R("log-line-dispatch", b("履约调度", "Fulfillment Dispatcher"), "log-line", b("实时派单与调度，处理异常订单", "Real-time dispatch and exception handling"), ["调度员", "履约调度", "派单调度", "运单调度"], {}),
    R("log-line-post", b("邮政投递", "Postal Delivery"), "log-line", b("投递邮件与包裹，管投递时限", "Delivers mail and parcels within service windows"), ["邮政投递", "邮递员", "投递员", "邮政营业"], {}),
    R("log-line-pickup", b("揽收与收派", "Pickup & Delivery Courier"), "log-line", b("上门揽收与派送，管签收与回单", "Picks up and delivers, manages proof of delivery"), ["快递员", "收派员", "揽收", "快递收派"], {}),
    R("log-line-sorter", b("分拣操作", "Parcel Sorter"), "log-line", b("在分拣场按流向分拣包裹", "Sorts parcels by destination in the hub"), ["分拣员", "分拣操作", "场地操作", "装卸分拣"], {}),
    R("log-line-cs", b("快递客服", "Courier Customer Service"), "log-line", b("处理查件、丢损与赔付", "Handles tracking, loss, compensation"), ["快递客服", "查件客服", "理赔客服（快递）", "客服（物流）"], {}),
  ],
};

/* ---- 建筑 / 房地产 ---- */
const construction: CatIndustry = {
  id: "construction",
  name: b("建筑 / 房地产", "Construction & Real Estate"),
  sector: "industry",
  gist: b("设计工程、造价招采、房地产开发与物业", "Design/engineering, cost/procurement, development"),
  online: 1,
  mapId: "construction",
  // 2026.07 按 07.14 拍板扩七轨：总览与建筑工程挂已有 construction 图;其余五张
  // 新图见 ind-construction-subs.ts。
  flowTracks: [
    { id: "construction", label: b("总览", "Overview"), mapId: "construction" },
    { id: "re-develop", label: b("房地产开发", "Development"), mapId: "re-develop" },
    { id: "arch-design", label: b("建筑设计", "Architecture"), mapId: "arch-design" },
    { id: "bld-eng-track", label: b("建筑工程", "Construction"), mapId: "construction" },
    { id: "mep-eng", label: b("机电工程", "MEP"), mapId: "mep-eng" },
    { id: "cost-consult", label: b("工程咨询 / 造价", "Cost consulting"), mapId: "cost-consult" },
    { id: "comm-re", label: b("商业地产", "Commercial RE"), mapId: "comm-re" },
    /* 2026.08.03 覆盖度审计补进来的细分行业。它们还没画运转图，所以只给 catId：
       选中时目录换成这个子行业的岗位库，运转图开关不出现（见 atlas-explore）。 */
  ],
  families: [
    F("bld-eng", b("建筑 / 结构设计", "Architecture & Structure"), b("建筑、结构、施工图、景观室内与幕墙设计", "Architecture, structure, drawings, landscape, interior, facade")),
    F("bld-construct", b("施工 / 项目管理", "Construction & PM"), b("现场施工、项目管理、安全与质检测量", "Site construction, PM, safety, QA, survey")),
    F("bld-cost", b("造价 / 招采 / 监理", "Cost, Procurement & Supervision"), b("预算结算、招标采购、合约与监理", "Budget, procurement, contracts, supervision")),
    F("bld-mep", b("机电工程", "MEP"), b("机电设计、暖通给排水电气与安装", "MEP design, HVAC, plumbing, electrical, install")),
    F("bld-re", b("房地产开发 / 物业", "Development & Property"), b("投拓、报建、营销、成本、工程管理与物业", "Land, permits, marketing, cost, dev management, property")),
    F("bld-commercial", b("商业地产", "Commercial RE"), b("招商、商业运营、资管与投资", "Leasing, mall ops, asset management, investment")),
    F("bld-green", b("绿建 / 工程咨询", "Green Building & Advisory"), b("绿建、岩土、市政基建与工程咨询", "Green building, geotech, infrastructure, advisory")),
    /* 2026.07.31 覆盖度审计补：市政与交通基建原来只有一个笼统的「市政基建工程」；
       房产中介、物业服务与家装整片零覆盖（物业经理、二手房经纪、家装设计师全搜不到）。 */
    F("bld-infra", b("市政与交通基建", "Municipal & transport infrastructure"), b("道路、桥梁、隧道与管网", "Roads, bridges, tunnels, networks")),
    F("bld-svc", b("物业与房产服务", "Property & real-estate services"), b("物业管理、经纪与家装", "Property management, brokerage, home renovation")),
  ],
  roles: [
    // 建筑 / 结构设计
    R("bld-arch", b("建筑设计师", "Architect"), "bld-eng", b("方案与施工图设计", "Concept and construction drawings"), ["建筑设计", "方案设计"], { soc: "17-1011" }),
    R("bld-struct", b("结构工程师", "Structural Engineer"), "bld-eng", b("结构计算与设计", "Structural calculation and design"), ["结构工程师", "结构设计"], { soc: "17-2051" }),
    R("bld-bim", b("BIM 工程师", "BIM Engineer"), "bld-eng", b("建模与碰撞检查", "Modeling and clash detection"), ["bim", "建模"], { soc: "17-3011" }),
    R("bld-drawing", b("施工图设计师", "Drafting & Detailing"), "bld-eng", b("施工图深化与出图", "Construction drawing detailing"), ["施工图", "制图", "深化设计"], { soc: "17-3011" }),
    R("bld-landscape", b("景观设计师", "Landscape Architect"), "bld-eng", b("景观与园林规划设计", "Landscape and site design"), ["景观设计", "园林设计"], { soc: "17-1012" }),
    R("bld-interior", b("室内设计师", "Interior Designer"), "bld-eng", b("室内空间与精装设计", "Interior and fit-out design"), ["室内设计", "精装", "软装"], { soc: "27-1025" }),
    R("bld-facade", b("幕墙工程师", "Facade Engineer"), "bld-eng", b("幕墙系统设计与深化", "Curtain-wall system design"), ["幕墙", "幕墙设计", "外立面"], { soc: "17-2051" }),
    // 施工 / 项目管理
    R("bld-pm", b("施工项目管理", "Construction PM"), "bld-construct", b("现场施工与项目管理", "Site construction and PM"), ["施工员", "项目经理", "土建"], { soc: "11-9021" }),
    R("bld-civil", b("土建工程师", "Civil Works Engineer"), "bld-construct", b("土建施工技术与现场", "Civil works technique and site"), ["土建工程师", "现场工程师"], { soc: "17-2051" }),
    R("bld-chiefeng", b("项目总工", "Chief Project Engineer"), "bld-construct", b("项目技术总负责与方案", "Project technical lead"), ["总工", "技术负责人"], { track: "mgmt", soc: "11-9021" }),
    R("bld-safety", b("安全员", "Site Safety Officer"), "bld-construct", b("现场安全管理与文明施工", "Site safety and compliance"), ["安全员", "安全工程师", "ehs", "安全管理"], { soc: "13-1041" }),
    // 造价 / 招采 / 监理
    R("bld-cost", b("造价工程师", "Cost Engineer"), "bld-cost", b("预算、结算与成本", "Budget, settlement, cost"), ["造价", "预算员", "成本"], { soc: "13-1051" }),
    R("bld-settle", b("工程结算", "Settlement & Audit"), "bld-cost", b("工程结算与造价审核", "Settlement and cost audit"), ["结算", "造价审核", "工程审计", "审计"], { soc: "13-1051" }),
    R("bld-procure", b("招采", "Procurement & Tendering"), "bld-cost", b("招标采购与合约", "Tendering, procurement, contracts"), ["招采", "招标", "合约"], { soc: "13-1023" }),
    R("bld-contract", b("合约管理", "Contract Manager"), "bld-cost", b("合约、变更与索赔管理", "Contracts, variations, claims"), ["合约管理", "商务经理", "合同"], { soc: "13-1041" }),
    R("bld-supervisor", b("监理工程师", "Supervision Engineer"), "bld-cost", b("现场质量与进度监理", "Site quality and progress supervision"), ["监理", "监理工程师"], { soc: "47-4011" }),
    // 机电工程
    R("bld-mepdesign", b("机电设计师", "MEP Designer"), "bld-mep", b("机电系统总体设计", "Overall MEP system design"), ["机电设计", "机电"], { soc: "17-2199" }),
    R("bld-hvac", b("暖通工程师", "HVAC Engineer"), "bld-mep", b("暖通空调系统设计", "HVAC system design"), ["暖通", "空调", "hvac"], { soc: "17-2141" }),
    R("bld-plumbing", b("给排水工程师", "Plumbing Engineer"), "bld-mep", b("给排水与消防水系统", "Plumbing and fire-water systems"), ["给排水", "水暖"], { soc: "17-2051" }),
    R("bld-elec", b("建筑电气", "Building Electrical"), "bld-mep", b("强电、弱电与智能化", "Power, low-voltage, intelligent systems"), ["建筑电气", "弱电", "智能化"], { soc: "17-2071" }),
    // 房地产开发 / 物业
    R("bld-dev", b("房地产投拓", "Real Estate Development"), "bld-re", b("拿地、开发与投资拓展", "Land, development, investment"), ["投拓", "房地产开发", "投资拓展"], { hot: true, soc: "11-9141" }),
    R("bld-report", b("开发报建", "Development & Permits"), "bld-re", b("报建、证照与开发管理", "Permits and development management"), ["报建", "开发经理"], { soc: "13-1041" }),
    R("bld-designmgr", b("设计管理", "Design Manager (Owner)"), "bld-re", b("甲方设计管理与统筹", "Owner-side design management"), ["设计管理", "甲方设计"], { soc: "11-9041" }),
    R("bld-engmgr", b("工程管理 (甲方)", "Owner Project Management"), "bld-re", b("甲方工程与进度质量管理", "Owner-side project management"), ["工程管理", "甲方工程", "项目管理"], { soc: "11-9021" }),
    R("bld-recost", b("地产成本", "Development Cost Manager"), "bld-re", b("开发项目成本与合约", "Development cost and contracts"), ["地产成本", "成本经理"], { soc: "13-1051" }),
    R("bld-marketing", b("地产营销策划", "Real Estate Marketing"), "bld-re", b("营销策划与销售去化", "Marketing and sales absorption"), ["地产营销", "策划", "销售"], { soc: "11-2021" }),
    R("bld-crm", b("客户关系与交付", "Customer & Handover"), "bld-re", b("客户关系与交付满意度", "Customer relations and handover"), ["客户关系", "交付", "客服"], { soc: "41-9021" }),
    R("bld-property", b("物业运营", "Property Operations"), "bld-re", b("物业与设施运营", "Property and facilities operations"), ["物业管理", "设施管理", "资产运营"], { soc: "11-9141" }),
    // 商业地产
    R("bld-leasing", b("招商经理", "Leasing Manager"), "bld-commercial", b("品牌招商与业态组合", "Tenant leasing and mix"), ["招商", "招商经理"], { hot: true, soc: "41-9022" }),
    R("bld-cplan", b("商业策划", "Commercial Planning"), "bld-commercial", b("商业定位、业态与开业策划", "Positioning, mix, opening planning"), ["商业策划", "商业定位"], { soc: "11-2021" }),
    R("bld-cdesign", b("商业设计", "Commercial Design"), "bld-commercial", b("商业空间与动线设计", "Commercial space and flow design"), ["商业设计", "空间设计", "动线"], { soc: "27-1025" }),
    R("bld-mall", b("商业运营", "Mall Operations"), "bld-commercial", b("购物中心运营与商户管理", "Mall operations and tenant management"), ["商业运营", "购物中心", "运营经理"], { soc: "11-9141" }),
    R("bld-asset", b("资产管理", "Asset Manager"), "bld-commercial", b("持有物业经营与增值", "Held-asset operations and value"), ["资产管理", "资管"], { soc: "11-9141" }),
    R("bld-reit", b("地产投资（REITs）", "Real Estate Investment & REITs"), "bld-commercial", b("地产投资、基金与 REITs", "RE investment, funds, REITs"), ["地产投资", "reits", "地产基金", "re investment"], { track: "finance", soc: "13-2051" }),
    // 绿建 / 工程咨询
    R("bld-green", b("绿建咨询", "Green Building Consultant"), "bld-green", b("绿建、节能与 LEED 咨询", "Green building, energy, LEED advisory"), ["绿建", "leed", "节能咨询"], { soc: "17-2081" }),
    R("bld-geotech", b("岩土工程师", "Geotechnical Engineer"), "bld-green", b("岩土勘察与基础设计", "Geotechnical survey and foundation"), ["岩土", "地质", "勘察"], { soc: "17-2051" }),
    R("bld-infra", b("市政基建工程", "Municipal & Infrastructure"), "bld-green", b("道路桥梁与市政基础设施", "Roads, bridges, municipal infrastructure"), ["市政", "基建", "路桥"], { soc: "17-2051" }),
    R("bld-consult", b("工程咨询", "Engineering Consultant"), "bld-green", b("可研、评估与全过程工程咨询", "Feasibility, appraisal, project advisory"), ["工程咨询", "可研", "全过程咨询"], { soc: "11-9021" }),
    // 市政与交通基建
    R("bld-infra-road", b("道路工程师", "Highway Engineer"), "bld-infra", b("做路线与路基路面设计，管施工技术", "Alignment, subgrade and pavement design"), ["道路工程", "公路设计", "路桥工程师", "市政道路"], {}),
    R("bld-infra-bridge", b("桥梁工程师", "Bridge Engineer"), "bld-infra", b("做桥梁结构设计与施工技术方案", "Bridge structural design and construction methods"), ["桥梁工程", "桥梁设计", "路桥设计", "桥隧"], {}),
    R("bld-infra-tunnel", b("隧道与盾构工程师", "Tunnel & TBM Engineer"), "bld-infra", b("做隧道设计与盾构掘进施工管理", "Tunnel design and TBM construction management"), ["隧道工程", "盾构", "地下工程", "暗挖"], {}),
    R("bld-infra-pipe", b("市政管网工程师", "Municipal Pipeline Engineer"), "bld-infra", b("做给排水与燃气热力管网的设计施工", "Water, gas, heating network design and build"), ["市政管网", "给排水工程师", "管道工程", "综合管廊"], {}),
    R("bld-infra-rail", b("轨道交通土建设计", "Rail Civil Design"), "bld-infra", b("做车站与区间的土建结构设计", "Station and running-tunnel civil design"), ["轨道交通设计", "地铁土建", "车站结构", "轨道工程设计"], {}),
    // 物业与房产服务
    R("bld-svc-pm", b("物业经理", "Property Manager"), "bld-svc", b("管项目的收费率、投诉与团队", "Owns collection rate, complaints, team"), ["物业经理", "物业项目经理", "物业管理", "项目经理（物业）"], { track: "mgmt" }),
    R("bld-svc-facility", b("设施与设备工程师", "Facility Engineer"), "bld-svc", b("管电梯、空调、消防等设备的运行维保", "Runs elevator, HVAC, fire-safety maintenance"), ["设施工程师", "物业工程师", "机电维保", "设备主管", "fm"], {}),
    R("bld-svc-agent", b("房产经纪人", "Real Estate Agent"), "bld-svc", b("带看与撮合成交，维护房源与客源", "Shows, matches, and closes deals"), ["房产中介", "房产经纪人", "置业顾问（二手）", "经纪人", "房地产经纪"], { hot: true }),
    R("bld-svc-second", b("二手房业务经理", "Resale Business Manager"), "bld-svc", b("管门店成交、佣金与经纪人培养", "Runs store GMV, commission, agent development"), ["二手房经纪", "店长（中介）", "区域经理（中介）", "二手房业务"], { track: "mgmt" }),
    R("bld-svc-newsale", b("新房代理销售", "New Home Sales Agent"), "bld-svc", b("在售楼处做接待、算价与逼定", "Reception, pricing, closing at the sales centre"), ["新房销售", "置业顾问", "售楼", "分销代理"], {}),
    R("bld-svc-interior", b("家装设计师", "Home Interior Designer"), "bld-svc", b("量房出方案与报价，跟到施工落地", "Measures, designs, quotes, follows the build"), ["家装设计师", "室内设计师（家装）", "全案设计师", "整装设计师", "设计师（装修）"], { hot: true }),
    R("bld-svc-soft", b("软装设计师", "Soft Furnishing Designer"), "bld-svc", b("做家具、布艺与陈设的搭配方案", "Selects furniture, textiles, styling"), ["软装设计师", "陈设设计", "配饰设计", "软装搭配"], {}),
    R("bld-svc-renovpm", b("装修项目经理", "Renovation Project Manager"), "bld-svc", b("管工地进度、工人与验收节点", "Runs site schedule, trades, inspections"), ["装修项目经理", "工程管理（家装）", "施工管理（装修）", "项目经理（家装）"], { track: "mgmt" }),
  ],
};

/* ---- 保险 ---- */
const insurance: CatIndustry = {
  id: "insurance",
  name: b("保险", "Insurance"),
  sector: "finance",
  gist: b("精算产品、核保理赔与渠道、保险科技", "Actuarial/product, underwriting/claims, distribution, insurtech"),
  online: 1,
  mapId: "insurance",
  foldedInto: "finance",
  families: [
    F("ins-actuarial", b("精算 / 产品", "Actuarial & Product"), b("定价、准备金与产品开发", "Pricing, reserving, product")),
    F("ins-uw", b("核保 / 理赔", "Underwriting & Claims"), b("风险评估、承保与理赔", "Risk assessment, underwriting, claims")),
    F("ins-channel", b("渠道 / 保险科技", "Distribution & Insurtech"), b("渠道销售与保险科技", "Distribution and insurtech")),
    /* 2026.07.31 覆盖度审计补：健康险与康养这一片零覆盖，而它是保险公司当前扩张最快
       的方向（医疗网络、养老社区、控费）。 */
    F("ins-health", b("健康险与康养", "Health insurance & senior living"), b("医疗健康险、养老社区与控费", "Health products, senior living, cost control")),
  ],
  roles: [
    R("ins-actuary", b("精算师", "Actuary"), "ins-actuarial", b("定价、准备金与产品精算", "Pricing, reserving, product actuarial"), ["精算", "actuary", "定价精算"], { hot: true }),
    R("ins-product", b("保险产品开发", "Insurance Product"), "ins-actuarial", b("保险产品设计与报备", "Product design and filing"), ["保险产品", "产品开发"], {}),
    R("ins-uw", b("核保", "Underwriting"), "ins-uw", b("风险评估与承保", "Risk assessment and underwriting"), ["核保", "underwriting"], {}),
    R("ins-claim", b("理赔核赔", "Claims"), "ins-uw", b("理赔审核与查勘调查", "Claims review and investigation"), ["理赔", "核赔", "查勘"], {}),
    R("ins-broker", b("保险经纪", "Insurance Broker"), "ins-channel", b("渠道销售与顾问", "Distribution sales and advisory"), ["保险经纪", "代理人", "顾问", "代理", "agent"], {}),
    R("ins-tech", b("保险科技", "Insurtech"), "ins-channel", b("保险 IT、数据与产品", "Insurance IT, data, product"), ["保险科技", "insurtech", "it"], { hot: true }),
    R("ins-reserve", b("评估精算", "Reserving Actuary"), "ins-actuarial", b("准备金评估与偿付能力", "Reserving and solvency"), ["准备金", "评估精算", "偿付能力"], { soc: "15-2011" }),
    R("ins-reinsurance", b("再保险", "Reinsurance"), "ins-actuarial", b("再保安排与分出分入", "Reinsurance placement"), ["再保险", "分保", "reinsurance"], { soc: "13-2053" }),
    R("ins-invest", b("保险资管", "Insurance Asset Management"), "ins-actuarial", b("保险资金投资与配置", "Insurance fund investment"), ["保险资管", "投资", "资产配置"], { track: "finance", soc: "13-2051" }),
    R("ins-survey", b("查勘定损", "Loss Adjuster"), "ins-uw", b("现场查勘与损失核定", "Field survey and loss assessment"), ["查勘", "定损", "公估"], { soc: "13-1032" }),
    R("ins-medical", b("健康险核保", "Health Insurance UW"), "ins-uw", b("健康险核保与医疗风控", "Health underwriting and medical review"), ["健康险", "医核", "医疗风控"], { soc: "13-1031" }),
    R("ins-antifraud", b("理赔反欺诈", "Claims Anti-fraud"), "ins-uw", b("理赔调查与反欺诈", "Claims investigation and anti-fraud"), ["反欺诈", "理赔调查", "核赔"], { soc: "13-2099" }),
    R("ins-bancass", b("银保与团险", "Bancassurance & Group"), "ins-channel", b("银保、团险与经代渠道", "Bancassurance, group, broker channels"), ["银保", "团险", "经代"], { soc: "41-3021" }),
    R("ins-agentmgmt", b("代理人管理", "Agency Management"), "ins-channel", b("代理人队伍管理与培训", "Agent force management and training"), ["组训", "代理人管理", "增员"], { soc: "11-2022" }),
    R("ins-ops", b("保单运营", "Policy Operations"), "ins-channel", b("承保理赔运营与保全客服", "Policy admin, service, endorsements"), ["保单运营", "保全", "保险客服", "客服"], { soc: "43-9041" }),
    R("ins-marketing", b("保险市场", "Insurance Marketing"), "ins-channel", b("保险品牌营销与获客", "Insurance brand marketing and acquisition"), ["保险市场", "品牌", "营销"], { soc: "11-2021" }),
    // 健康险与康养
    R("ins-health-prod", b("医疗健康险产品", "Health Insurance Product"), "ins-health", b("设计医疗险责任与费率，做报备", "Designs coverage and rates, handles filings"), ["健康险产品", "医疗险产品", "百万医疗", "重疾险产品"], {}),
    R("ins-health-network", b("医疗网络与直付", "Medical Network & Direct Billing"), "ins-health", b("谈医院合作与直付结算通道", "Builds hospital networks and direct billing"), ["医疗网络", "直付", "医院合作（保险）", "网络管理（健康险）"], {}),
    R("ins-health-cost", b("健康险控费", "Health Claims Cost Control"), "ins-health", b("查过度医疗与欺诈，控赔付率", "Audits over-treatment and fraud, controls loss ratio"), ["健康险控费", "医疗审核", "赔付控制", "医保控费"], {}),
    R("ins-health-mgmt", b("健康管理服务", "Health Management Services"), "ins-health", b("给客户做体检、慢病与就医协助服务", "Delivers checkup, chronic care, care navigation"), ["健康管理（保险）", "增值服务（健康险）", "就医协助", "慢病管理"], {}),
    R("ins-health-senior", b("养老社区运营", "Senior Living Operations"), "ins-health", b("管保险系养老社区的入住、服务与收益", "Runs occupancy, services, returns"), ["养老社区运营", "康养社区", "养老项目运营", "持续照料社区"], { track: "mgmt" }),
    R("ins-health-annuity", b("养老金与年金", "Pension & Annuity"), "ins-health", b("做年金与个人养老金产品的设计与销售支持", "Designs and supports annuity and pension products"), ["年金产品", "养老金", "个人养老金", "企业年金"], {}),
  ],
};

/* ---- 农业 / 食品 ---- */
const agriculture: CatIndustry = {
  id: "agriculture",
  name: b("农业 / 食品", "Agriculture & Food"),
  sector: "industry",
  gist: b("种植养殖、农业科技、食品研发与质量", "Farming, agri-tech, food R&D and quality"),
  online: 1,
  mapId: "agriculture",
  foldedInto: "public",
  families: [
    F("agr-farm", b("种植 / 养殖", "Farming"), b("种植技术与畜禽水产养殖", "Crop and livestock/aquaculture")),
    F("agr-tech", b("农业科技", "Agri-tech"), b("智慧农业与数字农业", "Smart and digital agriculture")),
    F("agr-food", b("食品 / 质量", "Food & Quality"), b("食品研发、质量与供应链", "Food R&D, quality, supply chain")),
    /* 2026.07.31 覆盖度审计补：牧原、温氏、新希望、海大是农林类院校最大的雇主群，
       而饲料与动物营养、畜禽水产生产一线两片原来完全没有。 */
    F("agr-feed", b("饲料与动物营养", "Feed & animal nutrition"), b("配方研发、技术服务与饲料销售", "Formulation, technical service, feed sales")),
    F("agr-livestock", b("畜禽与水产生产", "Livestock & aquaculture"), b("场区管理、养殖技术与动保", "Farm management, husbandry, animal health")),
  ],
  roles: [
    R("agr-agronomy", b("农艺师", "Agronomist"), "agr-farm", b("种植技术与田间管理", "Crop technology and field management"), ["农艺师", "种植技术"], {}),
    R("agr-tech", b("智慧农业", "Smart Agriculture"), "agr-tech", b("农业物联网与数字农业", "Agri-IoT and digital agriculture"), ["智慧农业", "农业物联网", "数字农业"], { hot: true }),
    R("agr-foodrd", b("食品研发", "Food R&D"), "agr-food", b("食品配方与工艺研发", "Food formulation and process"), ["食品研发", "配方", "产品开发"], {}),
    R("agr-qa", b("食品质量（QA）", "Food Quality"), "agr-food", b("食品安全与质量管理", "Food safety and quality"), ["食品质量", "qa", "食品安全"], {}),
    R("agr-supply", b("农产品供应链", "Agri Supply Chain"), "agr-food", b("采购、仓储与冷链", "Sourcing, warehousing, cold chain"), ["供应链", "采购", "冷链"], {}),
    R("agr-seed", b("育种", "Seed & Breeding"), "agr-farm", b("品种选育与种子生产", "Variety breeding and seed production"), ["育种", "种业", "种子"], { soc: "19-1013" }),
    R("agr-vet", b("兽医", "Veterinarian"), "agr-farm", b("动物疾病防治与营养", "Animal health and nutrition"), ["兽医", "动物营养", "畜牧兽医"], { soc: "29-1131" }),
    R("agr-fishery", b("水产养殖", "Aquaculture"), "agr-farm", b("水产养殖与渔业技术", "Aquaculture and fishery technology"), ["水产", "渔业", "养殖"], { soc: "19-1023" }),
    R("agr-drone", b("智能农机与植保无人机", "Agri Machinery & Drones"), "agr-tech", b("农机装备与植保无人机", "Agri machinery and spraying drones"), ["农机", "无人机", "植保机"], { emerging: true }),
    R("agr-remote", b("农业遥感与 GIS", "Remote Sensing & GIS"), "agr-tech", b("遥感监测与农业地理信息", "Remote sensing and agri-GIS"), ["遥感", "gis", "农业大数据", "农业 GIS"], { soc: "15-1299" }),
    R("agr-input", b("农资", "Agri Inputs"), "agr-tech", b("化肥农药与农资销售技术", "Fertilizer, pesticide, inputs"), ["农资", "肥料", "农药", "农资销售", "肥料农药"], { soc: "41-4011" }),
    R("agr-trade", b("农产品贸易与销售", "Agri Trade & Sales"), "agr-food", b("农产品购销与贸易", "Agri products trading and sales"), ["农产品贸易", "购销", "大宗农产品"], { soc: "41-4011" }),
    R("agr-brand", b("农业品牌与生鲜电商", "Agri Brand & Fresh E-com"), "agr-food", b("农产品品牌与生鲜电商", "Agri brand and fresh e-commerce"), ["生鲜电商", "农业品牌", "农产品运营"], { soc: "11-2021" }),
    R("agr-safety", b("食品安全与溯源", "Food Safety & Traceability"), "agr-food", b("食品安全管理与全程溯源", "Food safety and traceability"), ["食品安全", "溯源", "haccp"], { soc: "13-1041" }),
    // 饲料与动物营养
    R("agr-feed-rd", b("饲料配方研发", "Feed Formulation Scientist"), "agr-feed", b("按畜种阶段配日粮，控成本与料肉比", "Formulates diets by species and stage, controls FCR"), ["饲料配方", "配方师（饲料）", "动物营养研发", "日粮配方"], {}),
    R("agr-feed-tech", b("动物营养技术服务", "Nutrition Technical Service"), "agr-feed", b("下场解决养殖户的营养与饲喂问题", "Solves on-farm nutrition and feeding issues"), ["技术服务（饲料）", "营养技术服务", "驻场技术", "技术推广（养殖）"], {}),
    R("agr-feed-sales", b("饲料销售", "Feed Sales"), "agr-feed", b("开发经销商与规模场客户，达成销量", "Develops dealers and large farms"), ["饲料销售", "饲料业务员", "养殖销售", "经销商开发（饲料）"], {}),
    R("agr-feed-premix", b("预混料与添加剂", "Premix & Additives"), "agr-feed", b("做预混料与功能性添加剂的开发与应用", "Develops premix and functional additives"), ["预混料", "饲料添加剂", "微量元素", "酶制剂"], {}),
    // 畜禽与水产生产
    R("agr-farm-pig", b("猪场场长", "Swine Farm Manager"), "agr-livestock", b("管猪场生产指标、人员与生物安全", "Runs farm KPIs, staff, biosecurity"), ["猪场场长", "场长", "养殖场管理", "生产经理（猪场）"], { track: "mgmt" }),
    R("agr-farm-poultry", b("禽场生产管理", "Poultry Production Manager"), "agr-livestock", b("管鸡场的批次生产、免疫与料耗", "Runs flock cycles, immunization, feed use"), ["禽场管理", "养鸡场管理", "肉鸡生产", "蛋鸡生产"], { track: "mgmt" }),
    R("agr-farm-vet", b("动保产品技术服务", "Animal Health Technical Service"), "agr-livestock", b("给养殖场做疫病防控与用药方案", "Advises farms on disease control and medication"), ["动保", "兽药技术服务", "疫病防控", "兽医技术服务"], {}),
    R("agr-food-meat", b("肉制品加工", "Meat Processing"), "agr-food", b("做肉制品配方、腌制与熟化工艺", "Recipe, curing, cooking process for meat products"), ["肉制品", "熟食加工", "腌制工艺", "食品加工（肉）"], {}),
    R("agr-food-dairy", b("乳品加工与牧场管理", "Dairy Processing & Herd"), "agr-food", b("管生乳质量、加工工艺与牧场生产", "Manages raw milk, processing, herd production"), ["乳品加工", "牧场管理", "奶牛养殖", "生乳质量"], {}),
    R("agr-food-grain", b("粮油加工与储备", "Grain & Oil Processing"), "agr-food", b("管粮油加工工艺与储粮品质", "Runs grain/oil processing and storage quality"), ["粮油加工", "储粮", "面粉工艺", "油脂加工", "粮库"], {}),
    // 林业与苗木
  ],
};

/* ---- 法律 / 律所 ---- */
const legal: CatIndustry = {
  id: "legal",
  name: b("法律 / 律所", "Legal"),
  sector: "finance",
  gist: b("诉讼与非诉、公司法务、合规与知识产权", "Litigation, transactional, in-house, compliance, IP"),
  online: 1,
  mapId: "legal",
  foldedInto: "prof-services",
  families: [
    F("law-litigation", b("诉讼 / 争议", "Litigation"), b("代理诉讼、仲裁与争议解决", "Litigation, arbitration, disputes")),
    F("law-corporate", b("非诉 / 公司法务", "Transactional & In-house"), b("投融资并购、合同与甲方法务", "Deals, contracts, in-house counsel")),
    F("law-compliance", b("合规 / 知产", "Compliance & IP"), b("企业合规、监管与知识产权", "Compliance, regulatory, IP")),
  ],
  roles: [
    R("law-litigation", b("诉讼律师", "Litigator"), "law-litigation", b("代理诉讼与争议解决", "Represents in litigation and disputes"), ["诉讼", "律师", "争议解决"], {}),
    R("law-nonlit", b("非诉律师", "Transactional Lawyer"), "law-corporate", b("投融资、并购与合同非诉业务", "Financing, M&A, contracts"), ["非诉", "公司律师", "投融资律师"], { hot: true }),
    R("law-inhouse", b("企业法务", "In-house Counsel"), "law-corporate", b("甲方合同、合规与法律事务", "Contracts, compliance, legal affairs"), ["法务", "inhouse", "公司法务"], { hot: true }),
    R("law-ip", b("知识产权", "IP Counsel"), "law-compliance", b("专利商标与知识产权保护", "Patents, trademarks, IP protection"), ["知识产权", "专利", "商标", "ip"], {}),
    R("law-compliance", b("合规", "Compliance"), "law-compliance", b("企业合规与监管应对", "Corporate compliance and regulatory"), ["合规", "compliance", "监管"], {}),
    R("law-foreign", b("涉外律师", "Cross-border Lawyer"), "law-corporate", b("跨境法律与国际业务", "Cross-border legal work"), ["涉外", "跨境法律", "国际业务"], {}),
    R("law-paralegal", b("律师助理", "Paralegal"), "law-litigation", b("案件与文书支持", "Case and document support"), ["律助", "法务专员", "paralegal"], { soc: "23-2011" }),
    R("law-criminal", b("刑事辩护律师", "Criminal Lawyer"), "law-litigation", b("刑事辩护与刑事合规", "Criminal defense and compliance"), ["刑事", "刑辩", "刑事律师", "刑辩律师"], { soc: "23-1011" }),
    R("law-labor", b("劳动与婚姻家事律师", "Labor & Family Lawyer"), "law-litigation", b("劳动争议与婚姻家事", "Labor disputes and family law"), ["劳动法", "婚姻家事", "劳动争议", "婚家律师"], { soc: "23-1011" }),
    R("law-capital", b("资本市场与证券律师", "Capital Markets Lawyer"), "law-corporate", b("IPO、发债与证券合规", "IPO, bonds, securities compliance"), ["资本市场", "证券", "ipo律师"], { soc: "23-1011" }),
    R("law-ma", b("并购与私募律师", "M&A and PE Lawyer"), "law-corporate", b("并购交易与基金设立", "M&A deals and fund formation"), ["并购", "私募", "基金律师"], { soc: "23-1011" }),
    R("law-realestate", b("房地产与建工法务", "Real Estate & Construction"), "law-corporate", b("房地产与建设工程法律", "Real estate and construction law"), ["房地产法务", "建工", "工程法律"], { soc: "23-1011" }),
    R("law-secretary", b("董事会秘书", "Company Secretary"), "law-corporate", b("董事会事务与公司治理", "Board affairs and governance"), ["董秘", "公司治理", "证券事务"], { track: "mgmt", soc: "11-1021" }),
    R("law-data", b("数据合规", "Data & Privacy Counsel"), "law-compliance", b("数据合规与个人信息保护", "Data compliance and privacy"), ["数据合规", "隐私", "个人信息保护"], { soc: "23-1011" }),
    R("law-antitrust", b("反垄断", "Antitrust Counsel"), "law-compliance", b("反垄断与竞争法合规", "Antitrust and competition law"), ["反垄断", "竞争法", "经营者集中"], { soc: "23-1011" }),
    R("law-esg", b("监管合规（ESG）", "ESG & Regulatory"), "law-compliance", b("ESG 与行业监管合规", "ESG and regulatory compliance"), ["esg合规", "监管合规", "行业合规"], { soc: "13-1041" }),
  ],
};

/* ---- 旅游 / 酒店 / 本地生活 ---- */
const hospitality: CatIndustry = {
  id: "hospitality",
  name: b("旅游 / 酒店 / 本地生活", "Travel & Hospitality"),
  sector: "consumer",
  gist: b("酒店旅游运营、本地生活平台与餐饮门店", "Hotel/travel ops, local-life platforms, F&B"),
  online: 1,
  mapId: "hospitality",
  foldedInto: "consumer-cat",
  families: [
    F("hos-ops", b("酒店 / 旅游", "Hotel & Travel"), b("酒店营收、前厅客房、旅游产品与会展", "Hotel revenue, front office, rooms, travel, MICE")),
    F("hos-platform", b("平台 / 本地生活", "Platform & Local Life"), b("OTA、到店到家、商户供给与用户运营", "OTA, on-demand, merchant supply, user ops")),
    F("hos-fnb", b("餐饮 / 门店", "Food & Beverage"), b("餐饮运营、厨政、拓店与加盟", "F&B ops, culinary, expansion, franchise")),
    /* 2026.07.31 覆盖度审计补：整个餐饮原来只有四个岗，而连锁餐饮的店长到督导到区域
       经理这条晋升线跳槽频率极高、初面基本线上，是真实用户密度最大的一条。 */
    F("hos-store", b("餐饮门店", "Restaurant operations"), b("门店前厅、后厨与食安", "Front of house, kitchen, food safety")),
    F("hos-chain", b("餐饮供应链与督导", "Chain supply & field ops"), b("中央厨房、供应链与加盟督导", "Central kitchen, supply chain, franchise field ops")),
  ],
  roles: [
    R("hos-hotel", b("酒店运营管理", "Hotel Operations"), "hos-ops", b("酒店整体运营与管理", "Overall hotel operations"), ["酒店管理", "店总", "运营"], { soc: "11-9081" }),
    R("hos-revenue", b("收益管理", "Revenue Management"), "hos-ops", b("房价、库存与收益优化", "Rate, inventory, revenue optimization"), ["收益管理", "revenue", "定价"], { soc: "11-9081" }),
    R("hos-frontoffice", b("前厅宾客服务", "Front Office & Guest Service"), "hos-ops", b("前台、礼宾与宾客体验", "Front desk, concierge, guest experience"), ["前厅", "前台", "宾客关系"], { soc: "43-4081" }),
    R("hos-housekeeping", b("客房与工程", "Housekeeping & Engineering"), "hos-ops", b("客房管理与设施工程", "Rooms division and facilities"), ["客房", "管家", "工程"], { soc: "37-1011" }),
    R("hos-travel", b("旅游产品线路", "Travel Product"), "hos-ops", b("旅游线路策划与供应链", "Itinerary planning and supply"), ["旅游产品", "线路策划", "目的地"], { soc: "13-1121" }),
    R("hos-event", b("会展活动", "MICE & Events"), "hos-ops", b("会展策划与执行", "Event planning and delivery"), ["会展", "mice", "活动执行"], { soc: "13-1121" }),
    R("hos-ota", b("OTA 运营", "OTA Operations"), "hos-platform", b("在线旅游平台商品与流量运营", "Online-travel platform ops"), ["ota运营", "平台运营", "携程", "飞猪"], { hot: true, soc: "13-1161" }),
    R("hos-local", b("本地生活运营", "Local-life Operations"), "hos-platform", b("到店到家商户与供给运营", "On-demand merchant and supply ops"), ["本地生活", "到店", "到家", "商户运营"], { hot: true, soc: "11-9199" }),
    R("hos-merchant", b("商户拓展（BD）", "Merchant BD"), "hos-platform", b("商户签约与平台拓展", "Merchant sign-up and platform growth"), ["商户bd", "地推", "商户拓展"], { soc: "41-4011" }),
    R("hos-supply", b("供给运营", "Supply Operations"), "hos-platform", b("平台供给、履约与品控", "Platform supply, fulfillment, quality"), ["供给运营", "履约运营", "品控运营"], { soc: "11-9199" }),
    R("hos-guest", b("用户与会员运营", "Guest & Loyalty"), "hos-platform", b("用户增长与会员忠诚度", "User growth and loyalty"), ["用户运营", "会员", "忠诚度"], { soc: "13-1161" }),
    R("hos-content", b("酒旅内容营销", "Travel Marketing"), "hos-platform", b("目的地营销与内容种草", "Destination marketing and content"), ["酒旅营销", "内容营销", "种草"], { soc: "27-3031" }),
    R("hos-fnb", b("餐饮运营", "F&B Operations"), "hos-fnb", b("门店运营、拓店与督导", "Store ops, expansion, supervision"), ["餐饮", "店长", "督导"], { soc: "11-9051" }),
    R("hos-chef", b("厨政与菜品研发", "Culinary & Menu R&D"), "hos-fnb", b("菜品研发与厨房管理", "Menu R&D and kitchen management"), ["厨政", "菜品研发", "行政总厨", "产品研发"], { soc: "35-1011" }),
    R("hos-expansion", b("拓店选址", "Store Expansion"), "hos-fnb", b("餐饮拓店与选址评估", "F&B site selection and expansion"), ["拓店", "选址", "开发"], { soc: "41-9021" }),
    R("hos-franchise", b("加盟管理", "Franchise Management"), "hos-fnb", b("加盟招商与门店督导", "Franchise recruiting and supervision"), ["加盟", "招商", "加盟管理"], { soc: "41-4011" }),
    // 餐饮门店
    R("hos-store-mgr", b("餐饮店长", "Restaurant Manager"), "hos-store", b("管门店营业额、人力与出品质量", "Owns store sales, staffing, quality"), ["餐饮店长", "店长（餐饮）", "门店经理（餐饮）", "餐厅经理"], { track: "mgmt", hot: true }),
    R("hos-store-trainee", b("储备店长", "Assistant Store Manager"), "hos-store", b("跟班学门店全流程，考核后独立带店", "Trains across store operations toward running one"), ["储备店长", "储备干部（餐饮）", "值班经理", "副店长"], {}),
    R("hos-store-chef", b("厨师长", "Head Chef"), "hos-store", b("管后厨出品、备货与厨房人员", "Owns kitchen output, prep, staff"), ["厨师长", "主厨", "后厨负责人", "厨房经理"], { track: "mgmt" }),
    R("hos-store-kitchen", b("后厨主管", "Kitchen Supervisor"), "hos-store", b("盯档口出餐速度与标准执行", "Watches station speed and standards"), ["后厨主管", "档口主管", "厨房主管", "打荷主管"], {}),
    R("hos-store-front", b("前厅经理", "Front of House Manager"), "hos-store", b("管接待、翻台与服务投诉", "Runs seating, table turns, service recovery"), ["前厅经理", "楼面经理", "大堂经理（餐饮）", "服务经理"], {}),
    R("hos-store-barista", b("咖啡师与调酒师", "Barista & Bartender"), "hos-store", b("出品咖啡与酒饮，管吧台与物料", "Makes drinks, runs the bar and stock"), ["咖啡师", "调酒师", "吧台", "饮品师"], {}),
    R("hos-store-food", b("门店食品安全主管", "Store Food Safety Supervisor"), "hos-store", b("查门店卫生与留样，做食安培训", "Audits hygiene and sampling, trains staff"), ["食品安全主管", "食安主管", "门店品控", "卫生管理（餐饮）"], {}),
    // 餐饮供应链与督导
    R("hos-chain-ck", b("中央厨房管理", "Central Kitchen Manager"), "hos-chain", b("管中央厨房的产能、成本与出品一致性", "Runs capacity, cost, consistency"), ["中央厨房", "央厨管理", "生产管理（餐饮）", "净菜加工"], { track: "mgmt" }),
    R("hos-chain-supply", b("餐饮供应链", "Restaurant Supply Chain"), "hos-chain", b("管食材采购、库存与门店配送", "Sourcing, inventory, store replenishment"), ["餐饮供应链", "食材采购", "供应链（餐饮）", "门店配送"], {}),
    R("hos-chain-std", b("出品标准化", "Menu Standardization"), "hos-chain", b("把菜品做成可复制的标准与工艺卡", "Turns dishes into repeatable specs"), ["出品标准化", "菜品标准化", "工艺卡", "研发标准化（餐饮）"], {}),
    R("hos-chain-audit", b("门店食安稽核", "Food Safety Auditor"), "hos-chain", b("巡店查食安与操作规范，出整改单", "Audits stores for food safety compliance"), ["食安稽核", "巡店稽核", "品控巡检", "神秘顾客（食安）"], {}),
    R("hos-chain-cold", b("冷链配送管理", "Cold Chain Manager"), "hos-chain", b("管冷链温控、时效与损耗", "Manages temperature, timeliness, spoilage"), ["冷链管理", "冷链配送", "温控管理", "冷链物流（餐饮）"], {}),
    R("hos-chain-field", b("加盟督导", "Franchise Field Supervisor"), "hos-chain", b("巡加盟店，纠偏运营与出品", "Visits franchisees, corrects operations"), ["加盟督导", "督导", "区域督导", "巡店督导", "运营督导"], { hot: true }),
    R("hos-chain-area", b("区域运营经理", "Area Operations Manager"), "hos-chain", b("管一片门店的业绩、开店与人才", "Owns area sales, openings, talent"), ["区域经理（餐饮）", "区域运营", "片区经理", "城市经理（餐饮）"], { track: "mgmt" }),
    R("hos-chain-diag", b("单店诊断与提效", "Store Performance Analyst"), "hos-chain", b("拆单店数据找问题，给提效方案", "Diagnoses single-store performance"), ["单店诊断", "门店运营分析", "经营分析（餐饮）", "提效"], {}),
  ],
};

/* ---- 贸易 / 外贸 / 跨境 ---- */
const trade: CatIndustry = {
  id: "trade",
  name: b("贸易 / 外贸 / 跨境", "Trade & Cross-border"),
  sector: "consumer",
  gist: b("外贸与跨境电商、采购买手、报关与国际物流", "Foreign trade, cross-border e-com, sourcing, customs"),
  online: 1,
  mapId: "trade",
  foldedInto: "consumer-cat",
  families: [
    F("trd-foreign", b("外贸 / 跨境", "Foreign Trade & Cross-border"), b("海外客户、跨境电商、独立站与海外市场", "Overseas sales, cross-border e-com, DTC, markets")),
    F("trd-sourcing", b("采购 / 买手", "Sourcing"), b("供应商开发、验货、选品与合规", "Supplier development, QC, selection, compliance")),
    F("trd-ops", b("单证 / 报关 / 物流", "Docs, Customs & Logistics"), b("跟单、报关、货代、海外仓与结算", "Merchandising, customs, freight, overseas WH, settlement")),
  ],
  roles: [
    R("trd-sales", b("外贸业务员", "Foreign Trade Sales"), "trd-foreign", b("海外客户开发与成交", "Develops overseas customers"), ["外贸", "外贸业务员", "soho"], { hot: true, soc: "41-4011" }),
    R("trd-cross", b("跨境电商运营", "Cross-border E-com"), "trd-foreign", b("跨境平台选品与运营", "Cross-border marketplace ops"), ["跨境电商", "shopee", "temu"], { hot: true, soc: "13-1161" }),
    R("trd-amazon", b("亚马逊运营", "Amazon Operations"), "trd-foreign", b("亚马逊选品、Listing 与广告", "Amazon selection, listing, ads"), ["亚马逊运营", "amazon", "amz"], { emerging: true }),
    R("trd-dtc", b("独立站（DTC）", "DTC & Independent Site"), "trd-foreign", b("独立站建站、投放与转化", "DTC site, ads, conversion"), ["独立站", "dtc", "shopify", "站群"], { emerging: true }),
    R("trd-bd", b("海外商务拓展（BD）", "Overseas BD"), "trd-foreign", b("海外渠道拓展与展会", "Overseas channel development and expos"), ["海外bd", "参展", "渠道拓展"], { soc: "41-4011" }),
    R("trd-market", b("海外市场", "Overseas Marketing"), "trd-foreign", b("海外品牌营销与本地化", "Overseas brand marketing and localization"), ["海外市场", "本地化", "海外营销"], { soc: "11-2021" }),
    R("trd-sourcing", b("采购买手", "Sourcing & Buying"), "trd-sourcing", b("供应商开发与采购", "Supplier development and procurement"), ["采购", "买手", "sourcing", "buyer"], { soc: "13-1023" }),
    R("trd-qc", b("验货（QC）", "Quality Inspection"), "trd-sourcing", b("工厂验货与品质把控", "Factory inspection and quality"), ["验货", "qc", "验厂"], { soc: "13-1041" }),
    R("trd-category", b("选品与品类开发", "Category & Selection"), "trd-sourcing", b("跨境选品与品类开发", "Cross-border selection and category"), ["选品", "品类", "选款"], { soc: "13-1022" }),
    R("trd-compliance", b("出口合规认证", "Trade Compliance"), "trd-sourcing", b("出口合规与产品认证", "Export compliance and certification"), ["合规", "认证", "ce", "fda"], { soc: "13-1041" }),
    R("trd-merchandiser", b("外贸跟单", "Merchandiser"), "trd-ops", b("订单跟进与出货", "Order follow-up and shipping"), ["跟单", "merchandiser", "船务"], { soc: "13-1022" }),
    R("trd-customs", b("报关关务", "Customs Broker"), "trd-ops", b("报关清关与关务合规", "Customs clearance and compliance"), ["报关", "关务", "清关"], { soc: "13-1041" }),
    R("trd-doc", b("外贸单证", "Documentation & Settlement"), "trd-ops", b("外贸单证与信用证结算", "Trade docs and L/C settlement"), ["单证", "结算", "信用证"], { soc: "43-5011" }),
    R("trd-intl", b("国际货代", "Freight Forwarding"), "trd-ops", b("货代与国际物流", "Freight forwarding and logistics"), ["货代", "国际物流", "freight"], { soc: "43-5011" }),
    R("trd-oversea", b("海外仓履约", "Overseas Warehouse"), "trd-ops", b("海外仓入库与本地履约", "Overseas inbound and local fulfillment"), ["海外仓", "本地履约", "fba"], { soc: "11-3071" }),
    R("trd-finance", b("外贸金融", "Trade Finance"), "trd-ops", b("外汇、退税与信用保险", "FX, tax rebate, credit insurance"), ["外贸金融", "退税", "信保", "外汇"], { soc: "13-2072" }),
  ],
};

/* ---- 零售 / 连锁 ---- */
const retail: CatIndustry = {
  id: "retail",
  name: b("零售 / 连锁", "Retail & Chains"),
  sector: "consumer",
  gist: b("门店连锁运营、商品买手与零售数字化", "Store/chain operations, merchandising, retail digital"),
  online: 1,
  mapId: "retail",
  foldedInto: "consumer-cat",
  families: [
    F("ret-store", b("门店 / 连锁运营", "Store & Chain Ops"), b("单店经营、督导、拓店、防损与培训", "Store P&L, supervision, expansion, loss, training")),
    F("ret-merch", b("商品 / 买手", "Merchandising"), b("买手采购、品类、陈列、企划与自有品牌", "Buying, category, VM, planning, private label")),
    F("ret-digital", b("零售数字化", "Retail Digital"), b("会员、私域、全渠道与零售数据", "Membership, private domain, omnichannel, data")),
  ],
  roles: [
    R("ret-storemgr", b("店长", "Store Manager"), "ret-store", b("单店经营与团队管理", "Single-store P&L and team"), ["店长", "门店经理"], { soc: "41-1011" }),
    R("ret-supervisor", b("督导与区域经理", "Area Supervisor"), "ret-store", b("多店督导与区域运营", "Multi-store supervision and region"), ["督导", "区域经理", "巡店"], { hot: true, soc: "41-1011" }),
    R("ret-opsmgr", b("运营经理", "Retail Operations Manager"), "ret-store", b("连锁标准化与运营体系", "Chain standardization and ops systems"), ["运营经理", "连锁运营", "运营管理"], { soc: "11-9199" }),
    R("ret-expansion", b("门店拓展", "Store Development"), "ret-store", b("选址、拓店与开发", "Site selection and store development"), ["拓店", "开发", "选址"], { soc: "41-9021" }),
    R("ret-loss", b("防损", "Loss Prevention"), "ret-store", b("防损、盘点与资产保护", "Loss prevention and asset protection"), ["防损", "资产保护", "盘点"], { soc: "33-9099" }),
    R("ret-training", b("零售培训与储备店长", "Retail Training"), "ret-store", b("店员培训与储备店长", "Staff training and manager pipeline"), ["零售培训", "储备店长"], { soc: "13-1151" }),
    R("ret-buyer", b("零售买手", "Retail Buyer"), "ret-merch", b("商品采买与供应商", "Merchandise buying and suppliers"), ["买手", "采购", "买货"], { soc: "13-1022" }),
    R("ret-category", b("品类管理", "Category Management"), "ret-merch", b("品类规划与商品企划", "Category planning and merchandising"), ["品类管理", "商品企划", "品类运营"], { hot: true, soc: "11-2021" }),
    R("ret-planning", b("商品计划（OTB）", "Merchandise Planning"), "ret-merch", b("商品计划、订货与库存", "Merchandise planning, OTB, inventory"), ["商品计划", "otb", "订货"], { soc: "13-1022" }),
    R("ret-vm", b("陈列（VM）", "Visual Merchandising"), "ret-merch", b("视觉陈列与空间", "Visual display and space"), ["陈列", "vm", "视觉营销"], { soc: "27-1026" }),
    R("ret-private", b("自有品牌开发", "Private Label"), "ret-merch", b("自有品牌选品与开发", "Private-label sourcing and development"), ["自有品牌", "自营开发", "商品开发"], { soc: "13-1022" }),
    R("ret-scm", b("零售供应链", "Retail Supply Chain"), "ret-merch", b("门店补货与配送计划", "Store replenishment and allocation"), ["补货", "配货", "零售供应链"], { soc: "11-3071" }),
    R("ret-omni", b("全渠道运营", "Omnichannel"), "ret-digital", b("线上线下一体化运营", "Online-offline integrated ops"), ["全渠道", "o2o", "线上线下"], { soc: "13-1161" }),
    R("ret-member", b("会员与私域运营", "Membership & CRM"), "ret-digital", b("会员体系与私域复购", "Membership and private-domain repurchase"), ["会员运营", "私域", "crm"], { soc: "13-1161" }),
    R("ret-retailecom", b("零售电商（O2O）", "Retail E-commerce"), "ret-digital", b("门店电商与即时零售", "Store e-com and on-demand retail"), ["零售电商", "即时零售", "o2o运营"], { soc: "13-1161" }),
    R("ret-data", b("零售数据分析", "Retail Data Analyst"), "ret-digital", b("销售、动销与门店数据", "Sales, sell-through, store analytics"), ["零售数据", "数据分析", "bi"], { soc: "15-2051" }),
  ],
};

/* ---- 政府 / 非营利 / 公共 ---- */
const publicSector: CatIndustry = {
  id: "public",
  name: b("政府 / 非营利 / 公共", "Public & Nonprofit"),
  sector: "public",
  gist: b("公共管理与政策、公益社会组织、事业与社区服务", "Public administration, policy, nonprofit, community"),
  online: 1,
  mapId: "public",
  // 2026.07 按 07.14 拍板扩五轨：总览挂已有 public 图;政府机关/事业单位/非营利
  // 三张新图见 ind-public-subs.ts;农业食品沿用 agriculture。
  flowTracks: [
    { id: "public", label: b("总览", "Overview"), mapId: "public" },
    { id: "gov-agency", label: b("政府机关", "Government"), mapId: "gov-agency" },
    { id: "pub-institution-track", label: b("事业单位", "Public institution"), mapId: "pub-institution" },
    { id: "pub-nonprofit", label: b("非营利 / 公益", "Nonprofit"), mapId: "pub-nonprofit" },
    { id: "agriculture", label: b("农业 / 食品", "Agriculture"), mapId: "agriculture" },
  ],
  families: [
    F("pub-policy", b("公共管理 / 政策", "Administration & Policy"), b("政府机关、政策研究、组织人事、财政与督查", "Government, policy, HR, finance, oversight")),
    F("pub-affairs", b("政务 / 基层治理", "Public Affairs & Governance"), b("政务服务、网格治理、信访、统计与应急", "Public service, grid governance, petitions, statistics, emergency")),
    F("pub-inst", b("事业单位", "Public Institutions"), b("科研、检验检测、图书档案、文博与气象测绘", "Research, testing, archives, culture, meteorology")),
    F("pub-social", b("社区 / 社会工作", "Community & Social Work"), b("社区治理、社工个案、民政救助与助老助残", "Community, casework, welfare, elder and disability services")),
    F("pub-ngo", b("非营利 / 公益", "Nonprofit"), b("公益项目、筹款、传播、评估与倡导", "Programs, fundraising, comms, evaluation, advocacy")),
    F("pub-utility", b("公共事业", "Public Utilities"), b("公用事业、公共交通、环卫市政与园林", "Utilities, transit, sanitation, landscaping")),
  ],
  roles: [
    // 公共管理 / 政策
    R("pub-civil", b("公务员", "Civil Servant"), "pub-policy", b("政府机关与公共事务", "Government and public affairs"), ["公务员", "选调", "公共管理"], { soc: "11-1031" }),
    R("pub-policy", b("政策研究", "Policy Researcher"), "pub-policy", b("政策研究与智库", "Policy research and think tanks"), ["政策研究", "智库", "研究员"], { soc: "19-3094" }),
    R("pub-secretary", b("综合文秘", "Administrative Secretary"), "pub-policy", b("材料、会务与综合协调", "Documents, meetings, coordination"), ["文秘", "综合", "办公室"], { soc: "43-6011" }),
    R("pub-hr", b("组织人事", "HR & Personnel"), "pub-policy", b("机关事业单位组织人事管理", "Organization and personnel in government"), ["组织人事", "干部人事", "党群"], { soc: "13-1071" }),
    R("pub-budget", b("财政预算", "Budget & Finance"), "pub-policy", b("财政预算与资金管理", "Public budget and fund management"), ["财政", "预算", "国库"], { soc: "13-2031" }),
    R("pub-enforce", b("行政执法", "Administrative Enforcement"), "pub-policy", b("市场、城管、环保等行政执法", "Market, urban, environmental enforcement"), ["执法", "城管", "综合执法"], { soc: "13-1041" }),
    R("pub-audit", b("审计", "Government Auditor"), "pub-policy", b("政府与公共资金审计", "Government and public-fund audit"), ["审计", "政府审计"], { soc: "13-2011" }),
    R("pub-supervise", b("督查考核", "Supervision & Review"), "pub-policy", b("督查、考核与问责", "Supervision, review, accountability"), ["督查", "考核", "巡察"], { soc: "13-1041" }),
    R("pub-foreign", b("外事侨务", "Foreign Affairs"), "pub-policy", b("涉外事务与国际交流", "Foreign affairs and international exchange"), ["外事", "侨务", "国际交流"], { emerging: true }),
    // 政务 / 基层治理
    R("pub-petition", b("信访", "Petition Officer"), "pub-affairs", b("群众诉求受理与矛盾化解", "Handling public grievances"), ["信访", "矛盾调解"], { emerging: true }),
    R("pub-stat", b("统计调查", "Statistician"), "pub-affairs", b("统计调查与数据核算", "Official statistics and surveys"), ["统计", "普查", "调查"], { soc: "15-2041" }),
    R("pub-egov", b("电子政务", "E-Government"), "pub-affairs", b("政务信息化与数据共享", "Government IT and data sharing"), ["电子政务", "政务数据", "智慧城市"], { soc: "15-1211" }),
    R("pub-emergency", b("应急管理", "Emergency Management"), "pub-affairs", b("应急预案、值守与救援协调", "Emergency planning and response"), ["应急管理", "应急", "防灾"], { soc: "11-9161" }),
    // 事业单位
    R("pub-institution", b("事业单位综合", "Public Institution Staff"), "pub-inst", b("教科文卫等事业单位岗位", "Education/science/culture/health institutions"), ["事业单位", "编制", "事业岗"], { soc: "11-1031" }),
    R("pub-sci", b("科研辅助", "Research Staff"), "pub-inst", b("院所科研与科研管理辅助", "Institute research and support"), ["科研", "研究实习员", "科研管理"], { soc: "19-4061" }),
    R("pub-inspect", b("检验检测", "Testing & Inspection"), "pub-inst", b("公共检验检测与计量", "Public testing, inspection, metrology"), ["检验检测", "计量", "质检"], { soc: "19-4099" }),
    R("pub-library", b("图书档案管理", "Librarian & Archivist"), "pub-inst", b("图书馆与档案管理", "Library and archives"), ["图书馆", "档案", "档案管理"], { soc: "25-4022" }),
    R("pub-culture", b("文博", "Museum & Culture"), "pub-inst", b("博物馆、文化馆与文物", "Museums, culture centers, heritage"), ["文博", "博物馆", "文物", "文化馆", "文化"], { soc: "25-4013" }),
    R("pub-weather", b("气象测绘", "Meteorology & Survey"), "pub-inst", b("气象、测绘与地质等技术事业", "Meteorology, surveying, geology"), ["气象", "测绘", "地质"], { soc: "19-2021" }),
    // 社区 / 社会工作
    R("pub-community", b("社区工作者", "Community Worker"), "pub-social", b("社区治理与居民服务", "Community governance and resident service"), ["社工", "社区", "居委会"], { soc: "21-1094" }),
    R("pub-caseworker", b("社会工作者", "Social Worker"), "pub-social", b("个案、小组与社区社会工作", "Casework, group, community social work"), ["社会工作者", "个案", "持证社工", "社工"], { soc: "21-1029" }),
    R("pub-relief", b("民政救助", "Civil Affairs & Relief"), "pub-social", b("低保、救助与社会福利", "Welfare, relief, social assistance"), ["民政", "救助", "低保"], { soc: "21-1093" }),
    R("pub-elder", b("养老服务", "Elder Care Services"), "pub-social", b("养老机构与社区养老服务", "Institutional and community elder care"), ["养老", "养老服务", "老龄"], { soc: "21-1093" }),
    R("pub-child", b("儿童与妇女服务", "Child & Women Services"), "pub-social", b("儿童保护、妇女权益与家庭服务", "Child protection, women, family services"), ["儿童保护", "妇联", "家庭服务"], { soc: "21-1021" }),
    R("pub-disable", b("助残服务", "Disability Services"), "pub-social", b("残障康复与助残服务", "Disability rehab and support"), ["助残", "残联", "康复", "残障"], { soc: "21-1015" }),
    // 非营利 / 公益
    R("pub-ngo", b("公益项目官员", "Program Officer"), "pub-ngo", b("公益项目设计与执行", "Nonprofit program design and delivery"), ["公益", "ngo", "项目官员"], { soc: "11-9151" }),
    R("pub-fundraise", b("公益筹款", "Fundraising & Comms"), "pub-ngo", b("公益筹款与品牌传播", "Nonprofit fundraising and comms"), ["筹款", "公益传播", "劝募"], { soc: "13-1131" }),
    R("pub-evaluate", b("公益影响力评估", "Impact Evaluator"), "pub-ngo", b("项目成效与影响力评估", "Program outcome and impact evaluation"), ["公益评估", "影响力评估"], { soc: "19-3011" }),
    R("pub-volunteer", b("志愿者管理", "Volunteer Manager"), "pub-ngo", b("志愿者招募、培训与运营", "Volunteer recruiting and operations"), ["志愿者管理", "志愿服务"], { soc: "21-1093" }),
    R("pub-advocacy", b("政策倡导", "Policy Advocacy"), "pub-ngo", b("议题研究与政策倡导", "Issue research and advocacy"), ["政策倡导", "倡导", "议题"], { emerging: true }),
    R("pub-foundation", b("基金会秘书处", "Foundation Staff"), "pub-ngo", b("基金会秘书处与资助管理", "Foundation secretariat and grantmaking"), ["基金会", "秘书处", "资助"], { soc: "11-9151" }),
    // 公共事业
    R("pub-utility", b("公用事业运营", "Utility Operations"), "pub-utility", b("水、电、气、热等公用事业运营", "Water, power, gas, heating utilities"), ["公用事业", "水务", "供电", "燃气"], { soc: "11-9199" }),
    R("pub-transit", b("公共交通运营", "Public Transit"), "pub-utility", b("公交、地铁与公共交通运营", "Bus, metro, public transit operations"), ["公共交通", "公交", "轨道交通"], { soc: "11-3071" }),
  ],
};

/* ============================================================================
   装配 + 索引
   ============================================================================ */
export const CATALOG_INDUSTRIES: CatIndustry[] = [
  // 科技与互联网
  internet,
  game,
  aiInfra,
  cloud,
  enterprise,
  telecom,
  // 金融与专业服务
  finance,
  profServices,
  fintech,
  insurance,
  legal,
  // 消费与传媒
  adtech,
  media,
  consumer,
  retail,
  hospitality,
  trade,
  // 医疗与生命科学
  pharma,
  healthcare,
  // 制造与工业
  manufacturing,
  semiconductor,
  automotive,
  energy,
  logistics,
  construction,
  agriculture,
  // 教育与公共
  education,
  hrServices,
  publicSector,
  /* 整块补进来的二十个行业（民航、铁路轨交、采矿、冶金、燃气供热水务、军工航天、
     航运港口、水利、模具注塑、纺织、造纸包装印刷、家具轻工、医美消费医疗、养老康养、
     心理健康、健身运动、美业、宠物、文旅娱乐、居民服务）。它们暂时没有运转图，界面
     只出目录视图，不出运转图切换器。 */
  ...NEW_INDUSTRIES_TRANSPORT,
  ...NEW_INDUSTRIES_RESOURCE,
  ...NEW_INDUSTRIES_LIGHTIND,
  ...NEW_INDUSTRIES_CAREMED,
  ...NEW_INDUSTRIES_LIFESVC,
];

export const CAT_INDUSTRY_BY_ID: Record<string, CatIndustry> = Object.fromEntries(
  CATALOG_INDUSTRIES.map((i) => [i.id, i])
);

/** 扁平化的全部岗位，携带行业 / 族上下文——搜索与跳转用 */
export interface FlatCatRole extends CatRole {
  industryId: string;
  industryName: BL;
  familyName: BL;
  sector: string;
}
export const ALL_CAT_ROLES: FlatCatRole[] = CATALOG_INDUSTRIES.flatMap((ind) => {
  const famName = (id: string) => ind.families.find((f) => f.id === id)?.name ?? { zh: id, en: id };
  return ind.roles.map((r) => ({
    ...r,
    // 把职级轨落到正确领域：显式 mgmt/finance 保留，默认 ic 的按行业/族归位
    // （真科技岗留 ic 带大厂对标，非科技岗落到公务员/职称/医护/教育/法律/中性轨）
    track: levelTrackFor(ind.sector, r.familyId, r.track),
    industryId: ind.id,
    industryName: ind.name,
    familyName: famName(r.familyId),
    sector: ind.sector,
  }));
});

export const CAT_ROLE_BY_ID: Record<string, FlatCatRole> = Object.fromEntries(
  ALL_CAT_ROLES.map((r) => [r.id, r])
);

/* 小写化并去掉所有空格：「ML 平台」和「ml平台」、「HR BPO」和「hrbpo」是同一个词，
   中英夹杂的岗位名里空格加不加纯看各人习惯，不该决定搜不搜得到。
   字段之间用 | 隔开——去空格后若还用空格分隔，相邻两字段会粘成一个假词。 */
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/* ============================================================================
   搜索
   ----------------------------------------------------------------------------
   这里存的是**规范岗位名**（「前端开发」「数据与标注工程」），用户手里是**招聘标题**
   （「高级前端开发工程师（React）」「数据标注工程师」）。原来只判「输入是不是库里那串
   的子串」，于是输入比库里的词长一个字就落空：「客服」搜得到、「客服经理」零结果；
   「java」搜得到、「java开发」零结果。而真实用户输入的恰恰是完整标题——2026.07.31
   拿 25 条真实招聘标题实测，只认出 3 条。

   所以匹配要走两个方向：
     · 输入 ⊂ 岗位名 —— 打字打一半、探索式搜索（「前端」）
     · 岗位名 ⊂ 输入 —— 真实标题（「高级前端开发工程师」里含「前端开发」）
   反向命中按「岗位名覆盖了输入的多大比例」给分，否则一个两字别名（「运营」）会命中
   所有带这两个字的标题，把真身埋掉。两头都不成，再退到字面重叠给弱候选——作战室
   那边是「给几个候选让人点一下确认」，宁可多给一个近的，不要给空。
   ============================================================================ */

/** 职级与修饰词。规范岗位名里不带这些，招聘标题里几乎都带。 */
const TITLE_NOISE = /(高级|资深|初级|中级|见习|储备|首席|主任|正职|副职)/g;
/**
 * 英文职级词必须是整词。
 * 原来英文和中文写在同一条规则里，没有词界——「SRE」被削成「E」（sr 当职级吃掉了），
 * 一个字母的核心词接着去跟九百个岗位比「以它开头」，于是搜 SRE 出来一串
 * Enterprise PM、E-commerce Operations。中文不需要词界（连着写），英文需要。
 */
const TITLE_NOISE_EN = /\b(senior|junior|staff|principal|lead|sr|jr)\b\.?/gi;

/**
 * 把招聘标题削回规范岗位名的样子：去掉括号里的方向说明、破折号后的补充、职级修饰。
 * 导出给 lib/atlas-link.ts 的候选匹配共用——两处对「什么是同一个岗位」的判断必须一致。
 */
export function normalizeTitle(s: string): string {
  return s
    .replace(/[（(【[].*?[)）】\]]/g, " ")
    .replace(/\s*[-—–|｜].*$/, " ")
    .replace(TITLE_NOISE, " ")
    .replace(TITLE_NOISE_EN, " ")
    // 搜索框里会输自然语言（「手机厂商应用商店的产品运营」），虚词与「招聘」「岗位」
    // 这类壳词不参与判断
    .replace(/(的|之|岗位|一职|职位|招聘|方向)/g, " ")
    .trim();
}

/** 通用尾词。它们决定不了「是哪个岗位」，比字面像不像时要先摘掉，否则所有
    「××工程师」互相都像。 */
const GENERIC_TAIL = /(工程师|设计师|咨询师|治疗师|经理|专员|主管|总监|顾问|助理|专家|岗位|岗|师|员)+$/;

/** 反向命中的最短长度：拉丁词太短会乱咬（「go」在「google运营」里），中日韩两字起。 */
function minRevLen(f: string): number {
  return /[一-鿿]/.test(f) ? 2 : 3;
}

/** 两字的泛词。它们在别的岗位名里到处都是（「工程」在「客房与工程」里），
    只在用户就是搜这两个字时才认，不许它们去咬长标题。 */
const VAGUE2 = new Set([
  "工程", "运营", "产品", "开发", "设计", "销售", "市场", "数据", "管理", "技术",
  "服务", "业务", "研发", "测试", "采购", "财务", "人事", "行政", "生产", "质量",
]);

/**
 * 反向命中（岗位名落在输入里）要求的最小覆盖比例。
 * 词越长，出现在标题里越说明问题——「实施顾问」落在「salesforce 实施顾问」里只占
 * 三成不到，但它就是这个岗位；反过来两字泛词占四成也说明不了什么。
 */
function minCover(f: string): number {
  if (f.length <= 2) return VAGUE2.has(f) ? 0.9 : 0.5;
  if (f.length === 3) return 0.35;
  return 0.2;
}

/** 二元字面重叠度（Dice）。摘掉通用尾词后再比，只用来给弱候选。 */
function dice(a: string, b: string): number {
  const x = a.replace(GENERIC_TAIL, "");
  const y = b.replace(GENERIC_TAIL, "");
  if (x.length < 2 || y.length < 2) return 0;
  const g = (s: string) => new Set(Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)));
  const ga = g(x);
  const gb = g(y);
  let hit = 0;
  for (const t of ga) if (gb.has(t)) hit++;
  return hit ? (2 * hit) / (ga.size + gb.size) : 0;
}

/* ----------------------------------------------------------------------------
   英文缩写整词 + 中文同现（复合证据）
   ----------------------------------------------------------------------------
   真实招聘标题里，最要紧的那个词常常是个英文缩写：「资深平台 PM」「模型策略 PM」
   「SRE（基础架构）」。原来这些标题一个产品岗都搜不到——反向命中要求岗位名整串落在
   输入里，而「Enterprise PM」「产品经理」都不是「平台pm」的子串；两字的「pm」又被
   最小长度挡在门外（那道门是为了不让「运营」去咬长标题，挡得对）。结果「资深平台 PM」
   给出的候选是 PMO、平台运营、平台治理，全不对。

   缩写按整词认（英文有词界，中文连着写没有），但单独一个缩写不算证据：
   「agent」在人工智能里是智能体，在保险里是代理人——只按它匹配，保险经纪就会跟
   Agent 岗并排站着。所以要求缩写和中文那半同时对上：中文取二字窗口（「模型策略 PM」
   的窗口是模型/型策/策略，「策略」对上「策略产品经理」），标题整串没有中文时，
   缩写自己算。两个独立信号同时命中，才给这一档分。
---------------------------------------------------------------------------- */
function latinWords(s: string): string[] {
  return (s.toLowerCase().match(/[a-z][a-z0-9.+#]*/g) ?? []).filter((w) => w.length >= 2);
}
function cjkGrams(s: string): string[] {
  const out: string[] = [];
  for (const run of s.match(/[一-鿿]{2,}/g) ?? []) {
    for (let i = 0; i + 2 <= run.length; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}
/** field 里含不含 w 这个整词（两边不能再挨着字母或数字） */
function hasLatinWord(field: string, w: string): boolean {
  const edge = (c: string | undefined) => c === undefined || !/[a-z0-9]/.test(c);
  for (let i = field.indexOf(w); i >= 0; i = field.indexOf(w, i + 1)) {
    if (edge(field[i - 1]) && edge(field[i + w.length])) return true;
  }
  return false;
}

/**
 * 一组字段里最好的那个命中，分档给分。档位之间留足间距——同一档里再按 hot、
 * 按岗位名优先于别名细分，免得「保险产品经理」这种带了通用别名的岗位把真身埋掉。
 */
function bestHit(fields: string[], ql: string, core: string): number {
  let s = -1;
  /* 单个拉丁字母当不了「以它开头」的依据（中文一个字可以：搜「财」要出财务那些）。
     少了这道闸，任何把核心词削到一个字母的输入都会命中几百个岗位。 */
  const stemOk = core.length >= 2 || /[一-鿿]/.test(core);
  for (const f of fields) {
    if (!f) continue;
    if (f === ql || f === core) return 300;
    // 岗位名以输入开头：正在打字
    if (stemOk && f.startsWith(core)) s = Math.max(s, 220);
    // 岗位名 ⊂ 输入：真实招聘标题走这条。覆盖得越多越可信；两字词要覆盖四成起，
    // 否则「运营」会命中每一条带这两个字的标题
    if (f.length >= minRevLen(f)) {
      const target = core.includes(f) ? core : ql.includes(f) ? ql : "";
      if (target && f.length / target.length >= minCover(f)) {
        // 长词命中比短词命中可信，同时覆盖得多的排前面
        s = Math.max(s, 120 + Math.min(40, f.length * 5) + Math.round(40 * (f.length / target.length)));
      }
    }
    // 输入 ⊂ 岗位名的中段：探索式搜索
    const i = stemOk ? f.indexOf(core) : -1;
    if (i > 0) s = Math.max(s, 120 - Math.min(i, 40));
  }
  return s;
}

/** 带分数的搜索。作战室的候选排序要用分数当主序，不能只按「怎么命中的」分档。 */
export function searchRolesScored(q: string, limit = 40): { role: FlatCatRole; score: number }[] {
  const ql = squash(q);
  if (!ql) return [];
  const core = squash(normalizeTitle(q)) || ql;
  const qWords = latinWords(q);
  const qGrams = cjkGrams(q);
  const qNoCjk = !/[一-鿿]/.test(q);
  const scored: { r: FlatCatRole; s: number }[] = [];
  for (const r of ALL_CAT_ROLES) {
    // 岗位名整体优先于别名：别名是给「各平台叫法」用的，不该压过真身
    const byName = bestHit([squash(r.name.zh), squash(r.name.en)], ql, core);
    const byAlias = bestHit(r.aliases.map(squash), ql, core);
    let s = Math.max(byName, byAlias === 300 ? 260 : byAlias - 10);
    // 族名与行业名只作兜底：搜「金融」该出金融的岗，但不该压过岗位名本身的命中
    if (s < 0) {
      for (const f of [squash(r.familyName.zh), squash(r.industryName.zh)]) {
        if (f && f.includes(core)) s = Math.max(s, 60);
      }
    }
    // 近义标题：「品牌营销经理」对「市场营销」这类，给弱候选而不是给空
    if (s < 0) {
      const d = dice(core, squash(r.name.zh));
      if (d >= 0.3) s = 30 + Math.round(40 * d);
    }
    // 英文缩写整词 + 中文同现，理由见上面那段
    if (qWords.length) {
      const raw = [r.name.zh, r.name.en, ...r.aliases].map((f) => f.toLowerCase());
      const hitW = qWords.filter((w) => raw.some((f) => hasLatinWord(f, w)));
      if (hitW.length && (qNoCjk || qGrams.some((g) => raw.some((f) => f.includes(g))))) {
        const longest = Math.min(5, Math.max(...hitW.map((w) => w.length)));
        s = Math.max(s, 130 + 6 * longest + 14 * (hitW.length - 1) + (qNoCjk ? 0 : 20));
      }
    }
    if (s < 0) continue;
    // 线上面试高频岗同分时排前面——这是这个产品的主战场
    if (r.hot) s += 15;
    scored.push({ r, s });
  }
  return scored
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => ({ role: x.r, score: x.s }));
}

export function searchRoles(q: string, limit = 40): FlatCatRole[] {
  return searchRolesScored(q, limit).map((x) => x.role);
}

/** 统计——首屏 / 交接文档用 */
export const CATALOG_STATS = {
  industries: CATALOG_INDUSTRIES.length,
  families: CATALOG_INDUSTRIES.reduce((n, i) => n + i.families.length, 0),
  roles: ALL_CAT_ROLES.length,
};
