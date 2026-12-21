/*
 * 管线弹窗和对话助手共用同一个 JobSpec 执行器。
 *
 * 执行器的状态在 AppProvider 里（任务卡、活动条、取消和重试都在那里），而对话工具是
 * 普通模块，不能调 React hook。这个极小的桥只绑定已有执行器，不再实现一遍生成逻辑。
 */

import type { JobSpec } from "../data/types";
import type { RunPlacement } from "./runs";

type Starter = (spec: JobSpec, placement?: RunPlacement) => string;
let liveStarter: Starter | null = null;

export function bindJobStarter(starter: Starter): () => void {
  liveStarter = starter;
  return () => {
    if (liveStarter === starter) liveStarter = null;
  };
}

export function startImportedJob(spec: JobSpec, placement?: RunPlacement): string {
  if (!liveStarter) throw new Error("job runner unavailable");
  return liveStarter(spec, placement);
}
