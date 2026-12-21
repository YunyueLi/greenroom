/* 官网页脚 —— 落地页、定价页、法务页共用这一份。
   ============================================================================
   为什么要收成一份：这之前有三份各写各的（落地页 5 条链接 + 语言、定价页 3 条
   没有语言、法务页又是另一套），同一个站底下的东西每页长得不一样，owner 一眼就
   看出来了。现在 React 这两页引这个组件，法务页那份静态 HTML 由
   scripts/build-legal.mjs 照同样的结构生成，check-legal.mjs 比对两边的栏目与链接。

   形态照 cursor.com 逐屏量的（1440 宽）：
   · 页脚底色比页面深一档（它 #f2f1ed 对页面 #f7f7f4；我们用 --paper-2 对 --paper），
     不描上边线，靠底色分界
   · 内边距 67 / 边距 / 30；内容宽 1300，跟顶栏同一条带
   · 链接分栏，每栏 252 宽、栏距 10、行距 45；栏头 14px 浅色，链接 14px 墨色、
     每行高 30（够手指点）
   · 最底下一行：左边一句版权，右边语言（它那儿还有主题三档，我们官网定死纸白，
     没有可切的）
   我们只有四栏真实去处，就摆四栏；宁可空一点，也不为了凑满而编出不存在的页面。
   ============================================================================ */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, Globe } from "lucide-react";
import { useLang } from "../i18n";

/** 官方开源仓库地址（AGPL-3.0）。 */
const OSS_REPO = "https://github.com/YunyueLi/greenroom";

/* 语言选择：软底圆角胶囊（地球图标 + 当前语言 + 角标），点开在它上方浮一张面板，
   当前那条右边打勾。菜单是自己搭的 —— 原生 select 弹的是系统选择器，那一下就
   跳出这一页的语言了。键盘按 listbox 的规矩走：上下移动、回车选、Esc 关，
   关掉焦点回到胶囊。 */
const LANGS = [
  { id: "en", label: "English" },
  { id: "zh", label: "中文" },
] as const;

export function LangPick() {
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => LANGS.findIndex((l) => l.id === lang));
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  /* 点到别处、或者按 Esc，就收起来 */
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (id: (typeof LANGS)[number]["id"]) => {
    setLang(id);
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className={`lp-langpick${open ? " is-open" : ""}`} ref={box}>
      {open && (
        <ul
          className="lp-langmenu"
          role="listbox"
          aria-label={t("lp_lang_label")}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setCursor((c) => (c + (event.key === "ArrowDown" ? 1 : -1) + LANGS.length) % LANGS.length);
            }
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              choose(LANGS[cursor].id);
            }
          }}
        >
          {LANGS.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                role="option"
                aria-selected={item.id === lang}
                className={index === cursor ? "is-cursor" : ""}
                onMouseEnter={() => setCursor(index)}
                onClick={() => choose(item.id)}
              >
                {item.label}
                {item.id === lang ? <Check size={15} aria-hidden /> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="lp-langtrigger"
        ref={trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("lp_lang_label")}
        onClick={() => {
          setCursor(LANGS.findIndex((l) => l.id === lang));
          setOpen((v) => !v);
        }}
      >
        <Globe size={15} aria-hidden />
        <span>{LANGS.find((l) => l.id === lang)?.label}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
    </div>
  );
}

export function SiteFoot() {
  const { t } = useLang();
  return (
    <footer className="lp-foot">
      <div className="lp-foot-in">
        <nav className="lp-foot-cols" aria-label={t("lp_footer_nav")}>
          <div>
            <h3>{t("foot_col_product")}</h3>
            {/* 落地页上这两条是页内锚点，别的页要先回首页，所以一律写成绝对地址 */}
            <a href="/#work">{t("foot_features")}</a>
            <Link to="/pricing">{t("lp_nav_plans")}</Link>
            <Link to="/app">{t("lp_open_app")}</Link>
          </div>
          <div>
            <h3>{t("foot_col_resources")}</h3>
            <a href="/manual/quickstart.html">{t("foot_manual")}</a>
            <a href={OSS_REPO} target="_blank" rel="noreferrer">
              {t("lp_github")}
            </a>
            {/* 浏览器助手的下载不往这儿放：这条链接点下去直接落一个 zip，没有任何交代，
                而它的用途和装法要在具体那一步才说得清（「自动投简历」和「从邮件更新进度」
                两处都会在缺它的时候就地给出下载）。未登录的人拿到这个包也用不上——桥脚本
                只注入 greenroom 自己的域名，入口全在产品里。 */}
          </div>
          <div>
            <h3>{t("foot_col_legal")}</h3>
            <a href="/legal/privacy.html">{t("legal_privacy_h")}</a>
            <a href="/legal/terms.html">{t("legal_terms_h")}</a>
            <a href="/legal/terms.html#refunds">{t("legal_refund_h")}</a>
          </div>
          <div>
            <h3>{t("foot_col_contact")}</h3>
            <a href="mailto:privacy@ungetsu.net">privacy@ungetsu.net</a>
          </div>
        </nav>
        <div className="lp-foot-bar">
          <span>{t("lp_foot_copy")}</span>
          <LangPick />
        </div>
      </div>
    </footer>
  );
}
