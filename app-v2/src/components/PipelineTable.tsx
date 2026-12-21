import { writeAccountCache } from "../lib/local-owner";
import { useNavigate } from "react-router-dom";
import type { Opportunity } from "../data/types";
import { opportunityCurrentFit, updateOpportunity, removeOpportunity } from "../data/store";
import { useLang } from "../i18n";
import { openWithTransition, SCREEN, warmRoute } from "../lib/route-load";
import { stageChange } from "./StageMenu";
import { useApp } from "./shell/app-context";
import { PipelineTableView, explainFit as explainFitView, type PipelineTableProps } from "./PipelineTableView";
export * from "./PipelineTableView";

export function explainFit(opportunity: Opportunity) {
  return explainFitView(opportunity, opportunityCurrentFit(opportunity));
}

export function PipelineTable(props: PipelineTableProps) {
  const nav = useNavigate();
  const { toast } = useApp();
  const { t, lang } = useLang();
  return (
    <PipelineTableView
      {...props}
      runtime={{
        currentFit: opportunityCurrentFit,
        update: updateOpportunity,
        remove: removeOpportunity,
        changeStage: (opportunity, to) => stageChange(opportunity, to, t, lang),
        openOpportunity: (id) => openWithTransition(SCREEN.opportunity, () => nav(`/app/opportunity/${id}`)),
        prepareInterview: (opportunity) => nav("/app/mock", { state: { oppId: opportunity.id } }),
        warmOpportunity: () => warmRoute("/app/opportunity"),
        toast,
        preferences: {
          getItem: (key) => localStorage.getItem(key),
          setItem: (key, value) => writeAccountCache(key, value),
        },
      }}
    />
  );
}
