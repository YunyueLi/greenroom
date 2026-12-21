import React from "react";
import { Loader2 } from "lucide-react";

/* ---- Button ----------------------------------------------------------------- */
export type BtnVariant = "primary" | "secondary" | "ghost" | "subtle" | "danger";
export type BtnSize = "sm" | "md" | "lg";
export const Button = React.forwardRef<
  HTMLButtonElement,
  {
    variant?: BtnVariant;
    size?: BtnSize;
    icon?: React.ReactNode;
    trailing?: React.ReactNode;
    full?: boolean;
    /** Blocks repeat activation without replacing the accessible action name. */
    loading?: boolean;
    children?: React.ReactNode;
  } & React.ButtonHTMLAttributes<HTMLButtonElement>
>(function Button(
  { variant = "secondary", size = "md", icon, trailing, children, className = "", full, loading = false, disabled, type = "button", ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`btn btn-${variant} btn-${size} ${full ? "btn-full" : ""} ${className}`}
      {...rest}
    >
      {(loading || icon) && <span className="btn-i" aria-hidden="true">{loading ? <Loader2 size={16} className="spin" /> : icon}</span>}
      {children && <span className="btn-t">{children}</span>}
      {trailing && <span className="btn-i btn-i-trail" aria-hidden="true">{trailing}</span>}
    </button>
  );
});

export const IconButton = React.forwardRef<
  HTMLButtonElement,
  {
    label: string;
    active?: boolean;
    children: React.ReactNode;
  } & React.ButtonHTMLAttributes<HTMLButtonElement>
>(function IconButton({ label, active, children, className = "", type = "button", ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={`iconbtn ${active ? "is-active" : ""} ${className}`}
      aria-label={label}
      {...rest}
    >
      {children}
    </button>
  );
});
