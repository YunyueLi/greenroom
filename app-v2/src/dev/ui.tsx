import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as Dialog from "@radix-ui/react-dialog";
import { Bookmark, Check, Inbox, Plus } from "lucide-react";
import { Button, IconButton } from "../components/ui/Button";
import { Select } from "../components/ui/Select";
import { SearchSelect } from "../components/ui/SearchSelect";
import { EmptyState, Skeleton, ErrorNote } from "../components/ui/feedback";
import { Field, Input, Textarea } from "../components/ui/Field";
import { DialogContent } from "../components/ui/Dialog";
import { Patterns } from "./Patterns";
import { LanguageScope } from "../i18n";
import { TooltipProvider } from "../components/primitives";
import { CatalogueNavigation, ComponentDoc } from "./catalog/Frame";
import { Foundations } from "./catalog/Foundations";
import { StatusExamples, AdditionalFeedback, AdditionalOverlays, NavigationExamples } from "./catalog/Primitives";
import { OpportunityExamples } from "./catalog/Opportunities";
import { ContentExamples } from "./catalog/Content";
import { ResumeExamples } from "./catalog/Resume";
import { MediaExamples } from "./catalog/Media";
import { Guidelines, Inventory } from "./catalog/Inventory";
import { componentCatalog } from "./catalog/registry";

import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/primitives.css";
import "../styles/shell.css";
import "../styles/screens.css";
import "../styles/live.css";
import "../styles/editor.css";
import "../styles/sheet.css";
import "./ui.css";
import "./catalog/catalog.css";

// Development-only composition of production views. LanguageScope and every
// host runtime are controlled in memory; no account provider or model runs here.
const copy = {
  title: ["组件目录", "Component catalogue"],
  intro: [
    "从视觉基础到实际业务组合。查找组件，操作状态，展开查看来源和代码用法。",
    "From visual foundations to production compositions. Find a component, exercise its states, and inspect its source and usage.",
  ],
  dev: [
    "本地开发目录。材料为虚构示例，操作只改变本页内存；不连接账号或模型。",
    "Local development catalogue. Materials are fictional; actions only change page memory, with no account or model connection.",
  ],
  environment: ["显示设置", "Display settings"],
  light: ["浅色", "Light"],
  dark: ["深色", "Dark"],
  cool: ["冷调纸色", "Cool paper"],
  warm: ["暖调纸色", "Warm paper"],
  long: ["长文本样例", "Long text examples"],
  jump: ["跳转到示例", "Jump to examples"],
  actions: ["按钮", "Buttons"],
  actionsHelp: [
    "点击按钮查看本地计数，切换收藏状态。加载示例由“完成加载”结束，可重复检查禁用行为。",
    "Use the buttons to update the local count or toggle a bookmark. End the loading example with “Finish loading” to inspect its disabled state without a timer.",
  ],
  primary: ["添加示例", "Add example"],
  secondary: ["保存草稿", "Save draft"],
  ghost: ["查看详情", "View details"],
  subtle: ["应用选择", "Apply selection"],
  danger: ["移除示例", "Remove example"],
  disabled: ["暂不可用", "Unavailable"],
  bookmarked: ["收藏示例", "Bookmark example"],
  clicks: ["操作次数", "Action count"],
  sizes: ["按钮尺寸", "Button sizes"],
  small: ["小尺寸", "Small"],
  medium: ["中尺寸", "Medium"],
  large: ["大尺寸", "Large"],
  start: ["开始加载", "Start loading"],
  loading: ["正在加载示例", "Loading example"],
  finish: ["完成加载", "Finish loading"],
  idle: ["尚未开始加载。", "Loading has not started."],
  loaded: ["示例已加载。", "Example loaded."],
  fields: ["字段与选择器", "Fields and selectors"],
  fieldsHelp: [
    "输入使用生产表单样式。下拉菜单支持方向键与回车；搜索框支持筛选、无结果与 Esc 关闭。禁用项应始终保持不可选。",
    "Inputs use production form styles. Use arrow keys and Enter in menus; filter the searchable list, try no results, and close with Escape. Disabled options must remain unavailable.",
  ],
  name: ["示例名称", "Example name"],
  nameHint: ["输入一个虚构材料名称", "Enter a fictional material name"],
  notes: ["备注", "Notes"],
  notesHint: ["填写本页内的示例备注", "Write a note for this example"],
  locked: ["禁用字段", "Disabled field"],
  lockedValue: ["暂不允许编辑的示例", "An example that cannot be edited"],
  stage: ["示例阶段", "Example stage"],
  draft: ["草稿", "Draft"],
  blocked: ["暂停使用（不可选）", "Paused (unavailable)"],
  ready: ["准备就绪", "Ready"],
  stageLocked: ["禁用选择器", "Disabled selector"],
  selected: ["当前选择", "Current selection"],
  role: ["示例岗位方向", "Example role area"],
  searchHint: ["搜索岗位方向", "Search role areas"],
  searchEmpty: ["没有匹配的方向，请更换关键词。", "No matching role areas. Try another keyword."],
  choose: ["请选择方向", "Choose a role area"],
  searchLocked: ["禁用搜索选择器", "Disabled searchable selector"],
  product: ["产品管理", "Product management"],
  design: ["体验设计", "Experience design"],
  research: ["用户研究", "User research"],
  productLong: [
    "面向多地区与多语言协作团队的高级产品管理方向（虚构岗位）",
    "Senior product management for teams collaborating across regions and languages (fictional role)",
  ],
  readyLong: [
    "准备就绪：已核对全部示例材料，可继续本地演示",
    "Ready: all example materials have been checked and the local demonstration can continue",
  ],
  longName: [
    "跨地区协作与多语言体验改进项目的完整材料说明（虚构示例）",
    "Complete material notes for a cross-region collaboration and multilingual experience project (fictional example)",
  ],
  longNote: [
    "这是一段用于检查换行、可读性与窄屏布局的虚构说明。它不代表任何真实求职者的工作经历，也不会保存到账号。超长连续文本：跨地区协作与多语言体验改进项目完整材料说明用于验证窄屏组件的真实排版表现。",
    "This fictional description checks wrapping, readability and narrow layouts. It does not describe a real applicant’s experience and is never saved to an account. Unbroken identifier: CrossRegionCollaborationAndMultilingualExperienceImprovementProjectReferenceMaterialForNarrowViewportReview.",
  ],
  longAction: [
    "查看跨地区协作与多语言体验改进项目的完整示例材料",
    "Review materials: CrossRegionCollaborationAndMultilingualExperienceImprovementProject",
  ],
  feedback: ["反馈与无内容", "Feedback and empty content"],
  feedbackHelp: [
    "重试保留在真实表单中：它只开始加载，不应提交表单。使用“完成重试”显示结果，再用“重置错误”重现。下方空态可添加和移除本地示例。",
    "Retry stays inside a real form: it starts loading and must not submit the form. Use “Finish retry” to show the result, then “Reset error” to repeat. Add and remove a local example in the empty state below.",
  ],
  error: ["示例材料暂时无法读取，请重试。", "The example material could not be read. Please retry."],
  errorLong: [
    "示例材料暂时无法读取。请核对跨地区协作与多语言体验项目的材料名称，然后重试；本次失败不会移除你已输入的备注。",
    "The example material could not be read. Check the material name for the cross-region collaboration and multilingual experience project, then retry. This failure does not remove the notes you entered.",
  ],
  retry: ["重试", "Retry"],
  retryFinish: ["完成重试", "Finish retry"],
  retryReset: ["重置错误", "Reset error"],
  retries: ["重试次数", "Retry count"],
  submits: ["表单提交次数", "Form submit count"],
  submit: ["测试表单提交", "Test form submission"],
  recovered: [
    "示例材料已恢复，可以继续检查。",
    "The example material is available again. You can continue checking it.",
  ],
  emptyTitle: ["尚无示例材料", "No example materials yet"],
  emptyHelp: [
    "添加一份虚构材料，查看无内容状态如何切换为结果。",
    "Add fictional material to see the empty state change into a result.",
  ],
  material: ["虚构材料：协作项目复盘", "Fictional material: collaboration project review"],
  remove: ["清空示例", "Clear example"],
  patterns: ["组合与表单", "Patterns and forms"],
  overlays: ["弹层与键盘", "Dialogs and keyboard"],
  overlaysHelp: [
    "打开生产使用的 Radix Dialog。检查初始焦点、Tab 与 Shift+Tab 循环、Esc 关闭及焦点返回；保存只更新下方本地结果。",
    "Open the Radix Dialog used in production. Check initial focus, Tab and Shift+Tab containment, Escape dismissal and focus return. Saving only updates the local result below.",
  ],
  open: ["编辑示例", "Edit example"],
  dialogTitle: ["编辑示例材料", "Edit example material"],
  dialogHelp: [
    "这份材料仅用于组件检查。编辑名称后保存，或取消返回。",
    "This material is only for component checks. Edit its name and save, or cancel to return.",
  ],
  cancel: ["取消", "Cancel"],
  close: ["关闭弹层", "Close dialog"],
  save: ["保存示例", "Save example"],
  result: ["保存结果", "Saved result"],
  unsaved: ["尚未保存", "Nothing saved yet"],
} as const;
type CopyKey = keyof typeof copy;
type Language = "zh" | "en";
type LoadState = "idle" | "loading" | "success";

function UIShowcase() {
  const [lang, setLang] = useState<Language>("zh");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [paper, setPaper] = useState<"cool" | "warm">("cool");
  const [long, setLong] = useState(false);
  const label = (key: CopyKey) => copy[key][lang === "zh" ? 0 : 1];
  const [actions, setActions] = useState(0);
  const [bookmark, setBookmark] = useState(false);
  const [loading, setLoading] = useState<LoadState>("idle");
  const [stage, setStage] = useState("draft");
  const [role, setRole] = useState("");
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [retryState, setRetryState] = useState<"error" | "loading" | "success">("error");
  const [retries, setRetries] = useState(0);
  const [submits, setSubmits] = useState(0);
  const [hasMaterial, setHasMaterial] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialogNameRef = useRef<HTMLInputElement>(null);
  const dialogReturnFocusRef = useRef<HTMLElement | null>(null);
  const [dialogName, setDialogName] = useState("");
  const [savedName, setSavedName] = useState("");
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = `Greenroom · ${copy.title[lang === "zh" ? 0 : 1]}`;
  }, [lang]);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.paper = paper;
  }, [theme, paper]);

  const stages = [
    { value: "draft", label: label("draft") },
    { value: "blocked", label: label("blocked"), disabled: true },
    { value: "ready", label: label(long ? "readyLong" : "ready") },
  ];
  const roles = [
    { value: "product", label: label(long ? "productLong" : "product") },
    { value: "design", label: label("design") },
    { value: "research", label: label("research") },
  ];
  const increment = () => setActions((count) => count + 1);
  useEffect(() => {
    const reveal = () => {
      const id = window.location.hash.slice(1);
      if (!id.startsWith("component-")) return;
      const target = document.getElementById(id);
      if (target instanceof HTMLDetailsElement) {
        target.open = true;
        target.closest(".catalog-example")?.scrollIntoView({ block: "start" });
      }
    };
    window.addEventListener("hashchange", reveal);
    reveal();
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return (
    <LanguageScope lang={lang} onChange={setLang}>
      <TooltipProvider>
        <div className="catalog-layout">
          <CatalogueNavigation />
          <main id="ui-showcase" className="ui-page">
            <header className="ui-header">
              <h1>Greenroom · {label("title")}</h1>
              <p className="ui-copy">{label("intro")}</p>
              <p className="ui-muted">{label("dev")}</p>
              <p className="catalog-coverage">
                {lang === "zh"
                  ? `${componentCatalog.length} 项组件、组合与视觉规范，按下方目录浏览。`
                  : `${componentCatalog.length} components, compositions and visual foundations, organized in the directory.`}
              </p>
            </header>
            <section className="ui-environment" aria-label={label("environment")}>
              <div className="ui-actions">
                <Button
                  id="theme-light"
                  type="button"
                  aria-pressed={theme === "light"}
                  variant={theme === "light" ? "subtle" : "ghost"}
                  onClick={() => setTheme("light")}
                >
                  {label("light")}
                </Button>
                <Button
                  id="theme-dark"
                  type="button"
                  aria-pressed={theme === "dark"}
                  variant={theme === "dark" ? "subtle" : "ghost"}
                  onClick={() => setTheme("dark")}
                >
                  {label("dark")}
                </Button>
                <Button
                  id="paper-cool"
                  aria-pressed={paper === "cool"}
                  variant={paper === "cool" ? "subtle" : "ghost"}
                  onClick={() => setPaper("cool")}
                >
                  {label("cool")}
                </Button>
                <Button
                  id="paper-warm"
                  aria-pressed={paper === "warm"}
                  variant={paper === "warm" ? "subtle" : "ghost"}
                  onClick={() => setPaper("warm")}
                >
                  {label("warm")}
                </Button>
                <span className="ui-control-divider" aria-hidden />
                <Button
                  id="lang-zh"
                  type="button"
                  lang="zh-CN"
                  aria-pressed={lang === "zh"}
                  variant={lang === "zh" ? "subtle" : "ghost"}
                  onClick={() => setLang("zh")}
                >
                  中文
                </Button>
                <Button
                  id="lang-en"
                  type="button"
                  lang="en"
                  aria-pressed={lang === "en"}
                  variant={lang === "en" ? "subtle" : "ghost"}
                  onClick={() => setLang("en")}
                >
                  English
                </Button>
                <Button
                  id="long-copy"
                  type="button"
                  aria-pressed={long}
                  variant={long ? "subtle" : "secondary"}
                  onClick={() => setLong(!long)}
                >
                  {label("long")}
                </Button>
              </div>
            </section>

            <Foundations theme={theme} paper={paper} />

            <section id="actions" className="ui-section" aria-labelledby="actions-title">
              <div className="ui-section-heading">
                <h2 id="actions-title">{label("actions")}</h2>
                <p>{label("actionsHelp")}</p>
              </div>
              <ComponentDoc names={["button", "icon-button"]}>
                <div className="ui-stack">
                  <div className="ui-actions">
                    <Button
                      id="action-primary"
                      type="button"
                      variant="primary"
                      icon={<Plus size={16} />}
                      onClick={increment}
                    >
                      {label("primary")}
                    </Button>
                    <Button type="button" onClick={increment}>
                      {label("secondary")}
                    </Button>
                    <Button type="button" variant="ghost" onClick={increment}>
                      {label("ghost")}
                    </Button>
                    <Button type="button" variant="subtle" trailing={<Check size={16} />} onClick={increment}>
                      {label("subtle")}
                    </Button>
                    <Button type="button" variant="danger" onClick={increment}>
                      {label("danger")}
                    </Button>
                    <Button id="action-disabled" type="button" disabled onClick={increment}>
                      {label("disabled")}
                    </Button>
                    <IconButton
                      id="icon-toggle"
                      type="button"
                      label={label("bookmarked")}
                      active={bookmark}
                      aria-pressed={bookmark}
                      onClick={() => setBookmark(!bookmark)}
                    >
                      <Bookmark size={18} />
                    </IconButton>
                  </div>
                  <p className="ui-status">
                    {label("clicks")}:{" "}
                    <output id="action-count" aria-live="polite">
                      {actions}
                    </output>
                  </p>
                  <div className="ui-actions" role="group" aria-label={label("sizes")}>
                    <Button id="size-sm" type="button" size="sm" onClick={increment}>
                      {label("small")}
                    </Button>
                    <Button id="size-md" type="button" size="md" onClick={increment}>
                      {label("medium")}
                    </Button>
                    <Button id="size-lg" type="button" size="lg" onClick={increment}>
                      {label("large")}
                    </Button>
                  </div>
                  {long && (
                    <div className="ui-copy">
                      <Button id="long-action" type="button" full icon={<Plus size={16} />} onClick={increment}>
                        {label("longAction")}
                      </Button>
                      <p>{label("longNote")}</p>
                    </div>
                  )}
                  <div className="ui-actions">
                    <Button
                      id="loading-start"
                      type="button"
                      disabled={loading === "loading"}
                      onClick={() => setLoading("loading")}
                    >
                      {label("start")}
                    </Button>
                    {loading === "loading" && (
                      <>
                        <Button id="loading-button" type="button" variant="primary" loading>
                          {label("loading")}
                        </Button>
                        <Button id="loading-finish" type="button" onClick={() => setLoading("success")}>
                          {label("finish")}
                        </Button>
                      </>
                    )}
                  </div>
                  <p id="loading-status" className="ui-status" role="status" data-state={loading}>
                    {label(loading === "success" ? "loaded" : loading === "loading" ? "loading" : "idle")}
                  </p>
                  {loading === "loading" && <Skeleton lines={3} />}
                </div>
              </ComponentDoc>
            </section>

            <section id="fields" className="ui-section" aria-labelledby="fields-title">
              <div className="ui-section-heading">
                <h2 id="fields-title">{label("fields")}</h2>
                <p>{label("fieldsHelp")}</p>
              </div>
              <ComponentDoc names={["field", "input", "textarea", "select", "search-select"]}>
                <div className="ui-fields">
                  <Field id="sample-name" label={label("name")}>
                    <Input
                      id="sample-name"
                      value={name}
                      placeholder={label(long ? "longName" : "nameHint")}
                      onChange={(event) => setName(event.target.value)}
                      autoComplete="off"
                    />
                  </Field>
                  <Field id="sample-locked" label={label("locked")}>
                    <Input id="sample-locked" value={label("lockedValue")} disabled />
                  </Field>
                  <Field id="sample-notes" label={label("notes")} className="ui-field-wide">
                    <Textarea
                      id="sample-notes"
                      rows={3}
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      placeholder={label(long ? "longNote" : "notesHint")}
                    />
                  </Field>
                  <div className="dlg-row">
                    <label className="dlg-l" htmlFor="sample-select">
                      {label("stage")}
                    </label>
                    <Select
                      id="sample-select"
                      ariaLabel={label("stage")}
                      options={stages}
                      value={stage}
                      onChange={setStage}
                      matchTriggerWidth
                    />
                    <p className="ui-status">
                      {label("selected")}:{" "}
                      <output id="select-value" data-value={stage}>
                        {stages.find((item) => item.value === stage)?.label}
                      </output>
                    </p>
                  </div>
                  <div className="dlg-row">
                    <label className="dlg-l" htmlFor="disabled-select">
                      {label("stageLocked")}
                    </label>
                    <Select
                      id="disabled-select"
                      ariaLabel={label("stageLocked")}
                      options={stages}
                      value="draft"
                      onChange={setStage}
                      disabled
                    />
                  </div>
                  <div className="dlg-row">
                    <label className="dlg-l" htmlFor="sample-search">
                      {label("role")}
                    </label>
                    <SearchSelect
                      id="sample-search"
                      options={roles}
                      value={role}
                      onChange={setRole}
                      ariaLabel={label("role")}
                      searchPlaceholder={label("searchHint")}
                      emptyLabel={label("searchEmpty")}
                      placeholder={label("choose")}
                    />
                    <p className="ui-status">
                      {label("selected")}:{" "}
                      <output id="search-value" data-value={role}>
                        {roles.find((item) => item.value === role)?.label || label("choose")}
                      </output>
                    </p>
                  </div>
                  <div className="dlg-row">
                    <label className="dlg-l" htmlFor="disabled-search">
                      {label("searchLocked")}
                    </label>
                    <SearchSelect
                      id="disabled-search"
                      options={roles}
                      value="design"
                      onChange={setRole}
                      ariaLabel={label("searchLocked")}
                      searchPlaceholder={label("searchHint")}
                      emptyLabel={label("searchEmpty")}
                      disabled
                    />
                  </div>
                </div>
              </ComponentDoc>
            </section>

            <Patterns english={lang === "en"} />
            <StatusExamples />

            <section id="feedback" className="ui-section" aria-labelledby="feedback-title">
              <div className="ui-section-heading">
                <h2 id="feedback-title">{label("feedback")}</h2>
                <p>{label("feedbackHelp")}</p>
              </div>
              <ComponentDoc names={["empty", "error", "skeleton"]}>
                <div className="ui-stack">
                  <form
                    id="retry-form"
                    className="ui-stack"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setSubmits((count) => count + 1);
                    }}
                  >
                    <div id="retry-status" data-state={retryState}>
                      {/* Keep the retry button mounted during activation. Removing it in
                  onClick can suppress the browser's default form submission and
                  hide a missing type="button" regression. Clear it on success. */}
                      {retryState !== "success" && (
                        <ErrorNote
                          text={label(long ? "errorLong" : "error")}
                          retryLabel={label("retry")}
                          onRetry={() => {
                            setRetries((count) => count + 1);
                            setRetryState("loading");
                          }}
                        />
                      )}
                      {retryState === "loading" && (
                        <div className="ui-stack" aria-busy="true">
                          <p role="status">{label("loading")}</p>
                          <Skeleton lines={3} />
                        </div>
                      )}
                      {retryState === "success" && <p role="status">{label("recovered")}</p>}
                    </div>
                    <div className="ui-actions">
                      {retryState === "loading" && (
                        <Button id="retry-finish" type="button" onClick={() => setRetryState("success")}>
                          {label("retryFinish")}
                        </Button>
                      )}
                      <Button id="retry-reset" type="button" variant="ghost" onClick={() => setRetryState("error")}>
                        {label("retryReset")}
                      </Button>
                      <Button id="form-submit" type="submit">
                        {label("submit")}
                      </Button>
                    </div>
                    <div className="ui-counts">
                      <p>
                        {label("retries")}:{" "}
                        <output id="retry-count" aria-live="polite">
                          {retries}
                        </output>
                      </p>
                      <p>
                        {label("submits")}:{" "}
                        <output id="submit-count" aria-live="polite">
                          {submits}
                        </output>
                      </p>
                    </div>
                  </form>
                  <div className="ui-empty-example">
                    {hasMaterial ? (
                      <div id="empty-result" className="ui-stack">
                        <h3>{label(long ? "longName" : "material")}</h3>
                        <p className="ui-copy">{label("longNote")}</p>
                        <div>
                          <Button id="empty-reset" type="button" onClick={() => setHasMaterial(false)}>
                            {label("remove")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <EmptyState
                        icon={<Inbox size={24} />}
                        title={label("emptyTitle")}
                        sub={label("emptyHelp")}
                        action={
                          <Button
                            id="empty-add"
                            type="button"
                            icon={<Plus size={16} />}
                            onClick={() => setHasMaterial(true)}
                          >
                            {label("primary")}
                          </Button>
                        }
                      />
                    )}
                  </div>
                </div>
              </ComponentDoc>
              <div className="catalog-section-extra">
                <AdditionalFeedback />
              </div>
            </section>

            <section id="overlays" className="ui-section" aria-labelledby="overlays-title">
              <div className="ui-section-heading">
                <h2 id="overlays-title">{label("overlays")}</h2>
                <p>{label("overlaysHelp")}</p>
              </div>
              <ComponentDoc names={["dialog"]}>
                <div className="ui-stack">
                  <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}>
                    <div>
                      <Button
                        id="dialog-open"
                        type="button"
                        aria-haspopup="dialog"
                        aria-expanded={dialogOpen}
                        onClick={(event) => {
                          dialogReturnFocusRef.current = event.currentTarget;
                          setDialogName(savedName || label(long ? "longName" : "material"));
                          setDialogOpen(true);
                        }}
                      >
                        {label("open")}
                      </Button>
                    </div>
                    <DialogContent
                      className="ui-dialog"
                      title={label("dialogTitle")}
                      closeLabel={label("close")}
                      description={label(long ? "longNote" : "dialogHelp")}
                      initialFocusRef={dialogNameRef}
                      returnFocusRef={dialogReturnFocusRef}
                      footer={
                        <>
                          <Dialog.Close asChild>
                            <Button variant="ghost">{label("cancel")}</Button>
                          </Dialog.Close>
                          <Button
                            id="dialog-save"
                            form="example-edit-form"
                            type="submit"
                            variant="primary"
                            disabled={!dialogName.trim()}
                          >
                            {label("save")}
                          </Button>
                        </>
                      }
                    >
                      <form
                        id="example-edit-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          setSavedName(dialogName.trim());
                          setDialogOpen(false);
                        }}
                      >
                        <Field id="dialog-name" label={label("name")}>
                          <Input
                            ref={dialogNameRef}
                            value={dialogName}
                            onChange={(event) => setDialogName(event.target.value)}
                            autoComplete="off"
                          />
                        </Field>
                      </form>
                    </DialogContent>
                  </Dialog.Root>
                  <p className="ui-status">
                    {label("result")}:{" "}
                    <output id="dialog-result" data-value={savedName}>
                      {savedName || label("unsaved")}
                    </output>
                  </p>
                </div>
              </ComponentDoc>
              <div className="catalog-section-extra">
                <AdditionalOverlays />
              </div>
            </section>
            <NavigationExamples />
            <OpportunityExamples />
            <ContentExamples />
            <ResumeExamples />
            <MediaExamples />
            <Guidelines />
            <Inventory />
          </main>
        </div>
      </TooltipProvider>
    </LanguageScope>
  );
}

if (import.meta.env.DEV) createRoot(document.getElementById("root")!).render(<UIShowcase />);
