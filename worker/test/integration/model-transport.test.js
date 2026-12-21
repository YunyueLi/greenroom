import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchModel, modelRequest, normalizeModelReply } from "../../src/model-transport.js";
const config = protocol => ({ base: "https://api.example.com/v1", key: "synthetic-test-key", protocol });
const tool = { type: "function", function: { name: "save_note", parameters: { type: "object", properties: { note: { type: "string" } } } } };
const messages = [
  { role: "system", content: "Be concise." },
  { role: "user", content: [{ type: "text", text: "Read this" }, { type: "image_url", image_url: { url: "data:image/png;base64,YQ==" } }] },
  { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "save_note", arguments: '{"note":"OK"}' } }] },
  { role: "tool", tool_call_id: "call_1", content: '{"saved":true}' },
];
const sse = events => new Response(new ReadableStream({ start(controller) {
  const bytes = new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(""));
  for (let i = 0; i < bytes.length; i += 11) controller.enqueue(bytes.slice(i, i + 11));
  controller.close();
} }));
afterEach(() => vi.restoreAllMocks());
describe("provider wire adapters", () => {
  it("keeps the hosted Chat Completions body and suppresses redirects", async () => {
    const body = { model: "fixture", messages, tools: [tool], stream: false, temperature: 0.3 };
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ choices: [] }));
    const signal = new AbortController().signal;
    await fetchModel(config("chat_completions"), body, { signal });
    expect(fetch.mock.calls[0][0]).toBe("https://api.example.com/v1/chat/completions");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(body);
    expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: "manual", signal });
  });
  it("maps text, vision and tool round trips to Anthropic Messages", () => {
    const result = modelRequest(config("messages"), { model: "fixture", messages, tools: [tool], tool_choice: "auto", max_tokens: 1200 });
    expect(result.url).toBe("https://api.example.com/v1/messages");
    expect(result.headers).toMatchObject({ "x-api-key": "synthetic-test-key", "anthropic-version": "2023-06-01" });
    expect(result.headers).not.toHaveProperty("Authorization");
    expect(result.body.system).toEqual([{ type: "text", text: "Be concise." }]);
    expect(result.body.messages[0].content[1]).toEqual({ type: "image", source: { type: "base64", media_type: "image/png", data: "YQ==" } });
    expect(result.body.messages[1].content[0]).toMatchObject({ type: "tool_use", id: "call_1", input: { note: "OK" } });
    expect(result.body.messages[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "call_1" });
    expect(result.body.tools[0].input_schema).toEqual(tool.function.parameters);
  });
  it("maps tool round trips, images and structured output to Responses", () => {
    const result = modelRequest(config("responses"), { model: "fixture", messages, tools: [tool], response_format: { type: "json_object" } });
    expect(result.url).toBe("https://api.example.com/v1/responses");
    expect(result.body.store).toBe(false);
    expect(result.body.input[1].content[1]).toMatchObject({ type: "input_image", image_url: "data:image/png;base64,YQ==" });
    expect(result.body.input[2]).toMatchObject({ type: "function_call", call_id: "call_1", name: "save_note" });
    expect(result.body.input[3]).toMatchObject({ type: "function_call_output", call_id: "call_1", output: '{"saved":true}' });
    expect(result.body.text.format).toEqual({ type: "json_object" });
  });
  it("normalizes complete JSON replies and marks incomplete replies as incomplete", () => {
    expect(normalizeModelReply("messages", { type: "message", content: [{ type: "text", text: "OK" }], stop_reason: "end_turn", usage: { input_tokens: 2, output_tokens: 1 } })).toMatchObject({ choices: [{ message: { content: "OK" }, finish_reason: "stop" }], usage: { prompt_tokens: 2, completion_tokens: 1 } });
    expect(normalizeModelReply("responses", { output: [{ type: "function_call", call_id: "call_1", name: "save_note", arguments: "{}" }], status: "completed" })).toMatchObject({ choices: [{ finish_reason: "tool_calls" }] });
    expect(normalizeModelReply("responses", { output: [], status: "incomplete" })).toMatchObject({ choices: [{ finish_reason: "length" }] });
    expect(() => normalizeModelReply("messages", { error: { message: "synthetic" } })).toThrow();
  });
  it("normalizes fragmented Anthropic text and tool streaming with final usage", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(sse([
      { type: "message_start", message: { model: "fixture", usage: { input_tokens: 2 } } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "你好" } },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "call_1", name: "save_note", input: {} } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"note":"OK"}' } },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]));
    const text = await (await fetchModel(config("messages"), { messages: [], stream: true })).text();
    expect(text).toContain('"content":"你好"');
    expect(text).toContain('"name":"save_note"');
    expect(text).toContain('"finish_reason":"tool_calls"');
    expect(text).toContain('"prompt_tokens":2,"completion_tokens":5');
    expect(text).toMatch(/data: \[DONE\]\n\n$/);
  });
  it("normalizes Responses function streams without duplicating final arguments", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(sse([
      { type: "response.created", response: { model: "fixture" } },
      { type: "response.output_item.added", output_index: 0, item: { type: "function_call", call_id: "call_1", name: "save_note" } },
      { type: "response.function_call_arguments.delta", output_index: 0, delta: "{}" },
      { type: "response.output_item.done", output_index: 0, item: { type: "function_call", arguments: "{}" } },
      { type: "response.completed", response: { status: "completed", usage: { input_tokens: 2, output_tokens: 3 } } },
    ]));
    const text = await (await fetchModel(config("responses"), { messages: [], stream: true })).text();
    expect(text.match(/"arguments":"\{\}"/g)).toHaveLength(1);
    expect(text).toContain('"finish_reason":"tool_calls"');
  });
  it.each(["messages", "responses"])("does not invent successful completion for a truncated %s stream", async protocol => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(sse([{ type: protocol === "messages" ? "message_start" : "response.created" }]));
    await expect((await fetchModel(config(protocol), { messages: [], stream: true })).text()).rejects.toThrow("invalid-model-stream");
  });
});
