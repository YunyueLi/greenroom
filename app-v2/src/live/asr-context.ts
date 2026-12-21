export interface AsrHintPack {
  vocabulary: string[];
  context: string;
}

const MAX_TERMS = 64;
const MAX_CONTEXT = 400;
const STOP = new Set([
  "about", "after", "also", "and", "are", "built", "company", "created", "designed", "developed",
  "experience", "for", "from", "have", "improved", "increased", "into", "job", "launched", "led",
  "managed", "more", "product", "project", "reduced", "responsible", "role", "team", "that", "the",
  "their", "this", "use", "using", "with", "work", "worked",
]);

function cleanTerm(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/^[\s,.;:!?，。；：！？、()\[\]{}<>《》“”‘’"']+|[\s,.;:!?，。；：！？、()\[\]{}<>《》“”‘’"']+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
}

/**
 * 从已经会发给提词模型的材料里只抽取短专有名词，不把整份简历复制给转写供应商。
 * 英文驼峰、缩写、带数字/连字符的产品名最容易被通用 ASR 写坏，也是热词收益最大的
 * 一类；公司、岗位与姓名由 caller 作为 priority 先放在 sources 前部。
 */
export function buildAsrHints(sources: Array<string | null | undefined>): AsrHintPack {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const term = cleanTerm(raw);
    const key = term.toLocaleLowerCase();
    if (term.length < 2 || term.length > 48 || STOP.has(key) || seen.has(key)) return;
    seen.add(key);
    out.push(term);
  };

  sources.forEach((source, sourceIndex) => {
    const text = String(source || "").trim();
    if (!text || out.length >= MAX_TERMS) return;
    /* 前四项是姓名、公司、岗位、轮次等结构化短字段，整项优先保留。 */
    if (sourceIndex < 4 && text.length <= 48) add(text);

    for (const match of text.matchAll(/\b[A-Za-z][A-Za-z0-9+#]*(?:[./-][A-Za-z0-9+#]+)*\b/g)) {
      const term = match[0];
      const looksNamed = /[A-Z]/.test(term.slice(1)) || /^[A-Z0-9+#.-]{2,}$/.test(term) ||
        /^[A-Z][a-z]{3,}$/.test(term) || /\d|[+#./-]/.test(term);
      if (looksNamed) add(term);
      if (out.length >= MAX_TERMS) break;
    }
  });

  const vocabulary = out.slice(0, MAX_TERMS);
  const prefix = "面试中可能出现的姓名、公司、产品和技术名：";
  const context = vocabulary.length ? (prefix + vocabulary.join("、")).slice(0, MAX_CONTEXT) : "";
  return { vocabulary, context };
}
