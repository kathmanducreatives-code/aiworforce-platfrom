// CURRENT vs PROPOSED, offline ($0, no network, no model). "Current" is the REAL code: the discovery
// rank (scoreLead), the ranked list, the Brain exclusions, D2 and the cards. "Proposed" is dimensions.ts.
//   deno run --allow-env scripts/dev/opportunity/compare.ts [--md]
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { applyFreshness } from "../../../supabase/functions/_shared/evidence/model.ts";
import { scoreLead } from "../../../supabase/functions/_shared/leadPipeline/ranking.ts";
import { configureIcp, ICP_A } from "../../../supabase/functions/_shared/leadPipeline/icp.ts";
import { buildLeadTable, recommendable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { applyGoalOrder, buildRecommendations, type RecommendationInput, type TriggerStatus, withExclusions } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { industryRelation, orionAssessmentFor, type OrionAssessmentView } from "../../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { buildBrainStrategy } from "../../../supabase/functions/_shared/brainStrategy/strategy.ts";
import { businessUnderstanding } from "../../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import { parseGoals } from "../../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { GOALS } from "../goal-matching/devSet.ts";
import { type CCompany, COMPARISONS, type CScenario } from "./scenarios.ts";
import { compareKeys, opportunityDimensions, type OpportunityDimensions, type RuleStanding } from "./dimensions.ts";

const NOW = new Date("2026-12-26T12:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001", DAY = 86_400_000;
const ago = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString();
const RECORD = "apify_linkedin_company_details";
const PERSONAS = ["Head of Operations", "COO", "CEO"];
const PROFILE = { target_customer: { industries: ["Manufacturing"] }, buyer_personas: PERSONAS };
const ICP = configureIcp(ICP_A, { relevance: { positive: ["manufacturing"], negative: [], industryLabels: [] } });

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
const DIM: Record<string, string> = { company_size: "company size", geography: "location" };

export interface Row { name: string; position: number; offered: boolean; tie: string[]; detail: string }
export interface Result { scenario: CScenario; current: Row[]; proposed: Array<Row & { d: OpportunityDimensions }>; fails: { current: string[]; proposed: string[] } }

export function run(s: CScenario): Result {
  const item = (type: "lead" | "lisa_signal", id: string, name: string, content: string): EvidenceItem => ({ id: `${type}:${id}`, workspace_id: WS, source_type: type, source_url: null, published_at: null, retrieved_at: ago(1),
    subject: { name, domain: `${name.toLowerCase().replace(/[^a-z]/g, "")}.com` }, content, verification: "inference", confidence: "medium", permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: type, record_id: id } });
  const leads = s.companies.map((c, k): EvidenceItem => {
    const r = scoreLead({ leadKey: c.name, eligibility: c.verdict === "qualified" ? "eligible" : c.verdict === "rejected" ? "ineligible" : "pending", title: c.title ?? null, companyText: c.label ? [c.label] : [], industryLabels: c.label ? [c.label] : [], employeeCount: null, hasPhone: c.phone ?? null, signals: [] }, ICP);
    const h = (c.signals ?? []).findIndex((x) => x.handoff);
    return { ...item("lead", `L${k}`, c.name, `Lead ${c.verdict === "qualified" ? "qualified" : "new"} (fit ${r.score}) — ${r.explanation}`), score: r.score,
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
  const input: RecommendationInput = { table: buildLeadTable(all, all), sample: all, all, goals: [{ text: GOALS.northwind.text, source: "profile goals.gtm" }], strategy, now: NOW, assessments,
    leadFacts: new Map(s.companies.map((c, k) => [`L${k}`, { industry: c.label ?? null, location: null, employee_count: c.employees ?? null }])),
    excluded: (x) => { const hit = s.companies.find((c) => c.name === x.name)?.excluded; return hit ? { label: hit } : null; } };
  const table = withExclusions(input);
  // Learned order ON in both, so a preference has every chance to misbehave.
  const built = applyGoalOrder(table, buildRecommendations({ ...input, table }), { enabled: true });
  const current: Row[] = built.table.rows.map((r, k) => ({ name: r.name, position: k + 1, offered: built.cards[k].recommendable, detail: `stored score ${r.fit}; next: ${built.cards[k].next_action.department ?? "none"}`,
    tie: built.table.rows.filter((o) => o !== r && o.tier === r.tier && o.fit === r.fit).map((o) => o.name) }));

  const relevance = new Map(built.cards.map((c) => [c.name, c.strategic_fit?.score ?? 0]));
  const dims = s.companies.map((c, k) => {
    const rules: RuleStanding[] = checksOf(c).map((x): RuleStanding => ({ label: DIM[String(x.dimension)], strength: "mandatory", result: x.result === "pass" ? "met" : x.result === "fail" ? "not_met" : "unknown",
      basis: x.actor === RECORD ? "proven" : "provider_reported", ...(x.blocked ? { conflict: true } : {}) }));
    const rel = industryRelation(c.label ?? null, "Manufacturing").result;
    rules.push({ label: "industry", strength: "preferred", basis: "provider_reported", result: rel === "pass" ? "met" : rel === "fail" ? "not_met" : "unknown" });
    const d = opportunityDimensions({ excluded_by: c.excluded ?? null, atlas: { verdict: c.verdict ?? null, stale: !!c.stale }, rules,
      signals: signals.filter((x) => x.subject.name === c.name).map((x) => {
        const age = x.published_at ? (NOW.getTime() - Date.parse(x.published_at)) / DAY : null;
        const status: TriggerStatus = age == null ? "undated" : age <= 30 ? "recent" : age <= 90 ? "this_quarter" : "old";
        return { status, verification: x.verification, summary: x.content };
      }),
      buyer: { title: c.title ?? null, personas: PERSONAS, role_verified: !!c.roleVerified }, contact: { on_file: !!c.title, readiness: c.blocked ? "blocked" : c.title ? "not_ready" : null, phone_reported: c.phone ?? null } });
    return { c, d, k };
  }).sort((a, b) => compareKeys(a.d.order_key, b.d.order_key) || relevance.get(b.c.name)! - relevance.get(a.c.name)! || a.c.name.localeCompare(b.c.name));
  const anyVerified = dims.some((x) => x.d.order_key[0] === 0);
  const proposed = dims.map(({ c, d }, k) => ({ name: c.name, position: k + 1, offered: d.decision.action !== "exclude" && (!anyVerified || d.order_key[0] === 0), d, detail: d.decision.action,
    tie: dims.filter((o) => o.c !== c && compareKeys(o.d.order_key, d.order_key) === 0).map((o) => o.c.name) }));

  const judge = (rows: Row[]) => {
    const at = (n: string) => rows.find((r) => r.name === n)!;
    return [
      ...s.above.filter(([a, b]) => at(a).position > at(b).position).map(([a, b]) => `${b} ranked above ${a}`),
      ...s.above.filter(([a, b]) => at(a).tie.includes(b)).map(([a, b]) => `${a} and ${b} shown as tied`),
      ...(s.first && at(s.first).position !== 1 ? [`${s.first} should come first`] : []),
      ...(s.tied ?? []).filter((g) => g.some((n) => g.some((o) => o !== n && !at(n).tie.includes(o)))).map((g) => `${g.length} companies separated without evidence`),
      ...Object.entries(s.action).filter(([n, a]) => a === "exclude" && at(n).offered).map(([n]) => `${n} offered although it must be excluded`),
    ];
  };
  // A company D2 proves ineligible is dropped from the cards today, yet the ranked list still allows it.
  const listed = new Set(recommendable(table).map((r) => r.name));
  const curFails = [...judge(current), ...Object.entries(s.action).filter(([n, a]) => a === "exclude" && listed.has(n)).map(([n]) => `${n} still allowed in ORION's ranked list`)];
  const propFails = [...judge(proposed), ...proposed.filter((r) => s.action[r.name] && s.action[r.name] !== r.d.decision.action).map((r) => `${r.name}: ${r.d.decision.action}, expected ${s.action[r.name]}`)];
  return { scenario: s, current, proposed, fails: { current: curFails, proposed: propFails } };
}

/** Changing only the person on file must change nothing but the two person answers and the next step. */
export function contactSwing(): { current: number; proposed: number; companies: number } {
  let cur = 0, prop = 0, n = 0;
  for (const s of COMPARISONS) for (const c of s.companies) {
    n++;
    const flip = (x: CCompany): CCompany => x !== c ? x : x.title ? { ...x, title: null, phone: null } : { ...x, title: "Founder & CEO", phone: true };
    const a = run(s), b = run({ ...s, companies: s.companies.map(flip) });
    const order = (r: Row[]) => r.map((x) => `${x.name}:${x.tie.length}`).join("|");
    if (order(a.current) !== order(b.current)) cur++;
    if (order(a.proposed) !== order(b.proposed)) prop++;
  }
  return { current: cur, proposed: prop, companies: n };
}

if (import.meta.main) {
  const rs = COMPARISONS.map(run);
  for (const r of rs) {
    console.log(`\n### ${r.scenario.id}\n${r.scenario.asks}\n`);
    console.log("| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |\n|---|---|---|---|---|---|---|---|---|");
    for (const p of r.proposed) {
      const c = r.current.find((x) => x.name === p.name)!;
      console.log(`| ${p.name} | ${c.position}${c.tie.length ? " (tied)" : ""}, ${c.detail.split(";")[0].replace("stored score ", "score ")} | ${p.position}${p.tie.length ? " (tied)" : ""} | ${p.d.decision.action} | ${p.d.company_fit.level} | ${p.d.evidence_confidence.level} | ${p.d.buying_intent.level} | ${p.d.buyer_suitability.level} | ${p.d.contact_readiness.level} |`);
    }
    console.log(`\nToday: ${r.fails.current.length ? r.fails.current.join("; ") : "as expected"}\nProposed: ${r.fails.proposed.length ? r.fails.proposed.join("; ") : "as expected"}`);
  }
  const sw = contactSwing();
  console.log(`\nScenarios as expected: today ${rs.filter((r) => !r.fails.current.length).length}/${rs.length}, proposed ${rs.filter((r) => !r.fails.proposed.length).length}/${rs.length}`);
  console.log(`Changing only the person on file changes the order or ties for: today ${sw.current}/${sw.companies}, proposed ${sw.proposed}/${sw.companies} companies`);
}
