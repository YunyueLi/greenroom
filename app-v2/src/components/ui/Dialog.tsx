import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

type FocusOptions = Pick<
  React.ComponentPropsWithoutRef<typeof Dialog.Content>,
  "onOpenAutoFocus" | "onCloseAutoFocus"
> & {
  initialFocusRef?: React.RefObject<HTMLElement>;
  returnFocusRef?: React.RefObject<HTMLElement>;
};
export function useDialogFocus({ initialFocusRef, returnFocusRef, onOpenAutoFocus, onCloseAutoFocus }: FocusOptions) {
  const returnFocus = React.useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (event: Event) => {
      returnFocus.current =
        returnFocusRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      onOpenAutoFocus?.(event);
      if (!event.defaultPrevented && initialFocusRef?.current) {
        event.preventDefault();
        initialFocusRef.current.focus({ preventScroll: true });
      }
    },
    onCloseAutoFocus: (event: Event) => {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      const active = document.activeElement;
      const closingScope = event.target instanceof HTMLElement ? event.target : null;
      // A delayed close must not take focus from a newly opened surface.
      if (active && active !== document.body && !closingScope?.contains(active)) {
        event.preventDefault();
        return;
      }
      if (returnFocus.current?.isConnected && returnFocus.current !== document.body) {
        event.preventDefault();
        returnFocus.current.focus({ preventScroll: true });
      }
    },
  };
}

/** Shared modal surface. Root/Trigger stay with the owner of open state. */
export const DialogContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof Dialog.Content> & {
    title: string;
    closeLabel: string;
    description?: React.ReactNode;
    footer?: React.ReactNode;
    /** Focus after capturing the invoker; child autoFocus runs too early. */
    initialFocusRef?: React.RefObject<HTMLElement>;
    /** Explicit invoker for controlled dialogs, including pointer activation in Safari. */
    returnFocusRef?: React.RefObject<HTMLElement>;
  }
>(function DialogContent(
  {
    title,
    closeLabel,
    description,
    footer,
    initialFocusRef,
    returnFocusRef,
    children,
    className = "",
    onOpenAutoFocus,
    onCloseAutoFocus,
    ...props
  },
  ref,
) {
  const descriptionId = React.useId();
  const focusHandlers = useDialogFocus({
    initialFocusRef,
    returnFocusRef,
    onOpenAutoFocus,
    onCloseAutoFocus,
  });
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="dlg-overlay" />
      <Dialog.Content
        aria-describedby={description ? descriptionId : undefined}
        {...props}
        ref={ref}
        className={`dlg ui-dialog-surface ${className}`}
        {...focusHandlers}
      >
        <div className="dlg-head">
          <Dialog.Title className="dlg-title">{title}</Dialog.Title>
          <Dialog.Close type="button" className="dlg-x" aria-label={closeLabel}>
            <X size={16} aria-hidden="true" />
          </Dialog.Close>
        </div>
        <div className="dlg-body">
          {description && (
            <Dialog.Description id={descriptionId} className="ui-dialog-description">
              {description}
            </Dialog.Description>
          )}
          {children}
        </div>
        {footer && <div className="dlg-foot">{footer}</div>}
      </Dialog.Content>
    </Dialog.Portal>
  );
});
