// LISA V2.2 · FINAL ACCEPTANCE CHECKS (offline, no paid call, no write).
//   3. Scoped figures, projections, dates, uncertainty and CONFLICTING evidence are preserved: two read
//      sources of one project that state different figures keep both statements, and no reader holds
//      either value (it stays a research gap) — in a run and at read time.
//   5. Turning LISA_SOURCE_READING_ENABLED off after acceptance never hides or discards facts already
//      read: readers do not consult the flag, and the stored-event RPC never rewrites facts.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import * as F from "./v22Fixtures.ts";
import { brainFrom, memoryStore } from "./lisaFixtures.ts";
import { runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget, fixturePageSource, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { RunCostMeter } from "../../../../supabase/functions/_shared/lisa/costModel.ts";
import { companyHeadcount, factDisagreements, type EventFactsV1, type FactV1 } from "../../../../supabase/functions/_shared/lisa/eventFacts.ts";
import { recordArgs } from "../../../../supabase/functions/_shared/lisa/persistence.ts";
import { canonicalRows } from "../../../../supabase/functions/_shared/lisa/canonical.ts";
import { sourceReadingEnabled } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { runCaps } from "../../../../supabase/functions/lisa-monitor/handler.ts";
import { heldFacts, researchNeeds, type CanonicalSignalRow } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import { lisaEvidence } from "../../../../supabase/functions/_shared/leadPipeline/lisaHeldEvidence.ts";
import type { LisaSignal, SearchHit } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { HIST_HITS, HIST_NOW } from "./historicalAudit.ts";
import { extract } from "../../../../supabase/functions/_shared/lisa/extract.ts";

const BRAIN = brainFrom({ industries: ["Manufacturing"], geography: ["United States"] });
const DISPATCH_URL = F.BAYER_HITS[0].url!;
const OTHER_COUNT = "The company employs approximately 100,000 people worldwide.";
const DISPATCH_PAGE = F.BAYER_PAGE.replace("The company employs approximately 88,000 people worldwide.", OTHER_COUNT);
const DISPATCH_FACTS = { ...F.BAYER_FACTS, facts: F.BAYER_FACTS.facts.map((f) => f.field === "employee_count" ? { ...f, value: 100000, excerpt: OTHER_COUNT } : f) };

// Two snippets that name different places ("in Columbus" vs "in New Albany") are two candidate events,
// so BOTH pages are read; the read facts then show one project (same city and investment) and merge them.
const TWO_HITS: SearchHit[] = [
  { url: DISPATCH_URL, kind: "news", published_at: "2026-10-02", title: "Bayer to build $2.2 billion manufacturing plant in Columbus",
    description: "Bayer will build a new manufacturing plant in Columbus, Ohio, investing $2.2 billion." },
  F.BAYER_HITS[2],
];
async function twoSourceScan(facts: Record<string, unknown>, hits: SearchHit[] = TWO_HITS, pages: Record<string, string> = { [F.BAYER_URL]: F.BAYER_PAGE, [DISPATCH_URL]: DISPATCH_PAGE }) {
  let first = true;
  const r = await runPass({ workspace_id: "ws", subject: F.MARKET, brain: BRAIN, store: memoryStore(),
    source: fixtureSource(() => { const h = first ? hits : []; first = false; return { hits: h, error: null, credits: 2 }; }),
    budget: countingBudget(30), now: F.NOW, method: "lisa_v2_on_demand",
    meter: new RunCostMeter({ max_requests: 12, max_usd: 1, max_pages: 6, max_model_usd: 0.03 }, F.NOW),
    reader: { pages: fixturePageSource(pages), model: F.fakeModel(facts), budget: countingBudget(30) },
    max_pages: 6 });
  return r.signals.filter((s) => s.company_name === "Bayer");
}
async function stored(s: LisaSignal, id: string): Promise<CanonicalSignalRow & { id: string; dedupe_key: string; subject_type: string }> {
  const a = await recordArgs(s);
  const ev = a.p_event as Record<string, unknown>;
  return { id, workspace_id: "ws", signal_type: String(ev.signal_type), lifecycle_status: "active", subject_type: "company",
    subject_key: String(ev.subject_key), dedupe_key: String(ev.dedupe_key), observed_at: F.NOW.toISOString(),
    normalized_value: ev.normalized_value as Record<string, unknown> } as never;
}
const fact = (o: Partial<FactV1>): FactV1 => ({ field: "employee_count", value: 100, unit: null, scope: "global", precision: null, qualifier: "exact",
  what: null, entity: null, excerpt: "…", source_url: "https://a.example/x", ...o });
const factsWith = (domain: string, list: FactV1[]): EventFactsV1 => ({ version: "lisa-facts-v1", source_url: `https://${domain}/x`, source_domain: domain,
  source_class: "independent_reporting", read_at: F.NOW.toISOString(), model: null, facts: list, inferred_triggers: [], unknown: [], rejected: {} } as unknown as EventFactsV1);

Deno.test("check 3 · what counts as a disagreement: same field, scope, qualifier and precision only", () => {
  const a = factsWith("a.example", [fact({ value: 88000 })]);
  assertEquals(factDisagreements(a, factsWith("b.example", [fact({ value: 100000 })])).length, 1, "88,000 vs 100,000 worldwide");
  assertEquals(factDisagreements(a, factsWith("b.example", [fact({ value: 90000 })])).length, 0, "within 10% is the same figure");
  assertEquals(factDisagreements(a, factsWith("b.example", [fact({ value: 30, scope: "country" })])).length, 0, "a scoped figure is a different fact");
  assertEquals(factDisagreements(a, factsWith("b.example", [fact({ value: 120000, qualifier: "planned" })])).length, 0, "a projection is a different fact");
  const d1 = factsWith("a.example", [fact({ field: "announcement_date", value: "2026-10-02", scope: null, precision: "day" })]);
  assertEquals(factDisagreements(d1, factsWith("b.example", [fact({ field: "announcement_date", value: "2026-10-03", scope: null, precision: "day" })])).length, 1);
  assertEquals(factDisagreements(d1, factsWith("b.example", [fact({ field: "announcement_date", value: "2026-10", scope: null, precision: "month" })])).length, 0,
    "a less precise date is not a contradiction");
});

Deno.test("check 3 · two read sources of ONE project stating different headcounts: one event, both statements kept, neither held", async () => {
  const [s] = await twoSourceScan({ [F.BAYER_URL]: F.BAYER_FACTS, [DISPATCH_URL]: DISPATCH_FACTS });
  assert(s, "one Bayer event");
  const counts = s.facts!.facts.filter((f) => f.field === "employee_count").map((f) => f.value).sort();
  assertEquals(counts, [100000, 88000].sort(), "both figures are kept with their own passages");
  const c = s.facts!.conflicts!.find((x) => x.field === "employee_count")!;
  assertEquals(c.statements.map((st) => st.value).sort(), [100000, 88000].sort());
  assert(c.statements.every((st) => st.excerpt && st.source_url), "each statement keeps its verbatim passage and source");
  assertEquals(companyHeadcount(s.facts, "Bayer"), null, "neither figure is stored as the company's headcount");
  // Undisputed facts are untouched: the planned 600 site jobs, the investment and the date.
  assertEquals(s.facts!.facts.filter((f) => f.field === "planned_jobs").map((f) => [f.value, f.scope, f.qualifier]), [[600, "site", "approximate"]]);
  assertEquals(s.event_date, "2026-10-02");
  // Stored: the disagreement travels with the row; ATLAS holds no size and lists it as contradictory.
  const row = await stored(s, "sig-bayer");
  const lisa = (row.normalized_value as { lisa: { company: Record<string, unknown>; facts: { conflicts: unknown[] } } }).lisa;
  assertFalse("employee_count" in lisa.company);
  assertEquals(lisa.facts.conflicts.length, 1);
  const held = heldFacts(row)!;
  assertFalse("employee_count" in held.facts, "a disputed figure is never held");
  assert("investment" in held.facts, "an undisputed fact is still held");
  assert(researchNeeds(row, F.NOW).some((n) => n.field === "employee_count" && n.reason === "contradictory"));
  const reuse = lisaEvidence({ leadId: "l", name: "Bayer", domain: "bayer.com" }, { signal_id: "sig-bayer", held, contradicted: false }, F.NOW);
  assertFalse(reuse.items.some((i) => i.dimension === "company_size_band"), "ATLAS gets no size from a disputed figure");
  assert(reuse.gaps.some((g) => g.dimension === "company_size"), "it stays a research gap");
});

Deno.test("check 3 · the same disagreement between two STORED rows folded at read time is kept on the representative", async () => {
  const one = await twoSourceScan({ [F.BAYER_URL]: F.BAYER_FACTS }, [F.BAYER_HITS[2]]);
  const two = await twoSourceScan({ [F.BAYER_URL]: DISPATCH_FACTS }, [F.BAYER_HITS[2]], { [F.BAYER_URL]: DISPATCH_PAGE });
  const a = await stored(one[0], "row-a"), b = await stored(two[0], "row-b");
  b.dedupe_key = `${b.dedupe_key}-older`; // a historical second key for the same project
  (b.normalized_value as { lisa: Record<string, unknown> }).lisa.supersedes_keys = undefined;
  (a.normalized_value as { lisa: Record<string, unknown> }).lisa.supersedes_keys = [b.dedupe_key];
  const before = JSON.stringify([a, b]);
  const out = canonicalRows([a, b]);
  const [rep] = out;
  const conflicts = (rep.normalized_value as { lisa: { facts: EventFactsV1 } }).lisa.facts.conflicts ?? [];
  assertEquals(conflicts.map((c) => c.field), ["employee_count"]);
  assertFalse("employee_count" in heldFacts(rep)!.facts);
  assertEquals(JSON.stringify([a, b]), before, "stored rows are not modified");
});

Deno.test("check 5 · with source reading OFF, facts already read are still read and reused; nothing is re-read or bought", async () => {
  const [s] = await twoSourceScan({ [F.BAYER_URL]: F.BAYER_FACTS }, [F.BAYER_HITS[2]]);
  const row = await stored(s, "sig-bayer");
  const off = (k: string) => (k === "LISA_SOURCE_READING_ENABLED" ? undefined : undefined);
  assertFalse(sourceReadingEnabled(off));
  assertEquals(runCaps(off).max_pages, 0, "a new scan reads no page");
  assertEquals(runCaps(off).max_model_usd, 0, "and spends no model money");
  const held = heldFacts(row)!;
  assertEquals(held.facts.employee_count.value, 88000, "the stored, grounded fact is still held");
  const reuse = lisaEvidence({ leadId: "l", name: "Bayer", domain: "bayer.com" }, { signal_id: "sig-bayer", held, contradicted: false }, F.NOW);
  assert(reuse.items.some((i) => i.dimension === "company_size_band" && i.status === "proven"), "ATLAS still reuses it");
});

Deno.test("check 5 · no reader consults the reading flag, and the stored-event RPC never rewrites facts or the assessment", () => {
  const root = new URL("../../../../", import.meta.url);
  const read = (p: string) => Deno.readTextFileSync(new URL(p, root));
  for (const p of ["supabase/functions/_shared/signalHandoff.ts", "supabase/functions/_shared/leadPipeline/lisaHeldEvidence.ts",
    "supabase/functions/_shared/leadPipeline/verifyExisting.ts", "supabase/functions/lead-pipeline/index.ts",
    "supabase/functions/_shared/lisa/canonical.ts", "supabase/functions/_shared/lisa/canonicalRead.ts", "supabase/functions/_shared/lisa/reads.ts",
    "supabase/functions/_shared/lisa/weekly.ts", "supabase/functions/_shared/orionWorkspaceFacts.ts", "supabase/functions/_shared/readSurface.ts",
    "supabase/functions/pilot-chat/index.ts", "src/lib/signalEventsFeed.ts"]) {
    assertFalse(/LISA_SOURCE_READING_ENABLED|sourceReadingEnabled/.test(read(p)), `${p} must not depend on the reading flag`);
  }
  const sql = read("supabase/migrations-held/20261111120000_lisa_signal_engine.sql");
  const fn = sql.slice(sql.search(/function public\.lisa_record_signal/i), sql.indexOf("revoke all on function public.lisa_record_signal"));
  assert(/on conflict \(workspace_id, dedupe_key\) do nothing/.test(fn), "an existing event is never replaced on insert");
  const update = fn.slice(fn.indexOf("update public.signal_events se"));
  assert(update.length > 50);
  assertFalse(/\{lisa,facts\}|\{lisa,assessment\}|normalized_value\s*=\s*coalesce\(p_event/.test(update), "the update touches only relevance and verification");
  assert(/'\{lisa,relevance\}'/.test(update) && /'\{lisa,verification\}'/.test(update));
});

// ── Final check A · unresolved headline names stay eligible for bounded reading; malformed names never persist ──
// The historical Fastenal, stow and Nestlé hits yield malformed headline names ("Slated", "Group", "USA").
// Each stays an UNRESOLVED candidate (never discarded at extraction), is shortlisted for reading inside the
// page cap, and becomes a company only under the name its own page states. Without reading it is dropped as
// identity_unresolved; nothing is stored under the malformed name.
const HOST = (re: RegExp) => HIST_HITS.find((h) => re.test(h.url!))!.url!;
// The same article appears under www. and bare hosts; compare read pages by path.
const readPage = (calls: string[], url: string) => calls.some((c) => new URL(c).pathname === new URL(url).pathname);
const STOW = HOST(/ajot/), FASTENAL = HOST(/fastenal/), NESTLE = HOST(/nestleusa/);
const MALFORMED = ["Group", "Slated", "USA", "Energy", "Trump Administration", ""];
const STOW_EX = "stow Group has opened its first U.S. manufacturing plant in Georgia.";
const FAS_EX = "Fastenal Company will break ground on a new Southeast U.S. distribution facility.";
const NES_EX = "Nestlé USA opened its largest distribution center in Arvin, California.";
const body = (ex: string) => `# Announcement\n\n${ex} The project adds capacity for the region and is expected to create new jobs once operations ramp up over the coming year. Officials welcomed the investment.`;
const bothHosts = <T>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).flatMap(([u, v]) => [[u, v], [u.replace("://www.", "://"), v]]));
const PAGES: Record<string, string> = bothHosts({ [STOW]: body(STOW_EX), [FASTENAL]: body(FAS_EX), [NESTLE]: body(NES_EX) });
const named = (name: string, type: string, ex: string) => ({ facts: [
  { field: "company_name", value: name, unit: null, scope: null, precision: null, what: null, entity: null, excerpt: ex },
  { field: "event_type", value: type, unit: null, scope: null, precision: null, what: null, entity: null, excerpt: ex }], inferred_triggers: [], unknown: [] });
const ANSWERS = bothHosts({ [STOW]: named("stow Group", "new_manufacturing_facility", STOW_EX), [FASTENAL]: named("Fastenal", "distribution_or_warehouse", FAS_EX),
  [NESTLE]: named("Nestlé USA", "distribution_or_warehouse", NES_EX) });
async function historicalScan(subject: typeof F.MARKET, read: boolean) {
  let first = true;
  const model = F.fakeModel(ANSWERS);
  const r = await runPass({ workspace_id: "ws", subject, brain: BRAIN, store: memoryStore(),
    source: fixtureSource(() => { const h = first ? HIST_HITS : []; first = false; return { hits: h, error: null, credits: 2 }; }),
    budget: countingBudget(30), now: HIST_NOW, method: "lisa_v2_on_demand",
    meter: new RunCostMeter({ max_requests: 12, max_usd: 1, max_pages: 6, max_model_usd: 0.03 }, HIST_NOW),
    ...(read ? { reader: { pages: fixturePageSource(PAGES), model, budget: countingBudget(30) }, max_pages: 6 } : {}) });
  return { r, model, names: r.signals.map((x) => x.company_name) };
}
const ANY_FACILITY = { ...F.MARKET, scope: { ...F.MARKET.scope, facility_types: undefined } } as typeof F.MARKET;

Deno.test("check A · cheap extraction never discards the Fastenal, stow and Nestlé hits: named from their headline, or kept UNRESOLVED", () => {
  // Since 2026-12-26 the first two are named from the headline itself; Nestlé ("USA") still needs its page.
  for (const [url, status, name] of [[STOW, "candidate", "stow Group"], [FASTENAL, "candidate", "Fastenal"], [NESTLE, "unresolved", null]] as const) {
    const ex = extract(HIST_HITS.find((h) => h.url === url)!, F.MARKET, "expansion");
    assertEquals(ex.dropped, [], url);
    assertEquals(ex.observations.length, 1, url);
    assertEquals(ex.observations[0].identity?.status, status, url);
    if (name) assertEquals(ex.observations[0].company_name, name);
  }
  // The stow headline is a manufacturing plant; a markdown heading in the snippet no longer merges it with
  // "warehouse automation" text, which had classified it as a distribution center (out of a plants-only scope).
  assertEquals(extract(HIST_HITS.find((h) => h.url === STOW)!, F.MARKET, "expansion").observations[0].attributes.facility, "plant");
});

Deno.test("check A · plants-only plan, 6-page cap: the stow plant is stored only under its real name, read or not", async () => {
  const { r, names } = await historicalScan(F.MARKET, true);
  assert(r.counts.reading!.pages_read <= 6);
  assert(names.includes("stow Group"));
  for (const bad of MALFORMED) assertFalse(names.includes(bad), `never stored as "${bad}"`);
});

Deno.test("check A · Fastenal and Nestlé stay on the reading list; under the 6-page cap they are deferred, not stored", async () => {
  // At the acceptance caps they rank below official and multi-source candidates (Fastenal 7th under an
  // any-facility plan; Nestlé is dated before the window; both are distribution centers, so a plants-only
  // plan ranks them last). Deferred candidates are counted and never stored under a malformed name.
  const capped = await historicalScan(ANY_FACILITY, true);
  assertEquals(capped.r.counts.reading!.planned, 6);
  assert(capped.r.counts.reading!.deferred > 0);
  for (const bad of MALFORMED) assertFalse(capped.names.includes(bad), `never stored as "${bad}"`);
  // Eligibility itself: with room to read (a test-only cap, NOT the acceptance setting) both are read and
  // stored only under the names their own pages state.
  let first = true;
  const model = F.fakeModel(ANSWERS);
  const r = await runPass({ workspace_id: "ws", subject: ANY_FACILITY, brain: BRAIN, store: memoryStore(),
    source: fixtureSource(() => { const h = first ? HIST_HITS : []; first = false; return { hits: h, error: null, credits: 2 }; }),
    budget: countingBudget(30), now: HIST_NOW, method: "lisa_v2_on_demand",
    meter: new RunCostMeter({ max_requests: 80, max_usd: 1, max_pages: 40, max_model_usd: 1 }, HIST_NOW),
    reader: { pages: fixturePageSource(PAGES), model, budget: countingBudget(200) }, max_pages: 40 });
  const names = r.signals.map((x) => x.company_name);
  for (const url of [STOW, FASTENAL, NESTLE]) assert(readPage(model.calls, url), `read: ${url}`);
  for (const n of ["stow Group", "Fastenal", "Nestlé USA"]) assert(names.includes(n), n);
  for (const bad of MALFORMED) assertFalse(names.includes(bad), `never stored as "${bad}"`);
});

Deno.test("check A · with reading OFF only correctly named candidates are stored; Nestlé stays unresolved", async () => {
  const { r, model, names } = await historicalScan(ANY_FACILITY, false);
  assertEquals(model.calls.length, 0);
  assert((r.counts.dropped.identity_unresolved ?? 0) >= 3);
  for (const bad of MALFORMED) assertFalse(names.includes(bad), `never stored as "${bad}"`);
  for (const n of ["stow Group", "Fastenal"]) assert(names.includes(n), n);
  assertFalse(names.includes("Nestlé USA"));
});
