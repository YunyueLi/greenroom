import type { BL, Industry } from "./atlas";

/* ============================================================================
   运转图 · 交通运输四行业（2026.08 补 ind-transport.ts 缺的运转图）
   ----------------------------------------------------------------------------
   民航（hub）、铁路与城市轨道交通（flywheel）、航运港口与水运（pipeline）、
   水利（chain）。席位全部取自 ind-transport.ts 的真实岗位，图上名字按位置说法调整，
   没有新造职业；席位 id 用 avm- / rlm- / shm- / wtm- 四个前缀，与岗位库前缀分开。

   形状为什么这么选：
   • 民航 —— 流经系统的是航班本身，签派在运行控制中心全程盯它，一处延误改后面全部
     环节，属主体通路加协调枢纽。
   • 铁路 —— 不按单子走按运行图走，收车后的检修与天窗作业交出可用车底和恢复的设备，
     转天再跑同一张图，运营与检修互相喂养，是闭环。
   • 航运 —— 一票货能开航要商务、单证报关、港口、甲板、轮机、岸基几条线同时齐备，
     缺一条船就走不了，是多线汇聚加体系审核回环。
   • 水利 —— 勘测、设计、施工、验收一站一站往下交，是链；但交付不是终点，调度运行
     年年跑，运行病害回到设计做除险加固。
   ============================================================================ */

const b = (zh: string, en: string): BL => ({ zh, en });

/* ============================================================================
   民航 —— 航班主体通路 + 运行控制枢纽
   ============================================================================ */
export const aviationMap: Industry = {
  id: "aviation",
  name: b("民航", "Civil Aviation"),
  archetype: "hub",
  tagline: b(
    "航班运行依次完成放行准备、地面保障、飞行执行与落地衔接。运行控制中心统筹天气、载重、机务、机组和空管信息，并在异常发生时协调后续航段。",
    "Flight operations progress through dispatch preparation, ground handling, flight execution, and arrival coordination. The operations control center integrates weather, load, maintenance, crew, and air traffic control information, then coordinates downstream sectors when disruptions occur."
  ),
  frame: "民航运行流程 · SIPOC · O*NET SOC",
  scope: {
    kind: "hybrid",
    note: b(
      "综合视角：以航空公司与基地机场的典型协作为主线，同时涵盖空管、安检等外部环节。",
      "Combined view centered on typical airline and base-airport coordination, with external air traffic control and security screening stages included."
    ),
  },
  hub: "avm-dispatch",
  spokes: ["ready", "turnaround", "airborne", "arrival"],
  loop: {
    from: "arrival",
    to: "plan",
    label: b("落地实际动态回到运行控制，重排下一段", "actual arrival status → operations control, next sector replanned"),
  },
  slots: [
    { id: "plan", label: b("放行准备", "Release planning"), note: b("算航路油量、看天气通告、配载出平衡表", "route and fuel, weather and NOTAMs, loadsheet") },
    { id: "ready", label: b("飞机准备", "Aircraft ready"), note: b("航前检查与定检，交出可放行的飞机", "pre-flight checks and base checks release the aircraft") },
    { id: "turnaround", label: b("过站保障", "Turnaround"), note: b("旅客、行李、货物在过站时间里上机", "passengers, bags and freight loaded inside the turn") },
    { id: "airborne", label: b("空中执行", "Airborne"), note: b("机组执飞、客舱值勤、管制指挥", "crew fly it, cabin on duty, ATC directs") },
    { id: "arrival", label: b("落地与衔接", "Arrival"), note: b("航后检查、不正常航班处置与下一段衔接", "post-flight checks, irregular ops, next-sector recovery") },
  ],
  roles: [
    {
      id: "avm-dispatch",
      name: b("飞行签派员", "Flight Dispatcher"),
      title: "Flight Dispatcher",
      soc: "53-2022",
      slot: "plan",
      tier: "senior",
      turns: b("把天气油量与飞机状态变成一份放行的飞行计划", "Weather, fuel and aircraft status → a signed release and flight plan"),
      conf: "high",
      interview: {
        screens: b("放行决断，以及对天气、油量、备降的把握", "Release judgement on weather, fuel and alternates"),
        asks: [
          b("目的地天气在标准边缘、公司又压准点，你放不放行", "Destination weather is marginal and the airline is pushing on-time — do you release"),
          b("备降场你按什么条件选", "How do you pick the alternate"),
        ],
        insider: b("强的人先把最低燃油和备降条件算死再谈准点，弱的人跟着系统给的默认值走", "Strong ones fix minimum fuel and alternate criteria before discussing punctuality; weak ones accept the system defaults"),
      },
    },
    {
      id: "avm-loadctl",
      name: b("载重平衡员", "Load Controller"),
      title: "Load Controller",
      slot: "plan",
      tier: "mid",
      turns: b("把旅客行李货物配成一张合规的载重平衡表", "Passengers, bags and freight → a compliant loadsheet"),
      conf: "medium",
      interview: {
        screens: b("重心计算的准确度，改配后有没有复核习惯", "Trim accuracy and the habit of re-checking after a load change"),
        asks: [
          b("临登机口加了两吨货、重心超了，你怎么处理", "Two tonnes added at the gate and the CG is out — what do you do"),
          b("实际装载与舱单不符你从哪查", "Actual loading disagrees with the manifest — where do you look"),
        ],
        insider: b("强的人每次改配都重算并让机长复签，弱的人只改数字不重算", "Strong ones recompute and get the captain to re-sign on every change; weak ones just edit the number"),
      },
    },
    {
      id: "avm-training",
      name: b("机组训练管理", "Crew Training Manager"),
      title: "Crew Training Manager",
      slot: "plan",
      tier: "senior",
      support: true,
      turns: b("把复训考核变成合格有效的机组资质", "Recurrent training and checks → current, valid crew qualifications"),
      conf: "medium",
      interview: {
        screens: b("训练计划与资质到期的管控", "Control of the training plan and expiring ratings"),
        asks: [
          b("复训窗口和航班排班撞了你怎么排", "Recurrent windows clash with the roster — how do you schedule"),
          b("一名机长模拟机没过你怎么处理", "A captain fails the simulator check — what happens next"),
        ],
        insider: b("强的人拿运行数据定训练重点，弱的人按手册最低要求排满", "Strong ones set training focus from operational data; weak ones just fill the manual minimum"),
      },
    },
    {
      id: "avm-mech-line",
      name: b("航线机务", "Line Maintenance Technician"),
      title: "Line Maintenance Technician",
      soc: "49-3011",
      slot: "ready",
      tier: "mid",
      turns: b("把过站的飞机检查到可以放行", "Inspects the aircraft on the ramp until it can be released"),
      conf: "high",
      interview: {
        screens: b("短过站时间里的排故判断和放行胆量", "Fault judgement and release nerve inside a short turn"),
        asks: [
          b("过站三十分钟发现液压渗漏你放不放行", "Thirty-minute turn, a hydraulic leak shows up — do you release"),
          b("保留故障项目你按什么依据挂", "On what basis do you defer a fault"),
        ],
        insider: b("强的人按最低设备清单说清能不能带故障飞，弱的人凭经验说没事", "Strong ones argue it from the MEL; weak ones say it looks fine from experience"),
      },
    },
    {
      id: "avm-mech-base",
      name: b("定检机务", "Base Maintenance Technician"),
      title: "Base Maintenance Technician",
      soc: "49-3011",
      slot: "ready",
      tier: "mid",
      support: true,
      turns: b("把到期的飞机按工卡修回适航状态", "Works the check cards until the aircraft is airworthy again"),
      conf: "high",
      interview: {
        screens: b("按工卡干活的规范性和记录完整度", "Discipline against the work card and completeness of records"),
        asks: [
          b("工卡步骤和实际结构不一致你怎么办", "The card step does not match the actual structure — now what"),
          b("拆开发现超手册的损伤你走什么流程", "You open it up and the damage is beyond manual limits — what process"),
        ],
        insider: b("强的人先停下来开工程请求，弱的人自己想办法装回去", "Strong ones stop and raise an engineering request; weak ones improvise it back together"),
      },
    },
    {
      id: "avm-checkin",
      name: b("值机与客运服务", "Passenger Service Agent"),
      title: "Passenger Service Agent",
      soc: "43-4181",
      slot: "turnaround",
      tier: "junior",
      turns: b("把排队的旅客变成登机牌与托运行李", "Queues → boarding passes and checked bags"),
      conf: "high",
      interview: {
        screens: b("大面积延误时的沟通和改签处置", "Communication and rebooking under a mass delay"),
        asks: [
          b("航班取消一百多人围在柜台你先做什么", "Flight cancelled, a hundred people at the counter — what first"),
          b("超售没有座位了你怎么谈", "Oversold with no seat left — how do you handle it"),
        ],
        insider: b("强的人先把可用的后续航班和补偿口径摸清再开口，弱的人只会重复公司规定", "Strong ones learn the available onward flights and compensation rules before speaking; weak ones just recite policy"),
      },
    },
    {
      id: "avm-cargo-ops",
      name: b("航空货运操作", "Air Cargo Operations Agent"),
      title: "Air Cargo Operations Agent",
      soc: "43-5011",
      slot: "turnaround",
      tier: "mid",
      turns: b("把散货变成能上机的板箱与运单", "Loose freight → built ULDs and air waybills"),
      conf: "high",
      interview: {
        screens: b("组板配载和单货一致的把控", "ULD build-up and keeping paperwork matched to the freight"),
        asks: [
          b("货物重量与运单不符你怎么处理", "The weight disagrees with the waybill — how do you handle it"),
          b("板型超限进不了货舱你怎么改", "The built pallet is out of contour for the hold — how do you rebuild it"),
        ],
        insider: b("强的人组板时按机型舱位算高度和重量分布，弱的人堆满了再想", "Strong ones build to the aircraft contour and weight spread; weak ones stack it full and think later"),
      },
    },
    {
      id: "avm-pilot",
      name: b("飞行员", "Airline Pilot"),
      title: "Airline Pilot",
      soc: "53-2011",
      slot: "airborne",
      tier: "senior",
      turns: b("把放行的航班飞到目的地并安全落地", "Flies the released sector and lands it safely"),
      conf: "high",
      interview: {
        screens: b("标准操作程序的执行，以及边界条件下的决断", "SOP discipline and decision-making at the limits"),
        asks: [
          b("进近时风切变告警你怎么处置", "Windshear warning on approach — your actions"),
          b("机械故障和准点冲突你怎么决定", "A technical fault against on-time performance — how do you decide"),
        ],
        insider: b("强的人复飞说走就走不犹豫，弱的人想着能不能压一把落下去", "Strong ones go around without hesitating; weak ones try to squeeze the landing in"),
      },
    },
    {
      id: "avm-cabin",
      name: b("空中乘务员", "Flight Attendant"),
      title: "Flight Attendant",
      soc: "53-2031",
      slot: "airborne",
      tier: "junior",
      turns: b("把客舱做到能应急、旅客能安坐", "Keeps the cabin ready for an emergency and the passengers seated safely"),
      conf: "high",
      interview: {
        screens: b("应急处置能力，以及客舱冲突的处理", "Emergency handling and dealing with cabin conflict"),
        asks: [
          b("两名旅客在客舱吵起来还不听劝你怎么办", "Two passengers are arguing and will not listen — what do you do"),
          b("客舱释压你的动作顺序是什么", "Cabin decompression — what is your sequence"),
        ],
        insider: b("强的人先把安全动作做完再谈服务，弱的人先想着别得罪旅客", "Strong ones complete the safety actions before service; weak ones start from not upsetting anyone"),
      },
    },
    {
      id: "avm-atc",
      name: b("空中交通管制员", "Air Traffic Controller"),
      title: "Air Traffic Controller",
      soc: "53-2021",
      slot: "airborne",
      tier: "mid",
      turns: b("把同时进出的航空器排出安全间隔", "Sequences simultaneous traffic into safe separation"),
      conf: "high",
      interview: {
        screens: b("高负荷下的间隔保持和指令清晰度", "Holding separation and issuing clear instructions under load"),
        asks: [
          b("两架航空器间隔快不够了你怎么调", "Separation is about to be lost — how do you fix it"),
          b("机组复诵不对你怎么纠", "The readback is wrong — how do you correct it"),
        ],
        insider: b("强的人指令短、有优先级、一遍听得懂，弱的人话多还要机组猜", "Strong ones give short, prioritised, first-time-clear instructions; weak ones talk a lot and leave the crew guessing"),
      },
    },
    {
      id: "avm-aoc",
      name: b("航务运行协调", "Operations Control Coordinator"),
      title: "Operations Control Coordinator",
      slot: "arrival",
      tier: "mid",
      turns: b("把延误和故障变成能执行的航班调整方案", "Delays and faults → a workable schedule recovery"),
      conf: "medium",
      interview: {
        screens: b("不正常航班时的全局取舍", "Whole-network trade-offs during irregular operations"),
        asks: [
          b("天气关场十几个航班积压你按什么顺序恢复", "The airport closes on weather and a dozen flights back up — in what order do you recover"),
          b("机组超时和航班取消你怎么权衡", "Crew duty limits against cancelling the flight — how do you weigh it"),
        ],
        insider: b("强的人先算机组时限和过夜保障能力，弱的人一架架单独救", "Strong ones start from duty limits and overnight capacity; weak ones rescue one aircraft at a time"),
      },
    },
    {
      id: "avm-safety",
      name: b("航空安全管理", "Aviation Safety Manager"),
      title: "Aviation Safety Manager",
      slot: "arrival",
      tier: "senior",
      support: true,
      band: "back",
      turns: b("把不安全事件变成查清根因的整改项", "Safety events → root causes and closed corrective actions"),
      conf: "medium",
      interview: {
        screens: b("不安全事件调查的深度和整改闭环", "Depth of investigation and closure of corrective actions"),
        asks: [
          b("同类事件半年内又发生你怎么查根因", "The same event recurs within six months — how do you find the root cause"),
          b("一线不愿意报告隐患你怎么改", "Front-line staff stop reporting hazards — how do you change that"),
        ],
        insider: b("强的人查到程序和排班这一层，弱的人停在人员违规", "Strong ones get down to procedure and rostering; weak ones stop at individual violation"),
      },
    },
  ],
  handoffs: [
    { from: "avm-training", to: "avm-dispatch", gives: b("复训合格、可以排班的机组资质", "Current crew qualifications available for rostering"), src: "JD", conf: "medium" },
    { from: "avm-mech-base", to: "avm-mech-line", gives: b("定检出厂、状态完好的飞机", "An aircraft out of base check, serviceable"), src: "SIPOC", conf: "medium" },
    { from: "avm-mech-line", to: "avm-pilot", gives: b("航前检查合格的飞机与技术记录本", "A pre-flight-checked aircraft plus its tech log"), src: "SIPOC", conf: "high" },
    { from: "avm-dispatch", to: "avm-pilot", gives: b("签好的放行单与飞行计划", "The signed release and flight plan"), src: "SIPOC", conf: "high" },
    { from: "avm-loadctl", to: "avm-pilot", gives: b("配平后的载重平衡表", "The trimmed loadsheet"), src: "SIPOC", conf: "high" },
    { from: "avm-checkin", to: "avm-cabin", gives: { zh: "办好登机牌、过完安检登机的旅客", en: "Checked-in, screened passengers boarding" }, src: "SIPOC", conf: "high" },
    { from: "avm-cargo-ops", to: "avm-loadctl", gives: { zh: "实际装载的行李与货物数据", en: "Actual baggage and cargo loaded" }, src: "SIPOC", conf: "high" },
    { from: "avm-atc", to: "avm-pilot", gives: b("起降许可与航路间隔", "Clearances and en-route separation"), src: "ONET", conf: "high" },
    { from: "avm-pilot", to: "avm-cabin", gives: b("客舱准备与起飞前的指令", "Cabin-secure and pre-departure instructions"), src: "JD", conf: "medium" },
    { from: "avm-cabin", to: "OUT", gives: b("落地下机的旅客", "Passengers off the aircraft at destination"), src: "SIPOC", conf: "high" },
    { from: "avm-pilot", to: "avm-mech-line", gives: b("飞行中发现的故障，写进技术记录本", "In-flight faults written into the tech log"), src: "SIPOC", conf: "high", loop: true },
    { from: "avm-pilot", to: "avm-aoc", gives: b("落地实际时刻与航班动态", "Actual on-block times and flight status"), src: "JD", conf: "medium" },
    { from: "avm-aoc", to: "avm-dispatch", gives: b("调整后的航班计划与衔接方案", "The adjusted schedule and recovery plan"), src: "manual", conf: "medium", loop: true },
    { from: "avm-aoc", to: "avm-checkin", gives: b("改签与后续航班的处置口径", "Rebooking rules and onward-flight arrangements"), src: "manual", conf: "medium" },
    { from: "avm-safety", to: "avm-dispatch", gives: b("事件调查结论与运行风险提示", "Investigation findings and operational risk notices"), src: "manual", conf: "medium" },
    { from: "avm-safety", to: "avm-training", gives: b("按事件定出的训练与复训重点", "Training priorities derived from events"), src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "avm-loadctl", to: "avm-dispatch", note: b("配载岗考签派执照转运行控制", "load control → dispatch with the licence") },
    { from: "avm-cabin", to: "avm-training", note: b("资深乘务转客舱训练与考核", "senior cabin crew → cabin training") },
    { from: "avm-checkin", to: "avm-aoc", note: b("客运服务转运行指挥中心", "passenger service → operations control") },
    { from: "avm-mech-base", to: "avm-mech-line", note: b("机库定检攒够经历考放行证转航线", "base maintenance → line release authorisation") },
  ],
};

/* ============================================================================
   航运、港口与水运 —— 多条线汇聚成一个航次，体系审核把不符合项打回
   ============================================================================ */
export const shippingMap: Industry = {
  id: "shipping",
  name: b("航运、港口与水运", "Shipping, Ports & Waterborne Transport"),
  archetype: "pipeline",
  tagline: b(
    "海运交付需要商务、单证与报关、港口、甲板、轮机和岸基管理同步就绪；船舶代理负责港口协同，安全审核与事故调查推动船岸整改。",
    "Maritime delivery requires chartering, documentation and customs, port services, deck operations, engineering, and shore management to be ready in parallel. Ship agents coordinate each port call, while safety audits and incident investigations drive corrective action on board and ashore."
  ),
  frame: "海运集装箱流程 · SCOR · SIPOC · O*NET SOC",
  scope: {
    kind: "hybrid",
    note: b(
      "综合视角：以出口集装箱运输为主线，同时涵盖船东、船舶管理、港口和船舶代理等多主体协作。",
      "Combined view centered on export-container transport, including collaboration among shipowners, ship managers, ports, and shipping agents."
    ),
  },
  hub: "shm-agent",
  keystone: b("按期抵港的这票货", "A consignment delivered on schedule"),
  loop: {
    from: "qa",
    to: "shore",
    label: b("不符合项回到岸基，排进整改和坞修", "findings → shore management, into rectification and drydock"),
  },
  slots: [
    { id: "book", label: b("订舱与报关", "Booking & customs"), note: b("租船配货、制提单、报关放行", "chartering, bills of lading, customs release") },
    { id: "port", label: b("港口作业", "Port operations"), note: b("泊位计划、引航靠泊、装卸理货", "berth plan, pilotage, handling and tally") },
    { id: "deck", label: b("甲板部", "Deck department"), note: b("积载与稳性、航行值班、进出港准备", "stowage and stability, navigational watch, port preparation") },
    { id: "engine", label: b("轮机部", "Engine department"), note: b("主辅机与管系可用，机舱值班", "main and auxiliary machinery available, engine watch") },
    { id: "shore", label: b("岸基管理", "Shore management"), note: b("海务与机务监督，坞修与备件", "marine and technical superintendence, drydock and spares") },
    { id: "build", label: b("航次交付", "Voyage delivery"), note: b("各条线汇聚成一个能开航、能交货的航次", "the lines converge into a voyage that can sail and deliver") },
    { id: "qa", label: b("体系审核与缺陷整改", "Audit & rectification"), note: b("内审与事故调查开不符合项，打回船上和岸基", "audits and investigations bounce findings back to ship and shore") },
  ],
  roles: [
    {
      id: "shm-agent",
      name: b("船舶代理", "Ship Agent"),
      title: "Ship Agent",
      soc: "43-5011",
      slot: "build",
      tier: "mid",
      turns: b("把船东要办的手续与港方资源凑齐", "Gets the owner's formalities and the port's resources lined up together"),
      conf: "high",
      interview: {
        screens: b("港口手续的熟练度和多方协调能力", "Fluency with port formalities and coordinating several parties"),
        asks: [
          b("船到港泊位被占你怎么安排", "The berth is occupied when the ship arrives — how do you arrange it"),
          b("船员急需就医你怎么办手续", "A crew member needs urgent medical care — how do you arrange it"),
        ],
        insider: b("强的人预抵前就把引航拖轮和物料排好，弱的人等船到了才打电话", "Strong ones have pilot, tugs and stores booked before the ETA; weak ones start phoning after the ship arrives"),
      },
    },
    {
      id: "shm-charter",
      name: b("租船与航运商务", "Chartering Broker"),
      title: "Chartering Broker",
      slot: "book",
      tier: "mid",
      turns: b("把货和船配上，谈成一个不亏的航次", "Matches cargo and ship into a voyage that pays"),
      conf: "medium",
      interview: {
        screens: b("航次估算和租约条款的风险判断", "Voyage estimating and reading risk in charter terms"),
        asks: [
          b("运价跌了船东要撤租你怎么谈", "Rates drop and the owner wants out — how do you negotiate"),
          b("这个航次亏不亏你怎么算", "How do you work out whether this voyage loses money"),
        ],
        insider: b("强的人把滞期和燃油差价算进航次估算，弱的人只看运价", "Strong ones price demurrage and bunker spread into the estimate; weak ones look only at the freight rate"),
      },
    },
    {
      id: "shm-doc",
      name: b("船务与单证", "Shipping Documentation Clerk"),
      title: "Shipping Documentation Clerk",
      soc: "43-5011",
      slot: "book",
      tier: "junior",
      turns: b("把订舱变成提单单证和报关资料", "A booking → bills of lading and customs paperwork"),
      conf: "high",
      interview: {
        screens: b("提单与单据的严谨度", "Precision on bills of lading and supporting documents"),
        asks: [
          b("提单收货人写错了船已开你怎么改", "The consignee is wrong and the ship has sailed — how do you amend it"),
          b("无提单放货客户来施压你怎么办", "The customer pushes for release without the bill of lading"),
        ],
        insider: b("强的人改单前先看放货责任落在谁身上，弱的人先答应客户", "Strong ones check where release liability lands before amending; weak ones agree with the customer first"),
      },
    },
    {
      id: "shm-customs",
      name: b("报关与报检", "Customs Broker"),
      title: "Customs Broker",
      soc: "13-1041",
      slot: "book",
      tier: "junior",
      turns: b("把申报的货物报到海关放行", "Files the entry until the goods are released"),
      conf: "high",
      interview: {
        screens: b("归类申报的准确度和查验处置", "Accuracy of classification and handling an inspection hold"),
        asks: [
          b("商品归类有两种口径你按哪个报", "Two defensible classifications — which one do you file"),
          b("货被查验扣了赶不上船期你怎么办", "The cargo is held for inspection and will miss the ship"),
        ],
        insider: b("强的人报关前先核对品名规格和监管条件，弱的人照客户给的抄", "Strong ones verify description, spec and control conditions first; weak ones copy what the customer sent"),
      },
    },
    {
      id: "shm-berth",
      name: b("港口调度", "Port Operations Planner"),
      title: "Port Operations Planner",
      slot: "port",
      tier: "mid",
      turns: b("把到港的船排进泊位和装卸计划", "Arriving ships → berths and a handling plan"),
      conf: "medium",
      interview: {
        screens: b("泊位与机械资源的取舍", "Trading off berths against crane and gang capacity"),
        asks: [
          b("两条船同时抢一个泊位你先放哪条", "Two ships want the same berth — which goes first"),
          b("天气窗口只剩半天你怎么调作业", "Only half a day of weather window left — how do you re-plan"),
        ],
        insider: b("强的人按船型作业量和潮水排序，弱的人按到港顺序排", "Strong ones sequence by ship size, workload and tide; weak ones sequence by arrival order"),
      },
    },
    {
      id: "shm-pilot",
      name: b("引航员", "Marine Pilot"),
      title: "Marine Pilot",
      soc: "53-5021",
      slot: "port",
      tier: "senior",
      turns: b("把大船从航道带到泊位靠妥", "Conns a large ship from the channel onto the berth"),
      conf: "high",
      interview: {
        screens: b("受限水域的操船判断", "Ship handling judgement in confined water"),
        asks: [
          b("进港途中主机故障你怎么处置", "Main engine failure inbound — your actions"),
          b("风流压差大靠泊你怎么带", "Strong wind and current on berthing — how do you take her in"),
        ],
        insider: b("强的人上船先问操纵特性和实际吃水，弱的人当所有船一个手法", "Strong ones ask about handling characteristics and actual draft on boarding; weak ones treat every ship the same"),
      },
    },
    {
      id: "shm-tally",
      name: b("码头操作与理货", "Terminal Tally Clerk"),
      title: "Terminal Tally Clerk",
      soc: "43-5011",
      slot: "port",
      tier: "junior",
      turns: b("把装卸的箱货点清并核对单据残损", "Tallies the boxes and cargo, checks documents and damage"),
      conf: "high",
      interview: {
        screens: b("单货核对和残损认定", "Matching cargo to paperwork and recording damage"),
        asks: [
          b("卸下来的箱数与舱单不符你怎么处理", "The discharged count disagrees with the manifest"),
          b("货物有明显残损谁来担你怎么记", "Cargo is visibly damaged — how do you record who carries it"),
        ],
        insider: b("强的人现场就把残损拍照批注上单，弱的人事后补记", "Strong ones photograph and note damage on the spot; weak ones write it up afterwards"),
      },
    },
    {
      id: "shm-master",
      name: b("船长与大副", "Master & Chief Mate"),
      title: "Master & Chief Mate",
      soc: "53-5021",
      slot: "deck",
      tier: "senior",
      turns: b("把船和这票货安全带到卸港", "Brings ship and cargo safely to the discharge port"),
      conf: "high",
      interview: {
        screens: b("全船安全责任和货物积载判断", "Command responsibility and judgement on stowage"),
        asks: [
          b("恶劣天气要不要改航路你怎么定", "Heavy weather ahead — do you divert, and on what basis"),
          b("装货港要求超载装你怎么处理", "The load port wants you loaded beyond limits"),
        ],
        insider: b("强的人算完稳性和强度再签积载图，弱的人先看装多少", "Strong ones check stability and strength before signing the stowage plan; weak ones start from how much fits"),
      },
    },
    {
      id: "shm-officer",
      name: b("二副三副", "Second & Third Officer"),
      title: "Second & Third Officer",
      soc: "53-5021",
      slot: "deck",
      tier: "mid",
      turns: b("把航行值班和进出港准备做到位", "Keeps the watch and gets the ship ready for port"),
      conf: "high",
      interview: {
        screens: b("值班航行的规范和设备熟悉度", "Watchkeeping discipline and knowledge of the equipment"),
        asks: [
          b("雷达上出现碰撞危险你按什么规则避", "A collision risk appears on radar — which rule do you apply"),
          b("航次前海图和航行通告你怎么改正", "How do you correct charts and notices before the voyage"),
        ],
        insider: b("强的人交接班前把本班的通航风险点标出来，弱的人到点上驾驶台", "Strong ones mark the watch's navigational risks before handover; weak ones just show up on the bridge"),
      },
    },
    {
      id: "shm-chiefeng",
      name: b("轮机长与大管轮", "Chief & Second Engineer"),
      title: "Chief & Second Engineer",
      soc: "53-5031",
      slot: "engine",
      tier: "senior",
      turns: b("把机舱机械管到全程可用", "Keeps engine-room machinery available for the whole voyage"),
      conf: "high",
      interview: {
        screens: b("机舱全局判断和维修安排", "Whole-plant judgement and planning repairs"),
        asks: [
          b("主机滑油压力下降你怎么处置", "Main engine lube oil pressure is falling — your actions"),
          b("备件到不了下一港你怎么办", "The spare will not reach the next port"),
        ],
        insider: b("强的人按趋势数据提前安排修理，弱的人等报警了才动", "Strong ones plan repairs off trend data; weak ones wait for the alarm"),
      },
    },
    {
      id: "shm-engineer",
      name: b("轮机员", "Marine Engineer"),
      title: "Marine Engineer",
      soc: "53-5031",
      slot: "engine",
      tier: "mid",
      turns: b("把值班机械的故障处理在航次里", "Clears watch machinery faults within the voyage"),
      conf: "high",
      interview: {
        screens: b("值班排故和管系熟悉度", "Watch troubleshooting and knowledge of the piping"),
        asks: [
          b("辅机跳车你按什么顺序查", "The auxiliary engine trips — in what order do you check"),
          b("舱底水系统报警你怎么处置", "A bilge system alarm — your actions"),
        ],
        insider: b("强的人熟悉本船每条管路的走向，弱的人只会照手册翻", "Strong ones know where every line on their ship runs; weak ones can only page through the manual"),
      },
    },
    {
      id: "shm-marine-super",
      name: b("海务监督", "Marine Superintendent"),
      title: "Marine Superintendent",
      slot: "shore",
      tier: "senior",
      turns: b("把岸上的航行安全要求落到船上", "Turns shore safety requirements into practice on board"),
      conf: "medium",
      interview: {
        screens: b("港口国检查缺陷的整改闭环", "Closing out port state control findings"),
        asks: [
          b("一条船连续两次被查出同类缺陷你怎么办", "The same class of deficiency is found twice on one ship"),
          b("船长和公司程序有冲突你听谁的", "The master and the company procedure disagree — whom do you follow"),
        ],
        insider: b("强的人上船先看记录和演习真不真，弱的人只查文件签没签", "Strong ones check whether records and drills are real; weak ones check only whether the paperwork is signed"),
      },
    },
    {
      id: "shm-tech-super",
      name: b("机务监督", "Technical Superintendent"),
      title: "Technical Superintendent",
      slot: "shore",
      tier: "senior",
      turns: b("把船舶机械状态管成坞修与备件计划", "Machinery condition → a drydock scope and spares plan"),
      conf: "medium",
      interview: {
        screens: b("坞修范围与维修预算的把控", "Control of drydock scope and repair budget"),
        asks: [
          b("坞修预算不够你砍哪些项目", "The drydock budget is short — what do you cut"),
          b("一台设备反复坏你怎么定改造方案", "A machine keeps failing — how do you settle a modification"),
        ],
        insider: b("强的人按状态数据定坞修范围，弱的人按上次坞修清单抄", "Strong ones set scope from condition data; weak ones copy the last docking list"),
      },
    },
    {
      id: "shm-ism",
      name: b("安全与体系管理", "Safety & ISM Officer"),
      title: "Safety & ISM Officer / DPA",
      slot: "qa",
      tier: "senior",
      turns: b("把内审和事故调查变成关闭的不符合项", "Audits and investigations → non-conformities closed out"),
      conf: "medium",
      interview: {
        screens: b("体系内审的独立性和事故调查深度", "Independence in auditing and depth of investigation"),
        asks: [
          b("内审开出的不符合项船上不认你怎么办", "The ship disputes your non-conformity — what then"),
          b("一起机损事故你怎么定根因", "A machinery damage case — how do you settle the root cause"),
        ],
        insider: b("强的人查到程序本身写得不能执行这一层，弱的人只写船员未按程序", "Strong ones find that the procedure itself cannot be followed; weak ones just write down that the crew did not follow it"),
      },
    },
  ],
  handoffs: [
    { from: "shm-charter", to: "shm-doc", gives: b("定好船期与运价的订舱确认", "A booking confirmed with schedule and rate"), src: "SCOR", conf: "high" },
    { from: "shm-doc", to: "shm-customs", gives: b("报关用的箱单发票与提单资料", "Packing list, invoice and bill of lading data for the entry"), src: "SIPOC", conf: "high" },
    { from: "shm-customs", to: "shm-berth", gives: b("海关放行、可以进场装船的货", "Cargo released and free to enter the terminal"), src: "SIPOC", conf: "medium" },
    { from: "shm-agent", to: "shm-berth", gives: b("船舶预抵报告与靠泊申请", "The ETA notice and berth application"), src: "JD", conf: "high" },
    { from: "shm-agent", to: "shm-pilot", gives: b("订好的引航与拖轮", "Pilot and tugs booked"), src: "JD", conf: "high" },
    { from: "shm-berth", to: "shm-tally", gives: b("泊位与装卸作业计划", "The berth and cargo-handling plan"), src: "SIPOC", conf: "high" },
    { from: "shm-pilot", to: "shm-master", gives: b("进出港航道的引领与靠离泊操纵", "Channel conning and berthing manoeuvre"), src: "ONET", conf: "high" },
    { from: "shm-tally", to: "shm-master", gives: b("按积载图装完的货与舱单", "Cargo loaded to the stowage plan, with the manifest"), src: "SIPOC", conf: "high" },
    { from: "shm-master", to: "shm-officer", gives: b("航次计划与值班安排", "The voyage plan and watch bill"), src: "JD", conf: "high" },
    { from: "shm-chiefeng", to: "shm-engineer", gives: b("机舱值班表与保养计划", "The engine watch bill and maintenance plan"), src: "JD", conf: "high" },
    { from: "shm-engineer", to: "shm-master", gives: b("可用的主机功率与航速", "Available engine power and speed"), src: "SIPOC", conf: "medium" },
    { from: "shm-marine-super", to: "shm-master", gives: b("航行安全指令与体系程序", "Navigational safety instructions and company procedures"), src: "manual", conf: "medium" },
    { from: "shm-tech-super", to: "shm-chiefeng", gives: b("坞修范围与备件计划", "Drydock scope and spares plan"), src: "manual", conf: "medium" },
    { from: "shm-officer", to: "shm-tally", gives: b("靠妥开舱、可以卸货的船", "A ship berthed and hatches open for discharge"), src: "SIPOC", conf: "medium" },
    { from: "shm-tally", to: "OUT", gives: b("卸清点交、单货一致的这票货", "The consignment discharged, tallied and matched to paperwork"), src: "SIPOC", conf: "high" },
    { from: "shm-doc", to: "OUT", gives: b("换单放货后的提货凭证", "The release order handed to the consignee"), src: "SIPOC", conf: "medium" },
    { from: "shm-master", to: "shm-ism", gives: b("航次报告与事故隐患报告", "Voyage reports and hazard or casualty reports"), src: "manual", conf: "medium" },
    { from: "shm-ism", to: "shm-marine-super", gives: b("内审开出的不符合项与整改要求", "Audit non-conformities and required corrections"), src: "manual", conf: "medium", loop: true },
    { from: "shm-ism", to: "shm-master", gives: b("打回船上的整改项与修订后的程序", "Corrections sent back to the ship, with revised procedures"), src: "manual", conf: "medium", loop: true },
    { from: "shm-chiefeng", to: "shm-tech-super", gives: b("机械状态报告与备件申请", "Machinery condition reports and spares requisitions"), src: "SIPOC", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "shm-officer", to: "shm-master", note: b("值班驾驶员考证升大副船长", "watchkeeping officer → chief mate and master") },
    { from: "shm-engineer", to: "shm-chiefeng", note: b("管轮考证升轮机长", "engineer → chief engineer") },
    { from: "shm-master", to: "shm-marine-super", note: b("船长下船转岸基海务监督", "master ashore → marine superintendent") },
    { from: "shm-chiefeng", to: "shm-tech-super", note: b("轮机长转岸基机务监督", "chief engineer ashore → technical superintendent") },
  ],
};

export const TRANSPORT_MAPS: Industry[] = [aviationMap, shippingMap];
