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

/** A stored signal's category / type → one trigger type, or null. */
export function triggerOfSignal(signal: Row): TriggerType | null {
  if (!signal) return null;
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
const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row> => {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data[0] : data) as Row ?? null;
};

export type ResolvedSubject = { ok: true; subject_ref: string; features: DecisionFeatures } | { ok: false; reason: "not_found" };

export async function resolveDecisionSubject(
  db: SubjectDb, workspaceId: string, kind: DecisionEvent["subject_kind"], ref: string,
): Promise<ResolvedSubject> {
  const account = (id: unknown) => typeof id === "string"
    ? one(db.from("accounts").select(ACCOUNT_COLS).eq("workspace_id", workspaceId).eq("id", id).limit(1)) : Promise.resolve(null);
  const contact = (id: unknown) => typeof id === "string"
    ? one(db.from("contacts").select("id, title").eq("workspace_id", workspaceId).eq("id", id).limit(1)) : Promise.resolve(null);
  const signal = (id: unknown) => typeof id === "string"
    ? one(db.from("signal_events").select("id, account_id, signal_type, signal_category, evidence_category").eq("workspace_id", workspaceId).eq("id", id).limit(1))
    : Promise.resolve(null);

  if (kind === "account") {
    const a = await account(ref);
    return a ? { ok: true, subject_ref: ref, features: featuresFromRecords({ account: a }) } : { ok: false, reason: "not_found" };
  }
  if (kind === "signal") {
    const s = await signal(ref);
    if (!s) return { ok: false, reason: "not_found" };
    return { ok: true, subject_ref: ref, features: featuresFromRecords({ signal: s, account: await account(s.account_id) }) };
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
  const a = await one(db.from("accounts").select(ACCOUNT_COLS).eq("workspace_id", workspaceId)
    .in("domain", [d, `www.${d}`, `https://${d}`, `https://www.${d}`, `http://${d}`, `http://www.${d}`]).limit(1));
  return a ? { ok: true, subject_ref: d, features: featuresFromRecords({ account: a }) } : { ok: false, reason: "not_found" };
}
