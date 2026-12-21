/* 别人写的 markdown 文档，按它本来的样子排。
   ----------------------------------------------------------------------------
   和 Prose 的分工：Prose 排的是模型产出的正文，起草提示词只让它用 **加粗** 和分点，
   所以那边不需要解析器；这里排的是**用户自己带进来的文档**——V1 时代的逐轮复盘就是
   一份份 markdown，里面有标题、引用、行内代码、表格。那些记号照抄成纯文本，屏幕上
   就是一片 `##`、`|---|---|`（2026.08.16 老岗位迁移进来之后线上就是这样）。

   只认文档里真会出现的那几种，不做完整的 markdown：没有图片、嵌套列表、代码块。
   多出来的每一种都是要长期维护的表面，而这里的输入是已经写死在存档里的历史文档，
   不会长出新花样。 */

import React from "react";
import { segment, type Seg } from "../lib/inline-segment";
import { LinkChip } from "./LinkChip";

function render(segs: Seg[], key: string): React.ReactNode[] {
  return segs.map((s, i) => {
    const k = `${key}-${i}`;
    if (s.t === "text") return s.s;
    if (s.t === "code") return <code key={k}>{s.s}</code>;
    if (s.t === "bold") return <strong key={k}>{render(s.kids, k)}</strong>;
    return <LinkChip key={k} link={s.link} />;
  });
}

/**
 * 行内记号：**加粗**、`代码`、链接。Prose 也用这一份，三种规则不该有两种实现。
 *
 * 分词在 lib/inline-segment.ts，是纯函数——那一段边界最多（网址吃标点、代码里的
 * 网址、伪装地址），必须能不起浏览器单测，卡口见 scripts/check-linkify.mjs。
 *
 * incomplete：这一段正文还在流式长出来。贴着文末的半截网址先不认，否则
 * 「https://exa」会先闪成链接再变成别的。
 */
export function inline(text: string, key: string, incomplete = false): React.ReactNode[] {
  return render(segment(text, incomplete), key);
}

/** 一行表格拆成单元格。前后那两根竖线是边框，不是空列。 */
const cellsOf = (line: string): string[] =>
  line
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());
const isTableRow = (l: string): boolean => /^\s*\|.*\|\s*$/.test(l);
/** |---|:--:| 这种是给解析器看的对齐行，不是内容 */
const isTableRule = (l: string): boolean => /^\s*\|[\s:|-]+\|\s*$/.test(l);

export function Markdown({ text, className = "md" }: { text: string; className?: string }) {
  const lines = text.split("\n").filter((l) => l.trim());
  const out: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    /* 表格：连着的几行一起收，收完把游标推到最后一行 */
    if (isTableRow(line)) {
      const rows: string[] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        if (!isTableRule(lines[i])) rows.push(lines[i]);
        i++;
      }
      i--;
      const [head, ...rest] = rows.map(cellsOf);
      out.push(
        <div className="md-tablewrap" key={`t${i}`}>
          <table className="md-table">
            <thead>
              <tr>
                {head.map((c, n) => (
                  <th key={n}>{inline(c, `th${i}-${n}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rest.map((r, n) => (
                <tr key={n}>
                  {r.map((c, k) => (
                    <td key={k}>{inline(c, `td${i}-${n}-${k}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    /* 分隔线。文档里用它分节，排成一条线，不要显示成三个减号 */
    if (/^\s*[-*_]{3,}\s*$/.test(line)) {
      out.push(<hr className="md-rule" key={i} />);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      /* 文档里的一级标题已经当了卡片标题，正文里的层级整体降一级，
         免得正文第一行比卡片标题还大。 */
      const level = Math.min(heading[1].length + 1, 6);
      const H = `h${level}` as "h2";
      out.push(
        <H className={`md-h md-h${level}`} key={i}>
          {inline(heading[2], `h${i}`)}
        </H>
      );
      continue;
    }

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      out.push(
        <p className="md-quote" key={i}>
          {inline(quote[1], `q${i}`)}
        </p>
      );
      continue;
    }

    const bullet = line.match(/^\s*(?:[-*•]|\d+[.、)])\s+(.*)$/);
    out.push(
      <p className={`md-p${bullet ? " is-bullet" : ""}`} key={i}>
        {inline(bullet ? bullet[1] : line.trim(), `p${i}`)}
      </p>
    );
  }

  return <div className={className}>{out}</div>;
}
