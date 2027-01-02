// DOUBT ABOUT WHO A COMPANY IS MUST NEVER REACH A RECOMMENDATION AS A FACT. Every combination of what can be open is tried
// here, and then the whole way is walked: research, LISA's signal, ORION, the handoff to ATLAS. Everything is invented.

import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessForOrion, type OrionOpportunity } from "../../../../supabase/functions/_shared/collab/lisaToOrion.ts";
import { type LinkableHandoff, resultFromSavedLead, type SavedLeadRow } from "../../../../supabase/functions/_shared/collab/atlasMissionLink.ts";
import { buildAtlasResearchHandoff } from "../../../../supabase/functions/_shared/collab/orionToAtlas.ts";
import { atlasView } from "../../../../supabase/functions/_shared/companyBrainAgentViews.ts";
import type { SharedBrainContext } from "../../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import type { AgentSignal } from "../../../../supabase/functions/_shared/lisa/weekly.ts";
import type { Observation } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { marketSources, researchNote, withFindings } from "../../../../supabase/functions/_shared/research/agents.ts";
import { type CompanyRecord, type Fit, RESEARCH_CONTRACT, type ResearchResult } from "../../../../supabase/functions/_shared/research/contract.ts";
import type { EventView } from "../../../../supabase/functions/_shared/research/events.ts";
import type { Identity, Settled } from "../../../../supabase/functions/_shared/research/identity.ts";
import { type Judge, LEAD_STEPS, MARKET_STEPS, standing } from "../../../../supabase/functions/_shared/research/standing.ts";
import { fitRule, NOW, request, setup, type World, WS } from "./world.ts";

const NAME = "Norvik Pumps", SITE = "norvikpumps.com", OTHER = "norvik-group.example", none: Settled = { value: null, status: "unknown", why: "t", open: [] };
const site = (status: Settled["status"], open: string[]): Settled => ({ value: status === "ambiguous" || status === "unknown" ? null : SITE, status, why: "t", open });
const who = (s: Settled, linkedin: Settled = none): Identity => ({ name: NAME, site: s, linkedin, country: none, legal_name: none, alternates: [], former_sites: [], other_names: [], parents: [], subsidiaries: [] });
const record = (o: Partial<CompanyRecord> = {}): CompanyRecord => ({ name: NAME, linkedin: "norvik", site: SITE, country: "US", size: { min: 51, max: 200 }, industry: "Machinery", source: "t", seen_on: "2027-01-01", ...o } as CompanyRecord);
const event = (o: Partial<EventView> = {}): EventView => ({ id: "e1", category: "expansion", title: `${NAME} opens a plant`, date: "2026-12-20", date_precision: "day", state: "current", support: "corroborated", independent_sources: 2, conflicts: [], attributes: {}, sources: [{ url: "https://dayton-news.example/a", domain: "dayton-news.example", quote: "q", published_on: "2026-12-20", kind: "news" }], ...o } as EventView);
const result = (o: Partial<ResearchResult>): ResearchResult => ({ contract: RESEARCH_CONTRACT, request_id: "r", workspace_id: WS, agent: "lisa", objective: "company_developments", stop: "answered", answered: [], missing: [], identity: who(site("verified", [])), record: record(), customer_type: null, fit: "fits", events: [event()], topics: [], interest: [], used: [], spent_usd: 0, held_usd: 0, evidence: ["ev"], left_out: {}, ...o });
const judge = (relevant: boolean, trigger: boolean): Judge => ({ relevant: () => relevant ? "you_watch_this" : null, trigger: () => trigger ? "you_named_it" : null });
const brain = (o: { companies?: string[]; facts?: unknown[] } = {}) => ({ workspace_id: WS, status: "ready", fingerprint: "b1", canonical: { target_customer: { industries: [], company_size: { min: 20, max: 500 }, geography: ["United States"] } }, recent_changes: [], decisions: [], facts: o.facts ?? [], competitors: [], exclusion_refs: [], preferences: [], needs_review: [], history: [], exclusions: { industries: [], companies: o.companies ?? [], geographies: [], keywords: [] } }) as unknown as SharedBrainContext;
const signal = (o: Partial<AgentSignal> = {}): AgentSignal => ({ id: "s1", category: "expansion", company: { name: NAME, domain: null }, what_happened: `${NAME} opens a plant`, event_date: "2026-12-20", source_url: "https://dayton-news.example/a", evidence: [{ url: "https://dayton-news.example/a", domain: "dayton-news.example" }, { url: `https://${SITE}/news`, domain: SITE }], verification: "corroborated", independent_sources: 2, contradictions: [], confidence: "high", currency: "current",
  relevance: { band: "high", reasons: ["Matches your target industry: Machinery (x)"] }, why_now: "n", why_it_matters: "m", brain_influence: [], suggested_action: "a", ...o } as unknown as AgentSignal);

/** What may be listed beside a lead. Anything else there would be a doubt. */
const HARMLESS = ["not_a_trigger_the_customer_named"];

Deno.test("every combination: no doubt about the company, its record, its fit or the event ever stands on a lead", () => {
  const sites: [Settled["status"], string[]][] = (["verified", "supported", "claimed", "ambiguous", "unknown"] as const).flatMap((s) => [[], [OTHER]].map((o) => [s, o] as [Settled["status"], string[]]));
  const records: (CompanyRecord | null)[] = [record(), record({ site: OTHER, linkedin: "norvik-group" }), record({ site: null }), null], pages: Settled[] = [none, { ...none, value: "norvik", status: "supported" }, { ...none, value: "norvik", status: "verified" }];
  let all = 0, leads = 0; const reached = new Set<string>();
  for (const [status, open] of sites) for (const rec of records) for (const li of pages) for (const fit of ["fits", "does_not_fit", "unknown"] as Fit[]) for (const support of ["corroborated", "self_reported", "single_source", "provider_structured", "contradicted"] as EventView["support"][])
    for (const state of ["current", "planned", "undated", "disputed", "outdated", "cancelled"] as EventView["state"][]) for (const relevant of [true, false]) for (const trigger of [true, false]) {
      all++; const r = result({ identity: who(site(status, open), li), record: rec, fit, events: [event({ support, state })] }), { shown } = standing(r, judge(relevant, trigger)), x = shown[0], say = JSON.stringify([status, open, rec?.site, li.status, fit, support, state, relevant, trigger, x]);
      if (!x) { assert(state === "outdated" || state === "cancelled", say); continue; } reached.add(x.step);
      const tied = rec !== null && ((rec.site === SITE) || (li.status === "verified" && rec.linkedin === "norvik"));
      if (LEAD_STEPS.has(x.step)) { leads++; assert(status === "verified" && tied && fit === "fits" && relevant && (support === "corroborated" || support === "self_reported") && (state === "current" || state === "planned"), say); assert(x.lacks.every((l) => HARMLESS.includes(l)), say); }
      // The reverse too: what is kept from being a lead always says why, and an unproven company always says that.
      else assert(x.lacks.length > 0, say);
      if (status !== "verified") assert(x.lacks.some((l) => ["it_is_not_clear_which_company_this_is", "another_company_may_be_meant", "the_company_is_not_proven_to_be_the_one_meant"].includes(l)), say);
      if (status === "verified" && tied && fit === "fits" && relevant && support === "corroborated" && state === "current") assert(LEAD_STEPS.has(x.step), `a proven case must still be a lead: ${say}`);
    }
  assert(all > 20_000 && leads > 0, `${all}, ${leads}`); same([...reached].sort(), ["buying_intent_evidence", "company_development", "qualified_opportunity", "relevant_development", "reported"]);
});

Deno.test("the note: an unproven company is never called fitting, and the first step is to find out who it is", () => {
  const b = brain(), note = (o: Partial<ResearchResult>, x = b) => researchNote(result(o), judge(true, true), x, NOW), open = { identity: who(site("supported", [])) };
  const n = note(open); same([n.fit, n.company.site_status, n.findings[0].step], [{ value: "unknown", because: ["the_company_is_not_proven_to_be_the_one_meant"], provisional: "fits" }, "supported", "relevant_development"]);
  same(n.next_step, `First check whether ${SITE} is their website. Until then this is news, not a lead.`); assert(n.findings[0].label.includes("not proven which company"));
  same(note({}).fit, { value: "fits", because: [], provisional: null }); assert(!note({}).findings[0].label.includes("not proven"));
  // Proven, and the size on file belongs to somebody else's record.
  const theirs = note({ record: record({ site: OTHER, linkedin: "norvik-group" }) }); same([theirs.fit.value, theirs.fit.because[0], theirs.findings[0].lacks], ["unknown", "the_company_record_is_not_proven_to_be_theirs", ["the_company_record_is_not_proven_to_be_theirs"]]); assert(theirs.next_step.startsWith("First check that the size and country"));
  const big = { record: record({ size: { min: 5001, max: null } }), fit: "does_not_fit" as const }, no = note({ ...big, ...open }); same([no.fit.value, no.fit.provisional], ["unknown", "does_not_fit"]); assert(no.next_step.startsWith("The company that was found does not fit") && no.next_step.includes("Do not approach it before a person has checked")); assert(note(big).next_step.startsWith("Not a customer"));
  assert(note(open, brain({ companies: [SITE] })).next_step.startsWith("It may be a company that you ruled out")); assert(note({ identity: who(none), record: null, fit: "unknown" }).next_step.startsWith("First find out which company"));
  // Material for a public text only when it is proven that this very company is no customer.
  same([marketSources(result({ ...big, ...open }), judge(true, true)).length, marketSources(result(big), judge(true, true)).length, marketSources(result({ ...big, record: record({ size: { min: 5001, max: null }, site: OTHER }) }), judge(true, true)).length], [0, 1, 0]);
});

const way = (o: Partial<ResearchResult>, s = signal(), b = brain()): { signal: AgentSignal; orion: OrionOpportunity; atlas: ReturnType<typeof buildAtlasResearchHandoff> | null } => {
  const x = withFindings(s, result(o)), orion = assessForOrion(x, b, NOW); return { signal: x, orion, atlas: orion.recommended.some((r) => r.kind === "atlas_research") ? buildAtlasResearchHandoff(WS, orion, atlasView(b, NOW)) : null };
};
Deno.test("a wrong but well supported address never names the company to ORION or ATLAS", () => {
  for (const identity of [who(site("supported", [])), who(site("supported", [OTHER])), who(site("claimed", [])), who(site("ambiguous", [SITE, OTHER]))]) {
    const x = way({ identity }), say = identity.site.status; same([x.signal.company.domain, x.signal.research!.which_company, x.orion.company.domain, x.orion.which_company], [null, "open", null, "open"], say); assert(x.signal.research!.other_addresses.includes(SITE));
    // One article sits on an address that spells the name. Without research ORION takes that as theirs; after research it does not.
    same([x.atlas!.company!.domain, x.atlas!.payload.company, x.atlas!.payload.prefilled_mission.company_domain], [null, { name: NAME, domain: null, domain_verified: false }, null], say);
    const { research: _r, ...words } = x.atlas!.payload as unknown as Record<string, unknown>; assert(!JSON.stringify([words, x.atlas!.reason, x.orion.recommended, x.orion.inferred_opportunity]).includes(SITE), "no address is passed on as if it were theirs");
    assert(x.atlas!.payload.prefilled_mission.query.includes("not proven which company of this name is meant") && x.orion.recommended[0].action.startsWith("Find out which company"));
  }
  // Research found nothing about this event, so the signal keeps its own sources. One of them still sits on the lookalike address.
  const silent = way({ identity: who(site("supported", [])), events: [] }); assert(silent.signal.evidence.some((x) => x.domain === SITE)); same([silent.orion.company.domain, silent.atlas!.payload.company.domain_verified], [null, false]);
  const sure = way({}); same([sure.orion.company.domain, sure.atlas!.payload.company.domain_verified, sure.orion.recommended[0].action], [SITE, true, `Research ${NAME} as a potential customer.`]); assert(!sure.atlas!.payload.prefilled_mission.query.includes("not proven"));
  // No research: everything as before.
  const plain = assessForOrion(signal(), brain(), NOW); same([plain.company.domain, "which_company" in plain], [SITE, false]);
});
Deno.test("an unproven address still holds back: exclusions and a person's no are not lost with it", () => {
  for (const [identity, hit] of [[who(site("supported", [])), SITE], [who(site("supported", [OTHER])), OTHER], [who(site("ambiguous", [SITE, OTHER])), OTHER]] as const) {
    const out = way({ identity }, signal(), brain({ companies: [hit] })); same([out.orion.trusted, out.orion.blocked, out.orion.recommended, out.atlas], [false, "excluded_by_brain", [], null], hit); assert(out.orion.blocked_detail!.includes("may be the company at"));
    same(way({ identity }, signal(), brain({ facts: [{ category: "account_fit", value: { domain: hit, fit: "not_a_fit", reason: "too small" } }] })).orion.blocked, "not_a_fit_per_brain");
  }
  // The address LISA had is not forgotten when research cannot prove any. And another address of a proven company counts as well.
  same(way({ identity: who(none), events: [] }, signal({ company: { name: NAME, domain: "granite.example" } }), brain({ companies: ["granite.example"] })).orion.blocked, "excluded_by_brain");
  same(way({ identity: { ...who(site("verified", [])), former_sites: ["old-norvik.example"] } }, signal(), brain({ companies: ["old-norvik.example"] })).orion.blocked, "excluded_by_brain");
  assert(way({ identity: who(site("verified", [OTHER])) }, signal(), brain({ companies: [OTHER] })).orion.trusted, "what proof has ruled out does not hold anybody back");
});
Deno.test("ORION does not offer a company as a customer that is proven not to fit, and does not decide that from a guess", () => {
  const no = { fit: "does_not_fit" as const, record: record({ size: { min: 5001, max: null } }) }, sure = way(no), guess = way({ ...no, identity: who(site("supported", [])) });
  same([sure.orion.trusted, sure.orion.recommended.map((r) => r.kind), sure.atlas, sure.signal.research!.fit], [true, ["orion_review"], null, "does_not_fit"]); assert(sure.orion.recommended[0].action.startsWith("Use it as market news only"));
  same([guess.signal.research!.fit, guess.atlas !== null], ["unknown", true]);
  // Also when the LinkedIn page and its record are proven and only the website is open, and when an exclusion struck without any record.
  const page: Settled = { ...none, value: "norvik", status: "verified" }, half = { identity: who(site("supported", []), page) }; same([way({ ...half, ...no }).signal.research!.fit, way(half).signal.research!.fit], ["unknown", "unknown"]);
  same([way({ ...half, record: null, fit: "does_not_fit" }).signal.research!.fit, way({ record: null, fit: "does_not_fit" }).signal.research!.fit], ["unknown", "does_not_fit"]);
});
Deno.test("\"announced by the company itself\" is only said about a proven company", () => {
  const e = [event({ support: "self_reported", independent_sources: 0 })], own = way({ events: e }).orion.confirmed_event, open = way({ events: e, identity: who(site("supported", [])) }).orion.confirmed_event;
  assert(own.includes("announced by the company itself")); assert(!open.includes("by the company itself") && open.includes("not proven which company"));
});

Deno.test("a lead saved for another company is never this handoff's result", () => {
  const h = (domain: string | null, name: string | null = NAME): LinkableHandoff => ({ id: "h", kind: "atlas_research", status: "approved", signal_ids: ["s1"], company: { name, domain }, decided_at: "2027-01-02T00:00:00Z", payload: {} });
  const lead = (id: string, name: string | null, domain: string | null, at = "2027-01-03T00:00:00Z"): SavedLeadRow => ({ id, status: "rejected", reason: null, created_at: at, account_id: "a", accounts: { name, domain } });
  same(resultFromSavedLead(h(null), [lead("x", "Halden Valves", "halden.example")]), null, "no address is known, so the name has to be the same");
  same(resultFromSavedLead(h(null), [lead("x", "Halden Valves", "halden.example"), lead("y", "Norvik Pumps, Inc.", SITE)])?.lead_candidate_id, "y");
  same(resultFromSavedLead(h(null), [lead("y", NAME, SITE), lead("z", NAME, OTHER)]), null, "two companies of this name: a person decides"); same(resultFromSavedLead(h(null, null), [lead("x", null, null)]), null);
  same(resultFromSavedLead(h(SITE), [lead("z", NAME, OTHER), lead("y", "Anything", `www.${SITE}`)])?.lead_candidate_id, "y"); same(resultFromSavedLead(h(null), [lead("y", NAME, SITE, "2027-01-01T00:00:00Z")]), null);
});

// ── inside one run ───────────────────────────────────────────────────────────────────────────

const COMPANY = { kind: "company", name: NAME } as const, story = (domain: string, text = `${NAME} opened a new manufacturing plant in Columbus, Ohio.`) => ({ url: `https://${domain}/a`, title: `${NAME} opens new manufacturing plant in Columbus, Ohio`, text, date: "2026-12-20" });
const norvik = { name: NAME, slug: "norvik", site: SITE, hq: ["Dayton", "United States"] as [string, string], people: [51, 200] as [number, number], industry: "Machinery" };
Deno.test("one record, one source, a page that fits it: shown as news with both reasons, and never as a lead", async () => {
  // The case that was found on 2027-01-01: everything agrees with the one record, and nobody said which company was meant.
  const w: World = { records: [norvik], pages: { [SITE]: { title: NAME, site: NAME, text: `${NAME}, Dayton, OH 45402`, links: ["https://www.linkedin.com/company/norvik"] } }, news: () => [story("dayton-news.example")] };
  const ask = (place?: string) => setup(w, { sources: ["firecrawl/company_page", "firecrawl/company_news", "apify/company_record"] }).run(request("company_developments", { ...COMPANY, ...(place ? { place } : {}) }, { scope: "market" }), { fit: fitRule });
  const r = await ask(); same([r.identity!.site.status, r.fit, standing(r, judge(true, true)).shown.map((x) => [x.step, x.lacks])], ["supported", "fits", [["relevant_development", ["the_company_is_not_proven_to_be_the_one_meant", "only_one_source"]]]]);
  // Somebody says where the company sits, and its page says the same: proven. Then only the second source is missing.
  const p = await ask("Dayton, Ohio"); same([p.identity!.site.status, standing(p, judge(true, true)).shown.map((x) => [x.step, x.lacks])], ["verified", [["relevant_development", ["only_one_source"]]]]);
});
Deno.test("news on an address that is only probably theirs is neither the company's own word nor an independent voice", async () => {
  const told = (source_domain: string, source_type: Observation["source_type"]): Observation => ({ category: "expansion", company_name: NAME, company_domain: null, title: `${NAME} opens new plant`, description: source_domain.repeat(9), attributes: { expansion_kind: "new_site", location: "Columbus, Ohio" }, event_date: "2026-12-20", date_precision: "day", source_url: `https://${source_domain}/a`, source_domain, source_type, excerpt: source_domain.repeat(8), negation: null } as unknown as Observation);
  const brand = "acmeflow.example", w = (text: string): World => ({ records: [{ ...norvik, site: brand }], pages: { [brand]: { title: "Acmeflow", site: NAME, text, links: ["https://www.linkedin.com/company/norvik"] } } });
  const run = async (rows: Observation[], place?: string) => (await setup(w(`${NAME}, Dayton, OH 45402`), { sources: ["firecrawl/company_page", "apify/company_record"] }).run(request("company_developments", { ...COMPANY, ...(place ? { place } : {}) }, { scope: "market" }), { fit: fitRule, observations: rows })).events[0];
  const one = await run([told(brand, "news")]), two = await run([told(brand, "news"), told("dayton-news.example", "news")]), proof = await run([told(brand, "news")], "Dayton, Ohio");
  same([[one.support, one.independent_sources], [two.support, two.independent_sources], [proof.support, proof.independent_sources]], [["single_source", 0], ["single_source", 1], ["self_reported", 0]]);
});
Deno.test("a guess at the address never turns another address with the company's name into independent press", async () => {
  // The record names one address, and the news sits on another one that spells the name. Taken as known, the first would make the second a stranger.
  const brand = "acmeflow.example", w: World = { records: [{ ...norvik, site: brand }], news: () => [story("norvikpumps.example")] };
  const r = await setup(w, { sources: ["firecrawl/company_page", "firecrawl/company_news", "apify/company_record"] }).run(request("company_developments", COMPANY, { scope: "market" }), { fit: fitRule });
  same([r.events[0].independent_sources, r.identity!.site.status === "verified", [r.identity!.site.value, ...r.identity!.site.open].includes("norvikpumps.example")], [0, false, true]);
  assert(standing(r, judge(true, true)).shown.every((x) => !LEAD_STEPS.has(x.step)));
});
Deno.test("size and country are never taken from a record that names another website than the one settled on", async () => {
  // The record is of a namesake. The page that proves the company is another one, and no record of it is on file.
  const w: World = { records: [{ ...norvik, site: OTHER, slug: "norvik-group" }], pages: { [SITE]: { title: NAME, site: NAME, text: `${NAME}, Dayton, OH 45402` }, [OTHER]: { title: NAME, site: NAME, text: `${NAME}, Tampa, FL` } } };
  const claims = [{ field: "official_site" as const, value: SITE, status: "verified" as const, basis: "person" as const, why: "t", provider: "workspace", source_url: null, seen_on: "2027-01-01" }];
  const t = setup(w, { sources: ["firecrawl/company_page", "apify/company_record"] }), before = await t.run(request("qualify_company", COMPANY), { fit: fitRule }); same([before.identity!.site.value, before.fit], [OTHER, "fits"]);
  const after = await t.run(request("qualify_company", COMPANY, { agent: "atlas" }), { fit: fitRule, claims }); same([after.identity!.site.value, after.record, after.fit], [SITE, null, "unknown"]);
});
Deno.test("nothing is stored under a LinkedIn page that nobody proved", async () => {
  const w: World = { records: [norvik], news: () => [story("dayton-news.example")], pages: { [SITE]: { title: NAME, site: NAME, text: `${NAME}, Dayton, OH 45402`, links: ["https://www.linkedin.com/company/norvik"] } } }, sources = ["firecrawl/company_page", "firecrawl/company_news", "apify/company_record"];
  const open = setup(w, { sources }); await open.run(request("company_developments", COMPANY, { scope: "market" }), { fit: fitRule }); assert(open.store.rows.length > 3 && open.store.rows.every((a) => a.subjects.every((s) => s.startsWith("name:"))));
  // Given by a person and found on the page: proven, and then it is a key.
  const sure = setup(w, { sources }); await sure.run(request("company_developments", { ...COMPANY, linkedin: "https://www.linkedin.com/company/norvik" }, { scope: "market" }), { fit: fitRule }); assert(sure.store.rows.some((a) => a.subjects.includes("linkedin:norvik")));
});
Deno.test("the market steps and the lead steps are told apart everywhere", () => { for (const s of LEAD_STEPS) assert(MARKET_STEPS.has(s)); same([...LEAD_STEPS], ["qualified_opportunity", "buying_intent_evidence"]); });
