import React, { useEffect, useMemo, useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Loader2, Sparkles, TriangleAlert, Building2 } from "lucide-react";
import type { Stage, Risk } from "../data/types";
import { useLang } from "../i18n";
import { domainOf, bundledLogo } from "../lib/company-logo";
import { COMPANY_MARK_SIZE, markRadius } from "../lib/tiers";
// 兼容现有导入；基础控件与反馈组件不依赖机会、公司或评分等业务模型。
export { Button, IconButton } from "./ui/Button";
export { EmptyState, Skeleton, ErrorNote } from "./ui/feedback";

/* ---- Company mark ----------------------------------------------------------- */
export function Mark({
  size = COMPANY_MARK_SIZE.card,
  company,
  url,
}: {
  /** 旧存档仍带这两个字段；未知态不再把它们画成随机色头像。 */
  short: string;
  hue: string;
  size?: number;
  /** 公司全名。给了就先试官方图标，取不到才回落安全的组织标。 */
  company?: string;
  /** 这条机会的招聘页地址，域名从它身上取最准 */
  url?: string;
}) {
  const style = {
    width: size,
    height: size,
    borderRadius: markRadius(size),
  } as React.CSSProperties;

  /* 只使用随包资产。未知公司直接显示本地组织标，不把用户关注的公司域名、IP 与访问
     时间发送给任何图标聚合服务。 */
  const domain = useMemo(() => (company ? domainOf(company, url) : ""), [company, url]);
  const src = bundledLogo(domain);

  if (src) {
    return (
      <span className="mark-chip is-logo" style={style} aria-hidden>
        <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      </span>
    );
  }
  /* 未知公司不再画随机色双字头像。公司名就在旁边，重复塞两个汉字既难看又没有新增
     信息；更糟的是它把组织画成了「人」。Fluent 2 对公司／组织使用方形容器，圆形留给
     个人。这里用统一的组织线标，表明「公司身份未取得官方 Logo」，不伪造品牌资产。 */
  const iconSize = size <= 24 ? 12 : size <= 32 ? 16 : Math.round(size * 0.46);
  return (
    <span className="mark-chip is-fallback" style={style} aria-hidden>
      <Building2 size={iconSize} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

/* 这里原来还有一个 Avatar：一个色块顶着名字里的两个字，曾经是「我的头像」的默认。
   现在自己的头像只有两种长相——生成式头像或自己传的照片（见 lib/role-avatar 的
   MeAvatar），那个方块连同它的样式一起去掉了，别再把它请回来。 */

/* ---- Keyboard hint ---------------------------------------------------------- */
export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/* ---- Eyebrow / section label ------------------------------------------------ */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <span className="eyebrow">{children}</span>;
}

/* ---- Pill / badge ----------------------------------------------------------- */
export function Pill({
  tone = "neutral",
  children,
  dot,
  className = "",
}: {
  tone?: "neutral" | "signal" | "blue" | "amber" | "red" | "violet";
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`pill pill-${tone} ${className}`}>
      {dot && <span className="pill-dot" />}
      <span className="pill-text">{children}</span>
    </span>
  );
}

/**
 * 示例标记。随版本自带的那几条内容必须一眼能认出来，否则用户会把虚构公司当成
 * 自己投过的岗位。样式刻意压得很轻——它是注解，不是状态，不该跟阶段徽标抢注意力。
 */
export function SampleTag() {
  const { t } = useLang();
  return (
    <span className="sample-tag" title={t("sample_tag_hint")}>
      <span>{t("sample_tag")}</span>
    </span>
  );
}

/**
 * 生成状态。贴完招聘信息先落一条空壳、人立刻进得来，所以「这条还在生成」和
 * 「生成失败了」必须在界面上说清楚——否则用户看到的就是一条莫名其妙的空机会。
 * 失败一定要带重试：只报错不给出路，等于把人困在原地。
 */
export function GenStatus({ o, onRetry }: { o: { generating?: boolean; genError?: string }; onRetry?: () => void }) {
  const { t } = useLang();
  if (o.generating)
    return (
      <span className="genstat is-run" role="status">
        <Loader2 size={13} className="spin" />
        {t("gen_generating")}
      </span>
    );
  if (!o.genError) return null;
  return (
    <span className="genstat is-bad" role="status">
      <TriangleAlert size={13} />
      <span className="genstat-msg">
        {t("gen_failed")}
      </span>
      {onRetry && (
        <button className="genstat-retry" onClick={onRetry}>
          {t("gen_retry")}
        </button>
      )}
    </span>
  );
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="tag"><span>{children}</span></span>;
}

/* ---- Stage badge ------------------------------------------------------------ */
const STAGE_META: Record<Stage, { label: string; tone: string }> = {
  sourced: { label: "Sourced", tone: "neutral" },
  matched: { label: "Matched", tone: "blue" },
  tailored: { label: "Tailored", tone: "violet" },
  applied: { label: "Applied", tone: "indigo" },
  screening: { label: "Screening", tone: "amber" },
  interviewing: { label: "Interviewing", tone: "teal" },
  offer: { label: "Offer", tone: "signal" },
  closed: { label: "Closed", tone: "muted" },
};
/* 存档里的 stage 可能缺失或是没见过的值（半截数据、旧版本留下的阶段名）。
   查表落空就直接读 .tone，整屏跟着崩——按「刚收进」处理，屏还开得了。 */
const stageMeta = (s: Stage) => STAGE_META[s] ?? STAGE_META.sourced;
export function StageBadge({ stage }: { stage: Stage }) {
  const m = stageMeta(stage);
  const { t } = useLang();
  return <span className={`stage stage-${m.tone}`}><span>{t("stage_" + (STAGE_META[stage] ? stage : "sourced"))}</span></span>;
}
/** 只要阶段的色调（给「标记角上的状态点」这类自绘处用） */
export const stageTone = (s: Stage) => stageMeta(s).tone;
export const STAGES: Stage[] = [
  "sourced",
  "matched",
  "tailored",
  "applied",
  "screening",
  "interviewing",
  "offer",
  "closed",
];
export const stageLabel = (s: Stage) => STAGE_META[s].label;

/* ---- Risk tag --------------------------------------------------------------- */
export function RiskTag({ level, label, generic = false }: { level: Risk; label?: string; generic?: boolean }) {
  const tone = level === "high" ? "red" : level === "medium" ? "amber" : "signal";
  const { t } = useLang();
  /* label 空 = 这条还没判断过风险（新建的、生成中的、生成失败的）。这时候既不能
     留一个没有文字的圆点，也不能退回显示「低」——那是替它做了一个没做过的判断。
     整个标记不出现才是对的。generic 是给确实知道等级、只是不需要说明的地方用的。 */
  if (!label && !generic) return null;
  const text = label || t("risk_" + level);
  return (
    <span className={`risk risk-${tone}`} title={label}>
      <span className="risk-dot" />
      <span className="risk-text">{text}</span>
    </span>
  );
}

/* ---- Fit score -------------------------------------------------------------- */
export function fitTone(n: number) {
  if (n >= 85) return "signal";
  if (n >= 75) return "blue";
  if (n >= 65) return "amber";
  return "red";
}
export function FitScore({ value, bar = true, unknown = false }: { value: number; bar?: boolean; unknown?: boolean }) {
  const tone = fitTone(value);
  const { t } = useLang();
  /* 还没算过契合度时显示一道短横，不显示 0。0 和 92 用的是同一套视觉，摆在一起
     读起来就是「算过了，只有 0 分」——那是假信息。 */
  if (unknown)
    return (
      <span className="fit fit-none" title={t("fit_unknown")}>
        <span className="fit-n num">—</span>
      </span>
    );
  // The colour bands (green/blue/amber/red) carried meaning nobody explained —
  // every score chip now answers "why is 84 blue" on hover.
  return (
    <Hint label={t("fit_bands")} side="top">
      <span className={`fit fit-${tone}`}>
        <span className="fit-n num tnum">{value}</span>
        {bar && (
          <span className="fit-bar">
            <span className="fit-bar-fill" style={{ width: `${value}%` }} />
          </span>
        )}
      </span>
    </Hint>
  );
}
/* 数字与弧一起从当前值缓动到目标值（挂载时从 0 扫入）。用 rAF 而不是 CSS 过渡：
   数字必须和弧同一条缓动曲线，两套机制各自缓动一定漂。减弱动效时直接落定。 */
function useCountUp(value: number, dur = 600): number {
  const [shown, setShown] = React.useState(0);
  const shownRef = React.useRef(0);
  shownRef.current = shown;
  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(value);
      return;
    }
    const from = shownRef.current;
    if (from === value) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(from + e * (value - from)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, dur]);
  return shown;
}

export function FitRing({ value, size = 44 }: { value: number; size?: number }) {
  const shown = useCountUp(value);
  const tone = fitTone(value);
  const { t } = useLang();
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  return (
    /* 圆环和小分数条同一套色档，同样得能回答「为什么 84 是蓝的」 */
    <span className={`fitring fitring-${tone}`} style={{ width: size, height: size }} title={t("fit_bands")}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} className="fitring-track" strokeWidth={3.5} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="fitring-arc"
          strokeWidth={3.5}
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown / 100)}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="fitring-n num tnum">{shown}</span>
    </span>
  );
}

/* ---- Meter ------------------------------------------------------------------ */
/* 挂载后下一帧才落到真值：首帧 0，CSS 过渡把它扫进来（挂载扫入）。
   减弱动效时全局规则把过渡时长归零，等效直接落定。 */
export function Meter({ value, tone = "signal" }: { value: number; tone?: string }) {
  const [armed, setArmed] = React.useState(false);
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <span className={`meter meter-${tone}`}>
      <span className="meter-fill" style={{ transform: `scaleX(${(armed ? value : 0) / 100})` }} />
    </span>
  );
}

/* ---- Score row + strength meter --------------------------------------------
   The same two ideas were drawn four ways across the app. Fixed vocabulary now:
     · FitRing    — the ONE headline score on a screen (作战室表头 / 模拟成绩 / 建档)
     · FitScore   — a score inline in a dense row (管线表格 / 工作室)
     · ScoreRow   — a labelled score in a breakdown list (匹配概览 / 模拟各维度)
   ScoreRow used to be the same markup pasted into three screens, and strength was
   a local component in 经历库 while 工作室 drew the identical idea as colour pills. */
export function ScoreRow({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="scorerow">
      <span className="scorerow-l">{label}</span>
      <Meter value={value} tone={tone ?? fitTone(value)} />
      <span className="scorerow-n num tnum">{value}</span>
    </div>
  );
}

/** Ordinal evidence strength. `level` is strong | medium | thin. */
/* ---- Card ------------------------------------------------------------------- */
export function Card({
  children,
  className = "",
  ...rest
}: { children: React.ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card ${className}`} {...rest}>
      {children}
    </div>
  );
}

export { Segmented } from "./ui/Segmented";
export { Select } from "./ui/Select";
export { SearchSelect } from "./ui/SearchSelect";

/* ---- Source chip (trust primitive: click to reveal) ------------------------- */
const SRC_KIND_KEY: Record<string, string> = {
  web: "src_kind_web",
  jd: "src_kind_jd",
  atlas: "src_kind_atlas",
  recruiter: "src_kind_recruiter",
  story: "src_kind_story",
  script: "src_kind_script",
  resume: "src_kind_resume",
};
/* Provenance chip: a confidence dot, an optional muted kind tag, the source
   name, and an optional faint date. No middot chains — each fact gets its own
   visual slot (Linear/Geist labelling). */
export function SourceChip({
  label,
  kind,
  date,
  confidence,
  included,
  onClick,
}: {
  label: string;
  kind?: "web" | "jd" | "atlas" | "recruiter" | "story" | "script" | "resume";
  date?: string;
  confidence?: "high" | "medium" | "low";
  /** 只表示这份材料已被带入上下文，不冒充没有计算过的可信度分数。 */
  included?: boolean;
  onClick?: () => void;
}) {
  const { t } = useLang();
  const tone = included || confidence === "high" ? "signal" : confidence === "low" ? "amber" : "blue";
  /* 色点是可信度，但没人天生知道绿蓝黄各代表什么——悬停给一句话 */
  const confKey = confidence === "high" ? "src_conf_high" : confidence === "low" ? "src_conf_low" : "src_conf_medium";
  const inner = (
    <>
      <span className={`srcchip-dot srcchip-${tone}`} />
      {kind && <span className="srcchip-kind">{t(SRC_KIND_KEY[kind])}</span>}
      <span className="srcchip-l truncate">{label}</span>
      {date && <span className="srcchip-date num">{date}</span>}
    </>
  );
  const title = included ? t("src_included") : confidence ? t(confKey) : undefined;
  /* 没给 onClick 就不是按钮。八处调用点里没有一处传了它，而按钮语义加上悬停变色
     等于在说「点我看来源」——点下去什么都不发生。可点的才画成可点的。 */
  if (!onClick) {
    return (
      <span className="srcchip is-static" title={title}>
        {inner}
      </span>
    );
  }
  return (
    <button className="srcchip" onClick={onClick} type="button" title={title}>
      {inner}
    </button>
  );
}

/* ---- Tooltip ---------------------------------------------------------------- */
export function Hint({
  label,
  children,
  side = "top",
  url,
  delay = 280,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  /** 浮层里放的是一整条网址：放宽一点、允许断词，否则它会把浮层顶得比屏幕还宽 */
  url?: boolean;
  delay?: number;
}) {
  return (
    <Tooltip.Root delayDuration={delay}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className={`tip${url ? " is-url" : ""}`} side={side} sideOffset={8}>
          {label}
          {/* 玻璃面上不画箭头：箭头是一个实心 svg，模糊和内高光都到不了它身上，画出来是一个
              突出来的三角。用 CSS 藏也藏不掉——Radix 给它写了行内 display，行内样式压过类
              选择器，只能靠 !important，那种压法不如干脆不渲染。 */}
          {/* 玻璃面上不画箭头：实心 svg 接不到模糊与高光 */}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export const TooltipProvider = Tooltip.Provider;

/* ---- Divider ---------------------------------------------------------------- */
export function Divider({ label }: { label?: string }) {
  if (!label) return <hr className="hairline" />;
  return (
    <div className="divider-l">
      <span className="hairline grow" />
      <span className="eyebrow">{label}</span>
      <span className="hairline grow" />
    </div>
  );
}

/* ---- AI 记号与等待态 --------------------------------------------------------- */
/* 全站约定：紫 + 星芒 = 「AI 产出/AI 建议」，只做身份标识，不做动作色。
   动作按钮仍走动作色，避免把「谁做的」和「做什么」混成一种颜色。 */
export function AiMark({ label }: { label?: string }) {
  return (
    <span className="ai-mark" title={label}>
      <Sparkles size={11} />
      <span>{label ?? "AI"}</span>
    </span>
  );
}

/* AI 干活时的一行小字：紫点呼吸 + 说明文字，放在结果将要出现的位置。 */
export function AiWorking({ label }: { label: string }) {
  return (
    <span className="ai-working" role="status">
      <span className="ai-working-dot" />
      {label}
    </span>
  );
}
