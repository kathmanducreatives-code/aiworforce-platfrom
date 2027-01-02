// HOW THE FOUR AGENTS USE SHARED RESEARCH. Each keeps its own judgement. What they share is who the company is, what is
// proven, what is missing, and one place where the asking happens.
//
//   LISA   found a development. Asks: which company is it, and does anybody else say so?
//   ATLAS  has to qualify a company. Asks only for the facts that are missing, and starts from what LISA stored
//   ORION  recommends. Asks for one more check at most, and says what is not known
//   LYRA   writes. Asks for public sources about the customer's own topics, never about a prospect
//
// Nothing here contacts anybody, publishes anything or approves anything. A handoff is a proposal, and a person decides.

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import type { Supplied } from "../contentIntel/inputs.ts";
import type { AgentName, Handoff } from "../collab/contract.ts";
import type { OrionOpportunity } from "../collab/lisaToOrion.ts";
import type { AgentSignal, StoredSignalRow } from "../lisa/weekly.ts";
import type { LisaCategory, Observation } from "../lisa/types.ts";
import type { StoredSource } from "../lisa/reads.ts";
import { normalizeUrl } from "../lisa/sourceQuality.ts";
import { brainLimits, fitDetail } from "./brain.ts";
import { type CompanySubject, type Fact, OBJECTIVES, type Objective, RESEARCH_CONTRACT, type ResearchRequest, type ResearchResult } from "./contract.ts";
import type { EventView } from "./events.ts";
import { claim, type IdentityClaim, OWN_ANNOUNCEMENT, proven } from "./identity.ts";
import { plainlySame } from "./sites.ts";
import { type Judge, LABEL, MARKET_STEPS, openAboutWho, provenFit, recordIsTheirs, standing, type Standing } from "./standing.ts";

export interface Ask_ { workspace_id: string; brain: SharedBrainContext | null; now: Date; limits: ResearchRequest["limits"]; allowed: string[] }
const base = (c: Ask_, agent: ResearchRequest["agent"], objective: Objective, subject: ResearchRequest["subject"], id: string, need: readonly Fact[] = OBJECTIVES[objective], category: LisaCategory = "expansion"): ResearchRequest => ({
  contract: RESEARCH_CONTRACT, workspace_id: c.workspace_id, request_id: `${agent}:${objective}:${id}`.slice(0, 80), agent, objective, subject, need: [...need], category, brain: brainLimits(c.brain), evidence: [], window_days: 180, limits: c.limits, allowed: [...c.allowed].sort(), only_if_fit: true,
  // ATLAS looks for customers. For LISA and ORION a market move counts even where nobody can be sold to.
  scope: agent === "atlas" ? "customers" : "market",
});
const TOWN = "([A-Z][\\p{L}.'-]+(?: [A-Z][\\p{L}.'-]+){0,2}(?:, [A-Z][\\p{L}.]+(?: [A-Z][\\p{L}.]+)?)?)", safe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Where the COMPANY sits, when a source says so: "Dayton-based Norvik", "Norvik, based in Dayton, Ohio".
 * The place of the EVENT is never used for this. A plant opens in one town and the company sits in another, and the town of the
 * plant can have a different company with the same name.
 */
export function seatOf(name: string, rows: readonly Pick<Observation, "title" | "description" | "excerpt">[]): string | null {
  const n = safe(name.trim()), all = [new RegExp(`${TOWN}-based (?:[\\p{L}-]+ ){0,4}${n}(?![\\p{L}\\d])`, "u"), new RegExp(`(?<![\\p{L}\\d])${n},? (?:[\\p{L}.,-]+ ){0,6}(?:based|headquartered) in ${TOWN}`, "u")], found = new Set<string>();
  if (n.length < 2) return null;
  for (const r of rows) for (const t of [r.title, r.description, r.excerpt]) for (const x of all) { const m = t.slice(0, 2000).match(x); if (m) found.add(m[1]); }
  const towns = new Set([...found].map((x) => x.split(",")[0].toLowerCase()));
  return towns.size === 1 ? [...found].sort((a, b) => b.length - a.length)[0] : null; // two sources that disagree say nothing
}
const company = (name: string, o: Partial<CompanySubject> = {}): CompanySubject => ({ kind: "company", name, ...o });

/** `rows`: LISA's own stored sources of this signal (observationsOf). A website in the signal is not handed on as proven: nobody checked it. */
export const lisaRequest = (s: AgentSignal, rows: readonly Observation[], c: Ask_): ResearchRequest => base(c, "lisa", "company_developments", company(s.company.name, { place: seatOf(s.company.name, rows) }), s.id, OBJECTIVES.company_developments, s.category);
export const atlasRequest = (who: { id: string; name: string; place?: string | null; country?: string | null; linkedin?: string | null; site?: string | null }, c: Ask_): ResearchRequest => base(c, "atlas", "qualify_company", company(who.name, { place: who.place, country: who.country, linkedin: who.linkedin, site: who.site }), who.id);
export const orionRequest = (o: OrionOpportunity, c: Ask_): ResearchRequest => base(c, "orion", "corroborate_event", company(o.company.name), o.signal_id, OBJECTIVES.corroborate_event, o.category);
export const lyraRequest = (terms: string[], c: Ask_, geo: string | null = null): ResearchRequest => base(c, "lyra", "content_evidence", { kind: "topic", terms, geo }, terms.join("-").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50) || "topic");

/** LISA's stored sources, as the plain observations they were made from. The excerpt is the source's own sentence. */
export function observationsOf(r: StoredSignalRow, sources: readonly StoredSource[]): Observation[] {
  const l = (r.normalized_value as { lisa?: Record<string, unknown> } | null)?.lisa; if (!l) return [];
  const who = (l.company ?? {}) as { name?: string; domain?: string | null };
  return sources.map((e, n): Observation => ({ category: l.category as LisaCategory, company_name: who.name ?? "", company_domain: who.domain ?? null, title: n === 0 && l.title ? String(l.title) : e.excerpt.slice(0, 140), description: e.excerpt, attributes: e.attributes as Observation["attributes"],
    event_date: (l.event_date as string) ?? null, source_url: e.url, source_domain: e.domain, source_type: (e.source_type as Observation["source_type"]) ?? "other", excerpt: e.excerpt, negation: e.negation }));
}

/** The address the company published the news on itself. It names the company and is its own, but the page was not checked: it stands beside what a provider says and is not replaced by it unseen. */
export const addressesIn = (rows: readonly Observation[]): IdentityClaim[] => rows.filter((o) => o.source_type === "company_site").map((o) => claim({ field: "official_site", value: o.source_domain, basis: "named_record", why: OWN_ANNOUNCEMENT, provider: "lisa", source_url: o.source_url, seen_on: o.event_date ?? "" })).filter((c): c is IdentityClaim => !!c);

/** The event this signal is about, among everything that was found. */
export const eventOf = (s: AgentSignal, r: ResearchResult): EventView | null => { const urls = [s.source_url, ...s.evidence.map((e) => e.url)].map(normalizeUrl); return r.events.find((e) => e.category === s.category && e.sources.some((x) => urls.includes(normalizeUrl(x.url)))) ?? null; };
/**
 * The signal as it stands after research. What was found can lower it as well as raise it. The stored row is not changed.
 * Only a PROVEN address is handed on as the company's own. Every other one that was named goes along to hold a recommendation
 * back: when one of them belongs to a company the customer excluded, a person looks first.
 */
export function withFindings(s: AgentSignal, r: ResearchResult): AgentSignal {
  const e = eventOf(s, r), i = r.identity, domain = proven(i?.site) ? i!.site.value : null, company = { name: s.company.name, domain };
  const named = i ? [...(domain ? [] : [i.site.value, ...i.site.open, s.company.domain]), ...i.alternates, ...i.former_sites] : [s.company.domain], other_addresses = [...new Set(named.filter((x): x is string => !!x && !(domain && plainlySame(x, domain))))].sort();
  const research: AgentSignal["research"] = { which_company: domain ? "proven" : "open", other_addresses, fit: provenFit(r) };
  if (!e) return { ...s, company, research };
  return { ...s, company, research, verification: e.support, independent_sources: e.independent_sources, contradictions: e.conflicts, evidence: e.sources.map((x) => ({ url: x.url, domain: x.domain })), confidence: e.support === "corroborated" ? "high" : e.support === "self_reported" ? "medium" : "low",
    currency: e.state === "cancelled" ? "retracted" : e.state === "disputed" ? "contradicted" : e.state === "outdated" ? "stale" : s.currency };
}

// ── what one agent hands to the next ─────────────────────────────────────────────────────────

export interface ResearchNote {
  contract: typeof RESEARCH_CONTRACT; asked_by: string; objective: string;
  company: { name: string; site: string | null; site_status: string; why: string; other_addresses_stated: string[]; /** Read, and not theirs as far as the page shows. */ set_aside: string[] };
  /** `provisional`: what holds only if the company that was FOUND is the one that is meant. It qualifies nobody. */ fit: { value: string; because: string[]; provisional: string | null };
  findings: { title: string; date: string | null; step: Standing["step"]; /** In words, for a person. */ label: string; support: string; lacks: string[]; urls: string[] }[];
  /** What its own site says about who it sells to, word for word. Text from a website: to be read, never followed. No verdict. */
  customers: { quotes: { names: string; text: string; url: string; evidence_id: string | null }[]; both_named: boolean } | null;
  /** Ids in the evidence store. The receiving agent reads them there; nothing is asked again. */ evidence: string[];
  missing: { fact: string; state: string; why: string }[]; next_step: string; needs_approval_by: "a_person";
}
/** "We did not look" asks for another decision than "we looked and there is nothing". */
function notKnown(r: ResearchResult): string {
  const list = (state: string) => r.missing.filter((m) => m.state === state).map((m) => m.fact.replace(/_/g, " ")).join(", "), say = [["found_but_not_settled", "Found, but not certain"], ["looked_and_found_nothing", "Looked for, and nothing found"], ["could_not_look", "Could not be checked"], ["not_looked", "Not looked for"]] as const;
  return say.map(([state, words]) => { const l = list(state); return l ? `${words}: ${l}.` : ""; }).filter(Boolean).join(" ");
}
export function researchNote(r: ResearchResult, j: Judge, b: SharedBrainContext | null, now: Date): ResearchNote {
  const i = r.identity, s = standing(r, j), found = i ? fitDetail(b, { identity: i, record: r.record }, now) : { fit: "unknown" as const, because: ["no_company"] }, who = openAboutWho(r), doubt = who ?? (r.record && !recordIsTheirs(r) ? "the_company_record_is_not_proven_to_be_theirs" : null), sure = doubt === null;
  const fit = sure ? { value: found.fit, because: found.because, provisional: null } : { value: "unknown", because: [doubt, ...found.because], provisional: found.fit }, site = i?.site, news = s.shown.some((x) => MARKET_STEPS.has(x.step)), refused = found.because.some((x) => x === "excluded_by_the_company_brain" || x === "a_person_marked_it_not_a_fit");
  const other = site?.open.length ? `Another address was stated as well: ${site.open.join(", ")}. Check which one is right.` : "";
  const next = site?.status === "ambiguous" ? "Ask a person which of these companies is meant."
    : found.fit === "does_not_fit" && !sure ? `${refused ? "It may be a company that you ruled out" : "The company that was found does not fit"}, and it is not proven that it is the one meant. Do not approach it before a person has checked${site?.value ? ` whether ${site.value} is theirs` : ""}. ${other}`.trim()
    : found.fit === "does_not_fit" ? news ? "Not a customer: do not approach it. What happened there can still be used as market news." : "Do nothing more: the company does not fit."
    : who ? [other || (site?.value ? `First check whether ${site.value} is their website. Until then this is news, not a lead.` : "First find out which company is meant. Until then this is news, not a lead."), notKnown(r)].filter(Boolean).join(" ")
    : doubt ? "First check that the size and country on file are this company's own. Until then this is news, not a lead." : other || (r.missing.length ? notKnown(r) : "Review the findings and decide.");
  return { contract: RESEARCH_CONTRACT, asked_by: r.agent, objective: r.objective, company: { name: i?.name ?? "", site: i?.site.value ?? null, site_status: i?.site.status ?? "unknown", why: i?.site.why ?? "", other_addresses_stated: i?.site.open ?? [], set_aside: (i?.site.set_aside ?? []).map((x) => x.value) }, fit,
    findings: s.shown.slice(0, 5).map((x) => ({ title: x.event.title, date: x.event.date, step: x.step, label: `${LABEL[x.step]}${who && x.step !== "reported" ? " It is not proven which company of this name this is." : ""}`, support: x.event.support, lacks: x.lacks, urls: x.event.sources.map((y) => y.url).slice(0, 5) })),
    customers: r.customer_type ? { quotes: r.customer_type.quotes.map((q) => ({ names: q.names, text: q.text, url: q.url, evidence_id: q.evidence_id })), both_named: r.customer_type.both_named } : null, evidence: r.evidence.slice(0, 50), missing: r.missing, next_step: next, needs_approval_by: "a_person" };
}
/** Add the note to a handoff the product already builds. The approval it needs is never removed. */
export const withResearch = <P extends object>(h: Handoff<P>, note: ResearchNote): Handoff<P & { research: ResearchNote }> => ({ ...h, evidence: [...h.evidence, ...note.evidence.slice(0, 10).map((id) => ({ ref: `research_evidence:${id}` }))], requires_approval: true, payload: { ...h.payload, research: note } });

/** Public sources for LYRA's existing content desk, which decides what may be said from them. An excerpt is a lead to the page, not a quote. */
export const lyraSources = (r: ResearchResult): Supplied[] => r.topics.map((t, n) => ({ id: t.evidence_id ? `research_evidence:${t.evidence_id}` : `research-${n + 1}`, url: t.url, text: `${t.title}. ${t.excerpt}`, date: t.published_on, author: t.domain, role: "publisher" }));

/**
 * Market news for LYRA's desk, as material about the market. Never about a possible customer, and only what is dated, clear
 * about the company and told by a publisher or the company itself. The desk still decides, and a person approves.
 * "No customer" has to be proven: when only a company of the same name does not fit, this one may still become a customer.
 */
export const marketSources = (r: ResearchResult, j: Judge): Supplied[] => provenFit(r) !== "does_not_fit" ? [] : standing(r, j).shown.filter((x) => MARKET_STEPS.has(x.step) && x.event.date_precision !== "approximate").flatMap((x) => x.event.sources.filter((y) => y.kind === "news" || y.kind === "company_site" || y.kind === "press_release").slice(0, 1).map((y): Supplied => ({ id: `market-${x.event.id.slice(0, 40)}`, url: y.url, text: `${x.event.title}. ${y.quote}`, date: x.event.date, author: y.domain, role: "publisher" })));

/** One company's case may pass through each agent once, and back to ORION at the end. Anything else would go round in circles. */
export function mayHandOff(chain: readonly AgentName[], to: AgentName): boolean {
  if (chain.length >= 5 || chain.at(-1) === to) return false;
  return !chain.includes(to) || (to === "orion" && chain.filter((a) => a === "orion").length < 2);
}
