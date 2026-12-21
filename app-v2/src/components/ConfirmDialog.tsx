import * as Dialog from "@radix-ui/react-dialog";
import { DialogContent } from "./ui/Dialog";
import { Button } from "./primitives";
import { useLang } from "../i18n";

/* 需要用户明确同意后才执行的动作共用此确认框：破坏性动作使用 danger，
   付费或耗时动作使用 primary，并在正文中先讲清影响。 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  confirmVariant = "danger",
  onConfirm,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  title: string;
  body: string;
  confirmLabel: string;
  confirmVariant?: "primary" | "danger";
  onConfirm: () => void;
  returnFocusRef?: React.RefObject<HTMLElement>;
}) {
  const { t } = useLang();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="dlg-confirm"
        returnFocusRef={returnFocusRef}
        title={title}
        closeLabel={t("cancel")}
        description={body}
        footer={
          <>
            <Button variant="ghost" size="md" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button
              variant={confirmVariant}
              size="md"
              onClick={() => {
                onOpenChange(false);
                onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </>
        }
      />
    </Dialog.Root>
  );
}
