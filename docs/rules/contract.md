---
paths:
  - "docs/workspace-spec.md"
  - "docs/realtime-bridge.md"
  - "skills/**"
---

# 工作区契约与 Skills

- **格式即接口**：`docs/workspace-spec.md` 中定义的目录与 Markdown 结构同时约束 `skills/` 模板与兼容解析工具，修改任一侧时同步校验另一侧。
- **纯文件契约**：工作区契约只定义目录与文件格式，不定义本地常驻 HTTP 服务；兼容工具由用户显式选择文件或目录后直接读写。
- **变更评审**：修改核心数据契约前明确变更范围、原因、影响面与验证方式。
- **Skill 结构**：frontmatter 使用标准字段（`name`、`description`、`license`、`metadata`），`name` 与目录名一致；`description` 简明说明用途与触发边界，复杂流程按需拆分至 `references/`。
