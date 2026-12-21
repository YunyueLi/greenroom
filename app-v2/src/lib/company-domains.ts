/* ============================================================================
   公司名 → 域名
   ----------------------------------------------------------------------------
   图标按域名取（见 company-logo.ts），所以「这家公司叫什么」到「它的域名是什么」
   这一步必须先对上。这张表就是那一步，也是自带图标库（public/logos）的清单来源：
   scripts/fetch-logos.mjs 按这里的域名去抓图、随包发布。

   为什么要这么大一张表，而不是靠招聘页地址推：
   · 人手动建的机会多数没有地址，只有一个公司名；
   · 中文名推不出域名（网易 → 163.com，米哈游 → mihoyo.com）；
   · 同一家公司在不同人嘴里是不同的名字——「深度求索」和「DeepSeek」、
     「字节跳动」和「ByteDance」、「IDG 资本」和「IDG Capital」。以前表里只收了
     中文那一个，用户写英文名就一个字都对不上，界面上就是一个字母块。
   所以**一家公司收它常见的所有叫法**，中英文都算数。查表在 company-identity.ts 里
   还会做一道归一（去掉「集团 / 公司 / 科技 / 控股」这类尾巴、忽略大小写与空格），
   这里不必把变体穷举干净。

   收录范围按用户真会投的地方排：国内互联网与 AI、投资机构与券商银行、咨询、
   国际科技与金融。长尾靠招聘页地址那条路，不进这张表。
   ============================================================================ */

export const BY_NAME: Record<string, string> = {
  /* ---- 国内互联网 ---- */
  腾讯: "tencent.com", Tencent: "tencent.com",
  阿里巴巴: "alibaba.com", 阿里: "alibaba.com", Alibaba: "alibaba.com",
  蚂蚁集团: "antgroup.com", 蚂蚁: "antgroup.com", "Ant Group": "antgroup.com",
  字节跳动: "bytedance.com", ByteDance: "bytedance.com", 抖音: "douyin.com", TikTok: "tiktok.com",
  网易: "163.com", NetEase: "163.com", 网易云音乐: "163.com", 网易游戏: "163.com",
  百度: "baidu.com", Baidu: "baidu.com",
  美团: "meituan.com", Meituan: "meituan.com", 美团点评: "meituan.com", 大众点评: "dianping.com",
  /* 子品牌跟着母公司走。按前缀认公司那一条有意不放行后面接汉字的写法（「京东方」
     是 BOE，不是京东），所以这类叫法要在表里各占一行。 */
  腾讯云: "tencent.com", 阿里云: "aliyun.com", 华为云: "huawei.com",
  百度智能云: "baidu.com", 小米汽车: "xiaomi.com", 字节跳动Seed: "bytedance.com",
  京东: "jd.com", JD: "jd.com", "JD.com": "jd.com",
  京东物流: "jd.com", "JD Logistics": "jd.com", 京东健康: "jd.com", "JD Health": "jd.com",
  拼多多: "pinduoduo.com", PDD: "pinduoduo.com", Temu: "temu.com",
  小米: "mi.com", Xiaomi: "mi.com",
  华为: "huawei.com", Huawei: "huawei.com",
  快手: "kuaishou.com", Kuaishou: "kuaishou.com",
  哔哩哔哩: "bilibili.com", B站: "bilibili.com", Bilibili: "bilibili.com",
  滴滴: "didiglobal.com", 滴滴出行: "didiglobal.com", DiDi: "didiglobal.com",
  携程: "ctrip.com", Ctrip: "ctrip.com", "Trip.com": "trip.com",
  小红书: "xiaohongshu.com", Xiaohongshu: "xiaohongshu.com", RED: "xiaohongshu.com",
  知乎: "zhihu.com", Zhihu: "zhihu.com",
  微博: "weibo.com", Weibo: "weibo.com",
  搜狐: "sohu.com", 新浪: "sina.com.cn", 奇虎360: "360.cn", 三六零: "360.cn",
  金山办公: "wps.cn", "Kingsoft Office": "wps.cn", WPS: "wps.cn", 金山: "kingsoft.com",
  vivo: "vivo.com", OPPO: "oppo.com", 荣耀: "hihonor.com", Honor: "hihonor.com",
  联想: "lenovo.com", Lenovo: "lenovo.com",
  海尔: "haier.com", 格力: "gree.com", 美的: "midea.com",
  比亚迪: "byd.com", BYD: "byd.com",
  蔚来: "nio.com", NIO: "nio.com",
  理想汽车: "lixiang.com", 理想: "lixiang.com",
  小鹏汽车: "xiaopeng.com", 小鹏: "xiaopeng.com", XPeng: "xiaopeng.com",
  宁德时代: "catl.com", CATL: "catl.com",
  中兴: "zte.com.cn", ZTE: "zte.com.cn",
  大疆: "dji.com", DJI: "dji.com",
  顺丰: "sf-express.com", 菜鸟: "cainiao.com", 饿了么: "ele.me", 高德: "amap.com",
  钉钉: "dingtalk.com", 飞书: "feishu.cn", Lark: "larksuite.com", 有道: "youdao.com",
  腾讯音乐: "tencentmusic.com", 腾讯音乐娱乐集团: "tencentmusic.com",
  "Tencent Music": "tencentmusic.com", "Tencent Music Entertainment": "tencentmusic.com",
  QQ音乐: "tencentmusic.com", "QQ Music": "tencentmusic.com",
  途虎: "tuhu.cn", 贝壳: "ke.com", 满帮: "ymm56.com", 作业帮: "zuoyebang.com",
  猿辅导: "yuanfudao.com", 得物: "dewu.com", 唯品会: "vip.com", 途家: "tujia.com",
  虎牙: "huya.com", 斗鱼: "douyu.com", 完美世界: "wanmei.com", 三七互娱: "37.com",
  米哈游: "mihoyo.com", miHoYo: "mihoyo.com", HoYoverse: "hoyoverse.com",
  莉莉丝: "lilith.com", Lilith: "lilith.com", 叠纸: "papergames.cn",
  巨人网络: "ztgame.com", 盛趣: "shandagames.com", 心动: "xd.com",

  /* ---- 国内 AI ---- */
  月之暗面: "moonshot.cn", "Moonshot AI": "moonshot.cn", Kimi: "moonshot.cn",
  智谱: "zhipuai.cn", 智谱AI: "zhipuai.cn", "Zhipu AI": "zhipuai.cn", 智谱清言: "zhipuai.cn",
  深度求索: "deepseek.com", DeepSeek: "deepseek.com",
  零一万物: "01.ai", "01.AI": "01.ai", 阶跃星辰: "stepfun.com", StepFun: "stepfun.com",
  百川智能: "baichuan-ai.com", Baichuan: "baichuan-ai.com",
  MiniMax: "minimax.io", 稀宇科技: "minimax.io",
  面壁智能: "modelbest.cn", ModelBest: "modelbest.cn",
  商汤: "sensetime.com", SenseTime: "sensetime.com",
  旷视: "megvii.com", Megvii: "megvii.com",
  科大讯飞: "iflytek.com", iFlytek: "iflytek.com",
  云从: "cloudwalk.com", 依图: "yitutech.com", 地平线: "horizon.ai", 寒武纪: "cambricon.com",
  摩尔线程: "mthreads.com", 壁仞: "birentech.com", 燧原: "enflame-tech.com",

  /* ---- 投资机构 ---- */
  "IDG资本": "idgcapital.com", "IDG 资本": "idgcapital.com", "IDG Capital": "idgcapital.com", IDG: "idgcapital.com",
  红杉中国: "hongshan.com", 红杉资本中国: "hongshan.com", HongShan: "hongshan.com",
  红杉: "sequoiacap.com", Sequoia: "sequoiacap.com", "Sequoia Capital": "sequoiacap.com",
  高瓴: "hillhousecap.com", 高瓴资本: "hillhousecap.com", Hillhouse: "hillhousecap.com",
  经纬创投: "matrixpartners.com.cn", 经纬中国: "matrixpartners.com.cn",
  真格基金: "zhenfund.com", ZhenFund: "zhenfund.com",
  源码资本: "sourcecodecap.com", 启明创投: "qimingvc.com", Qiming: "qimingvc.com",
  金沙江创投: "gsrventures.com", 五源资本: "5ycap.com", "5Y Capital": "5ycap.com",
  蓝驰创投: "bluerun.com", 北极光创投: "nlvc.com", 纪源资本: "ggvc.com", GGV: "ggvc.com",
  高榕创投: "gaorongvc.com", 高榕资本: "gaorongvc.com", 顺为资本: "shunwei.com", Shunwei: "shunwei.com",
  险峰长青: "k2vc.com", 峰瑞资本: "freesvc.com", 创新工场: "sinovationventures.com",
  云锋基金: "yfc.cn", 钟鼎资本: "zhongdingcapital.com", 达晨财智: "fortunecapital.cn",
  深创投: "szvc.com.cn", 毅达资本: "addorcapital.com", 君联资本: "legendcapital.com.cn",
  联想创投: "lcigvc.com", 鼎晖投资: "cdhfund.com", CDH: "cdhfund.com",
  中信产业基金: "citicpe.com", 中金资本: "cicc.com",
  华平投资: "warburgpincus.com", "Warburg Pincus": "warburgpincus.com",
  凯雷: "carlyle.com", Carlyle: "carlyle.com",
  KKR: "kkr.com", 黑石: "blackstone.com", Blackstone: "blackstone.com",
  贝莱德: "blackrock.com", BlackRock: "blackrock.com",
  老虎环球: "tigerglobal.com", "Tiger Global": "tigerglobal.com", Coatue: "coatue.com",
  淡马锡: "temasek.com.sg", Temasek: "temasek.com.sg", GIC: "gic.com.sg",
  软银: "softbank.com", SoftBank: "softbank.com",
  a16z: "a16z.com", "Andreessen Horowitz": "a16z.com",
  "Y Combinator": "ycombinator.com", 光速: "lsvp.com", "Lightspeed": "lsvp.com",
  "Index Ventures": "indexventures.com", Accel: "accel.com", Benchmark: "benchmark.com",
  "General Catalyst": "generalcatalyst.com", Greylock: "greylock.com", Bessemer: "bvp.com",
  Insight: "insightpartners.com", "Insight Partners": "insightpartners.com",
  Thrive: "thrivecap.com", "Founders Fund": "foundersfund.com",

  /* ---- 券商 · 银行 · 保险 ---- */
  中金公司: "cicc.com", 中金: "cicc.com", CICC: "cicc.com",
  中信证券: "citics.com", 中信建投: "csc108.com", 华泰证券: "htsc.com.cn",
  国泰君安: "gtja.com", 海通证券: "htsec.com", 招商证券: "cmschina.com",
  广发证券: "gf.com.cn", 银河证券: "chinastock.com.cn", 申万宏源: "swhysc.com",
  东方财富: "eastmoney.com", 富途: "futuhk.com", Futu: "futuhk.com", 老虎证券: "tigerbrokers.com",
  招商银行: "cmbchina.com", 中国平安: "pingan.com", 平安银行: "bank.pingan.com",
  工商银行: "icbc.com.cn", 建设银行: "ccb.com", 中国银行: "boc.cn", 农业银行: "abchina.com",
  交通银行: "bankcomm.com", 邮储银行: "psbc.com", 兴业银行: "cib.com.cn",
  浦发银行: "spdb.com.cn", 中信银行: "citicbank.com", 民生银行: "cmbc.com.cn",
  光大银行: "cebbank.com", 华夏银行: "hxb.com.cn", 宁波银行: "nbcb.com.cn",
  中国人寿: "chinalife.com.cn", 太保: "cpic.com.cn", 新华保险: "newchinalife.com",
  高盛: "goldmansachs.com", Goldman: "goldmansachs.com", "Goldman Sachs": "goldmansachs.com",
  摩根士丹利: "morganstanley.com", "Morgan Stanley": "morganstanley.com",
  摩根大通: "jpmorgan.com", "J.P. Morgan": "jpmorgan.com", JPMorgan: "jpmorgan.com",
  瑞银: "ubs.com", UBS: "ubs.com", 花旗: "citi.com", Citi: "citi.com",
  汇丰: "hsbc.com", HSBC: "hsbc.com", 巴克莱: "barclays.com", 野村: "nomura.com",
  "Jane Street": "janestreet.com", "Two Sigma": "twosigma.com", Citadel: "citadel.com",
  "Hudson River Trading": "hudsonrivertrading.com", HRT: "hudsonrivertrading.com",
  "D. E. Shaw": "deshaw.com", "DE Shaw": "deshaw.com", Optiver: "optiver.com", IMC: "imc.com",
  九坤: "ubiquant.com", 幻方: "high-flyer.cn", 明汯: "minghungtech.com",

  /* ---- 咨询 · 会计 ---- */
  麦肯锡: "mckinsey.com", McKinsey: "mckinsey.com",
  波士顿咨询: "bcg.com", BCG: "bcg.com",
  贝恩: "bain.com", Bain: "bain.com",
  埃森哲: "accenture.com", Accenture: "accenture.com",
  罗兰贝格: "rolandberger.com", 奥纬: "oliverwyman.com", "Oliver Wyman": "oliverwyman.com",
  科尔尼: "kearney.com", Kearney: "kearney.com",
  德勤: "deloitte.com", Deloitte: "deloitte.com",
  普华永道: "pwc.com", PwC: "pwc.com",
  安永: "ey.com", EY: "ey.com",
  毕马威: "kpmg.com", KPMG: "kpmg.com",

  /* ---- 国际科技 ---- */
  Google: "google.com", 谷歌: "google.com", Alphabet: "abc.xyz", DeepMind: "deepmind.com",
  Apple: "apple.com", 苹果: "apple.com",
  Microsoft: "microsoft.com", 微软: "microsoft.com", GitHub: "github.com", LinkedIn: "linkedin.com",
  Amazon: "amazon.com", 亚马逊: "amazon.com", AWS: "aws.amazon.com",
  Meta: "meta.com", Facebook: "meta.com", Instagram: "instagram.com", WhatsApp: "whatsapp.com",
  Netflix: "netflix.com", 奈飞: "netflix.com",
  Nvidia: "nvidia.com", 英伟达: "nvidia.com",
  Tesla: "tesla.com", 特斯拉: "tesla.com", SpaceX: "spacex.com",
  OpenAI: "openai.com", Anthropic: "anthropic.com", Claude: "anthropic.com",
  "Mistral AI": "mistral.ai", Mistral: "mistral.ai", Cohere: "cohere.com",
  "Hugging Face": "huggingface.co", "Scale AI": "scale.com", Perplexity: "perplexity.ai",
  Midjourney: "midjourney.com", "Stability AI": "stability.ai", Runway: "runwayml.com",
  ElevenLabs: "elevenlabs.io", "Character.AI": "character.ai", Replit: "replit.com",
  Cursor: "cursor.com", Anysphere: "cursor.com", LangChain: "langchain.com",
  Pinecone: "pinecone.io", "Weights & Biases": "wandb.ai",
  Stripe: "stripe.com", Notion: "notion.so", Figma: "figma.com", Linear: "linear.app",
  Vercel: "vercel.com", Cloudflare: "cloudflare.com", GitLab: "gitlab.com", Slack: "slack.com",
  Airbnb: "airbnb.com", 爱彼迎: "airbnb.com", Uber: "uber.com", Lyft: "lyft.com",
  Spotify: "spotify.com", Shopify: "shopify.com", Databricks: "databricks.com",
  Snowflake: "snowflake.com", Datadog: "datadoghq.com", Atlassian: "atlassian.com",
  Salesforce: "salesforce.com", Adobe: "adobe.com", Intel: "intel.com", AMD: "amd.com",
  Qualcomm: "qualcomm.com", 高通: "qualcomm.com", Broadcom: "broadcom.com", "Arm": "arm.com",
  Samsung: "samsung.com", 三星: "samsung.com", Sony: "sony.com", 索尼: "sony.com",
  IBM: "ibm.com", Oracle: "oracle.com", 甲骨文: "oracle.com", SAP: "sap.com",
  Siemens: "siemens.com", 西门子: "siemens.com", Bosch: "bosch.com", 博世: "bosch.com",
  Coinbase: "coinbase.com", Robinhood: "robinhood.com", Palantir: "palantir.com",
  Snap: "snap.com", Pinterest: "pinterest.com", Reddit: "reddit.com", Discord: "discord.com",
  Canva: "canva.com", Grammarly: "grammarly.com", Duolingo: "duolingo.com",
  Revolut: "revolut.com", Klarna: "klarna.com", Monzo: "monzo.com", Wise: "wise.com",
  Autodesk: "autodesk.com", Twilio: "twilio.com", Zoom: "zoom.us", Dropbox: "dropbox.com",
  Airtable: "airtable.com", Asana: "asana.com", MongoDB: "mongodb.com", Elastic: "elastic.co",
  HashiCorp: "hashicorp.com", Docker: "docker.com", Grafana: "grafana.com", Sentry: "sentry.io",
  Miro: "miro.com", Webflow: "webflow.com", Zapier: "zapier.com", Zendesk: "zendesk.com",
  Intercom: "intercom.com", Okta: "okta.com", Plaid: "plaid.com", Postman: "postman.com",
  Retool: "retool.com", Roblox: "roblox.com", Unity: "unity.com", Twitch: "twitch.tv",
  DoorDash: "doordash.com", Instacart: "instacart.com", Rippling: "rippling.com",
  Deel: "deel.com", Gusto: "gusto.com", Brex: "brex.com", Ramp: "ramp.com",
  Affirm: "affirm.com", Block: "block.xyz", PayPal: "paypal.com", eBay: "ebay.com",
  Booking: "booking.com", Expedia: "expedia.com", Supabase: "supabase.com",
  Confluent: "confluent.io", Fastly: "fastly.com", Netlify: "netlify.com",
  Segment: "segment.com", Loom: "loom.com", Calendly: "calendly.com",
};

/* ============================================================================
   品牌／产品名 -> 规范雇主
   ----------------------------------------------------------------------------
   BY_NAME 只回答「拿哪个域名的图」，不能回答「这条机会究竟属于哪家公司」。微信就是
   这个漏洞最直接的例子：它是腾讯的产品与事业群名称，不是应在求职管线里另立门户的
   雇主；只给它补一个图标域名，列表文字仍会错误地显示成「微信」。

   这里单独维护组织关系，和 Schema.org 的 alternateName / brand /
   parentOrganization 分层一致：
   · 键是招聘信息、简历或邮件里真会出现的品牌、产品、业务群写法；
   · 值是管线里用于分组、去重与调研的规范公司名；
   · 中英文各归到同语种的规范名，不把用户的英文工作区突然改成中文；
   · 只收归属明确、歧义低的高频写法。GitHub、LinkedIn、Slack 这类虽有母公司、但会
     作为独立雇主招聘的品牌不折叠；已单独上市或独立招聘的子公司同理。

   新增关系时必须同步补 scripts/check-company-identity.mjs 的正例与反例。不能靠模型
   猜母公司：错认一家公司比保留未知更伤人。
   ============================================================================ */
export const PARENT_BY_NAME: Record<string, string> = {
  /* 腾讯：产品、业务群与海外写法 */
  微信: "腾讯", WeChat: "Tencent", Weixin: "Tencent",
  企业微信: "腾讯", WeCom: "Tencent",
  WXG: "Tencent", IEG: "Tencent", PCG: "Tencent", CSIG: "Tencent", TEG: "Tencent", CDG: "Tencent",
  QQ: "腾讯", QQ空间: "腾讯", Qzone: "Tencent",
  微信事业群: "腾讯", 微信事业部: "腾讯",
  腾讯云: "腾讯", "Tencent Cloud": "Tencent",
  腾讯会议: "腾讯", "Tencent Meeting": "Tencent", "VooV Meeting": "Tencent",
  腾讯文档: "腾讯", "Tencent Docs": "Tencent",
  腾讯视频: "腾讯", "Tencent Video": "Tencent",
  腾讯游戏: "腾讯", "Tencent Games": "Tencent",
  腾讯新闻: "腾讯", "Tencent News": "Tencent",
  腾讯广告: "腾讯", "Tencent Ads": "Tencent",
  腾讯元宝: "腾讯", "Tencent Yuanbao": "Tencent",
  腾讯电竞: "腾讯", "Tencent Esports": "Tencent",
  微信支付: "腾讯", "WeChat Pay": "Tencent", "Weixin Pay": "Tencent",
  财付通: "腾讯", Tenpay: "Tencent",
  腾讯地图: "腾讯", "Tencent Maps": "Tencent",
  QQ邮箱: "腾讯", "QQ Mail": "Tencent",
  QQ浏览器: "腾讯", "QQ Browser": "Tencent",
  应用宝: "腾讯", "Tencent MyApp": "Tencent",
  腾讯微云: "腾讯", "Tencent Weiyun": "Tencent",
  腾讯混元: "腾讯", "Tencent Hunyuan": "Tencent",
  微信视频号: "腾讯", "Weixin Channels": "Tencent", "WeChat Channels": "Tencent",
  互动娱乐事业群: "腾讯", 平台与内容事业群: "腾讯", 云与智慧产业事业群: "腾讯",
  技术工程事业群: "腾讯", 企业发展事业群: "腾讯",

  /* 阿里巴巴：名称别名与 Logo 别名一起归一；蚂蚁集团仍是独立招聘主体。 */
  阿里: "阿里巴巴", 阿里集团: "阿里巴巴", 阿里巴巴集团: "阿里巴巴",
  淘宝: "阿里巴巴", Taobao: "Alibaba",
  天猫: "阿里巴巴", Tmall: "Alibaba",
  淘天: "阿里巴巴", 淘天集团: "阿里巴巴", 淘宝天猫: "阿里巴巴",
  阿里云: "阿里巴巴", Aliyun: "Alibaba", "Alibaba Cloud": "Alibaba",
  钉钉: "阿里巴巴", DingTalk: "Alibaba",
  菜鸟: "阿里巴巴", Cainiao: "Alibaba",
  饿了么: "阿里巴巴", "Ele.me": "Alibaba",
  高德: "阿里巴巴", Amap: "Alibaba",
  闲鱼: "阿里巴巴", Xianyu: "Alibaba",
  优酷: "阿里巴巴", Youku: "Alibaba",
  夸克: "阿里巴巴", Quark: "Alibaba",
  通义千问: "阿里巴巴", 通义: "阿里巴巴", Qwen: "Alibaba",
  阿里国际: "阿里巴巴", 阿里国际数字商业集团: "阿里巴巴",

  /* 字节跳动 */
  抖音: "字节跳动", Douyin: "ByteDance", 抖音电商: "字节跳动", 抖音生活服务: "字节跳动",
  TikTok: "ByteDance", "TikTok Shop": "ByteDance",
  今日头条: "字节跳动", Toutiao: "ByteDance",
  飞书: "字节跳动", Lark: "ByteDance",
  剪映: "字节跳动", CapCut: "ByteDance",
  火山引擎: "字节跳动", "Volcano Engine": "ByteDance",
  豆包: "字节跳动", Doubao: "ByteDance",
  西瓜视频: "字节跳动", "Xigua Video": "ByteDance",
  PICO: "ByteDance",

  /* 国内互联网与平台型集团 */
  百度智能云: "百度", "Baidu AI Cloud": "Baidu",
  文心一言: "百度", 文小言: "百度", "ERNIE Bot": "Baidu",
  小度: "百度", Xiaodu: "Baidu", 百度Apollo: "百度",

  网易游戏: "网易", "NetEase Games": "NetEase",
  网易严选: "网易", "NetEase Yanxuan": "NetEase",
  网易新闻: "网易", "NetEase News": "NetEase",

  大众点评: "美团", Dianping: "Meituan", 美团点评: "美团",
  美团闪购: "美团", 美团优选: "美团", Keeta: "Meituan",
  京东科技: "京东", "JD Technology": "JD.com",
  京东零售: "京东", "JD Retail": "JD.com",
  Temu: "拼多多",
  小米汽车: "小米", "Xiaomi EV": "Xiaomi", 米家: "小米", Mijia: "Xiaomi",
  华为云: "华为", "Huawei Cloud": "Huawei", 鸿蒙: "华为", HarmonyOS: "Huawei",
  可灵: "快手", "Kling AI": "Kuaishou",
  支付宝: "蚂蚁集团", Alipay: "Ant Group",
  蚂蚁数科: "蚂蚁集团", "Ant Digital": "Ant Group",
  芝麻信用: "蚂蚁集团", "Sesame Credit": "Ant Group",
  去哪儿: "携程", Qunar: "Trip.com",
  WPS: "金山办公", "WPS Office": "Kingsoft Office",

  /* 国内 AI：产品名归回研发公司 */
  Kimi: "月之暗面", "Kimi AI": "Moonshot AI",
  智谱清言: "智谱", ChatGLM: "Zhipu AI",
  海螺AI: "MiniMax", "Hailuo AI": "MiniMax",

  /* 国际科技：只折叠明确的产品品牌，不折叠独立招聘子公司 */
  ChatGPT: "OpenAI",
  Claude: "Anthropic",
  YouTube: "Google", Gemini: "Google",
  AWS: "Amazon", "Amazon Web Services": "Amazon",
  Facebook: "Meta", Instagram: "Meta", WhatsApp: "Meta",
  Azure: "Microsoft", Xbox: "Microsoft", Copilot: "Microsoft", "Microsoft 365": "Microsoft",
};

/** 表里出现过的域名，去重。自带图标库按这份清单抓图。 */
export const ALL_DOMAINS: string[] = [...new Set(Object.values(BY_NAME))].sort();
