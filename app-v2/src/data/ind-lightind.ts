/* ============================================================================
   模具机加工、纺织服装、造纸包装印刷、家具轻工
   ----------------------------------------------------------------------------
   2026.07.31 覆盖度审计发现这四块整块缺失：「模具」只在汽车冲压和电子结构的岗位
   别名里露过脸，没有自己的行业；「纺织」只有消费门类下游的服装设计与商品企划，
   纺纱、印染、制版这些制造上游一个岗位都没有；「造纸」「印刷」「家具」三个词在原
   目录里出现零次。机械设计制造、材料成型、纺织工程、轻化工程、包装工程、印刷工程、
   家具设计与工程这七个专业因此都没有对口去向，而它们恰好是二本院校招生量最大的
   一批工科专业。

   数据口径：BOSS 直聘 / 猎聘 / 58 同城 的真实在招岗位名为主源，行业锚 国标
   GB/T 4754-2017，职责一句话按真实职责写，不套模板。
   暂无运转图：这几个行业还没画 atlas.ts 里的运转图，所以不给 mapId——界面会
   只出目录视图，不出运转图切换器（见 atlas-explore 的 flowAvail 判断），
   不会报错也不留空白。运转图与面试情报随后补。
   ============================================================================ */

import { b, F, R, type CatIndustry } from "./roles-kit";

/* ---- 模具、注塑与机加工 ----------------------------------------------------
   机械设计制造及自动化、材料成型及控制工程最大宗的对口去向。珠三角、长三角、
   宁波、苏州、东莞的模具厂与精密加工厂常年在招，面试基本要到厂里看图和实操。 */
const tooling: CatIndustry = {
  id: "tooling",
  name: b("模具、注塑与机加工", "Tooling, Molding & Machining"),
  sector: "industry",
  gist: b("模具设计制造、注塑压铸冲压成型与数控机加工", "Mold design and build, molding processes, CNC machining"),
  online: 1,
  mapId: "tooling",
  foldedInto: "manufacturing",
  families: [
    F("tol-design", b("模具设计", "Mold Design"), b("从产品图定出整套模具的结构与参数", "Product drawings into a complete tool design")),
    F("tol-make", b("模具制造", "Toolmaking"), b("把模具图变成能试出合格件的实体模", "Turns tool drawings into a tool that runs good parts")),
    F("tol-forming", b("成型工艺", "Forming Process"), b("注塑、压铸、冲压的量产参数与缺陷处理", "Injection, die-cast and stamping parameters and defects")),
    F("tol-cnc", b("机加工与数控", "Machining & CNC"), b("编程、操机与零件加工工艺", "Programming, machine work, machining process")),
    F("tol-sheet", b("钣金与焊接", "Sheet Metal & Welding"), b("钣金件展开成形与焊接结构件", "Sheet-metal forming and welded structures")),
    F("tol-proto", b("打样与检测", "Prototyping & Inspection"), b("手板样件、量检具与尺寸检测", "Prototypes, gauges and dimensional inspection")),
    F("tol-pm", b("项目与现场管理", "Project & Shop Floor"), b("模具项目节点与车间产能", "Tool project milestones and shop capacity")),
  ],
  roles: [
    // 模具设计
    R("tol-molddesign", b("模具设计工程师", "Mold Design Engineer"), "tol-design", b("按产品图设计整套模具，定分型面、浇口与冷却水路", "Designs the full tool from part drawings: parting line, gates, cooling"), ["模具设计", "注塑模具设计", "塑胶模具设计", "模具设计工程师", "mold design", "ug模具设计"], { hot: true, soc: "17-2141" }),
    R("tol-structure", b("模具结构工程师", "Mold Structure Engineer"), "tol-design", b("做模架、抽芯与顶出机构的结构方案，保证开合顺畅不干涉", "Lays out mold base, slides and ejection so the tool opens clean"), ["模具结构", "模具结构设计", "分模设计", "抽芯机构", "模仁设计", "模具结构工程师"], { soc: "17-2141" }),
    R("tol-stampdie", b("冲压模具设计", "Stamping Die Designer"), "tol-design", b("设计冲裁、拉延与连续模，排好工序与料带排样", "Designs blanking, drawing and progressive dies with strip layout"), ["冲压模具设计", "五金模具设计", "冲模设计", "连续模设计", "级进模设计", "拉延模设计"], { soc: "17-2141" }),
    R("tol-flow", b("模流分析工程师", "Mold Flow Analysis Engineer"), "tol-design", b("用模流软件算充填、保压与变形，提前改浇口和壁厚", "Runs fill, pack and warp simulation to fix gates and wall thickness early"), ["模流分析", "moldflow", "模流", "注塑仿真", "cae分析", "充填分析"], { soc: "17-2141" }),
    R("tol-quote", b("模具报价工程师", "Tooling Cost Estimator"), "tol-design", b("看图算模具用料、工时与加工费，出报价和交期", "Prices tools off drawings: material, hours, machining, lead time"), ["模具报价", "报价工程师", "模具估价", "模具成本核算", "工程评估", "模具业务工程师"]),
    // 模具制造
    R("tol-edm", b("电火花与线切割", "EDM & Wire-cut Machinist"), "tol-make", b("编放电与线切割程序，加工型腔清角和窄槽", "Programs and runs EDM and wire-cut for corners and narrow slots"), ["电火花", "线切割", "放电加工", "edm", "火花机", "慢走丝"], { soc: "51-4041" }),
    R("tol-tryout", b("试模工程师", "Mold Tryout Engineer"), "tol-make", b("新模上机试出首件，调参数改模直到样件尺寸和外观合格", "Runs first-off parts on a new tool and reworks it until parts pass"), ["试模", "试模工程师", "调模", "首件试产", "模具验收", "试模技术员"]),
    // 成型工艺
    R("tol-injproc", b("注塑工艺工程师", "Injection Molding Process Engineer"), "tol-forming", b("定注塑工艺参数与周期，处理缩水、飞边、变形等成型缺陷", "Sets molding parameters and cycle; kills sink, flash and warp"), ["注塑工艺", "成型工艺", "塑胶工艺", "注塑工程师", "成型技术员", "注塑制程"], { hot: true, soc: "17-2112" }),
    R("tol-diecast", b("压铸工艺工程师", "Die Casting Process Engineer"), "tol-forming", b("定压铸压射与模温参数，控制气孔缩孔和脱模不良", "Sets shot and die-temp parameters; controls porosity and sticking"), ["压铸工艺", "压铸工程师", "压铸技术员", "铝合金压铸", "die casting", "压铸制程"], { soc: "17-2112" }),
    R("tol-stampproc", b("冲压工艺工程师", "Stamping Process Engineer"), "tol-forming", b("排冲压工序与送料方式，解决毛刺、回弹与模具异常磨损", "Plans stamping steps and feed; fixes burrs, springback, die wear"), ["冲压工艺", "冲压工程师", "五金冲压工艺", "冲床工艺", "冲压制程", "排样工艺"], { soc: "17-2112" }),
    // 机加工与数控
    R("tol-cam", b("数控编程", "CNC Programmer"), "tol-cnc", b("用编程软件排刀路与走刀参数，出程序和加工工艺单", "Builds toolpaths and cutting parameters, issues programs and specs"), ["cnc编程", "数控编程", "cam工程师", "ug编程", "powermill", "mastercam", "编程工程师"], { hot: true, soc: "51-9162" }),
    R("tol-machproc", b("机加工工艺工程师", "Machining Process Engineer"), "tol-cnc", b("定零件加工路线、基准与公差分配，选刀具夹具和设备", "Sets routing, datums and tolerance split; picks tools and machines"), ["机加工艺", "机械加工工艺", "加工工艺工程师", "车铣工艺", "机加制程", "工艺技术员"], { soc: "17-2112" }),
    R("tol-fixture", b("工装夹具设计", "Tooling & Fixture Designer"), "tol-cnc", b("为加工和装配设计夹具治具，定好定位基准与夹紧方式", "Designs jigs and fixtures with proper locating and clamping"), ["工装夹具设计", "夹具设计", "治具设计", "工装设计", "非标夹具", "工装工程师"], { soc: "17-2141" }),
    // 钣金与焊接
    R("tol-sheetdesign", b("钣金结构设计", "Sheet Metal Design Engineer"), "tol-sheet", b("设计机箱机柜等钣金件，做展开图、折弯顺序与拼接结构", "Designs enclosures: flat patterns, bend order, joint structure"), ["钣金设计", "钣金结构", "钣金结构设计", "机箱机柜设计", "钣金工程师", "钣金展开设计"], { soc: "17-2141" }),
    R("tol-sheetproc", b("钣金工艺工程师", "Sheet Metal Process Engineer"), "tol-sheet", b("定激光切割、折弯与铆接的工艺参数，排钣金件加工顺序", "Sets laser, bending and riveting parameters and the process order"), ["钣金工艺", "折弯工艺", "激光切割工艺", "钣金制程", "钣金工艺工程师", "冲剪工艺"], { soc: "17-2112" }),
    R("tol-weldproc", b("焊接工艺工程师", "Welding Engineer"), "tol-sheet", b("编焊接工艺规程、选焊材与参数，评定焊工并处理焊接缺陷", "Writes weld procedures, picks consumables, qualifies welders"), ["焊接工艺", "焊接工程师", "焊接技术", "焊接工艺规程", "wps", "焊接质量工程师"], { soc: "17-2112" }),
    // 打样与检测
    R("tol-proto", b("手板与快速成型", "Rapid Prototyping Technician"), "tol-proto", b("用数控加工和三维打印做样件，几天内交出能试装的手板", "Cuts and prints sample parts, delivering fit-check prototypes in days"), ["手板", "手板制作", "快速成型", "3d打印", "样件制作", "手板师傅"]),
    R("tol-gauge", b("量具与检具设计", "Gauge & Checking Fixture Designer"), "tol-proto", b("为关键尺寸设计检具和专用量具，让现场几秒判合格与否", "Designs checking fixtures so the floor can judge a part in seconds"), ["检具设计", "量具设计", "量检具", "检测夹具设计", "检具工程师", "检具设计工程师"], { soc: "17-2141" }),
    R("tol-cmm", b("三坐标测量", "CMM Inspector"), "tol-proto", b("用三坐标和影像仪测零件尺寸，出检测报告与偏差分析", "Measures parts on CMM and vision systems, reports deviations"), ["三坐标", "cmm", "三坐标检测", "三次元", "尺寸检测", "影像测量仪"], { soc: "51-9061" }),
    R("tol-qe", b("模具品质工程师", "Tooling Quality Engineer"), "tol-proto", b("管模具与成型件的尺寸和外观标准，处理客户投诉与改善", "Owns dimension and cosmetic standards; handles complaints and fixes"), ["模具品质", "品质工程师", "模具qe", "成型品质", "塑胶件品质", "品质改善工程师"], { soc: "17-2112" }),
    // 项目与现场管理
    R("tol-pm", b("模具项目管理", "Tooling Project Manager"), "tol-pm", b("跟一套模从签约到量产，排节点、催进度、对客户变更", "Runs a tool from order to production: milestones, chasing, changes"), ["模具项目管理", "模具项目工程师", "模具跟进", "开模跟进", "模具项目经理", "项目工程师"], { track: "mgmt", soc: "13-1082" }),
    R("tol-workshop", b("模具车间主管", "Toolroom Supervisor"), "tol-pm", b("管车间人员排班与设备产能，保开模节点和加工质量", "Runs shifts and machine capacity; holds tool dates and quality"), ["车间主管", "模具车间主管", "生产主管", "注塑车间主管", "模具厂长", "车间主任"], { track: "mgmt", soc: "11-3051" }),
  ],
};

/* ---- 纺织与服装制造 --------------------------------------------------------
   制造上游，和消费门类下游的服装设计与商品企划是两套人。纺织工程、轻化工程
   （染整）、服装设计与工程三个专业的对口去向。江浙、山东、广东的纺织集群与
   代工厂长年缺工艺和技术岗，面试多在厂区，制版和样衣通常现场看手艺。 */
const textile: CatIndustry = {
  id: "textile",
  name: b("纺织与服装制造", "Textile & Apparel Manufacturing"),
  sector: "industry",
  gist: b("纺纱织造、印染整理、面料研发与成衣制版生产", "Spinning, weaving, dyeing, fabric development, patterns, garment production"),
  online: 1,
  mapId: "textile",
  foldedInto: "manufacturing",
  families: [
    F("tex-spin", b("纺纱与织造", "Spinning & Weaving"), b("从纤维到坯布的纺纱与针织梭织工艺", "Fibre to greige cloth: spinning, knitting, weaving")),
    F("tex-dye", b("印染与整理", "Dyeing & Finishing"), b("染色、印花、后整理与配色打样", "Dyeing, printing, finishing, colour matching")),
    F("tex-fabric", b("面料与原料研发", "Fabric & Materials Development"), b("面料、纱线与辅料的开发选样", "Developing fabrics, yarns and trims")),
    F("tex-pattern", b("制版与样衣", "Patterns & Samples"), b("把款式做成版型、样衣与工艺单", "Styles into patterns, samples and sewing specs")),
    F("tex-prod", b("生产管理与工业工程", "Production & IE"), b("裁床、车缝流水线、排产与跟单", "Cutting room, sewing lines, scheduling, follow-up")),
    F("tex-test", b("检测与品质", "Testing & Quality"), b("纺织品理化检测、验布与化学品合规", "Textile testing, fabric inspection, chemical compliance")),
  ],
  roles: [
    // 纺纱与织造
    R("tex-spinproc", b("纺纱工艺工程师", "Spinning Process Engineer"), "tex-spin", b("定清梳、并粗、细纱各道工艺参数，盯条干均匀度与断头率", "Sets carding, drawing and ring-frame parameters; watches evenness and ends-down"), ["纺纱工艺", "纺部工艺", "细纱工艺", "纺纱技术员", "并粗工艺", "棉纺工艺"]),
    R("tex-knit", b("针织工艺工程师", "Knitting Technologist"), "tex-spin", b("排圆机横机的组织与机型，把设计花型上机织出来", "Picks machines and structures so a design knits on the floor"), ["针织工艺", "圆机工艺", "电脑横机", "毛衫工艺", "针织技术员", "针织打样"]),
    R("tex-woven", b("梭织工艺工程师", "Weaving Technologist"), "tex-spin", b("定经纬密度、上机图与浆纱工艺，处理织疵和频繁停车", "Sets density, drafting plan and sizing; fixes defects and stops"), ["梭织工艺", "织造工艺", "机织工艺", "织布工艺", "上机工艺", "浆纱工艺"]),
    // 印染与整理
    R("tex-dyeproc", b("印染工艺工程师", "Dyeing Process Engineer"), "tex-dye", b("开染色处方、定温度时间浴比，把小样放大到缸批不变色", "Writes recipes and curves so lab dips scale to production without shade shift"), ["印染工艺", "染色工艺", "染厂工艺", "印染技术员", "染色处方", "放样工艺"]),
    R("tex-finish", b("染整与助剂工程师", "Finishing & Chemicals Engineer"), "tex-dye", b("选助剂做防水、抗皱、阻燃等功能整理，定定型机工艺", "Picks chemistry for water-repellent, wrinkle-free, FR finishes; sets stenter process"), ["染整工艺", "后整理工艺", "助剂工程师", "功能整理", "定型工艺", "整理技术员"]),
    R("tex-print", b("印花工艺工程师", "Textile Printing Technologist"), "tex-dye", b("把花稿分色制版上机印，控对花精度与色浆手感", "Separates artwork, makes screens, controls registration and paste handfeel"), ["印花工艺", "数码印花", "圆网印花", "平网印花", "印花分色", "印花制版"]),
    R("tex-colorist", b("配色与对色", "Textile Colourist"), "tex-dye", b("按客户色卡打小样对色，出处方并在灯箱下判色差", "Matches to the customer swatch, issues recipes, judges shade in the light box"), ["配色师", "对色员", "调色师", "色房打样", "打小样", "色彩管理"]),
    // 面料与原料研发
    R("tex-fabricrd", b("面料研发工程师", "Fabric Development Engineer"), "tex-fabric", b("选纱线和组织开新面料，做小样送检并跟到大货可织", "Develops new fabrics from yarn and structure, tests them, takes them to bulk"), ["面料研发", "面料开发工程师", "织物开发", "面料工程师", "新面料开发", "布料研发"], { hot: true }),
    R("tex-yarn", b("纱线开发与选纱", "Yarn Developer"), "tex-fabric", b("按面料手感与成本选纱定支数，找纱厂打样比价", "Specs counts and blends to hit handfeel and cost; sources spinner samples"), ["纱线开发", "选纱", "纱线工程师", "原料采购", "棉纺原料", "纱线跟单"]),
    R("tex-trim", b("辅料开发", "Trims Developer"), "tex-fabric", b("开发拉链、纽扣、织带等辅料，选供应商并送检确认", "Develops zips, buttons and tapes; picks suppliers and tests them"), ["辅料开发", "辅料工程师", "辅料采购", "拉链纽扣开发", "织带开发", "辅料跟单"]),
    // 制版与样衣
    R("tex-patternmaker", b("服装制版师", "Apparel Pattern Maker"), "tex-pattern", b("把设计稿打成纸样，改版到样衣上身合体不走形", "Turns sketches into paper patterns and revises until the sample fits"), ["制版师", "打版师", "纸样师", "服装打版", "板房师傅", "样版师", "cad制版"], { hot: true, soc: "51-6092" }),
    R("tex-grading", b("推板与排料", "Grading & Marker Maker"), "tex-pattern", b("按尺码表推全套码数，排唛架把面料利用率算到最省", "Grades the size set and lays markers to squeeze fabric utilisation"), ["推板", "放码", "排料员", "唛架师", "排版员", "cad排料"], { soc: "51-6092" }),
    R("tex-craft", b("工艺员与工艺单", "Sewing Spec Technologist"), "tex-pattern", b("写缝制工艺单，标明针距、缝型与烫工要求给车间执行", "Writes sewing specs: stitch density, seam type, pressing, for the floor"), ["工艺员", "工艺单", "服装工艺", "缝制工艺", "工艺文件", "技术工艺员"]),
    // 生产管理与工业工程
    R("tex-ie", b("车缝工艺与工业工程", "Apparel Industrial Engineer"), "tex-prod", b("测工时拆工序，重排车缝流水线，提高产量与平衡率", "Times operations and rebalances sewing lines to lift output"), ["服装ie", "车缝工艺", "工时测定", "流水线平衡", "ie工程师", "缝制ie"], { soc: "17-2112" }),
    R("tex-cutting", b("裁床与裁剪工艺", "Cutting Room Supervisor"), "tex-prod", b("排铺布层数与裁剪顺序，管住裁片尺寸和色差分扎", "Plans ply counts and cut order; controls panel size and shade bundling"), ["裁床主管", "裁剪主管", "开裁", "裁床", "裁剪工艺", "拉布裁剪"], { soc: "51-6062" }),
    R("tex-merch", b("大货跟单", "Bulk Production Merchandiser"), "tex-prod", b("盯着大货从投产到出货，催面辅料齐套、跟进度和验货节点", "Rides bulk from cut to ship: material readiness, progress, inspection dates"), ["大货跟单", "生产跟单", "跟单员", "车间跟单", "厂内跟单", "订单跟进"]),
    R("tex-prodmgr", b("服装生产管理", "Garment Production Manager"), "tex-prod", b("管车间排产与产能，压交期、盯效率、处理生产异常", "Runs scheduling and capacity; holds dates, chases efficiency, clears jams"), ["生产主管", "车间主任", "生产经理", "缝制车间主管", "生产厂长", "服装生产管理"], { track: "mgmt", soc: "11-3051" }),
    R("tex-qc", b("成衣品质与验货", "Garment QC Inspector"), "tex-prod", b("按客户标准查成衣尺寸做工，出中期与尾期验货报告", "Checks measurements and workmanship; issues mid and final inspection reports"), ["成衣qc", "验货员", "服装qc", "中期验货", "尾期验货", "品质主管"], { soc: "51-9061" }),
    // 检测与品质
    R("tex-eco", b("生态纺织与化学品合规", "Textile Compliance Specialist"), "tex-test", b("盯限用物质清单与生态认证，审供应商化学品和检测报告", "Owns restricted-substance lists and eco certification; audits supplier chemistry"), ["生态纺织", "化学品管理", "限用物质", "环保合规", "纺织认证", "oeko-tex"]),
  ],
};

/* ---- 造纸、包装与印刷 ------------------------------------------------------
   轻化工程（制浆造纸）、包装工程、印刷工程三个专业的对口去向，原目录一个岗位
   都没有。造纸厂在产业园区，印刷与纸箱厂遍布各地工业区，面试多在厂里；包装结构
   与运输包装测试这类岗位品牌方和包装厂都招，线上初面常见。 */
const paperPrint: CatIndustry = {
  id: "paper-print",
  name: b("造纸、包装与印刷", "Paper, Packaging & Printing"),
  sector: "industry",
  gist: b("制浆造纸、纸品瓦楞、包装结构工程与印刷印后", "Pulp and paper, corrugated, packaging engineering, printing and finishing"),
  online: 1,
  mapId: "paper-print",
  foldedInto: "manufacturing",
  families: [
    F("pap-pulp", b("制浆与造纸", "Pulp & Papermaking"), b("从木片废纸到成卷纸张的连续生产", "Chips and recovered paper into paper reels")),
    F("pap-board", b("纸品与瓦楞", "Paper Products & Corrugated"), b("纸品配方研发与瓦楞纸箱成型", "Paper product development and corrugated box making")),
    F("pap-pkg", b("包装结构与工程", "Packaging Engineering"), b("包装结构设计、运输测试与项目落地", "Structure design, transport testing, project delivery")),
    F("pap-print", b("印刷工艺与生产", "Printing"), b("上机印出合格印品的工艺与操作", "Process and press work that yields good sheets")),
    F("pap-post", b("印前与印后", "Prepress & Finishing"), b("制版、色彩管理、模切与装订", "Platemaking, colour, die-cutting, bindery")),
    F("pap-qa", b("品质与材料", "Quality & Materials"), b("印品品质判定与纸张油墨材料", "Print quality calls, paper and ink materials")),
  ],
  roles: [
    // 制浆与造纸
    R("pap-pulping", b("制浆工艺工程师", "Pulping Process Engineer"), "pap-pulp", b("定蒸煮、漂白与洗筛工艺参数，控白度、卡伯值和药耗", "Sets cooking, bleaching and washing parameters; controls brightness, kappa, chemical use"), ["制浆工艺", "制浆工程师", "蒸煮工艺", "漂白工艺", "浆线工艺", "废纸制浆"]),
    R("pap-papermaking", b("造纸工艺工程师", "Papermaking Process Engineer"), "pap-pulp", b("调配浆比与湿部化学，稳住定量、水分和纸机车速", "Tunes furnish and wet-end chemistry to hold basis weight, moisture and speed"), ["造纸工艺", "抄纸工艺", "纸机工艺", "湿部化学", "造纸工程师", "纸厂工艺"]),
    R("pap-coating", b("涂布与加工纸工艺", "Coating & Converting Engineer"), "pap-pulp", b("定涂布配方与刮刀参数，做涂布纸、离型纸这类加工纸", "Sets coating formula and blade settings for coated and release papers"), ["涂布工艺", "加工纸工艺", "涂布工程师", "淋膜工艺", "离型纸工艺", "复合工艺"]),
    // 纸品与瓦楞
    R("pap-paperrd", b("纸品研发工程师", "Paper Product Development Engineer"), "pap-board", b("开发新纸种和生活用纸，调配方做样跟到量产稳定", "Develops new grades and tissue products from formula through stable production"), ["纸品研发", "纸张研发", "新纸种开发", "生活用纸研发", "纸品工程师", "特种纸研发"]),
    R("pap-corrugated", b("瓦楞纸箱工艺工程师", "Corrugated Box Process Engineer"), "pap-board", b("配楞型和纸板组合，定粘合与压线参数保住抗压强度", "Specs flute and board combos; sets glue and creasing to hold box compression"), ["瓦楞工艺", "纸箱工艺", "纸板工艺", "瓦线工艺", "纸箱工程师", "楞型设计"]),
    R("pap-boardsup", b("纸箱厂生产主管", "Corrugated Plant Supervisor"), "pap-board", b("管瓦线和后道机台排产，盯交期、损耗与人员班次", "Runs corrugator and converting scheduling: dates, waste, shifts"), ["纸箱厂主管", "瓦线主管", "纸箱生产管理", "印刷厂生产主管", "车间主任", "生产主管"], { track: "mgmt", soc: "11-3051" }),
    // 包装结构与工程
    R("pap-structure", b("包装结构工程师", "Packaging Structure Engineer"), "pap-pkg", b("画纸盒纸箱的展开刀线和结构，出能上机的刀模图", "Draws carton flat patterns and structures into production-ready die drawings"), ["包装结构设计", "刀线设计", "纸盒结构", "包装结构", "刀版设计", "结构设计师"], { hot: true, soc: "17-2199" }),
    R("pap-transport", b("包装工程师", "Transport Packaging Engineer"), "pap-pkg", b("定运输包装方案，做跌落、振动、堆码测试并出报告", "Specs transport packaging and runs drop, vibration and stacking tests"), ["包装工程师", "运输包装", "包装测试", "跌落测试", "堆码试验", "包装验证"], { hot: true, soc: "17-2199" }),
    R("pap-flexpkg", b("软包装结构与材料工程师", "Flexible Packaging Engineer"), "pap-pkg", b("选膜材做复合结构，定阻隔与热封要求，解决爆袋漏气", "Picks films and laminate structures; sets barrier and seal specs to stop bursts and leaks"), ["软包装工程师", "复合膜结构", "薄膜材料", "阻隔包装", "包装材料工程师", "袋型设计"]),
    R("pap-pkgproj", b("包装打样与项目跟进", "Packaging Project Coordinator"), "pap-pkg", b("接客户需求出打样，跟刀模、印版和量产节点到交货", "Turns customer briefs into samples and chases dies, plates and delivery dates"), ["包装项目", "包装打样", "打样跟进", "包装跟单", "样盒制作", "包装项目工程师"]),
    R("pap-pkgsales", b("包装销售与技术支持", "Packaging Sales Engineer"), "pap-pkg", b("跑客户谈包装方案和价格，带着结构和工艺一起对需求", "Sells packaging solutions, bringing structure and process into the conversation"), ["包装销售", "纸箱销售", "印刷业务", "包装业务员", "包材销售", "技术销售"], { soc: "41-4011" }),
    // 印刷工艺与生产
    R("pap-printproc", b("印刷工艺工程师", "Print Process Engineer"), "pap-print", b("定印刷压力、墨色与套准工艺，处理糊版、重影和干燥不良", "Sets pressure, ink and registration; fixes scumming, ghosting and poor drying"), ["印刷工艺", "印刷工程师", "印刷技术员", "胶印工艺", "印刷制程", "印刷工艺技术员"], { hot: true, soc: "17-2112" }),
    R("pap-flexo", b("柔印与凹印工艺工程师", "Flexo & Gravure Process Engineer"), "pap-print", b("管柔印凹印上机工艺，调网纹辊、刮刀和张力控套色", "Owns flexo and gravure on press: anilox, doctor blade, tension, registration"), ["柔印工艺", "凹印工艺", "柔版印刷", "凹版印刷", "软包装印刷", "轮转印刷"]),
    // 印前与印后
    R("pap-prepress", b("印前制版", "Prepress & Platemaking Technician"), "pap-post", b("处理来稿做分色拼版、出版材，核对出血刀线与文字", "Preps files, separates, imposes and images plates; checks bleed, die line, text"), ["印前制版", "制版员", "拼版", "分色制版", "ctp制版", "印前技术员"], { soc: "51-5111" }),
    R("pap-diecut", b("模切与后道工艺", "Die-cutting & Finishing Engineer"), "pap-post", b("排模切、糊盒与覆膜后道工序，调刀模压力避免爆线", "Plans die-cutting, gluing and lamination; dials in pressure to stop cracking"), ["模切工艺", "后道工艺", "模切机长", "糊盒工艺", "覆膜工艺", "压痕模切"], { soc: "51-5113" }),
    R("pap-color", b("色彩管理与打样", "Colour Management Specialist"), "pap-post", b("做设备特性化和曲线校正，让打样和上机墨色对得上", "Profiles devices and corrects curves so proofs match press"), ["色彩管理", "数码打样", "印刷打样", "校色", "icc曲线", "色彩工程师"]),
    // 品质与材料
    R("pap-printqc", b("印刷品质控制", "Print Quality Controller"), "pap-qa", b("按签样查印品套准墨色，判返工与放行并追不良原因", "Checks sheets against the approved proof, calls rework or release, chases causes"), ["印刷品质", "印刷qc", "印品检验", "品检", "印刷质量管理", "印刷质检"], { soc: "51-9061" }),
    R("pap-ink", b("油墨与材料应用", "Ink & Materials Application Engineer"), "pap-qa", b("选油墨和上光材料做适印性试验，处理附着与耐磨问题", "Picks inks and coatings, runs printability trials, fixes adhesion and rub"), ["油墨应用", "油墨工程师", "上光油", "涂料应用", "油墨技术支持", "印刷材料工程师"], { soc: "17-2131" }),
    R("pap-papertest", b("纸张与纸品检测", "Paper Testing Technician"), "pap-qa", b("测定量、水分、抗压与耐破，判来纸合不合印刷要求", "Tests basis weight, moisture, compression and burst; judges incoming paper"), ["纸张检测", "纸品检测", "抗压试验", "纸张化验", "纸检员", "物理检测"], { soc: "51-9061" }),
  ],
};

/* ---- 家具与轻工制造 --------------------------------------------------------
   家具设计与工程、木材科学与工程、工业设计的对口去向。定制家居这十年把量尺、
   设计、出图拆单做成了一条独立的岗位链，招聘量极大，原目录里一个都没有。
   佛山、成都、青岛、廊坊是主要集群，玩具与文具并入这里，它们的开发流程与家具
   的打样、结构、安全测试是同一套做法。 */
const furniture: CatIndustry = {
  id: "furniture",
  name: b("家具与轻工制造", "Furniture & Light Industry"),
  sector: "industry",
  gist: b("家具与定制家居的设计出图、木作软体涂装与玩具文具开发", "Furniture and fitted-cabinet design, woodworking, upholstery, finishing, toys and stationery"),
  online: 1,
  mapId: "furniture",
  foldedInto: "manufacturing",
  families: [
    F("fur-design", b("家具设计与开发", "Furniture Design"), b("造型、结构、五金与效果图", "Form, structure, hardware, renderings")),
    F("fur-custom", b("定制家居设计与出图", "Custom Cabinetry"), b("量尺、方案、生产图与拆单", "Measuring, schemes, shop drawings, BOM breakdown")),
    F("fur-panel", b("板式与实木工艺", "Panel & Solid Wood"), b("开料封边、榫卯与木工作业", "Cutting, edge-banding, joinery, bench work")),
    F("fur-soft", b("软体家具", "Upholstered Furniture"), b("沙发与床垫的结构、包覆与缝纫", "Sofa and mattress structure, upholstery, sewing")),
    F("fur-finish", b("涂装与表面处理", "Coating & Surfacing"), b("油漆涂装与饰面贴皮", "Wood coating and veneering")),
    F("fur-prod", b("生产与品质", "Production & Quality"), b("打样、排产、现场管理与成品检验", "Sampling, planning, floor management, inspection")),
    F("fur-light", b("玩具与文具", "Toys & Stationery"), b("玩具与文具的设计、结构与安全", "Toy and stationery design, structure, safety")),
  ],
  roles: [
    // 家具设计与开发
    R("fur-designer", b("家具设计师", "Furniture Designer"), "fur-design", b("画家具造型与尺寸方案，选材定工艺并出施工图", "Draws form and dimensions, picks materials and process, issues drawings"), ["家具设计", "家具产品设计", "家具设计师", "家具造型设计", "软装家具设计", "家具开发设计"], { hot: true, soc: "27-1021" }),
    R("fur-structure", b("家具结构工程师", "Furniture Structural Engineer"), "fur-design", b("把设计稿拆成可加工的板件与连接结构，出尺寸和孔位", "Breaks a design into machinable panels and joints with sizes and hole positions"), ["家具结构", "家具结构设计", "家具工程师", "板件结构", "家具研发工程师", "家具结构工程师"]),
    R("fur-render", b("家居效果图设计师", "Home Rendering Designer"), "fur-design", b("按方案建模贴材质渲效果图，让客户看到装完的样子", "Models, textures and renders so the customer sees the finished room"), ["效果图设计师", "家居渲染", "三维效果图", "酷家乐设计", "3dmax效果图", "全屋效果图"]),
    R("fur-hardware", b("五金配件开发", "Furniture Hardware Developer"), "fur-design", b("开发铰链滑轨与连接件，做开合寿命试验并谈供应商", "Develops hinges, slides and connectors; runs cycle tests, works suppliers"), ["五金开发", "家具五金", "铰链开发", "滑轨开发", "五金配件工程师", "五金采购开发"]),
    // 定制家居设计与出图
    R("fur-custom", b("定制家居设计师", "Custom Cabinetry Designer"), "fur-custom", b("上门量尺出全屋柜体方案，报价、改图并跟到安装", "Measures on site, designs the full cabinet scheme, quotes, revises, follows to install"), ["定制家居设计师", "全屋定制设计师", "橱柜设计师", "衣柜设计师", "定制设计师", "家居顾问"], { hot: true }),
    R("fur-split", b("家居出图与拆单", "Cabinet Drafting & BOM Breakdown"), "fur-custom", b("把设计方案拆成板件清单和开料单，下到工厂生产", "Turns a design into panel lists and cutting orders for the factory"), ["拆单", "拆单员", "拆单设计师", "下单员", "生产图纸", "圆方拆单", "出图拆单"], { soc: "17-3013" }),
    R("fur-measure", b("量尺设计师", "On-site Measuring Designer"), "fur-custom", b("现场量墙体尺寸和水电位，出复尺图给设计和生产", "Measures walls and utilities on site and issues the verified drawing"), ["量尺", "量尺员", "复尺", "上门测量", "量尺设计师", "测量设计师"]),
    // 板式与实木工艺
    R("fur-panelproc", b("板式家具工艺工程师", "Panel Furniture Process Engineer"), "fur-panel", b("定开料排孔与封边参数，把板材利用率和封边质量做上去", "Sets cutting, drilling and edge-banding parameters to lift yield and edge quality"), ["板式家具工艺", "开料工艺", "封边工艺", "板式工艺", "数控开料", "排孔工艺"], { soc: "17-2112" }),
    R("fur-solid", b("实木工艺工程师", "Solid Wood Process Engineer"), "fur-panel", b("管木材烘干含水率与榫接工艺，防开裂变形和拼板脱胶", "Controls kiln moisture and joinery to prevent cracking, warping, glue failure"), ["实木工艺", "实木家具工艺", "榫卯工艺", "木材烘干", "拼板工艺", "实木技术员"]),
    // 软体家具
    R("fur-sofa", b("软体家具工艺", "Upholstered Furniture Process Engineer"), "fur-soft", b("定沙发骨架与海绵配置，做打样把坐感和线条定下来", "Specs frame and foam, builds prototypes, locks in seat feel and line"), ["沙发工艺", "软体工艺", "沙发打样", "沙发结构", "软体家具工程师", "沙发研发"]),
    R("fur-mattress", b("床垫工艺工程师", "Mattress Process Engineer"), "fur-soft", b("配弹簧与舒适层材料，测硬度支撑做出稳定的床垫结构", "Matches springs to comfort layers, tests firmness and support"), ["床垫工艺", "床垫研发", "弹簧床垫", "乳胶床垫", "床网工艺", "床垫工程师"]),
    R("fur-upholster", b("包覆与缝纫工艺", "Upholstery Sewing Technician"), "fur-soft", b("排裁皮裁布与缝纫工序，教会车工把面料绷平不起皱", "Plans cutting and sewing, coaches sewers to pull covers flat"), ["包覆工艺", "裁皮", "软体缝纫", "沙发缝纫", "绷布", "皮壳工艺"], { soc: "51-6093" }),
    // 涂装与表面处理
    R("fur-coating", b("涂装工艺工程师", "Wood Coating Process Engineer"), "fur-finish", b("定底漆面漆和固化工艺，解决颗粒、橘皮与色差问题", "Sets primer, topcoat and curing; fixes dust nibs, orange peel, shade drift"), ["涂装工艺", "油漆工艺", "木器漆工艺", "uv涂装", "喷涂工艺", "涂装工程师"]),
    R("fur-veneer", b("饰面与贴皮工艺", "Veneering Process Technician"), "fur-finish", b("排木皮拼花与贴面压合工艺，防起泡、开胶和纹路错位", "Plans veneer matching and pressing to avoid bubbles, delamination, grain mismatch"), ["贴皮工艺", "饰面工艺", "木皮拼花", "覆膜工艺", "贴纸工艺", "热压贴面"], { soc: "51-7021" }),
    // 生产与品质
    R("fur-plan", b("家具生产计划与排产", "Furniture Production Planner"), "fur-prod", b("按订单排生产顺序备板材五金，盯齐套率和交期", "Sequences orders, readies panels and hardware, watches kit completeness and dates"), ["生产计划", "pmc", "排产", "物控计划", "生产调度", "计划员"], { soc: "43-5061" }),
    R("fur-prodmgr", b("家具生产管理", "Furniture Production Manager"), "fur-prod", b("管车间人机料排班与产能，压交期、控损耗、处理返工", "Runs people, machines and material; holds dates, cuts waste, clears rework"), ["生产主管", "车间主任", "生产经理", "家具厂厂长", "家具生产管理", "生产总监"], { track: "mgmt", soc: "11-3051" }),
    // 玩具与文具
    R("fur-toy", b("玩具设计与安全", "Toy Designer & Safety"), "fur-light", b("画玩具造型和玩法，按小零件与化学限值做安全设计", "Designs form and play, engineering out small-parts and chemical risks"), ["玩具设计", "玩具设计师", "玩具开发", "玩具安全", "玩具安全工程师", "en71"], { soc: "27-1021" }),
    R("fur-toyeng", b("玩具结构工程师", "Toy Structural Engineer"), "fur-light", b("把玩具造型拆成可开模的结构，配电机齿轮做手板验证", "Turns toy forms into moldable structures, drives and gears, verified on prototypes"), ["玩具结构", "玩具结构工程师", "玩具工程师", "玩具产品工程师", "玩具模具结构", "玩具手板"]),
    R("fur-stationery", b("文具产品开发", "Stationery Product Developer"), "fur-light", b("做笔类本册等文具的选材与结构开发，跟打样到量产", "Develops pens and paper goods from material and structure through to production"), ["文具开发", "文具产品开发", "文具设计", "文创产品开发", "书写工具开发", "办公用品开发"]),
  ],
};

export const NEW_INDUSTRIES_LIGHTIND: CatIndustry[] = [tooling, textile, paperPrint, furniture];
