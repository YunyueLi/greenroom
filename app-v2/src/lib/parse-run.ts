/* ============================================================================
   解析一条招聘信息：全站唯一的那一个入口
   ----------------------------------------------------------------------------
   「抽要求、逐条比简历、出调研和预测题」这件事，界面上有四个地方发起得了：作战室
   的下一步按钮、五个页签各自的空态按钮、生成失败后的重试、以及对话里说一句「重新
   评估网易那条」。原来这四处各写各的：三处直连 `generate()`，各自拿一个组件内的
   `useState` 当进行中的标志；对话那一处又是另一段。于是同一条机会可以同时跑好几次，
   而界面上一次都显示不出来。

   现在四处都调这里，共用 `parse:<机会id>` 这一个键。键上有在跑的就把那一次还回去，
   不再起第二次。

   留痕分两层，缺一不可：
     · 活动层（lib/runs.ts）——此刻跑到哪一步、能不能取消。活在内存里，页面一刷新
       就该没有。
     · 机会本身——`generating` 表示正在跑，`genError` 记下砸了的原因。这两个字段是
       存下来的，所以刷新之后界面还知道「上次那一次没成」，`GenStatus` 据此就地
       给一颗重试。原来这条路两个字段都不写，刷新之后什么痕迹都不剩，看着就像
       从来没点过。
   ============================================================================ */

import { startRun, getRun, isRunning, type Run, type RunPlacement } from "./runs";
import { openChatPanel } from "./run-in-chat";
import { generate, applyGenerated } from "./generate";
import { currentResumeArtifact, resumeDigest, updateOpportunity, companyMark, getWorkspace } from "../data/store";
import type { Opportunity } from "../data/types";
import { errTag } from "./err-text";
import {
  beginHostedUserOperation,
  completeHostedUserOperation,
  createHostedOperation,
  type HostedOperationRef,
} from "./api";

type T = (key: string, vars?: Record<string, string | number>) => string;

export function parseKey(oppId: string): string {
  return `parse:${oppId}`;
}

/** 这条机会此刻正在解析吗。按钮、空态、页签角标都读它 */
export function isParsing(oppId: string): boolean {
  return isRunning(parseKey(oppId));
}

export function parseRun(oppId: string): Run | undefined {
  return getRun(parseKey(oppId));
}

/**
 * 解析（或重新评估）这条机会。
 *
 * @returns 这一次的活动；已经在跑就是原来那一个。没有招聘信息原文时返回 null——
 *          那种情况没有东西可解析，由调用方说明缺什么，而不是起一个必然失败的活动。
 */
export function startParse(
  o: Opportunity,
  t: T,
  openPanel?: (b: boolean) => void,
  placement?: RunPlacement,
  suppliedOperation?: HostedOperationRef,
  parentSignal?: AbortSignal,
): Run | null {
  if (!o.jd.trim()) return null;

  const key = parseKey(o.id);
  const existing = getRun(key);
  if (existing?.phase === "running") return existing;

  const who = [o.company, o.role].filter(Boolean).join(" — ") || t("nav_opportunity");
  /* 过程在对话里，那就得让他看见对话。指挥台那一屏本身就是对话，不必开栏。 */
  if (openPanel) openChatPanel(openPanel);

  /* 进行中的记号先写下去，再起活动：管线那一列、页头的 GenStatus、别的屏上这条
     机会的卡片，全都靠它显示「正在跑」。只把状态放在活动里的话，没打开这条机会
     的地方仍然一无所知。 */
  updateOpportunity(o.id, { generating: true, genError: undefined });

  return startRun({
    key,
    kind: "parse",
    title: t("run_parse_title", { who }),
    oppId: o.id,
    steps: [t("run_parse_s1"), t("run_parse_s2")],
    placement,
    parentSignal,
    operationId: suppliedOperation?.userOperationId,
    link: { kind: "opp", id: o.id, label: o.company || o.role, sub: o.company ? o.role : undefined },
    /* 停止的同一个同步动作内清掉持久运行标记。不放在 job catch 里：旧
       attempt 的 Promise 可能在新 attempt 已启动后才拒绝，那时再写 false 会盖掉新运行。 */
    onAbort: () => updateOpportunity(o.id, { generating: false }),
    job: async (ctl) => {
      const artifact = currentResumeArtifact();
      const input = {
        jd: o.jd,
        resume: resumeDigest(),
        resumeArtifactId: artifact?.artifactId ?? null,
        company: o.company,
        role: o.role,
        url: o.url,
        notes: o.note,
      };
      const operation = suppliedOperation ?? createHostedOperation(`parse:${o.id}`, {
        operationId: ctl.operationId,
        userOperationId: ctl.operationId,
      });
      try {
        if (!suppliedOperation) await beginHostedUserOperation(operation, "jd", undefined, ctl.signal);
        const g = await generate(
          input,
          (step, partial) => {
            if (step !== "judge" || !partial) return;
            ctl.step(1);
            /* 抽取这一步几秒就回来了，公司名、岗位名、地点、薪资先铺上去，让他看见
               进展。generate.ts 的注释一开始就承诺了这件事，而三个调用处全把这个
               回调传成了空函数，等于承诺作废——人对着一颗灰按钮干等几分钟。
               只往空处填：他自己写过的公司名和岗位名不许被模型的抽取结果盖掉。 */
            const patch: Partial<Opportunity> = {};
            if (!o.company.trim() && partial.company?.trim()) {
              patch.company = partial.company.trim();
              Object.assign(patch, companyMark(patch.company));
            }
            if (!o.role.trim() && partial.role?.trim()) patch.role = partial.role.trim();
            if (!o.location.trim() && partial.location?.trim()) patch.location = partial.location.trim();
            if (!o.comp.trim() && partial.comp?.trim()) patch.comp = partial.comp.trim();
            if (!o.tags.length && partial.tags?.length) patch.tags = partial.tags;
            if (Object.keys(patch).length) ctl.commit(() => updateOpportunity(o.id, patch));
            const named = [patch.company ?? o.company, patch.role ?? o.role].filter(Boolean).join(" — ");
            if (named) ctl.retitle(t("run_parse_title", { who: named }));
          },
          ctl.signal,
          operation,
        );
        if (!suppliedOperation) await completeHostedUserOperation(operation, ctl.signal);
        ctl.commit(() => applyGenerated(o.id, g, input));
        const after = getWorkspace().opportunities.find((x) => x.id === o.id);
        const gaps = (after?.requirements ?? []).filter((r) => r.status === "gap").length;
        return t("run_parse_done", { fit: after?.fit ?? g.fit, n: after?.requirements.length ?? 0, gap: gaps });
      } catch (e) {
        /* 取消是他按的，机会上不该留一条「失败」——把转圈的记号摘掉就行 */
        if (ctl.signal.aborted) {
          throw e;
        }
        ctl.commit(() => updateOpportunity(o.id, {
          generating: false,
          genError: errTag(e),
        }));
        throw e;
      }
    },
  });
}
