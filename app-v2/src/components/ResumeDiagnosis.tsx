/* ============================================================================
   诊断面板：结论列表，按「硬伤 → 对照岗位 → 表达 → 对照经历库」排
   ----------------------------------------------------------------------------
   与超级简历「智能检查」的差别写在 lib/resume-check.ts 顶上：客户端规则判断、不消耗 AI 次数、
   每条带依据，另外两组它给不了——对照这条岗位判过的要求缺口、对照经历库里
   还没写进简历的硬料。这里只管展示，不做任何判断。
   ============================================================================ */
import * as Dialog from "@radix-ui/react-dialog";
import { X, CircleAlert, CircleDot, Info, ChevronRight, Wand2 } from "lucide-react";
import type { DiagItem, DiagGroup, DiagFix } from "../lib/resume-check";
import { useLang } from "../i18n";

const GROUP_KEY: Record<DiagGroup, string> = {
  hard: "diag_sec_hard",
  jd: "diag_sec_jd",
  express: "diag_sec_express",
  story: "diag_sec_story",
};

export function ResumeDiagnosis({
  open,
  onOpenChange,
  items,
  hasOpp,
  onJump,
  onFix,
}: {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  items: DiagItem[];
  hasOpp: boolean;
  /** 点「去改」：带定位的结论直接跳到编辑器里对应的模块。只有能改主档时才给 */
  onJump?: (target: string) => void;
  /** 点「统一为 ××」：当场把主档改好，不用他自己一段段回去改。同样只在能改主档时给 */
  onFix?: (fix: DiagFix) => void;
}) {
  const { t } = useLang();
  const groups = (["hard", "jd", "express", "story"] as DiagGroup[])
    .map((g) => ({ g, list: items.filter((i) => i.group === g) }))
    .filter((x) => x.list.length);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg diag" aria-describedby={undefined}>
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">
              {t("diag_title")}
              {items.length > 0 && <span className="diag-count">{t("diag_n_found", { n: items.length })}</span>}
            </Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
          </div>
          <div className="dlg-body diag-body">
            {items.length === 0 ? (
              <p className="diag-clear">{t("diag_none")}</p>
            ) : (
              groups.map(({ g, list }) => (
                <section key={g} className="diag-sec">
                  <h3 className="diag-h">{t(GROUP_KEY[g])}</h3>
                  <ul className="diag-list">
                    {list.map((i) => (
                      <li key={i.id} className={`diag-item is-${i.sev}`}>
                        <span className="diag-ico">
                          {i.sev === "red" ? <CircleAlert size={14} /> : i.sev === "amber" ? <CircleDot size={14} /> : <Info size={14} />}
                        </span>
                        <div className="diag-main">
                          <div className="diag-t">{i.title}</div>
                          {i.detail && <div className="diag-d">{i.detail}</div>}
                        </div>
                        {/* 能当场修的，给的就是那个动作；只能定位的才给「去改」。
                            两个都给会让人先犹豫点哪个——一条结论一个出路。 */}
                        {i.fix && onFix ? (
                          <button className="diag-go is-fix" onClick={() => onFix(i.fix!)}>
                            <Wand2 size={13} />
                            {/* 按钮上写的就是这一下会发生什么，不写「一键修复」——
                                他得知道改成什么样再决定要不要按。 */}
                            {i.fix.kind === "dates"
                              ? t("diag_fix_dates", { to: i.fix.to })
                              : t("diag_fix_hant", { n: i.fix.chars.length })}
                          </button>
                        ) : (
                          i.target &&
                          onJump && (
                            <button className="diag-go" onClick={() => onJump(i.target!)}>
                              {t("diag_goto")}
                              <ChevronRight size={13} />
                            </button>
                          )
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
            {!hasOpp && <p className="diag-hint">{t("diag_opp_hint")}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
