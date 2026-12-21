/* ============================================================================
   Keychords — a tiny canonical model for customizable shortcuts.
   A chord is a normalized string like "mod+k", "mod+shift+h", "mod+enter".
   "mod" = ⌘ on macOS / Ctrl elsewhere (matched from metaKey||ctrlKey).
   ============================================================================ */

export type ActionId =
  | "palette"
  | "sidebar"
  | "ask"
  | "live_assist"
  | "live_hide"
  | "live_opacity_up"
  | "live_opacity_down"
  | "live_second";

export const DEFAULT_KEYS: Record<ActionId, string> = {
  palette: "mod+k",
  /* ⌘B / Ctrl+B 属于文本编辑器的加粗惯例，不能再被全局导航抢走。 */
  sidebar: "mod+\\",
  ask: "mod+j",
  live_assist: "mod+enter",
  live_hide: "mod+shift+h",
  live_opacity_up: "mod+shift+arrowup",
  live_opacity_down: "mod+shift+arrowdown",
  live_second: "mod+shift+s",
};

/** Editor metadata: which actions show, their group, and their label key. */
export const KEY_ACTIONS: { id: ActionId; group: "global" | "live"; labelKey: string }[] = [
  { id: "palette", group: "global", labelKey: "sc_palette" },
  { id: "sidebar", group: "global", labelKey: "sc_sidebar" },
  { id: "ask", group: "global", labelKey: "sc_ask" },
  { id: "live_assist", group: "live", labelKey: "sc_assist" },
  { id: "live_hide", group: "live", labelKey: "sc_hide" },
  { id: "live_opacity_up", group: "live", labelKey: "sc_opacity_up" },
  { id: "live_opacity_down", group: "live", labelKey: "sc_opacity_down" },
  { id: "live_second", group: "live", labelKey: "sc_second" },
];

function normKey(raw: string): string {
  if (raw === " ") return "space";
  return raw.toLowerCase();
}

const MODIFIER_KEYS = new Set(["shift", "meta", "control", "alt", "os", "hyper"]);

/** Build a canonical chord from a KeyboardEvent, or null for a bare modifier. */
export function chordFromEvent(e: KeyboardEvent): string | null {
  const key = normKey(e.key);
  if (MODIFIER_KEYS.has(key)) return null;
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push("mod");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey) parts.push("shift");
  parts.push(key);
  return parts.join("+");
}

/** True when the event exactly matches the chord (order-independent modifiers). */
export function eventMatches(e: KeyboardEvent, chord: string): boolean {
  const got = chordFromEvent(e);
  return got !== null && got === chord;
}

const GLYPH: Record<string, string> = {
  mod: "⌘",
  shift: "⇧",
  alt: "⌥",
  enter: "↵",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  escape: "Esc",
  space: "Space",
  backspace: "⌫",
  tab: "⇥",
};

/** Chord → keycap tokens for rendering, e.g. "mod+shift+h" → ["⌘","⇧","H"]. */
export function chordTokens(chord: string): string[] {
  return chord.split("+").map((p) => GLYPH[p] ?? (p.length === 1 ? p.toUpperCase() : p.replace(/^\w/, (c) => c.toUpperCase())));
}

/** A recorded chord is only valid for this app if it carries the mod key. */
export function chordHasMod(chord: string): boolean {
  return chord.split("+").includes("mod");
}
