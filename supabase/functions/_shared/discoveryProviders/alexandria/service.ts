// RUN AN APPROVED PLAN: check, reserve, send once, record, translate. NOT CONNECTED: no edge function
// imports this file, and every switch in config.ts is off by default.
//
// The caller has already authenticated the user and checked that their role may spend. What comes
// back are LISA's and ATLAS's own records (lisa/alexandriaMap.ts). They are claims: verify(),
// evidenceAuthority.ts, the Company Brain rules and human approval decide what they are worth.

import { companiesFromOpenings, chooseWebsite, type KnownAddress, mapFormD, mapNewsEvents, mapOpenings, observeOpenings, type WebsiteChoice } from "../../lisa/alexandriaMap.ts";
import { mapRelatedSearches, mapSearchInterest, type RelatedSearches, type SearchInterest } from "../../contentIntel/searchInterest.ts";
import { foldRepeatedPostings } from "../../lisa/samePosting.ts";
import { POSTING_WINDOW_DAYS } from "../../lisa/extract.ts";
import type { LisaCategory, Observation } from "../../lisa/types.ts";
import type { FetchLike } from "../http.ts";
import type { ProviderCompany } from "../types.ts";
import { byId, providerOf, type ProductUse } from "./catalogue.ts";
import { sendAlexandria } from "./client.ts";
import { type AlexandriaConfig, type Purpose, purposeFor } from "./config.ts";
import type { PurchaseLedger, RecoveryRefusal } from "./ledger.ts";
import { hashPlan, type Plan, type Step } from "./plan.ts";
import { admit, type Approval, type Outcome, readResponse, type Refusal, settle } from "./policy.ts";

/** What the answers are about. `domain` is one Agentory has already confirmed. */
export interface Context {
  about?: { name: string; domain: string };
  category?: LisaCategory;
  signal?: Observation;
  watchTitles?: string[];
  windowDays?: number;
  /** A full Form D bought earlier, matched to the search result by its accession number. */
  notice?: unknown;
  /** Addresses our own records already carry for the company whose website is asked for. They order a tie; they never settle it. */
  knownAddresses?: KnownAddress[];
}
export interface Evidence { observations: Observation[]; companies: ProviderCompany[]; website: WebsiteChoice | null; /** For LYRA. Web search interest gives timing, never facts (contentIntel/searchIdeas.ts). */ search: { interest: SearchInterest[]; related: RelatedSearches | null } | null; /** A full Form D: passed back in as `notice` with the search result it belongs to. */ raw: unknown; left_out: Record<string, number> }
export interface Provenance { capability: string; licence: ProductUse; purpose: Purpose; requestId: string; deleteBy: string }
export interface LookupResult {
  need: Step["need"]["need"]; capability: string;
  status: Outcome["kind"] | Refusal | "not_configured" | "ledger_unavailable" | "not_recorded" | "stopped";
  credits: number; /** Held at the maximum because the charge is unclear. */ heldCredits: number; reused: boolean;
  /** The provider's short error code, when there was one. */ detail?: string;
  evidence: Evidence | null; provenance: Provenance | null;
}
export interface Deps { config: AlexandriaConfig; ledger: PurchaseLedger; fetch: FetchLike; now?: () => Date; newId?: () => string }

/** Contact details and named people are never needed here, so they are removed before anything is stored. */
export const PEOPLE: ReadonlySet<string> = new Set(["related_persons", "signature", "signatures", "sales_compensation", "phone", "email", "emails", "phone_number", "recruiter", "recruiters", "recruiter_data", "hiring_manager", "contact", "contact_email", "contact_phone", "author"]);
export const withoutPeople = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(withoutPeople) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !PEOPLE.has(k)).map(([k, x]) => [k, withoutPeople(x)])) : v;

export const SOURCE = { "greenhouse-io/jobs/jobs": "greenhouse", "ashbyhq-com/jobs/jobs": "ashby", "lever-co/jobs/postings": "lever", "workable/jobs/employer_jobs": "workable", "predictleads/companies/job-openings": "predictleads", "hirebase/jobs/search": "hirebase" } as const;

/** One stored answer in our own records. Pure, so a mapping fix can be re-applied without buying again. */
export function translate(step: Step, data: unknown, ctx: Context, now: Date): Evidence {
  const e: Evidence = { observations: [], companies: [], website: null, search: null, raw: null, left_out: {} };
  const missing = () => ({ ...e, left_out: { no_company: 1 } });
  // The question named one company. Its answer is never written down under another one.
  if ((step.need.need === "company_events" || step.need.need === "company_openings") && ctx.about && ctx.about.domain !== step.need.domain) return { ...e, left_out: { asked_about_another_company: 1 } };
  switch (step.need.need) {
    case "company_website": return { ...e, website: chooseWebsite(step.need.name, data, ctx.knownAddresses) };
    case "company_events": {
      if (!ctx.about || !ctx.category) return missing();
      const m = mapNewsEvents(data, ctx.about, ctx.category, ctx.signal);
      return { ...e, observations: m.rows, left_out: m.left_out };
    }
    case "company_openings":
    case "companies_hiring": {
      const finding = step.need.need === "companies_hiring";
      const m = mapOpenings(SOURCE[step.capability as keyof typeof SOURCE], data, finding ? null : ctx.about ? { ...ctx.about, board_confirmed: step.need.need === "company_openings" && !!step.need.board?.confirmed } : null, step.need.need === "companies_hiring" ? step.need.country : undefined);
      const o = observeOpenings(m.rows, { watchTitles: step.need.need === "companies_hiring" ? step.need.titles : ctx.watchTitles ?? [], now, windowDays: ctx.windowDays ?? POSTING_WINDOW_DAYS });
      const left = { ...m.left_out };
      for (const [k, n] of Object.entries(o.left_out)) left[k] = (left[k] ?? 0) + n;
      return { ...e, observations: o.rows, companies: finding ? companiesFromOpenings(o.kept, now.toISOString()).map((c) => ({ provider: "alexandria" as const, ...c })) : [], left_out: left };
    }
    case "funding_filing": {
      if (!ctx.about) return missing();
      const m = mapFormD(data, ctx.about, ctx.signal, ctx.notice);
      return { ...e, observations: m.rows, left_out: m.left_out };
    }
    case "search_interest": { const m = mapSearchInterest(data, step.need); return { ...e, search: { interest: m.terms, related: null }, left_out: m.left_out }; }
    case "related_searches": { const m = mapRelatedSearches(data, step.need); return { ...e, search: { interest: [], related: m.related }, left_out: m.left_out }; }
    default: return { ...e, raw: data };
  }
}

/** Outcomes after which no further request of the plan is sent. */
const STOP = new Set<LookupResult["status"]>(["disabled", "workspace_not_allowed", "no_approval", "plan_changed", "not_configured", "ledger_unavailable", "not_recorded", "month_cap", "key_rejected", "out_of_credits", "charge_unknown"]);

export async function runLookups(plan: Plan, approval: Approval | null, scope: { workspaceId: string; missionId: string }, ctx: Context, d: Deps): Promise<LookupResult[]> {
  const out: LookupResult[] = [], now = d.now ?? (() => new Date());
  const planHash = await hashPlan(plan.agent, plan.steps), noTerms = new Set<string>();
  let stopped = false;
  for (const step of plan.steps) {
    const row = (status: LookupResult["status"], x: Partial<LookupResult> = {}): LookupResult => ({ need: step.need.need, capability: step.capability, status, credits: 0, heldCredits: 0, reused: false, evidence: null, provenance: null, ...x });
    const push = (r: LookupResult) => { out.push(r); if (STOP.has(r.status)) stopped = true; };
    if (stopped) { push(row("stopped")); continue; }
    if (d.config.enabled && !d.config.apiKey) { push(row("not_configured")); continue; }
    if (noTerms.has(providerOf(step.capability))) { push(row("needs_terms")); continue; }
    let a;
    try { a = await admit({ ...scope, planHash, agent: plan.agent, capability: step.capability, options: step.options }, approval, d.config, d.ledger, d.newId); }
    catch { push(row("ledger_unavailable")); continue; }
    if (!a.ok) { push(row(a.reason)); continue; }
    const provenance = (deleteBy: string): Provenance => ({ capability: a.capability.id, licence: a.capability.productUse, purpose: purposeFor(d.config, scope.workspaceId), requestId: a.key, deleteBy });
    if (a.replay) {
      const o = a.result as Outcome;
      push(row(o.kind, { reused: true, evidence: o.kind === "found" ? translate(step, o.data, ctx, now()) : null, provenance: provenance(a.deleteBy) }));
      continue;
    }
    const answer = await sendAlexandria({ apiKey: d.config.apiKey!, fetch: d.fetch }, a.key, { provider: providerOf(step.capability), capability: step.capability.slice(providerOf(step.capability).length + 1), options: step.options });
    let o = readResponse(answer.status, answer.body, a.capability);
    if (o.kind === "found") o = { ...o, data: withoutPeople(o.data) };
    // If the record cannot be written, the row stays reserved and then becomes unclear: never free.
    try { await settle(d.ledger, scope.workspaceId, a.key, o); }
    catch { push(row("not_recorded", { heldCredits: a.credits })); continue; }
    if (o.kind === "needs_terms") noTerms.add(providerOf(step.capability));
    if (o.kind === "charge_unknown") { push(row(o.kind, { heldCredits: a.credits })); continue; }
    const deleteBy = new Date(now().getTime() + a.capability.reuseDays * 86_400_000).toISOString();
    push(row(o.kind, { credits: o.credits, ...("detail" in o ? { detail: o.detail } : {}), evidence: o.kind === "found" ? translate(step, o.data, ctx, now()) : null, provenance: o.kind === "found" || o.kind === "nothing_found" ? provenance(deleteBy) : null }));
    // The price is not the approved one: nothing more is bought on this approval.
    if (o.credits > a.credits) stopped = true;
  }
  return withoutRepeats(out);
}

/** One vacancy told by two tools is one vacancy. The employer's own board is kept and says where else it was seen. */
export function withoutRepeats(results: LookupResult[]): LookupResult[] {
  const f = foldRepeatedPostings(results.map((r) => r.evidence?.observations ?? []));
  return results.map((r, n) => r.evidence ? { ...r, evidence: { ...r.evidence, observations: f.groups[n], left_out: f.repeated[n] ? { ...r.evidence.left_out, repeats_another_posting: f.repeated[n] } : r.evidence.left_out } } : r);
}

export type Recovery = { status: "settled" | "released"; credits: number } | { status: "still_unclear" } | { status: "refused"; reason: RecoveryRefusal | "disabled" | "workspace_not_allowed" | "not_configured" | "not_reviewed" | "terms_not_accepted" };

/**
 * Settle one unclear charge by repeating the SAME request under the SAME id: Firecrawl replays a
 * finished one without charging again. If the first never arrived, this is the one purchase that was
 * approved and is still reserved. Started by a person, never by a timer.
 */
export async function recoverPurchase(workspaceId: string, key: string, d: Deps): Promise<Recovery> {
  if (!d.config.enabled) return { status: "refused", reason: "disabled" };
  if (!d.config.workspaces.has(workspaceId.toLowerCase())) return { status: "refused", reason: "workspace_not_allowed" };
  if (!d.config.apiKey) return { status: "refused", reason: "not_configured" };
  const c = await d.ledger.claimRecovery(workspaceId, key);
  if (!c.ok) return { status: "refused", reason: c.reason };
  if (byId(c.capability)?.decision !== "pilot") return { status: "refused", reason: "not_reviewed" };
  if (!d.config.termsAccepted.has(providerOf(c.capability))) return { status: "refused", reason: "terms_not_accepted" };
  const answer = await sendAlexandria({ apiKey: d.config.apiKey, fetch: d.fetch }, key, c.request);
  let o = readResponse(answer.status, answer.body, byId(c.capability));
  // Only a result tells what the first request did. A refusal of the REPEAT (401, 402, 403…) does not.
  if (answer.status !== 200 || o.kind === "charge_unknown") return { status: "still_unclear" };
  if (o.kind === "found") o = { ...o, data: withoutPeople(o.data) };
  await settle(d.ledger, workspaceId, key, o);
  return { status: o.credits > 0 || o.kind === "found" || o.kind === "nothing_found" ? "settled" : "released", credits: o.credits };
}
