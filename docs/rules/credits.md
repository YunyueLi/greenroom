---
paths:
  - "worker/**"
  - "app-v2/src/lib/credits.ts"
  - "app-v2/src/lib/job-match.ts"
---

# Credits 计价与 BYOK

- **单一价目源**：Worker 端 `CREDIT_COST` 按单次调用定价，客户端 `app-v2/src/lib/credits.ts` 的 `PER_CALL` 与之严格一致；界面展示的组合操作总额均由单价与真实批数（如 `SCORE_BATCH`）动态计算。
- **服务端扣费**：所有额度扣减、退款与防重放校验均在服务端事务中执行，客户端只读取展示结果。
- **BYOK 边界**：BYOK 仅向持有有效付费方案或独立 BYOK 永久授权的登录账号开放；密钥经专用设置接口加密落库，业务请求只引用服务端已存连接，不接受客户端临时覆盖上游地址或密钥。BYOK 调用不消耗平台 Credits，失败时直接返回明确错误；实时语音转写等平台能力仍按原规则计量。
- **操作模式锁定**：单次操作绑定发起时的计费模式与连接版本；切换模式或密钥后，旧操作需重新发起。启用 `BYOK_ENABLED=1` 前须完成 D1 迁移并配置 `BYOK_ENCRYPTION_KEY`。
- **回归验证**：修改价目或批数后运行 `scripts/check-credits.mjs` 校验前后端一致。
