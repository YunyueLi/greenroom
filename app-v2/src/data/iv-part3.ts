import type { AtlasInterview } from "./atlas";

export const IV_PART3: Record<string, AtlasInterview> = {
  /* ===== 管理咨询 consulting ===== */
  "co-partner": {
    screens: { zh: "能不能带来可持续的签单和客户信任，有没有可迁移的关系与行业声誉", en: "Can they originate revenue and carry client trust — a portable book" },
    asks: [
      { zh: "你现在手上有多少能带过来、可跟进的客户关系和管线？", en: "What relationships and pipeline can you actually bring?" },
      { zh: "讲一个你从零谈成的大单，怎么建立信任、怎么定价的？", en: "Walk me through a large deal you originated from scratch" },
      { zh: "客户找的是你，还是你背后的品牌？", en: "Do clients buy you or your firm's brand?" },
      { zh: "进一个你不熟的行业，你怎么快速建立可信度？", en: "How do you build credibility in an unfamiliar sector?" }
    ],
    insider: { zh: "弱的人讲交付和方法论，强的人讲怎么把关系变成收入、丢单后还留住客户", en: "Weak talk delivery; strong talk turning relationships into revenue" },
    followups: [
      { zh: "去年你个人带来了多少新签收入？", en: "How much revenue did you personally originate last year?" },
      { zh: "有没有客户跟着你换过东家？", en: "Have clients followed you across firms?" }
    ]
  },
  "co-principal": {
    screens: { zh: "扛不扛得住客户高管现场质疑，能不能把团队分析收敛成客户敢拍板的建议并开始带单", en: "Can they own the readout, survive C-suite pushback, and start selling" },
    asks: [
      { zh: "客户 CEO 当场不认同你的核心结论，你怎么办？", en: "The client CEO rejects your key finding in the room — now what?" },
      { zh: "讲一次你把一个做偏了的项目拉回来的经历。", en: "A time you pulled a drifting engagement back on track" },
      { zh: "一份 deck 交到你手上，你先看什么、先砍什么？", en: "First things you check and cut on a draft deck" }
    ],
    insider: { zh: "弱的人还在证明分析对不对，强的人已经在管客户的决策风险和这单后面的下一单", en: "Weak defend the analysis; strong manage decision risk and the next sale" },
    followups: [
      { zh: "你怎么判断一个建议客户到底会不会真去执行？", en: "How do you gauge whether the client will actually act?" }
    ]
  },
  "co-em": {
    screens: { zh: "能不能把模糊难题拆成假设树和工作计划，同时管住团队节奏和客户预期", en: "Structure a vague problem into hypotheses and workplan, run team and client" },
    asks: [
      { zh: "客户说增长停滞，第一周你怎么拆问题、怎么定工作计划？", en: "Client says growth stalled — how do you scope week one?" },
      { zh: "一个分析师连续交不出活，还有三天汇报，你怎么办？", en: "An analyst keeps missing, three days to the readout" },
      { zh: "客户中途想加需求但不加预算，你怎么谈？", en: "Client wants more scope, no more budget — how do you handle it?" },
      { zh: "分析做到什么程度就够了、可以停？", en: "How do you know the analysis is enough to stop?" }
    ],
    insider: { zh: "弱的人埋头把分析做全，强的人先想清 so what 和结论长什么样，再倒推只做必要的分析", en: "Weak analyze everything; strong back-solve from the answer" },
    followups: [
      { zh: "你带过最多几个人、几条工作线并行？", en: "Largest team and how many parallel workstreams?" },
      { zh: "汇报前一晚发现核心数据错了，你怎么办？", en: "Night before the readout, the key number is wrong" }
    ]
  },
  "co-consultant": {
    screens: { zh: "能不能独立扛住一个模块，从数据和访谈做到有观点的结论和故事线初稿", en: "Can they own a workstream end to end into a point of view" },
    asks: [
      { zh: "给你一块市场规模测算的活，你怎么从零开始？", en: "How do you start a market-sizing module from zero?" },
      { zh: "访谈一个不配合的客户高管，你怎么问出真东西？", en: "Interviewing an evasive exec — how do you get the truth?" },
      { zh: "你的模块结论和另一个模块打架了，怎么办？", en: "Your module contradicts another — what do you do?" }
    ],
    insider: { zh: "弱的人交一堆分析让经理去总结，强的人交带判断的结论加下一步建议", en: "Weak hand up raw analysis; strong hand up conclusions" },
    followups: [
      { zh: "你怎么快速验证一个假设站不站得住？", en: "How do you quickly test whether a hypothesis holds?" }
    ]
  },
  "co-analyst": {
    screens: { zh: "拆解结构够不够清楚，建模和找数据够不够快够不够准，扛得住高强度", en: "Structured thinking, modeling speed and accuracy, stamina" },
    asks: [
      { zh: "估一下中国每年卖出多少支牙刷。", en: "Estimate annual toothbrush sales in China" },
      { zh: "一家连锁餐厅利润下滑，你从哪几方面查？", en: "A restaurant chain's profit is falling — how do you diagnose it?" },
      { zh: "Excel 里你最常用来查错的方法是什么？", en: "How do you catch errors in your Excel models?" },
      { zh: "为什么想做咨询？", en: "Why consulting?" }
    ],
    insider: { zh: "弱的人一上来算数，强的人先把问题结构说清、讲清每步为什么这么拆", en: "Weak start computing; strong lay out the structure first" },
    followups: [
      { zh: "你算出来的数，怎么快速判断量级对不对？", en: "How do you sanity-check the order of magnitude?" }
    ]
  },
  "co-impl": {
    screens: { zh: "能不能在客户现场把纸面方案落地，推动不归你管的人、化解组织阻力", en: "Can they drive real change on-site with people they don't manage" },
    asks: [
      { zh: "一个建议客户中层集体抵制，你怎么推下去？", en: "Middle management resists the change — how do you push it through?" },
      { zh: "怎么证明你落地的东西真产生了效果，而不是纸上数字？", en: "How do you prove realized impact, not paper savings?" },
      { zh: "驻场半年，客户 sponsor 换人、方向也变了，你怎么办？", en: "Your sponsor changes mid-engagement — now what?" }
    ],
    insider: { zh: "弱的人盯着交付方案本身，强的人盯客户组织愿不愿意、有没有能力自己跑下去", en: "Weak track the plan; strong track whether the client can sustain it" },
    followups: [
      { zh: "你怎么让客户在你走之后还能维持改进？", en: "How do you make the change stick after you leave?" }
    ]
  },
  "co-staffing": {
    screens: { zh: "能不能在项目需求、人员利用率和个人发展之间做取舍，把合适的人配到合适的单上", en: "Balancing project needs, utilization, and people's development" },
    asks: [
      { zh: "两个项目抢同一个稀缺技能的人，你怎么分？", en: "Two engagements need the same scarce person — how do you allocate?" },
      { zh: "一个明星顾问只想挑项目，利用率却要保，你怎么谈？", en: "A star consultant cherry-picks while you must hold utilization" },
      { zh: "怎么在配人时兼顾员工成长和留任？", en: "How do you staff for growth and retention at once?" }
    ],
    insider: { zh: "弱的人按空档表填人，强的人同时在管利用率、技能梯队和谁快要离职", en: "Weak fill the bench grid; strong manage skills and flight risk too" },
    followups: [
      { zh: "淡季一批人没项目，你怎么安排？", en: "How do you handle a bench in a slow quarter?" }
    ]
  },
  "co-research": {
    screens: { zh: "能不能快而准地从公开源和数据库里挖到能用的行业数据，并判断可信度", en: "Fast, reliable sourcing and judging source credibility" },
    asks: [
      { zh: "两小时内摸清一个陌生细分市场，你怎么下手？", en: "Two hours to map an unfamiliar niche — how do you start?" },
      { zh: "两个数据源数字对不上，你信哪个、怎么判断？", en: "Two sources disagree — which do you trust and why?" },
      { zh: "你平时常用哪些行业数据库，各自适合查什么？", en: "Which databases do you use, and for what?" }
    ],
    insider: { zh: "弱的人把搜到的东西堆给团队，强的人先问清团队要回答什么问题再给筛过的答案", en: "Weak dump results; strong ask what question it serves first" },
    followups: [
      { zh: "找不到直接数据时你怎么估算替代口径？", en: "No direct data — how do you build a proxy?" }
    ]
  },
  "co-data": {
    screens: { zh: "建模能力够不够硬，能不能把模型结论讲成客户和团队听得懂、敢用的东西", en: "Modeling depth plus making it consumable for non-technical clients" },
    asks: [
      { zh: "客户给的数据又脏又缺，项目只有三周，你怎么办？", en: "Dirty, incomplete client data and only three weeks" },
      { zh: "怎么跟一个不懂技术的合伙人解释模型为什么可信？", en: "How do you explain model trustworthiness to a non-technical partner?" },
      { zh: "讲一个你的模型最后真被客户用起来的例子。", en: "A model of yours the client actually adopted" }
    ],
    insider: { zh: "弱的人追求模型精度，强的人先想清模型要支撑哪个决策、精度到哪就够", en: "Weak chase accuracy; strong tie precision to the decision" },
    followups: [
      { zh: "模型结论和合伙人的直觉相反，你怎么处理？", en: "Model contradicts the partner's gut — what do you do?" }
    ]
  },
  "co-viz": {
    screens: { zh: "能不能把粗糙结论做成一眼看懂的图表和页面，理解每页要传达的核心信息", en: "Turning rough analysis into clear slides that carry the message" },
    asks: [
      { zh: "顾问给你一堆乱数据，只说要突出增长，这页你怎么设计？", en: "Messy data, brief is 'show growth' — how do you design the page?" },
      { zh: "一页 slide 信息太多，你怎么砍？", en: "A slide is overloaded — how do you cut it down?" },
      { zh: "汇报前两小时要改二十页图，你怎么排优先级？", en: "Twenty pages to fix two hours out — how do you prioritize?" }
    ],
    insider: { zh: "弱的人把图做漂亮，强的人先搞清这页的论点、让图服务论点", en: "Weak make it pretty; strong make it serve the point" },
    followups: [
      { zh: "你怎么判断一个图表用错了类型？", en: "How do you tell a chart uses the wrong type?" }
    ]
  },
  "co-expert": {
    screens: { zh: "能不能快速找到对口专家、筛掉不相关和有合规风险的人，撑起访谈量", en: "Sourcing the right experts fast while screening relevance and compliance" },
    asks: [
      { zh: "客户要两天内约到三个懂某小众供应链环节的人，你怎么找？", en: "Three niche supply-chain experts in two days — how?" },
      { zh: "一个专家背景很好但可能有竞业风险，你怎么处理？", en: "Great expert but possible non-compete risk — what do you do?" },
      { zh: "你怎么判断一个专家到底懂不懂客户真正想问的？", en: "How do you tell if an expert really knows the ask?" }
    ],
    insider: { zh: "弱的人按标题匹配专家，强的人核实这个人是不是真在关键岗位上做过关键决策", en: "Weak match titles; strong verify real decision experience" },
    followups: [
      { zh: "怎么在通话前就筛掉会浪费客户时间的专家？", en: "How do you screen out a time-waster before the call?" }
    ]
  },

  /* ===== 生物医药研发 biopharma ===== */
  "bio-target-bio": {
    screens: { zh: "对疾病机制理解够不够深，能不能判断一个靶点是真有效还是假阳性、可不可成药", en: "Deep mechanism, judging whether a target is real and druggable" },
    asks: [
      { zh: "你怎么验证一个靶点和疾病是因果，而不只是相关？", en: "How do you prove causality, not just correlation, for a target?" },
      { zh: "讲一个你判断过可以砍掉的靶点，依据是什么？", en: "A target you decided to kill — on what evidence?" },
      { zh: "动物模型有效但你怀疑转化不到人，你看哪些信号？", en: "Works in animals but you doubt translation — what signals?" }
    ],
    insider: { zh: "弱的人堆基因表达和相关性数据，强的人把因果验证、人类遗传学证据和可成药性一起看", en: "Weak cite expression; strong triangulate causality, genetics, druggability" },
    followups: [
      { zh: "你怎么区分靶点无效和给药方式的问题？", en: "How do you separate a dead target from a delivery problem?" }
    ]
  },
  "bio-med-chem": {
    screens: { zh: "结构活性关系推理硬不硬，能不能在活性、选择性和成药性之间同时优化", en: "SAR reasoning and multi-parameter optimization" },
    asks: [
      { zh: "一个先导化合物活性好但代谢太快，你怎么改结构？", en: "Potent lead but fast metabolism — how do you fix the structure?" },
      { zh: "怎么判断一个化合物系列已经走到头、该放弃了？", en: "How do you know a series is dead?" },
      { zh: "活性和选择性打架时你怎么取舍？", en: "Potency versus selectivity — how do you trade off?" }
    ],
    insider: { zh: "弱的人只追活性，强的人从一开始就把 ADMET 和成药性放进优化里", en: "Weak chase potency; strong optimize ADMET from day one" },
    followups: [
      { zh: "你怎么设计一轮合成让信息量最大？", en: "How do you design a synthesis round for maximum learning?" }
    ]
  },
  "bio-comp-bio": {
    screens: { zh: "处理组学数据的统计功底扎不扎实，能不能避免假阳性、把计算结果对接到实验验证", en: "Statistical rigor with omics and linking compute to wet-lab" },
    asks: [
      { zh: "差异表达里几千个基因显著，你怎么缩到几个值得验证的靶点？", en: "Thousands of significant genes — how do you narrow to a few targets?" },
      { zh: "你怎么控制多重检验带来的假阳性？", en: "How do you control multiple-testing false positives?" },
      { zh: "计算预测的靶点湿实验没验出来，你怎么复盘？", en: "Predicted target fails validation — how do you debrief?" }
    ],
    insider: { zh: "弱的人报一堆统计显著的基因，强的人结合通路、先验生物学和可验证性去排优先级", en: "Weak report p-values; strong prioritize by pathway and testability" },
    followups: [
      { zh: "批次效应你怎么识别和校正？", en: "How do you detect and correct batch effects?" }
    ]
  },
  "bio-ai-discovery": {
    screens: { zh: "既懂模型又懂化学，能不能诚实看待生成分子的可合成性和实验兑现率", en: "Both ML and chemistry, honest about synthesizability and hit rate" },
    asks: [
      { zh: "你的生成模型产出的分子，有多少真能合成、真被验证？", en: "Of your generated molecules, how many are made and validated?" },
      { zh: "训练数据里的偏差怎么影响你的分子预测？", en: "How does training-data bias affect your predictions?" },
      { zh: "你怎么跟药物化学家协作，而不是甩给他们一堆不靠谱的分子？", en: "How do you collaborate with chemists, not dump bad molecules?" }
    ],
    insider: { zh: "弱的人秀模型指标，强的人讲实验验证闭环和模型在数据稀疏区的失效", en: "Weak show metrics; strong show the validation loop and failure modes" },
    followups: [
      { zh: "你怎么评估一个成药性预测模型到底可不可信？", en: "How do you judge whether a druggability model is trustworthy?" }
    ]
  },
  "bio-pharm-tox": {
    screens: { zh: "临床前研究设计严不严谨，能不能从动物毒性信号判断人体风险、撑起 IND 申报", en: "Rigorous study design and translating animal signals to human risk" },
    asks: [
      { zh: "你怎么设计剂量爬坡和确定首次人体起始剂量？", en: "How do you set dose escalation and the first-in-human dose?" },
      { zh: "动物身上出现一个毒性信号，你怎么判断它转化到人的风险？", en: "An animal tox signal — how do you assess human risk?" },
      { zh: "化合物疗效好但有肝毒性，你怎么给决策层建议？", en: "Efficacious but hepatotoxic — what do you advise leadership?" }
    ],
    insider: { zh: "弱的人只报安全窗口，强的人讲毒性机制、可逆性和跨种属外推的可信度", en: "Weak report the margin; strong reason mechanism, reversibility, extrapolation" },
    followups: [
      { zh: "哪些动物毒性信号在人身上其实不用太担心，为什么？", en: "Which animal signals rarely translate to humans, and why?" }
    ]
  },
  "bio-cmc": {
    screens: { zh: "能不能把实验室合成放大成稳定可量产的工艺，同时守住质量和法规要求", en: "Scaling synthesis into a stable, compliant, manufacturable process" },
    asks: [
      { zh: "实验室能做的反应放大到公斤级出问题，你怎么排查？", en: "A reaction breaks at kilo scale — how do you troubleshoot?" },
      { zh: "怎么保证不同批次之间的一致性？", en: "How do you ensure batch-to-batch consistency?" },
      { zh: "工艺变更后你怎么向监管证明前后可比？", en: "After a process change, how do you prove comparability to regulators?" }
    ],
    insider: { zh: "弱的人只关心收率，强的人同时管杂质谱、可放大性和申报口径", en: "Weak watch yield; strong watch impurities, scalability, and the filing" },
    followups: [
      { zh: "关键工艺参数你怎么定它的控制范围？", en: "How do you set control ranges for critical process parameters?" }
    ]
  },
  "bio-med-director": {
    screens: { zh: "临床方案设计和获益风险判断，出安全信号时敢不敢做医学决策", en: "Protocol design, benefit-risk judgment, and safety calls" },
    asks: [
      { zh: "一个受试者出现严重不良事件，你怎么判断要不要停试验？", en: "A serious adverse event — how do you decide whether to halt?" },
      { zh: "主要终点怎么选才既有临床意义又能获批？", en: "How do you pick a primary endpoint that's meaningful and approvable?" },
      { zh: "研究者对入排标准有异议，你怎么处理？", en: "An investigator disputes the eligibility criteria — how do you handle it?" }
    ],
    insider: { zh: "弱的人守着方案条文，强的人在患者安全、科学问题和监管可接受性之间做医学判断", en: "Weak follow the protocol; strong weigh safety, science, and regulator acceptance" },
    followups: [
      { zh: "中期分析看到疗效不够，你怎么建议？", en: "Interim shows weak efficacy — what do you recommend?" }
    ]
  },
  "bio-clin-ops": {
    screens: { zh: "能不能把方案落地成多中心真实数据，管住入组进度、数据质量和 GCP 合规", en: "Running protocols into clean multi-site data, on time and GCP-compliant" },
    asks: [
      { zh: "一个中心入组严重落后，你怎么办？", en: "A site is far behind on enrollment — what do you do?" },
      { zh: "监查时发现一个中心数据有系统性问题，你怎么处理？", en: "You find systematic data issues at a site — how do you respond?" },
      { zh: "研究者反复违背入排标准，你怎么管？", en: "An investigator keeps deviating on eligibility — how do you manage it?" }
    ],
    insider: { zh: "弱的人盯着访视清单打钩，强的人盯入组曲线、数据质量趋势和哪个中心要出事", en: "Weak tick visit checklists; strong watch enrollment curves and risk sites" },
    followups: [
      { zh: "怎么在不牺牲质量的前提下抢回落后的时间线？", en: "How do you recover timeline without sacrificing quality?" }
    ]
  },
  "bio-biostat": {
    screens: { zh: "试验设计和统计分析计划扎不扎实，能不能处理缺失数据、多重性并顶住监管质询", en: "Trial design, SAP rigor, missing data, multiplicity, defending to regulators" },
    asks: [
      { zh: "样本量怎么算的，假设从哪来？", en: "How did you power the study, and where did the assumptions come from?" },
      { zh: "大量受试者脱落，你怎么处理缺失数据？", en: "Heavy dropout — how do you handle the missing data?" },
      { zh: "多个次要终点都想声称阳性，你怎么控制一类错误？", en: "Multiple secondary endpoints — how do you control type I error?" }
    ],
    insider: { zh: "弱的人跑出 p 值，强的人先把要估计的量是什么、在哪个分析集上算，定义清楚再下结论", en: "Weak produce p-values; strong define the estimand and analysis set first" },
    followups: [
      { zh: "监管质疑你的敏感性分析，你怎么答？", en: "Regulators challenge your sensitivity analysis — how do you respond?" }
    ]
  },
  "bio-cdm": {
    screens: { zh: "数据清洗和质疑管理严不严谨，能不能按时把数据库锁到可分析", en: "Rigorous cleaning and query management, locking the database on time" },
    asks: [
      { zh: "怎么设计核查逻辑把录入错误查出来？", en: "How do you design edit checks to catch entry errors?" },
      { zh: "锁库前发现一批数据有疑问，你怎么处理？", en: "Questionable data surfaces before lock — what do you do?" },
      { zh: "研究中心迟迟不回质疑、影响锁库，你怎么推？", en: "Sites won't answer queries and lock slips — how do you push?" }
    ],
    insider: { zh: "弱的人等发现问题再查，强的人在建库时就把边界和逻辑核查设计进去", en: "Weak clean reactively; strong build checks into the database up front" },
    followups: [
      { zh: "锁库后又发现错误，你怎么办？", en: "An error turns up after database lock — now what?" }
    ]
  },
  "bio-ra": {
    screens: { zh: "熟不熟申报要求和监管沟通，能不能把各方证据整合成过得了审的申请", en: "Submission requirements and agency strategy into a filing that clears review" },
    asks: [
      { zh: "监管发来一堆缺陷发补，时限很紧，你怎么组织回复？", en: "A tight deficiency response — how do you organize it?" },
      { zh: "申报里临床和 CMC 数据口径打架，你怎么协调？", en: "Clinical and CMC data conflict in the dossier — how do you reconcile?" },
      { zh: "一个适应症证据偏弱，你怎么和监管沟通策略？", en: "Weak evidence on an indication — what's your agency strategy?" }
    ],
    insider: { zh: "弱的人按清单交材料，强的人提前预判监管会问什么、把答案埋进申报里", en: "Weak submit to checklist; strong preempt the agency's questions" },
    followups: [
      { zh: "怎么决定一次沟通会该问哪些问题？", en: "How do you decide what to ask at a regulatory meeting?" }
    ]
  },
  "bio-msl": {
    screens: { zh: "医学专业深度够不够跟 KOL 平等对话，守不守得住非推广的合规边界", en: "Therapeutic depth to engage KOLs and holding the non-promotional line" },
    asks: [
      { zh: "一个 KOL 质疑你产品的临床数据，你怎么科学地回应？", en: "A KOL challenges your data — how do you respond scientifically?" },
      { zh: "MSL 和销售的边界在哪，你怎么把握？", en: "Where is the MSL–sales line, and how do you hold it?" },
      { zh: "你怎么从一次学术拜访里带回有价值的临床洞察？", en: "How do you bring back real insight from a KOL visit?" }
    ],
    insider: { zh: "弱的人像变相销售，强的人靠科学深度赢得 KOL 信任、把一线洞察带回公司", en: "Weak sell in disguise; strong earn trust and carry field insight back" },
    followups: [
      { zh: "遇到超适应症的问题你怎么处理？", en: "How do you handle an off-label question?" }
    ]
  },
  "bio-market-access": {
    screens: { zh: "能不能站在支付方角度把疗效价值转成医保准入和定价，懂药物经济学", en: "Payer lens turning clinical value into reimbursement and price" },
    asks: [
      { zh: "医保谈判前你怎么给一个新药定价值主张？", en: "How do you build the value story before a pricing negotiation?" },
      { zh: "支付方只认省钱，你的药贵但疗效好，你怎么谈？", en: "Payer wants savings, your drug is costly but better — how do you negotiate?" },
      { zh: "药物经济学模型里哪个假设最容易被支付方攻击？", en: "Which HEOR model assumption do payers attack most?" }
    ],
    insider: { zh: "弱的人拿临床数据说话，强的人拿支付方在意的预算影响和替代成本说话", en: "Weak lead with efficacy; strong lead with budget impact and offsets" },
    followups: [
      { zh: "真实世界数据在准入谈判里怎么用？", en: "How do you use real-world data in access negotiations?" }
    ]
  },

  /* ===== 教育培训 education ===== */
  "edu-admissions": {
    screens: { zh: "咨询转化能力，能不能读懂家长和学员的真实顾虑并促成报名，同时不过度承诺", en: "Consultative conversion, reading real concerns without overselling" },
    asks: [
      { zh: "家长说再考虑考虑，你怎么接？", en: "'Let me think about it' — how do you respond?" },
      { zh: "家长觉得太贵，你怎么谈价值而不是一味降价？", en: "Price objection — how do you sell value, not discount?" },
      { zh: "你怎么判断一个学员适不适合我们的课程？", en: "How do you judge whether a student fits the program?" }
    ],
    insider: { zh: "弱的人背话术逼单，强的人先问出家长真正焦虑的是什么再对症", en: "Weak run a script to close; strong surface the real anxiety first" },
    followups: [
      { zh: "学员报了名但明显不匹配，你会怎么做？", en: "Enrolled but clearly a poor fit — what do you do?" }
    ]
  },
  "edu-teacher": {
    screens: { zh: "学科功底加课堂把控，能不能真的把知识教进学生脑子里", en: "Subject mastery plus classroom control that makes students learn" },
    asks: [
      { zh: "试讲一个你最拿手的知识点。", en: "Give a demo lesson on your strongest topic" },
      { zh: "班上学生水平差距很大，你一节课怎么兼顾？", en: "Wide ability spread in one class — how do you teach it?" },
      { zh: "一个学生就是不听课、还带节奏，你怎么办？", en: "A disruptive student pulls the class off — how do you handle it?" }
    ],
    insider: { zh: "弱的人把知识点讲完就算，强的人盯着学生有没有真听懂、当堂能不能用出来", en: "Weak finish the material; strong check students actually got it" },
    followups: [
      { zh: "怎么判断一节课教得好不好，你看什么？", en: "How do you tell a lesson worked — what do you look at?" },
      { zh: "家长质疑你的教学方法，你怎么沟通？", en: "A parent questions your method — how do you communicate?" }
    ]
  },
  "edu-trainer": {
    screens: { zh: "面向成人和兴趣学员的授课感染力，能不能把技能讲得实用、学员当场能上手", en: "Engaging adult delivery with practical, hands-on skill transfer" },
    asks: [
      { zh: "试讲一段，让我感受你怎么带动课堂。", en: "Give a short demo showing how you energize a room" },
      { zh: "成人学员基础参差不齐，你怎么让所有人都有收获？", en: "Mixed-level adults — how do you make sure everyone gains?" },
      { zh: "你怎么让一门偏理论的内容变得学员愿意听？", en: "How do you make theory-heavy content engaging?" }
    ],
    insider: { zh: "弱的人讲得热闹，强的人让学员带着能落地的东西走出教室", en: "Weak entertain; strong send learners out with something usable" },
    followups: [
      { zh: "学员反馈课程没用，你怎么调整？", en: "Learners say the course wasn't useful — how do you adjust?" }
    ]
  },
  "edu-curriculum": {
    screens: { zh: "课程设计的专业性，能不能对齐教学目标、做出教师真用得起来的教研和教案", en: "Instructional-design rigor aligned to outcomes and usable by teachers" },
    asks: [
      { zh: "给一个知识点，你怎么设计它的教学路径和练习？", en: "Design the learning path and practice for one topic" },
      { zh: "你设计的课程老师不按你的用，你怎么办？", en: "Teachers don't follow your curriculum — what do you do?" },
      { zh: "怎么用学习数据去迭代一门课程？", en: "How do you use learning data to iterate a course?" }
    ],
    insider: { zh: "弱的人堆知识点和资料，强的人从学习目标和常见错误倒推教学设计", en: "Weak pile up content; strong design back from goals and misconceptions" },
    followups: [
      { zh: "怎么衡量一套课程好不好？", en: "How do you measure whether a curriculum is good?" }
    ]
  },
  "edu-principal": {
    screens: { zh: "能不能同时扛住教学质量和招生营收，管好教师团队、处理家校危机", en: "Owning both teaching quality and revenue, staff, and crises" },
    asks: [
      { zh: "教学口碑和营收目标冲突时你怎么取舍？", en: "Reputation versus revenue targets — how do you trade off?" },
      { zh: "一个资深名师带不出成绩还闹情绪，你怎么管？", en: "A star teacher underperforms and acts out — how do you manage it?" },
      { zh: "出现家长集体投诉的危机，你怎么处理？", en: "A wave of parent complaints — how do you handle the crisis?" }
    ],
    insider: { zh: "弱的人只顾教学或只顾经营一头，强的人清楚两者互为因果、都要盯", en: "Weak lean one way; strong see quality and revenue as one loop" },
    followups: [
      { zh: "你怎么定和拆解一个校区的目标？", en: "How do you set and break down a campus's targets?" }
    ]
  },
  "edu-ta": {
    screens: { zh: "靠不靠谱有没有耐心，能不能盯住掉队学生、把老师课上讲的内容巩固下来", en: "Reliability, patience, catching stragglers, reinforcing the lesson" },
    asks: [
      { zh: "一个学生作业总不交，你怎么跟进？", en: "A student never turns in homework — how do you follow up?" },
      { zh: "批改时发现全班一道题都错，你怎么反馈给老师？", en: "The whole class missed one question — how do you flag it?" },
      { zh: "家长在群里问你孩子情况，你怎么答？", en: "A parent asks about their child in the chat — how do you reply?" }
    ],
    insider: { zh: "弱的人机械批改考勤，强的人主动发现哪个学生要掉队、及时提醒老师和家长", en: "Weak grade mechanically; strong flag at-risk students early" },
    followups: [
      { zh: "老师讲的和你理解的不一致，学生问你，你怎么办？", en: "You disagree with the teacher and a student asks you — what do you do?" }
    ]
  },
  "edu-tutor": {
    screens: { zh: "能不能诊断出单个学生的薄弱点，个性化辅导、盯出可量化的提分", en: "Diagnosing individual gaps and driving measurable score gains" },
    asks: [
      { zh: "一个学生成绩卡住不动，你怎么找原因、怎么破？", en: "A student's score plateaus — how do you diagnose and break it?" },
      { zh: "同一道错题，你怎么判断是知识不会还是习惯问题？", en: "A wrong answer — knowledge gap or bad habit, how do you tell?" },
      { zh: "怎么让一个抗拒学习的学生愿意跟你练？", en: "How do you get a resistant student to engage?" }
    ],
    insider: { zh: "弱的人陪着刷题，强的人先诊断薄弱环节再针对性补、盯着提分证据", en: "Weak drill along; strong diagnose then target, tracking gains" },
    followups: [
      { zh: "家长只看分数，短期提不上去你怎么沟通？", en: "Parents only watch scores and it's slow — how do you communicate?" }
    ]
  },
  "edu-advisor": {
    screens: { zh: "能不能横向统筹学员全程，盯住进度和情绪风险，把续报和口碑做出来", en: "Steering the whole journey, spotting risk, driving retention" },
    asks: [
      { zh: "一个学员成绩下滑还想退课，你怎么处理？", en: "A student's grades drop and they want to quit — what do you do?" },
      { zh: "你怎么同时盯几十个学员的进度、知道谁快出问题？", en: "How do you track dozens of students and spot who's at risk?" },
      { zh: "续报季到了，你怎么让家长愿意继续报？", en: "Renewal season — how do you keep families re-enrolling?" }
    ],
    insider: { zh: "弱的人等家长找上门，强的人主动盯数据和信号、在退课念头出现前就介入", en: "Weak wait for complaints; strong intervene before churn forms" },
    followups: [
      { zh: "老师和家长对孩子判断不一致，你怎么协调？", en: "Teacher and parent disagree about a child — how do you mediate?" }
    ]
  },
  "edu-psych": {
    screens: { zh: "心理辅导专业性和危机处理能力，守不守得住伦理边界", en: "Counseling skill, crisis handling, and ethical boundaries" },
    asks: [
      { zh: "一个学生透露有自伤念头，你第一步做什么？", en: "A student reveals self-harm thoughts — what's your first step?" },
      { zh: "学习问题背后其实是家庭问题，你怎么介入？", en: "The learning issue is really a family issue — how do you intervene?" },
      { zh: "家长要你透露孩子的咨询内容，你怎么处理？", en: "A parent demands to know what the child told you — what do you do?" }
    ],
    insider: { zh: "弱的人直接给学习建议，强的人先分辨这是学习问题还是需要转介的心理问题", en: "Weak give study tips; strong triage learning versus clinical need" },
    followups: [
      { zh: "你怎么判断一个案例超出了你的处理范围、要转介？", en: "How do you know a case exceeds your scope and needs referral?" }
    ]
  },
  "edu-career": {
    screens: { zh: "懂不懂升学就业行情，能不能把学员匹配到现实可达的去向、管住家长预期", en: "Knowing the landscape, matching to realistic outcomes, managing expectations" },
    asks: [
      { zh: "学员分数和目标学校有差距，家长不接受，你怎么谈？", en: "Score falls short of the target school and parents won't accept it" },
      { zh: "填志愿时冲稳保你怎么帮学员配？", en: "How do you balance reach, match, and safety choices?" },
      { zh: "怎么帮一个方向不明的学生找到合适的路径？", en: "How do you help a directionless student find a path?" }
    ],
    insider: { zh: "弱的人报个理想清单，强的人拿真实录取和就业数据把预期拉到现实", en: "Weak hand over a wish list; strong ground it in real placement data" },
    followups: [
      { zh: "你怎么持续更新对院校和就业市场的判断？", en: "How do you keep your read on schools and the job market current?" }
    ]
  },
  "edu-online": {
    screens: { zh: "能不能设计出让人学得下去的在线体验，用数据把完课率和续报做上去", en: "Designing sticky online learning and lifting completion with data" },
    asks: [
      { zh: "你的课程完课率很低，你怎么诊断和改？", en: "Low completion rate — how do you diagnose and fix it?" },
      { zh: "怎么设计能让学员坚持学下去的节奏和激励？", en: "How do you design pacing and incentives that keep learners going?" },
      { zh: "自适应学习听着好，落地时最大的坑是什么？", en: "Adaptive learning sounds great — what's the biggest pitfall in practice?" }
    ],
    insider: { zh: "弱的人把线下课搬到线上，强的人按线上注意力规律重新设计学习路径", en: "Weak port classroom online; strong redesign for online attention" },
    followups: [
      { zh: "你看哪些数据判断一门在线课到底有没有效果？", en: "Which metrics tell you an online course actually works?" }
    ]
  },
  "edu-registrar": {
    screens: { zh: "能不能在教师、教室、学员多重约束下排好课，把学籍成绩管得准、不出错", en: "Scheduling under constraints and keeping records accurate" },
    asks: [
      { zh: "一个老师突然请假，二十个班要调，你怎么排？", en: "A teacher calls in sick and twenty classes need rescheduling" },
      { zh: "排课时教室和老师时间都撞了，你怎么解？", en: "Room and teacher times both clash — how do you resolve it?" },
      { zh: "成绩录入出错被家长发现，你怎么处理和防范？", en: "A grade-entry error a parent caught — how do you fix and prevent it?" }
    ],
    insider: { zh: "弱的人手忙脚乱救火，强的人把约束和冲突规则理清、让排课有章可循、不用反复重排", en: "Weak firefight; strong codify constraints so scheduling doesn't redo itself" },
    followups: [
      { zh: "怎么让排课既满足教学又不浪费资源？", en: "How do you schedule to serve teaching without wasting capacity?" }
    ]
  }
};
