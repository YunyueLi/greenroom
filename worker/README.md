# Greenroom API Worker

Greenroom 的主 Cloudflare Worker 后端，负责认证转发、额度计量、模型路由与 BYOK、实时语音转写中继、只读分享、岗位搜索与 Creem 支付履约。

## 运行模式

`APP_MODE` 仅接受显式声明的 `production` 或 `staging`；空值及未知值一律失败关闭。生产与预发使用完全独立的数据库、密钥与来源白名单。

## 主要接口

所有业务路由在 [src/config/schema.js](src/config/schema.js) 集中声明，分发入口位于 [src/index.js](src/index.js)：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/health/live` / `/health/ready` | 存活与就绪探针 |
| `GET/POST` | `/api/auth/*`、`/api/workspace/*` | 经私有 `AUTH_SERVICE` 转发至 `auth-worker` |
| `GET` | `/api/credits` | 当前登录用户额度与权益状态 |
| `POST` | `/api/model`、`/api/gen`、`/api/agent`、`/api/vision` | 鉴权与计量后的模型及读图能力 |
| `GET/POST/PUT/DELETE` | `/api/byok/*` | BYOK 加密模型连接管理 |
| `GET` WebSocket | `/api/transcribe` | Origin 与身份校验后的实时语音转写中继 |
| `GET` / `POST` | `/api/cn-jobs`、`/api/job-search`、`/api/job-link` | 官方招聘源查询与岗位链接读取 |
| `POST` / `GET` | `/api/share/*`、`/s/<code>` | 只读分享写入、撤回与公开读取 |
| `GET/POST` | `/api/pay/*` | 支付配置、订单、认领、门户与 Creem Webhook |
| `GET/POST` | `/admin/*` | 管理员诊断、报表与学生核验审核 |

`/api/gen` 与 `/api/agent` 的服务端提示词注册表见 [docs/prompt-registry.md](../docs/prompt-registry.md)。

## 安全与能力隔离

- **能力表驱动**：核心能力（`platform`、`auth`、`billing`、`model`、`admin`、`account`）与可选能力（分享、转写、支付、BYOK）独立配置，单能力缺失不影响其他链路。
- **CORS 与 WebSocket 门禁**：`APP_ORIGINS` 为精确白名单；`/api/transcribe` 在升级前独立校验 `Origin`，首帧校验会话与额度。
- **认证与计量**：通过 `AUTH_SERVICE` 校验 Cloudflare 会话；所有模型与转写调用均在 D1 事务内完成预扣、结算与退款。
- **BYOK 加密存储**：开启 `BYOK_ENABLED=1` 须先完成 D1 迁移并配置 `BYOK_ENCRYPTION_KEY`（32 字节 Base64），用户密钥经 AES-GCM 加密落库，BYOK 调用不消耗平台 Credits。
- **支付回调验签**：Creem Webhook 读取原始报文校验 HMAC 签名，幂等写入 `payment` 表并通过 `applyGrant` 发放权益。

## 本地验证

```bash
npm --prefix worker run test:integration
npm --prefix worker run test:security
npm --prefix worker run test:concurrency
node scripts/check-gen.mjs
```

所有生产密钥通过 `wrangler secret put` 注入，不写入 `wrangler.jsonc`。完整部署说明见 [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md)。
