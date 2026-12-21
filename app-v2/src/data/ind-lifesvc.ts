/* ============================================================================
   生活服务 —— 健身与运动 / 美业 / 宠物 / 文旅与娱乐场所 / 居民服务与修理
   ----------------------------------------------------------------------------
   2026.07.31 覆盖度审计的结论最刺眼的一块：整个「生活服务」分区在原目录里不存在。
   「宠物」「美容」「家政」「殡葬」「导游」「影院」「景区」「民宿」八个词在原目录里
   各出现零次，「健身」只出现在一句注释里——那句注释写着「教练在生活服务的『健身与
   运动』族里」，可当时并没有这个族。这五个行业合起来是中国就业人数最大的服务业腹地，
   却连一个对口去向都没有，所以本轮把「生活服务」作为新分区（sector: "life"）建起来。

   数据口径：BOSS 直聘 / 猎聘 / 58 同城 的真实在招岗位名为主源，行业锚 国标
   GB/T 4754-2017，职责一句话按真实职责写，不套模板。
   暂无运转图：这五个行业还没画 atlas.ts 里的运转图，所以不给 mapId——界面会只出
   目录视图，不出运转图切换器（见 atlas-explore 的 flowAvail 判断），不会报错也不留
   空白。运转图与面试情报随后补。

   两处口径说明：
   • 一线技师、教练、上门服务岗以现场面试加实操考核为主，行业 online 给 0；宠物与
     文旅有真实的总部研发、品牌电商与院线发行层，给 1。
   • 别名避开已被别的行业认领的整词（「康复治疗师」在医疗、「营养师」在公共卫生、
     「课程顾问」在教育、「店长」在餐饮、「安全员」在建筑），改收本行业带限定词的真实
     全称，免得把别人的正解抢走。反过来，「计调」这一条是要抢回来的：它是「统计调查」
     的子串，原来搜「计调」会落到政府的统计调查岗，旅行社计调收下这个整词别名即可归位。
   ============================================================================ */

import { b, F, R, type CatIndustry } from "./roles-kit";

/* ---- ③ 宠物 ---- */
const pet: CatIndustry = {
  id: "pet",
  name: b("宠物", "Pet Care & Veterinary"),
  sector: "life",
  gist: b("宠物医疗、洗护美容、食品用品研发与门店电商", "Veterinary care, grooming, pet food and product R&D, retail and e-commerce"),
  online: 1,
  mapId: "pet",
  foldedInto: "consumer-cat",
  families: [
    F("pet-med", b("宠物医疗", "Veterinary Care"), b("门诊、外科、影像检验与医院经营", "Clinic, surgery, imaging and lab, hospital management")),
    F("pet-food", b("宠物食品与用品", "Pet Food & Supplies"), b("宠粮配方、用品开发、品控与药械供应", "Pet-food formulation, product development, QC, animal-health supply")),
    F("pet-retail", b("门店与电商运营", "Retail & E-commerce"), b("宠物店经营、导购与线上品牌运营", "Store P&L, floor sales, online brand operations")),
    F("pet-train", b("训练与寄养", "Training & Boarding"), b("行为训练、寄养照护与上门喂养", "Behaviour training, boarding, pet sitting")),
  ],
  roles: [
    // 宠物医疗
    R("pet-vet", b("宠物医生", "Veterinarian (Companion Animal)"), "pet-med", b("接诊问诊、开检查与用药方案，跟主人沟通治疗与费用", "Examines patients, orders tests, prescribes, and briefs owners"), ["执业兽医", "宠物医师", "小动物医师", "宠物大夫", "宠物临床医生"], { track: "health" }),
    R("pet-surgeon", b("宠物外科医师", "Veterinary Surgeon"), "pet-med", b("做软组织与骨科手术，术前评估与术后管理一并负责", "Performs soft-tissue and orthopedic surgery with peri-op care"), ["宠物外科医师", "宠物手术医师", "软组织外科", "宠物骨科医师"], { track: "health" }),
    R("pet-vetdir", b("宠物医院院长", "Veterinary Hospital Director"), "pet-med", b("管医院的医疗质量、医生团队与经营指标", "Runs the hospital's clinical quality, vet team and business numbers"), ["宠物医院院长", "医院院长", "宠物医院店长", "医疗院长", "门店院长"], { track: "mgmt" }),
    R("pet-vetassist", b("兽医助理与护理", "Veterinary Assistant & Nurse"), "pet-med", b("保定动物、备器械、输液抽血与住院观察记录", "Restrains animals, preps instruments, runs IVs and ward records"), ["兽医助理", "宠物护士", "医助", "动物护理员", "宠物护理助理"], { track: "health" }),
    // 宠物护理与美容
    // 宠物食品与用品
    R("pet-rd", b("宠物食品研发", "Pet Food R&D"), "pet-food", b("做主粮与湿粮配方、打样试产，跟工厂调工艺与适口性", "Formulates dry and wet food, runs trials, tunes process and palatability"), ["宠物食品研发", "宠粮研发", "宠物配方研发", "宠物食品工程师", "湿粮研发"], { track: "title" }),
    R("pet-nutritionist", b("宠物营养师", "Pet Nutritionist"), "pet-food", b("按犬猫年龄病史算营养需求，给喂养与处方粮建议", "Calculates nutrient needs by age and history, advises on diet"), ["宠物营养师", "宠物营养顾问", "宠粮营养师", "宠物食品营养师"]),
    R("pet-product", b("宠物用品产品开发", "Pet Product Development"), "pet-food", b("定义猫砂盆、牵引、智能喂食器这类新品，找工厂落地量产", "Specs litter boxes, leashes and smart feeders, then sources production"), ["宠物用品开发", "宠物产品经理", "宠物用品设计", "宠物智能硬件"]),
    R("pet-vetsales", b("宠物药械销售", "Animal Health Sales"), "pet-food", b("跑宠物医院与连锁，卖疫苗、处方药与诊疗设备", "Sells vaccines, prescription drugs and clinic equipment to hospitals"), ["宠物药品销售", "动保销售", "宠物医疗器械销售", "宠物药械代表"]),
    R("pet-qa", b("宠物食品品控", "Pet Food Quality Control"), "pet-food", b("盯原料验收与产线抽检，处理客诉批次追溯", "Checks inbound materials and line samples, traces complaint batches"), ["宠物食品品控", "宠粮品控", "食品质量工程师", "宠物食品质检"], { track: "title" }),
    // 门店与电商运营
    R("pet-storemgr", b("宠物门店店长", "Pet Store Manager"), "pet-retail", b("管一家宠物店的进货、洗护排单、寄养满位与团队", "Runs one store's buying, grooming schedule, boarding and staff"), ["宠物店店长", "宠物门店店长", "宠物店门店经理", "宠物生活馆店长"], { track: "mgmt" }),
    R("pet-ecom", b("宠物品牌与电商运营", "Pet Brand & E-commerce Operations"), "pet-retail", b("做站内店铺与内容投放，把宠粮与用品卖出复购", "Runs marketplace stores and content spend to drive repeat orders"), ["宠物电商运营", "宠物品牌运营", "宠物用品电商", "宠粮电商运营", "宠物新媒体运营"], { hot: true }),
    R("pet-clerk", b("宠物门店导购", "Pet Store Sales Associate"), "pet-retail", b("接待到店主人、讲选粮与用品搭配，带动洗护与寄养", "Serves walk-ins, advises on food and gear, upsells grooming and boarding"), ["宠物店店员", "宠物店导购", "宠物顾问", "宠物门店销售"]),
    // 训练与寄养
    /* 2026.08.03 砍掉洗护与上门服务这类一线岗之后，补两个连锁体系里真实存在的岗位，
       把这个子行业的岗位数补回可用水位。 */
    R("pet-hospops", b("宠物医院运营督导", "Veterinary Clinic Supervisor"), "pet-retail", b("巡店查诊疗流程与耗材管理，带店长把营收和复诊做起来", "Audits clinical process and supplies, coaches managers on revenue"), ["医院督导", "连锁督导（宠物）", "区域运营（宠物医院）", "诊疗流程稽核"], { track: "mgmt" }),
    R("pet-community", b("宠物内容与社群运营", "Pet Community Manager"), "pet-retail", b("做养宠内容与社群，把粉丝转成到店客与复购", "Runs pet content and community to drive visits and repeat orders"), ["宠物内容运营", "养宠社群", "宠物新媒体", "私域运营（宠物）"], {}),
    R("pet-trainer", b("宠物训练师", "Dog Trainer"), "pet-train", b("教基础指令与行为矫正，同时教主人怎么在家延续训练", "Teaches obedience and behaviour correction, coaches the owner too"), ["训犬师", "宠物训练师", "行为矫正师", "犬类训导员", "宠物行为顾问"]),
    R("pet-care", b("宠物护理与寄养", "Pet Boarding & Care"), "pet-train", b("看管寄养宠物的吃喝排遣与健康，出异常第一时间报医生", "Feeds, exercises and watches boarded pets, escalating health issues"), ["宠物护理员", "宠物寄养管理", "宠物保育员", "猫舍管理员", "寄养师"]),
  ],
};

/* ---- ④ 文旅与娱乐场所 ---- */
const leisure: CatIndustry = {
  id: "leisure",
  name: b("文旅与娱乐场所", "Tourism, Attractions & Entertainment"),
  sector: "life",
  gist: b("景区度假区、旅行社地接、民宿营地、影院院线与游艺门店", "Attractions, travel agencies, guesthouses and camps, cinemas, entertainment venues"),
  online: 1,
  mapId: "leisure",
  foldedInto: "consumer-cat",
  families: [
    F("lei-scenic", b("景区与度假区", "Attractions & Resorts"), b("景区运营、讲解导览、主题公园与渠道营销", "Attraction ops, interpretation, theme parks, channel sales")),
    F("lei-agency", b("旅行社与地接", "Travel Agencies & Ground Handling"), b("导游领队、计调操作、线路产品与门店销售", "Guides, tour operations, itinerary products, retail sales")),
    F("lei-stay", b("民宿与营地", "Guesthouses & Camps"), b("民宿管家与经营、营地运营与研学带队", "Guesthouse hosting and P&L, camp ops, study tours")),
    F("lei-cinema", b("影院与院线", "Cinemas & Distribution"), b("影院经营、排片发行、放映技术与卖品", "Cinema P&L, programming and distribution, projection, concessions")),
    F("lei-venue", b("娱乐与游艺门店", "Entertainment Venues"), b("剧本杀、密室、电玩与游乐设施的现场岗", "Murder-mystery, escape rooms, arcades, rides")),
  ],
  roles: [
    // 景区与度假区
    R("lei-scenicops", b("景区运营", "Attraction Operations"), "lei-scenic", b("排班开园闭园、管游客动线与排队，盯天气与节假日客流", "Runs open-to-close staffing, visitor flow and holiday peaks"), ["景区运营", "景区管理", "度假区运营", "游客中心运营", "景区运营专员"]),
    R("lei-docent", b("景区讲解员", "Attraction Docent"), "lei-scenic", b("带团讲解景点历史与看点，按团队年龄调讲法", "Guides groups through a site's history and highlights, tuned to audience"), ["讲解员", "景区讲解", "博物馆讲解员", "解说员", "导览员"]),
    R("lei-park", b("主题公园运营", "Theme Park Operations"), "lei-scenic", b("管园区分区运营、演艺场次与排队时长，联动票务限流", "Runs park zones, show schedules, queue times and capacity control"), ["主题公园运营", "乐园运营", "游乐园运营", "乐园游客服务"]),
    R("lei-scenicsales", b("景区营销与渠道", "Attraction Sales & Channel Marketing"), "lei-scenic", b("对接旅行社与平台分销门票，做联票与节庆活动引流", "Sells tickets via agencies and platforms, runs bundles and festivals"), ["景区营销", "景区市场推广", "门票分销", "旅游渠道销售"]),
    // 旅行社与地接
    R("lei-guide", b("导游与领队", "Tour Guide & Tour Leader"), "lei-agency", b("全程带团讲解与照顾行程，处理临时改签、就医与投诉", "Leads and narrates the trip, handling changes, medical needs, complaints"), ["导游", "领队", "导游证", "地接导游", "全陪", "出境领队"]),
    R("lei-planner", b("旅行社计调", "Tour Operations Planner"), "lei-agency", b("订车订房订餐、排行程时刻与团队对接，出团前把资源锁死", "Books transport, hotels and meals, sequences the itinerary, locks supply"), ["计调", "旅游计调", "地接", "线路计调", "地接计调", "旅行社操作"]),
    R("lei-product", b("线路产品顾问", "Itinerary Product Consultant"), "lei-agency", b("设计跟团与定制线路、核成本报价，跟供应商谈资源", "Designs group and custom itineraries, costs them, negotiates supply"), ["线路产品顾问", "旅游产品专员", "线路开发", "跟团游产品", "旅游线路设计"]),
    R("lei-travelsales", b("旅游顾问", "Travel Sales Consultant"), "lei-agency", b("在门店或线上接咨询、比线路推产品、收客签合同", "Fields enquiries in store or online, matches trips, closes bookings"), ["旅游顾问", "旅游销售", "门市销售", "旅行社门店销售", "出境游顾问"]),
    // 民宿与营地
    R("lei-host", b("民宿管家", "Guesthouse Host"), "lei-stay", b("接送客人、办入住、做早餐与清洁收尾，处理房内报修", "Greets guests, checks them in, cooks breakfast, cleans, fixes issues"), ["民宿管家", "民宿服务员", "客栈管家", "民宿客服", "民宿运营助理"]),
    R("lei-staymgr", b("民宿店长", "Guesthouse Manager"), "lei-stay", b("管房价与出租率、平台评分与管家团队，盯淡旺季成本", "Owns rates, occupancy, platform ratings, staff and seasonal cost"), ["民宿店长", "民宿主管", "客栈店长", "民宿运营经理", "精品民宿店长"], { track: "mgmt" }),
    R("lei-camp", b("营地运营", "Camp Operations"), "lei-stay", b("排营位与活动场次、管装备与安全，盯周末与假期满营", "Manages pitches, activity sessions, gear, safety and weekend fill"), ["营地运营", "露营地运营", "营地管理", "户外营地主管"]),
    R("lei-studytour", b("研学导师", "Study-tour Instructor"), "lei-stay", b("设计并带研学课程，带学生做自然与人文探究并管安全", "Designs and leads study-tour curricula, keeping students safe"), ["研学导师", "研学老师", "营地导师", "研学旅行指导师", "自然教育导师"]),
    // 影院与院线
    R("lei-cinemamgr", b("影院经理", "Cinema Manager"), "lei-cinema", b("管票房与卖品收入、场次人力与设备状态，盯单银幕产出", "Owns box office and concessions, staffing, equipment and per-screen yield"), ["影院经理", "影城经理", "影院店长", "影城店长", "影院值班经理"], { track: "mgmt" }),
    R("lei-programmer", b("排片员", "Cinema Programmer"), "lei-cinema", b("按预售与上座率排每日场次与厅型，跟发行争排片占比", "Schedules daily showtimes and screens by presales and occupancy"), ["排片员", "影院排片", "排片经理", "影城排片"]),
    R("lei-distrib", b("电影发行", "Film Distribution"), "lei-cinema", b("跑区域影院争排片与场次，落地路演与宣发物料", "Works regional cinemas for showtimes, lands roadshows and materials"), ["电影发行", "发行专员", "影片宣发", "地区发行", "发行城市经理"]),
    R("lei-projection", b("放映技术", "Projectionist"), "lei-cinema", b("装密钥与拷贝、调光调声、处理断片黑屏这类现场故障", "Loads KDMs and prints, calibrates picture and sound, fixes faults"), ["放映员", "放映技术员", "放映技师", "影院技术主管"]),
    R("lei-concession", b("卖品经营", "Concessions Manager"), "lei-cinema", b("管爆米花饮料的出品、损耗与套餐搭售，盯人均卖品", "Runs popcorn and drink output, waste, bundles and per-cap spend"), ["卖品", "影院卖品", "卖品主管", "卖品运营"]),
    // 娱乐与游艺门店
    R("lei-dm", b("剧本杀主持（DM）", "Murder-mystery Game Master"), "lei-venue", b("主持一场本、控节奏与线索发放，带玩家入戏并复盘", "Hosts a session, paces clues, keeps players in character, debriefs"), ["剧本杀 dm", "剧本杀主持", "剧本杀主持人", "游戏主持", "剧本杀带本"]),
    R("lei-npc", b("密室 NPC 与场务", "Escape Room NPC & Floor Staff"), "lei-venue", b("扮 NPC 演戏推剧情，兼看监控给提示与复位机关", "Plays NPCs to drive the plot, watches monitors, hints and resets props"), ["密室 npc", "npc", "密室场务", "密室工作人员", "沉浸式演员"]),
    R("lei-venuemgr", b("密室与游乐门店店长", "Escape Room & Arcade Store Manager"), "lei-venue", b("管排场与翻台、上新本与设备维护，盯点评评分与团购", "Runs session turnover, new content, upkeep, reviews and group deals"), ["密室店长", "剧本杀店长", "游乐门店店长", "电玩城店长", "娱乐门店店长"], { track: "mgmt" }),
    R("lei-ridesafety", b("游乐设备安全员", "Ride Safety Officer"), "lei-venue", b("开机前巡检设施、盯运行与乘客束具，做日检记录与停机判断", "Inspects rides pre-open, watches restraints, logs checks, calls stops"), ["游乐设备安全员", "游乐设施操作员", "游乐设施安全管理", "设备安全巡检"]),
  ],
};

export const NEW_INDUSTRIES_LIFESVC: CatIndustry[] = [pet, leisure];
