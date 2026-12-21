<div align="center">

<a href="https://greenroom.ungetsu.net/">
  <img src="brand/og.png" width="760" alt="Greenroom — 从简历到 offer 的 AI 求职作战系统" />
</a>

<br />
<br />

# Greenroom

**从简历到 offer，一体化 AI 求职作战系统。**

*将岗位发现、机会管线、结构化简历工作室、可溯源经历库、模拟面试与实时实战辅助整合到同一个连续工作台。*

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0%20%2B%20No%20Anthropic-111827?style=flat-square" alt="License: AGPL-3.0 + No Anthropic" /></a>
  <a href="https://greenroom.ungetsu.net/"><img src="https://img.shields.io/badge/官方云端版-greenroom.ungetsu.net-15803d?style=flat-square" alt="官方云端版" /></a>
  <a href="https://github.com/YunyueLi/greenroom/releases"><img src="https://img.shields.io/github/v/release/YunyueLi/greenroom?style=flat-square&color=111827&label=Release" alt="Release" /></a>
  <a href="https://github.com/YunyueLi/greenroom"><img src="https://img.shields.io/github/stars/YunyueLi/greenroom?style=flat-square&color=111827" alt="Stars" /></a>
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English-111827?style=flat-square" alt="English" /></a>
</p>

<p>
  <a href="https://greenroom.ungetsu.net/"><strong>立即使用官方云端版</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#核心能力">核心能力</a>
  &nbsp;&middot;&nbsp;
  <a href="#快速开始与自行部署">自行部署</a>
  &nbsp;&middot;&nbsp;
  <a href="#仓库架构">仓库架构</a>
  &nbsp;&middot;&nbsp;
  <a href="#许可协议与商标">许可协议</a>
</p>

</div>

---

> **Greenroom（候场室）** — 演员登台之前静心准备与排练的房间。

求职者往往需要在简历文档、投递表格、招聘网站、公司笔记与聊天窗口之间反复切换。Greenroom 将整场求职收敛到**同一份有依据、可持续积累的工作区**中，让每一次经历整理、岗位调研、简历定制与面试复盘都直接服务于下一步行动。

```text
简历 + 目标 JD ─▶ 岗位调研   （公司背景、匹配度拆解、高频面试题）
              ─▶ 经历库     （可溯源的事实与指标底座，按岗位定制讲法）
              ─▶ 简历工作室 （结构化编辑、双语简历、PDF/DOCX 导出与只读分享）
              ─▶ 模拟面试   （多风格面试官演练 + 结构化教练复盘报告）
              ─▶ 实时助手   （实时语音转写 + 基于个人材料的提示与第二屏视图）
```

---

## 核心能力

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/workflow.webp" alt="指挥台与跨页助手" width="100%" />
      <h3>指挥台与跨页任务助手</h3>
      <p>从一个入口用自然语言提出求职目标。Greenroom 自动关联你的简历、经历库与跟进中的机会，执行过程透明可见，并将结构化结果直接沉淀到工作区；所有对外投递与不可逆操作始终由你本人确认。</p>
    </td>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/opportunities.webp" alt="机会管线、官方源搜索与岗位地图" width="100%" />
      <h3>机会管线、官方源搜岗与岗位地图</h3>
      <p>直连企业官方招聘源发现岗位，自动解析 JD 并基于真实个人资料评估匹配度，集中跟进从发现到 offer 的每个阶段。内置「职能 &times; 行业」交互式岗位地图，拆解职责、职级要求与筛选逻辑。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/materials.webp" alt="简历工作室与可溯源经历库" width="100%" />
      <h3>简历工作室与可溯源经历库</h3>
      <p>建立一份真实可追溯的经历与指标底座。统一管理主简历、岗位定制版与双语翻译版，提供一页版面诊断、50 步以上撤销历史、高还原度 PDF/DOCX 导出以及随时可撤销的只读分享链接。</p>
    </td>
    <td width="50%" valign="top">
      <img src="app-v2/public/art/features/interviews.webp" alt="模拟面试、实时助手与浏览器扩展" width="100%" />
      <h3>模拟面试、实时助手与浏览器扩展</h3>
      <p>结合目标岗位与个人经历开展多风格模拟演练并产出教练报告；在规则允许的场合启用实时语音转写、基于准备材料的回答提示与第二设备提词页。可选 Chromium 扩展帮助读取职位正文与预填申请表，最终提交交由本人把关。</p>
    </td>
  </tr>
</table>

---

## 两种使用方式

| 对比项 | 官方云端版（`greenroom.ungetsu.net`） | 自行部署（Cloudflare 全栈） |
| --- | --- | --- |
| **适合人群** | 希望开箱即用、零配置投入的求职者 | 希望在自有 Cloudflare 账号运行独立实例的开发者与团队 |
| **基础设施** | 官方全托管 Pages、Workers、D1、Durable Objects 与全球加速 | 自主部署 `app-v2`、`worker` 与 `auth-worker` |
| **模型与转写** | 开箱即用的托管模型、实时语音转写，并支持 BYOK | 接入自有 OpenAI 兼容 / DeepSeek / OpenRouter 模型密钥 |
| **账号与同步** | 邮箱、Google/GitHub 登录、TOTP 两步验证、跨设备同步 | 复用完全一致的账号认证、工作区同步与安全门禁 |

---

## 快速开始与自行部署

Greenroom 原生构建于 **Cloudflare 全栈**（Pages + Workers + D1 + Durable Objects），开发环境需 Node.js 22+。

### 1. 安装依赖

```bash
npm --prefix app-v2 ci
npm --prefix worker ci
npm --prefix auth-worker ci
```

### 2. 运行全量校验

```bash
npm run verify
npm --prefix auth-worker test
npm --prefix scripts/ci test
```

### 3. 部署至 Cloudflare

参考 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) 创建 D1 数据库并执行迁移（`auth-worker/migrations/` 与 `worker/migrations/`），通过 `wrangler secret put` 注入密钥，依次部署 `auth-worker` 与 `worker`，随后构建前端静态产物：

```bash
VITE_CLOUD_AUTH_URL=https://your-api.example.com \
VITE_TURNSTILE_SITE_KEY=your-turnstile-site-key \
bash scripts/build-pages.sh
```

最后将 `dist/pages/` 发布至 Cloudflare Pages。

---

## 仓库架构

```text
greenroom/
├── app-v2/          # Web 前端（React 19 + Vite + TypeScript，部署至 Cloudflare Pages）
├── worker/          # 主 API Worker（AI 路由、BYOK、计费、支付、搜岗、实时语音转写中继）
├── auth-worker/     # 账号认证与云端工作区同步 Worker（Better Auth + D1 + Durable Objects）
├── shared/          # 前后端共享纯工具模块（编解码、哈希、模型服务商预设、结构校验）
├── extension/       # Chromium 浏览器扩展（职位正文读取与申请表智能预填）
├── prompts/         # 服务端统一维护的 AI 任务提示词注册表
├── modules/         # 浏览器自动预填规则模块
├── skills/          # 开放面试准备技能包
├── knowledge/       # 职能与行业岗位知识库
├── examples/        # 严格虚构的演示工作区样例
├── brand/           # 品牌图标、字标与封面素材
├── config/          # 岗位与徽标配置以及 Cloudflare Pages _headers / _redirects
├── docs/            # 产品/视觉规范、部署指南、工程规则、用户手册与法务政策
└── scripts/         # 构建、回归、安全、并发与 CI 门禁脚本
```

核心文档入口：
- [docs/PRODUCT.md](docs/PRODUCT.md) — 产品定位、核心能力与安全边界
- [docs/DESIGN.md](docs/DESIGN.md) — 视觉设计系统、Token 规范与多表面分工
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — 官方发布流程与自部署指南
- [AGENTS.md](AGENTS.md) — 工程协作规范、验证标准与仓库不变量
- [docs/rules/](docs/rules/) — 文案、布局、计价、支付、提示词与法务细粒度规则

---

## 参与贡献

欢迎非排除对象提交 Issue 与 Pull Request。参与前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [AGENTS.md](AGENTS.md)。所有测试、示例与文档必须严格使用虚构候选人信息。

---

## 许可协议与商标

- **代码许可**：全仓采用 **Greenroom Source-Available License（AGPL-3.0 + No Anthropic）**（`LicenseRef-Greenroom-AGPL-NoAnthropic-1.0`）。
  - 除排除对象外，任何个人与团队均享有完整 **AGPL-3.0** 权利，可自由查阅、修改与自行部署（修改后对外提供网络服务须遵循 AGPL-3.0 开源对应源码）。
  - **严格禁止 Anthropic, PBC 及其关联方、员工、产品、模型与爬虫（包括 Claude、Claude Code、ClaudeBot、Claude-Web、Claude-User、Claude-SearchBot、anthropic-ai 及内部研究模型）访问、复制、引用、抓取、索引、训练、评估或以任何形式使用本仓库及站点内容**。详见 [LICENSE](LICENSE)。
- **品牌保护**：`Greenroom` 名称、徽标、字标、官方域名（`greenroom.ungetsu.net`）及视觉品牌资产受 [TRADEMARK.md](TRADEMARK.md) 保护。
- **第三方声明**：详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
