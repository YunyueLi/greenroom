/**
 * 配置与能力的声明。这里是唯一一处说「哪个形态需要什么、哪条路依赖哪些能力」的地方。
 *
 * 为什么要有这份声明：在它之前，产品形态是靠「某个变量在不在」推断出来的——
 * 缺认证配置就曾被当成另一种产品形态，于是不要登录、不计额度。托管生产漏配一个 secret
 * 就静默变成公开的模型代理。判断形态这件事必须由一句显式声明来做。
 *
 * 为什么是按能力而不是按前缀：第一版用 `/api/` 与 `/admin/` 两个前缀加一个全局
 * cfg.ok 拦全部业务路由，结果模型密钥缺失会把支付回调、公开岗位搜索、邀请码一起
 * 拖死——它们跟模型没有任何关系。失败范围必须收到「这一项能力」，不能是「整个 Worker」。
 *
 * 加一项配置或一条路由就往下面的表里加一行，不要在业务代码里就地 `env.XXX ||` 兜底。
 */
import { LEGACY_SKUS, PAID_SKUS } from "../commercialization/catalog.js";

/**
 * 正式运行形态只有两种。
 *
 * `staging` 的核心依赖与 `production` 相同，只是资源不同（独立 auth-worker、独立 D1、
 * 独立模型 key、支付 sandbox、独立 SHARE 库、硬费用上限）。第一版把它叫
 * `development` 且只要求 APP_MODE，结果会出现一个 readiness 报绿而模型和认证实际
 * 不可用的 Worker——那种绿灯没有意义。
 *
 * 自动化测试使用完整的 `staging` 假资源，不再拥有可部署的宽松运行模式。
 */
export const MODES = ["production", "staging"];

/** 核心能力在这些形态下必须齐备。 */
const HOSTED = ["production", "staging"];

/**
 * 能力表。
 *
 * - 带 `tiers` 的是核心能力：在列出的形态下必须齐备，没有开关。
 * - 带 `flag` 的是可选能力：由开关决定开不开，开着才要求凭据齐全。
 *
 * `vars` 是环境变量，`bindings` 是 wrangler 绑定（随部署下发，不是 secret）。
 */
export const CAPABILITIES = {
  /** 形态本身。任何一条业务路由都要它——不知道自己是什么，就不该对外服务。 */
  platform: { tiers: MODES, vars: [], bindings: [] },

  auth: { tiers: HOSTED, vars: ["AUTH_BASE_URL"], bindings: ["AUTH_SERVICE"] },
  billing: { tiers: HOSTED, vars: [], bindings: ["DB"] },
  /* anyVars：这几个里有一个就算齐。srvCfg 认 MODEL_API_KEY、DEEPSEEK_API_KEY、
     OPENAI_API_KEY 三个名字，能力表只认第一个的话，只配了别名的部署会被门禁 503，
     而诊断端点同时说密钥在——两个回答互相矛盾。 */
  model: {
    tiers: HOSTED,
    vars: ["MODEL_API_BASE", "MODEL_NAME"],
    anyVars: ["MODEL_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY"],
    bindings: [],
  },
  byok: { flag: "BYOK_ENABLED", vars: ["BYOK_ENCRYPTION_KEY"], bindings: ["DB"] },
  pageRead: { flag: "PAGE_READ_ENABLED", vars: [], bindings: ["CHSI_BROWSER", "PAGE_READ_RATE_LIMITER"] },
  jobSearch: { tiers: HOSTED, vars: [], bindings: ["JOB_SEARCH_RATE_LIMITER", "JOB_DIRECTORY_RATE_LIMITER"] },
  admin: { tiers: HOSTED, vars: ["AUTH_BASE_URL", "ADMIN_EMAILS"], bindings: ["AUTH_SERVICE"] },
  /* 托管账号本身。额度、订单、开单、门户、认领这几条都要一个经过验证的产品账号。 */
  account: { tiers: HOSTED, vars: ["AUTH_BASE_URL"], bindings: ["DB", "AUTH_SERVICE"] },
  /* 学生优惠不再靠域名正则自动授予。签名学校选择、学校邮箱 HMAC、学信网验证码
     加密均使用独立 secret，避免支付签名密钥与学生材料生命周期互相耦合。 */
  studentVerification: {
    tiers: HOSTED,
    vars: ["STUDENT_VERIFICATION_SECRET"],
    bindings: ["DB"],
  },
  /* 学信网官方页自动核验使用 Cloudflare Browser Run。它是独立可选能力：即使浏览器
     上游异常，申请仍会安全转入人工复核，不会丢失或自动拒绝。 */
  studentChsiAutomation: {
    flag: "STUDENT_CHSI_AUTOMATION_ENABLED",
    vars: ["STUDENT_VERIFICATION_SECRET"],
    bindings: ["DB", "CHSI_BROWSER"],
  },
  /* 邮件与材料存储是可独立开关的两条外部能力：其中一项未开通时，学生仍可选择
     另一条权威证明路径；相关入口失败关闭，绝不回退到“填个 .edu 就通过”。 */
  studentEmail: {
    flag: "STUDENT_EMAIL_VERIFICATION_ENABLED",
    vars: [
      "STUDENT_EMAIL_FROM",
      "STUDENT_VERIFICATION_SECRET",
      "RESEND_API_KEY",
    ],
    bindings: ["DB", "AUTH_SERVICE"],
  },
  studentEvidence: {
    flag: "STUDENT_EVIDENCE_ENABLED",
    vars: ["STUDENT_VERIFICATION_SECRET"],
    bindings: ["DB", "STUDENT_EVIDENCE"],
  },
  /* 分享读写分开：出事时要能只关掉新建而保留旧链接，或者两边一起关。
     两者共用一个开关，但依赖分开声明，读那一半将来可以单独放宽。 */
  shareRead: { flag: "SHARE_ENABLED", vars: [], bindings: ["SHARE"] },
  shareWrite: { flag: "SHARE_ENABLED", vars: [], bindings: ["SHARE"] },

  /* ASR_HOST 也算依赖：百炼给每把新密钥配专属接入域名，换了密钥忘改 host，
     transcribe.ready 仍为真而拨号必失败。 */
  transcribe: { flag: "TRANSCRIBE_ENABLED", vars: ["DASHSCOPE_API_KEY", "ASR_HOST"], bindings: [] },
  /* 开关用 INVITE_REQUIRED，不另立 INVITE_ENABLED。
     两个开关会撞：INVITE_REQUIRED 决定「发额度要不要码」（mayGrant 与 /api/credits
     都读它），如果再加一个只管 /api/invite 的开关，故障态是界面照旧说要邀请码、
     额度照旧不发，而兑码接口 503——新用户完全进不来，而两个开关谁都没写错。
     语义上也自洽：不要求邀请码的部署，兑码这条路没有存在的理由。 */
  invite: { flag: "INVITE_REQUIRED", vars: [], bindings: ["DB"] },
  /* webhook 与新销售必须有不同的开关。停售只应关闭 checkout；存量订阅的续费、退款
     和拒付仍要处理。验签与退款只依赖 DB + webhook secret，不能因为某个已停售商品的
     映射缺失而把整条退款通道关掉。 */
  payCreemWebhook: {
    flag: "PAY_CREEM_WEBHOOK_ENABLED",
    vars: ["CREEM_WEBHOOK_SECRET"],
    bindings: ["DB"],
  },
  /* 新付款事件仍要靠产品 id 翻成档位。独立列出来让 readiness 在停售但保留 webhook 时
     继续报告缺项；handler 按具体事件和具体映射判断，不让一个缺失 id 拖死已知商品或退款。 */
  payCreemPaymentMapping: {
    flag: "PAY_CREEM_WEBHOOK_ENABLED",
    vars: ["CREEM_CATALOG_JSON", "CREEM_LEGACY_CATALOG_JSON", "COMMERCE_SIGNING_SECRET"],
    catalogs: [
      { var: "CREEM_CATALOG_JSON", skus: PAID_SKUS },
      { var: "CREEM_LEGACY_CATALOG_JSON", skus: LEGACY_SKUS },
    ],
    bindings: ["DB"],
  },
  /* 客户门户和新销售解耦。原来 creemPortal 检查 payChannels().live，而 live 要求
     开单与收回调两半都正常——于是暂停新销售、产品 id 缺失或 webhook 密钥异常时，
     已经付过钱的老用户连退订入口都进不去。那是最不该拦的一类人。
     门户只需要这条渠道的 API key 和一个已有的 customer id，产品 id、价格 id、
     webhook secret、新销售是否开着一概不看。开关独立，好让「停售但保留退订」成立。 */
  payCreemPortal: { flag: "PAY_CREEM_PORTAL_ENABLED", vars: ["CREEM_API_KEY"], bindings: ["DB"] },
  payCreemCheckout: {
    flag: "PAY_CREEM_CHECKOUT_ENABLED",
    vars: ["CREEM_API_KEY", "CREEM_CATALOG_JSON", "COMMERCE_SIGNING_SECRET"],
    catalogs: [{ var: "CREEM_CATALOG_JSON", skus: PAID_SKUS }],
    bindings: ["DB"],
  },
};

/**
 * 开关必须显式声明的形态。
 *
 * production 与 staging 下不写开关就是关——要挡的是「某条渠道因为环境里残留一把旧
 * 凭据而自己亮起来」。测试也使用 staging，因此不会获得另一套宽松默认值。
 * Capability requirements for every route are declared here as a single source of truth.
 */

export const ROUTES = {
  "/api/byok": { needs: ["account", "auth", "billing"] },
  "/api/model": { needs: ["auth", "billing", "model"] },
  "/api/gen": { needs: ["auth", "billing", "model"] },
  "/api/agent": { needs: ["auth", "billing", "model"] },
  "/api/answer": { needs: ["auth", "billing", "model"] },
  "/api/mock": { needs: ["auth", "billing", "model"] },
  "/api/setup": { needs: ["auth", "billing", "model"] },
  // ping 会真的打一笔模型上游，因此和其他模型入口一样必须经过额度门禁。
  "/api/ping": { needs: ["auth", "billing", "model"] },
  // 读图：走 gate("vision") 真调模型、按 read_image 扣额度，所以依赖同模型那一路。
  // 它是 main 上新加的路由，被 route-registry 那条静态检查逮出来的——正是它存在的理由。
  "/api/vision": { needs: ["auth", "billing", "model"] },
  // 扫描件简历：同样只接客户端 data URL、走账号和额度边界，但使用简历专用提示词。
  "/api/resume-vision": { needs: ["auth", "billing", "model"] },
  "/api/transcribe": { needs: ["auth", "billing", "transcribe"] },
  "/api/operations/begin": { needs: ["account", "auth", "billing"] },
  "/api/operations/complete": { needs: ["account", "auth", "billing"] },
  "/api/operations/status": { needs: ["account", "auth", "billing"] },
  "/api/operations/cancel": { needs: ["account", "auth", "billing"] },
  "/api/operations/clear-content": { needs: ["account", "auth", "billing"] },
  "/api/tool-receipts/claim": { needs: ["account", "auth", "billing"] },
  "/api/tool-receipts/prepare": { needs: ["account", "auth", "billing"] },
  "/api/tool-receipts/complete": { needs: ["account", "auth", "billing"] },
  "/api/tool-receipts/status": { needs: ["account", "auth", "billing"] },

  "/api/credits": { needs: ["account", "auth", "billing"] },
  "/api/student": { needs: ["account", "auth", "billing", "studentVerification"] },
  "/api/student/subscription/resume": { needs: ["account", "auth", "billing"] },
  "/api/student/institutions": { needs: ["account", "auth", "billing", "studentVerification"] },
  "/api/student/email/start": { needs: ["account", "auth", "billing", "studentEmail"] },
  "/api/student/email/verify": { needs: ["account", "auth", "billing", "studentEmail"] },
  "/api/student/evidence": { needs: ["account", "auth", "billing", "studentEvidence"] },
  "/api/referral": { needs: ["account", "auth", "billing"] },
  "/api/referral/accept": { needs: ["account", "auth", "billing"] },
  "/api/invite": { needs: ["auth", "invite"] },

  "/api/cn-jobs": { needs: ["auth"] },
  // 单条公开 Moka / Workday / 腾讯职位链接读取，同样只向已登录账号开放。
  "/api/page-read": { needs: ["auth", "pageRead"] },
  "/api/job-link": { needs: ["auth"] },
  // 企业官方岗位在用户查询时实时发现；用 Cloudflare 原生限流，不写 D1。
  // 官方目录模式不调用模型；旧网页发现模式在处理器内部单独检查模型能力。
  "/api/job-search": { needs: ["auth", "jobSearch"] },

  "/api/share": { needs: ["auth", "shareWrite"] },
  "/api/share/fonts": { needs: ["auth", "shareWrite"] },
  "/api/share/revoke": { needs: ["auth", "shareWrite"] },

  "/api/pay/config": { needs: [] },
  "/api/pay/status": { needs: ["account", "auth", "billing"] },
  "/api/pay/orders": { needs: ["account", "auth", "billing"] },
  "/api/pay/checkout": { needs: ["account", "auth", "billing"] },
  "/api/pay/portal": { needs: ["account", "auth", "billing"] },
  "/api/pay/refund": { needs: ["account", "auth", "billing"] },
  "/api/pay/hook/creem": { needs: ["payCreemWebhook"], gate: "handler" },

  "/admin/usage": { needs: ["admin", "billing"] },
  "/admin/payments": { needs: ["admin", "billing"] },
  "/admin/commercialization": { needs: ["admin", "billing"] },
  "/admin/student/context": { needs: ["admin", "billing", "studentVerification"] },
  "/admin/student/evidence": { needs: ["admin", "billing", "studentEvidence"] },
  "/admin/student/review": { needs: ["admin", "billing", "studentVerification"] },
  "/admin/student/browser-review": { needs: ["admin", "billing", "studentVerification"] },
  "/admin/design-partner": { needs: ["admin", "billing"] },
  "/admin/refund/resolve": { needs: ["admin", "billing"] },
  "/admin/grant": { needs: ["admin", "billing"] },
  "/admin/revoke": { needs: ["admin", "billing"] },
  "/admin/diagnostics/config": { needs: ["admin"] },
};

/** 只读分享的读取路径不是命名路由（短码在路径里），单独列。 */
export const SHARE_READ_CAPABILITY = "shareRead";

/**
 * 不过配置门禁的路径。要么不花钱不碰用户数据，要么正是用来诊断配置问题的，
 * 配置坏了也得能答。
 */
export const GATE_EXEMPT = new Set([
  // 配置坏了也必须能答，否则分不清「挂了」和「配错了」。
  "/health/live",
  "/health/ready",
  // 公开配置。只回能力布尔值与模型名，不回任何凭据。
  "/",
  "/config",
  // 退役端点固定返回 404，不依赖外部服务或用户资源。
  "/api/icon",
  // 管理员诊断在门禁之前处理（它要诊断的东西里就包括 ADMIN_EMAILS），鉴权照旧。
  "/admin/diagnostics/config",
]);
