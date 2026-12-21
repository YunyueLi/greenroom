import React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown } from "lucide-react";

export function Select<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "md",
  align = "start",
  disabled,
  id,
  menuClassName,
  matchTriggerWidth = false,
  portalContainer,
  initialFocusValue,
}: {
  /**
   * `disabled` 用在「这一档在当前上下文里配不出好结果」的组合上（比如反白那族标题
   * 配不上大多数收边）。**只在剩下的选项还看得出规律时才置灰**——六种收边有五种
   * 无效的话，列出来就是五行灰字，那种情况直接不传这一项更好。
   */
  options: { value: T; label: string; icon?: React.ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  /** 触发器上只有当前选中项的文字，没有标签，所以这个必填 */
  ariaLabel: string;
  size?: "sm" | "md";
  align?: "start" | "end";
  disabled?: boolean;
  id?: string;
  /** Portalled menus can identify themselves to a containing popover without changing global menu behavior. */
  menuClassName?: string;
  /** Use native select geometry when the menu should be exactly as wide as its trigger. */
  matchTriggerWidth?: boolean;
  /** Keep nested menus inside the modal that owns their interaction and scroll lock. */
  portalContainer?: HTMLElement | null;
  /** Scroll long menus to the relevant option without changing the saved value. */
  initialFocusValue?: T;
}) {
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const initialOptionRef = React.useRef<HTMLDivElement>(null);
  const outside = React.useRef(false);
  const cur = options.find((o) => o.value === value);
  return (
    /* A field menu does not make the rest of its form inert. */
    <DropdownMenu.Root
      modal={false}
      onOpenChange={(open) => {
        if (open) outside.current = false;
      }}
    >
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button ref={triggerRef} id={id} type="button" className={`sel sel-${size}`} aria-label={ariaLabel}>
          {cur?.icon}
          <span className="sel-l truncate">{cur?.label ?? ""}</span>
          <ChevronDown size={14} className="sel-caret" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={portalContainer ?? undefined}>
        <DropdownMenu.Content
          className={`menu${matchTriggerWidth ? " select-menu-trigger-width" : ""}${menuClassName ? ` ${menuClassName}` : ""}`}
          align={align}
          sideOffset={6}
          onFocusCapture={initialFocusValue === undefined ? undefined : (event) => {
            if (event.target !== event.currentTarget) return;
            const option = initialOptionRef.current;
            if (!option) return;
            // The menu receives initial focus before its roving-focus group.
            // Point that entry at the relevant year, leaving the checked value intact.
            event.stopPropagation();
            option.focus({ preventScroll: true });
            option.scrollIntoView({ block: "nearest" });
          }}
          onInteractOutside={() => {
            outside.current = true;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const active = document.activeElement;
            // Radix dispatches this after unmount. A shared ref may already point
            // at a newly opened popup; only the closing scope owns this event.
            const closingScope = event.target instanceof HTMLElement ? event.target : null;
            if (!outside.current && (active === document.body || !active || closingScope?.contains(active))) {
              triggerRef.current?.focus({ preventScroll: true });
            }
          }}
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
            {options.map((o) => (
              <DropdownMenu.RadioItem key={o.value} value={o.value} disabled={o.disabled} className="menu-item"
                ref={o.value === initialFocusValue ? initialOptionRef : undefined}>
                <span className="menu-item-check">
                  <DropdownMenu.ItemIndicator>
                    <Check size={14} />
                  </DropdownMenu.ItemIndicator>
                </span>
                {o.icon}
                <span className="grow">{o.label}</span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
