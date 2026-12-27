// THE NORTHWIND ANSWER KEY (docs/benchmarks/orion-quality/MANUAL_TEST_GUIDE.md), run through ORION's own
// code on real Postgres. The rows repeat what the read-only preflight of 2026-12-26 found in Brain TEST:
// the same evidence for all ten companies, and outreach scores that ORION must ignore. No model, $0.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, key, memoryWrite, opts, sql, team } from "./lib/brainMemory.ts";
import { loadOrionEvidenceDigest } from "../../supabase/functions/_shared/orionEvidenceContext.ts";
import { rankedListFact, renderLeadTable } from "../../supabase/functions/_shared/orionRankedList.ts";
import { ORION_GOAL_ORDER_FLAG } from "../../supabase/functions/_shared/orionRecommendations.ts";
import { recordDecisionAction, type ServiceDb } from "../../supabase/functions/_shared/brainStrategy/decisionActions.ts";

const SAVED: Array<[name: string, outreachScore: number, employees: string]> = [
  ["Duke Cannon Supply Co", 42, "72"], ["Hybrid Robotics", 42, "11"], ["Solvus Global", 42, "76"], ["Swansons Welding & Fabrication", 42, "14"], ["Nexgen", 34, "62"],
  ["Vi Furniture", 34, "66"], ["Ethos Pet Brands", 12, "91"], ["Marmon Industrial Energy & Infrastructure", 12, "194"], ["O Positiv Health", 12, "103"], ["Wisconsin Aluminum Foundry", 12, "143"],
];
const ALPHABETICAL = SAVED.map(([n]) => n).sort((a, b) => a.localeCompare(b));
const SMALL = ["Hybrid Robotics", "Swansons Welding & Fabrication"];
const PROFILE = { schema_version: 2, company: { name: "Northwind", description: "Industrial software for manufacturers" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, disqualifiers: { industries: ["Consumer Retail", "Cryptocurrency"] } } };
const domainOf = (n: string) => `${n.toLowerCase().replace(/[^a-z]+/g, "")}.example`;
async function northwind() {
  const t = await team(PROFILE);
  const check = (dimension: string) => ({ criterion_id: `brain:${dimension}`, dimension, result: "unknown", actor: null, evidence: [] });
  for (const [name, score, employees] of SAVED) {
    const [a] = await sql`insert into public.accounts (workspace_id, name, domain, industry, employee_count) values (${t.ws}, ${name}, ${domainOf(name)}, 'Manufacturing', ${employees}) returning id`;
    await sql`insert into public.lead_candidates (workspace_id, account_id, lead_type, status, fit_score, reason, raw) values (${t.ws}, ${a.id}, 'lead_pipeline', 'new', ${score}, ${`Ranked ${score}: founder title, phone listed`},
      ${sql.json({ agentory_pipeline: { statuses: { qualification: "pending" }, qualification: { checks: ["geography", "industry", "company_size"].map(check) } } })})`;
  }
  return t;
}
async function ask(t: Awaited<ReturnType<typeof northwind>>, on = false) {
  if (on) Deno.env.set(ORION_GOAL_ORDER_FLAG, "true"); else Deno.env.delete(ORION_GOAL_ORDER_FLAG);
  try { const d = await loadOrionEvidenceDigest(await as("service_role") as never, { workspaceId: t.ws, userId: t.owner.id, message: "Which companies should we focus on this week, and why?" }); assert(d?.recommendations && d.lead_table); return d; }
  finally { Deno.env.delete(ORION_GOAL_ORDER_FLAG); }
}
type Digest = Awaited<ReturnType<typeof ask>>;
const order = (d: Digest) => d.recommendations!.map((c) => c.name);

Deno.test("Northwind: ten companies, one ten-way tie, all to be verified by ATLAS first, listed alphabetically", opts, async () => {
  const d = await ask(await northwind());
  assertEquals(order(d), ALPHABETICAL);
  assertEquals(new Set(d.lead_table!.rows.map((r) => JSON.stringify(r.dimensions!.order_key))).size, 1, "nothing separates them");
  for (const c of d.recommendations!) {
    assertEquals([c.recommendable, c.dimensions.decision.action, c.dimensions.buying_intent.level, c.next_action.department, c.next_action.paid, c.next_action.requires_approval], [true, "qualify_further", "unknown", "ATLAS", true, true], c.name);
  }
  const text = renderLeadTable(d.lead_table!, { all: false, count: 3 }) + rankedListFact(d.lead_table!, { all: true }).text;
  assert(/tied with 9 others/.test(text), text);
});

Deno.test("Northwind: a size preference moves the whole tie; without the switch nothing visible moves", opts, async () => {
  for (const direction of ["prefer", "deprioritize"] as const) {
    const t = await northwind();
    await memoryWrite(t.ws, t.owner, "set", { kind: "preference", category: "learned_ranking", fact_key: "learned.size_band.51_200", value_type: "object", value: { feature: "size_band", key: "51-200", direction, label: "51-200", basis: "stated" } });
    const off = await ask(t);
    assertEquals([order(off), off.goal_order?.applied, (off.goal_order?.moved ?? 0) > 0], [ALPHABETICAL, false, true]);
    const large = ALPHABETICAL.filter((n) => !SMALL.includes(n));
    assertEquals(order(await ask(t, true)), direction === "prefer" ? [...large, ...SMALL] : [...SMALL, ...large]);
  }
});

Deno.test("Northwind: 'Not a fit' takes out that company only", opts, async () => {
  const t = await northwind();
  const r = await recordDecisionAction(await as("service_role") as unknown as ServiceDb, { workspace_id: t.ws, actor_id: t.owner.id, session_id: t.owner.session, subject_kind: "recommendation", subject_ref: domainOf("Nexgen"),
    outcome: "rejected", reason_code: null, source_surface: "orion_card", idempotency_key: key(), reasons: [] });
  assertEquals(r.status, 200);
  assertEquals((await ask(t)).recommendations!.filter((c) => c.recommendable).map((c) => c.name), ALPHABETICAL.filter((n) => n !== "Nexgen"));
});

Deno.test("preflight.sql part 3 runs and shows the starting point: all in one tier, and a rejected company out", opts, async () => {
  const t = await northwind();
  const file = await Deno.readTextFile(new URL("../../docs/benchmarks/orion-quality/preflight.sql", import.meta.url));
  const part = file.slice(file.indexOf("== 3."), file.indexOf("== 4.")).split("\n").slice(1).filter((l) => !l.startsWith("\\")).join("\n").replaceAll(":'ws'", `'${t.ws}'`);
  const rows = async () => (await sql.unsafe(part)).map((r) => [Number(r.tier), String(r.name)] as const);
  assertEquals((await rows()).map(([tier]) => tier), Array(10).fill(1));
  await recordDecisionAction(await as("service_role") as unknown as ServiceDb, { workspace_id: t.ws, actor_id: t.owner.id, session_id: t.owner.session, subject_kind: "recommendation", subject_ref: domainOf("Nexgen"),
    outcome: "rejected", reason_code: null, source_surface: "orion_card", idempotency_key: key(), reasons: [] });
  assertEquals((await rows()).filter(([tier]) => tier === 2), [[2, "Nexgen"]]);
});
