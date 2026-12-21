/* ============================================================================
   把一个文件读成简历正文
   ----------------------------------------------------------------------------
   这段逻辑原来在入职引导里躺着一份，材料工作室的导入框里又只支持粘贴。同一件事两处
   实现、能力还不一样，是这个产品最容易散架的地方。所以收到这里：谁要收简历都调它。

   2026.08.05 之前这里只读纯文本，PDF 和 Word 一律如实拒收，理由写的是「解析要拖一个
   几百 KB 的库，而复制粘贴本来就是两秒的事」。这个判断是错的：没有人把简历存成 .txt，
   一个连简历 PDF 都读不了的简历工具就是坏的。现在三种都真读：

   · PDF —— pdf.js（pdfjs-dist）。按需加载：只有真的选了 PDF 才会去下那个包，
     纯文本用户一个字节都不多下。逐页取 items，先分通栏抬头和正文，再按栏、y、x
     排阅读顺序；折行只在相邻基线足够近时接回，免得联系方式粘到下一节。
   · Word（.docx）—— 自己拆。docx 就是个 zip，从中央目录定位正文、样式和编号，
     用浏览器自带的 DecompressionStream('deflate-raw') 解。正文按 OOXML 段落读取，
     表格保留单元格顺序，Word 真列表从 numbering/styles 里补回记号，不引第三方库。
   · .doc（老二进制格式）—— 拒收，如实说。它不是 zip，也不是 XML，
     要正经解析得引一整套东西，而现在另存成 docx 或 PDF 是一步的事。
   ============================================================================ */

import { normalizeResumeCharacters } from "./resume-text";
import { sanitizeCloudText } from "./cloud-json";
import { loadPdfJs } from "./pdf-runtime";

/** 文件选择器和拖放都放这几种。.doc 也收，为的是收下之后能如实说读不了。
    图片由多模态导入器读取，不再要求用户先把扫描件手工抄成文字。 */
export const RESUME_ACCEPT = ".txt,.md,.markdown,.pdf,.docx,.doc,.png,.jpg,.jpeg,.webp";

export type ResumeRead =
  | { ok: true; text: string; name: string }
  /** unsupported = 格式本身读不了（.doc）；empty = 读出来是空的（大概是扫描件）；
      too-big = 超过体积或页数上限；too-slow = 读到时限还没读完；failed = 读盘或解析出错 */
  | { ok: false; reason: "unsupported" | "empty" | "too-big" | "too-slow" | "failed"; name: string };

/* ---- 三道上限 ----------------------------------------------------------------
   拦的是同一件事：他盯着「正在读取」等下去，而这份文件本来就读不完。

   之前一道都没有。二十兆的作品集 PDF、两百页的合订本，pdf.js 会逐页取文字层，
   整件事在他那台机器上跑，界面除了转圈什么都不会说——他反馈的「做什么都极慢」
   里就有这一种，而这一种连「慢」都不算，它是不会结束。

   三个数都从这里导出去，界面上那句话直接用它们插值，免得改了上限而文案里还写着
   旧数（`i18n.tsx` 的 ob_r_too_big、ob_r_too_slow、attach_too_big、attach_too_slow）。 */

/** 体积上限。一份简历的 PDF 通常一兆上下，二十兆的多半是塞了整本作品集 */
export const MAX_MB = 20;
/** 页数上限。三十页以上不是简历 */
export const MAX_PAGES = 30;
/** 整份读取的时限。到点就停，把话说清楚，好过让他对着转圈 */
export const READ_SECS = 20;

class TooBig extends Error {}
class TooSlow extends Error {}

const isTxt = (f: File) => /\.(txt|md|markdown)$/i.test(f.name) || f.type.startsWith("text/");
const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === "application/pdf";
const isDocx = (f: File) =>
  /\.docx$/i.test(f.name) || f.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** 需要视觉模型读取的原始简历图片。GIF 不收：动画没有简历语义，还会放大上传体积。 */
export const isResumeImage = (f: File) =>
  /\.(png|jpe?g|webp)$/i.test(f.name) || /^image\/(png|jpeg|webp)$/.test(f.type);

/** 只有 PDF 能在确定性文字解析为空时继续走逐页视觉读取。 */
export const isResumePdf = isPdf;

/** 这个文件能不能读出文字。读不了的当场说，不假装收下又给一份空简历 */
export function isReadable(f: File): boolean {
  return isTxt(f) || isPdf(f) || isDocx(f);
}

/* ---- PDF ------------------------------------------------------------------ */

/** 一行的容差：同一行的 y 会有零点几像素的抖动，差得比这少就算同一行 */
const LINE_TOL = 2.5;

type Box = { x0: number; x1: number; y: number; h: number; s: string };
type TextRow = {
  text: string;
  left: number;
  right: number;
  y: number;
  h: number;
  /** 行内相邻两块之间最大的横向空档，按字号折成 em */
  tailGap: number;
  /** 那个空档右边那一块的起点 x */
  tailX: number;
};

/** Chrome 生成的 PDF 会把加过字距的英文标题取成「E X P E R I E N C E」。 */
const SPACED_PDF_HEADS = new Map(
  [
    "SUMMARY", "PROFILE", "OBJECTIVE", "SKILLS", "EXPERIENCE", "WORK EXPERIENCE", "EMPLOYMENT",
    "INTERNSHIP", "PROJECTS", "EDUCATION", "AWARDS", "HONORS", "CERTIFICATIONS", "PUBLICATIONS",
    "LANGUAGES", "INTERESTS", "COMMUNITY", "ADDITIONAL INFORMATION",
  ].map((s) => [s.replace(/\s/g, ""), s])
);

const PDF_SECTION_HEADS = new Set([
  "个人信息", "基本信息", "自我评价", "个人总结", "求职意向", "专业技能", "技能", "技术栈",
  "工作经历", "工作经验", "实习经历", "实习经验", "项目经历", "项目经验", "主要项目",
  "教育经历", "教育背景", "教育", "学历", "荣誉", "奖项", "证书", "出版", "语言", "兴趣",
  ...SPACED_PDF_HEADS.values(),
]);

function tidyPdfLine(input: string): string {
  /* 两块相距很远时保留两个空格，后面的联系方式解析会拿它当分栏符。 */
  const chunks = input
    .replace(/[\t ]{3,}/g, "  ")
    .trim()
    .split(/ {2,}/)
    .map((part) => {
      const compact = part.replace(/\s/g, "").toUpperCase();
      return SPACED_PDF_HEADS.get(compact) ?? part;
    });
  return chunks.join("  ");
}

const runningTextKey = (s: string) => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** 同一视觉行里的 text item 接起来；明显的横向空档保留成两格。 */
function joinParts(parts: Box[]): string {
  let out = "";
  let prev: Box | null = null;
  for (const part of [...parts].sort((a, b) => a.x0 - b.x0)) {
    if (!prev) {
      out = part.s;
      prev = part;
      continue;
    }
    const gap = part.x0 - prev.x1;
    const em = Math.max(1, Math.min(prev.h, part.h));
    let piece = part.s;
    let join = "";
    if (gap > em * 0.55) {
      out = out.trimEnd();
      piece = piece.trimStart();
      join = "  ";
    } else if (!/\s$/.test(out) && !/^\s/.test(piece)) {
      if (/[-•·*▪‣]$/.test(out) && gap > em * 0.04) join = " ";
      else if (/[A-Za-z0-9]$/.test(out) && /^[A-Za-z0-9]/.test(piece) && gap > em * 0.08) join = " ";
    }
    out += join + piece;
    prev = part;
  }
  return tidyPdfLine(out);
}

function textRows(boxes: Box[]): TextRow[] {
  const lines: { y: number; parts: Box[] }[] = [];
  for (const box of boxes) {
    const row = lines.find((l) => Math.abs(l.y - box.y) <= LINE_TOL);
    if (row) row.parts.push(box);
    else lines.push({ y: box.y, parts: [box] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => {
      /* 顺手量一下行内最大的横向空档。中文简历的条目头几乎都是「学校 专业 学历」
         挤在左边、日期贴着右页边，中间空一大段；reflow 要靠这个空档认出抬头。 */
      const ordered = [...line.parts].sort((a, b) => a.x0 - b.x0);
      const h = Math.max(...line.parts.map((p) => p.h));
      let tailGap = 0;
      let tailX = ordered[0].x0;
      for (let k = 1; k < ordered.length; k++) {
        const gap = (ordered[k].x0 - ordered[k - 1].x1) / Math.max(h, 1);
        if (gap > tailGap) {
          tailGap = gap;
          tailX = ordered[k].x0;
        }
      }
      return {
        text: joinParts(line.parts),
        left: Math.min(...line.parts.map((p) => p.x0)),
        right: Math.max(...line.parts.map((p) => p.x1)),
        y: line.y,
        h,
        tailGap,
        tailX,
      };
    })
    .filter((row) => row.text);
}

/**
 * 把排版换行接回成句子。
 *
 * PDF 里没有「段落」这个东西，只有一行一行的字。一句话排满一行就换到下一行，直接
 * 逐行输出，读出来就是「…拉了三个人做两百 / 条人工抽检…」——句子在中间断开，人和
 * 模型都得自己猜哪些行本是一句。
 *
 * 判据是这一行有没有排到栏的右边缘：排满了说明是被排版挤下去的，接上；没排满说明
 * 作者自己在这儿断的（小标题、条目、日期行），保留换行。行尾已经有句末标点的也不接，
 * 免得碰上正好顶到右边缘的整句。
 *
 * 只有够宽的栏才做这件事。右边那种窄栏（技能、语言、日期）是一项一行的清单，本来
 * 就没有「排满换行」这回事，而栏里最长的一项会被当成右边缘——实测「SQL 与数据分析」
 * 就这么把下面的小标题「语言」接了上去。窄栏一律保留原来的换行。
 */
const REFLOW_MIN_W = 0.45;

/* 一行以日期收尾，在简历里只可能是条目头，不会是被排版挤断的半句话。
   不加这一条，「北京外国语大学 国际新闻与传播 硕士 2023.09 - 2026.06」会把下一行
   正文焊上来，读出来就是「…2026.06主修课程：…」，用户看到只能理解成年份被认错。 */
const DATE_TAIL = /(?:(?:19|20)\d{2}\s*[.\-\/年]?\s*\d{0,2}\s*月?|至今|现在|present|now)\s*$/i;

/**
 * 这一行是不是「左边一块、右边一块」的两栏式抬头。
 *
 * 判据是行内有个两字宽以上的空档，而空档右边那一块落在栏的右半边。日期右对齐的
 * 条目头天然满足「排到了右边缘」，光靠 right >= edge 挡不住，得看这一行内部是不是
 * 空开的两块。
 */
function twoColumnHead(row: TextRow, left: number, right: number): boolean {
  return row.tailGap >= 2 && row.tailX >= left + (right - left) * 0.5;
}

function reflow(rows: TextRow[], groupW: number, pageW: number): string {
  if (!rows.length) return "";
  if (groupW < pageW * REFLOW_MIN_W) return rows.map((r) => r.text).join("\n");
  const edge = Math.max(...rows.map((r) => r.right));
  const near = Math.min(...rows.map((r) => r.left));
  const out: (TextRow & { lastY: number; lastH: number })[] = [];
  for (const r of rows) {
    const prev = out[out.length - 1];
    const bare = r.text.replace(/[:：]$/, "");
    const blockStart =
      /^[-•·*▪‣]\s+/.test(r.text) ||
      PDF_SECTION_HEADS.has(bare) ||
      /^[A-Z][A-Z\s&]{2,30}:?$/.test(r.text);
    /* 折行的基线距离通常不到两个字号。留白更大时保留换行，免得抬头粘到下一节。 */
    const close = prev && prev.lastY - r.y <= Math.max(prev.lastH, r.h) * 1.9;
    /* 上一行排到了右边缘，说明它是被挤下来的，这一行接上去 */
    if (
      prev &&
      close &&
      !blockStart &&
      prev.right >= edge - 6 &&
      !/[。！？；：…”）】.!?;:]$/.test(prev.text) &&
      !DATE_TAIL.test(prev.text) &&
      !twoColumnHead(prev, near, edge)
    ) {
      /* 两边都是拉丁字母或数字时补一个空格，中文之间不补 */
      const join = /[A-Za-z0-9]$/.test(prev.text) && /^[A-Za-z0-9]/.test(r.text) ? " " : "";
      prev.text += join + r.text;
      prev.right = r.right;
      prev.lastY = r.y;
      prev.lastH = r.h;
      continue;
    }
    out.push({ ...r, lastY: r.y, lastH: r.h });
  }
  return out.map((r) => r.text).join("\n");
}

/** 把区间并起来：缝隙小于 tol 的算同一栏 */
function mergeBands(boxes: Box[], tol: number): { a: number; b: number }[] {
  const out: { a: number; b: number }[] = [];
  for (const box of [...boxes].sort((p, q) => p.x0 - q.x0)) {
    const last = out[out.length - 1];
    if (last && box.x0 <= last.b + tol) last.b = Math.max(last.b, box.x1);
    else out.push({ a: box.x0, b: box.x1 });
  }
  return out;
}

function columnBands(boxes: Box[], pageW: number): { a: number; b: number }[] {
  const gap = Math.max(10, pageW * 0.025);
  /* 通栏文字算栏时先撇开；全是通栏文字时就按一栏读。 */
  const narrow = boxes.filter((b) => b.x1 - b.x0 <= pageW * 0.55);
  if (!narrow.length) return [{ a: -Infinity, b: Infinity }];
  let bands = mergeBands(narrow, gap);

  /* 一栏得有点内容才算栏，否则页边一个页码就成了「第二栏」。
     还要求相邻两栏在纵向上真的并排——上下错开的两块不是两栏。 */
  const yRange = (band: { a: number; b: number }) => {
    const ys = narrow.filter((b) => b.x0 >= band.a - 1 && b.x0 <= band.b + 1).map((b) => b.y);
    return ys.length ? { lo: Math.min(...ys), hi: Math.max(...ys) } : null;
  };
  if (bands.length > 1) {
    const ok = bands.every((band) => {
      const items = narrow.filter((b) => b.x0 >= band.a - 1 && b.x0 <= band.b + 1);
      return items.length >= 3 && new Set(items.map((b) => Math.round(b.y))).size >= 2;
    });
    const overlap = bands.every((band, i) => {
      if (i === 0) return true;
      const u = yRange(bands[i - 1]);
      const v = yRange(band);
      if (!u || !v) return false;
      const inter = Math.min(u.hi, v.hi) - Math.max(u.lo, v.lo);
      return inter >= 0.25 * Math.min(u.hi - u.lo, v.hi - v.lo);
    });
    if (!ok || !overlap) bands = [{ a: -Infinity, b: Infinity }];
  }
  return bands;
}

/**
 * 两栏上方常有一块通栏抬头。它的文字虽然左右分开，阅读顺序仍应先于两栏正文。
 * 取顶部四行里的最大留白；留白至少两个字号、下面还有足够正文时才切。
 */
function headerCut(boxes: Box[]): number | null {
  const rows = textRows(boxes);
  if (rows.length < 8) return null;
  const hs = boxes.map((b) => b.h).sort((a, b) => a - b);
  const typicalH = hs[Math.floor(hs.length / 2)] || 10;
  let best: { gap: number; cut: number } | null = null;
  for (let i = 0; i < Math.min(4, rows.length - 5); i++) {
    const gap = rows[i].y - rows[i + 1].y;
    if (gap >= Math.max(18, typicalH * 2.2) && (!best || gap > best.gap)) {
      best = { gap, cut: (rows[i].y + rows[i + 1].y) / 2 };
    }
  }
  return best?.cut ?? null;
}

function readBoxGroup(boxes: Box[], pageW: number, joinWrapped = true): string {
  if (!boxes.length) return "";
  const rows = textRows(boxes);
  if (!joinWrapped) return rows.map((r) => r.text).join("\n");
  const xs = boxes.flatMap((b) => [b.x0, b.x1]);
  return reflow(rows, Math.max(...xs) - Math.min(...xs), pageW);
}

/**
 * 一页的文字排成人读的顺序。
 *
 * 只按 y 归行是不够的：两栏排版的简历里，左栏某一行和右栏某一行的 y 是一样的，
 * 归到一起就成了「工作经历技能」「拉了三个人做两百需求拆解条人工抽检」这种东西——
 * 句子被对面那栏劈开，人和模型都读不了。所以先找栏：把各条文字的横向区间并起来，
 * 中间留着一条从上到下没人跨过的缝，就是两栏。找到栏之后一栏一栏地读。
 */
function pageText(boxes: Box[], pageW: number, firstPageName = ""): string {
  let source = boxes;
  if (firstPageName) {
    const cut = headerCut(boxes);
    if (cut !== null) {
      const above = boxes.filter((b) => b.y > cut);
      const below = boxes.filter((b) => b.y <= cut);
      const topRows = textRows(above);
      const bodyRows = textRows(below);
      const topIsSection = topRows.some((row) => PDF_SECTION_HEADS.has(row.text.replace(/[:：]$/, "")));
      const bodyStartsSection = PDF_SECTION_HEADS.has(bodyRows[0]?.text.replace(/[:：]$/, "") ?? "");
      const repeatsName = runningTextKey(topRows[0]?.text ?? "").startsWith(firstPageName);
      /* 后续页顶端的一行姓名/页章会夹进上一页最后一条要点。确认它重复第一页姓名、
         且正文紧跟小节标题后再去掉，页顶的真实经历不会被这个判据碰到。 */
      if (topRows.length <= 2 && !topIsSection && bodyStartsSection && repeatsName) source = below;
    }
  }

  let body = source;
  let bands = columnBands(body, pageW);
  let header: Box[] = [];
  if (bands.length > 1) {
    const cut = headerCut(source);
    if (cut !== null) {
      const above = source.filter((b) => b.y > cut);
      const below = source.filter((b) => b.y <= cut);
      const bodyBands = columnBands(below, pageW);
      /* 切完仍能看出两栏才采用，避免把普通一栏的开头误切出去。 */
      if (above.length && bodyBands.length > 1) {
        header = above;
        body = below;
        bands = bodyBands;
      }
    }
  }

  /* 每条文字归到它起点所在的那一栏。 */
  const groups: Box[][] = bands.map(() => []);
  for (const box of body) {
    let gi = bands.findIndex((band) => box.x0 >= band.a - 1 && box.x0 <= band.b + 1);
    if (gi < 0) gi = 0;
    groups[gi].push(box);
  }

  return [readBoxGroup(header, pageW, false), ...groups.map((g) => readBoxGroup(g, pageW))]
    .filter(Boolean)
    .join("\n");
}

async function readPdf(f: File, deadline: number): Promise<string> {
  /* 按需加载，顺带把 worker 也一起带过来（Vite 会把它打成独立文件） */
  const pdfjs = await loadPdfJs();

  const buf = await f.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  if (doc.numPages > MAX_PAGES) {
    await doc.cleanup();
    throw new TooBig();
  }
  const pages: string[] = [];
  let firstPageName = "";
  for (let n = 1; n <= doc.numPages; n++) {
    /* 逐页查一次表。光在外面套一个 race 不够——那样只是不再等它，页循环还在这台机器上
       跑着，他打的下一个字照样卡。这里到点就直接不往下读了。 */
    if (Date.now() > deadline) {
      await doc.cleanup();
      throw new TooSlow();
    }
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const pageW = page.view[2] - page.view[0];
    const boxes: Box[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str) continue;
      const x0 = it.transform[4] as number;
      const h = Math.hypot(it.transform[2] as number, it.transform[3] as number) || 10;
      boxes.push({ x0, x1: x0 + (it.width || 0), y: it.transform[5] as number, h, s: it.str });
    }
    if (n === 1) firstPageName = runningTextKey(textRows(boxes)[0]?.text ?? "");
    pages.push(pageText(boxes, pageW, n > 1 ? firstPageName : ""));
    page.cleanup();
  }
  await doc.cleanup();
  return pages.join("\n\n").trim();
}

/* ---- Word（.docx） -------------------------------------------------------- */

type ZipEntry = { name: string; flags: number; method: number; compSize: number; localAt: number };
type ZipArchive = { bytes: Uint8Array; view: DataView; entries: Map<string, ZipEntry> };

/**
 * 读 zip 中央目录。Word 和一些在线编辑器会把本地文件头里的压缩长度写成 0，真正的
 * 长度只放在中央目录；原先逐字节扫本地头会把这类正常 docx 当成空文件。
 */
function openZip(buf: ArrayBuffer): ZipArchive | null {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const dec = new TextDecoder();
  const floor = Math.max(0, bytes.length - 22 - 0xffff);
  let end = -1;
  for (let i = bytes.length - 22; i >= floor; i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  let at = view.getUint32(end + 16, true);
  /* 超过 4 GB 的 ZIP64 简历不适合在浏览器内整份读入。 */
  if (count === 0xffff || centralSize === 0xffffffff || at === 0xffffffff || at + centralSize > end) return null;
  const entries = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compSize = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    if (compSize === 0xffffffff || localAt === 0xffffffff || at + 46 + nameLen > bytes.length) return null;
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    entries.set(name, { name, flags, method, compSize, localAt });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return { bytes, view, entries };
}

/** 只认 docx 会用到的两种存法：0 = 原样存，8 = deflate。 */
async function unzipEntry(zip: ZipArchive, want: string): Promise<Uint8Array | null> {
  const hit = zip.entries.get(want);
  if (!hit || hit.flags & 1 || hit.localAt + 30 > zip.bytes.length) return null;
  if (zip.view.getUint32(hit.localAt, true) !== 0x04034b50) return null;
  const nameLen = zip.view.getUint16(hit.localAt + 26, true);
  const extraLen = zip.view.getUint16(hit.localAt + 28, true);
  const start = hit.localAt + 30 + nameLen + extraLen;
  if (start + hit.compSize > zip.bytes.length) return null;
  const body = zip.bytes.subarray(start, start + hit.compSize);
  if (hit.method === 0) return body;
  if (hit.method !== 8) return null;
  const compressed = new ArrayBuffer(body.byteLength);
  new Uint8Array(compressed).set(body);
  const ds = new DecompressionStream("deflate-raw");
  const out = new Response(new Blob([compressed]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function wAttr(el: Element | null, name: string): string {
  return el?.getAttributeNS(W_NS, name) ?? el?.getAttribute(`w:${name}`) ?? "";
}

function direct(el: Element | null, name: string): Element | null {
  return el ? Array.from(el.children).find((child) => child.namespaceURI === W_NS && child.localName === name) ?? null : null;
}

function descendant(el: Element | null, name: string): Element | null {
  return el?.getElementsByTagNameNS(W_NS, name)[0] ?? null;
}

function parseXml(bytes: Uint8Array | null): XMLDocument | null {
  if (!bytes) return null;
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}

type NumRef = { numId: string; level: string };
type NumLevel = { format: string; text: string };

/** 样式里的 numPr 也要读；Word 常把列表编号只挂在 List Bullet 样式上。 */
function styleNumbering(doc: XMLDocument | null): Map<string, NumRef> {
  const out = new Map<string, NumRef>();
  if (!doc) return out;
  const defs = new Map<string, { own?: NumRef; based: string }>();
  for (const style of Array.from(doc.getElementsByTagNameNS(W_NS, "style"))) {
    const id = wAttr(style, "styleId");
    const numPr = descendant(direct(style, "pPr"), "numPr");
    const numId = wAttr(descendant(numPr, "numId"), "val");
    if (!id) continue;
    defs.set(id, {
      ...(numId && numId !== "0" ? { own: { numId, level: wAttr(descendant(numPr, "ilvl"), "val") || "0" } } : {}),
      based: wAttr(direct(style, "basedOn"), "val"),
    });
  }
  const resolve = (id: string, seen = new Set<string>()): NumRef | null => {
    if (!id || seen.has(id)) return null;
    const def = defs.get(id);
    if (!def) return null;
    if (def.own) return def.own;
    seen.add(id);
    return resolve(def.based, seen);
  };
  for (const id of defs.keys()) {
    const hit = resolve(id);
    if (hit) out.set(id, hit);
  }
  return out;
}

function numberingLevels(doc: XMLDocument | null): Map<string, NumLevel> {
  const out = new Map<string, NumLevel>();
  if (!doc) return out;
  const abstract = new Map<string, Map<string, NumLevel>>();
  for (const abs of Array.from(doc.getElementsByTagNameNS(W_NS, "abstractNum"))) {
    const levels = new Map<string, NumLevel>();
    for (const lvl of Array.from(abs.getElementsByTagNameNS(W_NS, "lvl"))) {
      levels.set(wAttr(lvl, "ilvl") || "0", {
        format: wAttr(descendant(lvl, "numFmt"), "val"),
        text: wAttr(descendant(lvl, "lvlText"), "val"),
      });
    }
    abstract.set(wAttr(abs, "abstractNumId"), levels);
  }
  for (const num of Array.from(doc.getElementsByTagNameNS(W_NS, "num"))) {
    const numId = wAttr(num, "numId");
    const absId = wAttr(descendant(num, "abstractNumId"), "val");
    for (const [level, spec] of abstract.get(absId) ?? []) out.set(`${numId}:${level}`, spec);
  }
  return out;
}

function paragraphNumbering(p: Element, styles: Map<string, NumRef>): NumRef | null {
  const pPr = direct(p, "pPr");
  const own = direct(pPr, "numPr");
  const ownId = wAttr(descendant(own, "numId"), "val");
  if (ownId && ownId !== "0") return { numId: ownId, level: wAttr(descendant(own, "ilvl"), "val") || "0" };
  return styles.get(wAttr(direct(pPr, "pStyle"), "val")) ?? null;
}

function listMark(ref: NumRef | null, levels: Map<string, NumLevel>): string {
  if (!ref) return "";
  const spec = levels.get(`${ref.numId}:${ref.level}`);
  if (spec?.format === "bullet") {
    const mark = spec.text.replace(/%\d+/g, "").trim();
    return `${!mark || /[\uE000-\uF8FF]/.test(mark) ? "•" : mark} `;
  }
  /* 自动编号仍然是一条列表项；用短横线保住这一层结构，避免短句被误认成小节标题。 */
  return "- ";
}

function paragraphHiddenByFallback(p: Element): boolean {
  for (let el = p.parentElement; el; el = el.parentElement) {
    if (el.localName === "Fallback" && el.parentElement?.localName === "AlternateContent") return true;
  }
  return false;
}

/** 只取可见文字：修订删除、域代码和隐藏 run 都不进入简历。 */
function paragraphText(p: Element): string {
  const out: string[] = [];
  const walk = (node: Node, root: boolean) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (!root && el.namespaceURI === W_NS && el.localName === "p") return;
    if (el.namespaceURI === W_NS) {
      if (["del", "delText", "instrText"].includes(el.localName)) return;
      if (el.localName === "r" && el.getElementsByTagNameNS(W_NS, "vanish").length) return;
      if (el.localName === "t") {
        out.push(el.textContent ?? "");
        return;
      }
      if (el.localName === "tab") {
        out.push("\t");
        return;
      }
      if (["br", "cr", "lastRenderedPageBreak"].includes(el.localName)) {
        out.push("\n");
        return;
      }
      if (el.localName === "noBreakHyphen") {
        out.push("-");
        return;
      }
      if (el.localName === "sym") {
        const code = Number.parseInt(wAttr(el, "char"), 16);
        if (Number.isFinite(code)) out.push(String.fromCodePoint(code));
        return;
      }
    }
    for (const child of Array.from(el.childNodes)) walk(child, false);
  };
  walk(p, true);
  return out.join("").replace(/[ \t]+\n/g, "\n").trim();
}

function partText(doc: XMLDocument, styles: Map<string, NumRef>, levels: Map<string, NumLevel>): string {
  const lines: string[] = [];
  for (const p of Array.from(doc.getElementsByTagNameNS(W_NS, "p"))) {
    if (paragraphHiddenByFallback(p)) continue;
    const text = paragraphText(p);
    if (!text) continue;
    const mark = listMark(paragraphNumbering(p, styles), levels);
    const chunks = text.split("\n");
    lines.push(mark + chunks[0], ...chunks.slice(1));
  }
  return lines.join("\n");
}

async function readDocx(f: File): Promise<string> {
  const zip = openZip(await f.arrayBuffer());
  if (!zip) return "";
  const [bodyBytes, styleBytes, numberBytes] = await Promise.all([
    unzipEntry(zip, "word/document.xml"),
    unzipEntry(zip, "word/styles.xml"),
    unzipEntry(zip, "word/numbering.xml"),
  ]);
  const body = parseXml(bodyBytes);
  if (!body) return "";
  const styles = styleNumbering(parseXml(styleBytes));
  const levels = numberingLevels(parseXml(numberBytes));
  /* 联系方式常被放进 Word 页眉；同一个页眉部件只读一次，不会按页重复。 */
  const headerNames = [...zip.entries.keys()].filter((name) => /^word\/header\d+\.xml$/i.test(name)).sort();
  const headers = await Promise.all(headerNames.map(async (name) => parseXml(await unzipEntry(zip, name))));
  return [...headers.filter((doc): doc is XMLDocument => !!doc).map((doc) => partText(doc, styles, levels)), partText(body, styles, levels)]
    .filter(Boolean)
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ---- 入口 ---------------------------------------------------------------- */

/**
 * 把一个文件读成简历正文。
 *
 * budgetMs 只给验收用：时限默认二十秒，验收里没法真等出一个二十秒的文件，
 * 不给这个口子的话，「读得太久」这条路就只能靠读代码确认，等于没有卡口。
 */
export async function readResumeFile(f: File, opts?: { budgetMs?: number }): Promise<ResumeRead> {
  /* 体积先看，这一步不花钱。太大就当场说，别先花十几秒把它读进内存再说 */
  if (f.size > MAX_MB * 1024 * 1024) return { ok: false, reason: "too-big", name: f.name };
  const deadline = Date.now() + (opts?.budgetMs ?? READ_SECS * 1000);
  /* 已经没时间了就别开工。真实场景里这一条命中的是「他连传了几份」：前几份把预算吃完，
     后面几份不必再各花二十秒才说读不完。 */
  if (Date.now() >= deadline) return { ok: false, reason: "too-slow", name: f.name };
  try {
    let text = "";
    if (isTxt(f)) text = await f.text();
    else if (isPdf(f)) text = await readPdf(f, deadline);
    else if (isDocx(f)) text = await readDocx(f);
    else return { ok: false, reason: "unsupported", name: f.name };
    /* 走到这里也可能已经超时了：Word 那条路是一整段解压加 XML 遍历，中间没有可插的
       检查点。读完再报「读得太久」听着别扭，但界面上要给的下一步和超时是同一件事。 */
    if (Date.now() > deadline) return { ok: false, reason: "too-slow", name: f.name };
    /* 扫描件 PDF 里一个字符都取不到——这时候要说清是「里面没有文字」，
       不能报「读盘失败」，两件事的下一步完全不同。 */
    text = normalizeResumeCharacters(sanitizeCloudText(text));
    if (!text.trim()) return { ok: false, reason: "empty", name: f.name };
    return { ok: true, text, name: f.name };
  } catch (e) {
    if (e instanceof TooBig) return { ok: false, reason: "too-big", name: f.name };
    if (e instanceof TooSlow) return { ok: false, reason: "too-slow", name: f.name };
    return { ok: false, reason: "failed", name: f.name };
  }
}

/** 读不了时给他看哪一句。三处入口共用，新增一种失败原因不必改三个地方 */
export function readFailKey(reason: Extract<ResumeRead, { ok: false }>["reason"], surface: "screen" | "chat"): string {
  const chat = surface === "chat";
  switch (reason) {
    case "empty":
      return chat ? "attach_empty" : "ob_r_empty";
    case "too-big":
      return chat ? "attach_too_big" : "ob_r_too_big";
    case "too-slow":
      return chat ? "attach_too_slow" : "ob_r_too_slow";
    case "unsupported":
      return chat ? "attach_not_text" : "ob_r_unsupported";
    default:
      return chat ? "attach_not_text" : "ob_r_read_failed";
  }
}

/** 上面那几句里要插的数，一处出。 */
export const readFailVars = { mb: MAX_MB, pages: MAX_PAGES, secs: READ_SECS };

/** 拖进来的东西里挑出第一个文件。拖的是纯文字（比如从别的网页选中拖过来）时返回 null。 */
export function fileFromDrop(e: DataTransfer | null): File | null {
  return e?.files?.[0] ?? null;
}
