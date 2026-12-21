export interface OpportunityDraft {
  company: string;
  role: string;
  jd: string;
  url: string;
  notes: string;
  location: string;
}

export function emptyOpportunityDraft(): OpportunityDraft {
  return { company: "", role: "", jd: "", url: "", notes: "", location: "" };
}

export interface IntakeIdentity {
  company: string;
  role: string;
  location?: string;
}

/** Missing facts are valid empty fields; malformed model fields are not. */
export function isIntakeIdentity(value: unknown): value is IntakeIdentity {
  if (!value || typeof value !== "object") return false;
  const fields = value as Record<string, unknown>;
  return typeof fields.company === "string"
    && typeof fields.role === "string"
    && (fields.location === undefined || typeof fields.location === "string");
}

export function applyIntakeIdentity(draft: OpportunityDraft, identity: IntakeIdentity): OpportunityDraft {
  return {
    ...draft,
    company: draft.company.trim() || identity.company.trim(),
    role: draft.role.trim() || identity.role.trim(),
    location: draft.location.trim() || identity.location?.trim() || "",
  };
}
