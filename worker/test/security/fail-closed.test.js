// 配置门禁、能力隔离与跨源边界。对应 GR-CONFIG-001。
//
// 这一组守的不变量：
//   1. 产品形态由 APP_MODE 显式声明，缺关键配置时业务入口 503，不退化成免登录。
//   2. 失败范围是「这一项能力」，不是整个 Worker：模型配置坏了不许拖死支付回调
//      或邀请码；实时岗位搜索依赖模型，因此应与模型能力一起失败关闭。
//   3. production 与 staging 具有同一鉴权、计量和来源边界，不存在宽松产品模式。
//   4. 额度读不到时不放行（运行期故障也 fail closed）。
//   5. 只有白名单来源拿得到 Allow-Origin；WebSocket 升级另有一道 Origin 校验。
//   6. 公开 readiness 只给粗粒度，细节要管理员身份。
//
// 门禁「在外呼之前挡住了」这件事一律用出站计数证明，不靠响应体间接推断。
import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { PAID_SKUS } from "../../src/commercialization/catalog.js";
import { seedCredits } from "../helpers/setup.js";

const API = "https://greenroom-api.ungetsu.net";
const SITE = "https://greenroom.ungetsu.net";
const MODEL_BODY = JSON.stringify({ messages: [{ role: "user", content: "你好" }], stream: false });
const POST = {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "X-Greenroom-Operation-Id": "fail-closed-model-operation",
  },
  body: MODEL_BODY,
};
const JSON_POST = (body) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** 一套齐备的生产配置。 */
function makeProduction() {
  env.APP_MODE = "production";
  env.APP_ORIGINS = SITE;
  env.API_VERSION = "1";
  env.AUTH_BASE_URL = "https://auth.test";
  env.ADMIN_EMAILS = "tester@example.com";
  env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
  env.MODEL_NAME = "test-model";
  env.MODEL_API_KEY = "test-upstream-key";
  /* 可选能力一律显式关掉，让基线确定。
     不这样做的话 wrangler.jsonc 里那几个开关（TRANSCRIBE_ENABLED、SHARE_ENABLED、
     INVITE_REQUIRED、PAY_CREEM_*_ENABLED 都是 1）会跟进测试环境，而它们的凭据是
     secret、测试里没有，于是 readiness 恒为 degraded，断言就测不出别的东西了。
     要哪一项就在各自的测试里打开。 */
  for (const k of ["BYOK_ENABLED", "TRANSCRIBE_ENABLED", "SHARE_ENABLED", "INVITE_REQUIRED",
                   "STUDENT_EMAIL_VERIFICATION_ENABLED", "STUDENT_EVIDENCE_ENABLED",
                   "PAY_AFDIAN_ENABLED",
                   "PAY_CREEM_CHECKOUT_ENABLED", "PAY_CREEM_WEBHOOK_ENABLED", "PAY_CREEM_PORTAL_ENABLED",
                   "PAY_PADDLE_CHECKOUT_ENABLED", "PAY_PADDLE_WEBHOOK_ENABLED", "PAY_PADDLE_PORTAL_ENABLED"]) {
    env[k] = "0";
  }
}

/** 一条配齐了的 Creem 渠道（回调与开单都齐）。 */
function enableCreem() {
  env.PAY_CREEM_CHECKOUT_ENABLED = "1";
  env.PAY_CREEM_WEBHOOK_ENABLED = "1";
  env.CREEM_API_KEY = "creem-key";
  env.CREEM_WEBHOOK_SECRET = "creem-secret";
  env.CREEM_PRODUCT_TOPUP = "prod_a";
  env.CREEM_PRODUCT_PASS = "prod_b";
  env.CREEM_PRODUCT_MONTH = "prod_c";
}

const KEYS = [
  "APP_MODE", "APP_ORIGINS", "API_VERSION", "AUTH_PROVIDER", "AUTH_BASE_URL", "ADMIN_EMAILS", "ASR_HOST",
  "MODEL_API_BASE", "MODEL_NAME", "MODEL_API_KEY", "BYOK_ENABLED", "BYOK_ENCRYPTION_KEY",
  "TRANSCRIBE_ENABLED", "SHARE_ENABLED", "INVITE_REQUIRED", "DASHSCOPE_API_KEY",
  "STUDENT_EMAIL_VERIFICATION_ENABLED", "STUDENT_EVIDENCE_ENABLED", "STUDENT_EMAIL_FROM", "RESEND_API_KEY",
  "PAY_AFDIAN_ENABLED",
  "PAY_CREEM_CHECKOUT_ENABLED", "PAY_CREEM_WEBHOOK_ENABLED", "PAY_CREEM_PORTAL_ENABLED",
  "PAY_PADDLE_CHECKOUT_ENABLED", "PAY_PADDLE_WEBHOOK_ENABLED", "PAY_PADDLE_PORTAL_ENABLED",
  "AFDIAN_USER_ID", "AFDIAN_TOKEN", "AFDIAN_HOOK_TOKEN",
  "AFDIAN_URL_TOPUP", "AFDIAN_URL_PASS", "AFDIAN_URL_MONTH",
  "CREEM_API_KEY", "CREEM_WEBHOOK_SECRET", "CREEM_CATALOG_JSON", "CREEM_LEGACY_CATALOG_JSON",
  "CREEM_PRODUCT_TOPUP", "CREEM_PRODUCT_PASS", "CREEM_PRODUCT_MONTH",
  "PADDLE_API_KEY", "PADDLE_WEBHOOK_SECRET", "PADDLE_CLIENT_TOKEN", "PADDLE_CATALOG_JSON",
  "PADDLE_PRICE_TOPUP", "PADDLE_PRICE_PASS", "PADDLE_PRICE_MONTH",
];
let saved;
beforeEach(async () => {
  saved = {};
  for (const k of KEYS) saved[k] = env[k];
  await resetCounters();
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete env[k];
    else env[k] = saved[k];
  }
});

describe("配置门禁", () => {
  it("没声明 APP_MODE 时业务入口 503，且模型一次都没被调到", async () => {
    delete env.APP_MODE;
    env.MODEL_API_KEY = "test-upstream-key";
    const res = await SELF.fetch(`${API}/api/model`, POST);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("service-unconfigured");
    expect(typeof body.requestId).toBe("string");
    // 不点名能力：把 28 条路由挨个探一遍就能重建出诊断表的大半，而那张表要管理员身份
    expect(body.capability).toBeUndefined();
    expect((await counters()).modelCalls).toBe(0);
  });

  it("声明了 production 但缺 AUTH_BASE_URL 时，模型入口 503，不免登录放行", async () => {
    makeProduction();
    delete env.AUTH_BASE_URL;
    const res = await SELF.fetch(`${API}/api/model`, POST);
    expect(res.status).toBe(503);
    expect((await res.json()).capability).toBeUndefined();
    expect((await counters()).modelCalls).toBe(0);
  });

  it("门禁的错误响应不泄露缺哪些配置键，也不报形态", async () => {
    makeProduction();
    delete env.MODEL_API_KEY;
    const raw = await (await SELF.fetch(`${API}/api/model`, POST)).text();
    expect(raw).not.toContain("MODEL_API_KEY");
    expect(raw).not.toContain("production");
    expect(raw).not.toContain("model");
    // 哪一项能力不可用只能从管理员诊断端点看
    const diag = await (await SELF.fetch(`${API}/admin/diagnostics/config`, { headers: await bearer() })).json();
    expect(diag.capabilities.model.ready).toBe(false);
  });

  it("配置齐备、未登录时挡在 401", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/api/model`, POST);
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("login");
    expect((await counters()).modelCalls).toBe(0);
  });

  it("未知路由保持 404，不被门禁改成 503", async () => {
    delete env.APP_MODE;
    expect((await SELF.fetch(`${API}/api/nope`, { method: "POST" })).status).toBe(404);
    expect((await SELF.fetch(`${API}/nowhere/at-all`)).status).toBe(404);
  });
});

describe("失败范围只能是这一项能力", () => {
  /* 这一组必须跑在托管形态下，带合法 JWT 和正余额，证明真实产品边界上的能力隔离。 */
  const UID = "11111111-2222-3333-4444-555555555555";

  async function loggedIn() {
    makeProduction();
    await seedCredits(UID, 500);
    return { ...POST.headers, ...(await bearer()) };
  }

  it("缺 MODEL_API_KEY 时，支付回调不被模型门禁挡住", async () => {
    makeProduction();
    enableCreem();
    delete env.MODEL_API_KEY;
    expect((await SELF.fetch(`${API}/api/model`, POST)).status).toBe(503);
    const hook = await SELF.fetch(`${API}/api/pay/hook/creem`, JSON_POST({ eventType: "checkout.completed", object: {} }));
    expect(hook.status).toBe(401); // 走到了自己的验签。收紧成全等，免得哪天验签 fail open 还照样绿
  });

  it("缺 AUTH_BASE_URL 时，支付回调仍按支付能力自己的依赖判断", async () => {
    makeProduction();
    enableCreem();
    delete env.AUTH_BASE_URL;
    const hook = await SELF.fetch(`${API}/api/pay/hook/creem`, JSON_POST({ eventType: "checkout.completed", object: {} }));
    expect(hook.status).toBe(401);
    delete env.CREEM_WEBHOOK_SECRET;
    const off = await SELF.fetch(`${API}/api/pay/hook/creem`, JSON_POST({ eventType: "checkout.completed", object: {} }));
    expect(off.status).toBe(503);
    expect((await off.json()).error).toBe("channel-unavailable");
  });

  it("生产形态下，缺支付配置时模型接口照常工作", async () => {
    const headers = await loggedIn();
    for (const k of ["PAY_CREEM_CHECKOUT_ENABLED", "PAY_CREEM_WEBHOOK_ENABLED", "PAY_AFDIAN_ENABLED",
                     "PAY_PADDLE_CHECKOUT_ENABLED", "PAY_PADDLE_WEBHOOK_ENABLED",
                     "CREEM_API_KEY", "CREEM_WEBHOOK_SECRET"]) delete env[k];
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/model`, { ...POST, headers });
    expect(res.status).toBe(200);
    expect((await res.json()).choices[0].message.content).toBe("好");
    expect((await counters()).modelCalls).toBe(1);
  });

  it("登录用户的扫描件识别只外呼一次，并按读图动作计量", async () => {
    const headers = await loggedIn();
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/resume-vision`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        fileName: "resume.pdf",
        pages: [
          { page: 1, image: "data:image/jpeg;base64,YQ==" },
          { page: 2, image: "data:image/jpeg;base64,Yg==" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ text: "好", pages: 2, reviewRequired: true });
    expect((await counters()).modelCalls).toBe(1);
    const ledger = await env.DB.prepare(
      "SELECT action,amount FROM credit_ledger WHERE user_id=? ORDER BY id DESC LIMIT 1",
    ).bind(UID).first();
    expect(ledger).toMatchObject({ action: "read_image", amount: -1 });
  });

  it("扫描件识别拒绝远程图片地址，且不会外呼模型", async () => {
    const headers = await loggedIn();
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/resume-vision`, {
      method: "POST",
      headers,
      body: JSON.stringify({ pages: [{ page: 1, image: "https://internal.example/resume.png" }] }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("not-image");
    expect((await counters()).modelCalls).toBe(0);
  });

  it("生产形态下，分享关掉时只有分享失效", async () => {
    const headers = await loggedIn();
    env.SHARE_ENABLED = "0";
    const share = await SELF.fetch(`${API}/api/share`, {
      method: "POST", headers, body: JSON.stringify({ html: "<p>x</p>" }),
    });
    expect(share.status).toBe(503);
    expect((await SELF.fetch(`${API}/api/model`, { ...POST, headers })).status).toBe(200);
    expect((await SELF.fetch(`${API}/api/credits`, { headers })).status).toBe(200);
  });

  it("生产形态下，转写关掉时模型与额度都不受影响", async () => {
    const headers = await loggedIn();
    env.TRANSCRIBE_ENABLED = "0";
    expect((await SELF.fetch(`${API}/api/transcribe`, { headers: { Upgrade: "websocket", Origin: SITE } })).status).toBe(503);
    expect((await SELF.fetch(`${API}/api/model`, { ...POST, headers })).status).toBe(200);
    expect((await SELF.fetch(`${API}/api/credits`, { headers })).status).toBe(200);
  });
});

describe("production 与 staging 使用同一安全边界", () => {
  it("staging 形态与 production 一样要求登录，核心依赖照 production 算", async () => {
    makeProduction();
    env.APP_MODE = "staging";
    const res = await SELF.fetch(`${API}/api/model`, POST);
    expect(res.status).toBe(401);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("staging 缺核心依赖时 503，不因为「这是开发环境」就放宽", async () => {
    makeProduction();
    env.APP_MODE = "staging";
    delete env.AUTH_BASE_URL;
    expect((await SELF.fetch(`${API}/api/model`, POST)).status).toBe(503);
  });

  it("development 已不是合法形态，写它等于没声明", async () => {
    makeProduction();
    env.APP_MODE = "development";
    const res = await SELF.fetch(`${API}/api/model`, POST);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("service-unconfigured");
  });
});

describe("本机地址不是密钥豁免条件", () => {
  it("生产形态下，上游指向本机也一样要密钥", async () => {
    makeProduction();
    env.MODEL_API_BASE = "http://localhost:11434/v1";
    env.MODEL_NAME = "llama3";
    delete env.MODEL_API_KEY;
    await resetCounters();
    // 缺 MODEL_API_KEY 时 model 这项能力就没就绪，外层门禁先 503；
    // 关键是它没有因为「上游是本机」而放行。
    const res = await SELF.fetch(`${API}/api/model`, POST);
    expect(res.status).toBe(503);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("staging 形态下同样要密钥", async () => {
    makeProduction();
    env.APP_MODE = "staging";
    env.MODEL_API_BASE = "http://127.0.0.1:11434/v1";
    delete env.MODEL_API_KEY;
    expect((await SELF.fetch(`${API}/api/model`, POST)).status).toBe(503);
  });
});

describe("运行期故障也要 fail closed", () => {
  it("额度表读不到时返 503，不放行模型调用", async () => {
    makeProduction();
    await env.DB.prepare("DROP TABLE credit_balance").run();
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/model`, { ...POST, headers: { ...POST.headers, ...(await bearer()) } });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("credits-unavailable");
    expect((await counters()).modelCalls).toBe(0);
  });

  it("余额为零的账号挡在 402，且没打上游", async () => {
    makeProduction();
    await seedCredits("11111111-2222-3333-4444-555555555555", 0);
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/model`, { ...POST, headers: { ...POST.headers, ...(await bearer()) } });
    expect(res.status).toBe(402);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("模型连通性测试也经过额度门禁，零余额时零外呼", async () => {
    makeProduction();
    const uid = "11111111-2222-3333-4444-555555555555";
    await seedCredits(uid, 0);
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/ping`, {
      ...POST,
      headers: { ...POST.headers, ...(await bearer()) },
    });
    expect(res.status).toBe(402);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("模型连通性测试在额度存储故障时返回 503 且零外呼", async () => {
    makeProduction();
    await env.DB.prepare("DROP TABLE credit_balance").run();
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/ping`, {
      ...POST,
      headers: { ...POST.headers, ...(await bearer()) },
    });
    expect(res.status).toBe(503);
    expect((await counters()).modelCalls).toBe(0);
  });

  it("成功的模型连通性测试只外呼一次并扣一额度", async () => {
    makeProduction();
    const uid = "11111111-2222-3333-4444-555555555555";
    await seedCredits(uid, 3);
    await resetCounters();
    const res = await SELF.fetch(`${API}/api/ping`, {
      ...POST,
      headers: { ...POST.headers, ...(await bearer()) },
    });
    expect(res.status).toBe(200);
    expect((await counters()).modelCalls).toBe(1);
    const balance = await env.DB.prepare("SELECT balance FROM credit_balance WHERE user_id=?").bind(uid).first();
    expect(balance.balance).toBe(2);
    const ledger = await env.DB.prepare(
      "SELECT action,amount,ref FROM credit_ledger WHERE user_id=? ORDER BY id DESC LIMIT 1"
    ).bind(uid).first();
    expect(ledger).toMatchObject({ action: "chat", amount: -1, ref: "settle:ping" });
  });
});

describe("能力开关真的管得住", () => {
  it("开关关着时转写接口不通", async () => {
    makeProduction();
    env.TRANSCRIBE_ENABLED = "0";
    const res = await SELF.fetch(`${API}/api/transcribe`, { headers: { Upgrade: "websocket", Origin: SITE } });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("service-unconfigured");
    expect(body.capability).toBeUndefined();
  });

  it("开关开着但缺凭据时，诊断端点能分清是缺配置而不是没开", async () => {
    makeProduction();
    env.TRANSCRIBE_ENABLED = "1";
    env.ASR_HOST = "asr.test";
    delete env.DASHSCOPE_API_KEY;
    const res = await SELF.fetch(`${API}/api/transcribe`, { headers: { Upgrade: "websocket", Origin: SITE } });
    expect(res.status).toBe(503);
    const diag = await (await SELF.fetch(`${API}/admin/diagnostics/config`, { headers: await bearer() })).json();
    expect(diag.capabilities.transcribe.enabled).toBe(true);
    expect(diag.capabilities.transcribe.missing).toContain("DASHSCOPE_API_KEY");
  });

  it("生产下没写开关就是关，不看凭据在不在", async () => {
    makeProduction();
    delete env.PAY_CREEM_CHECKOUT_ENABLED;
    delete env.PAY_CREEM_WEBHOOK_ENABLED;
    env.CREEM_API_KEY = "leftover";
    env.CREEM_WEBHOOK_SECRET = "leftover";
    const cfg = await (await SELF.fetch(`${API}/api/pay/config`)).json();
    const creem = cfg.channels ? cfg.channels.creem : cfg.creem;
    expect(creem.live).toBe(false);
  });

  it("本地预发可显式验收区域价格，生产环境始终忽略覆盖值", async () => {
    makeProduction();
    env.STAGING_MARKET_COUNTRY = "CN";
    const production = await (await SELF.fetch(`${API}/api/pay/config`)).json();
    expect(production.country).not.toBe("CN");

    env.APP_MODE = "staging";
    const staging = await (await SELF.fetch(`${API}/api/pay/config`)).json();
    expect(staging.country).toBe("CN");
  });

  it("生产区域价格只跟随 Cloudflare 来访国家，不跟随界面语言", async () => {
    makeProduction();
    const mainland = await (await SELF.fetch(`${API}/api/pay/config`, {
      cf: { country: "CN" },
    })).json();
    const overseas = await (await SELF.fetch(`${API}/api/pay/config`, {
      cf: { country: "SG" },
    })).json();
    expect(mainland.country).toBe("CN");
    expect(overseas.country).toBe("SG");
  });

  it("分享关掉之后，已经发出去的链接也打不开", async () => {
    makeProduction();
    env.SHARE_ENABLED = "1";
    const code = "Ab23cdEf";
    await env.SHARE.prepare(
      "INSERT INTO gr_shares (code,user_id,html,title,lang,bytes,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(code, "11111111-2222-3333-4444-555555555555", "<p>简历正文</p>", "简历", "zh", 20, new Date().toISOString(),
      new Date(Date.now() + 86400000).toISOString()).run();
    expect((await SELF.fetch(`${API}/s/${code}`)).status).toBe(200);

    env.SHARE_ENABLED = "0";
    const off = await SELF.fetch(`${API}/s/${code}`);
    expect(off.status).toBe(404);
    expect(await off.text()).not.toContain("简历正文");
  });

  it("邀请码关掉之后，兑码接口不再收码", async () => {
    makeProduction();
    env.INVITE_REQUIRED = "0";
    const res = await SELF.fetch(`${API}/api/invite`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await bearer()) },
      body: JSON.stringify({ code: "ANYCODE" }),
    });
    expect(res.status).toBe(503);
    // 外层门禁先接住（invite 这项能力被关掉了），所以是 service-unconfigured，
    // 报文里不点名能力；handler 里那道 featureErrorBody 留作纵深防御。
    expect((await res.json()).error).toBe("service-unconfigured");
    const diag = await (await SELF.fetch(`${API}/admin/diagnostics/config`, { headers: await bearer() })).json();
    expect(diag.capabilities.invite.enabled).toBe(false);
  });
});

describe("按 wrangler.jsonc 的实际开关值加载", () => {
  /* 别的测试都把可选开关显式设成确定值，好让断言测得出别的东西。代价是没有一条
     测试跑过「生产形态 + wrangler.jsonc 里那几个开关的真实取值」这个组合。
     这一条补上：它守的是「有人改了 wrangler 的开关而没想到后果」。 */
  it("生产形态下，开着而凭据不全的能力恰好是预期那几项", async () => {
    env.APP_MODE = "production";
    env.APP_ORIGINS = SITE;
    env.API_VERSION = "1";
    env.AUTH_BASE_URL = "https://auth.test";
    env.ADMIN_EMAILS = "tester@example.com";
    env.MODEL_API_BASE = "https://openrouter.ai/api/v1";
    env.MODEL_NAME = "test-model";
    env.MODEL_API_KEY = "k";
    // 其余开关不动，用 wrangler.jsonc 带进来的真实生产值；其中回调、门户、学校邮箱
    // 和转写依赖 secret，隔离测试环境没有这些 secret，诊断必须逐项如实降级。
    const body = await (await SELF.fetch(`${API}/health/ready`)).json();
    expect(body.ready).toBe(true);
    expect(body.status).toBe("degraded");

    const diag = await (await SELF.fetch(`${API}/admin/diagnostics/config`, { headers: await bearer() })).json();
    const notReady = Object.entries(diag.capabilities)
      .filter(([, c]) => c.enabled && !c.ready)
      .map(([n]) => n)
      .sort();
    // 开着但缺凭据的恰好是这几项。wrangler 里改了开关而没想到后果，这里会红。
    /* 测试不注入真实支付、邮件或 ASR 凭据，已开启能力必须准确报告缺失配置。 */
    expect(notReady).toEqual([
      "byok", "payCreemCheckout", "payCreemPortal", "payCreemWebhook",
      "studentEmail", "transcribe",
    ]);
    // 已退役渠道不再注册能力。
    expect(diag.capabilities.payAfdianWebhook).toBeUndefined();
    expect(diag.capabilities.payPaddleCheckout).toBeUndefined();
  });
});

describe("复核补漏的四道闸", () => {
  // 这四条都是独立复核指出来的问题，改完之后我把改动逐一变异，发现原来的 70 条
  // 测试一条都不红——也就是那四处修改没有任何测试守着。补上。

  it("分享关掉之后，字体分片也取不到", async () => {
    makeProduction();
    env.SHARE_ENABLED = "1";
    // 字体是内容寻址的：id 就是内容的 sha256 前 24 位。这里直接塞库，不走上传。
    const id = "a".repeat(24);
    await env.SHARE.prepare("INSERT INTO gr_share_fonts (id,b64,size,created_at) VALUES (?,?,?,?)")
      .bind(id, "d29mZjI=", 8, new Date().toISOString()).run();
    const font = await SELF.fetch(`${API}/s/f/${id}.woff2`);
    expect(font.status).toBe(200);
    expect(font.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(font.headers.get("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
    expect(font.headers.get("X-Content-Type-Options")).toBe("nosniff");

    env.SHARE_ENABLED = "0";
    expect((await SELF.fetch(`${API}/s/f/${id}.woff2`)).status).toBe(404);
  });

  it("/keepalive 已彻底退役返回 404", async () => {
    makeProduction();
    await resetCounters();
    const res = await SELF.fetch(`${API}/keepalive`);
    expect(res.status).toBe(404);
    expect((await counters()).supabaseCalls).toBe(0);
  });

  it("缺 AUTH_BASE_URL 时不算配齐——否则 readiness 报绿而线上没人能登录", async () => {
    makeProduction();
    delete env.AUTH_BASE_URL;
    const ready = await (await SELF.fetch(`${API}/health/ready`)).json();
    expect(ready.ready).toBe(false);
    expect(ready.status).toBe("not_ready");
    expect((await SELF.fetch(`${API}/api/model`, POST)).status).toBe(503);
  });

});

describe("支付回调在渠道没就绪时的状态码", () => {
  it("Creem 回 503 保住重投机会", async () => {
    makeProduction();
    env.PAY_CREEM_WEBHOOK_ENABLED = "0";
    const res = await SELF.fetch(`${API}/api/pay/hook/creem`, JSON_POST({ eventType: "checkout.completed", object: {} }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("channel-unavailable");
  });
});

describe("开单与收回调的就绪状态分开算", () => {
  it("缺 API key 时开单不通，而收回调仍然通——两半分开算", async () => {
    makeProduction();
    env.PAY_CREEM_CHECKOUT_ENABLED = "1";
    env.PAY_CREEM_WEBHOOK_ENABLED = "1";
    env.CREEM_WEBHOOK_SECRET = "secret";
    // 产品 id 齐（收回调也要靠它翻档位），只缺开单用的 API key
    env.CREEM_PRODUCT_TOPUP = "a";
    env.CREEM_PRODUCT_PASS = "b";
    env.CREEM_PRODUCT_MONTH = "c";
    delete env.CREEM_API_KEY;
    const cfg = await (await SELF.fetch(`${API}/api/pay/config`)).json();
    const creem = cfg.channels ? cfg.channels.creem : cfg.creem;
    expect(creem.live).toBe(false);
    // 回调这一半通：走到自己的验签，签名不对是 401，不是 503
    const hook = await SELF.fetch(`${API}/api/pay/hook/creem`, JSON_POST({ eventType: "checkout.completed", object: {} }));
    expect(hook.status).toBe(401);
  });

  it("缺产品 id 时验签通道仍在，具体新付款由事件映射返回 503", async () => {
    makeProduction();
    env.PAY_CREEM_CHECKOUT_ENABLED = "1";
    env.PAY_CREEM_WEBHOOK_ENABLED = "1";
    env.CREEM_WEBHOOK_SECRET = "secret";
    env.CREEM_API_KEY = "k";
    for (const k of ["CREEM_PRODUCT_TOPUP", "CREEM_PRODUCT_PASS", "CREEM_PRODUCT_MONTH"]) delete env[k];
    /* webhook 本身只依赖 DB + secret。这里是假签名，所以必须走到验签并回 401；
       不能在验签前被商品映射缺项全局挡住，退款和拒付不需要这些映射。 */
    const hook = await SELF.fetch(`${API}/api/pay/hook/creem`, JSON_POST({ eventType: "checkout.completed", object: {} }));
    expect(hook.status).toBe(401);
  });

  it("缺产品 id 时 readiness 不报绿", async () => {
    makeProduction();
    env.PAY_CREEM_CHECKOUT_ENABLED = "1";
    env.PAY_CREEM_WEBHOOK_ENABLED = "1";
    env.CREEM_API_KEY = "k";
    env.CREEM_WEBHOOK_SECRET = "s";
    const catalog = Object.fromEntries(PAID_SKUS.map((sku) => [sku, `prod_${sku}`]));
    delete catalog.topup_1k;
    env.CREEM_CATALOG_JSON = JSON.stringify(catalog);
    const body = await (await SELF.fetch(`${API}/health/ready`)).json();
    expect(body.status).toBe("degraded");
  });

});

describe("WebSocket 升级的来源校验", () => {
  // 普通 CORS 管不到 WebSocket：浏览器不做预检，也不看 Allow-Origin。
  // 所以这一组不能用「普通 GET 拿到 426」代替。
  const UP = (origin) => ({
    headers: {
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      ...(origin ? { Origin: origin } : {}),
    },
  });

  function hostedTranscribe() {
    makeProduction();
    env.TRANSCRIBE_ENABLED = "1";
    env.DASHSCOPE_API_KEY = "test-asr-key";
    env.ASR_HOST = "asr.test";
  }

  it("白名单来源的 upgrade 走到首帧鉴权（101 而不是 403）", async () => {
    hostedTranscribe();
    const res = await SELF.fetch(`${API}/api/transcribe`, UP(SITE));
    expect(res.status).toBe(101);
    expect(res.webSocket).toBeTruthy();
    res.webSocket.accept();
    res.webSocket.close();
  });

  it("恶意来源在建 WebSocketPair 与 ASR 外呼之前就 403", async () => {
    hostedTranscribe();
    const res = await SELF.fetch(`${API}/api/transcribe`, UP("https://evil.example"));
    expect(res.status).toBe(403);
    expect(res.webSocket).toBeFalsy();
    expect((await res.json()).reason).toBe("origin-not-allowed");
  });

  it("托管形态缺 Origin 的连接被拒", async () => {
    hostedTranscribe();
    const res = await SELF.fetch(`${API}/api/transcribe`, UP(null));
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe("missing-origin");
  });

  it("被拒的连接一次 ASR 外呼都没有", async () => {
    hostedTranscribe();
    await resetCounters();
    await SELF.fetch(`${API}/api/transcribe`, UP("https://evil.example"));
    await SELF.fetch(`${API}/api/transcribe`, UP(null));
    const c = await counters();
    expect(c.asrCalls).toBe(0);
    expect(c.unknownCalls).toBe(0);
  });

});

describe("跨源边界", () => {
  it("普通、错误与预检响应都带统一浏览器安全基线", async () => {
    makeProduction();
    const responses = [
      await SELF.fetch(`${API}/health/live`),
      await SELF.fetch(`${API}/api/credits`),
      await SELF.fetch(`${API}/not-a-route`),
      await SELF.fetch(`${API}/api/model`, {
        method: "OPTIONS",
        headers: { Origin: SITE, "Access-Control-Request-Method": "POST" },
      }),
      await SELF.fetch(`${API}/api/model`, {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
      }),
    ];
    delete env.APP_MODE;
    responses.push(await SELF.fetch(`${API}/api/model`, POST));

    expect(responses.map((res) => res.status)).toEqual([200, 401, 404, 204, 403, 503]);
    for (const res of responses) {
      expect(res.headers.get("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    }
  });

  it("白名单来源拿到的是自己那个 origin，不是通配", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/api/credits`, { headers: { Origin: SITE } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(res.headers.get("Vary")).toContain("Origin");
  });

  it("陌生来源一个 Allow-Origin 都拿不到，但仍带 Vary", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/api/credits`, { headers: { Origin: "https://evil.example" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(res.headers.get("Vary")).toContain("Origin");
  });

  it("不带 Origin 的响应也带 Vary: Origin", async () => {
    makeProduction();
    expect((await SELF.fetch(`${API}/api/credits`)).headers.get("Vary")).toContain("Origin");
  });

  it("陌生来源的预检回 403，不签发通行证", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/api/model`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
    });
    expect(res.status).toBe(403);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("白名单来源的预检回 204 并回显来源", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/api/model`, {
      method: "OPTIONS",
      headers: { Origin: SITE, "Access-Control-Request-Method": "POST" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
  });

  it("看起来像白名单的前缀域名不算白名单", async () => {
    makeProduction();
    for (const bad of [
      "https://greenroom.ungetsu.net.evil.example",
      "http://greenroom.ungetsu.net",
      "https://evil.greenroom.ungetsu.net",
    ]) {
      const res = await SELF.fetch(`${API}/api/credits`, { headers: { Origin: bad } });
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });

  it("公开分享域不在特权白名单里", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/api/credits`, { headers: { Origin: "https://s.ungetsu.net" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("健康检查与诊断", () => {
  it("live 在配置坏掉时照样回 200", async () => {
    delete env.APP_MODE;
    delete env.AUTH_BASE_URL;
    const res = await SELF.fetch(`${API}/health/live`);
    expect(res.status).toBe(200);
    expect((await res.json()).alive).toBe(true);
  });

  it("ready 只给粗粒度：ready、status、apiVersion", async () => {
    makeProduction();
    const res = await SELF.fetch(`${API}/health/ready`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["apiVersion", "ready", "status"]);
    expect(body.ready).toBe(true);
    expect(body.status).toBe("ready");
  });

  it("ready 不公开形态、缺项与能力清单", async () => {
    delete env.APP_MODE;
    const res = await SELF.fetch(`${API}/health/ready`);
    expect(res.status).toBe(503);
    const raw = await res.text();
    expect(raw).not.toContain("APP_MODE");
    expect(raw).not.toContain("capabilities");
    expect(raw).not.toContain("SUPABASE");
    expect(JSON.parse(raw).status).toBe("not_ready");
  });

  it("ready 不泄露任何配置值", async () => {
    makeProduction();
    env.MODEL_API_KEY = "sk-super-secret-value-1234567890";
    env.AUTH_BASE_URL = "https://leaky-auth-ref.example.test";
    const raw = await (await SELF.fetch(`${API}/health/ready`)).text();
    expect(raw).not.toContain("sk-super-secret");
    expect(raw).not.toContain("leaky-auth-ref");
  });

  it("诊断端点未登录 401、非管理员 403", async () => {
    makeProduction();
    expect((await SELF.fetch(`${API}/admin/diagnostics/config`)).status).toBe(401);
    const other = await SELF.fetch(`${API}/admin/diagnostics/config`, {
      headers: await bearer({ email: "someone-else@example.com" }),
    });
    expect(other.status).toBe(403);
  });

  it("管理员拿得到细节，但拿不到配置值", async () => {
    makeProduction();
    env.MODEL_API_KEY = "sk-super-secret-value-1234567890";
    const res = await SELF.fetch(`${API}/admin/diagnostics/config`, { headers: await bearer() });
    expect(res.status).toBe(200);
    const raw = await res.text();
    const body = JSON.parse(raw);
    expect(body.mode).toBe("production");
    expect(body.capabilities.model.ready).toBe(true);
    expect(body.modelKeyPresent).toBe(true);
    expect(raw).not.toContain("sk-super-secret");
  });

  it("诊断里能看出哪一项能力缺什么", async () => {
    makeProduction();
    delete env.MODEL_API_KEY;
    const body = await (await SELF.fetch(`${API}/admin/diagnostics/config`, { headers: await bearer() })).json();
    expect(body.capabilities.model.ready).toBe(false);
    expect(body.capabilities.model.missing).toContain("MODEL_API_KEY");
  });
});
