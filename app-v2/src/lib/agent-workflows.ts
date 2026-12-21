import { jobPostingText } from "../../../shared/job-text.js";

/* ============================================================================
   应用工作流
   ----------------------------------------------------------------------------
   对话模型擅长判断与表达；可验证的副作用由应用自己编排。这里借鉴 Codex 的
   ToolRegistry/ToolRouter 与 Harness 的 Workflow 边界：工作流只生成注册工具调用，
   不直接写工作区；统一执行器负责生命周期、取消、结果与 UI 留痕。

   新的确定性任务应注册为 AgentWorkflowDefinition，而不是往 agent.ts 的模型循环里
   加业务分支。请求识别只读取用户意图；选定计划持久化后统一执行，完成结果来自本轮收据。
   ============================================================================ */

export interface WorkflowUrl {
  href: string;
  start: number;
}

/** Only user requests enter intent planning. Assistant claims and tool failures are not input. */
export interface WorkflowRequest {
  question: string;
  urls: WorkflowUrl[];
}
export interface WorkflowInput extends WorkflowRequest {
  previous?: WorkflowRequest[];
}
export interface WorkflowIntentInput {
  question: string;
  previous: string[];
  candidates: { id: number; url: string }[];
}
export type WorkflowIntentReader = (input: WorkflowIntentInput) => Promise<unknown>;

export type WorkflowToolName = "create_opportunity" | "update_opportunity";

export interface WorkflowToolCall {
  id: string;
  name: WorkflowToolName;
  args: Record<string, unknown>;
}

export interface WorkflowToolResult {
  content: string;
  missed?: boolean;
}

export interface AgentWorkflowPlan {
  id: "job-link-import-v1";
  calls: WorkflowToolCall[];
}

export interface AgentWorkflowResult {
  id: AgentWorkflowPlan["id"];
  results: WorkflowToolResult[];
}

export interface AgentWorkflowContext {
  signal: AbortSignal;
  execute(call: WorkflowToolCall): Promise<WorkflowToolResult>;
}

interface AgentWorkflowDefinition {
  id: AgentWorkflowPlan["id"];
  plan(urls: string[], jd?: string): AgentWorkflowPlan | null;
  run(plan: AgentWorkflowPlan, context: AgentWorkflowContext): Promise<AgentWorkflowResult>;
}

import { fnv1aBase36 } from "./hash.ts";

function stableShortHash(value: string): string {
  return fnv1aBase36(value);
}

const jobLinkImportWorkflow: AgentWorkflowDefinition = {
  id: "job-link-import-v1",
  plan(urls, jd) {
    const seen = new Set<string>();
    const calls: WorkflowToolCall[] = [];
    for (const item of urls) {
      let url: string;
      try {
        const parsed = new URL(item);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
        url = parsed.href;
      } catch {
        continue;
      }
      if (seen.has(url)) continue;
      seen.add(url);
      /* 不用 URL 旁的标题预选更新目标。工具优先使用用户给的正文；只有正文缺失时
         才读网页，再按完整 URL/岗位身份幂等地更新或新建。 */
      calls.push({
        id: `${this.id}:url:${stableShortHash(url)}:${calls.length + 1}${jd ? `:jd:${stableShortHash(jd)}` : ""}`,
        name: "create_opportunity",
        args: { url, ...(jd ? { jd } : {}) },
      });
    }
    // One pasted document cannot be assigned to multiple jobs without identifying its source.
    return calls.length && (!jd || calls.length === 1) ? { id: this.id, calls } : null;
  },
  async run(plan, context) {
    const results: WorkflowToolResult[] = [];
    /* 顺序执行使工作区改动与步骤顺序一致，也避免三个分析任务同时争抢本地持久化。
       每一步仍独立返回，前一个岗位读不到不会阻止后面的岗位继续。 */
    for (const call of plan.calls) {
      if (context.signal.aborted) throw new DOMException("Aborted", "AbortError");
      results.push(await context.execute(call));
    }
    return { id: plan.id, results };
  },
};

const WORKFLOWS: readonly AgentWorkflowDefinition[] = [jobLinkImportWorkflow];
const WORKFLOW_BY_ID = new Map(WORKFLOWS.map((workflow) => [workflow.id, workflow]));

/** Restoring a selected plan never asks a model to authorize the same write again. */
export function restoreAgentWorkflow(urls: string[], jd?: string): AgentWorkflowPlan | null {
  return jobLinkImportWorkflow.plan(urls, jd);
}

export async function resolveAgentWorkflow(
  input: WorkflowInput,
  readIntent: WorkflowIntentReader,
): Promise<AgentWorkflowPlan | null> {
  const suppliedJd = jobPostingText(input.question) ?? undefined;
  // Contextual follow-ups need the full conversation, including prior material
  // and actual tool results. A URL-only plan cannot represent that input.
  if (!input.urls.length && !suppliedJd) return null;
  const previous = (input.previous ?? []).slice(-6);
  const candidates = restoreAgentWorkflow([
    ...previous.flatMap((request) => request.urls.map((url) => url.href)),
    ...input.urls.map((url) => url.href),
  ])?.calls.map((call, id) => ({ id, url: String(call.args.url) })) ?? [];
  if (!candidates.length) return null;
  const value = await readIntent({
    question: input.question,
    previous: previous.map((request) => request.question),
    candidates,
  });
  if (!value || typeof value !== "object") throw new Error("Invalid workflow intent");
  const { intent, selected } = value as { intent?: unknown; selected?: unknown };
  if ((intent !== "import" && intent !== "conversation") || !Array.isArray(selected)
      || selected.some((id) => !Number.isInteger(id) || id < 0 || id >= candidates.length)
      || new Set(selected).size !== selected.length
      || (intent === "import" ? !selected.length : !!selected.length)) {
    throw new Error("Invalid workflow intent");
  }
  return intent === "import"
    ? restoreAgentWorkflow(selected.map((id: number) => candidates[id].url), suppliedJd)
    : null;
}

export async function runAgentWorkflow(
  plan: AgentWorkflowPlan,
  context: AgentWorkflowContext,
): Promise<AgentWorkflowResult> {
  const workflow = WORKFLOW_BY_ID.get(plan.id);
  if (!workflow) throw new Error(`Unknown workflow: ${plan.id}`);
  return workflow.run(plan, context);
}
