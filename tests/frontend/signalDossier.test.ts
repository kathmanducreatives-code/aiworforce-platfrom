// SIGNAL DOSSIER · the view model. The three indicators never borrow from each other, nothing missing is
// filled in, and the criteria rows read the sentences LISA's REAL assessment writes. [TEST FIXTURE] data only.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { normalizeSignalEventRow } from "../../src/lib/signalEventProjection.ts";
import { normalizeCompanyBrain } from "../../src/lib/normalizeCompanyBrain.ts";
import { atlasFromRun, atlasLeadFilter, companyFit, dossierBrief, dossierSources, eventConfidence, handoffCheck, marketRelevance, otherFindings, prospectFit, quotedFacts, readAtlasLead, sourceStandingLine, type FitRow, signalHeadline, signalReport, keyFigures, sourceTypeLine } from "../../src/lib/signalDossier.ts";
import { assess } from "../../supabase/functions/_shared/lisa/assessment.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const URL1 = "https://kestrel-fab.example/news/dayton";
const OWN = { url: URL1, domain: "kestrel-fab.example", source_type: "company_site", excerpt: "Kestrel opens a plant in Dayton." };
const NEWS = { url: "https://daytondaily.example/k", domain: "daytondaily.example", source_type: "news", excerpt: "150 jobs." };
const facts = (list: Array<Record<string, unknown>>) => ({ source_url: URL1, source_domain: "kestrel-fab.example", source_class: "official_announcement", read_at: "2026-12-20T00:00:00Z",
  facts: list.map((f) => ({ unit: null, scope: null, qualifier: "exact", precision: null, what: null, entity: null, excerpt: "a verbatim passage", source_url: URL1, ...f })) });
const sig = (lisa: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => normalizeSignalEventRow({
  id: ID, workspace_id: "ws", signal_type: "geographic_expansion", signal_category: "growth", origin: "lisa_monitor", subject_type: "company", subject_key: "kestrel-fab.example",
  occurred_at: "2026-12-01T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-02T00:00:00Z", verification_status: "provider_verified", confidence: "high",
  provider: "firecrawl", source_url: URL1, legacy_signal_id: null, lifecycle_status: "active",
  normalized_value: { lisa: { company: { name: "Kestrel Fabrication" }, title: "Kestrel opens a second plant", event_date: "2026-12-01", verification: { level: "corroborated", independent_sources: 2 },
    relevance: { band: "high", score: 82, reasons: ["Matches your target industry: Manufacturing (+20)", "Happened in the last two weeks (+10)"] }, evidence: [OWN, NEWS], ...lisa } }, ...over,
} as never);
const brain = normalizeCompanyBrain({ target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "" }, disqualifiers: { industries: ["Cryptocurrency"] } }, buyer_personas: ["Operations Manager"], triggers: ["Market expansion"] });
const assessed = (list: Array<Record<string, unknown>>, target: Record<string, unknown> = {}) => assess({
  company: "Kestrel Fabrication", verification: { level: "corroborated", independent_sources: 2 } as never, facts: facts(list) as never, facility: "plant",
  timing: { status: "no_window", window: null, announced_on: null, date_precision: null, date_source: null, planned_milestones: [], explanation: "" } as never,
  target: { size: { min: 10, max: 200 }, geographies: ["United States"], facility_types: null, ...target },
});
const by = (rows: FitRow[]) => Object.fromEntries(rows.map((r) => [r.id, r]));
const lead = (qualification: string, checks: unknown[] = [], extra: Record<string, unknown> = {}) => ({ updated_at: "2026-12-20T00:00:00Z", raw: { agentory_pipeline: { statuses: { qualification }, qualification: { checks, gaps: [] }, ...extra } } });

Deno.test("high relevance and a verified event never make a company qualified", () => {
  const s = sig();
  assertEquals([marketRelevance(s).score, marketRelevance(s).max, marketRelevance(s).label], [82, 100, "High"]);
  assertEquals(prospectFit(s, null).label, "Not assessed");
  assertFalse(companyFit(s, brain, null).some((r) => r.status === "matched"), "a relevance point is not a qualification");
});

Deno.test("no score, no scale: nothing is invented", () => {
  assertEquals(marketRelevance(sig({ relevance: {} })), { score: null, max: null, label: "Not scored", tone: "muted", detail: "No relevance score was stored for this signal." });
  assertEquals(marketRelevance(sig({ relevance: { band: "medium", reasons: [] } })).max, null, "a band without a score draws no bar");
});

Deno.test("LISA's real assessment maps to the right rows; a stated industry is not a match", () => {
  const a = assessed([{ field: "employee_count", value: 120, scope: "company" }, { field: "facility_country", value: "United States" }, { field: "industry", value: "Metal fabrication" }]);
  const r = by(companyFit(sig({ assessment: a }), brain, null));
  assertEquals([r.size.status, r.geography.status, r.industry.status, r.buyer.status, r.product.status, r.trigger.status], ["matched", "matched", "unknown", "unknown", "not_assessed", "not_assessed"]);
  assertStringIncludes(r.industry.finding, "Metal fabrication"); assertStringIncludes(r.industry.finding, "Not compared");
  assertEquals([r.size.criterion, r.industry.criterion, r.buyer.criterion], ["10–200 employees", "Manufacturing", "Operations Manager"]);
  assertEquals(prospectFit(sig({ assessment: a }), null).label, "Pending");
});

Deno.test("every sentence assess() can write lands on a criterion or in the other findings; none is lost", () => {
  for (const a of [assessed([]), assessed([{ field: "employee_count", value: 88000, scope: "global" }, { field: "facility_country", value: "Germany" }]),
    assessed([{ field: "operating_partner", value: "Acme" }, { field: "event_type", value: "distribution_or_warehouse" }, { field: "employee_count", value: 30, scope: "country" }], { facility_types: ["plant"] }),
    assessed([{ field: "facility_country", value: "France" }], { geographies: ["Europe"], size: null })]) {
    const s = sig({ assessment: a }), f = a.icp_fit;
    const text = [...companyFit(s, brain, null).map((r) => r.finding), ...otherFindings(s, null).map((o) => o.text)].join(" ").toLowerCase();
    for (const line of [...f.confirmed, ...f.mismatches, ...f.gaps].filter((x) => x !== "product fit not assessed")) assertStringIncludes(text, line.toLowerCase());
    for (const m of f.mismatches) assert(companyFit(s, brain, null).some((r) => r.status === "failed") || otherFindings(s, null).some((o) => o.result === "failed"), m);
  }
});

Deno.test("high relevance with a confirmed mismatch: does not fit, by LISA, never presented as ATLAS's verdict", () => {
  const a = assessed([{ field: "employee_count", value: 88000, scope: "global" }]);
  const s = sig({ assessment: a }), p = prospectFit(s, null);
  assertEquals([marketRelevance(s).label, p.label, p.by], ["High", "Does not fit", "lisa"]);
  assertEquals(by(companyFit(s, brain, null)).size.status, "failed");
  assertEquals(handoffCheck(s, brain).ok, false);
});

Deno.test("ATLAS's stored verdict wins, check by check; the later verification replaces the run's unless stale", () => {
  const chk = (dimension: string, result: string, reason: string) => ({ criterion_id: `brain:${dimension}`, dimension, result, reason, evidence: [{ url: "https://kestrel-fab.example/" }] });
  const q = readAtlasLead(lead("eligible", [chk("geography", "pass", "headquarters Dayton"), chk("company_size", "pass", "120 employees"), chk("business_model", "pass", "B2B")]))!;
  const rows = by(companyFit(sig(), brain, q));
  assertEquals([prospectFit(sig(), q).label, rows.size.status, rows.size.by, rows.geography.url], ["Qualified", "matched", "ATLAS", "https://kestrel-fab.example/"]);
  assertEquals(otherFindings(sig(), q).map((o) => o.text), ["Business model: B2B"]);
  const later = { company_verification: { checks: [chk("company_size", "fail", "900 employees")] } };
  assertEquals(by(companyFit(sig(), brain, readAtlasLead(lead("ineligible", [chk("company_size", "pass", "x")], later)))).size.status, "failed");
  assertEquals(by(companyFit(sig(), brain, readAtlasLead(lead("eligible", [chk("company_size", "pass", "x")], { company_verification: { ...later.company_verification, stale: true } })))).size.status, "matched");
  assertEquals(readAtlasLead(lead("pending"))!.verdict, "pending");
  assertEquals([readAtlasLead(null), readAtlasLead({ raw: {} }), readAtlasLead(lead("something_new"))], [null, null, null], "an unknown status is not a verdict");
  assertEquals(by(companyFit(sig(), brain, readAtlasLead(lead("eligible", [], { contact_verification: { status: "requires_role_verification" } })))).buyer.status, "unknown");
});

Deno.test("a run counts only for the company it names", () => {
  const run = { companies: [{ name: "Kestrel Fabrication, Inc.", verdict: "pending", gaps: ["industry"], checks: [] }], rejected: [{ name: "Other Co", domain: null, reasons: ["too large"] }] } as never;
  assertEquals(atlasFromRun(run, "Kestrel Fabrication")!.verdict, "pending");
  assertEquals(atlasFromRun(run, "Other")!.verdict, "rejected");
  assertEquals([atlasFromRun(run, "Halden"), atlasFromRun(run, null)], [null, null]);
});

Deno.test("sources: first-party apart from independent; one announcement is never independently verified", () => {
  const s = sig({ evidence: [OWN], verification: { level: "self_reported", independent_sources: 0 } });
  const src = dossierSources(s);
  assertEquals([src[0].standing, src[0].url, src[0].title, src[0].publishedAt], ["first_party", URL1, null, null]);
  assertEquals(sourceStandingLine(src), "The company’s own announcement only. No independent publisher confirms it.");
  assertEquals(eventConfidence(s).sourceText, "1 source");
  assertEquals(eventConfidence(sig()).sourceText, "2 sources · 1 independent");
  const f = sig({ facts: facts([{ field: "publication_date", value: "2026-12-01" }]) });
  assertEquals(dossierSources(f).map((x) => [x.host, x.publishedAt, x.read]), [["kestrel-fab.example", "2026-12-01", true], ["daytondaily.example", null, false]]);
  assertEquals(dossierSources(sig({ evidence: [{ ...OWN, url: "javascript:alert(1)" }] }))[0].url, null, "only web links are ever linked");
});

Deno.test("brief: facts and interpretation stay apart; a missing date and a weak source are stated", () => {
  const s = sig({ event_date: null, description: "The plant adds a second line.", verification: { level: "single_source", independent_sources: 1 },
    relevance: { band: "low", score: 31, reasons: ["Relates to your goal: win plants (+10)"], why_it_matters: "Relevant because it is in Manufacturing.", why_now: "Announced on a date the source does not give." } }, { occurred_at: null, occurred_at_basis: "unknown" });
  const b = dossierBrief(s);
  assertEquals([b.happened, b.whyItMatters], ["The plant adds a second line.", "Relevant because it is in Manufacturing."]);
  assertEquals(b.brainLinks, ["Relates to your goal: win plants"]);
  assert(b.limits.includes("The source does not give an event date.") && b.limits.some((x) => x.includes("one independent source")));
  assertEquals(dossierBrief(sig({ evidence: [] })).happened, null, "no description or excerpt: nothing is written in its place");
});

Deno.test("quoted facts need their passage; hand-off refusals use the server's own rule", () => {
  assertEquals(quotedFacts(sig({ facts: facts([{ field: "planned_jobs", value: 150, qualifier: "approximate" }, { field: "investment", value: 22000000, unit: "USD" }, { field: "industry", value: "x", excerpt: "" }]) })).map((f) => `${f.label}: ${f.value}`),
    ["Planned jobs: about 150", "Investment: $22,000,000"]);
  assertEquals(handoffCheck(sig(), brain), { ok: true, detail: null });
  assertStringIncludes(handoffCheck(sig({ verification: { level: "single_source", independent_sources: 1 } }), brain).detail!, "Only a verified signal");
  assertStringIncludes(handoffCheck(sig({}, { subject_type: "competitor" }), brain).detail!, "Competitor");
});

Deno.test("the lead lookup names both places a signal is kept, and never puts a non-uuid in a filter", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assertEquals(atlasLeadFilter(id), `signal_id.eq.${id},raw->agentory_pipeline->provenance->>source_signal_id.eq.${id}`);
  assertEquals(atlasLeadFilter("x,workspace_id.neq.y"), null);
});

Deno.test("the dossier shows the plan's warnings and the LeadOcean review-only note before the approval", () => {
  const ui = Deno.readTextFileSync(new URL("../../src/components/signals/dossier/QualificationPlanPanel.tsx", import.meta.url));
  const warn = ui.indexOf('data-testid="strategy-warnings"');
  assert(warn > 0 && warn < ui.indexOf("Approve the worst-case spend"));
  assert(ui.includes("f.reviewOnly || f.choice === 'leadocean_only'"));
});

Deno.test("a refused run shows the server's reason, not only that it stopped", () => {
  const ui = Deno.readTextFileSync(new URL("../../src/components/signals/dossier/QualificationPlanPanel.tsx", import.meta.url));
  assert(/phase === 'refused' && f\.error && .*strategy-refusal-reason/.test(ui));
});

Deno.test("report: the stored words, edited; facts, LISA's reading and gaps stay apart", () => {
  const goal = "Win multi-site manufacturers in the Midwest that are adding a second or third facility in 2027";
  const s = sig({ title: "Kestrel Fabrication opens a second plant in ...", description: "Kestrel Fabrication opens a second plant in Dayton. It adds **150 jobs**. Work beg", evidence: [OWN],
    verification: { level: "self_reported", independent_sources: 0 },
    relevance: { band: "high", score: 82, reasons: ["Matches your target industry: Manufacturing (+20)", `Relates to your goal: ${goal.slice(0, 60)} (+10)`],
      why_it_matters: `Relevant because it is in Manufacturing, an industry you sell to, and it relates to your goal "${goal.slice(0, 60)}".`, why_now: "It opened this month." } });
  const h = signalHeadline(s), r = signalReport(s, [goal]);
  assertEquals([h.text, h.short, h.restored], ["Kestrel Fabrication opens a second plant in Dayton", "Opens a second plant in Dayton", true]);
  assertEquals([r.summary, r.shortened], ["It adds 150 jobs.", true]);
  assertEquals(r.interpretation, ["It opened this month."], "a sentence that only lists the links below it is not said twice");
  assertEquals(r.alignment, [{ label: "Target industry", value: "Manufacturing" }, { label: "Goal", value: goal }]);
  assertEquals(sourceTypeLine(dossierSources(s)), "Company announcement");
  // LISA saying anything more keeps her whole sentence.
  const more = sig({ relevance: { band: "high", score: 1, reasons: ["Matches your target industry: Manufacturing (+20)"], why_it_matters: "Relevant because it is in Manufacturing, an industry you sell to, and it doubles their sites." } });
  assertEquals(signalReport(more, []).interpretation.length, 1);
});

Deno.test("report: a headline that cannot be completed says so; figures are only what a source states", () => {
  const s = sig({ title: "Kestrel closes a round led by ...", description: null, evidence: [{ ...OWN, excerpt: "", attributes: { amount_m: 38, currency: "USD", round: "series_b" } }] }, { signal_type: "recent_funding", signal_category: "growth" });
  const r = signalReport(s, []);
  assert(signalHeadline(s).text.endsWith("…") && r.limits.some((x) => x.includes("headline was stored incomplete")));
  assertEquals(r.summary, null);
  assertEquals(keyFigures(s).map((f) => [f.label, f.value, f.host]), [["Amount", "$38 million", "kestrel-fab.example"], ["Round", "Series B", "kestrel-fab.example"]]);
  assertEquals(keyFigures(sig({ evidence: [OWN] })), [], "nothing stated: no figures section");
});

Deno.test("the evidence view keeps the stored original beside the cleaned passage, and nothing is ever set as HTML", () => {
  const read = (f: string) => Deno.readTextFileSync(new URL(`../../src/components/signals/${f}`, import.meta.url));
  const card = read("dossier/SignalEvidenceCard.tsx");
  assertStringIncludes(card, "{s.excerpt}</pre>"); assertStringIncludes(card, "Show the original text");
  for (const f of ["dossier/SignalEvidenceCard.tsx", "dossier/IntelligenceBrief.tsx", "radar/SignalRow.tsx", "radar/SignalIntelPanel.tsx"]) assertFalse(read(f).includes("dangerouslySetInnerHTML"), f);
});

Deno.test("several investment amounts each keep their own value and qualifier", () => {
  const s = sig({ facts: facts([{ field: "investment", value: 850000000, unit: "USD", qualifier: "at_least" }, { field: "investment", value: 55000000000, unit: "USD" }, { field: "investment", value: 55000000000, unit: "USD" }, { field: "investment", value: 2200000, unit: "EUR", qualifier: "approximate" }]) });
  assertEquals(keyFigures(s).map((f) => `${f.label}: ${f.value}`), ["Investment: at least $850 million", "Investment: $55 billion", "Investment: about 2.2 million EUR"]);
});
