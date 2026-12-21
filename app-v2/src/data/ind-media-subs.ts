import type { Industry } from "./atlas";

/* ============================================================================
   运转图 · 广告/传媒/文体 细分子行业（2026.07 按 07.14 拍板三层架构）
   ----------------------------------------------------------------------------
   四张新图：内容产业总览（chain）、新闻/出版（chain + 三审闸口）、文娱/演出
   （chain）、体育（chain）。广告/公关/会展挂 agency、影视/内容挂 film。
   ============================================================================ */

/* ---- 内容产业总览 —— 策划到变现链 ---- */
export const mediaOverview: Industry = {
  id: "media-overview",
  name: { zh: "内容产业", en: "Content industry" },
  archetype: "chain",
  tagline: {
    zh: "内容行业的共性主线：策划选题、生产制作、分发触达、商业变现；变现数据和用户反馈回流到下一轮选题。",
    en: "The shared spine of content: plan and pick topics, produce, distribute, monetize; revenue and audience data loop back into the next round of topics.",
  },
  frame: "内容价值链 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：内容产业的通例策划-制作-分发-变现链", en: "Industry-wide: the generic plan-produce-distribute-monetize chain" } },
  loop: { from: "monetize", to: "plan", label: { zh: "变现与用户数据 → 回流选题策划", en: "revenue & audience data → topic planning" } },
  slots: [
    { id: "plan", label: { zh: "策划选题", en: "Plan" }, note: { zh: "选题、企划与版权", en: "topics, planning, rights" } },
    { id: "produce", label: { zh: "生产制作", en: "Produce" }, note: { zh: "内容与节目制作", en: "content and program production" } },
    { id: "distribute", label: { zh: "分发触达", en: "Distribute" }, note: { zh: "渠道分发与运营", en: "channel distribution and ops" } },
    { id: "monetize", label: { zh: "商业变现", en: "Monetize" }, note: { zh: "广告、版权与带货", en: "ads, licensing, commerce" } },
  ],
  roles: [
    { id: "mdo-plan", name: { zh: "内容策划与版权", en: "Content Planner" }, title: "Producer", soc: "27-2012", slot: "plan", tier: "mid", turns: { zh: "把趋势和版权变成可做的选题", en: "Trend and rights → workable topics" }, conf: "medium",
      interview: { screens: { zh: "选题判断和版权意识", en: "Topic judgment and rights sense" },
        asks: [{ zh: "怎么判断一个选题能不能火", en: "How do you judge whether a topic will land" }],
        insider: { zh: "强的人拿数据和受众验证选题，弱的人凭感觉", en: "Strong ones validate topics with data and audience, weak ones by gut" } } },
    { id: "mdo-produce", name: { zh: "内容制作与制片", en: "Content Producer" }, title: "Producer", soc: "27-2012", slot: "produce", tier: "mid", turns: { zh: "把选题做成成品内容", en: "Topics → finished content" }, conf: "high",
      interview: { screens: { zh: "制作把控和成本节奏", en: "Production control and cost cadence" },
        asks: [{ zh: "预算有限你怎么保质量", en: "Tight budget — how do you protect quality" }],
        insider: { zh: "强的人在前期把控成本，弱的人后期救火", en: "Strong ones control cost up front, weak ones firefight in post" } } },
    { id: "mdo-distribute", name: { zh: "分发与新媒体运营", en: "Distribution Ops" }, title: "Media Ops Specialist", slot: "distribute", tier: "junior", emerging: true, turns: { zh: "把内容分发到平台并做起量", en: "Content distributed and grown on platforms" }, conf: "medium",
      interview: { screens: { zh: "平台算法和分发效率", en: "Platform algorithms and distribution efficiency" },
        asks: [{ zh: "内容播放低你怎么调", en: "Low views — how do you adjust" }],
        insider: { zh: "强的人按平台机制做分发，弱的人一稿多投", en: "Strong ones tailor to each platform, weak ones cross-post one cut" } } },
    { id: "mdo-monetize", name: { zh: "商业化广告", en: "Monetization" }, title: "Advertising Sales Manager", soc: "11-2011", slot: "monetize", tier: "mid", turns: { zh: "把流量变成广告与版权收入", en: "Traffic → ad and licensing revenue" }, conf: "medium",
      interview: { screens: { zh: "商业化模式和客户经营", en: "Monetization models and accounts" },
        asks: [{ zh: "流量大但变现差你怎么办", en: "High traffic, weak monetization — now what" }],
        insider: { zh: "强的人按内容调性匹配客户，弱的人硬塞广告", en: "Strong ones match advertisers to tone, weak ones force-fit ads" } } },
  ],
  handoffs: [
    { from: "mdo-plan", to: "mdo-produce", gives: { zh: "确定的选题与版权", en: "Approved topics and rights" }, src: "SIPOC", conf: "medium" },
    { from: "mdo-produce", to: "mdo-distribute", gives: { zh: "成品内容", en: "Finished content" }, src: "SIPOC", conf: "high" },
    { from: "mdo-distribute", to: "mdo-monetize", gives: { zh: "分发起量的内容与流量", en: "Distributed content and traffic" }, src: "manual", conf: "medium" },
    { from: "mdo-monetize", to: "OUT", gives: { zh: "变现的内容", en: "Monetized content" }, src: "SIPOC", conf: "medium" },
    { from: "mdo-monetize", to: "mdo-plan", gives: { zh: "变现与用户数据回流选题", en: "Revenue & audience data to planning" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "mdo-distribute", to: "mdo-plan", note: { zh: "分发懂受众转策划", en: "distribution → planning" } },
    { from: "mdo-produce", to: "mdo-plan", note: { zh: "制作转策划", en: "production → planning" } },
    { from: "mdo-distribute", to: "mdo-monetize", note: { zh: "运营转商业化", en: "ops → monetization" } },
  ],
};

/* ---- 新闻 / 出版 —— 选题到发布的把关链 ---- */
export const mediaNews: Industry = {
  id: "media-news",
  name: { zh: "新闻 / 出版", en: "News & publishing" },
  archetype: "chain",
  tagline: {
    zh: "新闻出版靠把关立身：选题报题、采编写作、三审三校、发布分发，审校是过不去就不能发的闸门；读者反馈回流到选题。",
    en: "News and publishing live on editorial gatekeeping: pitch, report and write, multi-round review, publish; review is the gate you can't pass without; reader feedback loops into topics.",
  },
  frame: "采编流程 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：新闻 / 出版的通例采编流程", en: "Industry-wide: the generic editorial flow" } },
  loop: { from: "publish", to: "topic", label: { zh: "读者反馈与热点 → 回流选题报题", en: "reader feedback & trends → pitching" } },
  slots: [
    { id: "topic", label: { zh: "选题报题", en: "Pitch" }, note: { zh: "选题策划与报题", en: "topic planning and pitching" } },
    { id: "edit", label: { zh: "采编写作", en: "Report & write" }, note: { zh: "采访、写稿与组稿", en: "reporting, writing, editing" } },
    { id: "review", label: { zh: "三审三校", en: "Review" }, note: { zh: "内容审核与校对，发布闸口", en: "review and proofing; the gate" } },
    { id: "publish", label: { zh: "发布分发", en: "Publish" }, note: { zh: "发布、分发与运营", en: "publish, distribute, operate" } },
  ],
  roles: [
    { id: "nwp-reporter", name: { zh: "记者采编", en: "Reporter & Editor" }, title: "News Reporter", soc: "27-3023", slot: "edit", tier: "mid", turns: { zh: "把选题采写成可发的稿件", en: "Topics reported and written into publishable pieces" }, conf: "high",
      interview: { screens: { zh: "采写功底和事实核查", en: "Reporting craft and fact-checking" },
        asks: [{ zh: "信源单一你怎么核实", en: "A single source — how do you verify" }],
        insider: { zh: "强的人多源交叉核实，弱的人照通稿改", en: "Strong ones cross-verify sources, weak ones rewrite press releases" } } },
    { id: "nwp-planner", name: { zh: "内容策划与选题", en: "Content Planner" }, title: "Editor", soc: "27-3041", slot: "topic", tier: "mid", turns: { zh: "把热点和方向变成选题", en: "Trends and direction → topics" }, conf: "medium",
      interview: { screens: { zh: "选题敏感和方向把握", en: "Topic sense and editorial direction" },
        asks: [{ zh: "怎么在合规内做有传播力的选题", en: "How do you pick spreadable topics within compliance" }],
        insider: { zh: "强的人平衡传播和底线，弱的人只追热点", en: "Strong ones balance reach and the line, weak ones chase clicks" } } },
    { id: "nwp-reviewer", name: { zh: "审校编审", en: "Reviewer & Copy Editor" }, title: "Copy Editor", soc: "27-3041", slot: "review", tier: "senior", turns: { zh: "把内容的事实、导向与差错审住", en: "Guards facts, stance, and errors" }, conf: "medium",
      interview: { screens: { zh: "审校严谨和导向把握", en: "Review rigor and stance judgment" },
        asks: [{ zh: "抢时效和保准确冲突你怎么办", en: "Speed vs. accuracy — now what" }],
        insider: { zh: "强的人对事实和导向零容忍，弱的人抓错别字", en: "Strong ones are zero-tolerance on facts and stance, weak ones catch typos" } } },
    { id: "nwp-publish", name: { zh: "出版与新媒体发行", en: "Publishing & Distribution" }, title: "Publishing Specialist", slot: "publish", tier: "junior", emerging: true, turns: { zh: "把内容发布到各渠道并运营", en: "Content published and run across channels" }, conf: "medium",
      interview: { screens: { zh: "多渠道发布和运营", en: "Multi-channel publishing and ops" },
        asks: [{ zh: "同一内容不同平台你怎么改", en: "One piece, many platforms — how do you adapt it" }],
        insider: { zh: "强的人按平台重构内容，弱的人一稿多发", en: "Strong ones recut per platform, weak ones cross-post" } } },
  ],
  handoffs: [
    { from: "nwp-planner", to: "nwp-reporter", gives: { zh: "确定的选题", en: "Approved topics" }, src: "SIPOC", conf: "medium" },
    { from: "nwp-reporter", to: "nwp-reviewer", gives: { zh: "待审的稿件", en: "Drafts for review" }, src: "SIPOC", conf: "high" },
    { from: "nwp-reviewer", to: "nwp-reporter", gives: { zh: "退回修改的稿件", en: "Pieces sent back to revise" }, src: "manual", conf: "high", loop: true },
    { from: "nwp-reviewer", to: "nwp-publish", gives: { zh: "审定通过的内容", en: "Approved content" }, src: "SIPOC", conf: "high" },
    { from: "nwp-publish", to: "OUT", gives: { zh: "发布的内容", en: "Published content" }, src: "SIPOC", conf: "high" },
    { from: "nwp-publish", to: "nwp-planner", gives: { zh: "读者反馈与热点回流选题", en: "Reader feedback and trends to pitching" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "nwp-reporter", to: "nwp-planner", note: { zh: "记者转内容策划", en: "reporter → planner" } },
    { from: "nwp-reporter", to: "nwp-reviewer", note: { zh: "记者升编审", en: "reporter → reviewer" } },
    { from: "nwp-publish", to: "nwp-planner", note: { zh: "发行转选题策划", en: "distribution → planning" } },
  ],
};

/* ---- 文娱 / 演出 —— 企划到巡演链 ---- */
export const mediaEnt: Industry = {
  id: "media-ent",
  name: { zh: "文娱 / 演出", en: "Entertainment & live" },
  archetype: "chain",
  tagline: {
    zh: "文娱内容从企划到观众：艺人 / 内容企划、制作排演、宣传发行、巡演 / 直播，一个项目一条链；票房口碑回流到下一个企划。",
    en: "Entertainment from concept to audience: talent/content planning, production, promotion, tour or livestream; box-office and word-of-mouth loop into the next project.",
  },
  frame: "文娱项目流程 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：文娱演出的通例项目链", en: "Industry-wide: the generic entertainment project chain" } },
  loop: { from: "tour", to: "plan", label: { zh: "票房与口碑 → 回流下一个企划", en: "box office & buzz → the next project" } },
  slots: [
    { id: "plan", label: { zh: "企划", en: "Plan" }, note: { zh: "艺人与内容企划", en: "talent and content planning" } },
    { id: "produce", label: { zh: "制作排演", en: "Produce" }, note: { zh: "制作、排练与录制", en: "production, rehearsal, recording" } },
    { id: "promote", label: { zh: "宣传发行", en: "Promote" }, note: { zh: "宣发、票务与营销", en: "promotion, ticketing, marketing" } },
    { id: "tour", label: { zh: "巡演 / 直播", en: "Tour / Live" }, note: { zh: "演出、巡演与直播", en: "performance, tour, livestream" } },
  ],
  roles: [
    { id: "entm-plan", name: { zh: "内容与项目企划", en: "Content Planner" }, title: "Producer", soc: "27-2012", slot: "plan", tier: "mid", turns: { zh: "把艺人和 IP 变成能做的项目", en: "Talent and IP → a workable project" }, conf: "medium",
      interview: { screens: { zh: "项目判断和资源整合", en: "Project judgment and resourcing" },
        asks: [{ zh: "一个项目你怎么判断值不值得投", en: "How do you judge whether a project is worth backing" }],
        insider: { zh: "强的人算得清投入产出，弱的人只看阵容", en: "Strong ones model the P&L, weak ones just chase the lineup" } } },
    { id: "entm-producer", name: { zh: "制作人与导演", en: "Producer & Director" }, title: "Producer & Director", soc: "27-2012", slot: "produce", tier: "senior", turns: { zh: "把企划排演成能上的作品", en: "Plans rehearsed into a show" }, conf: "high",
      interview: { screens: { zh: "制作把控和现场能力", en: "Production control and live command" },
        asks: [{ zh: "排期紧预算超你怎么砍", en: "Tight schedule, over budget — what do you cut" }],
        insider: { zh: "强的人保住核心体验砍边角，弱的人平均砍", en: "Strong ones protect the core experience, weak ones cut evenly" } } },
    { id: "entm-promote", name: { zh: "宣发营销", en: "Promotion & Marketing" }, title: "Marketing Manager", soc: "11-2021", slot: "promote", tier: "mid", turns: { zh: "把作品宣出去、把票卖出去", en: "Promotes the show and sells the tickets" }, conf: "medium",
      interview: { screens: { zh: "宣发节奏和票务转化", en: "Promotion cadence and ticket conversion" },
        asks: [{ zh: "预售不佳你怎么救", en: "Weak presales — how do you rescue it" }],
        insider: { zh: "强的人按售票数据调宣发，弱的人一套打法到底", en: "Strong ones adjust by ticket data, weak ones run one playbook" } } },
    { id: "entm-tour", name: { zh: "演出与巡演运营", en: "Live & Tour Ops" }, title: "Event Operations Manager", soc: "13-1121", slot: "tour", tier: "mid", turns: { zh: "把演出和巡演落地执行好", en: "Executes shows and tours on the ground" }, conf: "medium",
      interview: { screens: { zh: "现场执行和风险把控", en: "On-site execution and risk control" },
        asks: [{ zh: "演出现场突发状况你怎么处置", en: "An incident during the show — your response" }],
        insider: { zh: "强的人有完整应急预案，弱的人临场慌", en: "Strong ones carry a full contingency plan, weak ones panic on site" } } },
  ],
  handoffs: [
    { from: "entm-plan", to: "entm-producer", gives: { zh: "立项的项目与阵容", en: "Approved project and lineup" }, src: "SIPOC", conf: "medium" },
    { from: "entm-producer", to: "entm-promote", gives: { zh: "制作完成的作品", en: "A finished show" }, src: "SIPOC", conf: "high" },
    { from: "entm-promote", to: "entm-tour", gives: { zh: "宣发到位的演出", en: "A promoted show ready to run" }, src: "JD", conf: "medium" },
    { from: "entm-tour", to: "OUT", gives: { zh: "落地的演出与巡演", en: "Live shows and tours" }, src: "SIPOC", conf: "medium" },
    { from: "entm-tour", to: "entm-plan", gives: { zh: "票房与口碑回流企划", en: "Box office & buzz to planning" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "entm-promote", to: "entm-plan", note: { zh: "宣发转企划", en: "promotion → planning" } },
    { from: "entm-tour", to: "entm-producer", note: { zh: "巡演运营转制作", en: "tour ops → production" } },
    { from: "entm-producer", to: "entm-plan", note: { zh: "制作转企划", en: "production → planning" } },
  ],
};

/* ---- 体育 —— 赛事版权到粉丝运营链 ---- */
export const mediaSports: Industry = {
  id: "media-sports",
  name: { zh: "体育", en: "Sports" },
  archetype: "chain",
  tagline: {
    zh: "体育产业围着赛事转：赛事版权与 IP、赛事运营、商务赞助、场馆与粉丝运营；上座与关注度回流到版权与商务价值。",
    en: "Sports revolves around events: rights and IP, event operations, commercial sponsorship, venue and fan operations; attendance and attention loop back into rights and commercial value.",
  },
  frame: "体育产业链 · SIPOC · O*NET SOC",
  scope: { kind: "industry", note: { zh: "行业全景：体育赛事的通例运营链", en: "Industry-wide: the generic sports-event chain" } },
  loop: { from: "fans", to: "rights", label: { zh: "上座与关注度 → 回流版权与商务价值", en: "attendance & attention → rights and commercial value" } },
  slots: [
    { id: "rights", label: { zh: "赛事版权 / IP", en: "Rights & IP" }, note: { zh: "赛事版权与 IP 运营", en: "event rights and IP" } },
    { id: "operate", label: { zh: "赛事运营", en: "Event ops" }, note: { zh: "赛事组织与执行", en: "event organization and delivery" } },
    { id: "sponsor", label: { zh: "商务赞助", en: "Sponsorship" }, note: { zh: "招商赞助与商业开发", en: "sponsorship and commercial" } },
    { id: "fans", label: { zh: "场馆 / 粉丝", en: "Venue & fans" }, note: { zh: "场馆运营与粉丝经营", en: "venue ops and fan engagement" } },
  ],
  roles: [
    { id: "spt-rights", name: { zh: "版权与赛事 IP", en: "Rights & IP Manager" }, title: "Sports Rights Manager", slot: "rights", tier: "senior", emerging: true, turns: { zh: "把赛事版权和 IP 经营成资产", en: "Runs event rights and IP as an asset" }, conf: "medium",
      interview: { screens: { zh: "版权价值判断和谈判", en: "Rights-value judgment and negotiation" },
        asks: [{ zh: "版权价格虚高你怎么谈", en: "Rights are overpriced — how do you negotiate" }],
        insider: { zh: "强的人按转播和商务价值定价，弱的人跟风抬价", en: "Strong ones price by broadcast and commercial value, weak ones follow the hype" } } },
    { id: "spt-operate", name: { zh: "赛事运营", en: "Event Operations" }, title: "Event Operations Manager", soc: "13-1121", slot: "operate", tier: "mid", turns: { zh: "把赛事组织执行到位", en: "Organizes and delivers the event" }, conf: "high",
      interview: { screens: { zh: "赛事组织和现场把控", en: "Event organization and on-site control" },
        asks: [{ zh: "大型赛事安保和流线你怎么规划", en: "A major event — how do you plan security and flow" }],
        insider: { zh: "强的人预案覆盖极端情况，弱的人只排常规", en: "Strong ones plan for extremes, weak ones only the normal case" } } },
    { id: "spt-biz", name: { zh: "体育商务与赞助", en: "Sports Commercial" }, title: "Sponsorship Manager", soc: "11-2011", slot: "sponsor", tier: "mid", turns: { zh: "把赛事关注度卖成赞助收入", en: "Turns event attention into sponsorship revenue" }, conf: "medium",
      interview: { screens: { zh: "商务开发和赞助权益设计", en: "Commercial development and rights packaging" },
        asks: [{ zh: "赞助商要求超出权益你怎么办", en: "A sponsor wants more than the package — now what" }],
        insider: { zh: "强的人把赞助权益量化，弱的人靠关系卖", en: "Strong ones quantify sponsorship value, weak ones sell on relationships" } } },
    { id: "spt-fans", name: { zh: "场馆与粉丝运营", en: "Venue & Fan Ops" }, title: "Fan Engagement Manager", slot: "fans", tier: "junior", emerging: true, turns: { zh: "把上座和粉丝黏性做起来", en: "Builds attendance and fan loyalty" }, conf: "medium",
      interview: { screens: { zh: "粉丝经营和场馆体验", en: "Fan engagement and venue experience" },
        asks: [{ zh: "上座率低你怎么提", en: "Low attendance — how do you lift it" }],
        insider: { zh: "强的人做会员和体验闭环，弱的人只发票", en: "Strong ones build membership and experience loops, weak ones just hand out tickets" } } },
  ],
  handoffs: [
    { from: "spt-rights", to: "spt-operate", gives: { zh: "拿到的赛事版权与 IP", en: "Secured event rights and IP" }, src: "SIPOC", conf: "medium" },
    { from: "spt-operate", to: "spt-biz", gives: { zh: "可商业化的赛事", en: "A commercializable event" }, src: "manual", conf: "medium" },
    { from: "spt-biz", to: "spt-fans", gives: { zh: "赞助与商业资源", en: "Sponsorship and commercial resources" }, src: "JD", conf: "medium" },
    { from: "spt-fans", to: "OUT", gives: { zh: "有观众和粉丝的赛事", en: "An event with audience and fans" }, src: "SIPOC", conf: "medium" },
    { from: "spt-fans", to: "spt-rights", gives: { zh: "上座与关注度回流版权价值", en: "Attendance & attention to rights value" }, src: "manual", conf: "medium", loop: true },
  ],
  mobility: [
    { from: "spt-operate", to: "spt-biz", note: { zh: "赛事运营转商务", en: "event ops → commercial" } },
    { from: "spt-fans", to: "spt-operate", note: { zh: "粉丝运营转赛事运营", en: "fan ops → event ops" } },
    { from: "spt-biz", to: "spt-rights", note: { zh: "商务转版权 IP", en: "commercial → rights" } },
  ],
};
