/* ============================================================================
   真的在听
   ----------------------------------------------------------------------------
   这一套沿用早期实时助手已经验证过的协议、默认值和判定阈值；当前实现只服务托管
   应用：

   三挡转写引擎，自动选：
     FunASR（仅内部本机开发）  本地跑的达摩院 Paraformer 流式模型，中文准得多，
       尤其是 agent、harness 这类中英混的术语。离线、免费、音频不出本机。
       服务在 20_面试实时助手/asr_server.py，开 ws://127.0.0.1:8766。
       协议照原样：文本 "start" 开新句、二进制 16k 单声道 Int16 PCM、文本 "stop" 收尾；
       服务端回 {"text": "增量"}，拼起来就是整段。
     托管流式（登录后的默认）  音频经我们的服务端转发给受托的流式识别服务，
       边说边回字，任何来源的音频流都接得了。走 /api/transcribe 的 WebSocket 中继，
       登录即用，计入用量。
     浏览器转写（兜底）  没登录、也没起 FunASR 时用浏览器自带的语音识别。它只认
       系统默认输入，而且识别在浏览器厂商云端做，音频会离开本机——界面上照实说。

   模型加载要五到十秒，所以探测要重试：V1 是每 3 秒探一次、最多十次，先挂「浏览器
   转写」，探到了自动切「FunASR·高精度」。这里一样。

   听哪一路：
     外放      用麦克风收音箱里传出来的面试官声音，零配置，但会混进你自己和环境音。
     系统音频  经虚拟声卡（BlackHole 这类）直接从系统里收，最干净。设备名按 V1 那
       份正则认，认出来就自动选中。用浏览器转写时这一路不成立——它只认系统默认
       输入，得把系统默认输入也设成虚拟声卡，或者改用 FunASR。
     共享标签页  会议开在浏览器里时，直接拿被共享标签页的音频。这一路只有 FunASR
       能用（浏览器自带识别接不了外来音频流）。V1 没有这一挡，是这边多给的。
   拾音的三个开关（回声消除、降噪、自动增益）一律关掉：虚拟声卡送进来的信号会被
   回声消除当成回声抹掉。这一条是 V1 踩过的坑，注释也照抄过来。
   ============================================================================ */

import { freshToken, getSession } from "../lib/auth";
import { createHostedOperation, getBackend } from "../lib/api";
import type { AsrHintPack } from "./asr-context";

export type ListenSource = "speaker" | "system" | "tab";
export type Engine = "funasr" | "hosted" | "webspeech" | "none";

export type ListenState =
  /** 没在听 */
  | "off"
  /** 正在要权限 / 正在起 */
  | "starting"
  /** 真在听 */
  | "on"
  /** 用户拒了权限，或者共享时没勾音频 */
  | "denied"
  /** 两挡引擎都没有 */
  | "unsupported"
  /** 这一路要能转写的密钥（或本机 FunASR），两样都没有 */
  | "needs-transcriber"
  /** 其他出错，detail 里带原因 */
  | "error";

export interface ListenHandlers {
  /** 还没定下来的那半句，只用来显示 */
  onInterim(text: string): void;
  /** 定下来的一段转写（FunASR 是增量，浏览器转写是一整句） */
  onText(text: string): void;
  /** 0..1 的实时音量 */
  onLevel(v: number): void;
  onState(s: ListenState, detail?: string): void;
}

export interface Listener {
  stop(): void;
}

const ASR_KEY = "gr_live_asr";
export const DEFAULT_ASR_URL = "ws://127.0.0.1:8766";

export function asrUrl(): string {
  try {
    return localStorage.getItem(ASR_KEY) || DEFAULT_ASR_URL;
  } catch {
    return DEFAULT_ASR_URL;
  }
}

/**
 * 该不该去探本机那个转写服务。
 *
 * 探测只用于内部本机开发。问题在于**托管站上每个访客一进这一屏就探一次**，而访客机器上不会有
 * 这个服务，于是每个人的控制台都留一行连接被拒的报错，页面还顺手敲了一下访客自己的
 * 本机端口——这两件都不该发生在一个访客身上。（2026.08.13 给线上做体检时量到的：
 * 十二条路由只有这一条带控制台报错。）
 *
 * 只有从 localhost、127.0.0.1 或 .local 打开的内部开发页面可以探测；正式产品即使
 * 残留了旧 `gr_live_asr` 配置也不会连接任何回环或用户指定地址。
 */
export function shouldProbeAsr(): boolean {
  if (typeof location === "undefined") return false;
  const h = location.hostname;
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".local");
}
export function setAsrUrl(url: string) {
  try {
    if (url.trim()) localStorage.setItem(ASR_KEY, url.trim());
    else localStorage.removeItem(ASR_KEY);
  } catch {
    /* 无痕模式下写不进，不影响这次会话 */
  }
}

/* ---- 浏览器自带的语音识别：DOM 类型里没有，按用到的部分声明 ------------------- */

interface SpeechAlt {
  transcript: string;
}
interface SpeechResult {
  readonly isFinal: boolean;
  readonly length: number;
  [i: number]: SpeechAlt;
}
interface SpeechResultList {
  readonly length: number;
  [i: number]: SpeechResult;
}
interface SpeechEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechResultList;
}
interface SpeechErrEvent extends Event {
  readonly error: string;
}
interface SpeechRec extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: SpeechErrEvent) => void) | null;
  onend: (() => void) | null;
}
type SpeechRecCtor = new () => SpeechRec;

function speechCtor(): SpeechRecCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechRecCtor; webkitSpeechRecognition?: SpeechRecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  return !!speechCtor();
}

/* ---- 引擎探测 ---------------------------------------------------------------- */

/**
 * 探 FunASR 起没起。模型加载要几秒，所以扑空要重试——V1 是每 3 秒一次、最多十次。
 * 期间先按浏览器转写算，探到了再切过去。返回的函数用于中途取消（离开这一屏时）。
 */
export function probeEngine(onEngine: (e: Engine) => void): () => void {
  let cancelled = false;
  let timer = 0;
  /* 登录后转写由服务端提供（托管流式），优先于浏览器自带识别；本机 FunASR 仍最优先 */
  const fallback: Engine = getSession() ? "hosted" : speechSupported() ? "webspeech" : "none";
  onEngine(fallback);
  /* 没有理由探本机的话，就停在浏览器这一档，一个端口都不敲。见 shouldProbeAsr。 */
  if (!shouldProbeAsr()) return () => { cancelled = true; };
  const tryOnce = (n: number) => {
    if (cancelled) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(asrUrl());
    } catch {
      onEngine(fallback);
      return;
    }
    ws.onopen = () => {
      try {
        ws.close();
      } catch {
        /* 已经关了 */
      }
      if (!cancelled) onEngine("funasr");
    };
    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        /* 已经关了 */
      }
      if (cancelled) return;
      if (n < 10) timer = window.setTimeout(() => tryOnce(n + 1), 3000);
      else onEngine(fallback);
    };
  };
  tryOnce(0);
  return () => {
    cancelled = true;
    if (timer) window.clearTimeout(timer);
  };
}

/* ---- 输入设备 ---------------------------------------------------------------- */

export interface AudioDevice {
  id: string;
  label: string;
  loopback: boolean;
}

/** 虚拟声卡的设备名。这份正则照 V1 原样搬过来 */
const LOOPBACK =
  /blackhole|loopback|soundflower|vb[\s-]?(audio|cable)|virtual|aggregate|多输出|聚合|系统音频|立体声混音|stereo mix/i;

export function isLoopback(label: string): boolean {
  return LOOPBACK.test(label || "");
}

/**
 * 列出能选的输入设备。没给过权限时浏览器把设备名留空——要看到名字得先要一次
 * 麦克风权限。但「要权限」必须发生在用户自己点了某个按钮之后：原来这里默认就去要，
 * 设置屏一挂载浏览器就弹授权框，用户什么都还没点。所以拆成两档：
 * escalate=false（默认）只枚举、绝不弹框；用户主动选了需要设备名的那条路
 * （系统声音、重试麦克风）再用 escalate=true。
 */
export async function listInputs(escalate = false): Promise<AudioDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const read = async () =>
    (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
  let ins = await read();
  if (escalate && ins.length && !ins.some((d) => d.label)) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      ins = await read();
    } catch {
      /* 拒了就只能给编号 */
    }
  }
  return ins
    .filter((d) => d.deviceId && d.deviceId !== "default")
    .map((d) => ({ id: d.deviceId, label: d.label || d.deviceId.slice(0, 8), loopback: isLoopback(d.label) }));
}

/** 拾音约束。三个自动处理全关：虚拟声卡的信号会被回声消除当成回声抹掉。 */
function constraints(deviceId: string): MediaStreamConstraints {
  const audio: MediaTrackConstraints = {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
  if (deviceId) audio.deviceId = { exact: deviceId };
  return { audio };
}

/* ---- 采音 → PCM → FunASR ------------------------------------------------------ */

function downsample(buf: Float32Array<ArrayBufferLike>, inRate: number, outRate: number): Float32Array<ArrayBufferLike> {
  if (outRate >= inRate) return buf;
  const r = inRate / outRate;
  const n = Math.floor(buf.length / r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf[Math.floor(i * r)];
  return out;
}

interface Pump {
  stop(): void;
}

/** 把一路音频流打成 16k Int16 PCM 往 socket 里灌，同时报实时音量。 */
function pump(stream: MediaStream, ws: WebSocket, onLevel: (v: number) => void): Pump {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx({ sampleRate: 16000 });
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  const inRate = ctx.sampleRate;
  const src = ctx.createMediaStreamSource(stream);
  const node = ctx.createScriptProcessor(4096, 1, 1);
  // 接到一个哑增益再接出口：不接出口这个节点不会被调度
  const mute = ctx.createGain();
  mute.gain.value = 0;
  src.connect(node);
  node.connect(mute);
  mute.connect(ctx.destination);
  node.onaudioprocess = (e) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    let f: Float32Array<ArrayBufferLike> = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    onLevel(Math.min(1, Math.sqrt(sum / f.length) * 4));
    if (inRate !== 16000) f = downsample(f, inRate, 16000);
    const i16 = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]));
      i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    ws.send(i16.buffer);
  };
  return {
    stop() {
      node.onaudioprocess = null;
      try {
        node.disconnect();
      } catch {
        /* 已经断了 */
      }
      ctx.close().catch(() => {});
    },
  };
}

/** 只报音量，不转写。浏览器转写那一路的波形靠它。 */
function meter(stream: MediaStream, onLevel: (v: number) => void): Pump {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.frequencyBinCount);
  let raf = 0;
  let last = -1;
  const tick = () => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    const q = Math.round(Math.min(1, Math.sqrt(sum / buf.length) * 4) * 20) / 20;
    if (q !== last) {
      last = q;
      onLevel(q);
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  return {
    stop() {
      cancelAnimationFrame(raf);
      ctx.close().catch(() => {});
    },
  };
}

/** 拿一路音频：外放（以及选了虚拟声卡输入的系统声音）走输入设备；共享标签页走
 *  屏幕共享；没选输入设备的系统声音走「共享整个屏幕 + 系统音频」——Windows 的
 *  Chrome 长期支持，macOS 要 Chrome 141 与 macOS 14.2 以上，旧环境仍可用虚拟声卡。 */
async function grabStream(source: ListenSource, deviceId: string): Promise<MediaStream> {
  if (source === "speaker" || (source === "system" && deviceId)) {
    return navigator.mediaDevices.getUserMedia(constraints(deviceId));
  }
  const opts: DisplayMediaStreamOptions & { systemAudio?: "include" } = { video: true, audio: true };
  if (source === "system") opts.systemAudio = "include";
  const s = await navigator.mediaDevices.getDisplayMedia(opts);
  const audio = s.getAudioTracks();
  if (!audio.length) {
    s.getTracks().forEach((t) => t.stop());
    throw new Error("no-audio-track");
  }
  // 画面不用，立刻停掉
  s.getVideoTracks().forEach((t) => t.stop());
  return new MediaStream(audio);
}

/* ---- FunASR ------------------------------------------------------------------ */

function startFunasr(source: ListenSource, deviceId: string, h: ListenHandlers): Listener {
  let alive = true;
  let ws: WebSocket | null = null;
  let p: Pump | null = null;
  let stream: MediaStream | null = null;
  h.onState("starting");

  (async () => {
    const sock = new WebSocket(asrUrl());
    sock.binaryType = "arraybuffer";
    await new Promise<void>((res, rej) => {
      sock.onopen = () => res();
      sock.onerror = () => rej(new Error("asr-down"));
    });
    if (!alive) {
      sock.close();
      return;
    }
    ws = sock;
    sock.send("start");
    sock.onmessage = (ev) => {
      try {
        const d = JSON.parse(String(ev.data)) as { text?: string };
        if (d.text && alive) h.onText(d.text);
      } catch {
        /* 不是 JSON 就不管 */
      }
    };
    stream = await grabStream(source, deviceId);
    if (!alive) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    // 用户在共享条上按「停止共享」，等于结束聆听
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (alive) h.onState("off");
    });
    p = pump(stream, sock, h.onLevel);
    h.onState("on");
  })().catch((e: unknown) => {
    if (!alive) return;
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "asr-down") h.onState("needs-transcriber");
    else if (msg === "no-audio-track") h.onState("denied", "no-audio-track");
    else if (/permission|denied|notallowed/i.test(msg)) h.onState("denied");
    else h.onState("error", msg);
  });

  return {
    stop() {
      alive = false;
      try {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send("stop");
      } catch {
        /* socket 已经断了 */
      }
      p?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      // 让 stop 有机会送出去再关
      const sock = ws;
      window.setTimeout(() => {
        try {
          sock?.close();
        } catch {
          /* 已经关了 */
        }
      }, 400);
      h.onLevel(0);
      h.onState("off");
    },
  };
}

/* ---- 浏览器自带识别 ----------------------------------------------------------- */

function startWebSpeech(lang: "zh" | "en", deviceId: string, h: ListenHandlers): Listener {
  const Ctor = speechCtor();
  if (!Ctor) {
    h.onState("unsupported");
    return { stop() {} };
  }
  let alive = true;
  let m: Pump | null = null;
  let stream: MediaStream | null = null;
  const rec = new Ctor();
  rec.lang = lang === "zh" ? "zh-CN" : "en-US";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  h.onState("starting");

  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const text = (r[0]?.transcript ?? "").trim();
      if (!text) continue;
      if (r.isFinal) h.onText(text);
      else interim += text;
    }
    h.onInterim(interim);
  };
  rec.onerror = (e) => {
    // no-speech / aborted 是常态：静一会儿它就报一次，接着起就行
    if (e.error === "no-speech" || e.error === "aborted") return;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      alive = false;
      h.onState("denied");
      return;
    }
    h.onState("error", e.error);
  };
  rec.onend = () => {
    if (!alive) return;
    try {
      rec.start();
    } catch {
      /* 起太快会抛，下一次 onend 再试 */
    }
  };

  // 波形要另开一路：自带识别不给音频数据
  navigator.mediaDevices
    ?.getUserMedia(constraints(deviceId))
    .then((s) => {
      if (!alive) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = s;
      m = meter(s, h.onLevel);
    })
    .catch(() => {
      /* 波形没了不影响识别，识别自己也会要权限 */
    });

  try {
    rec.start();
    h.onState("on");
  } catch (e) {
    h.onState("error", e instanceof Error ? e.message : String(e));
  }

  return {
    stop() {
      alive = false;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* 已经停了 */
      }
      m?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      h.onLevel(0);
      h.onState("off");
    },
  };
}

/* ---- 托管流式转写：登录后由服务端接流式识别，边说边回字 ----------------------- */

/** 中继地址：与生成接口同源，只是换成 WebSocket。 */
function relayUrl(): string {
  return getBackend().base.replace(/^http/, "ws") + "/api/transcribe";
}

function startHosted(
  source: ListenSource,
  deviceId: string,
  lang: "zh" | "en",
  hints: AsrHintPack | undefined,
  h: ListenHandlers,
): Listener {
  let alive = true;
  let ws: WebSocket | null = null;
  let p: Pump | null = null;
  let stream: MediaStream | null = null;
  let inner: Listener | null = null;
  h.onState("starting");

  (async () => {
    const token = await freshToken().catch(() => null);
    if (!token) throw new Error("login");
    const operation = createHostedOperation("transcribe");
    const sock = new WebSocket(relayUrl());
    sock.binaryType = "arraybuffer";
    await new Promise<void>((res, rej) => {
      sock.onopen = () => res();
      sock.onerror = () => rej(new Error("relay-down"));
    });
    if (!alive) {
      sock.close();
      return;
    }
    sock.send(JSON.stringify({
      type: "start",
      token,
      operation_id: operation.operationId,
      lang,
      vocabulary: hints?.vocabulary ?? [],
      context: hints?.context ?? "",
    }));
    await new Promise<void>((res, rej) => {
      sock.onmessage = (ev) => {
        try {
          const d = JSON.parse(String(ev.data)) as { type?: string; kind?: string; code?: string };
          if (d.type === "ready") res();
          else if (d.type === "error") rej(new Error((d.kind || "server") + (d.code ? ` (${d.code})` : "")));
        } catch {
          /* 读不懂的帧，等下一条 */
        }
      };
      sock.onclose = () => rej(new Error("relay-down"));
    });
    if (!alive) {
      sock.close();
      return;
    }
    ws = sock;
    sock.onclose = () => {
      if (alive) h.onState("error", "relay-down");
    };
    sock.onmessage = (ev) => {
      if (!alive) return;
      try {
        const d = JSON.parse(String(ev.data)) as { type?: string; text?: string; kind?: string; code?: string };
        if (d.type === "partial") h.onInterim(d.text || "");
        else if (d.type === "final" && d.text) {
          h.onInterim("");
          h.onText(d.text);
        } else if (d.type === "error") h.onState("error", (d.kind || "server") + (d.code ? ` (${d.code})` : ""));
      } catch {
        /* 忽略读不懂的帧 */
      }
    };
    stream = await grabStream(source, deviceId);
    if (!alive) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (alive) h.onState("off");
    });
    p = pump(stream, sock, h.onLevel);
    h.onState("on");
  })().catch((e: unknown) => {
    if (!alive) return;
    const msg = e instanceof Error ? e.message : String(e);
    /* 中继连不上（没部署密钥、服务端落后）：麦克风路径退回浏览器自带识别，
       共享音频路径退不了（浏览器识别接不了外来音频流），如实报错。 */
    if (msg === "relay-down" && (source === "speaker" || (source === "system" && deviceId)) && speechSupported()) {
      inner = startWebSpeech(lang, deviceId, h);
      return;
    }
    if (msg === "login" || msg === "no-asr") h.onState("needs-transcriber");
    else if (msg === "no-credits") h.onState("error", "no-credits");
    else if (msg === "no-audio-track") h.onState("denied", "no-audio-track");
    else if (/permission|denied|notallowed/i.test(msg)) h.onState("denied");
    else h.onState("error", msg);
  });

  return {
    stop() {
      alive = false;
      if (inner) {
        inner.stop();
        return;
      }
      try {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "stop" }));
      } catch {
        /* 已断 */
      }
      p?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      // 给「stop → 服务端收尾」留一点时间再关
      const sock = ws;
      window.setTimeout(() => {
        try {
          sock?.close();
        } catch {
          /* 已关 */
        }
      }, 600);
      h.onLevel(0);
      h.onState("off");
    },
  };
}

export interface ListenOpts {
  engine: Engine;
  source: ListenSource;
  deviceId: string;
  lang: "zh" | "en";
  /** 会话级专有名词；只发短词与 400 字内的上下文，不复制整份材料。 */
  hints?: AsrHintPack;
}

/** 开始听。返回的 stop 会把权限、音频节点、socket 一起收干净。 */
export function startListening(o: ListenOpts, h: ListenHandlers): Listener {
  if (o.engine === "funasr") return startFunasr(o.source, o.deviceId, h);
  if (o.engine === "none") {
    h.onState("unsupported");
    return { stop() {} };
  }
  if (o.engine === "hosted") return startHosted(o.source, o.deviceId, o.lang, o.hints, h);
  // 浏览器自带识别只认系统默认输入：共享标签页和整屏共享要么使用内部 FunASR，
  // 要么登录使用托管转写。
  if (o.source === "tab" || (o.source === "system" && !o.deviceId)) {
    h.onState("needs-transcriber");
    return { stop() {} };
  }
  return startWebSpeech(o.lang, o.deviceId, h);
}

/* ---- 噪声与静音判定：阈值照 V1 --------------------------------------------- */

/** 单字和这些语气词不算内容，不往待问里攒 */
const NOISE = ["嗯", "啊", "哦", "呃", "嗯嗯", "谢谢", "你好", "喂"];
export function isNoise(s: string): boolean {
  const t = s.trim();
  return t.length <= 1 || NOISE.includes(t);
}

/** 出了提词之后多久内又听到话，算面试官还没问完，可以并进上一问 */
export const MERGE_WINDOW_MS = 12000;
