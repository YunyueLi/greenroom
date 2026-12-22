// Hosted AI model transport, streaming, structured /api/gen, /api/agent, /api/answer, and /api/setup.
import { fetchModel } from "../model-transport.js";
import { bindModelOperation } from "../model-operation.js";
import { validStoryExtractionText } from "../../../shared/story-extraction.ts";
import TASKS from "../../../prompts/tasks.json";
import {
  CORS, ENC, txt, jsonResp, respSnippet, byokUpstreamCode, upstreamErrorResponse, regionOf, finiteOrNull,
} from "../http.js";
import { today, todayFull } from "../auth.js";
import { srvCfg, pickKey, upstreamOpts, upstreamHeaders, usageWithRoute } from "./config.js";
import { startPaidOperation, usageRecorder } from "../billing/gate.js";
import {
  TEXT_OPERATION_DONE, registerOperationAbort, abandonOperation, finalizeOperation, operationPendingResponse,
} from "../operations/index.js";

async function modelComplete(cfg, messages, { temperature = 0.3, max_tokens = 4000, onUsage = null, signal } = {}) {
  const { base, key, model } = cfg;
  const payload = { model, messages, stream: false, temperature, max_tokens, ...upstreamOpts(cfg) };
  let r;
  try {
    r = await fetchModel(cfg, payload, { signal });
  } catch (e) {
    throw e;
  }
  if (!r.ok) {
    await r.body?.cancel();
    throw new Error("upstream " + r.status);
  }
  let obj;
  try {
    obj = await r.json();
  } catch (e) {
    throw new Error("upstream returned invalid JSON");
  }
  if (onUsage && obj.usage) { try { onUsage(usageWithRoute(obj.usage, cfg, obj)); } catch (e) {} }
  return (obj.choices && obj.choices[0] && obj.choices[0].message && obj.choices[0].message.content) || "";
}

/* OpenAI-compatible SSE → plaintext deltas.
   --------------------------------------------------------------------------
   实时提词不能在还不知道上游是否真的有正文时先发 200。旧实现把 fetch 放进流的
   pull：上游 4xx/5xx、SSE error、空 [DONE] 都只能 close()，浏览器得到的就是一次
   “成功的空答案”。这里先读到第一段可交付正文再返回 Response；失败仍处在 HTTP
   阶段，可以如实回非 200。首段交付后若流不完整，则让 body 进入 error，而不是把
   半截内容标成成功。 */
function sseState(reader) {
  return { reader, decoder: new TextDecoder(), buffer: "", done: false, finishReason: "", provider: "", error: "", cleanup: null };
}

function feedModelSse(state, text, flush = false) {
  state.buffer += text;
  const lines = state.buffer.split("\n");
  state.buffer = flush ? "" : (lines.pop() || "");
  const pieces = [];
  const usages = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data) continue;
    if (data === "[DONE]") {
      state.done = true;
      continue;
    }
    try {
      const obj = JSON.parse(data);
      if (!state.provider && obj.provider) state.provider = String(obj.provider).slice(0, 40);
      if (obj.error) {
        const code = obj.error.code || obj.error.type || "upstream-event";
        state.error = String(code).slice(0, 80);
        continue;
      }
      const delta = obj.choices && obj.choices[0] && obj.choices[0].delta;
      const finishReason = obj.choices && obj.choices[0] && obj.choices[0].finish_reason;
      if (finishReason) state.finishReason = String(finishReason);
      if (delta && typeof delta.content === "string" && delta.content) pieces.push(delta.content);
      if (obj.usage) usages.push(obj);
    } catch (e) {
      state.error = "invalid-sse";
    }
  }
  return { pieces, usages };
}

async function readModelSse(state, timeoutMs = 0) {
  let timer = null;
  let result;
  try {
    result = timeoutMs > 0
      ? await Promise.race([
          state.reader.read(),
          new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), timeoutMs); }),
        ])
      : await state.reader.read();
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (result && result.timeout) return { timeout: true, eof: false, pieces: [], usages: [] };
  const { done, value } = result;
  if (done) {
    const tail = feedModelSse(state, state.decoder.decode(), true);
    return { timeout: false, eof: true, ...tail };
  }
  const next = feedModelSse(state, state.decoder.decode(value, { stream: true }));
  return { timeout: false, eof: false, ...next };
}

function modelStreamPayload(cfg, messages, { temperature, max_tokens }) {
  return {
    model: cfg.model,
    messages,
    stream: true,
    temperature,
    max_tokens,
    stream_options: { include_usage: true },
    ...upstreamOpts(cfg),
  };
}

/* 实时提词的“首帧”必须是一段能开口念的内容，不是一个标点。
   只要 `【` 就返回 200 会把一条每秒一个字的慢线路误判成健康；一旦字节交给浏览器，
   后面再慢也无法无缝换线。这里先攒到完整短句或足够长的短语，再正式交付。 */
function usefulLivePrefix(raw) {
  const plain = String(raw || "")
    .replace(/\*\*/g, "")
    .replace(/^\s*【这么起】\s*/u, "")
    .trim();
  if (plain.length < 12) return false;
  return /[。！？.!?\n]/u.test(plain) || plain.length >= 24;
}

async function openModelStream(cfg, messages, opts, probeMs, operationSignal) {
  let up;
  const openedAt = Date.now();
  const deadline = openedAt + probeMs;
  const ac = new AbortController();
  const relayAbort = () => ac.abort(operationSignal?.reason || new DOMException("canceled", "AbortError"));
  if (operationSignal) {
    if (operationSignal.aborted) relayAbort();
    else operationSignal.addEventListener("abort", relayAbort, { once: true });
  }
  const cleanupAbort = () => operationSignal?.removeEventListener("abort", relayAbort);
  let timedOut = false;
  const fetchTimer = setTimeout(() => {
    timedOut = true;
    ac.abort("useful-prefix-timeout");
  }, probeMs);
  try {
    up = await fetchModel(cfg, modelStreamPayload(cfg, messages, opts), { signal: ac.signal });
  } catch (e) {
    cleanupAbort();
    return {
      ok: false,
      reason: operationSignal?.aborted ? "operation-canceled" : timedOut ? "useful-prefix-timeout" : "fetch-failed",
      status: timedOut ? 504 : 502,
      provider: "",
    };
  } finally {
    clearTimeout(fetchTimer);
  }
  if (!up.ok) {
    cleanupAbort();
    await up.text().catch(() => "");
    return { ok: false, reason: "upstream-" + up.status, status: up.status, provider: "" };
  }
  if (!up.body) {
    cleanupAbort();
    return { ok: false, reason: "empty-body", status: 502, provider: "" };
  }

  const state = sseState(up.body.getReader());
  state.cleanup = cleanupAbort;
  const prefix = [];
  const usages = [];
  let pieces = 0;
  for (;;) {
    const left = deadline - Date.now();
    if (left <= 0) {
      try { await state.reader.cancel("useful-prefix-timeout"); } catch (_) {}
      return { ok: false, reason: "useful-prefix-timeout", status: 504, provider: state.provider };
    }
    const part = await readModelSse(state, left);
    prefix.push(...part.pieces);
    pieces += part.pieces.length;
    usages.push(...part.usages);
    if (state.error) {
      try { await state.reader.cancel(state.error); } catch (_) {}
      return { ok: false, reason: state.error, status: 502, provider: state.provider };
    }
    if (part.timeout) {
      try { await state.reader.cancel("useful-prefix-timeout"); } catch (_) {}
      return { ok: false, reason: "useful-prefix-timeout", status: 504, provider: state.provider };
    }
    if (part.eof && !state.done) {
      return { ok: false, reason: "incomplete-sse", status: 502, provider: state.provider };
    }
    if (state.done && prefix.length === 0) {
      return { ok: false, reason: "empty-completion", status: 502, provider: state.provider };
    }
    const joined = prefix.join("");
    /* 极短的合法回答（例如“（继续听…）”）若已经正常 DONE，仍应交付；尚未结束时必须
       达到可读前缀，不能再让一个字符骗过健康检查。 */
    if ((state.done && joined) || usefulLivePrefix(joined)) {
      return {
        ok: true,
        state,
        prefix: joined,
        usages,
        cfg,
        pieces,
        firstUsefulMs: Date.now() - openedAt,
      };
    }
  }
}

function retryableStreamOpen(result) {
  return result.reason === "fetch-failed" || result.reason === "useful-prefix-timeout" ||
    result.reason === "empty-body" || result.reason === "empty-completion" ||
    result.reason === "incomplete-sse" || result.status === 408 || result.status === 429 || result.status >= 500;
}

async function streamModel(
  cfg,
  messages,
  { temperature = 0.3, max_tokens = 800, validateOutput = null } = {},
  onUsage = null,
  onTerminal = null,
  operationSignal = null,
) {
  const started = Date.now();
  const opts = { temperature, max_tokens };
  const probeMs = Math.max(50, Math.min(5000, +(cfg && cfg.liveProbeMs) || 2400));
  let opened = await openModelStream(cfg, messages, opts, probeMs, operationSignal);
  let rerouted = false;
  if (!opened.ok && retryableStreamOpen(opened)) {
    const avoid = opened.provider ? [providerSlug(opened.provider)] : [];
    const nextCfg = { ...cfg, reroute: true, avoid: [...(cfg.avoid || []), ...avoid] };
    rerouted = true;
    console.log(JSON.stringify({
      event: "model_stream_reroute",
      reason: opened.reason,
      provider: opened.provider || "?",
      model: cfg.model,
    }));
    opened = await openModelStream(nextCfg, messages, opts, Math.min(5000, probeMs + 1200), operationSignal);
  }
  if (!opened.ok) {
    if (onTerminal) await onTerminal("", false, opened.reason);
    else if (onUsage && onUsage.failure) await onUsage.failure(opened.reason);
    console.log(JSON.stringify({
      event: "model_stream_failed",
      reason: opened.reason,
      provider: opened.provider || "?",
      model: cfg.model,
      ms: Date.now() - started,
    }));
    const status = opened.status === 429 ? 429 : 502;
    return jsonResp({ error: cfg.byok ? byokUpstreamCode(opened.status) : "upstream" }, status);
  }

  const { state } = opened;
  const ttfbMs = Date.now() - started;
  let delivered = false;
  let canceled = false;
  let finalized = false;
  let deliveredChars = opened.prefix.length;
  let deliveredPieces = opened.pieces || 0;
  let result = opened.prefix;
  const recordUsages = (items) => {
    if (!onUsage) return;
    for (const obj of items) {
      try { onUsage(usageWithRoute(obj.usage, opened.cfg, obj)); } catch (_) {}
    }
  };
  const finish = async (ok, reason) => {
    if (finalized) return false;
    finalized = true;
    let committed = true;
    if (onTerminal) committed = await onTerminal(result, ok, reason) !== false;
    else if (onUsage) {
      if (ok) {
        if (onUsage.success) await onUsage.success(reason);
      } else if (onUsage.failure) await onUsage.failure(reason);
    }
    state.cleanup?.();
    console.log(JSON.stringify({
      event: "model_stream_done",
      how: reason,
      provider: state.provider || "?",
      model: cfg.model,
      rerouted,
      ttfb_ms: ttfbMs,
      first_useful_ms: opened.firstUsefulMs,
      ms: Date.now() - started,
      chars: deliveredChars,
      pieces: deliveredPieces,
    }));
    return committed;
  };
  /* Response 的下游是否已经开始读取，不能决定上游是否继续被排空。
     ----------------------------------------------------------------------
     预检已经从上游读走第一段正文；如果把后续 reader.read() 放在 pull() 里，第一段
     又会先填满 Response 自带的一格队列。Cloudflare 把这格交给浏览器以后并不保证
     再回调同一个 isolate 的 pull，于是生产上出现了只显示第一个 token（例如“【”）
     且永远不收尾的流。计费生命周期也会跟着一直悬空。

     这里改成单一生产泵：Response 一建立就连续排空上游，正文最多 max_tokens（实时
     提词当前为 520），所以缓冲上限天然受模型请求约束。下游取消仍会取消同一个
     upstream reader；没有第二套重试、占位答案或客户端兜底状态。 */
  const pump = async (controller) => {
    try {
      recordUsages(opened.usages);
      if (!validateOutput) {
        controller.enqueue(ENC.encode(opened.prefix));
        delivered = true;
      }
      while (!canceled && !state.done) {
        const part = await readModelSse(state, 30000);
        recordUsages(part.usages);
        for (const piece of part.pieces) {
          if (!validateOutput) controller.enqueue(ENC.encode(piece));
          result += piece;
          if (!validateOutput) delivered = true;
          deliveredChars += piece.length;
          deliveredPieces += 1;
        }
        if (state.error) throw new Error(state.error);
        if (part.timeout) throw new Error("stream-idle-timeout");
        if (part.eof && !state.done) throw new Error("incomplete-sse");
      }
      if (canceled) return;
      const outputValid = !validateOutput || validateOutput(result);
      const valid = state.done && state.finishReason === "stop" && !!result.trim() && outputValid;
      if (!outputValid) throw new Error("invalid-mock-utterance");
      const validatedText = result;
      if (valid) result += TEXT_OPERATION_DONE;
      const committed = await finish(valid, valid ? "stream-done" : !state.done ? "incomplete-sse" : "invalid-finish");
      if (!valid || !committed) throw new Error(!valid ? (!state.done ? "incomplete-sse" : "invalid-finish") : "operation-not-committed");
      if (validateOutput) { controller.enqueue(ENC.encode(validatedText)); delivered = true; }
      controller.enqueue(ENC.encode(TEXT_OPERATION_DONE));
      controller.close();
    } catch (e) {
      if (canceled) return;
      const reason = String((e && e.message) || e).slice(0, 80) || "stream-failed";
      try {
        await finish(false, reason);
      } catch (finalizeError) {
        console.log(JSON.stringify({
          event: "operation_finalize_error",
          endpoint: "text-stream",
          reason: String((finalizeError && finalizeError.message) || finalizeError).slice(0, 160),
        }));
      }
      try { await state.reader.cancel(reason); } catch (_) {}
      /* 正文可能已经发布，HTTP 状态也已经送出；让读取明确失败并缺少完成标记，客户端
         才会保留半段同时进入中断/重试，而不是把 clean EOF 当成功。 */
      try { controller.error(new Error("model stream incomplete")); } catch (_) {}
    }
  };
  const stream = new ReadableStream({
    start(controller) {
      void pump(controller).catch((error) => {
        console.log(JSON.stringify({
          event: "operation_stream_pump_error",
          endpoint: "text-stream",
          reason: String((error && error.message) || error).slice(0, 160),
        }));
        try { controller.close(); } catch (_) {}
      });
    },
    async cancel(reason) {
      canceled = true;
      try {
        await finish(false, delivered ? "stream-canceled-after-delivery" : "stream-canceled-before-delivery");
      } catch (error) {
        console.log(JSON.stringify({
          event: "operation_finalize_error",
          endpoint: "text-stream",
          reason: String((error && error.message) || error).slice(0, 160),
        }));
      }
      try { await state.reader.cancel(reason); } catch (_) {}
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

/* ===========================================================================
   generic model proxy
   ---------------------------------------------------------------------------
   Why this exists: everything except the live prompter, mock interviews and
   opportunity setup composes its own prompt, so it used to call the model
   straight from the browser with a key the user pasted in. That meant a person
   who signed up and did not have a DeepSeek key of their own found the product
   dead — chat, job hunting, tailoring, the experience bank, all gated behind
   `hasModelKey()`. It also meant we could not meter any of it, because none of
   it touched us.

   So: one OpenAI-compatible passthrough. SSE data frames go back unchanged,
   except that the terminal [DONE] is held until persistence and billing commit.
   That keeps the existing client parser while making completion authoritative.
   We read the usage frame on the way past for metering, and forward nothing
   about the user upstream beyond the messages themselves.

   Only whitelisted fields are forwarded. `n`, `logprobs` and friends are not
   things this product needs, and each one is a way to spend our money faster.
   =========================================================================== */
const MAX_OUT = 8000;
function validModelSse(raw) {
  let done = false;
  let finishReason = "";
  let content = "";
  const calls = new Map();
  for (const line of String(raw || "").split("\n")) {
    const frame = line.trim();
    if (!frame.startsWith("data:")) continue;
    const data = frame.slice(5).trim();
    if (data === "[DONE]") { done = true; continue; }
    try {
      const obj = JSON.parse(data);
      const choice = obj.choices && obj.choices[0];
      if (choice?.finish_reason) finishReason = String(choice.finish_reason);
      const delta = choice?.delta || {};
      if (typeof delta.content === "string") content += delta.content;
      for (const call of delta.tool_calls || []) {
        const index = call.index || 0;
        const prior = calls.get(index) || { id: "", name: "", args: "" };
        if (call.id) prior.id = call.id;
        if (call.function?.name) prior.name = call.function.name;
        if (call.function?.arguments) prior.args += call.function.arguments;
        calls.set(index, prior);
      }
    } catch (_) {
      return false;
    }
  }
  const toolCalls = [...calls.values()];
  const completeCalls = toolCalls.length > 0 && toolCalls.every((call) => {
    if (!call.id || !call.name) return false;
    try { JSON.parse(call.args || "{}"); return true; } catch (_) { return false; }
  });
  return done && ((finishReason === "stop" && !!content.trim()) || (finishReason === "tool_calls" && completeCalls));
}

async function proxyModel(cfg, body, onUsage, onTerminal = null, operationSignal = null) {
  const { base, key, model } = cfg;
  const streaming = body.stream !== false;
  const req = {
    model,
    messages: Array.isArray(body.messages) ? body.messages : [],
    stream: streaming,
    temperature: typeof body.temperature === "number" ? Math.min(2, Math.max(0, body.temperature)) : 0.3,
    max_tokens: Math.min(MAX_OUT, Math.max(1, +body.max_tokens || 1200)),
    ...(Array.isArray(body.tools) && body.tools.length ? { tools: body.tools } : {}),
    ...(body.tool_choice ? { tool_choice: body.tool_choice } : {}),
    ...(body.response_format ? { response_format: body.response_format } : {}),
    ...(streaming ? { stream_options: { include_usage: true } } : {}),
    ...upstreamOpts(cfg),
  };
  /* Talk to upstream *before* building the response, so a failure can still come
     back as a real HTTP status. Doing the fetch inside the stream's start() means
     the 200 headers are already gone by the time we learn it failed — the only
     way left to report it is a fabricated SSE frame, and the client's parser
     reads frames for text and tool calls, not for errors. It would drop that
     frame on the floor and the user would watch an empty answer arrive with no
     explanation. */
  let up;
  try {
    up = await fetchModel(cfg, req, { signal: operationSignal });
  } catch (e) {
    if (onTerminal) await onTerminal("", false, operationSignal?.aborted ? "operation-canceled" : "fetch-failed");
    else if (onUsage && onUsage.failure) await onUsage.failure("fetch-failed");
    console.log(JSON.stringify({ event: "model_proxy_connect_error", reason: String((e && e.message) || e).slice(0, 160) }));
    return jsonResp({ error: "upstream" }, 502);
  }
  if (!up.ok) {
    if (onTerminal) await onTerminal("", false, "upstream-" + up.status);
    return upstreamErrorResponse(up, {
      event: "model_proxy_upstream_error",
      requestId: cfg.requestId,
      model: cfg.model,
      region: cfg.region,
      byok: !!cfg.byok,
      onUsage: onTerminal ? null : onUsage,
    });
  }
  if (!streaming) {
    const text = await up.text();
    let valid = false;
    try {
      const o = JSON.parse(text);
      if (o.usage && onUsage) onUsage(usageWithRoute(o.usage, cfg, o));
      const choice = o.choices && o.choices[0];
      const finish = String(choice?.finish_reason || "");
      const message = choice?.message || {};
      const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      const callsComplete = calls.length > 0 && calls.every((call) => {
        if (!call?.id || !call?.function?.name) return false;
        try { JSON.parse(call.function.arguments || "{}"); return true; } catch (_) { return false; }
      });
      valid = (finish === "stop" && !!String(message.content || "").trim()) || (finish === "tool_calls" && callsComplete);
    } catch (_) {}
    let committed = true;
    if (onTerminal) committed = await onTerminal(text, valid, valid ? "complete" : "invalid-result") !== false;
    else if (onUsage) {
      if (valid && onUsage.success) await onUsage.success("complete");
      if (!valid && onUsage.failure) await onUsage.failure("invalid-result");
    }
    if (!valid) return jsonResp({ error: "upstream" }, 502);
    if (!committed) return operationPendingResponse(cfg.operationId);
    return txt(text, 200, "application/json; charset=utf-8");
  }
  if (!up.body) {
    if (onTerminal) await onTerminal("", false, "empty-body");
    else if (onUsage && onUsage.failure) await onUsage.failure("empty-body");
    return jsonResp({ error: "upstream", message: "empty body" }, 502);
  }

  const upstreamReader = up.body.getReader();
  const streamDecoder = new TextDecoder();
  let usageTail = "";
  let delivered = false;
  let canceled = false;
  let result = "";
  let finalized = false;
  let terminalCommitted = false;
  const terminalOnce = async (valid, reason) => {
    if (finalized) return terminalCommitted;
    finalized = true;
    if (onTerminal) terminalCommitted = await onTerminal(result, valid, reason) !== false;
    else if (onUsage) {
      if (valid && onUsage.success) await onUsage.success(reason);
      if (!valid && onUsage.failure) await onUsage.failure(reason);
      terminalCommitted = true;
    } else {
      terminalCommitted = true;
    }
    return terminalCommitted;
  };
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        let buffer = "";
        let doneFrame = "";
        const publishLines = (flush = false) => {
          let newline;
          while ((newline = buffer.indexOf("\n")) >= 0) {
            const rawLine = buffer.slice(0, newline + 1);
            buffer = buffer.slice(newline + 1);
            result += rawLine;
            usageTail = (usageTail + rawLine).slice(-4000);
            if (rawLine.trim().replace(/^data:\s*/, "") === "[DONE]") doneFrame += rawLine;
            else {
              controller.enqueue(ENC.encode(rawLine));
              if (rawLine.trim()) delivered = true;
            }
          }
          if (flush && buffer) {
            const rawLine = buffer;
            buffer = "";
            result += rawLine;
            usageTail = (usageTail + rawLine).slice(-4000);
            if (rawLine.trim().replace(/^data:\s*/, "") === "[DONE]") doneFrame += rawLine;
            else {
              controller.enqueue(ENC.encode(rawLine));
              if (rawLine.trim()) delivered = true;
            }
          }
        };
        for (;;) {
          const { done, value } = await upstreamReader.read();
          if (done) break;
          buffer += streamDecoder.decode(value, { stream: true });
          publishLines();
        }
        buffer += streamDecoder.decode();
        publishLines(true);
        /* The usage frame is the last one before [DONE], so it is always inside
           the tail we kept. Scanning every frame would mean decoding the whole
           response twice for one number. */
        for (const line of usageTail.split("\n")) {
          const s = line.trim();
          if (!s.startsWith("data:")) continue;
          const d = s.slice(5).trim();
          if (d === "[DONE]") continue;
          try { const o = JSON.parse(d); if (o && o.usage && onUsage) onUsage(usageWithRoute(o.usage, cfg, o)); } catch (e) {}
        }
        const valid = validModelSse(result);
        const committed = !canceled && await terminalOnce(valid, valid ? "stream-done" : "incomplete-stream");
        if (!canceled && valid && committed) {
          controller.enqueue(ENC.encode(doneFrame || "data: [DONE]\n\n"));
        }
        /* 缺少 DONE 是客户端可验证的中断证据；无论上游是否发过，都必须等结算 CAS
           成功后才公开。流已经开始后不能再伪造一个 HTTP 成功/失败状态。 */
        if (!canceled) controller.close();
      } catch (e) {
        try {
          if (!canceled) await terminalOnce(false, delivered ? "partial-stream" : "stream-failed-before-delivery");
        } catch (finalizeError) {
          console.log(JSON.stringify({
            event: "operation_finalize_error",
            endpoint: "model-stream",
            reason: String((finalizeError && finalizeError.message) || finalizeError).slice(0, 160),
          }));
        }
        /* Mid-stream break: headers are long gone, so the honest thing left is to
           close. The client sees a short answer, which is what actually happened. */
        if (!canceled) try { controller.close(); } catch (_) {}
      }
    },
    async cancel(reason) {
      canceled = true;
      try {
        await terminalOnce(false, delivered ? "stream-canceled-after-delivery" : "stream-canceled-before-delivery");
      } catch (error) {
        console.log(JSON.stringify({
          event: "operation_finalize_error",
          endpoint: "model-stream",
          reason: String((error && error.message) || error).slice(0, 160),
        }));
      }
      try { await upstreamReader.cancel(reason); } catch (_) {}
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" } });
}

/* ===========================================================================
   /api/gen —— 产品层话术只在这一侧
   ---------------------------------------------------------------------------
   浏览器只发 { task, input }：task 是注册表里的任务名，input 是这一次的材料
   （招聘信息原文、简历、邮件正文这些，本来就是用户自己的东西）。提示词由这里
   渲染，一个字都不回给浏览器——回给它就等于公开，因为注册一个号谁都能问。

   为什么不做「后端没有就用本地提示词」的兜底：那条兜底路径要求提示词仍然打包进
   前端，等于没修。代价是发布必须成对——worker 要先于、或至少同批于前端上线。

   业务请求仅发送结构化材料。服务端选择平台配置或账户已验证的加密 BYOK 连接；
   业务请求不能覆盖密钥、模型或上游地址。
   =========================================================================== */

/* 片段先展开，用户数据最后填。倒过来的话，招聘信息原文里凑巧出现的 {{...}}
   会被当成占位符再展开一次——用户数据永远不该被当模板执行。 */
function expandFrags(tpl) {
  const frag = TASKS.frag || {};
  let s = String(tpl || "");
  for (let i = 0; i < 4 && s.includes("{{"); i++) {
    const next = s.replace(/\{\{(\w+)\}\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(frag, k) ? frag[k] : m));
    if (next === s) break;
    s = next;
  }
  return s;
}
function render(tpl, input) {
  return expandFrags(tpl).replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const v = input ? input[k] : "";
    return v == null ? "" : String(v);
  });
}

/** 使用本次操作已经锁定的服务端模型连接。 */
function pickTarget(req, env, tier, connection = null) {
  return { ...pickKey(req, env, tier, connection), wire: "openai" };
}


/* /api/gen 全程只跟「一段系统提示词 + 一段用户材料 + 一段回话」打交道，
   协议适配（OpenAI / Responses / Anthropic）已收敛到 model-transport.js 的 fetchModel。 */
function genRequest(target, system, user, opts) {
  return {
    url: target.base + "/chat/completions",
    headers: upstreamHeaders(target.base, target.key),
    body: {
      model: target.model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      temperature: opts.temperature,
      max_tokens: opts.max_tokens,
      ...(opts.responseFormat
        ? { response_format: opts.responseFormat }
        : opts.json ? { response_format: { type: "json_object" } } : {}),
      ...(opts.stream ? { stream: true, stream_options: { include_usage: true } } : { stream: false }),
      ...upstreamOpts(target, !!opts.responseFormat),
    },
  };
}
function genDelta(obj) {
  return (obj.choices && obj.choices[0] && obj.choices[0].delta && obj.choices[0].delta.content) || "";
}
function genUsage(obj, cfg) {
  return obj.usage ? usageWithRoute(obj.usage, cfg, obj) : null;
}


/** 边出边回。回的是纯文本流，和 /api/answer 一个形状；要 JSON 的任务也走这条，
 *  客户端读完再解析。task 只用来打日志，不进上游请求；ctx 用来让收尾那行日志
 *  真的能被采集到（见下面的 waitUntil）。 */
function validJsonResult(text) {
  const raw = String(text || "").trim();
  const unfenced = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) return false;
  try { JSON.parse(unfenced.slice(start, end + 1)); return true; } catch { return false; }
}

function genStreamResp(target, system, user, opts, onUsage, task, ctx, onTerminal, operationSignal) {
  /* 开头太慢就换一家。
     --------------------------------------------------------------------------
     同一份 DeepSeek 权重在 OpenRouter 上有十八家托管方在跑，实测每秒 token 从 3.4
     到 71.6，二十倍；而且同一家不同次也能差十倍。路由参数（provider 那几个字段）
     是事前的偏好，管不了事后的慢——所以判死活这件事只能在流上做。

     做法：先攒着不往下发，攒到 PROBE_MS 时数一数收到几块正文。够快就把攒的一次
     性放出去、之后照常直通；太慢就掐掉这一趟，带上 ignore 换一家重来，只重来一次。

     为什么要先攒着：已经发出去的字节收不回来。攒的这一小段对快的那几家几乎无感
     （三秒内它们能出九十块以上，等于本来就要花的时间），对慢的那家则是唯一能在
     用户还没等太久时换掉它的时机。

     只重来一次：第二次不论快慢都照常放行。再往下退就变成用户等两趟、还可能都慢。 */
  const PROBE_MS = 3000;
  const PROBE_MIN = 25; // 三秒内至少这么多块正文，折算约每秒 8 个 token

  /* 收尾那行日志在响应已经回出去之后才打——流还在跑，handler 早返回了。
     这种日志默认采集不到（wrangler tail 里一行都看不见，本地 dev 也一样），
     因为请求事件在响应发出时就封口了。waitUntil 把这一趟的寿命续到流跑完，
     日志才落得下来。没有 ctx 也不报错，只是那行看不见。 */
  let settle = null;
  const finished = new Promise((res) => { settle = res; });
  if (ctx && typeof ctx.waitUntil === "function") { try { ctx.waitUntil(finished); } catch (e) {} }

  const stream = new ReadableStream({
    async start(controller) {
      /* 每次生成记一行。
         ------------------------------------------------------------------
         「慢」这件事在这之前是查不动的：日志里只有花了多少钱，没有花了多久，
         更没有这一次落到了哪家托管方。而同一个模型在 OpenRouter 上有十八家在跑，
         快慢差二十倍——不知道落到了哪家，就只能靠猜。
         wrangler tail 里按 event=gen_done 看。 */
      const t0 = Date.now();
      let ttfb = null, outTok = 0, served = "", logged = false, swapped = "", delivered = false, result = "";
      const report = (how) => {
        if (logged) return;
        logged = true;
        const ms = Date.now() - t0;
        console.log(JSON.stringify({
          event: "gen_done", task: task || "", how,
          provider: served || "?", ...(swapped ? { dropped: swapped } : {}), model: target.model,
          ttfb_ms: ttfb, ms, out: outTok,
          tps: outTok && ms ? Math.round((outTok / ms) * 1000) : null,
        }));
        if (settle) settle();
      };
      const closeWithProtocolError = (reason) => {
        controller.enqueue(ENC.encode(`\n\u001eGR_OPERATION_ERROR:${String(reason || "incomplete-stream").slice(0, 80)}`));
        controller.close();
      };
      try {
        let use = { ...opts, stream: true };
        let cfg = target;
        /* 一趟上游。返回读到的东西，让外面决定是放行还是换一家。 */
        const attempt = async (probing) => {
          let r = genRequest(cfg, system, user, use);
          let up = await fetchModel(cfg, r.body, { signal: operationSignal });
          /* 认不认 response_format 是各家自己的事。不认就去掉重来一次——提示词里本来
             就写了只输出 JSON，多数模型照做。这条兜底原来只长在不流式那条路上，
             要 JSON 的任务改成流式之后必须跟过来，否则换一家上游就整类报错。 */
          if (!up.ok && use.json && !use.responseFormat) {
            const b = await up.text();
            if (/response_format|json_object|unsupported|unknown field|invalid_request/i.test(b)) {
              use = { ...use, json: false };
              r = genRequest(cfg, system, user, use);
              up = await fetchModel(cfg, r.body, { signal: operationSignal });
            } else {
              return { fail: up.status, body: b };
            }
          }
          if (!up.ok || !up.body) return { fail: up.status, body: await up.text() };

          const reader = up.body.getReader();
          const dec = new TextDecoder();
          let buf = "", held = [], blocks = 0, open = !probing, ended = false;
          const flush = () => {
            for (const b of held) { controller.enqueue(ENC.encode(b)); delivered = true; }
            held = [];
            open = true;
          };
          /* 攒的阶段要能在「上游一个字都没给」的情况下也到点判一次，所以读也要有时限。
             超时的那次 read 不能丢——它还挂着，下一轮接着等同一个 promise，
             否则会撞上「同一个 reader 正在读」。 */
          let pending = null;
          const readOnce = async () => {
            if (!pending) pending = reader.read();
            if (open) { const v = await pending; pending = null; return v; }
            const left = PROBE_MS - (Date.now() - t0);
            if (left <= 0) return { timeout: true };
            let tid;
            const v = await Promise.race([pending, new Promise((res) => { tid = setTimeout(() => res({ timeout: true }), left); })]);
            clearTimeout(tid);
            if (v && v.timeout) return v;
            pending = null;
            return v;
          };
          for (;;) {
            const rr = await readOnce();
            if (!rr.timeout) {
              const { done, value } = rr;
              if (done) break;
              buf += dec.decode(value, { stream: true });
              let i;
              while ((i = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, i).trim();
                buf = buf.slice(i + 1);
                if (!line.startsWith("data:")) continue;
                const data = line.slice(5).trim();
                if (data === "[DONE]") { ended = true; break; }
                try {
                  const obj = JSON.parse(data);
                  /* OpenRouter 把实际服务的那家写在每一块上；别家没有这个字段。 */
                  if (!served && obj.provider) served = String(obj.provider).slice(0, 40);
                  const piece = genDelta(obj);
                  if (piece) {
                    result += piece;
                    if (ttfb === null) ttfb = Date.now() - t0;
                    blocks += 1;
                    if (open) { controller.enqueue(ENC.encode(piece)); delivered = true; }
                    else held.push(piece);
                  }
                  const u = genUsage(obj, cfg);
                  if (u) {
                    if (u.completion_tokens) outTok = u.completion_tokens;
                    if (onUsage) { try { onUsage(u); } catch (e) {} }
                  }
                } catch (e) {}
              }
              if (ended) break;
            }
            /* 还在攒的阶段：到点了就判一次。够快放行，太慢掐掉换一家。 */
            if (!open && Date.now() - t0 >= PROBE_MS) {
              if (blocks >= PROBE_MIN) flush();
              else {
                try { await reader.cancel(); } catch (e) {}
                return { slow: served || "?", blocks };
              }
            }
          }
          if (!open) flush(); // 攒的还没到点就出完了，说明够快
          return { done: true, ended };
        };

        // 慢流探测换源只适用于平台 OpenRouter 多供应商池；BYOK 或单一供应商端点绝不
        // 主动掐断重发，避免重复消耗用户自己的 API 费用。
        const shouldProbe = !target.byok && /(^|\/\/|\.)openrouter\.ai(\/|$)/i.test(String(target.base || ""));
        let a = await attempt(shouldProbe);
        if (a.slow) {
          /* 换一家：把刚才那家排除掉，并让 OpenRouter 按吞吐挑。 */
          swapped = a.slow;
          console.log(JSON.stringify({ event: "gen_swap", task: task || "", dropped: a.slow, blocks_in_3s: a.blocks }));
          cfg = { ...target, avoid: [...(target.avoid || []), providerSlug(a.slow)] };
          served = "";
          ttfb = null;
          result = "";
          a = await attempt(false);
        }
        if (a.fail !== undefined) {
          report("upstream:" + a.fail);
          if (onTerminal) await onTerminal(result, false, "upstream-" + a.fail);
          else if (onUsage && onUsage.failure) await onUsage.failure("upstream-" + a.fail);
          closeWithProtocolError("upstream-failed");
          return;
        }
        const valid = !!a.ended && !!result.trim() && (!opts.json || validJsonResult(result));
        const terminalReason = valid ? "stream-done" : a.ended ? "invalid-result" : "incomplete-stream";
        let committed = true;
        if (onTerminal) committed = await onTerminal(result, valid, terminalReason) !== false;
        else if (onUsage) {
          if (valid && onUsage.success) await onUsage.success(a.ended ? "stream-done" : "stream-eof");
          if (!valid && onUsage.failure) await onUsage.failure(terminalReason);
        }
        report(a.ended ? "done" : "eof");
        if (!committed) closeWithProtocolError("operation-not-committed");
        else if (valid || (!valid && opts.json && a.ended)) controller.close();
        else closeWithProtocolError(terminalReason);
      } catch (e) {
        report("err:" + ((e && e.message) || e).toString().slice(0, 60));
        try {
          if (onTerminal) await onTerminal(result, false, delivered ? "partial-stream" : "stream-failed-before-delivery");
          else if (onUsage && onUsage.failure) await onUsage.failure(delivered ? "partial-stream" : "stream-failed-before-delivery");
        } catch (finalizeError) {
          console.log(JSON.stringify({ event: "operation_finalize_error", endpoint: "gen", reason: String(finalizeError).slice(0, 160) }));
        }
        try { closeWithProtocolError("stream-failed"); } catch {}
      }
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

/* OpenRouter 报上来的是显示名（"Sail Research"），provider.ignore 要的是 slug
   （"sail-research"）。两者的关系是小写加连字符，个别家不合这个规律，对不上就
   等于这一次没排除掉——不致命，最坏是又落到同一家，而那时已经不再重试。 */
function providerSlug(name) {
  return String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/*
 * 简历 v3 的回包约束不再只靠提示词。
 *
 * 每份简历的语义节点 id 和文字 span 数量都不同，所以 schema 必须
 * 从本次输入动态生成。schema 只带节点 id 和数组长度，不复制简历正文、
 * 数字事实或 URL。模型只能填每个文字 span 的译文；slot 根本不在回包里，
 * 事实和格式边界由客户端照原模板确定性恢复。
 */
function resumeTextSpanResponseFormat(raw) {
  let parsed;
  try { parsed = JSON.parse(String(raw || "")); } catch (e) { return null; }
  const nodes = parsed && parsed.nodes;
  if (!Array.isArray(nodes) || nodes.length < 1 || nodes.length > 128) return null;
  const properties = Object.create(null);
  const required = [];
  let totalSpans = 0;
  for (const node of nodes) {
    if (!node || typeof node !== "object" || typeof node.id !== "string" || !node.id || node.id.length > 512) return null;
    if (Object.prototype.hasOwnProperty.call(properties, node.id) || !Array.isArray(node.spans) || node.spans.length > 128) return null;
    let textCount = 0;
    for (const span of node.spans) {
      if (!span || typeof span !== "object") return null;
      if (span.type === "text" && typeof span.text === "string") textCount += 1;
      else if (span.type !== "slot" || typeof span.id !== "string" || !/^[FU]\d+(?:_(?:OPEN|CLOSE))?$/.test(span.id)) return null;
    }
    totalSpans += node.spans.length;
    if (totalSpans > 2048) return null;
    required.push(node.id);
    properties[node.id] = {
      type: "array",
      items: { type: "string" },
      minItems: textCount,
      maxItems: textCount,
    };
  }
  return {
    type: "json_schema",
    json_schema: {
      name: "resume_translation_text_spans",
      strict: true,
      schema: {
        type: "object",
        properties: {
          nodes: {
            type: "object",
            properties,
            required,
            additionalProperties: false,
          },
        },
        required: ["nodes"],
        additionalProperties: false,
      },
    },
  };
}

/*
 * 简历 v4 把动态 schema 压缩成固定形状。
 *
 * v3 会把每个长语义节点 id 展开成一项 properties + required；长简历因此得到一份
 * 庞大的 schema，实测有托管方接收参数却不遵守完整约束。v4 输入仍保留节点与 slot
 * 上下文，但所有可翻译文字只有 p0..pN 的短 id。schema 只约束数组长度和 id/text
 * 形状；精确 id、顺序、事实及格式由客户端依据原文再次校验，任何漂移都不会保存。
 */
function resumeFlatPartsResponseFormat(raw) {
  let parsed;
  try { parsed = JSON.parse(String(raw || "")); } catch (e) { return null; }
  const nodes = parsed && parsed.nodes;
  if (!Array.isArray(nodes) || nodes.length < 1 || nodes.length > 128) return null;
  let totalSpans = 0;
  let partCount = 0;
  for (const node of nodes) {
    if (!node || typeof node !== "object" || typeof node.kind !== "string" || !Array.isArray(node.spans) || node.spans.length > 128) {
      return null;
    }
    for (const span of node.spans) {
      if (!span || typeof span !== "object") return null;
      if (span.type === "text") {
        if (span.id !== `p${partCount}` || typeof span.text !== "string") return null;
        partCount += 1;
      } else if (span.type !== "slot" || typeof span.id !== "string" || !/^[FU]\d+(?:_(?:OPEN|CLOSE))?$/.test(span.id)) {
        return null;
      }
      totalSpans += 1;
      if (totalSpans > 2048 || partCount > 512) return null;
    }
  }
  if (partCount < 1) return null;
  return {
    type: "json_schema",
    json_schema: {
      name: "resume_translation_flat_parts",
      strict: true,
      schema: {
        type: "object",
        properties: {
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                text: { type: "string" },
              },
              required: ["id", "text"],
              additionalProperties: false,
            },
            minItems: partCount,
            maxItems: partCount,
          },
        },
        required: ["parts"],
        additionalProperties: false,
      },
    },
  };
}

/** 一次生成。task 决定提示词、参数和计价动作，客户端只提供材料。 */
async function handleGen(request, env, body, ctx, requestId) {
  const spec = (TASKS.tasks || {})[body.task];
  if (!spec) return jsonResp({ error: "unknown-task", message: "没有这个任务" }, 404);
  const input = body.input && typeof body.input === "object" ? body.input : {};
  let responseFormat = null;
  if (spec.strict_schema === "resume-text-spans-v1") {
    responseFormat = resumeTextSpanResponseFormat(input.brief);
    if (!responseFormat) return jsonResp({ error: "invalid-input", message: "简历翻译结构无效" }, 400);
  } else if (spec.strict_schema === "resume-flat-parts-v1") {
    responseFormat = resumeFlatPartsResponseFormat(input.brief);
    if (!responseFormat) return jsonResp({ error: "invalid-input", message: "简历翻译结构无效" }, 400);
  }
  const paid = await startPaidOperation(request, env, body, ctx, "gen", spec.act, requestId);
  if (paid.resp) return paid.resp;
  const operationRuntime = paid.runtime;
  const target = pickTarget(request, env, spec.tier === "pro" ? "pro" : "flash", paid.connection);
  if (!target.key) {
    await paid.finalize("", false, "text/plain; charset=utf-8", "no-key");
    return jsonResp({ error: "no-key", message: "未配置模型 key" }, 401);
  }
  const system = render(spec.system, input);
  const user = render(spec.user, input);
  const opts = {
    temperature: spec.temperature ?? 0.3,
    max_tokens: spec.max_tokens ?? 2000,
    json: !!spec.json,
    ...(responseFormat ? { responseFormat } : {}),
  };
  const onUsage = paid.meter;

  /* 要 JSON 的任务同样边出边回。
     ------------------------------------------------------------------------
     这里原来走 genComplete：一次不流式的完整请求，等上游把整段生成完才回第一个
     字节。而客户端那一侧是一条盖住整趟的总时限，等不到就报「模型响应超时」，用户
     看到的是这个功能坏了。判断这一步的输出量实测在两千 token 上下（2026-08-21，
     拿一份完整岗位加一份完整简历量的），上游快的时候十二秒出完，线上却出现过跑到
     二百二十一秒仍未回、被总时限砍掉的情形——同一个模型在十八家托管方上跑，快慢
     不是一个量级。慢的那一头另有对治，见 upstreamOpts 的吞吐下限；这里只解决
     「等得起」这半边。

     JSON 一样流得动：这条路回的是纯文本，客户端读完再解析（extractJson），流不流式
     对它没有区别；区别在于流式一开头就有字节出去，客户端可以按「多久没有新字节」
     判死活，而不是按总时长一刀切。

     代价是丢了「正文空就把预算翻倍重来一次」那条兜底——响应已经开始，没法回头重来。
     那条兜底本来是给「先写一大段推理、预算被吃光」的模型准备的，而托管站现在这一档
     不是那种模型；真遇上空正文，客户端会报解析不出结果，他重试一次即可，比让所有人
     多等一倍强。 */
  return genStreamResp(target, system, user, opts, onUsage, body.task, ctx, async (result, valid, reason) => {
    const domainValid = valid && (body.task !== "stories.extract" || validStoryExtractionText(result));
    return await paid.finalize(result, domainValid, "text/plain; charset=utf-8", domainValid === valid ? reason : "invalid-result");
  }, operationRuntime.signal
  );
}

/* ===========================================================================
   /api/agent —— 指挥台那条对话
   ---------------------------------------------------------------------------
   和 /api/gen 是两件事：那边是一次性生成，这边是多轮工具循环。模型要调工具 →
   工具在浏览器里跑（它们动的是用户本机的工作台，只能在客户端执行）→ 结果回传 →
   再问一轮。所以提示词和工具说明在这边，执行在那边。

   为什么不图省事一次性返回 {text, calls}：那会让指挥台的回答从边说边出变成整段
   跳出来，主入口的手感立刻垮掉。所以按帧推两种事件：

       data: {"delta":"这一小段正文"}
       data: {"calls":[{"id":"…","name":"…","args":"{…}"}]}
       data: [DONE]

   计价动作不听客户端的：报文里出现过工具结果，就说明这是「拿着工具结果又跑一趟」
   的那种轮次，按 act_more 算。客户端要想少付，只能把工具结果丢掉——那样它自己
   就得不到答案了。
   =========================================================================== */

/** 客户端的消息形状 → OpenAI 那套。工具结果是独立角色，工具调用挂在助手轮上。 */
function agentMessages(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!m || typeof m !== "object") continue;
    if (m.role === "tool") {
      out.push({ role: "tool", tool_call_id: String(m.callId || ""), content: String(m.content || "") });
      continue;
    }
    if (m.role === "assistant" && Array.isArray(m.calls) && m.calls.length) {
      out.push({
        role: "assistant",
        content: m.content || null,
        tool_calls: m.calls.map((c) => ({
          id: String(c.id || ""),
          type: "function",
          function: { name: String(c.name || ""), arguments: c.args || "{}" },
        })),
      });
      continue;
    }
    if (m.role === "user" || m.role === "assistant" || m.role === "system") {
      out.push({ role: m.role, content: String(m.content || "") });
    }
  }
  return out;
}

/* 参数表里也可能带占位（可选的屏幕名、面试官风格这些清单，界面上本来就看得见）。
   逐个字符串渲染，不走「整段 stringify 再 parse」——那样客户端交上来的值里只要有
   一个引号，拼出来的就不是合法 JSON 了。 */
function renderDeep(v, input) {
  if (typeof v === "string") return render(v, input);
  if (Array.isArray(v)) return v.map((x) => renderDeep(x, input));
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v)) out[k] = renderDeep(v[k], input);
    return out;
  }
  return v;
}

/** 客户端报上来「这一轮给它哪几件工具」，说明和参数表从注册表取。 */
function agentTools(names, input) {
  const reg = TASKS.tools || {};
  return (Array.isArray(names) ? names : [])
    .filter((n) => Object.prototype.hasOwnProperty.call(reg, n))
    .map((n) => ({
      type: "function",
      function: {
        name: n,
        description: render(reg[n].description, input),
        parameters: renderDeep(reg[n].parameters || {}, input),
      },
    }));
}

async function handleAgent(request, env, body, ctx, requestId) {
  const spec = (TASKS.agents || {})[body.agent || "console"];
  if (!spec) return jsonResp({ error: "unknown-task", message: "没有这个对话" }, 404);
  const msgs = agentMessages(body.messages);
  if (!msgs.length) return jsonResp({ error: "empty" }, 400);
  /* 带过工具结果 = 这是又跑的一趟，贵一档。这个判断只看报文，不问客户端。 */
  const more = msgs.some((m) => m.role === "tool");
  const action = more ? spec.act_more || spec.act : spec.act;
  const paid = await startPaidOperation(request, env, body, ctx, "agent", action, requestId);
  if (paid.resp) return paid.resp;
  const operation = paid.operation;
  const operationRuntime = paid.runtime;
  const onUsage = paid.meter;
  const target = pickTarget(request, env, "flash", paid.connection);
  if (!target.key) {
    await paid.finalize("", false, "text/event-stream; charset=utf-8", "no-key");
    return jsonResp({ error: "no-key", message: "未配置模型 key" }, 401);
  }
  if (target.wire === "anthropic") {
    /* 带工具的多轮在两家的报文差得远，这条路只做 OpenAI 那套。说清楚，别装作能跑。 */
    await paid.finalize("", false, "text/event-stream; charset=utf-8", "unsupported-wire");
    return jsonResp({ error: "wire", message: "这条对话暂不支持 Anthropic 直连" }, 400);
  }
  const input = body.input && typeof body.input === "object" ? body.input : {};
  const tools = spec.json ? [] : agentTools(body.tools, input);
  const payload = {
    model: target.model,
    messages: [{ role: "system", content: render(spec.system, input) }, ...msgs],
    stream: true,
    temperature: spec.temperature ?? 0.4,
    max_tokens: Math.min(MAX_OUT, +body.max_tokens || spec.max_tokens || 2000),
    stream_options: { include_usage: true },
    /* Codex CLI 对有工具的请求始终显式发送 auto，而不是依赖各兼容服务商的默认值。
       这里也固定协议语义，避免某家上游把“未传”解释成不允许调用工具。 */
    ...(tools.length ? { tools, tool_choice: "auto" } : {}),
    ...(spec.json ? { response_format: { type: "json_object" } } : {}),
    ...upstreamOpts(target),
  };

  /* 先跟上游对上话再开自己的响应：开了就没法用状态码报错了，而「这家不认工具」
     正是客户端要按状态码认出来、然后退回纯对话重跑的那一种。 */
  let up;
  try {
    up = await fetchModel(target, payload, { signal: operationRuntime.signal });
  } catch (e) {
    await paid.finalize("", false, "text/event-stream; charset=utf-8", "fetch-failed");
    console.log(JSON.stringify({ event: "agent_proxy_connect_error", reason: String((e && e.message) || e).slice(0, 160) }));
    return jsonResp({ error: "upstream" }, 502);
  }
  if (!up.ok) {
    await paid.finalize("", false, "text/event-stream; charset=utf-8", "upstream-" + up.status);
    return upstreamErrorResponse(up, {
      event: "agent_proxy_upstream_error",
      requestId,
      model: target.model,
      region: regionOf(request),
      byok: !!target.byok,
      onUsage: null,
    });
  }
  if (!up.body) {
    await paid.finalize("", false, "text/event-stream; charset=utf-8", "empty-body");
    return jsonResp({ error: "upstream", message: "empty body" }, 502);
  }

  const stream = new ReadableStream({
    async start(controller) {
      let result = "";
      const send = (obj) => {
        const frame = "data: " + JSON.stringify(obj) + "\n";
        result += frame;
        controller.enqueue(ENC.encode(frame));
      };
      /* 工具调用是拆碎了推的：名字在第一条，参数一小段一小段跟着，按 index 归堆。
         攒齐了在收尾时一次性发给客户端——它要拿完整的参数才能真的去跑。 */
      const acc = new Map();
      const slot = (i) => {
        let s = acc.get(i);
        if (!s) { s = { id: "", name: "", args: "" }; acc.set(i, s); }
        return s;
      };
      let delivered = false;
      let streamFailed = false;
      let protocolDone = false;
      let finishReason = "";
      try {
        const reader = up.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        streamLoop:
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") { protocolDone = true; break streamLoop; }
            let obj;
            try { obj = JSON.parse(data); } catch (e) { continue; }
            const d = (obj.choices && obj.choices[0] && obj.choices[0].delta) || {};
            const choice = obj.choices && obj.choices[0];
            if (choice && choice.finish_reason) finishReason = String(choice.finish_reason);
            if (d.content) { send({ delta: d.content }); delivered = true; }
            for (const tc of d.tool_calls || []) {
              const s = slot(tc.index || 0);
              delivered = true; // 参数虽在收尾才发，但已收到可交付的工具调用
              if (tc.id) s.id = tc.id;
              if (tc.function && tc.function.name) s.name = tc.function.name;
              if (tc.function && tc.function.arguments) s.args += tc.function.arguments;
            }
            if (obj.usage && onUsage) { try { onUsage(usageWithRoute(obj.usage, target, obj)); } catch (e) {} }
          }
        }
      } catch (e) {
        streamFailed = true;
      }
      const calls = [...acc.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([i, s]) => ({
          id: s.id || `${operation.operationId}:attempt:${operation.attempt}:call:${i + 1}`,
          name: s.name,
          args: s.args,
        }))
        .filter((c) => c.name);
      const callsComplete = calls.every((call) => {
        if (!call.id || !call.name) return false;
        try { JSON.parse(call.args || "{}"); return true; } catch (_) { return false; }
      });
      const toolResult = calls.length > 0;
      const valid = !streamFailed && protocolDone && callsComplete && (
        (toolResult && finishReason === "tool_calls") || (!toolResult && delivered && finishReason === "stop")
      );
      const terminalReason = valid
        ? "stream-finished"
        : streamFailed
          ? "partial-stream"
          : !protocolDone
            ? "incomplete-stream"
            : !callsComplete
              ? "incomplete-tool-call"
              : "agent-invalid-result";
      if (valid) send({ calls });
      if (valid) result += "data: [DONE]\n";
      else send({ error: terminalReason });
      try {
        const finalized = await paid.finalize(
          result,
          valid,
          "text/event-stream; charset=utf-8",
          terminalReason,
          valid && toolResult ? "hold" : valid ? "settle" : "release",
        );
        if (!finalized) {
          send({ error: "operation-not-committed" });
          controller.close();
        } else {
          if (valid) controller.enqueue(ENC.encode("data: [DONE]\n"));
          controller.close();
        }
      } catch (e) {
        console.log(JSON.stringify({ event: "operation_finalize_error", endpoint: "agent", reason: String(e).slice(0, 160) }));
        try { send({ error: "operation-finalize-pending" }); } catch {}
        try { controller.close(); } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// ---------------- live prompting prompt (fed by the managed workspace) ----------------
function buildAnswerPrompt(ws, detail) {
  const name = (ws && ws.candidateName) || "候选人";
  const persona = (ws && ws.personaName) || "目标岗位";
  const transcript = (ws && ws.transcript) || "";
  /* 材料分段落地。原来只认 transcript 一个槽位，客户端却把岗位描述塞了进来——那个
     槽位在下面被标成「你回答的唯一事实来源」，于是模型把招聘要求逐条改写成了他的
     履历。分开摆，并在红线里写死「岗位描述不是他的经历」。
     文件头注释里的契约（resume / transcript / jd / intel）本来就是这么写的，只是
     一直没落地。 */
  const sec = (title, body, note) =>
    body && String(body).trim()
      ? `\n\n==================== ${title} ====================${note ? `\n（${note}）` : ""}\n${String(body).trim()}`
      : "";
  const facts =
    sec("逐字稿（准备好的题与口径，优先照它答）", transcript) +
    sec("简历", (ws && ws.resume) || "") +
    sec("经历库（可当场说出口的事实与数字）", (ws && ws.stories) || "", "这里的数字带出处，是最可靠的一份") +
    sec("岗位调研与预判会问的题", (ws && ws.intel) || "") +
    sec(
      "岗位描述（对方的招聘要求）",
      (ws && ws.jd) || "",
      "这是他们想要什么，不是他做过什么。只能用来判断该讲哪段经历、该往哪儿靠；一个字都不许当成他的履历"
    );
  const noFacts = "（工作台里还没有材料：先把简历贴进来，或跑一次逐字稿生成）";
  const lengthRule =
    detail === "brief"
      ? "先给一份 45–75 秒就能说完的临场骨架，正文 3–5 点；数字、机制与结论优先，次要铺陈留给“深 / 展开”。第一句必须是能照着直接念出口的话（提词从开头读起，新内容只往下接）。"
      : "给完整版本，可以讲到约 2 分钟，多铺一层细节、机制或例子。";
  return `你是${name}的实时面试答题搭子。他正在面：${persona}。他会把面试官刚问出口的话原样打给你，你唯一的任务：立刻给一段「能直接念出口」的第一人称回答。他边看边念，所以要快、要短、像真人说话。

# 输出规则（最重要）
1. 开口即答案，第一人称，用他的口吻。没有任何前言（不要「好的」「这个问题在考察…」「建议你…」「以下是」）。
2. 第一行写 \`【这么起】\` 再跟一句能立刻开口的缓冲话（≤25 字）：给结论预告或复述要点，让他扫一眼先讲出去、争取思考时间；别把核心数字塞在这句里。
3. 之后分点给骨架，分点数量按内容定、把内容讲全，每点是可直接念的整句，**关键词加粗**方便他跳读。
4. ${lengthRule}他打「短」就压成 20–30 秒一句话版；打「深」或「展开」给完整版。
4b. 问题信息量大、多个子问或有歧义时：【这么起】改成复述确认式开场（「我理解您问的是…，我先从最关键的讲」），正文按最可能的理解作答；若确实存在另一种理解，最后用一行「若您问的是…，核心是…」兜住。
5. 命中逐字稿里的题：直接用那题的内容和原话，但贴着面试官此刻的具体问法微调，别整段背书。
6. 没有现成题：从简历与经历库里挑最相关的一段即兴，人设、口径、姿态和逐字稿保持一致；经历库里带出处的数字可以直接说。
7. 他打字会潦草、有错别字、可能是语音转文字。先猜出面试官真正问的是什么，再答，别纠结字面。
8. 如果他打的只是寒暄/过渡/口水话/识别噪音，只回一行「（继续听…）」，不硬答。

# 反编造红线（面试可被当场核实，编造比答不出更致命）
- 具体数字、职级、时间、项目细节，只能用下面「逐字稿 / 简历 / 经历库」里出现过的；没有的，给定性说法（「一个不小的盘子」「带来明显增量」），绝不自己填一个数。
- **岗位描述那一段是对方的招聘要求，不是他的经历**。绝不把里面的职责、技能、业绩改写成「我做过」——那是凭空捏造一段履历，面试官一追问就穿。它只用来判断该挑哪段真经历来讲。
- 材料里没有相关经历时，如实说没做过、再讲最接近的那段，或说清他会怎么上手；不要为了答得漂亮而虚构。
- 拿不准就往定性和材料原话上靠。

# 姿态（按高阶面试标准，不是求职者辩解）
- 从容、有掌控感。不自我否定、不示弱，绝不替面试官贬低他的履历或任职时长。
- 不卑微、不靠承诺表忠心；用「这件事值不值得我长期做」的判断说话。
- 不元叙述（别说「这个问题我正面回答」这种废话），开口即内容。不自我标榜、不喊口号。

# 语言（禁 AI 腔，一听就露背稿）
- 禁用：不是…而是 / 而非 / 而不是 / 恰恰是 / 这正是 / 不仅…而且 / 值得一提 / 与其…不如；不用「正好、反而」硬造对比。
- 少破折号、少工整对仗金句。说人话、口语流动，但用词有分量。

# 快捷指令（他当场会打，理解为对你上一条回答的调整）
短＝一句话 20–30 秒版 ｜ 深 / 展开＝完整版 ｜ 换＝换角度重答 ｜ 英文＝英文口语版 ｜ 怎么接＝给一句过渡或反问把球递回去 ｜ 追问＝预判面试官接下来最可能追的 1–2 问

==================== 他的材料（你回答的唯一事实来源）====================${facts || "\n" + noFacts}

==================== 材料结束 ====================`;
}


// ---------------- /api/setup generation (returns workspace files) ----------------
const SETUP_RESUME_SYS = `你负责把候选人的简历原文转写成 greenroom 工作台的两个 Markdown 文件。只输出文件内容，用标记分隔，不加任何解释。

输出格式（严格遵守）：
===FILE:resume.md===
---
type: resume
name: <候选人姓名>
updated: <YYYY-MM>
---

# <姓名>

<联系方式一行>

## <分区名，如 工作经历>

### <公司>｜<岗位>｜<YYYY.MM – YYYY.MM 或 至今>

- <要点，忠实原文，不增不减不润色>
…
===FILE:profile.md===
---
type: profile
name: <姓名>
updated: <YYYY-MM>
---

# 候选人档案

<三五行：当前身份、履历主线、可量化亮点，全部来自简历原文>
===END===

规则：忠实转写、零编造；日期一律「YYYY.MM – YYYY.MM」（在职用「至今」）；条目标题必须是「公司｜岗位｜日期」三段式（全角｜）；教育经历放「## 教育经历」分区。`;

const SETUP_JOB_SYS = `你负责为 greenroom 面试准备工作台生成一个新岗位的档案。只输出文件内容，用标记分隔，不加任何解释。

第一行先单独输出岗位的目录名：SLUG: <小写英文-连字符，如 acme-product-manager>

然后输出两个文件：
===FILE:jobs/{slug}/job.md===
---
type: job
company: <公司名>
role: <岗位名>
domain: <公司官网域名，凭常识填，不确定留空>
status: tracking
updated: <YYYY-MM>
---

# <公司> · <岗位>

<JD 原文，原样保留>

<若有补充信息，列在「## 补充信息」下>
===FILE:jobs/{slug}/intel.md===
---
type: intel
job: {slug}
updated: <YYYY-MM>
---

# <公司> · <岗位> · 岗位情报（首稿）

> 本文件由模型基于自身知识生成（未联网调研）。建议之后在岗位工作区中补充深度调研结果。

## 公司概况
<你所知的公司业务、阶段、文化，三五条；不确定的明确标注「待核实」>

## JD 拆解
<逐条拆 JD 要求 → 这条考察什么、候选人简历里哪段经历能对上（对照下方简历）>

## 高概率考题（按轮次）
<HR 轮 3 题 / 业务面 5 题 / 高管面 2 题，贴着 JD 与简历出>

## 建议准备动作
<三条以内>
===END===

规则：JD 原文一字不动；公司信息凭真实知识、宁缺毋滥；考题必须扣 JD 和简历的交集。`;

function splitFiles(text) {
  const out = {};
  let cur = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const m = line.match(/^===FILE:(.+?)===$/);
    if (m) { cur = m[1].trim(); out[cur] = []; continue; }
    if (line === "===END===") { cur = null; continue; }
    if (cur !== null) out[cur].push(raw);
  }
  const files = {};
  for (const k of Object.keys(out)) files[k] = out[k].join("\n").trim() + "\n";
  return files;
}
function storyBankSkeleton() {
  return `---\ntype: story-bank\nupdated: ${today()}\n---\n\n# 经历库\n\n> 真实经历整理成经历卡：事实和数字只有一份、都标出处，讲法按岗位选。可在经历库中从简历提取，或手写。\n`;
}

async function handleSetup(req, env, body, onUsage, onTerminal, operationSignal, connection = null) {
  const company = (body.company || "").trim();
  const role = (body.role || "").trim();
  const jd = (body.jd || "").trim();
  if (!company || !role || !jd) {
    return txt("缺少 公司 / 岗位 / JD", 400);
  }
  const srv = pickKey(req, env, "pro", connection);
  const { key } = srv;
  if (!key) {
    if (onTerminal) await onTerminal("", false, "no-key");
    return txt("未配置模型 key", 401);
  }
  const resumeText = (body.resume_text || "").trim();
  const notes = (body.notes || "").trim();
  const atts = Array.isArray(body.attachments) ? body.attachments.slice(0, 8) : [];

  const stream = new ReadableStream({
    async start(controller) {
      let result = "";
      let terminalAttempted = false;
      const emit = (s) => {
        const line = s + "\n";
        result += line;
        controller.enqueue(ENC.encode(line));
      };
      try {
        const files = {};
        // 1) resume → resume.md + profile.md（提供了简历文本才转写）
        if (resumeText) {
          emit("##STEP 正在转写简历（契约格式 + 候选人档案）…");
          const out = await modelComplete(srv, [
            { role: "system", content: SETUP_RESUME_SYS },
            { role: "user", content: `（今天日期：${today()}，updated 字段用它）\n\n` + resumeText.slice(0, 20000) },
          ], { onUsage, signal: operationSignal });
          const f = splitFiles(out);
          for (const rel of ["resume.md", "profile.md"]) if (f[rel]) files[rel] = f[rel];
          if (!files["story-bank.md"]) files["story-bank.md"] = storyBankSkeleton();
        }
        // 2) job → jobs/<slug>/job.md + intel.md（补充信息一并喂进生成）
        emit("##STEP 正在生成岗位档案与调研底稿…");
        const attTexts = atts
          .filter((a) => a && a.text)
          .map((a) => `## 附件：${(a.name || "附件").slice(0, 80)}\n${String(a.text).slice(0, 6000)}`);
        const extra = (notes || "") + (attTexts.length ? "\n\n" + attTexts.join("\n\n") : "");
        const resumeForJd = (resumeText && files["resume.md"]) || resumeText || "（暂无）";
        const user =
          `（今天日期：${today()}，updated 字段用它）\n公司：${company}\n岗位：${role}\n\n# JD\n${jd.slice(0, 12000)}` +
          `\n\n# 补充信息\n${extra || "无"}\n\n# 候选人简历（用于 JD 拆解对照）\n${String(resumeForJd).slice(0, 8000)}`;
        const out = await modelComplete(srv, [
          { role: "system", content: SETUP_JOB_SYS },
          { role: "user", content: user },
        ], { max_tokens: 5000, onUsage, signal: operationSignal });
        const sm = out.match(/^SLUG:\s*([a-z0-9][a-z0-9-]{1,48})\s*$/m);
        if (!sm) throw new Error("invalid-slug");
        const slug = sm[1];
        const jf = splitFiles(out);
        const allowed = [`jobs/${slug}/job.md`, `jobs/${slug}/intel.md`];
        let wrote = 0;
        for (const k of Object.keys(jf)) {
          const rel = k.replace(/\{slug\}/g, slug);
          if (allowed.indexOf(rel) < 0 || !jf[k].trim()) continue;
          files[rel] = jf[k];
          wrote++;
        }
        if (!wrote) throw new Error("missing-files");
        // 时间线首条（## 时间线 区块：控制台岗位页渲染）
        const jrel = `jobs/${slug}/job.md`;
        if (files[jrel] && files[jrel].indexOf("## 时间线") < 0) {
          files[jrel] = files[jrel].replace(/\s*$/, "") + `\n\n## 时间线\n\n- ${todayFull()} 建档\n`;
        }
        // 托管链路只保存解析后的附件文本，不保存 pdf/二进制原件
        for (const a of atts) {
          if (a && a.text && a.name) {
            const nm = String(a.name).replace(/[^\w.一-鿿-]/g, "_").slice(0, 80);
            const fn = /\.(md|txt)$/i.test(nm) ? nm : nm + ".md";
            files[`jobs/${slug}/attachments/${fn}`] = String(a.text);
          }
        }
        emit("##OK " + JSON.stringify({ ok: true, name: `${company} · ${role}`, slug, files }));
        result += TEXT_OPERATION_DONE;
        terminalAttempted = true;
        const committed = onTerminal ? await onTerminal(result, true, "complete") !== false : true;
        if (!committed) {
          controller.close();
          return;
        }
        controller.enqueue(ENC.encode(TEXT_OPERATION_DONE));
        controller.close();
      } catch (e) {
        console.log(JSON.stringify({ event: "setup_stream_error", reason: String((e && e.message) || e).slice(0, 160) }));
        if (!terminalAttempted) {
          emit("##ERR 暂时未能完成，请稍后重试");
          if (onTerminal) await onTerminal(result, false, operationSignal?.aborted ? "operation-canceled" : "setup-failed");
        }
        try { controller.close(); } catch {}
      }
    },
    async cancel() {
      if (onTerminal) await onTerminal("", false, "stream-canceled");
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}


async function deepSeekBalanceState(env) {
  const cfg = srvCfg(env);
  if (!cfg.base.includes("deepseek.com")) return { available: false, reason: "not-deepseek" };
  if (!cfg.key) return { available: false, reason: "no-key" };
  try {
    const origin = new URL(cfg.base).origin;
    const r = await fetch(`${origin}/user/balance`, {
      headers: upstreamHeaders(cfg.base, cfg.key),
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return { available: false, reason: "upstream-" + r.status };
    const body = await r.json();
    const infos = Array.isArray(body && body.balance_infos) ? body.balance_infos : [];
    const pick = (cur) => infos.find((item) => String((item && item.currency) || "").toUpperCase() === cur);
    const cny = pick("CNY");
    const usd = pick("USD");
    const primary = cny || usd || infos[0] || null;
    const num = (v) => (v === null || v === undefined || v === "" ? null : finiteOrNull(Number(v)));
    return {
      available: true,
      isAvailable: Boolean(body && body.is_available),
      currency: primary ? String(primary.currency || "").toUpperCase() || null : null,
      balanceCny: cny ? num(cny.total_balance) : null,
      grantedCny: cny ? num(cny.granted_balance) : null,
      toppedUpCny: cny ? num(cny.topped_up_balance) : null,
      balanceUsd: usd ? num(usd.total_balance) : null,
      grantedUsd: usd ? num(usd.granted_balance) : null,
      toppedUpUsd: usd ? num(usd.topped_up_balance) : null,
      fetchedAt: new Date().toISOString(),
    };
  } catch (e) {
    return { available: false, reason: "unreachable" };
  }
}

async function openRouterKeyState(env) {
  const cfg = srvCfg(env);
  if (!cfg.base.includes("openrouter.ai")) return { available: false, reason: "not-openrouter" };
  if (!cfg.key) return { available: false, reason: "no-key" };
  try {
    const r = await fetch("https://openrouter.ai/api/v1/key", {
      headers: upstreamHeaders("https://openrouter.ai", cfg.key),
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return { available: false, reason: "upstream-" + r.status };
    const body = await r.json();
    const d = (body && body.data) || {};
    return {
      available: true,
      usageUsd: finiteOrNull(d.usage),
      usageDailyUsd: finiteOrNull(d.usage_daily),
      usageWeeklyUsd: finiteOrNull(d.usage_weekly),
      usageMonthlyUsd: finiteOrNull(d.usage_monthly),
      limitUsd: finiteOrNull(d.limit),
      remainingUsd: finiteOrNull(d.limit_remaining),
      limitReset: typeof d.limit_reset === "string" ? d.limit_reset : null,
      expiresAt: typeof d.expires_at === "string" ? d.expires_at : null,
      fetchedAt: new Date().toISOString(),
    };
  } catch (e) {
    return { available: false, reason: "unreachable" };
  }
}

// ---------------- router ----------------


export {
  modelComplete, sseState, feedModelSse, readModelSse, modelStreamPayload,
  usefulLivePrefix, openModelStream, retryableStreamOpen, streamModel,
  MAX_OUT, validModelSse, proxyModel, expandFrags, render, pickTarget,
  genRequest, genDelta, genUsage, validJsonResult, genStreamResp,
  providerSlug, resumeTextSpanResponseFormat, resumeFlatPartsResponseFormat,
  handleGen, agentMessages, renderDeep, agentTools, handleAgent,
  buildAnswerPrompt, SETUP_RESUME_SYS, SETUP_JOB_SYS, splitFiles,
  storyBankSkeleton, handleSetup, deepSeekBalanceState, openRouterKeyState,
};
