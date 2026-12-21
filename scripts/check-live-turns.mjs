#!/usr/bin/env node

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "../app-v2/node_modules/typescript/lib/typescript.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

async function loadPure(path) {
  const source = await read(path);
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

const control = await loadPure("app-v2/src/live/turn-control.ts");
const asrContext = await loadPure("app-v2/src/live/asr-context.ts");

console.log("一、外放绝不走静音自动触发");
assert.equal(control.isMixedSource("speaker"), true);
assert.equal(control.isMixedSource("tab"), false);
assert.equal(control.isMixedSource("system"), false);
assert.equal(control.effectiveTriggerMode("speaker", "auto"), "phrase");
assert.equal(control.effectiveTriggerMode("speaker", "manual"), "manual");
assert.equal(control.effectiveTriggerMode("tab", "auto"), "auto");
assert.equal(control.effectiveTriggerMode("tab", "phrase"), "auto");
console.log("  ✓ 旧的外放 auto 偏好会安全降级，隔离音源不受影响");

console.log("二、口令从问题中剥离");
assert.deepEqual(control.matchWakePhrase("你为什么想来我们公司？让我想想", "zh"), {
  before: "你为什么想来我们公司",
  phrase: "让我想想",
});
assert.deepEqual(control.matchWakePhrase("Let me think", "en"), { before: "", phrase: "let me think" });
assert.equal(control.matchWakePhrase("请介绍一下这个项目", "zh"), null);
console.log("  ✓ 中英文口令识别，口令本身不会发给模型");

console.log("二点五、同一段外放声音按轮次走唯一通道");
assert.deepEqual(control.routeTranscript({
  source: "speaker", phase: "collecting", mode: "phrase", pending: "请介绍这个项目", text: "让我想想",
  incremental: false, lang: "zh",
}), { kind: "wake", question: "请介绍这个项目", phrase: "让我想想" });
assert.deepEqual(control.routeTranscript({
  source: "speaker", phase: "answering", mode: "phrase", pending: "", text: "这个项目里我负责增长",
  incremental: false, lang: "zh",
}), { kind: "candidate", text: "这个项目里我负责增长" });
assert.deepEqual(control.routeTranscript({
  source: "system", phase: "answering", mode: "auto", pending: "", text: "再讲讲结果",
  incremental: false, lang: "zh",
}), { kind: "collect", text: "再讲讲结果" });
console.log("  ✓ 外放回答只能进“我”；隔离音源仍能收取面试官追问");

console.log("二点六、下一问只能在答案收尾后显式打开");
assert.equal(control.canStartNextTurn({ phase: "answering", busy: true, answerStatus: "generating" }), false);
assert.equal(control.canStartNextTurn({ phase: "answering", busy: false, answerStatus: "ready" }), true);
assert.equal(control.canStartNextTurn({ phase: "answering", busy: false, answerStatus: "failed" }), true);
assert.equal(control.canStartNextTurn({ phase: "collecting", busy: false, answerStatus: "ready" }), false);
console.log("  ✓ 生成中、未锁定或重复触发都不能提前开放候选人回答");

console.log("三、静音阈值只有三个经过产品验证的档位");
assert.deepEqual([...control.PAUSE_PRESETS], [1000, 1600, 2200]);
assert.equal(control.isPausePreset(1600), true);
assert.equal(control.isPausePreset(700), false);
console.log("  ✓ 1.0 / 1.6 / 2.2 秒可调，旧的 0.7 秒不再可选");

console.log("三点五、会话术语进入转写增强而不是整份材料");
const hints = asrContext.buildAsrHints([
  "Caspian", "DeepSeek", "AI 产品经理", "HR 初筛",
  "我负责 MiroFish，对标 Palantir，使用 GraphRAG 与 Pre-A 融资材料。 responsible for product work",
]);
assert.equal(hints.vocabulary.includes("MiroFish"), true);
assert.equal(hints.vocabulary.includes("Palantir"), true);
assert.equal(hints.vocabulary.includes("GraphRAG"), true);
assert.ok(hints.context.length <= 400);
assert.equal(hints.context.includes("我负责"), false);
assert.equal(hints.vocabulary.includes("responsible"), false);
assert.deepEqual(asrContext.buildAsrHints([]), { vocabulary: [], context: "" });
console.log("  ✓ MiroFish / Palantir / GraphRAG 作为短热词注入，正文不整段复制");

const [overlay, store, second, appContext, liveSession, workerIndex, workerAi, workerBilling, workerTranscribe, i18n, liveCss, tokens] = await Promise.all([
  read("app-v2/src/live/LiveOverlay.tsx"),
  read("app-v2/src/live/session-store.ts"),
  read("app-v2/src/live/SecondDevice.tsx"),
  read("app-v2/src/components/shell/app-context.tsx"),
  read("app-v2/src/lib/live-session.ts"),
  read("worker/src/index.js"),
  read("worker/src/ai/index.js"),
  read("worker/src/billing/credits.js"),
  read("worker/src/transcribe/ws-relay.js"),
  read("app-v2/src/i18n.tsx"),
  read("app-v2/src/styles/live.css"),
  read("app-v2/src/styles/tokens.css"),
]);
const worker = [workerIndex, workerAi, workerBilling, workerTranscribe].join("\n");

console.log("三点六、浮层从完整标题栏移动，正文与控件不参与拖动");
assert.match(overlay, /const startOverlayDrag = useCallback\(\(event: React\.PointerEvent<HTMLElement>\)/);
assert.match(overlay, /window\.addEventListener\("pointermove", onMove\)/);
assert.match(overlay, /className="live-pill-main live-drag-surface" onPointerDown=\{startOverlayDrag\}/);
assert.match(overlay, /className=\{inPopout \? "live-head-main" : "live-head-main live-drag-surface"\}[\s\S]{0,100}onPointerDown=\{inPopout \? undefined : onMoveStart\}/);
assert.match(overlay, /className="cockpit-head-main live-drag-surface" onPointerDown=\{onMoveStart\}/);
assert.match(overlay, /className="live-opacity"[\s\S]{0,240}type="range"/);
console.log("  ✓ 收起、回答卡和实时面板均提供大面积标题栏拖动区；滑杆、按钮与正文保持独立");

console.log("三点七、实时会话固定使用启动时的简历 artifact");
assert.match(overlay, /const session = useLiveAsk\(oppId, live\)/);
assert.match(overlay, /const frozenResume = useRef<\{ text: string; artifactId: string \} \| null>\(null\)/);
assert.match(overlay, /if \(liveState === "off"\) frozenResume\.current = null/);
assert.match(overlay, /export function captureLiveResume[\s\S]{0,300}text: currentResumeText\(workspace\)/);
assert.match(overlay, /else if \(!frozenResume\.current\)[\s\S]{0,120}captureLiveResume\(\)/);
assert.match(overlay, /resume: resumeWith\(sessionResumeText\)/);
assert.match(overlay, /\[opp, me\.name, sessionResumeText, stories, liveRound\]/);
console.log("  ✓ 工作台中途切换版本不会改变本场回答与转写热词的简历依据");

console.log("四、回答锁与请求生命周期");
assert.match(overlay, /route\.kind === "candidate"[\s\S]{0,160}pushHeard\(route\.text, "you"\)[\s\S]{0,100}candidateRef\.current\(route\.text\)[\s\S]{0,80}return;/);
assert.match(overlay, /pushQuestion\(question, isMixedSource\(liveSource\), \{ exchangeId, operationId: operation\.operationId \}\)/);
assert.match(overlay, /const operationParent = createHostedOperation\(`live-\$\{kind\}`\)[\s\S]{0,120}childHostedOperation\(operationParent, "answer"\)/);
assert.match(overlay, /beginHostedUserOperation\(operationParent, "live", undefined, ac\.signal\)/);
assert.match(overlay, /await completeHostedUserOperation\(operationParent, ac\.signal\)/);
assert.match(store, /canStartNextTurn\(\{ phase: snap\.turnPhase, busy: snap\.busy, answerStatus: current\?\.status \}\)/);
assert.doesNotMatch(overlay, /setTurnPhase\("collecting"\)/);
assert.match(overlay, /className="live-chip is-next"[\s\S]{0,100}disabled=\{!canStartNext\}/);
assert.match(overlay, /parsed\.opener \|\| t\("live_preparing"\)/);
assert.match(overlay, /function correct\([\s\S]{0,300}abortRef\.current\?\.abort\(\)/);
const normalSend = overlay.slice(overlay.indexOf("function send("), overlay.indexOf("function correct("));
assert.doesNotMatch(normalSend, /abortRef\.current\?\.abort/);
assert.match(overlay, /queuedQuestion\.current = q/);
assert.match(liveSession, /if \(!answer\) throw new ApiError\("bad-reply", "empty live answer"\)/);
assert.match(overlay, /recordCandidate[\s\S]{0,400}updateHistoryAnswer\(spokenRef\.current\)/);
console.log("  ✓ 候选人回答只记为“我”并进入追问上下文；只有明确纠正可中止请求");

console.log("五、答案历史与缓冲清理");
assert.match(store, /exchanges: \[\.\.\.snap\.exchanges, exchange\]\.slice\(-30\)/);
assert.match(store, /export function clearPending\(\)[\s\S]{0,120}pending: "", interim: "", merge: ""/);
assert.match(overlay, /function AnswerHistory\(/);
assert.match(overlay, /<details className="live-history-item"/);
assert.match(liveCss, /\.pipw \.live-card\[data-layout="two"\] \.live-history[\s\S]{0,80}grid-column: 1 \/ -1/);
assert.match(second, /live\.exchanges\.length > 1/);
console.log("  ✓ 旧问答追加保存且逐轮折叠；宽版提词窗不再把历史挤进单侧；第二屏仍可回看");

console.log("五点五、当前建议回答拥有明确主操作，回答依据按需展开");
assert.match(overlay, /className="live-q-generate"/);
assert.match(overlay, /t\(busy \? "live_generating" : out \? "live_regenerate" : "live_generate"\)/);
assert.match(overlay, /const \[sourcesOpen, setSourcesOpen\] = useState\(false\)/);
assert.match(overlay, /aria-expanded=\{sourcesOpen\}[\s\S]{0,120}aria-controls="cockpit-answer-sources"/);
assert.match(overlay, /\{sourcesOpen && <section id="cockpit-answer-sources"/);
assert.match(liveCss, /\.cockpit-grid \{[\s\S]{0,180}grid-template-columns: minmax\(250px, 0\.72fr\) minmax\(0, 1\.28fr\)/);
assert.match(liveCss, /\.cockpit-grid\.is-sources-open[\s\S]{0,160}minmax\(210px, 0\.78fr\)/);
console.log("  ✓ 生成/重新生成始终贴着当前问题；P2 默认两栏，回答依据展开后才出现第三栏");

console.log("五点六、独立提词窗与应用内浮层互斥");
assert.match(overlay, /const inlineHidden = hidden \|\| pop\.isOpen/);
assert.match(overlay, /data-prompter-detached=\{pop\.isOpen \? "1" : undefined\}[\s\S]{0,100}hidden=\{inlineHidden\}/);
assert.match(overlay, /<PromptPortal host=\{pop\.host\}>/);
console.log("  ✓ 打开置顶提词窗后主页面浮层只隐藏不卸载；关窗后可恢复同一会话");

console.log("五点七、实时助手术语统一为建议回答");
assert.match(i18n, /suggested_answer: \{ zh: "建议回答", en: "Suggested answer" \}/);
assert.match(i18n, /live_ask: \{ zh: "生成建议回答", en: "Generate suggested answer" \}/);
assert.doesNotMatch(i18n, /回答提纲|Answer outline|answer outline/);
console.log("  ✓ 对话转写、建议回答与已保存的面试逐字稿不再混为一谈");

console.log("五点八、恢复历史玻璃材质且不压灰正文");
assert.match(tokens, /--live-glass: rgba\(20, 24, 22, 0\.72\)/);
assert.match(tokens, /--live-glass-2: rgba\(30, 35, 32, 0\.64\)/);
assert.match(overlay, /"--live-glass": `rgba\(20, 24, 22, \$\{opacity\.toFixed\(2\)\}\)`/);
assert.doesNotMatch(overlay, /style=\{\{ opacity \}\}/);
console.log("  ✓ 默认回到 72% 玻璃底；滑杆只调整背景令牌，文字、按钮和边框不再整体变淡");

console.log("六、安全默认值");
assert.match(appContext, /saved === "manual" \|\| saved === "phrase" \|\| saved === "auto" \? saved : "phrase"/);
assert.match(appContext, /isPausePreset\(saved\) \? saved : 1600/);
console.log("  ✓ 新用户默认口令，自动停顿默认 1.6 秒");

console.log("七、生产链路使用增强转写与可读首句健康检查");
assert.match(worker, /qwen-audio-3\.0-asr-flash-streaming/);
assert.match(worker, /semantic_punctuation_enabled: false/);
assert.match(worker, /language_hints: lang === "en" \? \["en", "zh"\] : \["zh", "en"\]/);
assert.match(worker, /function usefulLivePrefix\(/);
assert.match(worker, /replace\(\/\\\*\\\*\/g, ""\)[\s\S]{0,80}replace\(\/\^\\s\*【这么起】/);
assert.match(worker, /reroute: true,[\s\S]{0,120}liveProbeMs/);
assert.match(worker, /max_tokens: 520/);
console.log("  ✓ Qwen 术语增强、低延迟静音断句、吞吐优先、慢线路换路均被构建闸口锁定");

console.log("\n实时面试轮次检查通过：外放不再误触发，答案不被转写覆盖，历史与纠正链路齐全。");
