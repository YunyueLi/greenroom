import { Component, type ReactNode } from "react";

/** 失败仅替换当前内容区，导航仍可用；父级以 location.key 重建边界。 */
export class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    const en = document.documentElement.lang.startsWith("en");
    return <div className="route-error" role="alert">
      <h2>{en ? "This page couldn't load" : "页面暂时无法加载"}</h2>
      <p>{en ? "Reload to try again. You can also open another page from the navigation." : "请重新加载后再试，也可以通过导航打开其他页面。"}</p>
      <button className="btn" onClick={() => window.location.reload()}>{en ? "Reload page" : "重新加载"}</button>
    </div>;
  }
}
