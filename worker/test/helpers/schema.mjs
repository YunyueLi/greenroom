/** 把多行 SQL 拆成单条语句。CREATE TRIGGER 的 BEGIN/END 内部也有分号，
 * 不能再用简单 split(';')，否则会把触发器截成 incomplete input。 */
export function statements(sql) {
  const clean = sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");
  const out = [];
  let buf = "";
  let inTrigger = false;
  for (const line of clean.split("\n")) {
    if (!buf.trim() && /^\s*CREATE\s+TRIGGER\b/i.test(line)) inTrigger = true;
    buf += line + "\n";
    if (inTrigger) {
      if (/^\s*END\s*;\s*$/i.test(line)) {
        out.push(buf.trim().replace(/;\s*$/, ""));
        buf = "";
        inTrigger = false;
      }
      continue;
    }
    let i;
    while ((i = buf.indexOf(";")) >= 0) {
      const stmt = buf.slice(0, i).trim();
      if (stmt) out.push(stmt);
      buf = buf.slice(i + 1);
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

