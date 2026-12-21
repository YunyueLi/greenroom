import { ThreadHistoryView } from "../../components/shell/ThreadHistoryView";
import { useRef, useState } from "react";
import { useLang } from "../../i18n";
import { Button } from "../../components/ui/Button";
import { OrderRefundDeadline } from "../../components/commerce/OrderRefundDeadline";
import "../../styles/commercialization.css";
import { Prose } from "../../components/Prose";
import { Markdown } from "../../components/Markdown";
import { LinkChip } from "../../components/LinkChip";
import { ConversationLayout, ConversationMessage } from "../../components/ConversationView";
import { ComposerView, type ComposerController } from "../../components/ComposerView";
import { AiWorking, AiMark } from "../../components/primitives";
import type { Attachment } from "../../lib/attach";
import { ComponentDoc, Section } from "./Frame";

export function ContentExamples() {
  const { lang } = useLang();
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const [value, setValue] = useState("");
  const [variant, setVariant] = useState<"hero" | "dock">("dock");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [running, setRunning] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const [reply, setReply] = useState(false);
  const [status, setStatus] = useState("");
  const [historyItems, setHistoryItems] = useState(Array.from({ length: 16 }, (_, i) => ({
    id: `example-chat-${i}`, title: i === 0 ? "星澜科技 · AI 产品经理岗位分析与面试准备" : `Interview preparation ${i + 1}`,
    at: new Date(Date.UTC(2026, 8, 16 - i)).toISOString(), pinned: i === 1,
  })));
  const [currentChat, setCurrentChat] = useState<string | undefined>("example-chat-0");
  const fileRef = useRef<HTMLInputElement>(null);
  const answer = text(
    "**先写清一个决策。**\n- 你要解决什么问题？\n- 当时有哪些证据和可选方案？\n- 你负责哪部分，结果如何验证？\n这段文字是预先编写的示例，不是模型生成结果。",
    "**Start with one clear decision.**\n- What problem were you solving?\n- What evidence and alternatives were available?\n- What did you own, and how was the outcome verified?\nThis is a prewritten example, not a model-generated response.",
  );
  const controller: ComposerController = {
    val: value,
    setVal: setValue,
    attachments,
    removeAttachment: (index) => setAttachments((current) => current.filter((_, i) => i !== index)),
    fileRef,
    onFiles: (event) => {
      const files = Array.from(event.target.files ?? []);
      setAttachments((current) => [...current, ...files.map((file) => ({ name: file.name, text: "" }))].slice(0, 6));
      event.target.value = "";
    },
    onPaste: () => {},
    submit: () => {
      if (running || (!value.trim() && !attachments.length)) return;
      setSent((current) => [...current, value.trim() || text("已选择示例附件", "Example attachment selected")]);
      setValue("");
      setAttachments([]);
      setReply(false);
      setRunning(true);
      setStatus("");
    },
  };
  const stop = () => {
    setRunning(false);
    setStatus(text("演示已停止，可继续输入。", "Demonstration stopped; continue typing."));
  };
  return (
    <Section
      id="content"
      title={text("正文与对话", "Content and conversation")}
      description={text(
        "共享正文渲染与实际对话输入框。发送只进入本页示例，回复由“完成示例回复”手动展示；不调用模型。",
        "Shared prose rendering and the actual composer. Send stays in this page; “Complete example reply” reveals prewritten text without a model call.",
      )}
    >
      <ComponentDoc names={["thread-history"]}>
        <div className="catalog-history-example">
          <ThreadHistoryView items={historyItems} currentId={currentChat}
            onSelect={setCurrentChat} onNew={() => setCurrentChat(undefined)}
            onRename={(id, title) => { setHistoryItems((items) => items.map((item) => item.id === id ? {...item, title: title.trim()} : item)); return true; }}
            onPin={(id, pinned) => setHistoryItems((items) => items.map((item) => item.id === id ? {...item, pinned} : item))}
            onRemove={(id) => { setHistoryItems((items) => items.filter((item) => item.id !== id)); return true; }} />
        </div>
      </ComponentDoc>
      <ComponentDoc names={["refund-deadline"]}>
        <p>{text("虚构订单：已开通", "Fictional order: activated")}</p>
        <div className="cm-order-refund">
          <OrderRefundDeadline lang={lang} order={{ status: "claimed", claimed_at: "2026-09-15T02:23:00Z", at: "2026-09-01T00:00:00Z" }} />
        </div>
        <p>{text("未开通或开通时间无效时，不显示截止时间。", "No deadline is shown before activation or when the activation time is invalid.")}</p>
        <OrderRefundDeadline lang={lang} order={{ status: "paid", claimed_at: null, at: "2026-09-01T00:00:00Z" }} />
        <OrderRefundDeadline lang={lang} order={{ status: "claimed", claimed_at: "invalid", at: "2026-09-01T00:00:00Z" }} />
      </ComponentDoc>
      <ComponentDoc names={["prose", "markdown", "link"]}>
        <Prose text={answer} />
        <Markdown
          text={text(
            "### 项目材料清单\n| 材料 | 用途 |\n| --- | --- |\n| 研究记录 | 支撑问题判断 |\n| 决策复盘 | 解释方案取舍 |\n---\n将 **证据** 放在结论旁边。字段编号使用 `EXAMPLE-2026`。",
            "### Project material checklist\n| Material | Purpose |\n| --- | --- |\n| Research notes | Support problem framing |\n| Decision review | Explain tradeoffs |\n---\nKeep **evidence** beside the conclusion. Use `EXAMPLE-2026` as the reference.",
          )}
        />
        <div className="ui-actions">
          <LinkChip
            link={{
              start: 0,
              end: 0,
              href: "https://greenroom.ungetsu.net",
              label: "greenroom.ungetsu.net",
              host: "greenroom.ungetsu.net",
              kind: "url",
              suspicious: false,
            }}
          />
          <LinkChip
            link={{
              start: 0,
              end: 0,
              href: "mailto:example@example.test",
              label: "example@example.test",
              host: "",
              kind: "mail",
              suspicious: false,
            }}
          />
        </div>
      </ComponentDoc>
      <ComponentDoc names={["composer", "conversation-layout", "conversation-message"]}>
        <div className="catalog-example-toolbar">
          <span>{text("输入框形态", "Composer layout")}</span>
          <div className="ui-actions">
            <Button
              id="catalog-composer-dock"
              variant={variant === "dock" ? "subtle" : "ghost"}
              aria-pressed={variant === "dock"}
              onClick={() => setVariant("dock")}
            >
              {text("对话中", "Conversation")}
            </Button>
            <Button
              id="catalog-composer-hero"
              variant={variant === "hero" ? "subtle" : "ghost"}
              aria-pressed={variant === "hero"}
              onClick={() => setVariant("hero")}
            >
              {text("开始任务", "Start a task")}
            </Button>
          </div>
        </div>
        <div
          className="catalog-conversation"
          role="region"
          aria-label={text("本地示例对话", "Local example conversation")}
        >
          <ConversationLayout
            className="catalog-chat"
            dock={
              <ComposerView
                variant={variant}
                controller={controller}
                history={sent}
                running={running}
                onStop={stop}
                placeholder={text("输入一个虚构的面试准备问题", "Enter a fictional interview-preparation question")}
              />
            }
          >
            <div className="catalog-transcript">
              {sent.length ? (
                sent.map((message, index) => (
                  <ConversationMessage key={index} role="user">
                    <Prose text={message} className="chat-me-text" lineClass="chat-line" />
                  </ConversationMessage>
                ))
              ) : (
                <p className="catalog-conversation-intro">
                  {text(
                    "输入一段虚构问题，试试多行、回车发送和停止。",
                    "Enter a fictional question; try multiple lines, Enter to send and Stop.",
                  )}
                </p>
              )}
              {running && (
                <AiWorking
                  label={text(
                    "演示等待中：点击下方完成或输入框中的停止",
                    "Demonstration waiting: complete below or use Stop in the composer",
                  )}
                />
              )}
              {reply && (
                <ConversationMessage
                  role="assistant"
                  author={<AiMark label={text("预设示例", "Prewritten example")} />}
                >
                  <Prose text={answer} />
                </ConversationMessage>
              )}
            </div>
          </ConversationLayout>
        </div>
        <div className="ui-actions">
          <Button
            id="catalog-complete-reply"
            disabled={!running}
            onClick={() => {
              setRunning(false);
              setReply(true);
            }}
          >
            {text("完成示例回复", "Complete example reply")}
          </Button>
          <Button
            id="catalog-add-attachment"
            variant="ghost"
            disabled={attachments.length >= 6}
            onClick={() =>
              setAttachments((current) => [...current, { name: `example-${current.length + 1}.txt`, text: "" }])
            }
          >
            {text("添加虚构附件", "Add fictional attachment")}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setSent([]);
              setReply(false);
              setRunning(false);
              setValue("");
              setAttachments([]);
              setStatus("");
            }}
          >
            {text("重置对话", "Reset conversation")}
          </Button>
        </div>
        <p id="catalog-composer-status" role="status">
          {status ||
            text(
              "文件选择仅显示名称，不读取正文或上传。",
              "File selection displays names only; contents are not read or uploaded.",
            )}
        </p>
      </ComponentDoc>
    </Section>
  );
}
