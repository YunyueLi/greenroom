export type CueKind = "none" | "res" | "cmd";

/** 浮层现在开在哪一级：类别列表，或某一类里的实例列表 */
export interface CueState {
  kind: CueKind;
  /** 已经选定的类别（第二级） */
  type?: ResType;
}

export type ResType = "opp" | "story" | "role";

/**
 * 把光标前最后一个 @ 之后的字取出来当筛选词。
 * 返回 null 表示光标前没有正在写的引用。
 */
export function cueQuery(
  val: string,
  caret: number,
): { at: number; q: string } | null {
  const head = val.slice(0, caret);
  const at = head.lastIndexOf("@");
  if (at < 0) return null;
  /* @ 前面必须是行首或空白，否则邮箱地址里的 @ 也会把浮层顶出来 */
  if (at > 0 && !/\s/.test(head[at - 1])) return null;
  const q = head.slice(at + 1);
  /* 引用词里不会有空格或换行——一打空格就当他放弃了 */
  if (/[\s\n]/.test(q)) return null;
  return { at, q };
}
