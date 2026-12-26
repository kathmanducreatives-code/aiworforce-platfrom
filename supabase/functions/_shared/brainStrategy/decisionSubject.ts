// COMPANY BRAIN · STRATEGIC INTELLIGENCE W7 — what a person decided ABOUT, read from storage.
//
// A decision request names a record (lead / account / signal by id, a recommendation by its company
// domain). The features learning uses (industry, location, size, trigger, persona) are read HERE,
// from the stored rows of THIS workspace, never taken from the browser:
//   * a record in another workspace, or none at all, is `not_found` (no event is written);
//   * a browser cannot teach the Brain a feature the record does not have.
// Only allow-listed columns are selected (no contact email / phone is ever read).

import { LEAD_SOURCE_SIGNAL, leadSourceSignalId } from "../leadPipeline/leadSignal.ts";
import { TRIGGER_TYPES, triggerTypesIn, type TriggerType } from "./concepts.ts";
import type { DecisionEvent } from "./decisionLearning.ts";

export type DecisionFeatures = DecisionEvent["features"];

// deno-lint-ignore no-explicit-any
export interface SubjectDb { from(table: string): any } // eslint-disable-line @typescript-eslint/no-explicit-any -- untyped Supabase client surface (as the deno-lint-ignore says)

type Row = Record<string, unknown> | null;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** "120" / "1,200" → number; ranges ("51-200") and words are unknown (never a guessed midpoint). */
export function employeeCountOf(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return Math.floor(v);
  const s = str(v)?.replace(/,/g, "");
  return s && /^\d{1,8}\+?$/.test(s) ? Number.parseInt(s, 10) || null : null;
}

// signal_events.evidence_category as LISA writes it (persistence.ts EVIDENCE_CATEGORY). "gtm_signal"
// is shared by leadership and technology, so it names no single trigger.
const EVIDENCE_TRIGGER: Record<string, TriggerType> = {
  funding_signal: "funding", job_signal: "hiring", expansion_signal: "expansion", launch_signal: "product_launch",
};

/**
 * A stored signal's category / type → one trigger type, or null. LISA's own category
 * (normalized_value.lisa.category) comes first: its signal_category is the canonical "growth" /
 * "product" / "gtm" and its signal_type a sub-type ("recent_funding"), neither a trigger name.
 */
export function triggerOfSignal(signal: Row): TriggerType | null {
  if (!signal) return null;
  const lisa = str(signal.lisa_category)?.toLowerCase();
  if (lisa && (TRIGGER_TYPES as readonly string[]).includes(lisa)) return lisa as TriggerType;
  const ev = str(signal.evidence_category)?.toLowerCase();
  if (ev && EVIDENCE_TRIGGER[ev]) return EVIDENCE_TRIGGER[ev];
  for (const v of [signal.signal_category, signal.evidence_category, signal.signal_type]) {
    const s = str(v)?.toLowerCase();
    if (s && (TRIGGER_TYPES as readonly string[]).includes(s)) return s as TriggerType;
  }
  return triggerTypesIn([signal.signal_category, signal.signal_type].map(str).filter(Boolean).join(" "))[0] ?? null;
}

/** Pure: the allow-listed features from the stored rows. Missing values are omitted (unknown ≠ negative). */
export function featuresFromRecords(r: { account?: Row; contact?: Row; signal?: Row }): DecisionFeatures {
  const f: DecisionFeatures = {};
  const industry = str(r.account?.industry), location = str(r.account?.location);
  const size = employeeCountOf(r.account?.employee_count), trigger = triggerOfSignal(r.signal ?? null);
  const persona = str(r.contact?.title);
  if (industry) f.industry = industry;
  if (location) f.location = location;
  if (size != null) f.employee_count = size;
  if (trigger) f.trigger = trigger;
  if (persona) f.persona = persona;
  return f;
}

/** "https://www.Acme.com/about" → "acme.com"; null for anything that is not a domain. */
export function normalizeDomain(v: string): string | null {
  const d = v.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null;
}

const ACCOUNT_COLS = "id, industry, location, employee_count";
const SIGNAL_COLS = "id, account_id, signal_type, signal_category, evidence_category, " +
  "company_domain:normalized_value->>company_domain, company_name:normalized_value->>company_name, " +
  "lisa_company_domain:normalized_value->lisa->company->>domain, lisa_company_name:normalized_value->lisa->company->>name, " +
  "lisa_employee_count:normalized_value->lisa->company->>employee_count, lisa_category:normalized_value->lisa->>category";

/** The stored spellings of one domain an account row may hold. */
const domainVariants = (d: string) => [d, `www.${d}`, `https://${d}`, `https://www.${d}`, `http://${d}`, `http://www.${d}`];

/** The company domain a stored signal names (LISA's top-level key first, then its lisa block). */
export function signalCompanyDomain(signal: Row): string | null {
  for (const v of [signal?.company_domain, signal?.lisa_company_domain]) {
    const d = str(v) ? normalizeDomain(String(v)) : null;
    if (d) return d;
  }
  return null;
}

/**
 * How a signal decision found its company. Only "account" and "domain_matched" can teach
 * industry / location / size; the others record the trigger alone (unknown is never a negative).
 */
export type SignalIdentity = "account" | "domain_matched" | "domain_unmatched" | "name_only" | "none";
const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row> => {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data[0] : data) as Row ?? null;
};

export type ResolvedSubject = { ok: true; subject_ref: string; features: DecisionFeatures; identity?: SignalIdentity } | { ok: false; reason: "not_found" };

export async function resolveDecisionSubject(
  db: SubjectDb, workspaceId: string, kind: DecisionEvent["subject_kind"], ref: string,
): Promise<ResolvedSubject> {
  const account = (id: unknown) => typeof id === "string"
    ? one(db.from("accounts").select(ACCOUNT_COLS).eq("workspace_id", workspaceId).eq("id", id).limit(1)) : Promise.resolve(null);
  const contact = (id: unknown) => typeof id === "string"
    ? one(db.from("contacts").select("id, title").eq("workspace_id", workspaceId).eq("id", id).limit(1)) : Promise.resolve(null);
  // LISA writes the company onto the signal (normalized_value.company_domain / lisa.company), never
  // an account_id: those named paths are read too, so its decisions can reach the company's account.
  const signal = (id: unknown) => typeof id === "string"
    ? one(db.from("signal_events").select(SIGNAL_COLS).eq("workspace_id", workspaceId).eq("id", id).limit(1))
    : Promise.resolve(null);
  const accountByDomain = async (d: string | null) => d ? one(db.from("accounts").select(ACCOUNT_COLS).eq("workspace_id", workspaceId)
    .in("domain", domainVariants(d)).limit(1)) : null;

  if (kind === "account") {
    const a = await account(ref);
    return a ? { ok: true, subject_ref: ref, features: featuresFromRecords({ account: a }) } : { ok: false, reason: "not_found" };
  }
  if (kind === "signal") {
    const s = await signal(ref);
    if (!s) return { ok: false, reason: "not_found" };
    const linked = await account(s.account_id);
    const domain = linked ? null : signalCompanyDomain(s);
    const matched = linked ?? await accountByDomain(domain);
    const features = featuresFromRecords({ signal: s, account: matched });
    // The company's OWN headcount as LISA stored it, only when the account has none.
    const own = employeeCountOf(s.lisa_employee_count);
    if (features.employee_count == null && own != null) features.employee_count = own;
    const identity: SignalIdentity = linked ? "account" : matched ? "domain_matched" : domain ? "domain_unmatched"
      : str(s.company_name) || str(s.lisa_company_name) ? "name_only" : "none";
    return { ok: true, subject_ref: ref, features, identity };
  }
  if (kind === "lead") {
    const l = await one(db.from("lead_candidates").select(`id, account_id, contact_id, signal_id, ${LEAD_SOURCE_SIGNAL}`).eq("workspace_id", workspaceId).eq("id", ref).limit(1));
    if (!l) return { ok: false, reason: "not_found" };
    const [a, c, s] = await Promise.all([account(l.account_id), contact(l.contact_id), signal(leadSourceSignalId(l))]);
    return { ok: true, subject_ref: ref, features: featuresFromRecords({ account: a, contact: c, signal: s }) };
  }
  // recommendation: ORION's card names a company by domain; the account must exist in this workspace.
  const d = normalizeDomain(ref);
  if (!d) return { ok: false, reason: "not_found" };
  const a = await accountByDomain(d);
  if (!a) return { ok: false, reason: "not_found" };
  // "Strong buying trigger" on a card is about the LISA event its newest lead came from (the hand-off).
  const l = await one(db.from("lead_candidates").select(`id, signal_id, ${LEAD_SOURCE_SIGNAL}`).eq("workspace_id", workspaceId).eq("account_id", a.id)
    .order("created_at", { ascending: false }).limit(1));
  const s = await signal(leadSourceSignalId(l));
  return { ok: true, subject_ref: d, features: featuresFromRecords({ account: a, signal: s }) };
}
