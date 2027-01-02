// OPPORTUNITY SCENARIOS THROUGH THE REAL ORION PATH, offline ($0, no network, no model): the D2 read model,
// Brain exclusions, rankTable, the cards and the learning order. Shared by the regression test
// (tests/edge-functions/_shared/orionOpportunity.test.ts) and this report:
//   deno run --allow-env scripts/dev/opportunity/compare.ts
// What the same scenarios gave before the change is recorded in docs/architecture/opportunity-intelligence/COMPARISON.md.
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { applyFreshness } from "../../../supabase/functions/_shared/evidence/model.ts";
import { buildLeadTable, checkRankedList, compareRows, type LeadTable, recommendable, renderLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { applyGoalOrder, buildRecommendations, rankTable, type RecommendationCard, type RecommendationInput } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { orionAssessmentFor, type OrionAssessmentView } from "../../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { buildBrainStrategy } from "../../../supabase/functions/_shared/brainStrategy/strategy.ts";
import { businessUnderstanding } from "../../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import { parseGoals } from "../../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { GOALS } from "../goal-matching/devSet.ts";
import { type CCompany, COMPARISONS, type CScenario } from "./scenarios.ts";

const NOW = new Date("2026-12-26T12:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001", DAY = 86_400_000;
const ago = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString();
const RECORD = "apify_linkedin_company_details";
const PERSONAS = ["Head of Operations", "COO", "CEO"];
const PROFILE = { target_customer: { industries: ["Manufacturing"] }, buyer_personas: PERSONAS };

type Check = Record<string, unknown>;
function checksOf(c: CCompany): Check[] {
  const by = (k?: string) => (k === "proven" ? RECORD : "leadocean_people_search");
  const check = (dim: string, v: string | undefined, how: string | undefined): Check => {
    const result = v === "ok" ? "pass" : v === "bad" ? "fail" : "unknown";
    return { criterion_id: `brain:${dim}`, dimension: dim, result, actor: result === "unknown" ? null : by(how), ...(v === "conflict" ? { blocked: `conflict:${dim}` } : {}),
      reason: v === "conflict" ? "equally authoritative sources disagree" : result === "unknown" ? "not established yet" : `${dim} ${result}`,
      evidence: result === "unknown" ? [] : [{ evidence_id: `${dim}-1`, actor: by(how), url: "https://record.example/x", observed_at: ago(3) }] };
  };
  return [check("company_size", c.size, c.sizeBy), check("geography", c.hq, c.hqBy)];
}
export interface Result { scenario: CScenario; table: LeadTable; cards: RecommendationCard[]; all: EvidenceItem[]; tiedWith: Record<string, string[]>; fails: string[] }

export function run(s: CScenario): Result {
  const item = (type: "lead" | "lisa_signal", id: string, name: string, content: string): EvidenceItem => ({ id: `${type}:${id}`, workspace_id: WS, source_type: type, source_url: null, published_at: null, retrieved_at: ago(1),
    subject: { name, domain: `${name.toLowerCase().replace(/[^a-z]/g, "")}.com` }, content, verification: "inference", confidence: "medium", permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: type, record_id: id } });
  const leads = s.companies.map((c, k): EvidenceItem => {
    const h = (c.signals ?? []).findIndex((x) => x.handoff);
    return { ...item("lead", `L${k}`, c.name, `Lead ${c.verdict === "qualified" ? "qualified" : "new"}`),
      ...(c.title ? { person: { title: c.title, role_verified: !!c.roleVerified, readiness: c.blocked ? "blocked" : "not_ready" } } : {}),
      atlas: { verdict: c.verdict ?? null, verified_at: c.verdict ? ago(2) : null, stale: !!c.stale, signal_id: h >= 0 ? `S${k}-${h}` : null },
      d2: { account_id: `A${k}`, linkedin_url: null, industry: c.label ?? null, location: null, employee_count: null, eligibility: null, qualification_checks: checksOf(c), verification_checks: null, verification_facts: null } };
  });
  const signals = s.companies.flatMap((c, k) => (c.signals ?? []).map((x, n): EvidenceItem => {
    const at = x.days == null ? null : ago(x.days);
    return { ...item("lisa_signal", `S${k}-${n}`, c.name, x.title), source_url: `https://news.example/${k}-${n}`, event_type: x.type, published_at: at,
      verification: applyFreshness(x.level === "corroborated" ? "verified" : x.level, "lisa_signal", { published_at: at, retrieved_at: ago(1) }, NOW) };
  }));
  const all = [...leads, ...signals];
  const strategy = { ...buildBrainStrategy({ context_id: "cmp", canonical: GOALS.northwind.brain, goals: [], facts: [], preferences: [], now: NOW }),
    goals: parseGoals([{ text: GOALS.northwind.text, source: "profile goals.gtm" }], NOW), understanding: businessUnderstanding(GOALS.northwind.brain),
    learned: (s.learned ?? []).map((l, k) => ({ memory_id: `m${k}`, label: l.key, ...l })) };
  const assessments = new Map<string, OrionAssessmentView>(leads.map((e) => [e.provenance.record_id,
    orionAssessmentFor({ lead: e, d2: e.d2!, signal: signals.find((x) => x.provenance.record_id === e.atlas!.signal_id) ?? null, profile: PROFILE, buyerPersonas: PERSONAS, now: NOW })]));
  const input: RecommendationInput = { table: buildLeadTable(all, all), sample: all, all, goals: [{ text: GOALS.northwind.text, source: "profile goals.gtm" }], strategy, now: NOW, assessments, buyerPersonas: PERSONAS,
    leadFacts: new Map(s.companies.map((c, k) => [`L${k}`, { industry: c.label ?? null, location: null, employee_count: c.employees ?? null }])),
    excluded: (x) => { const c = s.companies.find((o) => o.name === x.name); return c?.excluded ? { label: c.excluded, basis: "stated" } : c?.labelled ? { label: c.labelled, basis: "reported" } : null; },
    approved: (r) => { const at = s.companies.find((o) => o.name === r.name)?.approved; return at ? { at } : null; } };
  // Learning order ON, so an approved preference has every chance to misbehave.
  const ranked = rankTable(input);
  const { table, cards } = applyGoalOrder(ranked, buildRecommendations({ ...input, table: ranked }), { enabled: true });
  const at = (n: string) => table.rows.find((r) => r.name === n)!;
  const tiedWith = Object.fromEntries(table.rows.map((r) => [r.name, table.rows.filter((o) => o !== r && compareRows(o, r) === 0).map((o) => o.name)]));
  const allowed = new Set(recommendable(table).map((r) => r.name));
  const rules = { all: false, sampleSize: all.length };
  const fails = [
    ...s.above.filter(([a, b]) => compareRows(at(a), at(b)) >= 0).map(([a, b]) => `${a} is not above ${b}`),
    ...(s.first && table.rows[0].name !== s.first ? [`${s.first} should come first`] : []),
    ...(s.tied ?? []).filter((g) => g.some((n) => g.some((o) => o !== n && !tiedWith[n].includes(o)))).map((g) => `${g.length} companies separated without evidence`),
    ...Object.entries(s.action).filter(([n, a]) => at(n).dimensions!.decision.action !== a).map(([n, a]) => `${n}: ${at(n).dimensions!.decision.action}, expected ${a}`),
    ...Object.entries(s.action).filter(([n, a]) => a === "exclude" && (allowed.has(n) || cards.find((c) => c.name === n)!.recommendable)).map(([n]) => `${n} can still be recommended`),
    ...checkRankedList(renderLeadTable(table, rules), table, rules).violations.map((v) => `fallback text: ${v}`),
  ];
  return { scenario: s, table, cards, all, tiedWith, fails };
}

/** Change ONLY the person on file, one company at a time: returns every company whose change moved anything but the buyer and contact answers. */
export function contactSwing(): { moved: string[]; companies: number } {
  const moved: string[] = []; let n = 0;
  const state = (r: Result) => r.table.rows.map((x) => { const d = x.dimensions!; return [x.name, x.tier, d.company_fit, d.evidence_confidence, d.buying_intent, d.decision, d.order_key]; });
  for (const s of COMPARISONS) for (const c of s.companies) {
    n++;
    const flip = (x: CCompany): CCompany => x !== c ? x : x.title ? { ...x, title: null, phone: null } : { ...x, title: "Founder & CEO", phone: true };
    if (JSON.stringify(state(run(s))) !== JSON.stringify(state(run({ ...s, companies: s.companies.map(flip) })))) moved.push(c.name);
  }
  return { moved, companies: n };
}

if (import.meta.main) {
  const rs = COMPARISONS.map(run);
  for (const r of rs) {
    console.log(`\n### ${r.scenario.id}\n${r.scenario.asks}\n\n| # | Company | Decision | Fit | Confidence | Intent | Buyer | Contact |\n|---|---|---|---|---|---|---|---|`);
    for (const x of r.table.rows) { const d = x.dimensions!; console.log(`| ${x.position}${x.tie ? " (tied)" : ""} | ${x.name} | ${d.decision.action} | ${d.company_fit.level} | ${d.evidence_confidence.level} | ${d.buying_intent.level} | ${d.buyer_suitability.level} | ${d.contact_readiness.level} |`); }
    console.log(`\n${r.fails.length ? `FAILS: ${r.fails.join("; ")}` : "As expected"}`);
  }
  const sw = contactSwing();
  console.log(`\nScenarios as expected: ${rs.filter((r) => !r.fails.length).length}/${rs.length}\nChanging only the person on file moved ${sw.moved.length}/${sw.companies} companies`);
}
