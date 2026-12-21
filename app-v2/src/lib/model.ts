/**
 * 模型嘴上答应只输出 JSON，实际常常裹一层代码围栏、前面加句「好的，以下是」。
 * 这里按最宽的口子捞：先扒围栏，再从第一个 { 或 [ 起做括号配对取到匹配处，
 * 字符串内的括号不计数（JD 正文里带引号和大括号是常事）。
 */
export function extractJson(raw: string): string | null {
  let s = raw.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const start = s.search(/[[{]/);
  if (start < 0) return null;
  const open = s[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}
