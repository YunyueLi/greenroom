import React, { useLayoutEffect, useRef, useState } from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

interface PillMetrics {
  x: number;
  y: number;
  w: number;
  h: number;
  ready: boolean;
}

/** Mutually exclusive setting/filter control with GPU-composited sliding selection continuity. */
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
  const groupRef = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const [pill, setPill] = useState<PillMetrics>({ x: 0, y: 0, w: 0, h: 0, ready: false });
  const [animate, setAnimate] = useState(false);

  const enabled = options.filter((option) => !option.disabled);
  const tabValue = enabled.find((option) => option.value === value)?.value ?? enabled[0]?.value;

  const measure = (withTransition: boolean) => {
    const active = refs.current.get(value);
    const group = groupRef.current;
    if (!active || !group || active.offsetWidth === 0) return;
    const next = {
      x: active.offsetLeft,
      y: active.offsetTop,
      w: active.offsetWidth,
      h: active.offsetHeight,
      ready: true,
    };
    setAnimate(withTransition);
    setPill((prev) =>
      prev.ready && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next,
    );
  };

  useLayoutEffect(() => {
    measure(pill.ready);
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(group);
    return () => observer.disconnect();
  }, [value, options.length]);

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
    <div
      ref={groupRef}
      id={id}
      className={`seg seg-${size}${pill.ready ? " has-pill" : ""}`}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {pill.ready && (
        <span
          aria-hidden="true"
          className={`seg-pill${animate ? " is-animated" : ""}`}
          style={{
            width: `${pill.w}px`,
            height: `${pill.h}px`,
            transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`,
          }}
        />
      )}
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
