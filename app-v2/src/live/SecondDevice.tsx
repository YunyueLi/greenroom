/* ============================================================================
   第二块屏
   ----------------------------------------------------------------------------
   面试时手机架在旁边，眼睛不用离开摄像头就能扫到提词。

   在这之前这一屏读的是示例答案卡——真开会时手机上显示的是一段虚构对话，比空着还糟。
   现在接主窗口的实时会话：主窗口每来一段回答就广播过来，这边只显示、不发送。

   走浏览器内存里的广播通道，不落盘。面试内容是这个产品里最敏感的东西，宁可在不支持
   广播通道的浏览器上明说「这里用不了」，也不为了兼容把它写进磁盘。
   ============================================================================ */

import "../styles/live.css";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLang } from "../i18n";
import { parseAnswer, boldParts } from "../lib/live-session";
import { useLive, listenAsSecondScreen, stamp, canBroadcast } from "./session-store";
import { playDemoSession } from "./demo";

function Timer() {
  const { startedAt } = useLive();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="num tnum">{stamp(startedAt)}</span>;
}

function Bold({ s }: { s: string }) {
  return (
    <>
      {boldParts(s).map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/* 落地页嵌进来时带上 ?demo=1：这一屏不去等主窗口，改放一段写定的会话，
   让实时提词在页面上真的走起来。界面和状态都是产品自己的，只有转写来源是台词。 */
function isDemo(): boolean {
  return typeof location !== "undefined" && new URLSearchParams(location.search).get("demo") === "1";
}

export function SecondDevice() {
  const { t, lang } = useLang();
  const live = useLive();
  const demo = isDemo();
  // 一上来就问主窗口要当前状态，否则中途打开这一屏会一直空到下一次提问
  useEffect(() => (demo ? playDemoSession(lang) : listenAsSecondScreen()), [demo, lang]);
  /* 「追问怎么答」是主窗口按了快捷指令之后才有的内容。这边只是显示端，
     左右切的是「先说这些」和已经生成好的追加段，不自己发起请求。 */
  const [showExtra, setShowExtra] = useState(false);
  const [exchangeAt, setExchangeAt] = useState(-1);
  const latestExchangeId = live.exchanges[live.exchanges.length - 1]?.id ?? "";
  /* 新问题到达时跟到最新一问；用户仍可在这台屏上向前翻看，主窗口不会受影响。 */
  useEffect(() => {
    setExchangeAt(live.exchanges.length - 1);
    setShowExtra(false);
  }, [live.exchanges.length, latestExchangeId]);

  if (!canBroadcast && !demo) {
    return (
      <div className="sd" data-surface="live">
        <div className="sd-frame">
          <div className="sd-body">
            <div className="sd-notice">{t("sd_no_channel")}</div>
          </div>
        </div>
      </div>
    );
  }

  const started = live.startedAt !== null;
  const exchange = exchangeAt >= 0 ? live.exchanges[exchangeAt] : null;
  const question = exchange?.question ?? live.question;
  const answer = exchange?.answer ?? live.answer;
  const extras = exchange?.extra ?? live.extra;
  const error = exchange?.err ?? live.err;
  const parsed = parseAnswer(answer);
  const extra = extras.length ? extras[extras.length - 1] : null;
  const extraParsed = extra ? parseAnswer(extra.text) : null;
  const points = showExtra && extraParsed ? extraParsed.points : parsed.points;
  const preparing = exchange?.status === "generating" && !parsed.opener;

  return (
    <div className="sd" data-surface="live">
      <div className="sd-frame">
        <header className="sd-head">
          <span className="sd-listen">
            <span className="live-listen-dot" />
            <span className="num">{started ? t("listening") : t("sd_waiting")}</span>
          </span>
          <span className="sd-role num truncate">{live.role}</span>
          <span className="sd-time">{started ? <Timer /> : null}</span>
        </header>

        <div className={`sd-body${!question ? " is-empty" : ""}`}>
          {!question ? (
            <div className="sd-notice">{started ? t("sd_idle") : t("sd_waiting_hint")}</div>
          ) : (
            <>
              {/* 这两层平时是 display: contents，等于不存在；只有手机横过来时才变成
                  左右两栏（左边问题和第一句、右边要点）。横屏的瓶颈是高度，一列排
                  不下两条要点。 */}
              <div className="sd-col sd-col-a">
                <div className="sd-qtag">
                  <span className="sd-qtag-dot" /> {t("question_detected")}
                </div>
                <p className="sd-q">“{question}”</p>

                {error && <div className="sd-notice is-bad">{error}</div>}
                {(parsed.opener || preparing) && (
                  <div className={`sd-oneliner${preparing ? " is-preparing" : ""}`}>
                    {parsed.opener || t("live_preparing")}
                    {preparing && <span className="mir-caret" aria-hidden />}
                  </div>
                )}
              </div>

              <div className="sd-col sd-col-b">
                <ol className="sd-points">
                  {points.map((p, i) => (
                    <li key={i}>
                      <span className="sd-point-n num">{i + 1}</span>
                      <span>
                        <Bold s={p} />
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
          {live.exchanges.length > 1 && (
            <nav className="sd-history-nav" aria-label={t("live_history_label")}>
              <button
                onClick={() => { setExchangeAt((i) => Math.max(0, i - 1)); setShowExtra(false); }}
                disabled={exchangeAt <= 0}
                aria-label={t("live_prev_q")}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="num">{exchangeAt + 1}/{live.exchanges.length}</span>
              <button
                onClick={() => { setExchangeAt((i) => Math.min(live.exchanges.length - 1, i + 1)); setShowExtra(false); }}
                disabled={exchangeAt >= live.exchanges.length - 1}
                aria-label={t("live_next_q")}
              >
                <ChevronRight size={16} />
              </button>
            </nav>
          )}
        </div>

        <footer className="sd-foot">
          <button className="sd-swipe" onClick={() => setShowExtra(false)} disabled={!showExtra}>
            <ChevronLeft size={18} /> {t("say_now")}
          </button>
          {/* 「只在这台设备上」这句删了：开场那一屏（lo_private_h / lo_private_body）
              已经把「只在你自己屏幕上」讲过一遍，同一条流程里不再说第二次 */}
          {/* 没有追加段时这个方向没东西可切，按钮就该是禁用的，而不是点了没反应 */}
          <button className="sd-swipe" onClick={() => setShowExtra(true)} disabled={!extra || showExtra}>
            {extra?.label ?? t("if_pushed")} <ChevronRight size={18} />
          </button>
        </footer>
      </div>
    </div>
  );
}
