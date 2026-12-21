# Greenroom 认证与云端工作区服务

Greenroom 基于 Cloudflare Workers、D1 与 SQLite Durable Objects 的账号认证与工作区存储服务。生产配置见 `wrangler.production.jsonc`。

## 运行边界

前端通过 `greenroom-api.ungetsu.net` 访问认证和工作区。主 Worker（`greenroom-cloud`）经私有服务绑定 `AUTH_SERVICE` 调用 `greenroom-auth`，后者的公开 Worker 地址关闭。密码校验和大文档处理在按客户端分配的 SQLite Durable Object 内完成，避免占用 Free Worker 入口 CPU 限额。

Better Auth 使用 D1 会话并在每次请求时校验当前用户、禁用状态、邮箱验证和 MFA；浏览器提交的用户 ID、余额和 AAL 均不构成授权依据。计费 D1 与分享 D1 由主 Worker 独立维护。

- 业务记录按账号、类型和标识保存，语义相同的 JSON 不重复写入或更新时间戳。
- 全量清单仅含指纹；客户端只读取变化的正文。旧版本提交返回冲突，不能覆盖新稿。
- 10 MiB 单文档按 512 KiB 分块；D1 事务同时执行版本检查和分块写入，失败整体回滚。
- 每账号上限 10,000 条、64 MiB 原始正文；全库正文上限 256 MiB。超限拒绝新增，已有内容仍可读取和导出。
- 导出逐条校验并流式输出；导出期间发生写入则中断响应，避免输出混合快照。
- 邮箱密码、注册链接和重置入口校验 Turnstile；认证请求按来源 IP 限流，MFA 按账号额外限流。
- 验证和重置邮件经私有 `AuthMailer` RPC 复用主 Worker 发信服务，不向认证服务暴露其他生产凭据。

平台配额以 [Workers 限额](https://developers.cloudflare.com/workers/platform/limits/)、[Durable Objects 限额](https://developers.cloudflare.com/durable-objects/platform/limits/) 与 [D1 限额](https://developers.cloudflare.com/d1/platform/limits/) 官方文档为准。

## 本地检查

```sh
npm ci
npm run types
npm test
```

`build` 只执行 Wrangler dry-run。测试使用临时 D1/DO、随机测试密钥和虚构账号，并拦截外部请求。`wrangler.jsonc` 仅供本机开发使用，不作为生产配置。

```sh
npm run restore:check -- /private/path/business-snapshot.json
node scripts/auth-restore-check.mjs /private/path/auth-snapshot.json
```

备份文件须保存在仓库外（目录权限 700、文件权限 600）。`cloud-restore.mjs` 仅允许写入空目标库，不得对已有生产数据重复执行。生产密钥通过 Wrangler secrets 注入，不写入仓库。
