/* ============================================================================
   界面上发起的长活，落进那条对话
   ----------------------------------------------------------------------------
   产品里只有一个地方讲「刚才发生了什么」，就是右边那条对话。按钮点出来的活和对话里
   说出来的活是同一类事，所以走同一条流水：同样的步骤树、同样的可撤销、同样一颗
   「停下」、同样能回头翻。Codex 的终端界面就是这么组织的——执行、补丁、计划、搜索、
   要人拍板的问题各是对话里的一种条目，没有哪一类活跑在对话之外的独立窗格里。

   这个文件只解决展示解决不了的那两件事：

     一、**同一件事只跑一个**。每个活动有一个幂等键（`parse:<机会id>`），键上已经有
         在跑的，再发起就把现有的那个还回去。作战室的「解析」实测过：切个页签再点
         一次，两个 jd.extract 同时在飞，各扣一次额度。按钮和对话工具用同一个键之后
         这条路就断了。
     二、**那颗按钮自己知道自己在跑**。状态活在组件外面（`useRun`），切页签、进别的屏
         回来它仍然是「解析中」，不会变回可点。过程本身在对话里，不在按钮上。

   取消复用对话那一套：活动的 AbortController 登记进 agent.ts 的 running 表，对话里
   那颗「停下」按下去就是真的中断。一件事只该有一个停止入口。

   不落盘。活动是「此刻正在发生」，页面一刷新执行环境就没了；要留痕的东西活动自己
   写回工作区（解析写 `generating` / `genError`），以及写进那条对话——对话是存下来的。
   ============================================================================ */

import { useCallback, useSyncExternalStore } from "react";
import {
  addLink,
  addMsg,
  addTurnStep,
  appendTurnText,
  finishTurn,
  ensureThread,
  getChat,
  msgText,
  newTurnId,
  patchRunningTurn,
  patchTurnStep,
  recordTurnOperation,
  recordTurnParentOperation,
  reconcileRunningTurn,
  type ChatLink,
  type ChatOperationKind,
} from "../data/chat";
import { registerTurn, stopTurn, timeoutTurn } from "./agent";
import { ApiError } from "./api";
import { errTag } from "./err-text";

export type RunKind = "parse" | "prep" | "apply" | "tailor" | "translate" | "extract" | "fit" | "search" | "mail";

export type RunPhase = "running" | "done" | "failed" | "canceled" | "interrupted";

export interface RunStep {
  label: string;
  state: "todo" | "active" | "done";
}

export interface Run {
  id: string;
  /** 幂等键。同一个键同一时刻只允许一个在跑 */
  key: string;
  kind: RunKind;
  title: string;
  oppId?: string;
  steps: RunStep[];
  phase: RunPhase;
  detail?: string;
  error?: unknown;
  startedAt: number;
  endedAt?: number;
  /** 它在对话里的哪一轮。按钮据此把人带过去看过程 */
  threadId?: string;
  msgId?: string;
  turnId?: string;
  /** 服务端计费父操作；取消必须对这一身份做 CAS，而不是只停本地转圈。 */
  operationId: string;
  /** 每一步在所属消息里的真实下标。挂到已有回复时，前面通常已有工具步骤。 */
  stepIndexes?: number[];
  /** true = 活动自己创建了一条消息；false = 挂在触发它的已有回复上。 */
  ownsMessage?: boolean;
}

export interface RunPlacement {
  threadId: string;
  msgId: string;
}

/** 交给活动本体的遥控器 */
export interface RunCtl {
  signal: AbortSignal;
  /** 本轮跨网络重试保持不变的父操作身份；不能在业务函数里另造随机 ID。 */
  operationId: string;
  /** 第 i 步开始了，之前的记为完成 */
  step: (i: number) => void;
  /** 改标题（抽取出真公司名之后回填这类） */
  retitle: (title: string) => void;
  /** 一次性交出去的写作任务可以把成品流进自己那条消息。挂载任务不会改主回复正文。 */
  append: (text: string) => void;
  /** 任务完成后把产物入口补在所属回复上。 */
  link: (link: ChatLink) => void;
  /** 异步任务每次提交业务副作用前重新核对本轮仍有执行权。 */
  commit: <R>(effect: () => R) => R;
}

export interface RunSpec {
  key: string;
  kind: RunKind;
  /** 对话里那一轮的正文：一句话说清正在做什么 */
  title: string;
  oppId?: string;
  steps: string[];
  /**
   * 从工具触发时挂到当前助手回复；界面按钮触发时省略，由运行时新建一条独立活动消息。
   * 同一个任务永远只有这一种可见投影。
   */
  placement?: RunPlacement;
  /** 跑完之后指向产物的入口，落在那一轮下面 */
  link?: ChatLink;
  /** retryRun 原位恢复时复用；首次启动由运行时从稳定 turn 身份生成。 */
  operationId?: string;
  /** 父操作类型用于刷新后重放结算；界面独立任务默认为 job。 */
  operationKind?: ChatOperationKind;
  /**
   * 工具挂载任务所属 Agent turn 的停止信号。界面独立任务不传；传入时父 turn
   * 一旦停止，会同步中断这次 run 自己的控制器，不能让后台 job 脱离父轮次继续写。
   */
  parentSignal?: AbortSignal;
  /**
   * 运行被中断时的同步收尾。它在发布 canceled/failed 前执行，且每个 run.id
   * 最多一次；用来清掉 generating 这类持久“执行中”投影，不是给迟到业务结果留后门。
   */
  onAbort?: () => void;
  /** 真正干活的那一段。返回的一句话作为收尾结果 */
  job: (ctl: RunCtl) => Promise<string | void>;
}

/* ---- 存储 ------------------------------------------------------------------- */

const runs = new Map<string, Run>();
const aborters = new Map<string, AbortController>();
const specs = new Map<string, RunSpec>();
const stopping = new Map<string, { runId: string; task: Promise<void> }>();
const subs = new Set<() => void>();

function notify() {
  for (const f of subs) f();
}

function subscribe(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

function patch(key: string, p: Partial<Run>, expectedId?: string): boolean {
  const cur = runs.get(key);
  if (!cur || (expectedId && cur.id !== expectedId)) return false;
  runs.set(key, { ...cur, ...p });
  notify();
  return true;
}

function currentRun(run: Run, phase?: RunPhase): Run | undefined {
  const current = runs.get(run.key);
  if (!current || current.id !== run.id || (phase && current.phase !== phase)) return undefined;
  return current;
}

/** 对话里那棵步骤树跟着走：走过的打勾，当前那一步转圈，后面的还没开始 */
function syncSteps(r: Run, i: number) {
  if (!currentRun(r, "running")) return;
  if (!r.threadId || !r.msgId) return;
  for (let j = 0; j < r.steps.length; j++) {
    if (!currentRun(r, "running")) return;
    const index = r.stepIndexes?.[j];
    if (index == null) continue;
    if (r.turnId) patchTurnStep(r.threadId, r.turnId, index, { state: j < i ? "done" : j === i ? "running" : "pending" });
  }
}

function messageExists(place: RunPlacement | undefined): place is RunPlacement {
  if (!place) return false;
  const msg = getChat().threads.find((thread) => thread.id === place.threadId)?.msgs.find((item) => item.id === place.msgId);
  return !!msg && msg.role === "assistant" && msg.state === "running" && !!msg.turnId;
}

function finishCanceled(r: Run) {
  if (!currentRun(r)) return;
  if (!r.threadId || !r.msgId) return;
  for (let step = 0; step < (r.stepIndexes?.length ?? 0); step++) {
    if (!currentRun(r)) return;
    const index = r.stepIndexes?.[step];
    if (index == null || r.steps[step]?.state === "done") continue;
    if (r.turnId) patchTurnStep(r.threadId, r.turnId, index, { state: "canceled" });
  }
  /* 消息终态由 stopTurn 的持久取消对账收口。这里只结束子步骤，不能在 Worker 与
     账务仍返回 202 时先把整轮写成 canceled。 */
}

/** 中断收尾只能由捕获到的 run.id 执行一次。 */
function settleAbortedRun(run: Run, spec: RunSpec): void {
  if (!currentRun(run, "running")) return;
  if (runAbortSettled.has(run.id)) return;
  runAbortSettled.add(run.id);
  try {
    spec.onAbort?.();
  } catch {
    /* 中断本身不能被本地清理失败卡住；持久轮次仍由 stopTurn 收口。 */
  }
}

const runAbortSettled = new Set<string>();

function isTimeoutReason(error: unknown): boolean {
  return (error instanceof ApiError && error.kind === "timeout")
    || (error instanceof Error && error.name === "TimeoutError");
}

/** 超时 signal 也可能遇到不理 abort 的 job；终态必须在 signal 发出时立即落下。 */
function finishTimedOut(run: Run, error: unknown): void {
  const current = currentRun(run, "running");
  if (!current) return;
  const at = Math.max(0, current.steps.findIndex((step) => step.state === "active"));
  const stepIndex = run.stepIndexes?.[at];
  if (stepIndex != null && run.threadId && run.turnId) {
    patchTurnStep(run.threadId, run.turnId, stepIndex, { state: "failed" });
  }
  patch(run.key, { phase: "failed", error, endedAt: Date.now() }, run.id);
}

/** 页面先停止执行并进入取消处理中；服务端与账务共同确认后才发布最终取消状态。 */
function reconcileStoppedRun(key: string, run: Run): Promise<void> {
  const existing = stopping.get(key);
  if (existing?.runId === run.id) return existing.task;
  const current = runs.get(key);
  if (current?.id !== run.id) return Promise.resolve();
  if (current.phase === "running") {
    const spec = specs.get(key);
    if (spec) settleAbortedRun(run, spec);
    patch(key, { phase: "canceled", endedAt: Date.now() }, run.id);
    finishCanceled(run);
  }
  /* 延到当前同步取消收尾之后再进 agent。stopTurn 会 abort 同一控制器，
     若在 stopping 登记前直接调用，abort 侦听器会重入这里再起一次对账。 */
  let task: Promise<void>;
  task = Promise.resolve().then(() => {
    if (run.threadId && run.turnId) stopTurn(run.threadId, run.turnId);
  }).finally(() => {
    if (stopping.get(key)?.task === task) stopping.delete(key);
  });
  stopping.set(key, { runId: run.id, task });
  return task;
}

/* ---- 对外 ------------------------------------------------------------------- */

/**
 * 发起一个活动。这个键上已经有在跑的，就把那一个还回来——**不重复起**。
 *
 * 返回现有活动而不是抛错或静默忽略，是因为调用方通常还想接着看它：从对话工具
 * 发起时，界面上那颗按钮要能认出「这件事已经在跑了」并跟着它显示。
 */
export function startRun(spec: RunSpec): Run {
  const existing = runs.get(spec.key);
  if (existing && existing.phase === "running") return existing;

  const ac = new AbortController();
  aborters.set(spec.key, ac);
  /* Codex 的 active cell 是原位追加、完成后归档，不会把同一执行再抄到全局横幅和新的
     历史项。工具触发的活动因此挂在触发它的回复；只有界面按钮发起、没有现成回复时，
     才自己创建一条按时间排序的活动消息。 */
  const placement = messageExists(spec.placement) ? spec.placement : undefined;
  const anchored = !!placement;
  const threadId = placement?.threadId ?? ensureThread();
  const anchoredMsg = placement
    ? getChat().threads.find((thread) => thread.id === threadId)?.msgs.find((msg) => msg.id === placement.msgId)
    : undefined;
  const turnId = anchoredMsg?.turnId || newTurnId();
  const operationId = spec.operationId || `run:${turnId}`;
  const operationKind = spec.operationKind || "job";
  /* 原样留一份并冻结稳定父身份。complete 响应丢失后点重试，会回放同一子操作和扣费，
     不会另造父操作再跑一遍。 */
  specs.set(spec.key, { ...spec, operationId });
  const msgId = placement
    ? placement.msgId
    : addMsg(threadId, {
        role: "assistant",
        text: spec.title,
        turnId,
        state: "running",
        steps: [],
        userOperationId: operationId,
        operationKind,
      });
  /* 非挂载任务没有外层 Agent 替它登记操作；把稳定父身份写进唯一消息投影，其他标签页
     才能在没有本地 AbortController 时取消真实服务端操作。 */
  if (!anchored) recordTurnOperation(threadId, turnId, operationId);
  if (!anchored) recordTurnParentOperation(threadId, turnId, operationId, operationKind);
  const stepIndexes: number[] = [];
  for (const [index, label] of spec.steps.entries()) {
    const stepIndex = addTurnStep(threadId, turnId, {
      id: `${turnId}:run:${spec.key}:${index + 1}`,
      callId: `${turnId}:run:${spec.key}:${index + 1}`,
      tool: spec.kind,
      label,
      state: index === 0 ? "running" : "pending",
      ...(anchored ? { runKey: spec.key } : {}),
    });
    if (stepIndex < 0) {
      aborters.delete(spec.key);
      finishTurn(threadId, turnId, "failed", { error: "run-step-registration" });
      throw new Error(`run step registration failed: ${spec.key}:${index + 1}`);
    }
    stepIndexes.push(stepIndex);
  }
  /* 挂载活动由外层 agent turn 管理停止控制器；覆盖它会让主回复失去停止入口。 */
  const unregister = anchored ? () => {} : registerTurn({ threadId, turnId, msgId, operationId }, ac);

  const run: Run = {
    /* 挂载任务失败重试可能复用同一 msgId；attempt 身份必须另外唯一。 */
    id: `${spec.key}#${newTurnId()}`,
    key: spec.key,
    kind: spec.kind,
    title: spec.title,
    oppId: spec.oppId,
    steps: spec.steps.map((label, i) => ({ label, state: i === 0 ? "active" : "todo" })),
    phase: "running",
    startedAt: Date.now(),
    threadId,
    msgId,
    turnId,
    operationId,
    stepIndexes,
    ownsMessage: !anchored,
  };
  runs.set(spec.key, run);
  notify();

  /* 对话里的停止直接经 agent.stopTurn abort，不会调 cancelRun。所以中断侦听
     必须就在运行所有者上，否则 JobSpec/parse 的 generating 会永久留着。 */
  ac.signal.addEventListener("abort", () => {
    settleAbortedRun(run, spec);
    if (isTimeoutReason(ac.signal.reason)) finishTimedOut(run, ac.signal.reason);
    else void reconcileStoppedRun(spec.key, run);
  }, { once: true });

  /* 挂载任务不能覆盖父 turn 在 agent.ts 登记的控制器，但必须继承它的停止。
     先订阅再复核 aborted，覆盖“订阅前刚好停止”的竞态；转发原 reason，保留
     用户取消与超时的区别。没有 parentSignal 的界面独立任务完全不走这条路。 */
  const relayParentAbort = () => {
    if (!ac.signal.aborted) {
      ac.abort(spec.parentSignal?.reason ?? new DOMException("parent turn stopped", "AbortError"));
    }
  };
  spec.parentSignal?.addEventListener("abort", relayParentAbort, { once: true });
  if (spec.parentSignal?.aborted) relayParentAbort();

  const deadline = setTimeout(() => {
    if (!currentRun(run, "running")) return;
    settleAbortedRun(run, spec);
    timeoutTurn(threadId, turnId, "turn");
    /* 挂载在 Agent 回复内的后台任务不登记为该 turn 的主控制器；仍须中断它自己的
       job signal，不能只把父回复收口后让副作用继续运行。 */
    if (!ac.signal.aborted) ac.abort(new DOMException("run deadline exceeded", "TimeoutError"));
  }, 900_000);

  const ctl: RunCtl = {
    signal: ac.signal,
    operationId,
    step: (i) => {
      if (ac.signal.aborted) return;
      const cur = currentRun(run, "running");
      if (!cur) return;
      if (!patch(spec.key, {
        steps: cur.steps.map((s, j) => ({ ...s, state: j < i ? "done" : j === i ? "active" : "todo" })),
      }, run.id)) return;
      syncSteps(cur, i);
    },
    retitle: (title) => {
      if (ac.signal.aborted) return;
      const cur = currentRun(run, "running");
      if (!cur || !patch(spec.key, { title }, run.id)) return;
      if (
        currentRun(run, "running")
        && cur.ownsMessage
        && cur.threadId
        && cur.msgId
        && msgText(cur.threadId, cur.msgId) === cur.title
      ) {
        if (cur.turnId) patchRunningTurn(cur.threadId, cur.turnId, { text: title });
      }
    },
    append: (text) => {
      if (ac.signal.aborted) return;
      const cur = currentRun(run, "running");
      if (cur?.ownsMessage && cur.threadId && cur.turnId) appendTurnText(cur.threadId, cur.turnId, text);
    },
    link: (link) => {
      if (ac.signal.aborted) return;
      const cur = currentRun(run, "running");
      if (cur?.threadId && cur.msgId) addLink(cur.threadId, cur.msgId, link);
    },
    commit: (effect) => {
      if (ac.signal.aborted) throw ac.signal.reason;
      const current = runs.get(spec.key);
      if (!current || current.id !== run.id || current.phase !== "running") {
        throw new DOMException("run is no longer executable", "ReconcileStop");
      }
      return effect();
    },
  };

  void (async () => {
    try {
      /* 应用级恢复器会继续核对旧取消；独立的本地任务不能被另一轮的网络对账全局
         阻塞。真正收费的 Agent 入口仍会在创建新父操作前等待旧预留收口。 */
      if (ac.signal.aborted) throw ac.signal.reason;
      const detail = await spec.job(ctl);
      /* 取消是他自己要的，不该在他撤掉之后又冒出一条「完成了」 */
      if (ac.signal.aborted) {
        if (isTimeoutReason(ac.signal.reason)) finishTimedOut(run, ac.signal.reason);
        else await reconcileStoppedRun(spec.key, run);
        return;
      }
      const current = currentRun(run, "running");
      if (!current) return;
      const steps = current.steps;
      steps.forEach((_, j) => {
        if (!currentRun(run, "running")) return;
        const index = run.stepIndexes?.[j];
        if (index == null) return;
        patchTurnStep(threadId, turnId, index, {
          state: "done",
          ...(j === steps.length - 1 && detail ? { detail } : {}),
        });
      });
      if (!patch(spec.key, {
        phase: "done",
        detail: detail || undefined,
        endedAt: Date.now(),
        steps: steps.map((s) => ({ ...s, state: "done" })),
      }, run.id)) return;
      if (currentRun(run)?.phase !== "done") return;
      if (spec.link) addLink(threadId, msgId, spec.link);
      const duration = Date.now() - run.startedAt;
      if (run.ownsMessage) {
        const written = msgText(threadId, msgId);
        finishTurn(threadId, turnId, "completed", { text: detail || written || spec.title, ms: duration });
      } else {
        /* 父回复完成后，runKey 子步骤仍通过自己的 CAS 原位收尾。 */
      }
    } catch (e) {
      if (!currentRun(run)) return;
      if (e instanceof ApiError && e.kind === "timeout" && !ac.signal.aborted) {
        timeoutTurn(threadId, turnId, e.timeoutPhase ?? "turn");
        /* 挂载任务不登记自己的控制器；父 turn 被终止后也要立即停止当前 job。 */
        ac.abort(new DOMException("run deadline exceeded", "TimeoutError"));
      }
      if (!currentRun(run)) return;
      const steps = currentRun(run)?.steps ?? [];
      const at = Math.max(0, steps.findIndex((s) => s.state === "active"));
      const stepIndex = run.stepIndexes?.[at];
      const timedOut = ac.signal.aborted && isTimeoutReason(ac.signal.reason);
      if (stepIndex != null) patchTurnStep(threadId, turnId, stepIndex, { state: ac.signal.aborted && !timedOut ? "canceled" : "failed" });
      if (ac.signal.aborted) {
        if (timedOut) {
          const timeoutError = e instanceof ApiError && e.kind === "timeout" ? e : ac.signal.reason;
          patch(spec.key, { phase: "failed", error: timeoutError, endedAt: Date.now() }, run.id);
          return;
        }
        await reconcileStoppedRun(spec.key, run);
        return;
      }
      if (!patch(spec.key, { phase: "failed", error: e, endedAt: Date.now() }, run.id)) return;
      if (currentRun(run)?.phase !== "failed") return;
      if (run.ownsMessage) {
        finishTurn(threadId, turnId, "failed", {
          error: errTag(e),
          ms: Date.now() - run.startedAt,
        });
      } else {
        /* 错误同样只写 runKey 子步骤，不回写已经归档的父回复。 */
      }
    } finally {
      clearTimeout(deadline);
      spec.parentSignal?.removeEventListener("abort", relayParentAbort);
      unregister();
      if (aborters.get(spec.key) === ac) aborters.delete(spec.key);
      runAbortSettled.delete(run.id);
    }
  })();

  return runs.get(spec.key)!;
}

/** 取消：真的把请求掐掉，不是只把界面上的转圈藏起来 */
export function cancelRun(key: string): void {
  const run = runs.get(key);
  if (run?.phase === "running") void reconcileStoppedRun(key, run);
  const controller = aborters.get(key);
  if (run?.phase === "running" && controller) controller.abort(new DOMException("reconciling server stop", "ReconcileStop"));
  if (aborters.get(key) === controller) aborters.delete(key);
}

/**
 * 等一个活动跑完。给对话工具用：工具要拿到结局才能说话，而这一次运行可能是按钮
 * 先起的（同一个键，工具跟着看，不另起一次）。
 *
 * 已经结束的直接回。取消和失败都按拒绝处理——工具那边要照实说没跑成。
 */
export function awaitRun(key: string): Promise<Run> {
  const cur = runs.get(key);
  if (cur && cur.phase !== "running") return finish(cur);
  return new Promise<Run>((resolve, reject) => {
    const off = subscribe(() => {
      const r = runs.get(key);
      /* 键被撤掉了也要收场，否则这个 Promise 永远吊着 */
      if (!r) {
        off();
        reject(new Error("canceled"));
        return;
      }
      if (r.phase === "running") return;
      off();
      finish(r).then(resolve, reject);
    });
  });
  function finish(r: Run): Promise<Run> {
    if (r.phase === "done") return Promise.resolve(r);
    return Promise.reject(r.error ?? new Error(r.phase));
  }
}

/** 失败的那一条上点「再试一次」：同一个活动原样重跑 */
export function retryRun(key: string): Run | null {
  const spec = specs.get(key);
  if (!spec) return null;
  const prior = runs.get(key);
  runs.delete(key);
  notify();
  /* 已确认 canceled 的操作永远不能复活；用户再次点击是新的业务动作。failed 或
     interrupted 则复用旧身份，让服务端回放已提交结果或递增失败 attempt。 */
  /* retry 是用户此刻新发起的本地生命周期，不能继续绑在已经归档或超时的旧父 turn
     signal 上；否则旧 signal 已是 aborted 时，新 attempt 会一启动就再次被掐掉。 */
  const retrySpec = { ...spec, parentSignal: undefined };
  return startRun(prior?.phase === "canceled"
    ? { ...retrySpec, operationId: undefined }
    : retrySpec);
}

/** 外部驱动的活动（任务卡那条路）用它推进步骤 */
export function stepRun(key: string, i: number): void {
  const cur = runs.get(key);
  if (!cur) return;
  patch(key, { steps: cur.steps.map((s, j) => ({ ...s, state: j < i ? "done" : j === i ? "active" : "todo" })) });
  syncSteps(cur, i);
}

export function getRun(key: string): Run | undefined {
  return runs.get(key);
}

/** 这个键上此刻有没有活的运行 */
export function isRunning(key: string): boolean {
  return runs.get(key)?.phase === "running";
}

/** 这一次运行在对话里的位置。按钮据此把人带过去看过程 */
export function runThread(key: string): { threadId: string; msgId: string } | null {
  const r = runs.get(key);
  return r?.threadId && r.msgId ? { threadId: r.threadId, msgId: r.msgId } : null;
}

/** 线程被清掉之后，已经结束的运行就没有归属了，清掉它们。还在跑的留着挡重复发起。 */
export function pruneRuns(): void {
  const live = new Set(getChat().threads.map((th) => th.id));
  let hit = false;
  for (const [k, r] of runs) {
    if (r.phase !== "running" && r.threadId && !live.has(r.threadId)) {
      runs.delete(k);
      hit = true;
    }
  }
  if (hit) notify();
}

/* ---- React ------------------------------------------------------------------ */

/**
 * 盯住一个键。传 null 表示不盯（Hook 不能条件调用，所以用 null 而不是不调）。
 *
 * getSnapshot 必须返回稳定引用：Map 里存的就是那个对象，只要没 patch 过就是同一个，
 * 满足要求。
 */
export function useRun(key: string | null): Run | undefined {
  const get = useCallback(() => (key ? runs.get(key) : undefined), [key]);
  return useSyncExternalStore(subscribe, get, get);
}
