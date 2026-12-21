import type { AtlasInterview } from "./atlas";

/* ============================================================================
   Interview intel — 互联网 / IT 总览 (internet)、社交内容 / 短视频 (social)、
   本地生活 · O2O 即时履约 (locallife)。32 seats, keyed by role id.
   ============================================================================ */

export const IV_PART6: Record<string, AtlasInterview> = {
  /* ===== 互联网 / IT 全职能总览 (internet) ===== */
  "in-pm-c": {
    screens: { zh: "能不能从用户行为里找到真问题，把它落成能验证的方案，说清动了哪个指标。", en: "Can they find the real problem in user behavior, ship a testable solution, and name the metric it moved." },
    asks: [
      { zh: "你上一个版本改了什么，哪个指标动了，动了多少？", en: "What did your last release change, which metric moved, and by how much?" },
      { zh: "一个功能上线后留存没起来，你怎么判断是需求没找准还是体验没做好？", en: "Retention didn't lift after launch — how do you tell whether the need or the experience was wrong?" },
      { zh: "手上五个需求只排得下两个，你怎么定顺序？", en: "Five asks, room for two — how do you sequence them?" },
      { zh: "挑一个你天天在用的产品，说一处你会改的地方和理由。", en: "Pick a product you use daily and name one thing you'd change, and why." }
    ],
    insider: { zh: "强的人讲得出这个决定背后的用户场景和自己放弃了什么，弱的人只会背需求清单和上线时间。", en: "Strong PMs name the user situation behind a call and what they gave up; weak ones recite the backlog and the ship date." },
    followups: [
      { zh: "这个指标涨了，你怎么排除是同期活动带来的？", en: "That metric rose — how did you rule out the campaign running at the same time?" },
      { zh: "数据和用户访谈说的相反，你信哪个？", en: "If the data and the user interviews disagree, which do you trust?" }
    ]
  },
  "in-ux": {
    screens: { zh: "看作品集里的判断力，能不能说清每一屏为什么这么排，改稿时靠什么依据而不是个人审美。", en: "Judgment in the portfolio — why each screen is laid out that way, and what evidence drives a revision rather than taste." },
    asks: [
      { zh: "挑作品集里一个流程，讲你砍掉了哪些步骤、为什么。", en: "Take one flow from your portfolio — which steps did you cut, and why?" },
      { zh: "产品经理给的流程你觉得不对，你怎么推回去？", en: "You think the PM's flow is wrong — how do you push back?" },
      { zh: "你怎么验证一个设计好不好用，做过哪种测试？", en: "How do you validate that a design works, and what testing have you run?" },
      { zh: "开发说这个交互实现成本太高，你怎么处理？", en: "Engineering says the interaction is too expensive to build — what then?" }
    ],
    insider: { zh: "强的人讲得出每个界面元素解决的具体使用障碍，弱的人只谈版式好看和参考了哪个大厂。", en: "Strong designers name the specific friction each element removes; weak ones talk layout and which big-name app they copied." },
    followups: [
      { zh: "这个方案在低网速和老机型上会怎样？", en: "How does this hold up on a slow network and an old handset?" },
      { zh: "你说做过可用性测试，找了几个人，问的是什么？", en: "You ran usability testing — with how many people, asking what?" }
    ]
  },
  "in-be": {
    screens: { zh: "手写代码的基本功、把需求拆成接口和数据模型的能力，以及线上出问题时的排查路数。", en: "Coding fundamentals, turning a requirement into APIs and a data model, and a real routine for debugging production." },
    asks: [
      { zh: "这个接口背后的表你怎么设计，索引加在哪？", en: "How would you design the tables behind this API, and where do the indexes go?" },
      { zh: "接口响应突然变慢，你按什么顺序排查？", en: "The endpoint suddenly slows down — in what order do you investigate?" },
      { zh: "高并发下扣库存怎么保证不超卖？", en: "How do you keep inventory from overselling under high concurrency?" },
      { zh: "缓存和数据库不一致了，你怎么处理？", en: "Cache and database are out of sync — how do you handle it?" }
    ],
    insider: { zh: "强的人说得清自己的服务在什么量级会先崩、崩在哪一环，弱的人只答用了什么框架和中间件。", en: "Strong engineers know at what load their service breaks and which hop goes first; weak ones just list frameworks and middleware." },
    followups: [
      { zh: "你说加了缓存，缓存击穿和雪崩你怎么防？", en: "You added a cache — how do you guard against stampedes and cascading misses?" },
      { zh: "这个事务边界画在哪，为什么？", en: "Where does the transaction boundary sit, and why?" }
    ]
  },
  "in-algo": {
    screens: { zh: "能不能把线上指标的问题拆成召回、排序、特征上的具体动作，并且分得清离线涨和线上涨。", en: "Can they break a live-metric problem into concrete moves in recall, ranking and features, and tell an offline gain from a real online one." },
    asks: [
      { zh: "你的模型上线后哪个指标涨了，离线指标涨了线上没涨你怎么查？", en: "Which metric moved after your model shipped, and if offline gains don't show online, how do you chase it?" },
      { zh: "召回和排序你各做过什么，训练样本怎么构造的？", en: "What have you built in recall versus ranking, and how did you construct training samples?" },
      { zh: "新用户和新内容的冷启动你怎么做？", en: "How do you cold-start new users and new items?" },
      { zh: "一个线上实验多久能看结论，怎么判断它被污染了？", en: "How long before an experiment is readable, and how do you tell it's contaminated?" }
    ],
    insider: { zh: "强的人讲得清样本怎么采、特征穿越怎么躲，弱的人只报模型结构和论文名字。", en: "Strong engineers explain how samples were drawn and how leakage was avoided; weak ones recite architectures and paper names." },
    followups: [
      { zh: "那次特征穿越你是怎么发现的？", en: "How did you catch that feature leakage?" },
      { zh: "长期留存和当下点击冲突，你的目标函数怎么配权重？", en: "When long-term retention fights same-session clicks, how is your objective weighted?" }
    ]
  },
  "in-ops-user": {
    screens: { zh: "能不能把留存和活跃拆到具体人群和动作上，靠一轮轮策略把数推上去，而不是只做活动执行。", en: "Can they break retention and engagement down to cohorts and actions and push the numbers with successive plays, not just run events." },
    asks: [
      { zh: "次日留存掉了三个点，你先查什么？", en: "Day-one retention dropped three points — what do you check first?" },
      { zh: "你做过效果最好的一次活动，成本和真正拉回的用户算得清吗？", en: "Your best campaign — can you account for its cost and the users it actually brought back?" },
      { zh: "沉默用户你怎么分层，每层的唤醒动作分别是什么？", en: "How do you segment dormant users, and what's the wake-up action for each?" },
      { zh: "推送发多了用户会烦，你怎么定频次和人群？", en: "Too many pushes annoy people — how do you set frequency and audience?" }
    ],
    insider: { zh: "强的人做完一轮说得清哪个人群哪个动作有效、下一轮改什么，弱的人只汇报办了几场活动、发了多少券。", en: "Strong ops can say which cohort and action worked and what changes next round; weak ones report campaigns run and coupons sent." },
    followups: [
      { zh: "你唤醒回来的用户，第二周还在吗？", en: "Are the users you reactivated still there a week later?" },
      { zh: "去掉自然回流，这次留存提升还剩多少？", en: "Strip out organic return — how much of that retention lift is left?" }
    ]
  },
  "in-growth": {
    screens: { zh: "能不能一边把获客成本压住一边把规模做上去，还看得懂后端留存和回本，而不只是前端量。", en: "Can they hold acquisition cost down while scaling volume, and read downstream retention and payback, not just top-of-funnel counts." },
    asks: [
      { zh: "你负责的获客成本从多少做到多少，靠哪几个动作？", en: "Where did your acquisition cost start and end, and which moves got you there?" },
      { zh: "一个渠道量能起但留存差，你砍还是留？", en: "A channel delivers volume but poor retention — do you cut it or keep it?" },
      { zh: "讲一次失败的增长实验，你之后改了什么判断？", en: "A growth experiment that failed — what judgment did you change after?" },
      { zh: "预算翻倍你怎么花，边际成本你盯什么？", en: "Budget doubles — how do you spend it, and how do you watch marginal cost?" }
    ],
    insider: { zh: "强的人算到用户回本周期和渠道衰减，弱的人只报下载量和注册数。", en: "Strong leads track payback period and channel decay; weak ones report installs and signups." },
    followups: [
      { zh: "这条渠道的量里，有多少是本来就会来的人？", en: "How much of that channel's volume would have come anyway?" },
      { zh: "实验的样本量和显著性你是怎么定的？", en: "How did you set sample size and significance?" }
    ]
  },
  "in-sales": {
    screens: { zh: "能不能自己找到线索、推动客户内部多个角色一起点头，把单子按预测的节奏签下来。", en: "Can they source their own pipeline, work a multi-stakeholder decision, and close on the timeline they forecast." },
    asks: [
      { zh: "讲你签下的最大一单，线索从哪来，中间卡在哪。", en: "Walk your biggest win — where did the lead come from, and where did it stall?" },
      { zh: "客户说要再考虑一下然后就没声了，你怎么推进？", en: "The buyer says they'll think about it and goes quiet — how do you move it?" },
      { zh: "你的季度预测怎么做，上季度准不准？", en: "How do you build a quarterly forecast, and how accurate was last quarter's?" },
      { zh: "客户嫌贵要打折，你怎么谈？", en: "They push for a discount — how do you negotiate?" }
    ],
    insider: { zh: "强的人说得清客户里谁批钱、谁能否决、为什么现在必须买，弱的人只熟对接人，报单子时全是有戏。", en: "Strong sellers know who signs, who can veto and why the buyer needs it now; weak ones only know their champion and call every deal promising." },
    followups: [
      { zh: "这一单如果丢了，会丢在谁手上？", en: "If this deal dies, who kills it?" },
      { zh: "你说客户很有意向，他为这件事做过什么动作？", en: "You say they're keen — what have they actually done about it?" }
    ]
  },
  "in-hrbp": {
    screens: { zh: "懂不懂业务的节奏，能不能把人、财、法的规则落成业务真能用的方案，而不是只念制度。", en: "Do they understand the business rhythm and turn people, finance and legal rules into something the business can use, instead of quoting policy." },
    asks: [
      { zh: "业务想要的用人方案不合规，你怎么找到能落地的做法？", en: "The hiring plan the business wants isn't compliant — how do you find a workable version?" },
      { zh: "你支持的团队一年招了多少人，离职率怎么变的，你做了什么？", en: "How many did your team hire last year, how did attrition move, and what did you do?" },
      { zh: "业务负责人绕过流程要特批，你怎么处理？", en: "A business lead goes around the process asking for an exception — how do you handle it?" },
      { zh: "预算超了要追加，你怎么审、怎么谈？", en: "They're over budget and want more — how do you review it and negotiate?" }
    ],
    insider: { zh: "强的人给业务两三个能选的方案，把各自的风险摊开说，弱的人只回答政策不允许。", en: "Strong partners hand over two or three options with the risk of each spelled out; weak ones only answer that policy forbids it." },
    followups: [
      { zh: "这次你顶回去了，后来业务是怎么解决的？", en: "You held the line — how did the business solve it in the end?" },
      { zh: "你怎么知道一个团队真实的问题，而不是负责人转述的版本？", en: "How do you learn what's actually wrong in a team, not what the lead reports?" }
    ]
  },

  /* ===== 社交内容 / 短视频 (social) ===== */
  "so-creator-ops": {
    screens: { zh: "能不能把创作者真招进来还留住，手上有多少能动的资源，单个创作者的产出和收入算不算得清。", en: "Can they actually sign creators and keep them posting — how much talent they can reach, and whether they track output and earnings per creator." },
    asks: [
      { zh: "你签过多少创作者，半年后还在更新的有多少？", en: "How many creators have you signed, and how many are still posting six months on?" },
      { zh: "一个头部达人被别的平台挖，你拿什么留？", en: "A top creator is being courted by another platform — what do you keep them with?" },
      { zh: "中腰部创作者掉得快，你怎么止住？", en: "Mid-tier creators churn fast — how do you stop it?" },
      { zh: "你怎么判断一个新人值不值得给资源？", en: "How do you judge whether a newcomer deserves support?" }
    ],
    insider: { zh: "强的人盯签下来之后的更新率和创作者到手收入，弱的人只报签约数和粉丝量。", en: "Strong ops watch posting frequency and what creators actually earn after signing; weak ones report signed counts and follower numbers." },
    followups: [
      { zh: "你给出去的流量扶持，回报怎么算的？", en: "The traffic support you granted — how do you measure the return?" },
      { zh: "那个头部达人最后留下了吗，代价是什么？", en: "Did that top creator stay, and at what cost?" }
    ]
  },
  "so-content-ops": {
    screens: { zh: "对内容的手感和执行密度，能不能自己找到能起量的选题，并说清它为什么会起。", en: "Feel for content and sheer execution volume — can they find topics that travel and explain why they will." },
    asks: [
      { zh: "最近平台上哪条内容火了，你觉得为什么？", en: "What blew up on the platform recently, and why do you think it did?" },
      { zh: "你策划的哪个选题起量了，播放和互动是多少？", en: "A topic you planned that took off — what were the views and the interaction?" },
      { zh: "一个话题数据不行，你是改还是直接换？", en: "A topic underperforms — do you fix it or drop it?" },
      { zh: "你每天怎么找选题，看哪些地方？", en: "How do you find topics day to day, and where do you look?" }
    ],
    insider: { zh: "强的人说得出内容的钩子和前三秒做了什么，弱的人只说内容质量高、赶上了热点。", en: "Strong ops name the hook and what the first three seconds did; weak ones just say the content was good and the trend was hot." },
    followups: [
      { zh: "同一个选题换个创作者做还起得来吗，为什么？", en: "Would the same topic travel with a different creator, and why?" },
      { zh: "你说的爆款，是推给了更多人，还是完播率高？", en: "That hit — was it pushed to more people, or did completion rate carry it?" }
    ]
  },
  "so-media-eng": {
    screens: { zh: "编解码和播放链路上的真实经验，能不能在画质、码率、秒开和成本之间找到交付得出去的平衡。", en: "Real codec and playback-path experience — can they balance quality, bitrate, instant start and cost into something shippable." },
    asks: [
      { zh: "秒开率上不去，你从哪几个环节查？", en: "Instant-start rate is stuck — which parts of the path do you check?" },
      { zh: "同样画质下你怎么把码率降下来，降了多少？", en: "How do you cut bitrate at the same quality, and by how much did you?" },
      { zh: "转码集群成本太高，你怎么优化？", en: "The transcoding cluster costs too much — how do you bring it down?" },
      { zh: "弱网下的卡顿和花屏你怎么处理？", en: "How do you handle stalls and artifacts on weak networks?" }
    ],
    insider: { zh: "强的人拿画质评分和带宽成本一起说话，弱的人只说自己换了新编码器。", en: "Strong engineers argue quality scores and bandwidth cost together; weak ones just say they switched encoders." },
    followups: [
      { zh: "你说画质没降，用什么指标衡量的？", en: "You say quality held — measured with what?" },
      { zh: "老机型解不了新编码，你怎么兜底？", en: "Old devices can't decode the new codec — what's your fallback?" }
    ]
  },
  "so-rec-algo": {
    screens: { zh: "能不能在时长、互动和创作者供给之间配好多目标，并且分得清自己的模型改动和大盘波动。", en: "Can they balance watch-time, interaction and creator supply as multiple objectives, and separate their model change from a platform-wide swing." },
    asks: [
      { zh: "你做的哪一版排序模型真的有效，提了什么，多少？", en: "Which ranking model version actually worked, what did it lift, and by how much?" },
      { zh: "时长涨了但互动掉了，你怎么调？", en: "Watch-time is up but interaction is down — how do you retune?" },
      { zh: "刚发布的内容没有行为数据，怎么让它有机会被看到？", en: "A fresh upload has no behavior data — how does it get a chance to be seen?" },
      { zh: "多目标怎么融合，权重是怎么定下来的？", en: "How do you fuse multiple objectives, and how were the weights set?" }
    ],
    insider: { zh: "强的人清楚自己的模型对内容生态做了什么，弱的人把单一指标优化上去，供给那头却塌了。", en: "Strong engineers know what their model does to the content ecosystem; weak ones optimize one metric and starve supply." },
    followups: [
      { zh: "你说时长提了，是不是靠推更长的视频？", en: "The watch-time lift — did longer videos do it for you?" },
      { zh: "实验期间大盘本身也在涨，你怎么拆开？", en: "The platform was also growing during the test — how did you separate the two?" }
    ]
  },
  "so-safety": {
    screens: { zh: "对违规边界的判断和策略手感，能不能在漏放和误伤之间把阈值定住，还扛得住舆情与监管压力。", en: "Judgment on where the line sits and a feel for policy — can they set thresholds between misses and false takedowns and hold up under public and regulatory pressure." },
    asks: [
      { zh: "一条内容正好在边界上，你放还是拦，依据是什么？", en: "A borderline piece — do you keep it or remove it, and on what basis?" },
      { zh: "误伤申诉量突然涨上来，你怎么查？", en: "False-takedown appeals spike — how do you investigate?" },
      { zh: "机审和人审的比例你怎么定，机审阈值怎么调？", en: "How do you split machine and human review, and how do you tune the model threshold?" },
      { zh: "出现一种新的规避手法，你多久能拦住？", en: "A new evasion tactic appears — how fast can you block it?" }
    ],
    insider: { zh: "强的人拿漏放率和误伤率两头一起谈，弱的人只报审核量和一个准确率数字。", en: "Strong strategists argue miss rate and false-takedown rate together; weak ones report review volume and a single accuracy number." },
    followups: [
      { zh: "你说的准确率，分母是什么？", en: "That accuracy figure — what's the denominator?" },
      { zh: "突发事件时审核量翻几倍，你怎么排人、怎么调策略？", en: "Volume triples during a breaking event — how do you staff and re-tune?" }
    ]
  },
  "so-community-ops": {
    screens: { zh: "能不能把氛围这件说不清的事拆成具体动作，既管得住核心用户，又不被他们绑住。", en: "Can they turn something as vague as vibe into concrete actions, and manage core users without being captured by them." },
    asks: [
      { zh: "你运营的社区里核心用户有多少，你怎么维护他们？", en: "How many core users does your community have, and how do you keep them?" },
      { zh: "一个话题吵起来、快要出圈了，你怎么处理？", en: "A thread turns into a fight about to spill outside the platform — how do you handle it?" },
      { zh: "老用户嫌新人拉低氛围，你站哪边？", en: "Old-timers say newcomers are ruining the place — whose side are you on?" },
      { zh: "社区氛围的好坏你用什么衡量？", en: "How do you measure whether the community is healthy?" }
    ],
    insider: { zh: "强的人有一份自己的核心用户名单和一套介入动作，弱的人只会发公告和置顶。", en: "Strong ops keep their own list of core users and a playbook for stepping in; weak ones only post announcements and pin threads." },
    followups: [
      { zh: "你介入那次争议之后，双方的活跃分别怎么变的？", en: "After you stepped into that fight, how did each side's activity move?" },
      { zh: "你的干预有没有被用户看出来是运营在推？", en: "Could users tell it was ops steering it?" }
    ]
  },
  "so-pm-c": {
    screens: { zh: "对 feed 和互动产品的手感，能不能把停留和复访拆成具体改动，再用实验把结论落住。", en: "Feel for feed and interaction product — can they turn dwell and return into specific changes and settle them with experiments." },
    asks: [
      { zh: "你改过 feed 的哪个环节，人均时长动了多少？", en: "Which part of the feed did you change, and how much did time per user move?" },
      { zh: "新用户前三天流失最多，你会先改哪一步？", en: "New users drop off hardest in the first three days — which step do you fix first?" },
      { zh: "一个互动功能上线后没人用，你怎么复盘？", en: "An interaction feature ships and nobody uses it — how do you review it?" },
      { zh: "时长和用户口碑冲突的时候，你怎么定？", en: "Watch-time and how users feel about the product conflict — how do you call it?" }
    ],
    insider: { zh: "强的人说得清一次改动同时影响了哪几个指标、代价在哪，弱的人只报涨了的那一个。", en: "Strong PMs name every metric one change touched and what it cost; weak ones report only the one that went up." },
    followups: [
      { zh: "这个功能是新增了互动，还是把评论从别处搬了过来？", en: "Did the feature create new interaction, or move comments in from elsewhere?" },
      { zh: "实验只跑了一周，长期效应你怎么判断？", en: "One week of testing — how do you judge the long-run effect?" }
    ]
  },
  "so-growth": {
    screens: { zh: "能不能把买量、社交裂变和站内召回搭成一套跑得起规模的组合，也说得清活跃数里的水分。", en: "Can they combine paid, social referral and in-product win-back into something that scales, and be honest about what pads the active numbers." },
    asks: [
      { zh: "你负责的 DAU 从多少做到多少，拆开看是谁带来的？", en: "Where did your DAU start and end, and broken down, who brought it?" },
      { zh: "买量成本涨了三成，你怎么应对？", en: "Media costs rise thirty percent — what do you do?" },
      { zh: "买来的用户七天留存多少，比自然流量差多少？", en: "What's seven-day retention on paid users versus organic?" },
      { zh: "裂变活动怎么防刷，你被刷过吗？", en: "How do you stop referral programs from being farmed, and have you been hit?" }
    ],
    insider: { zh: "强的人分得清新增里有多少是真人，弱的人只看总量涨了多少。", en: "Strong leads know how much of the new volume is real people; weak ones only see the total go up." },
    followups: [
      { zh: "去掉活动期，你说的活跃提升还剩多少？", en: "Take out the campaign window — how much of the lift remains?" },
      { zh: "召回来的老用户是被什么召回的，你验证过吗？", en: "What actually brought the lapsed users back, and did you verify it?" }
    ]
  },
  "so-ad-pm": {
    screens: { zh: "竞价机制和广告库存的功底，能不能在广告主效果、平台收入和用户体验三头之间做定量取舍。", en: "Auction mechanics and inventory fundamentals — can they trade advertiser performance, platform revenue and user experience with numbers." },
    asks: [
      { zh: "广告加载率提一个点，收入和留存各怎么变，你怎么定这个点？", en: "One more point of ad load — what happens to revenue and retention, and how do you settle on the number?" },
      { zh: "竞价机制你做过哪一块，出价和排序公式怎么设计的？", en: "Which part of the auction have you owned, and how did you design bidding and ranking?" },
      { zh: "广告主说投不出量，你从哪几处查？", en: "An advertiser says they can't spend — where do you look?" },
      { zh: "中小广告主和大客户的需求打架，你先做谁的？", en: "Long-tail advertisers and key accounts want opposite things — who do you build for first?" }
    ],
    insider: { zh: "强的人算得清一次机制调整对广告主投放回报和平台单位流量收入各有什么影响，弱的人只堆定向和创意功能。", en: "Strong PMs can price what one mechanism change does to advertiser returns and to platform yield; weak ones pile on targeting and creative features." },
    followups: [
      { zh: "你调了排序公式，谁的量被挤掉了？", en: "You changed the ranking formula — whose spend got squeezed out?" },
      { zh: "广告变多对体验的损耗，你用什么口径衡量？", en: "The experience cost of more ads — what measure do you use?" }
    ]
  },
  "so-ad-ops": {
    screens: { zh: "投放操盘的实战手感，能不能盯住成本和消耗，在素材和定向上快速试出跑得动的组合。", en: "Hands-on delivery — can they hold cost and spend, and find a working creative-and-targeting combination fast." },
    asks: [
      { zh: "你手上最大的账户一天消耗多少，成本控在什么水平？", en: "Your biggest account — daily spend, and what cost did you hold it at?" },
      { zh: "一条计划突然跑不动了，你按什么顺序调？", en: "A campaign suddenly stops delivering — in what order do you adjust?" },
      { zh: "素材衰减很快，你怎么保证后面有新素材接上？", en: "Creative fatigues fast — how do you keep new assets coming?" },
      { zh: "客户要的成本明显低于行业水平，你怎么谈？", en: "The client's target cost is well below market — how do you have that conversation?" }
    ],
    insider: { zh: "强的人知道自己的账户在哪个环节漏量、哪些调整其实没用，弱的人天天改出价看运气。", en: "Strong buyers know where their account leaks volume and which levers do nothing; weak ones nudge bids daily and hope." },
    followups: [
      { zh: "你说成本降了，量还在吗？", en: "Cost came down — did the volume stay?" },
      { zh: "素材是你自己出的，还是等客户给？", en: "Did you make the creative yourself or wait for the client's?" }
    ]
  },
  "so-live-ops": {
    screens: { zh: "能不能盘住主播和公会，把开播率、单场时长和流水这几个数真拉起来。", en: "Can they run streamers and guilds and actually lift streaming hours, session length and gross tipping." },
    asks: [
      { zh: "你负责多少个主播，月流水多少，头部占几成？", en: "How many streamers do you run, what's monthly gross, and how much sits in the top few?" },
      { zh: "一个主播流水掉了一半，你怎么查？", en: "A streamer's revenue halves — how do you investigate?" },
      { zh: "开播率上不去，你怎么推？", en: "Streaming hours won't rise — how do you push them?" },
      { zh: "公会要更多流量和更好的分成，你怎么谈？", en: "A guild wants more traffic and a better split — how do you negotiate?" }
    ],
    insider: { zh: "强的人对主播的开播节奏、连麦和榜单玩法都有具体安排，弱的人只在群里催开播。", en: "Strong ops have a plan for a streamer's schedule, co-streams and leaderboard plays; weak ones just nag them to go live in a group chat." },
    followups: [
      { zh: "你给的流量扶持，流水回报是怎么算的？", en: "The traffic you granted — how do you compute the revenue return?" },
      { zh: "头部主播走了，你手上这盘会怎样？", en: "If your top streamer leaves, what happens to your book?" }
    ]
  },
  "so-data": {
    screens: { zh: "指标口径的严谨度，以及能不能从数字里给出可执行的结论，而不只是取数和做看板。", en: "Rigor on metric definitions, and whether they get an actionable answer out of the numbers instead of just pulling data and building dashboards." },
    asks: [
      { zh: "大盘时长跌了两个点，你怎么定位？", en: "Platform watch-time is down two points — how do you localize it?" },
      { zh: "一个指标的口径你怎么定，跨团队对不上怎么办？", en: "How do you define a metric, and what if teams disagree on the definition?" },
      { zh: "你做过的哪个分析改变了业务的决定？", en: "Which analysis of yours changed a business decision?" },
      { zh: "实验结果不显著，你怎么给结论？", en: "The test result isn't significant — what do you conclude?" }
    ],
    insider: { zh: "强的人先怀疑数据本身再看业务，弱的人拿到异常直接往原因上跳。", en: "Strong analysts suspect the data before the business; weak ones see an anomaly and jump straight to a cause." },
    followups: [
      { zh: "那次下跌，你排除埋点和口径变化了吗？", en: "That drop — did you rule out a tracking or definition change?" },
      { zh: "你说的相关，怎么排除季节和活动的影响？", en: "You call it correlation — how did you strip out seasonality and campaigns?" }
    ]
  },

  /* ===== 本地生活 · O2O 即时履约 (locallife) ===== */
  "ll-citymgr": {
    screens: { zh: "能不能把一座城的商户、运力、单量和盈亏一起扛住，还带得动一支地面团队。", en: "Can they carry a city's merchants, capacity, order volume and P&L together, and lead a field team." },
    asks: [
      { zh: "你管的城市单量和盈亏怎么变的，你做了哪几件事？", en: "How did your city's order volume and P&L move, and which few things did you do?" },
      { zh: "竞对在你的城市大力补贴，你怎么打？", en: "A competitor floods your city with subsidies — how do you fight?" },
      { zh: "团队里业绩垫底的人你怎么处理？", en: "Your worst-performing team member — how do you deal with it?" },
      { zh: "新开一个区域，你第一个月的动作顺序是什么？", en: "Opening a new district — what's the order of your moves in month one?" }
    ],
    insider: { zh: "强的人算得清单均补贴和履约成本对城市盈亏的影响，弱的人只会加补贴、加人。", en: "Strong GMs can price what per-order subsidy and delivery cost do to city P&L; weak ones only add subsidy and headcount." },
    followups: [
      { zh: "你这座城的单均成本是多少，拆开都有哪些？", en: "What's your cost per order, and what's it made of?" },
      { zh: "补贴停了以后单量回落了多少？", en: "When the subsidy stopped, how far did volume fall back?" }
    ]
  },
  "ll-bd": {
    screens: { zh: "扛得住拒绝的韧性和当场说服老板签约的本事，也看有没有自己的拜访节奏和跟进记录。", en: "Resilience against rejection and the ability to close an owner on the spot, plus a real routine for visits and follow-up records." },
    asks: [
      { zh: "你一天拜访多少家，签下几家？", en: "How many merchants do you visit a day, and how many sign?" },
      { zh: "老板说已经上了别的平台不想再上，你怎么说？", en: "The owner says they're already on another platform — what do you say?" },
      { zh: "你签下来的商户，现在还在经营的有多少？", en: "How many of the merchants you signed are still trading?" },
      { zh: "商户嫌佣金高，你怎么谈？", en: "They think the commission is too high — how do you negotiate?" }
    ],
    insider: { zh: "强的人记得每家老板在意什么、下次上门该带什么，弱的人扫完一条街就没有第二次跟进。", en: "Strong BDs remember what each owner cares about and what to bring next visit; weak ones cover a street once and never follow up." },
    followups: [
      { zh: "你签的商户里有多少一个月内就下架了，为什么？", en: "How many of your signings went dark within a month, and why?" },
      { zh: "你怎么判断一家店签下来真能出单？", en: "How do you tell a shop will actually generate orders once it's live?" }
    ]
  },
  "ll-merchops": {
    screens: { zh: "能不能真把商户的生意做起来，从菜单、出餐、活动这些具体地方动手，而不是只处理工单。", en: "Can they genuinely grow a merchant's business by working the menu, kitchen speed and promotions, rather than closing tickets." },
    asks: [
      { zh: "你带的商户里出单最好的那家，你帮他改了什么？", en: "Your best-performing merchant — what did you change for them?" },
      { zh: "一家店流量有但转化差，你从哪看？", en: "A shop gets traffic but converts badly — where do you look?" },
      { zh: "商户不肯参加平台活动，你怎么谈？", en: "A merchant refuses to join a platform campaign — how do you talk to them?" },
      { zh: "你手上多少商户，精力怎么分配？", en: "How many merchants do you carry, and how do you allocate your time?" }
    ],
    insider: { zh: "强的人会翻商户的菜单和评价，找出单的堵点，弱的人只把平台活动通知一遍。", en: "Strong ops read the merchant's menu and reviews to find what blocks orders; weak ones just relay the campaign announcement." },
    followups: [
      { zh: "你说帮他把单量做起来了，其中有多少是平台补贴撑着的？", en: "You lifted their orders — how much of that was platform subsidy holding it up?" },
      { zh: "商户抱怨佣金和配送费，你怎么把账算给他听？", en: "They complain about commission and delivery fees — how do you walk them through the math?" }
    ]
  },
  "ll-catops": {
    screens: { zh: "品类结构和毛利的账，能不能定下货架上主推什么、砍掉什么，并说清对单量和利润的影响。", en: "The assortment-and-margin math — can they decide what gets pushed and what gets cut, and say what it does to volume and profit." },
    asks: [
      { zh: "你负责的品类去年单量和毛利怎么变的？", en: "How did your category's order volume and margin move last year?" },
      { zh: "一个品类在你的城市渗透率低，你怎么补供给？", en: "Your category has low penetration in this city — how do you add supply?" },
      { zh: "选品你按什么标准，砍过哪些品？", en: "What's your selection standard, and what have you cut?" },
      { zh: "品类之间抢同一批流量，你怎么分配？", en: "Categories compete for the same traffic — how do you allocate?" }
    ],
    insider: { zh: "强的人从缺什么供给、用户搜了什么没搜到入手，弱的人照着行业榜单抄一遍商品结构。", en: "Strong managers start from what supply is missing and what users searched for and didn't find; weak ones copy the industry's top-seller list." },
    followups: [
      { zh: "你说的渗透率，分母是怎么定的？", en: "That penetration figure — what's the denominator?" },
      { zh: "主推品的毛利和它的拉新价值冲突时，你选哪个？", en: "When a hero item's margin fights its acquisition value, which do you pick?" }
    ]
  },
  "ll-growth": {
    screens: { zh: "补贴和活动的账算不算得清，能不能找到既拉得动新客又不一直亏钱的做法。", en: "Whether the subsidy and campaign math holds up — can they acquire without bleeding and connect it to repeat orders." },
    asks: [
      { zh: "你发出去的券核销率多少，领券的人后来复购吗？", en: "Your coupons — what's the redemption rate, and do the redeemers order again?" },
      { zh: "一次活动单量翻倍但亏得厉害，你怎么改？", en: "A campaign doubles orders and loses a lot of money — how do you change it?" },
      { zh: "首单补贴给多少合适，你怎么试出来的？", en: "How much first-order subsidy is right, and how did you find that number?" },
      { zh: "搜索和推荐的位置怎么分给不同品类？", en: "How do you split search and recommendation slots across categories?" }
    ],
    insider: { zh: "强的人盯补贴带来的增量订单和回本周期，弱的人只看活动期间那个单量峰值。", en: "Strong ops watch incremental orders and payback on subsidy; weak ones only look at the peak during the campaign." },
    followups: [
      { zh: "你说的增量，怎么排除本来就会下单的人？", en: "Incremental — how do you exclude people who'd have ordered anyway?" },
      { zh: "券停了以后，这批用户还在下单吗？", en: "Once the coupons stopped, did that cohort keep ordering?" }
    ]
  },
  "ll-txpm": {
    screens: { zh: "能不能把下单、撮合、定价这条链上的异常想全，一条双边规则改下去会牵动谁也清楚。", en: "Can they think through every failure case from order to assignment to pricing, and know who a two-sided rule change hits." },
    asks: [
      { zh: "从下单到接单这一段，你处理过哪些异常场景？", en: "Between placing and accepting an order, which failure cases have you handled?" },
      { zh: "配送费怎么定，涨了用户会流失，你怎么试？", en: "How do you set the delivery fee — raise it and users leave, so how do you test it?" },
      { zh: "商户超时和骑手超时的责任怎么分，产品上怎么落？", en: "Merchant lateness versus rider lateness — how do you assign fault, and how does the product express it?" },
      { zh: "高峰期爆单，产品上你有哪些手段？", en: "Peak-hour order flood — what product levers do you have?" }
    ],
    insider: { zh: "强的人一开口就把商户、骑手、用户三方的反应都算进去，弱的人只画用户端那条顺畅流程。", en: "Strong PMs work in the merchant, rider and user reaction from the first sentence; weak ones only draw a smooth consumer flow." },
    followups: [
      { zh: "这个规则上线后，骑手会怎么绕过去？", en: "With that rule live, how will riders game it?" },
      { zh: "你说超时率降了，是真的快了，还是把预计时间放宽了？", en: "You cut the late rate — did delivery get faster, or did the ETA get looser?" }
    ]
  },
  "ll-algo": {
    screens: { zh: "运筹和机器学习的真功底，把分单、定价、时间预估当成一个带约束的实时系统来解。", en: "Real OR and ML depth — treating assignment, pricing and ETA as one real-time constrained system." },
    asks: [
      { zh: "分单模型你怎么建，目标函数和约束是什么？", en: "How do you model dispatch, and what are the objective and the constraints?" },
      { zh: "预计到达时间偏差大，你从哪几块查？", en: "ETA error is high — which pieces do you check?" },
      { zh: "高峰运力不够，你怎么在拒单和延误之间分配？", en: "Capacity is short at peak — how do you split the pain between rejected orders and late ones?" },
      { zh: "动态定价的上限怎么定，怎么避免用户觉得被宰？", en: "How do you cap surge pricing and keep users from feeling gouged?" }
    ],
    insider: { zh: "强的人清楚自己的模型把成本转给了骑手还是用户，弱的人只优化平均时长这一个数。", en: "Strong engineers know whether their model pushed cost onto riders or onto users; weak ones optimize average delivery time alone." },
    followups: [
      { zh: "你说时间预估准了，是尾部准了还是均值准了？", en: "You say the ETA got accurate — the tail or the mean?" },
      { zh: "顺路单合并会让某些订单特别慢，你怎么兜住？", en: "Batching makes some orders very slow — how do you protect them?" }
    ]
  },
  "ll-capops": {
    screens: { zh: "现场调度的实操能力，高峰和恶劣天气下能不能把时效和爆单守住。", en: "Hands-on dispatch — can they hold delivery times and absorb order floods at peak and in bad weather." },
    asks: [
      { zh: "暴雨天单量涨、骑手少，你的处置顺序是什么？", en: "Heavy rain, volume up, riders short — what's your order of action?" },
      { zh: "你的站点时效多少，超时单主要卡在哪一段？", en: "What's your station's delivery time, and which leg do late orders stall in?" },
      { zh: "排班怎么排，怎么让骑手愿意上高峰？", en: "How do you build the shift plan and get riders to take peak?" },
      { zh: "一个站点连着被投诉，你怎么查？", en: "One station keeps getting complaints — how do you investigate?" }
    ],
    insider: { zh: "强的人按取餐、等餐、送达分段拆时效，弱的人只盯总时长，然后催骑手快点。", en: "Strong ops split delivery time into pickup, kitchen wait and drop-off; weak ones stare at the total and tell riders to hurry." },
    followups: [
      { zh: "你说超时率降了，有多少是靠调预计时间或者派单半径？", en: "Your late rate fell — how much came from adjusting ETAs or the assignment radius?" },
      { zh: "高峰缺多少运力，你提前几天能看出来？", en: "How short is capacity at peak, and how many days ahead can you see it?" }
    ]
  },
  "ll-riderops": {
    screens: { zh: "能不能招得进、留得住骑手，把奖励、培训和关怀花的钱变成稳定的在线运力。", en: "Can they recruit and keep riders, and turn incentive, training and support spend into steady online capacity." },
    asks: [
      { zh: "你的骑手月流失多少，走的人主要卡在哪？", en: "What's your monthly rider attrition, and where do the leavers drop out?" },
      { zh: "新骑手前两周留存最低，你做了什么？", en: "New riders churn hardest in the first two weeks — what did you do?" },
      { zh: "奖励方案怎么设计，成本和在线时长怎么平衡？", en: "How do you design the incentive, and how do you balance cost against online hours?" },
      { zh: "骑手情绪起来了、要集体停止接单，你怎么处理？", en: "Riders are angry and threatening to stop accepting orders — how do you handle it?" }
    ],
    insider: { zh: "强的人知道骑手在意的是单价、等餐还是罚款，弱的人只会加钱冲一波。", en: "Strong ops know whether riders care about per-order pay, kitchen waits or penalties; weak ones just throw money at one week." },
    followups: [
      { zh: "去掉奖励期，你说的留存提升还剩多少？", en: "Take out the incentive period — how much retention gain is left?" },
      { zh: "骑手实际到手收入和你算的差多少，差在哪？", en: "How far is a rider's real take-home from your model, and where's the gap?" }
    ]
  },
  "ll-scm": {
    screens: { zh: "备货和仓内效率的功底，能不能在缺货、损耗和周转之间把库存卡在合适的位置。", en: "Replenishment and in-warehouse fundamentals — can they land inventory between stockouts, spoilage and turns." },
    asks: [
      { zh: "你的仓缺货率和损耗率是多少，怎么压下来的？", en: "What are your stockout and shrink rates, and how did you bring them down?" },
      { zh: "生鲜类怎么定订货量，预测靠什么？", en: "How do you set order quantities for fresh produce, and what drives the forecast?" },
      { zh: "新开一个前置仓，选址和商品结构你怎么定？", en: "Opening a new forward warehouse — how do you pick the site and the assortment?" },
      { zh: "仓内拣货效率怎么提，动线你怎么调？", en: "How do you raise picking productivity, and how did you change the pick path?" }
    ],
    insider: { zh: "强的人盯缺货和损耗两头一起看，弱的人只保不缺货，结果全砸在损耗上。", en: "Strong managers watch stockouts and spoilage at the same time; weak ones guarantee availability and eat it all in waste." },
    followups: [
      { zh: "你说的缺货率，是按商品算还是按订单算？", en: "Your stockout rate — per SKU or per order?" },
      { zh: "预测失准的那几天，你是怎么补的？", en: "The days the forecast missed — how did you cover?" }
    ]
  },
  "ll-trust": {
    screens: { zh: "判定的分寸和识别作弊的敏感度，处理投诉时既护住体验，又不让平台被人钻空子。", en: "Proportion in adjudication and a nose for fraud — protecting the experience without leaving the platform open to being worked." },
    asks: [
      { zh: "用户说菜里有异物要求赔付，你怎么判？", en: "A user claims there was something foreign in the food and wants compensation — how do you rule?" },
      { zh: "你怎么识别刷单，抓过哪几种手法？", en: "How do you spot fake orders, and which schemes have you caught?" },
      { zh: "商户和骑手互相甩责任，你怎么定责？", en: "Merchant and rider blame each other — how do you assign fault?" },
      { zh: "恶意差评和真实差评你怎么分？", en: "How do you separate a malicious review from a real one?" }
    ],
    insider: { zh: "强的人有自己的一条证据链和判定顺序，弱的人一律先赔用户，把成本转给商户。", en: "Strong specialists have their own evidence chain and order of checks; weak ones pay every user out and pass the cost to the merchant." },
    followups: [
      { zh: "你的判定被推翻过吗，因为什么？", en: "Has a ruling of yours been overturned, and over what?" },
      { zh: "你说抓到了刷单，误伤了多少正常商户？", en: "You caught fake orders — how many legitimate merchants got caught with them?" }
    ]
  },
  "ll-data": {
    screens: { zh: "能不能把订单密度、供需缺口和履约时效算成城市团队照着就能做的动作。", en: "Can they turn order density, supply-demand gaps and delivery times into moves a city team can execute." },
    asks: [
      { zh: "一个城市单量不涨，你怎么拆是需求问题还是供给问题？", en: "A city's volume is flat — how do you tell a demand problem from a supply problem?" },
      { zh: "单均成本你怎么拆，哪一项最有优化空间？", en: "How do you break down cost per order, and which line has the most room?" },
      { zh: "补贴的效果你怎么算，怎么排除自然增长？", en: "How do you measure subsidy effect and strip out organic growth?" },
      { zh: "供需缺口你用什么指标衡量，怎么给到运营？", en: "What metric do you use for the supply-demand gap, and how do you hand it to ops?" }
    ],
    insider: { zh: "强的人算到网格和时段这一层，弱的人只出城市维度的日报。", en: "Strong analysts get down to the grid and the time slot; weak ones ship a city-level daily report." },
    followups: [
      { zh: "你说的缺口，是缺骑手还是缺商户，你怎么分开的？", en: "That gap — riders or merchants, and how did you separate them?" },
      { zh: "你的结论落地了吗，运营照着做之后数怎么变？", en: "Did ops act on it, and what did the numbers do after?" }
    ]
  },

  /* ---- gamedev 发行环节四席 ----
     这张图别的环节都有情报，只有发行这一环空着，13 个目录岗位（游戏发行、买量、
     Liveops、电竞社区）因此取不到考察点。 */
  "gm-pub": {
    screens: { zh: "对一款产品从定档到上线的全盘掌控：买量、渠道、版本与舆情能不能同时管住。", en: "Owning a launch end to end: UA, channels, build, and sentiment held together." },
    asks: [
      { zh: "你发过的产品首月流水多少，回本了吗？", en: "First-month revenue on a title you shipped — did it pay back?" },
      { zh: "定档前你要看哪几个测试数据才敢上？", en: "Which test metrics must you see before you greenlight the date?" },
      { zh: "上线首日服务器出问题、评分掉到三分，你按什么顺序处理？", en: "Day-one outage and the rating drops — what's your order of action?" }
    ],
    insider: { zh: "强的人讲得出自己叫停或延期过哪一次以及依据，弱的人只讲发过什么。", en: "Strong publishers name a launch they delayed or stopped and why; weak ones list titles." },
    followups: [
      { zh: "这款产品的次留和七留分别多少，达标线你定在哪？", en: "Day-one and day-seven retention — where was your bar?" }
    ]
  },
  "gm-ua": {
    screens: { zh: "买量的成本与回本判断：花出去的钱多久收回来，素材靠什么迭代。", en: "UA economics: payback horizon and how creative iterates." },
    asks: [
      { zh: "你的单个安装成本和首日回本率多少？", en: "What's your cost per install and day-one ROAS?" },
      { zh: "一条素材跑衰了你怎么判断，下一条从哪里改？", en: "How do you know a creative has fatigued, and what changes next?" },
      { zh: "预算翻倍但成本不能涨，你怎么做？", en: "Double the budget without raising cost — how?" }
    ],
    insider: { zh: "强的人盯的是长周期回本与素材产能，弱的人只报当天的量。", en: "Strong buyers watch long-horizon payback and creative throughput; weak ones report daily volume." },
    followups: [
      { zh: "买来的用户和自然用户的留存差多少？", en: "How far does paid retention trail organic?" }
    ]
  },
  "gm-liveops": {
    screens: { zh: "版本与活动的节奏感：靠什么把留存和付费同时撑住，而不是靠一次性冲量。", en: "Version and event cadence: holding retention and monetization together, not spiking once." },
    asks: [
      { zh: "你排的活动日历长什么样，为什么这么排？", en: "What does your event calendar look like, and why that order?" },
      { zh: "付费率下滑，你会先动定价还是先动内容？", en: "Paying conversion is sliding — pricing first or content first?" },
      { zh: "一次活动把大R榨干了，后面几个月怎么办？", en: "An event squeezed the whales dry — what happens the next few months?" }
    ],
    insider: { zh: "强的人会讲清一次活动对后续留存的透支，弱的人只报活动期间的流水峰值。", en: "Strong live ops explain what an event borrowed from later retention; weak ones quote peak revenue." },
    followups: [
      { zh: "这次活动之后大R的流失有变化吗？", en: "Did whale churn change after that event?" }
    ]
  },
  "gm-esports": {
    screens: { zh: "赛事与社区的经营意识：投入能不能换回留存与口碑，不只是热闹。", en: "Esports and community as investment: does it buy retention and goodwill, not just noise." },
    asks: [
      { zh: "你办过的赛事花了多少、带来了什么可衡量的结果？", en: "What did your tournament cost, and what measurable result came back?" },
      { zh: "社区里对某次改动骂声一片，你怎么处理？", en: "The community is furious about a change — how do you handle it?" },
      { zh: "怎么挑主播与合作方，标准是什么？", en: "How do you pick streamers and partners — what's the bar?" }
    ],
    insider: { zh: "强的人拿留存与回流数据说赛事价值，弱的人只报观看人数。", en: "Strong community leads justify events with retention and win-back data; weak ones quote viewership." },
    followups: [
      { zh: "赛事期间的新增用户三个月后还剩多少？", en: "Of the users acquired during the event, how many remain after three months?" }
    ]
  }
};
