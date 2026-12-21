import React, { createContext, useContext, useId } from "react";

type FieldContext = { id: string; describedBy?: string; invalid: boolean; required: boolean };
const Context = createContext<FieldContext | null>(null);
const joinIds = (...values: (string | undefined)[]) =>
  [...new Set(values.filter(Boolean).flatMap((value) => value!.split(/\s+/)))].join(" ") || undefined;

/** One labelled control. Keep hints and validation next to their owning field. */
export function Field({
  id,
  label,
  hint,
  error,
  required = false,
  className = "",
  children,
}: {
  id?: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const generated = useId();
  const fieldId = id ?? `field-${generated}`;
  const describedBy = joinIds(hint ? `${fieldId}-hint` : undefined, error ? `${fieldId}-error` : undefined);
  return (
    <Context.Provider value={{ id: fieldId, describedBy, invalid: !!error, required }}>
      <div className={`dlg-row ui-field ${className}`}>
        <label className="dlg-l" htmlFor={fieldId}>
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </label>
        {children}
        {hint && (
          <p className="ui-field-hint" id={`${fieldId}-hint`}>
            {hint}
          </p>
        )}
        {error && (
          <p className="ui-field-error" id={`${fieldId}-error`} role="alert">
            {error}
          </p>
        )}
      </div>
    </Context.Provider>
  );
}
function useFieldAttributes(props: React.AriaAttributes & { id?: string; required?: boolean }) {
  const field = useContext(Context);
  return {
    id: props.id ?? field?.id,
    required: props.required ?? field?.required,
    "aria-invalid": props["aria-invalid"] ?? (field?.invalid || undefined),
    "aria-describedby": joinIds(field?.describedBy, props["aria-describedby"]),
  };
}
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className = "", ...props },
  ref,
) {
  const attributes = useFieldAttributes(props);
  return <input {...props} {...attributes} className={`dlg-input ${className}`} ref={ref} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className = "", ...props }, ref) {
    const attributes = useFieldAttributes(props);
    return <textarea {...props} {...attributes} className={`dlg-textarea ${className}`} ref={ref} />;
  },
);
