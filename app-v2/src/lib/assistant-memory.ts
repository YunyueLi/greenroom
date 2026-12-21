import { useSyncExternalStore } from "react";
import { onAccountPrefsChange, readSavedMemory, writeSavedMemory, ASSISTANT_MEMORY_KEY } from "./account-prefs";
import { isEmbedded } from "./embed";

// An explicit, editable memory document, like Codex's user-owned memory files.
// Reuse account preferences for ownership, sync, deletion and sign-out cleanup.
export { ASSISTANT_MEMORY_KEY, MEMORY_CHARS } from "./account-prefs";

export function readAssistantMemory(): string {
  if (isEmbedded() || typeof localStorage === "undefined") return "";
  return readSavedMemory();
}

export function writeAssistantMemory(before: string, after: string): void {
  if (isEmbedded()) throw new Error("Memory is unavailable in previews");
  writeSavedMemory(before, after);
}

function subscribe(notify: () => void): () => void {
  const off = onAccountPrefsChange(notify);
  const onStorage = (event: StorageEvent) => {
    if (event.key === ASSISTANT_MEMORY_KEY || event.key === null) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => { off(); window.removeEventListener("storage", onStorage); };
}

export function useAssistantMemory(): string {
  return useSyncExternalStore(subscribe, readAssistantMemory, () => "");
}
