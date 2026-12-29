// The Verify panel shows the BACKEND's verification: the client readers are fed the REAL
// verify_plan / verify_run responses (verifyService.ts over the offline world, verifyWorld.ts),
// and the chat intent decides "verify what I have" from the words alone.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleVerifyRequest, parseVerifyRequest } from "../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { detectVerifyIntent } from "../../supabase/functions/_shared/leadPipeline/verifyIntent.ts";
import { planVerification, readLimit, readVerifyPlan, readVerifyRun, runVerification, factWords } from "../../src/lib/leadVerification.ts";
import type { Invoke } from "../../src/lib/strategyDiscovery.ts";
import { loadCompanyExclusions } from "../../supabase/functions/_shared/companyExclusions.ts";
import { brainDb, NOW, WS as RULES_WS } from "../fixtures/exclusionCases.ts";
import { PLAN, WS, world } from "../fixtures/verifyWorld.ts";

function invokeFor(d: ReturnType<typeof world>["d"]): { invoke: Invoke; bodies: unknown[] } {
  const bodies: unknown[] = [];
  const invoke = (async (name: string, body: unknown) => {
    assertEquals(name, "lead-pipeline");
    bodies.push(body);
    const req = parseVerifyRequest(body as Record<string, unknown>);
    if (!req) return { data: null, error: Object.assign(new Error("bad"), { context: new Response(JSON.stringify({ error: "invalid request" }), { status: 400 }) }) };
    const r = await handleVerifyRequest(req, d) as { status: number; body: unknown };
    if (r.status >= 300) return { data: null, error: Object.assign(new Error(`HTTP ${r.status}`), { context: new Response(JSON.stringify(r.body), { status: r.status }) }) };
    return { data: r.body, error: null };
  }) as Invoke;
  return { invoke, bodies };
}

Deno.test("chat intent: 'verify the ten companies from my previous discovery' is verification, never a new search", () => {
  for (const t of ["@ATLAS Verify the ten companies from my previous discovery.", "verify my leads", "Can you check those companies?", "re-verify the 5 companies from the last search", "qualify the companies from my latest discovery"]) {
    assert(detectVerifyIntent(t).verify, t);
  }
  assertEquals(detectVerifyIntent("@ATLAS Verify the ten companies from my previous discovery.").requestedCount, 10);
  for (const t of ["Find 10 new US manufacturers and verify them", "find more companies like the last ones", "verify my email address", "what's the weather", "check my calendar", "Find 10 companies in Texas"]) {
    assertEquals(detectVerifyIntent(t).verify, false, t);
  }
});

Deno.test("panel data: the plan and run views are the server's own figures; zero LeadOcean, zero Firecrawl", async () => {
  const w = world();
  const { invoke, bodies } = invokeFor(w.d);
  const p = await planVerification(invoke, WS, { plan_id: PLAN });
  assert(p.ok, p.ok ? "" : p.error);
  const plan = p.value!;
  assertEquals(plan.status, "ready");
  assertEquals(plan.companies.length, 5);
  // No limit was typed: the server offers its own worst case, rounded up to a cent.
  assert(plan.caps.apifyUsd >= plan.estimate.apifyUsd && plan.caps.apifyUsd < plan.estimate.apifyUsd + 0.01, JSON.stringify(plan.caps));
  assertEquals(plan.maxCaps, { apifyUsd: 1, modelUsd: 0.5 });
  assertEquals([plan.estimate.leadoceanRecords, plan.estimate.firecrawlCalls], [0, 0]);
  assert(plan.never.includes("LeadOcean records"));
  assertEquals((bodies[0] as Record<string, unknown>).action, "verify_plan");
  const r = await runVerification(invoke, WS, plan);
  assert(r.ok && r.value!.kind === "done", JSON.stringify(r));
  const view = (r.value as { kind: "done"; view: NonNullable<ReturnType<typeof readVerifyRun>> }).view;
  assertEquals(view.counts, { qualified: 1, pending: 3, rejected: 1 });
  const harbor = view.results.find((x) => x.name === "Harbor Kids")!;
  assertEquals(harbor.verdict, "rejected");
  assert(harbor.facts.businessModel.quote, "the rejection shows the company's own words");
  const kettle = view.results.find((x) => x.name === "Kettle Valve Works")!;
  assertStringIncludes(factWords(kettle.facts.industry.status), "corroborated");
  assertEquals([view.spend.leadoceanRecords, view.spend.firecrawlCalls], [0, 0]);
  assertEquals(view.updated, 5);
});

Deno.test("panel data: a server refusal is shown as the server said it; an unreadable response is an error, never zeros", async () => {
  const w = world({ apifyConnected: false });
  const { invoke } = invokeFor(w.d);
  const p = await planVerification(invoke, WS, { plan_id: PLAN });
  assert(p.ok);
  assertEquals(p.value!.status, "blocked");
  assertStringIncludes(p.value!.blockedReason!, "Apify is not connected");
  const r = await runVerification(invoke, WS, p.value!);
  assertEquals(r.ok, false, "a blocked plan has no approval to send");
  const other = await planVerification(invoke, WS, { lead_ids: ["00000000-0000-4000-8000-000000000099"] });
  assertEquals(other.ok, false);
  assertStringIncludes(other.error!, "not ATLAS discovery leads in this workspace");
  assertEquals(readVerifyPlan({ status: "ready" }), null);
  assertEquals(readVerifyRun({ status: "completed", counts: {} }), null);
});

Deno.test("limits: a typed limit is the signed limit; one below the worst case is blocked and buys nothing; bad amounts are refused in words", async () => {
  const w = world();
  const { invoke, bodies } = invokeFor(w.d);
  const one = { lead_ids: [w.rows[0].leadId] };
  const p = await planVerification(invoke, WS, one);
  assert(p.ok);
  assertEquals(p.value!.caps, { apifyUsd: 0.02, modelUsd: 0.01 }, "one company asks for cents, not $0.25");
  assertEquals("max_apify_usd" in (bodies[0] as object), false);
  const typed = await planVerification(invoke, WS, one, { apifyUsd: 0.03, modelUsd: 0.01 });
  assert(typed.ok);
  assertEquals([typed.value!.status, typed.value!.caps.apifyUsd], ["ready", 0.03]);
  const low = await planVerification(invoke, WS, one, { apifyUsd: 0.001 });
  assert(low.ok);
  assertEquals([low.value!.status, low.value!.approvalToken], ["blocked", null]);
  assertStringIncludes(low.value!.blockedReason!, "exceeds the $0.001 limit");
  assertEquals(w.ap.calls.length, 0);
  assertEquals(readLimit("0.03", 1), { ok: true, value: 0.03 });
  for (const [t, max] of [["", 1], ["abc", 1], ["-1", 1], ["2", 1]] as const) assertEquals(readLimit(t, max).ok, false, t);
});

const INVOICE = "apify refused the start (403): platform-feature-disabled — Too many outstanding invoices";
Deno.test("a provider refusal is shown with its reason, that nothing was charged, and what to do (pilot stage 1)", async () => {
  const w = world({ refuse: INVOICE });
  const { invoke } = invokeFor(w.d);
  const p = await planVerification(invoke, WS, { lead_ids: [w.rows[0].leadId] });
  const r = await runVerification(invoke, WS, p.value!);
  assert(r.ok && r.value!.kind === "done", JSON.stringify(r));
  const v = (r.value as { kind: "done"; view: NonNullable<ReturnType<typeof readVerifyRun>> }).view;
  assertEquals([v.status, v.counts.pending, v.spend.estimated.apifyUsd], ["partial", 1, 0]);
  assertEquals(v.problems, [{ provider: "Apify", step: "company records", detail: "platform-feature-disabled — Too many outstanding invoices",
    action: "Check billing in the Apify account whose key is connected to this workspace, then plan again.", charged: "no" }]);
  // A server from before this change sends no `problems`: the stored step reason is shown instead.
  const old = readVerifyRun({ status: "partial", counts: { pending: 1 }, results: { qualified: [], rejected: [], pending: [{ steps: [{ step: "record", outcome: "failed", reason: `x (${INVOICE})` }] }] }, spend: {}, stopped: ["company records: refused"] })!;
  assertStringIncludes(old.problems[0].detail, "Too many outstanding invoices");
  assertEquals(old.problems[0].charged, "unknown");
});

Deno.test("companies the team rejected are named as left out of the plan", async () => {
  const w = world();
  w.d.teamRejections = () => Promise.resolve({ readable: true, of: (c) => c.account_ids?.includes(w.rows[0].accountId) ? { at: "2026-12-20T00:00:00.000Z" } : null });
  const p = await planVerification(invokeFor(w.d).invoke, WS, { plan_id: PLAN });
  assert(p.ok, p.ok ? "" : p.error);
  assertEquals([p.value!.companies.length, p.value!.rejectedByTeam], [4, [w.rows[0].name!]]);
  const none = await planVerification(invokeFor(world().d).invoke, WS, { plan_id: PLAN });
  assertEquals(none.ok && none.value.rejectedByTeam, []);
  // Rejected between the plan and the run: the result names it too.
  w.d.teamRejections = () => Promise.resolve({ readable: true, of: (c) => c.account_ids?.some((x) => x === w.rows[0].accountId || x === w.rows[1].accountId) ? { at: "2026-12-27T00:00:00.000Z" } : null });
  const r = await runVerification(invokeFor(w.d).invoke, WS, p.value!);
  assert(r.ok && r.value.kind === "done", JSON.stringify(r));
  const v = (r.value as { kind: "done"; view: NonNullable<ReturnType<typeof readVerifyRun>> }).view;
  assertEquals([v.rejectedByTeam, v.results.some((x) => x.name === w.rows[1].name)], [[w.rows[1].name!], false]);
});

Deno.test("a company the Company Brain excludes is named with its rule, even when a person selected it", async () => {
  const w = world();
  const rules = (...r: [string, string][]) => { w.d.companyExclusions = () => loadCompanyExclusions(brainDb(r), RULES_WS, NOW); };
  rules(["company", "Kettle Valve Works"]);
  const kettle = w.rows.find((x) => x.name === "Kettle Valve Works")!, other = w.rows.find((x) => x !== kettle)!;
  const p = await planVerification(invokeFor(w.d).invoke, WS, { lead_ids: [kettle.leadId, other.leadId] });
  assert(p.ok, p.ok ? "" : p.error);
  assertEquals([p.value!.companies.map((c) => c.name), p.value!.excludedByBrain, p.value!.rejectedByTeam], [[other.name], ["Kettle Valve Works (company Kettle Valve Works)"], []]);
  // Alone, the check is refused in words, not shown as an empty plan.
  const alone = await planVerification(invokeFor(w.d).invoke, WS, { lead_ids: [kettle.leadId] });
  assertEquals([alone.ok, alone.ok ? null : alone.code], [false, "all_excluded_by_brain"]);
  assertStringIncludes(alone.ok ? "" : alone.error, "Company Brain excludes");
  // Excluded between the plan and the run: the result names it.
  rules();
  const both = await planVerification(invokeFor(w.d).invoke, WS, { lead_ids: [kettle.leadId, other.leadId] });
  assert(both.ok);
  assertEquals(both.value.excludedByBrain, []);
  rules(["company", "Kettle Valve Works"]);
  const r = await runVerification(invokeFor(w.d).invoke, WS, both.value);
  assert(r.ok && r.value.kind === "done", JSON.stringify(r));
  const v = (r.value as { kind: "done"; view: NonNullable<ReturnType<typeof readVerifyRun>> }).view;
  assertEquals([v.excludedByBrain.length, v.results.some((x) => x.name === kettle.name)], [1, false]);
});

Deno.test("a verification card in a conversation plans only after a click: opening the chat calls nothing", () => {
  // Planning reads the request with a model, and an old chat shows the card again (TEST, 2026-12-28).
  const read = (p: string) => Deno.readTextFileSync(new URL(`../../src/components/${p}`, import.meta.url));
  const uses = [...read("chat/workspace/ChatView.tsx").matchAll(/<VerifyLeadsPanel.*?\/>/g)].map((m) => m[0]);
  assertEquals(uses.map((u) => / waitForClick /.test(u)), [true]);
  assertStringIncludes(read("discovery/VerifyLeadsPanel.tsx"), "if (!waitForClick) { const t = setTimeout(() => void makePlan(), 0); return () => clearTimeout(t); }");
});
