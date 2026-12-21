import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { History, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { openFreshThread, openThread, pinThread, renameThread, useCurrentThread, useRealThreads } from "../../data/chat";
import { removeThreadSafely } from "../../lib/agent";
import { useLang } from "../../i18n";
import { IconButton } from "../ui/Button";
import { Hint } from "../primitives";
import { ThreadHistoryView } from "./ThreadHistoryView";

/** Radix listens before React's bubbling handler; search owns its first Escape. */
export function preventHistorySearchDismiss(event: KeyboardEvent) {
  if (event.isComposing || (event.target instanceof Element && event.target.closest(".thread-history-search"))) event.preventDefault();
}

/** Account-backed history shared by the rail and mobile navigation drawer. */
export function ThreadHistory({ onNavigate }: { onNavigate?: () => void }) {
  const threads = useRealThreads();
  const current = useCurrentThread();
  const navigate = useNavigate();
  const finish = () => { navigate("/app"); onNavigate?.(); };
  return <ThreadHistoryView items={threads.map((thread) => ({ ...thread, running: thread.msgs.some((msg) => msg.role === "assistant" && (msg.state === "running" || msg.state === "canceling")) }))} currentId={current?.id}
    onSelect={(id) => { openThread(id); finish(); }}
    onNew={() => { openFreshThread(); finish(); }}
    onRename={renameThread} onPin={pinThread} onRemove={removeThreadSafely} />;
}

/** Collapsed desktop/tablet rails keep a keyboard-accessible history entry. */
export function ThreadHistoryDrawer() {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Hint label={t("ai_history")} side="right">
        <Dialog.Trigger asChild>
          <button type="button" className="nav-item thread-history-trigger" aria-label={t("ai_history")}>
            <span className="nav-ico"><History size={18} /></span>
          </button>
        </Dialog.Trigger>
      </Hint>
      <Dialog.Portal>
        <Dialog.Overlay className="thread-drawer-scrim" />
        <Dialog.Content className="thread-drawer" aria-describedby={undefined} onEscapeKeyDown={preventHistorySearchDismiss}>
          <header className="thread-drawer-head">
            <Dialog.Title>{t("ai_history")}</Dialog.Title>
            <Dialog.Close asChild><IconButton label={t("close")}><X size={18} /></IconButton></Dialog.Close>
          </header>
          <div className="thread-drawer-body"><ThreadHistory onNavigate={() => setOpen(false)} /></div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ThreadTitle() {
  const { t } = useLang();
  const current = useCurrentThread();
  const title = current?.msgs.length ? current.title || t("chat_new") : t("ai_new_thread");
  return <span className="aip-title" title={title}><span className="truncate">{title}</span></span>;
}
