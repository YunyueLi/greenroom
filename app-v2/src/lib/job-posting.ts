/** Display-only structure. Never write the formatted text back to the opportunity. */
export type PostingBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: { marker: string; text: string }[] };

const SECTION = "团队使命|团队介绍|关于我们|职位描述|岗位描述|招聘方向|工作职责|岗位职责|职位职责|任职要求|岗位要求|职位要求|核心要求|基本要求|优先条件|加分项|薪资福利|工作地点|面向对象|相关岗位|你可能有兴趣的职位";
const LINE_HEADING = new RegExp(`^(?:${SECTION}|Responsibilities|Qualifications|Requirements|About us|Benefits)[:：]?$`, "i");

export function formatJobPosting(raw: string): { blocks: PostingBlock[]; hasPageHeader: boolean } {
  let text = raw.replace(/\r\n?/g, "\n").trim();
  // Only set aside a recognizable recruitment-site header before an explicit body label.
  // Unknown introductions remain visible; copy and edit always include everything.
  const bodyStart = /(?:职位描述|岗位描述)/.exec(text);
  const prefix = bodyStart ? text.slice(0, bodyStart.index) : "";
  const hasPageHeader = !!bodyStart && bodyStart.index < 1000
    && /职位列表/.test(prefix) && /(?:首页|申请职位|职位详情)/.test(prefix);
  if (hasPageHeader) text = text.slice(bodyStart!.index + bodyStart![0].length).replace(/^\s*[:：]?\s*/, "");

  // Bracketed section labels survive even when copying a web page loses all line breaks.
  text = text.replace(new RegExp(`(【(?:${SECTION})】)`, "g"), "\n$1\n");
  // A numbered item starts a line or follows sentence punctuation. Do not split versions,
  // salaries, years of experience, or incidental numbers in the middle of a sentence.
  text = text.replace(/([。；;！!?？])\s*(?=\d{1,2}[.、．)]\s*[^\d\s])/g, "$1\n");
  // Recover unbracketed section labels when the next token is a numbered list,
  // or the label follows a complete sentence. Ordinary prose stays untouched.
  text = text.replace(new RegExp(`(${SECTION})[:：]?(?=\\s*(?:[1-9][.、．)]|[（(][1-9][）)]))`, "g"), "\n$1\n");
  text = text.replace(new RegExp(`(^|[。；;！!?？]\\s*)(${SECTION})[:：]?`, "gm"), "$1\n$2\n");
  // Recruitment-site recommendations follow an application CTA, not the last requirement.
  text = text.replace(/(投递简历|申请职位|立即申请)\s*(相关岗位|你可能有兴趣的职位)/g, "$1\n$2\n");
  const blocks: PostingBlock[] = [];
  for (const sourceLine of text.split(/\n+/)) {
    const line = sourceLine.trim();
    if (!line) continue;
    const markdownHeading = /^(?:#{1,6}\s+(.+)|\*\*([^*]+)\*\*[:：]?)$/.exec(line);
    const bracketHeading = new RegExp(`^【(${SECTION})】$`).exec(line);
    if (markdownHeading || bracketHeading || LINE_HEADING.test(line)) {
      blocks.push({ kind: "heading", text: markdownHeading?.[1] ?? markdownHeading?.[2] ?? bracketHeading?.[1] ?? line.replace(/[:：]$/, "") });
      continue;
    }
    const item = /^(\d{1,2}[.、．)]|[（(]\d{1,2}[）)]|[-*•·])(?:\s+(.+)|([^\d\s].*))$/.exec(line);
    if (item) {
      const previous = blocks.at(-1);
      const entry = { marker: item[1], text: item[2] ?? item[3] };
      if (previous?.kind === "list") previous.items.push(entry);
      else blocks.push({ kind: "list", items: [entry] });
    } else {
      // A collapsed paragraph can run for several screens on a phone. Add paragraph
      // spacing only at complete Chinese sentence boundaries; never summarize its words.
      const sentences = line.length > 260 ? line.match(/[^。！？]*[。！？]+|[^。！？]+$/g) ?? [line] : [line];
      let paragraph = "";
      for (const sentence of sentences) {
        paragraph += sentence;
        if (paragraph.length >= 160) {
          blocks.push({ kind: "paragraph", text: paragraph });
          paragraph = "";
        }
      }
      if (paragraph) blocks.push({ kind: "paragraph", text: paragraph });
    }
  }
  return { blocks, hasPageHeader };
}
