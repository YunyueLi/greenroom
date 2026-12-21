import { writeAccountCache } from "../lib/local-owner";
/* ============================================================================
   简历结构化编辑：左表单，右边那张纸实时跟着变
   ----------------------------------------------------------------------------
   量的是超级简历的编辑器（2026.08.05，登录态）：左栏 519px 表单、右栏整页预览；
   模块标题一行 + 模块级删除；条目卡「名称 + 时间」两个输入；「添加一段××」是
   模块底部的文字按钮；模块管理是一个弹层，上半段已有模块（改名/删除/排序）、
   下半段预设模块 + 自定义。它的排序是拖拽。

   我们的差异：他们的字段拆得更碎（职位/公司/城市各一格），我们的底层是
   parseResume 的三段结构（名称行｜时间行｜要点行），表单就按这三段给，
   保存时序列化回主档纯文本——别的功能（找岗位、抽经历、按岗位改写）读的
   还是同一份文本，谁也不用改。

   排序（2026.08.06 补）：条目和模块都能拖。原来这里画了一个抓手图标却不能拖，
   排序只能按上移/下移两个箭头——有标记没行为是骗人，箭头又占着每个模块头。
   现在抓手是真抓手，键盘也走它：焦点落在抓手上按上下方向键，一次移一格，
   条目移到头会跨到相邻模块（拖拽能做到的，键盘一样能做到）。
   实现用指针事件手写，不引拖拽库：鼠标与触屏同一套代码，无头浏览器的鼠标
   序列也能验证它（卡口脚本要跑得动）。

   交互与信息架构重做（2026.08.12）：原来是「一种通用条目 × 全部展开」——六个模块
   五条经历在表单栏里摊开近两千像素，模块之间没有分界，教育经历也问「所在部门」。
   这一轮改三件：

   · **条目默认收起**，一行名称加一行摘要，点开才是表单。不做超级简历那种全局只能
     开一张的手风琴：他们那么做是因为一条经历是一次服务端事务（保存按钮、换卡自动
     存、离开被拦），我们改的是内存里的 draft、事务边界在工作室顶栏那颗保存加版本
     历史，照抄单开就是白抄一层限制。所以多开，而且各自记得住（见下面 gr_editor_open）。
   · **模块按类型分区**：类型图标 + 一个可改的模块名 + 间距，不画框线（分区感来自
     字级跳档和留白）。模块自己也能收起整区。
   · **字段集按类型分**（lib/resume-modules.ts）：差别只在标签和露不露那一格，
     位序绝不变。改的是界面，不是文本——重构前后 parseResume 一字不差。
   ============================================================================ */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import TextareaAutosize from "react-textarea-autosize";
import * as Popover from "@radix-ui/react-popover";
import {
  Plus,
  Trash2,
  GripVertical,
  X,
  ImagePlus,
  Eye,
  EyeOff,
  Indent,
  Outdent,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Link2,
  RemoveFormatting,
  ChevronDown,
  ChevronRight,
  Pencil,
  Briefcase,
  GraduationCap,
  BriefcaseBusiness,
  FolderKanban,
  Users,
  Award,
  Tags,
  UserRound,
  ContactRound,
  Target,
  FileText,
  Wrench,
  ListChecks,
  Languages,
  FolderOpen,
  BadgeCheck,
} from "lucide-react";
import {
  entryKey,
  lineProps,
  listOf,
  dateFamily,
  majorityDateFamily,
  olNumbers,
  remapFmt,
  tidyFmt,
  MAX_INDENT,
  type LineFmt,
  type ResumeDoc,
  DocSection,
  DocEntry,
} from "../lib/resume-doc";
import {
  editableLinkAt,
  inlineTokens,
  linkLabelIsValid,
  normalizeResumeHref,
  removeInlineLink,
  selectionHasInlineMark,
  setInlineMarkRange,
  stripInlineFormatting,
  toggleInlineMark,
  normalizeInlineSource,
  upsertInlineLink,
  type InlineMark,
} from "../lib/resume-inline";
import {
  FIELD_DEFS,
  GROUP_TITLES,
  parseFieldLines,
  readFields,
  writeFields,
  serializeFieldLines,
  docLang,
  readContactFields,
  writeContactFields,
  type ContactKey,
  type FieldGroup,
} from "../lib/resume-fields";
import {
  CELLS,
  GENERIC_LABELS,
  compactLinesOf,
  kindOf,
  specOf,
  summaryOf,
  type CellId,
  type ModKind,
} from "../lib/resume-modules";
import type { ResumeDateFamily } from "../lib/resume-date";
import { isKnownResumeHeading } from "../lib/resume-headings";
import { matchSchoolTags } from "../lib/resume-school-tags";
import { useAvatar, setAvatar } from "../data/store";
import { tr, useLang } from "../i18n";
import { Button, IconButton, SearchSelect, Select } from "./primitives";
import { AvatarCropDialog } from "./AvatarCropDialog";
import { ResumeDateField } from "./ResumeDateField";
import "../styles/editor.css";

/* 编辑器里的字段名和动作会直接影响用户如何填写当前这份简历，所以跟随简历语言；
   左侧导航、工作室顶栏等产品外壳仍跟随账号的界面语言。 */
const ResumeEditorLanguageContext = createContext<"zh" | "en" | null>(null);

function useResumeEditorLang() {
  const resumeLanguage = useContext(ResumeEditorLanguageContext);
  const { lang: interfaceLanguage } = useLang();
  const lang = resumeLanguage ?? interfaceLanguage;
  const t = useMemo(() => (key: string, vars?: Record<string, string | number>) => tr(lang, key, vars), [lang]);
  return { lang, t };
}

/* 类型图标：线性图标跟着 currentColor 走，深色主题不用另配一套（超级简历用的是
   20×20 位图，亮暗两份）。图标只映射在这里，lib/resume-modules.ts 保持纯数据。 */
const KIND_ICON: Record<ModKind, typeof FileText> = {
  edu: GraduationCap,
  work: Briefcase,
  intern: BriefcaseBusiness,
  project: FolderKanban,
  campus: Users,
  award: Award,
  extras: Tags,
  skill: Wrench,
  compact: ListChecks,
  summary: UserRound,
  generic: FileText,
};

/** 读某一格。五格里三格是可选字段，head 和 meta 不是，取值只写这一处 */
function cellOf(e: DocEntry, id: CellId): string {
  if (id === "head") return e.head;
  if (id === "meta") return e.meta;
  return e[id] ?? "";
}

/* ---- 展开状态：存在本地，不进工作区 ------------------------------------------
   展开哪几张是「这台设备上这个人怎么看」，不是他的求职资料。塞进工作区（data/store）
   就得跟着云同步走，等于让两台设备互相改对方的折叠状态。存法沿用 PipelineTable
   那套界面偏好的通路：localStorage 里一个 gr_ 开头的键，带版本号，读的时候校验，
   坏了整份回默认，不留半截状态。

   身份用 entryKey()（内容指纹）而不是下标：拖动排序、改要点都不影响它，所以拖完
   一条经历它还是展开的。模块用标题当身份。 */
const OPEN_KEY = "gr_editor_open";
const OPEN_V = 1;
/* 存下来的条数给个上限。指纹会随内容变，长年累月攒下来的旧指纹不该无限占地方；
   新的插在最前，超出的从尾部丢掉。 */
const OPEN_CAP = 300;

interface OpenState {
  /** 展开着的条目指纹。条目默认收起，所以存「开着的」 */
  ents: string[];
  /** 收起了的模块标题。模块默认展开，所以存「关着的」 */
  mods: string[];
}
const OPEN_NONE: OpenState = { ents: [], mods: [] };

function loadOpen(): OpenState {
  try {
    const raw = localStorage.getItem(OPEN_KEY);
    if (!raw) return OPEN_NONE;
    const parsed = JSON.parse(raw) as { v?: number; ents?: unknown; mods?: unknown };
    if (parsed?.v !== OPEN_V) return OPEN_NONE;
    const strs = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
    return { ents: strs(parsed.ents).slice(0, OPEN_CAP), mods: strs(parsed.mods).slice(0, OPEN_CAP) };
  } catch {
    return OPEN_NONE;
  }
}
function saveOpen(s: OpenState) {
  try {
    writeAccountCache(OPEN_KEY, JSON.stringify({ v: OPEN_V, ents: s.ents.slice(0, OPEN_CAP), mods: s.mods.slice(0, OPEN_CAP) }));
  } catch {
    /* 隐私模式禁写：这一次照常用，只是记不住 */
  }
}

/** 这个小节归基本信息卡管，不在下面的模块列表里重复出现一次 */
function fieldGroupOf(title: string): FieldGroup | null {
  const s = title.trim();
  if (!s) return null;
  const low = s.toLowerCase();
  for (const g of ["basic", "intent"] as FieldGroup[]) {
    const x = GROUP_TITLES[g];
    if (s === x.zh || low === x.en.toLowerCase() || x.alias.some((a) => s === a || low === a.toLowerCase())) return g;
  }
  return null;
}

/* 固定资料模块和普通经历模块必须共用同一层外壳。差异只留在头部插槽：基本信息、
   求职意向没有拖拽、改名和删除；经历模块仍保留这些动作。折叠按钮由外壳统一画，
   避免前两块再长出一套字号、间距和图标位置。 */
function EditorModuleShell({
  icon: Icon,
  title,
  leading,
  actions,
  afterToggle,
  open,
  onToggle,
  toggleLabel,
  toggleData,
  children,
  className = "",
  ...sectionProps
}: Omit<ComponentPropsWithoutRef<"section">, "title"> & {
  icon: typeof FileText;
  title: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  afterToggle?: ReactNode;
  open: boolean;
  onToggle: () => void;
  toggleLabel: string;
  toggleData?: string | number;
}) {
  return (
    <section className={`red-mod red-sec ${className}`.trim()} {...sectionProps}>
      <div className="red-mod-h">
        {leading}
        <Icon size={16} className="red-mod-i" aria-hidden="true" />
        {title}
        <span className="grow" />
        {actions}
        <IconButton label={toggleLabel} aria-expanded={open} data-modtoggle={toggleData} onClick={onToggle}>
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </IconButton>
        {afterToggle}
      </div>
      {open ? children : null}
    </section>
  );
}

/** 一个插入点：把东西放到 si 号模块的第 ei 位（模块自己排序时 ei = -1，si 就是插入位） */
interface Spot {
  si: number;
  ei: number;
  y: number;
}
interface Drag {
  kind: "entry" | "mod";
  from: { si: number; ei: number };
  to: { si: number; ei: number };
}

/** 诊断面板点「去改」时传进来的定位：模块名，或 __basic / __add 两个特殊位 */
export interface EditFocus {
  n: number;
  target: string;
}

export function ResumeEditor({
  doc,
  onChange,
  focus,
  hidden,
  onToggleHidden,
  hiddenSchoolTags,
  onToggleSchoolTags,
}: {
  doc: ResumeDoc;
  onChange: (d: ResumeDoc) => void;
  focus?: EditFocus | null;
  /** 这一版不显示的条目指纹。藏起来的段落留在主档里，只是不上纸 */
  hidden?: ReadonlySet<string>;
  onToggleHidden?: (key: string) => void;
  /** 当前版本不印标签的学校 id；匹配事实本身不存进正文。 */
  hiddenSchoolTags?: ReadonlySet<string>;
  onToggleSchoolTags?: (schoolId: string, hidden: boolean) => void;
}) {
  const resumeLanguage = docLang(doc);
  const t = useMemo(
    () => (key: string, vars?: Record<string, string | number>) => tr(resumeLanguage, key, vars),
    [resumeLanguage]
  );
  const defaultDateFamily = (majorityDateFamily(doc) ??
    (resumeLanguage === "en" ? "Apr 2023" : "2023.04")) as ResumeDateFamily;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /* 自动滚动那一圈（rAF）要在渲染之外读到当前拖拽状态，所以状态存两份：
     state 管画面，ref 管循环。 */
  const dragRef = useRef<Drag | null>(null);
  const ptrY = useRef(0);
  const auto = useRef<{ el: HTMLElement | null; dir: number; raf: number }>({ el: null, dir: 0, raf: 0 });
  /* 键盘移完一格，焦点要跟着那个抓手走，不然按第二下就落空了 */
  const [refocus, setRefocus] = useState<string | null>(null);
  /* 从诊断跳进来时高亮一下那个模块 */
  const [pulse, setPulse] = useState<string | null>(null);
  /* 哪几张开着、哪几区收着。一进来从本地读，之后每改一次落一次盘。 */
  const [open, setOpenState] = useState<OpenState>(loadOpen);
  const openSet = useMemo(() => new Set(open.ents), [open.ents]);
  const closedSet = useMemo(() => new Set(open.mods), [open.mods]);
  /* 改法一律给函数，不给现成的值：同一个任务里连点几个开关（键盘连按、脚本批量点）
     会被 React 批到一起，各自都从渲染时那份旧状态算的话，最后只剩一个生效。 */
  const editOpen = (fn: (s: OpenState) => OpenState) => setOpenState(fn);
  useEffect(() => saveOpen(open), [open]);
  /* 正在改名的那个模块（下标）。模块名默认是文本，点了才变输入框——一列六个输入框
     看着像一张表单，而这里要看的是一份简历的骨架。 */
  const [renaming, setRenaming] = useState<number | null>(null);
  /* 刚加的那一条：光标要落在它第一格里 */
  const [landOn, setLandOn] = useState<string | null>(null);

  const patchSection = (i: number, patch: Partial<DocSection>) => {
    const sections = doc.sections.map((s, j) => (j === i ? { ...s, ...patch } : s));
    onChange({ ...doc, sections });
  };
  /** 改模块名：收起状态跟着换钥匙，不然改一个字这一区就自己弹开 */
  const renameSection = (i: number, title: string) => {
    const was = doc.sections[i].title;
    if (was !== title) editOpen((s) => ({ ...s, mods: s.mods.map((m) => (m === was ? title : m)) }));
    patchSection(i, { title });
  };
  const patchEntry = (si: number, ei: number, patch: Partial<DocEntry>) => {
    const sec = doc.sections[si];
    const cur = sec.entries[ei];
    const next = { ...cur, ...patch };
    /* 四格或时间一改，内容指纹就换了。开着的那张卡要跟着换钥匙——少了这一步，
       在公司名里打第二个字它就自己合上了。指纹当身份的代价就是这一处，
       换成下标的话拖动排序又会把展开状态带错人。 */
    const a = entryKey(cur);
    const b = entryKey(next);
    if (a !== b) {
      editOpen((s) => (s.ents.includes(a) ? { ...s, ents: [b, ...s.ents.filter((k) => k !== a && k !== b)] } : s));
    }
    patchSection(si, { entries: sec.entries.map((e, j) => (j === ei ? next : e)) });
  };

  const entOpen = (e: DocEntry) => openSet.has(entryKey(e));
  const toggleEnt = (e: DocEntry) => {
    const k = entryKey(e);
    editOpen((s) => ({ ...s, ents: s.ents.includes(k) ? s.ents.filter((x) => x !== k) : [k, ...s.ents] }));
  };
  const toggleMod = (title: string) => {
    editOpen((s) => ({
      ...s,
      mods: s.mods.includes(title) ? s.mods.filter((x) => x !== title) : [title, ...s.mods],
    }));
  };
  /** 加一条：落到主档末尾，自动展开，光标进第一格。空经历序列化时本来就不留痕，
      所以不学他们「有未落地的新条目时把添加按钮藏起来」那一条。 */
  const addEntry = (si: number) => {
    const sec = doc.sections[si];
    const fresh: DocEntry = { head: "", meta: "", bullets: [] };
    const k = entryKey(fresh);
    editOpen((s) => ({
      ...s,
      ents: [k, ...s.ents.filter((x) => x !== k)],
      mods: s.mods.filter((m) => m !== sec.title),
    }));
    patchSection(si, { entries: [...sec.entries, fresh] });
    setLandOn(`${si}:${sec.entries.length}`);
  };

  /* ---- 挪位置 ------------------------------------------------------------- */
  const moveEntry = (from: { si: number; ei: number }, to: { si: number; ei: number }) => {
    let ti = to.ei;
    if (to.si === from.si) {
      if (ti > from.ei) ti--;
      if (ti === from.ei) return;
    }
    const sections = doc.sections.map((s) => ({ ...s, entries: [...s.entries] }));
    const [ent] = sections[from.si].entries.splice(from.ei, 1);
    sections[to.si].entries.splice(ti, 0, ent);
    onChange({ ...doc, sections });
    setRefocus(`e:${to.si}:${ti}`);
  };
  const moveSection = (from: number, toRaw: number) => {
    let to = toRaw;
    if (to > from) to--;
    /* 基本信息和求职意向不在这个列表里，也就不该被别的模块插到它们前面去——
       纸上那两块永远跟着抬头走。落点夹在第一个看得见的模块之后。 */
    const firstShown = doc.sections.findIndex((s) => !fieldGroupOf(s.title));
    if (firstShown >= 0) to = Math.max(to, firstShown);
    if (to === from || to < 0 || to >= doc.sections.length) return;
    const sections = [...doc.sections];
    const [sec] = sections.splice(from, 1);
    sections.splice(to, 0, sec);
    onChange({ ...doc, sections });
    setRefocus(`m:${to}:0`);
  };

  /* ---- 拖 ---------------------------------------------------------------- */
  const measure = (kind: "entry" | "mod"): Spot[] => {
    const root = rootRef.current;
    const spots: Spot[] = [];
    if (!root) return spots;
    const mods = [...root.querySelectorAll<HTMLElement>("[data-mod]")];
    if (kind === "mod") {
      /* 落点用 data-mod 上的真实下标，不用 DOM 里的第几个：基本信息和求职意向
         两个小节由上面那张卡管，不在这个列表里渲染，两套下标对不上。 */
      mods.forEach((el) => spots.push({ si: Number(el.dataset.mod), ei: -1, y: el.getBoundingClientRect().top }));
      const last = mods[mods.length - 1];
      if (last) spots.push({ si: doc.sections.length, ei: -1, y: last.getBoundingClientRect().bottom });
      return spots;
    }
    for (const el of mods) {
      const si = Number(el.dataset.mod);
      const ents = [...el.querySelectorAll<HTMLElement>("[data-ent]")];
      ents.forEach((e, k) => spots.push({ si, ei: k, y: e.getBoundingClientRect().top }));
      /* 每个模块都要有一个「放到最后」的位置，空模块也要有——不然拖不进空模块 */
      const tail = ents[ents.length - 1];
      const head = el.querySelector<HTMLElement>(".red-mod-h");
      const y = tail
        ? tail.getBoundingClientRect().bottom
        : head
          ? head.getBoundingClientRect().bottom
          : el.getBoundingClientRect().top;
      spots.push({ si, ei: ents.length, y });
    }
    return spots;
  };

  const put = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  /* 按当前指针位置挑落点。每次都重量一遍：拖到边上时页面在滚，缓存下来的坐标
     一滚就全错了（滚动中拖不准，是这类实现最常见的毛病）。 */
  const pick = () => {
    const d = dragRef.current;
    if (!d) return;
    const spots = measure(d.kind);
    if (!spots.length) return;
    /* 落点线跟随指针。这里没有随鼠标移动的浮层，减掉抓手内偏移会让同一个
       落点因按在抓手上半部或下半部而变成不同顺序，向下拖甚至被判为原位。 */
    const y = ptrY.current;
    let best = spots[0];
    for (const s of spots) if (Math.abs(s.y - y) < Math.abs(best.y - y)) best = s;
    if (best.si !== d.to.si || best.ei !== d.to.ei) put({ ...d, to: { si: best.si, ei: best.ei } });
  };
  /** 表单所在的滚动容器（本站是 .shell-surface 在滚，不是窗口） */
  const scrollParent = (el: HTMLElement | null): HTMLElement | null => {
    for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return null;
  };
  /* 拖到上下边缘就自己往那边滚——不然长简历里根本拖不到远处的模块 */
  const tick = () => {
    const a = auto.current;
    if (!dragRef.current || !a.dir || !a.el) {
      a.raf = 0;
      return;
    }
    a.el.scrollTop += a.dir * 12;
    pick();
    a.raf = requestAnimationFrame(tick);
  };
  const stopAuto = () => {
    const a = auto.current;
    if (a.raf) cancelAnimationFrame(a.raf);
    a.raf = 0;
    a.dir = 0;
    a.el = null;
  };

  const gripDown = (kind: "entry" | "mod", si: number, ei: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    ptrY.current = e.clientY;
    auto.current.el = scrollParent(rootRef.current);
    put({
      kind,
      from: { si, ei },
      to: kind === "mod" ? { si, ei: -1 } : { si, ei },
    });
  };
  const gripMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    ptrY.current = e.clientY;
    const a = auto.current;
    if (a.el) {
      const r = a.el.getBoundingClientRect();
      const EDGE = 64;
      a.dir = e.clientY < r.top + EDGE ? -1 : e.clientY > r.bottom - EDGE ? 1 : 0;
      if (a.dir && !a.raf) a.raf = requestAnimationFrame(tick);
    }
    pick();
  };
  const gripUp = (e: React.PointerEvent) => {
    ptrY.current = e.clientY;
    pick();
    const d = dragRef.current;
    stopAuto();
    if (!d) return;
    put(null);
    if (d.kind === "mod") moveSection(d.from.si, d.to.si);
    else moveEntry(d.from, d.to);
  };
  const gripCancel = () => {
    stopAuto();
    put(null);
  };
  useEffect(() => stopAuto, []);

  /* ---- 键盘：焦点在抓手上，上下方向键一次移一格 ---------------------------- */
  const gripKey = (kind: "entry" | "mod", si: number, ei: number) => (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    if (kind === "mod") {
      moveSection(si, d > 0 ? si + 2 : si - 1);
      return;
    }
    const n = doc.sections[si].entries.length;
    if (d < 0 && ei === 0) {
      /* 到头了：跨到上一个模块的末尾 */
      if (si > 0) moveEntry({ si, ei }, { si: si - 1, ei: doc.sections[si - 1].entries.length });
      return;
    }
    if (d > 0 && ei === n - 1) {
      if (si < doc.sections.length - 1) moveEntry({ si, ei }, { si: si + 1, ei: 0 });
      return;
    }
    moveEntry({ si, ei }, { si, ei: d > 0 ? ei + 2 : ei - 1 });
  };

  useEffect(() => {
    if (!refocus) return;
    rootRef.current?.querySelector<HTMLElement>(`[data-grip="${refocus}"]`)?.focus();
    setRefocus(null);
  }, [refocus]);

  /* 刚加的那一条：光标落在它第一格。等这一帧渲染完再找那个框——按下按钮时它还不存在 */
  useEffect(() => {
    if (!landOn) return;
    rootRef.current?.querySelector<HTMLInputElement>(`[data-cell="${landOn}:head"]`)?.focus();
    setLandOn(null);
  }, [landOn]);

  /* 诊断跳转：滚到那个模块，亮一下。那一区收着的话先展开——跳过去看见一行标题
     等于没跳到。 */
  useEffect(() => {
    if (!focus) return;
    const root = rootRef.current;
    if (!root) return;
    if (focus.target !== "__add") {
      editOpen((s) => ({ ...s, mods: s.mods.filter((m) => m !== focus.target) }));
    }
    const el =
      focus.target === "__basic"
        ? root.querySelector<HTMLElement>("[data-mod-basic]")
        : focus.target === "__intent"
          ? root.querySelector<HTMLElement>("[data-mod-intent]")
        : focus.target === "__add"
          ? root.querySelector<HTMLElement>(".red-modadd")
          : ([...root.querySelectorAll<HTMLElement>("[data-mod]")].find((m) => m.dataset.modTitle === focus.target) ??
            null);
    if (!el) return;
    const soft = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: soft ? "smooth" : "auto" });
    setPulse(focus.target);
    const id = window.setTimeout(() => setPulse(null), 2000);
    return () => window.clearTimeout(id);
  }, [focus]);

  const lift = (kind: "entry" | "mod", si: number, ei: number) =>
    drag?.kind === kind && drag.from.si === si && drag.from.ei === ei ? "is-lift" : "";
  const entDropBefore = (si: number, ei: number) =>
    drag?.kind === "entry" && drag.to.si === si && drag.to.ei === ei ? "is-dropat" : "";
  const entDropLast = (si: number) =>
    drag?.kind === "entry" &&
    drag.to.si === si &&
    doc.sections[si].entries.length > 0 &&
    drag.to.ei === doc.sections[si].entries.length
      ? "is-dropafter"
      : "";
  const entDropEmpty = (si: number) =>
    drag?.kind === "entry" && drag.to.si === si && doc.sections[si].entries.length === 0 ? "is-dropin" : "";
  const basicOpen = !closedSet.has("__basic");
  const intentOpen = !closedSet.has("__intent");
  const hasIntentModule = doc.sections.some((section) => fieldGroupOf(section.title) === "intent");

  const gripProps = (kind: "entry" | "mod", si: number, ei: number) => ({
    className: `red-grip ${kind === "mod" ? "red-grip-mod" : ""}`,
    "data-grip": `${kind === "mod" ? "m" : "e"}:${si}:${ei}`,
    "aria-label": t("ed_reorder"),
    title: t("ed_reorder"),
    onPointerDown: gripDown(kind, si, ei),
    onPointerMove: gripMove,
    onPointerUp: gripUp,
    onPointerCancel: gripCancel,
    onKeyDown: gripKey(kind, si, ei),
  });

  return (
    <ResumeEditorLanguageContext.Provider value={resumeLanguage}>
    <div className={`red ${drag ? "is-dragging" : ""}`} ref={rootRef}>
      <EditorModuleShell
        className={`red-fixed-mod red-first-mod ${pulse === "__basic" ? "is-pulse" : ""}`}
        data-mod-basic=""
        icon={ContactRound}
        leading={
          <button className="red-grip red-grip-mod is-locked" type="button" disabled aria-label={t("ed_reorder_locked")} title={t("ed_reorder_locked")}>
            <GripVertical size={14} />
          </button>
        }
        title={<span className="red-mod-t is-fixed">{t("ed_basic")}</span>}
        open={basicOpen}
        onToggle={() => toggleMod("__basic")}
        toggleLabel={t(basicOpen ? "ed_mod_close" : "ed_mod_open")}
        toggleData="basic"
      >
        <CoreFields group="basic" doc={doc} onChange={onChange} />
      </EditorModuleShell>

      {hasIntentModule && (
        <EditorModuleShell
          className="red-fixed-mod"
          data-mod-intent=""
          icon={Target}
          leading={
            <button className="red-grip red-grip-mod is-locked" type="button" disabled aria-label={t("ed_reorder_locked")} title={t("ed_reorder_locked")}>
              <GripVertical size={14} />
            </button>
          }
          title={<span className="red-mod-t is-fixed">{t("ed_grp_intent")}</span>}
          open={intentOpen}
          onToggle={() => toggleMod("__intent")}
          toggleLabel={t(intentOpen ? "ed_mod_close" : "ed_mod_open")}
          toggleData="intent"
          afterToggle={
            <IconButton
              label={t("ed_sec_del")}
              onClick={() => onChange({
                ...doc,
                sections: doc.sections.filter((section) => fieldGroupOf(section.title) !== "intent"),
              })}
            >
              <Trash2 size={15} />
            </IconButton>
          }
        >
          <CoreFields group="intent" doc={doc} onChange={onChange} />
        </EditorModuleShell>
      )}

      {doc.sections.map((sec, si) => {
        if (fieldGroupOf(sec.title)) return null;
        const spec = specOf(sec.title);
        const Icon = KIND_ICON[spec.kind];
        const secOpen = !closedSet.has(sec.title);
        /* 新增模块不再仅凭标题自动长成一套专用字段。工作、教育、实习、项目和校园
           本来就是经历结构，始终保留条目卡；荣誉与自定义模块只有旧稿里确实已有
           entries 时才沿用旧结构，保证历史内容无损。其余模块统一走 LineEditor。

           这里用“模块类别 + 已有数据形态”共同判断，而不是标题词表一把梭：新建的
           「荣誉奖项」是富文本，旧稿中已经拆好的奖项仍是名称／颁发方／时间三格。 */
        const experienceKind =
          spec.kind === "edu" ||
          spec.kind === "work" ||
          spec.kind === "intern" ||
          spec.kind === "project" ||
          spec.kind === "campus";
        /* 标准经历标题即使还是空模块，也要提供结构化条目；用户从“自定义模块”输入
           「我的产品项目」之类的标题，只因包含“项目”不该被标题包含匹配劫持。
           旧稿若已经有 entries，则无论后来怎样改名都继续走原条目卡。 */
        const structuredEntries =
          (!sec.richText && experienceKind && isKnownResumeHeading(sec.title)) ||
          (!sec.richText && (experienceKind || spec.kind === "award" || spec.kind === "generic") && sec.entries.length > 0);
        const richTextModule = !structuredEntries;
        /* 旧版「其他」和少数紧凑模块里，带日期的描述可能曾被解析成 entry。编辑器先
           把所有字完整摊回富文本；用户第一次修改时再统一写回 loose，预览不丢正文。 */
        const richLines = richTextModule ? compactLinesOf(sec) : sec.loose;
        const showLoose = richTextModule || sec.loose.length > 0;
        return (
        <EditorModuleShell
          key={si}
          className={`${lift("mod", si, 0)} ${
            drag?.kind === "mod" && drag.to.si === si ? "is-dropat" : ""
          } ${entDropEmpty(si)} ${pulse && pulse === sec.title ? "is-pulse" : ""}`}
          data-mod={si}
          data-mod-title={sec.title}
          data-kind={spec.kind}
          data-editor-mode={richTextModule ? "rich-text" : "structured"}
          icon={Icon}
          open={secOpen}
          onToggle={() => toggleMod(sec.title)}
          toggleLabel={t(secOpen ? "ed_mod_close" : "ed_mod_open")}
          toggleData={si}
          leading={
            <button {...gripProps("mod", si, 0)}>
              <GripVertical size={14} />
            </button>
          }
          title={renaming === si ? (
            <input
              className="red-in red-in-title"
              autoFocus
              value={sec.title}
              placeholder={t("ed_mod_name_ph")}
              onChange={(e) => renameSection(si, e.target.value)}
              onBlur={() => setRenaming(null)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  e.preventDefault();
                  setRenaming(null);
                }
              }}
            />
          ) : (
            <>
              <button className="red-mod-t" title={t("ed_mod_rename")} onClick={() => setRenaming(si)}>
                {sec.title || <span className="red-ph">{t("ed_mod_name_ph")}</span>}
              </button>
              <IconButton className="red-mod-pen" label={t("ed_mod_rename")} onClick={() => setRenaming(si)}>
                <Pencil size={13} />
              </IconButton>
            </>
          )}
          actions={structuredEntries ? (
            <IconButton label={t(spec.addKey)} onClick={() => addEntry(si)}>
              <Plus size={15} />
            </IconButton>
          ) : null}
          afterToggle={
            <IconButton
              label={t("ed_sec_del")}
              onClick={() => onChange({ ...doc, sections: doc.sections.filter((_, j) => j !== si) })}
            >
              <Trash2 size={15} />
            </IconButton>
          }
        >
          <>
              {showLoose ? (
                /* 普通散行和新增的非经历模块共用同一套完整富文本编辑器。 */
                <label className="red-field">
                  <span className="red-l">{t("ed_loose")}</span>
                  <LineEditor
                    lines={richLines}
                    fmt={richTextModule && sec.entries.length ? undefined : sec.looseFmt}
                    kind="loose"
                    minRows={2}
                    onChange={(loose, looseFmt) =>
                      patchSection(
                        si,
                        richTextModule ? { loose, looseFmt, entries: [], richText: true } : { loose, looseFmt },
                      )
                    }
                  />
                </label>
              ) : null}

              {structuredEntries && sec.entries.map((e, ei) => {
                const isOpen = entOpen(e);
                const sum = summaryOf(e);
                const schoolMatch = spec.kind === "edu" ? matchSchoolTags(e.head, resumeLanguage) : null;
                const schoolTagsAreHidden = !!schoolMatch && !!hiddenSchoolTags?.has(schoolMatch.schoolId);
                return (
                <div
                  key={ei}
                  className={`red-entry ${isOpen ? "is-open" : ""} ${lift("entry", si, ei)} ${entDropBefore(si, ei)} ${
                    ei === sec.entries.length - 1 ? entDropLast(si) : ""
                  } ${hidden?.has(entryKey(e)) ? "is-off" : ""} ${e.sub ? "is-sub" : ""}`}
                  data-ent={`${si}:${ei}`}
                  data-open={isOpen ? "1" : "0"}
                >
                  <div className="red-entry-h">
                    <button {...gripProps("entry", si, ei)}>
                      <GripVertical size={13} />
                    </button>
                    {/* 收起态：一行名称、一行摘要，整片都是展开的点击区。
                        名称空着时给一句灰的占位——一张什么都没有的白卡看着像坏了。
                        两行都单行截断：等高才扫得快，两行截断会让每张卡高矮不一。 */}
                    <button
                      className="red-sum"
                      aria-expanded={isOpen}
                      data-sum={`${si}:${ei}`}
                      onClick={() => toggleEnt(e)}
                    >
                      <span className={`red-sum-n ${e.head.trim() ? "" : "is-empty"}`}>
                        {e.head.trim() || t("ed_head_empty")}
                      </span>
                      {/* 展开之后不再重复这一行：下面那几格就是同一批事实。
                          超级简历那边条目卡展开后摘要还留着、基本信息卡展开后又整块
                          消失，同一个编辑器里两种做法，那是他们的疏漏，不照抄。 */}
                      {!isOpen && sum && <span className="red-sum-m">{sum}</span>}
                    </button>
                    <IconButton
                      label={t(e.sub ? "ed_entry_unsub" : "ed_entry_sub")}
                      onClick={() => patchEntry(si, ei, { sub: !e.sub })}
                      disabled={ei === 0}
                    >
                      {e.sub ? <Outdent size={14} /> : <Indent size={14} />}
                    </IconButton>
                    {onToggleHidden && (
                      <IconButton
                        label={t(hidden?.has(entryKey(e)) ? "ed_entry_show" : "ed_entry_hide")}
                        onClick={() => onToggleHidden(entryKey(e))}
                      >
                        {hidden?.has(entryKey(e)) ? <EyeOff size={14} /> : <Eye size={14} />}
                      </IconButton>
                    )}
                    <IconButton
                      label={t("ed_entry_del")}
                      onClick={() => patchSection(si, { entries: sec.entries.filter((_, j) => j !== ei) })}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                    <IconButton
                      label={t(isOpen ? "ed_entry_close" : "ed_entry_open")}
                      aria-expanded={isOpen}
                      data-enttoggle={`${si}:${ei}`}
                      onClick={() => toggleEnt(e)}
                    >
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </IconButton>
                  </div>
                  {isOpen && (
                    <div className="red-entry-b">
                      <div className="red-cellgrid">
                        {CELLS.map((id) => {
                          const val = cellOf(e, id);
                          const label = spec.labels[id];
                          /* 这一类不露这一格（荣誉奖项的部门、城市）：只有它确实是空的
                             才真不画。导入来的简历里那一格有字的话照样显示，标签退回
                             通用的那个——不然那几个字在界面上就再也摸不到了。 */
                          if (!label && !val.trim()) return null;
                          const labelText = t(label ?? GENERIC_LABELS[id]);
                          if (id === "meta") {
                            return (
                              <div className="red-cell is-date" key={id}>
                                <span className="red-cl">{labelText}</span>
                                <ResumeDateField
                                  value={val}
                                  mode={spec.kind === "award" ? "single" : "range"}
                                  futureYears={spec.kind === "edu" ? 8 : spec.kind === "award" ? 0 : 1}
                                  family={(dateFamily(val) ?? defaultDateFamily) as ResumeDateFamily}
                                  resumeLang={resumeLanguage}
                                  label={labelText}
                                  dataCell={`${si}:${ei}:${id}`}
                                  onChange={(next) => patchEntry(si, ei, { meta: next })}
                                />
                              </div>
                            );
                          }
                          return (
                            <label className={`red-cell ${id === "head" ? "is-wide" : ""}`} key={id}>
                              <span className="red-cl">{labelText}</span>
                              <input
                                className="red-in"
                                data-cell={`${si}:${ei}:${id}`}
                                value={val}
                                onChange={(ev) => patchEntry(si, ei, { [id]: ev.target.value })}
                              />
                            </label>
                          );
                        })}
                      </div>
                      {schoolMatch && (
                        <div className="red-school-match" data-school-match={schoolMatch.schoolId}>
                          <div className="red-school-match-main">
                            <BadgeCheck size={14} aria-hidden="true" />
                            <span className="red-school-match-label">{t("ed_school_recognized")}</span>
                            <span className="red-school-match-tags">
                              {schoolMatch.tags.map((tag) => (
                                <span key={tag.key} className="red-school-fact" title={tag.title}>
                                  {tag.label}
                                </span>
                              ))}
                            </span>
                          </div>
                          {onToggleSchoolTags && (
                            <button
                              type="button"
                              className="red-school-visibility"
                              role="switch"
                              aria-checked={!schoolTagsAreHidden}
                              aria-label={t("ed_school_show_in_resume")}
                              onClick={() => onToggleSchoolTags(schoolMatch.schoolId, !schoolTagsAreHidden)}
                            >
                              <span>{t("ed_school_show_in_resume")}</span>
                              <i aria-hidden="true"><b /></i>
                            </button>
                          )}
                        </div>
                      )}
                      <LineEditor
                        lines={e.bullets}
                        fmt={e.fmt}
                        kind="bullet"
                        minRows={2}
                        placeholder={t("ed_bullets")}
                        onChange={(bullets, fmt) => patchEntry(si, ei, { bullets, fmt })}
                      />
                    </div>
                  )}
                </div>
                );
              })}

              {/* 「添加一段××」跟类型走。技能证书、自我评价没有条目，这颗按钮不出现 */}
              {structuredEntries && (
                <button className="red-add-inline" data-add={si} onClick={() => addEntry(si)}>
                  <Plus size={13} /> {t(spec.addKey)}
                </button>
              )}
          </>
        </EditorModuleShell>
        );
      })}

      <div
        className={`red-modadd ${drag?.kind === "mod" && drag.to.si === doc.sections.length ? "is-dropat" : ""} ${
          pulse === "__add" ? "is-pulse" : ""
        }`}
      >
        <AddModule doc={doc} onChange={onChange} />
      </div>
    </div>
    </ResumeEditorLanguageContext.Provider>
  );
}

type RichTextSelection = {
  start: number;
  end: number;
  visualStart: number;
  visualEnd: number;
};

type RichDocumentSelection = {
  startIndex: number;
  start: number;
  endIndex: number;
  end: number;
  visualStart: number;
  visualEnd: number;
};

/* contenteditable 里只有人真正看到的文字；Markdown 标记继续只存在主档里。
   token 自带 source range，所以视觉选区可以稳定映回 `**` / `*` / `[]()` 之间的
   正文区间，工具条与快捷键仍然复用原有的可逆文本操作。 */
function sourceToVisual(source: string, offset: number): number {
  const point = Math.max(0, Math.min(source.length, offset));
  let visual = 0;
  for (const token of inlineTokens(source)) {
    if (point <= token.from) return visual;
    if (point <= token.to) {
      const sourceSpan = Math.max(1, token.to - token.from);
      return visual + Math.min(token.s.length, Math.round(((point - token.from) / sourceSpan) * token.s.length));
    }
    visual += token.s.length;
  }
  return visual;
}

function visualToSource(source: string, offset: number): number {
  const point = Math.max(0, offset);
  let visual = 0;
  for (const token of inlineTokens(source)) {
    const next = visual + token.s.length;
    if (point <= next) {
      const visualSpan = Math.max(1, token.s.length);
      return token.from + Math.min(token.to - token.from, Math.round(((point - visual) / visualSpan) * (token.to - token.from)));
    }
    visual = next;
  }
  return source.length;
}

function visualOffset(root: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(root);
  try {
    range.setEnd(node, offset);
  } catch {
    return root.textContent?.length ?? 0;
  }
  return range.toString().length;
}

function readRichSelection(root: HTMLElement, source: string): RichTextSelection {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.anchorNode || !selection.focusNode) {
    const end = source.length;
    const visualEnd = inlineTokens(source).reduce((sum, token) => sum + token.s.length, 0);
    return { start: end, end, visualStart: visualEnd, visualEnd };
  }
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) {
    const end = source.length;
    const visualEnd = inlineTokens(source).reduce((sum, token) => sum + token.s.length, 0);
    return { start: end, end, visualStart: visualEnd, visualEnd };
  }
  const a = visualOffset(root, selection.anchorNode, selection.anchorOffset);
  const b = visualOffset(root, selection.focusNode, selection.focusOffset);
  const visualStart = Math.min(a, b);
  const visualEnd = Math.max(a, b);
  return {
    start: visualToSource(source, visualStart),
    end: visualToSource(source, visualEnd),
    visualStart,
    visualEnd,
  };
}

function textPoint(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = Math.max(0, offset);
  let node = walker.nextNode();
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) return { node, offset: left };
    left -= length;
    node = walker.nextNode();
  }
  return { node: root, offset: root.childNodes.length };
}

function richLineOf(root: HTMLElement, node: Node | null): HTMLElement | null {
  if (!node) return null;
  const element = node instanceof HTMLElement ? node : node.parentElement;
  const line = element?.closest<HTMLElement>("[data-line-input]") ?? null;
  return line && root.contains(line) ? line : null;
}

function readRichDocumentSelection(root: HTMLElement, sources: string[]): RichDocumentSelection {
  const selection = window.getSelection();
  const lastIndex = Math.max(0, sources.length - 1);
  const fallback = sources[lastIndex]?.length ?? 0;
  if (!selection?.rangeCount || !selection.anchorNode || !selection.focusNode) {
    return {
      startIndex: lastIndex,
      start: fallback,
      endIndex: lastIndex,
      end: fallback,
      visualStart: inlineTokens(sources[lastIndex] ?? "").reduce((sum, token) => sum + token.s.length, 0),
      visualEnd: inlineTokens(sources[lastIndex] ?? "").reduce((sum, token) => sum + token.s.length, 0),
    };
  }
  // 原生菜单全选、三击选行可能把端点放在行或宿主节点上。
  // 将这些边界映射回正文，不能当成末尾光标，也不能让浏览器删掉行容器。
  const point = (node: Node, offset: number) => {
    const line = richLineOf(root, node);
    if (line) return { index: Number(line.dataset.lineInput ?? 0), visual: visualOffset(line, node, offset) };
    if (root.contains(node)) {
      for (const candidate of root.querySelectorAll<HTMLElement>("[data-line-input]")) {
        const range = document.createRange();
        range.selectNodeContents(candidate);
        if (range.comparePoint(node, offset) <= 0) {
          return { index: Number(candidate.dataset.lineInput ?? 0), visual: 0 };
        }
      }
    }
    return { index: lastIndex, visual: sourceToVisual(sources[lastIndex] ?? "", fallback) };
  };
  const { index: anchorIndex, visual: anchorVisual } = point(selection.anchorNode, selection.anchorOffset);
  const { index: focusIndex, visual: focusVisual } = point(selection.focusNode, selection.focusOffset);
  const anchorSource = visualToSource(sources[anchorIndex] ?? "", anchorVisual);
  const focusSource = visualToSource(sources[focusIndex] ?? "", focusVisual);
  const forward = anchorIndex < focusIndex || (anchorIndex === focusIndex && anchorVisual <= focusVisual);
  return forward
    ? {
        startIndex: anchorIndex,
        start: anchorSource,
        endIndex: focusIndex,
        end: focusSource,
        visualStart: anchorVisual,
        visualEnd: focusVisual,
      }
    : {
        startIndex: focusIndex,
        start: focusSource,
        endIndex: anchorIndex,
        end: anchorSource,
        visualStart: focusVisual,
        visualEnd: anchorVisual,
      };
}

function richSourcePoint(
  root: HTMLElement,
  source: string,
  offset: number,
  affinity: "inside" | "after-link" = "inside"
): { node: Node; offset: number } {
  if (affinity === "after-link") {
    const tokens = inlineTokens(source);
    const tokenIndex = tokens.findIndex((token) => token.t === "link" && token.to === offset);
    if (tokenIndex >= 0) return { node: root, offset: Math.min(root.childNodes.length, tokenIndex + 1) };
  }
  return textPoint(root, sourceToVisual(source, offset));
}

function setRichDocumentSelection(
  lineRoots: (HTMLElement | null)[],
  sources: string[],
  startIndex: number,
  start: number,
  endIndex = startIndex,
  end = start,
  affinity: "inside" | "after-link" = "inside"
) {
  const first = lineRoots[startIndex];
  const last = lineRoots[endIndex];
  if (!first || !last) return;
  const a = richSourcePoint(first, sources[startIndex] ?? "", start, startIndex === endIndex ? affinity : "inside");
  const b = richSourcePoint(last, sources[endIndex] ?? "", end, affinity);
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function escapeRichLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/([*\[\]])/g, "\\$1");
}

function richNodeMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeRichLiteral((node.textContent ?? "").replace(/\u00a0/g, " "));
  if (!(node instanceof HTMLElement)) return "";
  if (node.tagName === "BR") return "";
  const body = [...node.childNodes].map(richNodeMarkdown).join("");
  if (!body) return "";
  if (node.dataset.richLink === "1") {
    if (node.dataset.richMarkdown !== "1") return body;
    const href = (node.dataset.richHref ?? "").replace(/\(/g, "%28").replace(/\)/g, "%29");
    return href ? `[${body}](${href})` : body;
  }
  if (node.tagName === "STRONG" || node.tagName === "B") return `**${body}**`;
  if (node.tagName === "EM" || node.tagName === "I") return `*${body}*`;
  return body;
}

function richDomSource(root: HTMLElement): string {
  return [...root.childNodes].map(richNodeMarkdown).join("").replace(/[\r\n]+/g, " ");
}

function renderRichDom(root: HTMLElement, source: string) {
  const fragment = document.createDocumentFragment();
  let activeLink: HTMLSpanElement | null = null;
  let activeLinkKey = "";
  for (const token of inlineTokens(source)) {
    if (!token.s) continue;
    let node: Node = document.createTextNode(token.s);
    if (token.italic) {
      const em = document.createElement("em");
      em.append(node);
      node = em;
    }
    if (token.bold) {
      const strong = document.createElement("strong");
      strong.append(node);
      node = strong;
    }
    if (token.t === "link") {
      const editable = editableLinkAt(source, token.from, token.to);
      const key = `${editable?.from ?? token.from}:${editable?.to ?? token.to}:${token.href}`;
      if (!activeLink || activeLinkKey !== key) {
        activeLink = document.createElement("span");
        activeLinkKey = key;
        activeLink.className = "red-inline-link";
        activeLink.dataset.richLink = "1";
        activeLink.dataset.richHref = token.href;
        activeLink.dataset.richMarkdown = editable?.markdown ? "1" : "0";
        fragment.append(activeLink);
      }
      activeLink.append(node);
      continue;
    }
    activeLink = null;
    activeLinkKey = "";
    fragment.append(node);
  }
  root.replaceChildren(fragment);
  root.dataset.empty = source ? "0" : "1";
}

function RichLineContent({
  source,
  index,
  placeholder,
  register,
  onSourceChange,
}: {
  source: string;
  index: number;
  placeholder?: string;
  register: (element: HTMLDivElement | null) => void;
  onSourceChange: (source: string, selection: RichTextSelection) => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const onSourceChangeRef = useRef(onSourceChange);
  onSourceChangeRef.current = onSourceChange;
  const normalizedSource = normalizeInlineSource(source);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    /* 正常输入已经由浏览器画好；父层写回同一份 source 时不能替换 DOM，否则中文
       输入法和光标都会被 React 拉回行首。工具条或撤销改变 source 时才重画。 */
    const editingHost = root.closest<HTMLElement>("[data-rich-document]");
    if (document.activeElement === editingHost && root.dataset.richDomSource === normalizedSource) {
      root.dataset.empty = normalizedSource ? "0" : "1";
      return;
    }
    renderRichDom(root, normalizedSource);
    root.dataset.richDomSource = normalizedSource;
    /* 不只把遗留星号藏起来，还要修正父层正文和恢复稿；否则刷新后同一份坏数据会
       一直回来。下一轮 source 已为空，不会重复触发。 */
    if (normalizedSource !== source) {
      onSourceChangeRef.current(normalizedSource, { start: 0, end: 0, visualStart: 0, visualEnd: 0 });
    }
  }, [index, normalizedSource, source]);

  return (
    <div
      ref={(element) => {
        rootRef.current = element;
        register(element);
      }}
      className="red-in red-ta red-line-input red-rich-line"
      data-line-input={index}
      data-markdown-source={normalizedSource}
      data-placeholder={placeholder ?? ""}
    />
  );
}

/* ---- 所见即所得的行编辑器，外加一排行格式 --------------------------------------
   数据契约仍然是「一行正文 + 一份 LineFmt」，但输入面不能再是看不见格式的普通
   textarea。每一行现在是一枚可自动增高的编辑行：项目符号、编号、缩进和对齐都用
   与 A4 预览相同的 lineProps/listOf/olNumbers 计算，点工具条后左右两边同时变化。

   所有行共用一个编辑面，所以鼠标选区和方向键可以自然跨段落；数据仍守住原来的
   一行一条：Enter 拆成下一行，行首 Backspace 合并上一行，多行粘贴按换行拆开。
   整份稿子的 50 步撤销仍由 ResumeStudio 管，这里不另造一套相互打架的历史。 */
function LineEditor({
  lines,
  fmt,
  kind,
  minRows,
  placeholder,
  onChange,
}: {
  lines: string[];
  fmt?: LineFmt[];
  /** 条目要点默认带项目符号，小节散行默认不带——两处的默认值不同，见 listOf() */
  kind: "bullet" | "loose";
  minRows: number;
  placeholder?: string;
  onChange: (lines: string[], fmt: LineFmt[] | undefined) => void;
}) {
  const { t } = useResumeEditorLang();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const composing = useRef(false);
  const anchor = useRef(0);
  const [pendingFocus, setPendingFocus] = useState<{
    index: number;
    caret?: number;
    start?: number;
    end?: number;
    endIndex?: number;
    affinity?: "inside" | "after-link";
  } | null>(null);
  /* 工具条作用在哪几行。普通点击选一行，Shift 点击另一行扩成连续范围。 */
  const [sel, setSel] = useState<[number, number]>([0, 0]);
  const [textSel, setTextSel] = useState<RichDocumentSelection>({
    startIndex: 0,
    start: 0,
    endIndex: 0,
    end: 0,
    visualStart: 0,
    visualEnd: 0,
  });
  /* 折叠光标上的粗体/斜体是“下一次输入”的临时状态，绝不能用空的
     strong/em 或 `****` 写进正文。只有真实字符进入 beforeinput 时才把状态写入
     source，而且只包裹这次真实输入。 */
  type TypingMarks = {
    index: number;
    offset: number;
    bold: boolean;
    italic: boolean;
  };
  const [typingMarks, setTypingMarks] = useState<TypingMarks | null>(null);
  const typingMarksRef = useRef<TypingMarks | null>(null);
  const pendingNativeInputRef = useRef<(event: InputEvent) => boolean>(() => false);
  const updateTypingMarks = (next: TypingMarks | null) => {
    typingMarksRef.current = next;
    setTypingMarks(next);
  };
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<{ index: number; start: number; end: number; markdown: boolean } | null>(null);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkHref, setLinkHref] = useState("");
  const [linkError, setLinkError] = useState<"label" | "href" | null>(null);
  const linkUrlRef = useRef<HTMLInputElement | null>(null);
  const rows = lines.length ? lines : [""];
  const numbers = olNumbers(rows, fmt, kind);

  useEffect(() => {
    const host = editorRef.current;
    if (!host) return;
    /* React 的 beforeinput 合成层不会转发所有浏览器历史事件；直接守住原生节点，
       才能保证菜单撤销、虚拟键盘和 Cmd/Ctrl+Z 都不会另走 contenteditable 历史。 */
    const blockNativeHistory = (event: InputEvent) => {
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
        event.preventDefault();
        return;
      }
      /* React 的合成 onBeforeInput 在 Safari 和部分 Chromium 输入路径上会丢失
         inputType。直接监听真实 beforeinput，待输入格式才能可靠地只包住新字符。 */
      pendingNativeInputRef.current(event);
    };
    host.addEventListener("beforeinput", blockNativeHistory);
    return () => host.removeEventListener("beforeinput", blockNativeHistory);
  }, []);

  useEffect(() => {
    if (!pendingFocus) return;
    const host = editorRef.current;
    if (!host || !refs.current[pendingFocus.index]) return;
    host.focus();
    const start = pendingFocus.start ?? pendingFocus.caret ?? 0;
    const end = pendingFocus.end ?? start;
    const endIndex = pendingFocus.endIndex ?? pendingFocus.index;
    setRichDocumentSelection(
      refs.current,
      rows,
      pendingFocus.index,
      start,
      endIndex,
      end,
      pendingFocus.affinity
    );
    setTextSel({
      startIndex: pendingFocus.index,
      start,
      endIndex,
      end,
      visualStart: sourceToVisual(rows[pendingFocus.index] ?? "", start),
      visualEnd: sourceToVisual(rows[endIndex] ?? "", end),
    });
    setSel([pendingFocus.index, endIndex]);
    setPendingFocus(null);
  }, [pendingFocus, rows.length]);

  useEffect(() => {
    if (!linkOpen) return;
    const id = requestAnimationFrame(() => linkUrlRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [linkOpen]);

  const at = (i: number): LineFmt => fmt?.[i] ?? {};
  const apply = (fn: (f: LineFmt) => LineFmt) =>
    onChange(
      rows,
      tidyFmt(rows.map((_, i) => (i >= sel[0] && i <= sel[1] ? fn({ ...at(i) }) : { ...at(i) })))
    );

  /* 选区里每一行都已经是这个样子，按钮才算按下——只有一行是就点亮，
     人会以为再点一下能把整段都改过来，结果是把那一行关掉。 */
  const every = (fn: (f: LineFmt) => boolean) => {
    for (let i = sel[0]; i <= sel[1] && i < lines.length; i++) if (!fn(at(i))) return false;
    return lines.length > 0;
  };
  const isList = (want: "ul" | "ol") => every((f) => listOf(f, kind) === want);
  const isAlign = (want: LineFmt["align"]) => every((f) => (f.align ?? undefined) === want);
  const allRowsSelected = rows.length > 1
    && textSel.startIndex === 0
    && textSel.start === 0
    && textSel.endIndex === rows.length - 1
    && textSel.end === rows[rows.length - 1].length;
  const multipleRowsSelected = textSel.startIndex !== textSel.endIndex;

  const setList = (want: "ul" | "ol") => {
    const off = isList(want);
    apply((f) => {
      const to: NonNullable<LineFmt["list"]> = off ? "none" : want;
      const g = { ...f };
      if (to === listOf({}, kind)) delete g.list;
      else g.list = to;
      return g;
    });
  };
  const bump = (d: number) =>
    apply((f) => {
      const n = Math.max(0, Math.min(MAX_INDENT, (f.ind ?? 0) + d));
      const g = { ...f };
      if (n) g.ind = n;
      else delete g.ind;
      return g;
    });
  const setAlign = (a: LineFmt["align"]) =>
    apply((f) => {
      const g = { ...f };
      if (a) g.align = a;
      else delete g.align;
      return g;
    });

  const rangeFor = (index: number, selection = textSel): [number, number] => {
    if (index < selection.startIndex || index > selection.endIndex) return [0, rows[index].length];
    if (selection.startIndex === selection.endIndex) return [selection.start, selection.end];
    if (index === selection.startIndex) return [selection.start, rows[index].length];
    if (index === selection.endIndex) return [0, selection.end];
    if (index > selection.startIndex && index < selection.endIndex) return [0, rows[index].length];
    return [0, rows[index].length];
  };

  const inlineOn = (mark: InlineMark) => {
    for (let i = sel[0]; i <= sel[1] && i < rows.length; i++) {
      const [start, end] = rangeFor(i);
      if (!rows[i] || !selectionHasInlineMark(rows[i], start, end, mark)) return false;
    }
    return true;
  };

  const applyInlineMark = (mark: InlineMark, current?: RichDocumentSelection) => {
    const active = current ?? textSel;
    const activeCrossRows = active.startIndex !== active.endIndex;
    if (!activeCrossRows && active.start === active.end) {
      const source = rows[active.startIndex] ?? "";
      const previous = typingMarksRef.current;
      const next = (() => {
        const inherited = previous?.index === active.startIndex && previous.offset === active.start
          ? previous
          : {
              index: active.startIndex,
              offset: active.start,
              bold: selectionHasInlineMark(source, active.start, active.end, "bold"),
              italic: selectionHasInlineMark(source, active.start, active.end, "italic"),
            };
        return { ...inherited, [mark]: !inherited[mark] };
      })();
      updateTypingMarks(next);
      /* Safari 和自动化点击都会把焦点交给工具条按钮。格式状态虽已更新，后续
         键盘输入却会落不到编辑器。每次折叠光标切换后显式恢复原光标；它也让
         React 记录的 textSel 与浏览器真实 Selection 保持同一个位置。 */
      setPendingFocus({
        index: active.startIndex,
        start: active.start,
        end: active.end,
      });
      return;
    }
    updateTypingMarks(null);
    const next = [...rows];
    const enabled = (() => {
      for (let index = active.startIndex; index <= active.endIndex && index < rows.length; index += 1) {
        const range = rangeFor(index, active);
        if (!selectionHasInlineMark(rows[index], range[0], range[1], mark)) return true;
      }
      return false;
    })();
    let focus: { index: number; start: number; end: number } | null = null;
    let firstEdit: { index: number; start: number } | null = null;
    let lastEdit: { index: number; end: number } | null = null;
    for (let i = active.startIndex; i <= active.endIndex && i < rows.length; i++) {
      const range = rangeFor(i, active);
      const visualStart = sourceToVisual(next[i], range[0]);
      const visualEnd = sourceToVisual(next[i], range[1]);
      next[i] = setInlineMarkRange(next[i], range[0], range[1], mark, enabled);
      const edit = {
        start: visualToSource(next[i], visualStart),
        end: visualToSource(next[i], visualEnd),
      };
      if (!firstEdit) firstEdit = { index: i, start: edit.start };
      lastEdit = { index: i, end: edit.end };
      if (i === active.startIndex) focus = { index: i, start: edit.start, end: edit.end };
    }
    onChange(next, fmt);
    if (activeCrossRows && firstEdit && lastEdit) {
      setPendingFocus({
        index: firstEdit.index,
        start: firstEdit.start,
        endIndex: lastEdit.index,
        end: lastEdit.end,
      });
      return;
    }
    const target = focus ?? { index: sel[1], start: next[sel[1]].length, end: next[sel[1]].length };
    setPendingFocus(target);
  };

  const clearFormatting = () => {
    const next = rows.map((line, index) =>
      index >= sel[0] && index <= sel[1] ? stripInlineFormatting(line) : line
    );
    const nextFmt = tidyFmt(rows.map((_, index) => (index >= sel[0] && index <= sel[1] ? {} : { ...at(index) })));
    onChange(next, nextFmt);
    const index = Math.min(textSel.startIndex, next.length - 1);
    const caret = next[index]?.length ?? 0;
    setPendingFocus({ index, caret });
  };

  const prepareLink = (current = { index: textSel.startIndex, start: textSel.start, end: textSel.end }) => {
    if (multipleRowsSelected) return false;
    const index = Math.max(0, Math.min(rows.length - 1, current.index));
    const start = Math.max(0, Math.min(rows[index].length, current.start));
    const end = Math.max(start, Math.min(rows[index].length, current.end));
    const existing = editableLinkAt(rows[index], start, end);
    setLinkTarget({ index, start, end, markdown: existing?.markdown ?? false });
    setLinkLabel(existing?.label ?? (rows[index].slice(start, end) || t("ed_link_default")));
    setLinkHref(existing?.href.replace(/^mailto:/i, "") ?? "");
    setLinkError(null);
    return true;
  };

  const commitLink = () => {
    if (!linkTarget) return;
    if (!linkLabelIsValid(linkLabel)) {
      setLinkError("label");
      return;
    }
    if (!normalizeResumeHref(linkHref)) {
      setLinkError("href");
      return;
    }
    const edit = upsertInlineLink(
      rows[linkTarget.index],
      linkTarget.start,
      linkTarget.end,
      linkLabel,
      linkHref
    );
    if (!edit) {
      setLinkError("href");
      return;
    }
    const next = [...rows];
    next[linkTarget.index] = edit.text;
    onChange(next, fmt);
    setLinkOpen(false);
    setPendingFocus({ index: linkTarget.index, start: edit.start, end: edit.end });
  };

  const unlink = () => {
    if (!linkTarget) return;
    const edit = removeInlineLink(rows[linkTarget.index], linkTarget.start, linkTarget.end);
    if (!edit) return;
    const next = [...rows];
    next[linkTarget.index] = edit.text;
    onChange(next, fmt);
    setLinkOpen(false);
    setPendingFocus({ index: linkTarget.index, start: edit.start, end: edit.end });
  };

  const btn = (
    key: string,
    on: boolean,
    icon: ReactNode,
    run: () => void,
    off = false,
    shortcut?: string
  ) => (
    <button
      type="button"
      className={`red-ltb ${on ? "is-on" : ""}`}
      aria-label={t(key)}
      aria-pressed={on}
      title={`${t(key)}${shortcut ? ` (${shortcut})` : ""}`}
      disabled={off}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {icon}
    </button>
  );

  const minInd = (() => {
    let m = MAX_INDENT;
    for (let i = sel[0]; i <= sel[1] && i < rows.length; i++) m = Math.min(m, at(i).ind ?? 0);
    return m;
  })();
  const pendingAtSelection = typingMarks?.index === textSel.startIndex && typingMarks.offset === textSel.start;
  const boldOn = pendingAtSelection ? typingMarks.bold : inlineOn("bold");
  const italicOn = pendingAtSelection ? typingMarks.italic : inlineOn("italic");
  const currentLink = multipleRowsSelected
    ? null
    : editableLinkAt(rows[textSel.startIndex] ?? "", textSel.start, textSel.end);

  const changeRow = (index: number, value: string) => {
    const next = [...rows];
    next[index] = value.replace(/\r?\n/g, " ");
    onChange(next, fmt);
  };

  const splitRow = (index: number, start: number, end: number) => {
    const line = rows[index] ?? "";
    const next = [...rows];
    next.splice(index, 1, line.slice(0, start), line.slice(end));
    onChange(next, remapFmt(rows, next, fmt));
    anchor.current = index + 1;
    setSel([index + 1, index + 1]);
    setPendingFocus({ index: index + 1, caret: 0 });
  };

  const mergeBackward = (index: number) => {
    if (index <= 0) return;
    const previous = rows[index - 1];
    const next = [...rows];
    next[index - 1] = previous + rows[index];
    next.splice(index, 1);
    onChange(next, remapFmt(rows, next, fmt));
    anchor.current = index - 1;
    setSel([index - 1, index - 1]);
    setPendingFocus({ index: index - 1, caret: previous.length });
  };

  const mergeForward = (index: number) => {
    if (index >= rows.length - 1) return;
    const caret = rows[index].length;
    const next = [...rows];
    next[index] += rows[index + 1];
    next.splice(index + 1, 1);
    onChange(next, remapFmt(rows, next, fmt));
    anchor.current = index;
    setSel([index, index]);
    setPendingFocus({ index, caret });
  };

  const rememberDocumentSelection = (sources = rows) => {
    const root = editorRef.current;
    if (!root) return textSel;
    const selection = readRichDocumentSelection(root, sources);
    setTextSel(selection);
    setSel([selection.startIndex, selection.endIndex]);
    anchor.current = selection.startIndex;
    return selection;
  };

  const replaceDocumentSelection = (current: RichDocumentSelection, inserted: string[]) => {
    const first = rows[current.startIndex] ?? "";
    const last = rows[current.endIndex] ?? "";
    const pieces = inserted.length ? inserted : [""];
    const replacement = pieces.length === 1
      ? [first.slice(0, current.start) + pieces[0] + last.slice(current.end)]
      : [
          first.slice(0, current.start) + pieces[0],
          ...pieces.slice(1, -1),
          pieces[pieces.length - 1] + last.slice(current.end),
        ];
    const next = [...rows];
    next.splice(current.startIndex, current.endIndex - current.startIndex + 1, ...replacement);
    onChange(next, remapFmt(rows, next, fmt));
    const targetIndex = current.startIndex + replacement.length - 1;
    const caret = replacement.length === 1
      ? current.start + pieces[0].length
      : pieces[pieces.length - 1].length;
    anchor.current = targetIndex;
    setSel([targetIndex, targetIndex]);
    setPendingFocus({ index: targetIndex, caret });
  };

  const linkEndingAtCaret = (current: RichDocumentSelection) => {
    if (
      current.startIndex !== current.endIndex
      || current.start !== current.end
      || current.visualStart !== current.visualEnd
    ) return null;
    const source = rows[current.startIndex] ?? "";
    const link = editableLinkAt(source, current.start, current.end);
    if (!link) return null;
    if (!link.markdown) return link.to === current.end ? link : null;
    const split = source.slice(link.from, link.to).lastIndexOf("](");
    const labelEnd = split >= 0 ? link.from + split : link.to;
    return labelEnd === current.end ? link : null;
  };

  const syncRichDom = () => {
    /* 浏览器正在维护 IME 候选文本时，DOM 只是临时组合态。此时序列化并让 React
       写回会拆掉 composition range，中文候选字常见的结果就是跳字或回到行首。 */
    if (composing.current) return;
    const next = rows.map((line, index) => {
      const root = refs.current[index];
      const rawSource = root ? richDomSource(root) : line;
      const source = normalizeInlineSource(rawSource);
      if (root) {
        /* 归一化后的 source 与 DOM 不同，说明刚清掉的是空格式节点或历史遗留
           星号。活动 contenteditable 不会被 React 自动重画，必须在这里立即同步，
           否则存档已修好但用户眼前仍会看到脏字符。 */
        if (rawSource !== source) renderRichDom(root, source);
        root.dataset.markdownSource = source;
        root.dataset.richDomSource = source;
        root.dataset.empty = source ? "0" : "1";
      }
      return source;
    });
    onChange(next, fmt);
    rememberDocumentSelection(next);
  };

  const insertPendingText = (native: InputEvent): boolean => {
    if (native.defaultPrevented || native.isComposing || composing.current) return false;
    const host = editorRef.current;
    if (!host || native.inputType !== "insertText" || native.data == null) return false;
    const current = readRichDocumentSelection(host, rows);
    const desired = typingMarksRef.current;
    if (
      !desired
      || current.startIndex !== current.endIndex
      || current.start !== current.end
      || desired.index !== current.startIndex
      || desired.offset !== current.start
    ) return false;
    /* 不调用 execCommand：Safari 在 beforeinput 中切格式会吞掉紧随其后的
       字符，Chrome 也可能留下空 strong/em。直接在 source 中只包住这次真实
       输入；已有格式与目标格式不同的那几层各切换一次，光标按可见位置复位。 */
    native.preventDefault();
    const source = rows[current.startIndex] ?? "";
    const currentBold = selectionHasInlineMark(source, current.start, current.end, "bold");
    const currentItalic = selectionHasInlineMark(source, current.start, current.end, "italic");
    const flipBold = currentBold !== desired.bold;
    const flipItalic = currentItalic !== desired.italic;
    const open = `${flipBold ? "**" : ""}${flipItalic ? "*" : ""}`;
    const close = `${flipItalic ? "*" : ""}${flipBold ? "**" : ""}`;
    const inserted = escapeRichLiteral(native.data);
    const nextLine = normalizeInlineSource(
      source.slice(0, current.start) + open + inserted + close + source.slice(current.end),
    );
    const next = [...rows];
    next[current.startIndex] = nextLine;
    onChange(next, fmt);
    const visualCaret = current.visualStart + native.data.length;
    const caret = visualToSource(nextLine, visualCaret);
    updateTypingMarks({ ...desired, offset: caret });
    setPendingFocus({ index: current.startIndex, caret });
    return true;
  };
  pendingNativeInputRef.current = (native) => {
    if (insertPendingText(native)) return true;
    if (native.defaultPrevented || native.isComposing || composing.current) return false;
    const host = editorRef.current;
    const selection = window.getSelection();
    if (!host || !selection?.rangeCount || selection.isCollapsed
      || !host.contains(selection.anchorNode) || !host.contains(selection.focusNode)) return false;
    // 正文内部继续由浏览器处理；跨行或含行容器的选区由同一个文档替换入口处理。
    const current = readRichDocumentSelection(host, rows);
    if (current.startIndex === current.endIndex
      && richLineOf(host, selection.anchorNode) && richLineOf(host, selection.focusNode)) return false;
    let inserted: string[];
    if (native.inputType.startsWith("delete")) inserted = [""];
    else if (native.inputType === "insertText" && native.data != null) inserted = [escapeRichLiteral(native.data)];
    else if (native.inputType === "insertParagraph" || native.inputType === "insertLineBreak") inserted = ["", ""];
    else return false;
    native.preventDefault();
    replaceDocumentSelection(current, inserted);
    return true;
  };

  return (
    <div className="red-lines">
      <div className="red-lt">
        {btn("ed_fmt_bold", boldOn, <Bold size={15} />, () => {
          const current = editorRef.current ? readRichDocumentSelection(editorRef.current, rows) : textSel;
          applyInlineMark("bold", current);
        }, false, "⌘B")}
        {btn("ed_fmt_italic", italicOn, <Italic size={15} />, () => {
          const current = editorRef.current ? readRichDocumentSelection(editorRef.current, rows) : textSel;
          applyInlineMark("italic", current);
        }, false, "⌘I")}
        <Popover.Root
          open={linkOpen}
          onOpenChange={(open) => {
            if (open && !prepareLink()) return;
            setLinkOpen(open);
          }}
        >
          <Popover.Trigger asChild>
            {btn("ed_fmt_link", Boolean(currentLink), <Link2 size={15} />, () => undefined, multipleRowsSelected, "⌘K")}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="menu red-link-pop"
              align="start"
              sideOffset={7}
              collisionPadding={12}
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  commitLink();
                }}
              >
                <div className="red-link-head">
                  <strong>{t(linkTarget?.markdown ? "ed_link_edit" : "ed_link_add")}</strong>
                </div>
                <label className="red-link-field">
                  <span>{t("ed_link_text")}</span>
                  <input
                    className="red-in"
                    value={linkLabel}
                    aria-invalid={linkError === "label" || undefined}
                    onChange={(event) => {
                      setLinkLabel(event.target.value);
                      setLinkError(null);
                    }}
                  />
                </label>
                <label className="red-link-field">
                  <span>{t("ed_link_url")}</span>
                  <input
                    ref={linkUrlRef}
                    className="red-in"
                    inputMode="url"
                    placeholder="https://"
                    value={linkHref}
                    aria-invalid={linkError === "href" || undefined}
                    onChange={(event) => {
                      setLinkHref(event.target.value);
                      setLinkError(null);
                    }}
                  />
                </label>
                {linkError && (
                  <p className="red-link-error" role="alert">
                    {t(linkError === "label" ? "ed_link_error_text" : "ed_link_error_url")}
                  </p>
                )}
                <div className="red-link-actions">
                  {linkTarget?.markdown ? (
                    <button type="button" className="red-link-remove" onClick={unlink}>
                      {t("ed_link_remove")}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    className="red-link-apply"
                    disabled={!linkLabelIsValid(linkLabel) || !normalizeResumeHref(linkHref)}
                  >
                    {t(linkTarget?.markdown ? "ed_link_save" : "ed_link_insert")}
                  </button>
                </div>
              </form>
              <Popover.Arrow className="red-link-arrow" />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <span className="red-lt-sep" />
        {btn("ed_fmt_ul", isList("ul"), <List size={14} />, () => setList("ul"))}
        {btn("ed_fmt_ol", isList("ol"), <ListOrdered size={14} />, () => setList("ol"))}
        {btn("ed_fmt_outdent", false, <Outdent size={14} />, () => bump(-1), minInd === 0)}
        {btn("ed_fmt_indent", false, <Indent size={14} />, () => bump(1), minInd >= MAX_INDENT)}
        <span className="red-lt-sep" />
        {btn("ed_fmt_left", isAlign(undefined), <AlignLeft size={14} />, () => setAlign(undefined))}
        {btn("ed_fmt_center", isAlign("center"), <AlignCenter size={14} />, () => setAlign("center"))}
        {btn("ed_fmt_right", isAlign("right"), <AlignRight size={14} />, () => setAlign("right"))}
        <span className="red-lt-sep" />
        {btn("ed_fmt_clear", false, <RemoveFormatting size={14} />, clearFormatting)}
      </div>
      <div
        ref={editorRef}
        className={`red-linebox ${allRowsSelected ? "is-select-all" : ""}`}
        data-rich-document="1"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={`${placeholder ?? t("ed_loose")}${allRowsSelected ? `，${t("ed_selected_all")}` : ""}`}
        spellCheck
        style={{ "--red-min-rows": minRows } as React.CSSProperties}
        onPointerDown={() => updateTypingMarks(null)}
        onPointerUp={() => rememberDocumentSelection()}
        onFocus={() => rememberDocumentSelection()}
        onSelect={() => rememberDocumentSelection()}
        onKeyUp={() => rememberDocumentSelection()}
        onCompositionStart={() => {
          composing.current = true;
          updateTypingMarks(null);
        }}
        onCompositionEnd={() => {
          composing.current = false;
          syncRichDom();
        }}
        onInput={() => syncRichDom()}
        onBeforeInput={(event) => {
          const native = event.nativeEvent as InputEvent;
          /* 键盘撤销由 ResumeStudio 的单一 50 步历史接管。阻止 contenteditable 再走
             一次浏览器原生栈，避免同一个 Cmd/Ctrl+Z 回退两份状态。 */
          if (native.inputType === "historyUndo" || native.inputType === "historyRedo") {
            event.preventDefault();
            return;
          }
          if (native.defaultPrevented || native.isComposing || composing.current) return;
          if (insertPendingText(native)) {
            event.preventDefault();
            return;
          }
          const current = readRichDocumentSelection(event.currentTarget, rows);
          if (current.startIndex === current.endIndex) return;
          if (native.inputType.startsWith("delete")) {
            event.preventDefault();
            replaceDocumentSelection(current, [""]);
          } else if (native.inputType === "insertParagraph" || native.inputType === "insertLineBreak") {
            event.preventDefault();
            replaceDocumentSelection(current, ["", ""]);
          } else if (native.inputType === "insertText" && native.data != null) {
            event.preventDefault();
            replaceDocumentSelection(current, [escapeRichLiteral(native.data)]);
          }
        }}
        onPaste={(event) => {
          event.preventDefault();
          updateTypingMarks(null);
          const current = readRichDocumentSelection(event.currentTarget, rows);
          const inserted = event.clipboardData
            .getData("text/plain")
            .replace(/\r/g, "")
            .split("\n")
            .map(escapeRichLiteral);
          replaceDocumentSelection(current, inserted);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          const current = readRichDocumentSelection(event.currentTarget, rows);
          const command = event.metaKey || event.ctrlKey;
          const key = event.key.toLowerCase();
          const crossRows = current.startIndex !== current.endIndex;
          if (["arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end"].includes(key)) {
            updateTypingMarks(null);
          }
          if (command && key === "z") {
            /* 不停止冒泡：窗口级 ResumeStudio 处理真正的 undo/redo；这里只取消浏览器
               contenteditable 的默认历史，保证一次快捷键只有一个所有者。 */
            event.preventDefault();
            return;
          }
          if (command && (key === "b" || key === "i" || key === "k")) {
            event.preventDefault();
            event.stopPropagation();
            event.nativeEvent.stopImmediatePropagation();
            setTextSel(current);
            setSel([current.startIndex, current.endIndex]);
            if (key === "k") {
              if (!crossRows && prepareLink({ index: current.startIndex, start: current.start, end: current.end })) {
                setLinkOpen(true);
              }
            } else {
              applyInlineMark(key === "b" ? "bold" : "italic", current);
            }
            return;
          }
          if (command && key === "a") {
            event.preventDefault();
            event.stopPropagation();
            const endIndex = rows.length - 1;
            const selection: RichDocumentSelection = {
              startIndex: 0,
              start: 0,
              endIndex,
              end: rows[endIndex].length,
              visualStart: 0,
              visualEnd: sourceToVisual(rows[endIndex], rows[endIndex].length),
            };
            setRichDocumentSelection(refs.current, rows, 0, 0, endIndex, rows[endIndex].length);
            setTextSel(selection);
            anchor.current = 0;
            setSel([0, endIndex]);
            return;
          }
          if (crossRows && (event.key === "Backspace" || event.key === "Delete")) {
            event.preventDefault();
            updateTypingMarks(null);
            replaceDocumentSelection(current, [""]);
            return;
          }
          if (crossRows && event.key === "Enter") {
            event.preventDefault();
            updateTypingMarks(null);
            replaceDocumentSelection(current, ["", ""]);
            return;
          }
          if (
            crossRows
            && event.key.length === 1
            && !event.metaKey
            && !event.ctrlKey
            && !event.altKey
          ) {
            event.preventDefault();
            replaceDocumentSelection(current, [escapeRichLiteral(event.key)]);
            return;
          }
          if (
            key === "arrowright"
            && !event.shiftKey
            && current.startIndex === current.endIndex
            && current.start === current.end
            && current.visualEnd === (refs.current[current.endIndex]?.textContent?.length ?? 0)
            && current.endIndex < rows.length - 1
          ) {
            event.preventDefault();
            const index = current.endIndex + 1;
            setRichDocumentSelection(refs.current, rows, index, 0);
            setTextSel({ startIndex: index, start: 0, endIndex: index, end: 0, visualStart: 0, visualEnd: 0 });
            setSel([index, index]);
            return;
          }
          if (
            key === "arrowleft"
            && !event.shiftKey
            && current.startIndex === current.endIndex
            && current.start === current.end
            && current.visualStart === 0
            && current.startIndex > 0
          ) {
            event.preventDefault();
            const index = current.startIndex - 1;
            const caret = rows[index].length;
            const visual = sourceToVisual(rows[index], caret);
            setRichDocumentSelection(refs.current, rows, index, caret, index, caret, "after-link");
            setTextSel({
              startIndex: index,
              start: caret,
              endIndex: index,
              end: caret,
              visualStart: visual,
              visualEnd: visual,
            });
            setSel([index, index]);
            return;
          }
          const endingLink = linkEndingAtCaret(current);
          if (key === "arrowright" && !event.shiftKey && endingLink) {
            event.preventDefault();
            setRichDocumentSelection(
              refs.current,
              rows,
              current.endIndex,
              endingLink.to,
              current.endIndex,
              endingLink.to,
              "after-link"
            );
            const visual = sourceToVisual(rows[current.endIndex], endingLink.to);
            setTextSel({
              startIndex: current.endIndex,
              start: endingLink.to,
              endIndex: current.endIndex,
              end: endingLink.to,
              visualStart: visual,
              visualEnd: visual,
            });
            return;
          }
          if (
            event.key.length === 1
            && !event.metaKey
            && !event.ctrlKey
            && !event.altKey
            && endingLink
          ) {
            event.preventDefault();
            const inserted = escapeRichLiteral(event.key);
            const next = [...rows];
            next[current.endIndex] = next[current.endIndex].slice(0, endingLink.to) + inserted + next[current.endIndex].slice(endingLink.to);
            onChange(next, fmt);
            setPendingFocus({
              index: current.endIndex,
              caret: endingLink.to + inserted.length,
              affinity: "after-link",
            });
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            updateTypingMarks(null);
            splitRow(current.startIndex, current.start, current.end);
          } else if (
            event.key === "Backspace"
            && current.start === current.end
            && current.visualStart === 0
          ) {
            event.preventDefault();
            mergeBackward(current.startIndex);
          } else if (
            event.key === "Delete"
            && current.start === current.end
            && current.visualEnd === (refs.current[current.endIndex]?.textContent?.length ?? 0)
          ) {
            event.preventDefault();
            mergeForward(current.endIndex);
          }
        }}
      >
        {rows.map((line, index) => {
          const props = lineProps(fmt, index, kind, numbers[index]);
          const list = listOf(fmt?.[index], kind);
          const selected = index >= sel[0] && index <= sel[1];
          return (
            <div
              key={index}
              className={`red-line-row ${props.className} ${selected ? "is-selected" : ""}`}
              data-line={index}
              data-line-marker={list === "ol" ? `${numbers[index]}.` : ""}
            >
              <RichLineContent
                source={line}
                index={index}
                register={(element) => {
                  refs.current[index] = element;
                }}
                placeholder={index === 0 ? placeholder : undefined}
                onSourceChange={(source, selection) => {
                  changeRow(index, source);
                  setPendingFocus({ index, start: selection.start, end: selection.end });
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---- 照片 --------------------------------------------------------------------
   照片不进主档纯文本，存在工作区里（见 data/types.ts 的 ResumeAvatar）。
   没上传就是一颗按钮，纸上什么都不占。 */
function AvatarSlot() {
  const { t } = useResumeEditorLang();
  const avatar = useAvatar();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const pick = (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    if (!f.type.startsWith("image/")) {
      setErr(t("ed_photo_err_type"));
      return;
    }
    setCropFile(f);
  };

  return (
    <div className="red-photo" data-basic-edge="avatar">
      <span className="red-fl">{t("ed_photo_label")}</span>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        data-avatar-input=""
        className="sr-only"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {avatar ? (
        <div className="red-photo-current">
          <img className={`red-photo-img is-${avatar.shape}`} src={avatar.src} alt="" />
          <div className="red-photo-actions">
            <button type="button" className="red-photo-action" onClick={() => setAvatar(null)}>
              {t("ed_photo_del")}
            </button>
            <button type="button" className="red-photo-action" onClick={() => fileRef.current?.click()}>
              {t("ed_photo_change")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="red-photo-add" onClick={() => fileRef.current?.click()}>
          <ImagePlus size={16} />
          <span>{t("ed_photo_add")}</span>
        </button>
      )}
      {err && <p className="red-photo-err">{err}</p>}
      {cropFile && (
        <AvatarCropDialog
          file={cropFile}
          shape={avatar?.shape ?? "square"}
          onCancel={() => setCropFile(null)}
          onComplete={(next) => {
            setAvatar(next);
            setCropFile(null);
          }}
        />
      )}
    </div>
  );
}

type SocialContactKey = "site" | "wechat" | "linkedin";

const SOCIAL_CONTACTS: { key: SocialContactKey; type: "text" | "url"; inputMode?: "url" }[] = [
  { key: "site", type: "url", inputMode: "url" },
  { key: "wechat", type: "text" },
  { key: "linkedin", type: "url", inputMode: "url" },
];

const SOCIAL_PREFIX: Record<Exclude<SocialContactKey, "site">, RegExp> = {
  wechat: /^(?:微信|wechat)\s*[：:]\s*/iu,
  linkedin: /^(?:领英|linkedin)\s*[：:]\s*/iu,
};

function splitSocialOther(lines: string[]) {
  const values = { wechat: "", linkedin: "" };
  const raw: string[] = [];
  const rest: string[] = [];
  const seen = new Set<"wechat" | "linkedin">();
  for (const line of lines) {
    let key: "wechat" | "linkedin" | null = null;
    for (const k of ["wechat", "linkedin"] as const) {
      if (!seen.has(k) && SOCIAL_PREFIX[k].test(line.trim())) {
        key = k;
        break;
      }
    }
    if (!key) {
      rest.push(line);
      continue;
    }
    seen.add(key);
    values[key] = line.trim().replace(SOCIAL_PREFIX[key], "").trim();
    raw.push(line);
  }
  return { values, raw, rest };
}

function setSocialOther(lines: string[], key: "wechat" | "linkedin", value: string): string[] {
  const next: string[] = [];
  let replaced = false;
  for (const line of lines) {
    if (!replaced && SOCIAL_PREFIX[key].test(line.trim())) {
      replaced = true;
      const trimmed = value.trim();
      if (trimmed) {
        const previous = line.trim().replace(SOCIAL_PREFIX[key], "").trim();
        next.push(previous === trimmed ? line : `${key === "wechat" ? "微信" : "LinkedIn"}：${trimmed}`);
      }
      continue;
    }
    next.push(line);
  }
  if (!replaced && value.trim()) next.push(`${key === "wechat" ? "微信" : "LinkedIn"}：${value.trim()}`);
  return next;
}

/* 电话、邮箱、现居城市固定显示；网站、微信、LinkedIn 从候选标签加入。
   旧数组里其余内容仍集中放进一项兜底，一个字不丢。 */
function Contacts({
  doc,
  onChange,
  group,
  openSocial,
  onCloseSocial,
}: {
  doc: ResumeDoc;
  onChange: (d: ResumeDoc) => void;
  group: "identity" | "social";
  openSocial: ReadonlySet<SocialContactKey>;
  onCloseSocial: (key: SocialContactKey) => void;
}) {
  const { t } = useResumeEditorLang();
  /* 输入到一半时（例如刚粘贴 `Mail: `）还要原样显示，所以保留一份当前输入。
     但它只能跟随“我们自己刚写出的那一版 contacts”。真实账号的后台同步可以就地更新
     同一个数组引用，用引用相等判断会让纸面已经看到邮箱、输入框却仍为空。这里比较
     内容签名：只有签名等于本组件上次写出的值时才用输入副本；其余每次渲染直接读文档。 */
  const contactSource = JSON.stringify(doc.contacts);
  const incomingFields = readContactFields(doc.contacts);
  const [localFields, setLocalFields] = useState(() => incomingFields);
  const [editingContacts, setEditingContacts] = useState(false);
  const ownSource = useRef<string | null>(null);
  /* 只在焦点真的落在联系方式组里时才使用输入副本。真实账号里的两份历史简历
     曾出现纸面已有邮箱、空闲的编辑框却留在旧空值的情形。空闲态没有任何
     需要保留的“半个输入”，必须以当前 doc 为唯一真值；只有用户正在这组里
     输入时，才保留 `Mail: ` 这类尚未输完、序列化会修剪的字符。 */
  const fields = editingContacts && ownSource.current === contactSource ? localFields : incomingFields;
  useEffect(() => {
    if (ownSource.current === contactSource) return;
    ownSource.current = null;
    setLocalFields(incomingFields);
  }, [contactSource]);

  const commit = (next: ReturnType<typeof readContactFields>) => {
    const contacts = writeContactFields(doc.contacts, next);
    setLocalFields(next);
    ownSource.current = JSON.stringify(contacts);
    onChange({ ...doc, contacts });
  };
  const set = (key: ContactKey, value: string) => commit({ ...fields, [key]: value });
  const social = splitSocialOther(fields.other);
  const otherIsHeadline = social.rest.length === 1 && !/(?:https?:\/\/|www\.|@|微信|wechat|linkedin|电话|手机)/iu.test(social.rest[0]);
  const setOther = (value: string) => commit({ ...fields, other: [...social.raw, ...value.split("\n")] });
  const socialValue = (key: SocialContactKey) => (key === "site" ? fields.site : social.values[key]);
  const setSocial = (key: SocialContactKey, value: string) => {
    if (key === "site") set("site", value);
    else commit({ ...fields, other: setSocialOther(fields.other, key, value) });
  };
  const fixed: { key: ContactKey; type: "text" | "email"; inputMode?: "tel" | "email" }[] = [
    { key: "phone", type: "text", inputMode: "tel" },
    { key: "email", type: "email", inputMode: "email" },
    { key: "city", type: "text" },
  ];

  return (
    <div
      className={`red-contactset is-${group}`}
      role="group"
      aria-label={t(group === "identity" ? "ed_contacts" : "ed_grp_social")}
      data-basic-edge={group === "identity" ? "contacts" : "social-fields"}
      onFocus={() => {
        /* React focus 会冒泡：从电话 Tab 到邮箱仍属于同一次编辑，不能把电话里
           还没序列化的半成品重置掉。 */
        if (editingContacts) return;
        /* 每次真正开始编辑前从最新 doc 建立副本，不让上一份简历或后台同步
           留下的本地状态带进本次输入。 */
        setLocalFields(incomingFields);
        ownSource.current = null;
        setEditingContacts(true);
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        const groupElement = event.currentTarget;
        /* Safari 和部分辅助技术在组内换焦点时会给出 null relatedTarget。等到下一帧
           再读真正焦点，避免把组内 Tab 误判成结束编辑。 */
        window.requestAnimationFrame(() => {
          if (groupElement.contains(document.activeElement)) return;
          setEditingContacts(false);
          ownSource.current = null;
        });
      }}
    >
      {group === "identity" && fixed.map(({ key, type, inputMode }) => (
        <label className="red-contactfield" key={key}>
          <span className="red-fl">{t("ed_contact_" + key)}</span>
          <input
            className="red-in"
            data-contact={key}
            type={type}
            inputMode={inputMode}
            value={fields[key]}
            onChange={(event) => set(key, event.target.value)}
          />
        </label>
      ))}
      {group === "social" && SOCIAL_CONTACTS.filter(({ key }) => socialValue(key).trim() || openSocial.has(key)).map(
        ({ key, type, inputMode }) => (
          <div className="red-fieldrow" key={key}>
            <label htmlFor={`resume-contact-${key}`}>
              <span className="red-fl">{t("ed_contact_" + key)}</span>
              <input
                id={`resume-contact-${key}`}
                className="red-in"
                data-contact={key}
                type={type}
                inputMode={inputMode}
                value={socialValue(key)}
                onChange={(event) => setSocial(key, event.target.value)}
              />
            </label>
            <button
              type="button"
              className="red-field-clear"
              aria-label={t("ed_field_del")}
              onClick={() => {
                setSocial(key, "");
                onCloseSocial(key);
              }}
            >
              <X size={12} />
            </button>
          </div>
        )
      )}
      {group === "identity" && social.rest.length > 0 && (
        <label className="red-contactfield is-other">
          <span className="red-fl">{t(otherIsHeadline ? "ed_headline" : "ed_contact_other")}</span>
          <TextareaAutosize
            className="red-in red-ta"
            data-contact="other"
            minRows={1}
            value={social.rest.join("\n")}
            onChange={(event) => setOther(event.target.value)}
          />
          {!otherIsHeadline && <span className="red-contacthint">{t("ed_contact_other_hint")}</span>}
        </label>
      )}
    </div>
  );
}

function OptionalFieldMenu({
  label,
  options,
  onSelect,
}: {
  label: string;
  options: { key: string; label: string }[];
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useResumeEditorLang();
  if (!options.length) return <span className="red-fields-all">{t("ed_fields_all")}</span>;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="red-field-add">
          <Plus size={14} />
          <span>{label}</span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu red-field-add-menu" align="start" sideOffset={6}>
          {options.map((option) => (
            <button
              type="button"
              key={option.key}
              className="menu-item"
              onClick={() => {
                onSelect(option.key);
                setOpen(false);
              }}
            >
              <Plus size={14} />
              <span className="grow">{option.label}</span>
            </button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ---- 基本信息与求职意向那一格一格 ---------------------------------------------
   没填的格不显示，也不提醒——填不填由岗位决定，不由我们的表单暗示。
   候选标签常驻分组展示；点一下多出一格，清空后候选标签立刻回来。 */
function CoreFields({ group, doc, onChange }: { group: FieldGroup; doc: ResumeDoc; onChange: (d: ResumeDoc) => void }) {
  const { t } = useResumeEditorLang();
  const [open, setOpen] = useState<string[]>([]);
  const fields = readFields(doc);
  const contactFields = readContactFields(doc.contacts);
  const socialFields = splitSocialOther(contactFields.other).values;
  const lang = docLang(doc);
  const suggestions = (key: string): string[] => {
    const values: Record<string, { zh: string[]; en: string[] }> = {
      role: {
        zh: ["产品经理", "数据分析师", "软件工程师", "算法工程师", "设计师", "运营经理", "项目经理", "市场经理", "咨询顾问", "研究员"],
        en: ["Product Manager", "Data Analyst", "Software Engineer", "Machine Learning Engineer", "Product Designer", "Operations Manager", "Project Manager", "Marketing Manager", "Consultant", "Researcher"],
      },
      city: {
        zh: ["北京", "上海", "深圳", "广州", "杭州", "南京", "苏州", "成都", "武汉", "西安", "香港", "远程"],
        en: ["Beijing", "Shanghai", "Shenzhen", "Guangzhou", "Hangzhou", "Nanjing", "Suzhou", "Chengdu", "Wuhan", "Xi'an", "Hong Kong", "Remote"],
      },
      salary: {
        zh: ["面议", "10-15K", "15-20K", "20-30K", "30-40K", "40-60K", "60K 以上"],
        en: ["Negotiable", "10K-15K", "15K-20K", "20K-30K", "30K-40K", "40K-60K", "60K+"],
      },
      ethnicity: {
        zh: ["汉族", "蒙古族", "回族", "藏族", "维吾尔族", "苗族", "壮族", "满族"],
        en: ["Han", "Mongol", "Hui", "Tibetan", "Uyghur", "Miao", "Zhuang", "Manchu"],
      },
      origin: {
        zh: ["北京", "上海", "天津", "重庆", "浙江", "江苏", "广东", "四川", "湖北", "湖南", "山东", "河南"],
        en: ["Beijing", "Shanghai", "Tianjin", "Chongqing", "Zhejiang", "Jiangsu", "Guangdong", "Sichuan", "Hubei", "Hunan", "Shandong", "Henan"],
      },
    };
    return values[key]?.[lang] ?? [];
  };

  /* 有明确有限集合的字段使用真正的选择控件，不让用户猜格式，也不把所有资料都
     伪装成同一种文本框。选项值跟随简历正文语言写回；导入稿若含自定义旧值，
     会把该值临时保留为一项，避免打开编辑器就丢数据。 */
  const choiceValues = (key: string): string[] | null => {
    const bilingual: Record<string, { zh: string[]; en: string[] }> = {
      gender: {
        zh: ["男", "女", "不公开"],
        en: ["Male", "Female", "Prefer not to say"],
      },
      political: {
        zh: ["中共党员", "中共预备党员", "共青团员", "群众", "民主党派", "无党派人士"],
        en: ["CPC member", "Probationary CPC member", "CYLC member", "Unaffiliated", "Other political affiliation"],
      },
      marital: {
        zh: ["未婚", "已婚", "其他", "不公开"],
        en: ["Single", "Married", "Other", "Prefer not to say"],
      },
      zodiac: {
        zh: ["白羊座", "金牛座", "双子座", "巨蟹座", "狮子座", "处女座", "天秤座", "天蝎座", "射手座", "摩羯座", "水瓶座", "双鱼座"],
        en: ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"],
      },
      mbti: {
        zh: ["INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP", "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP"],
        en: ["INTJ", "INTP", "ENTJ", "ENTP", "INFJ", "INFP", "ENFJ", "ENFP", "ISTJ", "ISFJ", "ESTJ", "ESFJ", "ISTP", "ISFP", "ESTP", "ESFP"],
      },
      status: {
        zh: ["在职，考虑机会", "在职，暂不考虑", "离职，可随时到岗", "应届毕业生", "实习求职", "自由职业"],
        en: ["Employed, open to opportunities", "Employed, not looking", "Available immediately", "Recent graduate", "Seeking an internship", "Freelance"],
      },
    };
    return bilingual[key]?.[lang] ?? null;
  };
  const inputAttrs = (key: string): { inputMode?: "numeric" | "decimal"; placeholder?: string; min?: number; max?: number } => {
    if (key === "age") return { inputMode: "numeric", min: 14, max: 100, placeholder: lang === "zh" ? "例如：25" : "e.g. 25" };
    if (key === "height") return { inputMode: "decimal", placeholder: lang === "zh" ? "例如：175 cm" : "e.g. 175 cm" };
    if (key === "weight") return { inputMode: "decimal", placeholder: lang === "zh" ? "例如：65 kg" : "e.g. 65 kg" };
    if (key === "birth") return { placeholder: lang === "zh" ? "例如：1998.03" : "e.g. Mar 1998" };
    return {};
  };
  const control = (key: string) => {
    const value = fields[key]?.value ?? "";
    if (key === "birth") {
      return (
        <ResumeDateField
          value={value}
          mode="single"
          family={(dateFamily(value) ?? (lang === "en" ? "Apr 2023" : "2023.04")) as ResumeDateFamily}
          resumeLang={lang}
          label={t("fld_birth")}
          dataCell="birth"
          futureYears={0}
          onChange={(next) => set(key, next)}
        />
      );
    }
    const choices = choiceValues(key);
    if (choices) {
      const options = value && !choices.includes(value) ? [value, ...choices] : choices;
      return (
        <Select
          id={`resume-field-${key}`}
          ariaLabel={t("fld_" + key)}
          value={value}
          onChange={(next) => set(key, next)}
          options={[
            { value: "", label: lang === "zh" ? "请选择" : "Select" },
            ...options.map((option) => ({ value: option, label: option })),
          ]}
        />
      );
    }
    const options = suggestions(key);
    if (options.length) {
      const nextOptions = value && !options.includes(value) ? [value, ...options] : options;
      return (
        <SearchSelect
          id={`resume-field-${key}`}
          ariaLabel={t("fld_" + key)}
          value={value}
          onChange={(next) => set(key, next)}
          options={nextOptions.map((option) => ({ value: option, label: option }))}
          placeholder={lang === "zh" ? "请选择或输入" : "Select or enter"}
          searchPlaceholder={lang === "zh" ? `搜索或输入${t("fld_" + key)}` : `Search or enter ${t("fld_" + key)}`}
          emptyLabel={lang === "zh" ? "没有匹配项" : "No matching options"}
          allowCustom
          customLabel={(next) => lang === "zh" ? `使用“${next}”` : `Use “${next}”`}
        />
      );
    }
    const isNumericAge = key === "age" && (!value || /^\d{1,3}$/.test(value));
    return (
      <input
        id={`resume-field-${key}`}
        className="red-in"
        type={isNumericAge ? "number" : "text"}
        value={value}
        autoComplete="off"
        onChange={(event) => set(key, event.target.value)}
        {...inputAttrs(key)}
      />
    );
  };

  const set = (key: string, value: string) => {
    const prev = fields[key];
    onChange(writeFields(doc, { ...fields, [key]: { value, label: prev?.label } }, lang));
  };
  const drop = (key: string) => {
    setOpen((o) => o.filter((k) => k !== key));
    if (fields[key]) onChange(writeFields(doc, { ...fields, [key]: { value: "" } }, lang));
  };
  const shownOf = (g: FieldGroup) =>
    FIELD_DEFS.filter((d) => d.group === g && (fields[d.key]?.value?.trim() || open.includes(d.key)));
  const hiddenOf = (g: FieldGroup) =>
    FIELD_DEFS.filter((d) => d.group === g && !fields[d.key]?.value?.trim() && !open.includes(d.key));
  const openSocial = new Set(
    open.filter((key): key is `contact:${SocialContactKey}` => key.startsWith("contact:")).map((key) => key.slice(8) as SocialContactKey)
  );
  const socialValue = (key: SocialContactKey) =>
    key === "site" ? contactFields.site : socialFields[key];
  const hiddenSocial = SOCIAL_CONTACTS.filter(({ key }) => !socialValue(key).trim() && !openSocial.has(key));

  /* 那两个小节里认不出来的行：导入的简历里常有一句自述混在这里。
     原样留着可编辑，别让它因为不认识就消失。 */
  const restOf = (g: FieldGroup) => {
    const sec = doc.sections.find((s) => fieldGroupOf(s.title) === g);
    return sec ? parseFieldLines(sec.loose).rest : [];
  };
  const setRest = (g: FieldGroup, lines: string[]) => {
    const head = serializeFieldLines(fields, g, lang);
    onChange({
      ...doc,
      sections: doc.sections.map((s) => (fieldGroupOf(s.title) === g ? { ...s, loose: [...head, ...lines] } : s)),
    });
  };

  const rows = (g: FieldGroup) =>
    shownOf(g).map((d) => (
      <div className="red-fieldrow" key={d.key}>
        <div className="red-profilefield">
          <label className="red-fl" htmlFor={`resume-field-${d.key}`}>{t("fld_" + d.key)}</label>
          {control(d.key)}
        </div>
        <button type="button" className="red-field-clear" aria-label={t("ed_field_del")} onClick={() => drop(d.key)}>
          <X size={12} />
        </button>
      </div>
    ));

  /* 求职意向四格固定呈现；界面顺序按参考定义，不受主档里的行序影响。 */
  const intentOrder = ["status", "city", "role", "salary"];
  const intentRows = intentOrder.map((key) => FIELD_DEFS.find((d) => d.key === key)).filter((d) => d !== undefined);

  const rest = (g: FieldGroup) => {
    const lines = restOf(g);
    if (!lines.length) return null;
    return (
      <label className="red-profilefield">
        <span className="red-fl">{t("ed_extra")}</span>
        <TextareaAutosize
          className="red-in red-ta"
          minRows={1}
          value={lines.join("\n")}
          onChange={(e) => setRest(g, e.target.value.split("\n"))}
        />
      </label>
    );
  };

  if (group === "intent") {
    return (
      <div className="red-fields red-intent-fields" data-basic-edge="intent">
        {intentRows.map((d) => (
          <div className="red-profilefield" key={d.key}>
            <label className="red-fl" htmlFor={`resume-field-${d.key}`}>{t("fld_" + d.key)}</label>
            {control(d.key)}
          </div>
        ))}
        {rest("intent")}
      </div>
    );
  }

  return (
    <div className="red-basic-groups">
      <section className="red-subgroup" data-field-group="identity">
        <h4 className="red-subgroup-title">{t("ed_grp_identity")}</h4>
        <div className="red-fieldgrid">
          <label className="red-profilefield red-namefield" data-basic-edge="name">
            <span className="red-fl">{t("ed_name")}</span>
            <input className="red-in" value={doc.name} onChange={(e) => onChange({ ...doc, name: e.target.value })} />
          </label>
          <AvatarSlot />
          <Contacts
            group="identity"
            doc={doc}
            onChange={onChange}
            openSocial={openSocial}
            onCloseSocial={(key) => setOpen((current) => current.filter((item) => item !== `contact:${key}`))}
          />
        </div>
      </section>

      <section className="red-subgroup" data-field-group="social">
        <h4 className="red-subgroup-title" data-basic-edge="group-title">{t("ed_grp_social")}</h4>
        <Contacts
          group="social"
          doc={doc}
          onChange={onChange}
          openSocial={openSocial}
          onCloseSocial={(key) => setOpen((current) => current.filter((item) => item !== `contact:${key}`))}
        />
        <div className="red-field-tags" data-basic-edge="candidate-tags">
          <OptionalFieldMenu
            label={t("ed_add_social")}
            options={hiddenSocial.map(({ key }) => ({ key, label: t("ed_contact_" + key) }))}
            onSelect={(key) => setOpen((current) => [...current, `contact:${key}`])}
          />
        </div>
      </section>

      <section className="red-subgroup" data-field-group="other">
        <h4 className="red-subgroup-title">{t("ed_grp_basic")}</h4>
        <div className="red-fields red-fields-basic" data-basic-edge="dynamic">
          {rows("basic")}
          {rest("basic")}
        </div>
        <div className="red-field-tags">
          <OptionalFieldMenu
            label={t("ed_add_other")}
            options={hiddenOf("basic").map((field) => ({ key: field.key, label: t("fld_" + field.key) }))}
            onSelect={(key) => setOpen((current) => (current.includes(key) ? current : [...current, key]))}
          />
        </div>
      </section>
    </div>
  );
}

/* 添加模块：预设一排 + 自定义。超级简历的弹层里预设是
   社团经历/项目经历/荣誉奖项/个人总结/专业技能/作品集/自定义，我们取
   中文简历里常用的几类。 */
function AddModule({ doc, onChange }: { doc: ResumeDoc; onChange: (d: ResumeDoc) => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const resumeLanguage = docLang(doc);
  const rt = (key: string) => tr(resumeLanguage, key);
  /* 预设名会成为简历正文的一部分，必须跟着当前简历语言，而不是产品界面语言。
     否则中文界面里编辑英文稿，一点预设就会把中文标题写进英文简历。
     工作经历、教育经历排在最前：诊断里两条硬伤直指它们缺失，点「去改」跳到这个
     按钮，第一眼就得看见要添的那一项——原来这份预设里偏偏没有这两个。
     顺序按类型表来（lib/resume-modules.ts）：工作、教育、实习、项目、校园、荣誉…… */
  const PRESETS: { title: string; icon: typeof FileText; richText: boolean }[] = [
    { title: rt("ed_preset_7"), icon: Briefcase, richText: false },
    { title: rt("ed_preset_8"), icon: GraduationCap, richText: false },
    { title: rt("ed_preset_9"), icon: BriefcaseBusiness, richText: false },
    { title: rt("ed_preset_3"), icon: FolderKanban, richText: false },
    { title: rt("ed_preset_10"), icon: Users, richText: false },
    { title: rt("ed_preset_4"), icon: Award, richText: true },
    { title: rt("ed_preset_2"), icon: Wrench, richText: true },
    { title: rt("ed_preset_1"), icon: UserRound, richText: true },
    { title: rt("ed_preset_5"), icon: Languages, richText: true },
    { title: rt("ed_preset_6"), icon: FolderOpen, richText: true },
  ];
  /* 已经有这一类了就不再列出来（学他们的 getFilterModule）。按**类型**过滤而不是按
     标题：模块名被改成「工作经验」之后，预设里还挂着一个「工作经历」就是在诱人
     建第二个同类模块。通用类那几项（语言、作品集）没有类型可比，仍按标题去重。 */
  const kinds = new Set(doc.sections.filter((s) => !fieldGroupOf(s.title)).map((s) => kindOf(s.title)));
  const hasIntent = doc.sections.some((section) => fieldGroupOf(section.title) === "intent");
  const has = (p: string) => {
    const k = kindOf(p);
    return k === "generic" ? doc.sections.some((s) => s.title === p) : kinds.has(k);
  };
  const add = (title: string, richText = false) => {
    if (!title.trim()) return;
    onChange({
      ...doc,
      sections: [...doc.sections, {
        title: title.trim(),
        entries: [],
        loose: [],
        ...(richText ? { richText: true as const } : {}),
      }],
    });
    setCustom("");
    setOpen(false);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="secondary" size="sm" icon={<Plus size={14} />}>
          {rt("ed_mod_add")}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu red-modmenu" align="start" sideOffset={8}>
          {!hasIntent && (
            <button
              className="menu-item"
              onClick={() => add(docLang(doc) === "zh" ? GROUP_TITLES.intent.zh : GROUP_TITLES.intent.en)}
            >
              <Target size={14} /> <span className="grow">{rt("ed_grp_intent")}</span>
            </button>
          )}
          {PRESETS.filter(({ title }) => !has(title)).map(({ title, icon: PresetIcon, richText }) => (
            <button key={title} className="menu-item" onClick={() => add(title, richText)}>
              <PresetIcon size={15} aria-hidden="true" /> <span className="grow">{title}</span>
            </button>
          ))}
          <div className="red-modcustom">
            <input
              className="red-in"
              placeholder={rt("ed_mod_name_ph")}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") add(custom, true);
              }}
            />
            <Button size="sm" variant="secondary" onClick={() => add(custom, true)} disabled={!custom.trim()}>
              {rt("ed_mod_custom_add")}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
