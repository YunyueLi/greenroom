/* 模型看得见内部工具名，用户不该看见。提示词管“尽量不说”，这一层管“绝不上屏”。 */

function escaped(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 把已知内部工具标识替换成自然的用户文案。 */
export function redactToolNames(text: string, names: string[], replacement: string): string {
  const choices = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length).map(escaped);
  if (!choices.length || !text) return text;
  const re = new RegExp(`(^|[^A-Za-z0-9_\`])\`?(?:${choices.join("|")})\`?(?![A-Za-z0-9_])`, "g");
  return text.replace(re, (_all, prefix: string) => `${prefix}${replacement}`);
}

/**
 * 流式文本可能把 `create_opportunity` 切成两个 delta。保留末尾那个尚未结束的
 * ASCII 标识符，等下一块到了再决定是否替换，避免界面先闪过半个内部名。
 */
export function toolNameStreamRedactor(
  names: string[],
  replacement: string,
  emit: (safeText: string) => void,
): { push: (piece: string) => void; flush: () => void } {
  let pending = "";
  const send = (value: string) => {
    const safe = redactToolNames(value, names, replacement);
    if (safe) emit(safe);
  };
  return {
    push(piece: string) {
      pending += piece;
      const tail = pending.match(/[A-Za-z0-9_]+$/)?.[0] ?? "";
      let cut = pending.length - tail.length;
      /* 开口反引号一起留下，命中后才能连着样式一起去掉。 */
      if (tail && cut > 0 && pending[cut - 1] === "`") cut--;
      if (cut <= 0) return;
      send(pending.slice(0, cut));
      pending = pending.slice(cut);
    },
    flush() {
      send(pending);
      pending = "";
    },
  };
}
