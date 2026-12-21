import { useEffect, useRef, useState } from "react";
import { useApp } from "../shell/app-context";
import { useLang } from "../../i18n";
import { Button } from "../primitives";
import {
  KEY_ACTIONS, chordFromEvent, chordTokens, chordHasMod, DEFAULT_KEYS, type ActionId,
} from "../../lib/keys";

export function ShortcutsPane() {
  const { t } = useLang();
  const { keymap, setBinding, resetKeys } = useApp();
  const [recording, setRecording] = useState<ActionId | null>(null);
  const [warn, setWarn] = useState<{ id: ActionId; msg: string } | null>(null);
  const warnTimer = useRef<number | undefined>(undefined);

  const flashWarn = (id: ActionId, msg: string) => {
    setWarn({ id, msg });
    window.clearTimeout(warnTimer.current);
    warnTimer.current = window.setTimeout(() => setWarn(null), 2400);
  };

  // While recording, capture keydown before the app's global handlers so a
  // recorded ⌘K doesn't also open the palette. stopImmediatePropagation halts
  // every other listener on window (capture + bubble).
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setRecording(null);
        return;
      }
      const chord = chordFromEvent(e);
      if (chord === null) return; // bare modifier — keep waiting
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!chordHasMod(chord)) {
        flashWarn(recording, t("sc_need_mod"));
        return;
      }
      const clash = KEY_ACTIONS.find((a) => a.id !== recording && keymap[a.id] === chord);
      if (clash) {
        flashWarn(recording, t("sc_conflict", { name: t(clash.labelKey) }));
        return;
      }
      setBinding(recording, chord);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, keymap, setBinding, t]);

  const groups: { id: "global" | "live"; label: string }[] = [
    { id: "global", label: t("sc_group_global") },
    { id: "live", label: t("sc_group_live") },
  ];

  return (
    <div className="set-pane">
      <div className="set-pane-head">
        <h2 className="sr-only">{t("set_shortcuts")}</h2>
        <button className="set-reset" onClick={resetKeys}>
          {t("sc_reset")}
        </button>
      </div>
      {/* 「点击某个键位，再按下新的组合键」删了：点下去键位那一格自己就变成
          「按下组合键…」，界面已经说了，不用先用一行字讲一遍怎么用。 */}
      {groups.map((g) => (
        <div className="set-keygroup" key={g.id}>
          <div className="set-group-h eyebrow">{g.label}</div>
          {KEY_ACTIONS.filter((a) => a.group === g.id).map((a) => {
            const isRec = recording === a.id;
            const isDefault = keymap[a.id] === DEFAULT_KEYS[a.id];
            return (
              <div className={`set-key-row ${isRec ? "is-rec" : ""}`} key={a.id}>
                <span className="set-key-label">{t(a.labelKey)}</span>
                {warn?.id === a.id ? (
                  <span className="set-key-warn">{warn.msg}</span>
                ) : (
                  !isDefault && !isRec && <span className="set-key-dot" aria-hidden />
                )}
                <button
                  className={`set-key-cap ${isRec ? "is-rec" : ""}`}
                  onClick={() => setRecording(isRec ? null : a.id)}
                >
                  {isRec ? (
                    <span className="set-key-rec">{t("sc_recording")}</span>
                  ) : (
                    chordTokens(keymap[a.id]).map((tok, i) => (
                      <kbd className="kbd" key={i}>
                        {tok}
                      </kbd>
                    ))
                  )}
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

