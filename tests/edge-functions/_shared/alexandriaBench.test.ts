// The reviewed Alexandria catalogue and the offline comparison. The product module: discoveryProviders/alexandria.test.ts.
// Nothing here opens a socket: the test task runs these without network permission.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { byId, CATALOGUE, worstCase } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { runAll, runCase, score } from "../../../scripts/alexandria-bench/run.ts";
import { type Scenario, SCENARIOS } from "../../../scripts/alexandria-bench/scenarios.ts";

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

Deno.test("comparison: more is decided, nothing is wrongly recommended, and nothing is bought twice", async () => {
  const r = await runAll(), row = (id: string) => r.enhanced.find((x) => x.id === id)!;
  const a = score(r.today), b = score(r.enhanced);
  assert(b.website_known > a.website_known && b.website_correct === b.website_known);
  assertEquals([b.act_wrong, b.dropped_wrongly], [0, 0]);
  assertEquals(row("manufacturing").level, "corroborated");
  assertEquals([row("logistics").level, row("logistics").sources], ["self_reported", 0]); // a copied release is not a second source
  assertEquals(row("biotech").level, "self_reported"); // a part-sold round is not a contradiction
  assert(row("biotech").notes.some((n) => n.includes("may be another filing")));
  assertEquals([row("energy").level, row("energy").status], ["contradicted", "drop"]);
  assertEquals([row("healthcare").domain, row("nonprofit").domain], [null, null]);
  assertEquals(row("hospitality").heldCredits, 10);
  assertEquals(row("construction").status, "check"); // a provider failure is not a verdict
  assertEquals(r.repeat.reduce((n, x) => n + x.credits + x.heldCredits, 0), 0);
  assertEquals(r.today.reduce((n, x) => n + x.credits, 0), 0);
});

Deno.test("scenarios: ten different industries, and only invented addresses", () => {
  assertEquals(new Set(SCENARIOS.map((s) => s.industry)).size, 10);
  for (const m of JSON.stringify(SCENARIOS).matchAll(/https?:\/\/([^/"]+)/g)) assert(/\.example$|^prnewswire\.com$|^boards\.greenhouse\.io$|^www\.sec\.gov$/.test(m[1]), m[1]);
  for (const s of SCENARIOS) for (const id of Object.keys(s.alexandria)) assertEquals(byId(id)?.decision, "pilot", id);
});

Deno.test("evidence: a feed repeating the same publisher is not a second source", async () => {
  const base = SCENARIOS.find((s) => s.id === "manufacturing")!, NEWS_ID = "predictleads/companies/news-events";
  const same: Scenario = structuredClone(base);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (same.alexandria[NEWS_ID].body as any).data.alexandria[0].data.included[1].attributes.url = `https://${base.hits[0].domain}/another-page`;
  assertEquals((await runCase(same, "with_alexandria")).sources, 1);
});
