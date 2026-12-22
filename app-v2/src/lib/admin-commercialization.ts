import { apiUrl } from "./api";
import { freshToken } from "./auth";
import type { ChsiBrowserReportFields } from "./student-chsi-report";

export type AdminDashboardFailure = "login" | "forbidden" | "unavailable" | "offline";

export class AdminDashboardError extends Error {
  constructor(public kind: AdminDashboardFailure, message: string) {
    super(message);
  }
}

export interface ProviderCostRow {
  day: string;
  service: string;
  provider: string;
  model: string;
  endpoint: string;
  basis: "reported" | "estimated";
  unit: string;
  currency: "CNY" | "USD";
  calls: number;
  quantity: number;
  cost_native: number;
  cny: number;
}

export interface AttributionRow {
  day: string;
  user_id: string;
  endpoint: string;
  action: string;
  service: string;
  calls: number;
  credits: number;
  cny: number;
}

export interface PaymentRow {
  id: number;
  channel: string;
  sku: string;
  currency: "CNY" | "USD";
  amount: number | null;
  gross_minor: number | null;
  tax_minor: number | null;
  refunded_minor: number;
  fee_minor: number | null;
  fee_basis: string | null;
  status: string;
  at: string;
  claimed_at: string | null;
  country: string | null;
}

export interface RefundRow {
  id: string;
  status: string;
  requested_at: string;
  channel: string;
  sku: string;
  currency: string;
  gross_minor: number | null;
}

export interface StudentRow {
  user_id: string;
  status: string;
  account_email: string | null;
  institution: string | null;
  basis: string | null;
  submitted_at: string;
  verified_at: string | null;
  expires_at: string | null;
  reviewed_by: string | null;
  review_note: string | null;
  applicant_type: "current" | "recent_graduate" | null;
  institution_source: string | null;
  institution_id: string | null;
  institution_country: string | null;
  institution_locality: string | null;
  enrollment_start_month: string | null;
  expected_graduation_month: string | null;
  graduation_month: string | null;
  verification_method: "chsi" | "document" | "provider" | null;
  verification_step: string | null;
  school_email_masked: string | null;
  school_email_verified_at: string | null;
  evidence_count: number;
  automation_status: "awaiting_evidence" | "awaiting_email" | "pending" | "processing" | "manual" | "complete" | "canceled" | null;
  automation_attempts: number | null;
  automation_outcome: string | null;
  review_deadline: string | null;
  admin_notified_at: string | null;
  overdue_notified_at: string | null;
}

export interface StudentEvidenceRow {
  id: string;
  kind: "chsi_code" | "document";
  content_type: string | null;
  size_bytes: number;
  sha256: string | null;
  created_at: string;
  delete_after: string | null;
  deleted: boolean;
  official_url: string | null;
}

export interface StudentReviewContext {
  student: StudentRow;
  evidence: StudentEvidenceRow[];
  automation: {
    status: string;
    attempts: number;
    outcome_code: string | null;
    review_deadline: string | null;
    admin_notified_at: string | null;
    overdue_notified_at: string | null;
    created_at: string;
    updated_at: string;
    completed_at: string | null;
  } | null;
}

export interface LiabilityRow {
  source: string;
  credits: number;
  next_expiry: string | null;
}

export interface CohortRow {
  sku: string;
  channel: string;
  orders: number;
  buyers: number;
  net_minor: number;
  currency: "CNY" | "USD" | null;
}

export interface SkuEconomics {
  family: string;
  visibility: string;
  credits: number;
  cny: { revenue: number | null; aiCost: number; aiGrossMargin: number | null };
  usd: { revenue: number; aiCost: number; aiGrossMargin: number | null };
}

export interface CommercializationSnapshot {
  range: { days: number; since: string; until: string };
  assumptions: {
    fxCnyPerUsd: number;
    underwrittenCostPerCreditCny: number;
    paymentFees: { reportedOrders: number; estimatedOrders: number };
  };
  summary: {
    revenueCny: number;
    paymentTaxCny: number;
    paymentFeeCny: number;
    realizedProviderCostCny: number;
    outstandingCredits: number;
    outstandingUnderwrittenCostCny: number;
    aiGrossMargin: number | null;
    realizedContributionMargin: number | null;
    fullyUnderwrittenContributionMargin: number | null;
  };
  economics: Record<string, SkuEconomics>;
  payments: PaymentRow[];
  providerCosts: ProviderCostRow[];
  attribution: AttributionRow[];
  refunds: RefundRow[];
  students: StudentRow[];
  liabilities: LiabilityRow[];
  cohort: CohortRow[];
  channels: Record<string, unknown>;
}

export interface DeepSeekBalanceState {
  available: boolean;
  reason?: string;
  isAvailable?: boolean;
  currency?: string | null;
  balanceCny?: number | null;
  grantedCny?: number | null;
  toppedUpCny?: number | null;
  balanceUsd?: number | null;
  grantedUsd?: number | null;
  toppedUpUsd?: number | null;
  fetchedAt?: string;
}

export interface OpenRouterState {
  available: boolean;
  reason?: string;
  usageUsd?: number | null;
  usageDailyUsd?: number | null;
  usageWeeklyUsd?: number | null;
  usageMonthlyUsd?: number | null;
  limitUsd?: number | null;
  remainingUsd?: number | null;
  limitReset?: string | null;
  expiresAt?: string | null;
  fetchedAt?: string;
}

export interface UsageSnapshot {
  cost: {
    days: number;
    since: string;
    until: string;
    month: string;
    fxCnyPerUsd: number;
    budgetCny: number;
    monthCny: number;
    monthCalls: number;
    detailedMonthCny: number;
    legacyMonthCny: number;
    trackingStart: string | null;
    rows: ProviderCostRow[];
    months: Array<{ month: string; cny: number; calls: number }>;
  };
  providers: { deepseek?: DeepSeekBalanceState; openrouter: OpenRouterState };
  coverage: Array<{ id: string; status: string; basis: string }>;
}

export interface AdminDashboardSnapshot {
  commercialization: CommercializationSnapshot;
  usage: UsageSnapshot | null;
  usageWarning: AdminDashboardFailure | null;
}

function base(): string {
  return apiUrl();
}

function failureFor(status: number): AdminDashboardFailure {
  if (status === 401) return "login";
  if (status === 403) return "forbidden";
  return "unavailable";
}

export async function loadAdminDashboard(days: number, signal?: AbortSignal): Promise<AdminDashboardSnapshot> {
  const token = await freshToken();
  if (!token) throw new AdminDashboardError("login", "Authentication is required.");
  const safeDays = Math.min(365, Math.max(7, Math.round(days) || 30));
  const headers = { Authorization: `Bearer ${token}` };
  let commerceResponse: Response;
  let usageResponse: Response;
  try {
    [commerceResponse, usageResponse] = await Promise.all([
      fetch(`${base()}/admin/commercialization?days=${safeDays}`, { headers, signal }),
      fetch(`${base()}/admin/usage?days=${Math.min(90, safeDays)}`, { headers, signal }),
    ]);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AdminDashboardError("offline", "The dashboard service could not be reached.");
  }

  if (!commerceResponse.ok) {
    throw new AdminDashboardError(failureFor(commerceResponse.status), `Dashboard request failed (${commerceResponse.status}).`);
  }
  const commercialization = await commerceResponse.json() as CommercializationSnapshot;
  if (!usageResponse.ok) {
    return { commercialization, usage: null, usageWarning: failureFor(usageResponse.status) };
  }
  const usage = await usageResponse.json() as UsageSnapshot;
  return { commercialization, usage, usageWarning: null };
}

async function adminHeaders(): Promise<{ Authorization: string }> {
  const token = await freshToken();
  if (!token) throw new AdminDashboardError("login", "Authentication is required.");
  return { Authorization: `Bearer ${token}` };
}

export async function loadStudentReview(userId: string, signal?: AbortSignal): Promise<StudentReviewContext> {
  const headers = await adminHeaders();
  const params = new URLSearchParams({ user_id: userId });
  let response: Response;
  try {
    response = await fetch(`${base()}/admin/student/context?${params}`, { headers, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AdminDashboardError("offline", "The student verification service could not be reached.");
  }
  if (!response.ok) throw new AdminDashboardError(failureFor(response.status), `Student review request failed (${response.status}).`);
  const body = await response.json() as {
    ok?: boolean;
    student?: StudentRow;
    evidence?: StudentEvidenceRow[];
    automation?: StudentReviewContext["automation"];
  };
  if (!body.ok || !body.student) throw new AdminDashboardError("unavailable", "Student review data is incomplete.");
  return {
    student: body.student,
    evidence: Array.isArray(body.evidence) ? body.evidence : [],
    automation: body.automation ?? null,
  };
}

export async function fetchStudentEvidence(userId: string, evidenceId: string): Promise<Blob> {
  const headers = await adminHeaders();
  const params = new URLSearchParams({ user_id: userId, evidence_id: evidenceId });
  let response: Response;
  try {
    response = await fetch(`${base()}/admin/student/evidence?${params}`, { headers });
  } catch {
    throw new AdminDashboardError("offline", "The evidence service could not be reached.");
  }
  if (!response.ok) throw new AdminDashboardError(failureFor(response.status), `Evidence request failed (${response.status}).`);
  return response.blob();
}

export async function reviewStudentApplication(
  userId: string,
  decision: "verified" | "rejected",
  note: string,
): Promise<void> {
  const headers = await adminHeaders();
  let response: Response;
  try {
    response = await fetch(`${base()}/admin/student/review`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, decision, note: note.trim() }),
    });
  } catch {
    throw new AdminDashboardError("offline", "The student verification service could not be reached.");
  }
  const body = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
  if (!response.ok || !body.ok) {
    throw new AdminDashboardError(failureFor(response.status), String(body.error || `Student review failed (${response.status}).`));
  }
}

export async function reviewStudentBrowserReport(
  userId: string,
  fields: ChsiBrowserReportFields,
): Promise<void> {
  const headers = await adminHeaders();
  let response: Response;
  try {
    response = await fetch(`${base()}/admin/student/browser-review`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, report_fields: fields }),
    });
  } catch {
    throw new AdminDashboardError("offline", "The student verification service could not be reached.");
  }
  const body = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
  if (!response.ok || !body.ok) {
    throw new AdminDashboardError(
      failureFor(response.status),
      String(body.error || `Browser-assisted review failed (${response.status}).`),
    );
  }
}
