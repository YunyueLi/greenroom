import type { Industry } from "./atlas";

/* ============================================================================
   运转图 · 物流/供应链 细分子行业（2026.07 按 07.14 拍板三层架构）
   ----------------------------------------------------------------------------
   三张新图：物流科技平台（platform，货主×运力双边）、供应链管理（chain，
   S&OP 回流）、跨境物流（chain）。总览与仓储运营挂已有 logistics。
   ============================================================================ */

/* ---- 物流科技平台 —— 货主 × 运力双边撮合 ---- */
export const logPlatform: Industry = {
  id: "log-platform",
  name: { zh: "物流科技平台", en: "Logistics platform" },
  archetype: "platform",
  tagline: {
    zh: "平台居中撮合两侧：一边是要发货的货主，一边是找货的司机和车队；货越多运力越愿意来、运力越足履约越快，两侧互相喂大。",
    en: "The platform matches two sides: shippers with freight on one, drivers and fleets seeking loads on the other; more freight draws more capacity, more capacity means faster fulfillment — each grows the other.",
  },
  frame: "双边平台 · O*NET SOC · 货运撮合",
  scope: { kind: "industry", note: { zh: "行业全景：货运 / 同城平台的通例双边撮合", en: "Industry-wide: the generic freight-platform two-sided match" } },
  keystone: { zh: "撮合订单量", en: "Matched order volume" },
  sidesMeta: { demand: { zh: "货主 / 发货企业", en: "Shippers" }, supply: { zh: "司机 / 车队", en: "Drivers & fleets" } },
  slots: [
    { id: "shipper", label: { zh: "货主拓展", en: "Shipper growth" }, note: { zh: "拓展发货企业与货源", en: "win shippers and freight" }, side: "demand" },
    { id: "carrier", label: { zh: "运力拓展", en: "Carrier growth" }, note: { zh: "拓展司机与车队", en: "win drivers and fleets" }, side: "supply" },
    { id: "match", label: { zh: "撮合交易", en: "Matching" }, note: { zh: "定价、撮合与交易", en: "pricing, matching, transaction" }, side: "platform" },
    { id: "dispatch", label: { zh: "调度履约", en: "Dispatch" }, note: { zh: "调度、跟踪与履约", en: "dispatch, tracking, fulfillment" }, side: "platform" },
    { id: "product", label: { zh: "平台产品 / 算法", en: "Product & algo" }, note: { zh: "平台产品与调度算法", en: "platform product and routing" }, side: "platform" },
  ],
  roles: [
    { id: "lgp-shipper", name: { zh: "货主拓展与销售（BD）", en: "Shipper BD" }, title: "Sales Representative", soc: "41-4011", slot: "shipper", tier: "mid", turns: { zh: "把发货企业拉上平台", en: "Brings shippers onto the platform" }, conf: "medium",
      interview: { screens: { zh: "货源拓展和客户经营", en: "Freight sourcing and account management" },
        asks: [{ zh: "大货主要求专属运力你怎么谈", en: "A big shipper wants dedicated capacity — how do you negotiate" }],
        insider: { zh: "强的人按货源稳定性分层经营，弱的人只冲签约数", en: "Strong ones tier shippers by freight stability, weak ones chase sign-ups" } } },
    { id: "lgp-carrier", name: { zh: "运力运营", en: "Carrier Ops" }, title: "Operations Manager", soc: "11-3071", slot: "carrier", tier: "mid", turns: { zh: "把司机和车队运营活跃", en: "Keeps drivers and fleets active" }, conf: "medium",
      interview: { screens: { zh: "运力活跃和留存", en: "Carrier activity and retention" },
        asks: [{ zh: "司机流失快你怎么留", en: "Drivers churn fast — how do you retain them" }],
        insider: { zh: "强的人盯司机接单收入，弱的人只发补贴", en: "Strong ones watch driver earnings per load, weak ones just hand out subsidies" } } },
    { id: "lgp-match", name: { zh: "交易与定价运营", en: "Matching & Pricing" }, title: "Operations Manager", soc: "11-3071", slot: "match", tier: "mid", turns: { zh: "把两侧撮合成成交的订单", en: "Matches both sides into closed orders" }, conf: "medium",
      interview: { screens: { zh: "撮合效率和定价平衡", en: "Match efficiency and pricing balance" },
        asks: [{ zh: "运价两头都不满意你怎么定", en: "Neither side likes the price — how do you set it" }],
        insider: { zh: "强的人盯撮合率和空驶率，弱的人只调价格", en: "Strong ones watch match rate and empty miles, weak ones just tweak price" } } },
    { id: "lgp-dispatch", name: { zh: "调度与履约运营", en: "Dispatch & Fulfillment" }, title: "Logistics Coordinator", soc: "13-1081", slot: "dispatch", tier: "junior", turns: { zh: "把成交订单调度履约完成", en: "Dispatches and fulfills matched orders" }, conf: "high",
      interview: { screens: { zh: "调度效率和异常处理", en: "Dispatch efficiency and exception handling" },
        asks: [{ zh: "司机爽约货主催货你怎么处置", en: "A driver no-shows and the shipper is waiting — your response" }],
        insider: { zh: "强的人有备用运力预案，弱的人临时抓瞎", en: "Strong ones keep backup capacity ready, weak ones scramble" } } },
    { id: "lgp-product", name: { zh: "平台产品与算法", en: "Platform Product & Algo" }, title: "Product Manager", slot: "product", tier: "mid", emerging: true, support: true, turns: { zh: "把撮合和调度做成高效的产品与算法", en: "Turns matching and dispatch into efficient product and algorithms" }, conf: "medium",
      interview: { screens: { zh: "平台产品和调度算法", en: "Platform product and routing algorithms" },
        asks: [{ zh: "撮合算法怎么平衡效率和公平", en: "How does the match algorithm balance efficiency and fairness" }],
        insider: { zh: "强的人拿两侧长期活跃衡量算法，弱的人只看单次撮合率", en: "Strong ones judge the algo by long-term activity on both sides, weak ones by single-match rate" } } },
  ],
  handoffs: [
    { from: "lgp-shipper", to: "lgp-match", gives: { zh: "货主发布的货源", en: "Freight posted by shippers" }, src: "SIPOC", conf: "medium" },
    { from: "lgp-carrier", to: "lgp-match", gives: { zh: "上线的运力", en: "Available capacity" }, src: "SIPOC", conf: "medium" },
    { from: "lgp-match", to: "lgp-dispatch", gives: { zh: "撮合成交的订单", en: "Matched orders" }, src: "SIPOC", conf: "high" },
    { from: "lgp-product", to: "lgp-match", gives: { zh: "撮合与定价的产品能力", en: "Matching and pricing product" }, src: "JD", conf: "medium" },
    { from: "lgp-dispatch", to: "OUT", gives: { zh: "履约完成的运输订单", en: "Fulfilled shipping orders" }, src: "SIPOC", conf: "high" },
  ],
  mobility: [
    { from: "lgp-dispatch", to: "lgp-match", note: { zh: "调度转撮合运营", en: "dispatch → matching" } },
    { from: "lgp-carrier", to: "lgp-match", note: { zh: "运力转撮合", en: "carrier → matching" } },
    { from: "lgp-match", to: "lgp-product", note: { zh: "运营转平台产品", en: "ops → product" } },
  ],
};

/* ---- 供应链管理 —— 需求到履约的 S&OP 闭环 ---- */
export const logScm: Industry = {
  id: "log-scm",
  name: { zh: "供应链管理", en: "Supply chain management" },
  archetype: "chain",
  tagline: {
    zh: "供应链管理是一个滚动闭环：需求预测、S&OP 计划、采购备货、库存履约，一轮轮跑；履约结果和预测偏差回流到下一轮预测。",
    en: "Supply chain is a rolling loop: forecast, S&OP planning, sourcing, inventory and fulfillment, round after round; fulfillment results and forecast error loop into the next forecast.",
  },
  frame: "S&OP 流程 · SCOR · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：企业供应链的通例 S&OP 闭环", en: "Industry-wide: the generic corporate S&OP loop" } },
  loop: { from: "fulfill", to: "forecast", label: { zh: "履约结果与预测偏差 → 回流下一轮预测", en: "fulfillment & forecast error → the next forecast" } },
  slots: [
    { id: "forecast", label: { zh: "需求预测", en: "Forecast" }, note: { zh: "需求预测与分析", en: "demand forecasting and analysis" } },
    { id: "plan", label: { zh: "S&OP 计划", en: "Plan" }, note: { zh: "产销协同与计划", en: "sales & operations planning" } },
    { id: "source", label: { zh: "采购备货", en: "Source" }, note: { zh: "采购与供应保障", en: "sourcing and supply assurance" } },
    { id: "fulfill", label: { zh: "库存履约", en: "Fulfill" }, note: { zh: "库存、仓配与履约", en: "inventory, warehousing, fulfillment" } },
  ],
  roles: [
    { id: "scmg-forecast", name: { zh: "需求计划与预测", en: "Demand Planner" }, title: "Logistician", soc: "13-1081", slot: "forecast", tier: "mid", turns: { zh: "把销售与市场信号变成需求预测", en: "Sales and market signals → demand forecasts" }, conf: "high",
      interview: { screens: { zh: "预测方法和数据判断", en: "Forecasting methods and data judgment" },
        asks: [{ zh: "预测总是偏高你怎么修正", en: "Forecasts run high — how do you correct" }],
        insider: { zh: "强的人区分基线和促销拆预测，弱的人拍趋势", en: "Strong ones split baseline from promo, weak ones extrapolate a trend" } } },
    { id: "scmg-som", name: { zh: "S&OP 经理", en: "S&OP Manager" }, title: "Supply Chain Manager", soc: "11-3071", slot: "plan", tier: "senior", turns: { zh: "把产销两端协同成一个计划", en: "Aligns supply and demand into one plan" }, conf: "high",
      interview: { screens: { zh: "跨部门协同和取舍", en: "Cross-functional alignment and trade-offs" },
        asks: [{ zh: "销售要货生产跟不上你怎么协调", en: "Sales wants more than production can make — how do you align it" }],
        insider: { zh: "强的人用一套数拉齐各方，弱的人和稀泥", en: "Strong ones align everyone on one number, weak ones split the difference" } } },
    { id: "scmg-source", name: { zh: "采购与供应", en: "Sourcing & Supply" }, title: "Purchasing Manager", soc: "11-3061", slot: "source", tier: "mid", turns: { zh: "把计划变成到位的物料与产能", en: "Plans → materials and capacity in place" }, conf: "high",
      interview: { screens: { zh: "供应保障和成本", en: "Supply assurance and cost" },
        asks: [{ zh: "关键物料断供你怎么保交付", en: "A key material is cut off — how do you protect delivery" }],
        insider: { zh: "强的人备双源和安全库存，弱的人押单一供应商", en: "Strong ones keep dual sources and safety stock, weak ones bet on one supplier" } } },
    { id: "scmg-fulfill", name: { zh: "库存与履约", en: "Inventory & Fulfillment" }, title: "Logistician", soc: "13-1081", slot: "fulfill", tier: "mid", turns: { zh: "把库存和仓配管到高效履约", en: "Runs inventory and warehousing for efficient fulfillment" }, conf: "high",
      interview: { screens: { zh: "库存周转和履约时效", en: "Inventory turns and fulfillment speed" },
        asks: [{ zh: "库存高又缺货你怎么解", en: "High stock yet stockouts — how do you fix it" }],
        insider: { zh: "强的人按 SKU 分级管库存，弱的人一刀切", en: "Strong ones manage inventory by SKU class, weak ones treat all alike" } } },
  ],
  handoffs: [
    { from: "scmg-forecast", to: "scmg-som", gives: { zh: "需求预测", en: "Demand forecast" }, src: "SCOR", conf: "high" },
    { from: "scmg-som", to: "scmg-source", gives: { zh: "产销协同计划", en: "The aligned S&OP plan" }, src: "SCOR", conf: "high" },
    { from: "scmg-source", to: "scmg-fulfill", gives: { zh: "到位的物料与库存", en: "Materials and stock in place" }, src: "SCOR", conf: "high" },
    { from: "scmg-fulfill", to: "OUT", gives: { zh: "按时履约的订单", en: "Orders fulfilled on time" }, src: "SCOR", conf: "high" },
    { from: "scmg-fulfill", to: "scmg-forecast", gives: { zh: "履约与偏差数据回流预测", en: "Fulfillment & error data to forecast" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "scmg-forecast", to: "scmg-som", note: { zh: "需求计划升 S&OP", en: "demand planner → S&OP" } },
    { from: "scmg-source", to: "scmg-som", note: { zh: "采购转供应链计划", en: "sourcing → S&OP" } },
    { from: "scmg-fulfill", to: "scmg-forecast", note: { zh: "履约转需求计划", en: "fulfillment → demand planning" } },
  ],
};

/* ---- 跨境物流 —— 揽收到尾程派送链 ---- */
export const logCrossborder: Industry = {
  id: "log-crossborder",
  name: { zh: "跨境物流", en: "Cross-border logistics" },
  archetype: "chain",
  tagline: {
    zh: "一件跨境包裹走一条长链：国内揽收、报关出口、跨境干线、海外仓分拨、尾程派送；时效和清关异常回流到揽收和路由优化。",
    en: "A cross-border parcel travels a long chain: domestic collection, export customs, international line-haul, overseas-warehouse sorting, last-mile delivery; transit-time and customs exceptions loop into collection and routing.",
  },
  frame: "跨境物流流程 · SCOR · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：跨境电商物流的通例链路", en: "Industry-wide: the generic cross-border e-com logistics chain" } },
  loop: { from: "lastmile", to: "collect", label: { zh: "时效与清关异常 → 回流揽收与路由优化", en: "transit-time & customs exceptions → collection and routing" } },
  slots: [
    { id: "collect", label: { zh: "国内揽收", en: "Collect" }, note: { zh: "揽收、集货与头程", en: "collection, consolidation, first mile" } },
    { id: "customs", label: { zh: "报关出口", en: "Customs" }, note: { zh: "报关、合规与出口", en: "customs, compliance, export" } },
    { id: "linehaul", label: { zh: "跨境干线", en: "Line-haul" }, note: { zh: "空海运干线运输", en: "air/sea line-haul" } },
    { id: "warehouse", label: { zh: "海外仓分拨", en: "Overseas hub" }, note: { zh: "海外仓入库与分拨", en: "overseas inbound and sorting" } },
    { id: "lastmile", label: { zh: "尾程派送", en: "Last mile" }, note: { zh: "目的国派送与签收", en: "in-country delivery" } },
  ],
  roles: [
    { id: "cbl-collect", name: { zh: "跨境运营与集货", en: "Cross-border Ops" }, title: "Logistics Coordinator", soc: "13-1081", slot: "collect", tier: "junior", turns: { zh: "把货揽收集货交出口", en: "Collects and consolidates freight for export" }, conf: "high",
      interview: { screens: { zh: "集货时效和成本", en: "Consolidation timing and cost" },
        asks: [{ zh: "小包多批次你怎么集货省成本", en: "Many small parcels — how do you consolidate to cut cost" }],
        insider: { zh: "强的人按目的地和时效拼货，弱的人来一件走一件", en: "Strong ones consolidate by destination and SLA, weak ones ship piecemeal" } } },
    { id: "cbl-customs", name: { zh: "关务报关", en: "Customs Broker" }, title: "Customs Broker", soc: "13-1041", slot: "customs", tier: "mid", turns: { zh: "把货合规报关送出关", en: "Clears freight compliantly for export" }, conf: "high",
      interview: { screens: { zh: "报关合规和归类准确", en: "Customs compliance and classification" },
        asks: [{ zh: "归类错被查你怎么处理", en: "A misclassification gets flagged — your handling" }],
        insider: { zh: "强的人提前把品名归类做准，弱的人被扣才改", en: "Strong ones get classification right up front, weak ones fix it after a hold" } } },
    { id: "cbl-linehaul", name: { zh: "干线与空海运操作", en: "Line-haul Operator" }, title: "Freight Forwarder", soc: "13-1081", slot: "linehaul", tier: "mid", turns: { zh: "把货安排上空海运干线", en: "Books freight onto air/sea line-haul" }, conf: "medium",
      interview: { screens: { zh: "舱位资源和成本时效", en: "Space resources, cost, and transit" },
        asks: [{ zh: "旺季舱位紧张你怎么保时效", en: "Peak-season space is tight — how do you protect transit time" }],
        insider: { zh: "强的人平时锁舱位资源，弱的人临时抢舱", en: "Strong ones lock space ahead, weak ones scramble at peak" } } },
    { id: "cbl-overseas", name: { zh: "海外仓运营", en: "Overseas Warehouse Ops" }, title: "Warehouse Operations Manager", soc: "11-3071", slot: "warehouse", tier: "mid", turns: { zh: "把海外仓入库分拨做顺", en: "Runs overseas inbound and sorting smoothly" }, conf: "medium",
      interview: { screens: { zh: "海外仓运营和本地协调", en: "Overseas-warehouse ops and local coordination" },
        asks: [{ zh: "海外仓爆仓你怎么处置", en: "The overseas hub is over capacity — your response" }],
        insider: { zh: "强的人按销量预置海外库存，弱的人被动补货", en: "Strong ones pre-position stock by sales, weak ones restock reactively" } } },
    { id: "cbl-lastmile", name: { zh: "尾程派送管理", en: "Last-mile Manager" }, title: "Logistics Coordinator", soc: "13-1081", slot: "lastmile", tier: "junior", turns: { zh: "把尾程派送和签收管好", en: "Manages in-country delivery and receipt" }, conf: "medium",
      interview: { screens: { zh: "尾程服务商管理和时效", en: "Last-mile carrier management and speed" },
        asks: [{ zh: "目的国派送慢投诉多你怎么办", en: "Slow last-mile and rising complaints — now what" }],
        insider: { zh: "强的人按签收率考核服务商，弱的人只看价格", en: "Strong ones judge carriers by delivery rate, weak ones only by price" } } },
  ],
  handoffs: [
    { from: "cbl-collect", to: "cbl-customs", gives: { zh: "集货完成待报关的货", en: "Consolidated freight for customs" }, src: "SCOR", conf: "high" },
    { from: "cbl-customs", to: "cbl-linehaul", gives: { zh: "报关放行的货", en: "Customs-cleared freight" }, src: "SCOR", conf: "high" },
    { from: "cbl-linehaul", to: "cbl-overseas", gives: { zh: "干线到达的货", en: "Freight arrived via line-haul" }, src: "SCOR", conf: "medium" },
    { from: "cbl-overseas", to: "cbl-lastmile", gives: { zh: "海外仓分拨的包裹", en: "Sorted parcels from the hub" }, src: "SCOR", conf: "medium" },
    { from: "cbl-lastmile", to: "OUT", gives: { zh: "送达签收的跨境包裹", en: "Delivered cross-border parcels" }, src: "SCOR", conf: "medium" },
    { from: "cbl-lastmile", to: "cbl-collect", gives: { zh: "时效与清关异常回流揽收路由", en: "Transit & customs exceptions to collection/routing" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "cbl-collect", to: "cbl-linehaul", note: { zh: "集货转干线操作", en: "collection → line-haul" } },
    { from: "cbl-customs", to: "cbl-linehaul", note: { zh: "关务转货代", en: "customs → forwarding" } },
    { from: "cbl-overseas", to: "cbl-lastmile", note: { zh: "海外仓转尾程管理", en: "overseas hub → last-mile" } },
  ],
};
