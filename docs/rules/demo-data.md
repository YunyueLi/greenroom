---
paths:
  - "app-v2/src/data/**"
  - "app-v2/src/lib/company-logo.ts"
  - "examples/**"
---

# 示例数据规范

- **产品层示例公司**：官网与产品演示机会选用真实知名企业与真实岗位表述。所选公司须在 `app-v2/src/lib/company-domains.ts`（`BY_NAME`）中注册，且其规范域名已收录于 `app-v2/src/lib/logo-manifest.ts`（`BUNDLED_LOGO_PATHS`）。
- **本地徽标资产**：公司图标统一使用 `app-v2/public/logos/` 下经审核的随包资源（路径以 `BUNDLED_LOGO_PATHS` 为准）；未收录公司展示统一组织图标，不向第三方外链请求图标。
- **双语独立场景**：中文演示采用中国企业、英文演示采用海外企业（映射见 `app-v2/src/data/demo-i18n.ts`），更换公司时同步更新岗位描述、调研结论、预测题与面试轮次。
- **严格虚构人物与合规表述**：示例候选人（林一帆）及其经历完全虚构；调研卡片仅陈述公开事实或候选人判断，不编造内部信息，不暗示任何企业合作或官方背书。
- **示例工作区**：`examples/demo-workspace/` 保持全虚构公司（星澜科技、远屿资本）与虚构候选人。
