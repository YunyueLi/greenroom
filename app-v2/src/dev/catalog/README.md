# 组件目录

开发服务的 `/ui.html` 是完整目录入口。当前有 60 项组件、组合与视觉规范，14 个章节；源码索引覆盖 67 个文件、111 个组件导出。索引数量包含生产容器和上下文，不能当作独立可操作示例数量。

- `registry.ts`：示例名称、中英说明、来源、状态、边界和代码用法。每个 id 必须在页面中只出现一次。
- `Frame.tsx`：章节、可折叠用法、搜索与移动导航。
- `Foundations.tsx`：读取当前生产 token，展示颜色、字体、间距、圆角、阴影和动效。
- `Primitives.tsx`、`Opportunities.tsx`、`Content.tsx`、`Resume.tsx`、`Media.tsx`：导入真实组件，为其提供虚构材料和内存操作。
- `Inventory.tsx`：将实际源码与示例关联。完整认证、账号、支付、邮箱、导入、同步和模型工作流注明依赖及正式入口。
- `inventory.generated.json`：由 `scripts/generate-ui-inventory.mjs` 扫描组件导出生成，不手工维护。

岗位导入与模型服务的独立交互预览分别位于 `/src/dev/opportunity-intake-preview.html` 和 `/src/dev/byok-preview.html`。两者复用实际界面视图并注入虚构来源、模型与内存操作，不用于验证真实账号或上游服务。

## 状态与依赖

目录使用无持久化副作用的 `LanguageScope`。不要引入完整 LangProvider、Auth、工作区 store 或账号路由宿主。`PipelineTableView` 的数据操作与视图偏好通过显式 runtime 注入；生产 `PipelineTable` 容器继续注入真实账号操作，目录使用内存 Map。Composer、命令面板、阶段菜单和面试选择器也分别复用同一个实际视图。

文件示例只保留元信息。照片裁剪是明确的本地图片处理示例，结果只留在页面内存，不上传。对话的“完成示例回复”展示预先编写的文字，不调用模型。恢复、停止、错误、无结果与未知分数必须对应当前可观察状态。

共享视图依赖的样式应直接加载实际生产样式。`catalog.css` 负责目录排版、示例容器和窄屏组合，不另造一套按钮、弹窗或字段。简历纸面保持自身排版、纸色和字体，不跟随目录正文色替换。

## 新增或调整组件

1. 在 `registry.ts` 添加用途、真实来源、状态与代码。用 `ComponentDoc` 包裹可运行示例。
2. 如果整个导出是账号工作流，在 `Inventory.tsx` 写清运行依赖与正式入口；能复用的共享视图仍应提供可操作示例。
3. 运行 `node scripts/generate-ui-inventory.mjs` 更新索引。不能让未解释入口留在目录中。
4. 运行 `node scripts/check-ui-catalog.mjs`、`node scripts/check-ui.mjs` 和 `node scripts/check-ui-accessibility.mjs`。新增交互需要验证具体行为，不只核对元素存在。
5. 运行生产构建及受影响业务路径。目录不得进入生产产物；PR CI 同时检查索引、交互、三浏览器无障碍与构建隔离。

目录搜索测试核对每一个注册项和源码链接，存储与网络测试从隔离浏览器中的哨兵值开始，确认演示操作不会写入本地账号偏好或发起外部请求。自动扫描不替代人工读屏与实际设备验收。
