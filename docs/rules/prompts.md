---
paths:
  - "prompts/**"
  - "worker/**"
  - "app-v2/src/lib/gen.ts"
  - "app-v2/src/lib/agent-tools.ts"
---

# 提示词与服务端渲染规范

- **服务端集中渲染**：所有 AI 任务系统提示词集中维护在 `prompts/tasks.json`，由 Worker 的 `/api/gen` 与 `/api/agent` 渲染组装；浏览器端仅提交结构化业务上下文，保持前端打包精简且版本受控。
- **服务端计量与工具注册**：计价动作由服务端按任务名查表决定。新增工具或任务时，在 `prompts/tasks.json` 注册说明与参数结构，客户端按名称实现对应执行器。
- **自动化验证**：`scripts/check-prompts.mjs`（挂载在 `postbuild`）校验前端产物与注册表对齐；`scripts/check-gen.mjs` 通过隔离假上游验证完整生成链路。详见 [docs/prompt-registry.md](../../docs/prompt-registry.md)。
- **发布顺序**：涉及新增任务或工具时，Worker 须先于或同步于前端上线（见 [DEPLOYMENT.md](../DEPLOYMENT.md)）。
