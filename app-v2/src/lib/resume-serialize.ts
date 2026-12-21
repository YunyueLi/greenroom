/* ============================================================================
   结构化的简历稿子写回纯文本
   ----------------------------------------------------------------------------
   结构化编辑改的是 ResumeDoc，而工作区里的主档是纯文本（找岗位、抽经历、
   针对岗位改写读的都是它）。保存 = 把稿子按 parseResume 认得回来的格式写回去：

   · 姓名一行；联系方式合成一行，用全角空格隔开（parse 按它拆回几段）。
   · 小节标题独占一行（词表 + 短行两条信号都认它）。
   · 条目头固定写成「名称｜角色｜部门｜城市｜时间」，空格位也保留。
     结构由格位确认，不要求用户先填时间。
   · 要点行顶「- 」记号，parse 会剥掉。

   · 行格式（编号列表、缩进、对齐）也写在这一行里，写法见 resume-doc 的
     「行格式」一节：缩进两个空格一级、`1. ` 编号、`[c]`/`[r]` 对齐、
     `[+]` 不带记号。writeLineFmt 与 readLineFmt 严格互逆，所以带格式的稿子
     一样是「写出来再读回来还是它」。

   未填完的条目也必须在保存后恢复完整字段，不能退化成散行或上一条的要点。
   ============================================================================ */
import { olNumbers, writeLineFmt, type ResumeDoc } from "./resume-doc";
import { normalizeInlineSource } from "./resume-inline";

export function serializeResume(doc: ResumeDoc): string {
  const out: string[] = [];
  if (doc.name.trim()) out.push(doc.name.trim());
  const contacts = doc.contacts.map((c) => c.trim()).filter(Boolean);
  if (contacts.length) out.push(contacts.join("　"));
  for (const sec of doc.sections) {
    if (!sec.title.trim() && !sec.entries.length && !sec.loose.length) continue;
    out.push("");
    if (sec.title.trim()) {
      /* 普通富文本模块要保存“这是明确的小节边界”这一事实。标准 Markdown 二级标题
         对人可读、导出可用，parseResume 会去掉 `##`，所以纸面不会出现内部标记。 */
      out.push(sec.richText ? `## ${sec.title.trim()}` : sec.title.trim());
    }
    const looseNo = olNumbers(sec.loose, sec.looseFmt, "loose");
    sec.loose.forEach((l, i) => {
      const normalized = normalizeInlineSource(l);
      /* 通用富文本正文允许用户真的写“## …”。存储时只转义这一种会与模块边界
         冲突的行；解析会还原反斜杠，编辑器和纸面都只看到用户原文。 */
      const body = sec.richText && /^#{2,6}\s+/.test(normalized.trimStart())
        ? normalized.replace(/^(\s*)(?=#{2,6}\s+)/, "$1\\")
        : normalized;
      if (body.trim()) out.push(writeLineFmt(body, sec.looseFmt?.[i], "loose", looseNo[i]));
    });
    for (const e of sec.entries) {
      /* 五格是条目的明确边界。保留尾部空格位，让仅名称、仅角色或全空的新条目
         保存后仍有字段；日期含年份以外的文字时也不会被挪进描述。 */
      const cells = [e.head, e.role ?? "", e.dept ?? "", e.city ?? "", e.meta].map((x) => x.trim());
      const pad = e.sub ? "  " : "";
      out.push(pad + cells.join("｜"));
      const no = olNumbers(e.bullets, e.fmt, "bullet");
      e.bullets.forEach((b, i) => {
        const normalized = normalizeInlineSource(b);
        if (normalized.trim()) out.push(writeLineFmt(normalized, e.fmt?.[i], "bullet", no[i]));
      });
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** 短指纹：判断「译文对应的原文还是不是现在这份」。djb2，够用。 */
export function textHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
