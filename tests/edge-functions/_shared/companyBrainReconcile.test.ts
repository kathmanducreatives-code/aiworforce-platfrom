// Facts, conflicts and sources. Everything here is made up; nothing is fetched.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extractFromPages } from "../../../supabase/functions/_shared/companyBrainResearch/companyWebsite.ts";
import { normalizeCompanyLinkedIn } from "../../../supabase/functions/_shared/companyBrainResearch/companyLinkedIn.ts";
import { brandOf, reconcileResearch } from "../../../supabase/functions/_shared/companyBrainResearch/companyBrainReconcile.ts";
import { audienceIn } from "../../../supabase/functions/_shared/companyBrainResearch/sourceStatements.ts";
import { buildDraftPrompt, mapDraftToV2 } from "../../../supabase/functions/_shared/companyBrainResearch/generateBrainDraft.ts";
import { fieldSourceOf, resolveFieldSources, withFieldSources, withoutClientFieldSources } from "../../../supabase/functions/_shared/companyBrainFieldSources.ts";
import { planBrainUpdate } from "../../../supabase/functions/_shared/companyBrainUpdate.ts";

const S = "https://fieldnote.example";
const pages = [
  { url: S, title: "Fieldnote | Maintenance scheduling", description: "Maintenance scheduling software for property managers.", markdown: "Plan, assign and prove every maintenance visit in one place." },
  { url: `${S}/features`, title: "Features", markdown: "Schedule visits, collect photo proof and never miss a compliance date. Fieldnote integrates with Xero and Google Calendar." },
  { url: `${S}/pricing`, title: "Pricing", markdown: "From £49 per month, per site." },
  { url: `${S}/customers`, title: "Customers", markdown: "Northgate Homes cut missed visits by 38% in one quarter." },
  { url: `${S}/about`, title: "About", markdown: "We are based in Leeds, UK. Fieldnote was founded in 2019." },
];
const site = (p = pages) => ({ run_id: "w1", research: extractFromPages(p, { websiteUrl: S }) });
const row = (over = {}) => ({
  name: "Fieldnote", linkedinUrl: "https://www.linkedin.com/company/fieldnote", website: S,
  description: "We help facilities teams in schools stay on top of maintenance.", employeeCount: 48, employeeCountRange: { start: 11, end: 50 },
  industries: [{ name: "Software Development" }], foundedOn: { year: 2019 }, specialities: ["Preventive maintenance"],
  locations: [{ parsed: { text: "London, UK" } }, { headquarter: true, parsed: { text: "Manchester, UK" } }], ...over,
});
const li = (over = {}) => ({ run_id: "l1", research: normalizeCompanyLinkedIn(row(over), "https://www.linkedin.com/company/fieldnote") });
const fact = (r: ReturnType<typeof reconcileResearch>, id: string) => r.facts.find((f) => f.id === id);

Deno.test("every fact carries a page and the words on it", () => {
  const r = reconcileResearch({ website: site(), linkedin: li() });
  assertEquals(r.identity.status, "same");
  assertEquals(fact(r, "name")!.evidence.map((e) => e.source), ["website", "linkedin"]);
  assertEquals(fact(r, "pricing")!.evidence[0], { source: "website", url: `${S}/pricing`, quote: "From £49 per month, per site.", run_id: "w1" });
  assertEquals([fact(r, "size")!.value, fact(r, "founded")!.value, fact(r, "founded")!.evidence.length], ["11-50", "2019", 2]);
  assertEquals(fact(r, "integrations")!.value, "Xero, Google Calendar");
  for (const f of r.facts) for (const e of f.evidence) assert(e.quote && e.url && e.run_id, f.id);
});

Deno.test("sources that disagree are both shown; neither is chosen", () => {
  const r = reconcileResearch({ website: site(), linkedin: li() });
  assertEquals(r.conflicts.map((c) => [c.id, c.options.map((o) => o.value), c.allow_both]), [
    ["serves", ["Property managers", "Facilities teams in schools"], true], ["hq", ["Leeds, UK", "Manchester, UK"], false],
  ]);
  assertEquals([fact(r, "serves"), fact(r, "hq")], [undefined, undefined]);
});

Deno.test("the same thing said two ways is not a conflict", () => {
  const r = reconcileResearch({ website: site(), linkedin: li({ name: "Fieldnote Ltd", description: "Software for busy property managers and landlords.", locations: [{ headquarter: true, parsed: { text: "Leeds, West Yorkshire" } }] }) });
  assertEquals(r.conflicts, []);
});

Deno.test("a page for another company adds nothing until the person says so", () => {
  const r = reconcileResearch({ website: site(), linkedin: li({ name: "Field Note Studio", website: "https://fieldnotestudio.example", description: "Photography studio." }) });
  assertEquals([r.identity.status, r.identity.linkedin!.name], ["different", "Field Note Studio"]);
  assertEquals(r.conflicts, []);
  assert(r.facts.every((f) => f.evidence.every((e) => e.source === "website")));
  // The same name at somebody else's address is still asked about; the person may say both are theirs.
  const twin = { website: site(), linkedin: li({ website: "https://otherbrand.example" }) };
  assertEquals(reconcileResearch(twin).identity.status, "different");
  assertEquals(reconcileResearch({ ...twin, confirmed_same: true }).identity.status, "same");
});

Deno.test("one source is enough, and what it lacks is named", () => {
  const w = reconcileResearch({ website: site(), linkedin: null });
  assertEquals([w.conflicts.length, w.missing], [0, ["size"]]);
  assertEquals(fact(w, "hq")!.value, "Leeds, UK");
  const l = reconcileResearch({ website: null, linkedin: li() });
  assertEquals(l.missing, ["business_model", "features"]);
  const none = reconcileResearch({ website: null, linkedin: null });
  assertEquals([none.facts.length, none.missing.length], [0, 6]);
});

Deno.test("a run stored before statements existed is read without inventing any", () => {
  const old = site(); delete (old.research as unknown as Record<string, unknown>).statements;
  const r = reconcileResearch({ website: old, linkedin: null });
  assertEquals(r.facts.map((f) => f.id), ["name"]);
});

Deno.test("audience and brand reading keep to what the text says", () => {
  assertEquals(audienceIn("The booking platform for independent dental clinics, trusted since 2015.")?.value, "Independent dental clinics");
  assertEquals(audienceIn("Software for you. Get started for free today."), null);
  assertEquals(brandOf("Maintenance scheduling | Fieldnote", "fieldnote.example"), "Fieldnote");
});

Deno.test("the draft uses the settled answer, the declared size and the flagged headquarters", () => {
  const input = { founder_input: {}, company_input: {}, company_research: site().research, company_linkedin: li().research, settled: { serves: "Property managers" } };
  const p = buildDraftPrompt(input).user;
  assert(p.includes('"serves": "Property managers"') && p.includes("The user settled where the sources disagreed"));
  assert(!buildDraftPrompt({ ...input, settled: {} }).user.includes("settled where"));
  const d = mapDraftToV2({}, input);
  assertEquals([d.company.team_size, d.company.location], ["11-50", "Manchester, UK"]);
});

Deno.test("field sources: a page, a suggestion, or the person; never what the browser claims", () => {
  const reconciliation = reconcileResearch({ website: site(), linkedin: li() });
  const profile = {
    company: { name: "Fieldnote", location: "Manchester, UK", team_size: "12 people", business_model: "Software, monthly subscription" },
    buyer_personas: ["Head of Property"], triggers: ["New site", "My own trigger"],
    evidence: { source_pages: [S] },
  };
  const draft = { run_id: "d1", output: { buyer_personas: ["Head of Property", "Operations Director"], triggers: ["New site"] } };
  const saved = withFieldSources(profile, resolveFieldSources({ profile, reconciliation, draft, nowIso: "2026-12-29T10:00:00.000Z" }));
  const kind = (p: string) => { const f = fieldSourceOf(saved, p); return f && [f.kind, f.run_id, f.url]; };
  assertEquals(kind("company.name"), ["research", "w1", S]);
  assertEquals(kind("company.location"), ["research", "l1", "https://www.linkedin.com/company/fieldnote"]);
  assertEquals(kind("company.team_size"), ["founder", null, null]);
  assertEquals(kind("buyer_personas"), ["ai_inference", "d1", null]);
  assertEquals(kind("triggers"), ["founder", null, null]);
  assertEquals(kind("pain_points"), null);
  // Edited later by anyone: the old source no longer speaks for it.
  assertEquals(fieldSourceOf({ ...saved, buyer_personas: ["CFO"] }, "buyer_personas"), null);
  assertEquals(withoutClientFieldSources({ evidence: { source_pages: [], fields: { x: 1 } } }), { evidence: { source_pages: [] } } as never);
});

Deno.test("editing evidence on the Company Brain page keeps the server's source records", () => {
  const fields = { "company.name": { kind: "research" } };
  const existing = { schema_version: 2, company: { name: "Fieldnote" }, evidence: { source_pages: [S], fields } };
  const plan = planBrainUpdate({ existing, currentUpdatedAt: "v", expectedUpdatedAt: "v", alreadyActive: true, patch: { evidence: { source_pages: [], linkedin_sources: [], confidence_notes: [], fields: { "company.name": { kind: "founder" } } } } });
  assert(plan.ok);
  assertEquals((plan.profile.evidence as Record<string, unknown>).fields, fields);
});

Deno.test("a draft from stored research offers the model's suggestions only, never the built-in templates", () => {
  const input = { founder_input: {}, company_input: {}, company_research: site().research };
  const ai = { buyer_personas: ["Head of Property"], pain_points: ["Missed visits"], target_customer: { industries: ["Property"], disqualifiers: { company_types: ["Solo landlords"] } } };
  const own = mapDraftToV2(ai, { ...input, no_templates: true });
  assertEquals(own.buyer_personas, ["Head of Property"]);
  assertEquals(own.target_customer.disqualifiers, { industries: [], company_types: ["Solo landlords"], domains: [], keywords: [], titles: [] } as never);
  assertEquals([own.triggers, own.qualification_rules.reject_if], [[], []]);
  assert(mapDraftToV2(ai, input).buyer_personas.length > 1); // the older flow is unchanged
});
