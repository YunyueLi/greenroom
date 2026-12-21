import { DialogContent } from "../components/ui/Dialog";
import { StoryImportDialog, StoryFields } from "../components/stories/StoryImportDialog";
import { storyOrder, storyFingerprint } from "../lib/story-reconcile";
import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Plus, Sparkles, CircleAlert, Quote, HelpCircle, Library, Trash2 } from "lucide-react";
import { Tag, SampleTag, Select } from "../components/primitives";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/feedback";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useApp } from "../components/shell/app-context";
import { useLang } from "../i18n";
import { useWorkspace } from "../data/demo-i18n";
import { getWorkspace, removeStory, updateStory } from "../data/store";
import { runInChat } from "../lib/run-in-chat";
import type { Story } from "../data/types";

/* ============================================================================
   经历库
   ----------------------------------------------------------------------------
   一条按年份分段的职业主轴，每段经历挂在轴上，点开就地摊成资料页。

   为什么不是表格：这些东西天生带时间。原来是「经历 / 适合答什么 / 风险」三列，
   标题在最左、风险在一千一百像素外的最右，同一段经历的信息被拉成一条横线，
   眼睛要横着走完整屏才拼得起来；而「风险」那一列多数行是一个破折号，
   等于用三分之一的版面装空。面试官走的是简历的时间线，这一屏也该是那个形状。

   为什么不是卡片墙：十几段经历做成同尺寸白卡，扫一眼全一样、没有主次，
   正是设计宪法里点名的病灶。

   行里先摆数字。面试里真能落地的就是那几个数——「63% 静默失败下降」比
   「Agent 评测 harness」更能决定他讲不讲得动这段，所以数字排在标签前面。

   展开的资料页分两栏：左边是事实和量化（他说什么），右边是讲法、忌讳和追问
   （他怎么说、会被追到哪儿）。原来「该怎么讲 / 别说什么」是并排两个色块，
   撤掉了——两个等大的浅色圆角块是最典型的模板长相，而且颜色在这里不承担语义。
   现在靠标签、留白和一条发丝线分栏。
   ============================================================================ */

type StorySort = "recent" | "name";
// 「2024–2026」这类时段取里面最大的年份来排序；没写年份的排最后
const endYear = (period?: string | null) => /至今|present|current|ongoing/i.test(String(period ?? "")) ? new Date().getFullYear() : Math.max(0, ...(String(period ?? "").match(/\d{4}/g) ?? []).map(Number));

export function StoryMemory() {
  const { t } = useLang();
  const { stories } = useWorkspace();
  const [params] = useSearchParams();
  const [open, setOpen] = useState<string | null>(stories[0]?.id ?? null);
  const [flash, setFlash] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const addReturnFocusRef = useRef<HTMLElement | null>(null);
  const openAddDialog: React.MouseEventHandler<HTMLButtonElement> = (event) => {
    addReturnFocusRef.current = event.currentTarget;
    setAddOpen(true);
  };
  /* 列表控制只剩排序。搜索不在这里——全站只有右上角那一个搜索入口，
     它能直接搜到某段经历并跳过来（见命令面板）。 */
  const [sort, setSort] = useState<StorySort>("recent");
  useEffect(() => { if (params.get("import")) setAddOpen(true); }, [params]);

  /* 按时间排就按年份分段（年份是轴上的刻度）；按名称排时年份刻度没有意义，
     整份并成一段，轴还在，只是不打刻度。 */
  const groups = useMemo(() => {
    const sorted = [...stories].sort((a, b) =>
      sort === "name" ? a.title.localeCompare(b.title, "zh-Hans-CN") : storyOrder(a, b)
    );
    if (sort === "name") return [{ year: 0, list: sorted }];
    const out: { year: number; list: Story[] }[] = [];
    for (const s of sorted) {
      const y = endYear(s.period);
      const last = out[out.length - 1];
      if (last && last.year === y) last.list.push(s);
      else out.push({ year: y, list: [s] });
    }
    return out;
  }, [stories, sort]);

  // Deep link from a resume bullet's source chip (?story=<id>): open that story's
  // fact sheet, scroll it into view, and flash it so the jump is legible.
  const deepStory = params.get("story");
  useEffect(() => {
    if (!deepStory || !stories.some((s) => s.id === deepStory)) return;
    setOpen(deepStory);
    setFlash(deepStory);
    const raf = requestAnimationFrame(() =>
      document.getElementById(`story-${deepStory}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
    );
    const clear = window.setTimeout(() => setFlash(null), 1400);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(clear);
    };
  }, [deepStory, stories]);

  return (
    <div className="page storymem">
      {/* 页名由顶栏面包屑承担，不再进正文重复一遍；这一行是列表控制 */}
      <div className="page-head">
        <div className="page-head-l">
          {stories.length > 0 && <span className="faint story-count">{t("story_count", { n: stories.length })}</span>}
        </div>
        <div className="page-head-r">
          {/* 排序原来是浏览器原生的 select，展开的是操作系统那张菜单，跟旁边的按钮
              不是一套东西。换成自家的 Select（弹层复用全站那一套菜单），找岗位那三处
              也是这么换的。 */}
          <Select
            ariaLabel={t("story_sort")}
            value={sort}
            onChange={(v) => setSort(v as StorySort)}
            options={[
              { value: "recent", label: t("story_sort_recent") },
              { value: "name", label: t("story_sort_name") },
            ]}
          />
          <Button variant="secondary" size="md" icon={<Plus size={15} />} onClick={openAddDialog}>
            {t("story_add")}
          </Button>
        </div>
      </div>

      {stories.length === 0 ? (
        <EmptyState
          art="/art/empty-stories.png"
          artWebp="/art/empty-stories.webp"
          title={t("story_empty_h")}
          sub={t("story_empty_sub")}
          action={
            <Button variant="primary" size="md" icon={<Sparkles size={14} />} onClick={openAddDialog}>
              {t("story_from_resume")}
            </Button>
          }
        />
      ) : (
      <div className="spine rise-list">
        {groups.map((g) => (
          <section key={g.year} className="spine-seg">
            {/* 年份是轴上的刻度，不是标题——所以压得很轻，用等宽对齐 */}
            {g.year > 0 && <div className="spine-year num tnum">{g.year}</div>}
            <div className="spine-items">
              {g.list.map((s) => {
                const isOpen = open === s.id;
                return (
                  <article
                    key={s.id}
                    id={`story-${s.id}`}
                    className={`sitem ${isOpen ? "is-open" : ""} ${flash === s.id ? "is-flash" : ""}`}
                  >
                    <button
                      className="sitem-head"
                      onClick={() => setOpen(isOpen ? null : s.id)}
                      aria-expanded={isOpen}
                      aria-controls={`story-panel-${s.id}`}
                    >
                      <span className="sitem-node" aria-hidden />
                      <span className="sitem-main">
                        <span className="sitem-line">
                          <span className="sitem-title">{s.title}</span>
                          {s.sample && <SampleTag />}
                          <span className="sitem-where">{s.org}</span>
                          <span className="sitem-period num">{s.period}</span>
                        </span>

                        {/* 数字排在标签前面：面试里真能落地的就是这几个数 */}
                        {s.metrics.length > 0 && (
                          <span className="sitem-nums">
                            {s.metrics.slice(0, 3).map((m, i) => (
                              <span key={i} className="snum">
                                <b className="num tnum">{m.value}</b>
                                <i>{m.label}</i>
                              </span>
                            ))}
                          </span>
                        )}

                        {(s.bestFor.length > 0 || s.risk) && (
                          <span className="sitem-foot">
                            {s.bestFor.map((b, i) => (
                              <Tag key={i}>{b}</Tag>
                            ))}

                          </span>
                        )}
                      </span>
                      <span className="sitem-chev" aria-hidden>
                        <ChevronDown size={15} />
                      </span>
                    </button>

                    {/* 收起时这一块仍留在 DOM 里（高度过渡要它），所以要对读屏隐藏 */}
                    <div className="sitem-panel" id={`story-panel-${s.id}`} aria-hidden={!isOpen}>
                      <div className="sitem-panel-in">
                        {isOpen && <StoryDetail s={s} />}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      )}
      <StoryImportDialog open={addOpen} onOpenChange={setAddOpen} returnFocusRef={addReturnFocusRef} requestedId={params.get("import")} />
    </div>
  );
}

function StoryDetail({ s }: { s: Story }) {
  const [askDel, setAskDel] = useState(false);
  const [editing, setEditing] = useState<Story | null>(null);
  const [editBase, setEditBase] = useState("");
  const [editError, setEditError] = useState("");
  const editReturnRef = useRef<HTMLElement | null>(null);
  const { t, lang } = useLang();
  const { setAiOpen } = useApp();
  /* 走对话，不走侧线任务：这样补强的每一步、改了经历库哪一条、怎么撤销，
     全都在他眼前那条对话里（见 lib/run-in-chat.ts）。 */
  const strengthen = () =>
    runInChat(t("story_strengthen_ask", { name: s.title, org: s.org }), { t, lang, openPanel: setAiOpen });
  return (
    /* 两栏：左边是他说什么（事实、量化），右边是他怎么说、会被追到哪儿。
       中间一条发丝线分栏，不套盒子——这是一页资料，不是四张卡片。 */
    <div className="fsheet">
      <div className="fsheet-main">
        <div className="story-source-note">{s.sources?.length ? s.sources.map((source, i) => <details key={i} className="story-source-text"><summary><span>{source.label}</span> <span>{t("story_import_revision", { n: source.revision })}</span></summary><ul>{source.excerpts.map((quote, j) => <li key={j}>{quote}</li>)}</ul></details>) : t("story_source_missing")}</div>
        {/* 空小节一律不画。一条刚从对话记进来的经历常常只有标题和一句讲法，
            照画就是四个空标题下面四片空白，看起来像产品坏了。 */}
        {s.facts.length > 0 && (
          <section className="fsec">
            <h4 className="fsec-h">{t("story_facts")}</h4>
            <ul className="fsheet-facts">
              {s.facts.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </section>
        )}
        {s.facts.length === 0 && (
          <p className="fsheet-empty">{t("story_no_facts")}</p>
        )}

        {s.metrics.length > 0 && (
          <section className="fsec">
            <h4 className="fsec-h">{t("story_metrics")}</h4>
            <div className="fsheet-metrics">
              {s.metrics.map((m, i) => (
                <div key={i} className="fmetric">
                  <span className="fmetric-v num tnum">{m.value}</span>
                  <span className="fmetric-body">
                    <span className="fmetric-l">{m.label}</span>
                    {m.source && (
                      <span className="fmetric-src">
                        {t("story_src")}
                        {m.source}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <aside className="fsheet-side">
        <p className="story-advice-label">{t("story_import_advice")}</p>
        {s.risk && <p className="fsec-p">{s.risk}</p>}
        {s.tellAs.trim() && (
          <section className="fsec">
            <h4 className="fsec-h">{t("story_tellas")}</h4>
            <p className="fsec-p">{s.tellAs}</p>
          </section>
        )}

        {s.avoid.trim() && (
          <section className="fsec">
            <h4 className="fsec-h fsec-h-warn">
              <CircleAlert size={13} />
              {t("story_avoid")}
            </h4>
            <p className="fsec-p">{s.avoid}</p>
          </section>
        )}

        {s.bestFor.length > 0 && (
          <section className="fsec">
            <h4 className="fsec-h">{t("story_bestfor")}</h4>
            <ul className="fsheet-facts">
              {s.bestFor.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </section>
        )}

        {s.traps.length > 0 && (
          <section className="fsec">
            <h4 className="fsec-h">{t("story_traps")}</h4>
            {/* 追问是有序的一串，编号让人记得住「他会连着问三刀」 */}
            <ol className="fsheet-traps">
              {s.traps.map((tp, i) => (
                <li key={i}>
                  <span className="ftrap-n num tnum">{i + 1}</span>
                  <span>{tp}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* 有风险的经历给一个真动作：交给 AI 按风险方向补强（进度在 ⌘. 抽屉）。
            原来是一颗浮在右上角的紫色胶囊——AI 不是一种装饰色，是一个动作。 */}
        {/* 补强的出现条件不能只看「有没有写风险」：一条只有标题、连事实都没有的经历
            最需要补强，而它恰恰没有 risk 字段——按原来的条件，越空的经历越拿不到入口。 */}
        {(s.risk || !s.facts.length || !s.tellAs.trim() || !s.traps.length || !s.metrics.length) && (
          <Button size="sm" variant="secondary" icon={<Sparkles size={13} />} onClick={strengthen}>
            {t("story_strengthen")}
          </Button>
        )}
        {/* 删除放在最后、用最轻的形态，并且要二次确认：经历是他自己写的东西，
            误删找不回来（对话里那条删除可以撤销，这里点掉就没了）。 */}
        {!s.sample && (
          <div className="story-import-actions">
            <Button size="sm" variant="secondary" onClick={(e) => { editReturnRef.current = e.currentTarget; setEditing(structuredClone(s)); setEditBase(storyFingerprint(s)); setEditError(""); }}>{t("story_edit")}</Button>
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} />} onClick={() => setAskDel(true)}>{t("story_delete")}</Button>
          </div>
        )}
      </aside>
      <Dialog.Root open={!!editing} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="story-edit-dialog" title={t("story_edit")} closeLabel={t("close")} returnFocusRef={editReturnRef} footer={<Button variant="primary" disabled={!editing?.title.trim()} onClick={() => {
          if (!editing) return;
          if (storyFingerprint(getWorkspace().stories.find((v) => v.id === s.id)) !== editBase) { setEditError(t("story_import_changed")); return; }
          updateStory(s.id, { ...editing, facts: editing.facts.map((v) => v.trim()).filter(Boolean), metrics: editing.metrics.filter((m) => m.value.trim() && m.label.trim()) }); setEditing(null);
        }}>{t("save")}</Button>}>
          {editError && <p role="alert">{editError}</p>}
          {editing && <StoryFields value={editing} onChange={setEditing} />}
        </DialogContent>
      </Dialog.Root>
      <ConfirmDialog
        open={askDel}
        onOpenChange={setAskDel}
        title={t("story_del_title", { name: s.title })}
        body={t("story_del_body")}
        confirmLabel={t("story_del_yes")}
        onConfirm={() => {
          setAskDel(false);
          removeStory(s.id);
        }}
      />
    </div>
  );
}
