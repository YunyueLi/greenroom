# 账号同步边界

## 当前架构

Greenroom 的账号与工作区由 Cloudflare Workers、D1 与 Durable Objects 托管。浏览器通过构建期注入的 `VITE_CLOUD_AUTH_URL` 连接 API Worker，API Worker 经私有 `AUTH_SERVICE` 绑定调用 `auth-worker`；计量和支付由 `worker/wrangler.jsonc` 中的独立数据库处理。浏览器端不能自定义同步后端或数据库凭据。

## 数据与并发

客户端传输实现位于 `app-v2/src/lib/cloud-workspace.ts`，同步合并位于 `app-v2/src/lib/sync.ts`。

- `GET /api/workspace/manifest` 返回账号范围内的完整记录清单、版本、内容指纹和大小。
- `POST /api/workspace/read` 按记录身份与指定版本读取；未变化的正文不重复下载。
- `POST /api/workspace/save` 使用 `expectedRevision` 做乐观锁写入，客户端校验返回指纹。
- `POST /api/workspace/delete` 按版本删除；冲突须重新读取，不能退回无条件覆盖。
- 清空工作区逐条删除后再次核对清单，存在其他设备新写入时明确报错。

账号是严格权限边界。切换账号时立即使旧请求失效并清空旧账号本地缓存，不得将过期响应写入新账号。合并保留逐对象时间戳、墓碑与并发保护；空同步不会反复上传或下载未变化的内容。

## 导出与删除范围

设置中的 JSON 导出读取 `getWorkspace()`，包含当前工作区；助手对话、账号和交易记录分别管理，不属于该导出。公开界面文案统一使用「导出工作区数据」。

自助清理通过工作区清理与可删除操作内容清理执行，并退出登录。它不等同于账号注销、取消订阅、撤回独立分享链接或清除历史备份。进一步的信息请求按[法务维护流程](legal-maintenance.md)处理。

## 验证与维护

认证与工作区回归见 `auth-worker/tests/` 中的权限、分页工作区和前端传输测试；前端状态与账号切换检查见 [scripts/README.md](../scripts/README.md)。日志、仓库与测试样本不包含真实邮箱、简历、令牌或业务正文。
