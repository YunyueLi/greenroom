# 实时助手收音与转写：现状与后续两步

托管流式转写（第一步）已实现：客户端三档收音全部接 `/api/transcribe` 的 WebSocket 中继
（见 `worker/src/index.js` 的 transcribeWS 与 `app-v2/src/live/listen.ts` 的 hosted 引擎），
登录即用，无需安装任何软件。本文记录当前上游配置及尚未实施的第二、三步；上游配置已于
2026-08-30 根据真实面试回归和官方平台能力复核。

## 上游配置（已定，2026-08-30 核实）

- **模型**：`qwen-audio-3.0-asr-flash-streaming`。相比旧的
  `paraformer-realtime-v2`，它支持热词、语言提示和上下文输入。客户端只从当前机会材料
  提取少量公司名、产品名和技术名作为临时提示，不发送整份材料给语音识别服务。
- **接入地址**：百炼自 2026 年起给每把新密钥配专属域名（`sk-ws-` 前缀密钥 + 形如
  `ws-XXXX.cn-beijing.maas.aliyuncs.com` 的 API Host，控制台成对给出）。worker 用
  `ASR_HOST` 这个 var 指定，只写主机名；留空回落通用域名。实测两个域名都存在
  `/api-ws/v1/inference` 路由（无凭据请求各返回 401，错误路径对照返回 404）。
- **计价**：0.00033 元/秒（约 1.19 元/小时）。向用户按分钟计 `listen_min`。

## 第二步：桌面壳系统音频采集（未实施）

目标：覆盖「戴耳机 + 桌面版会议软件 + 旧版浏览器」的剩余场景，删除整屏共享这个动作。

- **macOS**：Core Audio process tap（macOS 14.2+，`CATapDescription` +
  `AudioHardwareCreateProcessTap`），免驱动，一次「屏幕与系统录音」授权。Tauri 侧参考
  实现：pluely 的 `src-tauri/src/speaker/macos.rs`（cidre crate）；独立进程方案 audiotee。
- **Windows**：WASAPI loopback（`AUDCLNT_STREAMFLAGS_LOOPBACK`），免驱动免授权，
  Rust 侧用 wasapi crate。
- **接线**：Rust 采集 → 重采样 16kHz/16bit/单声道 → 经 Tauri 事件通道送 webview →
  复用 hosted 引擎既有的 PCM 泵与中继协议，服务端零改动。
- **未实施原因**：本机无 Rust 工具链，原生代码无法编译验证；未经编译与真机授权流程
  验证的采集代码不入库。实施时先 `rustup` 装稳定链，macOS 实机验证 TCC 授权与
  16kHz 重采样，Windows 需另一台机器或 CI 验证。

## 第三步：端侧内置转写（未实施，可行性已核）

目标：零边际成本的免费档与「音频不出本机」的隐私档，取代「用户自装 FunASR」。

- **唯一可行引擎**：sherpa-onnx（真流式、有官方中文/中英流式模型、WASM 与原生均可
  捆绑）。中文 int8 约 70MB，中英双语 int8 约 160–190MB，原生 CPU 实时率 0.088–0.15。
- **两个前置阻塞**，解决前不动工：
  1. 模型分发：权重需大陆可达的自有托管（R2 / OSS），HuggingFace 直连不可用；
     体积计入带宽成本。
  2. 浏览器 WASM 为单线程，无公开实测实时率，必须先在普通笔记本上实测（面试同时
     开视频会议的 CPU 争用是主要风险）；不达标则此路线只进桌面壳（原生多线程）。
- **接入位已预留**：`listen.ts` 的 `Engine` 枚举与 `startListening` 分发即扩展点，
  新引擎不动界面与触发逻辑。

## 暂不做

- 投机生成（断句确认前先行生成）：模型调用量增加 50–70%，等计量口径稳定后评估。
- 语义断句小模型（smart-turn 类）：当前「服务端静音断句 700ms + 到文即触发」已消掉
  最大等待，收益递减。

## 上线自测口径

每步发布前实测「面试官说完最后一个字 → 提词第一行上屏」的端到端延时并以实测数对外；
不引用宣称值。行业实测参照：商业同类普遍 2–5.5 秒，2–3 秒即第一梯队。
