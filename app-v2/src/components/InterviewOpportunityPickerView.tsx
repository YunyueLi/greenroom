import type { ReactNode } from "react";
import { Check, CheckCircle2, CircleAlert, FileText, ClipboardList, Sparkles } from "lucide-react";
import type { Opportunity } from "../data/types";
import type { MaterialGap, OpportunityReadiness } from "../lib/opportunity-readiness";
import { useLang } from "../i18n";
import { Button, FitScore } from "./primitives";
import { OpportunityIdentity } from "./OpportunityIdentity";

export interface InterviewOpportunityPickerProps {
  opportunities: Opportunity[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  /** 模拟面试会补一条“眼下卡在哪一步”；窄屏自动让位给岗位主体。 */
  context?: (opportunity: Opportunity) => ReactNode;
  readiness?: (opportunity: Opportunity) => OpportunityReadiness;
}

const GAP_KEY: Record<MaterialGap, string> = {
  resume: "material_gap_resume",
  jd: "material_gap_jd",
  analysis: "material_gap_analysis",
  questions: "material_gap_questions",
};

/**
 * 实战与模拟共用的岗位选择器。信息骨架和简历工作室的目标岗位卡一致：
 * Logo 固定在左，公司＋岗位是一个可截断的信息块，契合度＋选中态在右。
 * 它是就地选择，不是跳转，所以右侧使用单选语义的圆点而不是向右箭头。
 */
export function InterviewOpportunityPickerView({
  opportunities,
  value,
  onChange,
  ariaLabel,
  context,
  readiness,
  currentFit: resolveFit,
}: InterviewOpportunityPickerProps & {
  currentFit: (opportunity: Opportunity) => number | null;
}) {
  const { t, lang } = useLang();
  return (
    <div className="ls-opps opportunity-card-grid" role="group" aria-label={ariaLabel}>
      {opportunities.map((opportunity) => {
        const currentFit = resolveFit(opportunity);
        const selected = opportunity.id === value;
        const contextNode = context?.(opportunity);
        const state = readiness?.(opportunity);
        const status = state ? t(state.canStart ? "material_ready_short" : GAP_KEY[state.gaps[0]]) : "";
        return (
          <button
            key={opportunity.id}
            type="button"
            className={`ls-opp ${selected ? "is-on" : ""} ${state && !state.canStart ? "has-material-gap" : ""}`}
            aria-pressed={selected}
            aria-label={`${opportunity.company} ${opportunity.role}${status ? `${lang === "zh" ? "，" : ", "}${status}` : ""}`}
            onClick={() => onChange(opportunity.id)}
          >
            <OpportunityIdentity
              company={opportunity.company}
              role={opportunity.role}
              companyShort={opportunity.companyShort}
              markHue={opportunity.markHue}
              url={opportunity.url}
              sample={opportunity.sample}
              secondary={
                state && (
                  <span className={`ls-opp-readiness ${state.canStart ? "is-ready" : "is-missing"}`}>
                    {state.canStart ? <CheckCircle2 size={12} /> : <CircleAlert size={12} />}
                    {status}
                  </span>
                )
              }
              trailing={
                <>
                  {contextNode && (
                    <small className="ls-opp-context" title={typeof contextNode === "string" ? contextNode : undefined}>
                      {contextNode}
                    </small>
                  )}
                  <FitScore value={currentFit ?? 0} bar={false} unknown={currentFit === null} />
                  <span className="ls-opp-pick" aria-hidden="true">
                    {selected && <Check size={12} strokeWidth={3} />}
                  </span>
                </>
              }
            />
          </button>
        );
      })}
    </div>
  );
}

export interface OpportunityReadinessActions {
  resume?: () => void;
  jd?: () => void;
  analysis?: () => void;
  questions?: () => void;
}

const GAP_ICON: Record<MaterialGap, typeof FileText> = {
  resume: FileText,
  jd: ClipboardList,
  analysis: Sparkles,
  questions: Sparkles,
};

const GAP_ACTION_KEY: Record<MaterialGap, string> = {
  resume: "material_action_resume",
  jd: "material_action_jd",
  analysis: "material_action_analysis",
  questions: "material_action_questions",
};

/**
 * 缺口说明紧邻机会选择器，不用弹窗打断，也不把人送回一个没有上下文的空页面。
 * 每项只给一个最短修复动作；材料齐全时收成一行安静的确认反馈。
 */
export function OpportunityReadinessPanel({
  readiness,
  actions,
}: {
  readiness: OpportunityReadiness;
  actions: OpportunityReadinessActions;
}) {
  const { t } = useLang();
  if (readiness.canStart) {
    return (
      <div className="opp-readiness is-ready" role="status">
        <CheckCircle2 size={16} />
        <span>
          <strong>{t("material_ready")}</strong>
          <small>{t("material_ready_note")}</small>
        </span>
      </div>
    );
  }
  return (
    <section className="opp-readiness is-blocked" aria-label={t("material_gate_title")}>
      <header>
        <CircleAlert size={16} />
        <span>
          <strong>{t("material_gate_title")}</strong>
          <small>
            {t("material_gate_progress", {
              n: readiness.completed,
              total: readiness.required,
            })}
          </small>
        </span>
      </header>
      <div className="opp-readiness-list">
        {readiness.gaps.map((gap) => {
          const Icon = GAP_ICON[gap];
          const action = actions[gap];
          return (
            <div key={gap} className="opp-readiness-row">
              <Icon size={15} />
              <span>{t(GAP_KEY[gap])}</span>
              {action && (
                <Button variant="secondary" size="sm" onClick={action}>
                  {t(GAP_ACTION_KEY[gap])}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
