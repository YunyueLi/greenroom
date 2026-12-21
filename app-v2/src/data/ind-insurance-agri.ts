import type { Industry } from "./atlas";

export const insurance: Industry = {
  id: "insurance",
  name: { zh: "保险", en: "Insurance" },
  archetype: "chain",
  tagline: { zh: "风险沿一条链定价、承保、出单、分销、赔付，损失数据再回流定价。", en: "Risk flows down one chain to price, underwrite, issue, distribute, and pay, then loss data loops back to pricing." },
  frame: "APQC PCF · O*NET · SIPOC",
  scope: { kind: "industry", note: { zh: "行业全景：保险公司的通例保单生命周期", en: "Industry-wide: the generic policy lifecycle" } },
  slots: [
    { id: "pricing", label: { zh: "精算定价", en: "Actuarial pricing" }, note: { zh: "把风险定成价格", en: "Price the risk" } },
    { id: "underwriting", label: { zh: "核保", en: "Underwriting" }, note: { zh: "决定接不接这份风险", en: "Decide whether to take the risk" } },
    { id: "policy", label: { zh: "保单签发与管理", en: "Policy issuance and admin" }, note: { zh: "出单与保全", en: "Issue and service policies" } },
    { id: "distribution", label: { zh: "分销", en: "Distribution" }, note: { zh: "把保障卖出去，接出险报案", en: "Sell cover and take first notice of loss" } },
    { id: "claims", label: { zh: "理赔", en: "Claims" }, note: { zh: "出险后核定与赔付", en: "Assess and pay losses" } },
  ],
  roles: [
    { id: "ins-actuary", name: { zh: "精算师", en: "Actuary" }, title: "Actuary", soc: "15-2011", slot: "pricing", tier: "senior",
      turns: { zh: "把历史损失数据变成费率", en: "Turn loss history into rates" }, conf: "high",
      interview: {
        screens: { zh: "能不能用数据把风险定成收得住的价", en: "Can price risk into a chargeable premium from data" },
        asks: [
          { zh: "讲一次你怎么给一个新险种定价", en: "Walk through pricing a new product line" },
          { zh: "损失率恶化时你先动哪个假设", en: "When loss ratios worsen, which assumption do you revisit first" },
        ],
        insider: { zh: "强的人先质疑数据可信度和赔付趋势，再谈模型", en: "Strong ones question data credibility and loss trends before models" },
        followups: [{ zh: "费率提一档，续保流失和利润各变多少", en: "Raise rates a notch, how do retention and profit move" }],
      } },
    { id: "ins-data-sci", name: { zh: "定价数据科学家", en: "Pricing Data Scientist" }, title: "Data Scientist", soc: "15-2051", slot: "pricing", tier: "mid",
      turns: { zh: "用模型找出定价没抓到的风险信号", en: "Model risk signals that pricing misses" }, conf: "medium",
      interview: {
        screens: { zh: "模型能不能落成可报批的费率因子", en: "Whether a model becomes a filable rating factor" },
        asks: [
          { zh: "你怎么向精算师解释一个黑盒特征", en: "How do you justify a black-box feature to an actuary" },
          { zh: "哪个变量看着强其实是监管禁用的代理变量", en: "Which strong variable is really a banned proxy" },
        ],
        insider: { zh: "强的人清楚合规红线，不做上不了线的模型", en: "Strong ones know the compliance lines and skip models that cannot ship" },
      } },
    { id: "ins-underwriter", name: { zh: "核保员", en: "Insurance Underwriter" }, title: "Insurance Underwriter", soc: "13-2053", slot: "underwriting", tier: "mid",
      turns: { zh: "按规则决定这单接不接、要不要加费", en: "Decide accept, decline, or load per the rules" }, conf: "high",
      interview: {
        screens: { zh: "能不能在指引之外识别真实风险", en: "Can spot real risk beyond the guidelines" },
        asks: [
          { zh: "讲一个你拒保或加费的判断", en: "A case where you declined or rated up" },
          { zh: "指引说通过但你觉得有问题，怎么办", en: "The guidelines say approve but you sense trouble, then what" },
        ],
        insider: { zh: "强的人分得清可接受的风险和逆选择", en: "Strong ones separate acceptable risk from adverse selection" },
        followups: [{ zh: "这单加费两成，代理人一定不满，你怎么谈", en: "Load 20 percent and the agent pushes back, how do you handle it" }],
      } },
    { id: "ins-compliance", name: { zh: "合规官", en: "Compliance Officer" }, title: "Compliance Officer", soc: "13-1041", slot: "underwriting", tier: "senior", support: true, band: "back",
      turns: { zh: "把监管要求译成公司能执行的规则", en: "Translate regulation into rules the firm can run" }, conf: "medium",
      interview: {
        screens: { zh: "能不能在合规和业务之间找到可行线", en: "Can find a workable line between compliance and business" },
        asks: [
          { zh: "一个定价因子涉嫌歧视，你怎么判", en: "A rating factor risks being discriminatory, how do you rule" },
        ],
        insider: { zh: "强的人给得出替代方案，不是只说不行", en: "Strong ones offer an alternative rather than only a refusal" },
      } },
    { id: "ins-policy-clerk", name: { zh: "保单处理文员", en: "Policy Processing Clerk" }, title: "Insurance Claims and Policy Processing Clerk", soc: "43-9041", slot: "policy", tier: "junior",
      turns: { zh: "把核保结论落成正式保单", en: "Turn approvals into issued policies" }, conf: "high",
      interview: {
        screens: { zh: "录入和批改能不能零差错", en: "Can process issuance and endorsements error-free" },
        asks: [
          { zh: "发现保单信息和申请对不上，你怎么处理", en: "You find policy data conflicts with the application, what next" },
        ],
        insider: { zh: "强的人在出单前就查出矛盾，不留到理赔", en: "Strong ones catch conflicts before issuance, not at claim time" },
      } },
    { id: "ins-csr", name: { zh: "保单客服", en: "Customer Service Representative" }, title: "Customer Service Representative", soc: "43-4051", slot: "policy", tier: "junior",
      turns: { zh: "把客户的疑问和变更接进系统", en: "Route client questions and changes into the system" }, conf: "medium",
      interview: {
        screens: { zh: "能不能讲清条款又安抚情绪", en: "Can explain the terms and calm the client" },
        asks: [
          { zh: "客户说保的和当初卖的不一样，你怎么回应", en: "The client says coverage differs from what was sold, your response" },
        ],
        insider: { zh: "强的人分得清哪些投诉是理赔隐患的前兆", en: "Strong ones spot which complaints foreshadow claim trouble" },
      } },
    { id: "ins-agent", name: { zh: "保险销售代理", en: "Insurance Sales Agent" }, title: "Insurance Sales Agent", soc: "41-3021", slot: "distribution", tier: "mid",
      turns: { zh: "把客户需求变成一份可承保的申请", en: "Turn client needs into an insurable application" }, conf: "high",
      interview: {
        screens: { zh: "能不能找到需求又如实报送风险", en: "Can find the need and report risk honestly" },
        asks: [
          { zh: "讲一次你怎么帮客户配出合适的保障", en: "How you built the right coverage for a client" },
          { zh: "客户想少报信息压低保费，你怎么办", en: "The client wants to underreport to cut premium, what do you do" },
        ],
        insider: { zh: "强的人不为成单隐瞒风险，那会在理赔时爆掉", en: "Strong ones never hide risk to close, it blows up at claims" },
        followups: [{ zh: "核保加费后客户要走，你怎么留", en: "Underwriting rates it up and the client wants to leave, how do you keep them" }],
      } },
    { id: "ins-adjuster", name: { zh: "理赔核定员", en: "Claims Adjuster" }, title: "Claims Adjuster, Examiner, and Investigator", soc: "13-1031", slot: "claims", tier: "mid",
      turns: { zh: "把一次出险核定成该赔多少", en: "Turn a loss into how much to pay" }, conf: "high",
      interview: {
        screens: { zh: "能不能既控住赔付又不冤客户", en: "Can control payout without shortchanging the insured" },
        asks: [
          { zh: "讲一个你识破的可疑索赔", en: "A suspicious claim you caught" },
          { zh: "保单该赔但金额有争议，你怎么定", en: "Coverage applies but the amount is disputed, how do you settle" },
        ],
        insider: { zh: "强的人先查清保单责任再谈金额", en: "Strong ones confirm coverage before arguing amounts" },
        followups: [{ zh: "对方请了律师，你的策略变不变", en: "The claimant lawyers up, does your approach change" }],
      } },
    { id: "ins-appraiser", name: { zh: "车损定损员", en: "Auto Damage Appraiser" }, title: "Insurance Appraiser, Auto Damage", soc: "13-1032", slot: "claims", tier: "mid",
      turns: { zh: "把车损估成一份维修价目", en: "Turn vehicle damage into a repair estimate" }, conf: "high",
      interview: {
        screens: { zh: "能不能把损伤估得又准又细", en: "Can estimate damage accurately and in detail" },
        asks: [
          { zh: "修理厂报价虚高，你怎么核", en: "The shop inflates the estimate, how do you verify it" },
        ],
        insider: { zh: "强的人看得出旧伤和本次事故的区别", en: "Strong ones tell prior damage from this accident" },
      } },
  ],
  handoffs: [
    { from: "ins-data-sci", to: "ins-actuary", gives: { zh: "风险预测模型与定价因子", en: "Predictive risk models and rating factors" }, src: "JD", conf: "medium" },
    { from: "ins-actuary", to: "ins-underwriter", gives: { zh: "费率表与承保指引", en: "Rate tables and underwriting guidelines" }, src: "ONET", conf: "high" },
    { from: "ins-compliance", to: "ins-underwriter", gives: { zh: "监管约束与合规审查意见", en: "Regulatory limits and compliance review" }, src: "JD", conf: "medium" },
    { from: "ins-underwriter", to: "ins-policy-clerk", gives: { zh: "核保结论与保单条款", en: "Approved terms and policy wording" }, src: "SIPOC", conf: "high" },
    { from: "ins-csr", to: "ins-policy-clerk", gives: { zh: "客户保全与批改请求", en: "Client servicing and endorsement requests" }, src: "ONET", conf: "medium" },
    { from: "ins-policy-clerk", to: "ins-agent", gives: { zh: "已签发保单与产品资料", en: "Issued policies and product materials" }, src: "SIPOC", conf: "medium" },
    { from: "ins-agent", to: "ins-adjuster", gives: { zh: "出险报案与客户资料", en: "First notice of loss and client details" }, src: "ONET", conf: "medium" },
    { from: "ins-appraiser", to: "ins-adjuster", gives: { zh: "车损定损报告与维修估价", en: "Damage appraisal and repair estimate" }, src: "ONET", conf: "high" },
    { from: "ins-adjuster", to: "OUT", gives: { zh: "理赔结论与赔付", en: "Claim decision and payout" }, src: "ONET", conf: "high" },
    { from: "ins-adjuster", to: "ins-actuary", gives: { zh: "赔付与损失数据回流定价", en: "Loss experience fed back to pricing" }, src: "APQC", conf: "high", loop: true },
  ],
  keystone: { zh: "核保是增长与亏损之间的闸门", en: "Underwriting is the gate between growth and loss" },
  /* 链条回流边按环节（slot）标：理赔的损失数据回到精算定价 */
  loop: { from: "claims", to: "pricing", label: { zh: "损失数据回流定价", en: "Loss data loops back to pricing" } },
  mobility: [
    { from: "ins-csr", to: "ins-agent", note: { zh: "客服熟悉产品后转做销售代理", en: "A CSR moves into sales after learning the products" } },
    { from: "ins-policy-clerk", to: "ins-underwriter", note: { zh: "保单文员积累经验并考取核保资质", en: "A policy clerk earns underwriting credentials" } },
    { from: "ins-appraiser", to: "ins-adjuster", note: { zh: "定损员转做完整的理赔核定", en: "An appraiser moves into full claims adjusting" } },
    { from: "ins-data-sci", to: "ins-actuary", note: { zh: "数据科学家考取精算资格转做定价", en: "A data scientist qualifies as an actuary in pricing" } },
  ],
};

export const agriculture: Industry = {
  id: "agriculture",
  name: { zh: "农业与食品", en: "Agriculture and food" },
  archetype: "chain",
  tagline: { zh: "作物沿一条链从田间走到货架，每一站加一次值，买手需求再回流种植。", en: "The crop moves down one chain from field to shelf, gaining value at each stop, with buyer demand looping back to planting." },
  frame: "SCOR · O*NET · SIPOC",
  scope: { kind: "industry", note: { zh: "行业全景：从田间到餐桌的通例链路", en: "Industry-wide: the generic farm-to-table chain" } },
  slots: [
    { id: "inputs", label: { zh: "农资投入", en: "Inputs" }, note: { zh: "选种、土壤与施肥", en: "Seed, soil, and fertilizer" } },
    { id: "grow", label: { zh: "种植养殖", en: "Growing" }, note: { zh: "把作物管到成熟", en: "Grow the crop to maturity" } },
    { id: "harvest", label: { zh: "采收", en: "Harvest" }, note: { zh: "抢在窗口内收进来", en: "Bring it in within the window" } },
    { id: "process", label: { zh: "加工", en: "Processing" }, note: { zh: "把原料做成产品", en: "Turn raw crop into product" } },
    { id: "pack", label: { zh: "分级包装", en: "Grading and packing" }, note: { zh: "按品级分选装箱", en: "Sort by grade and pack" } },
    { id: "distribute", label: { zh: "分销", en: "Distribution" }, note: { zh: "收购与配送", en: "Procure and deliver" } },
  ],
  roles: [
    { id: "ag-agronomist", name: { zh: "农艺师", en: "Agronomist" }, title: "Soil and Plant Scientist", soc: "19-1013", slot: "inputs", tier: "senior",
      turns: { zh: "把地块条件变成选种和施肥方案", en: "Turn field conditions into a seed and fertilizer plan" }, conf: "high",
      interview: {
        screens: { zh: "能不能按土壤和气候把产量做上去", en: "Can lift yield against soil and climate" },
        asks: [
          { zh: "土测报告出来后你先调哪一项", en: "The soil test is back, which input do you adjust first" },
          { zh: "同一块地你怎么定轮作", en: "How do you set the rotation on one field" },
        ],
        insider: { zh: "强的人按边际产出配肥，不盲目加量", en: "Strong ones fertilize by marginal return, not by adding more" },
      } },
    { id: "ag-farmer", name: { zh: "农场经营者", en: "Farm Manager" }, title: "Farmers, Ranchers, and Other Agricultural Managers", soc: "11-9013", slot: "grow", tier: "senior",
      turns: { zh: "把一季的地种成能卖的收成", en: "Turn a season of land into a sellable harvest" }, conf: "high",
      interview: {
        screens: { zh: "能不能在天气和行情里保住收益", en: "Can protect margin against weather and markets" },
        asks: [
          { zh: "今年种什么、种多少你怎么定", en: "How do you decide what to plant and how much" },
          { zh: "病虫害来了你怎么权衡打药成本", en: "Pests hit, how do you weigh the spray cost" },
        ],
        insider: { zh: "强的人算得清每亩投入产出，不只盯产量", en: "Strong ones track cost and return per acre, not yield alone" },
        followups: [{ zh: "收购价跌两成，你这一季怎么调", en: "The buy price drops 20 percent, how do you adjust the season" }],
      } },
    { id: "ag-farmworker", name: { zh: "田间工", en: "Farmworker" }, title: "Farmworkers and Laborers, Crop, Nursery, and Greenhouse", soc: "45-2092", slot: "grow", tier: "junior",
      turns: { zh: "把田间作物管到能收", en: "Tend the crop until it is harvestable" }, conf: "high",
      interview: {
        screens: { zh: "能不能稳定干重活又照规程", en: "Can sustain hard labor and follow the routine" },
        asks: [
          { zh: "你怎么看出一株作物出了问题", en: "How do you tell a plant is in trouble" },
        ],
        insider: { zh: "强的人早报虫情和缺水，不等到成片坏掉", en: "Strong ones flag pests and drought stress early" },
      } },
    { id: "ag-equip-op", name: { zh: "农机手", en: "Equipment Operator" }, title: "Agricultural Equipment Operator", soc: "45-2091", slot: "harvest", tier: "mid",
      turns: { zh: "把成熟作物用农机高效收进来", en: "Bring in the mature crop by machine" }, conf: "high",
      interview: {
        screens: { zh: "能不能开准机器又少损耗", en: "Can run the machine precisely with low loss" },
        asks: [
          { zh: "收割机抛洒变多你怎么排查", en: "Grain loss climbs at the header, how do you diagnose it" },
        ],
        insider: { zh: "强的人听声音看留茬就知道要调机", en: "Strong ones read the sound and stubble to know it needs tuning" },
      } },
    { id: "ag-food-sci", name: { zh: "食品科学家", en: "Food Scientist" }, title: "Food Scientist and Technologist", soc: "19-1012", slot: "process", tier: "senior",
      turns: { zh: "把原料做成安全稳定的产品配方", en: "Turn raw crop into a safe, stable formulation" }, conf: "high",
      interview: {
        screens: { zh: "能不能兼顾口感、成本和食品安全", en: "Can balance taste, cost, and food safety" },
        asks: [
          { zh: "一批原料指标不稳你怎么调工艺", en: "The incoming raw material varies, how do you adjust the process" },
          { zh: "想延长保质期你从哪下手", en: "To extend shelf life, where do you start" },
        ],
        insider: { zh: "强的人从原料波动倒推工艺容差", en: "Strong ones design process tolerance around raw material swings" },
      } },
    { id: "ag-batchmaker", name: { zh: "食品配料工", en: "Food Batchmaker" }, title: "Food Batchmaker", soc: "51-3092", slot: "process", tier: "junior",
      turns: { zh: "按配方把一批产品做出来", en: "Make a batch to the formula" }, conf: "high",
      interview: {
        screens: { zh: "能不能严格照配方和卫生规程", en: "Can hold to the formula and sanitation" },
        asks: [
          { zh: "这批黏度不对你会停线还是继续", en: "Viscosity is off, do you stop the line or run on" },
        ],
        insider: { zh: "强的人凭手感就能发现配料错在哪一步", en: "Strong ones sense which step the batch went wrong" },
      } },
    { id: "ag-grader", name: { zh: "分级员", en: "Grader and Sorter" }, title: "Graders and Sorters, Agricultural Products", soc: "45-2041", slot: "pack", tier: "junior",
      turns: { zh: "把产品按品级快速分出来", en: "Sort product into grades at speed" }, conf: "high",
      interview: {
        screens: { zh: "能不能又快又准地判等级", en: "Can grade fast and accurately" },
        asks: [
          { zh: "同一批里好坏混着你怎么定级", en: "Good and bad mixed in one lot, how do you grade it" },
        ],
        insider: { zh: "强的人守得住标准，不因赶量放水", en: "Strong ones hold the standard even under volume pressure" },
      } },
    { id: "ag-packer", name: { zh: "包装机操作工", en: "Packaging Operator" }, title: "Packaging and Filling Machine Operator and Tender", soc: "51-9111", slot: "pack", tier: "junior",
      turns: { zh: "把分级好的产品装成待运包装", en: "Pack graded product for shipment" }, conf: "medium",
      interview: {
        screens: { zh: "能不能保证计量准、封口牢", en: "Can hold fill weight and seal integrity" },
        asks: [
          { zh: "封口不牢的批次你怎么处理", en: "A batch with weak seals, what do you do" },
        ],
        insider: { zh: "强的人把包装当食品安全的最后一关", en: "Strong ones treat packaging as the last food-safety gate" },
      } },
    { id: "ag-inspector", name: { zh: "农产品检验员", en: "Agricultural Inspector" }, title: "Agricultural Inspector", soc: "45-2011", slot: "pack", tier: "mid", support: true, band: "back",
      turns: { zh: "按标准判一批农产品能不能放行", en: "Judge whether a lot passes to market" }, conf: "high",
      interview: {
        screens: { zh: "能不能按法规判定合规与安全", en: "Can rule on compliance and safety by regulation" },
        asks: [
          { zh: "抽检发现农残超标你怎么处置", en: "A sample exceeds residue limits, how do you act" },
        ],
        insider: { zh: "强的人查得出问题出在种植还是加工", en: "Strong ones trace whether the fault is in growing or processing" },
      } },
    { id: "ag-buyer", name: { zh: "农产品采购员", en: "Farm Products Buyer" }, title: "Buyers and Purchasing Agents, Farm Products", soc: "13-1021", slot: "distribute", tier: "mid",
      turns: { zh: "把成品按品级和行情收下并发出去", en: "Buy product on grade and price, then move it on" }, conf: "high",
      interview: {
        screens: { zh: "能不能按品质和行情谈成合适的量价", en: "Can negotiate volume and price on quality and market" },
        asks: [
          { zh: "行情一天一变你怎么定收购价", en: "Prices swing daily, how do you set the buy price" },
        ],
        insider: { zh: "强的人把买手规格反馈给种植端", en: "Strong ones feed buyer specs back to the growers" },
      } },
    { id: "ag-trucker", name: { zh: "货运司机", en: "Truck Driver" }, title: "Heavy and Tractor-Trailer Truck Driver", soc: "53-3032", slot: "distribute", tier: "mid",
      turns: { zh: "把成品准时送到批发或零售", en: "Deliver product on time to wholesale or retail" }, conf: "high",
      interview: {
        screens: { zh: "能不能保住时效又保住冷链", en: "Can hold the schedule and the cold chain" },
        asks: [
          { zh: "冷藏车温度报警你怎么处置", en: "The reefer temperature alarms, what do you do" },
        ],
        insider: { zh: "强的人把生鲜的时间和温度看得一样重", en: "Strong ones weigh time and temperature equally for fresh goods" },
      } },
  ],
  handoffs: [
    { from: "ag-agronomist", to: "ag-farmer", gives: { zh: "选种与配方施肥方案", en: "Seed selection and fertilizer plan" }, src: "ONET", conf: "high" },
    { from: "ag-farmer", to: "ag-farmworker", gives: { zh: "田间管理与植保作业单", en: "Field and crop-protection work orders" }, src: "SIPOC", conf: "medium" },
    { from: "ag-farmworker", to: "ag-equip-op", gives: { zh: "达到采收成熟度的田块", en: "Fields at harvest maturity" }, src: "SIPOC", conf: "medium" },
    { from: "ag-equip-op", to: "ag-batchmaker", gives: { zh: "收获的原料作物", en: "Harvested raw crop" }, src: "SCOR", conf: "medium" },
    { from: "ag-food-sci", to: "ag-batchmaker", gives: { zh: "产品配方与加工工艺规程", en: "Formulation and process specs" }, src: "ONET", conf: "high" },
    { from: "ag-batchmaker", to: "ag-grader", gives: { zh: "加工完成的产品批次", en: "Finished processed batch" }, src: "SCOR", conf: "medium" },
    { from: "ag-grader", to: "ag-packer", gives: { zh: "按品级分选的产品", en: "Product sorted by grade" }, src: "ONET", conf: "high" },
    { from: "ag-inspector", to: "ag-buyer", gives: { zh: "合格证与检疫放行", en: "Grade certificate and safety clearance" }, src: "ONET", conf: "medium" },
    { from: "ag-packer", to: "ag-buyer", gives: { zh: "分级包装的成品与可供货清单", en: "Packed goods and available inventory" }, src: "SCOR", conf: "medium" },
    { from: "ag-buyer", to: "ag-trucker", gives: { zh: "发运订单与配送目的地", en: "Shipment orders and destinations" }, src: "SCOR", conf: "medium" },
    { from: "ag-trucker", to: "OUT", gives: { zh: "送达批发或零售的产品", en: "Product delivered to wholesale or retail" }, src: "SCOR", conf: "high" },
    { from: "ag-buyer", to: "ag-farmer", gives: { zh: "市场品级要求与拒收反馈", en: "Market grade specs and rejection feedback" }, src: "manual", conf: "medium", loop: true },
  ],
  keystone: { zh: "采收窗口决定整链的品质", en: "The harvest window sets quality for the whole chain" },
  /* 链条回流边按环节（slot）标：分销端的品级要求回到种植 */
  loop: { from: "distribute", to: "grow", label: { zh: "品级要求回流种植", en: "Grade specs loop back to planting" } },
  mobility: [
    { from: "ag-farmworker", to: "ag-equip-op", note: { zh: "田间工熟练后转做农机手", en: "A field worker becomes an equipment operator" } },
    { from: "ag-equip-op", to: "ag-farmer", note: { zh: "农机手积累经验后自营农场", en: "An operator goes on to run their own farm" } },
    { from: "ag-grader", to: "ag-inspector", note: { zh: "分级员考取资质后转做农产品检验", en: "A grader certifies into agricultural inspection" } },
  ],
};
