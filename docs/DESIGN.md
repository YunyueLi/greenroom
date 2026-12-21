# Greenroom 视觉规范

Greenroom 的视觉基调是沉静、精密、有温度。工作台突出任务、材料与进度；官网通过编辑排版与双色版画建立品牌辨识度；实时界面优先保证余光可读与操作稳定。

产品边界见 [PRODUCT.md](PRODUCT.md)，前端实现见 [app-v2/README.md](../app-v2/README.md)，工程约束见 [AGENTS.md](../AGENTS.md)。

## 权威源与场景分工

**数值以代码为唯一事实源。** 通用颜色、字级、间距、圆角与层级由 [tokens.css](../app-v2/src/styles/tokens.css) 维护；[design-tokens.md](generated/design-tokens.md) 由 [sync-ui-tokens.mjs](../scripts/sync-ui-tokens.mjs) 自动生成。各专用表面的局部变量在各自渲染源内独立维护：

| 场景 | 视觉定位 | 实现源 |
| --- | --- | --- |
| 产品工作台 | 操作型界面，系统无衬线字体，支持浅色冷暖皮肤及深色主题 | [tokens.css](../app-v2/src/styles/tokens.css)、[primitives.css](../app-v2/src/styles/primitives.css)、[shell.css](../app-v2/src/styles/shell.css)、[screens.css](../app-v2/src/styles/screens.css) |
| 运营后台 | 异常处理与对账，沿用产品 token；采用信息轨、数据带、语义表格与审核主从布局 | [AdminCommercialization.tsx](../app-v2/src/screens/AdminCommercialization.tsx)、[admin-commercialization.css](../app-v2/src/styles/admin-commercialization.css) |
| 官网与公开页 | 编辑阅读与品牌表达，暖纸底色、衬线标题、朱红点缀与双色版画 | [landing.css](../app-v2/src/styles/landing.css)、[site-fonts.generated.css](../app-v2/src/styles/site-fonts.generated.css) |
| 简历纸面 | 可投递文档；字体、纸张、分页与行格式在预览与 PDF/DOCX 导出间严格一致 | [ResumeSheet.tsx](../app-v2/src/components/ResumeSheet.tsx)、[resume-fonts.ts](../app-v2/src/lib/resume-fonts.ts)、[resume-pdf-render.ts](../app-v2/src/lib/resume-pdf-render.ts) |
| 实时助手与第二屏 | 暗色半透明操作面，余光可读，突出当前问题、回答、监听状态与材料出处 | [live.css](../app-v2/src/styles/live.css)、[LiveOverlay.tsx](../app-v2/src/live/LiveOverlay.tsx)、[SecondDevice.tsx](../app-v2/src/live/SecondDevice.tsx) |
| 浏览器扩展 | 浏览器内紧凑工具，跟随系统浅深色，复用产品语义色 | [tokens.generated.css](../extension/tokens.generated.css)、[popup.css](../extension/popup.css)、[grant.css](../extension/grant.css)、[welcome.css](../extension/welcome.css) |
| 认证与通知邮件 | 暖纸底色、系统衬线栈、场景插画与单一核心任务，兼容主流邮件客户端 | [auth-templates.js](../worker/src/mail/auth-templates.js)、[commerce-notifications.js](../worker/src/commercialization/commerce-notifications.js) |

## 色彩

- 工作台使用 `--bg`、`--surface` 表达表面层级，`--ink` 表达文字层级，`--line` 表达边框。默认浅色纸面为 `cool`，`data-paper="warm"` 提供暖纸覆盖；主题支持浅色、深色与跟随系统（默认跟随系统），由 [app-context.tsx](../app-v2/src/components/shell/app-context.tsx) 挂载。
- 全局深色通过 `data-theme="dark"` 切换，采用实体深色表面；实时助手通过 `data-surface="live"` 独立限定，透明效果仅作用于背景层以保持文字和控件高对比度。
- `--signal` 用于填充、边界和状态点；绿色文字与图标使用 `--signal-text`，按钮反白文字使用 `--signal-ink`。蓝、琥珀、红、紫专用于语义状态，且始终搭配文字、图标或结构标识。
- `--ink-3` 用于可读元信息，`--ink-4` 仅用于装饰或禁用态；正文与占位文字维持 WCAG 2.1 AA 对比度。
- 官网 `.lp`、简历纸面与邮件各自维护专用色板，与工作台主题解耦。

## 字体与排版

- 工作台标题、导航、表单与正文使用 `--font-sans` 系统无衬线栈；命令、键帽与对齐数字使用 `--font-mono`（Geist Mono）。
- 中文及中英混排保持自然字距；中文行长以 `em` 或容器宽度控制。
- 官网使用 EB Garamond 与按需子集化的 `Site Serif SC`（生成与校验见 [scripts/README.md](../scripts/README.md)）。官网顶栏采用系统黑体与半透明暖纸，滚动后补充细边框，开启减少透明度偏好时切为实色背景。
- 官网功能油画卡采用 `--r-16` 圆角并随卡片裁切；方案选择卡采用直角，首页与价格页共用同一套方案选择与购买组件。
- 简历字体由文档语言与用户选择决定（Charter 与 XCharter 独立维护），保留专用字体资产、粗斜体映射和 PDF 嵌入。
- 认证邮件使用系统衬线栈与等宽验证码，在图片被拦截时文字品牌、任务与操作链接仍完整可读。

## 布局与层级

- 产品页面由应用壳承载位置导航，首行直接进入任务工具条。一级页面互为并列，子页展示上级链接与返回路径。
- `.page` 统一提供产品页横向留白，具体容器查询与窄屏/矮屏回退见 [layout.md](rules/layout.md)。
- 列表依靠对齐与细分隔组织，表单将校验提示和下一步动作就近放置。宽表格在自身容器内横向滚动，确保移动端和矮屏下主要操作可达。
- 简历工作室划分为内容、岗位适配、预览、交付四种模式；窄屏每次聚焦单个主任务，A4 画布仅在预览模式展示。
- 运营后台优先呈现待处理异常与关键指标，保留周期切换、刷新、更新时间与稳定深链；桌面端采用信息轨与审核主从布局，窄屏切换为分区选择与纵向详情。
- 内容层依靠留白、细边界和表面色差建立层次，仅下拉菜单、弹窗等浮层使用阴影与层级 token。
- 动效使用既有时间与缓动 token，遵循 `prefers-reduced-motion`；无脚本或减少动效时内容立即可见可用。

## 形状与资产

- 产品控件圆角取自 `--r-*`（基础按钮为 `--r-8`）；胶囊形用于标签、头像、圆形发送按钮以及官网/邮件主行动按钮。
- 图标复用 Lucide 图标库与经审核的随包公司徽标（`app-v2/public/logos/`）；未收录公司展示统一组织图标。岗位地图的工牌样式专属于知识详情页。

## 组件分工

| 职责 | 入口 |
| --- | --- |
| 基础按钮 | [ui/Button.tsx](../app-v2/src/components/ui/Button.tsx)（`Button`、`IconButton`，图标按钮须带可访问名称） |
| 基础反馈 | [ui/feedback.tsx](../app-v2/src/components/ui/feedback.tsx)（`EmptyState`、`Skeleton`、`ErrorNote`，文案与重试由调用方传入） |
| 业务组件与兼容导出 | [primitives.tsx](../app-v2/src/components/primitives.tsx)（阶段、公司、匹配度等业务组件，并 re-export 基础组件） |
| 通用控件规范 | [ui/README.md](../app-v2/src/components/ui/README.md)（字段、选择、分段控件、弹窗与交互状态） |
| 开发组件目录 | [ui.html](../app-v2/ui.html)（开发态预览与交互检查入口） |

- 交互控件覆盖默认、悬停、焦点、按压、禁用、忙碌与错误状态；键盘、焦点管理与弹层行为复用语义控件与 Radix 原语。
- AI 交互界面清晰呈现任务进度、依据来源、可核对的变更以及取消、恢复与确认入口。
- 认证邮件按任务类型选用对应插画（access、recovery、account、security），流程邮件提供单一主操作与备用文本链接，身份验证邮件突出验证码，安全通知清晰列出事实与安全指引。

## 校验方式

- `sync:ui-tokens --check` 校验 `tokens.css`、生成文档与扩展样式一致。
- `check:ui` 与 `check:ui:a11y` 执行组件交互与无障碍回归；改动共享组件或布局时同步核对真实业务页面、浅深色与冷暖皮肤、桌面与窄屏以及双语文案。
