/* ============================================================================
   这一轮附上来的文件
   ----------------------------------------------------------------------------
   单独一个模块，不放在 agent.ts 里：工具那一侧要读它，而 agent.ts 本来就引着
   agent-tools.ts，反向再引一次就成了循环依赖。

   三条取舍：

   · 当前执行以这份内存索引读取。文本附件的完整正文同时跟随已登录账号的对话存档，
     供刷新、补额和失败重试恢复；图片原图仍不落盘，只保存轻量预览。
   · 但必须跨轮留着。只活一轮的话，他第一句传简历问「我这份怎么样」、第二句说
     「按这份帮我改改开头」，第二句时模型连他传过文件都不知道。
   · 存全文，不存截断版。模型上下文由统一检查点预算管理，save_resume 读取原文，
     不让模型复述附件后再存档。
   ============================================================================ */

import type { ChatThread } from "../data/chat";

export interface Attachment {
  name: string;
  text: string;
  /** 图片附件的 data URL。有它就说明这一条是图，正文要靠读图那件工具去换 */
  image?: string;
  /** 对话记录使用的轻量预览。原图不落盘，这一份可以随消息保留。 */
  preview?: string;
}

/** 一条线程留几份。再多没有意义，内存也不该无上限涨 */
const KEEP = 6;

const byThread = new Map<string, Attachment[]>();

/** 这一轮附上来的文件记进去。同名的算同一份，用新的顶掉旧的 */
export function rememberFiles(threadId: string, files: Attachment[]) {
  if (!files.length) return;
  const prev = byThread.get(threadId) ?? [];
  const kept = prev.filter((x) => !files.some((f) => f.name === x.name));
  byThread.set(threadId, [...files, ...kept].slice(0, KEEP));
}

/** Rebuild the tool's file index from the existing transcript after a page restart. */
export function rememberThreadFiles(thread: Pick<ChatThread, "id" | "msgs">) {
  for (const msg of thread.msgs) {
    if (msg.role !== "user") continue;
    const files = (msg.files ?? []).flatMap(file =>
      typeof file !== "string" && typeof file.text === "string"
        ? [{ name: file.name, text: file.text }] : []);
    rememberFiles(thread.id, files);
  }
}

/** 这条线程上最近附过的文件，最新的在前 */
export function recentFiles(threadId: string): Attachment[] {
  return byThread.get(threadId) ?? [];
}

/** 这条线程上最近附过的图，最新的在前 */
export function recentImages(threadId: string): Attachment[] {
  return recentFiles(threadId).filter((f) => !!f.image);
}

/**
 * 按名字挑一份。模型给的名字可能不全（少了扩展名、只记得公司名那一段），
 * 所以全等找不到就退一步做包含匹配。什么都不给就取最新的那份。
 */
export function pickFile(threadId: string, want: string): Attachment | undefined {
  const files = recentFiles(threadId);
  if (!want) return files[0];
  const q = want.trim().toLowerCase();
  return files.find((f) => f.name.toLowerCase() === q) ?? files.find((f) => f.name.toLowerCase().includes(q));
}

/** 退出登录时连同对话一起清掉：附件正文和对话正文是同一档私密程度 */
export function clearFiles() {
  byThread.clear();
}
