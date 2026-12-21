import type { AtlasInterview } from "./atlas";

export const IV_PART7: Record<string, AtlasInterview> = {
  /* ── 新零售 (newretail) ── */
  "nr-merch": {
    screens: { zh: "能不能用毛利、售罄率和周转把货盘定下来，选品讲得出依据，卖不动的认得出来并及时砍掉。", en: "Can build an assortment they defend with margin, sell-through and turns — and cut a loser in time." },
    asks: [
      { zh: "你上一季的货盘是怎么定的，宽度和深度怎么分配？", en: "How did you build last season's assortment — how did you split breadth and depth?" },
      { zh: "一个你重点押的新品卖不动，你什么时候决定砍，库存怎么处理？", en: "A SKU you bet on isn't moving — when do you cut it, and how do you clear the stock?" },
      { zh: "自有品牌和品牌商品在货架上怎么配比，价格怎么定？", en: "How do you balance own-brand against national brands on shelf, and how do you price?" },
      { zh: "供应商的返点和账期你怎么谈？", en: "How do you negotiate rebates and payment terms with suppliers?" },
    ],
    insider: { zh: "强的人张口就是售罄率、毛利率和周转天数，说得清哪个品类在替哪个品类赚钱，弱的人凭个人口味选品，只报上新数量。", en: "Strong buyers talk sell-through, gross margin and turns and know which category subsidises which; weak ones buy to personal taste and quote SKU counts." },
    followups: [
      { zh: "那个卖不动的品，事后复盘错在选品的哪一步？", en: "That dead SKU — where in the buying process did it go wrong?" },
      { zh: "你说的毛利是前台毛利，还是扣完退货和折扣的？", en: "Is that margin front-end margin, or net of returns and markdowns?" },
    ],
  },
  "nr-supply": {
    screens: { zh: "能不能在缺货和积压之间把补货量定住，多仓多店之间的库存真调得动。", en: "Can hold replenishment between stockouts and dead stock, and actually move inventory across stores and warehouses." },
    asks: [
      { zh: "你的补货模型看哪几个参数，安全库存怎么定？", en: "What drives your replenishment model, and how do you set safety stock?" },
      { zh: "爆款断货和滞销积压同时发生，你先处理哪个？", en: "A hero SKU is out of stock while slow movers pile up — which do you fix first?" },
      { zh: "门店之间的库存怎么调拨，谁拍板？", en: "How does stock get transferred between stores, and who signs it off?" },
      { zh: "大促前的备货你怎么估，估错了怎么收场？", en: "How do you forecast a big promo buy, and what do you do when it's wrong?" },
    ],
    insider: { zh: "强的人分得清缺货是预测错了、供应商没到货还是门店没上架，弱的人拿上周销量乘一个系数就报数。", en: "Strong planners can tell whether a stockout came from the forecast, the supplier or the shelf; weak ones take last week's sales times a factor." },
    followups: [
      { zh: "你的预测准确率多少，用什么口径算的？", en: "What's your forecast accuracy, and how is it measured?" },
      { zh: "供应商到货率长期不达标，你怎么改约束条件？", en: "If supplier fill rate keeps missing, how do you change the terms?" },
    ],
  },
  "nr-store": {
    screens: { zh: "能不能把一家店的营收、毛利和人效一起扛住，货、场、人三样都调得动。", en: "Can hold one store's revenue, margin and labour productivity together, and pull all three levers — product, floor and people." },
    asks: [
      { zh: "店里客流没少但成交额掉了，你怎么查？", en: "Footfall is flat but sales are down — how do you diagnose it?" },
      { zh: "排班和人力成本怎么定，旺季怎么加、淡季怎么减？", en: "How do you set rosters and labour cost across peak and slow seasons?" },
      { zh: "一个资深员工不服管，你怎么处理？", en: "A long-tenured employee won't follow you — how do you handle it?" },
      { zh: "陈列和动线你调过什么，效果怎么衡量？", en: "What have you changed in layout or traffic flow, and how did you measure it?" },
    ],
    insider: { zh: "强的人把客流、进店率、转化率和客单价这条链拆开，找出掉的是哪一环，弱的人只会喊加大促销力度。", en: "Strong managers break the chain — footfall, entry rate, conversion, basket size — and find the broken link; weak ones just call for a bigger promotion." },
    followups: [
      { zh: "那次促销拉起来的销售，算完毛利是正的还是负的？", en: "That promotion — was margin positive or negative after it?" },
      { zh: "店里的损耗和盘亏是多少，你怎么压下去的？", en: "What's your shrink, and how did you bring it down?" },
    ],
  },
  "nr-super": {
    screens: { zh: "能不能一手管住十几家店的标准执行，一手把新店选址和回本周期算准。", en: "Runs standards across a dozen stores with one hand and underwrites new-site payback with the other." },
    asks: [
      { zh: "你怎么判断一个点位值不值得开，看哪几个数？", en: "How do you judge whether a site is worth opening — which numbers?" },
      { zh: "同一套标准，有的店做得到有的做不到，你怎么办？", en: "Same standard, some stores hit it and some don't — what do you do?" },
      { zh: "一家老店持续亏损，你什么时候建议关店？", en: "A mature store keeps losing money — when do you recommend closing it?" },
      { zh: "你带过多少个店长，怎么发现一个店长出了问题？", en: "How many store managers have you run, and how do you spot one in trouble?" },
    ],
    insider: { zh: "强的人说得出自己开过的店的回本周期，也认得出判断失误的那几家，弱的人只讲巡店检查表。", en: "Strong supervisors can name the payback period of the stores they opened and the ones they got wrong; weak ones only talk about the store-visit checklist." },
    followups: [
      { zh: "你判断错的那个点位，事后看错在哪个假设上？", en: "The site you misjudged — which assumption was off?" },
      { zh: "新店的坪效和成熟店差多少，多久追上？", en: "How far below mature stores does a new one open, and how long to catch up?" },
    ],
  },
  "nr-instant": {
    screens: { zh: "能不能把半小时到家的履约成本和缺货率同时压住，还兼顾平台上的经营。", en: "Can hold fulfilment cost and out-of-stock rate down on 30-minute delivery while still working the aggregator platforms." },
    asks: [
      { zh: "你的准时率是多少，单均履约成本多少？", en: "What's your on-time rate, and your fulfilment cost per order?" },
      { zh: "前置仓只放得下几千个商品，你怎么选？", en: "A dark store only holds a few thousand SKUs — how do you choose them?" },
      { zh: "缺货造成的缺项和退单，你怎么降？", en: "How do you cut missing items and cancellations from stockouts?" },
      { zh: "平台的流量规则变了，你的应对是什么？", en: "The platform changed its traffic rules — what's your response?" },
    ],
    insider: { zh: "强的人算得清一单的履约成本和边际，知道哪些单不该接，弱的人只盯单量和补贴。", en: "Strong operators know the contribution of a single order and which orders not to take; weak ones only watch order volume and subsidies." },
    followups: [
      { zh: "门店即仓和独立前置仓，你会选哪个，为什么？", en: "Store-as-warehouse or a standalone dark store — which do you pick, and why?" },
      { zh: "高峰运力不够的时候，你怎么削峰？", en: "Rider capacity runs short at peak — how do you shave the peak?" },
    ],
  },
  "nr-online": {
    screens: { zh: "能不能把自有商城和平台店铺的流量、转化和复购做起来，不靠一味投钱买量。", en: "Can grow traffic, conversion and repurchase on the owned store and the marketplaces without just buying traffic." },
    asks: [
      { zh: "你店铺的转化率是多少，哪一步流失最大？", en: "What's your store conversion rate, and where's the biggest drop-off?" },
      { zh: "自有小程序和平台店铺的定位怎么分，价格怎么统一？", en: "How do you position the own mini-program against marketplace stores, and keep pricing consistent?" },
      { zh: "一场大促你怎么排节奏，从蓄水到收尾？", en: "How do you pace a big sale, from warm-up to wrap-up?" },
      { zh: "投放的投入产出比你怎么看，到多少你还敢投？", en: "How do you read ad ROI, and at what level do you keep spending?" },
    ],
    insider: { zh: "强的人把流量、转化、客单和复购拆开算账，知道钱花在哪一环最值，弱的人只报总成交额。", en: "Strong operators split the P&L into traffic, conversion, basket and repurchase and know which link pays back; weak ones only report GMV." },
    followups: [
      { zh: "线上价格比门店低，店长找上来，你怎么处理？", en: "Online is cheaper than in-store and a store manager complains — how do you handle it?" },
      { zh: "那场大促之后一个月的复购是多少？", en: "What was repurchase in the month after that sale?" },
    ],
  },
  "nr-private": {
    screens: { zh: "能不能把加进来的人留在社群里持续下单，而不是发一轮券就做成死群。", en: "Can keep the people they added buying, instead of running one coupon round and letting the group die." },
    asks: [
      { zh: "从零建一个社群，你前两周做什么？", en: "Building a community group from zero — what do you do in the first two weeks?" },
      { zh: "活跃和成交怎么平衡，一天发几条内容？", en: "How do you balance engagement and sales, and how many posts a day?" },
      { zh: "一个群从活跃做到没人说话，你怎么救？", en: "A group went from active to dead — how do you revive it?" },
      { zh: "导购的社群业绩怎么算，怎么让门店愿意加人？", en: "How is private-domain revenue credited, so stores are willing to add customers?" },
    ],
    insider: { zh: "强的人有一套内容和触达节奏，说得出群成交占比和退群率，弱的人天天发广告，把群做成没人看的公告板。", en: "Strong operators have a content and outreach cadence and can quote group sales share and opt-out rate; weak ones post ads daily until the group goes silent." },
    followups: [
      { zh: "群里的成交，有多少是本来就会到店买的？", en: "How much of that group revenue would have walked into the store anyway?" },
      { zh: "导购把客户加成自己的私人客户，你怎么管？", en: "Staff add customers to their personal accounts — how do you manage that?" },
    ],
  },
  "nr-member": {
    screens: { zh: "能不能把会员分层做成真拉得动复购的动作，权益成本也算得清。", en: "Can turn member tiers into actions that actually lift repurchase, with the cost of perks fully counted." },
    asks: [
      { zh: "你怎么给会员分层，分完之后各层的动作有什么不一样？", en: "How do you tier members, and what changes per tier afterwards?" },
      { zh: "会员权益的成本和带来的增量，你怎么算？", en: "How do you cost member perks against the incremental sales they bring?" },
      { zh: "一批会员半年没回来买，你怎么唤醒，唤回了多少？", en: "A cohort hasn't bought in six months — how do you win them back, and how many came?" },
      { zh: "付费会员卡你会怎么定价、放哪些权益？", en: "How would you price a paid membership and what goes in it?" },
    ],
    insider: { zh: "强的人留出对照组把增量算出来，弱的人把发券之后的成交都算成自己的功劳。", en: "Strong CRM leads use a holdout group to prove incrementality; weak ones claim every post-coupon sale as their own." },
    followups: [
      { zh: "你说的复购提升，扣掉本来就会买的那部分还剩多少？", en: "Net of members who'd have bought anyway, how much of that lift is left?" },
      { zh: "积分和折扣哪个更划算，为什么？", en: "Points or discounts — which pays better, and why?" },
    ],
  },
  "nr-omni": {
    screens: { zh: "能不能在门店、线上和即时零售抢同一批货、同一个客的时候拍板，把冲突压下去。", en: "Can rule when stores, online and instant retail fight over the same stock and the same customer, and make the conflict stop." },
    asks: [
      { zh: "线上和门店抢库存，你的分配规则是什么？", en: "Online and stores compete for inventory — what's your allocation rule?" },
      { zh: "线上下单门店发货，业绩和毛利算给谁？", en: "An online order shipped from a store — who gets the sales and the margin?" },
      { zh: "店长抵触到家业务，你怎么推下去？", en: "Store managers resist on-demand delivery — how do you push it through?" },
      { zh: "你负责的全渠道，会员和库存实际打通到哪一步？", en: "In your omnichannel setup, how far did member and inventory unification actually get?" },
    ],
    insider: { zh: "强的人把渠道利益冲突用规则和考核落下来，弱的人开会喊打通，散会各干各的。", en: "Strong directors settle channel conflict with rules and incentives; weak ones preach integration in the meeting and everyone goes back to their own silo." },
    followups: [
      { zh: "那套业绩归属规则推下去有人不认，你怎么办？", en: "Someone rejected that credit-allocation rule — then what?" },
      { zh: "同一个会员在各渠道的重复识别率多少，怎么去重的？", en: "What's the duplicate rate on unified member identity, and how do you dedupe?" },
    ],
  },
  "nr-midplat": {
    screens: { zh: "能不能把门店、线上和履约各自的诉求收成一套公共能力，还推得动上线。", en: "Can converge store, online and fulfilment demands into shared capability, and get it shipped." },
    asks: [
      { zh: "库存中台你怎么设计，可售库存和实物库存怎么对上？", en: "How do you design the inventory core — how do available and physical stock reconcile?" },
      { zh: "一个需求只有一家业务方要，你接不接，怎么判断？", en: "Only one business unit wants a feature — do you build it, and how do you decide?" },
      { zh: "老系统和新中台并行的那段时间，你怎么迁？", en: "During the period the legacy system runs alongside the new core, how do you migrate?" },
      { zh: "会员在门店和线上是两套账号，你怎么合？", en: "Members exist as two IDs in store and online — how do you merge them?" },
    ],
    insider: { zh: "强的人先定清楚每类数据以谁为准再谈接口，弱的人来一个需求加一张表，把中台做成需求池。", en: "Strong platform PMs settle the system of record before discussing APIs; weak ones add a table per request until the core is just a request queue." },
    followups: [
      { zh: "超卖发生过吗，根因和你的兜底是什么？", en: "Has overselling happened — root cause and your fallback?" },
      { zh: "业务方绕过中台自己建了一套，你怎么收回来？", en: "A team bypassed the core and built their own — how do you bring them back?" },
    ],
  },
  "nr-data": {
    screens: { zh: "能不能把动销和会员数据做成买手、店长真照着改的结论，而不是又一堆报表。", en: "Can turn sell-through and member data into something buyers and store managers will act on, not another stack of reports." },
    asks: [
      { zh: "一个品类销售下滑，你怎么拆到能动手的原因？", en: "A category is declining — how do you break it down to something actionable?" },
      { zh: "门店之间业绩差三倍，你怎么判断是店的问题还是商圈的问题？", en: "Stores differ threefold in sales — how do you tell store problem from catchment problem?" },
      { zh: "你算过的哪些指标真的影响了选品决策？", en: "Which metrics of yours actually changed a buying decision?" },
      { zh: "同一个客在线上线下怎么识别，识别不准会怎么影响结论？", en: "How do you identify the same customer online and in-store, and what breaks if you get it wrong?" },
    ],
    insider: { zh: "强的人从业务要做的动作倒推该看什么数，结论落到砍哪个品、补哪个仓，弱的人只做同比环比的看板。", en: "Strong analysts work backwards from the decision and land on which SKU to cut and which warehouse to refill; weak ones ship year-over-year dashboards." },
    followups: [
      { zh: "你给的建议买手最后照做了吗，结果怎样？", en: "Did the buyer actually follow your recommendation, and what happened?" },
      { zh: "促销期的数据你怎么剔掉影响再看基线？", en: "How do you strip promo periods out to see the baseline?" },
    ],
  },

  /* ── 大数据平台 (bigdata) ── */
  "bd-ingest": {
    screens: { zh: "能不能把埋点规范立起来，接入管线做到不丢数据、不重复上报，客户端和库表变更都接得住。", en: "Can build tracking specs and ingestion pipelines that don't lose or duplicate records and survive client and schema changes." },
    asks: [
      { zh: "一个新业务要埋点，你怎么定事件和属性规范？", en: "A new product needs tracking — how do you define the event and property spec?" },
      { zh: "数据库变更捕获怎么接，全量和增量怎么衔接？", en: "How do you wire up CDC, and how do the initial snapshot and the incremental stream join up?" },
      { zh: "客户端在弱网和进程被杀的时候，上报怎么保证不丢？", en: "How do you avoid losing client events on flaky networks or app kills?" },
      { zh: "上游改了埋点字段没通知你，你怎么发现？", en: "Upstream changed a tracked field without telling you — how do you find out?" },
    ],
    insider: { zh: "强的人先把事件定义和版本管起来再写代码，弱的人来一个需求加一个事件，半年后没人说得清指标是从哪个埋点来的。", en: "Strong ingestion engineers version event definitions before writing code; weak ones add an event per request until nobody can say which metric came from which hit." },
    followups: [
      { zh: "丢数和重复上报你分别怎么定位，拿什么对账？", en: "How do you separately localise loss and duplication, and what do you reconcile against?" },
      { zh: "你的管线是至少一次还是恰好一次，为什么这么选？", en: "Is your pipeline at-least-once or exactly-once, and why?" },
    ],
  },
  "bd-rt": {
    screens: { zh: "能不能把实时任务跑稳，乱序、迟到数据、状态膨胀和反压这几件事真处理过。", en: "Can keep streaming jobs stable — out-of-order events, late data, state growth and backpressure all handled for real." },
    asks: [
      { zh: "数据乱序又有迟到，你的水位线和窗口怎么设？", en: "Events arrive out of order and late — how do you set watermarks and windows?" },
      { zh: "任务出现反压，你从哪里开始查？", en: "A job is under backpressure — where do you start looking?" },
      { zh: "状态越跑越大，你怎么控？", en: "State keeps growing — how do you bound it?" },
      { zh: "同一个指标实时和离线算出来不一致，你怎么对？", en: "The same metric differs between the streaming and batch paths — how do you reconcile?" },
    ],
    insider: { zh: "强的人讲得出自己任务的状态大小、检查点耗时和恢复时长，弱的人只说用了 Flink，出问题就重启。", en: "Strong streaming engineers can quote their state size, checkpoint duration and recovery time; weak ones say they used Flink and restart when it breaks." },
    followups: [
      { zh: "一次重启之后下游出现重复数据，你怎么让它幂等？", en: "A restart duplicated records downstream — how do you make consumers idempotent?" },
      { zh: "你的检查点间隔为什么设成这个值？", en: "Why is your checkpoint interval set where it is?" },
    ],
  },
  "bd-platform": {
    screens: { zh: "能不能把湖仓底座选对建成，表格式、小文件、查询性能和成本都真算过。", en: "Can pick and land a lakehouse foundation with table format, small files, query performance and cost all worked out." },
    asks: [
      { zh: "你为什么选这套表格式，和另外两家比差在哪？", en: "Why this table format, and where does it lose to the other two?" },
      { zh: "小文件太多把查询拖慢了，你怎么治？", en: "Small files are dragging queries down — how do you fix it?" },
      { zh: "存储和计算的成本你怎么算，省下来的是哪一块？", en: "How do you account for storage and compute cost, and which part did you actually save?" },
      { zh: "一张表的结构要改，怎么让下游不炸？", en: "A table's schema has to change — how do you keep downstream from breaking?" },
    ],
    insider: { zh: "强的人说得清自己平台的查询延迟、成本曲线和分区设计的取舍，弱的人照着文档搭一套，跑不快也说不出为什么。", en: "Strong platform engineers can state their query latency, cost curve and the tradeoff behind the partition design; weak ones follow the docs and can't say why it's slow." },
    followups: [
      { zh: "你说的性能提升，是同一份数据、同一个查询比出来的吗？", en: "Was that speedup measured on the same data and the same query?" },
      { zh: "湖和仓两套并存的那段时间，指标口径怎么对齐？", en: "While lake and warehouse ran in parallel, how did you keep definitions aligned?" },
    ],
  },
  "bd-dba": {
    screens: { zh: "能不能把集群跑稳，扩容、故障恢复和容量预估都自己扛过一遍。", en: "Can keep the cluster up, having personally owned scaling, failure recovery and capacity forecasting." },
    asks: [
      { zh: "集群某个节点挂了，你的处理顺序是什么？", en: "A node in the cluster dies — what's your order of operations?" },
      { zh: "容量规划你怎么做，什么时候决定扩容？", en: "How do you do capacity planning, and when do you decide to scale out?" },
      { zh: "一个查询把集群拖垮了，你怎么隔离和限流？", en: "One query took the cluster down — how do you isolate and throttle?" },
      { zh: "备份和恢复你实际演练过吗，恢复要多久？", en: "Have you actually rehearsed a restore, and how long does it take?" },
    ],
    insider: { zh: "强的人有容量水位线和演练记录，说得出上次故障恢复用了多久，弱的人等到磁盘写满才发现要扩容。", en: "Strong ops keep capacity thresholds and drill records and can quote the last incident's recovery time; weak ones find out they need capacity when the disks fill." },
    followups: [
      { zh: "最长的那次故障持续多久，卡在哪一步？", en: "What was your longest outage, and which step held it up?" },
      { zh: "半夜的告警你收到多少条，哪些是噪声？", en: "How many pages do you get overnight, and which are noise?" },
    ],
  },
  "bd-warehouse": {
    screens: { zh: "能不能把杂乱的原始数据分层建成别人敢用的模型，口径统一、后面还改得动。", en: "Can layer messy raw data into models other people trust, with consistent definitions and room to change." },
    asks: [
      { zh: "你的分层是怎么划的，每层放什么、不放什么？", en: "How do you split your layers — what belongs in each, and what doesn't?" },
      { zh: "一个维度是缓慢变化的，你怎么留历史？", en: "A dimension changes slowly — how do you keep history?" },
      { zh: "同一个指标各业务口径不一样，你怎么统一？", en: "Business units define the same metric differently — how do you converge them?" },
      { zh: "宽表和星型模型你怎么选？", en: "Wide table or star schema — how do you choose?" },
    ],
    insider: { zh: "强的人先把业务过程和口径定清楚再动手建模，弱的人一层套一层加宽表，最后谁也不敢删。", en: "Strong modellers pin down the business process and the definitions before building; weak ones stack wide table on wide table until nobody dares delete one." },
    followups: [
      { zh: "你的模型上线后被下游改成什么样了，为什么？", en: "What did downstream teams turn your model into after launch, and why?" },
      { zh: "口径变了，历史数据要不要重跑，你怎么定？", en: "When a definition changes, do you backfill history — how do you decide?" },
    ],
  },
  "bd-dev": {
    screens: { zh: "能不能把任务写对写快，数据倾斜、任务超时和资源浪费都真调过。", en: "Can write jobs that are correct and fast, having actually tuned skew, timeouts and wasted resources." },
    asks: [
      { zh: "一个任务出现数据倾斜，你怎么定位、怎么解？", en: "A job has data skew — how do you locate and fix it?" },
      { zh: "一个跑三小时的任务你优化到多久，改了什么？", en: "You cut a three-hour job to what, and what did you change?" },
      { zh: "上游延迟导致你的任务赶不上产出时间，你怎么办？", en: "Upstream is late and your job will miss its deadline — what do you do?" },
      { zh: "任务的重跑和补数逻辑你怎么定？", en: "How do you design rerun and backfill logic for a job?" },
    ],
    insider: { zh: "强的人看执行计划和资源用量找瓶颈，弱的人靠加内存、加并发硬扛过去。", en: "Strong developers read the execution plan and resource usage to find the bottleneck; weak ones throw memory and parallelism at it." },
    followups: [
      { zh: "那次优化省了多少资源，怎么核出来的？", en: "How much resource did that optimisation save, and how was it verified?" },
      { zh: "补数的时候怎么保证不重复、不遗漏？", en: "During a backfill, how do you guarantee no duplicates and no gaps?" },
    ],
  },
  "bd-analyst": {
    screens: { zh: "能不能把模糊的业务问题拆成查得动的问题，给出让人敢照着做决定的结论。", en: "Can turn a vague business question into a queryable one and land a finding someone will act on." },
    asks: [
      { zh: "一个核心指标一夜之间掉了 20%，你怎么查？", en: "A core metric dropped 20% overnight — how do you investigate?" },
      { zh: "讲一个你的分析真的改变了业务决策的例子。", en: "Walk me through an analysis of yours that actually changed a decision." },
      { zh: "实验结果不显著，业务方还想上，你怎么说？", en: "The experiment isn't significant but the team still wants to ship — what do you say?" },
      { zh: "相关和因果你怎么分，举一个你踩过的例子。", en: "How do you separate correlation from causation — give me one you got wrong." },
    ],
    insider: { zh: "强的人先问这个结论要支持什么决定，弱的人拿到需求就跑数，交一堆图表让业务方自己看。", en: "Strong analysts ask which decision the finding has to support first; weak ones start querying on receipt and hand over charts for the business to interpret." },
    followups: [
      { zh: "那次结论如果反过来，你的建议会变吗？", en: "If that finding had gone the other way, would your recommendation change?" },
      { zh: "你怎么排除是口径变化或者埋点变更造成的波动？", en: "How do you rule out a definition change or a tracking change causing the swing?" },
    ],
  },
  "bd-bi": {
    screens: { zh: "能不能把指标口径定住、看板做得有人真在用，而不是攒一堆没人打开的报表。", en: "Can lock down the metric layer and build dashboards people actually open, instead of piling up reports." },
    asks: [
      { zh: "一个指标的口径你怎么定，谁来确认？", en: "How do you define a metric, and who signs off?" },
      { zh: "两个部门同一个指标的数对不上，你怎么处理？", en: "Two departments' numbers for the same metric don't match — how do you handle it?" },
      { zh: "看板做完没人用，你怎么办？", en: "The dashboard shipped and nobody uses it — what now?" },
      { zh: "报表查得慢，你从哪几层优化？", en: "Reports are slow — which layers do you optimise?" },
    ],
    insider: { zh: "强的人先把指标定义和责任人定下来，弱的人有求必应做报表，最后一个指标好几个版本。", en: "Strong BI engineers converge definitions and name an owner first; weak ones build every report requested until one metric has several versions." },
    followups: [
      { zh: "你的看板每天多少人在看，都是谁？", en: "How many people open your dashboard daily, and who are they?" },
      { zh: "那批下线的报表，你怎么说服业务方的？", en: "How did you convince the business to retire those reports?" },
    ],
  },
  "bd-ds": {
    screens: { zh: "能不能把业务问题转成建得出来、上得了线的模型，还说得清值多少钱。", en: "Can turn a business problem into a model that can be built and shipped, and say what it's worth." },
    asks: [
      { zh: "你的模型上线后比基线好多少，怎么验证的？", en: "How much better is your model than the baseline in production, and how was that validated?" },
      { zh: "样本不平衡、标签又脏，你怎么处理？", en: "Labels are dirty and classes imbalanced — how do you handle it?" },
      { zh: "业务方要可解释，效果要让一步，你怎么定？", en: "The business wants interpretability at some cost to performance — how do you decide?" },
      { zh: "一个模型上线三个月效果衰减，你怎么查？", en: "A model decayed three months after launch — how do you investigate?" },
    ],
    insider: { zh: "强的人拿对照实验和业务收益说话，弱的人只报离线指标，说不清上线之后值多少钱。", en: "Strong data scientists argue with holdout experiments and business impact; weak ones report offline scores and can't say what it's worth live." },
    followups: [
      { zh: "你说的收益，业务方或者财务认吗？", en: "Does the business owner or finance accept that impact number?" },
      { zh: "特征里有没有用到预测那一刻拿不到的信息？", en: "Do any features use information unavailable at prediction time?" },
    ],
  },
  "bd-product": {
    screens: { zh: "能不能在一堆取数需求里判断该建什么能力，把数据做成产品而不是需求池。", en: "Can judge which capability to build out of a pile of ad-hoc data requests, making data a product rather than a queue." },
    asks: [
      { zh: "一堆临时取数需求，你怎么判断哪些该做成产品？", en: "A stack of ad-hoc pull requests — how do you decide which to productise?" },
      { zh: "数据平台的优先级你怎么排，用什么衡量做得值？", en: "How do you prioritise the data platform, and how do you measure whether it was worth it?" },
      { zh: "指标口径上业务和技术各执一词，你怎么拍？", en: "Business and engineering disagree on a metric definition — how do you rule?" },
      { zh: "你做过的数据产品，谁在用，用出了什么结果？", en: "A data product you built — who uses it, and what came of it?" },
    ],
    insider: { zh: "强的人说得出自己产品有多少人在用、替业务省下多少时间，弱的人把工作汇报成上线了多少张看板。", en: "Strong data PMs can quote users and the hours they saved the business; weak ones report how many dashboards shipped." },
    followups: [
      { zh: "那个功能上线后使用率多少，没人用的部分你怎么处理？", en: "What's the adoption rate after launch, and what do you do with the unused parts?" },
      { zh: "你砍掉过什么需求，怎么跟需求方谈的？", en: "What have you killed, and how did you tell the requester?" },
    ],
  },
  "bd-govern": {
    screens: { zh: "能不能在没有强制权力的位置上，把质量规则和权限真落进管线，而不是发一份规范就完事。", en: "Can get quality rules and access controls into the pipelines from a seat with no authority, not just publish a standard." },
    asks: [
      { zh: "数据质量规则你怎么定，卡在哪一层？", en: "How do you set data quality rules, and at which layer do they block?" },
      { zh: "一张核心表出了脏数据，你的排查和归责流程是什么？", en: "Dirty data landed in a core table — what's your triage and accountability flow?" },
      { zh: "血缘你怎么采，采不全的那部分怎么补？", en: "How do you collect lineage, and how do you fill the gaps?" },
      { zh: "权限收紧后业务方抱怨取不到数，你怎么平衡？", en: "Access got tighter and the business can't get its data — how do you balance it?" },
    ],
    insider: { zh: "强的人把规则做成上线前的卡口和自动检测，弱的人靠发规范、出事之后追责。", en: "Strong governance leads turn rules into pre-release gates and automated checks; weak ones circulate a standard and assign blame after the fact." },
    followups: [
      { zh: "治理之后质量指标从多少变到了多少？", en: "After governance, what did the quality metrics move from and to?" },
      { zh: "有团队不配合，你靠什么推动？", en: "A team won't cooperate — what leverage do you have?" },
    ],
  },

  /* ── 物联网 / IoT (iot) ── */
  "iot-embed": {
    screens: { zh: "能不能在内存和功耗都很紧的芯片上把固件写稳，远程升级失败也不会把设备刷成砖。", en: "Can write stable firmware on a chip tight on RAM and power, and update over the air without bricking." },
    asks: [
      { zh: "一个电池设备的功耗你怎么降，量到了多少？", en: "How do you cut power draw on a battery device, and what did you measure it down to?" },
      { zh: "空中升级你怎么做，升级过程中断电了怎么办？", en: "How does your OTA work, and what happens if power drops mid-update?" },
      { zh: "一个偶发死机，实验室复现不出来，你怎么查？", en: "An intermittent hang you can't reproduce on the bench — how do you chase it?" },
      { zh: "中断和任务优先级你怎么排，遇到过优先级反转吗？", en: "How do you assign interrupt and task priorities — ever hit priority inversion?" },
    ],
    insider: { zh: "强的人用示波器、逻辑分析仪和日志把偶发问题定住，弱的人加一堆打印，问题好了也说不清为什么。", en: "Strong embedded engineers pin intermittent bugs with a scope, a logic analyser and logs; weak ones sprinkle prints and never learn why it stopped." },
    followups: [
      { zh: "你说的功耗数据是哪种工况下测的？", en: "Under what duty cycle was that power figure measured?" },
      { zh: "现场那批设备起不来了，你的回滚方案是什么？", en: "A field batch bricked — what's your rollback path?" },
    ],
  },
  "iot-hw": {
    screens: { zh: "能不能把板子设计成量产做得出、认证过得去，器件选型经得起供货和成本的推敲。", en: "Can design a board that manufactures and certifies, with component choices that survive supply and cost scrutiny." },
    asks: [
      { zh: "你这版板子改了几次，每次是因为什么？", en: "How many revisions did this board take, and what drove each one?" },
      { zh: "电磁兼容测试没过，你怎么定位、怎么整改？", en: "It failed EMC — how do you localise and fix it?" },
      { zh: "一颗主芯片停产或者涨价，你怎么换？", en: "A main chip goes end-of-life or spikes in price — how do you swap it?" },
      { zh: "户外设备的防水防尘和温漂你怎么处理？", en: "How do you handle ingress protection and temperature drift on outdoor units?" },
    ],
    insider: { zh: "强的人从量产、认证和供货倒推着选器件，弱的人只按功能选，样机能跑就交出去。", en: "Strong hardware engineers choose parts backwards from production, certification and supply; weak ones pick on function and hand over a working prototype." },
    followups: [
      { zh: "你的物料成本降了多少，牺牲了什么？", en: "How much bill-of-materials cost did you take out, and what did you give up?" },
      { zh: "这颗替代料你验证到了什么程度？", en: "How far did you qualify the alternate part?" },
    ],
  },
  "iot-edge": {
    screens: { zh: "能不能想清楚哪些计算留在边缘、哪些送云端，断网的时候现场还能自己跑。", en: "Can reason about what computes at the edge and what goes to the cloud, and keep the site running when the link drops." },
    asks: [
      { zh: "哪些逻辑你放在边缘，判断依据是什么？", en: "Which logic sits at the edge, and on what basis?" },
      { zh: "网关断网两小时，数据和控制怎么办？", en: "The gateway is offline for two hours — what happens to data and control?" },
      { zh: "上千个网关的程序和模型怎么远程更新？", en: "How do you update software and models on a thousand gateways remotely?" },
      { zh: "边缘设备资源有限，模型怎么裁？", en: "Resources are tight on the edge box — how do you shrink the model?" },
    ],
    insider: { zh: "强的人拿延迟、带宽成本和断网可用性算这条边界，弱的人凭感觉把能搬的都搬到边缘。", en: "Strong edge engineers draw that boundary with latency, bandwidth cost and offline availability; weak ones push whatever can move to the edge on instinct." },
    followups: [
      { zh: "断网期间攒下的数据回传时，怎么防止把云端打垮？", en: "When the backlog flushes after reconnect, how do you keep it from flooding the cloud?" },
      { zh: "边缘和云端的规则不一致时以谁为准？", en: "When edge and cloud rules disagree, which wins?" },
    ],
  },
  "iot-comm": {
    screens: { zh: "能不能在真实环境的干扰和遮挡下把连接做稳，制式选型说得出取舍。", en: "Can keep connectivity stable through real-world interference and obstruction, and defend the radio choice." },
    asks: [
      { zh: "这个场景你选哪种无线制式，为什么不选另外两种？", en: "Which radio technology for this deployment, and why not the other two?" },
      { zh: "现场丢包掉线，你怎么分清是射频、协议还是环境问题？", en: "Packet loss and dropouts on site — how do you tell RF from protocol from environment?" },
      { zh: "几百个节点组网，你怎么防止互相干扰？", en: "Hundreds of nodes in one network — how do you avoid mutual interference?" },
      { zh: "功耗和上报频率怎么折中，电池要撑几年？", en: "How do you trade power against reporting interval when the battery has to last years?" },
    ],
    insider: { zh: "强的人手里有现场实测数据，说得出接收灵敏度、丢包率和真实覆盖距离，弱的人照搬芯片手册上的理论值。", en: "Strong RF engineers carry field measurements — sensitivity, packet loss, real range; weak ones quote the datasheet." },
    followups: [
      { zh: "手册上的距离和你实测差多少，差在哪？", en: "How far off is the datasheet range from your field result, and why?" },
      { zh: "现场有别的设备抢同一个频段，你怎么办？", en: "Another system is on the same band on site — what do you do?" },
    ],
  },
  "iot-platform": {
    screens: { zh: "能不能撑住海量设备长连接和批量升级，设备身份、影子和离线判定都设计过。", en: "Can hold up mass device connections and firmware rollouts, having designed identity, shadow and offline state." },
    asks: [
      { zh: "百万级设备长连接，你的接入层怎么设计？", en: "A million devices on persistent connections — how do you design the ingress tier?" },
      { zh: "设备批量重连把服务打垮过吗，你怎么防？", en: "Has a mass reconnect ever taken the service down, and how do you prevent it?" },
      { zh: "设备影子和指令下发怎么保证最终执行到？", en: "How do device shadow and command delivery guarantee eventual execution?" },
      { zh: "设备离线怎么判定，误判会造成什么？", en: "How do you decide a device is offline, and what does a false call cost?" },
    ],
    insider: { zh: "强的人把重连风暴和弱网当成常态来设计，弱的人按普通网页服务的思路做接入。", en: "Strong platform engineers design for reconnect storms and flaky links as the normal case; weak ones build ingress like an ordinary web service." },
    followups: [
      { zh: "一次固件批量升级你怎么灰度，失败怎么回滚？", en: "How do you canary a mass firmware rollout, and roll back a failure?" },
      { zh: "指令下发失败的那些设备，你怎么补上？", en: "The devices whose commands failed — how do you catch them up?" },
    ],
  },
  "iot-data": {
    screens: { zh: "能不能把时序数据存得下、查得快，告警调到既不漏报也不刷屏。", en: "Can store and query time-series at volume, and tune alerting that neither misses nor floods." },
    asks: [
      { zh: "时序数据你怎么存，降采样和保留策略怎么定？", en: "How do you store time-series, and how do you set downsampling and retention?" },
      { zh: "告警太多没人看，你怎么收敛？", en: "Alerts are too noisy for anyone to read — how do you consolidate?" },
      { zh: "传感器数据跳变和缺失，你怎么处理？", en: "Sensor readings spike and drop out — how do you handle that?" },
      { zh: "规则引擎的规则谁来配，配错了拿什么兜？", en: "Who authors the rules in the rule engine, and what catches a bad one?" },
    ],
    insider: { zh: "强的人拿误报率和漏报率调阈值，弱的人阈值一设就不管，最后现场把告警全关了。", en: "Strong IoT data engineers tune thresholds against false-positive and miss rates; weak ones set a threshold once until the site turns alerting off entirely." },
    followups: [
      { zh: "你的告警里有多少条最后真有人处理？", en: "What share of your alerts actually got acted on?" },
      { zh: "设备时间不准导致数据错位，你怎么校？", en: "Device clocks drift and misalign the data — how do you correct it?" },
    ],
  },
  "iot-app": {
    screens: { zh: "能不能把设备数据做成现场的人真用得下去的界面，实时性和异常状态都照顾到。", en: "Can turn device data into a screen the people on site will actually use, with live updates and abnormal states handled." },
    asks: [
      { zh: "上千个点位的实时看板，你怎么保证不卡？", en: "A live dashboard with thousands of tags — how do you keep it responsive?" },
      { zh: "设备离线或者数据延迟，界面上怎么表达？", en: "A device goes offline or data lags — how does the UI say so?" },
      { zh: "现场工人不看手机只看大屏，你怎么设计？", en: "Workers on the floor watch a wall display, not a phone — how do you design for that?" },
      { zh: "控制指令从界面发出去，怎么让人知道到底执行了没有？", en: "A control command goes out from the UI — how does the operator know it executed?" },
    ],
    insider: { zh: "强的人去过现场，知道操作的人戴着手套、光线还很差，弱的人按后台管理系统的套路堆表格。", en: "Strong IoT app developers have been on site and know the operator wears gloves in bad light; weak ones lay out tables like a back-office admin panel." },
    followups: [
      { zh: "那个界面上线后现场怎么反馈的，你改了什么？", en: "What did the site say after launch, and what did you change?" },
      { zh: "断网时界面上还是几分钟前的数，你怎么标注？", en: "Offline, the screen shows data minutes old — how do you label that?" },
    ],
  },
  "iot-solution": {
    screens: { zh: "能不能在客户现场把需求、可行性和成本一起谈定，方案交得出去也落得下去。", en: "Can settle requirements, feasibility and cost with the customer on site, and hand over something that lands." },
    asks: [
      { zh: "客户要的功能现有平台做不到，你怎么谈？", en: "The customer wants what the platform can't do — how do you handle the conversation?" },
      { zh: "一个项目的硬件、施工和运维成本你怎么估？", en: "How do you cost hardware, installation and ongoing service on a project?" },
      { zh: "现场环境和方案假设不一样，你怎么改？", en: "The site doesn't match your design assumptions — how do you adapt?" },
      { zh: "一个失败的项目，卡在哪，你的责任是什么？", en: "A project that failed — where did it stall, and what was your part?" },
    ],
    insider: { zh: "强的人在签合同之前就把现场的坑摸清楚，弱的人先答应下来，交付时才发现做不到。", en: "Strong solutions engineers walk the site and find the traps before the contract is signed; weak ones say yes and discover it at delivery." },
    followups: [
      { zh: "你估的成本和最后实际差多少，差在哪？", en: "How far off was your cost estimate, and where?" },
      { zh: "客户的验收标准怎么写的，谁签字？", en: "How is the acceptance criterion written, and who signs it?" },
    ],
  },
  "iot-pm": {
    screens: { zh: "能不能把硬件、连接和软件的账一起算，选对场景并说清客户为什么愿意付钱。", en: "Can add up hardware, connectivity and software economics together, pick the right use case and say why anyone pays." },
    asks: [
      { zh: "你这个产品的成本结构是什么，硬件、流量卡和云各占多少？", en: "What's the cost structure — how much is hardware, SIM data and cloud?" },
      { zh: "一个场景你怎么判断值不值得做？", en: "How do you judge whether a use case is worth building?" },
      { zh: "硬件已经量产了，需求变了怎么办？", en: "Hardware is already in production and the requirement changes — what now?" },
      { zh: "设备卖出去之后的服务费怎么收，客户认吗？", en: "How do you charge for service after the device is sold, and does the customer accept it?" },
    ],
    insider: { zh: "强的人提前把硬件迭代慢、装到现场就难改这件事算进方案，弱的人按软件产品的节奏排需求。", en: "Strong IoT PMs price in that hardware iterates slowly and is hard to change once installed; weak ones plan the roadmap on a software cadence." },
    followups: [
      { zh: "一台设备一年的连接成本是多少？", en: "What does connectivity cost per device per year?" },
      { zh: "已经装在客户现场的老设备怎么兼容新功能？", en: "How do older units already in the field get the new feature?" },
    ],
  },
  "iot-sec": {
    screens: { zh: "能不能在便宜的硬件上把设备身份和固件保护做到位，又不把成本和产线拖住。", en: "Can get device identity and firmware protection right on cheap hardware without stalling cost or the production line." },
    asks: [
      { zh: "设备的身份和密钥怎么发放，产线上怎么写进去？", en: "How are device identities and keys issued, and how are they written on the line?" },
      { zh: "固件被人扒下来逆向，你有哪些防护？", en: "Someone pulls the firmware and reverses it — what protections do you have?" },
      { zh: "一批已经在现场的设备发现漏洞，你怎么修？", en: "A vulnerability is found in a batch already deployed — how do you patch it?" },
      { zh: "加密带来的开销在低功耗设备上怎么权衡？", en: "How do you trade the overhead of encryption against a low-power device?" },
    ],
    insider: { zh: "强的人从产线上注入密钥一路管到现场升级，弱的人在通信上加个加密就说安全做完了。", en: "Strong IoT security engineers own the chain from key injection on the line to field updates; weak ones encrypt the transport and call it done." },
    followups: [
      { zh: "设备出厂之后密钥还能不能轮换，怎么换？", en: "Can keys be rotated after the unit ships, and how?" },
      { zh: "那次漏洞最终有多少设备升级上了，剩下的怎么办？", en: "How many devices actually took that patch, and what about the rest?" },
    ],
  },
};
