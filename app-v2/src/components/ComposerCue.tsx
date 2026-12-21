/* ============================================================================
   输入框上方的两个浮层：@ 引用东西，/ 看能做什么
   ----------------------------------------------------------------------------
   形态照 Cloudflare 控制台 Ask AI 那条侧栏（实测记在
   21_开源Greenroom/Greenroom_V2_Cloudflare设计拆解_AskAI侧栏_2026.08.md）：
   浮层贴在输入框正上方、与输入框同宽，白底大圆角、无描边，行高 44、圆角 8，
   顶上一行小号大写的节标签，底下一行键盘提示。

   触发键没跟他们：他们是「? 看快捷键」，我们用「/ 看能做什么」。输入框里 / 是命令、
   ? 是帮助，这是各家一致的分工；而快捷键在设置里本来就有一整页，再摆一份是重复。

   @ 是两级：先选类别（机会 / 经历 / 岗位），选完接着打字在该类里筛，回车把
   「@机会：腾讯」写进输入框。引用进来的东西让模型不用再猜「他说的腾讯是哪一条」。

   / 是一级：列的是这套东西真能做的几件事，选一条把那句话填进输入框（不直接发），
   他可以接着补一句再发——模型收到的仍然是一句完整的自然语言，不是我们自定的命令码。

   全程键盘可用，Esc 退一级。
   ============================================================================ */

import { useEffect, useMemo, useRef, useState } from "react";
import { Briefcase, Library, Compass, ArrowRight } from "lucide-react";
import { useLang } from "../i18n";
import { useWorkspace } from "../data/demo-i18n";
import type { FlatCatRole } from "../data/roles";
import { Kbd } from "./primitives";

let cachedSearchRoles: ((q: string, limit?: number) => FlatCatRole[]) | null = null;

import { cueQuery, type CueState, type ResType } from "../lib/composer-cue";
export { cueQuery, type CueState, type CueKind, type ResType } from "../lib/composer-cue";

interface Row {
  id: string;
  label: string;
  sub?: string;
}

const TYPE_ICON = { opp: Briefcase, story: Library, role: Compass } as const;

export function ComposerCue({
  cue,
  setCue,
  val,
  setVal,
  taRef,
  onStop,
}: {
  cue: CueState;
  setCue: (c: CueState) => void;
  val: string;
  setVal: (v: string) => void;
  taRef: React.RefObject<HTMLTextAreaElement>;
  onStop?: () => void;
}) {
  const { t, lang } = useLang();
  const { opportunities, stories } = useWorkspace();
  const [i, setI] = useState(0);
  const [roleSearcher, setRoleSearcher] = useState<(() => (q: string, limit?: number) => FlatCatRole[]) | null>(
    () => (cachedSearchRoles ? () => cachedSearchRoles! : null),
  );

  useEffect(() => {
    if (cue.kind !== "res" || cue.type !== "role" || cachedSearchRoles) return;
    let alive = true;
    void import("../data/roles").then((mod) => {
      cachedSearchRoles = mod.searchRoles;
      if (alive) setRoleSearcher(() => mod.searchRoles);
    });
    return () => { alive = false; };
  }, [cue.kind, cue.type]);

  const TYPES: { type: ResType; label: string; desc: string }[] = useMemo(
    () => [
      { type: "opp", label: t("cue_opp"), desc: t("cue_opp_d") },
      { type: "story", label: t("cue_story"), desc: t("cue_story_d") },
      { type: "role", label: t("cue_role"), desc: t("cue_role_d") },
    ],
    [t],
  );

  /* 「/」列的是能做什么，不是键盘按键。
     原来这里按 Cloudflare 的做法用「?」列快捷键——但输入框里 / 的通例是命令，
     ? 是帮助；而快捷键在设置里本来就有一整页，摆在这儿是第二份。
     选一条不是直接执行，而是把那句话填进输入框：他可以接着补一句「就腾讯那条」，
     模型收到的仍然是一句完整的自然语言，而不是一个我们自己定的命令码。 */
  const CMDS: { text: string; desc: string }[] = useMemo(
    () => [
      { text: t("slash_tailor"), desc: t("slash_tailor_d") },
      { text: t("slash_prep"), desc: t("slash_prep_d") },
      { text: t("slash_mock"), desc: t("slash_mock_d") },
      { text: t("slash_live"), desc: t("slash_live_d") },
      { text: t("slash_stories"), desc: t("slash_stories_d") },
      { text: t("slash_resume"), desc: t("slash_resume_d") },
      { text: t("slash_rematch"), desc: t("slash_rematch_d") },
      { text: t("slash_log"), desc: t("slash_log_d") },
      { text: t("slash_find"), desc: t("slash_find_d") },
      { text: t("slash_next"), desc: t("slash_next_d") },
    ],
    [t],
  );

  /* 第二级的筛选词：取光标前那段 */
  const caret = taRef.current?.selectionStart ?? val.length;
  const found = cueQuery(val, caret);
  const q = (found?.q ?? "").replace(/^[^：:]*[：:]/, "").trim();

  const rows: Row[] = useMemo(() => {
    if (cue.kind !== "res" || !cue.type) return [];
    const k = q.toLowerCase();
    if (cue.type === "opp") {
      return opportunities
        .filter((o) => !k || (o.company + o.role).toLowerCase().includes(k))
        .slice(0, 8)
        .map((o) => ({ id: o.id, label: o.company, sub: o.role }));
    }
    if (cue.type === "story") {
      return stories
        .filter((s) => !k || (s.title + s.org).toLowerCase().includes(k))
        .slice(0, 8)
        .map((s) => ({ id: s.id, label: s.title, sub: s.org }));
    }
    const search = roleSearcher ? roleSearcher() : cachedSearchRoles;
    if (!search) return [];
    return search(k || (lang === "zh" ? "产品" : "product"), 8).map((r) => ({
      id: r.id,
      label: r.name[lang],
      sub: r.familyName?.[lang],
    }));
  }, [cue, q, opportunities, stories, lang, roleSearcher]);

  /* 「/」之后打的字当筛选词用：打 /简历 就只剩和简历有关的几条 */
  const cmdQ = cue.kind === "cmd" ? val.replace(/^\//, "").trim().toLowerCase() : "";
  const list: Row[] =
    cue.kind === "cmd"
      ? CMDS.filter((c) => !cmdQ || (c.text + c.desc).toLowerCase().includes(cmdQ)).map((x) => ({
          id: x.text,
          label: x.text,
          sub: x.desc,
        }))
      : cue.type
        ? rows
        : TYPES.map((x) => ({ id: x.type, label: x.label, sub: x.desc }));

  /* 列表换了内容就把高亮拉回第一条，不然会停在一个已经不存在的下标上 */
  const len = list.length;
  useEffect(() => {
    setI(0);
  }, [cue.kind, cue.type, q, len]);

  const enter = (row: Row) => {
    if (cue.kind === "cmd") {
      /* 把那句话填进输入框，不直接发出去——他大多要补一句「就那家」再发 */
      setVal(row.label + " ");
      setCue({ kind: "none" });
      queueMicrotask(() => taRef.current?.focus());
      return;
    }
    if (!cue.type) {
      /* 选类别：把光标前那个 @… 换成「@机会：」，接着在这一类里筛 */
      const type = row.id as ResType;
      const label = TYPES.find((x) => x.type === type)?.label ?? "";
      if (found) {
        const sep = lang === "zh" ? "：" : ":";
        setVal(val.slice(0, found.at) + "@" + label + sep + val.slice(caret));
      }
      setCue({ kind: "res", type });
      queueMicrotask(() => taRef.current?.focus());
      return;
    }
    /* 选实例：整段替换成「@机会：腾讯 」，后面补一个空格好接着写 */
    const label = TYPES.find((x) => x.type === cue.type)?.label ?? "";
    const sep = lang === "zh" ? "：" : ":";
    if (found) {
      setVal(val.slice(0, found.at) + "@" + label + sep + row.label + " " + val.slice(caret));
    }
    setCue({ kind: "none" });
    queueMicrotask(() => taRef.current?.focus());
  };

  /* 键盘：上下移动、回车选中、Esc 退一级。挂在浮层自己身上不行——焦点始终在输入框里，
     所以监听窗口，并且只在浮层开着时生效。 */
  useEffect(() => {
    if (cue.kind === "none") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setI((n) => (list.length ? (n + 1) % list.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setI((n) => (list.length ? (n - 1 + list.length) % list.length : 0));
      } else if (e.key === "Enter" && !e.shiftKey && !(e as unknown as { isComposing?: boolean }).isComposing) {
        if (!list.length) return;
        e.preventDefault();
        e.stopPropagation();
        enter(list[i]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        /* 第二级退回第一级，第一级才关掉 */
        if (cue.kind === "res" && cue.type) setCue({ kind: "res" });
        else setCue({ kind: "none" });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [cue, list, i, val, caret, onStop]);

  if (cue.kind === "none") return null;

  const title = cue.kind === "cmd" ? t("cue_cmd_title") : t("cue_res_title");

  return (
    <div className="cue" role="listbox" aria-label={title}>
      <div className="cue-h eyebrow">{title}</div>
      <div className="cue-list">
        {list.length === 0 && <div className="cue-none">{t("cue_none")}</div>}
        {list.map((row, n) => {
          const Ico = cue.kind === "res" ? TYPE_ICON[(cue.type ?? (row.id as ResType)) as ResType] : null;
          const keys: string[] = [];
          return (
            <button
              key={row.id}
              className={`cue-row ${n === i ? "is-on" : ""}`}
              role="option"
              aria-selected={n === i}
              onPointerEnter={() => setI(n)}
              onClick={() => enter(row)}
            >
              {Ico && (
                <span className="cue-ico">
                  <Ico size={14} />
                </span>
              )}
              <span className="cue-txt">
                <span className="cue-l">{row.label}</span>
                {row.sub && <span className="cue-s">{row.sub}</span>}
              </span>
              {keys.length > 0 ? (
                <span className="cue-keys">
                  {keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              ) : (
                n === i && <ArrowRight size={13} className="cue-go" />
              )}
            </button>
          );
        })}
      </div>
      {cue.kind === "res" && (
        <div className="cue-foot">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          <span>{t("cue_nav")}</span>
          <Kbd>⏎</Kbd>
          <span>{t("cue_pick")}</span>
          <Kbd>esc</Kbd>
          <span>{t("cue_close")}</span>
        </div>
      )}
    </div>
  );
}
