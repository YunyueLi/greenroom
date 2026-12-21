import type { AtlasInterview } from "./atlas";

export const IV_PART5: Record<string, AtlasInterview> = {
  /* ── 广告 / 营销代理 (agency) ── */
  "ad-account-lead": {
    screens: { zh: "能不能扛住难缠客户、把账户做大做稳，同时护住创意团队不被带偏", en: "Can they hold a tough client, grow the account, and shield the creatives" },
    asks: [
      { zh: "讲一个你把快流失的客户救回来的例子", en: "A time you saved an account about to leave" },
      { zh: "客户临时砍预算又不肯降要求，你怎么谈", en: "Client cuts budget but not scope — how do you negotiate" },
      { zh: "创意团队和客户期望对不上，你怎么处理", en: "Creatives and client misaligned — what do you do" },
      { zh: "你负责的账户去年营收怎么变的，你做了什么", en: "How did your account's revenue move, and why" },
    ],
    insider: { zh: "强的人谈账户增长和客户的决策链，弱的人只会复述客户说了什么、当传话筒", en: "Strong talks growth and the client's decision chain; weak just relays messages" },
    followups: [
      { zh: "你怎么判断一个客户值不值得继续投人力", en: "How do you decide if an account is worth staffing" },
      { zh: "客户对接人和他老板意见相左时你怎么办", en: "When the client contact and their boss disagree" },
    ],
  },
  "ad-researcher": {
    screens: { zh: "能不能把模糊的生意问题设计成靠谱调研，挖出策略用得上的洞察", en: "Can they design real research and surface a usable insight" },
    asks: [
      { zh: "一个定性定量都要用的项目，你怎么设计", en: "How do you design a mixed qual and quant study" },
      { zh: "样本小、预算紧，你怎么保证结论站得住", en: "Small sample, tight budget — how do you keep findings sound" },
      { zh: "你挖到过反直觉的消费者洞察吗，怎么验证的", en: "A counterintuitive insight you found and validated" },
    ],
    insider: { zh: "强的人给能改创意方向的洞察，弱的人把问卷结果念一遍", en: "Strong delivers an insight that redirects the work; weak recites survey results" },
    followups: [
      { zh: "焦点小组里有人主导发言把讨论带偏了，你怎么处理", en: "A dominant voice skews a focus group — what do you do" },
    ],
  },
  "ad-strategist": {
    screens: { zh: "能不能把一堆信息收敛成锋利洞察，写出激发好创意的 brief", en: "Can they distill mess into a sharp insight and an inspiring brief" },
    asks: [
      { zh: "挑一个你写过的 brief，讲你怎么从洞察走到创意方向", en: "Walk a brief from insight to creative direction" },
      { zh: "客户要把所有卖点都塞进去，你怎么砍到一个核心主张", en: "Client wants every message — how do you cut to one" },
      { zh: "一个平庸的品类，你怎么找到差异化的说法", en: "A dull category — how do you find a differentiated angle" },
    ],
    insider: { zh: "强的人说得清洞察是什么、为什么是它，弱的人把策略写成谁都不反对的正确废话", en: "Strong names the insight and why; weak writes strategy no one can disagree with" },
    followups: [
      { zh: "你的 brief 出的创意客户不买，你怎么判断是策略还是创意的问题", en: "Client rejects the work — strategy or execution problem" },
    ],
  },
  "ad-copywriter": {
    screens: { zh: "看作品本身，能不能想出概念、写出有记忆点又贴品牌声音的文案", en: "Portfolio: can they land a concept and a memorable, on-voice line" },
    asks: [
      { zh: "挑作品集里你最得意的一个，讲从 brief 到成稿的过程", en: "Your best piece — brief to final" },
      { zh: "同一个产品，用三种完全不同的调性各写一句 slogan", en: "One product, three tones, one line each" },
      { zh: "你被毙得最狠的一稿是什么，后来怎么改的", en: "Your hardest kill, and how you revised" },
    ],
    insider: { zh: "有概念打底再落到文字的是真文案，只堆辞藻和谐音梗的没有内核", en: "A real writer has a concept first; wordplay alone is empty" },
    followups: [
      { zh: "美术指导想的画面和你的文案打架，你们怎么收敛", en: "When the art direction fights your copy" },
    ],
  },
  "ad-art-director": {
    screens: { zh: "看审美和概念，能不能定视觉方向、带设计团队、在客户面前守住创意", en: "Taste and concept — set direction, lead designers, defend the work" },
    asks: [
      { zh: "作品集里挑一个战役，讲视觉概念怎么来的", en: "A campaign — where the visual concept came from" },
      { zh: "客户说想要高级但说不清，你怎么翻译成执行", en: "Client wants premium but can't define it — how do you translate" },
      { zh: "你怎么带一个比你资深的设计师", en: "How do you lead a designer more senior than you" },
    ],
    insider: { zh: "强的人讲得清视觉背后的想法和取舍，弱的人只会说好看、跟着流行趋势走", en: "Strong explains the thinking behind the visuals; weak just says it looks good" },
    followups: [
      { zh: "预算只够做一半的执行水准，你怎么保住创意的核心", en: "Half the budget — how do you protect the core idea" },
    ],
  },
  "ad-designer": {
    screens: { zh: "看执行手上功夫、软件熟练度和出稿速度，能不能接住方向做成干净的稿", en: "Craft, tool fluency, speed — can they execute clean from direction" },
    asks: [
      { zh: "作品集里哪些是你独立做的，哪些是跟着做的", en: "Which pieces were solo versus team" },
      { zh: "给你一个方向和一天时间，你怎么排做稿的优先级", en: "One day, one brief — how do you prioritize" },
      { zh: "同一套视觉要适配十几个尺寸的物料，你怎么做不崩", en: "One visual across a dozen formats — how do you keep it clean" },
    ],
    insider: { zh: "强的人接到含糊方向会先问清楚再动手，弱的人闷头做完全跑偏还得返工", en: "Strong clarifies vague direction first; weak charges off and reworks" },
    followups: [
      { zh: "美术指导给的反馈你不认同，你怎么处理", en: "You disagree with your AD's feedback — what now" },
    ],
  },
  "ad-producer": {
    screens: { zh: "能不能把定稿创意按预算和排期做成物料，管住供应商和现场突发", en: "Turn approved ideas into assets on time and budget, run vendors" },
    asks: [
      { zh: "拍摄当天场地或天气出问题，你怎么救", en: "Shoot day goes wrong — how do you save it" },
      { zh: "创意想要的效果超预算了，你怎么谈到能做的版本", en: "The idea is over budget — how do you land a doable version" },
      { zh: "你怎么选和管外部供应商，报价怎么砍", en: "How do you pick, manage, and negotiate vendors" },
    ],
    insider: { zh: "强的人在创意可行性上早早介入，弱的人等定稿才发现做不出来或超支", en: "Strong flags feasibility early; weak finds out at final approval" },
    followups: [
      { zh: "后期反复改导致要超期，你怎么和客户与创意重定预期", en: "Endless revisions blow the timeline — how do you reset" },
    ],
  },
  "ad-traffic": {
    screens: { zh: "能不能把各线物料按排期收齐、卡住节点，推着战役往上线走", en: "Can they assemble deliverables to schedule and push to the gate" },
    asks: [
      { zh: "好几个项目同时抢同一个设计师，你怎么排", en: "Projects fight over one designer — how do you schedule" },
      { zh: "创意线一直拖稿快赶不上媒介排期，你怎么办", en: "Creative slips against the media flight — what do you do" },
      { zh: "你用什么方式盯进度，怎么让人愿意配合你催", en: "How do you track progress and get people to respond" },
    ],
    insider: { zh: "强的人提前看到瓶颈把冲突消化掉，弱的人到交稿期限那天才发现物料没齐", en: "Strong spots the bottleneck early; weak discovers gaps at the deadline" },
    followups: [
      { zh: "客户临时插一个急单，你怎么重排不搞崩现有排期", en: "A rush job drops in — how do you reslot without breaking the plan" },
    ],
  },
  "ad-media-planner": {
    screens: { zh: "能不能按受众和目标搭出合理的媒介组合，讲清预算为什么这么分", en: "Build a mix that fits audience and objective, justify the split" },
    asks: [
      { zh: "给你一个目标人群和预算，你怎么定渠道组合", en: "Audience and budget — how do you set the channel mix" },
      { zh: "品牌曝光和效果转化都要，预算怎么切", en: "Brand and performance both — how do you split budget" },
      { zh: "你怎么评估一个新渠道值不值得试", en: "How do you decide whether to test a new channel" },
    ],
    insider: { zh: "强的人从受众的触媒习惯倒推渠道，弱的人套模板抄上一个案子的组合", en: "Strong reasons from media habits; weak copies the last plan" },
    followups: [
      { zh: "投中发现主力渠道效果不行，你怎么当机立断调预算", en: "A core channel underperforms mid-flight — how do you shift" },
    ],
  },
  "ad-media-buyer": {
    screens: { zh: "能不能真上手采买和优化，控住成本和 pacing，把计划投出效果", en: "Hands-on buying and optimization, cost and pacing control" },
    asks: [
      { zh: "一条广告 CPA 越投越高，你按什么顺序排查", en: "CPA keeps rising — what is your debug order" },
      { zh: "预算快花超了但还没到量，你怎么调", en: "Pacing ahead of budget but volume short — how do you adjust" },
      { zh: "手动优化和依赖平台自动出价，你怎么权衡", en: "Manual optimization versus platform auto-bidding" },
    ],
    insider: { zh: "盯转化和后端 ROI 的是老手，只看点击率、花完预算就交差的是新手", en: "Pros watch conversion and back-end ROI; rookies watch CTR and spend" },
    followups: [
      { zh: "平台算法一次更新把你的账户跑崩了，你怎么应对", en: "A platform update tanks your account — what do you do" },
    ],
  },
  "ad-analyst": {
    screens: { zh: "能不能把投放数据算成诚实复盘，给出下一轮能改的动作", en: "Turn campaign data into an honest readout with a next action" },
    asks: [
      { zh: "战役效果不好，你怎么定位是创意、媒介还是受众的问题", en: "Weak results — creative, media, or audience" },
      { zh: "归因模型结论打架，你信哪个、怎么跟客户解释", en: "Attribution models disagree — which one, and how do you explain" },
      { zh: "你做过最有用的一份复盘改变了什么决策", en: "A readout that actually changed a decision" },
    ],
    insider: { zh: "强的人的复盘直接指向下一步怎么改，弱的人堆一堆图表没有结论", en: "Strong's readout points to the next move; weak just dumps charts" },
    followups: [
      { zh: "客户只想看好看的数字，你怎么把坏消息讲出来还不失信任", en: "Client wants only good numbers — how do you deliver bad news" },
    ],
  },
  "ad-review": {
    screens: { zh: "能不能在上线前挡住品牌、法律、事实错误，把客户审稿的来回控制住、尽快定稿", en: "Catch brand, legal, and factual errors, converge the sign-off loop" },
    asks: [
      { zh: "你怎么建一套审稿清单，重点查什么", en: "How do you build a review checklist — what matters most" },
      { zh: "客户来回改了七八轮还不签字，你怎么打破僵局", en: "Seven rounds and no sign-off — how do you break it" },
      { zh: "一个错漏上线了，你怎么复盘流程哪里漏了", en: "An error shipped — how do you fix the process" },
    ],
    insider: { zh: "强的人分得清必须改的硬伤和客户的个人偏好，弱的人把所有意见一视同仁、没完没了", en: "Strong separates real defects from client taste; weak treats every note equally" },
    followups: [
      { zh: "创意坚持某个做法但有合规风险，你怎么裁", en: "Creative insists on something with compliance risk — how do you rule" },
    ],
  },

  /* ── 企业软件 / 云平台 (cloud) ── */
  "cl-hw": {
    screens: { zh: "看服务器与机架级硬件设计的真功夫，散热、供电、信号完整性和规模化成本", en: "Real server and rack design depth — thermals, power, signal integrity, cost at scale" },
    asks: [
      { zh: "一款新服务器散热压不住，你从哪几个方向下手", en: "A server runs too hot — where do you start" },
      { zh: "你怎么在性能、功耗和单机成本之间做取舍", en: "Trading off performance, power, and unit cost" },
      { zh: "大批量上线后出现批次性硬件故障，你怎么定位根因", en: "Batch-wide hardware failures in the fleet — how do you find root cause" },
    ],
    insider: { zh: "强的人从整机柜和 TCO 想问题，弱的人只盯单块板子的参数好不好看", en: "Strong thinks in racks and TCO; weak fixates on one board's specs" },
    followups: [
      { zh: "一个新加速卡的供电和散热和现有机架不兼容，你怎么权衡", en: "A new accelerator doesn't fit the rack's power and cooling — what gives" },
    ],
  },
  "cl-net": {
    screens: { zh: "能不能设计出不成为瓶颈的机房网络，拓扑、带宽、延迟和冗余怎么权衡", en: "Design a datacenter network that isn't the bottleneck" },
    asks: [
      { zh: "给你一个新机房，你怎么规划网络拓扑", en: "A new datacenter — how do you plan the topology" },
      { zh: "东西向流量暴涨把网络打满了，你怎么扩", en: "East-west traffic saturates the fabric — how do you scale" },
      { zh: "你怎么设计冗余让单点故障不影响业务", en: "How do you design redundancy against single points of failure" },
    ],
    insider: { zh: "强的人按流量模型和故障域来设计，弱的人只堆带宽和设备、不算收敛比", en: "Strong designs from traffic model and fault domains; weak just adds bandwidth" },
    followups: [
      { zh: "成本要砍但可用性不能降，你在拓扑上怎么取舍", en: "Cut cost without cutting availability — what do you trade" },
    ],
  },
  "cl-dcops": {
    screens: { zh: "看机房上架和系统运维的实操，出故障时的排查纪律和应急能力", en: "Hands-on rack and systems ops, incident discipline" },
    asks: [
      { zh: "一台服务器半夜宕了，你的排查顺序是什么", en: "A server dies at 3am — your triage order" },
      { zh: "你怎么做批量上架不出错，靠什么保证一致性", en: "Bulk provisioning without errors — how do you keep it consistent" },
      { zh: "机房温度告警了，你先做什么", en: "A thermal alarm fires — first move" },
    ],
    insider: { zh: "靠 runbook 和自动化把重复操作标准化的才扛得住规模，每次手动救火全凭记忆的迟早翻车", en: "Standardizing with runbooks and automation scales; firefighting from memory doesn't" },
    followups: [
      { zh: "同一个故障反复出现，你怎么从根上解决而不是每次重启", en: "A recurring failure — how do you fix root cause instead of rebooting" },
    ],
  },
  "cl-cloud": {
    screens: { zh: "能不能把物理算力做成弹性 IaaS，做虚拟化、自动化供给和基础设施即代码", en: "Turn physical capacity into elastic IaaS — virtualization, automation, IaC" },
    asks: [
      { zh: "你怎么设计一个能自动扩缩容的计算资源池", en: "Design an auto-scaling compute pool" },
      { zh: "用户申请资源经常要等很久，你怎么优化供给流程", en: "Provisioning is slow — how do you speed it up" },
      { zh: "你写过的 IaC 怎么保证环境一致、不漂移", en: "How does your IaC prevent config drift" },
    ],
    insider: { zh: "强的人一切资源靠代码和自动化交付，弱的人还在手动开机器、点控制台", en: "Strong delivers everything as code; weak still clicks the console" },
    followups: [
      { zh: "一个租户把共享资源吃满影响了别人，你怎么做隔离", en: "One tenant starves the rest — how do you isolate" },
    ],
  },
  "cl-sre": {
    screens: { zh: "看可靠性工程的体系，SLO 和错误预算的思路、故障指挥、用自动化消灭重复劳动", en: "Reliability system — SLOs, error budgets, incident command, cutting toil" },
    asks: [
      { zh: "你怎么定一个服务的 SLO，错误预算用来干什么", en: "How do you set an SLO — what is the error budget for" },
      { zh: "讲一次你指挥的重大故障，怎么止损和复盘", en: "A major incident you ran — mitigation and postmortem" },
      { zh: "手动运维占比太高，你怎么系统性减下来", en: "Too much toil — how do you cut it systematically" },
    ],
    insider: { zh: "强的人用错误预算平衡稳定和发布速度，弱的人追求零宕机结果拖垮了迭代", en: "Strong balances stability and velocity with the budget; weak chases zero downtime" },
    followups: [
      { zh: "开发团队烧光了错误预算还要上新功能，你怎么谈", en: "Dev burned the budget but wants to ship — how do you negotiate" },
    ],
  },
  "cl-sec": {
    screens: { zh: "能不能设定安全基线和合规护栏，既挡住威胁又不把业务卡死", en: "Set baselines and guardrails that secure without blocking the business" },
    asks: [
      { zh: "你怎么给一个云环境做威胁建模", en: "How do you threat-model a cloud environment" },
      { zh: "一个高危漏洞爆出来，你的响应流程是什么", en: "A critical vulnerability drops — your response flow" },
      { zh: "安全要求和研发效率冲突，你怎么平衡", en: "Security requirements versus velocity — how do you balance" },
    ],
    insider: { zh: "强的人按风险分级、把护栏做成默认安全，弱的人一刀切全禁、逼着业务绕过去", en: "Strong risk-tiers and defaults to secure; weak blanket-bans and gets bypassed" },
    followups: [
      { zh: "你发现有人用影子 IT 绕过你的管控，你怎么处理", en: "Shadow IT bypassing your controls — what do you do" },
    ],
  },
  "cl-plat": {
    screens: { zh: "能不能把中间件和容器编排做成开发者自助的平台，把平台当产品做", en: "Build a self-service platform and treat it as a product" },
    asks: [
      { zh: "你怎么设计一条让开发者少踩坑的黄金路径", en: "Design a golden path that keeps devs out of trouble" },
      { zh: "平台做出来没人用，你怎么找原因", en: "Nobody uses the platform — how do you find out why" },
      { zh: "你怎么在标准化和给业务留灵活度之间平衡", en: "Standardization versus flexibility for teams" },
    ],
    insider: { zh: "强的人把开发者当客户做体验，弱的人堆了一套工具却没人愿意用", en: "Strong treats devs as customers; weak ships tools no one adopts" },
    followups: [
      { zh: "一个大业务方要你为它单独破例改平台，你怎么权衡", en: "A big team wants a platform exception — how do you weigh it" },
    ],
  },
  "cl-dba": {
    screens: { zh: "看数据库性能调优和高可用的深度，线上出问题能不能快速定位", en: "DB tuning, availability, and fast production diagnosis" },
    asks: [
      { zh: "一条线上慢查询拖垮了库，你怎么排查和处理", en: "A slow query is killing the DB — how do you handle it" },
      { zh: "你怎么设计备份和恢复，RPO 和 RTO 怎么定", en: "Design backup and recovery — how do you set RPO and RTO" },
      { zh: "主从延迟越来越大，可能是哪些原因", en: "Replication lag keeps growing — what are the likely causes" },
    ],
    insider: { zh: "从执行计划和锁等待入手的是内行，只会加索引、加配置的治标不治本", en: "Insiders read query plans and lock waits; the rest just add indexes and RAM" },
    followups: [
      { zh: "一个大表要在线改结构、不能停服，你怎么做", en: "Alter a huge table online with no downtime — how" },
    ],
  },
  "cl-backend": {
    screens: { zh: "看后端系统设计和编码，API 与数据建模的功底，能不能写出可维护的代码", en: "System design, API and data modeling, maintainable code" },
    asks: [
      { zh: "设计一个多租户的 SaaS 后端，数据怎么隔离", en: "Design a multi-tenant backend — how do you isolate data" },
      { zh: "一个接口越来越慢，你怎么定位和优化", en: "An endpoint is getting slow — diagnose and fix it" },
      { zh: "你怎么设计一个对外的 API，版本怎么管", en: "Design a public API — how do you version it" },
    ],
    insider: { zh: "先把数据模型和边界想清楚再动手的是好手，上来就写代码的后面全在打补丁", en: "Strong nails the data model and boundaries first; weak codes then patches forever" },
    followups: [
      { zh: "一个功能既要快上线又不想埋技术债，你怎么取舍", en: "Ship fast without burying debt — how do you trade off" },
    ],
  },
  "cl-pm": {
    screens: { zh: "看企业软件的产品判断，怎么排优先级、平衡买单人和使用者、盯留存和增购", en: "B2B product sense — prioritization, buyer versus user, retention and expansion" },
    asks: [
      { zh: "你怎么决定路线图上哪个功能先做", en: "How do you decide what ships first" },
      { zh: "一个大客户要一个别人都不要的功能，你做不做", en: "A big customer wants a feature no one else does — do you build it" },
      { zh: "你用什么指标判断一个 B 端功能成不成功", en: "What metrics tell you a B2B feature worked" },
    ],
    insider: { zh: "强的人分得清买单的人和用的人要的不一样，弱的人被最大声的客户牵着走", en: "Strong separates buyer needs from user needs; weak follows the loudest customer" },
    followups: [
      { zh: "销售为了签单承诺了一个还没有的功能，你怎么处理", en: "Sales promised a feature that doesn't exist — what now" },
    ],
  },
  "cl-sa": {
    screens: { zh: "看售前的技术方案设计和沟通，能不能拿下技术验证、把方案的规模估对", en: "Pre-sales design and communication — win the eval, size it right" },
    asks: [
      { zh: "客户需求超出产品能力边界，你怎么设计方案", en: "Needs exceed the product — how do you design around it" },
      { zh: "一次 POC 你怎么定成功标准、怎么推进", en: "How do you define success for a POC and drive it" },
      { zh: "客户的技术负责人质疑你的架构，你怎么应对", en: "The customer's tech lead challenges your design" },
    ],
    insider: { zh: "强的人按客户真实场景设计、也敢说什么做不了，弱的人为签单什么都答应、埋下交付雷", en: "Strong designs to the real use case and says no; weak promises anything to close" },
    followups: [
      { zh: "你设计的方案交付团队说做不出来，你怎么办", en: "Delivery says your design can't be built — now what" },
    ],
  },
  "cl-impl": {
    screens: { zh: "能不能把方案真正部署上线，管住项目范围和进度，让客户按时用起来", en: "Deploy and go live, manage scope and timeline to on-time adoption" },
    asks: [
      { zh: "上线过程中客户不断加需求，你怎么管范围", en: "Scope keeps creeping during rollout — how do you manage it" },
      { zh: "一次交付延期了，你怎么和客户重建信任", en: "A delivery slipped — how do you rebuild trust" },
      { zh: "客户环境和标准方案对不上，你怎么调", en: "The customer environment doesn't match the standard — how do you adapt" },
    ],
    insider: { zh: "强的人早早管住范围和预期，弱的人有求必应、把交付拖成无底洞", en: "Strong controls scope and expectations early; weak says yes until it's bottomless" },
    followups: [
      { zh: "客户内部两个部门要的东西互相矛盾，你怎么推进", en: "Two customer teams want opposite things — how do you proceed" },
    ],
  },
  "cl-csm": {
    screens: { zh: "能不能把客户用起来、续下去、买更多，看得懂健康度、防得住流失", en: "Drive adoption, renewal, expansion; read health and prevent churn" },
    asks: [
      { zh: "一个大客户续费前用量在往下掉，你怎么救", en: "A big account's usage is dropping before renewal — how do you save it" },
      { zh: "你用什么信号判断一个客户要流失", en: "What signals tell you a customer is about to churn" },
      { zh: "客户没把产品用起来，你怎么判断是产品问题还是采用问题", en: "Low usage — product problem or adoption problem" },
    ],
    insider: { zh: "盯着客户实际拿到的业务价值才留得住客户，把自己做成免费客服、只会接工单的留不住", en: "Track the value the customer actually gets, or you become free support" },
    followups: [
      { zh: "客户要的价值产品暂时给不了，你怎么稳住这一年的续费", en: "The value they want isn't ready — how do you hold the renewal" },
    ],
  },
};
