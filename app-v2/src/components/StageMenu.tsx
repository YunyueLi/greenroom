import type { Opportunity, Stage } from "../data/types";
import { useLang } from "../i18n";
import { changeOpportunityStage } from "../lib/opportunity-stage";
import { StageMenuControl } from "./StageMenuControl";

export const stageChange = changeOpportunityStage;

export function StageMenu({ o, onChange }: { o: Opportunity; onChange?: (to: Stage) => void }) {
  const { t, lang } = useLang();
  return (
    <StageMenuControl
      o={o}
      onChange={(to) => {
        const changed = stageChange(o, to, t, lang);
        if (changed) onChange?.(to);
        return changed;
      }}
    />
  );
}
