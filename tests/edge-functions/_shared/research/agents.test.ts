// What a finding is worth, what the Brain says, and how the agents hand work to each other. Everything is invented.

import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SharedBrainContext } from "../../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import type { AgentSignal } from "../../../../supabase/functions/_shared/lisa/weekly.ts";
import { addressesIn, marketSources, atlasRequest, eventOf, lisaRequest, lyraRequest, mayHandOff, observationsOf, orionRequest, researchNote, seatOf, withFindings, withResearch } from "../../../../supabase/functions/_shared/research/agents.ts";
import { brainLimits, fitDetail } from "../../../../supabase/functions/_shared/research/brain.ts";
import { type CompanyRecord, requestProblem, type ResearchResult } from "../../../../supabase/functions/_shared/research/contract.ts";
import type { EventView } from "../../../../supabase/functions/_shared/research/events.ts";
import { claim, settleIdentity } from "../../../../supabase/functions/_shared/research/identity.ts";
import { type Judge, standing } from "../../../../supabase/functions/_shared/research/standing.ts";
import { ALL_SOURCES, NOW, request, setup, WS } from "./world.ts";

const brain = (o: { min?: number | null; max?: number | null; geography?: string[]; industries?: string[]; exclusions?: Partial<SharedBrainContext["exclusions"]>; facts?: unknown[] } = {}) => ({
  workspace_id: WS, status: "ready", fingerprint: "b1", canonical: { target_customer: { industries: o.industries ?? [], company_size: { min: o.min ?? null, max: o.max ?? null }, geography: o.geography ?? [] } }, recent_changes: [], decisions: [], facts: o.facts ?? [], competitors: [], exclusion_refs: [],
  exclusions: { industries: [], companies: [], geographies: [], keywords: [], ...o.exclusions },
}) as unknown as SharedBrainContext;
const rec = (o: Partial<CompanyRecord> = {}): CompanyRecord => ({ name: "Norvik Pumps", linkedin: "norvik", site: "norvikpumps.com", country: "US", size: { min: 51, max: 200 }, industry: "Machinery Manufacturing", source: "t", seen_on: "2027-01-01", ...o } as CompanyRecord);
const id = (basis: "own_site" | "named_record" | null = "own_site") => settleIdentity("Norvik Pumps", basis ? [claim({ field: "official_site", value: "norvikpumps.com", basis, why: "t", provider: "x", seen_on: "2027-01-01" })!] : []);
const fit = (b: SharedBrainContext | null, r: CompanyRecord | null) => fitDetail(b, { identity: id(), record: r }, NOW);
const event = (o: Partial<EventView> = {}): EventView => ({ id: "e1", category: "expansion", title: "Norvik Pumps to open a plant", date: "2026-12-20", state: "current", support: "corroborated", independent_sources: 2, conflicts: [], attributes: {}, sources: [{ url: "https://dayton-news.example/a", domain: "dayton-news.example" }], ...o } as EventView);
const result = (o: Partial<ResearchResult> = {}): ResearchResult => ({ contract: "shared-research-3", request_id: "r", workspace_id: WS, agent: "lisa", objective: "company_developments", stop: "answered", answered: [], missing: [], identity: id(), record: rec(), customer_type: null, fit: "fits", events: [event()], topics: [], interest: [], used: [], spent_usd: 0, held_usd: 0, evidence: ["ev-1", "ev-2"], left_out: {}, ...o });
const judge: Judge = { relevant: (e) => e.category === "expansion" ? "you_watch_expansions" : null, trigger: (e) => e.category === "expansion" ? "a_new_plant_is_a_trigger_you_named" : null };
const step = (o: Partial<ResearchResult>, j = judge) => { const s = standing(result(o), j).shown[0]; return [s.step, s.lacks]; };
const signal = (o: Partial<AgentSignal> = {}): AgentSignal => ({ id: "s1", category: "expansion", company: { name: "Norvik Pumps", domain: "someone-else.example" }, what_happened: "Norvik Pumps opens a plant", source_url: "https://dayton-news.example/a", evidence: [{ url: "https://dayton-news.example/a", domain: "dayton-news.example" }], verification: "single_source", independent_sources: 1, contradictions: [], confidence: "low", currency: "current", ...o } as unknown as AgentSignal);

Deno.test("fit: every stated requirement must be known and met; what is missing is never a fit", () => {
  const b = brain({ min: 50, max: 500, geography: ["United States"], industries: ["manufacturing"] });
  same(fit(b, rec()), { fit: "fits", because: [] });
  same(fit(b, rec({ size: null })), { fit: "unknown", because: ["size_not_known"] });
  same(fit(b, rec({ country: null })), { fit: "unknown", because: ["country_not_known"] });
  same(fit(b, rec({ industry: null })), { fit: "unknown", because: ["industry_not_known"] });
  same(fit(b, null).because, ["size_not_known", "country_not_known", "industry_not_known"]);
  same(fit(null, rec()), { fit: "unknown", because: ["no_company_brain"] });
  same(fit(b, rec({ size: { min: 201, max: 1000 } })), { fit: "unknown", because: ["size_only_partly_inside"] }); // could be 300, could be 900
  same(fit(b, rec({ size: { min: 501, max: null } })), { fit: "does_not_fit", because: ["size_outside_the_ideal_customer"] });
  same(fit(b, rec({ size: { min: 2, max: 10 } })).fit, "does_not_fit");
  same(fit(b, rec({ country: "DE" })), { fit: "does_not_fit", because: ["country_outside_the_ideal_customer"] });
  same(fit(brain({ geography: ["Nordics"] }), rec({ country: "DE" })), { fit: "unknown", because: ["place_not_compared"] }); // a region is not guessed
  same(fit(b, rec({ industry: "Industrial Equipment" })), { fit: "unknown", because: ["industry_label_does_not_match"] });
});

Deno.test("fit: exclusions and a person's decision come before everything", () => {
  for (const exclusions of [{ companies: ["Norvik Pumps"] }, { companies: ["norvikpumps.com"] }, { industries: ["manufacturing"] }, { geographies: ["United States"] }]) same(fit(brain({ exclusions }), rec()), { fit: "does_not_fit", because: ["excluded_by_the_company_brain"] }, JSON.stringify(exclusions));
  for (const value of [{ fit: "not_a_fit", domain: "norvikpumps.com" }, { fit: "not_a_fit", name: "Norvik Pumps, Inc." }]) same(fit(brain({ facts: [{ category: "account_fit", value }] }), rec()).because, ["a_person_marked_it_not_a_fit"]);
  same(fit(brain({ min: 50, max: 500, facts: [{ category: "account_fit", value: { fit: "not_a_fit", name: "Norvik Valves" } }, { category: "account_fit", value: null }] }), rec()).fit, "fits");
  same(fit(brain(), rec()), { fit: "unknown", because: ["the_company_brain_names_no_requirement"] }); // a Brain that asks for nothing does not make everybody a customer
  same(brainLimits(brain({ exclusions: { companies: ["Acme", "acme.com", " "] } })), { fingerprint: "b1", excluded_companies: ["Acme"], excluded_sites: ["acme.com"] });
});

Deno.test("a real event is not a good customer, and a good customer is not one that wants to buy", () => {
  same(step({}), ["buying_intent_evidence", []]);
  same(step({ events: [event({ category: "funding" })] }), ["company_development", ["nothing_in_the_company_brain_asks_for_this"]]);
  same(step({ fit: "unknown" }), ["relevant_development", ["not_known_to_fit"]]);
  same(step({ fit: "does_not_fit" }), ["relevant_development", ["does_not_fit"]]);
  same(step({ identity: id(null) }), ["reported", ["it_is_not_clear_which_company_this_is"]]);
  // A well supported guess about who it is, or one source alone: news, whatever else speaks for it. Every reason is named.
  same(step({ identity: id("named_record") }), ["relevant_development", ["the_company_is_not_proven_to_be_the_one_meant"]]);
  same(step({ events: [event({ support: "single_source", independent_sources: 1 })] }), ["relevant_development", ["only_one_source"]]);
  same(step({ events: [event({ support: "provider_structured" } as Partial<EventView>)] }), ["relevant_development", ["only_one_source"]]);
  same(step({ identity: id("named_record"), fit: "unknown", events: [event({ support: "single_source", independent_sources: 1 })] }), ["relevant_development", ["the_company_is_not_proven_to_be_the_one_meant", "not_known_to_fit", "only_one_source"]]);
  // A plan is said to be a plan. Whether that is a trigger is the customer's rule, not this file's.
  for (const o of [{ state: "planned" }, { attributes: { stage: "announced" } }] as Partial<EventView>[]) assert(standing(result({ events: [event(o)] }), judge).shown[0].because.includes("announced_not_known_to_be_done"));
  same(step({ events: [event({ state: "planned" })] }, { ...judge, trigger: (e) => e.state === "planned" ? null : "done" }), ["qualified_opportunity", ["not_a_trigger_the_customer_named"]]);
  same(step({}, { ...judge, trigger: () => null }), ["qualified_opportunity", ["not_a_trigger_the_customer_named"]]);
  for (const state of ["cancelled", "outdated"] as const) same(standing(result({ events: [event({ state })] }), judge), { shown: [], left_out: [{ id: "e1", why: state }] });
  // A source says it, and something basic is open. It is shown with the reason, on the lowest step, however good the company is.
  same(step({ events: [event({ state: "undated", date: null })] }), ["reported", ["no_source_gives_a_day"]]); same(step({ events: [event({ state: "undated", date_precision: "approximate" })] }), ["reported", ["only_a_rough_date_that_may_be_too_old"]]);
  same(step({ events: [event({ state: "disputed" })] }), ["reported", ["the_sources_contradict_each_other"]]);
  // Another address for this name was stated by somebody, and nothing ruled it out: news, not a lead.
  const two = settleIdentity("Norvik Pumps", [["norvikpumps.com", "named_record", "a"], ["norvik-shop.com", "provider", "b"]].map(([value, basis, provider]) => claim({ field: "official_site", value, basis: basis as "provider", why: "t", provider, seen_on: "2027-01-01" })!));
  same([two.site.status, step({ identity: two })], ["supported", ["relevant_development", ["another_company_may_be_meant"]]]);
});

Deno.test("the seat of a company is taken only from a sentence about the company, never from the place of the event", () => {
  const at = (...t: string[]) => seatOf("Norvik Pumps", t.map((description) => ({ title: "", description, excerpt: "" })));
  same(at("Dayton-based Norvik Pumps will open a plant in Columbus, Ohio."), "Dayton");
  same(at("Norvik Pumps, a maker of valves based in Dayton, Ohio, will open a plant in Columbus."), "Dayton, Ohio");
  same(at("San Jose-based pump maker Norvik Pumps grows."), "San Jose");
  same(at("Norvik Pumps will open a plant in Columbus, Ohio."), null);
  same(at("Tampa-based Norvik Pumpset grows.", "Rival Halden, based in Tampa, sued Norvik."), null);
  same(at("Dayton-based Norvik Pumps grows.", "Norvik Pumps, based in Tampa, Florida, grows."), null);
  same(seatOf("A+ (Pumps", [{ title: "Dayton-based A+ (Pumps grows", description: "x".repeat(100_000), excerpt: "" }]), "Dayton"); // a name is text, not a pattern
});

Deno.test("each agent asks only for what it needs, within one contract", () => {
  const c = { workspace_id: WS, brain: brain(), now: NOW, limits: { usd: 0.05, seconds: 60, steps: 6 }, allowed: [...ALL_SOURCES] }, o = { company: { name: "Norvik Pumps" }, signal_id: "s1", category: "expansion" } as Parameters<typeof orionRequest>[0];
  const lisa = lisaRequest(signal(), [], c), atlas = atlasRequest({ id: "a1", name: "Norvik Pumps" }, c), orion = orionRequest(o, c), lyra = lyraRequest(["pump upkeep"], c);
  for (const r of [lisa, atlas, orion, lyra]) { same(requestProblem(r), null, r.agent); assert(!r.need.includes("openings"), r.agent); }
  assert(lisa.subject.kind === "company" && !lisa.subject.site, "a website nobody checked is not handed on as proven");
  same([lyra.need, lyra.subject.kind, atlas.only_if_fit, orion.objective], [["topic_sources", "search_interest"], "topic", true, "corroborate_event"]);
});

Deno.test("a finding can lower a signal as well as raise it, and its unchecked website is dropped", () => {
  const s = signal(), up = withFindings(s, result()); same([up.verification, up.independent_sources, up.confidence, up.currency, up.company.domain], ["corroborated", 2, "high", "current", "norvikpumps.com"]);
  same(withFindings(s, result({ events: [event({ state: "cancelled" })] })).currency, "retracted"); same(withFindings(s, result({ events: [event({ state: "disputed" })] })).currency, "contradicted"); same(withFindings(s, result({ events: [event({ state: "outdated" })] })).currency, "stale");
  const none = withFindings(s, result({ events: [], identity: id(null) })); same([none.verification, none.company.domain], ["single_source", null]);
  same(eventOf(s, result({ events: [event({ sources: [{ url: "https://other.example/b", domain: "other.example" }] } as Partial<EventView>)] })), null); // another event of the same company is not this one
  same(s.company.domain, "someone-else.example"); // the signal itself is not changed
});

Deno.test("LISA's stored sources are used as they were judged, and the company's own address comes with them", () => {
  const row = { normalized_value: { lisa: { category: "expansion", title: "Plant", event_date: "2026-12-01", company: { name: "Norvik Pumps", domain: null } } } } as unknown as Parameters<typeof observationsOf>[0], src = (domain: string, source_type: string) => ({ url: `https://${domain}/a`, domain, source_type, excerpt: `Told by ${domain}`, negation: null, attributes: { stage: "announced" } });
  const o = observationsOf(row, [src("norvik.example", "company_site"), src("news.example", "news")]); same(o.map((x) => [x.source_type, x.event_date, x.company_name]), [["company_site", "2026-12-01", "Norvik Pumps"], ["news", "2026-12-01", "Norvik Pumps"]]);
  same(addressesIn(o).map((c) => [c.value, c.status, c.why]), [["norvik.example", "supported", "its_own_announcement"]]); same(observationsOf({ normalized_value: null } as unknown as Parameters<typeof observationsOf>[0], [src("x.example", "news")]), []);
});

Deno.test("a handoff carries the evidence, says what is missing, and always waits for a person", () => {
  const b = brain({ min: 50, max: 500 }), n = researchNote(result({ missing: [{ fact: "corroboration", state: "looked_and_found_nothing", why: "asked_and_not_found" }, { fact: "size", state: "not_looked", why: "over_the_limit" }] }), judge, b, NOW);
  same([n.needs_approval_by, n.company.site, n.company.site_status, n.fit, n.evidence, n.findings[0].step], ["a_person", "norvikpumps.com", "verified", { value: "fits", because: [], provisional: null }, ["ev-1", "ev-2"], "buying_intent_evidence"]); same(n.next_step, "Looked for, and nothing found: corroboration. Not looked for: size.");
  const two = settleIdentity("Norvik Pumps", ["a-norvik.com", "b-norvik.com"].map((value) => claim({ field: "official_site", value, basis: "named_record", why: "t", provider: "x", seen_on: "2027-01-01" })!)), m = researchNote(result({ identity: two, record: null, fit: "unknown" }), judge, b, NOW);
  same([m.company.site, m.company.other_addresses_stated, m.fit.value], [null, ["a-norvik.com", "b-norvik.com"], "unknown"]); assert(m.next_step.startsWith("Ask a person"));
  same([m.findings[0].step, m.findings[0].label.startsWith("Reported, not confirmed")], ["reported", true]);
  const big = { record: rec({ size: { min: 5001, max: null } }), fit: "does_not_fit" as const }; assert(researchNote(result({ ...big, events: [] }), judge, b, NOW).next_step.startsWith("Do nothing")); assert(researchNote(result(big), judge, b, NOW).next_step.startsWith("Not a customer: do not approach"));
  const h = withResearch({ evidence: [{ ref: "signal_events:s1" }], requires_approval: false, payload: { a: 1 } } as unknown as Parameters<typeof withResearch>[0], n); same([h.requires_approval, h.evidence.length, (h.payload as unknown as { a: number }).a], [true, 3, 1]);
});

Deno.test("work never goes round in circles", () => {
  assert(mayHandOff(["lisa"], "orion") && mayHandOff(["lisa", "orion"], "atlas") && mayHandOff(["lisa", "orion", "atlas"], "orion"));
  for (const [chain, to] of [[["lisa"], "lisa"], [["lisa", "orion"], "lisa"], [["lisa", "orion", "atlas", "orion"], "atlas"], [["orion", "atlas", "orion", "lyra"], "orion"], [["lisa", "orion", "atlas", "orion", "lyra"], "orion"]] as const) same(mayHandOff(chain, to), false, `${chain} > ${to}`);
});

Deno.test("end to end: LISA finds, ATLAS qualifies from the same evidence for nothing, ORION sees what is missing", async () => {
  const b = brain({ min: 50, max: 500, geography: ["United States"], industries: ["manufacturing"] }), c = { workspace_id: WS, brain: b, now: NOW, limits: { usd: 0.1, seconds: 60, steps: 8 }, allowed: ALL_SOURCES.filter((x) => !x.startsWith("alexandria/")) };
  const t = setup({ records: [{ name: "Norvik Pumps Inc", slug: "norvik", site: "norvikpumps.com", hq: ["Dayton", "United States"], people: [51, 200], industry: "Machinery Manufacturing" }], pages: { "norvikpumps.com": { site: "Norvik Pumps", title: "Norvik Pumps", text: "Norvik Pumps Inc, Dayton, OH 45402", links: ["https://www.linkedin.com/company/norvik"] } },
    news: () => [{ url: "https://dayton-news.example/a", title: "Norvik Pumps to open new manufacturing plant in Columbus, Ohio", text: "Dayton-based Norvik Pumps announced it will open a new manufacturing plant in Columbus, Ohio, adding 80 jobs.", date: "2026-12-20" }] }, { sources: c.allowed });
  const rule = (i: Parameters<typeof fitDetail>[1]) => fitDetail(b, i, NOW).fit, rows = [{ title: "", description: "Dayton-based Norvik Pumps announced it will open a new plant in Columbus, Ohio.", excerpt: "", attributes: {} }] as unknown as Parameters<typeof lisaRequest>[1];
  const lisa = await t.run(lisaRequest(signal(), rows, c), { fit: rule }), sent = t.sent.length, atlas = await t.run(atlasRequest({ id: "a1", name: "Norvik Pumps", place: "Dayton" }, c), { fit: rule });
  same([lisa.identity!.site.status, lisa.fit, lisa.events.length, atlas.fit, atlas.spent_usd, t.sent.length], ["verified", "fits", 1, "fits", 0, sent]);
  const note = researchNote(lisa, judge, b, NOW); same([note.findings[0].step, note.findings[0].lacks, note.missing.map((m) => m.fact)], ["relevant_development", ["only_one_source"], ["corroboration"]]);
  assert(request("qualify_company", { kind: "company", name: "x y" }));
});
