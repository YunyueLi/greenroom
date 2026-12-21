import { useEffect, useMemo } from "react";
import { ArrowRight, FilePenLine, ListChecks, Sparkles, Speech, Target, Wand2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../data/demo-i18n";
import { currentResumeArtifact, getWorkspace } from "../data/store";
import { useLang } from "../i18n";
import { Conversation } from "../components/Conversation";
import { DotField } from "../components/DotField";
import { InstantKickoff } from "../components/InstantKickoff";
import { WebpImage } from "../components/WebpImage";
import { useApp } from "../components/shell/app-context";
import { deriveNextSteps } from "../lib/next-steps";
import { ensureThread } from "../data/chat";

/* ============================================================================
   指挥台
   ----------------------------------------------------------------------------
   首屏围绕同一段助手对话组织，不另设教程、命令面板或重复导航。
   建议根据用户当前的简历、机会和经历数据生成，优先呈现可直接完成的真实任务。
   ============================================================================ */

type Sug =
  | {
      kind: "navigate";
      icon: typeof Target;
      label: string;
      description: string;
      to: string;
      state?: { addOpen?: boolean };
      guided?: boolean;
    }
  | {
      kind: "ask";
      icon: typeof Target;
      label: string;
      description: string;
      ask: string;
    };

function useSuggestions(): Sug[] {
  const { t } = useLang();
  /* useWorkspace 只给界面要用的那几样，简历原文不在里面。它内部订阅了同一个 store，
     所以这里直接取一次原始工作台就行，数据变了照样会重新渲染。 */
  const { opportunities, stories } = useWorkspace();
  const resumeText = currentResumeArtifact(getWorkspace())?.text ?? "";
  return useMemo(() => {
    const mine = opportunities.filter((o) => !o.sample);
    const live = mine.filter((o) => o.stage !== "closed");
    const steps = deriveNextSteps(live.length ? live : opportunities).filter((s) => !s.sample);
    const out: Sug[] = [];

    /* 简历是岗位匹配、定制与面试准备的证据基础。新用户直接进入真实工作室，
       不用对话框模拟上传流程。 */
    if (!resumeText?.trim()) {
      out.push({
        kind: "navigate",
        icon: FilePenLine,
        label: t("home_sug_resume"),
        description: t("home_sug_resume_desc"),
        to: "/app/studio",
        guided: true,
      });
    }
    /* 手上真有事的时候，第一条直接指名道姓——「早上好」下面接一句
       「腾讯那场帮我准备一下」，比四条通用文案有用得多。 */
    const top = steps[0];
    if (top) {
      out.push({
        kind: "ask",
        icon: Sparkles,
        label: t("home_sug_next", { co: top.company }),
        description: t("home_sug_next_desc"),
        ask: t("home_sug_next_q", { co: top.company, what: top.title }),
      });
    }
    if (!mine.length) {
      out.push({
        kind: "navigate",
        icon: Target,
        label: t("home_sug_jd"),
        description: t("home_sug_jd_desc"),
        to: "/app/pipeline",
        state: { addOpen: true },
        guided: true,
      });
    }
    if (!stories.filter((s) => !s.sample).length && resumeText?.trim()) {
      out.push({
        kind: "ask",
        icon: Wand2,
        label: t("home_sug_stories"),
        description: t("home_sug_stories_desc"),
        ask: t("home_sug_stories_q"),
      });
    }
    if (live.length) {
      out.push({
        kind: "ask",
        icon: Speech,
        label: t("home_sug_mock"),
        description: t("home_sug_mock_desc"),
        ask: t("home_sug_mock_q"),
      });
    }
    /* 兜底：新用户上面几条可能只凑出一两条，补一条永远说得通的 */
    if (out.length < 3) {
      out.push({
        kind: "ask",
        icon: ListChecks,
        label: t("home_sug_look"),
        description: t("home_sug_look_desc"),
        ask: t("home_sug_look_q"),
      });
    }
    return out.slice(0, 3);
  }, [opportunities, stories, resumeText, t]);
}

function Welcome() {
  const { t, lang } = useLang();
  const { opportunities } = useWorkspace();
  /* 名字只认他自己填的。示例人物的名字绝不能出现在问候位——一个求职工具最基本的
     信任前提是「这是我的工作台」，进来被叫成别人，人会认为自己在看一个演示。 */
  const mine = getWorkspace().profile?.name?.trim();
  const open = opportunities.filter((o) => !o.sample && o.stage !== "closed").length;
  const hour = new Date().getHours();
  const slot = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const greet = mine ? `greeting_${slot}` : `greeting_${slot}_anon`;

  return (
    <div className="hw">
      <h1 className="hw-h">{t(greet, { name: mine ? mine.split(" ")[0] : "" })}</h1>
      {/* 小字全是数据里有的事实，不是口号。两件事各占一个槽，中间是一条发丝竖线——
          全站禁「A · B」那种用中点把几件事排成一串的写法。 */}
      <p className="hw-sub">
        <span>
          {lang === "zh"
            ? `${new Date().getMonth() + 1} 月 ${new Date().getDate()} 日 周${"日一二三四五六"[new Date().getDay()]}`
            : new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", weekday: "long" })}
        </span>
        {open > 0 && <span className="hw-sub-i">{t("home_sub_open", { n: open })}</span>}
      </p>
    </div>
  );
}

function MobileWelcome() {
  const { t } = useLang();
  const hour = new Date().getHours();
  const greet =
    hour < 5
      ? t("ai_greet_night")
      : hour < 12
        ? t("ai_greet_am")
        : hour < 18
          ? t("ai_greet_pm")
          : t("ai_greet_eve");

  return (
    <div className="aip-empty home-mobile-welcome">
      <WebpImage
        className="home-door-art"
        webp="/art/art-greenroom-door.webp"
        fallback="/art/art-greenroom-door.png"
        alt=""
        aria-hidden="true"
      />
      <div className="aip-greet">{greet}</div>
      <div className="aip-greet-sub">{t("ai_greet_sub")}</div>
      <Suggestions variant="cards" />
    </div>
  );
}

/* 输入框下方是用户当前最需要的任务区：产品内已有明确流程的任务直接进入对应页面；
   需要 AI 协作的任务才将一句可编辑的完整请求填入输入框。 */
function Suggestions({ variant = "chips" }: { variant?: "chips" | "cards" }) {
  const { setAskSeed } = useApp();
  const { t } = useLang();
  const navigate = useNavigate();
  const sugs = useSuggestions();
  if (!sugs.length) return null;
  const firstGuided = sugs.findIndex((s) => s.kind === "navigate" && s.guided);
  const act = (s: Sug) =>
    s.kind === "navigate" ? navigate(s.to, { state: s.state }) : setAskSeed(s.ask);

  if (variant === "cards") {
    return (
      <ul className="aip-sugs home-aip-sugs" aria-label={t("ai_suggestions")}>
        {sugs.map((s) => (
          <li key={s.label}>
            <button
              type="button"
              className={`aip-sug${s.kind === "navigate" && s.guided ? " is-guided" : ""}`}
              onClick={() => act(s)}
            >
              <span className="aip-sug-ico">
                <s.icon size={15} />
              </span>
              <span className="aip-sug-txt">
                <span className="aip-sug-l">{s.label}</span>
                <span className="aip-sug-s">{s.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul className="hw-sugs is-track" aria-label={t("ai_suggestions")}>
      {sugs.map((s, index) => (
        <li key={s.label} className="hw-sug-item">
          <button
            type="button"
            className={`hw-sug${s.kind === "navigate" && s.guided ? " is-guided" : ""}${index === firstGuided ? " is-primary" : ""}`}
            onClick={() => act(s)}
          >
            <span className="hw-sug-ico" aria-hidden="true">
              <s.icon size={18} />
            </span>
            <span className="hw-sug-copy">
              <span className="hw-sug-title truncate">{s.label}</span>
              <span className="hw-sug-desc">{s.description}</span>
            </span>
            {s.kind === "navigate" && <ArrowRight className="hw-sug-go" size={13} aria-hidden="true" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CommandHome() {
  const { t } = useLang();
  /* 没有当前线程时 Conversation 直接不渲染。助手栏是打开时才建一条，指挥台
     进来就是对话，所以这里也要建——不建的话首屏是一整片空白。 */
  useEffect(() => {
    ensureThread();
  }, []);
  return (
    <div className="home">
      <DotField />
      <Conversation
        emptyState={
          <>
            <div className="home-desktop-welcome">
              <Welcome />
            </div>
            <MobileWelcome />
          </>
        }
        emptyBelow={
          <div className="home-desktop-actions">
            <Suggestions />
            <InstantKickoff />
          </div>
        }
        placeholder={t("home_ph")}
      />
    </div>
  );
}
