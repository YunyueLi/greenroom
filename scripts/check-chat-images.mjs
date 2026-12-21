#!/usr/bin/env node
/* 图片消息与动态招聘页回退的轻量回归。纯判断真运行，接线再做静态卡口。 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const req = createRequire(join(APP, "package.json"));
const tsModule = await import(pathToFileURL(req.resolve("typescript")).href);
const ts = tsModule.default ?? tsModule;
let bad = 0;
const ok = (condition, label) => {
  console.log(`  ${condition ? "✓" : "✗"} ${label}`);
  if (!condition) bad++;
};
const loadPure = async (path) => {
  const source = readFileSync(path, "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
};

console.log("一、图片本身就是可发送内容");
const composer = await loadPure(join(APP, "src/lib/composer-input.ts"));
ok(composer.canSendComposer("", 0) === false, "空文字且无附件仍然不能发送");
ok(composer.canSendComposer("   ", 2) === true, "只有图片也能发送");
ok(composer.canSendComposer("看这里", 0) === true, "纯文字发送不退化");

console.log("二、网页富文本链接保住真实 href");
const moka = "https://app.mokahr.com/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da";
ok(
  composer.richAnchorMarkdown("app.mokahr.com/apply/moonshot/148506", moka) ===
    `[app.mokahr.com/apply/moonshot/148506](${moka})`,
  "相同可见域名背后的岗位 UUID 不丢"
);
ok(composer.richAnchorMarkdown("假链接", "javascript:alert(1)") === null, "危险协议不进入 markdown");
const inserted = composer.insertComposerText("前后", `[岗位](${moka})`, 1, 1);
ok(inserted.text === `前[岗位](${moka})后` && inserted.caret === inserted.text.length - 1, "富文本落在当前选区而不是覆盖整句");

console.log("三、动态招聘页正文够像 JD 才自动收下");
const jobs = await import(pathToFileURL(join(ROOT, "shared/job-text.js")));
const mokaJd = `Moonshot AI 社会招聘 AI C端产品经理\n职位描述\n岗位职责：负责 AI App 的 C 端产品规划与迭代，围绕核心用户场景优化体验。\n任职要求：五年左右 C 端产品经验，对 AI 产品有强烈兴趣，能基于数据提出可验证的产品假设。\n工作地点：上海。招聘团队会根据经历安排面试。`;
ok(jobs.jobPostingText(mokaJd)?.includes("AI C端产品经理") === true, "Moka 风格正文能被识别");
ok(jobs.jobPostingText("首页 关于我们 社会招聘 校园招聘 登录 搜索职位".repeat(20)) === null, "导航与登录噪声不会被误存成 JD");

console.log("四、发送前、消息记录与会话展示三层都接上缩略图与富链接");
const hook = readFileSync(join(APP, "src/components/shell/use-composer.ts"), "utf8");
const agent = readFileSync(join(APP, "src/lib/agent.ts"), "utf8");
const view = readFileSync(join(APP, "src/components/Conversation.tsx"), "utf8");
const styles = readFileSync(join(APP, "src/styles/screens.css"), "utf8");
ok(/toImagePreview/.test(hook) && /preview/.test(hook), "发送前生成轻量预览");
ok(/thumbnail:\s*f\.preview/.test(agent), "消息记录保存缩略图而不是只存文件名");
ok(/chat-image-thumb/.test(view) && /chat-image-viewer/.test(view), "发送后显示缩略图并可放大核对");
ok(
  /className="chat-me-content">[\s\S]*?className=\{`chat-me-files[\s\S]*?className="chat-me-body"/.test(view),
  "附件与正文是同级消息内容，缩略图不再嵌进文字气泡",
);
ok(
  /\.chat-turn\.is-me\.has-files \.chat-me-content\s*\{[^}]*gap:\s*var\(--s2\)/.test(styles)
    && /\.chat-turn\.is-me\.has-files \.chat-me-body\s*\{[^}]*padding:\s*var\(--s2\) var\(--s3\)[^}]*border-radius:\s*var\(--r-16\)/.test(styles),
  "带图消息保持紧凑间距与独立浅灰正文气泡",
);
ok(/\.chat-image-thumb img\s*\{[^}]*object-fit:\s*cover/.test(styles), "方形缩略图铺满画框，不留下旧卡片式空白");
ok(/richClipboardText/.test(hook) && /richClipboardText/.test(view), "主输入框和修改提问都保留 HTML 锚点");

console.log("五、新图片必定先识别，不再等文本模型碰运气选工具");
ok(
  /const imageReads = new Map/.test(agent)
    && /recordTurnOperation\(threadId, turnId, call\.id\)/.test(agent)
    && /const executed = await runOne\([\s\S]{0,180}imageTool/.test(agent),
  "附图先登记稳定操作并经统一收据执行器读图，再进入主回答",
);
ok(/new Set\(\["read_image"\]\)/.test(agent), "当轮已读图后不会再重复识别");
ok(
  /saveTurnAttachments\(turnId, files\)/.test(agent)
    && /recoverTurnAttachments\(turnId, user\.files\)/.test(agent)
    && /await saveTurnAttachmentRead\(turnId, file\.name, text\)/.test(agent),
  "发送、识别与刷新重试共用本地私密附件仓，完整图片和识别结果均可恢复",
);
const attachmentSaveAt = agent.indexOf("const attachmentSave = saveTurnAttachments(turnId, files)");
const attachmentTurnAt = agent.indexOf("const { msgId } = beginTurn({", attachmentSaveAt);
const attachmentAwaitAt = agent.indexOf("await attachmentSave", attachmentTurnAt);
ok(
  attachmentSaveAt >= 0 && attachmentTurnAt > attachmentSaveAt && attachmentAwaitAt > attachmentTurnAt,
  "附件仓写入启动后先同步落下对话轮次，再等待本机保存完成",
);
const missingImageAt = agent.indexOf("const missingPersistedImage");
const retryStateAt = agent.indexOf("const resumed = retryFailedTurn", missingImageAt);
ok(
  missingImageAt >= 0
    && /markTurnRecoveryUnavailable\(threadId, turnId\)/.test(agent.slice(missingImageAt, retryStateAt))
    && retryStateAt > missingImageAt,
  "本机原图丢失时在进入付费重试前失败关闭，不静默只重跑文字",
);
const vault = readFileSync(join(APP, "src/lib/attachment-vault.ts"), "utf8");
ok(
  /typeof file === "string" \|\| file\.text == null/.test(vault)
    && !/image:\s*file\.thumbnail/.test(vault)
    && !/text:\s*file\.thumbnail/.test(vault),
  "恢复时只接受原始附件，消息缩略图不会被冒充为完整图片",
);

console.log("六、内部工具名不会出现在用户正文");
const redaction = await loadPure(join(APP, "src/lib/tool-name-redact.ts"));
const names = ["create_opportunity", "read_image"];
ok(
  redaction.redactToolNames("我用 `create_opportunity` 帮你建好。", names, "相应功能") ===
    "我用 相应功能 帮你建好。",
  "整段文本过滤工具名与反引号",
);
const streamed = [];
const guard = redaction.toolNameStreamRedactor(names, "相应功能", (piece) => streamed.push(piece));
guard.push("我用 create_");
guard.push("opportunity 帮你建好");
guard.flush();
ok(streamed.join("") === "我用 相应功能 帮你建好", "流式分块时也不会闪过半个工具名");

console.log("七、管线弹窗和助手共用同一条岗位导入链路");
const pipeline = readFileSync(join(APP, "src/screens/Pipeline.tsx"), "utf8");
const toolsSource = readFileSync(join(APP, "src/lib/agent-tools.ts"), "utf8");
const sharedImport = readFileSync(join(APP, "src/lib/job-import.ts"), "utf8");
ok(/readJobPostingUrl\(url\.trim\(\), controller.signal\)/.test(pipeline), "新建机会弹窗走共享导入服务");
ok(/readJobPostingUrl\(url, signal\)/.test(toolsSource), "对话助手走同一共享导入服务");
ok(!/api\/page-read/.test(sharedImport), "共享岗位导入不调用云端浏览器；公开接口与扩展行为由 check-job-import 覆盖");
ok(
  /jdSpec\(\{/.test(toolsSource)
    && /startImportedJob\([\s\S]{0,260}threadId:\s*ctx\.threadId[\s\S]{0,100}msgId:\s*ctx\.msgId/.test(toolsSource),
  "助手创建后通过已有 jdSpec → startJob 管线，并挂回触发它的回复",
);

console.log("八、同一个长任务只在触发它的回复里出现一次");
const conversation = readFileSync(join(APP, "src/components/Conversation.tsx"), "utf8");
const regenStart = conversation.indexOf("const regen = async");
const regenEnd = conversation.indexOf("/** 改问", regenStart);
const regenSource = conversation.slice(regenStart, regenEnd);
const editStart = conversation.indexOf("const editSend = async");
const editEnd = conversation.indexOf("/* 桌面空屏", editStart);
const editSource = conversation.slice(editStart, editEnd);
const appContext = readFileSync(join(APP, "src/components/shell/app-context.tsx"), "utf8");
const runRuntime = readFileSync(join(APP, "src/lib/runs.ts"), "utf8");
ok(!/AgentRunCard|chat-runs/.test(conversation), "对话不再把全局任务卡插到整条线程顶部");
ok(!/useState<AgentRun|jobResolvers|jobSpecs/.test(appContext), "AppProvider 不再维护第二份任务状态和镜像执行器");
ok(
  /placement\?: RunPlacement/.test(runRuntime)
    && /messageExists\(spec\.placement\)/.test(runRuntime)
    && /anchored \? \{ runKey: spec\.key \}/.test(runRuntime),
  "统一运行时把工具触发的步骤原位挂到当前回复",
);
ok(
  /const runLive = \(msg\.steps \?\? \[\]\)\.some/.test(conversation)
    && /traceLive = turnRunning \|\| runLive/.test(conversation)
    && /cancelRun\(liveRunKey\)/.test(conversation),
  "主回答结束后，后台步骤仍在原位显示进度并可停止",
);
ok(
  /const open = want \?\? !!streaming/.test(conversation)
    && /entries\.filter\(\(\{ step \}\) => !!step\.undo\)/.test(conversation),
  "完成后过程默认折叠，但真实改动与撤销仍留在原位",
);
ok(
  !/RECOVERY_POLL_LIMIT/.test(conversation)
    && /while \(!canceled\)/.test(conversation)
    && /if \(result !== "pending"\) return/.test(conversation)
    && /return \(\) => \{\s*canceled = true;\s*\}/.test(conversation)
    && /addEventListener\("online", retryRecovery\)/.test(conversation)
    && /addEventListener\("focus", retryRecovery\)/.test(conversation)
    && /addEventListener\("visibilitychange", retryVisible\)/.test(conversation),
  "刷新恢复持续核对到服务端终态，卸载可取消且网络与聚焦可重启",
);
ok(
  regenStart >= 0
    && regenEnd > regenStart
    && /regenInFlight\.current/.test(regenSource)
    && /disabled=\{regenBusy\}/.test(conversation)
    && /currentMsg\.state === "failed"[\s\S]{0,180}await retryTurn\(thread\.id, currentMsg\.turnId, t, lang\);[\s\S]{0,30}return;/.test(regenSource)
    && /const reconciled = await reconcileRemoteTurn/.test(regenSource)
    && /if \(reconciled === "pending"\) return/.test(regenSource)
    && /if \(currentMsg\.state === "failed"[\s\S]{0,180}await retryTurn\(thread\.id, currentMsg\.turnId, t, lang\);[\s\S]{0,30}return;/.test(regenSource)
    && !/cancelRemoteOperation/.test(regenSource)
    && regenSource.indexOf("await retryTurn") < regenSource.indexOf("recoverTurnReplayInput")
    && regenSource.indexOf("recoverTurnReplayInput") < regenSource.indexOf("truncateFromSafely")
    && regenSource.indexOf("truncateFromSafely") < regenSource.indexOf("await ask")
    && /attachments:\s*replay\.attachments/.test(regenSource)
    && /attachmentReads:\s*replay\.attachmentReads/.test(regenSource),
  "重答防止连点重入；失败或中断恢复复用原轮次，对账未落稳时不取消、不截断、不另开付费轮次",
);
ok(
  editStart >= 0
    && editEnd > editStart
    && editSource.indexOf("recoverTurnReplayInput") < editSource.indexOf("truncateFromSafely")
    && editSource.indexOf("truncateFromSafely") < editSource.indexOf("await ask")
    && /attachments:\s*replay\.attachments/.test(editSource)
    && /attachmentReads:\s*replay\.attachmentReads/.test(editSource),
  "修改提问同样先恢复附件、停止并收口旧执行，再替换历史和发起新轮次",
);

if (bad) {
  console.error(`\n图片消息与招聘页回退检查未通过：${bad} 处。`);
  process.exit(1);
}
console.log("\n图片消息与招聘页回退检查通过。");
