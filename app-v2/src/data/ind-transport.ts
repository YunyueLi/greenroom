/* ============================================================================
   交通运输 —— 民航、铁路与城市轨道交通、航运港口与水运、水利
   ----------------------------------------------------------------------------
   2026.07.31 的覆盖度审计发现这四个行业在原目录里整块缺失：「民航」「轨道交通」
   「引航」「水土保持」这些词一次都没出现过，飞行员、空乘、机务、地铁司机、船员、
   水文这几十万人规模的职业没有对口去向。运输类岗位原来只有物流供应链一条线，
   把承运端（航空公司、路局、船东、港口）和水利工程整条专业线漏在外面。

   数据口径：BOSS 直聘 / 猎聘 / 58 同城 的真实在招岗位名为主源，行业锚 国标
   GB/T 4754-2017，职责一句话按真实职责写，不套模板。
   暂无运转图：这四个行业还没画 atlas.ts 里的运转图，所以不给 mapId——界面会
   只出目录视图，不出运转图切换器（见 atlas-explore 的 flowAvail 判断），
   不会报错也不留空白。运转图与面试情报随后补。
   ============================================================================ */

import { b, F, R, type CatIndustry } from "./roles-kit";

/* ---- 民航 ---- */
const aviation: CatIndustry = {
  id: "aviation",
  name: b("民航", "Civil Aviation"),
  sector: "industry",
  gist: b("航空运输的飞行、机务、运行控制与地面服务", "Flight, maintenance, operations control and ground handling"),
  // 飞行员、空乘、机务的笔试与初面已普遍走线上，但体检、模拟机与实操考核必须到现场。
  online: 1,
  mapId: "aviation",
  foldedInto: "logistics",
  families: [
    F("avi-flight", b("飞行与客舱", "Flight & cabin"), b("驾驶舱与客舱的执勤岗", "Cockpit and cabin duty roles")),
    F("avi-maint", b("机务维修", "Aircraft maintenance"), b("航线放行、定检大修、发动机与航材适航", "Line release, base checks, engines, parts and airworthiness")),
    F("avi-ops", b("运行控制", "Operations control"), b("签派放行、载重平衡、空管与航班运行指挥", "Dispatch, load control, ATC, flight operations")),
    F("avi-ground", b("机场地面服务", "Airport ground handling"), b("值机客运、机坪保障与旅客安检", "Check-in, ramp handling, security screening")),
    F("avi-freight", b("航空货运", "Air cargo"), b("货站操作、舱位销售与危险品管理", "Cargo terminal ops, capacity sales, dangerous goods")),
    F("avi-sq", b("安全与质量", "Safety & quality"), b("安全管理体系、质量审核与机组训练", "Safety management, quality audit, crew training")),
    F("avi-ga", b("通航与公务机", "General & business aviation"), b("通用航空作业、公务机运行与无人机", "GA operations, business jets, drones")),
  ],
  roles: [
    // 飞行与客舱
    R("avi-pilot", b("飞行员", "Pilot"), "avi-flight", b("按航班计划执行飞行，操纵航空器并对飞行安全负最终责任", "Flies scheduled sectors, commands the aircraft and owns flight safety"), ["招飞", "副驾驶", "机长", "飞行学员", "民航飞行员", "飞行技术", "航线运输驾驶员"], { hot: true, track: "ops", soc: "53-2011" }),
    R("avi-cabin", b("空中乘务员", "Flight Attendant"), "avi-flight", b("在客舱做安全演示与应急处置，兼顾餐饮和旅客服务", "Runs cabin safety and emergency duties alongside meal and passenger service"), ["空乘", "空姐", "空少", "空中乘务", "空乘招聘", "客舱乘务员", "乘务学员"], { hot: true, track: "ops", soc: "53-2031" }),
    R("avi-marshal", b("航空安全员", "In-flight Security Officer"), "avi-flight", b("随机执勤，处置客舱扰序和非法干扰行为", "Flies as onboard security, handling unruly passengers and unlawful interference"), ["空保", "空中安全员", "航空安保", "客舱安全员", "空保招聘"], { track: "ops" }),
    R("avi-instructor", b("飞行教员", "Flight Instructor"), "avi-flight", b("带飞学员、组织复训与模拟机训练，做技术检查", "Trains cadets, runs recurrent and simulator sessions, conducts checks"), ["检查飞行员", "模拟机教员", "飞行教官", "教员机长", "航校教员"], { track: "ops" }),
    // 机务维修
    R("avi-mech-line", b("航线机务", "Line Maintenance Technician"), "avi-maint", b("在机坪做航前航后检查，排除故障并放行航空器", "Performs pre- and post-flight checks on the ramp, clears faults and releases aircraft"), ["航线维修", "机务", "航线放行", "放行工程师", "机务维修", "航空器维修人员"], { soc: "49-3011" }),
    R("avi-mech-base", b("定检机务", "Base Maintenance Technician"), "avi-maint", b("在机库按工卡做拆装检查与部件更换，完成定检项目", "Works hangar check cards: disassembly, inspection and part replacement"), ["定检", "机库维修", "定检工程师", "飞机维修工", "基地维修", "大修车间"], { soc: "49-3011" }),
    R("avi-mech-engine", b("发动机维修", "Engine Technician"), "avi-maint", b("做发动机孔探、换发与附件修理，跟踪性能趋势", "Borescopes, changes engines, repairs accessories and tracks performance trends"), ["孔探", "换发", "航空发动机维修", "动力装置维修", "发动机附件修理"], { soc: "49-3011" }),
    R("avi-maint-eng", b("维修工程师", "Maintenance Engineer"), "avi-maint", b("编工卡与维修方案，做故障工程支援和可靠性分析", "Writes work cards and repair schemes, gives fault support and reliability analysis"), ["机务工程师", "航空可靠性工程师", "维修工程", "技术支援工程师", "航空维修工程师"], { soc: "17-2011" }),
    R("avi-airworthy", b("适航管理", "Airworthiness Management"), "avi-maint", b("跟适航指令与持续适航文件，管维修记录和局方审定", "Tracks ADs and continuing-airworthiness data, owns records and authority audits"), ["适航工程师", "持续适航", "适航符合性", "适航审定", "camo"], {}),
    R("avi-material", b("航材管理", "Aircraft Parts & Materials"), "avi-maint", b("管航材采购、库存与周转件送修，保障维修不断料", "Buys and stocks parts, sends rotables for repair, keeps maintenance supplied"), ["航材", "航材采购", "航材计划", "航材工程师", "器材管理"], { track: "ops" }),
    // 运行控制
    R("avi-dispatch", b("飞行签派员", "Flight Dispatcher"), "avi-ops", b("放行前算航路油量、看天气与航行通告，全程监控航班", "Plans route and fuel, reads weather and NOTAMs, watches the flight throughout"), ["签派员", "飞行签派", "签派", "运行控制", "签派放行", "航空签派员"], { track: "ops", soc: "53-2022" }),
    R("avi-loadctl", b("载重平衡员", "Load Controller"), "avi-ops", b("配载旅客行李货物，算重心配平并签发载重平衡表", "Distributes passengers, baggage and freight, computes trim and issues the loadsheet"), ["配载员", "载重平衡", "配载平衡", "配载", "载重平衡室"], { track: "ops" }),
    R("avi-atc", b("空中交通管制员", "Air Traffic Controller"), "avi-ops", b("在塔台或区域席位指挥航空器起降，保持航路间隔", "Directs takeoffs, landings and en-route separation from tower or area positions"), ["空管", "管制员", "塔台管制", "空中交通管制", "空管局招聘", "民航管制员"], { track: "ops", soc: "53-2021" }),
    R("avi-aoc", b("航务运行协调", "Operations Coordinator"), "avi-ops", b("盯航班动态、调整航班计划并处置不正常航班", "Watches flight status, adjusts schedules and handles irregular operations"), ["航务", "运行协调", "航班运行", "航班调度", "机场运行指挥", "运行指挥中心"], { track: "ops" }),
    // 机场地面服务
    R("avi-checkin", b("值机与客运服务", "Passenger Service Agent"), "avi-ground", b("办值机行李托运与登机口引导，处理改签和特殊旅客", "Handles check-in, baggage, boarding gates, rebooking and special passengers"), ["值机员", "地服", "客运服务", "登机口服务", "机场地面服务", "值机"], { track: "ops", soc: "43-4181" }),
    R("avi-ground-mgr", b("地面服务主管", "Ground Operations Supervisor"), "avi-ground", b("排地服班组班次，盯航班保障节点与过站时间", "Rosters ground crews and watches turnaround milestones and times"), ["地服主管", "站坪主管", "机场运行主管", "地面服务经理", "保障主管"], { track: "mgmt" }),
    // 航空货运
    R("avi-cargo-ops", b("航空货运操作", "Air Cargo Operations"), "avi-freight", b("接单收货、组板装机与舱位安排，出运单跟单", "Books and receives freight, builds ULDs, plans capacity and tracks air waybills"), ["航空货运", "货运操作", "航空货代", "组板", "货站操作"], { track: "ops", soc: "43-5011" }),
    R("avi-cargo-sales", b("航空货运销售", "Air Cargo Sales"), "avi-freight", b("卖舱位给货代和大客户，谈运价并把航班货源填满", "Sells capacity to forwarders and key accounts, negotiates rates and fills flights"), ["国际空运销售", "舱位销售", "航空物流销售", "运价销售", "空运销售"], { track: "ops", soc: "41-4011" }),
    R("avi-dgr", b("危险品与货物安全", "Dangerous Goods Officer"), "avi-freight", b("审危险品申报与包装，按航空运输规则判定能不能收运", "Reviews DG declarations and packing, rules on acceptance under air transport rules"), ["航空危险品运输", "危险品操作", "dgr", "货物安全", "危险品鉴定"], {}),
    // 安全与质量
    R("avi-safety", b("航空安全管理", "Aviation Safety Manager"), "avi-sq", b("运行安全管理体系，做风险评估、事件调查与隐患整改", "Runs the SMS: risk assessment, event investigation and hazard closure"), ["安全管理体系", "sms体系", "安全监察", "飞行安全", "安全技术管理"], {}),
    R("avi-quality", b("质量与内部审核", "Quality Assurance Auditor"), "avi-sq", b("按局方规章做内部审核，盯不符合项整改与手册修订", "Audits against authority regulations, drives findings closure and manual revision"), ["航空质量管理", "质量安全监察", "内审员", "适航质量", "维修质量工程师"], {}),
    R("avi-training", b("机组训练管理", "Crew Training Manager"), "avi-sq", b("排飞行与客舱的复训考核计划，管训练记录和资质", "Plans recurrent training and checks for flight and cabin crew, owns records and ratings"), ["飞行训练管理", "机组训练", "客舱训练", "机组资质管理", "训练部管理"], { track: "ops" }),
    // 通航与公务机
    R("avi-ga-pilot", b("通用航空飞行员", "General Aviation Pilot"), "avi-ga", b("飞通航作业，做航拍、护林、播撒、医疗转运和带飞", "Flies GA missions: aerial survey, forest patrol, spraying, medevac and instruction"), ["通航飞行员", "直升机飞行员", "作业飞行员", "私照", "商照", "通用航空驾驶员"], { track: "ops", soc: "53-2011" }),
    R("avi-bizjet", b("公务机运行与服务", "Business Aviation Operations"), "avi-ga", b("安排公务机包机航线、落地许可与机上服务", "Arranges charter routing, landing permits and onboard service for business jets"), ["公务机", "包机运行", "公务航空", "商务机运营", "私人飞机管理", "公务机空乘"], { track: "ops" }),
    R("avi-uav", b("无人机运行", "UAV Operations"), "avi-ga", b("规划无人机航线，执飞巡检测绘作业并维护机队", "Plans drone missions, flies inspection and survey sorties, maintains the fleet"), ["无人机飞手", "飞手", "无人机操作", "无人机驾驶员", "植保飞手", "uav"], { track: "ops", emerging: true }),
  ],
};

/* ---- 航运、港口与水运 ---- */
const shipping: CatIndustry = {
  id: "shipping",
  name: b("航运、港口与水运", "Shipping, Ports & Waterborne Transport"),
  sector: "industry",
  gist: b("船舶驾驶轮机、船舶管理、港口码头作业与船代货运", "Deck and engine crews, ship management, terminal operations, agency and documentation"),
  // 船员配员和岸基商务岗视频面试是常态，上船前的体检、适任证书和实操考核在现场。
  online: 1,
  mapId: "shipping",
  foldedInto: "logistics",
  families: [
    F("ship-deck", b("甲板部", "Deck department"), b("船长大副、值班驾驶员与水手", "Master and mates, watchkeeping officers, ratings")),
    F("ship-engine", b("轮机部", "Engine department"), b("轮机长、管轮与电机员", "Chief engineer, engineers and electro-technical officers")),
    F("ship-mgmt", b("船舶管理与海务", "Ship management & marine"), b("船员配备、海务机务监督与安全体系", "Crewing, marine and technical superintendence, ISM safety")),
    F("ship-port", b("港口与码头作业", "Port & terminal operations"), b("靠泊计划、装卸理货、岸桥堆场与港机维修", "Berth planning, cargo handling, cranes, yard, equipment upkeep")),
    F("ship-agency", b("船代与货运操作", "Agency & cargo operations"), b("船舶代理、报关报检、船务单证与租船商务", "Ship agency, customs, documentation, chartering")),
    F("ship-marine-adm", b("航道与海事管理", "Waterway & maritime administration"), b("引航、海事监管、船舶检验与航道养护", "Pilotage, maritime oversight, ship survey, waterway upkeep")),
  ],
  roles: [
    // 甲板部
    R("ship-master", b("船长与大副", "Master & Chief Mate"), "ship-deck", b("船长统管全船安全与营运，大副负责货物积载和甲板部工作", "The master commands ship safety and operation; the chief mate owns stowage and deck work"), ["船长", "大副", "master", "chief officer", "远洋船长", "内河船长"], { track: "mgmt", soc: "53-5021" }),
    R("ship-officer", b("二副三副", "Second & Third Officer"), "ship-deck", b("值航行班，管航海图书仪器或消防救生设备，做进出港准备", "Keeps navigational watch, owns charts or safety gear, prepares port arrivals"), ["二副", "三副", "航海驾驶员", "值班驾驶员", "second officer", "third officer", "船舶驾驶员"], { hot: true, track: "ops", soc: "53-5021" }),
    // 轮机部
    R("ship-chiefeng", b("轮机长与大管轮", "Chief Engineer & Second Engineer"), "ship-engine", b("轮机长管机舱全部机械，大管轮负责主机与值班机械维护", "The chief engineer runs the engine room; the second owns the main engine and watch machinery"), ["轮机长", "大管轮", "chief engineer", "second engineer", "船舶轮机长"], { track: "mgmt", soc: "53-5031" }),
    R("ship-engineer", b("轮机员", "Marine Engineer"), "ship-engine", b("机舱值班，维护主辅机、锅炉与管系，处理机械故障", "Keeps engine watch, maintains main and auxiliary machinery, boilers and piping"), ["船舶轮机员", "三管轮", "二管轮", "船舶机工", "机舱值班", "marine engineer"], { hot: true, track: "ops", soc: "53-5031" }),
    R("ship-eto", b("电机员", "Electro-Technical Officer"), "ship-engine", b("管船上配电板、自动化与电子设备，处理电气仪表故障", "Owns switchboards, automation and electronics, fixes electrical and instrument faults"), ["船舶电机员", "eto", "船舶电气员", "电子电气员", "船舶电工"], { track: "ops" }),
    // 船舶管理与海务
    R("ship-crewing", b("船员管理", "Crewing Manager"), "ship-mgmt", b("配员上下船、办证件签证与适任培训，处理船员劳务纠纷", "Rotates crew, arranges certificates, visas and training, settles labour disputes"), ["船员服务", "crewing", "船员配员", "海员外派", "船员调配", "船员招募"], { track: "ops", soc: "13-1071" }),
    R("ship-marine-super", b("海务监督", "Marine Superintendent"), "ship-mgmt", b("岸基盯船舶航行安全与操作规范，跟港口国检查和缺陷整改", "Oversees navigation safety and procedures ashore, follows PSC findings to closure"), ["航海监督", "marine superintendent", "海务", "船舶安全监督", "海务主管"], { track: "mgmt" }),
    R("ship-tech-super", b("机务监督", "Technical Superintendent"), "ship-mgmt", b("管船舶机械状态、坞修与备件计划，控制维修预算", "Manages machinery condition, drydocking and spares, controls repair budgets"), ["轮机监督", "technical superintendent", "船舶机务", "船舶维修管理", "坞修管理"], { track: "mgmt" }),
    R("ship-ism", b("安全与体系管理", "Safety & ISM Officer"), "ship-mgmt", b("跑安全管理体系内审与事故调查，履行公司指定人员职责", "Runs ISM audits and casualty investigation, acts as the designated person ashore"), ["dpa", "ism体系", "船舶安全管理", "水上安全管理", "体系内审"], {}),
    // 港口与码头作业
    R("ship-berth-plan", b("港口调度", "Port Operations Planner"), "ship-port", b("排船舶靠泊顺序与泊位计划，协调装卸机械和人员配置", "Sequences vessel calls and berths, matches cranes and gangs to the workload"), ["靠泊计划", "船舶调度", "泊位计划", "港口生产调度", "码头调度", "港口计划"], { track: "ops" }),
    R("ship-tally", b("码头操作与理货", "Terminal Operations & Tally"), "ship-port", b("现场指挥装卸、清点箱货件数并核对单据与残损", "Directs handling on the wharf, tallies boxes and cargo, checks documents and damage"), ["理货员", "码头操作", "外理", "装卸作业", "码头现场操作", "货物理货"], { track: "ops", soc: "43-5011" }),
    R("ship-yard", b("堆场与箱管", "Yard & Container Planner"), "ship-port", b("排堆场箱位、盯翻倒箱与空箱周转，管进出场闸口", "Plans yard slots, watches reshuffles and empty turns, runs the gate"), ["堆场管理", "箱管", "空箱调运", "堆场计划", "集装箱管理", "场站管理"], { track: "ops" }),
    R("ship-terminal-mgr", b("码头经理", "Terminal Manager"), "ship-port", b("管一个码头的生产效率、成本与安全，对船公司交付作业指标", "Runs a terminal's productivity, cost and safety, delivers on carrier service levels"), ["码头负责人", "作业区经理", "码头主管", "港务经理", "码头生产管理"], { track: "mgmt" }),
    // 船代与货运操作
    R("ship-agent", b("船舶代理", "Ship Agent"), "ship-agency", b("代船东办进出港手续、引航拖轮与物料供应，协调靠离泊", "Clears the ship in and out, books pilots, tugs and supplies, coordinates berthing"), ["船代", "船务代理", "船舶报港", "port agent", "船代操作", "外轮代理"], { track: "ops", soc: "43-5011" }),
    R("ship-customs", b("报关与报检", "Customs & Inspection Declaration"), "ship-agency", b("做报关报检、商品归类与缴税，处理查验和放行", "Files customs and inspection entries, classifies goods, pays duty, clears holds"), ["报关员", "报检员", "关务操作", "单一窗口申报", "清关操作", "商检"], { track: "ops", soc: "13-1041" }),
    R("ship-doc", b("船务与单证", "Shipping Documentation"), "ship-agency", b("订舱制提单、备报关资料并跟船期，处理改单和放货", "Books space, issues bills of lading, tracks schedules, amends docs and releases cargo"), ["船务", "单证员", "船务操作", "提单制作", "海运单证", "订舱操作"], { track: "ops", soc: "43-5011" }),
    R("ship-chartering", b("租船与航运商务", "Chartering & Commercial"), "ship-agency", b("找船配货谈运价，做航次估算与租约条款谈判", "Matches ships and cargo, negotiates rates, runs voyage estimates and charter terms"), ["租船", "船舶经纪", "chartering", "航运商务", "航次操作", "干散货租船"], { track: "ops" }),
    // 航道与海事管理
    R("ship-pilot", b("引航员", "Marine Pilot"), "ship-marine-adm", b("登轮引领船舶进出港与靠离泊，在受限水域操纵大船", "Boards and conns ships in and out of port, handling large vessels in confined waters"), ["一级引航员", "引水员", "港口引航", "长江引航", "marine pilot", "引航站"], { track: "ops", soc: "53-5021" }),
    R("ship-vts", b("海事监管与巡航", "Maritime Safety Officer"), "ship-marine-adm", b("值守交管中心监控通航秩序，查船舶违章并承担搜救值班", "Mans VTS watching traffic, inspects violations and stands search-and-rescue duty"), ["海事局", "vts值班", "船舶交通管理", "海事监管", "海巡执法", "水上交通管理"], { track: "ops" }),
    R("ship-port-admin", b("港航管理与水运规划", "Port & Waterway Administration"), "ship-marine-adm", b("做水路运输与港口规划，办水运许可并管港口岸线", "Plans waterborne transport and ports, issues permits, manages shoreline use"), ["港航管理", "水运规划", "水路运政", "港口岸线管理", "航运政策研究", "港航工程管理"], {}),
    R("ship-waterway", b("航道养护与测量", "Waterway Maintenance & Survey"), "ship-marine-adm", b("测航道水深、维护航标助航设施并安排疏浚作业", "Sounds channel depths, maintains aids to navigation, schedules dredging"), ["航道工", "航标工", "航道测量", "疏浚", "航道养护", "水深测量"], {}),
  ],
};

export const NEW_INDUSTRIES_TRANSPORT: CatIndustry[] = [aviation, shipping];
