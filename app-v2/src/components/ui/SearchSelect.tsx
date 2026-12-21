import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search, Plus } from "lucide-react";

export function SearchSelect<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  searchPlaceholder,
  emptyLabel,
  placeholder = "",
  allowCustom = false,
  customLabel,
  disabled,
  id,
  portalContainer,
  popoverClassName = "",
}: {
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  searchPlaceholder: string;
  emptyLabel: string;
  placeholder?: string;
  allowCustom?: boolean;
  customLabel?: (value: string) => string;
  disabled?: boolean;
  id?: string;
  portalContainer?: HTMLElement | null;
  popoverClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const outside = useRef(false);
  const composing = useRef(false);
  const listId = React.useId();
  const current = options.find((option) => option.value === value);
  const normalize = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase();
  const filtered = useMemo(() => {
    const needle = normalize(query);
    return options.filter((option) => !needle || normalize(`${option.label} ${option.value}`).includes(needle));
  }, [options, query]);
  const customValue = query.normalize("NFKC").trim();
  const canUseCustom =
    allowCustom &&
    !!customValue &&
    !options.some(
      (option) =>
        normalize(option.value) === normalize(customValue) || normalize(option.label) === normalize(customValue),
    );
  const choices = [
    ...filtered.map((option) => ({ ...option, custom: false })),
    ...(canUseCustom
      ? [
          {
            value: customValue as T,
            label: customLabel?.(customValue) ?? customValue,
            disabled: false,
            custom: true,
          },
        ]
      : []),
  ];
  const active = choices[activeIndex];
  useLayoutEffect(() => {
    if (!open) return;
    const selected = filtered.findIndex((option) => option.value === value && !option.disabled);
    const first = filtered.findIndex((option) => !option.disabled);
    setActiveIndex(selected >= 0 ? selected : first >= 0 ? first : canUseCustom ? filtered.length : -1);
  }, [filtered, open, value, canUseCustom]);
  useEffect(() => {
    if (open && activeIndex >= 0)
      document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId, open]);
  const choose = (next: T) => {
    setOpen(false);
    setQuery("");
    onChange(next);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) outside.current = false;
        else {
          setQuery("");
          composing.current = false;
        }
      }}
    >
      <Popover.Trigger asChild disabled={disabled}>
        <button ref={triggerRef} id={id} type="button" className="sel search-select-trigger" aria-label={ariaLabel}>
          <span className={`sel-l truncate${current || value ? "" : " is-placeholder"}`}>
            {current?.label || value || placeholder}
          </span>
          <ChevronDown size={14} className="sel-caret" aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal container={portalContainer ?? undefined}>
        <Popover.Content
          className={`menu search-select-popover ${popoverClassName}`}
          aria-label={ariaLabel}
          align="start"
          sideOffset={6}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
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
          <div className="search-select-search">
            <Search size={15} aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              onKeyDown={(event) => {
                if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const enabled = choices
                    .map((option, index) => (option.disabled ? -1 : index))
                    .filter((index) => index >= 0);
                  if (!enabled.length) return;
                  const currentIndex = enabled.indexOf(activeIndex);
                  const next =
                    event.key === "ArrowDown"
                      ? currentIndex + 1
                      : currentIndex < 0
                        ? enabled.length - 1
                        : currentIndex - 1;
                  setActiveIndex(enabled[(next + enabled.length) % enabled.length]);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (active && !active.disabled) choose(active.value);
                } else if (event.key === "Tab") {
                  // Return to the trigger synchronously, then let native Tab move
                  // to its next/previous neighbour. Options are not extra stops.
                  triggerRef.current?.focus({ preventScroll: true });
                  outside.current = true;
                  setOpen(false);
                  setQuery("");
                }
              }}
              placeholder={searchPlaceholder}
              role="combobox"
              aria-label={searchPlaceholder}
              aria-autocomplete="list"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
            />
          </div>
          <div className="search-select-list" id={listId} role="listbox" aria-label={ariaLabel}>
            {choices.map((option, index) => (
              <button
                type="button"
                tabIndex={-1}
                className={`menu-item search-select-option${index === activeIndex ? " is-active" : ""}${option.custom ? " search-select-custom" : ""}`}
                id={`${listId}-${index}`}
                key={option.custom ? `custom-${option.value}` : option.value}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                disabled={option.disabled}
                onPointerMove={(event) => {
                  if (!option.disabled && (event.movementX || event.movementY)) setActiveIndex(index);
                }}
                onClick={() => choose(option.value)}
              >
                <span className="menu-item-check" aria-hidden="true">
                  {option.custom ? <Plus size={14} /> : option.value === value && <Check size={14} />}
                </span>
                <span className="grow">{option.label}</span>
                {!option.custom && option.value !== option.label && (
                  <span className="search-select-code">{option.value}</span>
                )}
              </button>
            ))}
          </div>
          {!choices.length && (
            <p className="search-select-empty" role="status">
              {emptyLabel}
            </p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
