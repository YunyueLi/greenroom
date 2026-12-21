import type { AtlasInterview } from "./atlas";

export const IV_PART4: Record<string, AtlasInterview> = {
  /* ===== 影视 / 剧集制作 (film) ===== */
  "film-writer": {
    screens: { zh: "能不能把人物和结构立住，而不只是会写漂亮台词；改稿时肯不肯为整体牺牲自己偏爱的段落", en: "Can they anchor character and structure, and cut favorite bits for the whole" },
    asks: [
      { zh: "这个剧本的主线冲突用一句话说清是什么？", en: "State the central conflict in one line" },
      { zh: "第二幕塌了你怎么救？", en: "How do you fix a sagging second act" },
      { zh: "制片说预算砍掉一场大戏，你怎么改还不伤故事？", en: "A big scene is cut for budget — how do you adapt" },
      { zh: "主角的动机是什么，观众什么时候开始信他？", en: "What's the lead's want, when do we believe it" },
    ],
    insider: { zh: "高手先讲人物想要什么、障碍在哪，弱的上来就复述情节和金句", en: "Strong lead with the character's want; weak recap plot and one-liners" },
    followups: [
      { zh: "你写过最狠的一次删改是删了什么？", en: "Your most brutal self-cut" },
      { zh: "怎么判断一场戏该留还是该砍？", en: "How do you decide a scene stays or goes" },
    ],
  },
  "film-director": {
    screens: { zh: "有没有清晰的整体视听构想，能不能在演员、摄影、时间三重压力下当场取舍", en: "A clear audiovisual vision and the judgment to cut on set" },
    asks: [
      { zh: "拿到这个本子，你想让观众记住哪一个画面？", en: "One image you want the audience to keep" },
      { zh: "演员和你对角色理解不一致，怎么办？", en: "The actor reads the role differently — what now" },
      { zh: "当天落后两小时，剩三场戏你怎么取舍？", en: "Two hours behind, three scenes left — triage" },
      { zh: "你怎么跟摄影指导讲一场戏的调度？", en: "How do you brief the DP on blocking" },
    ],
    insider: { zh: "强的能把抽象意图翻成具体的镜头和调度，弱的只会说感觉和氛围", en: "Strong turn intent into concrete shots; weak talk only mood" },
    followups: [
      { zh: "哪场戏你现场推翻了原分镜，为什么？", en: "A scene where you scrapped the storyboard on set" },
      { zh: "怎么在不夺权的前提下调整表演？", en: "How do you adjust a performance without taking over" },
    ],
  },
  "film-producer": {
    screens: { zh: "能不能同时抓住钱、进度和创作三条线，出问题时先保什么", en: "Hold money, schedule and creative at once, and know what to protect" },
    asks: [
      { zh: "这个项目立项，你最先看哪三个数？", en: "First three numbers you check on greenlight" },
      { zh: "开机后主演档期出问题，你怎么办？", en: "Lead's availability breaks after start — handle it" },
      { zh: "超支 15%，你从哪里省？", en: "15% over budget — where do you cut" },
      { zh: "导演要加一场戏，制片主任说没钱，你怎么定？", en: "Director wants a scene, UPM says no money — you decide" },
    ],
    insider: { zh: "强的守住创作红线只砍可替代项，弱的一刀切砍到伤片子", en: "Strong cut only the replaceable; weak slash into the film" },
    followups: [
      { zh: "你怎么在开机前就把最大的风险摁下去？", en: "How do you kill the biggest risk pre-shoot" },
      { zh: "哪次你扛住压力没砍关键戏？", en: "A time you held the line on a key scene" },
    ],
  },
  "film-dop": {
    screens: { zh: "镜头语言是否服务叙事，能不能带灯光和机械组把方案落在预算和时间里", en: "Does the camera serve story and land within budget and time" },
    asks: [
      { zh: "这场夜戏你打算怎么用光讲情绪？", en: "How would you light this night scene for emotion" },
      { zh: "导演要一个长镜头，现场空间不够，怎么办？", en: "Director wants a oner, space is tight" },
      { zh: "预算只够租一天斯坦尼康，你怎么排？", en: "One day of Steadicam — how do you schedule it" },
      { zh: "你怎么定一部片子的整体影调？", en: "How do you set a film's overall look" },
    ],
    insider: { zh: "高手从故事和人物出发定光位和运动，弱的堆器材参数和炫技运镜", en: "Strong light from story; weak flaunt gear specs and moves" },
    followups: [
      { zh: "你和调色师怎么在前期就对齐影调？", en: "How do you align the look with the colorist early" },
      { zh: "自然光突变时你怎么保证镜头能接？", en: "Light shifts outdoors — how do you keep shots matching" },
    ],
  },
  "film-production-designer": {
    screens: { zh: "能不能把导演的抽象意图变成一整套可执行、可控预算的视觉世界观", en: "Turn intent into one coherent, budgetable visual world" },
    asks: [
      { zh: "你怎么给这个年代和地域定一套视觉基调？", en: "Set a visual tone for this era and place" },
      { zh: "预算有限，一堂景你优先砸钱在哪？", en: "Limited budget — where do you spend on a set" },
      { zh: "怎么保证置景、道具、服化的色调统一？", en: "How do you keep sets, props and costume in one palette" },
      { zh: "跟摄影指导冲突时，画面归谁定？", en: "Clash with the DP — who owns the frame" },
    ],
    insider: { zh: "强的先建世界观逻辑再落到细节，弱的堆参考图和好看单品没有统一语言", en: "Strong build a world logic first; weak pile references with no language" },
    followups: [
      { zh: "哪个细节是观众注意不到但你坚持要做的？", en: "A detail no one notices that you insist on" },
      { zh: "怎么在实景和搭景之间取舍？", en: "How do you choose location vs built set" },
    ],
  },
  "film-set-designer": {
    screens: { zh: "能不能把美术概念翻成可施工的图纸，兼顾拍摄机位、走位和安全", en: "Turn concept into buildable drawings that account for camera, blocking, safety" },
    asks: [
      { zh: "拿到概念图，你怎么变成能开工的施工图？", en: "From concept art to construction drawings" },
      { zh: "这堂景要留哪些机位和灯位？", en: "Which camera and light positions do you leave" },
      { zh: "工期只剩一半，你怎么保重点？", en: "Half the build time left — protect what" },
      { zh: "拆装景怎么设计才方便转场？", en: "How do you design a set for quick strike" },
    ],
    insider: { zh: "高手画图时就预留了机位、灯位和拆装逻辑，弱的只管好看不管怎么拍", en: "Strong leave room for camera, lights and strike; weak just make it pretty" },
    followups: [
      { zh: "墙能不能拆、活动件怎么留，你怎么跟摄影组确认？", en: "How do you confirm wild walls and moving parts with the camera team" },
    ],
  },
  "film-gaffer": {
    screens: { zh: "能不能把摄影方案安全高效地落地，现场应变和用电安全是硬门槛", en: "Land the camera plan safely and fast — adaptability and power safety" },
    asks: [
      { zh: "摄影师要这种光效，你怎么布？", en: "The DP wants this look — how do you rig it" },
      { zh: "现场电力不够，你怎么调度？", en: "Not enough power on location — what do you do" },
      { zh: "怎么快速还原昨天没拍完那场的光？", en: "How do you rematch yesterday's lighting" },
      { zh: "阴天等光的时候你怎么安排组员？", en: "Waiting on light — how do you keep the crew working" },
    ],
    insider: { zh: "强的懂摄影意图能主动补位，弱的只会等指令、只认瓦数", en: "Strong anticipate the DP's intent; weak wait for orders and count watts" },
    followups: [
      { zh: "一次布光返工是因为什么，后来怎么避免？", en: "A lighting redo — cause and fix" },
    ],
  },
  "film-sound-recordist": {
    screens: { zh: "能不能在嘈杂现场抢到干净可用的同期声，并为后期留好素材", en: "Grab clean usable production sound and leave good material for post" },
    asks: [
      { zh: "外景风大车多，你怎么保对白清晰？", en: "Windy, noisy exterior — how do you keep dialogue clean" },
      { zh: "长镜头走位大，话筒怎么跟？", en: "Wide blocking in a oner — how does the boom track" },
      { zh: "导演不想中断表演，但一条有杂音，怎么办？", en: "A take has noise but the director won't stop" },
      { zh: "你会给后期留哪些声音素材？", en: "What do you record for post to use" },
    ],
    insider: { zh: "高手收音和做标记时就想着后期怎么用，弱的只求现场过得去", en: "Strong record for how post will use it; weak just get by on the day" },
    followups: [
      { zh: "无线话筒串频或啸叫，你现场怎么救？", en: "Wireless interference or feedback — fix it live" },
    ],
  },
  "film-vp-supervisor": {
    screens: { zh: "能不能把实时引擎、LED 墙和实拍摄影三方打通，懂穿帮和延迟的坑", en: "Bridge real-time engine, LED wall and live camera, and know the pitfalls" },
    asks: [
      { zh: "LED 墙拍摄怎么避免摩尔纹和穿帮？", en: "How do you avoid moiré and edge reveals on the wall" },
      { zh: "实时环境和实拍机位怎么做到透视对齐？", en: "How do you align real-time env with the live camera" },
      { zh: "预渲染资产没准备好，现场怎么顶？", en: "Assets aren't ready on the day — what now" },
      { zh: "什么镜头适合上 LED 墙，什么不适合？", en: "Which shots suit the wall, which don't" },
    ],
    insider: { zh: "强的清楚 LED 墙不是万能、知道什么该实拍，弱的把它当省钱噱头", en: "Strong know the wall isn't a cure-all; weak treat it as a cost gimmick" },
    followups: [
      { zh: "相机追踪丢帧或延迟，你怎么排查？", en: "Camera tracking drops or lags — how do you debug" },
      { zh: "怎么跟摄影指导协调墙的亮度和色域？", en: "How do you align wall brightness and gamut with the DP" },
    ],
  },
  "film-editor": {
    screens: { zh: "有没有叙事节奏的判断力，能不能在素材不理想时剪出戏来", en: "Judgment on pace, and cutting a scene out of imperfect footage" },
    asks: [
      { zh: "这场戏两条表演都不完美，你怎么取舍？", en: "Two flawed takes — how do you choose" },
      { zh: "导演和你对一个段落的节奏有分歧，怎么办？", en: "You and the director disagree on pace" },
      { zh: "开场太慢，你从哪里下刀？", en: "The opening drags — where do you cut" },
      { zh: "怎么用剪辑救一场表演不到位的戏？", en: "How do you save a weak performance in the cut" },
    ],
    insider: { zh: "高手服务整体情绪和信息节奏，弱的迷恋单个漂亮镜头舍不得剪", en: "Strong serve overall rhythm; weak cling to single pretty shots" },
    followups: [
      { zh: "你怎么判断一个镜头该停几秒？", en: "How do you decide how long a shot holds" },
      { zh: "试映反馈说中段闷，你怎么改？", en: "Test screening says the middle sags — fix it" },
    ],
  },
  "film-colorist": {
    screens: { zh: "有没有稳定的影调审美，懂技术流程，能听懂导演摄影的模糊描述并落地", en: "A stable eye for tone, the tech flow, and reading vague notes" },
    asks: [
      { zh: "导演说要更高级更电影感，你怎么落成具体调色？", en: "Director wants it more cinematic — make it concrete" },
      { zh: "不同机器不同光线拍的素材怎么统一影调？", en: "How do you match footage from different cameras and light" },
      { zh: "肤色和整体氛围冲突时你怎么平衡？", en: "Skin tone vs overall mood — how do you balance" },
      { zh: "交付多个平台，色彩管理怎么做？", en: "Delivering to many platforms — color management" },
    ],
    insider: { zh: "强的先统一再造型、守住肤色和连贯，弱的一味加对比加饱和求好看", en: "Strong unify then style, protect skin tone; weak just crank contrast and saturation" },
    followups: [
      { zh: "HDR 和 SDR 版本你怎么兼顾？", en: "How do you handle both HDR and SDR" },
    ],
  },
  "film-vfx": {
    screens: { zh: "技术能不能落进真实镜头、经得起大银幕，能不能在交付期限和反复改稿中稳定交付", en: "Does the work sit in a real shot and survive the big screen, on deadline" },
    asks: [
      { zh: "怎么让 CG 元素跟实拍无缝合在一起？", en: "How do you blend CG seamlessly into live plates" },
      { zh: "导演反复改视效，你怎么控制返工？", en: "Endless VFX notes — how do you control rework" },
      { zh: "绿幕素材边缘和反光有问题，你怎么处理？", en: "Bad greenscreen edges and spill — fix it" },
      { zh: "算力和工期有限，一个复杂镜头你怎么拆？", en: "Limited render time — how do you break down a hero shot" },
    ],
    insider: { zh: "高手先把光影和跟踪的匹配做对，弱的先堆模型精度和特效华丽", en: "Strong match light and tracking first; weak chase model detail and flash" },
    followups: [
      { zh: "哪个镜头你返工最多次，卡在哪？", en: "Your most-reworked shot — what blocked it" },
      { zh: "怎么跟剪辑和调色对接交付格式？", en: "How do you align delivery specs with edit and color" },
    ],
  },
  "film-sound-designer": {
    screens: { zh: "能不能用声音建立空间和情绪，把对白、音效、音乐混到一条清晰的线上", en: "Build space and emotion, mix dialogue, FX and music to one clear line" },
    asks: [
      { zh: "一场无对白的戏，你怎么用声音讲情绪？", en: "A dialogue-free scene — carry it with sound" },
      { zh: "对白、环境、配乐打架时你先保谁？", en: "Dialogue, ambience and score fight — who wins" },
      { zh: "怎么给一个空间做出真实的声场？", en: "How do you build a believable soundfield" },
      { zh: "影院和流媒体两套混音你怎么处理？", en: "How do you handle a theatrical and a streaming mix" },
    ],
    insider: { zh: "强的服务叙事和清晰度做减法，弱的堆音效和音乐把画面盖住", en: "Strong subtract to serve story and clarity; weak pile sound over the picture" },
    followups: [
      { zh: "低频和动态范围你怎么控制不让观众难受？", en: "How do you keep bass and dynamics from fatiguing the audience" },
    ],
  },
  "film-qc": {
    screens: { zh: "眼睛够不够毒、标准够不够熟，能不能在交付前把技术和内容问题全揪出来", en: "A sharp eye and the specs to catch every issue before delivery" },
    asks: [
      { zh: "交付前你按什么清单检查一条片子？", en: "What checklist do you run before delivery" },
      { zh: "发现一个疑似穿帮，但重做来不及，你怎么定？", en: "A likely goof but no time to redo — you decide" },
      { zh: "不同平台的技术规范你怎么盯？", en: "How do you track different platforms' delivery specs" },
      { zh: "字幕、分级、合规你会重点看什么？", en: "What do you focus on for subs, rating and compliance" },
    ],
    insider: { zh: "高手按平台规范和送审红线系统性排查，弱的只凭感觉挑明显错误", en: "Strong check against platform specs and review rules; weak spot only obvious errors" },
    followups: [
      { zh: "漏检了一次会怎样，你怎么防？", en: "Cost of a missed defect, and how you prevent it" },
    ],
  },

  /* ===== 半导体 (semiconductor) ===== */
  "sc-architect": {
    screens: { zh: "能不能在性能、功耗、面积、成本之间做出有依据的取舍，并拆成各组能落地的规格", en: "Trade off PPA with evidence and split it into buildable specs" },
    asks: [
      { zh: "给定这个应用场景，你怎么定 PPA 目标？", en: "How do you set PPA targets for this use case" },
      { zh: "算力和功耗冲突，你怎么权衡？", en: "Compute vs power — how do you weigh it" },
      { zh: "怎么决定一个功能做进硬件还是留给软件？", en: "How do you decide hardware vs software for a feature" },
      { zh: "架构定错一个方向，几百万流片费打水漂，你怎么降低这个风险？", en: "A wrong call burns millions on tapeout — how do you de-risk" },
    ],
    insider: { zh: "高手用量化模型和场景负载支撑取舍，弱的凭经验拍脑袋报指标", en: "Strong back trade-offs with models and workloads; weak quote specs from gut" },
    followups: [
      { zh: "你怎么给下游划分清楚接口和规格，避免返工？", en: "How do you spec clean interfaces so teams don't rework" },
      { zh: "怎么给架构留可扩展和试错的余地？", en: "How do you leave room to scale and to be wrong" },
    ],
  },
  "sc-digital-de": {
    screens: { zh: "RTL 写得干不干净、可综合可验证，懂不懂时序、面积、功耗的代价", en: "Is the RTL clean and verifiable, and do they feel timing, area, power cost" },
    asks: [
      { zh: "讲讲你怎么解一个 setup 或 hold 违例？", en: "Walk through fixing a setup or hold violation" },
      { zh: "跨时钟域怎么处理才安全？", en: "How do you safely cross clock domains" },
      { zh: "这段逻辑怎么写综合出来更省面积或更快？", en: "How would you code this to synthesize smaller or faster" },
      { zh: "写 RTL 时你怎么替验证和后端着想？", en: "How does your RTL account for verification and backend" },
    ],
    insider: { zh: "强的写代码时就想着时序、面积、可测，弱的只求功能仿真通过", en: "Strong code with timing, area and testability in mind; weak just pass sim" },
    followups: [
      { zh: "亚稳态是怎么产生的，你怎么防？", en: "What causes metastability and how do you guard it" },
      { zh: "流水线打拍和组合逻辑深度你怎么取舍？", en: "How do you trade pipeline stages against logic depth" },
    ],
  },
  "sc-analog-de": {
    screens: { zh: "有没有真正的电路直觉，懂器件物理、版图寄生和工艺偏差对指标的影响", en: "Real circuit intuition — device physics, layout parasitics, process spread" },
    asks: [
      { zh: "设计一个运放，你怎么权衡增益、带宽和功耗？", en: "Design an op-amp — trade off gain, bandwidth, power" },
      { zh: "怎么处理 PVT 变化对指标的影响？", en: "How do you handle PVT variation on your specs" },
      { zh: "版图寄生怎么影响你的电路，你怎么应对？", en: "How do layout parasitics hit your circuit, and your fix" },
      { zh: "失调和噪声你怎么压？", en: "How do you suppress offset and noise" },
    ],
    insider: { zh: "高手把版图、工艺角、匹配当设计的一部分，弱的只在原理图上仿真好看", en: "Strong treat layout, corners and matching as design; weak only look good in schematic sim" },
    followups: [
      { zh: "一次流片回来指标不对，你怎么定位是设计还是版图问题？", en: "Silicon misses spec — design or layout, how do you tell" },
      { zh: "怎么做 corner 和蒙特卡洛验证？", en: "How do you run corner and Monte Carlo verification" },
    ],
  },
  "sc-dv": {
    screens: { zh: "会不会系统性地找 bug，懂覆盖率、约束随机和验证收敛，而不是只写几个定向用例", en: "Do they find bugs systematically with coverage and constrained-random" },
    asks: [
      { zh: "你怎么判断一个模块验证得够不够？", en: "How do you decide a block is verified enough" },
      { zh: "覆盖率上到 100% 就没 bug 了吗？", en: "Does 100% coverage mean no bugs" },
      { zh: "怎么搭一个 UVM 环境验证这个模块？", en: "How would you build a UVM env for this block" },
      { zh: "约束随机和定向测试你怎么配合用？", en: "How do you combine constrained-random and directed tests" },
    ],
    insider: { zh: "高手用覆盖率驱动、会想 corner case 和验证计划，弱的只堆用例数看跑没跑过", en: "Strong coverage-driven, think corner cases; weak count testcases and pass/fail" },
    followups: [
      { zh: "功能覆盖率和代码覆盖率差在哪？", en: "Functional vs code coverage — what's the difference" },
      { zh: "漏掉一个 bug 到硅后才发现，代价多大，你怎么防？", en: "Cost of a bug escaping to silicon, and how you prevent it" },
    ],
  },
  "sc-pd": {
    screens: { zh: "能不能把网表收敛到时序、功耗、面积全签核，懂 floorplan、时钟树和布线拥塞的取舍", en: "Close the netlist to signed-off timing, power, area" },
    asks: [
      { zh: "时序收不敛，你从哪几个方向下手？", en: "Timing won't close — where do you attack" },
      { zh: "floorplan 怎么做才不给后面挖坑？", en: "How do you floorplan so you don't dig a hole" },
      { zh: "IR drop 或拥塞严重，你怎么解？", en: "Bad IR drop or congestion — how do you solve it" },
      { zh: "怎么平衡时钟树的功耗和 skew？", en: "How do you balance clock-tree power and skew" },
    ],
    insider: { zh: "强的从 floorplan 就为时序和布线布局，弱的靠工具反复迭代碰运气", en: "Strong plan floorplan for timing and routing; weak iterate tools on luck" },
    followups: [
      { zh: "签核时序和综合时序为什么会不一致？", en: "Why do signoff and synthesis timing disagree" },
      { zh: "多电压域和低功耗设计你怎么处理？", en: "How do you handle multi-voltage, low-power design" },
    ],
  },
  "sc-dft": {
    screens: { zh: "懂不懂可测试性设计，能不能在不伤面积和时序的前提下让芯片造出来测得准", en: "Do they get testability and insert it without hurting area and timing" },
    asks: [
      { zh: "扫描链怎么插才不影响功能时序？", en: "How do you insert scan without breaking functional timing" },
      { zh: "怎么提高故障覆盖率？", en: "How do you raise fault coverage" },
      { zh: "MBIST 怎么给片上存储器做自测？", en: "How does MBIST self-test on-chip memory" },
      { zh: "DFT 逻辑吃面积和功耗，你怎么跟设计和后端谈？", en: "DFT costs area and power — how do you negotiate it" },
    ],
    insider: { zh: "高手权衡覆盖率和测试成本、时间，弱的只管插进去不管测试代价", en: "Strong weigh coverage against test cost and time; weak insert and ignore the cost" },
    followups: [
      { zh: "边界扫描和 ATPG 各解决什么问题？", en: "What do boundary scan and ATPG each solve" },
    ],
  },
  "sc-signoff": {
    screens: { zh: "熟不熟签核规则，能不能扛住流片前最后一道闸，判断哪些告警必须清、哪些可豁免", en: "Know the signoff rules, hold the last gate, and judge waivers" },
    asks: [
      { zh: "DRC 报了几千个错，你怎么下手？", en: "Thousands of DRC errors — where do you start" },
      { zh: "LVS 不通，你怎么定位是版图还是原理图问题？", en: "LVS fails — layout or schematic, how do you find it" },
      { zh: "哪些 DFM 建议必须改，哪些可以放？", en: "Which DFM flags must you fix, which can you pass" },
      { zh: "天线效应和 ERC 你怎么处理？", en: "How do you handle antenna effects and ERC" },
    ],
    insider: { zh: "高手分得清致命违例和可豁免项、敢做签核判断，弱的想把所有告警清零卡死进度", en: "Strong tell fatal from waivable and decide; weak try to zero every warning" },
    followups: [
      { zh: "一个 waiver 你凭什么敢签？", en: "What makes you confident enough to sign a waiver" },
    ],
  },
  "sc-process": {
    screens: { zh: "懂不懂器件物理和制程，能不能靠数据把良率和一致性调上去", en: "Device physics and process, and pushing yield and consistency by data" },
    asks: [
      { zh: "良率掉了，你怎么定位是哪一步工艺？", en: "Yield drops — how do you pin the process step" },
      { zh: "怎么调配方在良率和器件性能间平衡？", en: "How do you tune the recipe between yield and device performance" },
      { zh: "工艺漂移怎么监控和纠偏？", en: "How do you monitor and correct process drift" },
      { zh: "一个新制程怎么从研发拉到量产？", en: "How do you take a new process from R&D to volume" },
    ],
    insider: { zh: "高手靠 SPC 和实验设计定位根因，弱的凭经验一个参数一个参数试", en: "Strong find root cause by SPC and DOE; weak try one parameter at a time" },
    followups: [
      { zh: "怎么区分是设备问题还是配方问题？", en: "How do you tell a tool problem from a recipe problem" },
    ],
  },
  "sc-fab-tech": {
    screens: { zh: "守不守规程、够不够细心，洁净室里能不能稳定按 SOP 跑机台并及时报异常", en: "Discipline and care — run tools by SOP and flag anomalies" },
    asks: [
      { zh: "机台报警你第一步做什么？", en: "A tool alarms — what's your first step" },
      { zh: "为什么洁净室的规程一步都不能省？", en: "Why can't you skip a single cleanroom step" },
      { zh: "同一批晶圆你怎么保证一致？", en: "How do you keep a wafer lot consistent" },
      { zh: "发现参数漂了但还没超标，你报不报？", en: "A parameter drifts but is still in spec — do you flag it" },
    ],
    insider: { zh: "靠得住的人严格照 SOP、异常早报，弱的图快走捷径、扛着不报", en: "Steady follow SOP and flag early; weak cut corners and hide drift" },
    followups: [
      { zh: "交接班你会重点交代什么？", en: "What do you flag at shift handover" },
    ],
  },
  "sc-yield": {
    screens: { zh: "能不能从海量测试和缺陷数据里定位真因，把良率一个点一个点抠上去", en: "Find root cause in test and defect data and push yield up point by point" },
    asks: [
      { zh: "良率突然掉了三个点，你怎么查？", en: "Yield drops three points overnight — how do you chase it" },
      { zh: "怎么从晶圆图的分布判断问题来源？", en: "How do you read a wafer map for the source" },
      { zh: "系统性缺陷和随机缺陷你怎么区分？", en: "How do you separate systematic from random defects" },
      { zh: "良率和成本你怎么算这笔账？", en: "How do you weigh yield against cost" },
    ],
    insider: { zh: "高手用数据和图案锁定根因、分清系统与随机，弱的只做报表不深挖", en: "Strong lock root cause by data and pattern; weak just report, don't dig" },
    followups: [
      { zh: "怎么跟设计、工艺、测试各方对齐是谁的问题？", en: "How do you align design, process and test on whose problem it is" },
    ],
  },
  "sc-package": {
    screens: { zh: "懂不懂封装的热、机械、电性能取舍，能不能选对方案并解决翘曲、散热、互连可靠性", en: "Trade off thermal, mechanical and electrical and solve warpage, heat, interconnect" },
    asks: [
      { zh: "这颗芯片怎么选封装形式？", en: "How do you pick a package for this chip" },
      { zh: "热怎么导出去，你怎么设计？", en: "How do you get the heat out" },
      { zh: "翘曲或焊点开裂怎么解决？", en: "How do you fix warpage or solder-joint cracking" },
      { zh: "先进封装比如 2.5D 你怎么权衡成本和性能？", en: "Advanced packaging like 2.5D — cost vs performance" },
    ],
    insider: { zh: "高手把热、机械应力、信号完整性一起算，弱的只按老方案套", en: "Strong co-solve heat, stress and signal integrity; weak reuse the old scheme" },
    followups: [
      { zh: "可靠性测试你会重点看哪几项？", en: "Which reliability tests do you focus on" },
    ],
  },
  "sc-test": {
    screens: { zh: "能不能设计出既筛得干净又不过度、成本可控的测试方案，懂 ATE 和测试覆盖", en: "Design a clean, not over-tested, cost-controlled test — ATE and coverage" },
    asks: [
      { zh: "怎么在测试成本和覆盖之间平衡？", en: "How do you balance test cost against coverage" },
      { zh: "一个测试项良率异常，你怎么判断是芯片坏还是测试程序问题？", en: "A test item's yield looks off — bad chip or bad program" },
      { zh: "怎么缩短测试时间又不漏筛？", en: "How do you cut test time without letting fails through" },
      { zh: "怎么定测试的上下限？", en: "How do you set test limits" },
    ],
    insider: { zh: "高手分得清真失效和测试误判、会算测试成本，弱的只跑现成程序看红绿", en: "Strong tell real fails from test escapes and cost it; weak just run and read pass/fail" },
    followups: [
      { zh: "老化测试和量产测试怎么取舍？", en: "How do you trade off burn-in against production test" },
    ],
  },
  "sc-eda": {
    screens: { zh: "懂不懂设计流程和工具原理，能不能搭稳定高效的工具链和签核流程支撑几十上百人协作", en: "Know the flow and tools, build a stable toolchain and signoff flow for many" },
    asks: [
      { zh: "怎么搭一套让设计和后端都顺手的流程？", en: "How do you build a flow that works for design and backend" },
      { zh: "工具跑得慢或占资源太多，你怎么优化？", en: "Tools run slow or hog resources — how do you optimize" },
      { zh: "多个团队环境不一致导致结果对不上，你怎么统一？", en: "Teams' environments disagree — how do you unify them" },
      { zh: "新工具或新节点怎么引入不打乱现有流程？", en: "How do you bring in a new tool or node without breaking the flow" },
    ],
    insider: { zh: "高手懂设计痛点做自动化和防错，弱的只会装工具写脚本不理解流程", en: "Strong automate around real pain; weak install tools without understanding the flow" },
    followups: [
      { zh: "签核流程你怎么保证可复现？", en: "How do you make the signoff flow reproducible" },
    ],
  },

  /* ===== 订阅制 SaaS (saas) ===== */
  "saas-mktg": {
    screens: { zh: "能不能对获客的量、质、成本负责，把预算配到真正带来商机和收入的渠道上", en: "Own volume, quality and cost of acquisition and spend where pipeline comes from" },
    asks: [
      { zh: "预算翻倍你会先加在哪个渠道，为什么？", en: "Double the budget — which channel first and why" },
      { zh: "线索多但销售说质量差，你怎么办？", en: "Plenty of leads but sales says they're junk" },
      { zh: "怎么衡量一场品牌活动值不值？", en: "How do you tell if a brand campaign was worth it" },
      { zh: "CAC 涨了，你从哪里找突破？", en: "CAC is rising — where do you find leverage" },
    ],
    insider: { zh: "强的盯管道和成单质量、算到收入，弱的只报曝光、点击、线索数", en: "Strong track pipeline and win quality to revenue; weak report impressions and leads" },
    followups: [
      { zh: "市场和销售对线索质量吵架，你怎么定齐口径？", en: "Marketing and sales fight over lead quality — how do you align" },
      { zh: "一个没效果的大渠道你什么时候敢砍？", en: "When do you dare cut a big underperforming channel" },
    ],
  },
  "saas-demandgen": {
    screens: { zh: "能不能持续产出合格线索，会做投放和内容并用数据迭代，而不是发完就完", en: "Sustainably produce qualified leads, run ads and content, iterate on data" },
    asks: [
      { zh: "一个广告系列转化差，你怎么排查？", en: "A campaign converts poorly — how do you debug it" },
      { zh: "怎么定一条渠道值不值得继续投？", en: "How do you decide a channel is worth continuing" },
      { zh: "落地页转化低，你先改什么？", en: "Landing page converts low — what do you change first" },
      { zh: "预算固定，你怎么在渠道间分配？", en: "Fixed budget — how do you split across channels" },
    ],
    insider: { zh: "高手按后端成单质量和成本优化，弱的只优化点击率和表单提交", en: "Strong optimize on downstream win quality and cost; weak optimize clicks and form fills" },
    followups: [
      { zh: "你怎么做 AB 测试才不会自欺欺人？", en: "How do you run an A/B test that doesn't fool you" },
    ],
  },
  "saas-sdr": {
    screens: { zh: "抗不抗压、够不够皮实，能不能稳定约到合格的会并快速筛掉不合适的", en: "Resilience — consistently book qualified meetings and cut bad fits fast" },
    asks: [
      { zh: "陌生电话被秒挂，你下一通怎么打？", en: "A cold call gets hung up on — how do you make the next one" },
      { zh: "怎么判断一个线索值不值得继续跟？", en: "How do you decide a lead is worth pursuing" },
      { zh: "客户说现在没需求，你怎么接？", en: "Prospect says no need right now — how do you respond" },
      { zh: "怎么给自己排一天的外呼节奏？", en: "How do you pace a day of outbound" },
    ],
    insider: { zh: "强的会研究客户按痛点开口、敢快速判死，弱的照话术念、舍不得放弃烂线索", en: "Strong research and open on pain, disqualify fast; weak read scripts, cling to bad leads" },
    followups: [
      { zh: "你怎么跟客户执行交接才不掉链子？", en: "How do you hand off to the AE without dropping it" },
    ],
  },
  "saas-ae": {
    screens: { zh: "能不能带着方法把商机推到成单，会做多方决策链和谈判，数字上过得了配额", en: "Push deals to close with method, work the buying group, hit quota" },
    asks: [
      { zh: "讲一个你从零推到签约的单子。", en: "Walk me through a deal you took from zero to closed" },
      { zh: "客户一直拖着不签，你怎么破？", en: "A deal keeps stalling — how do you break it" },
      { zh: "对方说太贵了，你怎么应？", en: "They say it's too expensive — how do you respond" },
      { zh: "一个单子卡在采购和法务，你怎么推？", en: "Deal stuck in procurement and legal — how do you move it" },
    ],
    insider: { zh: "高手摸清决策链和预算、造紧迫感，弱的只跟一个联系人被动等", en: "Strong map decision chain and budget, build urgency; weak follow one contact and wait" },
    followups: [
      { zh: "你怎么判断一个单子该继续投入还是放弃？", en: "How do you decide to keep pushing a deal or drop it" },
      { zh: "怎么让客户内部帮你卖？", en: "How do you get a champion selling for you inside" },
    ],
  },
  "saas-se": {
    screens: { zh: "技术够不够硬、又会不会讲，能不能把产品能力对上客户场景、拿下技术验证", en: "Strong tech and can present — map product to the case and win the eval" },
    asks: [
      { zh: "客户要一个我们没有的功能，你怎么答？", en: "Customer wants a feature we don't have — how do you answer" },
      { zh: "POC 怎么设计才容易赢？", en: "How do you design a POC you're likely to win" },
      { zh: "怎么给非技术的决策者讲清技术价值？", en: "How do you explain technical value to a non-technical buyer" },
      { zh: "演示当场出 bug，你怎么处理？", en: "The demo breaks live — how do you handle it" },
    ],
    insider: { zh: "强的按客户业务价值来演示、敢说不能做，弱的堆功能清单、有求必应乱承诺", en: "Strong demo by business value and say no; weak pile features and over-promise" },
    followups: [
      { zh: "销售想承诺一个做不到的功能，你怎么拦？", en: "Sales wants to promise something we can't build — how do you stop it" },
    ],
  },
  "saas-impl": {
    screens: { zh: "能不能按项目把客户干净利落地推上线，管住范围蔓延和交付期", en: "Get the customer live cleanly, control scope creep and the timeline" },
    asks: [
      { zh: "客户上线中途不断加需求，你怎么办？", en: "Customer keeps adding scope mid-rollout" },
      { zh: "一个实施项目延期了，你怎么救？", en: "An implementation slips — how do you recover it" },
      { zh: "怎么让客户配合按时提供数据和资源？", en: "How do you get the customer to deliver data on time" },
      { zh: "上线前你怎么确认真的能用起来？", en: "How do you confirm it will actually get used before go-live" },
    ],
    insider: { zh: "高手守住范围和里程碑、盯客户侧交付，弱的一味满足客户导致无休止延期", en: "Strong hold scope and milestones; weak say yes to everything and slip forever" },
    followups: [
      { zh: "你怎么把项目干净地交接给客户成功？", en: "How do you hand off cleanly to customer success" },
    ],
  },
  "saas-csm": {
    screens: { zh: "能不能主动盯健康度、防流失、让客户真的用起来，而不是被动救火的客服", en: "Proactively watch health, prevent churn, drive real adoption" },
    asks: [
      { zh: "一个大客户续约前突然沉默，你怎么办？", en: "A big account goes quiet before renewal" },
      { zh: "你怎么判断一个账户会不会流失？", en: "How do you tell an account is going to churn" },
      { zh: "客户买了不用，你怎么让他用起来？", en: "They bought but don't use it — how do you drive adoption" },
      { zh: "怎么定义和跟踪客户健康度？", en: "How do you define and track account health" },
    ],
    insider: { zh: "强的用使用数据提前干预、把价值量化给客户，弱的等客户投诉才动、只做关系维护", en: "Strong intervene early on usage data and quantify value; weak wait for complaints" },
    followups: [
      { zh: "续约和增购你怎么找时机开口？", en: "How do you time the renewal and upsell ask" },
      { zh: "一次你没救回来的流失，复盘出什么？", en: "A churn you couldn't save — what did you learn" },
    ],
  },
  "saas-pm": {
    screens: { zh: "能不能从洞察和数据里定出对的优先级，把资源压在真正影响留存和收入的东西上", en: "Set the right priorities from insight and data, bet on what moves retention and revenue" },
    asks: [
      { zh: "一堆需求都说紧急，你怎么排优先级？", en: "Everything is urgent — how do you prioritize" },
      { zh: "怎么判断一个功能到底该不该做？", en: "How do you decide whether to build a feature" },
      { zh: "上线的功能没人用，你怎么办？", en: "A shipped feature gets no use — what now" },
      { zh: "销售、客户成功、大客户都在提不同需求，你怎么定？", en: "Sales, CS and a big customer all ask for different things" },
    ],
    insider: { zh: "高手拿数据和目标背后的问题做取舍、敢说不，弱的照单接需求做功能工厂", en: "Strong trade off on the problem behind the ask and say no; weak run a feature factory" },
    followups: [
      { zh: "你怎么衡量一个功能上线后成不成功？", en: "How do you measure whether a shipped feature succeeded" },
      { zh: "一个你砍掉的需求，凭什么砍？", en: "A request you killed — on what basis" },
    ],
  },
  "saas-swe": {
    screens: { zh: "工程基本功扎不扎实，能不能在质量、速度和技术债之间做合理取舍", en: "Solid engineering — trade off quality, speed and tech debt sensibly" },
    asks: [
      { zh: "需求催得急，你怎么定该不该欠技术债？", en: "Under deadline pressure, how do you decide to take on tech debt" },
      { zh: "线上出了个偶发 bug，你怎么定位？", en: "An intermittent production bug — how do you find it" },
      { zh: "怎么设计这个功能的数据模型和接口？", en: "How would you design the data model and API for this" },
      { zh: "评审代码时你重点看什么？", en: "What do you focus on in code review" },
    ],
    insider: { zh: "强的按业务影响和可维护性做工程取舍，弱的要么过度设计要么只顾赶功能", en: "Strong trade off by impact and maintainability; weak over-engineer or just ship" },
    followups: [
      { zh: "怎么保证埋点数据准，后面分析才敢信？", en: "How do you keep telemetry accurate enough to trust downstream" },
    ],
  },
  "saas-ds": {
    screens: { zh: "能不能把使用数据变成可行动的洞察和模型，而不只是跑报表和炫算法", en: "Turn usage data into actionable insight and models, not just reports" },
    asks: [
      { zh: "怎么建一个预测客户流失的模型？", en: "How would you build a churn-prediction model" },
      { zh: "业务问你为什么这个月留存掉了，你怎么查？", en: "Retention dropped this month — how do you investigate" },
      { zh: "一个模型准确率很高但没人用，问题在哪？", en: "A high-accuracy model nobody uses — what's wrong" },
      { zh: "怎么判断一个指标变化是真信号还是噪声？", en: "Real signal or noise in a metric move — how do you tell" },
    ],
    insider: { zh: "高手从业务问题倒推分析、把结论落成行动，弱的堆模型和图表不接业务", en: "Strong work back from the business question to action; weak pile models and charts" },
    followups: [
      { zh: "相关和因果你怎么跟业务讲清楚？", en: "How do you explain correlation vs causation to the business" },
      { zh: "你怎么设计一个可信的 AB 实验？", en: "How do you design a trustworthy A/B experiment" },
    ],
  },
  "saas-growth": {
    screens: { zh: "能不能用实验体系撬动获客、激活、留存的关键环节，懂 PLG 和转化漏斗", en: "Move acquisition, activation, retention with experiments — PLG and the funnel" },
    asks: [
      { zh: "你会先攻漏斗的哪一环，为什么？", en: "Which funnel stage do you attack first and why" },
      { zh: "怎么设计一个提升激活率的实验？", en: "How would you design an experiment to lift activation" },
      { zh: "一个实验赢了但整体没涨，怎么回事？", en: "An experiment won but the overall number didn't move" },
      { zh: "免费转付费卡住了，你怎么破？", en: "Free-to-paid conversion is stuck — how do you break it" },
    ],
    insider: { zh: "强的按杠杆最大的环节下手、认清实验和产品长期健康的关系，弱的堆增长黑客小技巧", en: "Strong hit the biggest lever, know experiment vs long-term health; weak chase hacks" },
    followups: [
      { zh: "你怎么防止增长手段透支了留存和口碑？", en: "How do you keep growth tactics from burning retention and reputation" },
    ],
  },
  "saas-am": {
    screens: { zh: "能不能守住续约、把账户做大，平衡客户关系和商业目标，把净收入留存拉起来", en: "Hold renewals, grow the account, balance relationship and commercial goals, drive NRR" },
    asks: [
      { zh: "客户以砍价威胁不续约，你怎么谈？", en: "Customer threatens to walk unless you discount — negotiate it" },
      { zh: "怎么找一个账户的增购机会？", en: "How do you find upsell in an account" },
      { zh: "一个大客户想缩减用量，你怎么办？", en: "A big account wants to downsize — what do you do" },
      { zh: "你怎么排优先级盯哪些账户？", en: "How do you prioritize which accounts to work" },
    ],
    insider: { zh: "高手用价值和数据谈续约增购、提前布局，弱的临到期才救、只会降价保签", en: "Strong sell renewal and upsell on value and data; weak firefight late and just discount" },
    followups: [
      { zh: "续约和涨价你怎么同时谈成？", en: "How do you land a renewal and a price increase together" },
    ],
  },
  "saas-advocacy": {
    screens: { zh: "能不能把满意客户系统性地变成案例、推荐和口碑资产，反哺获客", en: "Turn happy customers into case studies, referrals and reusable acquisition assets" },
    asks: [
      { zh: "怎么说动一个大客户愿意做公开案例？", en: "How do you get a big customer to go on record" },
      { zh: "怎么建一个能持续产出转介绍的推荐机制？", en: "How do you build a referral engine that keeps producing" },
      { zh: "客户愿意夸但不愿具名，你怎么办？", en: "They'll praise you but won't be named — what now" },
      { zh: "怎么衡量口碑营销带来的实际收益？", en: "How do you measure the real return of advocacy" },
    ],
    insider: { zh: "强的把口碑做成可复用的获客资产、算得清回报，弱的只做一次性表扬和活动", en: "Strong build reusable acquisition assets and measure ROI; weak run one-off praise events" },
    followups: [
      { zh: "你怎么跟销售和客户成功配合找到对的客户？", en: "How do you work with sales and CS to find the right advocates" },
    ],
  },
};
