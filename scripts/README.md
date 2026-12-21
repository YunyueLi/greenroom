# scripts

`check-hosted-product-boundary.mjs` 守 Greenroom 的托管商业边界：正式模式只有 production／staging，活动 Worker 不得重新出现匿名、免计量、本机上游或动态附加 Origin 旁路，测试基线必须使用完整 staging 假资源。历史安全台账与被取代 ADR 明确排除，运行时零外呼证据由 Worker security suite 提供。

发布脚本与质量卡口的索引：改了哪一块，就跑对应的那道。标注「自动」的已经挂进构建或发布流程，其余手动跑。

测试脚本的逐项分类见 `ci/test-catalog.json`；新增脚本须同时登记，否则轻量策略检查会阻止运行，不再默认启动全套。分类只决定既有 CI 门禁，手动脚本仍按下文与文件头进行专项验收。

自动 CI 与发布的分流、失败停止和报告保留规则见 [CI 与发布分流](../docs/ci-policy.md)。

## 按改动选择检查

以根目录 `package.json`、`app-v2/package.json`、`worker/package.json` 和 `.github/workflows/` 为执行事实。此处说明检查用途，不维护容易过期的用例数量。

| 改动                                 | 本地验证范围                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 工程文档、Skill 描述或参考文件       | 内容、相对链接、Skill frontmatter；共享 Skill 另跑工作台 codec round-trip                                                |
| 单个业务模块                         | 该模块行为测试；涉及 TypeScript 或构建输入时补构建                                                                       |
| 账户、扣费、持久化、并发、浏览器执行 | 相关正常与失败路径、权限、幂等与恢复回归；保留对应安全检查                                                               |
| 页面布局、样式或新增页面             | 受影响真实页面与相关视口；公共布局变化跑完整版式检查                                                                     |
| 公共控件、设计 token 或开发组件示例  | `npm --prefix app-v2 run check:ui`、token 同源检查、受影响业务页；修改构建隔离规则另跑 `node scripts/check-ui-build.mjs` |
| 跨模块发布                           | 所需单元、集成、安全、并发与产物检查；已授权上线后再验实际版本及用户路径                                                 |

同一版本已经验证的部分无需为记录进度再跑一次；新改动、失败或未解疑点才需要补跑。远端 CI 的必需检查仍按工作流执行。`--quick` 或单个模块通过只证明其覆盖范围。

`npm --prefix app-v2 run check:resume:pdf-fonts -- --base http://127.0.0.1:5368` 检查全部 12 个简历字体选项与 4 个中文网页备用字体的实际 PDF：对照浏览器真实字体、常规/粗体/斜体/粗斜体、等宽数字、大写、字形比例、基线、字宽和中英文完整性，并应用实际发布 CSP。已进入 PR CI 与发布门禁；Linux 验证环境安装 CJK 系统字体以覆盖英文选项中的中文回退。`--out /tmp/pdf-fonts --reference` 可保留 PDF、浏览器打印参照和截图。测试自行启动独立 Chrome，字体权限仅授予该测试浏览器。

`app-v2/patches/fontkit+2.0.4.patch` 修复该版本可变字体子集编码向 `restructure` 传入长度而非缓冲区的缺陷；常规 `npm ci` 会应用补丁，CI 的 `--ignore-scripts` 安装之后显式执行 `postinstall`。`npm --prefix app-v2 run check:resume:pdf-fontkit` 使用已安装的可变 TrueType 字体，在 Fontkit 四个入口分别检查 400／700 字重的实际子集编码及重新解析；纯 Node 离线运行，已进入 `prebuild`，不会自行应用补丁。升级字体库时须核对补丁是否仍适用，并重跑此检查及以上真实导出回归。

`app-v2/patches/woff-lib+0.0.3.patch` 将 WOFF2 解码的浏览器 Brotli 回退接到现有 `brotli` 解码器。原 `brotli-lib` 回退会在霞鹜文楷的部分有效字体分片上无限循环；网页原生解码与 Node 解码不受影响。字体回归覆盖该分片，解码全程无需放宽发布 CSP。

## 统一测试入口

根目录命令负责转发。Worker 测试先执行 `npm --prefix worker ci`。

| 命令                       | 覆盖范围                                                                        |
| -------------------------- | ------------------------------------------------------------------------------- |
| `npm run test:unit`        | 托管产品边界、链接、DOCX、工具与产物边界；实际脚本清单见 `package.json`         |
| `npm run test:integration` | Worker 真实运行时、本地 D1 路由行为，以及离线生成链路 `check-gen`               |
| `npm run test:security`    | Worker 配置、来源、回调、门户与托管产品边界                                     |
| `npm run test:concurrency` | 额度并发及相关 schema 行为                                                      |
| `npm run test:all`         | 以上四组依次运行                                                                |
| `npm run verify`           | `check:pages` 与 `test:all`；产物构建已包含前端构建，不另重复运行 `check:build` |
| `npm run check:build`      | 前端类型检查、构建及其前后置卡口                                                |
| `npm run test:browser`     | 分享与中文岗位相关浏览器检查；需要的环境见各脚本文件头                          |

Worker 测试在 workerd 中运行，出站请求由 `worker/test/helpers/outbound.mjs` 拦截，D1 测试库使用隔离数据；`check-gen` 使用虚构身份、本地内存账本和假上游。它们不证明真实模型质量或线上可用。真实模型评估不进入默认测试或 CI，方法见 [提示词评估](../docs/prompt-evaluation.md)。

`node scripts/eval-byok-live.mjs` 默认只列出计划，不读取模型凭据或发送请求。显式加 `--live` 后，使用项目既有私有 DeepSeek 凭据，在实际 workerd、临时 D1、虚构账号与真实模型上游之间验证加密连接、模型发现、普通回复、流式完成、工具调用往返，以及零平台 Credits／支出。凭据只在内存中使用；最多八次模型请求，每次最多 1,024 输出 token，不进入默认测试或 CI。`--provider openrouter --live` 仅接受既有 `OPENROUTER_API_KEY` 环境注入，不复用 DeepSeek 凭据。结果写入忽略目录 `reports/byok-live/results.json`。

加 `--serve` 会在上述检查通过后启动仅监听回环地址的临时联调接口，并打印设置页地址。该页仍使用实际设置组件和 Worker 路由，但账号与数据库为隔离数据，不能作为正式账户验收。会话使用 HttpOnly cookie，只允许既有本地前端来源；模型凭据不进入地址、浏览器存储或响应。剩余请求预算供界面验证使用，结束联调进程即销毁临时数据库。

预期失败测试 `it.fails(...)` 只记录尚未满足的条件，不能当成已修复。修复后保留原始失败场景并转为普通通过断言；只有相应产品契约已改变时才修改断言并说明依据。

`check-share` 默认使用 staging 假身份；显式提供 `GR_LIVE` 时才只读核对指定线上短链。浏览器检查按受影响入口选择，不因修改了任意 Worker 文件就无差别运行。环境变量及联网边界应以具体脚本为准。

## 构建与发布

| 脚本                                     | 管什么                                                                                                                | 挂在哪                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `build-pages.sh`                         | 生成发布产物 `dist/pages`（托管应用、旧地址重定向、法务页与扩展 ZIP）                                                 | 手动；`deploy-pages.yml` 推 main 自动跑                                       |
| `package-artifact.mjs`                   | 按 `release/artifact-manifest.json` 的精确普通文件清单构建并复核扩展与 Release ZIP                                    | 自动：Pages 构建、Release、PR CI                                              |
| `check-artifact-boundary.mjs`            | 真实构建三种 ZIP，并验证符号链接、额外文件和嵌套文件变异必被拒绝                                                      | 自动：`npm run test:unit`                                                     |
| `build-legal.mjs`                        | 把 `docs/legal/*.md` 与 `docs/manual/*.md` 渲染成 22 份中英文公开页面                                                                   | 自动：app-v2 `predev` 与 `build-pages.sh`                                     |
| `build-modules.mjs`                      | 把 `modules/` 编译成站上按需取用的索引与数据文件                                                                      | 自动：app-v2 `predev` 与 `prebuild`                                           |
| `build-fonts.mjs`                        | 官网衬线字体的子集（三支进 `app-v2/public/fonts`）；`--check` 核对新写的中文有没有超出语料                            | 生成手动（要联网取一次源字体）；`--check` 自动：app-v2 `predev` 与 `prebuild` |
| `build-seo.mjs` / `check-seo.mjs`        | 对外页预渲染与 robots / sitemap / llms.txt（收录底座）及其卡口                                                        | 见各自文件头                                                                  |
| `indexnow-key.mjs` / `ping-indexnow.mjs` | IndexNow 密钥与地址提交                                                                                               | 手动                                                                          |
| `check-paths.mjs`                        | 仓库路径含中文或空格也要能跑（禁 `new URL(…, import.meta.url).pathname` 一类的百分号编码路径）                        | 自动：app-v2 `prebuild`                                                       |

## 文案与版式

| 脚本                         | 管什么                                                                                                                                                  | 挂在哪                                                                                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `check-copy.mjs`             | 界面中文硬标准里机器判得准的子集（含书面语禁用词）                                                                                                      | 自动：app-v2 `prebuild`，违规构建失败                                                                                                                                                                                          |
| `check-i18n-keys.mjs`        | 词条缺失与中文侧术语统一（额度等）                                                                                                                      | 自动：app-v2 `prebuild`                                                                                                                                                                                                        |
| `check-account-identity.mjs` | 账号身份与求职资料分离：侧栏不读取简历姓名或示例人物，未登录与未填写资料都有明确中英文空态                                                              | 自动：app-v2 `prebuild`；设置 `GR_BASE` 时追加桌面中文与 390px 英文浏览器验收                                                                                                                                                  |
| `check-thread-history.mjs` | 对话历史在桌面侧栏、收起态和平板、手机抽屉中的布局、搜索、输入法、焦点、切换、刷新、新建、重命名、置顶、确认删除、元数据合并、助手与机会管线的导航层级、长岗位名称页头与窄屏操作区、账户帮助与社群菜单、二维码展示与到期状态及 axe 检查；三浏览器、隔离虚构账号、拦截外部网络 | 手动：`node scripts/check-thread-history.mjs`；`GR_UI_ENGINES` 可限定引擎，截图与结果写入 `reports/thread-history/` |
| `check-mobile-shell.mjs`     | 手机端助手采用完整页面并以输入为主；快捷建议和次要筛选使用局部横向轨道；机会卡片动作不拆行                                                              | 自动：app-v2 `prebuild`；设置 `GR_BASE` 时追加中英文 390px 与 844×390 浏览器验收                                                                                                                                               |
| `check-tokens.mjs`           | 检查 `app-v2/src` 中可识别的字号与圆角字面量是否符合档位；不代替计算样式与语义用途验收                                                                  | 自动：app-v2 `prebuild`                                                                                                                                                                                                        |
| `check-job-posting.mjs` | 招聘原文阅读排版：连行正文、标题与列表、数字边界、内容保全 | 手动；修改 `lib/job-posting.ts` 时运行 |
| `sync-ui-tokens.mjs`         | 从产品 token 生成扩展公共样式与设计数值表；`--check` 验证生成物没有漂移                                                                                 | 校验自动：app-v2 `prebuild`；更新源后运行 `npm --prefix app-v2 run sync:ui-tokens`                                                                                                                                             |
| `check-ui-tokens.mjs`        | 用临时夹具验证 token 更新会传递至生成物，过期产物会被拒绝                                                                                               | 自动：`test:unit`；只使用临时文件，不改工作区                                                                                                                                                                                  |
| `check-ui-accessibility.mjs` | Chromium、Firefox、WebKit 的 axe 扫描，字段关联、键盘、IME、短屏弹窗、文字放大与强制颜色                                                                | 自动：PR CI；本地先 `node app-v2/node_modules/playwright/cli.js install firefox webkit`，再 `npm --prefix app-v2 run check:ui:a11y`。仅虚构本地示例，阻断外部请求；报告与截图在 `reports/ui-accessibility`。不替代人工读屏验收 |
| `check-ui.mjs`               | 使用生产组件验证明暗主题、中英文、窄屏、长文本、禁用选项、重试与弹层交互                                                                                | 自动：PR CI；本地 `npm --prefix app-v2 run check:ui`；`-- --shots /tmp/greenroom-ui` 保存截图。独立 Vite 与 Chromium，仅虚构数据，阻断外部网络                                                                                 |
| `check-ui-catalog.mjs`       | 完整目录的搜索、锚点与源码覆盖，真实表格/命令/输入/简历/确认交互，内存存储与外部请求隔离                                                                | 自动：PR CI；本地 `node scripts/check-ui-catalog.mjs`，独立 Vite 与 Chromium                                                                                                                                                   |
| `generate-ui-inventory.mjs`  | 从 TSX 实际组件导出生成源码索引，检查新增或移除的入口                                                                                                   | 更新后运行 `node scripts/generate-ui-inventory.mjs`；`--check` 已进入根 `test:unit`                                                                                                                                            |
| `check-ui-build.mjs`         | 正常生产构建可通过，反向引用开发示例时必须失败；`--artifact` 检查实际产物                                                                               | 构建隔离插件随 Vite 运行；回归在 `test:unit`，产物检查在 app-v2 `postbuild`                                                                                                                                                    |
| `check-layout.mjs`           | 检查脚本定义的路由与视口下留白、溢出、裁切及主行动可达性                                                                                                | 手动：`layout-regression.yml`；本地 `npm --prefix app-v2 run check:layout`（先启动开发服务）或 `node scripts/check-layout.mjs --serve dist/pages`。不在生产部署链路；`--quick` 为代表性视口                                    |
| `check-linkify.mjs`          | 正文里网址的识别边界：中文标点不进地址、裸域名不认（Vue.js / index.html）、伪装地址标出 punycode、代码与加粗里的网址、markdown 写法、流式时半截地址不闪 | 手动（纯单测，不起浏览器）；改 `lib/linkify.ts`、`lib/inline-segment.ts` 或 `lib/resume-doc.ts` 的 `inlineTokens` 必跑                                                                                                         |
| `check-legal.mjs`            | 法务页与官网同一套配色、顶栏、页脚、字体（含三支都预取），无占位符                                                                                      | 自动：app-v2 `predev` 与 `build-pages.sh`；`npm run build` 单跑不经过                                                                                                                                                          |

账号缓存隔离回归：`node scripts/check-account-cache-isolation.mjs` 已接入 `test:unit`，覆盖旧缓存归属缺失、跨标签页换号、延迟保存、恢复页面和备份空间不足。仅使用虚构账号和隔离存储。

同步请求预算回归：`node scripts/check-sync-request-budget.mjs` 已接入 `test:unit`。
它在隔离 JS 上下文中运行真实同步、工作区和对话模块，使用虚构资料及本机协议替身，
验证同时间历史版本收敛、三个客户端虚拟空闲 24 小时、对话切换与页面聚焦的请求量、
在途连续编辑和冲突重试上限；不请求正式服务。

## 计价、支付与提示词

| 脚本                                      | 管什么                                                                                                                   | 挂在哪                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `check-credits.mjs`                       | 价目两边逐项相等、总额由单价算出、扣费只在服务端、免费额度与封顶                                                         | 手动（先起 app-v2 开发服务器，需本机 Chrome，`GR_CHROME` 可指路径），改价目或批数必跑 |
| `check-pay.mjs`                           | 标价卡口：worker `SKU` 与 i18n `plan_*` 两处源头同步                                                                     | 自动：app-v2 `prebuild`                                                               |
| `check-pay-flow.mjs`                      | 支付链路真跑一遍（不花钱、不联网）                                                                                       | 自动：app-v2 `prebuild`                                                               |
| `provision-commerce-catalog.mjs`          | 审计或创建 Creem 的十三个商品（含 BYOK 买断）；默认 dry-run，正式写入还需双重确认                                             | 手动；先 test/sandbox，输出运行时商品映射                                             |
| `check-commerce-provisioning.mjs`         | 商品创建载荷、周期、币种、含税、幂等、漂移失败关闭与生产确认卡口                                                         | 自动：app-v2 `prebuild`                                                               |
| `gen-catalog-facts.mjs`                   | 岗位目录实算成落地页用的事实文件（`--check` 校验不过期）                                                                 | 自动：app-v2 `prebuild`（`--check`）                                                  |
| `check-prompts.mjs`                       | 前端产物无话术残留，任务名与工具名两边对得上                                                                             | 自动：app-v2 `postbuild`                                                              |
| `check-nokey.mjs`                         | 前端产物不夹带密钥                                                                                                       | 自动：app-v2 `postbuild`                                                              |
| `check-gen.mjs`                           | 用假上游把 `/api/gen`、`/api/agent` 真跑一遍；未声明外呼直接失败                                                         | 自动：PR CI；本地可单独运行                                                           |
| `check-genjson.mjs`                       | 上游流到一半断掉时，半截的 JSON 会自己再跑一次（只对这一种重来）                                                         | 自动：app-v2 `prebuild`                                                               |
| `run-check-tools.mjs` / `check-tools.mjs` | 在隔离浏览器中核对工具注册表、机会工作流、撤销和导出                                                                     | `npm run test:unit`                                                                   |
| `check-apply-flow.mjs`                    | 代填编排层：那条「看一眼、想一步、动一下」的循环走得对不对——编号跟着页面走、敏感项空着、登录墙不白花模型调用、提交拦得住 | 自动：app-v2 `prebuild`                                                               |
| `check-apply-agent.mjs`                   | 第二代代填那两只手：任意页面读成带编号的清单、按编号填得进点得准，提交键与密码框碰都不碰                                 | 自动：发布流水线（要 Chrome）；本地 `node scripts/check-apply-agent.mjs`              |
| `check-live-turns.mjs`                    | 实战助手轮次边界：外放禁用自动误触发、口令剥离、回答锁、请求排队、纠正重答、问答历史与三档停顿                           | 自动：app-v2 `prebuild`                                                               |
| `check-mock-closure.mjs`                  | 模拟面试闭环：显性语音入口、自动聚焦、完整报告留存与双份导出                                                             | 自动：app-v2 `prebuild`                                                               |

## 账号与本机数据

| 脚本                      | 管什么                                                                                                                         | 挂在哪                                                                                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check-account-scope.mjs` | 同一台浏览器换账号不许串号：换人时本机业务数据原子清空、设备设置留着、一轮同步飞在半空时不把上一个账号的东西推进新账号的云端行 | 手动（先起 app-v2 开发服务器，需本机 Chrome）。改 `lib/auth.ts`、`lib/local-owner.ts`、`lib/sync.ts`、`data/store.ts`、`data/chat.ts`、`lib/api.ts`、`lib/modules.ts`、`lib/account-prefs.ts` 必跑 |

开发服务器要在最后一次改源码之后启动。它给启动后改过的模块加 `?t=` 版本号，页面里会
同时活着两份实例，动作发生在一份上、断言读的是另一份，结果是全部转红而代码是对的。

## 岗位来源检查

`check-cn-jobs.mjs` 检查已接入的国内企业官方来源。企业官网岗位不建立本地全量索引，
由 Worker 在用户查询时实时搜索，并由 Worker 集成测试验证登录、搜索引用、官方链接
过滤和短时缓存。修改岗位来源后必须同时运行相应检查和 Worker 的岗位搜索测试。

## 其余按名字对应功能块

`check-agent`、`check-agent-loop`、`check-atlas-link`、`check-bundle`、`check-chat`、`check-diag`、`check-docx`、`check-editor`、`check-embed`、`check-fit`、`check-handoff`、`check-import`、`check-pipeline`、`check-relevance`、`check-resume-merge`、`check-resume-roundtrip`、`check-room`、`check-routes`、`check-share`、`check-sheet`、`check-shell`、`check-sync`——各自守一块功能（面试间、简历、分享、路由、同步等），改到哪块就跑哪个，跑法看各文件头部注释。

`node scripts/check-studio-performance.mjs` 自建隔离 Vite 与 Chromium，用虚构简历验证 1440px、390px 列表加载、屏幕外预览、模板滚动和完整纸面打开，记录浏览器布局次数与性能 trace。默认输出到 `/tmp/greenroom-studio-performance`，可用 `GR_PERF_OUT` 改目录；`--baseline` 记录修复前数据，`GR_PERF_BASELINE` 指向基线目录时额外逐字节核对缩略图和完整纸面截图。外部请求全部阻断，不访问账户或云端资料。此测试测量组件渲染，不代表线上 INP。

`node scripts/check-route-load.mjs` 用隔离 Chromium 验证真实路由分包模块：加载失败必须进入错误边界、不能无限重试；内容区失败后导航仍可用。`GR_STUDIO_DRAFT_ONLY=1 node scripts/check-studio-persistence.mjs` 聚焦未保存草稿的文档切换、导航和刷新恢复。两者仅用虚构数据。

`GR_BASE=http://127.0.0.1:5347 node scripts/check-cloud-auth-callback.mjs` 验证 Cloudflare 认证构建的实际登录按钮、回跳处理与路由守卫：成功后回到原账号页，无本机意图或无有效服务端会话时拒绝登录，密码找回保持重置入口。外部认证由隔离夹具接管，其他外部请求被阻断；正式发布在预览产物上自动运行，本机页面验收使用同一夹具与 CUA。

`GR_BASE=http://127.0.0.1:5396 node scripts/check-mfa-settings.mjs` 验证账号设置与真实认证 Worker 的两步验证链路。先在 `auth-worker/` 安装锁定依赖并运行 `npm run build`，再以 `VITE_CLOUD_AUTH_URL=http://127.0.0.1:8791` 启动独立 Vite 服务。脚本自建临时 D1、虚构密码和无密码账号，浏览器请求接入本地 Worker，其他外部请求全部阻断；覆盖 1440px 中文、390px 中英文、密码错误后继续、真实二维码与验证码、移除、限流、断网和状态加载失败后的恢复。截图位于 `auth-worker/test-results/mfa-settings/`。服务端密码策略回归为 `cd auth-worker && node --test tests/mfa-settings.test.mjs`，也随 `npm test` 执行。
## 法务与手册更新

`node scripts/gen-manual-facts.mjs` 更新中英文价格、奖励与消耗表；`--check` 校验与产品配置一致。
`node scripts/check-legal.mjs` 校验全部 22 页的日期、结构、链接、退款锚点和语言切换。
`node scripts/check-refund-deadline.mjs` 检查订单开通时间、历史回退、未开通状态及跨时区期限。
维护与运营请求流程见 [法务维护](../docs/legal-maintenance.md)。

`node scripts/check-job-import.mjs`：隔离浏览器内验证公开接口优先、真实扩展消息桥与后台读取命令、query/hash 身份匹配、标签页清理、权限与取消；使用隔离虚构网页及夸克公开岗位事故文本重放，覆盖登录入口误拦、结构/隐藏内容、Shadow DOM、异步加载、模态窗口、iframe、截断和旧扩展握手；不访问上游或消耗云端浏览器。

`node scripts/check-opportunity-intake.mjs`：隔离浏览器内运行实际新建机会弹窗，验证正文、链接和截图识别后核对、确认前不写入、重复检测、识别失败恢复、停止与关闭后的迟到结果、读图取消收口、焦点恢复和英文窄屏/矮屏操作可达性。来源读取、模型和工作区使用虚构边界，不访问真实账号或付费上游；真实产品入口仍需单独验收。

### 连续对话与记忆

- `node scripts/check-conversation-context.mjs`：离线检查持久检查点、原始记录保留、修改/撤回失效、停止后拒绝保存、跨设备记忆删除与账号清理；属于前端构建卡口。
- `node worker/test/evaluations/conversation-context.mjs --live`：显式运行的真实模型评估，只发送虚构对话；检查摘要保留约定与引用、纠正历史错误，以及仅在明确请求时编辑长期记忆。会产生模型用量，不在离线测试中运行。

### 经历导入回归

`npm run test:stories` 使用生产同一领域模块和真实 `/app/stories`，在虚构身份、简历、被拦截模型与同步接口中检查去重、并发唯一性、来源、候选恢复、操作身份、审阅、原子提交、撤销及键盘。不会访问真实模型或生产数据。桌面、窄屏与深色截图在 `reports/story-import/`。

Worker 对应门禁：`npm --prefix worker run test:integration -- test/integration/story-extraction.test.js`；真实本地 D1 与假上游验证领域结构失败释放、同操作重试和 Agent 父身份，不进行线上计费。

`node scripts/check-plan-settings.mjs http://127.0.0.1:<port> --focus-pricing` 使用隔离身份和被拦截的付款接口，检查四项圆角功能卡、顶栏材质与窄屏间距、购买说明的文字基线、Cover Flow 的完整边缘、首页直接选购、登录回跳保留方案、已购 BYOK 入口、中英文与 360px 短屏、地区价格、学生优惠及加油包限制。还覆盖普通导航回顶、前进后退与刷新恢复、锚点定位和手机卡片独立滚动；`--navigation-only` 可只运行滚动路径。付款接口全部拦截，不发起真实支付；浏览器运行错误保持严格检查。

检查采用 `VITE_CLOUD_AUTH_URL` 构建的本地预览时追加 `--cloud-auth`：使用对应来源的虚构会话并拦截刷新端点，避免把旧认证来源的测试令牌误当成产品登录状态。
