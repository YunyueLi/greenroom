import { useEffect, useMemo, useState, useSyncExternalStore, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { DialogContent } from "../ui/Dialog";
import { Button, IconButton } from "../ui/Button";
import { Pill, SourceChip } from "../primitives";
import { Field, Input, Textarea } from "../ui/Field";
import { Segmented } from "../ui/Segmented";
import { Select } from "../ui/Select";
import { ErrorNote } from "../ui/feedback";
import { ConfirmDialog } from "../ConfirmDialog";
import { useApp } from "../shell/app-context";
import { useLang } from "../../i18n";

import {
  subscribe,
  getVersion,
  addStory,
  applyStoryImport,
  chooseStoryImport,
  editStoryImport,
  getWorkspace,
  patchStoryImport,
  undoStoryImport,
} from "../../data/store";
import type { Story } from "../../data/types";
import { blankStory } from "../../lib/stories";
import { planStory, storyFingerprint, storyNeedsReview } from "../../lib/story-reconcile";
import {
  prepareStoryImport,
  publishStoryImportReceipt,
  reusableStoryImport,
  storyImportSource,
  storyImportSummary,
} from "../../lib/story-import";
import { cancelRun, getRun, startRun, useRun } from "../../lib/runs";
import { getSession } from "../../lib/auth";
import { createHostedOperation } from "../../lib/api";
import { errText } from "../../lib/err-text";
import { PER_CALL } from "../../lib/credits";
import { syncLatest, useSyncStatus } from "../../lib/sync";

/** The same fields are used to review generated evidence and edit an existing story. */
export function StoryFields({ value, onChange }: { value: Story; onChange: (value: Story) => void }) {
  const { t } = useLang();
  const set = (patch: Partial<Story>) => onChange({ ...value, ...patch });
  return (
    <div className="story-fields">
      <Field label={t("story_f_title")} required>
        <Input value={value.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="story-field-pair">
        <Field label={t("story_f_org")}>
          <Input value={value.org} onChange={(e) => set({ org: e.target.value })} />
        </Field>
        <Field label={t("story_f_period")}>
          <Input value={value.period} onChange={(e) => set({ period: e.target.value })} />
        </Field>
      </div>
      <Field label={t("story_f_facts")} hint={t("story_import_facts_hint")}>
        <Textarea
          rows={5}
          value={value.facts.join("\n")}
          onChange={(e) => set({ facts: e.target.value.split("\n") })}
        />
      </Field>
      <fieldset className="story-metric-fields">
        <legend>{t("story_metrics")}</legend>
        {value.metrics.map((metric, index) => (
          <div className="story-metric-row" key={index}>
            <Field label={t("story_import_value")}>
              <Input
                value={metric.value}
                onChange={(e) =>
                  set({ metrics: value.metrics.map((m, i) => (i === index ? { ...m, value: e.target.value } : m)) })
                }
              />
            </Field>
            <Field label={t("story_import_metric")}>
              <Input
                value={metric.label}
                onChange={(e) =>
                  set({ metrics: value.metrics.map((m, i) => (i === index ? { ...m, label: e.target.value } : m)) })
                }
              />
            </Field>
            <IconButton
              label={t("story_import_remove_metric")}
              onClick={() => set({ metrics: value.metrics.filter((_, i) => i !== index) })}
            >
              <Trash2 size={15} />
            </IconButton>
          </div>
        ))}
        <Button
          size="sm"
          variant="ghost"
          icon={<Plus size={14} />}
          onClick={() => set({ metrics: [...value.metrics, { value: "", label: "" }] })}
        >
          {t("story_import_add_metric")}
        </Button>
      </fieldset>
      <details className="story-advice">
        <summary>{t("story_import_advice")}</summary>
        <Field label={t("story_tellas")}>
          <Textarea rows={2} value={value.tellAs} onChange={(e) => set({ tellAs: e.target.value })} />
        </Field>
        <Field label={t("story_avoid")}>
          <Textarea rows={2} value={value.avoid} onChange={(e) => set({ avoid: e.target.value })} />
        </Field>
        <Field label={t("story_bestfor")}>
          <Textarea
            rows={2}
            value={value.bestFor.join("\n")}
            onChange={(e) => set({ bestFor: e.target.value.split("\n") })}
          />
        </Field>
        <Field label={t("story_traps")}>
          <Textarea
            rows={2}
            value={value.traps.join("\n")}
            onChange={(e) => set({ traps: e.target.value.split("\n") })}
          />
        </Field>
        <Field label={t("story_import_gap")}>
          <Textarea rows={2} value={value.risk || ""} onChange={(e) => set({ risk: e.target.value })} />
        </Field>
      </details>
    </div>
  );
}

export function StoryImportDialog({
  open,
  onOpenChange,
  returnFocusRef,
  requestedId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: React.RefObject<HTMLElement>;
  requestedId?: string | null;
}) {
  const { t } = useLang();
  const { openResume, toast } = useApp();
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const w = getWorkspace();
  const sync = useSyncStatus();
  const run = useRun("extract-stories");
  const [mode, setMode] = useState<"extract" | "manual">("extract");
  const [activeId, setActiveId] = useState<string>();
  const [fresh, setFresh] = useState(false);
  const [sourceId, setSourceId] = useState(w.activeSetId ?? "");
  const [detailId, setDetailId] = useState<string>();
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [editingCandidate, setEditingCandidate] = useState<Story | null>(null);
  const candidateEditorReturnRef = useRef<HTMLElement | null>(null);
  const [manual, setManual] = useState(() => blankStory({ title: "", org: "", period: "", facts: [] }, []));
  const draft = fresh
    ? undefined
    : w.storyImports?.find((d) => (activeId ? d.id === activeId : d.status !== "discarded"));
  const busy = run?.phase === "running" && (!draft || draft.operationId === run.operationId);
  const review = draft?.status === "review";
  const plans = useMemo(
    () =>
      draft?.candidates.map((story) => ({
        story,
        plan: planStory(story, w.stories),
        needsReview: storyNeedsReview(story, draft.source.text),
      })) ?? [],
    [draft, w.stories],
  );
  const selected = plans.filter((p) => {
    const choice = draft?.choices[p.story.id];
    return (
      choice?.selected &&
      !draft?.processedCandidates?.includes(p.story.id) &&
      choice.signature === p.plan.signature &&
      p.plan.kind !== "existing" &&
      (p.plan.kind !== "conflict" || choice.separate || choice.replaceExisting) &&
      (!p.needsReview || choice.reviewed)
    );
  });
  const displayKind = (p: (typeof plans)[number]) => {
    if (draft?.processedCandidates?.includes(p.story.id)) return "existing";
    const choice = draft?.choices[p.story.id];
    if (p.needsReview && !choice?.reviewed) return "conflict";
    if (choice?.replaceExisting) return "update";
    if (choice?.separate) return "new";
    return p.plan.kind;
  };
  const pendingCount = plans.filter((p) => p.plan.kind !== "existing" && !draft?.processedCandidates?.includes(p.story.id)).length;
  const currentSource = storyImportSource(sourceId || undefined);
  useEffect(() => {
    if (!w.resumeSets?.some((s) => s.id === sourceId)) setSourceId(w.activeSetId ?? w.resumeSets?.[0]?.id ?? "");
  }, [w.resumeSets, w.activeSetId, sourceId]);
  useEffect(() => {
    if (open && requestedId) {
      setActiveId(requestedId);
      setFresh(false);
      setMode("extract");
    }
  }, [open, requestedId]);

  const begin = () => {
    if (busy) return;
    setError("");
    const restoring = draft && ["failed", "running", "canceled"].includes(draft.status);
    const source = restoring ? draft.source : currentSource;
    if (!source) {
      openResume();
      return;
    }
    if (source.text.length > 64_000) {
      setError(t("story_import_too_long"));
      return;
    }
    if (!getSession()) {
      setError(t("err_login_needed"));
      return;
    }
    const reusable = reusableStoryImport(source.artifactId);
    if (reusable?.status === "review") {
      setActiveId(reusable.id);
      setFresh(false);
      return;
    }
    const operation = createHostedOperation(
      "story-import",
      draft?.status === "failed" || draft?.status === "running" ? { operationId: draft.operationId } : undefined,
    );
    const id = "story-import-" + storyFingerprint([source.artifactId, operation.operationId]);
    setActiveId(id);
    setFresh(false);
    setDetailId(undefined);
    startRun({
      key: "extract-stories",
      kind: "extract",
      operationId: operation.operationId,
      title: t("story_import_running_title", { name: source.label }),
      steps: [t("run_extract_s1")],
      link: { kind: "screen", id: `/app/stories?import=${encodeURIComponent(id)}`, label: t("story_import_view") },
      job: async (ctl) => {
        const current = getRun("extract-stories");
        const value = await prepareStoryImport({
          source,
          signal: ctl.signal,
          operation: { operationId: ctl.operationId, userOperationId: ctl.operationId },
          commit: ctl.commit,
          conversation:
            current?.threadId && current.msgId ? { threadId: current.threadId, msgId: current.msgId } : undefined,
        });
        return storyImportSummary(value, t);
      },
    });
  };
  const apply = () => {
    if (!draft) return;
    const result = applyStoryImport(draft.id);
    if (!result.ok) {
      setError(t("story_import_changed"));
      return;
    }
    const applied = getWorkspace().storyImports!.find((d) => d.id === draft.id)!;
    publishStoryImportReceipt(applied, t);
    setError("");
    void syncLatest();
  };
  const saveManual = () => {
    const value = {
      ...manual,
      title: manual.title.trim(),
      facts: manual.facts.map((f) => f.trim()).filter(Boolean),
      metrics: manual.metrics.filter((m) => m.value.trim() && m.label.trim()),
    };
    addStory(value);
    toast(t("story_added", { n: 1 }), { tone: "success" });
    setManual(blankStory({ title: "", org: "", period: "", facts: [] }, []));
    onOpenChange(false);
  };
  const footer = (
    <>
      <Button variant="ghost" onClick={() => onOpenChange(false)}>
        {t(busy ? "story_import_background_action" : review ? "story_import_later" : "close")}
      </Button>
      {mode === "manual" ? (
        <Button variant="primary" onClick={saveManual} disabled={!manual.title.trim()}>
          {t("story_add")}
        </Button>
      ) : busy ? (
        <Button variant="secondary" onClick={() => cancelRun("extract-stories")}>
          {t("story_import_stop")}
        </Button>
      ) : review ? (
        <Button
          variant="primary"
          onClick={apply}
          disabled={!selected.length && plans.some((p) => p.plan.kind !== "existing")}
        >
          {selected.length ? t("story_import_save_count", { n: selected.length }) : t("story_import_keep")}
        </Button>
      ) : null}
    </>
  );
  const displayed = [...plans].sort((a, b) => Number(a.plan.kind === "existing") - Number(b.plan.kind === "existing"));
  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <DialogContent
          title={t(review ? "story_import_review_title" : "story_add")}
          closeLabel={t("close")}
          className="story-import-dialog"
          returnFocusRef={returnFocusRef}
          footer={footer}
        >
          {(!draft || mode === "manual") && (
            <Segmented
              ariaLabel={t("ui_material_source")}
              value={mode}
              onChange={setMode}
              options={[
                { value: "extract", label: t("story_from_resume") },
                { value: "manual", label: t("story_write_one") },
              ]}
            />
          )}
          {error && <ErrorNote text={error} retryLabel={t("story_import_review_again")} onRetry={() => setError("")} />}
          {mode === "manual" ? (
            <StoryFields value={manual} onChange={setManual} />
          ) : (
            <>
              {draft && (
                <div className="story-import-source">
                  <SourceChip
                    kind="resume"
                    label={draft.source.label}
                    date={t("story_import_revision", { n: draft.source.revision })}
                    included
                    onClick={draft.source.text ? () => setShowSource((v) => !v) : undefined}
                  />
                  <Menu.Root>
                    <Menu.Trigger asChild>
                      <IconButton label={t("story_import_more")} disabled={busy}>
                        <MoreHorizontal size={17} />
                      </IconButton>
                    </Menu.Trigger>
                    <Menu.Portal>
                      <Menu.Content className="menu" align="end" sideOffset={6}>
                        <Menu.Item
                          className="menu-item"
                          onSelect={() => {
                            setFresh(true);
                            setActiveId(undefined);
                            setError("");
                            setShowSource(false);
                          }}
                        >
                          {t("story_import_other_source")}
                        </Menu.Item>
                        {review && (
                          <Menu.Item className="menu-item" onSelect={() => setDiscard(true)}>
                            {t("story_import_discard")}
                          </Menu.Item>
                        )}
                      </Menu.Content>
                    </Menu.Portal>
                  </Menu.Root>
                </div>
              )}
              {showSource && draft?.source.text && (
                <section className="story-source-preview" aria-label={t("story_import_view_source")}>
                  <pre>{draft.source.text}</pre>
                </section>
              )}
              {busy ? (
                <div className="story-import-empty" role="status" aria-live="polite" aria-busy="true">
                  <p>{t("story_extracting")}</p>
                  <p>{t("story_import_background")}</p>
                </div>
              ) : draft?.status === "applied" ? (
                <div className="story-import-empty" role="status">
                  <h3>{storyImportSummary(draft, t)}</h3>
                  <p>
                    {t(
                      sync.state === "ok" && (sync.at || "") >= draft.updatedAt
                        ? "story_import_synced"
                        : "story_import_sync_pending",
                    )}
                  </p>
                  <div className="story-import-actions">
                      {pendingCount > 0 && <Button variant="primary" onClick={() => { if (draft) patchStoryImport(draft.id, { status: "review" }); }}>{t("story_import_continue", { n: pendingCount })}</Button>}

                    <Button
                      onClick={() => {
                        if (undoStoryImport(draft.id)) {
                          publishStoryImportReceipt(getWorkspace().storyImports!.find((d) => d.id === draft.id)!, t);
                          void syncLatest();
                        } else setError(t("story_import_undo_changed"));
                      }}
                      disabled={draft.receipt?.undone}
                    >
                      {t("undo")}
                    </Button>
                    <Button
                      onClick={() => {
                        setFresh(true);
                        setActiveId(undefined);
                      }}
                    >
                      {t("story_import_new")}
                    </Button>
                  </div>
                </div>
              ) : review && plans.length ? (
                <>
                  <div className="story-import-summary" aria-label={t("story_import_summary")}>
                    <div className="story-import-counts">
                      {(["new", "update", "existing", "conflict"] as const).map((kind) => {
                        const count = plans.filter((p) => displayKind(p) === kind).length;
                        return (
                          count > 0 && (
                            <span key={kind}>
                              {t("story_import_" + (kind === "new" ? "create" : kind))} <b>{count}</b>
                            </span>
                          )
                        );
                      })}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        for (const p of plans)
                          if (displayKind(p) === "new")
                            chooseStoryImport(
                              draft.id,
                              p.story.id,
                              true,
                              draft.choices[p.story.id]?.reviewed,
                              draft.choices[p.story.id]?.separate,
                            );
                      }}
                    >
                      {t("story_import_select_new_short")}
                    </Button>
                  </div>
                  {draft.rejected > 0 && (
                    <ErrorNote
                      text={t("story_import_rejected", { n: draft.rejected })}
                      retryLabel={t("story_import_view_source")}
                      onRetry={() => setShowSource(true)}
                    />
                  )}
                  <div className="story-import-list" aria-label={t("story_import_candidates")}>
                    {displayed.map(({ story, plan, needsReview }) => {
                      const choice = draft.choices[story.id];
                      const available =
                        !draft.processedCandidates?.includes(story.id) &&
                        plan.kind !== "existing" &&
                        (plan.kind !== "conflict" || choice?.separate || choice?.replaceExisting) &&
                        (!needsReview || choice?.reviewed);
                      const checked = !!choice?.selected && choice.signature === plan.signature && available;
                      const expanded = detailId === story.id;
                      const kind = displayKind({ story, plan, needsReview });
                      const existing = w.stories.find((s) => s.id === plan.targetId);
                      return (
                        <article className={`story-candidate${expanded ? " is-open" : ""}`} key={story.id}>
                          <div className="story-candidate-heading">
                            <label className="story-candidate-select">
                              <input
                                type="checkbox"
                                className="ptbl-check"
                                aria-label={t("story_import_select", { name: story.title })}
                                checked={checked}
                                disabled={!available}
                                onChange={(e) =>
                                  chooseStoryImport(
                                    draft.id,
                                    story.id,
                                    e.target.checked,
                                    choice?.reviewed,
                                    choice?.separate,
                                  )
                                }
                              />
                            </label>
                            <Button
                              variant="ghost"
                              className="story-candidate-open"
                              trailing={<ChevronDown size={15} />}
                              aria-expanded={expanded}
                              aria-controls={`review-${story.id}`}
                              onClick={() => setDetailId(expanded ? undefined : story.id)}
                            >
                              <span className="story-candidate-title">
                                <strong>{story.title}</strong>
                                <Pill
                                  tone={
                                    kind === "new"
                                      ? "signal"
                                      : kind === "update"
                                        ? "blue"
                                        : kind === "conflict"
                                          ? "amber"
                                          : "neutral"
                                  }
                                >
                                  {t("story_import_" + (kind === "new" ? "create" : kind))}
                                </Pill>
                              </span>
                              <span className="story-candidate-meta">
                                <span>{story.org}</span>
                                <span className="num">{story.period}</span>
                              </span>
                              {!expanded && story.facts[0] && (
                                <span className="story-candidate-preview">{story.facts[0]}</span>
                              )}
                            </Button>
                          </div>
                          {expanded && (
                            <div className="story-candidate-detail" id={`review-${story.id}`}>
                              <section className="fsec">
                                <div className="story-detail-tools">
                                  <h4 className="fsec-h">{t("story_facts")}</h4>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    icon={<Pencil size={13} />}
                                    onClick={(event) => {
                                      candidateEditorReturnRef.current = event.currentTarget;
                                      setEditingCandidate(structuredClone(story));
                                    }}
                                  >
                                    {t("story_import_edit_content")}
                                  </Button>
                                </div>
                                <ul className="fsheet-facts">
                                  {story.facts.map((f, i) => (
                                    <li key={i}>{f}</li>
                                  ))}
                                </ul>
                              </section>
                              {story.metrics.length > 0 && (
                                <section className="fsec">
                                  <h4 className="fsec-h">{t("story_metrics")}</h4>
                                  <div className="fsheet-metrics">
                                    {story.metrics.map((m, i) => (
                                      <div className="fmetric" key={i}>
                                        <span className="fmetric-v num tnum">{m.value}</span>
                                        <span className="fmetric-l">{m.label}</span>
                                      </div>
                                    ))}
                                  </div>
                                </section>
                              )}
                              {existing && (
                                <details className="story-source-text" open={plan.kind === "conflict"}>
                                  <summary>{t("story_import_existing_detail")}</summary>
                                  <p>{existing.title}</p>
                                  <ul className="fsheet-facts">
                                    {existing.facts.map((f, i) => (
                                      <li key={i}>{f}</li>
                                    ))}
                                  </ul>
                                  {existing.metrics.map((m, i) => (
                                    <p key={i}>
                                      {m.value} {m.label}
                                    </p>
                                  ))}
                                </details>
                              )}
                              {(story.tellAs ||
                                story.avoid ||
                                story.risk ||
                                story.traps.length > 0 ||
                                story.bestFor.length > 0) && (
                                <details className="story-source-text">
                                  <summary>{t("story_import_advice")}</summary>
                                  <div className="story-advice-reading">
                                    {story.tellAs && <p>{story.tellAs}</p>}
                                    {story.avoid && <p>{story.avoid}</p>}
                                    {story.risk && <p>{story.risk}</p>}
                                    {story.bestFor.length > 0 && <p>{story.bestFor.join(" / ")}</p>}
                                    {story.traps.length > 0 && (
                                      <ul className="fsheet-facts">
                                        {story.traps.map((f, i) => (
                                          <li key={i}>{f}</li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                </details>
                              )}
                              <Button size="sm" variant="ghost" onClick={() => setShowSource((v) => !v)}>
                                {t("story_import_view_source")}
                              </Button>
                              {needsReview && (
                                <label className="story-confirm">
                                  <input
                                    type="checkbox"
                                    className="ptbl-check"
                                    checked={!!choice?.reviewed}
                                    onChange={(e) =>
                                      chooseStoryImport(draft.id, story.id, false, e.target.checked, choice?.separate)
                                    }
                                  />
                                  <span>{t("story_import_verified")}</span>
                                </label>
                              )}
                              {plan.kind === "conflict" && (
                                <label className="story-confirm">
                                  <input
                                    type="checkbox"
                                    className="ptbl-check"
                                    checked={!!choice?.replaceExisting}
                                    onChange={(e) =>
                                      chooseStoryImport(
                                        draft.id,
                                        story.id,
                                        false,
                                        choice?.reviewed,
                                        false,
                                        e.target.checked,
                                      )
                                    }
                                  />
                                  <span>{t("story_import_replace_existing")}</span>
                                </label>
                              )}
                              {plan.kind === "conflict" && (
                                <label className="story-confirm">
                                  <input
                                    type="checkbox"
                                    className="ptbl-check"
                                    checked={!!choice?.separate}
                                    onChange={(e) =>
                                      chooseStoryImport(draft.id, story.id, false, choice?.reviewed, e.target.checked)
                                    }
                                  />
                                  <span>{t("story_import_separate")}</span>
                                </label>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="story-import-empty">
                  {(draft?.status === "failed" || draft?.status === "canceled" || draft?.status === "running") && (
                    <ErrorNote
                      text={
                        draft.status === "canceled"
                          ? t("story_import_stopped")
                          : run?.error
                            ? errText(run.error, t)
                            : t("story_import_interrupted")
                      }
                      retryLabel={t(
                        draft.error === "private-recovery" ? "story_import_regenerate" : "story_import_retry",
                      )}
                      onRetry={
                        draft.error === "private-recovery"
                          ? () => {
                              setFresh(true);
                              setActiveId(undefined);
                            }
                          : begin
                      }
                    />
                  )}
                  {review && !plans.length ? <p>{t("story_none_found")}</p> : <p>{t("story_extract_note")}</p>}
                  {!!w.resumeSets?.length && (
                    <Select
                      ariaLabel={t("story_import_source")}
                      value={sourceId || w.activeSetId || ""}
                      onChange={setSourceId}
                      options={w.resumeSets.map((s) => ({ value: s.id, label: s.name }))}
                    />
                  )}
                  <p>{t("story_import_cost", { n: PER_CALL.stories })}</p>
                  <Button variant="primary" onClick={begin}>
                    {currentSource ? t("story_extract") : t("studio_resume_import")}
                  </Button>
                  {review && (
                    <Button variant="ghost" onClick={() => setMode("manual")}>
                      {t("story_write_one")}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog.Root>
      <Dialog.Root
        open={!!editingCandidate}
        onOpenChange={(open) => {
          if (!open) setEditingCandidate(null);
        }}
      >
        <DialogContent
          title={t("story_import_edit_content")}
          closeLabel={t("cancel")}
          returnFocusRef={candidateEditorReturnRef}
          className="story-edit-dialog"
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditingCandidate(null)}>
                {t("cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={!editingCandidate?.title.trim()}
                onClick={() => {
                  if (draft && editingCandidate) editStoryImport(draft.id, editingCandidate);
                  setEditingCandidate(null);
                }}
              >
                {t("save")}
              </Button>
            </>
          }
        >
          {editingCandidate && <StoryFields value={editingCandidate} onChange={setEditingCandidate} />}
        </DialogContent>
      </Dialog.Root>
      <ConfirmDialog
        open={discard}
        onOpenChange={setDiscard}
        title={t("story_import_discard")}
        body={t("story_import_discard_body")}
        confirmLabel={t("story_import_discard")}
        onConfirm={() => {
          if (draft) patchStoryImport(draft.id, { status: "discarded" });
          setFresh(true);
          setActiveId(undefined);
        }}
      />
    </>
  );
}
