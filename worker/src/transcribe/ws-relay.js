// Real-time ASR WebSocket relay (DashScope streaming) with minute-based credit reservations.
import { txt, jsonResp } from "../http.js";
import { verifyJwt } from "../auth.js";
import { capabilityBlock, loadConfig } from "../config/load.js";
import { featureErrorBody } from "../config/errors.js";
import {
  CREDIT_COST, asrModel, asrCnyPerSec,
  reserveCredits, settleReservation, releaseReservation, addAsrMinuteSpend,
} from "../billing/credits.js";
import { startPaidOperationForUser } from "../billing/gate.js";
import { OPERATION_ID_RE } from "../operations/index.js";

/* ===========================================================================
   实时转写中继（/api/transcribe，WebSocket）
   ---------------------------------------------------------------------------
   实战助手「听」的托管路径：客户端推 16kHz/16bit/单声道 PCM 二进制帧，这里转发给
   流式识别上游，把中间结果与整句结果回给客户端。客户端协议只有四种帧：
     入：{"type":"start","token","lang"} → 二进制 PCM …… → {"type":"stop"}
     出：{"type":"ready"} / {"type":"partial","text"} / {"type":"final","text"}
         / {"type":"error","kind"}
   上游走 DashScope 的 duplex 协议。密钥只在这里，客户端永远不见供应商——对外
   只有我们自己的端点，换上游不动客户端（Deploy 后设 secret：
   npx wrangler secret put DASHSCOPE_API_KEY）。
   计价按「开始的每一分钟」收 listen_min 的牌价；真实支出按上游秒价进月度总账，
   花费封顶看得见它。余额起听校验一次，之后每个分钟线扣费并复核，
   扣成负数当场收场——透支上界是并发连接数乘一分钟的牌价。
   =========================================================================== */

/* 接入地址、模型、秒价三样都从环境里取，代码里只留缺省。
   原因：百炼 2026 年起给每把新密钥配一个专属接入域名（形如
   ws-XXXX.cn-beijing.maas.aliyuncs.com），密钥也换成 sk-ws- 前缀；旧的通用域名
   与新域名并存。换域名、换模型、上游调价都不该动代码——尤其换密钥时若同时要换
   域名，改一条 var 就能上线，不必重新发布一次构建。
   ASR_HOST 只要主机名，不带协议与路径；留空则用通用域名。 */
const ASR_PATH = "/api-ws/v1/inference";
const asrUpstream = (env) => {
  const h = (env.ASR_HOST || "").trim().replace(/^wss?:\/\//, "").replace(/\/+$/, "");
  return h ? "https://" + h + ASR_PATH : "https://dashscope.aliyuncs.com" + ASR_PATH + "/";
};
const LISTEN_BYTES_PER_SEC = 32000; // 16kHz × 16bit × 单声道
const LISTEN_MAX_MIN = 150; // 单场上限（分钟）：面试不该比这更长，防挂机
const LISTEN_IDLE_MS = 120000; // 两分钟没有音频就收场
const LISTEN_AUTH_MS = 10000; // 升级后十秒内必须给 start；匿名空连接不占资源挂机
/* 上游断线后重拨的次数上限。接入域名的请求超时是硬上限（通用域名 600 秒、业务空间
   专属域名 3600 秒），一场面试必然撞上，断了要能接着听。上游持续拒接（密钥失效、
   欠费）时到顶就如实报错，不无声重试到底。 */
const ASR_MAX_REDIAL = 6;

/* 会话级术语只用于提高转写准确率，不把整份简历再复制给 ASR。
   --------------------------------------------------------------------------
   Qwen Audio 3 的实时接口支持即时热词与最多 400 字的上下文。客户端只提取姓名、公司、
   产品名、技术名等短词；这里再做一遍形状与长度收口，避免一个被篡改的首帧把任意大段
   文本塞给上游。Paraformer 不认这些字段，因此只有明确的 Qwen 流式型号才附带。 */
const ASR_HINT_MAX = 64;
const ASR_CONTEXT_MAX = 400;
function normalizeAsrHints(msg) {
  const seen = new Set();
  const vocabulary = [];
  for (const raw of Array.isArray(msg && msg.vocabulary) ? msg.vocabulary : []) {
    const term = String(raw || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 48);
    const key = term.toLocaleLowerCase();
    if (term.length < 2 || seen.has(key)) continue;
    seen.add(key);
    vocabulary.push(term);
    if (vocabulary.length >= ASR_HINT_MAX) break;
  }
  const context = String((msg && msg.context) || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ASR_CONTEXT_MAX);
  return { vocabulary, context };
}

function enhancedAsrFields(model, hints) {
  if (!String(model || "").startsWith("qwen-audio-3.0-asr-flash-streaming")) {
    return { parameters: {}, input: {} };
  }
  const vocabulary = Object.fromEntries(hints.vocabulary.map((term) => [term, 4]));
  const context = hints.context
    ? [{ role: "user", content: [{ type: "input_text", text: hints.context }] }]
    : [];
  return {
    parameters: {
      ...(hints.vocabulary.length ? { vocabulary } : {}),
      /* 实时提词必须靠静音尽快拿到 sentence_end。官方说明 true 会关闭 VAD 断句，
         适合会后转写却会让 700ms 静音阈值失效；这里显式保留低延迟 VAD。 */
      semantic_punctuation_enabled: false,
    },
    input: context.length ? { context } : {},
  };
}

/** 上游报错归类。三类的处置各不相同，界面要分开说；认不出来的归 upstream。 */
function asrFailKind(code, msg) {
  const c = String(code || "") + " " + String(msg || "");
  if (/arrear|quota|freetier|insufficient|balance|billing|欠费|余额|额度/i.test(c)) return "asr-quota";
  if (/unauthor|api[-_]?key|accessdenied|forbidden|invalidtoken|permission|未开通|无权限/i.test(c)) return "asr-auth";
  if (/invalidparam|unsupported|badrequest|invalid_request|参数/i.test(c)) return "asr-config";
  return "upstream";
}

/**
 * 在任何付费上游调用之前抢占固定牌价。条件 UPDATE 是余额并发不变量；request_id
 * 主键阻止同一业务调用重复预留。账本在上游开始前已经记录，因此取消流也不会逃费。
 */

function wsOriginBlock(cfg, request) {
  const origin = request.headers.get("Origin");
  if (!origin) return "missing-origin";
  if (!cfg.origins.has(origin)) return "origin-not-allowed";
  return null;
}

async function transcribeWS(request, env, ctx, requestId) {
  const cfg = loadConfig(env);
  /* 来源校验排在最前面：它要挡的东西必须在建 WebSocketPair 和外呼之前挡住。 */
  {
    const bad = wsOriginBlock(cfg, request);
    if (bad) {
      console.log(JSON.stringify({ event: "ws_origin_block", reason: bad }));
      return jsonResp({ error: "origin-not-allowed", reason: bad }, 403);
    }
  }
  /* 能力开关先判，再判凭据。「凭据在就自动启用」这条路已经取消：本该关着的能力
     不该因为环境里留了一把旧凭据而自己亮起来。 */
  {
    const block = capabilityBlock(cfg, "transcribe");
    if (block) return jsonResp(featureErrorBody(requestId), 503);
  }
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();


  let user = null;
  let up = null;
  let taskId = "";
  let ready = false;
  let sendChain = Promise.resolve();
  let lang = "zh";
  let hints = { vocabulary: [], context: "" };
  let redials = 0;
  let finishing = false;
  let starting = false;
  let bytes = 0;
  let chargedMin = 0;
  let closed = false;
  let idle = 0;
  let authTimer = 0;
  let sessionOperationId = "";
  let initialPaid = null;
  let initialFinalized = false;

  const send = (obj) => { try { server.send(JSON.stringify(obj)); } catch (e) {} };
  const shutdown = () => {
    if (closed) return;
    closed = true;
    if (idle) clearTimeout(idle);
    if (authTimer) clearTimeout(authTimer);
    if (initialPaid && !initialFinalized) {
      initialFinalized = true;
      ctx.waitUntil(initialPaid.finalize("", false, "application/json; charset=utf-8", "no-audio"));
    }
    try { server.close(1000, "bye"); } catch (e) {}
    try { if (up) up.close(1000, "bye"); } catch (e) {}
  };
  /* 客户端只需要稳定分类来决定下一步。上游状态码、连接原因和异常正文均属于实现细节，
     只写服务端日志，不能进入用户浏览器。 */
  const fail = (kind) => {
    send({ type: "error", kind });
    shutdown();
  };
  const bumpIdle = () => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => fail("idle"), LISTEN_IDLE_MS);
  };
  authTimer = setTimeout(() => fail("login-timeout"), LISTEN_AUTH_MS);

  const startMinute = async (minute) => {
    const operationId = `${sessionOperationId}:minute:${minute}`;
    const headers = new Headers(request.headers);
    headers.set("X-Greenroom-Operation-Id", operationId);
    headers.set("X-Greenroom-User-Operation-Id", operationId);
    headers.set("X-Greenroom-Lifecycle-Version", "2");
    const operationRequest = new Request(request.url, { method: "GET", headers });
    const paid = await startPaidOperationForUser(
      operationRequest,
      env,
      { minute },
      ctx,
      "transcribe",
      "listen_min",
      `${requestId}:listen:${minute}`,
      user,
    );
    if (!paid.resp) return { paid };
    /* 流式音频没有可回放的正文。相同分钟身份再次到达时必须在再次拨号前拒绝，
       不能一边复用旧扣费，一边重新消耗上游资源。用户明确重新开始会生成新会话身份。 */
    if (paid.resp.headers.get("X-Greenroom-Operation-Replayed") === "1") {
      return { error: "already-completed" };
    }
    if (paid.resp.status === 402) return { error: "no-credits" };
    if (paid.resp.status === 503) return { error: "credits-unavailable" };
    return { error: "operation-busy" };
  };

  const dial = async (lang) => {
    const r = await fetch(asrUpstream(env), {
      headers: { Upgrade: "websocket", Authorization: "Bearer " + env.DASHSCOPE_API_KEY, "user-agent": "greenroom-cloud" },
    });
    const sock = r.webSocket;
    if (!sock) throw new Error("upstream " + r.status);
    sock.accept();
    taskId = crypto.randomUUID();
    sock.addEventListener("message", (ev) => {
      let d;
      try { d = JSON.parse(String(ev.data)); } catch (e) { return; }
      const event = d && d.header && d.header.event;
      if (event === "task-started") {
        ready = true;
        send({ type: "ready" });
        bumpIdle();
        return;
      }
      if (event === "result-generated") {
        const sen = d.payload && d.payload.output && d.payload.output.sentence;
        if (!sen || sen.heartbeat || sen.text == null) return;
        send(sen.sentence_end ? { type: "final", text: sen.text } : { type: "partial", text: sen.text });
        return;
      }
      if (event === "task-finished") { shutdown(); return; }
      if (event === "task-failed") {
        const code = String(d.header.error_code || "").slice(0, 60);
        const msg = String(d.header.error_message || "").slice(0, 200);
        console.log(JSON.stringify({ event: "asr_failed", code, msg }));
        /* 分类留给客户端决定下一步；上游错误码与正文只进入服务端日志。 */
        send({ type: "error", kind: asrFailKind(code, msg) });
        shutdown();
      }
    });
    sock.addEventListener("close", (ev) => {
      if (closed || finishing) return;
      const why = "close" + ((ev && ev.code) || "") + ((ev && ev.reason) ? ":" + String(ev.reason).slice(0, 40) : "");
      /* 上游把连接关了而这一场还在听：最常见的是接入域名的请求超时（通用域名 600 秒、
         专属域名 3600 秒），一场长面试必然撞上；其次是偶发抖动。重新拨一条接着听，
         代价只是重连那一两秒的音频。up 先置空，否则这期间的音频帧会落在已关闭的连接
         上抛异常，整场当即判死——重连反而成了更快的失败路径。 */
      if (redials >= ASR_MAX_REDIAL) {
        console.log(JSON.stringify({ event: "asr_redial_exhausted", reason: why }));
        return fail("upstream");
      }
      redials += 1;
      ready = false;
      up = null;
      dial(lang).then((next) => {
        if (closed) { try { next.close(); } catch (e) {} return; }
        up = next;
      }).catch((e) => {
        console.log(JSON.stringify({ event: "asr_redial_failed", reason: String((e && e.message) || e).slice(0, 160) }));
        if (!closed) fail("upstream");
      });
    });
    const model = asrModel(env);
    const enhanced = enhancedAsrFields(model, hints);
    sock.send(JSON.stringify({
      header: { action: "run-task", task_id: taskId, streaming: "duplex" },
      payload: {
        task_group: "audio", task: "asr", function: "recognition", model,
        parameters: {
          format: "pcm",
          sample_rate: 16000,
          /* 中英混说是主场景，界面语言只决定提示顺序 */
          language_hints: lang === "en" ? ["en", "zh"] : ["zh", "en"],
          /* 静音断句阈值显式给定：官方两处文档的默认值互相矛盾（1300 与 800）。
             700ms 与客户端 HOSTED_AUTO_SILENCE_MS 的触发预算对齐。 */
          max_sentence_silence: 700,
          ...enhanced.parameters,
        },
        input: enhanced.input,
      },
    }));
    return sock;
  };

  server.addEventListener("message", (ev) => {
    if (closed) return;
    if (typeof ev.data === "string") {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === "start" && !starting) {
        starting = true;
        if (authTimer) { clearTimeout(authTimer); authTimer = 0; }
        (async () => {
          const u = await verifyJwt(msg.token, env);
          if (!u) return fail("login");
          sessionOperationId = String(msg.operation_id || "").trim();
          if (!OPERATION_ID_RE.test(sessionOperationId) || sessionOperationId.length > 140) {
            return fail("invalid-operation");
          }
          user = u;
          const firstMinute = await startMinute(1);
          if (firstMinute.error) return fail(firstMinute.error);
          initialPaid = firstMinute.paid;
          try {
            lang = msg.lang === "en" ? "en" : "zh";
            hints = normalizeAsrHints(msg);
            up = await dial(lang);
          } catch (e) {
            const m = String(e).slice(0, 200);
            console.log(JSON.stringify({ event: "asr_dial_failed", msg: m }));
            /* 建连就失败：401/403 是密钥问题，其余按上游不可用算 */
            const st = (m.match(/upstream (\d{3})/) || [])[1] || "";
            send({ type: "error", kind: st === "401" || st === "403" ? "asr-auth" : "upstream" });
            shutdown();
          }
        })();
        return;
      }
      if (msg.type === "stop") {
        finishing = true;
        if (up && ready) {
          try {
            up.send(JSON.stringify({ header: { action: "finish-task", task_id: taskId, streaming: "duplex" }, payload: { input: {} } }));
          } catch (e) {}
          // 上游的 task-finished 会提前收场，这只是兜底
          setTimeout(shutdown, 3000);
        } else shutdown();
      }
      return;
    }
    /* 二进制：PCM 音频帧。客户端收到 ready 才起泵，没就绪先到的帧直接丢。 */
    if (!ready || !up) return; // 重连窗口内 up 为空，这一两秒的音频直接丢
    bumpIdle();
    /* Workers 把入站的二进制帧交成 Blob（binaryType 只读，改不了）。Blob 直接丢给
       up.send() 会被当成字符串发出去，对面收到的是 "[object Blob]"，于是上游按 JSON
       解析失败，报 InvalidParameter「Failed to parse json」——线上首测卡在这里。
       转成 ArrayBuffer 才是原样透传的二进制。转换是异步的，所以用一条串行链把发送
       排好队：音频顺序错了，转写结果就是乱的。 */
    const n = ev.data.byteLength ?? ev.data.size ?? 0;
    /* 计费与 Blob 转换都进同一条串行链：跨过新分钟边界时，先原子预留再把这一帧
       发给上游。余额不足时整帧停在边界外，不存在“先产生 ASR 成本、再发现没钱”。 */
    sendChain = sendChain
      .then(async () => {
        if (closed || !up) return;
        const nextBytes = bytes + n;
        const neededMin = Math.max(1, Math.ceil(nextBytes / (60 * LISTEN_BYTES_PER_SEC)));
        if (neededMin > LISTEN_MAX_MIN) return fail("cap");
        while (chargedMin < neededMin) {
          const minute = chargedMin + 1;
          let paid = minute === 1 ? initialPaid : null;
          if (minute > 1) {
            const nextMinute = await startMinute(minute);
            if (nextMinute.error) return fail(nextMinute.error);
            paid = nextMinute.paid;
          }
          if (!paid) return fail("credits-unavailable");
          if (minute === 1) initialFinalized = true;
          const finalized = await paid.finalize(
            JSON.stringify({ minute }),
            true,
            "application/json; charset=utf-8",
            "audio-started",
          );
          if (!finalized) {
            return fail("credits-unavailable");
          }
          chargedMin = minute;
          if (user) ctx.waitUntil(addAsrMinuteSpend(env, user.userId, CREDIT_COST.listen_min || 0));
        }
        const buf = ev.data instanceof ArrayBuffer ? ev.data : await ev.data.arrayBuffer();
        if (!closed && up) up.send(buf);
        bytes = nextBytes;
      })
      .catch((e) => { if (!closed) fail("upstream", "send:" + ((e && e.name) || "err")); });
  });
  server.addEventListener("close", () => shutdown());

  return new Response(null, { status: 101, webSocket: client });
}


export { ASR_PATH, normalizeAsrHints, enhancedAsrFields, asrFailKind, wsOriginBlock, transcribeWS };
