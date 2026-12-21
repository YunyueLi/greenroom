import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ChevronDown, Flame, Github, Globe, LayoutGrid } from "lucide-react";
import { GreenroomDoor, Wordmark } from "../components/Brand";
import { useLang } from "../i18n";
import { PlanSelection } from "../components/commerce/PlanSelection";
import { usePlanPurchase } from "../lib/use-plan-purchase";
import { CATALOG_FACTS, INDUSTRY_ROLES, ROLE_CARDS } from "../data/catalog-facts.generated";
import { roleAvatar } from "../lib/role-avatar";
import { IndustryIcon, iconIdFor } from "../lib/industry-icon";
import { ProductReel, ProductStage, type Scene as SceneName } from "./landing/ProductReel";
import { usePinnedTheme } from "../components/shell/app-context";
import { getSession } from "../lib/auth";
import { SiteFoot } from "../components/SiteFoot";
import { SiteNav } from "../components/SiteNav";

/* 对外的岗位数、行业数一律从目录实算，见 data/catalog-facts.generated.ts
   （由 scripts/gen-catalog-facts.mjs 生成，prebuild 校验它跟目录一致）。
   这里以前手写着「940 个岗位、108 个行业」，两个数都跟目录里的真实条目对不上——
   手填的对外数字只要写下来就开始过期，所以这一页不再出现任何手写的数。 */
const nf = new Intl.NumberFormat("en-US");

function useReveal() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".lp .rv"));
    if (!els.length) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      els.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          (entry.target as HTMLElement).classList.add("in");
          io.unobserve(entry.target);
        }),
      { rootMargin: "0px 0px -7% 0px", threshold: 0.05 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function useScrolled(px = 56) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => setScrolled(window.scrollY > px);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [px]);
  return scrolled;
}

export function Landing() {
  /* 当前放到第几幕提到这一层：功能清单点一条，上面那块产品窗口就切过去，
     并把窗口滚回视野里。清单和窗口是同一个原型的两端。 */
  const [scene, setScene] = useState<SceneName | undefined>(undefined);
  useReveal();
  const [animate, setAnimate] = useState(false);

  /* 这一页只有一种长相，写死，不跟主题偏好走。
     不是漏了挂 Provider：styles/landing.css 里 .lp 自带一整套米白纸底的配色，
     跟母站 ungetsu.net 走，深色下没有对应的一套。实测把 data-theme 压成 dark，
     页面本身还是纸白（.lp 的变量覆盖了全局令牌），只有里面嵌的产品演示窗口翻成
     深色——纸白页里镶一块黑窗，比整页深色更难看。所以定死浅色，连地址栏一起。
     定价页同一套 .lp 版式，同样处理。 */
  usePinnedTheme("light");
  /* 顶栏滚动后加一条发丝线。这一页需要它，别的页顶栏一直是实的。 */
  const solid = useScrolled();

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.paper;
    root.dataset.paper = "warm";
    setAnimate(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    return () => {
      if (previous) root.dataset.paper = previous;
      else delete root.dataset.paper;
    };
  }, []);

  return (
    <div className="lp" data-anim={animate ? "on" : undefined}>
      <SiteNav home solid={solid} door current="product" />
      <main>
        <Hero />
        {/* 岗位覆盖紧跟首屏：首屏答「长什么样」，这一节紧接着答「管不管我这行」。
            原来首屏底下摆着两个数字（1443 个岗位 / 43 个行业），那面墙把同一件事
            讲得更明白，两处并存就是重复，数字那一块已经撤掉。 */}
        <Reach />
        <Work scene={scene ?? "command"} onPick={setScene} />
        <Plans />
        <Close />
      </main>
      <SiteFoot />
    </div>
  );
}

function Hero() {
  const { t } = useLang();
  return (
    <section className="lp-hero" aria-labelledby="lp-hero-title">
      <div className="lp-hero-in">
        {/* 标题只一行、字重 400、字号收到 30 上下 —— 照 cursor 实测的那一档。
            之前那版 88px 的衬线巨标跟这种气质完全相反：它靠小、靠密、靠稳。 */}
        <h1 className="lp-h1 rv" id="lp-hero-title">
          {t("lp_h1_one")}
        </h1>
        <p className="lp-lede lp-hero-lede rv" style={{ "--i": 1 } as React.CSSProperties}>
          {t("lp_lede")}
        </p>
        <div className="lp-hero-actions rv" style={{ "--i": 2 } as React.CSSProperties}>
          <Link to="/signup?next=%2Fapp" className="lp-pill is-primary">
            {t("lp_cta_resume")}
          </Link>
          <a className="lp-pill" href="#work">
            {t("lp_cta_demo")}
          </a>
        </div>

        {/* 一整块展示台：底图上浮着两个真窗口。首屏最该答的是「这东西长什么样」。 */}
        <div className="lp-hero-stage rv" style={{ "--i": 3 } as React.CSSProperties}>
          <ProductStage />
        </div>
      </div>
    </section>
  );
}

function Grain() {
  return <span className="lp-grain" aria-hidden />;
}

/* 六条功能各自对应放映里的一幕：点一条就把上面那块产品窗口切到那一屏。
   清单不只是说明，它是这块原型的遥控器。 */
const WORK = [
  ["lp_feat_command", "lp_feat_command_t", "lp_feat_command_b", "command"],
  ["lp_feat_pipe", "lp_feat_pipe_t", "lp_feat_pipe_b", "pipeline"],
  ["nav_discover", "lp_w_disc_t", "lp_w_disc_b", "discover"],
  ["nav_studio", "lp_w_studio_t", "lp_w_studio_b", "studio"],
  ["lp_feat_atlas", "lp_feat_atlas_t", "lp_feat_atlas_b", "atlas"],
  ["nav_live", "lp_live_t", "lp_live_b", "live"],
] as const;

function Work({ scene, onPick }: { scene: SceneName; onPick: (s: SceneName) => void }) {
  const { t } = useLang();
  const cur = WORK.find((w) => w[3] === scene) ?? WORK[0];
  return (
    <section className="lp-work" id="work" aria-labelledby="lp-work-title">
      {/* 这一节的四块都装在同一个 1300 的列里。之前是每块各自 min(100%,1300)
          再 auto 居中，宽屏上「有上限的块」和「没上限的块」左边缘对不齐，
          说明文字会跑到页签左侧去。对齐这种事交给一个容器，别逐块调边距。 */}
      <div className="lp-work-in">
        {/* 每一节上面那种大写加宽的小抬头（PRODUCT / PRICING）已经全部去掉：
            参照站没有一处这么写，标题自己就够交代这一节讲什么。 */}
        <header className="lp-section-head rv">
          <h2 className="lp-h2" id="lp-work-title">
            {t("lp_work_intro_t")}
          </h2>
          <p className="lp-body">{t("lp_work_intro_b")}</p>
        </header>

        {/* 页签选功能，下面那块窗口跟着切。窗口里跑的是真产品，所以「看功能」和
            「上手试」是同一件事，不用先看一段说明再去别处试。 */}
        <div className="lp-tabs" role="tablist" aria-label={t("rl_tabs_label")}>
          {WORK.map(([tag, , , sc]) => (
            <button
              type="button"
              key={sc}
              role="tab"
              aria-selected={sc === scene}
              className={sc === scene ? "on" : ""}
              onClick={() => onPick(sc)}
            >
              {t(tag)}
            </button>
          ))}
        </div>

        <div className="lp-work-copy" key={cur[3]}>
          <h3>{t(cur[1])}</h3>
          <p>{t(cur[2])}</p>
        </div>

        <div className="lp-work-stage rv">
          <ProductReel scene={scene} />
        </div>
      </div>
    </section>
  );
}

/* 岗位覆盖这一节。
   全部 1443 个岗位名铺成一面墙，横向缓慢漂移；下面按行业列出各自的岗位数。
   两样东西都是目录实算，没有一个是为了好看编的——这一节的说服力全靠这一点：
   访客在墙上找到自己那行字，比读「支持各行各业」有用得多。

   墙分成几行等长的条带，不是一行一个行业：行业之间条目数差得远（互联网 272，
   汽车 50），按行业分行会出现一条长得走不完、一条一眼看穿的参差。等长条带各自
   速度略有差别，读起来是活的，不是齿轮。 */
const WALL_ROWS = 3;
/* 漂移速度，像素每秒。定速度而不是定时长：每行内容长度不同（中英文宽度也不同），
   写死时长会让某几行快得读不清。时长由脚本按实测宽度算出来。 */
const WALL_SPEED = 26;

/* 落地页上的岗位卡：跟产品里岗位目录那张卡同一副长相（头像 + 岗位名 + 一句职责，
   高频岗位挂一枚火苗），只是这里不能点，也换成纸面这一套颜色。
   头像走产品自己那支 roleAvatar：同一个岗位在目录页、⌘K、工卡上是同一张脸，
   落地页也得是同一张，不然「这就是产品里那张卡」这句话就不成立。
   用的是纯函数版本，不是 RoleAvatar 组件——后者要读用户的外观偏好，得挂在应用外壳
   的 Provider 里，落地页没有那层。 */
type RoleCardData = { name: string; gist: string; seed: string; hot: boolean };

function RoleCardStill({ role }: { role: RoleCardData }) {
  const { t } = useLang();
  return (
    <span className="lp-rc">
      {/* is-pixel 是全站那条像素头像的渲染规则：不加就被浏览器抹成一团糊。 */}
      <img className="lp-rc-av is-pixel" src={roleAvatar(role.seed)} width={30} height={30} alt="" aria-hidden />
      <span className="lp-rc-main">
        <span className="lp-rc-l1">
          <span className="lp-rc-name">{role.name}</span>
          {role.hot && (
            <span className="lp-rc-mk">
              <Flame size={12} />
              <span className="sr-only">{t("atlas_hot")}</span>
            </span>
          )}
        </span>
        <span className="lp-rc-gist">{role.gist}</span>
      </span>
    </span>
  );
}

function Reach() {
  const { t, lang } = useLang();
  /* 点一个行业，这面墙就只剩那个行业的卡 —— 下面那张行业表不是插图，是这面墙的开关。
     没选的时候三行铺满，逐张发牌分行（抽样按行业顺序排，按段切会让一整行全是制造业）；
     选了之后只剩一行，那个行业的卡横着走。 */
  const [pick, setPick] = useState<number | null>(null);
  const rows = useMemo(() => {
    const take = (r: (typeof ROLE_CARDS)[number]): RoleCardData => ({
      name: lang === "zh" ? r[0] : r[1],
      gist: lang === "zh" ? r[2] : r[3],
      /* 头像种子固定用英文名：产品里就是这么播的，换成中文名同一个岗位会长出另一张脸。 */
      seed: r[1] || r[0],
      hot: r[4] === 1,
    });
    const source = pick === null ? ROLE_CARDS : ROLE_CARDS.filter((r) => r[5] === pick);
    const out: RoleCardData[][] = Array.from({ length: WALL_ROWS }, () => []);
    source.forEach((role, i) => out[i % WALL_ROWS].push(take(role)));
    /* 三行的高度不许变：选了行业之后卡片少了，一行摆不满，横移就会露出空档，
       而且整块一矮，下面那张表会往上跳到光标底下。所以短了就把这一行自己再排一遍，
       排到够长为止（十张约两千八百像素，加上无缝那一份足够铺满宽屏）。 */
    return out.map((row) => {
      if (!row.length) return row;
      const filled = [...row];
      while (filled.length < 10) filled.push(...row);
      return filled;
    });
  }, [lang, pick]);
  const most = INDUSTRY_ROLES[0][2];

  /* 每行按自己的宽度换算时长。字号跟着视口走，所以宽度会变，用 ResizeObserver 跟。 */
  const wall = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = wall.current;
    if (!root) return;
    const tracks = Array.from(root.querySelectorAll<HTMLElement>(".lp-wall-track"));
    const measure = () => {
      tracks.forEach((track) => {
        /* 一半就是一遍名单的宽度：位移到一半时第二遍正好接上首位。 */
        const one = track.scrollWidth / 2;
        if (one > 0) track.style.setProperty("--dur", `${Math.round(one / WALL_SPEED)}s`);
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    tracks.forEach((track) => ro.observe(track));
    return () => ro.disconnect();
  }, [lang, pick]);

  return (
    <section className="lp-reach" id="reach" aria-labelledby="lp-reach-title">
      <div className="lp-reach-in">
        <header className="lp-section-head rv">
          <h2 className="lp-h2" id="lp-reach-title">
            {t("lp_reach_t")}
          </h2>
          <p className="lp-body">
            {t("lp_reach_b", {
              roles: nf.format(CATALOG_FACTS.roles),
              industries: CATALOG_FACTS.industries,
              families: CATALOG_FACTS.families,
            })}
          </p>
        </header>
      </div>

      {/* 出血到两边：这一面墙就是这一节的主角，装在 1300 的列里就没有「铺开」的意思了。
          每条带里的卡片排两遍，位移到一半时首尾正好接上，看着是无缝的一条。
          第二遍只为接缝，读屏跳过，否则同一批岗位会被念两次。 */}
      {/* 外层这一格永不重挂：它带着 .rv，入场那套只在挂载时被观察一次，重挂之后再也不会
          被观察到，于是永远停在透明 —— 点一个行业整面墙消失，就是这么来的。
          换内容的重挂放在里层，顺手让它走一段很短的入场。 */}
      <div className="lp-wall rv" aria-label={t("lp_reach_wall")} role="group" ref={wall}>
        <div className="lp-wall-in" key={pick ?? "all"}>
          {rows.map((row, index) => (
            <div className="lp-wall-row" key={index} data-back={index % 2 === 1 ? "" : undefined}>
              <div className="lp-wall-track">
                <span className="lp-wall-run">
                  {row.map((role, i) => (
                    <RoleCardStill key={i} role={role} />
                  ))}
                </span>
                <span className="lp-wall-run" aria-hidden>
                  {row.map((role, i) => (
                    <RoleCardStill key={i} role={role} />
                  ))}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 行业开关：产品里那套行业字形，一枚一枚摆开。
          ------------------------------------------------------------------------
          之前几版全在重复摆数字（表格、卡片、大小不一的数字），十四个数字反复出现，
          读者一个都记不住，也没有用。数字只留一个：当前选中的行业有多少岗位，
          没选就是全部。图标用的是产品里岗位选择器那一套（lib/industry-icon），
          不另画一套 —— 落地页和产品里是同一枚字形。
          点一枚，上面那面墙就只剩这个行业的岗位卡；再点一下退回全部。 */}
      <div className="lp-reach-in">
        <p className="lp-inds-read" aria-live="polite">
          <span className="lp-inds-n" key={pick ?? "all"}>
            {nf.format(pick === null ? CATALOG_FACTS.roles : INDUSTRY_ROLES[pick][2])}
          </span>
          <span className="lp-inds-what">
            {pick === null
              ? t("lp_reach_all", { industries: CATALOG_FACTS.industries })
              : t("lp_reach_one", { industry: lang === "zh" ? INDUSTRY_ROLES[pick][0] : INDUSTRY_ROLES[pick][1] })}
          </span>
        </p>

        <ul className="lp-inds" aria-label={t("lp_reach_inds")}>
          {INDUSTRY_ROLES.map(([zh, en, , id], i) => (
            <li key={id}>
              <button
                type="button"
                className={pick === i ? "lp-ind is-on" : "lp-ind"}
                aria-pressed={pick === i}
                onClick={() => setPick((cur) => (cur === i ? null : i))}
                title={lang === "zh" ? zh : en}
              >
                <IndustryIcon id={iconIdFor(id)} className="lp-ind-ico" />
                <span className="lp-ind-name">{lang === "zh" ? zh : en}</span>
              </button>
            </li>
          ))}
          {/* 第十五格：回到全部。十四个行业排五列正好空一格，这一格既补齐网格，
              也给筛完之后一个明确的退路（否则只能再点一次那个行业才退回来）。 */}
          <li>
            <button
              type="button"
              className={pick === null ? "lp-ind is-on" : "lp-ind"}
              aria-pressed={pick === null}
              onClick={() => setPick(null)}
            >
              <LayoutGrid size={18} className="lp-ind-ico" />
              <span className="lp-ind-name">{t("lp_reach_reset")}</span>
            </button>
          </li>
        </ul>
      </div>
    </section>
  );
}

function Plans() {
  const purchase = usePlanPurchase("home");
  const { t, c } = purchase;
  return (
    <section className="lp-plans cm-pricing cm-home-plans" id="plans" aria-labelledby="lp-plans-title">
      <Grain />
      <header className="lp-plans-head rv">
        <h2 className="lp-h2" id="lp-plans-title">
          {t("lp_plans_t")}
        </h2>
        <p className="lp-lede">{c.homePlansLead}</p>
      </header>

      <PlanSelection purchase={purchase} surface="home" />
      <div className="lp-plans-foot"><p>{c.homePlansFree}</p><Link className="lp-text-link" to="/pricing">{t("lp_see_pricing")}<ArrowRight size={15} aria-hidden="true" /></Link></div>
    </section>
  );
}

function Close() {
  const { t } = useLang();
  return (
    <section className="lp-close" aria-labelledby="lp-close-title">
      <Grain />
      <div className="lp-cta-row rv">
        <div className="lp-close-copy">
          <h2 className="lp-h2" id="lp-close-title">
            {t("lp_cta_h")}
          </h2>
          <p className="lp-close-note">{t("lp_cta_b")}</p>
        </div>
        <Link to="/signup?next=%2Fapp" className="lp-pill is-light">
          {t("lp_cta_resume")}
          <ArrowRight size={15} />
        </Link>
      </div>
    </section>
  );
}
