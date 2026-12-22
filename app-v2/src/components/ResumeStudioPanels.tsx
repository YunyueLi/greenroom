import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowRight,
  Archive,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  CircleAlert,
  Copy,
  Download,
  FilePlus2,
  FileText,
  FileType2,
  Gauge,
  ImageDown,
  Languages,
  LayoutTemplate,
  Library,
  Mail,
  Maximize2,
  MoreHorizontal,
  PenLine,
  Pencil,
  Printer,
  ScanSearch,
  Send,
  ShieldCheck,
  Smartphone,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Opportunity, ResumeAvatar, SheetStyle } from "../data/types";
import { opportunityCurrentFit, type ResumeSet, type TailoredDoc } from "../data/store";
import type { MaterialGap, OpportunityReadiness } from "../lib/opportunity-readiness";
import { isDeliveryBlocker, type DiagItem } from "../lib/resume-check";
import type { ResumeDoc } from "../lib/resume-doc";
import { fitsMail, openMailDraft, resumeMailDraft, type MailVia } from "../lib/resume-send";
import { TEMPLATES, matchTemplate, type ResumeTemplate } from "../lib/resume-templates";
import { useLang } from "../i18n";
import { Button, FitScore, IconButton, Mark, Pill, SampleTag } from "./primitives";
import { ResumeSheet, SHEET_DEFAULT } from "./ResumeSheet";

export type ResumeStudioMode = "content" | "fit" | "preview" | "deliver";

export interface StudioResumeItem {
  id: string;
  /** 所属统一文档；四种版本都能直接打开自己的正文与历史。 */
  setId?: string;
  /** 首页按简历档案分组；同一档案只有一个基础版，其余都是它的独立派生版本。 */
  resumeFileId?: string;
  /** 新建岗位版/语言版时要回到的源文档。 */
  sourceSetId?: string;
  /** 编辑器内部的版本路由键；首页卡片 id 只负责稳定去重。 */
  variantId?: string;
  title: string;
  meta: string;
  kind: "base" | "custom" | "target" | "translation";
  doc: ResumeDoc;
  style: SheetStyle;
  fit?: number;
  pending?: number;
  blockers?: number;
  history?: number;
  stale?: boolean;
  sample?: boolean;
}

const TEMPLATE_USE: Record<string, string> = {
  plain: "plain",
  bar: "bar",
  center: "center",
  tight: "tight",
  block: "block",
  quiet: "quiet",
};

type TemplateScene = "all" | "ats" | "campus" | "experienced" | "international";
const TEMPLATE_SCENES: Record<Exclude<TemplateScene, "all">, string[]> = {
  ats: ["plain", "tight", "quiet", "bar"],
  campus: ["center", "wide", "tint", "paperwarm"],
  experienced: ["tight", "block", "frame", "twocol"],
  international: ["letter", "plain", "quiet", "wide"],
};

function templateUseKey(template: ResumeTemplate): string {
  return `studio_template_use_${TEMPLATE_USE[template.id] ?? "default"}`;
}

const ResumePreview = memo(function ResumePreview({ doc, style, avatar, scale = 0.18 }: { doc: ResumeDoc; style: SheetStyle; avatar?: ResumeAvatar | null; scale?: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || ready) return;
    const rect = host.getBoundingClientRect();
    // 首屏在绘制前挂载；其余预览接近视口再排版，保留已挂载内容避免来回滚动重算。
    if (rect.top < window.innerHeight + 200 && rect.bottom > -200) {
      setReady(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setReady(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(host);
    return () => observer.disconnect();
  }, [ready]);
  return (
    <div className="rs-preview" aria-hidden="true" ref={hostRef}>
      {ready && <ResumeSheet doc={doc} style={style} avatar={avatar ?? null} scale={scale} fixedPages={1} interactiveLinks={false} thumbnail />}
    </div>
  );
});

const RESUME_KIND: Record<StudioResumeItem["kind"], { icon: typeof FileText; label: string }> = {
  base: { icon: FileText, label: "studio_home_base_kind" },
  custom: { icon: Copy, label: "studio_home_custom" },
  target: { icon: BriefcaseBusiness, label: "studio_home_target" },
  translation: { icon: Languages, label: "studio_home_translation" },
};

type ResumeLibraryEntry =
  | { state: "created"; item: StudioResumeItem }
  | { state: "empty"; kind: StudioResumeItem["kind"]; sourceSetId?: string; groupId: string };

export function ResumeStudioHome({
  items,
  previewDoc,
  avatar,
  onOpen,
  onImport,
  onBlank,
  onCopy,
  onRename,
  onDelete,
  onArchive,
  archivedSets,
  onRestoreArchived,
  canDelete,
  onTarget,
  onTemplate,
  translationTarget,
  translationBusy,
  onCreateTranslation,
}: {
  items: StudioResumeItem[];
  previewDoc: ResumeDoc;
  avatar?: ResumeAvatar | null;
  onOpen: (item: StudioResumeItem) => void;
  onImport: () => void;
  onBlank: () => void;
  onCopy: () => void;
  onRename: (setId: string) => void;
  onDelete: (setId: string) => void;
  onArchive: (setId: string) => void;
  archivedSets: ResumeSet[];
  onRestoreArchived: (id: string) => void;
  canDelete: (item: StudioResumeItem) => boolean;
  onTarget: (sourceSetId?: string) => void;
  onTemplate: (template: ResumeTemplate) => void;
  translationTarget: "en" | "zh";
  translationBusy: boolean;
  onCreateTranslation: (target: "en" | "zh", sourceSetId?: string) => void;
}) {
  const { t, lang } = useLang();
  const [templateScene, setTemplateScene] = useState<TemplateScene>("all");
  const [previewTemplate, setPreviewTemplate] = useState<ResumeTemplate | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const hasResume = items.some((item) => item.kind === "base");
  const shownTemplates = templateScene === "all"
    ? TEMPLATES
    : TEMPLATES.filter((template) => TEMPLATE_SCENES[templateScene].includes(template.id));
  const libraryGroups = useMemo(() => {
    if (!items.length) {
      return [{
        id: "empty",
        title: t("var_master"),
        sourceSetId: undefined,
        entries: (["base", "target", "translation"] as const).map<ResumeLibraryEntry>((kind) => ({
          state: "empty",
          kind,
          groupId: "empty",
        })),
      }];
    }
    const grouped = new Map<string, StudioResumeItem[]>();
    for (const item of items) {
      const id = item.resumeFileId ?? item.sourceSetId ?? item.setId ?? item.id;
      grouped.set(id, [...(grouped.get(id) ?? []), item]);
    }
    return [...grouped.entries()].map(([id, groupItems]) => {
      const base = groupItems.find((item) => item.kind === "base")
        ?? groupItems.find((item) => item.kind === "custom");
      const sourceSetId = base?.setId ?? groupItems.find((item) => item.sourceSetId)?.sourceSetId;
      const order: Record<StudioResumeItem["kind"], number> = { base: 0, custom: 1, target: 2, translation: 3 };
      const created = [...groupItems]
        .sort((a, b) => order[a.kind] - order[b.kind] || b.meta.localeCompare(a.meta))
        .map<ResumeLibraryEntry>((item) => ({ state: "created", item }));
      const entries = [...created];
      if (!groupItems.some((item) => item.kind === "target")) {
        entries.push({ state: "empty", kind: "target", sourceSetId, groupId: id });
      }
      if (!groupItems.some((item) => item.kind === "translation")) {
        entries.push({ state: "empty", kind: "translation", sourceSetId, groupId: id });
      }
      return { id, title: base?.title ?? t("var_master"), sourceSetId, entries };
    });
  }, [items, t]);

  return (
    <div className="page studio-home">
      <section className="rshome-library" aria-labelledby="rshome-library-title">
          <div className="rshome-section-head">
            <div>
              <h2 id="rshome-library-title">{t("studio_home_library")}</h2>
            </div>
            {archivedSets.length > 0 && (
              <div className="rshome-library-actions">
                <button
                  type="button"
                  className="rshome-archive-trigger"
                  aria-label={t("set_archived_count", { n: archivedSets.length })}
                  onClick={() => setArchiveOpen(true)}
                >
                  <Archive size={15} aria-hidden="true" />
                  <span>{t("set_archived_count", { n: archivedSets.length })}</span>
                </button>
              </div>
            )}
          </div>
          <div className="rshome-file-groups">
            {libraryGroups.map((group) => {
              const allEmpty = group.entries.every((e) => e.state === "empty");
              return (
              <section key={group.id} className="rshome-file-group" aria-label={group.title}>
                {libraryGroups.length > 1 && <h3>{group.title}</h3>}
                <div className={`rshome-grid${allEmpty ? " is-all-empty" : ""}`}>
            {group.entries.map((entry) => {
              if (entry.state === "empty") {
                const kind = RESUME_KIND[entry.kind];
                const KindIcon = kind.icon;
                const canCreateTranslation = entry.kind === "translation" && hasResume;
                const canCreateTarget = entry.kind === "target" && hasResume;
                const actionable = canCreateTranslation || canCreateTarget;
                return (
                  <button
                    key={`empty-${entry.groupId}-${entry.kind}`}
                    type="button"
                    className={`rshome-card rshome-card-empty is-${entry.kind}${actionable ? " is-actionable" : ""}`}
                    disabled={!actionable || (canCreateTranslation && translationBusy)}
                    onClick={canCreateTranslation
                      ? () => onCreateTranslation(translationTarget, entry.sourceSetId)
                      : canCreateTarget
                        ? () => onTarget(entry.sourceSetId)
                        : undefined}
                  >
                    <span className="rshome-card-paper rshome-card-placeholder" aria-hidden="true">
                      <span className="rshome-card-placeholder-icon"><KindIcon size={allEmpty ? 18 : 26} /></span>
                      <small>{t("studio_home_not_created")}</small>
                    </span>
                    <span className="rshome-card-main">
                      <span className="rshome-card-head">
                        <span className="rshome-card-kind">
                          <KindIcon size={13} aria-hidden="true" />
                          {t(kind.label)}
                        </span>
                        <span className="rshome-card-top">
                          <strong>
                            {canCreateTranslation
                              ? t(translationTarget === "en" ? "tr_create_en" : "tr_create_zh")
                              : canCreateTarget
                                ? t("studio_start_target")
                                : t(kind.label)}
                          </strong>
                        </span>
                      </span>
                      {!actionable && (
                        <span className="rshome-card-empty-status">{t("studio_home_not_created")}</span>
                      )}
                      {actionable && (
                        <>
                          <span className="rshome-card-meta">{t(canCreateTranslation ? "tr_create_note" : "studio_start_target_note")}</span>
                          <span className="rshome-card-footer">
                            <span className="rshome-card-open">
                              {canCreateTranslation && translationBusy
                                ? t("gen_generating")
                                : t(canCreateTarget ? "studio_home_choose_target" : "studio_home_create_version")}
                              {(!canCreateTranslation || !translationBusy) && <ArrowRight size={14} aria-hidden="true" />}
                            </span>
                          </span>
                        </>
                      )}
                    </span>
                  </button>
                );
              }
              const item = entry.item;
              const kind = RESUME_KIND[item.kind];
              const KindIcon = kind.icon;
              const manageable = (item.kind === "base" || item.kind === "custom") && !!item.setId;
              const removable = manageable && canDelete(item);
              return (
                <article key={item.id} className={`rshome-card-frame${manageable ? " has-actions" : ""}`}>
                  <button
                    type="button"
                    className={`rshome-card is-${item.kind}`}
                    data-resume-set-id={item.setId || undefined}
                    onClick={() => onOpen(item)}
                  >
                    <span className="rshome-card-paper">
                      <ResumePreview doc={item.doc} style={item.style} avatar={avatar} />
                    </span>
                    <span className="rshome-card-main">
                      <span className="rshome-card-head">
                        <span className="rshome-card-kind">
                          <KindIcon size={13} aria-hidden="true" />
                          {t(kind.label)}
                        </span>
                        <span className="rshome-card-top">
                          <strong>{item.title}</strong>
                          {item.sample && <SampleTag />}
                          {!!item.history && <Pill>{t("studio_home_history_count", { n: item.history })}</Pill>}
                          {typeof item.fit === "number" && <FitScore value={item.fit} bar={false} />}
                        </span>
                      </span>
                      <span className="rshome-card-meta">
                        <span>{item.meta}</span>
                      </span>
                      <span className="rshome-card-footer">
                        <span className="rshome-card-state">
                          {item.blockers ? (
                            <Pill tone="amber" dot>{t("studio_home_blocked", { n: item.blockers })}</Pill>
                          ) : item.stale ? (
                            <Pill tone="amber" dot>{t("studio_home_stale")}</Pill>
                          ) : item.pending ? (
                            <Pill tone="amber" dot>{t("studio_home_review", { n: item.pending })}</Pill>
                          ) : (
                            <Pill tone="signal" dot>{t("studio_home_ready")}</Pill>
                          )}
                        </span>
                        <span className="rshome-card-open rshome-text-action">{t("studio_home_open")} <ArrowRight size={14} /></span>
                      </span>
                    </span>
                  </button>
                  {manageable && item.setId && (
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <IconButton className="rshome-manage" label={t("set_manage", { name: item.title })}>
                          <MoreHorizontal size={17} aria-hidden="true" />
                        </IconButton>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content className="menu" align="end" sideOffset={6} collisionPadding={12}>
                          <DropdownMenu.Item className="menu-item" onSelect={() => onRename(item.setId!)}>
                            <Pencil size={15} aria-hidden="true" />
                            <span className="grow">{t("set_rename")}</span>
                          </DropdownMenu.Item>
                          {removable && (
                            <DropdownMenu.Item className="menu-item" onSelect={() => onArchive(item.setId!)}>
                              <Archive size={15} aria-hidden="true" />
                              <span className="grow">{t("set_archive")}</span>
                            </DropdownMenu.Item>
                          )}
                          {removable && (
                            <DropdownMenu.Item className="menu-item menu-item-danger" onSelect={() => onDelete(item.setId!)}>
                              <Trash2 size={15} aria-hidden="true" />
                              <span className="grow">{t("set_del")}</span>
                            </DropdownMenu.Item>
                          )}
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  )}
                </article>
              );
            })}
                </div>
              </section>
              );
            })}
          </div>
        </section>

      <section className="rshome-start" aria-labelledby="rshome-start-title">
        <div className="rshome-start-copy">
          <h2 id="rshome-start-title">{t("studio_home_new")}</h2>
        </div>
        <div className="rshome-start-paths">
          <button type="button" className="rshome-start-path" onClick={onImport}>
            <span className="rshome-start-icon"><Upload size={19} aria-hidden="true" /></span>
            <span>
              <strong>{t("studio_start_import")}</strong>
              <small>{t("studio_start_import_note")}</small>
            </span>
            <span className="rshome-start-go"><ArrowRight size={16} aria-hidden="true" /></span>
          </button>
          <button type="button" className="rshome-start-path" onClick={onBlank}>
            <span className="rshome-start-icon"><FilePlus2 size={19} aria-hidden="true" /></span>
            <span>
              <strong>{t("studio_start_blank")}</strong>
              <small>{t("studio_start_blank_note")}</small>
            </span>
            <span className="rshome-start-go"><ArrowRight size={16} aria-hidden="true" /></span>
          </button>
          <button type="button" className="rshome-start-path" onClick={onCopy} disabled={!hasResume}>
            <span className="rshome-start-icon"><Copy size={19} aria-hidden="true" /></span>
            <span>
              <strong>{t("studio_start_copy")}</strong>
              <small>{t(hasResume ? "studio_start_copy_note" : "studio_start_copy_empty_note")}</small>
            </span>
            <span className="rshome-start-go"><ArrowRight size={16} aria-hidden="true" /></span>
          </button>
        </div>
      </section>

      <section className="rshome-templates" aria-labelledby="rshome-templates-title">
        <div className="rshome-section-head">
          <div>
            <h2 id="rshome-templates-title">{t("studio_home_templates")}</h2>
          </div>
        </div>
        <div className="rshome-template-filters" role="group" aria-label={t("studio_template_filter_label")}>
          {(["all", "ats", "campus", "experienced", "international"] as TemplateScene[]).map((scene) => (
            <button
              key={scene}
              type="button"
              className={templateScene === scene ? "is-active" : ""}
              aria-pressed={templateScene === scene}
              onClick={() => setTemplateScene(scene)}
            >
              {t(`studio_template_filter_${scene}`)}
            </button>
          ))}
        </div>
        <div className="rshome-template-grid">
          {shownTemplates.map((template) => (
            <button key={template.id} type="button" className="rshome-template" onClick={() => setPreviewTemplate(template)}>
              <div className="rshome-template-paper">
                <ResumePreview doc={previewDoc} style={template.style} />
              </div>
              <span className="rshome-template-copy">
                <strong>{lang === "zh" ? template.zh : template.en}</strong>
                <small>{t("studio_template_for", { use: t(templateUseKey(template)) })}</small>
                <span className="rshome-template-go" aria-hidden="true">
                  <Maximize2 size={14} />
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      {previewTemplate && (
        <Dialog.Root open onOpenChange={(open) => !open && setPreviewTemplate(null)}>
          <Dialog.Portal>
            <Dialog.Overlay className="dlg-overlay" />
            <Dialog.Content className="dlg rshome-template-preview" aria-describedby="rshome-template-preview-note">
              <div className="dlg-head">
                <div>
                  <Dialog.Title className="dlg-title">
                    {lang === "zh" ? previewTemplate.zh : previewTemplate.en}
                  </Dialog.Title>
                  <p id="rshome-template-preview-note" className="rshome-template-preview-note">
                    {lang === "zh" ? previewTemplate.zhNote : previewTemplate.enNote}
                  </p>
                </div>
                <Dialog.Close className="dlg-x" aria-label={t("cancel")}><X size={16} /></Dialog.Close>
              </div>
              <div className="rshome-template-preview-stage">
                <ResumeSheet doc={previewDoc} style={previewTemplate.style} avatar={avatar ?? null} scale={0.7} fixedPages={1} interactiveLinks={false} />
              </div>
              <div className="dlg-foot">
                <Button variant="ghost" onClick={() => setPreviewTemplate(null)}>{t("cancel")}</Button>
                <Button
                  variant="primary"
                  icon={<Check size={15} />}
                  onClick={() => {
                    onTemplate(previewTemplate);
                    setPreviewTemplate(null);
                  }}
                >
                  {t("studio_template_use")}
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      <Dialog.Root open={archiveOpen} onOpenChange={setArchiveOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dlg-overlay" />
          <Dialog.Content className="dlg rshome-archive-dialog" aria-describedby="rshome-archive-note">
            <div className="dlg-head">
              <div>
                <Dialog.Title className="dlg-title">{t("set_archive_title")}</Dialog.Title>
                <p id="rshome-archive-note" className="rshome-archive-note">{t("set_archive_note")}</p>
              </div>
              <Dialog.Close className="dlg-x" aria-label={t("cancel")}><X size={16} /></Dialog.Close>
            </div>
            <div className="rshome-archive-list">
              {archivedSets.map((resumeSet) => (
                <div className="rshome-archive-row" key={resumeSet.id}>
                  <div className="rshome-archive-row-main">
                    <span className="rshome-archive-row-icon" aria-hidden="true"><Archive size={16} /></span>
                    <span className="rshome-archive-row-copy">
                      <strong>{resumeSet.name}</strong>
                      <small>{t("studio_home_updated", { at: new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en", { dateStyle: "medium" }).format(new Date(resumeSet.archivedAt ?? resumeSet.at)) })}</small>
                    </span>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="rshome-archive-restore"
                    icon={<RotateCcw size={14} />}
                    onClick={() => {
                      onRestoreArchived(resumeSet.id);
                      if (archivedSets.length === 1) setArchiveOpen(false);
                    }}
                  >
                    {t("set_restore")}
                  </Button>
                </div>
              ))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

const MODES: { id: ResumeStudioMode; icon: typeof PenLine; label: string }[] = [
  { id: "content", icon: PenLine, label: "studio_mode_content" },
  { id: "fit", icon: Gauge, label: "studio_mode_fit" },
  { id: "preview", icon: LayoutTemplate, label: "studio_mode_preview" },
  { id: "deliver", icon: Send, label: "studio_mode_deliver" },
];

export function ResumeModeNav({ value, onChange, issueCount = 0 }: { value: ResumeStudioMode; onChange: (mode: ResumeStudioMode) => void; issueCount?: number }) {
  const { t } = useLang();
  return (
    <nav className="rs-modebar" aria-label={t("studio_title")}>
      {MODES.map((mode) => (
        <button
          key={mode.id}
          type="button"
          className={value === mode.id ? "is-active" : ""}
          aria-current={value === mode.id ? "page" : undefined}
          onClick={() => onChange(mode.id)}
        >
          <mode.icon size={16} aria-hidden="true" />
          <span>
            <strong>{t(mode.label)}</strong>
          </span>
          {mode.id === "deliver" && issueCount > 0 && <i aria-label={String(issueCount)}>{issueCount}</i>}
        </button>
      ))}
    </nav>
  );
}

export function ResumeTargetRail({
  opportunities,
  onPick,
  onPipeline,
  readiness,
}: {
  opportunities: Opportunity[];
  onPick: (opportunity: Opportunity) => void;
  onPipeline: () => void;
  readiness?: (opportunity: Opportunity) => OpportunityReadiness;
}) {
  const { t } = useLang();
  const open = opportunities.filter((item) => item.stage !== "closed");
  const gapKey: Record<MaterialGap, string> = {
    resume: "material_gap_resume",
    jd: "material_gap_jd",
    analysis: "material_gap_analysis",
    questions: "material_gap_questions",
  };
  return (
    <aside className="studio-task-rail rs-target-rail">
      <header>
        <BriefcaseBusiness size={17} />
        <div>
          <h2>{t("studio_pick_target")}</h2>
          <p>{t("studio_pick_target_note")}</p>
        </div>
      </header>
      {open.length ? (
        <div className="rs-target-list">
          {open.slice(0, 8).map((item) => {
            const state = readiness?.(item);
            return <button key={item.id} type="button" onClick={() => onPick(item)}>
              <Mark
                short={item.companyShort}
                hue={item.markHue}
                company={item.company}
                url={item.url}
                size={40}
              />
              <span className="rs-target-copy">
                <span className="rs-target-title">
                  <strong title={item.company}>{item.company}</strong>
                  {item.sample && <SampleTag />}
                </span>
                <small title={item.role}>{item.role}</small>
                {state && (
                  <span className={`rs-target-readiness ${state.canStart ? "is-ready" : "is-missing"}`}>
                    {t(state.canStart ? "material_ready_short" : gapKey[state.gaps[0]])}
                  </span>
                )}
              </span>
              <span className="rs-target-meta">
                <FitScore
                  value={opportunityCurrentFit(item) ?? 0}
                  bar={false}
                  unknown={opportunityCurrentFit(item) === null}
                />
                <ArrowRight size={16} aria-hidden="true" />
              </span>
            </button>;
          })}
        </div>
      ) : (
        <div className="rs-rail-empty">
          <Library size={20} />
          <strong>{t("studio_no_target")}</strong>
          <p>{t("studio_no_target_note")}</p>
        </div>
      )}
      <Button className="rs-pipeline-action" variant="secondary" size="sm" trailing={<ArrowRight size={14} />} onClick={onPipeline}>
        {t("studio_go_pipeline")}
      </Button>
    </aside>
  );
}

export function ResumeTemplateRail({
  doc,
  style,
  avatar,
  onSelect,
}: {
  doc: ResumeDoc;
  style: SheetStyle;
  avatar?: ResumeAvatar | null;
  onSelect: (template: ResumeTemplate) => void;
}) {
  const { t, lang } = useLang();
  const current = matchTemplate(style);
  return (
    <aside className="studio-task-rail rs-template-rail">
      <header>
        <LayoutTemplate size={17} />
        <div>
          <h2>{t("studio_home_templates")}</h2>
          <p>{t("studio_home_templates_note")}</p>
        </div>
      </header>
      <div className="rs-template-list">
        {TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className={current === template.id ? "is-active" : ""}
            onClick={() => onSelect(template)}
          >
            <div className="rs-template-thumb">
              <ResumePreview doc={doc} style={template.style} avatar={avatar} scale={0.13} />
            </div>
            <span>
              <strong>{lang === "zh" ? template.zh : template.en}</strong>
              <small>{t(templateUseKey(template))}</small>
            </span>
            {current === template.id && <Check size={14} />}
          </button>
        ))}
      </div>
    </aside>
  );
}

export interface DeliveryActions {
  pdf: () => void;
  word: () => void;
  png: () => void;
  markdown: () => void;
  share: () => void;
  email: () => void;
  print: () => void;
  bilingualPdf?: () => void;
  bilingualWord?: () => void;
}

export function ResumeExportMenu({
  busy,
  blocked,
  actions,
  full = false,
}: {
  busy: string | null;
  blocked: boolean;
  actions: DeliveryActions;
  full?: boolean;
}) {
  const { t } = useLang();
  const disabled = blocked || !!busy;
  const item = (label: string, Icon: typeof Download, onSelect: () => void, kind?: string) => (
    <DropdownMenu.Item className="menu-item rs-export-item" disabled={disabled} onSelect={onSelect}>
      <Icon size={16} />
      <span>{busy === kind ? t("studio_exporting_short") : label}</span>
    </DropdownMenu.Item>
  );

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          className="studio-export-trigger"
          variant="primary"
          size="md"
          full={full}
          icon={<Download size={16} />}
          disabled={disabled}
          aria-busy={!!busy}
        >
          <span>{busy ? t("studio_exporting_short") : t("export")}</span>
          <ChevronDown className="studio-export-chevron" size={14} aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="menu rs-export-menu"
          align="end"
          sideOffset={8}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {item(t("export_pdf"), Download, actions.pdf, "PDF")}
          {item(t("studio_export_word"), FileType2, actions.word, "Word")}
          {item(t("export_png"), ImageDown, actions.png, "PNG")}
          {item(t("export_md"), FileText, actions.markdown, "Text")}
          {item(t("studio_export_print"), Printer, actions.print, "Print")}
          <DropdownMenu.Separator className="menu-sep" />
          {item(t("rsh_title"), Smartphone, actions.share)}
          {item(t("send_mail"), Mail, actions.email)}
          {(actions.bilingualPdf || actions.bilingualWord) && (
            <>
              <DropdownMenu.Separator className="menu-sep" />
              <div className="menu-label rs-export-label">
                <Languages size={13} /> {t("studio_delivery_bilingual")}
              </div>
              {actions.bilingualPdf && item("PDF", Download, actions.bilingualPdf)}
              {actions.bilingualWord && item("Word", FileType2, actions.bilingualWord)}
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ResumeDeliveryRail({
  items,
  pages,
  paper,
  busy,
  actions,
  showExport = true,
  onIssue,
  onReview,
}: {
  items: DiagItem[];
  pages: number;
  paper: string;
  busy: string | null;
  actions: DeliveryActions;
  showExport?: boolean;
  onIssue: (item: DiagItem) => void;
  onReview: () => void;
}) {
  const { t } = useLang();
  const blockers = items.filter(isDeliveryBlocker);
  const warnings = items.filter((item) => !isDeliveryBlocker(item));
  const blocked = blockers.length > 0;
  const previewItems = items.slice(0, 3);
  return (
    <aside className="studio-task-rail rs-delivery-rail" aria-label={t("studio_delivery_title")}>
      <header className={`rs-delivery-status ${blocked ? "is-blocked" : "is-ready"}`}>
        <span className="rs-delivery-status-icon" aria-hidden="true">
          {blocked ? <CircleAlert size={18} /> : <ShieldCheck size={18} />}
        </span>
        <div className="rs-delivery-status-copy">
          <h2>{t("studio_delivery_title")}</h2>
          <p>{blocked ? t("studio_delivery_blocked", { n: blockers.length }) : t("studio_delivery_clear")}</p>
          <div className="rs-delivery-meta">
            <span>{t("studio_delivery_pages", { n: pages })}</span>
            <span>{t("studio_delivery_paper", { paper })}</span>
            {warnings.length > 0 && <span className="rs-delivery-note">{t("studio_delivery_warn", { n: warnings.length })}</span>}
          </div>
        </div>
      </header>
      {items.length > 0 && (
        <div className="rs-delivery-issues">
          <ul className="rs-delivery-issue-list">
            {previewItems.map((item) => (
              <li key={item.id}>
                <button type="button" className={`is-${item.sev}`} onClick={() => onIssue(item)}>
                  <span className="rs-delivery-issue-icon" aria-hidden="true">
                    {item.sev === "red" ? <CircleAlert size={14} /> : <ScanSearch size={14} />}
                  </span>
                  <span className="rs-delivery-issue-copy">
                    <strong>{item.title}</strong>
                    {item.detail && <small>{item.detail}</small>}
                  </span>
                  <ArrowRight className="rs-delivery-issue-arrow" size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="rs-delivery-review" onClick={onReview}>{t("studio_delivery_fix")}</button>
        </div>
      )}
      {showExport && <section className="rs-delivery-export">
        <h3>{t("studio_delivery_files")}</h3>
        <ResumeExportMenu busy={busy} blocked={blocked} actions={actions} full />
      </section>}
    </aside>
  );
}

export function ResumeMailDialog({ open, onOpenChange, text, name }: { open: boolean; onOpenChange: (open: boolean) => void; text: string; name: string }) {
  const { t, lang } = useLang();
  const [to, setTo] = useState("");
  const [via, setVia] = useState<MailVia>("gmail");
  const draft = useMemo(() => resumeMailDraft({ text, name, to, lang }), [text, name, to, lang]);
  const fits = fitsMail(draft, via);
  const validRecipient = !to.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());
  const canOpen = fits && validRecipient;
  const submit = () => {
    if (!canOpen) return;
    if (!openMailDraft(draft, via)) return;
    onOpenChange(false);
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg rs-mail-dialog" aria-describedby="rs-mail-note">
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">{t("send_mail")}</Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}><X size={16} /></Dialog.Close>
          </div>
          <div className="dlg-body">
            <label className="rs-mail-field">
              <span>{t("send_mail_to")}</span>
              <input
                value={to}
                onChange={(event) => setTo(event.target.value)}
                type="email"
                inputMode="email"
                autoComplete="email"
                aria-invalid={!validRecipient}
                aria-describedby={!validRecipient ? "rs-mail-recipient-error" : "rs-mail-note"}
              />
            </label>
            <div className="rs-mail-via" role="radiogroup" aria-label={t("send_mail")}>
              <label className={via === "gmail" ? "is-active" : ""}>
                <input type="radio" name="mail-via" checked={via === "gmail"} onChange={() => setVia("gmail")} />
                <Mail size={15} /> {t("send_mail_gmail")}
              </label>
              <label className={via === "client" ? "is-active" : ""}>
                <input type="radio" name="mail-via" checked={via === "client"} onChange={() => setVia("client")} />
                <Send size={15} /> {t("send_mail_client")}
              </label>
            </div>
            {!validRecipient && <p id="rs-mail-recipient-error" className="rs-mail-note is-error">{t("send_mail_invalid")}</p>}
            {validRecipient && <p id="rs-mail-note" className="rs-mail-note">{fits ? t("send_mail_note") : t("send_mail_long")}</p>}
            <div className="rs-mail-actions">
              <Dialog.Close asChild><Button variant="ghost">{t("cancel")}</Button></Dialog.Close>
              <Button variant="primary" icon={<ArrowRight size={14} />} onClick={submit} disabled={!canOpen}>
                {via === "gmail" ? t("send_mail_gmail") : t("send_mail_client")}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function tailoredPending(doc?: TailoredDoc): number {
  if (!doc) return 0;
  const bullets = doc.bullets.reduce(
    (count, bullet, index) => count + (doc.decisions[bullet.id ?? String(index)] === undefined ? 1 : 0),
    0
  );
  return bullets + (doc.summary && doc.decisions.summary === undefined ? 1 : 0);
}
