import type { ReactNode, RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { AddOpportunityDialogView, type OpportunityIntakeRuntime } from "./AddOpportunityDialogView";
import { useApp } from "./shell/app-context";
import { useLang } from "../i18n";
import { useWorkspace } from "../data/demo-i18n";
import { addOpportunity, getWorkspace, newOpportunity } from "../data/store";
import { getSession } from "../lib/auth";
import { jdSpec } from "../lib/assistant";
import { cancelRemoteOperation, genJson } from "../lib/gen";
import { ApiError, createHostedOperation } from "../lib/api";
import { errText } from "../lib/err-text";
import { jobReadErrorMessage, readJobPostingUrl } from "../lib/job-import";
import { hostLabel } from "../lib/linkify";
import { readImage } from "../lib/vision";
import { isIntakeIdentity, type IntakeIdentity } from "../lib/opportunity-intake";

export function AddOpportunityDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement>;
  queuedImport?: ReactNode;
}) {
  const { t } = useLang();
  const { toast, startJob } = useApp();
  const { opportunities } = useWorkspace();
  const nav = useNavigate();
  const runtime: OpportunityIntakeRuntime = {
    readLink: readJobPostingUrl,
    readImage: async (data, signal) => {
      const operation = createHostedOperation("opportunity-intake-image");
      let cancelRequested = false;
      const cancel = () => {
        if (cancelRequested) return;
        cancelRequested = true;
        // This standalone read has no Agent parent to release it on cancellation.
        void cancelRemoteOperation(operation.operationId, operation.userOperationId).then(result => {
          if (result.state === "running" || result.billing_pending) toast(t("intake_cancel_pending"), { tone: "error" });
        }).catch(() => toast(t("intake_cancel_failed"), { tone: "error" }));
      };
      signal.throwIfAborted();
      signal.addEventListener("abort", cancel, { once: true });
      try {
        return (await readImage(data, "", signal, operation)).text;
      } catch (cause) {
        if (cause instanceof ApiError && cause.kind === "timeout") cancel();
        throw cause;
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
    identify: (draft, signal) => {
      const head = [draft.company && `公司：${draft.company}`, draft.role && `岗位：${draft.role}`, draft.url && `链接：${draft.url}`].filter(Boolean).join("\n");
      return genJson<IntakeIdentity>("jd.extract", { head: head ? `${head}\n\n` : "", jd: draft.jd }, {
        signal, timeoutMs: 90_000, validate: isIntakeIdentity,
      });
    },
    currentOpportunities: () => getWorkspace().opportunities,
    create: (draft, analyze) => {
      const input = {
        company: draft.company.trim(), role: draft.role.trim(), jd: draft.jd.trim(),
        url: draft.url || undefined, notes: draft.notes.trim() || undefined,
        location: draft.location.trim() || undefined,
        sourceLabel: hostLabel(draft.url) || t("opp_added_by_you"),
      };
      let oppId: string;
      if (analyze) {
        const imported = jdSpec(input, t);
        oppId = imported.oppId;
        startJob(imported.spec);
      } else {
        const opportunity = newOpportunity({ ...input, justNow: t("just_now"), stageLabel: t(input.jd.length >= 40 ? "opp_needs_parse" : "opp_add_posting_later") }, {
          url: input.url, note: input.notes, location: draft.location.trim(),
        });
        oppId = opportunity.id;
        addOpportunity(opportunity);
      }
      toast(t(analyze ? "gen_started" : "opp_added"), { tone: "success", action: { label: t("open_word"), onClick: () => nav(`/app/opportunity/${oppId}`) } });
    },
    openExisting: id => nav(`/app/opportunity/${id}`),
    describeError: cause => jobReadErrorMessage(cause, t) || errText(cause, t),
  };
  return <AddOpportunityDialogView {...props} opportunities={opportunities} hasSession={!!getSession()} runtime={runtime} />;
}
