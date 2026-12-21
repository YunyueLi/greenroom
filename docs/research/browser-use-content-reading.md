# 2026-09-17：岗位内容读取

## 事故与证据

夸克公开岗位 `https://talent.quark.cn/off-campus/position-detail?lang=zh&positionId=100010200012` 在用户浏览器完整显示职责和要求，但 Greenroom 0.12.9 扩展将正文前 400 字中的“登录”入口判成登录墙，导入器直接丢弃正文。主线 0.12.10 只修改了登录规则，用户实际扩展仍为 0.12.9。网站发布不能证明扩展发布或用户已更新。

`scripts/fixtures/job-reading/quark-public.txt` 是 2026-09-17 从公开页面可见文本保存的标题、基本信息和完整职责要求，未包含账号或候选人资料。回归使用重建 HTML 重放这份文本，保留事故中的顶部登录入口；不是官网 DOM 的完整录制，也不是生产保存验收。

## 一手实现核对

本轮读取 browser-use 当前主线提交 `d8110c5ff87ccba887aaa726cdb780f2f84bef8d` 的以下源码；不宣称审阅了整个上游版本。

- [markdown_extractor.py](https://github.com/browser-use/browser-use/blob/d8110c5ff87ccba887aaa726cdb780f2f84bef8d/browser_use/dom/markdown_extractor.py)：统一从增强 DOM 生成内容，保留结构，记录内容统计与分段边界。
- [html_serializer.py](https://github.com/browser-use/browser-use/blob/d8110c5ff87ccba887aaa726cdb780f2f84bef8d/browser_use/dom/serializer/html_serializer.py)：沿 DOM、Shadow DOM 与 iframe 内容构建统一文档，排除非正文节点。
- 同时核对原研究基线 `fac707cccf7d7c2ccf743944499baeed916bf827` 的 [tools/service.py](https://github.com/browser-use/browser-use/blob/fac707cccf7d7c2ccf743944499baeed916bf827/browser_use/tools/service.py#L1101)：先提取内容再按任务处理，不在正文提取前使用“含登录文字”否决整页。

## 采纳与范围

1. 页面观察与业务判定分离。`extension/page-content.js` 是唯一的读取快照函数，既有页面、新开页面、队列收集共用；删除原 `grabFrame` 和固定二次等待。输入值不进入正文。保留可见标题、段落、列表和开放 Shadow DOM 的分发内容；每帧使用相同函数，合并时保持顶层身份。
2. 快照描述事实：协议版本、内容、截断及是否稳定。页面 readyState、aria-busy 和 DOM 变化决定观察，安静窗口 300ms、单次观察上限 8 秒；这是有界观察，不是完整性证明。不再从标题、登录链接、普通密码框推出“正文不可读”。真正的可见模态对话框限定当前读取范围。
3. 导入保留共用 JD 质量判定、解析及写入流程。快照未稳定或截断则不创建/覆盖；正文不再静默截成 30,000 字。表单代填仍保留原登录与敏感字段门禁，读取正文不代表允许填写登录表单。
4. 使用已有扩展 hello 握手核对 service worker 版本，最低 0.12.11；旧版、未安装、权限不足和不完整读取在聊天与管线入口有相同原因说明，准备写入之前返回。
5. 将同一岗位导入回归加入商店发布工作流，包清单显式包含新模块。权限不扩大，不引入云浏览器或 Python 运行时；这是针对 Chrome 扩展的实现，不是嵌入 browser-use。

## 不作保证的边界

- 开放 Shadow DOM 可读；关闭的 Shadow DOM、canvas 内绘制的正文不在本协议覆盖内。
- DOM 安静不等于官网没有后续请求；未声明忙碌状态且延后加载的页面仍可能需要重试。内容特征只能做质量筛选，不能证明发布者提供了全部岗位信息。
- 所有帧的读取受已授权站点及 Chrome 注入权限限制，不绕过登录、验证码或浏览器权限。
- 隔离回归、构建、打包通过后仍需分别验证网站发布、商店版本、用户实际安装版本，以及真实导入后刷新保留。任何一项未完成都不得汇报“线上已修好”。
