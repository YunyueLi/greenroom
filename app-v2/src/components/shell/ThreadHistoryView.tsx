import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, MoreHorizontal, Pencil, Pin, PinOff, Search, SquarePen, Trash2, X } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import { DialogContent } from "../ui/Dialog";
import { useLang } from "../../i18n";
import { Button, IconButton } from "../ui/Button";
import { Field, Input } from "../ui/Field";

export interface ThreadHistoryItem {
  id: string;
  title: string;
  at: string;
  pinned?: boolean;
  running?: boolean;
}

/** Shared navigation view. The host owns selection, persistence and safe deletion. */
export function ThreadHistoryView({ items, currentId, onSelect, onNew, onRemove, onRename, onPin }: {
  items: ThreadHistoryItem[];
  currentId?: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRemove: (id: string) => Promise<boolean> | boolean;
  onRename: (id: string, title: string) => boolean;
  onPin: (id: string, pinned: boolean) => void;
}) {
  const { t } = useLang();
  const headingId = useId();
  const searchId = useId();
  const formId = useId();
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const dialogPending = useRef<{ kind: "rename" | "delete"; item: ThreadHistoryItem } | null>(null);
  const [editing, setEditing] = useState<{ kind: "rename" | "delete"; item: ThreadHistoryItem } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const section = useRef<HTMLElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { if (searching) searchInput.current?.focus(); }, [searching]);
  const keyword = query.trim().toLocaleLowerCase();
  const sorted = [...items].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at.localeCompare(a.at));
  const currentIndex = sorted.findIndex((item) => item.id === currentId);
  // Reopening an older conversation must not leave its selected row hidden.
  useEffect(() => { if (currentIndex >= 12) setExpanded(true); }, [currentId, currentIndex]);
  useEffect(() => {
    if (keyword) return;
    const list = section.current?.querySelector(".thread-history-scroll");
    const row = list?.querySelector('[aria-current="true"]');
    if (!list || !row || list.scrollHeight <= list.clientHeight) return;
    const bounds = list.getBoundingClientRect(), selected = row.getBoundingClientRect();
    if (selected.top < bounds.top) list.scrollTop += selected.top - bounds.top;
    else if (selected.bottom > bounds.bottom) list.scrollTop += selected.bottom - bounds.bottom;
  }, [currentId, expanded, keyword]);
  const matches = keyword ? sorted.filter((item) => item.title.toLocaleLowerCase().includes(keyword)) : sorted;
  const pinned = matches.filter((item) => item.pinned);
  const recent = matches.filter((item) => !item.pinned);
  const visible = expanded || keyword ? recent : recent.slice(0, 12);
  const closeSearch = () => {
    setQuery("");
    setSearching(false);
    searchButton.current?.focus();
  };

  const beginEdit = (kind: "rename" | "delete", item: ThreadHistoryItem) => {
    dialogPending.current = {kind, item};
    setName(item.title); setError("");
  };
  const submit = async () => {
    if (!editing || busy) return;
    if (editing.kind === "rename") {
      if (!onRename(editing.item.id, name)) { setError(t("thread_rename_failed")); return; }
      setEditing(null); return;
    }
    setBusy(true); setError("");
    try {
      if (await onRemove(editing.item.id)) setEditing(null);
      else setError(t("thread_delete_failed"));
    } catch { setError(t("thread_delete_failed")); }
    finally { setBusy(false); }
  };
  const rows = (group: ThreadHistoryItem[]) => (
    <ul className="thread-history-list">
      {group.map((item) => (
        <li key={item.id} className={`thread-history-row ${item.pinned ? "is-pinned" : ""} ${item.running ? "is-running" : ""} ${item.id === currentId ? "is-current" : ""}`}>
          <button type="button" className="thread-history-open"
            aria-current={item.id === currentId ? "true" : undefined}
            title={item.title || t("chat_new")} onClick={() => onSelect(item.id)}>
            <span className="truncate">{item.title || t("chat_new")}</span>
          </button>
          {item.pinned && <Pin size={12} className="thread-pin-mark thread-pin-action" aria-hidden="true" />}
          <Menu.Root>
            <Menu.Trigger asChild>
              <IconButton className={`thread-history-actions ${item.running || item.pinned ? "has-status" : ""}`} label={t("thread_actions", {name: item.title || t("chat_new")})}
                onPointerDown={(event) => { returnFocus.current = event.currentTarget; }}
                onKeyDown={(event) => { returnFocus.current = event.currentTarget; }}>
                {item.running ? <span className="thread-idle-mark thread-running" role="status" aria-label={t("trace_working")} title={t("trace_working")}><LoaderCircle size={14} aria-hidden="true" /></span>
                  : item.pinned && <Pin size={12} className="thread-idle-mark thread-pin-mark" aria-hidden="true" />}
                <MoreHorizontal size={16} className="thread-menu-mark" />
              </IconButton>
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className="menu thread-history-menu" side="bottom" align="start" sideOffset={4} collisionPadding={8}
                onCloseAutoFocus={(event) => { if (dialogPending.current) { event.preventDefault(); setEditing(dialogPending.current); dialogPending.current = null; } }}>
                <Menu.Item className="menu-item" onSelect={() => beginEdit("rename", item)}><Pencil size={16} />{t("set_rename")}</Menu.Item>
                <Menu.Item className="menu-item" onSelect={() => onPin(item.id, !item.pinned)}>
                  {item.pinned ? <PinOff size={16} /> : <Pin size={16} />}{t(item.pinned ? "thread_unpin" : "thread_pin")}
                </Menu.Item>
                <Menu.Separator className="menu-sep" />
                <Menu.Item className="menu-item danger" onSelect={() => beginEdit("delete", item)}><Trash2 size={16} />{t("thread_delete")}</Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>

        </li>
      ))}
    </ul>
  );

  return (
    <section ref={section} className="thread-history" aria-labelledby={headingId}>
      <header className="thread-history-head">
        <h2 id={headingId}>{t("thread_chats")}</h2>
        <IconButton ref={searchButton} label={t("ai_search_ph")} active={searching}
          aria-expanded={searching} aria-controls={searchId}
          onClick={() => {
            if (searching) closeSearch();
            else { setSearching(true); }
          }}>
          <Search size={15} />
        </IconButton>
        <IconButton label={t("ai_new_thread")} onClick={() => { setQuery(""); onNew(); }}>
          <SquarePen size={15} />
        </IconButton>
      </header>
      {searching && (
        <div className="thread-history-search" id={searchId}>
          <Input ref={searchInput}
            aria-label={t("ai_search_ph")} placeholder={t("ai_search_ph")}
            value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                event.preventDefault(); event.stopPropagation(); closeSearch();
              }
            }} />
          <IconButton label={t("close")} onClick={closeSearch}><X size={14} /></IconButton>
        </div>
      )}
      <div className="thread-history-scroll">
        {pinned.length || visible.length ? rows([...pinned, ...visible]) : <p className="thread-history-empty" role="status">{t(keyword ? "thread_search_empty" : "thread_history_empty")}</p>}
        {!keyword && recent.length > 12 && (
          <Button variant="ghost" size="sm" className="thread-history-more" onClick={() => setExpanded(!expanded)}>
            {t(expanded ? "thread_show_less" : "thread_show_all")}
          </Button>
        )}
      </div>
      <Dialog.Root open={!!editing} onOpenChange={(open) => { if (!open && !busy) setEditing(null); }}>
        <DialogContent className="thread-history-dialog" title={t(editing?.kind === "delete" ? "chat_del_thread" : "thread_rename")}
          closeLabel={t("close")} initialFocusRef={editing?.kind === "rename" ? renameInput : cancelButton}
          returnFocusRef={returnFocus}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (returnFocus.current?.isConnected ? returnFocus.current : searchButton.current)?.focus({preventScroll: true});
          }}
          description={editing?.kind === "delete" ? t("thread_delete_confirm", {name: editing.item.title || t("chat_new")}) : undefined}
          footer={<><Button ref={cancelButton} disabled={busy} onClick={() => setEditing(null)}>{t("cancel")}</Button>
            <Button type="submit" form={formId} variant={editing?.kind === "delete" ? "danger" : "primary"} loading={busy}
              disabled={editing?.kind === "rename" && !name.trim()}>{t(editing?.kind === "delete" ? "thread_delete" : "save")}</Button></>}>
          <form id={formId} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            {editing?.kind === "rename" && <Field label={t("thread_name")}>
              <Input ref={renameInput} value={name} maxLength={120} onChange={(event) => setName(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }} />
            </Field>}
            {error && <p className="ui-field-error" role="alert">{error}</p>}
          </form>
        </DialogContent>
      </Dialog.Root>
    </section>
  );
}
