import type { Industry } from "./atlas";

export const construction: Industry = {
  id: "construction",
  name: { zh: "建筑工程", en: "Construction" },
  archetype: "pipeline",
  tagline: {
    zh: "设计、结构、机电几条线并行出图，各工种在现场汇聚成一栋建筑，验收不合格打回整改。",
    en: "Design, structural and MEP lanes draw in parallel; trades converge on site into a building; failed inspection loops back.",
  },
  frame: "BLS SOC · O*NET DWA · SIPOC",
  scope: { kind: "industry", note: { zh: "行业全景：一个建设项目的通例并行线", en: "Industry-wide: a construction project's parallel lines" } },
  slots: [
    { id: "design", label: { zh: "建筑设计", en: "Architecture" } },
    { id: "structure", label: { zh: "结构工程", en: "Structural" } },
    { id: "mep", label: { zh: "机电", en: "MEP" }, note: { zh: "暖通给排水与电气", en: "Mechanical, electrical, plumbing" } },
    { id: "trades", label: { zh: "各工种", en: "Trades" }, note: { zh: "电工，管道工，钢结构工等", en: "Electricians, plumbers, ironworkers" } },
    { id: "build", label: { zh: "总承包统筹", en: "Build" }, note: { zh: "总承包协调各线交付", en: "GC conducts all lanes to delivery" } },
    { id: "qa", label: { zh: "质量与验收", en: "QA" } },
  ],
  roles: [
    {
      id: "cn-architect", name: { zh: "建筑师", en: "Architect" }, title: "Architect", soc: "17-1011", slot: "design", tier: "senior", conf: "high",
      turns: { zh: "把业主需求和场地条件转成能落地的施工图", en: "Turns owner needs and the site into buildable drawings" },
      interview: {
        screens: { zh: "能不能在规范和造价内把功能做出来", en: "Can they design within code and budget" },
        asks: [
          { zh: "讲一次你为控制造价改动方案", en: "A time you revised a design to hit budget" },
          { zh: "规范和业主想法冲突时你怎么办", en: "When code conflicts with the client's wish" },
        ],
        insider: { zh: "强的人图纸能落地，弱的人只顾效果图", en: "Strong ones draw what can be built, not just renderings" },
        followups: [{ zh: "业主中途改需求你怎么控制变更", en: "How you control mid-project scope changes" }],
      },
    },
    {
      id: "cn-struct", name: { zh: "结构工程师", en: "Structural Engineer" }, title: "Structural Engineer", soc: "17-2051", slot: "structure", tier: "senior", conf: "high",
      turns: { zh: "算清受力，出结构施工图和计算书", en: "Sizes the structure, issues drawings and load calcs" },
      interview: {
        screens: { zh: "能不能把安全和用钢量一起算明白", en: "Can they balance safety against material cost" },
        asks: [{ zh: "你怎么校核一个关键节点", en: "How do you check a critical connection" }],
        insider: { zh: "强的人清楚每根梁为什么这么大", en: "Strong ones know why every beam is sized as it is" },
      },
    },
    {
      id: "cn-mep", name: { zh: "机电工程师", en: "MEP Engineer" }, title: "Mechanical Engineer", soc: "17-2141", slot: "mep", tier: "mid", conf: "high",
      turns: { zh: "设计暖通给排水，把管线排开不打架", en: "Designs HVAC and piping, routes without clashes" },
      interview: {
        screens: { zh: "能不能在有限层高里把管线排开", en: "Can they fit systems into tight ceilings" },
        asks: [{ zh: "管线和结构梁冲突你怎么协调", en: "How do you resolve a pipe and beam clash" }],
        insider: { zh: "强的人提前做管综，弱的人现场才发现打架", en: "Strong ones clash-detect early, not on site" },
      },
    },
    {
      id: "cn-elec-eng", name: { zh: "电气工程师", en: "Electrical Engineer" }, title: "Electrical Engineer", soc: "17-2071", slot: "mep", tier: "mid", conf: "high",
      turns: { zh: "按负荷设计供配电和照明系统", en: "Designs power distribution and lighting to the load" },
      interview: {
        screens: { zh: "能不能按负荷把配电做对做安全", en: "Can they size distribution to the load, safely" },
        asks: [{ zh: "你怎么估算一栋楼的用电负荷", en: "How do you estimate a building's electrical load" }],
        insider: { zh: "强的人留足冗余又不浪费", en: "Strong ones leave margin without over-spec" },
      },
    },
    {
      id: "cn-electrician", name: { zh: "电工", en: "Electrician" }, title: "Electrician", soc: "47-2111", slot: "trades", tier: "mid", conf: "high",
      turns: { zh: "照图纸敷设线路，安装配电箱", en: "Runs conduit and wiring to the drawings" },
      interview: {
        screens: { zh: "能不能照图施工又吃透规范", en: "Can they build to code from the drawings" },
        asks: [{ zh: "图纸和现场对不上你怎么处理", en: "What if the drawing doesn't match the site" }],
        insider: { zh: "强的人发现图纸问题会提资料询问，弱的人硬装", en: "Strong ones raise an RFI, weak ones just install" },
      },
    },
    {
      id: "cn-plumber", name: { zh: "管道工", en: "Plumber" }, title: "Plumber", soc: "47-2152", slot: "trades", tier: "mid", conf: "high",
      turns: { zh: "安装给排水和消防管道", en: "Installs water, drain and fire piping" },
      interview: {
        screens: { zh: "能不能装完一次通过打压试验", en: "Can they pass the pressure test first try" },
        asks: [{ zh: "你怎么排查一处渗漏", en: "How do you track down a leak" }],
        insider: { zh: "强的人装前就想好检修口和坡度", en: "Strong ones plan access and slope before installing" },
      },
    },
    {
      id: "cn-ironworker", name: { zh: "钢结构工", en: "Structural Iron and Steel Worker" }, title: "Structural Iron and Steel Worker", soc: "47-2221", slot: "trades", tier: "mid", conf: "high",
      turns: { zh: "吊装拼接钢梁钢柱，成型框架", en: "Raises and joins steel beams and columns into a frame" },
      interview: {
        screens: { zh: "能不能安全高效地吊装就位", en: "Can they rig and place safely and fast" },
        asks: [{ zh: "高空作业你怎么保证安全", en: "How do you stay safe working at height" }],
        insider: { zh: "强的人焊缝一次合格，弱的人反复返工", en: "Strong ones weld right the first time" },
      },
    },
    {
      id: "cn-pm", name: { zh: "项目经理", en: "Construction Manager" }, title: "Construction Manager", soc: "11-9021", slot: "build", tier: "senior", conf: "high",
      turns: { zh: "统筹各专业和分包，管进度、成本、质量", en: "Conducts all trades, owns schedule, cost, quality" },
      interview: {
        screens: { zh: "能不能在工期、成本、质量间做取舍", en: "Can they trade schedule, cost, quality" },
        asks: [
          { zh: "讲一次工期紧张你怎么排优先级", en: "A time you re-prioritized under deadline" },
          { zh: "分包之间扯皮你怎么裁定", en: "How you settle a dispute between subcontractors" },
        ],
        insider: { zh: "强的人有清晰的优先级判据", en: "Strong ones have a clear prioritization rule" },
        followups: [{ zh: "预算超支时你先砍什么", en: "What you cut first when over budget" }],
      },
    },
    {
      id: "cn-foreman", name: { zh: "施工工长", en: "Construction Foreman" }, title: "First-Line Supervisor", soc: "47-1011", slot: "build", tier: "mid", conf: "high",
      turns: { zh: "把图纸和计划落到每天的班组作业", en: "Turns drawings and plans into daily crew work" },
      interview: {
        screens: { zh: "能不能带着班组按图按期干完", en: "Can they drive crews to hit the plan" },
        asks: [{ zh: "材料没到位你怎么调整当天计划", en: "How you replan the day when material is late" }],
        insider: { zh: "强的人提前一天就备好料和人", en: "Strong ones stage crew and material a day ahead" },
      },
    },
    {
      id: "cn-inspector", name: { zh: "建筑质量检查员", en: "Building Inspector" }, title: "Construction and Building Inspector", soc: "47-4011", slot: "qa", tier: "mid", conf: "high",
      turns: { zh: "对照规范验收，不合格打回整改", en: "Inspects against code, bounces defects back" },
      interview: {
        screens: { zh: "能不能按规范判合格与不合格", en: "Can they judge pass or fail against code" },
        asks: [{ zh: "你怎么决定哪些部位重点查", en: "How do you decide what to inspect closely" }],
        insider: { zh: "强的人按风险排查验收顺序", en: "Strong ones inspect by risk" },
        followups: [{ zh: "整改后你怎么复验", en: "How you re-inspect after rework" }],
      },
    },
  ],
  handoffs: [
    { from: "cn-architect", to: "cn-pm", gives: { zh: "建筑施工图与技术规格书", en: "Architectural drawings and specs" }, src: "ONET", conf: "high" },
    { from: "cn-struct", to: "cn-pm", gives: { zh: "结构施工图与受力计算书", en: "Structural drawings and load calcs" }, src: "ONET", conf: "high" },
    { from: "cn-mep", to: "cn-pm", gives: { zh: "暖通与给排水施工图", en: "HVAC and plumbing drawings" }, src: "SIPOC", conf: "medium" },
    { from: "cn-elec-eng", to: "cn-pm", gives: { zh: "供配电与照明施工图", en: "Power and lighting drawings" }, src: "SIPOC", conf: "medium" },
    { from: "cn-pm", to: "cn-foreman", gives: { zh: "协调后的施工图与进度计划", en: "Coordinated drawings and schedule" }, src: "SIPOC", conf: "medium" },
    { from: "cn-ironworker", to: "cn-foreman", gives: { zh: "吊装完成的钢结构框架", en: "Erected steel frame" }, src: "ONET", conf: "medium" },
    { from: "cn-electrician", to: "cn-foreman", gives: { zh: "敷设完成的电气系统", en: "Installed electrical systems" }, src: "SIPOC", conf: "medium" },
    { from: "cn-plumber", to: "cn-foreman", gives: { zh: "安装完成的管道系统", en: "Installed piping systems" }, src: "SIPOC", conf: "medium" },
    { from: "cn-foreman", to: "cn-inspector", gives: { zh: "报验的分项工程", en: "Work packages submitted for inspection" }, src: "SIPOC", conf: "medium" },
    { from: "cn-inspector", to: "OUT", gives: { zh: "验收合格交付的建筑", en: "Accepted, handed-over building" }, src: "ONET", conf: "high" },
    { from: "cn-inspector", to: "cn-electrician", gives: { zh: "验收不合格的整改单，打回返工", en: "Punch list, loop back to rework" }, src: "ONET", conf: "high", loop: true },
  ],
  hub: "cn-pm",
  keystone: { zh: "竣工交付的建筑", en: "A finished, handed-over building" },
  mobility: [
    { from: "cn-electrician", to: "cn-foreman", note: { zh: "技工带出经验后晋升工长", en: "Skilled trade to foreman" } },
    { from: "cn-foreman", to: "cn-pm", note: { zh: "工长积累管理经验后转项目经理", en: "Foreman to construction manager" } },
    { from: "cn-struct", to: "cn-pm", note: { zh: "结构工程师转做项目管理", en: "Engineer to construction manager" } },
  ],
};

export const automotive: Industry = {
  id: "automotive",
  name: { zh: "汽车整车制造", en: "Automotive manufacturing" },
  archetype: "pipeline",
  tagline: {
    zh: "车身、动力、底盘、电子电气、内饰几条线并行，在总装线汇聚成整车，质检缺陷或召回打回返修。",
    en: "Body, powertrain, chassis, electronics and interior run in parallel, converge on the final line into a vehicle; QA loops defects back.",
  },
  frame: "BLS SOC · O*NET DWA · APQC PCF",
  scope: { kind: "industry", note: { zh: "行业全景：整车从并行子系统到总装量产的通例", en: "Industry-wide: subsystems-to-final-assembly as the norm" } },
  slots: [
    { id: "body", label: { zh: "车身", en: "Body" } },
    { id: "powertrain", label: { zh: "动力总成", en: "Powertrain" } },
    { id: "chassis", label: { zh: "底盘", en: "Chassis" } },
    { id: "electrical", label: { zh: "电子电气与软件", en: "Electronics and software" } },
    { id: "interior", label: { zh: "内饰", en: "Interior" } },
    { id: "build", label: { zh: "总装集成", en: "Final assembly" }, note: { zh: "总装线汇聚各系统成整车", en: "Final line mates all subsystems" } },
    { id: "qa", label: { zh: "整车质量与召回", en: "Quality and recall" } },
  ],
  roles: [
    {
      id: "au-body", name: { zh: "车身工程师", en: "Body Engineer" }, title: "Mechanical Engineer (Automotive)", soc: "17-2141", slot: "body", tier: "senior", conf: "high",
      turns: { zh: "设计车身结构，兼顾刚度、重量和碰撞", en: "Designs the body for stiffness, weight, crash" },
      interview: {
        screens: { zh: "能不能在轻量化和安全间平衡", en: "Can they balance weight against safety" },
        asks: [{ zh: "你怎么在减重的同时守住碰撞性能", en: "How do you cut weight without losing crash performance" }],
        insider: { zh: "强的人为可制造性设计，弱的人只画三维", en: "Strong ones design for manufacturability, not just CAD" },
      },
    },
    {
      id: "au-powertrain", name: { zh: "动力总成工程师", en: "Powertrain Engineer" }, title: "Mechanical Engineer (Automotive)", soc: "17-2141", slot: "powertrain", tier: "senior", conf: "high",
      turns: { zh: "设计标定发动机或电驱，达成动力和能耗", en: "Designs and calibrates the engine or e-drive" },
      interview: {
        screens: { zh: "能不能兼顾性能、能耗和排放", en: "Can they balance power, efficiency, emissions" },
        asks: [{ zh: "你怎么权衡动力和能耗的标定", en: "How do you trade power against efficiency in calibration" }],
        insider: { zh: "强的人拿数据说话，弱的人凭手感", en: "Strong ones tune by data, not by feel" },
      },
    },
    {
      id: "au-chassis", name: { zh: "底盘工程师", en: "Chassis Engineer" }, title: "Automotive Engineer", soc: "17-2141", slot: "chassis", tier: "mid", conf: "high",
      turns: { zh: "设计悬架转向制动，调操控与舒适", en: "Designs suspension, steering, brakes; tunes ride and handling" },
      interview: {
        screens: { zh: "能不能把操控和舒适一起调好", en: "Can they balance handling and comfort" },
        asks: [{ zh: "操控和舒适冲突时你怎么取舍", en: "How do you trade handling against comfort" }],
        insider: { zh: "强的人既读主观感受也读客观数据", en: "Strong ones read both subjective feel and data" },
      },
    },
    {
      id: "au-ee", name: { zh: "电子电气工程师", en: "Electrical Engineer" }, title: "Electrical Engineer", soc: "17-2071", slot: "electrical", tier: "mid", conf: "high",
      turns: { zh: "设计整车电气架构、线束和电控", en: "Designs the vehicle electrical architecture, harness, ECUs" },
      interview: {
        screens: { zh: "能不能理清整车的电气架构", en: "Can they own the whole vehicle electrical architecture" },
        asks: [{ zh: "一个功能跨多个电控单元你怎么分配", en: "How you partition a function across ECUs" }],
        insider: { zh: "强的人先想诊断和故障安全", en: "Strong ones design for diagnostics and fail-safe first" },
      },
    },
    {
      id: "au-software", name: { zh: "智能驾驶软件工程师", en: "ADAS Software Engineer" }, title: "Software Developer", soc: "15-1252", slot: "electrical", tier: "mid", conf: "medium", emerging: true,
      turns: { zh: "开发车载与辅助驾驶软件，做传感器融合", en: "Builds vehicle and ADAS software, fuses sensors" },
      interview: {
        screens: { zh: "能不能写出符合功能安全的车载软件", en: "Can they write functionally safe vehicle code" },
        asks: [{ zh: "你怎么给一个辅助驾驶功能划安全边界", en: "How you bound an ADAS feature's safety envelope" }],
        insider: { zh: "强的人先想失效工况，弱的人只求功能跑通", en: "Strong ones design for failure modes, not a one-off demo" },
        followups: [{ zh: "多个传感器给出矛盾信号你怎么决策", en: "How you decide when sensors disagree" }],
      },
    },
    {
      id: "au-interior", name: { zh: "内饰工程师", en: "Interior Engineer" }, title: "Mechanical Engineer (Automotive)", soc: "17-2141", slot: "interior", tier: "mid", conf: "medium",
      turns: { zh: "设计内饰，把感知质量和成本平衡好", en: "Designs the interior for perceived quality and cost" },
      interview: {
        screens: { zh: "能不能用有限成本做出高级感", en: "Can they hit perceived quality on a budget" },
        asks: [{ zh: "你怎么控制内饰的异响和间隙", en: "How you control rattles and panel gaps" }],
        insider: { zh: "强的人抠公差和触感，弱的人只看效果图", en: "Strong ones sweat tolerances and touch, not just renders" },
      },
    },
    {
      id: "au-ie", name: { zh: "工业工程师", en: "Industrial Engineer" }, title: "Industrial Engineer", soc: "17-2112", slot: "build", tier: "mid", conf: "high",
      turns: { zh: "设计产线和节拍，平衡工位提效率", en: "Designs the line and takt, balances stations" },
      interview: {
        screens: { zh: "能不能把产线节拍和工位平衡算清", en: "Can they balance the line to takt" },
        asks: [{ zh: "一个工位是瓶颈你怎么优化", en: "How you break a bottleneck station" }],
        insider: { zh: "强的人用数据找瓶颈，弱的人拍脑袋", en: "Strong ones find bottlenecks with data" },
      },
    },
    {
      id: "au-assembler", name: { zh: "总装装配工", en: "Team Assembler" }, title: "Team Assembler", soc: "51-2092", slot: "build", tier: "junior", conf: "high",
      turns: { zh: "按工艺在节拍内装配零部件", en: "Assembles parts to spec within takt" },
      interview: {
        screens: { zh: "能不能在节拍内保证一致的装配质量", en: "Can they hold quality at takt" },
        asks: [{ zh: "一个零件装不上你怎么处理", en: "What do you do when a part won't fit" }],
        insider: { zh: "强的人发现异常会拉安灯，弱的人硬装", en: "Strong ones pull the andon, weak ones force it" },
      },
    },
    {
      id: "au-supervisor", name: { zh: "一线生产主管", en: "Production Supervisor" }, title: "First-Line Supervisor", soc: "51-1011", slot: "build", tier: "mid", conf: "high",
      turns: { zh: "带线保节拍、保质量、保安全", en: "Runs the line for takt, quality, safety" },
      interview: {
        screens: { zh: "能不能带一条线稳定达产", en: "Can they keep a line hitting rate" },
        asks: [{ zh: "产线突然停线你怎么处理", en: "How you handle a sudden line stop" }],
        insider: { zh: "强的人先稳住节拍再查根因", en: "Strong ones stabilize rate, then root-cause" },
      },
    },
    {
      id: "au-pm", name: { zh: "生产经理", en: "Production Manager" }, title: "Industrial Production Manager", soc: "11-3051", slot: "build", tier: "senior", conf: "high",
      turns: { zh: "统筹产线资源，达成成本、质量、产量", en: "Marshals the plant to cost, quality, volume" },
      interview: {
        screens: { zh: "能不能在成本、质量、产量间做取舍", en: "Can they trade cost, quality, volume" },
        asks: [{ zh: "产量和质量冲突时你怎么定", en: "How you decide when volume fights quality" }],
        insider: { zh: "强的人有清晰的优先级和数据支撑", en: "Strong ones prioritize with data" },
        followups: [{ zh: "供应链断供你怎么保产量", en: "How you protect volume when supply breaks" }],
      },
    },
    {
      id: "au-inspector", name: { zh: "整车质量检验员", en: "Quality Inspector" }, title: "Inspector, Tester", soc: "51-9061", slot: "qa", tier: "mid", conf: "high",
      turns: { zh: "按标准检验整车，缺陷或召回打回返修", en: "Inspects vehicles, bounces defects and recalls back" },
      interview: {
        screens: { zh: "能不能按标准判缺陷等级", en: "Can they grade defects to standard" },
        asks: [{ zh: "你怎么决定一个缺陷是否放行", en: "How you decide whether a defect ships" }],
        insider: { zh: "强的人按风险和法规判放行", en: "Strong ones judge release by risk and regulation" },
        followups: [{ zh: "发现批量缺陷你怎么处理", en: "What you do on a systemic defect" }],
      },
    },
  ],
  handoffs: [
    { from: "au-software", to: "au-ee", gives: { zh: "刷写验证的车载软件与辅助驾驶功能", en: "Flashed, validated vehicle software and ADAS" }, src: "JD", conf: "medium" },
    { from: "au-body", to: "au-assembler", gives: { zh: "焊装喷漆完成的车身", en: "Welded, painted body" }, src: "SIPOC", conf: "medium" },
    { from: "au-powertrain", to: "au-assembler", gives: { zh: "装配测试合格的动力总成", en: "Assembled, tested powertrain" }, src: "SIPOC", conf: "medium" },
    { from: "au-chassis", to: "au-assembler", gives: { zh: "底盘与悬架模块", en: "Chassis and suspension module" }, src: "SIPOC", conf: "medium" },
    { from: "au-ee", to: "au-assembler", gives: { zh: "线束与电控总成", en: "Wiring harness and ECUs" }, src: "SIPOC", conf: "medium" },
    { from: "au-interior", to: "au-assembler", gives: { zh: "内饰总成", en: "Interior module" }, src: "SIPOC", conf: "medium" },
    { from: "au-ie", to: "au-supervisor", gives: { zh: "节拍与标准作业指导书", en: "Takt and standardized work instructions" }, src: "ONET", conf: "medium" },
    { from: "au-pm", to: "au-supervisor", gives: { zh: "生产计划与产能资源", en: "Production plan and capacity" }, src: "APQC", conf: "medium" },
    { from: "au-supervisor", to: "au-assembler", gives: { zh: "班组排产与作业指令", en: "Line schedule and work orders" }, src: "ONET", conf: "medium" },
    { from: "au-assembler", to: "au-inspector", gives: { zh: "总装下线的整车", en: "Vehicle off the assembly line" }, src: "SIPOC", conf: "high" },
    { from: "au-inspector", to: "OUT", gives: { zh: "检验合格交付的整车", en: "Accepted vehicle, delivered" }, src: "ONET", conf: "high" },
    { from: "au-inspector", to: "au-body", gives: { zh: "质量缺陷与召回，打回返修", en: "Defect or recall, loop back to rework" }, src: "ONET", conf: "high", loop: true },
  ],
  hub: "au-pm",
  keystone: { zh: "下线交付的整车", en: "A finished vehicle" },
  mobility: [
    { from: "au-assembler", to: "au-supervisor", note: { zh: "装配工晋升一线主管", en: "Assembler to line supervisor" } },
    { from: "au-supervisor", to: "au-pm", note: { zh: "主管转做生产经理", en: "Supervisor to production manager" } },
    { from: "au-ie", to: "au-pm", note: { zh: "工业工程师转生产管理", en: "Industrial engineer to production manager" } },
  ],
};
