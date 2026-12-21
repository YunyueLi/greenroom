/* ============================================================================
   崩了之后还能收场
   ----------------------------------------------------------------------------
   上线前查出来的第一件事：整个应用一处组件抛错，React 会把整棵树卸掉，用户看到
   一张纯白页面，什么提示都没有，也不知道该按什么。简历、经历、面试记录都还在本机
   存着，可他没法确认，只会以为数据丢了。

   所以这里做三件事：
   · 接住渲染期的错误（错误边界），换成一屏能读懂的说明 + 两个出口：重新载入、回首页。
   · 接住没人处理的 Promise 拒绝与运行期错误（window 上那两个事件），只写浏览器
     控制台供开发诊断；绝不把堆栈、文件名和第三方报文贴到产品界面。
   · 说明账号数据不会因本屏异常被删除，并给出重新载入与返回应用两个出口。

   不引第三方上报服务：这类工具会把出错时的页面内容一起带走，而这个产品里屏幕上
   就是简历和面试记录。要上报也得先有隐私说明和用户同意，那是另一件事。
   ============================================================================ */
import { Component, type ErrorInfo, type ReactNode } from "react";

const stamp = (kind: string, msg: string) => {
  console.error(`[greenroom:${kind}]`, msg);
};

if (typeof window !== "undefined") {
  window.addEventListener("error", (e) => stamp("error", `${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) =>
    stamp("promise", String((e.reason as Error)?.message ?? e.reason))
  );
}

interface State {
  err: Error | null;
  where: string;
}

export class CrashBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { err: null, where: "" };

  static getDerivedStateFromError(err: Error): Partial<State> {
    return { err };
  }

  componentDidCatch(err: Error, info: ErrorInfo) {
    /* 组件栈的第一行就够定位是哪一屏崩的，全栈太长且对用户没用 */
    const first = (info.componentStack ?? "").trim().split("\n")[0] ?? "";
    this.setState({ where: first.trim() });
    stamp("render", `${err.message} ${first.trim()}`);
  }

  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    /* 错误边界不能依赖 i18n（它自己也可能是出错源），但仍应尊重当前文档语言，
       不能把两种语言同时堆给用户。html lang 由应用启动时写入；缺失时默认中文。 */
    const english = typeof document !== "undefined" && document.documentElement.lang.toLowerCase().startsWith("en");
    const copy = english
      ? {
          title: "This page couldn't load",
          body: "Something went wrong on this page. Your resume and account data are safe. Reload the page, or return home if the issue continues.",
          reload: "Reload page",
          home: "Back to workspace",
        }
      : {
          title: "页面暂时无法加载",
          body: "当前页面遇到异常，你的简历和账号数据不会受到影响。请重新加载；如果问题仍然存在，可返回首页。",
          reload: "重新加载",
          home: "返回工作台",
        };
    return (
      <div className="crash">
        <div className="crash-box">
          <h1 className="crash-h">{copy.title}</h1>
          <p className="crash-p">{copy.body}</p>
          <div className="crash-acts">
            <button className="crash-btn is-primary" onClick={() => window.location.reload()}>
              {copy.reload}
            </button>
            <button className="crash-btn" onClick={() => (window.location.href = "/app")}>
              {copy.home}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
