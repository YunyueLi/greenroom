import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

/* 产品界面的正文走系统黑体，等宽元信息用 Geist Mono。这里不再额外下载实际不会
   命中的 Inter / JetBrains Mono；落地页与材料工作室的衬线字体按路由加载。 */
import "@fontsource-variable/geist-mono";
/* 材料工作室要排任意用户文本，衬线字体得覆盖全部汉字，那一套整包切片仍由 route-load
   跟着那一屏加载。指挥台全是系统黑体，不预先下载任何衬线声明。 */
/* 官网那几页的衬线字体：三支专用子集，声明进主样式包，于是它是 index.html 头里一条
   静态样式表，浏览器解析 HTML 时就能发现。以前这份声明躲在按路由加载的样式块里，
   要等主程序那一串包跑完才发出字体请求（线上实测第 2.5 秒才开始要，第 4.5 秒才收完，
   在那之前是系统宋体，收完一换就是肉眼看到的跳字）。文件本身由 index.html 的开机
   脚本按地址预取，见那里的注释。 */
import "./styles/site-fonts.generated.css";

import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/primitives.css";
import "./styles/shell.css";
import "./styles/screens.css";

import { App } from "./App";
import { LangProvider } from "./i18n";
import { CrashBoundary } from "./components/CrashScreen";
import { RouteScrollRestoration } from "./components/RouteScrollRestoration";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* 错误边界包在最外层：任何一屏抛错都换成能读懂的收场屏，不再是纯白页 */}
    <CrashBoundary>
      <LangProvider>
        <BrowserRouter>
          <RouteScrollRestoration />
          <App />
        </BrowserRouter>
      </LangProvider>
    </CrashBoundary>
  </React.StrictMode>
);
