// The Verify panel shows the BACKEND's verification: the client readers are fed the REAL
// verify_plan / verify_run responses (verifyService.ts over the offline world, verifyWorld.ts),
// and the chat intent decides "verify what I have" from the words alone.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleVerifyRequest, parseVerifyRequest } from "../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { detectVerifyIntent } from "../../supabase/functions/_shared/leadPipeline/verifyIntent.ts";
import { planVerification, readVerifyPlan, readVerifyRun, runVerification, factWords } from "../../src/lib/leadVerification.ts";
import type { Invoke } from "../../src/lib/strategyDiscovery.ts";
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
  assertEquals(plan.caps, { apifyUsd: 0.25, modelUsd: 0.10 });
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
