import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "./app-context";
import { useLang } from "../../i18n";
import { getSession } from "../../lib/auth";
import { isReadable, readFailKey, readFailVars, readResumeFile } from "../../lib/resume-file";
import { IMAGE_MAX_BYTES, isImage, toDataUrl, toImagePreview } from "../../lib/vision";
import { ask } from "../../lib/agent";
import { ensureThread } from "../../data/chat";
import { canSendComposer, insertComposerText, richClipboardText } from "../../lib/composer-input";
import type { Attachment } from "../../lib/attach";

/* ============================================================================
   输入框共用的那套逻辑
   ----------------------------------------------------------------------------
   这个框原来是个一次性派发口：发出去变成活动抽屉里的一张任务卡，答完就散，接不上
   第二句。它长着聊天框的样子却不是聊天框，用户第一次用就问出来了。

   现在它落进一条真对话（data/chat.ts），由 lib/agent.ts 跑：带上下文、能调工具真动
   工作台、能停能重答。附件仍然真读内容，读不出文字的如实拒收。
   ============================================================================ */

export function useComposer(onSent?: () => void) {
  const { toast } = useApp();
  const { t, lang } = useLang();
  const nav = useNavigate();
  const [val, setVal] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  /* 附件走和导入简历同一个读取器：PDF、Word（.docx）、纯文本都真读出文字。
     PDF 大的要一两秒，所以先说一句「正在读」，别让人以为点了没反应。 */
  /* 图和文件走同一个入口。图这一路不在本机读内容——本机没有识字的能力，真读要花钱
     要联网，所以只在这里收下并留住原图，正文等对话那一侧调读图那件工具去换。 */
  const takeImage = async (f: File): Promise<boolean> => {
    if (!isImage(f)) return false;
    if (f.size > IMAGE_MAX_BYTES) {
      toast(t("attach_img_big", { name: f.name, mb: Math.round(IMAGE_MAX_BYTES / 1024 / 1024) }), { tone: "error" });
      return true;
    }
    try {
      const url = await toDataUrl(f);
      const preview = await toImagePreview(url);
      setAttachments((a) =>
        [...a, { name: f.name || t("attach_img_name"), text: "", image: url, ...(preview ? { preview } : {}) }].slice(0, 6)
      );
      toast(t("attach_added", { name: f.name || t("attach_img_name") }), { tone: "success" });
    } catch {
      /* 读文件失败这一路有明确降级：如实说一句，附件不加 */
      toast(t("attach_img_fail", { name: f.name }), { tone: "error" });
    }
    return true;
  };

  /* 粘贴。截图是最常见的贴法，而这个框原来完全接不住——Cmd+V 之后一点反应都没有，
     人只会以为产品坏了。剪贴板里同时有图和文字时以图为准：截图工具会把两样都放进去。
     网页富文本则要保留锚点 href；只收 text/plain 会把 Moka 的 #/job/<UUID> 静默丢掉。 */
  const onPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgs = items.filter((it) => it.kind === "file" && it.type.startsWith("image/"));
    if (imgs.length) {
      e.preventDefault();
      for (const it of imgs) {
        const f = it.getAsFile();
        if (f) await takeImage(f);
      }
      return;
    }

    const rich = richClipboardText(e.clipboardData?.getData("text/html") ?? "");
    if (!rich) return;
    e.preventDefault();
    const target = e.currentTarget;
    const next = insertComposerText(val, rich, target.selectionStart ?? val.length, target.selectionEnd ?? val.length);
    setVal(next.text);
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(next.caret, next.caret);
    });
  };

  const onFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    for (const f of files) {
      if (await takeImage(f)) continue;
      if (!isReadable(f)) {
        toast(t("attach_not_text", { name: f.name }), { tone: "error" });
        continue;
      }
      if (f.size > 400 * 1024) toast(t("attach_reading", { name: f.name }));
      const r = await readResumeFile(f);
      if (!r.ok) {
        toast(t(readFailKey(r.reason, "chat"), { name: f.name, ...readFailVars }), { tone: "error" });
        continue;
      }
      setAttachments((a) => [...a, { name: r.name, text: r.text }].slice(0, 6));
      toast(t("attach_added", { name: r.name }), { tone: "success" });
    }
  };

  const removeAttachment = (i: number) => setAttachments((a) => a.filter((_, j) => j !== i));

  const submit = () => {
    const text = val.trim();
    if (!canSendComposer(text, attachments.length)) return;
    if (!getSession()) {
      /* 无会话时给出直接登录入口，让用户恢复当前操作。 */
      toast(t("err_login_needed"), {
        tone: "error",
        action: { label: t("auth_login_cta"), onClick: () => nav("/login") },
      });
      return;
    }
    const threadId = ensureThread();
    void ask({ threadId, question: text, attachments, t, lang });
    setVal("");
    setAttachments([]);
    onSent?.();
  };

  return { val, setVal, attachments, removeAttachment, fileRef, onFiles, onPaste, submit };
}
