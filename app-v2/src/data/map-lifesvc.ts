import type { Industry, BL } from "./atlas";

/* ============================================================================
   运转图 · 生活服务五张（健身与运动 / 美业 / 宠物 / 文旅与娱乐场所 / 居民服务与修理）
   ----------------------------------------------------------------------------
   席位全部取自 ind-lifesvc.ts 的真实岗位，图上名字按位置微调，没有新造职业。
   五个行业的共同真相是「人就是产能、服务在现场发生、复购决定生死」，但形状不同：

   · 健身（flywheel）：引流、成交、上课出效果、续卡转介绍是一个自强化闭环，
     转介绍便宜过投流，所以钱赚在续费；环断在教练身上。
   · 美业（flywheel）：同一个闭环，钱卡在人身上——客人认的是给她做的那双手，
     技师带走客户是这行的真实风险，所以督导与会员运营管的是标准化与留客，
     跑通的单店再靠招商与拓店复制出去，新店回到引流那一头。
   · 宠物（hub）：流动的是宠物（主人跟着一起来），医院走接诊、检验影像、诊断
     治疗、住院、复诊这条通路，门店走洗护寄养与零售那条线，兽医横向统筹。
   · 文旅（flywheel）：客流是内容带来的，评价与二次传播回流成新的引流。
   · 居民服务（platform）：需求侧是家庭、供给侧是师傅与阿姨，中间那层撮合并
     担保，两头都不稳定，所以给 slots 标了 side 并填了 sidesMeta。

   连线一律按 SIPOC 写「谁的产出等于谁的输入」，每条带出处与置信度；回环只写
   真实存在的那几条（复诊、返工、评价回流、续卡转介绍）。
   ============================================================================ */

const b = (zh: string, en: string): BL => ({ zh, en });

/* ---- ③ 宠物 —— 宠物流经系统，兽医横向统筹 ---- */
export const petMap: Industry = {
  id: "pet",
  name: b("宠物", "Pet care & veterinary"),
  archetype: "hub",
  tagline: b(
    "宠物医疗与服务围绕宠物及其饲主展开：医疗路径涵盖接诊、检验、诊断、治疗和复诊，日常服务涵盖寄养、训练与商品零售；兽医负责统筹医疗方案、风险沟通和费用安排。",
    "Pet care centers on the animal and its owner. The clinical pathway covers intake, diagnostics, treatment, and follow-up, while routine services include boarding, training, and retail. Veterinarians coordinate care plans, risk communication, and cost decisions."
  ),
  frame: "宠物诊疗通路 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: b("行业概览：以医疗、护理与零售一体化的宠物服务机构为参考。", "Industry overview based on an integrated veterinary, care, and retail organization.") },
  hub: "ptm-vet",
  spokes: ["intake", "exam", "treat", "ward", "recheck"],
  loop: { from: "recheck", to: "intake", label: b("疫苗驱虫与复诊到期，把宠物再带回来", "vaccines and rechecks due → the pet comes back") },
  slots: [
    { id: "intake", label: b("到店接诊", "Intake"), note: b("接待主人、保定宠物、录主诉与体征", "greet the owner, restrain the pet, log complaint and vitals") },
    { id: "exam", label: b("检验影像", "Labs & imaging"), note: b("血检生化与拍片超声，出报告给医生", "bloods, radiography and ultrasound reported to the vet") },
    { id: "treat", label: b("诊断治疗", "Treat"), note: b("定方案、用药与手术", "plan, medicate, operate") },
    { id: "ward", label: b("住院照护", "Ward"), note: b("住院用药、观察记录与交接班", "in-patient meds, observation, handover") },
    { id: "groom", label: b("寄养与训练", "Boarding & training"), note: b("寄养期间的照护与行为训练", "care during boarding, plus behaviour training") },
    { id: "recheck", label: b("复诊与复购", "Recheck & repeat"), note: b("复诊提醒、疫苗到期与粮和用品复购", "recheck reminders, vaccine dates, food and supply repeats") },
  ],
  roles: [
    { id: "ptm-clerk", name: b("宠物门店导购", "Pet Store Associate"), title: "Pet Store Sales Associate", soc: "41-2031", slot: "intake", tier: "junior", turns: b("把到店的主人接住，分到洗护或医疗", "Owners received and routed to grooming or care"), conf: "high",
      interview: { screens: b("说得清选粮与用品，也接得住转诊", "Advises on food and gear, and knows when to route to the vet"),
        asks: [b("主人问哪种粮最好你怎么答", "\"Which food is best\" — your answer")],
        insider: b("强的人按宠物的年龄与毛病推荐，弱的人推提成高的", "Strong ones recommend by age and condition, weak ones by commission") } },
    { id: "ptm-vetassist", name: b("兽医助理", "Veterinary Assistant"), title: "Veterinary Assistant", soc: "31-9096", slot: "exam", tier: "junior", turns: b("把宠物保定好、把主诉与体征录清", "The pet restrained, the complaint and vitals recorded"), conf: "high",
      interview: { screens: b("保定得住动物，也记得准体征", "Restrains the animal and records vitals accurately"),
        asks: [b("大型犬呲牙不让碰你怎么保定", "A large dog is baring teeth — how do you restrain it")],
        insider: b("强的人先看动物的紧张信号再动手，弱的人上去就压", "Strong ones read the stress signals first, weak ones just pin it down") } },
    { id: "ptm-surgeon", name: b("宠物外科医师", "Veterinary Surgeon"), title: "Veterinary Surgeon", soc: "29-1131", slot: "treat", tier: "senior", turns: b("把该开的刀开好、把术后管住", "The right surgery done and the recovery held"), conf: "high",
      interview: { screens: b("手术适应症的判断与术后管理", "Judging indication, then managing recovery"),
        asks: [b("术中发现和影像判断不一致你怎么决定", "What you find in surgery contradicts the imaging — your call")],
        insider: b("强的人术前把不做手术的选项也讲清，弱的人只讲手术能解决什么", "Strong ones present the non-surgical option too, weak ones only sell the operation") } },
    { id: "ptm-nutritionist", name: b("宠物营养师", "Pet Nutritionist"), title: "Pet Nutritionist", slot: "treat", tier: "mid", support: true, emerging: true, turns: b("把病史与体重算成一份喂养方案", "History and weight → a feeding plan"), conf: "medium",
      interview: { screens: b("算得清营养需求，也扭得过主人的喂养习惯", "Calculates the need and shifts the owner's habits"),
        asks: [b("主人坚持喂自制鲜食你怎么调", "The owner insists on home-cooked food — how do you adjust")],
        insider: b("强的人给能坚持下去的方案，弱的人开一份没人做得到的食谱", "Strong ones write a plan that can be kept, weak ones write an impossible recipe") } },
    { id: "ptm-vetdir", name: b("宠物医院院长", "Veterinary Hospital Director"), title: "Hospital Director", soc: "11-9111", slot: "treat", tier: "senior", support: true, band: "back", turns: b("把医疗质量、医生团队与经营指标一起管", "Clinical quality, the vet team and the numbers together"), conf: "high",
      interview: { screens: b("同时管得住医疗质量与经营账", "Holds clinical quality and the P&L at once"),
        asks: [b("医生想上新设备但一个月做不了几例你批不批", "A vet wants new equipment used a few times a month — do you approve")],
        insider: b("强的人拿病历抽查与复诊率看质量，弱的人只看月营收", "Strong ones audit records and recheck rates, weak ones read only monthly revenue") } },
    { id: "ptm-vetnurse", name: b("宠物护士（住院护理）", "Veterinary Nurse (Ward)"), title: "Veterinary Nurse", soc: "29-2056", slot: "ward", tier: "mid", turns: b("把住院宠物的用药与异常盯住", "In-patient meds given and every change caught"), conf: "high",
      interview: { screens: b("住院观察的细致度与交接班的准头", "Care in observation and accuracy at handover"),
        asks: [b("输液中宠物突然发抖你先做什么", "A pet starts shaking mid-infusion — what first")],
        insider: b("强的人交接班把每一项异常写清，弱的人只写一切正常", "Strong ones write every abnormality into the handover, weak ones write \"all normal\"") } },
    { id: "ptm-care", name: b("宠物护理与寄养", "Pet Boarding & Care"), title: "Boarding Attendant", soc: "39-2021", slot: "groom", tier: "junior", turns: b("把寄养宠物的吃睡与情绪都看住", "Boarded pets watched for food, sleep and mood"), conf: "high",
      interview: { screens: b("看得住寄养宠物的吃喝与情绪", "Keeps track of eating, drinking and mood"),
        asks: [b("寄养的狗两天不吃东西你怎么办", "A boarded dog hasn't eaten for two days")],
        insider: b("强的人每天给主人发一段视频与进食记录，弱的人等出事才打电话", "Strong ones send daily video and feeding logs, weak ones call only when something goes wrong") } },
    { id: "ptm-trainer", name: b("宠物训练师", "Dog Trainer"), title: "Dog Trainer", soc: "39-2011", slot: "groom", tier: "mid", support: true, turns: b("把行为问题教到主人在家能接着做", "Behaviour work the owner can continue at home"), conf: "high",
      interview: { screens: b("教得会主人，不只是自己能指挥", "Teaches the owner, not just commands the dog"),
        asks: [b("狗在家乱咬东西主人说训不动你怎么办", "The dog chews everything and the owner says training fails")],
        insider: b("强的人把训练拆成主人每天十分钟能做的事，弱的人只在课上演一遍", "Strong ones break it into ten minutes a day, weak ones only demo in class") } },
    { id: "ptm-storemgr", name: b("宠物门店店长", "Pet Store Manager"), title: "Pet Store Manager", soc: "41-1011", slot: "recheck", tier: "senior", turns: b("把复诊、洗护与复购排成回头客", "Rechecks, grooming and repeats turned into regulars"), conf: "high",
      interview: { screens: b("洗护排单、寄养满位与复购一起算得清", "Grooming slots, boarding capacity and repeat rate in one view"),
        asks: [b("周末洗护排不下、寄养又满位你怎么调", "Weekend grooming is oversubscribed and boarding is full")],
        insider: b("强的人盯到店频次与复购率，弱的人只盯当天流水", "Strong ones watch visit frequency and repeat rate, weak ones only today's till") } },
    { id: "ptm-ecom", name: b("宠物品牌与电商运营", "Pet Brand & E-commerce"), title: "E-commerce Operations", slot: "recheck", tier: "mid", support: true, emerging: true, turns: b("把线上的粮与用品做成回购", "Online food and gear turned into reorders"), conf: "medium",
      interview: { screens: b("投放与内容能不能带来回购", "Whether spend and content produce reorders"),
        asks: [b("新客买一次就不来了你怎么改", "First-time buyers never come back — what do you change")],
        insider: b("强的人按回购周期做提醒与组合装，弱的人只在大促打折", "Strong ones work the reorder cycle with bundles and reminders, weak ones only discount on sale days") } },
    { id: "ptm-vet", name: b("宠物医生", "Veterinarian"), title: "Veterinarian (Companion Animal)", soc: "29-1131", slot: "treat", tier: "senior", turns: b("把主诉与检查判成一套治疗方案", "Complaint plus tests → a treatment plan"), conf: "high",
      interview: { screens: b("诊断思路清楚，还得跟主人把钱与预后说明白", "Clear diagnostic reasoning, plus honest talk on cost and prognosis"),
        asks: [b("主人只肯出一千块但该做的检查不止这些你怎么办", "The owner caps spend below what the workup needs"), b("猫呕吐三天你先排什么", "A cat vomiting for three days — what do you rule out first")],
        insider: b("强的人先说清最坏的情况再谈方案，弱的人先报个便宜的试试", "Strong ones state the worst case before the plan, weak ones start with something cheap") } },
  ],
  handoffs: [
    { from: "ptm-clerk", to: "ptm-vetassist", gives: b("看着不对劲、转去接诊的宠物", "A pet that looks off, routed to intake"), src: "manual", conf: "medium" },
    { from: "ptm-vetassist", to: "ptm-vet", gives: b("保定好的宠物与主诉、体温体重", "A restrained pet, its complaint, temperature and weight"), src: "ONET", conf: "high" },
    { from: "ptm-vet", to: "ptm-surgeon", gives: b("需要手术的病例与术前评估", "A surgical case with its pre-op assessment"), src: "SIPOC", conf: "high" },
    { from: "ptm-vet", to: "ptm-nutritionist", gives: b("需要换处方粮的病例与病史", "A case needing a prescription diet, with history"), src: "manual", conf: "medium" },
    { from: "ptm-surgeon", to: "ptm-vetnurse", gives: b("术后住院的宠物与医嘱", "A post-op pet and its orders"), src: "SIPOC", conf: "high" },
    { from: "ptm-vetnurse", to: "ptm-vet", gives: b("住院期间的用药记录与异常", "Ward medication log and anything abnormal"), src: "ONET", conf: "high", loop: true },
    { from: "ptm-vetdir", to: "ptm-vet", gives: b("病历质控与医疗规范要求", "Record audits and clinical standards"), src: "JD", conf: "medium" },
    { from: "ptm-care", to: "ptm-vet", gives: b("寄养期间出异常的宠物", "A boarded pet that turned abnormal"), src: "manual", conf: "medium" },
    { from: "ptm-vet", to: "ptm-storemgr", gives: b("出院医嘱与复诊时间，交门店做提醒", "Discharge orders and recheck date for the store to chase"), src: "manual", conf: "medium" },
    { from: "ptm-storemgr", to: "ptm-ecom", gives: b("门店的复购清单与常买的粮", "The store's repeat list and its regular food SKUs"), src: "JD", conf: "medium" },
    { from: "ptm-storemgr", to: "ptm-clerk", gives: b("到期该打疫苗与该洗护的名单", "Who is due for vaccines and grooming"), src: "manual", conf: "medium", loop: true },
    { from: "ptm-vet", to: "ptm-vetassist", gives: { zh: "开出的检验与影像单，交助理采样拍片", en: "Lab and imaging orders for the assistant to run" }, src: "SIPOC", conf: "high" },
    { from: "ptm-vetassist", to: "ptm-vet", gives: { zh: "采样拍片的结果与保定时观察到的异常", en: "Sample and imaging results, plus what was seen during restraint" }, src: "SIPOC", conf: "high", loop: true },
    { from: "ptm-clerk", to: "ptm-care", gives: { zh: "到店预约的寄养单与宠物脾气备注", en: "Boarding bookings with temperament notes" }, src: "JD", conf: "medium" },
    { from: "ptm-care", to: "ptm-storemgr", gives: { zh: "寄养结束的客人与下次预约", en: "Finished boarding stays and the next booking" }, src: "SIPOC", conf: "medium" },
    { from: "ptm-vet", to: "OUT", gives: b("治好能回家的宠物与主人听得懂的医嘱", "A pet well enough to go home, with orders the owner understands"), src: "SIPOC", conf: "high" },
    { from: "ptm-trainer", to: "OUT", gives: b("主人在家能接着练的行为方案", "A behaviour plan the owner can keep running"), src: "JD", conf: "medium" },
    { from: "ptm-ecom", to: "OUT", gives: b("送到家的粮与用品", "Food and supplies delivered to the door"), src: "JD", conf: "medium" },
  ],
  mobility: [
    { from: "ptm-vetassist", to: "ptm-vetnurse", note: b("医助进修考证做护理", "assistant → veterinary nurse") },
  ],
};

/* ---- ④ 文旅与娱乐场所 —— 内容驱动的客流飞轮 ---- */
export const leisureMap: Industry = {
  id: "leisure",
  name: b("文旅与娱乐场所", "Tourism, attractions & entertainment"),
  archetype: "flywheel",
  tagline: b(
    "内容与口碑形成出行需求，产品和计调完成线路、交通、住宿与餐饮安排，销售渠道组织成行，现场服务团队负责交付体验；游客评价和内容反馈影响后续获客与产品优化。",
    "Content and reputation generate travel demand. Product and tour operations arrange itineraries, transport, accommodation, and dining; sales channels assemble bookings; and on-site teams deliver the experience. Traveler reviews and content then influence future acquisition and product improvement."
  ),
  frame: "游客旅程 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: b("行业概览：以景区、旅行社、住宿与娱乐场所共同参与的游客旅程为主线。", "Industry overview organized around a traveler journey shared by attractions, agencies, accommodation providers, and entertainment venues.") },
  keystone: b("口碑与复游客流", "Reviews & repeat visits"),
  loop: { from: "review", to: "content", label: b("客人发的照片与评分变成下一批人的种草内容", "guest photos and ratings → the next cohort's inspiration") },
  slots: [
    { id: "content", label: b("种草引流", "Inspire"), note: b("内容投放、平台分销与影片宣发", "content spend, channel distribution, film marketing") },
    { id: "product", label: b("产品与排产", "Product"), note: b("线路设计、计调锁资源与影院排片", "itinerary design, locking supply, cinema programming") },
    { id: "book", label: b("收客成行", "Book"), note: b("门市与线上收客、成团与预订", "retail and online sales, departures and bookings") },
    { id: "arrive", label: b("到店接待", "Arrive"), note: b("入园验票、入住接待与开场前接待", "gate entry, check-in, pre-show reception") },
    { id: "experience", label: b("体验与讲解", "Experience"), note: b("带团讲解、主持带本与放映运行", "guiding, hosting a session, running the projection") },
    { id: "review", label: b("评价与传播", "Review"), note: b("离店评价、平台评分与二次传播", "post-visit reviews, platform ratings, word of mouth") },
  ],
  roles: [
    { id: "lem-scenicsales", name: b("景区营销与渠道", "Attraction Sales & Channel"), title: "Attraction Channel Marketer", soc: "41-3091", slot: "content", tier: "mid", turns: b("把景区卖进平台与旅行社的货架", "The attraction placed on platform and agency shelves"), conf: "medium",
      interview: { screens: b("谈得下渠道，也做得出淡季的客流", "Wins channels and still fills the off-season"),
        asks: [b("淡季门票怎么卖你有什么办法", "How do you sell tickets in the off-season")],
        insider: b("强的人按渠道算到园成本，弱的人只会给平台加佣金", "Strong ones cost each channel per visitor, weak ones just raise commission") } },
    { id: "lem-distrib", name: b("电影发行", "Film Distribution"), title: "Film Distribution Manager", soc: "41-3091", slot: "content", tier: "mid", turns: b("把一部片子谈进影院的排片表", "A film argued onto the schedule"), conf: "medium",
      interview: { screens: b("跑影院谈得下排片占比", "Wins showtime share cinema by cinema"),
        asks: [b("影院说你这部片上座率低不给场次你怎么谈", "A cinema cites weak occupancy and cuts your showtimes")],
        insider: b("强的人拿同城同类片的实际上座说话，弱的人只讲情面", "Strong ones argue with comparable local occupancy, weak ones trade on favours") } },
    { id: "lem-product", name: b("线路产品顾问", "Itinerary Product Consultant"), title: "Itinerary Product Manager", soc: "13-1121", slot: "product", tier: "mid", turns: b("把一个玩法算成能卖的线路", "An idea costed into a sellable itinerary"), conf: "medium",
      interview: { screens: b("设计线路时同时算得清成本与体验", "Designs for cost and experience at once"),
        asks: [b("同价位竞品比你多一个景点你怎么改", "A rival at the same price adds one more stop")],
        insider: b("强的人先砍掉不值当的景点再补一个记得住的体验，弱的人一路加点", "Strong ones cut a weak stop and add a memorable one, weak ones keep piling stops on") } },
    { id: "lem-planner", name: b("旅行社计调", "Tour Operations Planner"), title: "Tour Operations Planner", soc: "43-4181", slot: "product", tier: "mid", turns: b("把车房餐与时刻锁成一个能出的团", "Transport, rooms, meals and timing locked into a departure"), conf: "high",
      interview: { screens: b("资源锁得死，突发也换得动", "Locks supply hard and still swaps under pressure"),
        asks: [b("出团前一天酒店说超售你怎么办", "The hotel oversells the night before departure")],
        insider: b("强的人手上常年备着替代房与替代车，弱的人只信一家供应商", "Strong ones keep backup rooms and coaches standing, weak ones trust one supplier") } },
    { id: "lem-programmer", name: b("排片员", "Cinema Programmer"), title: "Cinema Programmer", slot: "product", tier: "mid", emerging: true, turns: b("把预售与上座排成每天的场次", "Presales and occupancy → the daily schedule"), conf: "medium",
      interview: { screens: b("排片能不能把预售与厅型配平", "Balances presales against auditorium size"),
        asks: [b("两部新片都要黄金场你怎么排", "Two new releases both want prime time")],
        insider: b("强的人按分时段的实际上座调场次，弱的人照发行给的比例排", "Strong ones tune by actual occupancy per slot, weak ones follow the distributor's split") } },
    { id: "lem-travelsales", name: b("旅游顾问", "Travel Sales Consultant"), title: "Travel Consultant", soc: "41-3041", slot: "book", tier: "junior", turns: b("把来咨询的人收成成团的客", "Enquiries turned into filled departures"), conf: "high",
      interview: { screens: b("问得出客人真正的顾虑，也收得下单", "Surfaces the real objection and still closes"),
        asks: [b("客人比了三家嫌你贵八百你怎么说", "Three quotes compared and yours is eight hundred more")],
        insider: b("强的人把行程里的差别讲成客人在意的事，弱的人只跟着降价", "Strong ones translate itinerary differences into what the guest cares about, weak ones just cut price") } },
    { id: "lem-scenicops", name: b("景区运营", "Attraction Operations"), title: "Attraction Operations Supervisor", soc: "39-1014", slot: "arrive", tier: "mid", turns: b("把入园动线与排队时长管住", "Visitor flow and queue times held in check"), conf: "high",
      interview: { screens: b("客流一挤就见真功夫", "A crowd shows what they are made of"),
        asks: [b("节假日入口排队一小时你怎么疏", "An hour-long queue at the gate on a holiday")],
        insider: b("强的人开园前就按预约量布好人力，弱的人等排起来才加通道", "Strong ones staff to booked volume before opening, weak ones open lanes after the queue forms") } },
    { id: "lem-host", name: b("民宿管家", "Guesthouse Host"), title: "Guesthouse Host", soc: "43-4081", slot: "arrive", tier: "junior", turns: b("把客人接住，住得舒服", "Guests received and comfortable"), conf: "medium",
      interview: { screens: b("接待的分寸与处理麻烦的手脚", "Judgment in hosting and speed in fixing trouble"),
        asks: [b("客人半夜说热水器坏了你怎么办", "A guest reports no hot water at midnight")],
        insider: b("强的人把客人的需求提前问出来，弱的人等差评出来才知道", "Strong ones ask what the guest needs in advance, weak ones learn it from the review") } },
    { id: "lem-guide", name: b("导游与领队", "Tour Guide & Leader"), title: "Tour Guide", soc: "39-7011", slot: "experience", tier: "mid", turns: b("把行程带完，中间不出岔子", "The trip delivered end to end without incident"), conf: "high",
      interview: { screens: b("带得住团，也扛得住临时状况", "Holds a group together and absorbs the unexpected"),
        asks: [b("团里有人在景区突然晕倒你怎么处置", "A guest collapses at the site — your response"), b("客人要求改行程其他人不同意你怎么办", "One guest demands a change the rest refuse")],
        insider: b("强的人出发前就把行程里的坑跟客人说清，弱的人一路应付", "Strong ones flag the trip's rough edges before departure, weak ones improvise all week") } },
    { id: "lem-docent", name: b("景区讲解员", "Attraction Docent"), title: "Docent", soc: "39-7011", slot: "experience", tier: "junior", turns: b("把一段历史讲成客人记得住的东西", "History turned into something a visitor remembers"), conf: "high",
      interview: { screens: b("讲得让人听得下去，还能按人群换讲法", "Keeps attention and adapts to the audience"),
        asks: [b("一队小学生和一队老人你怎么换讲法", "A school group then a group of seniors — how do you switch")],
        insider: b("强的人手上有几段能救场的故事，弱的人背稿子", "Strong ones keep a few stories in reserve, weak ones recite the script") } },
    { id: "lem-dm", name: b("剧本杀主持", "Murder-mystery Game Master"), title: "Game Master", slot: "experience", tier: "junior", emerging: true, turns: b("把一场本主持到玩家肯发朋友圈", "A session hosted well enough that players post about it"), conf: "medium",
      interview: { screens: b("控得住节奏，也带得动不入戏的玩家", "Paces the session and pulls in the reluctant"),
        asks: [b("一桌里有人全程玩手机你怎么办", "One player is on their phone the whole session")],
        insider: b("强的人按这桌玩家的状态调线索节奏，弱的人照本读完", "Strong ones pace clues to the table's mood, weak ones read the script through") } },
    { id: "lem-projection", name: b("放映技术", "Projectionist"), title: "Projectionist", soc: "39-3021", slot: "experience", tier: "mid", support: true, turns: b("把画面与声音调到不出故障", "Picture and sound set so nothing fails"), conf: "high",
      interview: { screens: b("设备出故障时的处置速度", "How fast they recover from a fault"),
        asks: [b("放到一半黑屏满场观众等着你怎么办", "The screen goes dark mid-film with a full house waiting")],
        insider: b("强的人开场前把密钥与声画都试过一遍，弱的人等观众来喊", "Strong ones test keys, picture and sound before the show, weak ones wait for complaints") } },
    { id: "lem-staymgr", name: b("民宿店长", "Guesthouse Manager"), title: "Guesthouse Manager", soc: "11-9081", slot: "review", tier: "senior", turns: b("把出租率与平台评分一起做上去", "Occupancy and platform rating lifted together"), conf: "high",
      interview: { screens: b("定价、出租率与评分三件事一起管", "Runs pricing, occupancy and ratings as one problem"),
        asks: [b("淡季房价降到多少你能守住", "How low can you take the off-season rate and hold"), b("平台评分掉下来你先改什么", "The rating slips — what do you fix first")],
        insider: b("强的人从差评里挑出能改的那两条，弱的人刷好评盖过去", "Strong ones pick the two fixable complaints, weak ones bury them under padded reviews") } },
    { id: "lem-venuemgr", name: b("密室与游乐门店店长", "Escape Room & Arcade Manager"), title: "Venue Manager", soc: "11-9072", slot: "review", tier: "senior", turns: b("把翻台率与点评评分管成回头客", "Turnover and ratings turned into regulars"), conf: "high",
      interview: { screens: b("翻台、上新与评分一起盯得住", "Watches turnover, new content and ratings together"),
        asks: [b("周末排不满你怎么调场次与团购", "Weekend sessions aren't filling — how do you adjust")],
        insider: b("强的人按主持人的口碑排场次，弱的人只压价格上团购", "Strong ones schedule around each host's reputation, weak ones only cut price on group deals") } },
  ],
  handoffs: [
    { from: "lem-scenicsales", to: "lem-product", gives: b("渠道反馈的热销玩法与客源结构", "What sells and who is buying, back from channels"), src: "JD", conf: "medium" },
    { from: "lem-distrib", to: "lem-programmer", gives: b("影片档期、宣发物料与谈定的排片占比", "Release dates, materials and the agreed showtime share"), src: "JD", conf: "medium" },
    { from: "lem-product", to: "lem-planner", gives: b("定型线路与成本报价", "A locked itinerary and its costing"), src: "SIPOC", conf: "high" },
    { from: "lem-planner", to: "lem-travelsales", gives: b("锁好车房餐的可卖团期", "A departure with transport, rooms and meals secured"), src: "SIPOC", conf: "high" },
    { from: "lem-travelsales", to: "lem-guide", gives: b("成团名单与客人的特殊要求", "The passenger list and its special requests"), src: "SIPOC", conf: "high" },
    { from: "lem-travelsales", to: "lem-host", gives: b("预订到店的客人与入住时间", "Bookings and arrival times"), src: "SIPOC", conf: "medium" },
    { from: "lem-programmer", to: "lem-projection", gives: b("每日场次表与厅型安排", "The daily showtimes and screen assignments"), src: "SIPOC", conf: "high" },
    { from: "lem-guide", to: "lem-scenicops", gives: b("团队到景区的时间与人数", "When the group arrives and how many"), src: "SIPOC", conf: "medium" },
    { from: "lem-scenicops", to: "lem-docent", gives: b("分好的团队与入园动线", "An assigned group and its route through the site"), src: "SIPOC", conf: "medium" },
    { from: "lem-host", to: "lem-staymgr", gives: b("住客的体验反馈与房间问题", "Guest feedback and room faults"), src: "JD", conf: "medium" },
    { from: "lem-dm", to: "lem-venuemgr", gives: b("场次口碑与玩家复盘反馈", "Session reputation and player debriefs"), src: "JD", conf: "medium" },
    { from: "lem-guide", to: "OUT", gives: b("一趟没出岔子的行程", "A trip that went right"), src: "SIPOC", conf: "high" },
    { from: "lem-docent", to: "OUT", gives: b("讲明白了的一趟游览", "A visit that was actually explained"), src: "SIPOC", conf: "medium" },
    { from: "lem-projection", to: "OUT", gives: b("画面声音都不出岔子的一场放映", "A screening with clean picture and sound"), src: "SIPOC", conf: "medium" },
    { from: "lem-staymgr", to: "lem-scenicsales", gives: b("平台评分与好评内容，回流成新的引流素材", "Ratings and good reviews recycled into acquisition"), src: "manual", conf: "medium", loop: true },
    { from: "lem-venuemgr", to: "lem-scenicsales", gives: b("点评评分与团购销量，喂回投放", "Review scores and group-deal volume fed back into spend"), src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "lem-docent", to: "lem-guide", note: b("讲解员考证转导游带团", "docent → tour guide") },
    { from: "lem-planner", to: "lem-product", note: b("计调熟资源转线路产品", "operations → product") },
    { from: "lem-host", to: "lem-staymgr", note: b("管家熟房态转民宿店长", "host → guesthouse manager") },
    { from: "lem-dm", to: "lem-venuemgr", note: b("主持口碑做起来升店长", "game master → venue manager") },
  ],
};

export const LIFESVC_MAPS: Industry[] = [petMap, leisureMap];
