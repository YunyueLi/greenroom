/* ============================================================================
   实时提词的演示回放
   ----------------------------------------------------------------------------
   落地页把产品的第二块屏原样嵌了进来。问题是这一屏本来要等主窗口广播：没有真会话
   的时候它只显示一行「等待连接」，嵌在页面上就是一块黑的死屏 —— 而实时提词恰好是
   这个产品最该被看到的一刻。

   这里回放一段面试：计时在走、判定到问题、答案一段段流出来、音量条跟着跳。
   走的是产品自己的那份状态和那套界面，一个像素都不是另画的 —— 唯一被替换的是
   转写来源：麦克风换成一段写定的台词。参照站首屏的产品演示也是这么做的。

   两条纪律：
   - 只改本地状态，不上广播通道（setLocalLive）。否则有人正在另一个标签页面试，
     落地页一嵌进来就把他的提词冲没了。
   - 台词只讲那位虚构候选人自己的事（评测那条缺口）。公司名可以是真的，人一律不是。
   ============================================================================ */

import { setLocalLive, resetLocalLive, type LiveExchange, type LiveTurn } from "./session-store";
import { tr, type Lang } from "../i18n";
import { secureRandomUuid } from "../lib/secure-id";

/** 一问一答算一拍。答案按 \n 分行写，格式跟产品里模型回的那份一致。 */
const BEATS = [
  { q: "dm_q1", a: "dm_a1", extra: { label: "dm_x1_k", text: "dm_x1" } },
  { q: "dm_q2", a: "dm_a2", extra: null },
] as const;

/** 答案一段一段冒出来的节奏：按行推，行内再切几刀，看着像在生成而不是一下贴上 */
function chunks(text: string): string[] {
  const out: string[] = [];
  let acc = "";
  for (const line of text.split("\n")) {
    /* 一行太长就在标点处断开，断点落在标点后面 —— 断在词中间会看出是按字数切的 */
    const parts = line.split(/(?<=[，。；、,.;:])/);
    for (const part of parts) {
      acc += part;
      out.push(acc);
    }
    acc += "\n";
  }
  return out;
}

/**
 * 放一遍，放完接着下一拍，循环。
 * 返回停止函数：组件卸载时必须调，否则计时器和状态会留在那儿继续跑。
 */
export function playDemoSession(lang: Lang): () => void {
  let stopped = false;
  const timers = new Set<number>();
  let raf = 0;
  let exchanges: LiveExchange[] = [];
  let turns: LiveTurn[] = [];

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        resolve();
      }, ms);
      timers.add(id);
    });

  /* 音量条：真会话里这个数由麦克风来。这里给一条有起伏的曲线，
     不是随机噪声 —— 随机跳看着像坏了，起伏才像有人在说话。 */
  const startedAt = Date.now();
  const wave = () => {
    if (stopped) return;
    const t = (Date.now() - startedAt) / 1000;
    const level = 0.18 + 0.3 * Math.abs(Math.sin(t * 2.1)) + 0.14 * Math.abs(Math.sin(t * 5.7));
    setLocalLive({ level: Math.min(1, level) });
    raf = requestAnimationFrame(wave);
  };

  const run = async () => {
    setLocalLive({
      role: tr(lang, "dm_role"),
      startedAt,
      listening: "on",
      engine: "webspeech",
      source: "speaker",
      question: "",
      answer: "",
      extra: [],
      turns: [],
      exchanges: [],
      turnPhase: "collecting",
      committed: "",
      pending: "",
      interim: "",
      merge: "",
      err: null,
      busy: false,
    });
    raf = requestAnimationFrame(wave);

    for (let i = 0; !stopped; i = (i + 1) % BEATS.length) {
      const beat = BEATS[i];
      const question = tr(lang, beat.q);
      const answer = tr(lang, beat.a);
      const id = `demo:${secureRandomUuid()}`;

      /* 先是听见半句（识别还没定），再定成整句 —— 产品里就是这两步 */
      const half = question.slice(0, Math.max(6, Math.round(question.length * 0.55)));
      await sleep(900);
      if (stopped) break;
      setLocalLive({ interim: half });
      await sleep(700);
      if (stopped) break;

      turns = [...turns, { speaker: "them", kind: "q", text: question, t: stampForDemo(startedAt) }];
      const exchange: LiveExchange = {
        id,
        operationId: `demo-operation-${i}`,
        question,
        answer: "",
        extra: [],
        err: null,
        status: "generating",
        t: stampForDemo(startedAt),
      };
      exchanges = [...exchanges, exchange].slice(-6);
      setLocalLive({
        question,
        interim: "",
        committed: question,
        answer: "",
        extra: [],
        busy: true,
        turns,
        exchanges,
      });
      await sleep(600);
      if (stopped) break;

      for (const part of chunks(answer)) {
        if (stopped) break;
        exchanges = exchanges.map((x) => x.id === id ? { ...x, answer: part } : x);
        setLocalLive({ answer: part, exchanges });
        await sleep(58);
      }
      if (stopped) break;
      exchanges = exchanges.map((x) => x.id === id ? { ...x, answer, status: "ready" } : x);
      setLocalLive({ answer, busy: false, exchanges });

      /* 追问那段：真会话里是按了快捷指令才有，这里在答案落定之后补上 */
      if (beat.extra) {
        await sleep(1400);
        if (stopped) break;
        const extra = [{ label: tr(lang, beat.extra.label), text: tr(lang, beat.extra.text) }];
        exchanges = exchanges.map((x) => x.id === id ? { ...x, extra } : x);
        setLocalLive({ extra, exchanges });
      }

      await sleep(5200);
    }
  };

  void run();

  return () => {
    stopped = true;
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
    cancelAnimationFrame(raf);
    resetLocalLive();
  };
}

function stampForDemo(startedAt: number): string {
  const s = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
