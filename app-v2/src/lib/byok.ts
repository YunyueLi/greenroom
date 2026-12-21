import { ApiError, hostedJson } from "./api";
import { modelProvider, type ModelProviderId, type ModelProtocol } from "../../../shared/model-providers";

export interface ByokConnection {
  id: string; name: string; provider: ModelProviderId; model: string; baseUrl: string;
  protocol: ModelProtocol; hasKey: boolean; verifiedAt: string | null;
}
export interface ByokState {
  available: boolean;
  access: { eligible: boolean; source: "plan" | "lifetime" | null; expiresAt: string | null };
  mode: "hosted" | "byok";
  connectionId: string | null;
  connections: ByokConnection[];
}
export interface ByokDraft {
  id?: string; name?: string; provider: ModelProviderId; model: string;
  baseUrl: string; protocol: ModelProtocol; apiKey?: string;
}
export interface ByokModel {
  id: string; name: string; contextLength: number | null;
  supportsTools: boolean | null; supportsVision: boolean | null;
}
export interface ByokTestState extends ByokState { test: { ok: boolean; capabilities: string[]; code?: string } }
export interface ByokSavedState extends ByokState { savedConnectionId: string }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const optionalText = (value: unknown) => value === null || typeof value === "string";
function readState(value: unknown): ByokState {
  if (!record(value) || typeof value.available !== "boolean" || !record(value.access) ||
      typeof value.access.eligible !== "boolean" || ![null, "plan", "lifetime"].includes(value.access.source as string | null) ||
      !optionalText(value.access.expiresAt) || !["hosted", "byok"].includes(value.mode as string) || !optionalText(value.connectionId) ||
      !Array.isArray(value.connections) || !value.connections.every(connection => record(connection) &&
        typeof connection.id === "string" && typeof connection.name === "string" && !!modelProvider(String(connection.provider)) &&
        typeof connection.model === "string" && typeof connection.baseUrl === "string" &&
        ["chat_completions", "responses", "messages"].includes(String(connection.protocol)) &&
        typeof connection.hasKey === "boolean" && optionalText(connection.verifiedAt))) {
    throw new ApiError("bad-reply", "Invalid model connection response");
  }
  return value as unknown as ByokState;
}
export async function getByokState(signal?: AbortSignal): Promise<ByokState> {
  const { data } = await hostedJson<unknown>("/api/byok", { signal });
  return readState(data);
}
async function write(body: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  // A connection test may incur provider charges; never replay mutations automatically.
  const { data } = await hostedJson<unknown>("/api/byok", { body, signal, attempts: 0 });
  return data;
}
export async function getByokModels(draft: Omit<ByokDraft, "model">, signal?: AbortSignal): Promise<ByokModel[]> {
  const data = await write({ action: "models", ...draft }, signal);
  if (!record(data) || !Array.isArray(data.models) || !data.models.every(model => record(model) &&
    typeof model.id === "string" && !!model.id && typeof model.name === "string" &&
    (model.contextLength === null || typeof model.contextLength === "number" && Number.isFinite(model.contextLength)) &&
    (model.supportsTools === null || typeof model.supportsTools === "boolean") &&
    (model.supportsVision === null || typeof model.supportsVision === "boolean"))) {
    throw new ApiError("bad-reply", "Invalid model catalogue response");
  }
  return data.models as unknown as ByokModel[];
}
export async function saveByokConnection(draft: ByokDraft, signal?: AbortSignal): Promise<ByokSavedState> {
  const data = await write({ action: "save", ...draft }, signal);
  const state = readState(data);
  if (!record(data) || typeof data.savedConnectionId !== "string" || !state.connections.some(c => c.id === data.savedConnectionId)) {
    throw new ApiError("bad-reply", "Invalid saved connection identity");
  }
  return { ...state, savedConnectionId: data.savedConnectionId };
}
export async function testByokConnection(connectionId: string, signal?: AbortSignal): Promise<ByokTestState> {
  const data = await write({ action: "test", connectionId }, signal);
  const state = readState(data);
  if (!record(data) || !record(data.test) || typeof data.test.ok !== "boolean" ||
      !Array.isArray(data.test.capabilities) || !data.test.capabilities.every(item => typeof item === "string")) {
    throw new ApiError("bad-reply", "Invalid model connection test response");
  }
  return { ...state, test: { ok: data.test.ok, capabilities: data.test.capabilities,
    ...(typeof data.test.code === "string" ? { code: data.test.code } : {}) } };
}
export async function setByokMode(mode: ByokState["mode"], connectionId?: string, signal?: AbortSignal): Promise<ByokState> {
  return readState(await write({ action: "mode", mode, connectionId }, signal));
}
export async function disconnectByok(connectionId: string, signal?: AbortSignal): Promise<ByokState> {
  return readState(await write({ action: "disconnect", connectionId }, signal));
}
export function byokErrorCode(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  let payload: unknown;
  try { payload = JSON.parse(error.message); } catch { return null; }
  if (!record(payload)) return null;
  const code = record(payload.error) ? payload.error.code : payload.error;
  return typeof code === "string" && /^[a-z0-9_-]{1,80}$/i.test(code) ? code : null;
}
