import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ImagePlus, Sparkles } from "lucide-react";
import { DialogContent } from "./ui/Dialog";
import { Field, Input, Textarea } from "./ui/Field";
import { Button } from "./ui/Button";
import { Segmented } from "./ui/Segmented";
import { useLang } from "../i18n";
import type { Opportunity } from "../data/types";
import { findImportedOpportunity } from "../lib/job-import-identity";
import { normalizeHttpUrl } from "../lib/linkify";
import { IMAGE_MAX_BYTES, isImage, toDataUrl } from "../lib/image-input";
import { applyIntakeIdentity, emptyOpportunityDraft, type IntakeIdentity, type OpportunityDraft } from "../lib/opportunity-intake";
import "../styles/opportunity-intake.css";

type Source = "paste" | "link" | "image";
type Progress = "image" | "link" | "extract" | null;

export interface OpportunityIntakeRuntime {
  readLink: (url: string, signal: AbortSignal) => Promise<Pick<OpportunityDraft, "company" | "role" | "jd" | "url" | "location"> | null>;
  readImage: (data: string, signal: AbortSignal) => Promise<string>;
  identify: (draft: OpportunityDraft, signal: AbortSignal) => Promise<IntakeIdentity>;
  currentOpportunities: () => readonly Opportunity[];
  create: (draft: OpportunityDraft, analyze: boolean) => void;
  openExisting: (id: string) => void;
  describeError: (error: unknown) => string;
}

/** Source reading produces a local draft; only the review actions can save it. */
export function AddOpportunityDialogView({ open, onOpenChange, returnFocusRef, queuedImport, opportunities, hasSession, runtime, initialText = "" }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement>;
  queuedImport?: ReactNode;
  opportunities: readonly Opportunity[];
  hasSession: boolean;
  runtime: OpportunityIntakeRuntime;
  /** Development previews may supply fictional source material without account state. */
  initialText?: string;
}) {
  const { t } = useLang();
  const [source, setSource] = useState<Source>("paste");
  const [review, setReview] = useState(false);
  const [text, setText] = useState(initialText);
  const [link, setLink] = useState("");
  const [image, setImage] = useState<{ data: string; name: string } | null>(null);
  const [draft, setDraft] = useState<OpportunityDraft>(emptyOpportunityDraft);
  const [progress, setProgress] = useState<Progress>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [error, setError] = useState("");
  const [recognized, setRecognized] = useState(false);
  const sourceInput = useRef<HTMLTextAreaElement>(null);
  const companyInput = useRef<HTMLInputElement>(null);
  const readRequest = useRef<AbortController | null>(null);
  const imageVersion = useRef(0);
  const submitted = useRef(false);
  const busy = progress !== null || imageLoading;
  const duplicate = findImportedOpportunity(opportunities, draft);
  const identityReady = !!draft.company.trim() && !!draft.role.trim();
  const enoughJd = draft.jd.trim().length >= 40;

  const cancelReading = () => {
    readRequest.current?.abort();
    readRequest.current = null;
    imageVersion.current += 1;
    setProgress(null);
    setImageLoading(false);
  };
  useEffect(() => () => {
    readRequest.current?.abort();
    imageVersion.current += 1;
  }, []);
  useEffect(() => {
    if (review && !busy) companyInput.current?.focus();
  }, [review, busy]);
  useEffect(() => {
    if (open) return;
    cancelReading();
    setSource("paste");
    setReview(false);
    setText(initialText);
    setLink("");
    setImage(null);
    setDraft(emptyOpportunityDraft());
    setError("");
    setRecognized(false);
    submitted.current = false;
  }, [open]);

  const close = () => {
    cancelReading();
    onOpenChange(false);
  };
  const pickImage = async (file: File) => {
    if (busy) return;
    setError("");
    setImage(null);
    if (!isImage(file)) { setError(t("intake_image_type")); return; }
    if (file.size > IMAGE_MAX_BYTES) { setError(t("intake_image_size")); return; }
    const version = ++imageVersion.current;
    setImageLoading(true);
    try {
      const data = await toDataUrl(file);
      if (imageVersion.current !== version) return;
      setImage({ data, name: file.name });
      setSource("image");
    } catch {
      if (imageVersion.current === version) setError(t("intake_image_failed"));
    } finally {
      if (imageVersion.current === version) setImageLoading(false);
    }
  };

  const identify = async () => {
    if (readRequest.current || imageLoading) return;
    const controller = new AbortController();
    readRequest.current = controller;
    setError("");
    setRecognized(false);
    let next = { ...emptyOpportunityDraft(), jd: text.trim() };
    try {
      if (source === "link") {
        setProgress("link");
        const found = await runtime.readLink(link, controller.signal);
        if (controller.signal.aborted) return;
        if (!found) { setError(t("gen_link_unknown")); return; }
        next = { ...next, company: found.company, role: found.role, jd: found.jd, url: found.url, location: found.location };
      } else if (source === "image") {
        if (!image) return;
        setProgress("image");
        const found = await runtime.readImage(image.data, controller.signal);
        if (controller.signal.aborted) return;
        next.jd = found;
      }
      if (next.jd.trim().length < 40) { setError(t("err_jd_short")); return; }
      // Keep readable material editable if field extraction fails or is canceled.
      setDraft(next);
      setReview(true);
      setProgress("extract");
      const identity = await runtime.identify(next, controller.signal);
      if (controller.signal.aborted) return;
      setDraft(applyIntakeIdentity(next, identity));
      setRecognized(true);
    } catch (cause) {
      if (!controller.signal.aborted) setError(runtime.describeError(cause));
    } finally {
      if (readRequest.current === controller) {
        readRequest.current = null;
        setProgress(null);
      }
    }
  };

  const save = (analyze: boolean) => {
    if (submitted.current || busy || !identityReady || !hasSession) return;
    const url = draft.url.trim() ? normalizeHttpUrl(draft.url) ?? "" : "";
    if (draft.url.trim() && !url) { setError(t("intake_url_invalid")); return; }
    // Read current store at the write boundary, including changes from other tabs.
    const existing = findImportedOpportunity(runtime.currentOpportunities(), { ...draft, url });
    if (existing) { setError(t("intake_duplicate")); return; }
    submitted.current = true;
    runtime.create({ ...draft, url }, analyze);
    close();
  };

  const update = (key: keyof OpportunityDraft, value: string) => setDraft(current => ({ ...current, [key]: value }));
  const canIdentify = source === "image" ? !!image : source === "link" ? !!link.trim() : text.trim().length >= 40;
  return (
    <Dialog.Root open={open} onOpenChange={value => value ? onOpenChange(true) : close()}>
      <DialogContent
        className="dlg-gen intake-dialog"
        title={t(review ? "intake_review_title" : "add_role_title")}
        description={t(review ? "intake_review_help" : "intake_source_help")}
        closeLabel={t("cancel")}
        initialFocusRef={sourceInput}
        returnFocusRef={returnFocusRef}
        onPaste={event => {
          if (review || busy) return;
          const file = Array.from(event.clipboardData.files).find(isImage);
          if (file) { event.preventDefault(); void pickImage(file); }
        }}
        footer={<>
          <Button variant="ghost" size="md" onClick={close}>{t("cancel")}</Button>
          {busy ? <Button variant="secondary" size="md" onClick={cancelReading}>{t("intake_stop")}</Button> : review ? <>
            <Button variant="secondary" size="md" onClick={() => save(false)} disabled={!identityReady || !!duplicate || !hasSession}>{t("intake_confirm")}</Button>
            <Button variant="primary" size="md" icon={<Sparkles size={15} />} onClick={() => save(true)} disabled={!identityReady || !enoughJd || !!duplicate || !hasSession}>{t("intake_confirm_analyze")}</Button>
          </> : <>
            <Button variant="secondary" size="md" onClick={() => {
              setDraft({ ...emptyOpportunityDraft(), jd: source === "paste" ? text : "" });
              setError(""); setRecognized(false); setReview(true);
            }}>{t("intake_manual")}</Button>
            <Button variant="primary" size="md" icon={<Sparkles size={15} />} onClick={() => void identify()} disabled={!canIdentify || !hasSession}>{t("intake_identify")}</Button>
          </>}
        </>}
      >
        {review ? <>
          <div className="intake-review-top">
            <Button variant="ghost" size="sm" icon={<ArrowLeft size={14} />} disabled={busy} onClick={() => { setReview(false); setError(""); }}>{t("intake_back")}</Button>
            {recognized && <span className="gen-hint" role="status">{t("intake_recognized")}</span>}
          </div>
          <div className="gen-two">
            <Field label={t("add_role_company")} required><Input ref={companyInput} value={draft.company} disabled={busy} onChange={event => update("company", event.target.value)} /></Field>
            <Field label={t("add_role_role")} required><Input value={draft.role} disabled={busy} onChange={event => update("role", event.target.value)} /></Field>
          </div>
          <Field label={t("add_role_jd")} hint={!enoughJd ? t("intake_short_body") : undefined}>
            <Textarea rows={8} value={draft.jd} disabled={busy} onChange={event => update("jd", event.target.value)} />
          </Field>
          {draft.url && <Field label={t("gen_tab_link")}><Input value={draft.url} readOnly /></Field>}
          <Field label={t("gen_notes")}><Input value={draft.notes} disabled={busy} placeholder={t("gen_notes_ph")} onChange={event => update("notes", event.target.value)} /></Field>
          {!identityReady && !busy && <p className="gen-hint">{t("gen_identity_required")}</p>}
          {duplicate && <div className="intake-duplicate" role="status">
            <p>{t("intake_duplicate")}</p>
            <Button size="sm" variant="secondary" onClick={() => { close(); runtime.openExisting(duplicate.id); }}>{t("intake_open_existing")}</Button>
          </div>}
        </> : <>
          {queuedImport}
          <Segmented ariaLabel={t("ui_material_source")} size="sm" value={source} onChange={value => { if (!busy) { setSource(value); setError(""); } }} options={[
            { value: "paste" as const, label: t("gen_tab_paste"), disabled: busy },
            { value: "link" as const, label: t("gen_tab_link"), disabled: busy },
            { value: "image" as const, label: t("intake_image"), disabled: busy },
          ]} />
          {source === "paste" ? <Field label={t("add_role_jd")}><Textarea ref={sourceInput} rows={8} value={text} disabled={busy} placeholder={t("gen_jd_ph")} onChange={event => setText(event.target.value)} /></Field> : source === "link" ?
            <Field label={t("gen_tab_link")}><Input value={link} disabled={busy} placeholder={t("gen_link_ph")} onChange={event => setLink(event.target.value)} /></Field> : <>
              <Field label={t("intake_image")} hint={t("intake_image_help")}>
                <Input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void pickImage(file); }} />
              </Field>
              {image ? <figure className="intake-image-preview"><img src={image.data} alt={t("intake_image_preview")} /><figcaption>{image.name}</figcaption></figure> : <p className="intake-image-empty"><ImagePlus size={20} aria-hidden="true" />{t("intake_image_paste")}</p>}
            </>}
        </>}
        {busy && <p className="gen-step" role="status" aria-live="polite">{t(progress === "image" ? "intake_reading_image" : progress === "link" ? "intake_reading_link" : progress === "extract" ? "intake_extracting" : "loading")}</p>}
        {error && <p className="gen-err" role="alert">{error}</p>}
        {!hasSession && <p className="gen-hint">{t("err_login_needed")}</p>}
      </DialogContent>
    </Dialog.Root>
  );
}
