import { useState } from "react";
import { Field, Textarea } from "../ui/Field";
import { Button } from "../primitives";
import { useLang } from "../../i18n";
import { MEMORY_CHARS, useAssistantMemory, writeAssistantMemory } from "../../lib/assistant-memory";

export function MemorySettings() {
  const { t } = useLang();
  const memory = useAssistantMemory();
  const [edit, setEdit] = useState<{ before: string; after: string } | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const value = edit?.after ?? memory;
  const save = (after: string) => {
    try {
      writeAssistantMemory(edit?.before ?? memory, after);
      setEdit(null);
      setError("");
      setStatus(t("memory_saved"));
    } catch (cause) {
      setError(t(cause instanceof Error && cause.message.startsWith("Memory changed") ? "memory_conflict" : "memory_save_failed"));
      setStatus("");
    }
  };
  return <section className="set-memory">
    <Field label={t("memory_title")} hint={t("memory_hint")} error={error}>
      <Textarea rows={6} value={value} maxLength={MEMORY_CHARS} placeholder={t("memory_empty")}
        onChange={event => { setEdit({ before: edit?.before ?? memory, after: event.target.value }); setStatus(""); }} />
    </Field>
    <div className="set-memory-actions">
      <Button variant="primary" disabled={value === memory} onClick={() => save(value)}>{t("memory_save")}</Button>
      {edit && <Button onClick={() => { setEdit(null); setError(""); }}>{t("cancel")}</Button>}
      <Button disabled={!memory && !value} onClick={() => save("")}>{t("memory_delete")}</Button>
    </div>
    <p role="status" className="ui-field-hint">{status}</p>
  </section>;
}
