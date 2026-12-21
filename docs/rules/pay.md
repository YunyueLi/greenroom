---
paths:
  - "worker/**"
  - "docs/payments.md"
  - "app-v2/src/lib/plans.ts"
---

# 支付与履约规范

- **托管结账页**：所有收款与银行卡输入均在支付渠道托管页面完成，站点侧不采集、不存储持卡人敏感数据。
- **幂等履约**：以 `payment` 表的 `UNIQUE (channel, ext_id)` 保证幂等，所有权益发放统一经过 `applyGrant` 单一入口；支付渠道作为独立适配器接入。
- **原始报文验签**：支付 Webhook 路由必须在解析 JSON 之前读取原始请求体进行 HMAC 验签。当前生产渠道为 Creem。
- **价目同步**：Worker 端 `SKU`、前端 `commerce-catalog.generated.ts` / `i18n.tsx` 词条与渠道后台定价保持同步。
- **动态可用性**：前端从 `/api/pay/config` 读取渠道可用状态，凭据未配置完整时向用户明确提示当前暂不可支付。
- **自动化检查**：`scripts/check-pay.mjs` 与 `scripts/check-pay-flow.mjs` 在构建前置阶段强制校验，完整流程见 [docs/payments.md](../../docs/payments.md)。
