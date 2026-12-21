/* ============================================================================
   更新进度（原「进度收件箱」，并进管线后成为一个动作）
   ----------------------------------------------------------------------------
   投出去之后的每一次状态变化都躺在两个地方：邮箱，和公司自己的招聘系统。人不会一封封
   回来改看板，于是管线永远停在「已投递」。这里把它们读出来，对到管线上的机会。

   一条纪律贯穿整个对话框：读出来了也不直接改。每条改动摆成一张卡，写清「哪封邮件 /
   哪一页 → 改哪条机会 → 从哪个阶段推到哪个阶段」，点了确认才动。程序悄悄改管线，
   出错一次就再也没人敢信它了。

   三条进信的路，按「覆盖面从宽到窄」排：
     我打开的邮箱页   浏览器助手读你自己已经打开、已经登录的邮箱页面。哪一家都行。
     公司官网         浏览器助手在后台打开机会的进度查询页，读状态。
     粘贴邮件         什么都没装也能用。
   前两条要装浏览器助手（仓库 extension/ 目录），原因见 lib/ext.ts 开头。

   原来还有第四条「连 Gmail」：走 Google 授权直接调 Gmail API 取信。2026-08-21 撤掉了。
   它要 `gmail.readonly`，而 Google 把读邮箱归进受限范围，用它就得年年过一次第三方安全
   评估，否则这个功能终身只能有 100 个人用过、且授权页挂着「未经验证」的警告。而它读到的
   东西「我打开的邮箱页」那条已经能读——只多要求装个浏览器助手。为一条重复的路去背那套
   审核，不值。
   ============================================================================ */

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Mail,
  Loader2,
  Check,
  X,
  Plus,
  TriangleAlert,
  Inbox as InboxIcon,
  Globe,
  Puzzle,
  RefreshCw,
} from "lucide-react";
import { useLang } from "../i18n";
import { useApp } from "./shell/app-context";
import { AiWorking, Button, EmptyState, Segmented, StageBadge } from "./primitives";
import { getSession } from "../lib/auth";
import { readMails, toSuggestions, type RawMail, type MailRead, type Suggestion } from "../lib/mail";
import {
  useExt,
  extTabs,
  extReadTab,
  extReadUrls,
  extPopQueue,
  extHello,
  extInstallUrl,
  mailsFromPage,
  readPortals,
  type ExtTab,
} from "../lib/ext";
import { jdSpec } from "../lib/assistant";
import { addOpportunity, newOpportunity, updateOpportunity, markMailSeen, useMailSeen } from "../data/store";
import { useWorkspace } from "../data/demo-i18n";
import { errText } from "../lib/err-text";
import type { Opportunity, Stage } from "../data/types";

type Src = "ext" | "portal" | "paste";

/** 已经投出去的才有进度可查。还没投的（刚收进、已匹配、材料就绪）不摆进来 */
const IN_FLIGHT: Stage[] = ["applied", "screening", "interviewing", "offer"];

/** 粘贴进来的可能是一封，也可能是好几封连着贴。空行两个以上算一封的分界。 */
function splitPasted(text: string): RawMail[] {
  return text
    .split(/\n\s*\n\s*\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 30)
    .map((chunk, i) => {
      const from = chunk.match(/^\s*(?:发件人|From)\s*[:：]\s*(.+)$/im)?.[1] ?? "";
      const subject = chunk.match(/^\s*(?:主题|Subject)\s*[:：]\s*(.+)$/im)?.[1] ?? chunk.split("\n")[0].slice(0, 120);
      const date = chunk.match(/^\s*(?:时间|日期|Date)\s*[:：]\s*(.+)$/im)?.[1] ?? "";
      return { id: "paste-" + i, from, subject, date: date || new Date().toISOString(), body: chunk };
    });
}

export function MailUpdateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (b: boolean) => void }) {
  const { t } = useLang();
  const nav = useNavigate();
  const { toast, openSettings, startJob } = useApp();
  const { opportunities } = useWorkspace();
  const ext = useExt();

  const [src, setSrc] = useState<Src>(() => (ext ? "ext" : "paste"));
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sugs, setSugs] = useState<Suggestion[] | null>(null);
  const [handled, setHandled] = useState<Record<string, "applied" | "skipped">>({});
  const seen = useMailSeen();

  const digest = async (mails: RawMail[], reader = readMails) => {
    if (!mails.length) {
      setSugs([]);
      return;
    }
    /* 处理过的直接不再送进模型：省一次调用，也省得把他上次已经确认或忽略过的
       同一封信再摆一遍。只对带稳定 id 的信生效——粘贴和读页面每次都从 0 起编号，
       同一个号下一次可能是另一封信，照它去重会把新信当成看过的。 */
    const fresh = mails.filter((m) => /^(paste|ext|portal)-/.test(m.id) || !seen[m.id]);
    if (!fresh.length) {
      setSugs([]);
      return;
    }
    setBusy(t("inbox_fetched", { n: fresh.length }));
    const reads = await reader(fresh);
    setSugs(toSuggestions(reads, fresh, opportunities));
  };

  const run = async (fn: () => Promise<void>) => {
    setErr("");
    setSugs(null);
    try {
      await fn();
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy("");
    }
  };

  const runPaste = () =>
    run(async () => {
      setBusy(t("inbox_scanning"));
      await digest(splitPasted(pasted));
    });

  /* 读浏览器里开着的邮箱页。列表页只有主题行，判断得出的东西比打开一封信少，
     所以界面上写清楚，不让人以为读得一样准。 */
  const runTabs = (tabIds: number[]) =>
    run(async () => {
      setBusy(t("inbox_ext_reading"));
      const mails: RawMail[] = [];
      for (const id of tabIds) {
        const page = await extReadTab(id);
        mails.push(...mailsFromPage(page).map((m, i) => ({ ...m, id: `ext-${id}-${i}` })));
      }
      await digest(mails);
    });

  /* 查官网进度：扩展在后台把这些页面逐个打开、读完关掉，用的是他自己的登录状态 */
  const runPortals = (targets: { opp: Opportunity; url: string }[]) =>
    run(async () => {
      setBusy(t("inbox_portal_opening", { n: targets.length }));
      const pages = await extReadUrls(targets.map((x) => x.url));
      const needLogin = pages.filter((p) => p.login && !p.error);
      const usable = pages
        .map((p, i) => ({ p, opp: targets[i]?.opp }))
        .filter((x) => x.p.text && !x.p.error && !x.p.login);

      if (!usable.length) {
        setSugs([]);
        setErr(needLogin.length ? t("inbox_portal_login") : t("inbox_portal_nothing"));
        return;
      }
      setBusy(t("inbox_portal_reading", { n: usable.length }));
      /* 页面上认不出公司名是常事（招聘系统只写系统自己的名字），所以把这一页
         属于哪条机会带上：读出来对不上公司名时用它兜底，比丢掉整条好。 */
      const items = usable.map((x, i) => ({
        id: "portal-" + i,
        url: x.p.finalUrl || x.p.url,
        title: x.p.title,
        text: x.p.text,
      }));
      const reads = (await readPortals(items)).map((r, i) => {
        const o = usable[i]?.opp;
        return o ? { ...r, company: r.company || o.company, role: r.role || o.role } : r;
      });
      const asMail: RawMail[] = items.map((x) => ({
        id: x.id, from: x.url, subject: x.title, date: new Date().toISOString(), body: "",
      }));
      setSugs(toSuggestions(reads as MailRead[], asMail, opportunities));
      if (needLogin.length) setErr(t("inbox_portal_some_login", { n: needLogin.length }));
    });

  const apply = (s: Suggestion) => {
    if (s.opp) {
      const timeline = s.timeline.event ? [...s.opp.timeline, s.timeline] : s.opp.timeline;
      updateOpportunity(s.opp.id, {
        ...(s.toStage ? { stage: s.toStage } : {}),
        timeline,
        updated: t("just_now"),
        ...(s.read.todo ? { nextAction: { label: s.read.todo, verb: "" } } : {}),
      });
    } else {
      const o = newOpportunity(
        {
          company: s.read.company,
          role: s.read.role,
          jd: "",
          justNow: t("just_now"),
          sourceLabel: t("mail_update_source"),
          stageLabel: s.read.todo || t("opp_needs_parse"),
        },
        {
          stage: s.toStage ?? "applied",
          timeline: s.timeline.event ? [s.timeline] : [],
          nextAction: { label: s.read.todo || t("opp_needs_parse"), verb: "" },
        }
      );
      addOpportunity(o);
      toast(t("opp_added"), {
        tone: "success",
        action: { label: t("open_word"), onClick: () => nav(`/app/opportunity/${o.id}`) },
      });
    }
    setHandled((h) => ({ ...h, [s.mailId]: "applied" }));
    markMailSeen([s.mailId]);
  };

  const pending = (sugs ?? []).filter((s) => !handled[s.mailId]);
  const gate = !!busy || !getSession();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg dlg-gen dlg-mail" aria-describedby={undefined}>
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">{t("inbox_title")}</Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
          </div>

          <div className="dlg-body">
            <p className="mail-lede faint">{t("inbox_lede")}</p>

            {!getSession() && (
              <div className="disc-notice is-warn">
                <TriangleAlert size={15} />
                <span>{t("feat_no_key")}</span>
                {/* 模型由我们提供，门槛是登录，不再是自己填密钥；所以这里去登录，不去设置 */}
                <Button size="sm" variant="secondary" onClick={() => nav("/login")}>
                  {t("auth_login_cta")}
                </Button>
              </div>
            )}

            <QueueStrip
              open={open}
              ext={ext}
              disabled={gate}
              onBusy={setBusy}
              onErr={setErr}
              onMail={(mails) => void run(async () => digest(mails))}
              onJobs={(pages) => {
                for (const p of pages) if (p.text.trim().length > 120) startJob(jdSpec(p.text, t).spec);
              }}
            />

            <section className="inbox-intake">
              <Segmented ariaLabel={t("ui_material_source")}
                value={src}
                onChange={setSrc}
                size="sm"
                options={[
                  { value: "ext" as const, label: t("inbox_tab_ext") },
                  { value: "portal" as const, label: t("inbox_tab_portal") },
                  { value: "paste" as const, label: t("inbox_tab_paste") },
                ]}
              />

              {src === "ext" &&
                (ext ? <MailTabsPanel onRead={(ids) => void runTabs(ids)} disabled={gate} /> : <NeedExt />)}

              {src === "portal" &&
                (ext ? (
                  <PortalPanel opps={opportunities} onCheck={(x) => void runPortals(x)} disabled={gate} />
                ) : (
                  <NeedExt />
                ))}

              {src === "paste" && (
                <div className="inbox-paste">
                  <textarea
                    className="inbox-ta"
                    rows={6}
                    value={pasted}
                    placeholder={t("inbox_paste_ph")}
                    onChange={(e) => setPasted(e.target.value)}
                  />
                  <Button
                    size="md"
                    variant="primary"
                    icon={busy ? <Loader2 size={15} className="spin" /> : <Mail size={15} />}
                    onClick={() => void runPaste()}
                    disabled={gate || pasted.trim().length < 30}
                  >
                    {busy || t("inbox_read")}
                  </Button>
                </div>
              )}
            </section>

            {err && <div className="disc-notice is-bad">{err}</div>}

            {!!busy && !sugs?.length && (
              <div className="inbox-busyline">
                <AiWorking label={busy} />
              </div>
            )}

            {sugs && !sugs.length && !err && (
              <EmptyState icon={<InboxIcon size={20} />} title={t("inbox_none")} sub={t("inbox_none_sub")} />
            )}

            {!!sugs?.length && (
              <>
                <div className="disc-bar">
                  <strong>{t("inbox_n_found", { n: pending.length })}</strong>
                </div>
                <div className="inbox-list">
                  {sugs.map((s) => {
                    const state = handled[s.mailId];
                    return (
                      <article key={s.mailId} className={`inbox-card${state ? " is-" + state : ""}`}>
                        <div className="inbox-card-h">
                          <span className="inbox-co">{s.read.company || t("inbox_no_match")}</span>
                          {s.read.role && <span className="inbox-role faint">{s.read.role}</span>}
                          {s.read.when && <span className="inbox-when">{s.read.when}</span>}
                        </div>
                        <p className="inbox-sum">{s.read.summary}</p>

                        <div className="inbox-change">
                          {s.opp ? (
                            <>
                              <StageBadge stage={s.opp.stage} />
                              {s.toStage ? (
                                <>
                                  <span className="inbox-arrow">→</span>
                                  <StageBadge stage={s.toStage} />
                                </>
                              ) : (
                                <span className="faint">{t("inbox_note_only")}</span>
                              )}
                              <span className="faint inbox-oppname">{s.opp.company}</span>
                            </>
                          ) : (
                            <span className="inbox-newhint">
                              {t("inbox_no_match")}
                              {s.toStage ? ` — ${t("inbox_stage_to", { s: t("stage_" + s.toStage) })}` : ""}
                            </span>
                          )}
                        </div>

                        {s.read.todo && (
                          <p className="inbox-todo">
                            <span className="faint">{t("inbox_todo")}</span> {s.read.todo}
                          </p>
                        )}

                        <div className="inbox-acts">
                          {state === "applied" ? (
                            <span className="disc-have">
                              <Check size={13} /> {t("inbox_applied")}
                            </span>
                          ) : state === "skipped" ? (
                            <span className="faint">{t("inbox_skip")}</span>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={s.opp ? <Check size={13} /> : <Plus size={13} />}
                                onClick={() => apply(s)}
                              >
                                {s.opp ? t("inbox_apply") : t("inbox_create")}
                              </Button>
                              <button
                                className="inbox-plain"
                                onClick={() => {
                                  setHandled((h) => ({ ...h, [s.mailId]: "skipped" }));
                                  // 忽略也要记下，否则下次扫描它又冒出来
                                  markMailSeen([s.mailId]);
                                }}
                              >
                                <X size={12} /> {t("inbox_skip")}
                              </button>
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="dlg-foot">
            <Button variant="ghost" size="md" onClick={() => onOpenChange(false)}>
              {t("close")}
            </Button>
            {!!pending.length && (
              <Button size="md" variant="primary" onClick={() => pending.forEach(apply)}>
                {t("inbox_apply_all")}
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ============================================================================
   扩展弹窗里「先收下这一页」攒下的
   ----------------------------------------------------------------------------
   他正在邮箱里或者一个招聘页面上，切走去开 Greenroom 会打断他，所以扩展那边可以先
   收下。这条提示只说「攒了几页」，处理要他点——处理会改看板。
   招聘页面走贴职位描述那条现成的生成管线，邮箱页面走判断邮件那条。
   ============================================================================ */
function QueueStrip({
  open,
  ext,
  disabled,
  onBusy,
  onErr,
  onMail,
  onJobs,
}: {
  open: boolean;
  ext: string | null;
  disabled: boolean;
  onBusy: (s: string) => void;
  onErr: (s: string) => void;
  onMail: (mails: RawMail[]) => void;
  onJobs: (pages: { text: string }[]) => void;
}) {
  const { t } = useLang();
  const [n, setN] = useState(0);

  useEffect(() => {
    if (!ext || !open) return;
    let alive = true;
    extHello()
      .then((r) => alive && setN(r.queued))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ext, open]);

  if (!ext || !n) return null;

  return (
    <div className="disc-notice">
      <Puzzle size={15} />
      <span>{t("inbox_queue_n", { n })}</span>
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled}
        onClick={() => {
          void (async () => {
            /* 这一段一定要有兜底。extPopQueue 会因为八秒超时、还没授权、或者助手那侧
               报错而拒绝；没有 catch 的话 busy 永远清不掉，而 busy 一亮就把这个对话框
               里四条取信路径的按钮全部置灰、转圈不停也不报错。这个对话框在管线页是
               常驻挂载的，关掉再打开状态还在，用户只能刷新页面才能解开。 */
            onBusy(t("inbox_ext_reading"));
            try {
              const items = await extPopQueue();
              setN(0);
              onJobs(items.filter((x) => x.kind === "ats"));
              const mails = items
                .filter((x) => x.kind !== "ats")
                .flatMap((x, i) => mailsFromPage(x).map((m, j) => ({ ...m, id: `ext-q${i}-${j}` })));
              if (mails.length) onMail(mails);
              else onBusy("");
            } catch (e) {
              onBusy("");
              onErr(errText(e, t));
            }
          })();
        }}
      >
        {t("inbox_queue_do")}
      </Button>
    </div>
  );
}

/* 缺扩展就在这儿给下载。原来这颗按钮把人支去「设置 → 连接器」，那一栏已经撤掉——
   而且他此刻正要读邮件，不该先被打发去别处翻设置。 */
function NeedExt() {
  const { t } = useLang();
  return (
    <div className="inbox-setup">
      <p>{t("inbox_ext_needed")}</p>
      <Button
        size="md"
        variant="primary"
        onClick={() => {
          window.location.href = extInstallUrl();
        }}
      >
        {t("mod_get_ext")}
      </Button>
      <p className="faint">{t("conn_ext_install")}</p>
    </div>
  );
}

/* ============================================================================
   我打开的邮箱页
   ----------------------------------------------------------------------------
   扩展只回网址和标题，不读内容——读哪一页由他勾。默认勾上认出来是邮箱的那些；
   企业自建的邮箱域名千奇百怪，认不出来的可以切到「全部页面」自己挑。
   ============================================================================ */
function MailTabsPanel({ onRead, disabled }: { onRead: (ids: number[]) => void; disabled: boolean }) {
  const { t } = useLang();
  const [all, setAll] = useState(false);
  const [tabs, setTabs] = useState<ExtTab[] | null>(null);
  const [pick, setPick] = useState<Set<number>>(new Set());
  const [err, setErr] = useState("");

  const load = async (showAll: boolean) => {
    setErr("");
    setTabs(null);
    try {
      const list = await extTabs(showAll ? undefined : "mail");
      setTabs(list);
      setPick(new Set(list.filter((x) => x.kind === "mail").map((x) => x.id)));
    } catch (e) {
      setErr(errText(e, t));
      setTabs([]);
    }
  };

  useEffect(() => {
    void load(all);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);

  const toggle = (id: number) =>
    setPick((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  return (
    <div className="inbox-ext">
      <div className="inbox-ext-bar">
        <Segmented ariaLabel={t("ui_tab_filter")}
          size="sm"
          value={all ? "all" : "mail"}
          onChange={(v) => setAll(v === "all")}
          options={[
            { value: "mail", label: t("inbox_ext_only_mail") },
            { value: "all", label: t("inbox_ext_all_tabs") },
          ]}
        />
        <button className="inbox-plain" onClick={() => void load(all)}>
          <RefreshCw size={12} /> {t("inbox_ext_recheck")}
        </button>
      </div>

      {err && <p className="conn-note is-bad">{err}</p>}

      {tabs === null ? (
        <p className="faint">{t("inbox_ext_looking")}</p>
      ) : !tabs.length ? (
        <p className="faint">{all ? t("inbox_ext_no_tabs") : t("inbox_ext_no_mail")}</p>
      ) : (
        <ul className="inbox-ext-list">
          {tabs.map((tb) => (
            <li key={tb.id}>
              <label className="inbox-ext-row">
                <input type="checkbox" checked={pick.has(tb.id)} onChange={() => toggle(tb.id)} />
                <span className="inbox-ext-title">{tb.title || tb.url}</span>
                <span className="inbox-ext-host faint">{hostOf(tb.url)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="inbox-row">
        <span className="faint">{t("inbox_ext_open_one")}</span>
        <Button
          size="md"
          variant="primary"
          icon={<Mail size={15} />}
          disabled={disabled || !pick.size}
          onClick={() => onRead([...pick])}
        >
          {t("inbox_ext_read_n", { n: pick.size })}
        </Button>
      </div>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/* ============================================================================
   公司官网
   ----------------------------------------------------------------------------
   每条已投出去的机会给一行，填上招聘系统里「我的申请」那一页的网址。填一次就存下来，
   以后点一下「查进度」，扩展在后台把这些页面逐个打开、读完关掉。
   ============================================================================ */
function PortalPanel({
  opps,
  onCheck,
  disabled,
}: {
  opps: Opportunity[];
  onCheck: (targets: { opp: Opportunity; url: string }[]) => void;
  disabled: boolean;
}) {
  const { t } = useLang();
  const flight = useMemo(() => opps.filter((o) => IN_FLIGHT.includes(o.stage) && !o.sample), [opps]);
  /* 输入框跟着他打字走，失焦才落盘——每敲一个字就写一次存储，管线全屏跟着重画 */
  const [draft, setDraft] = useState<Record<string, string>>({});

  const urlOf = (o: Opportunity) => draft[o.id] ?? o.portalUrl ?? "";
  const save = (o: Opportunity) => {
    const v = (draft[o.id] ?? "").trim();
    if (draft[o.id] === undefined || v === (o.portalUrl ?? "")) return;
    updateOpportunity(o.id, { portalUrl: v });
  };

  const targets = flight
    .map((o) => ({ opp: o, url: urlOf(o).trim() }))
    .filter((x) => /^https?:\/\//i.test(x.url));

  if (!flight.length) {
    return (
      <div className="inbox-setup">
        <p>{t("inbox_portal_none")}</p>
      </div>
    );
  }

  return (
    <div className="inbox-ext">
      <p className="faint">{t("inbox_portal_lede")}</p>
      <ul className="inbox-portal-list">
        {flight.map((o) => (
          <li key={o.id} className="inbox-portal-row">
            <div className="inbox-portal-who">
              <span className="inbox-co">{o.company}</span>
              <span className="faint">{o.role}</span>
            </div>
            <input
              className="dlg-input num"
              spellCheck={false}
              autoComplete="off"
              inputMode="url"
              placeholder={t("inbox_portal_ph")}
              value={urlOf(o)}
              onChange={(e) => setDraft((d) => ({ ...d, [o.id]: e.target.value }))}
              onBlur={() => save(o)}
            />
            <StageBadge stage={o.stage} />
          </li>
        ))}
      </ul>
      <div className="inbox-row">
        <span className="faint">{t("inbox_portal_batch")}</span>
        <Button
          size="md"
          variant="primary"
          icon={<Globe size={15} />}
          disabled={disabled || !targets.length}
          onClick={() => {
            flight.forEach(save);
            onCheck(targets.slice(0, 8));
          }}
        >
          {t("inbox_portal_go", { n: Math.min(targets.length, 8) })}
        </Button>
      </div>
    </div>
  );
}
