import { opportunityCurrentFit } from "../data/store";
import { InterviewOpportunityPickerView, type InterviewOpportunityPickerProps } from "./InterviewOpportunityPickerView";
export * from "./InterviewOpportunityPickerView";

export function InterviewOpportunityPicker(props: InterviewOpportunityPickerProps) {
  return <InterviewOpportunityPickerView {...props} currentFit={opportunityCurrentFit} />;
}
