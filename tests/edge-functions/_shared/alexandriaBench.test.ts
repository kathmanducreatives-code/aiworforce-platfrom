// The reviewed Alexandria catalogue, the reference call policy and the offline comparison.
// Nothing here opens a socket: the test task runs these without network permission.
import { assert, assertEquals, assertNotEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { byId, CATALOGUE, worstCase } from "../../../scripts/alexandria-bench/catalogue.ts";
import { admit, type Approval, type CallRequest, purchaseKey, readResponse, settle } from "../../../scripts/alexandria-bench/policy.ts";
import { APPROVAL, chooseDomain, NOW, runAll, runCase, score } from "../../../scripts/alexandria-bench/run.ts";
import { type Scenario, SCENARIOS } from "../../../scripts/alexandria-bench/scenarios.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";

const NEWS = "predictleads/companies/news-events";
const req = (x: Partial<CallRequest> = {}): CallRequest => ({ workspaceId: APPROVAL.workspaceId, missionId: APPROVAL.missionId, planHash: APPROVAL.planHash, agent: "lisa", capability: NEWS, options: { company_id_or_domain: "a.example" }, ...x });
const refusal = async (r: CallRequest, a: Approval | null = APPROVAL, ledger = memoryLedger()) => { const x = await admit(r, a, ledger, NOW); return x.ok ? "allowed" : x.reason; };
const body = (item: unknown) => ({ success: true, data: { alexandria: [item], creditsCost: 0 } });

Deno.test("catalogue: every entry is coherent and no pilot tool is internal-only or returns contact values", () => {
  assertEquals(new Set(CATALOGUE.map((c) => c.id)).size, CATALOGUE.length);
  for (const c of CATALOGUE) {
    assert(/^[a-z0-9-]+\/[a-z0-9/_-]+$/.test(c.id), c.id);
    if (c.decision === "refused") assertEquals([c.agents.length, c.maxRecords], [0, 0], c.id);
    else assert(c.agents.length > 0 && c.maxRecords > 0, c.id);
    if (c.productUse === "internal_only") assertEquals(c.decision, "refused", c.id);
    if (c.decision === "pilot") assert(c.evidence !== "contact_value" && c.reuseDays > 0 && worstCase(c) <= 40, c.id);
    if (c.evidence === "contact_value") assertEquals(c.reuseDays, 0, c.id);
  }
});

Deno.test("catalogue and matrix document agree on ids, prices and decisions", async () => {
  const doc = await Deno.readTextFile(new URL("../../../docs/architecture/alexandria/ALEXANDRIA_PROVIDER_MATRIX.md", import.meta.url));
  for (const c of CATALOGUE) {
    const line = doc.split("\n").find((l) => l.startsWith("|") && l.includes(`\`${c.id}\``));
    assert(line, `missing from the matrix: ${c.id}`);
    if (c.decision !== "refused") assertStringIncludes(line, `| ${c.credits} / ${c.unit} |`, c.id);
  }
});

Deno.test("the product does not use this yet", async () => {
  const root = new URL("../../../supabase/functions/", import.meta.url);
  const walk = async (dir: URL): Promise<void> => {
    for await (const e of Deno.readDir(dir)) {
      if (e.isDirectory) await walk(new URL(`${e.name}/`, dir));
      else if (e.name.endsWith(".ts")) assert(!/alexandria/i.test(await Deno.readTextFile(new URL(e.name, dir))), e.name);
    }
  };
  await walk(root);
});

Deno.test("policy: everything that is not explicitly allowed is refused, before any reservation", async () => {
  const ledger = memoryLedger();
  const cases: [Partial<CallRequest>, Approval | null, string][] = [
    [{ capability: "someone/new-tool" }, APPROVAL, "not_reviewed"],
    [{ capability: "firecrawl/terms/accept" }, { ...APPROVAL, capabilities: ["firecrawl/terms/accept"] }, "refused_capability"],
    [{ capability: "fullenrich/contacts/work-email" }, { ...APPROVAL, capabilities: ["fullenrich/contacts/work-email"] }, "refused_capability"],
    [{ capability: "theirstack/jobs/search" }, { ...APPROVAL, capabilities: ["theirstack/jobs/search"] }, "refused_capability"],
    [{ agent: "orion" }, APPROVAL, "agent_not_allowed"],
    [{}, null, "no_approval"],
    [{ workspaceId: "other" }, APPROVAL, "no_approval"],
    [{ missionId: "other" }, APPROVAL, "no_approval"],
    [{ planHash: "edited" }, APPROVAL, "plan_changed"],
    [{}, { ...APPROVAL, capabilities: [] }, "capability_not_approved"],
    [{}, { ...APPROVAL, termsAccepted: [] }, "terms_not_accepted"],
    [{ quotedCredits: 11 }, APPROVAL, "price_changed"],
    [{ agent: "lyra", capability: "firecrawl-trends/trends/related_queries" }, { ...APPROVAL, purpose: "customer" }, "product_use_not_allowed"],
  ];
  for (const [r, a, want] of cases) assertEquals(await refusal(req(r), a, ledger), want);
  assertEquals(ledger.entries.size, 0);
  assertEquals(await refusal(req({ quotedCredits: 10 })), "allowed");
});

Deno.test("policy: the approved ceiling holds even when calls start together", async () => {
  const ledger = memoryLedger(), a = { ...APPROVAL, maxCredits: 25 };
  const out = await Promise.all(["a", "b", "c", "d"].map((d) => refusal(req({ options: { company_id_or_domain: `${d}.example` } }), a, ledger)));
  assertEquals(out.sort(), ["allowed", "allowed", "mission_cap", "mission_cap"].map((x) => x === "mission_cap" ? "provider_cap" : x).sort());
});

Deno.test("policy: two agents share one purchase, two customers never do", async () => {
  const lisa = await purchaseKey(req(), 7, NOW);
  assertEquals(await purchaseKey(req({ agent: "atlas", missionId: "m2", options: { company_id_or_domain: " A.Example " } }), 7, NOW), lisa);
  assertNotEquals(await purchaseKey(req({ workspaceId: "w2" }), 7, NOW), lisa);
  assertNotEquals(await purchaseKey(req({ options: { company_id_or_domain: "b.example" } }), 7, NOW), lisa);
  assertNotEquals(await purchaseKey(req(), 7, new Date(NOW.getTime() + 8 * 86_400_000)), lisa);
  // It is sent to Firecrawl, so it must fit their format and carry nothing readable.
  assert(/^[A-Za-z0-9._:-]{1,128}$/.test(lisa) && !lisa.includes("example"));

  const ledger = memoryLedger(), first = await admit(req(), APPROVAL, ledger, NOW);
  assert(first.ok && !first.replay);
  await settle(ledger, first.key, { kind: "found", data: { data: [1] }, credits: 10 });
  const second = await admit(req({ agent: "atlas" }), APPROVAL, ledger, NOW);
  assert(second.ok && second.replay && second.credits === 0);
});

Deno.test("responses: a failure is never read as 'nothing found', and an unreadable answer is never free", () => {
  assertEquals(readResponse(200, body({ creditsCost: 0, error: { code: "upstream" } })).kind, "provider_failed");
  assertEquals(readResponse(200, body({ creditsCost: 10, data: { data: [] } })), { kind: "nothing_found", credits: 10 });
  assertEquals(readResponse(200, body({ creditsCost: 1, data: { postings: [], count: 0 } })), { kind: "nothing_found", credits: 1 });
  assertEquals(readResponse(200, body({ creditsCost: 10, data: { data: [{}] } })).kind, "found");
  for (const bad of [null, {}, { data: {} }, { success: true, data: { alexandria: [] } }, body({ data: [1] })]) assertEquals(readResponse(200, bad).kind, "charge_unknown");
  assertEquals(readResponse("timeout", null).kind, "charge_unknown");
  assertEquals(readResponse(503, { code: "request_unresolved" }).kind, "charge_unknown");
  assertEquals(readResponse(403, { code: "THIRD_PARTY_DATA_TERMS_REQUIRED" }).kind, "needs_terms");
  assertEquals(readResponse(403, { code: "paid_plan_required" }).kind, "needs_plan");
  assertEquals(readResponse(402, {}).kind, "out_of_credits");
  // The same key still running is not a failure: it may yet be billed.
  assertEquals(readResponse(409, { code: "request_in_flight" }).kind, "charge_unknown");
});

Deno.test("responses: an uncertain charge stays held and is not bought again", async () => {
  const ledger = memoryLedger(), a = await admit(req(), APPROVAL, ledger, NOW);
  assert(a.ok);
  await settle(ledger, a.key, readResponse("timeout", null));
  assertEquals(await ledger.spent(APPROVAL.workspaceId, APPROVAL.missionId), 10);
  assertEquals(await refusal(req(), APPROVAL, ledger), "charge_uncertain");
});

Deno.test("identity: only one exact name match is accepted", () => {
  assertEquals(chooseDomain("Tarn Valley", [{ name: "Tarn Valley, Inc.", domain: "a.example" }]), "a.example");
  assertEquals(chooseDomain("Tarn Valley", [{ name: "Tarn Valley", domain: "a.example" }, { name: "Tarn Valley", domain: "b.example" }]), null);
  assertEquals(chooseDomain("Tarn Valley", [{ name: "Tarn Valley Foods", domain: "a.example" }]), null);
  assertEquals(chooseDomain("Tarn Valley", []), null);
});

Deno.test("comparison: more is decided, nothing is wrongly recommended, and nothing is bought twice", async () => {
  const r = await runAll(), row = (id: string) => r.enhanced.find((x) => x.id === id)!;
  const a = score(r.today), b = score(r.enhanced);
  assert(b.website_known > a.website_known && b.website_correct === b.website_known);
  assertEquals([b.act_wrong, b.dropped_wrongly], [0, 0]);
  assertEquals(row("manufacturing").level, "corroborated");
  assertEquals([row("logistics").level, row("logistics").sources], ["self_reported", 0]); // a copied release is not a second source
  assertEquals(row("biotech").level, "contradicted");
  assertEquals([row("energy").level, row("energy").status], ["contradicted", "drop"]);
  assertEquals([row("healthcare").domain, row("nonprofit").domain], [null, null]);
  assertEquals(row("hospitality").heldCredits, 10);
  assertEquals(row("construction").status, "check"); // a provider failure is not a verdict
  assertEquals(r.repeat.reduce((n, x) => n + x.credits + x.heldCredits, 0), 0);
  assertEquals(r.today.reduce((n, x) => n + x.credits, 0), 0);
});

Deno.test("scenarios: ten different industries, and only invented addresses", () => {
  assertEquals(new Set(SCENARIOS.map((s) => s.industry)).size, 10);
  for (const m of JSON.stringify(SCENARIOS).matchAll(/https?:\/\/([^/"]+)/g)) assert(/\.example$|^prnewswire\.com$|^boards\.greenhouse\.io$/.test(m[1]), m[1]);
  for (const s of SCENARIOS) for (const id of Object.keys(s.alexandria)) assertEquals(byId(id)?.decision, "pilot", id);
});

Deno.test("evidence: a feed repeating the same publisher, or the company's own filing, is not a second source", async () => {
  const base = SCENARIOS.find((s) => s.id === "manufacturing")!, NEWS_ID = "predictleads/companies/news-events";
  const same: Scenario = structuredClone(base);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (same.alexandria[NEWS_ID].body as any).data.alexandria[0].data.data[0].attributes.url = `https://${base.hits[0].domain}/another-page`;
  assertEquals((await runCase(same, "with_alexandria")).sources, 1);

  const raise: Scenario = structuredClone(SCENARIOS.find((s) => s.id === "biotech")!);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (raise.alexandria["sec-gov/filings/form_d_search"].body as any).data.alexandria[0].data.results[0].total_offering_usd = 12_000_000;
  const r = await runCase(raise, "with_alexandria");
  assertEquals(r.sources, 1);
  assertNotEquals(r.level, "corroborated");
});
