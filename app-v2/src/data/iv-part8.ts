import type { AtlasInterview } from "./atlas";

/* ============================================================================
   Interview intel — finance (20 seats, front/middle/back office stack) and
   infosec (12 seats, NIST CSF hub). Both maps had zero coverage in the
   2026.07.31 audit. Keyed by role id, resolved through ATLAS_INTERVIEW.
   ============================================================================ */

export const IV_PART8: Record<string, AtlasInterview> = {
  /* ── 金融 · 财务审计 (assure) ── */
  "fi-audit": {
    screens: { zh: "是否真按风险导向做审计，能从账里找出问题，而不是照着程序表打勾。", en: "Whether they audit risk-first and actually find issues in the numbers, instead of ticking through a program." },
    asks: [
      { zh: "收入这个科目你怎么设计审计程序，函证回不来你换什么办法？", en: "How do you design procedures over revenue, and what alternatives do you run when confirmations never come back?" },
      { zh: "你怎么判断一家公司的存货跌价准备计提够不够？", en: "How do you judge whether an inventory write-down provision is adequate?" },
      { zh: "讲一次你查出来的审计差异，最后和管理层怎么谈的？", en: "Walk me through an audit difference you found and how you settled it with management." },
      { zh: "重要性水平你怎么定，实质性程序的样本量怎么来的？", en: "How do you set materiality, and how do you size samples for substantive testing?" }
    ],
    insider: { zh: "强的人从业务实质倒推账务处理站不站得住，弱的人把底稿做齐就以为审完了。", en: "Strong auditors reason from business substance back to the accounting; weak ones think a complete workpaper file means the audit is done." },
    followups: [
      { zh: "管理层坚持不调整，你的底线在哪，出什么意见？", en: "Management refuses to adjust — where is your line, and what opinion do you issue?" },
      { zh: "分析性程序做出来的偏差，你怎么分清是正常波动还是舞弊信号？", en: "When analytics throw a variance, how do you tell normal fluctuation from a fraud signal?" }
    ]
  },
  "fi-corpfin": {
    screens: { zh: "能不能把经营数据做成管理层敢拿去做决策的预测，每个口径都说得清来源。", en: "Can they turn operating data into forecasts management will actually decide on, with every definition traceable." },
    asks: [
      { zh: "滚动预测你怎么搭，预算和实际差得远时你怎么归因？", en: "How do you build a rolling forecast, and how do you attribute a large budget-to-actual variance?" },
      { zh: "三张表联动的模型你怎么做，现金流量表怎么和资产负债表对上？", en: "How do you build a three-statement model, and how does the cash flow statement tie back to the balance sheet?" },
      { zh: "业务部门要上一个新项目，你怎么算回报、用什么口径把它拒掉？", en: "A business unit pitches a new project — how do you run the returns, and on what basis do you say no?" },
      { zh: "讲一次你发现的成本异常，是怎么查出来的？", en: "A cost anomaly you caught — how did you find it?" }
    ],
    insider: { zh: "强的人讲得出每个数字的口径和假设从哪来，弱的人只会把系统导出的表拼在一起。", en: "Strong analysts can name the definition and source behind every number; weak ones just staple system exports together." },
    followups: [
      { zh: "预测和实际差了两成，复盘时你改的是假设还是模型？", en: "Off by twenty percent — did you fix the assumption or the model?" },
      { zh: "销售口径和财务口径不一致，你对外报哪一个？", en: "Sales numbers and finance numbers disagree — which one do you report?" }
    ]
  },

  /* ── 金融 · 风控合规 (control) ── */
  "fi-risk": {
    screens: { zh: "风险计量的功底，以及能不能把限额定到业务愿意执行、又真兜得住的位置。", en: "Real measurement chops, plus limits the desk will actually respect and that still hold in a shock." },
    asks: [
      { zh: "风险价值和预期尾部损失你都用过吗，各自在什么情况下会失效？", en: "You have used both VaR and expected shortfall — where does each one break down?" },
      { zh: "一个交易台连续贴着限额但没超，你怎么处理？", en: "A desk keeps running right up against its limit without breaching — what do you do?" },
      { zh: "压力测试的情景你怎么设计，历史情景和假设情景怎么搭配？", en: "How do you design stress scenarios, and how do you mix historical with hypothetical ones?" },
      { zh: "模型验证你怎么做，回溯检验的例外超标时怎么定性？", en: "How do you validate a model, and how do you conclude when backtesting exceptions exceed tolerance?" }
    ],
    insider: { zh: "强的人清楚模型在哪些假设下会崩、并提前备好替代口径，弱的人报一个数字却说不清置信水平和持有期。", en: "Strong risk managers know which assumptions blow up the model and bring a fallback; weak ones quote a number without the confidence level or holding period." },
    followups: [
      { zh: "前台说你的限额太紧、影响做生意，你怎么谈？", en: "The desk says your limits are strangling the business — how do you negotiate?" },
      { zh: "压力期相关性集体上跳，你的分散化假设还成立吗？", en: "Correlations all jump toward one in a stress — does your diversification assumption survive?" }
    ]
  },
  "fi-compliance": {
    screens: { zh: "能不能把监管条文翻成可执行的控制点，也顶得住业务要放行的压力。", en: "Can they turn regulation into controls people can actually run, and hold the line when the business pushes." },
    asks: [
      { zh: "客户尽职调查里实际受益人你怎么认定，穿透不下去怎么办？", en: "How do you establish the ultimate beneficial owner in CDD, and what do you do when the structure won't unwrap?" },
      { zh: "反洗钱监测规则误报太多，你怎么调阈值又不放过该报的？", en: "AML monitoring throws too many false positives — how do you tune without losing true hits?" },
      { zh: "一笔可疑交易从发现到报送走哪几步，时限是什么？", en: "Walk a suspicious transaction from detection to filing — what are the steps and the deadlines?" },
      { zh: "业务部门要做一个新产品，你的合规意见怎么出？", en: "The business wants to launch a new product — how do you write your compliance opinion?" }
    ],
    insider: { zh: "强的人分得清哪些是硬红线、哪些能用流程设计缓释，弱的人一律说不许做或者一律放行。", en: "Strong officers separate hard prohibitions from what process design can mitigate; weak ones either block everything or wave everything through." },
    followups: [
      { zh: "大客户被列入名单但业务已经开展，存量你怎么处置？", en: "A major client hits a sanctions list mid-relationship — what happens to the existing exposure?" },
      { zh: "监管现场检查提出的问题，整改方案怎么写才不会被打回？", en: "After an on-site examination finding, how do you write a remediation plan that won't be sent back?" }
    ]
  },

  /* ── 金融 · 承保 (underwrite) ── */
  "fi-actuary": {
    screens: { zh: "定价和准备金评估的技术细节是否过硬，以及假设变一档对结果的影响说不说得清。", en: "Technical depth in pricing and reserving, and whether they can quantify what one notch of assumption change does." },
    asks: [
      { zh: "准备金你用哪几种方法评估，链梯法在什么情况下会失真？", en: "Which reserving methods do you run, and when does chain ladder mislead you?" },
      { zh: "一款产品的费率怎么定，纯风险保费和附加费用怎么拆？", en: "How do you set a rate, and how do you split the risk premium from the expense and profit loading?" },
      { zh: "赔付率或死亡率假设你怎么选，经验数据不够时怎么办？", en: "How do you pick a loss-ratio or mortality assumption when your own experience data is thin?" },
      { zh: "新准则下的合同服务边际对你的定价假设有什么约束？", en: "Under IFRS 17, how does the contractual service margin constrain your pricing assumptions?" }
    ],
    insider: { zh: "强的人讲得清每个假设的来源和敏感度，弱的人只会跑一遍模型报出一个数。", en: "Strong actuaries can source and stress every assumption; weak ones just run the model and read out a number." },
    followups: [
      { zh: "准备金评估结果和管理层的利润目标差很多，你怎么谈？", en: "Your reserve indication is far off management's profit target — how do you handle that conversation?" },
      { zh: "尾部长的险种，你怎么判断已发生未报案的估计够不够？", en: "On a long-tail line, how do you know your IBNR estimate is sufficient?" }
    ]
  },
  "fi-underwriter": {
    screens: { zh: "能不能在风险和保费之间做出敢签字的判断，而不是一味拒保或者照单全收。", en: "Can they make a call they'll sign their name to, rather than declining everything or writing everything." },
    asks: [
      { zh: "一份高风险的投保申请，你会加什么条件、免赔和费率怎么定？", en: "A high-hazard submission comes in — what terms do you attach, and how do you set the deductible and rate?" },
      { zh: "逆选择和道德风险的迹象你怎么识别？", en: "How do you spot adverse selection and moral hazard in a submission?" },
      { zh: "再保安排对你的承保决定有什么影响，什么情况下必须分出去？", en: "How does the reinsurance program shape your decision, and when must you cede?" },
      { zh: "讲一个你拒保、后来证明判断对了的案子，你当时看的是什么？", en: "A risk you declined that later proved you right — what did you see?" }
    ],
    insider: { zh: "强的人说得出自己签的单和整个组合赔付率的关系，弱的人只会按核保手册逐条打勾。", en: "Strong underwriters connect the risks they wrote to the loss ratio of the book; weak ones just tick down the guidelines." },
    followups: [
      { zh: "销售说这单不签客户就走，你怎么回？", en: "The producer says the client walks if you don't write it — what's your answer?" },
      { zh: "同样一个风险续保时赔付变差了，你怎么调条件？", en: "Same risk, worse loss experience at renewal — how do you re-price or re-term it?" }
    ]
  },
  "fi-claims": {
    screens: { zh: "定损准不准、认不认得出骗保，同时不把该赔的案子拖成投诉。", en: "Accurate loss estimates, an eye for fraud, and no valid claim left to fester into a complaint." },
    asks: [
      { zh: "一个赔案的定损金额你怎么核，和修理厂报价差很多时怎么办？", en: "How do you verify a loss estimate, and what happens when the repair shop's quote is far above it?" },
      { zh: "哪些迹象会让你怀疑骗保，你怎么取证？", en: "Which indicators make you suspect fraud, and how do you build the evidence?" },
      { zh: "保单责任范围有争议，你怎么向客户解释拒赔？", en: "Coverage is disputed — how do you explain a denial to the insured?" },
      { zh: "手上案子压得多，你按什么顺序处理？", en: "Your desk is backed up — how do you sequence the files?" }
    ],
    insider: { zh: "强的人在赔付金额和客户关系之间找得到支点，弱的人要么好说话就赔、要么一律往拒赔上靠。", en: "Strong adjusters find the balance between indemnity and the relationship; weak ones either cave or reflexively deny." },
    followups: [
      { zh: "你拒赔的案子客户投诉到监管，卷宗里留了什么依据？", en: "The insured complains to the regulator about your denial — what's in the file to back you up?" },
      { zh: "定损结论被复核推翻过吗，问题出在哪？", en: "Has a reviewer overturned your estimate, and what went wrong?" }
    ]
  },

  /* ── 金融 · 研究 (research) ── */
  "fi-research": {
    screens: { zh: "有没有自己的判断和能被验证的推演，而不是把公司公告改写一遍。", en: "A real view with a falsifiable path to it, not a rewrite of the company's own disclosure." },
    asks: [
      { zh: "挑一家你覆盖的公司，讲你的盈利预测怎么搭、关键假设是哪两三个？", en: "Take a name you cover — how is your earnings model built, and what are the two or three assumptions that matter?" },
      { zh: "你给它怎么估值，为什么用这个口径而不用市盈率？", en: "How do you value it, and why that method over a simple P/E?" },
      { zh: "你和市场一致预期分歧最大的地方在哪，凭什么？", en: "Where do you differ most from consensus, and on what evidence?" },
      { zh: "你的调研怎么做，除了管理层还问谁？", en: "How do you do your fieldwork — who besides management do you talk to?" }
    ],
    insider: { zh: "强的人说得清自己可能错在哪、什么信号会让他改观点，弱的人一路看多、目标价跟着股价改。", en: "Strong analysts name what would prove them wrong; weak ones stay bullish and move the target price after the stock." },
    followups: [
      { zh: "你的目标价隐含多少倍估值，历史区间在哪？", en: "What multiple does your target price imply, and where does that sit in its history?" },
      { zh: "公司业绩证伪了你的假设，你多久调评级？", en: "Results break your assumption — how fast do you change the rating?" }
    ]
  },
  "fi-chief": {
    screens: { zh: "能不能在关键节点给出有立场的判断，还带得动团队、扛得住机构客户的检验。", en: "A call with a stance at the moments that count, plus the standing to lead a team and survive institutional scrutiny." },
    asks: [
      { zh: "你今年最重要的一个判断是什么，逆着市场的地方在哪？", en: "Your most important call this year — where did it go against the market?" },
      { zh: "团队里有人的观点和你相反，研报口径怎么处理？", en: "A team member's view contradicts yours — how do you handle what gets published?" },
      { zh: "覆盖优先级你怎么排，人手不够时先放掉谁？", en: "How do you set coverage priorities, and what gets dropped when you're short-staffed?" },
      { zh: "机构客户的排名和研究质量冲突时你怎么取舍？", en: "When client rankings and research quality pull apart, which way do you go?" }
    ],
    insider: { zh: "强的人有几个被验证过的成名判断和明确的框架，弱的人靠勤奋路演和维护关系撑住排名。", en: "Strong chiefs have a framework and a few calls the market remembers; weak ones hold their ranking on roadshow miles and relationships." },
    followups: [
      { zh: "你错得最贵的一次判断是什么，之后框架改了什么？", en: "Your costliest wrong call — what changed in your framework afterward?" },
      { zh: "新人写的报告结论不成立，你是压下来还是让他发？", en: "A junior's conclusion doesn't hold up — do you kill it or let it publish?" }
    ]
  },

  /* ── 金融 · 投资 (invest) ── */
  "fi-pm": {
    screens: { zh: "有没有可复述的投资框架，业绩归因说不说得清是能力还是行情。", en: "A framework they can restate, and attribution honest enough to separate skill from beta." },
    asks: [
      { zh: "你的超额收益来自哪里，做过归因吗，行业配置和个股选择各占多少？", en: "Where does your alpha come from — have you run attribution, and how does it split between allocation and selection?" },
      { zh: "一只重仓股跌了三成，你怎么判断该加仓还是止损？", en: "A top holding is down thirty percent — how do you decide between adding and cutting?" },
      { zh: "你的组合集中度和换手率是多少，为什么是这个水平？", en: "What are your concentration and turnover, and why at those levels?" },
      { zh: "回撤最大的那段时间你做了什么？", en: "What did you actually do through your worst drawdown?" }
    ],
    insider: { zh: "强的人说得清自己的风格在什么市场里会吃亏并守住不漂移，弱的人业绩好时讲框架、业绩差时怪市场。", en: "Strong PMs know which regime punishes their style and refuse to drift; weak ones credit the framework when up and the market when down." },
    followups: [
      { zh: "规模变大之后策略容量还够吗，风格漂移过没有？", en: "As assets grew, did capacity hold — and did the style drift?" },
      { zh: "卖出纪律是什么，上一次按纪律卖的是哪一笔？", en: "What's your sell discipline, and when did you last actually follow it?" }
    ]
  },
  "fi-buy": {
    screens: { zh: "能不能给出可下手的建议，赔率、胜率和亏钱的情形都摆得出来。", en: "A recommendation you can act on, with the odds, the hit rate and the downside case spelled out." },
    asks: [
      { zh: "推一只你现在最有把握的股票，赔率和胜率你怎么算？", en: "Pitch your highest-conviction name — how do you frame the odds and the payoff?" },
      { zh: "你和卖方分析师的分歧通常出在哪？", en: "Where do you typically diverge from the sell side?" },
      { zh: "一家公司的利润和现金流长期背离，你会查哪几处？", en: "Earnings and cash flow diverge for years — where do you dig?" },
      { zh: "你的推荐被基金经理否掉过吗，他质疑的是什么？", en: "A PM has killed one of your pitches — what was the objection?" }
    ],
    insider: { zh: "强的人先讲自己错的情形和触发条件，弱的人只讲逻辑不讲价格和赔率。", en: "Strong analysts lead with the bear case and its triggers; weak ones tell a story with no price and no odds." },
    followups: [
      { zh: "跌到什么位置说明你的逻辑错了？", en: "At what price do you conclude the thesis is wrong?" },
      { zh: "你的调研有多少是一手的，见过几个上下游？", en: "How much of your work is primary — how many suppliers and customers have you met?" }
    ]
  },
  "fi-quant": {
    screens: { zh: "是否真懂回测里的陷阱，做出来的因子在样本外和扣掉成本之后还站得住。", en: "Whether they know where backtests lie, and whether the factor survives out of sample and after costs." },
    asks: [
      { zh: "一个因子回测很漂亮，你怎么排除数据挖掘和幸存者偏差？", en: "A factor backtests beautifully — how do you rule out data snooping and survivorship bias?" },
      { zh: "交易成本和市场冲击你怎么建模，策略容量怎么估？", en: "How do you model transaction costs and market impact, and how do you size strategy capacity?" },
      { zh: "因子之间高度相关，你怎么做正交化和权重分配？", en: "Your factors are highly correlated — how do you orthogonalize and weight them?" },
      { zh: "策略上线后收益衰减，你怎么判断是失效还是正常波动？", en: "Live performance decays — how do you tell alpha decay from normal variance?" }
    ],
    insider: { zh: "强的人先把前视偏差、样本外检验和成本假设摆出来，弱的人拿一条夏普比率很高的净值曲线来汇报。", en: "Strong researchers open with lookahead bias, out-of-sample design and cost assumptions; weak ones open with a high-Sharpe equity curve." },
    followups: [
      { zh: "你的样本外数据留了多长，反复用过没有？", en: "How much out-of-sample data did you hold back, and how many times have you touched it?" },
      { zh: "换手率压一半，这个因子还剩多少收益？", en: "Halve the turnover — how much of the return is left?" }
    ]
  },

  /* ── 金融 · 交易 (trade) ── */
  "fi-trader": {
    screens: { zh: "报价和库存管理的手感，以及亏钱时的纪律，这比赚钱的故事更能说明问题。", en: "Feel for quoting and inventory, and discipline when it goes against them — that tells more than the winning trades." },
    asks: [
      { zh: "做市时买卖价差怎么定，库存偏了你怎么调报价？", en: "How do you set your bid-ask, and how do you skew quotes when inventory gets one-sided?" },
      { zh: "流动性突然消失、你手上还有大头寸，你怎么办？", en: "Liquidity vanishes while you're carrying size — what do you do?" },
      { zh: "一笔大单进来，你怎么判断对手方是不是有信息优势？", en: "A large order hits you — how do you judge whether the flow is informed?" },
      { zh: "你的止损纪律是什么，上一次触发是什么情况？", en: "What's your stop discipline, and when did it last trigger?" }
    ],
    insider: { zh: "强的人对自己的持仓风险和最差情形报得出数字，弱的人讲的全是赚钱的单子。", en: "Strong traders can quote their position risk and worst case; weak ones only narrate winners." },
    followups: [
      { zh: "你亏得最多的那一天发生了什么，之后改了什么？", en: "Your worst day — what happened, and what changed after?" },
      { zh: "隔夜头寸的限额是多少，超了谁批？", en: "What's your overnight limit, and who signs off on a breach?" }
    ]
  },
  "fi-salestrading": {
    screens: { zh: "能不能把市场观点讲成客户听得懂的交易机会，同时守住报价和额度。", en: "Can they turn a market view into a trade the client understands, while holding the price and the line." },
    asks: [
      { zh: "客户要做一个方向性头寸，你怎么给他配工具、把成本算清楚？", en: "A client wants directional exposure — how do you structure it and price the all-in cost?" },
      { zh: "你手上的产品和客户的真实需求不匹配，你怎么处理？", en: "What you're pushing doesn't fit what the client actually needs — then what?" },
      { zh: "市场剧烈波动那天你给客户打了几个电话，说的是什么？", en: "On the day the market gapped, how many clients did you call and what did you say?" },
      { zh: "交易员给的价格客户嫌贵，中间你怎么协调？", en: "The trader's price is too wide for the client — how do you bridge it?" }
    ],
    insider: { zh: "强的人清楚客户的持仓和考核压力在哪，弱的人只会转发研究观点和报价单。", en: "Strong salespeople know the client's book and what they're measured on; weak ones forward research and axe sheets." },
    followups: [
      { zh: "客户做的交易亏了钱来找你，你怎么应对？", en: "A trade you sold went against the client and they're on the phone — how do you handle it?" },
      { zh: "哪类客户你会主动少做，为什么？", en: "Which clients do you deliberately do less with, and why?" }
    ]
  },

  /* ── 金融 · 承做 (originate) ── */
  "fi-ibd": {
    screens: { zh: "尽调里能不能自己发现问题，也扛得住申报节奏和反馈意见的来回。", en: "Do they find the issues themselves in diligence, and can they carry a filing through rounds of comments." },
    asks: [
      { zh: "尽调里你发现过什么实质性问题，怎么核实、后来怎么处理？", en: "A substantive issue you surfaced in diligence — how did you verify it and how was it resolved?" },
      { zh: "一家公司的收入和现金流对不上，你会查哪几处？", en: "Revenue and cash collection don't line up — which items do you go after?" },
      { zh: "估值这块你怎么做，可比公司怎么选、什么时候相对估值不能用？", en: "How do you run valuation, how do you pick comps, and when does relative valuation stop working?" },
      { zh: "监管的反馈意见你怎么回，最难的一条是什么？", en: "How do you respond to a regulator comment letter — what was the hardest question you got?" }
    ],
    insider: { zh: "强的人知道哪些问题会卡住申报并提前解决，弱的人只会按模板改材料和调表格。", en: "Strong associates know which issues stall a filing and clear them early; weak ones just update templates and tie out schedules." },
    followups: [
      { zh: "客户不愿意披露的事项，你怎么处理？", en: "The client won't disclose something — what do you do?" },
      { zh: "项目做到一半发现硬伤，你怎么跟内核和客户说？", en: "You find a deal-breaker mid-process — how do you tell the committee and the client?" }
    ]
  },
  "fi-corprm": {
    screens: { zh: "能不能找到有真实融资需求又还得上钱的企业，并把方案组织到审批过得去。", en: "Can they find borrowers with real needs who can repay, and package credit that gets approved." },
    asks: [
      { zh: "一家企业的还款来源你怎么判断，看哪几张表、还看哪些表外信息？", en: "How do you assess a borrower's repayment source — which statements, and what do you look at outside them?" },
      { zh: "抵押担保和信用方式怎么选，第二还款来源怎么落实？", en: "Secured versus clean credit — how do you choose, and how do you nail down the secondary source of repayment?" },
      { zh: "讲一笔你做过的授信，风险点是什么、你加了哪些条件？", en: "Walk me through a facility you structured — the risks, and the covenants you attached." },
      { zh: "贷后发现企业经营变差，你怎么处理？", en: "Post-disbursement, the borrower's business deteriorates — what do you do?" }
    ],
    insider: { zh: "强的人说得清客户的资金链和上下游占款，弱的人只报规模、靠名单式营销。", en: "Strong bankers can trace the client's cash cycle and who is financing whom; weak ones report volume and work a list." },
    followups: [
      { zh: "你的客户里出过不良吗，事后看最早的信号是什么？", en: "Any of your credits go bad — with hindsight, what was the earliest signal?" },
      { zh: "审批部门不批你的方案，你怎么改？", en: "Credit turns down your structure — how do you rework it?" }
    ]
  },
  "fi-fintech": {
    screens: { zh: "能不能在监管边界内把金融产品设计出来，风险成本和体验都算得清。", en: "Can they design a financial product inside the regulatory perimeter, with risk cost and experience both quantified." },
    asks: [
      { zh: "一款信贷产品的额度和定价怎么设计，风险成本怎么算进去？", en: "How do you set limits and price a credit product, and how does risk cost enter the pricing?" },
      { zh: "你的产品涉及哪些持牌主体和资金流向，合规边界在哪？", en: "Which licensed entities and money flows does your product touch, and where's the regulatory boundary?" },
      { zh: "反欺诈和通过率的矛盾你怎么处理，盯哪几个指标？", en: "Fraud controls versus approval rate — how do you trade off, and which metrics do you watch?" },
      { zh: "支付链路上一笔钱要走哪些环节，哪里最容易出问题？", en: "Trace a payment end to end — which hop breaks most often?" }
    ],
    insider: { zh: "强的人算得清单位经济和风险成本，弱的人只讲用户增长和转化率。", en: "Strong PMs can walk the unit economics including risk cost; weak ones only talk growth and conversion." },
    followups: [
      { zh: "监管口径变了，你的产品要停掉哪一部分？", en: "The rules shift — which part of the product has to stop?" },
      { zh: "坏账超预期时你先动定价还是先动客群？", en: "Losses run hot — do you move price first or the customer cut?" }
    ]
  },

  /* ── 金融 · 分销获客 (distribute) ── */
  "fi-pb": {
    screens: { zh: "能不能进到高净值客户的核心决策圈，把家族的资产、股权和传承一起接住。", en: "Can they get inside the family's decision circle and hold assets, ownership and succession together." },
    asks: [
      { zh: "你管的客户资产规模多大，财富来源结构是什么样的？", en: "How much do you manage, and what's the source-of-wealth mix?" },
      { zh: "一个企业家客户的家族信托和股权安排，你从哪切入？", en: "An entrepreneur client needs a trust and shareholding plan — where do you start?" },
      { zh: "客户重仓自己公司的股票，你怎么劝他分散？", en: "The client is concentrated in their own company's stock — how do you make the diversification case?" },
      { zh: "客户在市场高点要加杠杆买入，你怎么处理？", en: "The client wants leverage at the top of the market — how do you handle it?" }
    ],
    insider: { zh: "强的人被客户当成家族事务的商量对象，弱的人只在有产品额度时才联系客户。", en: "Strong private bankers get consulted on family matters; weak ones call only when there's allocation to place." },
    followups: [
      { zh: "客户的下一代不认你，你怎么办？", en: "The next generation doesn't take your calls — what now?" },
      { zh: "你推荐的产品亏了、客户要赎回，你怎么谈？", en: "A product you recommended is down and the client wants out — how do you talk it through?" }
    ]
  },
  "fi-wealth": {
    screens: { zh: "是按客户的风险承受能力做配置，还是跟着任务指标卖产品。", en: "Do they allocate to the client's actual risk capacity, or sell to the sales target." },
    asks: [
      { zh: "一个五十岁、还有房贷、风险偏好中等的客户，你怎么给他配？", en: "Fifty years old, a mortgage outstanding, moderate risk tolerance — how do you allocate?" },
      { zh: "客户只认存款和保本，你怎么和他谈资产配置？", en: "The client only trusts deposits and principal guarantees — how do you open the allocation conversation?" },
      { zh: "净值波动时客户集体要赎回，你怎么应对？", en: "Markets wobble and your clients all want out at once — what do you do?" },
      { zh: "你的客户回访率和续投率是多少？", en: "What are your client review coverage and reinvestment rates?" }
    ],
    insider: { zh: "强的人靠客户复购和转介绍活着，弱的人靠冲刺月的额度和话术活着。", en: "Strong advisors live on repeat business and referrals; weak ones live on quarter-end allocation and a script." },
    followups: [
      { zh: "你卖过后来亏钱的产品吗，客户找上来你怎么处理？", en: "You sold something that lost money — what happened when the client came back?" },
      { zh: "任务指标和客户利益冲突的那一次，你怎么选的？", en: "The one time the target conflicted with the client's interest — which did you pick?" }
    ]
  },
  "fi-advisor": {
    screens: { zh: "客户从哪来、留不留得住，投资建议有没有可复述的依据。", en: "Where the book comes from, whether it stays, and whether the advice has a stated basis." },
    asks: [
      { zh: "你的客户主要从哪来，去年新增多少、留下多少？", en: "Where does your book come from — how much did you add last year, and how much stayed?" },
      { zh: "客户要追一只已经涨了很多的热门股，你怎么说？", en: "A client wants to chase a name that's already run — what do you tell them?" },
      { zh: "你的投资建议依据是什么，跟着谁的研究还是自己判断？", en: "What's your advice based on — whose research, or your own view?" },
      { zh: "客户账户回撤大了，你的沟通节奏是什么？", en: "An account is deep in drawdown — what's your communication cadence?" }
    ],
    insider: { zh: "强的人算得清客户留存和资产净流入，弱的人只报开户数和佣金。", en: "Strong advisors track retention and net new assets; weak ones report accounts opened and commission." },
    followups: [
      { zh: "你劝住过客户的哪一次操作，后来验证了吗？", en: "A trade you talked a client out of — how did it turn out?" },
      { zh: "客户要求你代为操作账户，你怎么处理？", en: "A client asks you to trade the account for them — what do you do?" }
    ]
  },

  /* ── 信息安全 · 识别 (identify) ── */
  "sec-riskid": {
    screens: { zh: "能不能把摸不清的资产摸清，再把一堆漏洞排出真正该先修的顺序。", en: "Can they get an unknown estate under inventory, then rank a pile of findings into what actually gets fixed first." },
    asks: [
      { zh: "一家公司资产台账不全，影子资产你怎么摸出来？", en: "The asset inventory is incomplete — how do you surface the shadow assets?" },
      { zh: "漏洞扫出来上万条，你按什么排修复优先级？", en: "Ten thousand findings from the scanner — how do you prioritize remediation?" },
      { zh: "评分很高但实际利用不了的漏洞，你怎么判断？", en: "High CVSS but not actually exploitable in your environment — how do you make that call?" },
      { zh: "资产的业务重要性谁说了算，你怎么定级？", en: "Who decides business criticality, and how do you classify an asset?" }
    ],
    insider: { zh: "强的人把漏洞和实际暴露面、业务影响绑在一起排序，弱的人按扫描器的评分从高到低出报表。", en: "Strong analysts rank by real exposure and business impact; weak ones sort the scanner output by severity and email it." },
    followups: [
      { zh: "业务方拒绝修，你怎么推动，什么情况下接受风险？", en: "The owner refuses to patch — how do you push, and when do you accept the risk?" },
      { zh: "你的资产清单多久就不准了，怎么保持鲜度？", en: "How fast does your inventory go stale, and how do you keep it current?" }
    ]
  },
  "sec-pentest": {
    screens: { zh: "有没有真正的攻击思路和手上功夫，报告能不能让研发照着修。", en: "Genuine attacker thinking and hands-on skill, plus a report engineers can actually fix from." },
    asks: [
      { zh: "只给你一个域名，你从哪一步开始，信息收集怎么做？", en: "You get one domain and nothing else — where do you start, and how do you do recon?" },
      { zh: "拿到一个低权限立足点之后，你怎么提权和横向移动？", en: "You have a low-privilege foothold — how do you escalate and move laterally?" },
      { zh: "你挖到过最有意思的一个漏洞是什么，利用链怎么串起来的？", en: "The most interesting bug you've found — how did the exploit chain come together?" },
      { zh: "内网里看到一条通往域控的路径，你怎么在不影响业务的前提下验证？", en: "You see a path to domain admin — how do you prove it without breaking production?" }
    ],
    insider: { zh: "强的人从业务逻辑和信任关系里找路，弱的人只会跑扫描器再套现成的利用脚本。", en: "Strong testers find the path through business logic and trust relationships; weak ones run a scanner and paste a public exploit." },
    followups: [
      { zh: "报告怎么写才能让研发一次改对，风险等级凭什么定？", en: "How do you write findings so the fix lands first time, and how do you justify the severity?" },
      { zh: "客户说这个漏洞利用条件太苛刻、不打算修，你怎么证明它可达？", en: "The client says the preconditions are unrealistic and won't fix — how do you prove reachability?" }
    ]
  },

  /* ── 信息安全 · 防护 (protect) ── */
  "sec-arch": {
    screens: { zh: "能不能在成本、性能和安全之间给出有取舍的架构，而不是把控制项堆满。", en: "An architecture with explicit trade-offs across cost, performance and security, not a wall of controls." },
    asks: [
      { zh: "一个新系统上云，纵深防御怎么分层，边界放在哪？", en: "A new system moves to cloud — how do you layer defense in depth, and where does the boundary sit?" },
      { zh: "零信任你落地过哪几块，身份和网络分段先做哪个？", en: "Which parts of zero trust have you actually shipped — identity or segmentation first?" },
      { zh: "密钥和凭据的管理你怎么设计，轮换怎么做？", en: "How do you design secrets and credential management, and how does rotation work?" },
      { zh: "有一处控制业务确实接受不了，你用什么补偿方式？", en: "The business genuinely can't take one control — what compensating measure do you put in?" }
    ],
    insider: { zh: "强的人说得清每一层控制拦的是哪种攻击、失效时谁兜底，弱的人罗列一堆产品清单当架构。", en: "Strong architects can say which attack each layer stops and what catches it when that layer fails; weak ones hand you a product list." },
    followups: [
      { zh: "你设计的基线实际落地率是多少，没落地的原因是什么？", en: "What share of your baseline is actually deployed, and why did the rest stall?" },
      { zh: "加了这层控制，性能和运维各付出了什么？", en: "That extra layer — what did it cost in latency and in operations?" }
    ]
  },
  "sec-appsec": {
    screens: { zh: "能不能让研发愿意配合，把安全检查嵌进流水线又不拖慢发布。", en: "Can they get engineers on side and put checks in the pipeline without slowing releases." },
    asks: [
      { zh: "静态扫描误报太多、研发不愿意用，你怎么办？", en: "SAST is too noisy and the team has stopped looking at it — what do you do?" },
      { zh: "一次威胁建模你怎么做，什么阶段介入？", en: "Walk me through a threat model you ran — at what stage did you engage?" },
      { zh: "做代码审计你最先看哪几处？", en: "Reviewing code for security, where do you look first?" },
      { zh: "依赖库爆了高危漏洞，你怎么定影响面和修复节奏？", en: "A dependency drops a critical CVE — how do you scope the blast radius and set the fix timeline?" }
    ],
    insider: { zh: "强的人把安全门槛设计成研发顺手就过的一步，弱的人靠发工单和拦发布施压。", en: "Strong AppSec engineers make the secure path the easy path; weak ones file tickets and block builds." },
    followups: [
      { zh: "研发赶版本要跳过安全检查，你的例外流程怎么设计？", en: "A team wants to skip the gate to hit a date — how is your exception process designed?" },
      { zh: "你上线的规则拦下过什么真问题，误报率多少？", en: "What real issue has your rule caught, and what's its false positive rate?" }
    ]
  },

  /* ── 信息安全 · 检测 (detect) ── */
  "sec-soc": {
    screens: { zh: "分诊的判断力和降噪的实际动作，能不能从一堆告警里挑出真事件。", en: "Triage judgement and real noise reduction — can they pull the true incident out of the queue." },
    asks: [
      { zh: "一条告警到你面前，你按什么顺序看，几分钟内决定要不要升级？", en: "An alert lands on you — in what order do you look, and how fast do you decide to escalate?" },
      { zh: "告警量太大你怎么降噪，是调规则还是补数据源？", en: "Alert volume is unmanageable — do you tune rules or fix the data sources?" },
      { zh: "内部运维操作和真的横向移动，你怎么区分？", en: "Legitimate admin activity versus real lateral movement — how do you tell them apart?" },
      { zh: "你升级过的事件里，后来判定为误报的占多少？", en: "Of the incidents you escalated, what share turned out to be false positives?" }
    ],
    insider: { zh: "强的人说得清自己的分诊依据和漏报风险，弱的人照剧本关单、把不确定的一律往上抛。", en: "Strong analysts can state their triage reasoning and where they might be missing something; weak ones close by playbook and punt anything unclear upward." },
    followups: [
      { zh: "你关掉的告警后来变成真事件，是怎么被发现的？", en: "An alert you closed became a real incident — how did it resurface?" },
      { zh: "值班交接时哪些信息必须写清楚？", en: "At shift handover, what has to be written down?" }
    ]
  },
  "sec-threat": {
    screens: { zh: "能不能把情报和攻击手法变成命中率高、噪音低的检测规则。", en: "Can they convert intel and TTPs into detections that fire on the real thing and stay quiet otherwise." },
    asks: [
      { zh: "拿到一份新的攻击手法描述，你怎么把它变成一条检测规则？", en: "You get a write-up of a new technique — how do you turn it into a detection?" },
      { zh: "检测覆盖度你怎么衡量，现在哪些技战术是盲区？", en: "How do you measure detection coverage, and which techniques are blind spots today?" },
      { zh: "一条规则误报太多，删掉又怕漏，你怎么处理？", en: "A rule is too noisy to keep and too important to delete — what do you do?" },
      { zh: "情报里的失陷指标你怎么筛，直接进封禁列表吗？", en: "How do you vet IOCs from a feed — do they go straight into a blocklist?" }
    ],
    insider: { zh: "强的人按攻击行为写检测并做过对抗验证，弱的人堆一堆失陷指标当检测能力。", en: "Strong engineers write behavioral detections and validate them against a real emulation; weak ones stack IOC lists and call it coverage." },
    followups: [
      { zh: "规则上线前你怎么验证，用什么数据做回放？", en: "How do you validate a rule before it ships, and what data do you replay?" },
      { zh: "攻击者换了工具你的规则还在不在，怎么写得更耐久？", en: "The adversary swaps tooling — does your rule survive, and how do you make it more durable?" }
    ]
  },
  "sec-ciso": {
    screens: { zh: "能不能把安全讲成业务和董事会听得懂的风险，再把预算和人排到刀口上。", en: "Can they frame security as risk the board understands, then put budget and people where it counts." },
    asks: [
      { zh: "预算只剩现在的一半，你砍哪些、保哪些？", en: "Your budget is halved — what gets cut and what is protected?" },
      { zh: "你怎么向管理层汇报安全态势，用哪几个指标？", en: "How do you report posture to the executive team, and on which metrics?" },
      { zh: "出了重大事件，对外披露和对内追责你怎么安排？", en: "After a major incident, how do you handle external disclosure and internal accountability?" },
      { zh: "业务要上一个明显有风险的项目，高层还支持，你怎么处理？", en: "The business wants a clearly risky project and leadership backs it — what do you do?" }
    ],
    insider: { zh: "强的人用风险敞口和事件损失说话，弱的人拿告警数量和采购的产品数量充业绩。", en: "Strong security leaders argue in exposure and loss; weak ones report alert counts and tools purchased." },
    followups: [
      { zh: "你任内的安全投入换来了哪些可衡量的变化？", en: "What measurable change did your spend buy?" },
      { zh: "团队留不住人，你怎么解决？", en: "You can't retain the team — how do you fix that?" }
    ]
  },

  /* ── 信息安全 · 响应 (respond) ── */
  "sec-ir": {
    screens: { zh: "事故当下的处置顺序和判断力，能不能在不毁掉证据的前提下先止血。", en: "Sequencing and judgement under fire — can they stop the bleeding without destroying the evidence." },
    asks: [
      { zh: "接到一台服务器被入侵的报告，头三十分钟你做什么，按什么顺序？", en: "A server is reported compromised — what do you do in the first thirty minutes, and in what order?" },
      { zh: "什么情况下你直接断网，什么情况下先留着观察？", en: "When do you pull it off the network, and when do you leave it up and watch?" },
      { zh: "遏制、根除、恢复的边界你怎么定，什么时候敢说事件结束了？", en: "How do you draw the line between containment, eradication and recovery, and when do you call an incident closed?" },
      { zh: "勒索软件已经加密了一部分系统，你的处置顺序是什么？", en: "Ransomware has already encrypted part of the estate — what's your sequence?" }
    ],
    insider: { zh: "强的人先保住证据、判断清范围再动手清理，弱的人急着重装系统，结果第二天又被打进来。", en: "Strong responders preserve evidence and scope the intrusion before cleaning; weak ones rebuild the box and get owned again the next day." },
    followups: [
      { zh: "根因你怎么确认，入口没找到的事件你敢结案吗？", en: "How do you confirm root cause — would you close an incident with no known entry point?" },
      { zh: "业务要求立刻恢复，你怎么在恢复和取证之间排序？", en: "The business demands immediate restoration — how do you sequence recovery against forensics?" }
    ]
  },
  "sec-forensic": {
    screens: { zh: "证据链规不规范、时间线能不能还原，结论拿不拿得出去举证。", en: "Discipline in the evidence chain, ability to rebuild a timeline, and findings that hold up as evidence." },
    asks: [
      { zh: "一台还在运行的服务器要取证，你的采集顺序是什么？", en: "You need to acquire from a live server — what's your collection order?" },
      { zh: "内存和磁盘都要取，你先动哪个，为什么？", en: "Memory and disk both matter — which do you take first, and why?" },
      { zh: "证据的完整性和保管链你怎么保证？", en: "How do you preserve integrity and chain of custody?" },
      { zh: "日志被清掉了，你还能从哪里还原时间线？", en: "The logs were wiped — where else do you rebuild the timeline from?" }
    ],
    insider: { zh: "强的人对易失性顺序和哈希校验形成了肌肉记忆，弱的人在被入侵的机器上直接翻文件，把痕迹踩没了。", en: "Strong examiners treat order of volatility and hashing as muscle memory; weak ones browse the compromised host and trample the artifacts." },
    followups: [
      { zh: "取证结论如果要在法律程序里用，哪些环节必须补齐？", en: "If the findings go to court, which steps must be tightened?" },
      { zh: "时间戳来自不同设备而且不同步，你怎么对齐时间线？", en: "Timestamps come from unsynchronized devices — how do you align the timeline?" }
    ]
  },

  /* ── 信息安全 · 恢复 (recover) ── */
  "sec-recover": {
    screens: { zh: "能不能把业务安全地恢复回来，并把复盘结论真的变成加固动作。", en: "Can they bring service back safely and turn post-mortem findings into hardening that actually ships." },
    asks: [
      { zh: "备份还在但可能已经被污染，你怎么判断能不能用？", en: "Backups exist but may be poisoned — how do you decide whether to trust them?" },
      { zh: "恢复顺序你怎么排，哪些系统必须先起来？", en: "How do you sequence restoration — what has to come up first?" },
      { zh: "复盘结论怎么落成加固项，谁来验收？", en: "How do post-mortem findings become hardening work, and who signs it off?" },
      { zh: "恢复演练你做过吗，实际恢复时间和目标差多少？", en: "Have you run a restore drill — how far was actual recovery time from the objective?" }
    ],
    insider: { zh: "强的人恢复前先确认攻击者已经出局、入口已经堵上，弱的人急着把服务拉起来，把后门一起还原了。", en: "Strong engineers confirm the adversary is out and the entry point is closed before restoring; weak ones rush service back up and restore the backdoor with it." },
    followups: [
      { zh: "上一次演练暴露了什么问题，改掉了吗？", en: "What did your last drill expose, and did it get fixed?" },
      { zh: "恢复目标时间是谁定的，业务认这个数吗？", en: "Who set the recovery time objective, and does the business agree with it?" }
    ]
  },

  /* ── 信息安全 · 治理合规 (govern) ── */
  "sec-grc": {
    screens: { zh: "能不能把合规要求翻成技术团队做得下去的控制项，而不是发一堆表格。", en: "Can they translate obligations into controls engineering can run, instead of circulating spreadsheets." },
    asks: [
      { zh: "等级保护测评和 ISO 27001 你都做过吗，控制项怎么复用？", en: "You've run both MLPS assessment and ISO 27001 — how do you reuse controls across them?" },
      { zh: "个人信息的处理你怎么梳理，跨境传输走哪套流程？", en: "How do you map personal data processing, and what's the process for cross-border transfer?" },
      { zh: "有一项控制业务确实做不到，替代控制你怎么设计和记录？", en: "One control is genuinely not feasible — how do you design and document the compensating control?" },
      { zh: "供应商的安全评估你怎么做，怎么在合同里落成条款？", en: "How do you assess vendor security, and how does it land in the contract?" }
    ],
    insider: { zh: "强的人把一次合规工作变成能长期运转的控制，弱的人应付完检查就把材料归档了。", en: "Strong GRC people leave behind controls that keep running; weak ones pass the assessment and file the binder." },
    followups: [
      { zh: "你写的制度落地情况怎么样，怎么验证真的在执行？", en: "Are the policies you wrote actually followed, and how do you verify that?" },
      { zh: "检查前发现有控制项不达标，你怎么处理？", en: "You find a control failing right before an assessment — what do you do?" }
    ]
  },
  "sec-audit": {
    screens: { zh: "能不能独立验证控制真的在跑，整改项写得让人改得动。", en: "Can they independently prove a control is operating, and write findings someone can act on." },
    asks: [
      { zh: "一项访问控制到底有没有生效，你是看配置还是抽样测试？", en: "To prove an access control is effective, do you inspect configuration or sample-test it?" },
      { zh: "权限审阅你怎么做，离职和转岗的账号怎么查？", en: "How do you run an access review, and how do you catch leaver and mover accounts?" },
      { zh: "特权账号的使用你怎么审，日志不全时怎么办？", en: "How do you audit privileged account use when the logs are incomplete?" },
      { zh: "你出的整改项被拖着不做，你怎么推？", en: "Your findings are past due and untouched — how do you push them through?" }
    ],
    insider: { zh: "强的人拿证据说话、坚持抽样验证，弱的人靠对方填的自评表出报告。", en: "Strong auditors work from evidence and insist on sampling; weak ones write the report off the auditee's self-assessment." },
    followups: [
      { zh: "这项控制被绕过的情形你测过吗？", en: "Have you tested the ways that control can be bypassed?" },
      { zh: "整改完成后的验证你怎么做，谁签字？", en: "How do you verify remediation, and who signs off?" }
    ]
  }
};
