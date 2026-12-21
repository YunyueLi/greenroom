import type { ByokSettingsClient } from "../components/shell/ByokSettings";
import { ApiError } from "../lib/api";
import type { ByokState, ByokSavedState, ByokTestState, ByokModel } from "../lib/byok";

/** Only the opt-in local evaluation process accepts this origin. No real account,
 * production token, platform credential or browser-stored API key is involved. */
export function liveByokClient(origin: string): { client: ByokSettingsClient; test: () => Promise<string>; result: () => Promise<{ model: string; platformCredits: number }> } {
  const url = new URL(origin);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.pathname !== "/" || url.search || url.hash || url.username || url.password) throw new Error("Invalid local evaluation origin");
  const bootstrap = fetch(url.origin + "/bootstrap", { credentials: "include" }).then(response => {
    if (!response.ok) throw new Error("Evaluation process is unavailable");
  });
  async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
    await bootstrap;
    const response = await fetch(url.origin + path, { credentials: "include", signal,
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    const value = await response.json();
    if (!response.ok) {
      const code = typeof value.error === "string" ? value.error : value.error?.code || "unavailable";
      throw new ApiError(response.status === 403 ? "byok-access" : "byok-connection", JSON.stringify({ error: { code } }), response.status);
    }
    return value;
  }
  return {
    client: {
      getState: signal => request<ByokState>("/api/byok", undefined, signal),
      getModels: async (draft, signal) => (await request<{ models: ByokModel[] }>("/api/byok", { action: "models", ...draft }, signal)).models,
      save: (draft, signal) => request<ByokSavedState>("/api/byok", { action: "save", ...draft }, signal),
      test: (connectionId, signal) => request<ByokTestState>("/api/byok", { action: "test", connectionId }, signal),
      mode: (mode, connectionId, signal) => request<ByokState>("/api/byok", { action: "mode", mode, connectionId }, signal),
      disconnect: (connectionId, signal) => request<ByokState>("/api/byok", { action: "disconnect", connectionId }, signal),
    },
    test: async () => {
      const response = await request<{ choices: { message: { content: string } }[] }>("/test", {});
      const text = response.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) throw new Error("Missing real model reply");
      return text;
    },
    result: () => request<{ model: string; platformCredits: number }>("/result"),
  };
}
