import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL_PROVIDERS } from "../../../shared/model-providers.ts";
import { handleByokRequest, resolveByokConnection } from "../../src/byok.js";
const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "22222222-2222-3333-4444-555555555555";
const KEY = "synthetic-user-provider-key";
const cfg = () => ({ ...env, BYOK_ENABLED: "1", BYOK_ENCRYPTION_KEY: btoa("a".repeat(32)) });
const write = (body, user = USER) => handleByokRequest(new Request("https://greenroom-api.ungetsu.net/api/byok", { method: "POST" }), cfg(), user, body);
const license = user => env.DB.prepare("INSERT INTO byok_license(user_id,source_type,source_ref,granted_by,granted_at) VALUES (?,'manual',?,'test-admin',?)")
  .bind(user, crypto.randomUUID(), new Date().toISOString()).run();
const reply = protocol => protocol === "messages" ? { type: "message", content: [{ type: "text", text: "OK" }], stop_reason: "end_turn" }
  : protocol === "responses" ? { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "OK" }] }] }
  : { choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] };
afterEach(() => vi.restoreAllMocks());
describe("multiple provider connections", () => {
  it("reads the direct provider's model context and vision metadata without including non-text models", async () => {
    await license(USER);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [
      { id: "deepseek-flash", name: "DeepSeek-V4.1-Flash", context_window: 1048576, input_modalities: ["text", "image"], output_modalities: ["text"] },
      { id: "deepseek-v4-pro", name: "DeepSeek-V4-Pro", context_window: 1048576, input_modalities: ["text"], output_modalities: ["text"] },
      { id: "synthetic-image-only", input_modalities: ["text"], output_modalities: ["image"] },
    ] }));
    const result = await write({ action: "models", provider: "deepseek", apiKey: KEY });
    expect(result.models).toEqual([
      { id: "deepseek-flash", name: "DeepSeek-V4.1-Flash", contextLength: 1048576, supportsVision: true, supportsTools: null },
      { id: "deepseek-v4-pro", name: "DeepSeek-V4-Pro", contextLength: 1048576, supportsVision: false, supportsTools: null },
    ]);
  });
  it.each(MODEL_PROVIDERS.filter(p => p.id !== "custom"))("saves, lists models and verifies $name using its declared protocol", async preset => {
    await license(USER);
    const upstream = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      expect(url).toMatch(new RegExp("^" + preset.baseUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/"));
      expect(init.headers[preset.protocol === "messages" ? "x-api-key" : "Authorization"]).toBe(preset.protocol === "messages" ? KEY : `Bearer ${KEY}`);
      expect(init.redirect).toBe("manual");
      return Response.json(String(url).endsWith("/models") ? { data: [{ id: "synthetic-model", name: "Synthetic model" }] } : reply(preset.protocol));
    });
    const draft = { provider: preset.id, baseUrl: preset.baseUrl, protocol: preset.protocol, model: "synthetic-model", apiKey: KEY };
    const saved = await write({ action: "save", ...draft });
    const id = saved.savedConnectionId;
    expect(saved.connections).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain(KEY);
    expect((await write({ action: "models", ...draft })).models).toEqual([{ id: "synthetic-model", name: "Synthetic model", contextLength: null, supportsVision: null, supportsTools: null }]);
    expect((await write({ action: "test", connectionId: id })).test.ok).toBe(true);
    await write({ action: "mode", mode: "byok", connectionId: id });
    expect(await resolveByokConnection(cfg(), USER)).toMatchObject({ key: KEY, baseUrl: preset.baseUrl, protocol: preset.protocol, model: "synthetic-model" });
    expect(upstream).toHaveBeenCalledTimes(2);
  });
  it("keeps multiple independent credentials and blocks cross-account mutations", async () => {
    await license(USER); await license(OTHER);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(reply("chat_completions")));
    const one = await write({ action: "save", provider: "deepseek", model: "model-a", apiKey: KEY });
    const two = await write({ action: "save", provider: "deepseek", model: "model-b", apiKey: "another-synthetic-key" });
    expect(two.connections).toHaveLength(2);
    await write({ action: "test", connectionId: one.savedConnectionId });
    await write({ action: "mode", mode: "byok", connectionId: one.savedConnectionId });
    expect(await resolveByokConnection(cfg(), USER)).toMatchObject({ key: KEY, model: "model-a" });
    for (const action of ["test", "disconnect", "mode"]) {
      await expect(write({ action, mode: "byok", connectionId: one.savedConnectionId }, OTHER)).rejects.toMatchObject({ code: "byok-connection-missing" });
    }
    await expect(write({ action: "save", id: one.savedConnectionId, provider: "deepseek", model: "stolen" }, OTHER)).rejects.toMatchObject({ code: "byok-connection-missing" });
    await write({ action: "disconnect", connectionId: one.savedConnectionId });
    await expect(resolveByokConnection(cfg(), USER)).rejects.toMatchObject({ code: "byok-connection-missing" });
    await write({ action: "mode", mode: "hosted" });
    expect(await resolveByokConnection(cfg(), USER)).toBeNull();
  });
  it("never sends a saved key to a different endpoint or protocol", async () => {
    await license(USER);
    const saved = await write({ action: "save", provider: "openai", model: "synthetic", apiKey: KEY });
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(reply("chat_completions")));
    await expect(write({ action: "models", id: saved.savedConnectionId, provider: "deepseek" })).rejects.toMatchObject({ code: "byok-key-required" });
    await expect(write({ action: "save", id: saved.savedConnectionId, provider: "openai", protocol: "chat_completions", model: "synthetic" })).rejects.toMatchObject({ code: "byok-key-required" });
    expect(upstream).not.toHaveBeenCalled();
  });
  it("permits public custom endpoints and rechecks DNS before model use", async () => {
    await license(USER); let address = "93.184.216.34";
    const upstream = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).startsWith("https://cloudflare-dns.com/")) return Response.json({ Answer: [{ type: 1, data: address }] });
      expect(url).toBe("https://models.example.com/v1/chat/completions");
      expect(init.redirect).toBe("manual");
      return Response.json(reply("chat_completions"));
    });
    const saved = await write({ action: "save", provider: "custom", baseUrl: "https://models.example.com/v1", protocol: "chat_completions", model: "synthetic", apiKey: KEY });
    await write({ action: "test", connectionId: saved.savedConnectionId });
    await write({ action: "mode", mode: "byok", connectionId: saved.savedConnectionId });
    address = "127.0.0.1";
    await expect(resolveByokConnection(cfg(), USER)).rejects.toMatchObject({ code: "byok-endpoint-invalid" });
    expect(upstream.mock.calls.filter(([url]) => String(url).startsWith("https://models.example.com/"))).toHaveLength(1);
  });
  it.each(["http://example.com/v1", "https://127.0.0.1/v1", "https://[::1]/v1", "https://metadata.internal/v1", "https://example.com/v1?api_key=secret", "https://user:secret@example.com/v1"])("rejects unsafe endpoint %s before sending credentials", async baseUrl => {
    await license(USER); const upstream = vi.spyOn(globalThis, "fetch");
    await expect(write({ action: "save", provider: "custom", baseUrl, protocol: "chat_completions", model: "synthetic", apiKey: KEY })).rejects.toMatchObject({ code: "byok-endpoint-invalid" });
    expect(upstream).not.toHaveBeenCalled();
  });
});
