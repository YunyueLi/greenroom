/* ============================================================================
   界面上的「交给 Greenroom」一律走对话
   ----------------------------------------------------------------------------
   这些按钮（作战室的下一步、经历库的补强、起草逐字稿……）原来走的是另一条路：
   startJob 起一张任务卡，卡自己去调一次模型，出一段文字。用户点完看到一句
   「已交给 Greenroom」，打开右侧对话——里面什么都没有。他报的就是这个。

   问题不只是「看不见」。那条侧线上没有工具循环：不会去读工作台、不会把产物写回
   那条机会、没有逐步留痕、也没有撤销。同一件事在对话里做就全都有，因为对话那条
   路本来就是完整的（lib/agent.ts 的 toolRun）。

   所以这里只做一件事：把按钮变成「替他说了一句话」。之后发生的一切——决定调哪几件
   工具、逐条留痕、写回工作台、每一步带撤销——都由那条已经跑通的循环负责。
   Codex 的斜杠命令也是这么接的：命令只是把一句话塞进同一个会话，不另开一条通路。
   ============================================================================ */

import { ensureThread } from "../data/chat";
import { ask } from "./agent";

type T = (key: string, vars?: Record<string, string | number>) => string;

/**
 * 替他在当前这条对话里说一句话，并把助手栏打开。
 *
 * @param text 说给模型听的一句自然语言。写成他自己会说出口的样子——
 *             模型收到的和他手打的没有区别，工具选择也就不会因为入口不同而变。
 */
export function runInChat(text: string, ctx: { t: T; lang?: "zh" | "en"; openPanel: (b: boolean) => void }): void {
  const threadId = ensureThread();
  ctx.openPanel(true);
  void ask({ threadId, question: text, t: ctx.t, lang: ctx.lang });
}

/**
 * 界面上那些按钮发起的长活也走这条：`lib/runs.ts` 把它落成对话里的一轮，这里只负责
 * 把栏打开，让他看见那一轮。指挥台那一屏本身就是对话，不必开栏。
 */
export function openChatPanel(openPanel: (b: boolean) => void): void {
  ensureThread();
  openPanel(true);
}
