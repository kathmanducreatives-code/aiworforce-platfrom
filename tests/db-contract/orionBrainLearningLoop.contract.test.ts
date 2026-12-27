// ORION + COMPANY BRAIN ACCEPTANCE (2026-12-26): one coherent loop, on real Postgres + PostgREST.
//
//   Company Brain context → ORION recommendation → a person's decision with a reason → a learning
//   suggestion → approval → ORION's new ranking.
//
// Every step runs the code production runs: loadOrionEvidenceDigest (what pilot-chat gives ORION),
// recordDecisionAction / learningRunAction (company-brain-memory) and the review RPC. No model is
// called: replies are fixed strings given to the real checkers. All companies are fictional.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, key, memoryWrite, opts, propose, review, sql, team, type Person } from "./lib/brainMemory.ts";
import { loadOrionEvidenceDigest, type OrionEvidenceDigest } from "../../supabase/functions/_shared/orionEvidenceContext.ts";
import { learningRunAction, recordDecisionAction, type ServiceDb } from "../../supabase/functions/_shared/brainStrategy/decisionActions.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { checkRankedList, rankedListFact, renderLeadTable } from "../../supabase/functions/_shared/orionRankedList.ts";
import { ORION_GOAL_ORDER_FLAG, recommendationFact, recommendationView, renderRecommendations } from "../../supabase/functions/_shared/orionRecommendations.ts";

type Team = Awaited<ReturnType<typeof team>>;
type Memory = { memory_id: string };
const PROFILE = {
  schema_version: 2,
  company: { name: "DockFlow (fictional)", description: "Dock scheduling software for warehouses" },
  target_customer: { industries: ["Logistics", "Software"], geography: ["United States"], disqualifiers: { industries: ["Gambling"] } },
};
const ASK = "Recommend our best leads";
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const svc = async () => await as("service_role");

interface Co { name: string; industry: string; location: string; size: string; fit: number; verdict?: "qualified" | "pending" | "rejected"; signal?: string }
const domainOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, "")}.example`;
/** An account and its lead, with ATLAS's verdict where the verifier stores it. The reason names no industry or place. */
async function lead(ws: string, c: Co): Promise<void> {
  const [a] = await sql`insert into public.accounts (workspace_id, name, domain, industry, location, employee_count)
    values (${ws}, ${c.name}, ${domainOf(c.name)}, ${c.industry}, ${c.location}, ${c.size}) returning id`;
  const ap = { ...(c.verdict ? { company_verification: { verdict: c.verdict, verified_at: daysAgo(2) } } : {}), ...(c.signal ? { provenance: { source_signal_id: c.signal } } : {}) };
  await sql`insert into public.lead_candidates (workspace_id, account_id, status, fit_score, reason, raw)
    values (${ws}, ${a.id}, ${c.verdict ?? "new"}, ${c.fit}, 'checked against the saved rules', ${sql.json({ agentory_pipeline: ap })})`;
}
async function fundingSignal(ws: string, company: string, level = "single_source", category = "funding"): Promise<string> {
  const lisa = { category, company: { name: company, domain: domainOf(company) }, title: `${company} raised a Series B`, event_date: daysAgo(6).slice(0, 10), verification: { level } };
  const [s] = await sql`insert into public.signal_events (workspace_id, signal_type, signal_category, occurred_at, occurred_at_basis, observed_at, dedupe_key, origin,
      subject_type, subject_key, lifecycle_status, verification_status, confidence, source_url, normalized_value)
    values (${ws}, ${category === "funding" ? "recent_funding" : "market_expansion"}, 'growth', ${daysAgo(6)}, 'source_reported', now(), ${key()}, 'manual_scan', 'company', ${domainOf(company).split(".")[0]}, 'active', 'unverified', 'medium',
      'https://news.example/series-b', ${sql.json({ company_name: company, company_domain: domainOf(company), lisa })}) returning id`;
  return s.id;
}
const US = { location: "Columbus, Ohio", size: "120" };
async function pipeline(ws: string): Promise<void> {
  await lead(ws, { name: "Alpha Software", industry: "Software Development", fit: 60, verdict: "qualified", ...US });
  await lead(ws, { name: "Bravo Freight", industry: "Logistics", fit: 60, verdict: "qualified", ...US });
  await lead(ws, { name: "Cargo Works", industry: "Logistics", fit: 60, verdict: "qualified", ...US, signal: await fundingSignal(ws, "Cargo Works") });
  await lead(ws, { name: "Golf Software", industry: "Software Development", fit: 80, verdict: "qualified", ...US, signal: await fundingSignal(ws, "Golf Software", "corroborated") });
  await lead(ws, { name: "Indigo Software", industry: "Software Development", fit: 60, verdict: "qualified", ...US });
  await lead(ws, { name: "Pending Freight", industry: "Logistics", fit: 95, verdict: "pending", ...US });
  await lead(ws, { name: "Rejected Freight", industry: "Logistics", fit: 99, verdict: "rejected", ...US });
}
async function orion(t: Team, goalOrder = false): Promise<OrionEvidenceDigest> {
  const prev = Deno.env.get(ORION_GOAL_ORDER_FLAG);
  if (goalOrder) Deno.env.set(ORION_GOAL_ORDER_FLAG, "true"); else Deno.env.delete(ORION_GOAL_ORDER_FLAG);
  try {
    const d = await loadOrionEvidenceDigest(await svc() as never, { workspaceId: t.ws, userId: t.owner.id, message: ASK });
    assert(d?.recommendations && d.lead_table, "ORION read the workspace");
    return d;
  } finally { if (prev == null) Deno.env.delete(ORION_GOAL_ORDER_FLAG); else Deno.env.set(ORION_GOAL_ORDER_FLAG, prev); }
}
const card = (d: OrionEvidenceDigest, name: string) => { const c = d.recommendations!.find((x) => x.name === name); assert(c, name); return c; };
const offered = (d: OrionEvidenceDigest) => d.recommendations!.filter((c) => c.recommendable).map((c) => c.name);
const order = (d: OrionEvidenceDigest) => d.recommendations!.map((c) => c.name);
/** What ORION is told and shows: the prompt facts, the panel and the fallback text. */
const shown = (d: OrionEvidenceDigest) => JSON.stringify([rankedListFact(d.lead_table!, { all: false }).text, recommendationFact(d.recommendations!).text, recommendationView(d.recommendations!), renderRecommendations(d.recommendations!)]);
const brain = async (t: Team) => (await loadCompanyBrainContext(await svc() as unknown as LoaderDb, t.ws, { skipMembershipCheck: true })).context!;
const decide = async (t: Team, p: Person, name: string, outcome: "accepted" | "rejected", reasons: string[], idem = key()) =>
  await recordDecisionAction(await svc() as unknown as ServiceDb, { workspace_id: t.ws, actor_id: p.id, session_id: p.session, subject_kind: "recommendation",
    subject_ref: domainOf(name), outcome, reason_code: null, source_surface: "orion_card", idempotency_key: idem, reasons });
const learn = async (t: Team, mode: "preview" | "submit") => await learningRunAction(await svc() as unknown as ServiceDb, await brain(t), mode);
const proposals = async (ws: string) => await sql`select id, status, fact_key from public.company_brain_memory_proposals where workspace_id = ${ws} order by created_at`;
const learned = (feature: string, k: string, direction: "prefer" | "deprioritize") => ({ kind: "preference", category: "learned_ranking",
  fact_key: `learned.${feature}.${k.replace(/[^a-z0-9]+/g, "_")}`, value_type: "object", value: { feature, key: k, direction, label: k, basis: "stated" } });
const exclusion = (type: string, value: string) => ({ kind: "preference", category: "exclusions", fact_key: `exclusion.${type}:${value.toLowerCase()}`, value_type: "object", value: { type, value } });

Deno.test("the loop: Brain → ORION → decisions with reasons → suggestion → approval → new ranking; a rejected company leaves, everyone else keeps their eligibility", opts, async () => {
  const t = await team(PROFILE), other = await team(PROFILE);
  // Three more software companies ATLAS approved, for the team to turn down.
  const SOLD = ["Xray Software", "Yankee Software", "Zulu Software"];
  for (const ws of [t.ws, other.ws]) {
    await pipeline(ws);
    for (const name of SOLD) await lead(ws, { name, industry: "Software Development", fit: 60, verdict: "qualified", ...US });
  }

  // 1. ORION from stored rows: verified eligible first, then a current reason to act (two sources, then one), never the stored score; pending and rejected never offered.
  const before = await orion(t, true);
  assertEquals(order(before), ["Golf Software", "Cargo Works", "Alpha Software", "Bravo Freight", "Indigo Software", ...SOLD, "Pending Freight", "Rejected Freight"]);
  const eligible = ["Alpha Software", "Bravo Freight", "Cargo Works", "Golf Software", "Indigo Software"];
  assertEquals(offered(before).sort(), [...eligible, ...SOLD]);
  assertEquals(card(before, "Rejected Freight").not_recommended_because, "rejected by ATLAS verification");

  // 2. Too little feedback teaches nothing.
  for (const n of SOLD.slice(0, 2)) assertEquals((await decide(t, t.editor, n, "rejected", ["wrong_industry"])).status, 200);
  assertEquals((await decide(t, t.owner, "Bravo Freight", "accepted", ["right_industry"])).status, 200);
  const early = await learn(t, "submit");
  assertEquals([early.decisions_considered, early.submitted, (await proposals(t.ws)).length], [3, [], 0]);
  // The same click twice is one decision.
  const idem = key();
  const once = await decide(t, t.editor, SOLD[2], "rejected", ["wrong_industry"], idem);
  const twice = await decide(t, t.editor, SOLD[2], "rejected", ["wrong_industry"], idem);
  assertEquals([once.body.id, twice.body.replayed], [twice.body.id, true]);
  assertEquals((await decide(t, t.viewer, "Cargo Works", "rejected", ["wrong_industry"])).status, 403, "a viewer cannot teach the Brain");

  // A person's "Not a fit" takes that company out at once, although ATLAS still says qualified.
  const settled = await orion(t, true);
  assertEquals(offered(settled).sort(), eligible, "only the three they turned down left");
  for (const n of SOLD) {
    assertStringIncludes(card(settled, n).not_recommended_because!, "rejected by a person on your team on ");
    assert(checkRankedList(`1. ${n}\n2. Bravo Freight`, settled.lead_table!, { all: false, count: 2, sampleSize: settled.items.length }).violations.length, "a reply that offers it is caught");
    assert(!renderRecommendations(settled.recommendations!).includes(n), "and the fallback does not name it");
  }

  // 3. Three stated reasons: one suggestion, about the industry only, waiting for a person.
  const run = await learn(t, "submit");
  assertEquals(run.submitted!.map((s) => [s.feature, s.key, s.direction, s.basis, s.outcome]), [["industry_family", "software", "deprioritize", "stated", "created"]]);
  const again = await learn(t, "submit");
  assertEquals([again.submitted, again.already_waiting, (await proposals(t.ws)).length], [[], 1, 1], "not suggested twice");
  assertEquals(shown(await orion(t, true)), shown(settled), "a waiting suggestion changes nothing ORION says");

  // 4. Only a person with the right to edit approves it.
  const [p] = await proposals(t.ws);
  assert((await review(t.ws, t.viewer, p.id, "approve")).outcome !== "ok", "a viewer cannot approve");
  assertEquals(shown(await orion(t, true)), shown(settled));
  assertEquals((await review(t.ws, t.owner, p.id, "approve")).outcome, "ok");

  // 5. ORION ranks with it: software goes last among EQUAL companies. A better reason to act still leads.
  const after = await orion(t, true);
  assertEquals(order(after), ["Golf Software", "Cargo Works", "Bravo Freight", "Alpha Software", "Indigo Software", ...order(settled).slice(5)]);
  assertEquals(after.lead_table!.rows.map((r) => r.name), order(after), "the list and the cards agree");
  assertStringIncludes(recommendationFact(after.recommendations!).text, 'ranked lower by your approved preference "software" (the team told us)');
  assertEquals(offered(after).sort(), eligible, "nobody was added or removed");
  for (const c of after.recommendations!) {
    const b = card(settled, c.name);
    assertEquals([c.why_it_matters.eligibility, c.recommendable, c.not_recommended_because, c.next_action], [b.why_it_matters.eligibility, b.recommendable, b.not_recommended_because, b.next_action], c.name);
  }
  assertEquals((await brain(t)).exclusions.industries, [], "learning never becomes an exclusion");
  assertEquals(checkRankedList(renderLeadTable(after.lead_table!, { all: false, count: 3 }), after.lead_table!, { all: false, count: 3, sampleSize: after.items.length }).violations, []);

  // 6. With the switch off (the default) the same approval is recorded as what WOULD move; nothing visible changes.
  const off = await orion(t);
  assertEquals(order(off), order(settled));
  assertEquals([off.goal_order?.applied, off.goal_order?.moved], [false, 2]);

  // 7. Isolation, history, and undoing it.
  assertEquals(order(await orion(other, true)), order(before), "the other workspace learned nothing");
  assertEquals([(await proposals(other.ws)).length, (await learn(other, "preview")).decisions_considered], [0, 0]);
  assertEquals((await learn(t, "submit")).submitted, [], "an approved preference is not suggested again");
  const [m] = await sql`select id, version, proposal_id, approved_by from public.company_brain_memory where workspace_id = ${t.ws} and category = 'learned_ranking'`;
  assertEquals([m.proposal_id, m.approved_by], [p.id, t.owner.id], "the memory names its suggestion and who approved it");
  assertEquals((await sql`select count(*)::int as n from public.brain_decision_events where workspace_id = ${t.ws}`)[0].n, 4, "the decisions stay as history");
  assertEquals((await memoryWrite(t.ws, t.owner, "retract", { memory_id: m.id, expected_version: m.version, reason: "we sell to software again" })).outcome, "ok");
  assertEquals(order(await orion(t, true)), order(settled), "retracting it restores the order");
  // Turning one of them back into a "Good fit" offers it again: the latest decision stands.
  assertEquals((await decide(t, t.owner, SOLD[0], "accepted", [])).status, 200);
  assertEquals(offered(await orion(t, true)).sort(), [...eligible, SOLD[0]]);
});

Deno.test("every reason a card can teach reaches the ranking once approved: industry, place, size and trigger", opts, async () => {
  for (const [feature, k, odd] of [
    ["industry_family", "software", { industry: "Software Development" }], ["place", "texas", { location: "Austin, Texas" }],
    ["size_band", "11-50", { size: "30" }], ["trigger", "funding", { trigger: true }],
  ] as const) {
    const t = await team(PROFILE);
    const { trigger, ...over } = { trigger: false, ...odd } as Partial<Co> & { trigger: boolean };
    await lead(t.ws, { name: "Aaa Company", industry: "Logistics", ...US, fit: 60, verdict: "qualified", ...over, ...(trigger ? { signal: await fundingSignal(t.ws, "Aaa Company") } : {}) });
    // A preference decides only between equals, so for "trigger" both have a current, one-source event of a different kind.
    await lead(t.ws, { name: "Bbb Company", industry: "Logistics", ...US, fit: 60, verdict: "qualified", ...(trigger ? { signal: await fundingSignal(t.ws, "Bbb Company", "single_source", "expansion") } : {}) });
    assertEquals(order(await orion(t, true)), ["Aaa Company", "Bbb Company"]);
    await memoryWrite(t.ws, t.owner, "set", learned(feature, k, "deprioritize"));
    const d = await orion(t, true);
    assertEquals(order(d), ["Bbb Company", "Aaa Company"], feature);
    assertEquals(offered(d).length, 2, "ranked lower, never removed");
  }
  // "Strong buying trigger" on a card is about the event that lead came from.
  const t = await team(PROFILE);
  await pipeline(t.ws);
  assertEquals(((await decide(t, t.editor, "Cargo Works", "accepted", ["strong_trigger"])).body.features as { trigger?: string }).trigger, "funding");
  assertEquals("trigger" in ((await decide(t, t.editor, "Bravo Freight", "accepted", [])).body.features as object), false, "no event, none invented");
});

Deno.test("approved context steers ORION; waiting, rejected and retracted context does not", opts, async () => {
  const t = await team(PROFILE);
  await pipeline(t.ws);
  const base = await orion(t, true);
  const suggest = async () => (await propose(t.ws, "orion", { ...exclusion("industry", "Logistics"), rationale: "suggested by an agent",
    evidence: [{ source_ref: "decision:1", observed_at: daysAgo(1) }], source_type: "agent_suggestion", confidence: "medium" })) as { proposal_id: string; outcome: string };
  const s = await suggest();
  assert(s.proposal_id, JSON.stringify(s));
  assertEquals(shown(await orion(t, true)), shown(base), "waiting: no effect");
  assertEquals((await review(t.ws, t.owner, s.proposal_id, "reject", { note: "we sell to logistics" })).outcome, "ok");
  assertEquals(shown(await orion(t, true)), shown(base), "rejected: no effect");

  // An approved priority explains and orders; it adds and removes nobody.
  const g = await memoryWrite(t.ws, t.owner, "set", { kind: "preference", category: "sales_priority", fact_key: "sales_priority.current", value_type: "text", value: "Win logistics customers in Ohio" }) as unknown as Memory;
  assert(g.memory_id, JSON.stringify(g));
  const d = await orion(t, true);
  assertEquals(order(d).slice(0, 3), ["Golf Software", "Cargo Works", "Bravo Freight"], "the priority's companies lead their tie");
  // This Brain declares no buying triggers, so nobody "serves" the goal; the funding event is not denied either.
  const fact = recommendationFact(d.recommendations!).text;
  assertStringIncludes(fact, 'is in the market of your goal "Win logistics customers in Ohio"');
  assertEquals([/no current buying trigger for it is stored/, /its current event is not one your goal or Company Brain names/].map((re) => (fact.match(new RegExp(re, "g")) ?? []).length), [1, 1], "Bravo Freight has no event; Cargo Works has one of a kind nobody named");
  assertEquals(offered(d).sort(), offered(base).sort());
  await memoryWrite(t.ws, t.owner, "retract", { memory_id: g.memory_id, expected_version: 1, reason: "done" });
  assertEquals(shown(await orion(t, true)), shown(base), "retracted: no effect");
});

Deno.test("only the stored account shows it: a place or an industry label means verify first, a verified headquarters excludes, in the cards, the list, the reply check and the fallback", opts, async () => {
  const t = await team(PROFILE), other = await team(PROFILE);
  for (const ws of [t.ws, other.ws]) {
    await lead(ws, { name: "Mercy Group", industry: "Hospitals and Health Care", fit: 90, verdict: "qualified", ...US });
    await lead(ws, { name: "Lucky Group", industry: "Gambling Facilities and Casinos", fit: 85, verdict: "qualified", ...US });
    await lead(ws, { name: "Lonestar Freight", industry: "Logistics", fit: 80, verdict: "qualified", size: "120", location: "Austin, Texas" });
    await lead(ws, { name: "Bravo Freight", industry: "Logistics", fit: 60, verdict: "qualified", ...US });
  }
  await memoryWrite(t.ws, t.owner, "set", exclusion("industry", "Hospitals"));
  await memoryWrite(t.ws, t.owner, "set", exclusion("geography", "Texas"));
  const before = await orion(t);
  assertEquals([offered(before), card(before, "Lonestar Freight").dimensions.decision.action], [["Bravo Freight"], "qualify_further"]);
  assertStringIncludes(card(before, "Lonestar Freight").not_recommended_because!, 'it may match your Company Brain exclusion "geography Texas"');
  await sql`update public.lead_candidates l set raw = jsonb_set(l.raw, '{agentory_pipeline,company_verification,facts}', ${sql.json({ headquarters: { value: "Austin, Texas, United States", status: "verified" } })})
    from public.accounts a where a.id = l.account_id and a.name = 'Lonestar Freight' and l.workspace_id = ${t.ws}`;
  const d = await orion(t);
  assertEquals(offered(d), ["Bravo Freight"]);
  assertStringIncludes(card(d, "Mercy Group").not_recommended_because!, 'it may match your Company Brain exclusion "industry Hospitals", but only a stored label or text says so');
  assertEquals([card(d, "Mercy Group").dimensions.decision.action, card(d, "Lonestar Freight").dimensions.decision.action], ["qualify_further", "exclude"]);
  assert(!/verified it meets/.test(card(d, "Mercy Group").why_it_matters.eligibility), "ATLAS's older verdict never checked this rule");
  assertEquals(card(d, "Lonestar Freight").not_recommended_because, 'excluded by your Company Brain rule "geography Texas"');
  assertStringIncludes(card(d, "Lucky Group").not_recommended_because!, '"industry Gambling"', "stated in the profile, not in memory");
  assertEquals(d.items.filter((i) => i.excluded_by).map((i) => i.subject).sort(), ["Lonestar Freight"], "the evidence says so too");
  // A reply that offers an excluded or unconfirmed company is caught, and the text shown instead does not offer it.
  const rules = { all: false, count: 2, sampleSize: d.items.length };
  assert(checkRankedList("1. Mercy Group\n2. Bravo Freight", d.lead_table!, rules).violations.some((v) => v.includes("NOT CONFIRMED")));
  assert(checkRankedList("1. Lonestar Freight\n2. Bravo Freight", d.lead_table!, rules).violations.some((v) => v.includes("excluded by the Company Brain")));
  const text = renderLeadTable(d.lead_table!, rules);
  assertStringIncludes(text, "1. **Bravo Freight**");
  assertStringIncludes(text, "Not recommended (excluded by your Company Brain): Lonestar Freight (geography Texas).");
  assertStringIncludes(text, 'Not recommended until ATLAS verifies them: Lucky Group (may match your exclusion "industry Gambling"), Mercy Group (may match your exclusion "industry Hospitals").');
  assertEquals(offered(await orion(other)).sort(), ["Bravo Freight", "Lonestar Freight", "Mercy Group"], "the other workspace has only its own profile rule");
});

Deno.test("each card cites its own stored evidence, dates its trigger, and says what is missing", opts, async () => {
  const t = await team(PROFILE);
  await pipeline(t.ws);
  const d = await orion(t);
  // ORION reads at most eight records here (seven leads and the best event), so the leading company is the one with a citable event.
  const golf = card(d, "Golf Software"), bravo = card(d, "Bravo Freight");
  assertEquals([golf.why_now.status, golf.why_now.date, golf.why_now.verification, golf.why_now.link], ["recent", daysAgo(6).slice(0, 10), "verified", "handoff"]);
  for (const n of [...golf.why_it_matters.refs, ...golf.why_now.refs]) assertEquals(d.items[n - 1].subject, "Golf Software", "each [E#] is about that company");
  assert(golf.why_now.refs.length === 1);
  assertEquals([golf.next_action.department, golf.next_action.requires_approval], ["ATLAS", true]);
  assertEquals([bravo.why_now.status, bravo.why_now.summary, bravo.next_action.department], ["none", null, "LISA"], "no trigger: say so, and look for one");
  const text = renderRecommendations(d.recommendations!);
  assertStringIncludes(text, "no buying trigger is stored for it");
  assertStringIncludes(text, "Product fit: not assessed");
  assert(!/pending freight|rejected freight/i.test(text));
});
