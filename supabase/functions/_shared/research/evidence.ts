// THE SHARED EVIDENCE STORE. One small statement per row: about whom, what, from where, how well proven, until when.
//
// NOT here: raw provider answers (they stay with the purchase, in provider_usage_ledger, with its own delete date), and
// conclusions such as "fits" or "relevant" (they depend on the Company Brain of the day and are worked out when read).
// Nothing in this store is ever written into the Company Brain.
//
// A statement is reused only inside its own workspace, and never after its expiry, its dispute or its deletion. Every read
// goes through `current`, so no caller can forget that.

import type { ProductUse } from "../discoveryProviders/alexandria/catalogue.ts";
import { canonical, sha256 } from "../discoveryProviders/alexandria/policy.ts";
import type { Purpose } from "../discoveryProviders/alexandria/config.ts";
import { companyNameKey } from "../missionContract/namedCompanies.ts";
import type { CompanySubject, TopicSubject } from "./contract.ts";
import { type Basis, IDENTITY_FIELDS, type IdentityClaim, type IdentityField, linkedinSlug } from "./identity.ts";
import { hostOf } from "./sites.ts";

export type ClaimType = IdentityField | "company_record" | "page_read" | "customer_type" | "development" | "opening" | "filing" | "topic_source" | "search_interest" | "asked";
export interface Assertion {
  /** The same statement from the same source always has the same id, so a repeat is an update and not a second row. */ id: string;
  workspace_id: string; /** Every key this company is known by. */ subjects: string[];
  claim: ClaimType; value: unknown;
  status: "verified" | "supported" | "claimed" | "rejected"; basis: Basis | "report"; why: string;
  source: string; provider: string; url: string | null; purchase: string | null;
  published_on: string | null; retrieved_at: string; expires_at: string;
  licence: ProductUse; purpose: Purpose;
  /** Other statements that say something different. */ conflicts: string[];
  /** Set when a person or a later check disputes it. It is then history, never an answer. */ disputed_at?: string | null;
}

/** Days a statement of each kind may be reused. The licence of the source can only shorten this. */
export const KEEP_DAYS: Record<ClaimType, number> = {
  official_site: 180, alternate_site: 180, former_site: 365, linkedin: 180, legal_name: 365, trading_name: 365, former_name: 365, parent: 180, subsidiary: 180, country: 180, registry_id: 365,
  company_record: 30, page_read: 30, customer_type: 30, development: 30, opening: 7, filing: 90, topic_source: 7, search_interest: 7, asked: 7,
};

/**
 * The keys a company's evidence is stored and found under. A site counts only together with the name: two companies can
 * share one site, and evidence about one is not evidence about the other. A name counts only with the place that was stated.
 */
export function subjectKeys(s: CompanySubject | TopicSubject, known: { site?: string | null; linkedin?: string | null } = {}): string[] {
  if (s.kind === "topic") return [`topic:${[...s.terms].map((t) => t.trim().toLowerCase()).sort().join("|")}@${(s.geo ?? "").toUpperCase()}`];
  const name = companyNameKey(s.name), where = companyNameKey(s.place ?? "") || (s.country ?? "").toLowerCase(), site = hostOf(known.site ?? s.site), page = linkedinSlug(known.linkedin ?? s.linkedin) ?? known.linkedin ?? s.linkedin ?? null;
  return [`name:${name}@${where}`, ...(site ? [`site:${site}|${name}`] : []), ...(page ? [`linkedin:${page.toLowerCase()}`] : [])];
}

export type Draft = Omit<Assertion, "id" | "expires_at" | "conflicts"> & { keep_days: number; conflicts?: string[] };
/**
 * What makes it the same statement. A page with the same words is the same source on another day, also when the search result
 * then says "4 weeks ago" instead of "3": whoever pointed to its id must still find it.
 */
function words(d: Draft): unknown {
  const v = d.value as { title?: string; excerpt?: string; quotes?: unknown };
  return d.claim === "development" || d.claim === "opening" ? [d.url, v.title] : d.claim === "topic_source" ? [d.url, v.title, v.excerpt] : d.claim === "customer_type" ? [d.url, v.quotes] : d.value;
}
export async function assertion(d: Draft): Promise<Assertion> {
  const { keep_days, ...x } = d, days = Math.min(KEEP_DAYS[d.claim], keep_days);
  return { ...x, conflicts: d.conflicts ?? [], id: (await sha256(canonical([d.workspace_id, d.subjects[0], d.claim, d.source, d.status === "rejected", words(d)]))).slice(0, 40),
    expires_at: new Date(Date.parse(d.retrieved_at) + days * 86_400_000).toISOString() };
}

/** Licence "internal_only" is never stored, and "unconfirmed" only for our own testing: the same rule as for purchases. */
export const mayKeep = (a: Pick<Assertion, "licence" | "purpose">): boolean => a.licence !== "internal_only" && !(a.licence === "unconfirmed" && a.purpose !== "our_testing");
export const current = (a: Assertion, workspace: string, now: Date): boolean => a.workspace_id === workspace && !a.disputed_at && Date.parse(a.expires_at) > now.getTime() && mayKeep(a);

export interface EvidenceStore {
  read(workspace: string, subjects: readonly string[], now: Date): Promise<Assertion[]>;
  write(rows: readonly Assertion[]): Promise<void>;
  /** Something a person knows to be wrong. */ dispute(workspace: string, id: string, actor: string, reason: string, now: Date): Promise<boolean>;
  /** Deletes for good: one company, one purchase, one provider, or everything that has expired. */ purge(workspace: string, what: { subject?: string; purchase?: string; provider?: string; expired?: Date }): Promise<number>;
}

export function memoryEvidence(rows: Assertion[] = []): EvidenceStore & { rows: Assertion[] } {
  return {
    rows,
    read: (ws, subjects, now) => Promise.resolve(rows.filter((a) => current(a, ws, now) && a.subjects.some((s) => subjects.includes(s))).map((a) => structuredClone(a))),
    write: (more) => { for (const a of more) { if (!mayKeep(a)) continue; const n = rows.findIndex((x) => x.workspace_id === a.workspace_id && x.id === a.id);
      // Seen again: fresher, and known by any key that was learned since. A person's dispute stays.
      if (n < 0) rows.push(structuredClone(a)); else rows[n] = { ...structuredClone(a), subjects: [...new Set([...rows[n].subjects, ...a.subjects])], disputed_at: rows[n].disputed_at ?? null }; } return Promise.resolve(); },
    dispute: (ws, id, actor, reason, now) => { const a = rows.find((x) => x.workspace_id === ws && x.id === id); if (!a || !actor || reason.trim().length < 5) return Promise.resolve(false); a.disputed_at = now.toISOString(); return Promise.resolve(true); },
    purge: (ws, w) => { const before = rows.length; for (let n = rows.length - 1; n >= 0; n--) { const a = rows[n]; if (a.workspace_id === ws && ((w.subject && a.subjects.includes(w.subject)) || (w.purchase && a.purchase === w.purchase) || (w.provider && a.provider === w.provider) || (w.expired && Date.parse(a.expires_at) <= w.expired.getTime()))) rows.splice(n, 1); } return Promise.resolve(before - rows.length); },
  };
}

interface Rpc { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> }
/** The hosted store. Fails until the held migration is applied; the switches keep it unreachable anyway. */
export function hostedEvidence(db: Rpc): EvidenceStore {
  const call = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw new Error(`evidence store: ${fn} failed`); return data; };
  return {
    // Checked here as well: a row that is expired, disputed or of another workspace is not used even if the database returned it.
    read: async (ws, subjects, now) => ((await call("research_evidence_read", { p_workspace: ws, p_subjects: [...subjects] }) ?? []) as Assertion[]).filter((a) => current(a, ws, now)),
    write: async (rows) => { const keep = rows.filter(mayKeep); if (keep.length) await call("research_evidence_write", { p_rows: keep }); },
    dispute: async (ws, id, actor, reason) => (await call("research_evidence_dispute", { p_workspace: ws, p_id: id, p_actor: actor, p_reason: reason })) === true,
    purge: async (ws, w) => Number(await call("research_evidence_purge", { p_workspace: ws, p_subject: w.subject ?? null, p_purchase: w.purchase ?? null, p_provider: w.provider ?? null })) || 0,
  };
}

const IDENTITY: ReadonlySet<string> = new Set(IDENTITY_FIELDS);
export const isIdentity = (a: Assertion): boolean => IDENTITY.has(a.claim) && typeof a.value === "string";
export const toIdentityClaim = (a: Assertion): IdentityClaim => ({ field: a.claim as IdentityField, value: String(a.value), status: a.status, basis: a.basis === "report" ? "provider" : a.basis, why: a.why, provider: a.provider, source_url: a.url, seen_on: a.retrieved_at.slice(0, 10) });
