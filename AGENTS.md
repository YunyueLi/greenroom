# Greenroom 工程规范与仓库总览

本文定义 Greenroom 的仓库架构、工程执行流程与质量标准；用户在会话中的明确要求具有最高优先级。

## 文档索引

| 入口 | 职责 |
| --- | --- |
| [docs/PRODUCT.md](docs/PRODUCT.md) | 用户、产品定位、核心能力与运行边界 |
| [docs/DESIGN.md](docs/DESIGN.md) | 视觉系统、场景分工与权威实现源 |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | 官方生产发布与 Cloudflare 全栈自部署指南 |
| [app-v2/README.md](app-v2/README.md) | 前端开发、路由、状态、样式与验收入口 |
| [worker/README.md](worker/README.md) | 主 API Worker 架构、接口与安全门禁 |
| [auth-worker/README.md](auth-worker/README.md) | 账号认证与云端工作区同步服务 |
| [docs/rules/](docs/rules/) | 各模块细粒度规则（文案、布局、计价、支付、法务、提示词等） |

## 仓库目录

| 目录 | 职责 |
| --- | --- |
| `app-v2/` | Web 前端（React 19 + Vite + TypeScript），部署至 Cloudflare Pages |
| `worker/` | 主 API Worker（AI 路由、计费、支付、只读分享、岗位搜索、实时转写） |
| `auth-worker/` | 独立账号认证与云端工作区同步 Worker（Better Auth + D1 + Durable Objects） |
| `shared/` | 前后端共享纯运行时工具（编码、哈希、常量时间比较、结构校验） |
| `extension/` | Chromium 浏览器扩展（职位页读取与智能表单预填） |
| `prompts/` | 服务端统一维护的 AI 任务提示词注册表 |
| `modules/` | 浏览器自动预填规则模块 |
| `skills/`、`knowledge/`、`examples/`、`tools/` | 工作区格式契约、角色知识库、虚构示例与编解码工具 |
| `brand/`、`config/` | 品牌资产与 Cloudflare Pages 配置（`_headers`、`_redirects`） |
| `docs/` | 产品、视觉、部署、架构、细粒度规则、用户手册与法务文档 |
| `scripts/` | 构建、校验、回归与 CI 策略脚本（见 [scripts/README.md](scripts/README.md)） |

## 执行与交付

- 默认使用专业、清晰、自然的现代汉语，保持克制、准确，不使用 emoji。
- 在授权范围内端到端完成实现、检查、修复与清理；修改前核对当前主线状态与文件边界，保留他人的分支和未提交改动。
- 可逆的本地实现、构建、隔离测试与修复直接执行；密码、支付信息、验证码由用户本人输入，对外发布、推送或不可逆操作按用户明确授权执行。
- 明确区分本地验证、推送、部署与生产验收结果；已完成的 Issue 附版本与验证依据后关闭。

## 验证与不变量

- 按改动风险选择对应检查（索引见 [scripts/README.md](scripts/README.md)），并确保所有 CI 必需门禁通过。
- 本地 Worker 测试始终使用隔离数据库、虚构账号与被拦截的上游；涉及真实上游或线上环境的脚本须单独识别并显式授权。
- 线上缺陷须补充能稳定复现根因的持久回归测试，测试直接调用生产模块逻辑。
- 严格遵守 [docs/PRODUCT.md](docs/PRODUCT.md) 的认证、计量、安全回跳与演示隔离边界；权限校验、扣费、幂等、取消、恢复与数据完整性全部由代码保证。
- 候选人事实与指标须有来源；源码、测试与示例一律使用虚构人物。
- `docs/generated/design-tokens.md` 与 `extension/tokens.generated.css` 由 `app-v2/src/styles/tokens.css` 自动生成，不手工修改。
- 许可协议采用 `LicenseRef-Greenroom-AGPL-NoAnthropic-1.0`（见 [LICENSE](LICENSE)），品牌与域名受 [TRADEMARK.md](TRADEMARK.md) 保护。
