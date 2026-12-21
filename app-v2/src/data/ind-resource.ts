/* ============================================================================
   资源与重工批次 —— 采矿与地质、冶金钢铁与有色、燃气供热与水务、军工与航天
   ----------------------------------------------------------------------------
   2026.07.31 的覆盖度审计发现这四块在原目录里整块缺失：「采矿」二字出现零次，
   采矿、地质、安全三个专业没有对口去向；「冶金」同样为零，钢铁与有色的工艺岗
   只能勉强挂到「先进制造」的材料族下；燃气、供热、水务原来只有「公用事业运营」
   一条泛岗兜着，二十来个真实在招职能全被压扁；军工与航天则只有「航空航天与船舶」
   一个族，卫星、火箭、雷达、弹药、无人机全落在外面，而「军工」是求职者会直接
   打进搜索框的词。

   数据口径：BOSS 直聘 / 猎聘 / 58 同城 的真实在招岗位名为主源，行业锚 国标
   GB/T 4754-2017，职责一句话按真实职责写，不套模板。
   暂无运转图：这几个行业还没画 atlas.ts 里的运转图，所以不给 mapId——界面会
   只出目录视图，不出运转图切换器（见 atlas-explore 的 flowAvail 判断），
   不会报错也不留空白。运转图与面试情报随后补。
   ============================================================================ */

import { b, F, R, type CatIndustry } from "./roles-kit";

/* ---- 采矿与地质 ----
   online = 1：设计院、地质勘查院、储量评估与集团安全条线的远程初面已成常态，
   井下、露天与选厂一线仍以现场考察加体检为主。 */
const mining: CatIndustry = {
  id: "mining",
  name: b("采矿与地质", "Mining & Geology"),
  sector: "industry",
  gist: b("矿产的勘查、开采、选别与矿山安全", "Exploration, extraction, processing and mine safety"),
  online: 1,
  mapId: "mining",
  foldedInto: "energy",
  families: [
    F("min-mine", b("采矿工程", "Mining Engineering"), b("井下与露天的采掘设计、爆破与生产技术", "Underground and open-pit design, blasting, production technology")),
    F("min-geo", b("地质与勘探", "Geology & Exploration"), b("找矿勘查、矿山地质与钻探取样", "Prospecting, mine geology, drilling and sampling")),
    F("min-proc", b("矿物加工", "Mineral Processing"), b("破碎磨矿、选别工艺与矿样化验", "Comminution, separation processes, assaying")),
    F("min-em", b("矿山机电与设备", "Mine Electrical & Mechanical"), b("机电设备、供配电、提升运输与检修", "Equipment, power supply, hoisting, haulage, maintenance")),
    F("min-safe", b("通风与安全", "Ventilation & Safety"), b("通风、瓦斯防治、尾矿库与应急救援", "Ventilation, gas control, tailings, emergency rescue")),
    F("min-surv", b("测量与储量", "Survey & Resources"), b("矿山测量、资源储量估算与三维模型", "Mine survey, resource estimation, 3D models")),
  ],
  roles: [
    // 采矿工程
    R("min-underground", b("井下采矿工程师", "Underground Mining Engineer"), "min-mine", b("编制井下采掘计划，盯采场支护、出矿与工程质量", "Plans stoping and development; owns support, ore draw, work quality"), ["采矿工程师", "井下采矿", "采矿技术员", "地下开采工程师", "回采工艺工程师", "矿山技术员"], { soc: "17-2151" }),
    R("min-openpit", b("露天采矿工程师", "Open-Pit Mining Engineer"), "min-mine", b("排台阶与剥采计划，管边坡稳定和铲装运输配合", "Bench and strip plans; slope stability and shovel-truck match"), ["露天开采工程师", "露天矿技术员", "采矿工程师", "剥离工程师", "露天矿边坡工程师"], { soc: "17-2151" }),
    R("min-blast", b("爆破工程师", "Blasting Engineer"), "min-mine", b("设计炮孔与装药量，现场组织装药起爆，控振动飞石", "Designs holes and charges; runs loading and firing; limits vibration"), ["爆破员", "爆破工程技术人员", "钻爆设计工程师", "爆破作业技术负责人", "钻爆工程师"], { soc: "17-2151" }),
    R("min-design", b("采矿设计工程师", "Mine Design Engineer"), "min-mine", b("在设计院出开拓、采矿方法与通风系统的方案和图纸", "Produces development, mining method and ventilation designs"), ["采矿设计", "矿山设计工程师", "采矿设计院", "开采方案设计", "矿建设计工程师"], { soc: "17-2151" }),
    // 地质与勘探
    R("min-mgeo", b("矿山地质工程师", "Mine Geologist"), "min-geo", b("跟采掘现场编录，圈定矿体边界，控制采出矿石品位", "Logs faces, delineates orebody limits, controls mined grade"), ["生产地质工程师", "矿山地质", "地质技术员", "地质工程师", "矿井地质"], { soc: "19-2042" }),
    R("min-explore", b("勘探地质工程师", "Exploration Geologist"), "min-geo", b("野外踏勘填图、布钻取样，写勘查报告推进找矿", "Field mapping, drill layout, sampling, exploration reporting"), ["勘查地质工程师", "地质勘探", "找矿地质", "野外地质工程师", "固体矿产勘查", "地质队技术员"], { soc: "19-2042" }),
    R("min-drill", b("钻探工程师", "Drilling Engineer"), "min-geo", b("安排钻机开孔与钻进工艺，管岩心采取率和护壁堵漏", "Rig scheduling and drilling method; core recovery and hole stability"), ["钻探技术员", "岩心钻探", "钻探施工管理", "探矿工程", "钻探队长"], { soc: "17-2151" }),
    R("min-geophys", b("地球物理勘查工程师", "Exploration Geophysicist"), "min-geo", b("布测线做电磁法与地震采集，反演解释圈出找矿靶区", "Runs EM and seismic surveys; inverts and interprets to target"), ["物探工程师", "地球物理勘探", "地震勘探工程师", "电法勘探", "物探解释", "磁法勘探"], { soc: "19-2042" }),
    R("min-geochem", b("地球化学勘查工程师", "Exploration Geochemist"), "min-geo", b("按网度采土壤岩石样，用元素异常缩小找矿范围", "Grid soil and rock sampling; narrows targets from element anomalies"), ["化探工程师", "地球化学勘查", "土壤地球化学测量", "岩石地球化学", "化探采样"], { soc: "19-2042" }),
    R("min-hydro", b("水文与工程地质工程师", "Hydrogeologist"), "min-geo", b("查含水层与涌水量，出防治水方案和岩土稳定性评价", "Aquifer and inflow assessment; water control and ground stability"), ["水文地质工程师", "矿井水文地质", "工程地质工程师", "防治水工程师", "岩土工程勘察"], { soc: "19-2043" }),
    // 矿物加工
    R("min-benefic", b("选矿工程师", "Mineral Processing Engineer"), "min-proc", b("定破碎磨矿浮选流程，调药剂制度提回收率与精矿品位", "Sets the flowsheet and reagent regime; lifts recovery and grade"), ["矿物加工工程师", "选矿技术员", "选矿工艺工程师", "选厂工程师", "矿物加工", "选矿厂技术员"], { hot: true }),
    R("min-flot", b("浮选工艺工程师", "Flotation Process Engineer"), "min-proc", b("调浮选药剂与充气量，做小试和现场标定稳住精矿指标", "Tunes reagents and aeration; bench tests and plant surveys"), ["浮选工程师", "浮选药剂工程师", "选矿浮选", "药剂制度调整", "浮选操作技术员"]),
    R("min-comm", b("碎磨工艺工程师", "Comminution Engineer"), "min-proc", b("管破碎筛分与磨矿分级，控粒度、处理量和吨矿电耗", "Crushing, screening, grinding: size, throughput, energy per tonne"), ["破碎筛分工程师", "磨矿分级工程师", "碎磨工艺", "球磨机工艺", "破碎工程师"]),
    // 矿山机电与设备
    R("min-emeng", b("矿山机电工程师", "Mine Electrical & Mechanical Engineer"), "min-em", b("管井下机电设备选型检修，保通风排水提升系统不停机", "Selects and maintains underground E&M; keeps critical systems up"), ["机电工程师", "矿山机械工程师", "机电技术员", "矿山设备工程师", "机电副矿长"], { soc: "49-9041" }),
    R("min-hoist", b("提升运输设备工程师", "Hoisting & Conveying Engineer"), "min-em", b("管矿井提升机、绞车与胶带输送机的检修与安全保护", "Maintains hoists, winches and belt conveyors and their interlocks"), ["提升机工程师", "绞车维护", "胶带输送机维护", "矿井提升", "皮带机检修"], { soc: "49-9041" }),
    R("min-power", b("矿山供电工程师", "Mine Power Supply Engineer"), "min-em", b("做井上下供配电设计与变电所运维，保障防爆和漏电保护", "Surface and underground power design; substation ops; explosion protection"), ["矿山电气工程师", "井下供电", "供配电工程师", "变电所值班电工", "高压电工"], { soc: "17-2071" }),
    R("min-maint", b("矿山设备维修工程师", "Mine Maintenance Engineer"), "min-em", b("排检修计划，处理设备故障，管备件与点检定修", "Plans shutdowns, fixes breakdowns, owns spares and inspection rounds"), ["设备维修工程师", "机修工程师", "设备管理工程师", "矿山检修", "维修技师"], { soc: "49-9041" }),
    // 通风与安全
    R("min-vent", b("矿山通风工程师", "Mine Ventilation Engineer"), "min-safe", b("算风量布通风网络，测风调风保证井下风量与风质", "Sizes airflow and network; measures and balances to keep air quality"), ["通风工程师", "一通三防", "通风技术员", "矿井通风", "通风安全工程师"], { soc: "17-2151" }),
    R("min-gas", b("瓦斯防治工程师", "Gas Control Engineer"), "min-safe", b("做瓦斯抽采与突出预测，管钻孔与监控系统防超限", "Gas drainage and outburst prediction; boreholes and monitoring"), ["瓦斯治理工程师", "瓦斯抽采", "防突工程师", "煤与瓦斯突出防治", "安全监控系统"], { soc: "17-2151" }),
    R("min-safety", b("矿山安全管理", "Mine Safety Manager"), "min-safe", b("查隐患、组织培训与应急演练，对接安监部门检查", "Hazard inspection, training, drills, regulator liaison"), ["安全副矿长", "矿长助理", "矿山安全工程师", "安全管理人员", "注册安全工程师", "安全总监"], { track: "mgmt", hot: true, soc: "17-2151" }),
    R("min-tailings", b("尾矿库管理", "Tailings Facility Manager"), "min-safe", b("盯坝体位移与浸润线，管排洪与在线监测，做安全评价", "Watches dam movement and phreatic line; spillway, monitoring, review"), ["尾矿库管理员", "尾矿工程师", "尾矿库安全管理", "尾矿设施运维", "堆坝管理"], { soc: "17-2151" }),
    R("min-rescue", b("矿山救护", "Mine Rescue Technician"), "min-safe", b("值班待命，处置火灾透水瓦斯事故，做演练和器材维护", "On standby for fire, inrush and gas events; drills and gear upkeep"), ["矿山救护队员", "矿山应急救援", "救护指挥员", "救护队值班员"], { track: "ops" }),
    // 测量与储量
    R("min-survey", b("矿山测量工程师", "Mine Surveyor"), "min-surv", b("测井上下控制与采掘工程，出测量图核算采剥量", "Surveys control nets and workings; issues plans and volume reconciliations"), ["矿山测量", "井下测量", "测量技术员", "工程测量工程师", "矿山测绘"], { soc: "17-1022" }),
    R("min-reserve", b("储量与资源评估工程师", "Resource & Reserve Geologist"), "min-surv", b("建品位模型估算资源量，做储量核实与技术经济评价", "Builds grade models, estimates resources, reconciles reserves"), ["资源储量核实", "储量估算工程师", "资源量估算", "储量报告编写", "矿产资源评估", "地质储量"], { soc: "19-2042" }),
    R("min-model", b("矿山三维建模工程师", "Mine Modelling Engineer"), "min-surv", b("用矿业软件建地质与采矿模型，出配矿与进度计划", "Builds geological and mine models; blending and schedule outputs"), ["三维地质建模", "矿业软件工程师", "surpac", "dimine", "矿山数字化建模"], { emerging: true }),
  ],
};

/* ---- 冶金钢铁与有色 ----
   online = 1：钢厂与冶炼厂的校招以现场宣讲加现场面试为主，社招的工艺、材料与
   研发岗普遍先视频初面。 */
const metallurgy: CatIndustry = {
  id: "metallurgy",
  name: b("冶金钢铁与有色", "Steel & Nonferrous Metals"),
  sector: "industry",
  gist: b("钢铁与有色金属的冶炼、轧制与材料加工", "Smelting, rolling and fabrication of steel and nonferrous metals"),
  online: 1,
  mapId: "metallurgy",
  foldedInto: "manufacturing",
  families: [
    F("met-iron", b("炼铁与炼钢", "Ironmaking & Steelmaking"), b("高炉、转炉、电炉与炉外精炼", "Blast furnace, BOF, EAF and secondary refining")),
    F("met-roll", b("轧钢与连铸", "Casting & Rolling"), b("连铸、热轧、冷轧与涂镀工序", "Continuous casting, hot and cold rolling, coating lines")),
    F("met-nf", b("有色冶炼", "Nonferrous Smelting"), b("铜铝锌镍的火法、湿法与加工", "Copper, aluminium, zinc, nickel: pyro, hydro, fabrication")),
    F("met-coke", b("焦化与烧结", "Coking & Sintering"), b("炼焦、烧结球团与煤气余热利用", "Coking, sintering and pelletizing, byproduct gas and heat")),
    F("met-matl", b("金属材料与热处理", "Materials & Heat Treatment"), b("钢种开发、热处理与理化检验", "Grade development, heat treatment, lab testing")),
    F("met-cast", b("铸造与锻造", "Foundry & Forging"), b("铸造、锻压与压铸工艺", "Casting, forging and die casting processes")),
    F("met-ref", b("耐火材料与辅料", "Refractories & Consumables"), b("耐材配方、炉窑砌筑与冶金辅料", "Refractory formulation, furnace lining, metallurgical consumables")),
  ],
  roles: [
    // 炼铁与炼钢
    R("met-eng", b("冶金工程师", "Metallurgical Engineer"), "met-iron", b("盯冶炼工艺参数与炉料配比，处理生产异常并降本", "Owns process parameters and charge mix; fixes upsets, cuts cost"), ["冶金工艺工程师", "冶炼工程师", "冶金技术员", "钢铁冶金工程师", "有色冶金工程师"], { hot: true, soc: "17-2131" }),
    R("met-bf", b("高炉工艺工程师", "Blast Furnace Process Engineer"), "met-iron", b("配炉料算热平衡，调风温布料，稳住高炉顺行和铁水质量", "Burden and heat balance; blast and charging control; hot metal quality"), ["高炉工程师", "炼铁工艺工程师", "炼铁技术员", "高炉操作", "高炉值班工长"], { soc: "17-2131" }),
    R("met-bof", b("转炉炼钢工程师", "BOF Steelmaking Engineer"), "met-iron", b("定吹炼与合金加入方案，控终点碳温和钢水成分", "Sets blowing and alloying practice; endpoint carbon, temp, chemistry"), ["炼钢工程师", "转炉工程师", "炼钢工艺", "转炉技术员", "炼钢工长", "bof"], { soc: "17-2131" }),
    R("met-eaf", b("电炉炼钢工程师", "EAF Steelmaking Engineer"), "met-iron", b("排废钢配料与供电曲线，控冶炼周期和吨钢电耗", "Scrap mix and power profile; tap-to-tap time and energy per tonne"), ["电炉工程师", "短流程炼钢", "电弧炉炼钢", "废钢冶炼", "eaf"], { soc: "17-2131" }),
    R("met-refine", b("精炼工艺工程师", "Secondary Refining Engineer"), "met-iron", b("用钢包精炼和真空处理调成分，脱氧脱硫控夹杂物", "Ladle and vacuum treatment: chemistry, deoxidation, inclusions"), ["炉外精炼工程师", "钢包精炼", "lf精炼", "rh真空处理", "精炼工艺"], { soc: "17-2131" }),
    // 轧钢与连铸
    R("met-cc", b("连铸工艺工程师", "Continuous Casting Engineer"), "met-roll", b("定拉速与二冷水表，管结晶器保护渣，控铸坯裂纹偏析", "Casting speed and cooling; mould flux; cracks and segregation"), ["连铸工程师", "连铸技术员", "结晶器工艺", "板坯连铸", "铸机工艺工程师"], { soc: "17-2131" }),
    R("met-hot", b("热轧工艺工程师", "Hot Rolling Process Engineer"), "met-roll", b("排轧制规程与加热制度，控板形、厚度公差和卷取温度", "Rolling schedule and reheat practice; shape, gauge, coiling temp"), ["热轧工程师", "轧钢工艺工程师", "热连轧", "轧钢技术员", "带钢热轧"], { soc: "17-2131" }),
    R("met-cold", b("冷轧工艺工程师", "Cold Rolling Process Engineer"), "met-roll", b("管酸轧、退火与平整工艺，控带钢表面质量和力学性能", "Pickling, cold mill, annealing, temper: surface and mechanicals"), ["冷轧工程师", "冷连轧", "酸轧工艺", "退火工艺工程师", "平整工艺"], { soc: "17-2131" }),
    R("met-coat", b("涂镀工艺工程师", "Coating & Galvanizing Engineer"), "met-roll", b("调镀锌彩涂线的锌层重量与涂层固化，控表面缺陷", "Zinc coat weight and paint cure on galv and colour lines"), ["镀锌工艺工程师", "彩涂工艺", "热镀锌工程师", "电镀锡", "镀层工程师"], { soc: "17-2131" }),
    // 有色冶炼
    R("met-cu", b("铜冶炼工艺工程师", "Copper Smelting Engineer"), "met-nf", b("盯熔炼吹炼与阳极炉工序，控铜回收率、渣含铜和杂质", "Smelting, converting, anode furnace: recovery, slag loss, impurities"), ["铜冶炼工程师", "火法冶炼工程师", "闪速熔炼", "阳极炉工艺", "铜电解工程师"], { soc: "17-2131" }),
    R("met-al", b("电解铝工艺工程师", "Aluminium Potline Engineer"), "met-nf", b("管电解槽工况与阳极更换，控电流效率和吨铝电耗", "Pot condition and anode change; current efficiency and energy"), ["铝电解工程师", "电解槽工艺", "铝冶炼工程师", "预焙阳极", "电解铝技术员"], { soc: "17-2131" }),
    R("met-hydro", b("湿法冶金工程师", "Hydrometallurgy Engineer"), "met-nf", b("设计浸出、萃取与电积流程，控浸出率和溶液杂质", "Leach, solvent extraction, electrowinning: yield and solution purity"), ["湿法冶炼工程师", "浸出工艺", "萃取工艺工程师", "锌冶炼", "镍钴冶金", "电解沉积"], { soc: "17-2041" }),
    R("met-fab", b("有色金属加工工程师", "Nonferrous Fabrication Engineer"), "met-nf", b("排铝铜挤压、轧制与拉拔工艺，控型材尺寸和力学性能", "Extrusion, rolling, drawing of Al and Cu: dimensions and properties"), ["铝加工工程师", "铜加工工程师", "挤压工艺工程师", "拉拔工艺", "有色压延"], { soc: "17-2131" }),
    // 焦化与烧结
    R("met-coking", b("焦化工艺工程师", "Coking Process Engineer"), "met-coke", b("管配煤、炼焦与化产回收，控焦炭质量和炉温稳定", "Coal blend, coking, byproduct recovery: coke quality and oven temp"), ["焦化工程师", "炼焦工艺", "焦炉工程师", "备煤配煤", "化产回收", "干熄焦工艺"], { soc: "17-2041" }),
    R("met-sinter", b("烧结与球团工程师", "Sintering & Pelletizing Engineer"), "met-coke", b("调配料水分与烧结负压，控烧结矿碱度、强度和成品率", "Mix moisture and suction; basicity, strength, yield"), ["烧结工程师", "球团工程师", "烧结工艺", "球团工艺", "配料工艺工程师"], { soc: "17-2131" }),
    R("met-gas", b("煤气与余热利用工程师", "Byproduct Gas & Heat Recovery Engineer"), "met-coke", b("做煤气平衡与放散控制，管余热锅炉和自备发电机组", "Gas balance and flaring control; waste-heat boilers and generation"), ["煤气工程师", "余热发电工程师", "能源介质工程师", "煤气平衡", "能源管理工程师"], { soc: "17-2199" }),
    // 金属材料与热处理
    R("met-material", b("金属材料工程师", "Metallurgical Materials Engineer"), "met-matl", b("定钢种与合金成分体系，做试制验证与客户材料失效分析", "Sets grades and alloy design; trial production and failure analysis"), ["材料工程师", "金属材料研发", "合金开发工程师", "钢种研发", "材料技术工程师"], { hot: true, soc: "17-2131" }),
    R("met-heat", b("热处理工程师", "Heat Treatment Engineer"), "met-matl", b("编淬火回火与渗碳工艺，控硬度、变形量和金相组织", "Writes quench, temper and carburize practice; hardness and structure"), ["热处理工艺工程师", "淬火回火工艺", "调质工艺", "渗碳工艺", "真空热处理", "热处理技术员"], { hot: true, soc: "17-2131" }),
    R("met-corr", b("腐蚀与防护工程师", "Corrosion Engineer"), "met-matl", b("选耐蚀材料和涂层，做腐蚀试验与阴极保护设计", "Selects corrosion-resistant materials and coatings; CP design"), ["防腐工程师", "腐蚀工程师", "表面处理工程师", "涂装防腐", "阴极保护设计"], { soc: "17-2131" }),
    // 铸造与锻造
    R("met-found", b("铸造工艺工程师", "Foundry Process Engineer"), "met-cast", b("设计浇注系统与砂型工艺，控铸件缩孔、夹渣和尺寸", "Gating and moulding design; shrinkage, inclusions, dimensions"), ["铸造工程师", "铸造技术员", "砂型铸造工艺", "熔炼工艺工程师", "铸件工艺", "消失模工艺"], { soc: "17-2131" }),
    R("met-forge", b("锻压工艺工程师", "Forging Process Engineer"), "met-cast", b("定加热与锻造变形工序，设计模具控锻件流线和余量", "Heating and deformation sequence; die design, grain flow, allowance"), ["锻造工程师", "锻压工程师", "自由锻工艺", "模锻工艺", "锻造技术员"], { soc: "17-2131" }),
    R("met-die", b("压铸工艺工程师", "Die Casting Engineer"), "met-cast", b("调压铸机压射曲线与模温，控气孔缩松和大件良率", "Shot profile and die temperature; porosity and yield on large parts"), ["压铸工程师", "压铸模具工艺", "铝合金压铸", "压铸技术员", "一体化压铸"], { soc: "17-2131" }),
    // 耐火材料与辅料
    R("met-refract", b("耐火材料工程师", "Refractories Engineer"), "met-ref", b("按炉窑工况配耐材配方，做砌筑方案与炉衬寿命跟踪", "Formulates refractories to furnace duty; lining design and life"), ["耐材工程师", "耐火材料研发", "耐火砖工艺", "浇注料工程师", "耐材技术服务"], { soc: "17-2131" }),
    R("met-lining", b("炉窑砌筑与维护", "Furnace Lining & Maintenance"), "met-ref", b("组织炉窑砌筑与热修，管停炉检修工期和炉衬安全", "Runs lining installs and hot repairs; outage duration and safety"), ["筑炉工程师", "炉窑维护工程师", "砌筑施工管理", "炉衬维护", "热工炉窑"], { soc: "49-9041" }),
    R("met-alloy", b("铁合金与辅料工程师", "Ferroalloy & Consumables Engineer"), "met-ref", b("管铁合金冶炼与保护渣脱氧剂供应，控成分和使用成本", "Ferroalloy smelting and supply of fluxes and deoxidizers"), ["铁合金工程师", "冶金辅料工程师", "合金料管理", "脱氧剂研发", "保护渣工程师"], { soc: "17-2131" }),
  ],
};

/* ---- 燃气、供热与水务供应 ----
   online = 1：燃气工程师、水处理工艺、调度与设计这类白领岗远程初面为常态；
   入户安检、抄表、锅炉与换热站运行以现场面试加实操考核为主。 */
const utilitiesSupply: CatIndustry = {
  id: "utilities-supply",
  name: b("燃气、供热与水务供应", "Gas, Heating & Water Utilities"),
  sector: "industry",
  gist: b("城镇燃气、集中供热与供水排水的建设和运营", "Urban gas, district heating, water and wastewater: build and operate"),
  online: 1,
  mapId: "utilities-supply",
  foldedInto: "energy",
  families: [
    F("uti-gas", b("燃气工程与运行", "Gas Engineering & Operations"), b("场站、管网与加气站的建设和运行", "Stations, networks and fuelling sites: build and run")),
    F("uti-heat", b("供热与热网", "District Heating"), b("热源、换热站与热网运行调节", "Heat source, substations, network regulation")),
    F("uti-water", b("水厂与污水处理", "Water & Wastewater Plants"), b("制水与污水处理的工艺、运行和检测", "Treatment process, plant operations, lab testing")),
    F("uti-net", b("管网与调度", "Networks & Dispatch"), b("供水调度、管网维护与漏损控制", "Dispatch, network maintenance, leakage control")),
    F("uti-cs", b("客户服务与安检", "Customer Service & Inspection"), b("入户安检、表务、报装与用户服务", "Home inspection, metering, connections, customer service")),
  ],
  roles: [
    // 燃气工程与运行
    R("uti-gaseng", b("燃气工程师", "Gas Utility Engineer"), "uti-gas", b("负责燃气场站与管网运行，做技改方案，处置泄漏和抢险", "Runs stations and network; upgrade plans; leak and emergency response"), ["城市燃气工程师", "燃气技术员", "天然气工程师", "燃气设备工程师", "燃气运行工程师", "燃气工程管理"], { hot: true, soc: "17-2199" }),
    R("uti-gasnet", b("燃气管网与调压工程师", "Gas Network & Regulation Engineer"), "uti-gas", b("管中低压管网与调压站运行，做巡线、置换和压力调整", "Medium and low pressure network and regulators; patrol, purge, pressure"), ["燃气管网工程师", "调压站运行", "管网巡检员", "燃气抢修", "调压器维护"], { soc: "17-2199" }),
    R("uti-gasdes", b("燃气工程设计", "Gas Distribution Designer"), "uti-gas", b("做城镇燃气管道与场站设计，出施工图并配合审图", "Designs urban gas pipelines and stations; drawings and plan review"), ["燃气设计工程师", "燃气专业设计", "城镇燃气设计", "燃气施工图设计", "管道设计工程师"], { soc: "17-2199" }),
    // 供热与热网
    R("uti-heateng", b("供热工程师", "District Heating Engineer"), "uti-heat", b("排热网水力平衡与运行方案，盯供回水温度和补水量", "Hydraulic balancing and run plans; supply-return temps and makeup"), ["集中供热工程师", "热力工程师", "供暖工程师", "热网工程师", "供热技术员", "暖通工程师"], { hot: true, soc: "17-2199" }),
    // 水厂与污水处理
    R("uti-wtp", b("水厂运行工程师", "Water Plant Operator"), "uti-water", b("管混凝沉淀过滤消毒各段，调加药量保出厂水达标", "Runs coagulation to disinfection; dosing to meet finished-water specs"), ["自来水厂运行", "净水工艺运行", "水厂值班长", "制水运行", "供水运行工"], { soc: "51-8031" }),
    R("uti-wwtp", b("污水处理厂运行工程师", "Wastewater Plant Operator"), "uti-water", b("盯生化池溶氧与污泥浓度，调回流排泥，保出水稳定达标", "Watches DO and MLSS; return and waste sludge; effluent compliance"), ["污水厂运行工程师", "污水处理运行", "污水厂值班长", "生化系统运行", "污水运营"], { soc: "51-8031" }),
    R("uti-wproc", b("水处理工艺工程师", "Water Process Engineer"), "uti-water", b("设计与调试水处理工艺，处理出水异常并做药剂优化", "Designs and commissions treatment trains; fixes upsets, tunes chemicals"), ["水处理工程师", "净水工艺工程师", "污水处理工艺", "工艺调试工程师", "膜工艺工程师", "水厂技术员"], { hot: true, soc: "17-2081" }),
    R("uti-wq", b("水质检测员", "Water Quality Analyst"), "uti-water", b("按标准取样检浑浊度、余氯与常规指标，出检测报告", "Samples and tests turbidity, residual chlorine and routine indices"), ["水质化验员", "水质分析", "化验室检测", "水质监测", "取样化验"], { track: "ops", soc: "19-4031" }),
    R("uti-inst", b("水厂电气与仪表工程师", "Plant Electrical & Instrumentation Engineer"), "uti-water", b("维护配电、变频与在线仪表，做程控调试和故障处理", "Maintains switchgear, drives, online analyzers; PLC work and repairs"), ["电气仪表工程师", "自控仪表工程师", "水厂电工", "仪表维修工程师", "plc维护"], { soc: "17-2071" }),
    // 管网与调度
    R("uti-dispatch", b("供水调度员", "Water Supply Dispatcher"), "uti-net", b("中控值班调泵组与阀门，按压力流量调度管网供水", "Control-room duty: pumps and valves against pressure and flow"), ["调度值班员", "供水调度", "生产调度员", "管网调度", "中控值班"], { track: "ops" }),
    R("uti-pipe", b("管网维护抢修", "Pipeline Maintenance & Repair"), "uti-net", b("巡查管道与阀井，接爆管抢修，做碰口和停水通知", "Patrols mains and valve chambers; main breaks, tie-ins, shutoff notices"), ["供水管网维护", "管网抢修", "管道工", "水管维修", "外线维护", "管网巡查"], { track: "ops", soc: "47-2152" }),
    R("uti-leak", b("管网漏损控制工程师", "Leakage Control Engineer"), "uti-net", b("按分区计量查漏点，管压力控制和产销差指标", "Finds leaks by district metering; pressure management and NRW"), ["漏损控制工程师", "检漏员", "产销差管理", "分区计量dma", "管网gis"], { soc: "17-2051" }),
    // 客户服务与安检
    R("uti-connect", b("报装与营业受理", "Connection & Service Desk"), "uti-cs", b("受理用户报装与过户，跟通气开户流程并对接施工", "Takes connection and transfer requests; drives activation and works"), ["报装受理", "营业厅受理", "工程报装", "用户报装", "开户受理"], { track: "ops" }),
    /* 2026.08.03 砍掉值守与抄表这类一线操作岗之后补两个真实存在的白领岗，
       把这个子行业的岗位数补回可用水位。 */
    R("uti-energy", b("用能与能效管理", "Energy Efficiency Manager"), "uti-cs", b("给工商用户做用能诊断，出节能与调峰方案并跟踪效果", "Audits industrial and commercial energy use, proposes savings"), ["能效管理", "综合能源服务", "用能诊断", "节能方案", "需求侧管理"], {}),
    R("uti-projmgr", b("燃气与供热工程项目管理", "Utility Project Manager"), "uti-net", b("管庭院管与户内工程的施工组织、进度与竣工验收", "Runs courtyard and in-building works: schedule and handover"), ["工程项目管理（燃气）", "管网工程管理", "户内工程", "施工组织（供热）", "竣工验收"], { track: "mgmt" }),
    R("uti-care", b("用户服务与投诉处理", "Utility Customer Service"), "uti-cs", b("接热线派单，跟进报修与投诉处理结果并回访", "Takes hotline calls, dispatches jobs, follows up complaints"), ["燃气客服", "供热客服", "水务客服", "报修受理", "呼叫中心坐席", "用户投诉处理"], { track: "ops", soc: "43-4051" }),
  ],
};

/* ---- 军工与航天 ----
   online = 1：商业航天的民营火箭与卫星公司、无人机厂商远程初面已是常态；
   院所与涉密岗位仍以现场面试为主，还要走政审与保密审查。 */
const aerospaceDefense: CatIndustry = {
  id: "aerospace-defense",
  name: b("军工与航天", "Defense & Aerospace"),
  sector: "industry",
  gist: b("航天器与运载器研制、军工装备与无人系统", "Spacecraft and launchers, defense systems, unmanned aircraft"),
  online: 1,
  mapId: "aerospace-defense",
  foldedInto: "manufacturing",
  families: [
    F("asd-space", b("航天器与运载总体", "Spacecraft & Launch Vehicles"), b("卫星与火箭的总体、分系统和动力", "Satellite and rocket systems, subsystems, propulsion")),
    F("asd-gnc", b("制导控制与星箭软件", "GNC & Onboard Software"), b("姿轨控、制导导航与星箭载软件", "Attitude and orbit control, guidance, onboard software")),
    F("asd-tt", b("测运控与地面站", "TT&C & Ground Segment"), b("测控、在轨管理、总装测试与发射", "TT&C, on-orbit operations, AIT and launch campaigns")),
    F("asd-radar", b("雷达与电子对抗", "Radar & Electronic Warfare"), b("雷达总体、信号处理、射频与对抗", "Radar systems, signal processing, RF, electronic warfare")),
    F("asd-weapon", b("武器与弹药系统", "Weapons & Ammunition"), b("武器总体、弹药引信与火控光电", "Weapon systems, ammunition and fuzes, fire control, electro-optics")),
    F("asd-uav", b("无人机系统", "Unmanned Aircraft Systems"), b("无人机总体、飞控算法与试飞", "UAS design, flight control algorithms, flight test")),
    F("asd-qa", b("质量、保密与资质", "Quality, Security & Qualification"), b("可靠性、保密管理与装备定型", "Reliability, security management, equipment qualification")),
  ],
  roles: [
    // 航天器与运载总体
    R("asd-sat", b("卫星总体设计师", "Satellite Systems Engineer"), "asd-space", b("按任务需求做卫星构型与指标分解，协调各分系统接口", "Turns mission needs into configuration, budgets and interfaces"), ["卫星总体", "航天器总体设计", "卫星系统工程师", "商业航天", "卫星设计师", "航天器设计"], { soc: "17-2011" }),
    R("asd-subsys", b("卫星分系统设计师", "Satellite Subsystem Engineer"), "asd-space", b("做结构、热控或电源分系统设计，出图并跟产品验证", "Designs structure, thermal or power subsystems and validates them"), ["卫星结构设计", "热控设计工程师", "卫星电源工程师", "分系统设计师", "航天器结构", "星上产品设计"], { soc: "17-2011" }),
    R("asd-lv", b("运载火箭总体设计师", "Launch Vehicle Systems Engineer"), "asd-space", b("做火箭总体方案与弹道设计，分解载荷、动力和结构指标", "Vehicle concept and trajectory; allocates payload, propulsion, structure"), ["火箭总体设计", "运载火箭设计师", "商业航天", "弹道设计工程师", "总体设计工程师"], { soc: "17-2011" }),
    R("asd-prop", b("火箭发动机工程师", "Rocket Propulsion Engineer"), "asd-space", b("设计推力室、涡轮泵与阀门，参与试车和故障归零", "Designs thrust chambers, turbopumps, valves; hot-fire test and root cause"), ["液体火箭发动机", "固体发动机工程师", "推进系统工程师", "涡轮泵设计", "发动机试车", "商业航天"], { soc: "17-2011" }),
    // 制导控制与星箭软件
    R("asd-aocs", b("姿轨控工程师", "GNC Engineer"), "asd-gnc", b("设计姿态与轨道控制律，做敏感器执行机构配置与仿真", "Designs attitude and orbit control laws; sensor and actuator sizing"), ["gnc工程师", "姿态控制工程师", "轨道控制", "控制系统设计师", "制导控制工程师", "姿轨控制"], { hot: true, soc: "17-2011" }),
    R("asd-nav", b("制导与导航工程师", "Guidance & Navigation Engineer"), "asd-gnc", b("设计制导律与惯性卫星组合导航，做误差分析和精度评估", "Guidance laws and INS/GNSS fusion; error budget and accuracy"), ["制导工程师", "导航算法工程师", "惯导工程师", "组合导航", "导引控制", "军工"], { soc: "17-2011" }),
    R("asd-satsw", b("星载软件工程师", "Onboard Flight Software Engineer"), "asd-gnc", b("写星上飞行软件与自主管理逻辑，做在轨测试和上注维护", "Writes flight and autonomy software; in-orbit test and uploads"), ["星载嵌入式软件", "航天嵌入式软件工程师", "星上软件", "军工软件工程师", "卫星软件", "商业航天"], { hot: true, soc: "15-1252" }),
    R("asd-avionics", b("箭载软件与综合电子工程师", "Avionics & Onboard Software Engineer"), "asd-gnc", b("开发箭上计算机软件与综合电子，做时序控制和飞行判据", "Builds launcher avionics and software; sequencing and flight logic"), ["箭载计算机", "综合电子工程师", "箭上软件", "航天电子工程师", "军工嵌入式", "飞行软件"], { soc: "15-1252" }),
    R("asd-sim", b("控制系统仿真与试验工程师", "Control Simulation & HIL Engineer"), "asd-gnc", b("搭数学与半实物仿真环境，跑控制闭环验证和故障注入", "Builds math and HIL rigs; closed-loop validation and fault injection"), ["半实物仿真", "hil测试工程师", "仿真验证工程师", "控制系统试验", "数学仿真"], { soc: "17-2011" }),
    // 测运控与地面站
    R("asd-ttc", b("测运控工程师", "TT&C Engineer"), "asd-tt", b("编测控计划，跟踪遥测遥控，安排在轨管理与轨道机动", "Plans passes, tracks telemetry and commanding, runs on-orbit ops"), ["测控工程师", "航天测控", "卫星运控工程师", "运控系统工程师", "在轨管理", "商业航天"], { soc: "17-2011" }),
    R("asd-gs", b("地面站运维工程师", "Ground Station Operations Engineer"), "asd-tt", b("值守地面站天线与基带设备，跟踪过境弧段并处理故障", "Operates antennas and baseband; tracks passes and clears faults"), ["地面站工程师", "卫星地面站运维", "测控站值班", "天线伺服维护", "遥测遥控设备"], { soc: "17-2072" }),
    R("asd-ait", b("总装测试与发射工程师", "AIT & Launch Campaign Engineer"), "asd-tt", b("做整星整箭总装与测试，进场执行发射合练与推进剂加注", "Assembles and tests vehicles; runs rehearsals and propellant loading"), ["ait工程师", "航天器总装", "总装测试工程师", "发射场测试", "星箭总装", "商业航天"], { soc: "17-2011" }),
    // 雷达与电子对抗
    R("asd-radarsys", b("雷达总体设计工程师", "Radar Systems Engineer"), "asd-radar", b("做雷达体制与指标论证，分解天线、发射与信号处理设计", "Radar architecture and budgets; allocates antenna, transmit, processing"), ["雷达系统工程师", "雷达总体设计", "军工雷达", "雷达设计师", "探测系统总体"], { soc: "17-2072" }),
    R("asd-radardsp", b("雷达信号处理工程师", "Radar Signal Processing Engineer"), "asd-radar", b("写检测、跟踪与成像算法，在实测数据上调抗杂波性能", "Detection, tracking, imaging algorithms; clutter rejection on real data"), ["信号处理工程师", "雷达算法工程师", "dsp算法工程师", "阵列信号处理", "军工算法", "雷达数据处理"], { hot: true, soc: "17-2072" }),
    R("asd-ew", b("电子对抗工程师", "Electronic Warfare Engineer"), "asd-radar", b("做侦察、干扰与抗干扰技术设计，建威胁样式和效能评估", "Designs ESM, jamming and counter-jamming; threat models and assessment"), ["电子战工程师", "雷达对抗", "通信对抗", "干扰技术工程师", "侦察对抗", "军工"], { soc: "17-2072" }),
    R("asd-rf", b("微波射频工程师", "RF & Microwave Engineer"), "asd-radar", b("设计收发组件与微波器件，调频率、功率和噪声指标", "Designs T/R modules and microwave parts; frequency, power, noise"), ["射频工程师", "微波工程师", "收发组件设计", "射频前端", "军工射频", "微波器件"], { soc: "17-2072" }),
    R("asd-antenna", b("天线设计工程师", "Antenna Design Engineer"), "asd-radar", b("做相控阵与阵列天线设计，仿真调方向图和驻波比", "Phased-array and array antenna design; pattern and VSWR tuning"), ["天线工程师", "相控阵天线", "阵列天线设计", "天线罩设计", "电磁仿真工程师"], { soc: "17-2072" }),
    // 武器与弹药系统
    R("asd-weaponsys", b("武器系统总体设计师", "Weapon Systems Engineer"), "asd-weapon", b("做武器系统方案论证与指标分配，牵头联试和定型试验", "Concept studies and requirement allocation; integration and qual trials"), ["武器总体设计", "导弹总体设计师", "军工总体设计", "武器系统工程师", "总体论证"], { soc: "17-2011" }),
    R("asd-ammo", b("弹药与引信设计工程师", "Ammunition & Fuze Engineer"), "asd-weapon", b("设计战斗部、装药与引信作用机构，做安全性与威力试验", "Designs warheads, charges, fuze mechanisms; safety and lethality tests"), ["引信设计工程师", "弹药工程师", "战斗部设计", "含能材料工程师", "火炸药工程师", "军工弹药"], { soc: "17-2199" }),
    R("asd-firectl", b("火控系统工程师", "Fire Control Systems Engineer"), "asd-weapon", b("做火控解算与瞄准控制，联调传感器、武器和显控终端", "Fire-control solutions and aiming; integrates sensors, weapon, console"), ["火控工程师", "火控软件工程师", "武器控制系统", "指控系统工程师", "军工火控"], { soc: "17-2072" }),
    R("asd-seeker", b("导引头与光电探测工程师", "Seeker & Electro-Optics Engineer"), "asd-weapon", b("设计红外或激光导引头与光电组件，做目标识别验证", "Designs IR and laser seekers and EO assemblies; target ID validation"), ["光电探测工程师", "导引头设计", "红外成像工程师", "光电系统工程师", "激光探测", "军工光电"], { soc: "17-2072" }),
    // 无人机系统
    R("asd-uas", b("无人机系统工程师", "UAS Systems Engineer"), "asd-uav", b("做无人机总体与任务系统集成，协调飞机、链路和地面站", "Airframe and mission-system integration across air, link, ground"), ["无人机工程师", "无人机总体设计", "无人系统工程师", "察打一体", "军工无人机", "uav工程师"], { soc: "17-2011" }),
    R("asd-fcalgo", b("飞控算法工程师", "Flight Control Algorithm Engineer"), "asd-uav", b("写飞行控制与导航算法，调参数并在实机试飞里迭代", "Writes flight control and navigation algorithms; tunes on real aircraft"), ["飞控工程师", "飞行控制算法", "无人机飞控", "px4开发", "自动驾驶仪", "飞行控制工程师"], { hot: true, soc: "15-1252" }),
    R("asd-flighttest", b("无人机测试与试飞工程师", "UAV Test & Flight Test Engineer"), "asd-uav", b("编测试大纲跑地面联试，组织外场试飞并分析飞行数据", "Writes test plans, runs ground integration and field flights, reads data"), ["试飞工程师", "无人机测试工程师", "外场试验", "飞行试验工程师", "地面测试工程师"], { soc: "17-2011" }),
    // 质量、保密与资质
    R("asd-security", b("军工保密管理", "Defense Security Officer"), "asd-qa", b("管涉密载体与人员权限，组织保密检查和资质复审", "Controls classified media and clearances; audits and re-certification"), ["保密管理岗", "军工保密资质", "涉密载体管理", "保密员", "保密专员", "军工"], { track: "ops" }),
    R("asd-rams", b("质量与可靠性工程师", "Quality & Reliability Engineer"), "asd-qa", b("做可靠性与安全性分析，管不合格品审理和质量问题归零", "Reliability and safety analysis; nonconformance review and closure"), ["可靠性工程师", "军工质量工程师", "六性设计", "可靠性分析", "装备质量管理", "质量与可靠性"], { soc: "17-2112" }),
    R("asd-cert", b("装备资质与定型管理", "Defense Qualification Manager"), "asd-qa", b("跟军品承制资格与装备定型流程，备文件对接审查考核", "Drives supplier qualification and type approval; files and audits"), ["军工资质管理", "装备定型", "军品认证", "装备承制资格", "三证办理", "军工"]),
  ],
};

export const NEW_INDUSTRIES_RESOURCE: CatIndustry[] = [mining, metallurgy, utilitiesSupply, aerospaceDefense];
