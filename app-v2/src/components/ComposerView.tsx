import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Paperclip, Plus, ArrowUp, Square, X } from "lucide-react";
import { ComposerInput } from "./ComposerInput";
import { useLang } from "../i18n";
import { cueQuery, type CueState } from "../lib/composer-cue";
import { canSendComposer } from "../lib/composer-input";
import type { Attachment } from "../lib/attach";

export interface ComposerProps {
  variant: "hero" | "dock";
  autoFocus?: boolean;
  running?: boolean;
  onStop?: () => void;
  onSent?: () => void;
  onGrow?: (height: number) => void;
  placeholder?: string;
  inputLabel?: string;
  sendLabel?: string;
  sendDisabled?: boolean;
  minRows?: number;
  inputRef?: React.RefObject<HTMLTextAreaElement>;
  hideAttachments?: boolean;
  leadingAction?: ReactNode;
}
export interface ComposerController {
  val: string;
  setVal: (value: string) => void;
  attachments: Attachment[];
  removeAttachment: (index: number) => void;
  fileRef: React.RefObject<HTMLInputElement>;
  onFiles: React.ChangeEventHandler<HTMLInputElement>;
  onPaste: React.ClipboardEventHandler<HTMLTextAreaElement>;
  submit: () => void;
}
export interface ComposerCueProps {
  cue: CueState;
  setCue: (cue: CueState) => void;
  val: string;
  setVal: (value: string) => void;
  taRef: React.RefObject<HTMLTextAreaElement>;
  onStop?: () => void;
}
/** The host reads attachments and sends messages; the control handles editing and keyboard interaction. */
export function ComposerView({
  variant,
  autoFocus,
  running,
  onStop,
  onGrow,
  placeholder,
  inputLabel,
  sendLabel,
  sendDisabled = false,
  minRows,
  inputRef,
  hideAttachments = false,
  leadingAction,
  controller,
  history = [],
  renderCue,
}: ComposerProps & {
  controller: ComposerController;
  history?: string[];
  renderCue?: (props: ComposerCueProps) => ReactNode;
}) {
  const { t } = useLang();
  const { val, setVal, attachments, removeAttachment, fileRef, onFiles, onPaste, submit } = controller;
  const hero = variant === "hero";
  const rowRef = useRef<HTMLDivElement>(null);
  const internalInputRef = useRef<HTMLTextAreaElement>(null);
  const taRef = inputRef ?? internalInputRef;
  const [, bump] = useState(0);

  /* 吸底那版单行时三件东西排一行（省地方，ChatGPT 静止态也是这样）；一旦文字排到第二行
     就把两个按钮放到下面一行，文字占满整宽——ChatGPT、Claude、Manus 多行时都是这个样子，
     不然十行字要一直挤在中间那截，两侧各空一个按钮宽。

     只在「变多行」时置位、清空才复位：如果按当前行数双向切，会来回跳——换成整宽后
     可能又只占一行，缩回单行布局后窄了又变两行，两个状态互相触发。 */
  const [multi, setMulti] = useState(false);
  useEffect(() => {
    if (!val) setMulti(false);
  }, [val]);

  /* @ 与 ? 那两个浮层的状态，逻辑在 ComposerCue.tsx */
  const [cue, setCue] = useState<CueState>({ kind: "none" });
  /* ↑ 翻上一句：翻的是这条对话里自己发过的话，从最近的一句往前 */
  const [hist, setHist] = useState(-1);
  const mine = history;

  /* 打字时决定浮层开不开。
     空框打「/」开命令那张——斜杠留在框里，后面接着打的字当筛选词（打 /简历 就只剩
     和简历有关的几条）。整行删空就收起来。这是输入框里 / 的通例；原来用的是「?」
     加一张快捷键清单，那是照 Cloudflare 抄的，但 ? 在别处都是帮助、/ 才是命令，
     而且快捷键在设置里已经有一整页。
     光标前有正在写的 @ 引用就开引用那张，写完（打了空格）或删掉就收起来。 */
  const onType = (next: string, caret: number) => {
    setVal(next);
    if (next.startsWith("/") && !/\s/.test(next)) {
      setCue({ kind: "cmd" });
      return;
    }
    const q = cueQuery(next, caret);
    setCue((c) => {
      if (q) return c.kind === "res" ? c : { kind: "res" };
      if (c.kind === "cmd") return { kind: "none" };
      return c.kind === "res" ? { kind: "none" } : c;
    });
  };

  /* 顶到上限、框内开始滚之后：Chrome 自己会把光标那一行滚进来，但它不管底部内边距，
     实测最后一行还被切掉七像素（中文字底下那截）。所以光标在末尾时——也就是正在往下
     打字的时候——自己把框滚到底。光标在中间说明他在改前面的字，不能动。 */
  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el) return;
    if (el.selectionStart === el.value.length && el.selectionEnd === el.value.length) {
      el.scrollTop = el.scrollHeight;
    }
  }, [val]);

  /* 那个库自己会盯窗口尺寸，但盯不到「窗口没变、这一栏变窄了」——收起侧栏、开合
     右边面板都是这种。宽度一变行就重排，高度得跟着重算，所以这里量宽度并触发一次
     重渲染（库在每次渲染后都会重新量）。只认宽度：高度变化不能进来，否则自激。 */
  const lastW = useRef(0);
  useLayoutEffect(() => {
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    lastW.current = el.getBoundingClientRect().width;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (Math.abs(w - lastW.current) < 1) return;
      lastW.current = w;
      bump((n) => n + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const attachRow = attachments.length > 0 && (
    <div className="hc-attachrow">
      {attachments.map((a, i) => (
        /* 图给缩略图：贴了两张截图时，光看文件名（往往是「截屏 2026-08-21 15.02.11」）
           分不出哪张是哪张。文件仍然只给一枚回形针加名字。 */
        <span key={i} className={`hc-attach-chip${a.image ? " is-img" : ""}`} title={a.name}>
          {a.image ? (
            <img className="hc-attach-thumb" src={a.preview || a.image} alt={a.name} />
          ) : (
            <Paperclip size={12} />
          )}
          <span className={a.image ? "sr-only" : "truncate"}>{a.name}</span>
          <button aria-label={t("attach_remove")} onClick={() => removeAttachment(i)}>
            <X size={12} />
          </button>
        </span>
      ))}
    </div>
  );

  const canSend = !sendDisabled && canSendComposer(val, attachments.length);

  const sendBtn = running ? (
    <button className="hc-run is-stop" aria-label={t("chat_stop")} title={t("chat_stop")} onClick={onStop}>
      <Square size={13} />
    </button>
  ) : (
    <button
      className={`hc-run ${canSend ? "is-ready" : ""}`}
      aria-label={sendLabel ?? t("ask_greenroom")}
      title={sendLabel ?? t("ask_greenroom")}
      disabled={!canSend}
      onClick={submit}
    >
      <ArrowUp size={16} />
    </button>
  );

  const input = (
    <ComposerInput
      ref={taRef}
      className="hc-input"
      aria-label={inputLabel ?? t("ask_greenroom")}
      /* 起手高度：吸底一行，招呼页两行（Manus 的招呼框也是两行的量）。上限交给
         CSS 的 max-height（--hc-max，量的是 Manus 216 / ChatGPT 213.6）；到了上限
         就在框内滚，`overflow-y: auto` 在 CSS 里，这个库不写行内 overflow。 */
      minRows={minRows ?? (hero ? 2 : 1)}
      onHeightChange={(h, meta) => {
        onGrow?.(h);
        if (h >= meta.rowHeight * 2) setMulti(true);
      }}
      autoFocus={autoFocus}
      placeholder={placeholder ?? t("home_composer_ph")}
      value={val}
      onChange={(e) => onType(e.target.value, e.target.selectionStart ?? e.target.value.length)}
      /* 截图直接粘进来。这个框原来接不住图，Cmd+V 之后一点反应都没有 */
      onPaste={onPaste}
      onKeyDown={(e) => {
        /* 输入法拼字途中那个回车是在选字，不是发送 */
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (!running && canSend) submit();
          return;
        }
        /* 空框按上箭头翻自己发过的话，再按继续往前；有字时上箭头照常移动光标 */
        if (e.key === "ArrowUp" && !val && mine.length) {
          e.preventDefault();
          const n = Math.min(hist + 1, mine.length - 1);
          setHist(n);
          setVal(mine[mine.length - 1 - n]);
          return;
        }
        if (e.key === "ArrowDown" && hist >= 0) {
          e.preventDefault();
          const n = hist - 1;
          setHist(n);
          setVal(n < 0 ? "" : mine[mine.length - 1 - n]);
          return;
        }
        /* Esc：生成中先打断，否则清空输入。浮层开着时由浮层自己吃掉这个键 */
        if (e.key === "Escape") {
          e.preventDefault();
          if (running) onStop?.();
          else if (val) {
            setVal("");
            setHist(-1);
          }
        }
      }}
    />
  );

  const cueLayer = renderCue?.({ cue, setCue, val, setVal, taRef, onStop });

  if (hero) {
    return (
      <div className="home-composer">
        {cueLayer}
        {/* 传上来的文件摆在最上面——Manus 就是这样，夹在文字和底栏中间会把
            「我写的」和「我传的」搅成一堆。 */}
        {attachRow}
        {/* 文字占满整宽。原来左上角还有一个「+」，和下面那条里的「附件」是同一个动作，
            两个按钮做一件事；它还把文字推进去 44px，和上面的问候、下面的区块标题都对不齐。
            ChatGPT、Manus、Kimi 的输入框都是文字满宽、动作全在下面那条。 */}
        <div className="home-composer-top" ref={rowRef}>
          {input}
        </div>
        <div className="home-composer-bar">
          {/* 加号，不写「附件」两个字：Manus、ChatGPT、Kimi 的底栏第一个控件
              都是一个光秃秃的圆加号——这个位置人人都认得，标签是多余的。
              Manus、ChatGPT、Kimi 三家都这样。 */}
          {leadingAction ??
            (!hideAttachments && (
              <button
                className="hc-plus"
                aria-label={t("hc_attach")}
                title={t("hc_attach")}
                onClick={() => fileRef.current?.click()}
              >
                <Plus size={18} />
              </button>
            ))}
          {!hideAttachments && (
            <button className="hc-tool hc-tool-file" onClick={() => fileRef.current?.click()}>
              <span className="hc-file-n">{t("hc_file_name")}</span>
              <span className="hc-file-d">{t("hc_file_desc")}</span>
            </button>
          )}
          <span className="grow" />
          {sendBtn}
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".txt,.md,.markdown,.pdf,.docx,.doc,image/png,image/jpeg,image/webp,image/gif"
          onChange={onFiles}
        />
      </div>
    );
  }

  /* 吸底那版单行时收成一行：附件在左、输入在中、发送在右。主档案不放在这儿——
     它是「开始一件事」时才要选的，接着说的时候是噪音。 */
  return (
    <div className={`chat-composer ${multi || (minRows ?? 1) > 1 ? "is-multi" : ""}`}>
      {cueLayer}
      {attachRow}
      <div className="chat-composer-row" ref={rowRef}>
        {leadingAction ??
          (!hideAttachments && (
            <button
              className="hc-plus"
              aria-label={t("hc_attach")}
              title={t("hc_attach")}
              onClick={() => fileRef.current?.click()}
            >
              {/* 和招呼页同一个加号：三家产品的输入框，附件入口都是这一个符号 */}
              <Plus size={18} />
            </button>
          ))}
        {input}
        {sendBtn}
      </div>
      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        accept=".txt,.md,.markdown,.pdf,.docx,.doc,image/png,image/jpeg,image/webp,image/gif"
        onChange={onFiles}
      />
    </div>
  );
}
