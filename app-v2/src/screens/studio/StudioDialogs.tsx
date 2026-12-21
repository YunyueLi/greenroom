import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { ArrowLeft, Check, ChevronDown, FilePlus2, FileText, Gauge, Languages, Loader2, Plus, RotateCcw, SlidersHorizontal, Upload, X } from "lucide-react";
import { Button, Segmented } from "../../components/primitives";
import { useLang, type Lang } from "../../i18n";
import { renameResumeSet, type ResumeSet, type ResumeVersion } from "../../data/store";
import type { ResumeFont } from "../../data/types";
import { TEMPLATES, TITLE_FACES, TITLE_EDGES, matchTemplate, titleComboOk } from "../../lib/resume-templates";
import { RESUME_SKELETONS, createResumeSkeleton, type ResumeSkeletonId, type ResumeSkeletonLanguage } from "../../lib/resume-skeletons";
import { normalizeResumeFont, resumeFontDefinition, resumeFontsFor, type ResumeLanguage } from "../../lib/resume-fonts";
import {
  ResumeSheet, ACCENTS, PAPERS, PAPER_TINTS, TEXTURES, resolveTitle, textureThumbUrl,
  SHEET_DEFAULT, type SheetStyle, type TitleEdge, type TitleFace,
} from "../../components/ResumeSheet";
import {
  fmtAt, readStyleTab, readStyleFontOpen, STYLE_TAB_KEY, STYLE_FONT_OPEN_KEY, templatePreviewDoc,
  type StyleTab, type TranslationCandidate,
} from "./studio-helpers";

export type CompareLine = { kind: "same" | "add" | "remove"; text: string };

/** 行级 LCS：简历是按行组织的事实文档，比较时保留上下文，比逐字符染色更容易核对。 */
export function compareResumeLines(before: string, after: string): CompareLine[] {
  const a = before.replace(/\r\n?/g, "\n").split("\n");
  const b = after.replace(/\r\n?/g, "\n").split("\n");
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines: CompareLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (j < b.length && (i === a.length || dp[i][j + 1] >= dp[i + 1][j])) {
      lines.push({ kind: "add", text: b[j++] });
    } else {
      lines.push({ kind: "remove", text: a[i++] });
    }
  }
  return lines;
}

export function VersionCompareDialog({
  version,
  current,
  onClose,
  onRestore,
}: {
  version: ResumeVersion;
  current: string;
  onClose: () => void;
  onRestore: () => void;
}) {
  const { t, lang } = useLang();
  const lines = useMemo(() => compareResumeLines(version.text, current), [version.text, current]);
  const changed = lines.filter((line) => line.kind !== "same").length;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg version-compare" aria-describedby="version-compare-summary">
          <div className="dlg-head">
            <div>
              <Dialog.Title className="dlg-title">{t("ver_compare_title")}</Dialog.Title>
              <p id="version-compare-summary" className="version-compare-summary">
                {t("ver_compare_summary", { at: fmtAt(version.at, lang), n: changed })}
              </p>
            </div>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}><X size={16} /></Dialog.Close>
          </div>
          <div className="version-compare-legend" aria-hidden="true">
            <span className="is-remove">{t("ver_compare_removed")}</span>
            <span className="is-add">{t("ver_compare_added")}</span>
          </div>
          <div className="version-compare-lines" role="region" aria-label={t("ver_compare_title")} tabIndex={0}>
            {lines.map((line, index) => (
              <div key={`${index}-${line.kind}`} className={`version-compare-line is-${line.kind}`}>
                <span aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "remove" ? "−" : ""}</span>
                <code>{line.text || " "}</code>
              </div>
            ))}
          </div>
          <div className="dlg-foot">
            <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
            <Button variant="primary" icon={<RotateCcw size={14} />} onClick={onRestore}>{t("ver_restore")}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function TranslationCompareDialog({
  current,
  generated,
  onClose,
  onAccept,
}: {
  current: string;
  generated: string;
  onClose: () => void;
  onAccept: (preserveEdits: boolean) => void;
}) {
  const { t } = useLang();
  const [preserve, setPreserve] = useState(true);
  const lines = useMemo(() => compareResumeLines(current, generated), [current, generated]);
  const changed = lines.filter((line) => line.kind !== "same").length;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg version-compare" aria-describedby="translation-compare-summary">
          <div className="dlg-head">
            <div>
              <Dialog.Title className="dlg-title">{t("tr_compare_title")}</Dialog.Title>
              <p id="translation-compare-summary" className="version-compare-summary">
                {t("tr_compare_summary", { n: changed })}
              </p>
            </div>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}><X size={16} /></Dialog.Close>
          </div>
          <div className="version-compare-legend" aria-hidden="true">
            <span className="is-remove">{t("tr_compare_current")}</span>
            <span className="is-add">{t("tr_compare_new")}</span>
          </div>
          <div className="version-compare-lines" role="region" aria-label={t("tr_compare_title")} tabIndex={0}>
            {lines.map((line, index) => (
              <div key={`${index}-${line.kind}`} className={`version-compare-line is-${line.kind}`}>
                <span aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "remove" ? "−" : ""}</span>
                <code>{line.text || " "}</code>
              </div>
            ))}
          </div>
          <label className="translation-preserve">
            <input type="checkbox" checked={preserve} onChange={(event) => setPreserve(event.target.checked)} />
            <span>
              <strong>{t("tr_preserve_title")}</strong>
              <small>{t("tr_preserve_note")}</small>
            </span>
          </label>
          <div className="dlg-foot">
            <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
            <Button variant="primary" onClick={() => onAccept(preserve)}>{t("tr_replace")}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ResumeBlankStart({
  step,
  scene,
  language,
  onImport,
  onChooseBlank,
  onBack,
  onSceneChange,
  onLanguageChange,
  onCreate,
}: {
  step: "choose" | "setup";
  scene: ResumeSkeletonId;
  language: ResumeSkeletonLanguage;
  onImport: () => void;
  onChooseBlank: () => void;
  onBack: () => void;
  onSceneChange: (scene: ResumeSkeletonId) => void;
  onLanguageChange: (language: ResumeSkeletonLanguage) => void;
  onCreate: () => void;
}) {
  const { t } = useLang();
  return (
    <section className="resume-blank" data-resume-blank-step={step} aria-labelledby="resume-blank-title">
      <div className="resume-blank-head">
        <div className="resume-blank-copy">
          <h2 className="resume-blank-title" id="resume-blank-title">
            {t(step === "choose" ? "resume_blank_title" : "resume_blank_setup_title")}
          </h2>
          <p className="resume-blank-note">
            {t(step === "choose" ? "resume_blank_note" : "resume_blank_setup_note")}
          </p>
        </div>
      </div>

      {step === "choose" ? (
        <div className="resume-blank-paths">
          <button className="resume-blank-path" type="button" onClick={onImport}>
            <Upload size={18} aria-hidden="true" />
            <span className="resume-blank-path-copy">
              <span className="resume-blank-path-label">{t("resume_blank_import")}</span>
              <span className="resume-blank-path-note">{t("resume_blank_import_note")}</span>
            </span>
          </button>
          <button className="resume-blank-path" type="button" onClick={onChooseBlank}>
            <FilePlus2 size={18} aria-hidden="true" />
            <span className="resume-blank-path-copy">
              <span className="resume-blank-path-label">{t("resume_blank_create")}</span>
              <span className="resume-blank-path-note">{t("resume_blank_create_note")}</span>
            </span>
          </button>
        </div>
      ) : (
        <form
          className="resume-blank-form"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate();
          }}
        >
          <fieldset className="resume-blank-field">
            <legend className="resume-blank-legend">{t("resume_blank_scene")}</legend>
            <div className="resume-blank-options">
              {RESUME_SKELETONS.map((item) => (
                <label
                  className={`resume-blank-option ${scene === item.id ? "is-selected" : ""}`}
                  key={item.id}
                >
                  <input
                    type="radio"
                    name="resume-skeleton-scene"
                    value={item.id}
                    checked={scene === item.id}
                    onChange={() => onSceneChange(item.id)}
                  />
                  <span>{t("resume_blank_scene_" + item.id)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="resume-blank-field">
            <legend className="resume-blank-legend">{t("resume_blank_language")}</legend>
            <div className="resume-blank-options is-language">
              {(["zh", "en"] as const).map((item) => (
                <label
                  className={`resume-blank-option ${language === item ? "is-selected" : ""}`}
                  key={item}
                >
                  <input
                    type="radio"
                    name="resume-skeleton-language"
                    value={item}
                    checked={language === item}
                    onChange={() => onLanguageChange(item)}
                  />
                  <span>{t("resume_blank_lang_" + item)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="resume-blank-actions">
            <Button type="button" variant="ghost" icon={<ArrowLeft size={14} />} onClick={onBack}>
              {t("cancel")}
            </Button>
            <Button type="submit" variant="primary" icon={<FilePlus2 size={14} />}>
              {t("resume_blank_use")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

export function ResumeFontPicker({
  language,
  value,
  open,
  onOpenChange,
  onChange,
}: {
  language: ResumeLanguage;
  value: ResumeFont;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (font: ResumeFont) => void;
}) {
  const { t } = useLang();
  const options = resumeFontsFor(language);
  const current = resumeFontDefinition(value, language);
  const moveFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button[role=radio]")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 || !buttons.length) return;
    event.preventDefault();
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div className="sheet-font-block">
      <span className="sheet-choice-label">{t("sheet_font")}</span>
      <button
        className="sheet-font-trigger"
        type="button"
        aria-expanded={open}
        aria-controls="resume-font-library"
        onClick={() => onOpenChange(!open)}
      >
        <span className="sheet-font-sample" style={{ fontFamily: current.css }}>{current.preview}</span>
        <span className="sheet-font-current">
          <strong>{t(current.labelKey)}</strong>
          <small>{t(current.noteKey)}</small>
        </span>
        <ChevronDown size={15} className={open ? "is-open" : ""} aria-hidden="true" />
      </button>
      {open && (
        <div className="sheet-font-library" id="resume-font-library">
          <div className="sheet-font-library-head">
            <strong>{t(language === "zh" ? "sheet_font_library_zh" : "sheet_font_library_en")}</strong>
            <span>{t("sheet_font_language_note")}</span>
          </div>
          <div
            className="sheet-font-grid"
            role="radiogroup"
            aria-label={t(language === "zh" ? "sheet_font_library_zh" : "sheet_font_library_en")}
            onKeyDown={moveFocus}
          >
            {options.map((font) => {
              const selected = current.id === font.id;
              return (
                <button
                  key={font.id}
                  className={`sheet-font-option${selected ? " is-on" : ""}`}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange(font.id)}
                >
                  <span className="sheet-font-option-sample" style={{ fontFamily: font.css }}>{font.preview}</span>
                  <span className="sheet-font-option-copy">
                    <strong>{t(font.labelKey)}</strong>
                    <small>{t(font.noteKey)}</small>
                  </span>
                  <span className="sheet-font-option-check" aria-hidden="true">{selected ? <Check size={13} /> : null}</span>
                </button>
              );
            })}
          </div>
          <p className="sheet-font-fallback-note">{t("sheet_font_fallback_note")}</p>
        </div>
      )}
    </div>
  );
}

/**
 * 版式那三个小下拉共用的壳。
 *
 * 三个面板的差别只在里面装什么，外面这一层（触发钮、对齐、宽度上限）必须一样——
 * 三份各写一遍，改宽度上限时就会漏掉一个，那一个又会盖住纸。
 *
 * align="end" 加上这几颗按钮摆在工具条最右端，面板就从纸的右边缘往下开。
 * 窄屏上按钮只留图标：这一屏的工具条宽屏上永远一行，多一行会把简历往下推。
 */
export function StyleMenu({
  label,
  activeTab,
  onTabChange,
  asSheet,
  asDock,
  dockHost,
  open,
  onOpenChange,
  hideTrigger = false,
  showTabs = true,
  mobilePreview,
  children,
}: {
  label: string;
  activeTab: StyleTab;
  onTabChange: (tab: StyleTab) => void;
  asSheet: boolean;
  asDock: boolean;
  dockHost: HTMLElement | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
  showTabs?: boolean;
  mobilePreview?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useLang();
  const tabs = [
    { value: "template" as const, label: t("sheet_tpl") },
    { value: "layout" as const, label: t("sheet_style") },
    { value: "paper" as const, label: t("sheet_paper") },
  ];
  const trigger = (
    <button
      className="studio-switch sheet-tool"
      type="button"
      title={label}
      aria-label={label}
      aria-expanded={Boolean(open)}
      onClick={asDock ? () => onOpenChange?.(!open) : undefined}
    >
      <SlidersHorizontal size={15} />
      <span className="studio-switch-l">{label}</span>
      <ChevronDown size={14} className="studio-switch-chev" />
    </button>
  );
  const tabsView = (
    <div className="sheet-menu-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.value}
          className={activeTab === tab.value ? "is-active" : ""}
          onClick={() => onTabChange(tab.value)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
  if (asSheet) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        {!hideTrigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
        <Dialog.Portal>
          <Dialog.Overlay className="dlg-overlay sheet-menu-overlay" />
          <Dialog.Content className="sheet-menu sheet-menu-unified sheet-menu-modal" aria-describedby={undefined}>
            <div className="sheet-menu-mobile-head">
              <Dialog.Title>{label}</Dialog.Title>
              <Dialog.Close className="dlg-x" aria-label={t("cancel")}><X size={17} /></Dialog.Close>
            </div>
            {mobilePreview}
            {showTabs && tabsView}
            <div className="sheet-menu-body">{children}</div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  if (asDock) {
    return (
      <>
        {trigger}
        {open && dockHost
          ? createPortal(
              <aside className="sheet-menu sheet-menu-unified studio-style-dock" aria-label={label}>
                <div className="studio-style-dock-head">
                  <strong>{label}</strong>
                  <button className="dlg-x" type="button" aria-label={t("cancel")} onClick={() => onOpenChange?.(false)}>
                    <X size={17} />
                  </button>
                </div>
                {showTabs && tabsView}
                <div className="sheet-menu-body">{children}</div>
              </aside>,
              dockHost
            )
          : null}
      </>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {hideTrigger ? (
        <Popover.Anchor asChild>
          <span className="sheet-tool-anchor" aria-hidden="true" />
        </Popover.Anchor>
      ) : (
        <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      )}
      <Popover.Portal>
        <Popover.Content
          className={`menu sheet-menu sheet-menu-unified${hideTrigger ? " is-compact-popover" : ""}`}
          align="end"
          sideOffset={8}
          collisionPadding={12}
          sticky="always"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            /* Select 的菜单通过 Portal 挂在 body 下；从 Popover 看，它几何上属于“外部”。
               不在这里识别子菜单的话，打开、选择或再次点触发器收起 Select 时，父级
               版式面板会先收到 outside 事件并一并关闭。只豁免明确标记过的版式子菜单，
               点击真正的面板外部仍按 Popover 原本的规则关闭。 */
            const target = event.target;
            if (target instanceof Element && target.closest(".resume-style-submenu")) event.preventDefault();
          }}
        >
          {showTabs && tabsView}
          <div className="sheet-menu-body">{children}</div>
          <Popover.Arrow className="sheet-menu-arrow" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function RenameResumeDialog({
  resumeSet,
  onClose,
  onDone,
}: {
  resumeSet: ResumeSet;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const { t } = useLang();
  const curName = resumeSet.name;
  const [name, setName] = useState(curName);
  const ready = !!name.trim() && name.trim() !== curName;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg dlg-narrow" aria-describedby={undefined}>
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">{t("set_rename_title")}</Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
          </div>
          <form
            className="dlg-body master-set-dlg"
            onSubmit={(event) => {
              event.preventDefault();
              if (!ready) return;
              const nextName = name.replace(/\s+/g, " ").trim().slice(0, 24);
              if (!nextName) return;
              renameResumeSet(resumeSet.id, nextName);
              onDone(nextName);
            }}
          >
            <input
              className="dlg-input"
              value={name}
              maxLength={24}
              autoFocus
              placeholder={t("set_name_ph")}
              onChange={(event) => setName(event.target.value)}
            />
            <div className="resume-blank-actions">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t("cancel")}
              </Button>
              <Button type="submit" variant="primary" disabled={!ready}>
                {t("save")}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* 右栏（AI 建议 / 基于 / 证据库）整块撤了：改写理由进了文档里的 diff 卡，
   全采纳挂在改写入口旁，证据追溯由每条要点自带的来源 chip 承担（点了跳经历库）。
   同一份信息不再在三百像素外复述一遍。 */

