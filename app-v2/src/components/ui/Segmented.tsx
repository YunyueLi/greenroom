import React from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

/** One mutually exclusive setting/filter. Use tabs only for associated tab panels. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  ariaLabel,
  id,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  ariaLabel: string;
  id?: string;
}) {
  const refs = React.useRef(new Map<T, HTMLButtonElement>());
  const enabled = options.filter((option) => !option.disabled);
  const tabValue = enabled.find((option) => option.value === value)?.value ?? enabled[0]?.value;
  const move = (event: React.KeyboardEvent<HTMLButtonElement>, current: T) => {
    if (event.altKey || event.ctrlKey || event.metaKey || !enabled.length) return;
    const index = enabled.findIndex((option) => option.value === current);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = enabled.length - 1;
    else if (["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) {
      const forward = event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight");
      next = (index + (forward ? 1 : -1) + enabled.length) % enabled.length;
    } else return;
    event.preventDefault();
    refs.current.get(enabled[next].value)?.focus();
    onChange(enabled[next].value);
  };
  return (
    <div id={id} className={`seg seg-${size}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          ref={(node) => {
            if (node) refs.current.set(option.value, node);
            else refs.current.delete(option.value);
          }}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          disabled={option.disabled}
          tabIndex={option.value === tabValue ? 0 : -1}
          className={`seg-item ${option.value === value ? "is-on" : ""}`}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => move(event, option.value)}
        >
          {option.icon && <span aria-hidden="true">{option.icon}</span>}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}
