# Greenroom Web 前端

`app-v2/` 是 Greenroom 的 React + TypeScript + Vite 前端，集成账号认证、云端工作区同步、AI 生成、简历交付与实时语音辅助。产品边界见 [docs/PRODUCT.md](../docs/PRODUCT.md)，视觉系统见 [docs/DESIGN.md](../docs/DESIGN.md)，工程约束见 [AGENTS.md](../AGENTS.md)。

## 本地开发

```bash
npm --prefix app-v2 ci
npm --prefix app-v2 run dev
```

开发服务默认监听 [http://localhost:5347](http://localhost:5347)（配置见 [vite.config.ts](vite.config.ts)）。开发组件目录位于 [http://localhost:5347/ui.html](http://localhost:5347/ui.html)，使用同一开发服务并提供 14 个章节的交互示例与源码索引（说明见 [src/dev/catalog/README.md](src/dev/catalog/README.md)）。

本地 loopback 环境连接隔离 Worker，正式构建产物连接 `VITE_CLOUD_AUTH_URL` 指定的 API Worker（见 [lib/api.ts](src/lib/api.ts)）。`npm --prefix app-v2 run build` 生成前端 `dist/`，完整 Pages 产物构建见 [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)。

## 路由结构

路由定义位于 [App.tsx](src/App.tsx)，按需加载由 [lib/route-load.ts](src/lib/route-load.ts) 管理：

| 路由 | 页面与职责 |
| --- | --- |
| `/` | 官网（`Landing`），内嵌同源隔离产品演示 |
| `/login`、`/signup` | 登录、注册与认证回跳（`Login`） |
| `/pricing`、`/activate` | 订阅方案与订单确认；`/pay` 重定向至 `/pricing` |
| `/app` | 指挥台与跨页助手（`CommandHome`，包裹于 `AppShell`） |
| `/app/discover`、`/app/pipeline` | 找岗位（`Discover`）与机会管线（`Pipeline`） |
| `/app/opportunity/:id` | 单岗位作战室（`OpportunityRoom`） |
| `/app/studio`、`/app/stories` | 简历工作室（`ResumeStudio`）与经历库（`StoryMemory`） |
| `/app/atlas` | 岗位地图（`Atlas`） |
| `/app/mock`、`/app/mock/room` | 模拟面试配置与面试间（`MockSetup`、`MockRoom`） |
| `/app/live`、`/second-device` | 实时助手准备与第二屏（`LiveSetup`、`SecondDevice`）；浮层位于 `live/` |
| `/app/settings/*` | 账号、偏好、模型服务与安全设置（`SettingsPage`） |
| `/admin/*` | 运营控制台（`AdminCommercialization`，服务端强制管理员权限校验） |

`/app`、`/second-device` 与 `/admin` 统一经过 `RequireAuth` 守卫。法务页与使用手册由构建脚本从 `docs/legal/` 与 `docs/manual/` 生成静态 HTML。

对话历史（`shell/ThreadHistory.tsx`）在助手页展示，支持搜索、新建、重命名、置顶与删除，侧栏收起时通过独立抽屉访问。社群与帮助入口统一收纳在账户菜单（`shell/Community.tsx`）。

## 状态与数据流

| 领域 | 入口 | 职责 |
| --- | --- | --- |
| 工作区领域数据 | [data/store.ts](src/data/store.ts)、[data/types.ts](src/data/types.ts) | 机会、简历、经历与搜岗结果的唯一持久化读写入口 |
| 云同步与账号归属 | [lib/sync.ts](src/lib/sync.ts)、[lib/auth.ts](src/lib/auth.ts)、[lib/local-owner.ts](src/lib/local-owner.ts) | 账号归属校验、乐观锁合并、删除墓碑与账号切换清理 |
| 应用壳与偏好 | [shell/app-context.tsx](src/components/shell/app-context.tsx) | 主题、纸面皮肤、语言与界面偏好 |
| 托管 API 与任务 | [lib/api.ts](src/lib/api.ts) | 统一鉴权、计量、取消与错误处理 |
| 实时会话 | [live/session-store.ts](src/live/session-store.ts)、[live/listen.ts](src/live/listen.ts) | 实时语音监听、转写会话与本地演示回放 |
| 隔离演示 | [lib/embed.ts](src/lib/embed.ts)、[data/demo.ts](src/data/demo.ts)、[live/demo.ts](src/live/demo.ts) | 官网嵌入态加载虚构求职记录，与真实账号数据完全隔离 |

## i18n 与样式

- 通用界面文案集中维护在 [i18n.tsx](src/i18n.tsx) 的 `D` 字典中，通过 `useLang().t()` 读取，新增词条须中英齐备。用户自身的工作区材料保持原语言，显式翻译为独立操作。写作规范见 [ui-copy.md](../docs/rules/ui-copy.md)。
- [main.tsx](src/main.tsx) 加载基础 token、组件、应用壳与页面样式，各路由按需加载专用样式与字体。
- 通用视觉值定义在 [styles/tokens.css](src/styles/tokens.css)，运行 `sync:ui-tokens` 同步生成文档与扩展样式。
- 基础无业务 UI 组件位于 `components/ui/`（手册见 [ui/README.md](src/components/ui/README.md)），业务组合组件位于 [primitives.tsx](src/components/primitives.tsx)，品牌组件位于 [Brand.tsx](src/components/Brand.tsx)，简历纸面位于 [ResumeSheet.tsx](src/components/ResumeSheet.tsx)。

## 校验入口

完整命令见 [scripts/README.md](../scripts/README.md)：

| 命令 | 覆盖范围 |
| --- | --- |
| `sync:ui-tokens -- --check` | 校验 `tokens.css` 与生成文档、扩展 token 一致（`prebuild` 自动执行） |
| `check-tokens` | 扫描 CSS 与 TS 中的字号、圆角硬编码值 |
| `check:ui` | 浏览器组件目录交互回归 |
| `check:ui:a11y` | 跨浏览器无障碍、键盘、IME、短屏与缩放回归 |
| `npm run build` | Vite 生产构建与 `postbuild` 产物隔离检查（确认不含 `ui.html` 或 `src/dev`） |
