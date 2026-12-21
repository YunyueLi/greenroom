import type { ByokSettingsClient } from "../components/shell/ByokSettings";
import { ApiError } from "../lib/api";
import { modelProvider } from "../../../shared/model-providers";
import type { ByokConnection, ByokModel, ByokState } from "../lib/byok";
export type Scenario = "new" | "saved" | "active" | "failure" | "locked" | "off" | "catalogue";
export const scenarios: { id: Scenario; zh: string; en: string }[] = [
  { id: "new", zh: "添加模型", en: "Add model" }, { id: "saved", zh: "模型列表", en: "Connections" },
  { id: "active", zh: "已启用", en: "Active" }, { id: "failure", zh: "测试失败", en: "Test failure" },
  { id: "locked", zh: "无使用权限", en: "No access" }, { id: "off", zh: "尚未开放", en: "Unavailable" },
  { id: "catalogue", zh: "列表读取失败", en: "Catalogue failure" },
];
const sampleModels: Record<string, [string, string][]> = {
  openai: [["gpt-4.1", "GPT-4.1"], ["gpt-4.1-mini", "GPT-4.1 mini"]],
  anthropic: [["claude-sonnet-5-5", "Claude Sonnet 5.5"], ["claude-opus-5-5", "Claude Opus 5.5"]],
  gemini: [["gemini-3.8-flash", "Gemini 3.8 Flash"]], deepseek: [["deepseek-flash", "DeepSeek Flash"], ["deepseek-v4-pro", "DeepSeek V4 Pro"]],
  moonshot: [["kimi-k3", "Kimi K3"]], qwen: [["qwen-plus", "Qwen Plus"]], glm: [["glm-4.5", "GLM 4.5"]],
  doubao: [["doubao-seed-1-6", "Doubao Seed"]], minimax: [["MiniMax-M2", "MiniMax M2"]],
  openrouter: [["deepseek/deepseek-v4.1-flash", "DeepSeek Flash"]], custom: [["example-model", "Example model"]],
};
export function previewClient(scenario: Scenario): ByokSettingsClient {
  const samples: ByokConnection[] = ["anthropic", "moonshot"].map((provider, index) => {
    const preset = modelProvider(provider)!;
    return { id: `preview-${index}`, provider: preset.id, name: sampleModels[provider][0][1], model: sampleModels[provider][0][0],
      baseUrl: preset.baseUrl, protocol: preset.protocol, hasKey: true, verifiedAt: "2026-10-29T00:00:00Z" };
  });
  let state: ByokState = {
    available: scenario !== "off", access: { eligible: scenario !== "locked", source: scenario === "locked" ? null : "plan", expiresAt: null },
    mode: scenario === "active" ? "byok" : "hosted", connectionId: scenario === "active" ? samples[0].id : null,
    connections: scenario === "new" ? [] : samples,
  };
  const copy = () => structuredClone(state);
  const respond = async (signal?: AbortSignal) => {
    await new Promise(resolve => setTimeout(resolve, 260));
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  };
  return {
    getState: async signal => { await respond(signal); return copy(); },
    getModels: async (draft, signal) => {
      await respond(signal);
      if (scenario === "catalogue") throw new ApiError("offline", "Preview catalogue failure");
      return (sampleModels[draft.provider] || sampleModels.custom).map(([id, name]): ByokModel => ({ id, name, contextLength: null, supportsTools: null, supportsVision: null }));
    },
    save: async (value, signal) => {
      await respond(signal);
      const id = value.id || crypto.randomUUID();
      const previous = state.connections.find(connection => connection.id === id);
      const changed = !!value.apiKey || value.model !== previous?.model || value.baseUrl !== previous?.baseUrl || value.protocol !== previous?.protocol;
      const connection: ByokConnection = { id, name: value.name || value.model, provider: value.provider, model: value.model, baseUrl: value.baseUrl,
        protocol: value.protocol, hasKey: true, verifiedAt: changed ? null : previous?.verifiedAt ?? null };
      state = { ...state, connections: [...state.connections.filter(c => c.id !== id), connection] };
      return { ...copy(), savedConnectionId: id };
    },
    test: async (id, signal) => {
      await respond(signal);
      const ok = scenario !== "failure"; const connection = state.connections.find(c => c.id === id);
      if (connection) connection.verifiedAt = ok ? new Date().toISOString() : null;
      return { ...copy(), test: { ok, capabilities: ok ? ["text"] : [], ...(!ok ? { code: "byok-key-rejected" } : {}) } };
    },
    mode: async (mode, connectionId, signal) => { await respond(signal); state = { ...state, mode, connectionId: mode === "byok" ? connectionId! : null }; return copy(); },
    disconnect: async (connectionId, signal) => { await respond(signal); state = { ...state, connections: state.connections.filter(c => c.id !== connectionId) }; return copy(); },
  };
}
