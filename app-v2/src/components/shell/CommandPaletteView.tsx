import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, SearchX, Send, ArrowRight, CornerDownLeft } from "lucide-react";
import { useLang } from "../../i18n";
import { Kbd } from "../primitives";
import { useDialogFocus } from "../ui/Dialog";

export type CommandItem = {
  id: string;
  label: string;
  sub?: React.ReactNode; // muted qualifier shown after the label (no middot chain)
  hint?: string;
  icon: React.ReactNode;
  group: string;
  run: () => void;
};

/** Search results and their effects belong to the caller; keyboard interaction is shared. */
export function CommandPaletteView({
  open: cmdOpen,
  onOpenChange: setCmdOpen,
  query: q,
  onQueryChange: setQ,
  items: filtered,
  rows,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  items: CommandItem[];
  rows: CommandItem[];
  returnFocusRef?: React.RefObject<HTMLElement>;
}) {
  const { t } = useLang();
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusHandlers = useDialogFocus({
    initialFocusRef: inputRef,
    returnFocusRef,
  });
  const groups = Array.from(new Set(filtered.map((item) => item.group)));
  const idxOf = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows]);

  useEffect(() => setActive(0), [cmdOpen]);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, rows.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !rows.length) return;
    const step = (d: number) => {
      e.preventDefault();
      setActive((i) => (i + d + rows.length) % rows.length);
    };
    if (e.key === "ArrowDown") return step(1);
    if (e.key === "ArrowUp") return step(-1);
    if (e.key === "Home") {
      e.preventDefault();
      return setActive(0);
    }
    if (e.key === "End") {
      e.preventDefault();
      return setActive(rows.length - 1);
    }
    if (e.key === "Enter") {
      e.preventDefault();
      rows[Math.min(active, rows.length - 1)]?.run();
    }
  };

  return (
    <Dialog.Root open={cmdOpen} onOpenChange={setCmdOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="cmd-overlay" />
        <Dialog.Content className="cmd" aria-describedby={undefined} {...focusHandlers}>
          <Dialog.Title className="sr-only">{t("search_cmd")}</Dialog.Title>
          <div className="cmd-search">
            <Search size={17} className="faint" />
            <input
              ref={inputRef}
              aria-label={t("search_cmd")}
              className="cmd-input"
              placeholder={t("search_cmd")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              role="combobox"
              aria-expanded
              aria-controls="cmd-list"
              aria-activedescendant={rows[active] ? `cmd-row-${rows[active].id}` : undefined}
              aria-autocomplete="list"
            />
            <Kbd>Esc</Kbd>
          </div>
          <div className="cmd-list" id="cmd-list" role="listbox" aria-label={t("search_cmd")} ref={listRef}>
            {groups.map((g) => (
              <div key={g} className="cmd-group">
                <div className="cmd-group-h eyebrow">{g}</div>
                {filtered
                  .filter((i) => i.group === g)
                  .map((i) => {
                    const n = idxOf.get(i.id) ?? -1;
                    return (
                      <button
                        key={i.id}
                        id={`cmd-row-${i.id}`}
                        data-cmd-idx={n}
                        role="option"
                        tabIndex={-1}
                        aria-selected={n === active}
                        className={`cmd-item ${n === active ? "is-active" : ""}`}
                        onMouseMove={() => n !== active && setActive(n)}
                        onClick={i.run}
                      >
                        <span className="cmd-item-ico">{i.icon}</span>
                        <span className="cmd-item-copy">
                          <span className="cmd-item-label" title={i.label}>
                            {i.label}
                          </span>
                          {i.sub && (
                            <span className="cmd-item-sub" title={typeof i.sub === "string" ? i.sub : undefined}>
                              {i.sub}
                            </span>
                          )}
                        </span>
                        {i.hint && <span className="cmd-item-hint num">{i.hint}</span>}
                        <ArrowRight size={14} className="cmd-item-arrow" />
                      </button>
                    );
                  })}
              </div>
            ))}
            {q && filtered.length === 0 && (
              <div className="cmd-empty">
                <SearchX size={18} />
                <span>{t("cmd_no_match")}</span>
              </div>
            )}
            {q && (
              <button
                id="cmd-row-ask"
                data-cmd-idx={rows.length - 1}
                role="option"
                tabIndex={-1}
                aria-selected={active === rows.length - 1}
                className={`cmd-item cmd-ask ${active === rows.length - 1 ? "is-active" : ""}`}
                onMouseMove={() => setActive(rows.length - 1)}
                onClick={rows[rows.length - 1].run}
              >
                <span className="cmd-ask-ico">
                  <Send size={15} />
                </span>
                <span className="grow truncate">
                  {t("ask_greenroom")}
                  <span className="cmd-ask-q">“{q}”</span>
                </span>
                <ArrowRight size={14} className="cmd-item-arrow" />
              </button>
            )}
          </div>
          {/* keyboard contract, spelled out — every palette we benchmark shows it */}
          <div className="cmd-foot">
            <span className="cmd-foot-k">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              {t("cmd_k_move")}
            </span>
            <span className="cmd-foot-k">
              <Kbd>
                <CornerDownLeft size={11} />
              </Kbd>
              {t("cmd_k_open")}
            </span>
            <span className="cmd-foot-k">
              <Kbd>esc</Kbd>
              {t("cmd_k_close")}
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
