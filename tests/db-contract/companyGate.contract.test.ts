// WHO MAY BE CONTACTED OR ENRICHED, on real Postgres + PostgREST and through the real handlers.
//
// Outreach keeps its own order; excluded, rejected and proven-ineligible companies are never in it.
// The refusals below must come before any provider or model call and any credit reservation: the gateway
// answers only the local database and counts every other address asked for. All companies are fictional.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { captured, restoreServe } from "./lib/captureServe.ts";
import { mintJwt, REST_URL, sql, uuid } from "./lib/harness.ts";
import { as, key, memoryWrite, opts, person, team, type Person } from "./lib/brainMemory.ts";
import { contactableLeads, gateCompany, gateLeads } from "../../supabase/functions/_shared/companyGate.ts";
import { loadCompanyExclusions } from "../../supabase/functions/_shared/companyExclusions.ts";
import { ExclusionIndex } from "../../supabase/functions/_shared/leadPipeline/exclusions.ts";
import { loadExistingRecords, loadRejectedCompanies } from "../../supabase/functions/_shared/leadPipeline/history.ts";
import { loadTeamRejections } from "../../supabase/functions/_shared/teamRejections.ts";
import { recordDecisionAction, type ServiceDb } from "../../supabase/functions/_shared/brainStrategy/decisionActions.ts";
import { parseLeadMissionDeterministic } from "../../supabase/functions/_shared/leadMission.ts";
import { writeMemoryFromAgentResult } from "../../supabase/functions/_shared/memoryWriter.ts";
import { collectExecutiveContext } from "../../supabase/functions/_shared/executiveBriefContext.ts";

const GATEWAY = "http://supabase-gateway.test";
Deno.env.set("SUPABASE_URL", GATEWAY);
Deno.env.set("SUPABASE_ANON_KEY", await mintJwt("anon"));
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", await mintJwt("service_role"));
let signedIn = "", outside: string[] = [], rpcs: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input as string, init), url = new URL(req.url);
  if (req.url.startsWith(REST_URL)) return await realFetch(input, init);
  if (url.origin === GATEWAY && url.pathname === "/auth/v1/user") return Response.json({ id: signedIn, aud: "authenticated", role: "authenticated" });
  if (url.origin === GATEWAY && url.pathname.startsWith("/rest/v1/")) {
    if (url.pathname.includes("/rpc/")) rpcs.push(url.pathname.split("/rpc/")[1]);
    return await realFetch(`${REST_URL}${url.pathname.slice("/rest/v1".length)}${url.search}`, { method: req.method, headers: req.headers, body: req.body ? await req.text() : undefined });
  }
  outside.push(req.url);
  return Response.json({ error: "refused by the test gateway" }, { status: 403 });
}) as typeof fetch;
// Imported after the gateway is in place: the handlers wrap fetch with their own spending guard.
Deno.env.set("ORCHESTRATE_IMPORT_ONLY", "1");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe"); // no spend meter in this lane; the gate under test comes after it
Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
await import("../../supabase/functions/run-lead-action/index.ts");
await import("../../supabase/functions/unlock-founders/index.ts");
const { handleOrchestrate } = await import("../../supabase/functions/orchestrate/index.ts");
const [runLeadAction, unlockFounders] = captured;
restoreServe();

type Fn = (r: Request) => Response | Promise<Response>;
async function call(fn: Fn, p: Person, body: unknown) {
  signedIn = p.id; outside = []; rpcs = [];
  const res = await fn(new Request(`${GATEWAY}/functions/v1/x`, { method: "POST", headers: { Authorization: "Bearer user-session", "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}
const nothingSpent = () => { assertEquals(outside, [], "no provider or model was called"); assertEquals(rpcs.filter((r) => /credit|reserve|spend|admission/.test(r)), [], "no credit was reserved"); };

const PROFILE = { schema_version: 2, company: { name: "DockFlow (fictional)", description: "Dock scheduling software" },
  target_customer: { industries: ["Logistics"], geography: ["United States"], disqualifiers: { industries: ["Gambling"] } } };
const domainOf = (n: string) => `${n.toLowerCase().replace(/[^a-z]+/g, "")}.example`;
const linkedin = (n: string) => `https://www.linkedin.com/company/${n.toLowerCase().replace(/[^a-z]+/g, "-")}`;
const READY = { canonical_final_decision: "contact", contact_ready: true, source_url: "https://news.example/a", evidence_url: "https://news.example/b",
  decision_maker_profile_url: "https://linkedin.com/in/decision-maker", provider_provenance: { verified: true, level: "person" } };
async function lead(ws: string, name: string, o: { industry?: string; status?: string; verdict?: string; account?: string; checks?: unknown[]; verifiedDaysAgo?: number } = {}) {
  const [a] = o.account ? [{ id: o.account }] : await sql`insert into public.accounts (workspace_id, name, domain, industry, location, employee_count, linkedin_url)
    values (${ws}, ${name}, ${domainOf(name)}, ${o.industry ?? "Logistics"}, 'Columbus, Ohio', '120', ${linkedin(name)}) returning id`;
  const raw = { ...READY, company: name, ...(o.verdict ? { agentory_pipeline: { company_verification: { verdict: o.verdict, verified_at: new Date(Date.now() - (o.verifiedDaysAgo ?? 1) * 86_400_000).toISOString(), ...(o.checks ? { checks: o.checks } : {}) } } } : {}) };
  const [l] = await sql`insert into public.lead_candidates (workspace_id, account_id, status, fit_score, reason, raw)
    values (${ws}, ${a.id}, ${o.status ?? "new"}, 60, 'stored', ${sql.json(raw as never)}) returning id`;
  return { id: l.id as string, account: a.id as string, name };
}
const svc = async () => await as("service_role") as never;
const decide = async (ws: string, p: Person, name: string, outcome: "accepted" | "rejected") =>
  assertEquals((await recordDecisionAction(await svc() as unknown as ServiceDb, { workspace_id: ws, actor_id: p.id, session_id: p.session, subject_kind: "recommendation",
    subject_ref: domainOf(name), outcome, reason_code: null, source_surface: "orion_card", idempotency_key: key(), reasons: [] })).status, 200);

async function scene() {
  const t = await team(PROFILE);
  const good = await lead(t.ws, "Bravo Freight", { verdict: "qualified" });
  const unknown = await lead(t.ws, "Unchecked Freight");
  const turnedDown = await lead(t.ws, "Declined Freight", { verdict: "qualified" });
  const sibling = await lead(t.ws, "Declined Freight", { account: turnedDown.account });
  const casino = await lead(t.ws, "Lucky Group", { industry: "Gambling Facilities and Casinos", verdict: "qualified" });
  const failed = await lead(t.ws, "Failed Freight", { verdict: "rejected" });
  const closed = await lead(t.ws, "Closed Freight", { status: "disqualified", verdict: "qualified" });
  await decide(t.ws, t.editor, "Declined Freight", "rejected");
  return { t, good, unknown, turnedDown, sibling, casino, failed, closed, out: [turnedDown, sibling, casino, failed, closed] };
}

Deno.test("the gate: every reason, the outreach order kept, the other records of a company, and another workspace", opts, async () => {
  const s = await scene(), db = await svc();
  const given = [s.casino, s.unknown, s.turnedDown, s.failed, s.good, s.sibling, s.closed];
  const pick = await contactableLeads(db, s.t.ws, given);
  assertEquals([pick.ok, pick.leads.map((l) => l.name)], [true, ["Unchecked Freight", "Bravo Freight"]], "the order given, minus the blocked; unverified is not blocked");
  const why = new Map(pick.skipped.map((b) => [b.id, b.why]));
  assertStringIncludes(why.get(s.casino.id)!, 'may match your Company Brain exclusion "industry Gambling", but only a stored label or text says so: verify it with ATLAS first');
  assertStringIncludes(why.get(s.turnedDown.id)!, "rejected by a person on your team on ");
  assertStringIncludes(why.get(s.sibling.id)!, "rejected by a person on your team on ", "a second record of the same company");
  assertStringIncludes(why.get(s.failed.id)!, "rejected by ATLAS");
  assertStringIncludes(why.get(s.closed.id)!, 'saved status is "disqualified"');
  assertEquals((await contactableLeads(db, s.t.ws, [s.sibling])).leads, [], "named alone, its company is still weighed");

  const other = await team(PROFILE), theirs = await lead(other.ws, "Declined Freight", { verdict: "qualified" });
  assertEquals((await contactableLeads(db, other.ws, [theirs])).leads.length, 1, "another workspace's rejection does not apply");
  assertEquals((await contactableLeads(db, other.ws, [s.good])).leads, [], "another workspace's lead is not selectable");

  await decide(s.t.ws, s.t.owner, "Declined Freight", "accepted");
  assertEquals((await contactableLeads(db, s.t.ws, [s.turnedDown, s.sibling])).leads.length, 2, "a later Good fit lifts it");
  await memoryWrite(s.t.ws, s.t.owner, "set", { kind: "preference", category: "exclusions", fact_key: "exclusion.company:bravo freight", value_type: "object", value: { type: "company", value: "Bravo Freight" } });
  assertEquals((await contactableLeads(db, s.t.ws, [s.good])).leads, [], "an exclusion approved in Company Brain memory");
});

Deno.test("a label that names an exclusion waits for ATLAS, and only ATLAS's current check of that exclusion clears it", opts, async () => {
  const t = await team(PROFILE), db = await svc();
  const check = (id: string, result: string) => ({ criterion_id: id, dimension: "exclusion", result, reason: "the company's own website", actor: "firecrawl", evidence: [{ evidence_id: "w1", actor: "firecrawl", url: "https://site.example", observed_at: new Date().toISOString() }] });
  const casino = { industry: "Gambling Facilities and Casinos", verdict: "qualified" };
  const cleared = await lead(t.ws, "Cleared Freight", { ...casino, checks: [check("brain:exclusion:industry:gambling", "pass")] });
  const held = [
    await lead(t.ws, "Older Rule Freight", { ...casino, checks: [check("brain:exclusion:industry:crypto", "pass")] }),
    await lead(t.ws, "Undecided Freight", { ...casino, verdict: "pending", checks: [check("brain:exclusion:industry:gambling", "unknown")] }),
    await lead(t.ws, "Outdated Freight", { ...casino, verifiedDaysAgo: 200, checks: [check("brain:exclusion:industry:gambling", "pass")] }),
    await lead(t.ws, "Unverified Freight", { industry: casino.industry }),
  ];
  const pick = await contactableLeads(db, t.ws, [cleared, ...held]);
  assertEquals([pick.ok, pick.leads.map((l) => l.name), pick.skipped.length], [true, ["Cleared Freight"], 4]);
  assert(pick.skipped.every((b) => b.why.includes("verify it with ATLAS first")), JSON.stringify(pick.skipped));
  await decide(t.ws, t.owner, "Unverified Freight", "accepted");
  assertEquals((await contactableLeads(db, t.ws, [held[3]])).leads, [], "Good fit is an opinion about fit; it does not answer the exclusion");
  await memoryWrite(t.ws, t.owner, "set", { kind: "preference", category: "exclusions", fact_key: "exclusion.company:cleared freight", value_type: "object", value: { type: "company", value: "Cleared Freight" } });
  assertStringIncludes((await contactableLeads(db, t.ws, [cleared])).skipped[0].why, "excluded by your Company Brain rule", "naming the company itself still excludes it");
});

Deno.test("established exclusions and possible ones, read once for ORION, outreach and ATLAS", opts, async () => {
  const t = await team(PROFILE), db = await svc();
  const rule = (type: string, value: string) => memoryWrite(t.ws, t.owner, "set", { kind: "preference", category: "exclusions", fact_key: `exclusion.${type}:${value.toLowerCase()}`, value_type: "object", value: { type, value } });
  // The saved place is "Columbus, Ohio": a claim until ATLAS has verified the headquarters.
  const l = await lead(t.ws, "Placed Freight", { verdict: "qualified" }), twin = await lead(t.ws, "Twin Freight", { verdict: "qualified" });
  await rule("geography", "Ohio"); await rule("company", "Twin Freight LLC"); await rule("company", "gone.example");
  const why = Object.fromEntries((await contactableLeads(db, t.ws, [l, twin])).skipped.map((b) => [b.id, b.why]));
  assertStringIncludes(why[l.id], 'may match your Company Brain exclusion "geography Ohio"');
  assertStringIncludes(why[twin.id], 'close to your Company Brain exclusion "company Twin Freight LLC", but it may be a different company');
  const prove = (hq: string) => sql`update public.lead_candidates set raw = jsonb_set(raw, '{agentory_pipeline,company_verification,facts}', ${sql.json({ headquarters: { value: hq, status: "verified" } })}) where id = ${l.id}`;
  await prove("Columbus, Ohio, United States");
  assertStringIncludes((await contactableLeads(db, t.ws, [l])).skipped[0].why, 'excluded by your Company Brain rule "geography Ohio"');
  await prove("Austin, Texas, United States");
  assertEquals((await contactableLeads(db, t.ws, [l])).leads.length, 1, "a verified headquarters elsewhere settles it");
  const x = await loadCompanyExclusions(db, t.ws);
  assertEquals([x.readable, x.places, x.of({ name: "Any", domain: "eu.gone.example" })?.basis, x.of({ name: "Twin Freight", domain: null })?.basis, x.of({ name: "Bravo Freight", domain: "bravofreight.example" })],
    [true, ["Ohio"], "stated", "reported", null]);
});

Deno.test("a company known only by name or LinkedIn page is weighed the same", opts, async () => {
  const s = await scene(), db = await svc();
  const why = async (name: string | null, linkedinUrl: string | null = null) => { const g = await gateCompany(db, { workspaceId: s.t.ws, name, linkedinUrl }); assert(g.ok); return g.why; };
  assertEquals([await why("Bravo Freight"), await why("Never Seen Inc")], [null, null]);
  assertStringIncludes((await why("declined freight"))!, "rejected by a person");
  assertStringIncludes((await why("Another Spelling", linkedin("Declined Freight")))!, "rejected by a person");
  assertStringIncludes((await why("Lucky Group"))!, "industry Gambling");
  assertStringIncludes((await why("Failed Freight"))!, "rejected by ATLAS");
});

Deno.test("records that cannot be read stop the work", opts, async () => {
  const s = await scene(), real = await svc() as { from(t: string): unknown };
  for (const broken of ["brain_decision_events", "lead_candidates", "company_brain", "company_brain_memory"]) {
    const fail = (): unknown => new Proxy({}, { get: (_t, k) => k === "then" ? (f: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } }).then(f) : () => fail() });
    const db = { from: (t: string) => t === broken ? fail() : real.from(t) } as never;
    assertEquals(await gateLeads(db, { workspaceId: s.t.ws, leadIds: [s.good.id] }), { ok: false }, broken);
    if (broken !== "lead_candidates") assertEquals(await gateCompany(db, { workspaceId: s.t.ws, name: "Bravo Freight" }), { ok: false }, broken);
  }
});

Deno.test("every page of decisions is read, including decisions made at the same moment", opts, async () => {
  const t = await team(PROFILE), names = Array.from({ length: 7 }, (_, n) => `Paged ${"abcdefg"[n]} Freight`);
  for (const n of names) await lead(t.ws, n);
  for (const n of names) await decide(t.ws, t.editor, n, "rejected");
  await sql`alter table public.brain_decision_events disable trigger user`;
  try { await sql`update public.brain_decision_events set decided_at = '2026-12-01T10:00:00.123456Z' where workspace_id = ${t.ws} and subject_ref in ${sql(names.slice(0, 2).map(domainOf))}`; }
  finally { await sql`alter table public.brain_decision_events enable trigger user`; }
  const r = await loadTeamRejections(await svc(), t.ws, [], 3);
  assertEquals([r.readable, names.filter((n) => r.of({ domain: domainOf(n) })).length], [true, 7]);
});

Deno.test("PENN drafts: a blocked company's draft is dropped and each other draft stays with its own lead", opts, async () => {
  const s = await scene();
  const write = async (ids: string[]) => {
    await sql`delete from public.outreach_drafts where workspace_id = ${s.t.ws}`;
    const [plan] = await sql`insert into public.task_plans (workspace_id, user_id, goal, user_instruction, status) values (${s.t.ws}, ${s.t.owner.id}, 'draft', 'draft', 'running') returning id`;
    await writeMemoryFromAgentResult({ admin: await svc(), workspace_id: s.t.ws, plan_id: plan.id, task_id: null as never, agent_slug: "penn",
      output_text: JSON.stringify(ids.map((id) => ({ subject: "Hi", body: `for ${id}`, lead_id: id }))), lead_candidate_ids: ids });
    return await sql`select lead_candidate_id, body from public.outreach_drafts where workspace_id = ${s.t.ws} order by created_at`;
  };
  const kept = await write([s.turnedDown.id, s.good.id, s.casino.id, s.unknown.id, s.failed.id, s.closed.id]);
  assertEquals(kept.map((d) => [d.lead_candidate_id, d.body]).sort(), [s.good.id, s.unknown.id].map((id) => [id, `for ${id}`]).sort());
});

Deno.test("the executive brief does not list a company a person turned down", opts, async () => {
  const s = await scene();
  const names = (await collectExecutiveContext(await svc(), s.t.ws, {})).leads.map((l) => l.account_name);
  assert(names.includes("Bravo Freight") && !names.includes("Declined Freight"), names.join());
});

Deno.test("run-lead-action: research, people search, contact lookup and drafts are refused before anything is spent", opts, async () => {
  const s = await scene();
  await sql`insert into public.agents (workspace_id, slug, name, role_prompt, department) select ${s.t.ws}, x, x, 'test', 'research' from unnest(array['scout','hawk','penn','aria']) x on conflict do nothing`;
  for (const lead_action of ["research_company", "find_decision_makers", "find_contact_details", "generate_outreach"]) for (const l of s.out) {
    const r = await call(runLeadAction, s.t.owner, { workspace_id: s.t.ws, tool_input: { lead_action, lead_candidate_ids: [s.good.id, l.id] } });
    assertEquals([r.status, r.body.error], [409, "companies_not_contactable"], `${lead_action} ${l.name}: ${JSON.stringify(r.body)}`);
    assertStringIncludes(String(r.body.message), l.name);
    nothingSpent();
    const [row] = await sql`select status, error_message from public.tasks where id = ${r.body.task_id as string}`;
    assertEquals([row.status, row.error_message], ["failed", "companies_not_contactable"]);
  }
});

// Orchestrate refuses any lead work without a mission first (422); this request has one, so the gate decides.
const MISSION = parseLeadMissionDeterministic("Find 3 logistics companies in the United States");
Deno.test("orchestrate: an outreach request that names a blocked lead creates no plan", opts, async () => {
  const s = await scene();
  const ask = (ids: string[]) => call(handleOrchestrate, s.t.owner, { workspace_id: s.t.ws, user_instruction: "Draft outreach for these leads", lead_mission: MISSION, tool_input: { intent: "draft_outreach", lead_candidate_ids: ids, max_results: ids.length } });
  for (const l of s.out) {
    const r = await ask([s.good.id, l.id]);
    assertEquals([r.status, r.body.error], [409, "companies_not_contactable"], JSON.stringify(r.body));
    assertStringIncludes(String(r.body.details), l.name);
    nothingSpent();
  }
  assertEquals((await sql`select count(*)::int as n from public.task_plans where workspace_id = ${s.t.ws}`)[0].n, 0);
});

Deno.test("unlock-founders: a paid founder lookup is refused before credits are reserved; an allowed company still reaches the ledger", opts, async () => {
  const s = await scene();
  const task = async (name: string) => {
    const result = { workbench_pool: { rows: [{ company_key: "c1", company_name: name, recommended_action: "contact", brain_decision: "qualified" }] },
      lead_resume_checkpoint: { version: "lead-resume-state-v1", companies: [{ company_key: "c1", company_name: name, linkedin_company_url: linkedin(name) }] } };
    const [t] = await sql`insert into public.tasks (workspace_id, user_id, agent_slug, status, result) values (${s.t.ws}, ${s.t.owner.id}, 'scout', 'completed', ${sql.json(result)}) returning id`;
    return t.id as string;
  };
  for (const l of [s.turnedDown, s.casino, s.failed, s.closed]) {
    const r = await call(unlockFounders, s.t.owner, { task_id: await task(l.name), company_key: "c1", unlock_type: "founder_unlock" });
    assertEquals([r.status, r.body.error], [409, "company_not_contactable"], `${l.name}: ${JSON.stringify(r.body)}`);
    nothingSpent();
  }
  await call(unlockFounders, s.t.owner, { task_id: await task("Bravo Freight"), company_key: "c1", unlock_type: "founder_unlock" });
  assert(rpcs.includes("credits_reserve"), "the gate let the allowed company through");
});

Deno.test("ATLAS discovery: a rejected company is known by its LinkedIn page even past the first 1,000 saved companies", opts, async () => {
  const t = await team(PROFILE), db = await svc(), now = new Date();
  await sql`insert into public.accounts (workspace_id, name, domain) select ${t.ws}, 'Filler ' || n, 'filler' || n || '.example' from generate_series(1, 1100) n`;
  const no = await lead(t.ws, "Declined Freight", { verdict: "qualified" });
  // The last page: rows are read in id order.
  await sql`update public.lead_candidates set account_id = null where id = ${no.id}`;
  const last = "ffffffff-ffff-4fff-bfff-" + crypto.randomUUID().slice(-12);
  await sql`update public.accounts set id = ${last} where id = ${no.account}`;
  await sql`update public.lead_candidates set account_id = ${last} where id = ${no.id}`;
  await decide(t.ws, t.editor, "Declined Freight", "rejected");
  const ask = async () => {
    const records = await loadExistingRecords(db, t.ws, now), rejections = await loadRejectedCompanies(db, t.ws, now);
    assertEquals([rejections.readable, records.filter((r) => r.kind === "account").length], [true, 1101]);
    return new ExclusionIndex(records, () => now, rejections).company({ domains: [], linkedinUrls: [linkedin("Declined Freight")], providerIds: [] }).rejectedByTeam;
  };
  assert(await ask(), "found by its LinkedIn page; the decision is stored under its website");
  await decide(t.ws, t.owner, "Declined Freight", "accepted");
  assertEquals(await ask(), null, "Good fit brings it back");
});
