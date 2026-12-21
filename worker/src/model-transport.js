// Business routes speak one message/tool format; provider-specific wire formats
// stop here, including streaming completion and cancellation semantics.
const encoder = new TextEncoder();
const unsupported = () => { throw new Error("unsupported-model-content"); };
const imageUrl = part => typeof part.image_url === "string" ? part.image_url : part.image_url?.url;
const parts = content => typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : content == null ? [] : unsupported();
const functionTool = tool => tool?.type === "function" && tool.function ? tool.function : unsupported();
const finiteTokens = value => Number.isFinite(value) && value >= 0 ? value : 0;

function anthropicContent(content) {
  return parts(content).map(part => {
    if (part.type === "text" && typeof part.text === "string") return { type: "text", text: part.text };
    if (part.type !== "image_url") return unsupported();
    const url = imageUrl(part);
    const data = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url || "");
    if (data) return { type: "image", source: { type: "base64", media_type: data[1], data: data[2] } };
    if (typeof url === "string" && url.startsWith("https://")) return { type: "image", source: { type: "url", url } };
    return unsupported();
  });
}
function anthropicRequest(payload) {
  const system = [], messages = [];
  for (const message of payload.messages || []) {
    if (["system", "developer"].includes(message.role)) { system.push(...anthropicContent(message.content)); continue; }
    let role, content;
    if (message.role === "tool") {
      role = "user"; content = [{ type: "tool_result", tool_use_id: message.tool_call_id, content: typeof message.content === "string" ? message.content : anthropicContent(message.content) }];
    } else {
      if (!["user", "assistant"].includes(message.role)) return unsupported();
      role = message.role; content = anthropicContent(message.content);
      for (const call of message.tool_calls || []) {
        const fn = functionTool(call);
        content.push({ type: "tool_use", id: call.id, name: fn.name, input: JSON.parse(fn.arguments || "{}") });
      }
    }
    if (messages.at(-1)?.role === role) messages.at(-1).content.push(...content);
    else messages.push({ role, content });
  }
  const tools = (payload.tools || []).map(tool => { const fn = functionTool(tool); return { name: fn.name, description: fn.description || "", input_schema: fn.parameters || { type: "object", properties: {} } }; });
  let toolChoice;
  if (payload.tool_choice === "required") toolChoice = { type: "any" };
  else if (payload.tool_choice === "none") toolChoice = { type: "none" };
  else if (payload.tool_choice && typeof payload.tool_choice === "object") toolChoice = { type: "tool", name: functionTool(payload.tool_choice).name };
  else if (tools.length) toolChoice = { type: "auto" };
  const format = payload.response_format;
  if (format?.type === "json_object") system.push({ type: "text", text: "Return one valid JSON object, without Markdown fences or surrounding commentary." });
  return { model: payload.model, messages, ...(system.length ? { system } : {}), stream: !!payload.stream,
    max_tokens: payload.max_completion_tokens || payload.max_tokens || 4096,
    ...(tools.length ? { tools } : {}), ...(toolChoice ? { tool_choice: toolChoice } : {}),
    ...(format?.type === "json_schema" ? { output_config: { format: { type: "json_schema", schema: format.json_schema.schema } } } : {}) };
}
function responsesRequest(payload) {
  const input = [];
  for (const message of payload.messages || []) {
    if (message.role === "tool") { input.push({ type: "function_call_output", call_id: message.tool_call_id, output: typeof message.content === "string" ? message.content : JSON.stringify(message.content) }); continue; }
    const content = parts(message.content).map(part => {
      if (part.type === "text" && typeof part.text === "string") return { type: message.role === "assistant" ? "output_text" : "input_text", text: part.text };
      if (part.type === "image_url" && message.role !== "assistant") return { type: "input_image", image_url: imageUrl(part), detail: part.image_url?.detail || "auto" };
      return unsupported();
    });
    if (content.length) input.push({ role: message.role, content });
    for (const call of message.tool_calls || []) { const fn = functionTool(call); input.push({ type: "function_call", call_id: call.id, name: fn.name, arguments: fn.arguments || "{}" }); }
  }
  const tools = (payload.tools || []).map(tool => ({ type: "function", ...functionTool(tool), strict: false }));
  const choice = typeof payload.tool_choice === "object" ? { type: "function", name: functionTool(payload.tool_choice).name } : payload.tool_choice;
  const format = payload.response_format?.type === "json_schema" ? { type: "json_schema", ...payload.response_format.json_schema } : payload.response_format;
  return { model: payload.model, input, stream: !!payload.stream, store: false,
    max_output_tokens: payload.max_completion_tokens || payload.max_tokens || 4096,
    ...(tools.length ? { tools } : {}), ...(choice ? { tool_choice: choice } : {}), ...(format ? { text: { format } } : {}) };
}
export function modelRequest(cfg, payload) {
  const base = cfg.base.replace(/\/+$/, "");
  const protocol = cfg.protocol || "chat_completions";
  let body = payload;
  const headers = { "Content-Type": "application/json" };
  if (protocol === "messages") {
    headers["x-api-key"] = cfg.key; headers["anthropic-version"] = "2023-06-01";
    body = anthropicRequest(payload);
  } else {
    headers.Authorization = `Bearer ${cfg.key}`;
    if (protocol === "responses") body = responsesRequest(payload);
    else if (protocol !== "chat_completions") return unsupported();
  }
  if (new URL(base).hostname === "openrouter.ai") { headers["HTTP-Referer"] = "https://greenroom.ungetsu.net"; headers["X-Title"] = "greenroom"; }
  return { url: base + (protocol === "messages" ? "/messages" : protocol === "responses" ? "/responses" : "/chat/completions"), headers, body };
}
export async function boundedModelJson(response, limit = 8 * 1024 * 1024) {
  if (!response.body) throw new Error("empty-model-response");
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error("model-response-too-large"); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder().decode(bytes));
  } finally { reader.releaseLock(); }
}
const anthUsage = usage => ({ prompt_tokens: finiteTokens(usage?.input_tokens) + finiteTokens(usage?.cache_creation_input_tokens) + finiteTokens(usage?.cache_read_input_tokens), completion_tokens: finiteTokens(usage?.output_tokens) });
const responseUsage = usage => ({ prompt_tokens: finiteTokens(usage?.input_tokens), completion_tokens: finiteTokens(usage?.output_tokens) });
const anthFinish = reason => reason === "tool_use" ? "tool_calls" : ["end_turn", "stop_sequence"].includes(reason) ? "stop" : reason === "max_tokens" ? "length" : "content_filter";
export function normalizeModelReply(protocol, reply) {
  if (reply?.error) throw new Error("model-error-response");
  let content = "", calls = [], finish, usage;
  if (protocol === "messages") {
    if (reply?.type !== "message" || !Array.isArray(reply.content)) throw new Error("invalid-model-response");
    for (const part of reply.content) {
      if (part.type === "text") content += part.text;
      else if (part.type === "tool_use") calls.push({ id: part.id, type: "function", function: { name: part.name, arguments: JSON.stringify(part.input) } });
    }
    finish = anthFinish(reply.stop_reason); usage = anthUsage(reply.usage);
  } else {
    if (!Array.isArray(reply?.output)) throw new Error("invalid-model-response");
    for (const item of reply.output) {
      if (item.type === "message") for (const part of item.content || []) if (part.type === "output_text") content += part.text;
      if (item.type === "function_call") calls.push({ id: item.call_id, type: "function", function: { name: item.name, arguments: item.arguments } });
    }
    finish = reply.status === "completed" ? calls.length ? "tool_calls" : "stop" : reply.status === "incomplete" ? "length" : "content_filter";
    usage = responseUsage(reply.usage);
  }
  return { id: reply.id, model: reply.model, choices: [{ index: 0, message: { role: "assistant", content, ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: finish }], usage };
}
function normalizedStream(response, protocol) {
  const reader = response.body.getReader(); const decoder = new TextDecoder();
  let buffer = "", bytes = 0, terminal = false, finish = "", model = "", inputTokens = 0;
  const calls = new Map();
  const frame = data => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
  const chunk = (delta, reason = null, usage) => ({ model, choices: [{ index: 0, delta, finish_reason: reason }], ...(usage ? { usage } : {}) });
  return new ReadableStream({
    async pull(controller) {
      try {
        while (!terminal) {
          const boundary = /\r?\n\r?\n/.exec(buffer);
          if (!boundary) {
            const { value, done } = await reader.read();
            if (done) throw new Error("incomplete-model-stream");
            bytes += value.byteLength;
            if (bytes > 16 * 1024 * 1024 || buffer.length > 1024 * 1024) throw new Error("model-stream-too-large");
            buffer += decoder.decode(value, { stream: true }); continue;
          }
          const event = buffer.slice(0, boundary.index); buffer = buffer.slice(boundary.index + boundary[0].length);
          const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
          if (!data) continue;
          const item = JSON.parse(data);
          if (item.type === "error" || item.error || item.type === "response.failed") throw new Error("model-stream-error");
          let output = null;
          if (protocol === "messages") {
            if (item.type === "message_start") { model = item.message?.model || ""; inputTokens = anthUsage(item.message?.usage).prompt_tokens; }
            else if (item.type === "content_block_start" && item.content_block?.type === "tool_use") {
              const block = item.content_block; calls.set(item.index, { id: block.id });
              output = chunk({ tool_calls: [{ index: item.index, id: block.id, type: "function", function: { name: block.name, arguments: Object.keys(block.input || {}).length ? JSON.stringify(block.input) : "" } }] });
            } else if (item.type === "content_block_start" && item.content_block?.type === "text" && item.content_block.text) output = chunk({ content: item.content_block.text });
            else if (item.type === "content_block_delta" && item.delta?.type === "text_delta") output = chunk({ content: item.delta.text });
            else if (item.type === "content_block_delta" && item.delta?.type === "input_json_delta") {
              if (!calls.has(item.index)) throw new Error("model-tool-stream-order");
              output = chunk({ tool_calls: [{ index: item.index, function: { arguments: item.delta.partial_json } }] });
            } else if (item.type === "message_delta") {
              finish = anthFinish(item.delta?.stop_reason);
              output = chunk({}, finish, { prompt_tokens: inputTokens, completion_tokens: finiteTokens(item.usage?.output_tokens) });
            } else if (item.type === "message_stop") { if (!finish) throw new Error("missing-model-finish"); terminal = true; }
          } else {
            if (item.type === "response.created") model = item.response?.model || "";
            else if (item.type === "response.output_text.delta") output = chunk({ content: item.delta });
            else if (item.type === "response.output_item.added" && item.item?.type === "function_call") {
              const call = item.item; calls.set(item.output_index, { id: call.call_id, emitted: false });
              output = chunk({ tool_calls: [{ index: item.output_index, id: call.call_id, type: "function", function: { name: call.name, arguments: "" } }] });
            } else if (item.type === "response.function_call_arguments.delta") {
              const call = calls.get(item.output_index); if (!call) throw new Error("model-tool-stream-order"); call.emitted = true;
              output = chunk({ tool_calls: [{ index: item.output_index, function: { arguments: item.delta } }] });
            } else if (item.type === "response.output_item.done" && item.item?.type === "function_call") {
              const call = calls.get(item.output_index); if (!call) throw new Error("model-tool-stream-order");
              if (!call.emitted) output = chunk({ tool_calls: [{ index: item.output_index, function: { arguments: item.item.arguments || "{}" } }] });
            } else if (item.type === "response.completed" || item.type === "response.incomplete") {
              if (item.type === "response.completed" && item.response?.status !== "completed") throw new Error("invalid-model-finish");
              output = chunk({}, item.type === "response.incomplete" ? "length" : calls.size ? "tool_calls" : "stop", responseUsage(item.response?.usage));
              terminal = true;
            }
          }
          if (output) controller.enqueue(frame(output));
          if (terminal) { controller.enqueue(encoder.encode("data: [DONE]\n\n")); controller.close(); await reader.cancel(); reader.releaseLock(); return; }
          if (output) return;
        }
      } catch (error) { await reader.cancel().catch(() => {}); reader.releaseLock(); controller.error(new Error("invalid-model-stream")); }
    },
    async cancel(reason) { terminal = true; await reader.cancel(reason); reader.releaseLock(); },
  });
}
export async function fetchModel(cfg, payload, { signal } = {}) {
  const request = modelRequest(cfg, payload);
  const response = await fetch(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(request.body), signal, redirect: "manual" });
  if (!response.ok || !cfg.protocol || cfg.protocol === "chat_completions") return response;
  if (!response.body) throw new Error("empty-model-response");
  if (payload.stream) return new Response(normalizedStream(response, cfg.protocol), { headers: { "Content-Type": "text/event-stream" } });
  return Response.json(normalizeModelReply(cfg.protocol, await boundedModelJson(response)));
}
