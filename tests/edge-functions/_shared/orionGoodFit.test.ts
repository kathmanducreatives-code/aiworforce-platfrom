// A PERSON'S "GOOD FIT" IN ORION: it can offer a company that nothing settled, called what it is, and it opens no gate.
import { assert, assertEquals as same, assertFalse, assertStringIncludes as has } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { run } from "../../../scripts/dev/opportunity/compare.ts";
import type { CCompany, CScenario } from "../../../scripts/dev/opportunity/scenarios.ts";
import { gateInputs } from "../../../supabase/functions/_shared/companyGate.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { buildLeadTable, checkRankedList, rankedListFact, recommendable, renderLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { buildRecommendations, checkRecommendationAnswer, rankTable, recommendationFact, recommendationView, renderRecommendations } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { loadTeamRejections } from "../../../supabase/functions/_shared/teamRejections.ts";

const NOW = new Date("2026-12-26T12:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001", SAID = "2026-12-25T09:00:00.000Z";
const LABEL = 'approved by a person on your team on 2026-12-25 ("Good fit"), not verified by ATLAS';
const met = { size: "ok", sizeBy: "proven", hq: "ok", hqBy: "proven", label: "Machinery Manufacturing" } as const;
/** Its size is not known, so nothing settles it. */
const open = (name: string, more: Partial<CCompany> = {}): CCompany => ({ name, hq: "ok", hqBy: "proven", label: "Machinery Manufacturing", ...more });
const sure = (name: string): CCompany => ({ name, ...met, verdict: "qualified" });
const go = (...companies: CCompany[]) => { const r = run({ id: "t", asks: "", companies, above: [], action: {} } as CScenario);
  return { ...r, card: (n: string) => r.cards.find((c) => c.name === n)!, row: (n: string) => r.table.rows.find((c) => c.name === n)!, offered: recommendable(r.table).map((x) => x.name), rules: { all: false, count: 3, sampleSize: r.all.length } }; };

Deno.test("an open company a person approved is offered after the verified ones, called approved and not verified, with its gaps", () => {
  const before = go(sure("Kestrel Forge"), open("Harbor Fasteners"), open("Tallgrass Metalworks"));
  same([before.offered, before.card("Harbor Fasteners").recommendable], [["Kestrel Forge"], false], "without the decision it is held back");
  const r = go(sure("Kestrel Forge"), open("Tallgrass Metalworks"), open("Harbor Fasteners", { approved: SAID }));
  same([r.offered, r.table.rows.map((x) => x.name)], [["Kestrel Forge", "Harbor Fasteners"], ["Kestrel Forge", "Harbor Fasteners", "Tallgrass Metalworks"]]);
  const c = r.card("Harbor Fasteners"); same([c.recommendable, c.user_approved, r.row("Harbor Fasteners").tier], [true, { at: SAID }, 1]);
  has(c.why_it_matters.eligibility, LABEL); assertFalse(/ATLAS verified it/.test(c.why_it_matters.eligibility));
  // What is not known stays, and so does the next step: the check that is still missing.
  has(c.dimensions.decision.why, "required but not proven"); same([c.dimensions.decision.action, c.next_action.department], ["qualify_further", "ATLAS"]);
  same(c.dimensions, before.card("Harbor Fasteners").dimensions, "a person's opinion changes no answer about the evidence");
  const v = recommendationView(r.cards).find((x) => x.name === "Harbor Fasteners")!; same([v.user_approved, v.eligibility.status === "eligible"], [{ at: SAID, text: LABEL }, false]);
  same(recommendationView(r.cards).find((x) => x.name === "Kestrel Forge")!.user_approved, null);
});

Deno.test("what ORION is told, what it may answer and the fallback text all say whose word it is", () => {
  const r = go(sure("Kestrel Forge"), open("Harbor Fasteners", { approved: SAID }), open("Tallgrass Metalworks")), fact = rankedListFact(r.table, r.rules).text;
  for (const x of ["1 approved by a person but not verified", "Say that it is approved by them and NOT verified", "Their approval is not evidence"]) has(fact, x);
  has(recommendationFact(r.cards).text, "never call it verified");
  const text = renderLeadTable(r.table, r.rules); has(text, LABEL); same(checkRankedList(text, r.table, r.rules).violations, []);
  const cards = renderRecommendations(r.cards); has(cards, LABEL); same(checkRecommendationAnswer(cards, r.cards).violations, []);
  // Silent about whose word it is, or offering one nobody approved.
  const silent = checkRankedList("1. Kestrel Forge: verified eligible by ATLAS.\n2. Harbor Fasteners: matches some criteria.", r.table, r.rules).violations; assert(silent.some((x) => x.includes("Harbor Fasteners is offered without saying")), silent.join());
  const other = checkRankedList("1. Kestrel Forge: verified eligible by ATLAS.\n2. Tallgrass Metalworks: not verified by ATLAS.", r.table, r.rules).violations; assert(other.some((x) => x.startsWith("Tallgrass Metalworks is recommended, but")), other.join());
  const quiet = checkRecommendationAnswer("Harbor Fasteners\nWhy it matters: it matches.\nWhy now: no trigger.\nNext step: ATLAS checks it.", r.cards).violations; assert(quiet.some((x) => x.includes("without saying that it is approved")), quiet.join());
  // Called verified it is never right, whoever approved it.
  const claimed = checkRankedList("1. Kestrel Forge: verified eligible by ATLAS.\n2. Harbor Fasteners: approved by your team and verified by ATLAS.", r.table, r.rules).violations; assert(claimed.some((x) => /Harbor Fasteners/.test(x)), claimed.join());
});

Deno.test("an approval lifts no Company Brain exclusion, no possible exclusion, no ATLAS rejection and no proven failure", () => {
  const no: [string, Partial<CCompany>][] = [["excluded", { excluded: "industry Staffing" }], ["may be excluded", { labelled: "industry Staffing" }], ["rejected by ATLAS", { verdict: "rejected" }], ["proven to fail", { size: "bad", sizeBy: "proven" }]];
  for (const [why, more] of no) {
    const r = go(sure("Kestrel Forge"), open("Harbor Fasteners", { ...more, approved: SAID })), c = r.card("Harbor Fasteners");
    same([r.offered, c.recommendable, c.user_approved, /approved by a person/.test(JSON.stringify(c))], [["Kestrel Forge"], false, null, false], why); assert(c.not_recommended_because, why);
  }
});

Deno.test("conflicting evidence stays a conflict: the company is offered on the person's word and the conflict is named", () => {
  const r = go(sure("Kestrel Forge"), open("Harbor Fasteners", { size: "conflict", approved: SAID })), c = r.card("Harbor Fasteners");
  same([c.recommendable, c.dimensions.evidence_confidence.level, c.dimensions.decision.action], [true, "conflicting", "qualify_further"]); has(renderRecommendations(r.cards), "sources disagree on");
  // ATLAS's check has run out. Its old "no" came after the person's yes, or before it.
  const at = (approved: string) => go(open("Harbor Fasteners", { verdict: "rejected", stale: true, approved })).card("Harbor Fasteners").user_approved;
  same([at("2026-12-20T00:00:00.000Z"), at(SAID)], [null, { at: SAID }]);
});

// ── the stored decisions ─────────────────────────────────────────────────────

const table = (rows: unknown[], error: unknown = null) => ({ from: () => { const q: Record<string, unknown> = { then: (f: (v: unknown) => unknown) => Promise.resolve({ data: error ? null : rows, error }).then(f) }; for (const k of ["select", "eq", "in", "order", "limit", "lte", "not", "is"]) q[k] = () => q; return q; } }) as never;
const said = (...xs: [string, string, string, string][]) => xs.map(([subject_kind, subject_ref, outcome, decided_at], n) => ({ id: `d${n}`, subject_kind, subject_ref, outcome, decided_at }));
const YES: [string, string, string, string] = ["recommendation", "harbor.example", "accepted", "2026-12-20T10:00:00Z"];

Deno.test("only the latest decision counts, on any record of the company, and only a person's", async () => {
  const at = async (db: unknown, saved: unknown[] = []) => (await loadTeamRejections(db as never, WS, saved as never)).approved!({ domain: "www.harbor.example", account_ids: ["A1"] })?.at ?? null;
  same(await at(table(said(YES))), "2026-12-20T10:00:00.000Z");
  same(await at(table(said(YES, ["account", "A1", "rejected", "2026-12-21T10:00:00Z"]))), null, "taken back on another record of the same company");
  same(await at(table(said(YES, ["account", "A1", "rejected", "2026-12-19T10:00:00Z"]))), "2026-12-20T10:00:00.000Z", "a no that was overruled");
  same(await at(table(said(YES, ["account", "A1", "rejected", "2026-12-20T10:00:00Z"]))), null, "at the same moment, no wins");
  same(await at(table([], { message: "timeout" })), null, "not readable is not a yes");
  const memory = (more: Record<string, unknown>) => [{ scope: "account", scope_ref: "A1", value: { outcome: "accepted" }, updated_at: "2026-12-22T00:00:00Z", ...more }];
  same([await at(table([]), memory({ created_by_kind: "user" })), await at(table([]), memory({ created_by_kind: "agent", approval_status: "approved" })), await at(table([]), memory({ created_by_kind: "agent", approval_status: "not_required" }))], ["2026-12-22T00:00:00.000Z", "2026-12-22T00:00:00.000Z", null], "what an agent noted approves nothing");
});

Deno.test("through the gate every path uses: a stored yes offers the company, and a later no ends it", async () => {
  const item = { id: "lead:L1", workspace_id: WS, source_type: "lead", source_url: null, published_at: null, retrieved_at: "2026-12-26T00:00:00Z", subject: { name: "Harbor Fasteners", domain: "harbor.example" }, content: "Lead new", verification: "inference", confidence: "medium", permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: "lead_candidates", record_id: "L1" },
    atlas: { verdict: null, verified_at: null, stale: false, signal_id: null }, d2: { account_id: "A1", linkedin_url: null, industry: null, location: null, employee_count: null, eligibility: null, qualification_checks: [], verification_checks: null, verification_facts: null } } as unknown as EvidenceItem;
  const card = async (rows: unknown[]) => { const team = await loadTeamRejections(table(rows), WS), i = { table: buildLeadTable([item], [item]), sample: [item], all: [item], goals: [], now: NOW, ...gateInputs({ items: [item], brain: null as never, team, now: NOW }) }; rankTable(i as never); return buildRecommendations(i as never)[0]; };
  same((await card(said(YES))).user_approved, { at: "2026-12-20T10:00:00.000Z" });
  const back = await card(said(YES, ["lead", "L1", "rejected", "2026-12-24T10:00:00Z"])); same([back.user_approved, back.recommendable], [null, false]); has(back.not_recommended_because!, "2026-12-24");
});
