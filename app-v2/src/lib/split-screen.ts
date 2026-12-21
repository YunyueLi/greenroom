import { createElement, type ComponentType, type ReactElement } from "react";

export interface Screen {
  (): ReactElement;
  preload: () => Promise<void>;
}

/** 缓存成功和失败。拒绝后必须抛错误，否则 Suspense 会不断等待新的拒绝 Promise。 */
export function splitScreen<M>(load: () => Promise<M>, pick: (m: M) => ComponentType): Screen {
  let Ready: ComponentType | null = null;
  let pending: Promise<void> | null = null;
  let failed = false;
  let failure: unknown;
  const preload = () => {
    pending ??= Promise.resolve().then(load).then((m) => {
      Ready = pick(m);
    }).catch((error: unknown) => {
      failed = true;
      failure = error;
      throw error;
    });
    return pending;
  };
  const Comp: Screen = () => {
    if (failed) throw failure;
    if (!Ready) throw preload();
    return createElement(Ready);
  };
  Comp.preload = preload;
  return Comp;
}
