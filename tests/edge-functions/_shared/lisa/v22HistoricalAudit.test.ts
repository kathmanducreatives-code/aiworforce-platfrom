// LISA V2.2 · REGRESSIONS FROM THE REAL HISTORICAL RECORDS (Brain TEST, V2.1 scans of 2026-12-09).
// historicalAudit.ts holds the 17 stored rows and the 4 runs' diagnostics exactly as the user's
// read-only SQL returned them. Every test here is OFFLINE and READ-ONLY: nothing is written, deleted
// or re-stored, and the stored rows are proven unchanged after every read-time step.
//
// Defects reproduced from the records, and what V2.2 does with the same inputs:
//   identity   "Technology", "Slated", "Group", "Energy", "Trump Administration", "USA", "April Oxbo" and
//              "Toyota" (from a monthly roundup page) were stored or seen as companies.
//   dedup      Bayer's one New Albany project was stored twice ("site-new-manufacturing-site-2026" from a
//              title-case headline, and "site-new-albany-2026").
//   class.     Framery's "logistics center converted into full-scale manufacturing" was stored as a
//              distribution center (a false mismatch for a plants-only plan).
//   sources    jnj.com's own press release was counted as ONE INDEPENDENT news source.
//   scope      the plan asked for "distribution center warehouse" results for a manufacturing ICP.
//   crash      replaying the real hits crashed the state-to-city fold (a group already absorbed was read).
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import * as F from "./v22Fixtures.ts";
import { HIST_FUNNEL, HIST_HITS, HIST_NOW, HIST_ROWS, HIST_RUNS } from "./historicalAudit.ts";
import { brainFrom, memoryStore } from "./lisaFixtures.ts";
import { extract } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { runPass, type PassResult } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { collectContext } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { canonicalCount, canonicalEvents, canonicalRows } from "../../../../supabase/functions/_shared/lisa/canonical.ts";
import { weeklyDigest, type StoredSignalRow } from "../../../../supabase/functions/_shared/lisa/weekly.ts";
import { canonicalSignalRead, computeTotals } from "../../../../supabase/functions/_shared/orionWorkspaceFacts.ts";
import type { LisaSignal, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";

const BRAIN = brainFrom({ industries: ["Manufacturing"], geography: ["United States"] });
const ROWS = HIST_ROWS as unknown as Array<StoredSignalRow & { id: string; workspace_id: string }>;
const SNAPSHOT = JSON.stringify(HIST_ROWS);

async function replay(subject: WatchSubject = F.MARKET): Promise<PassResult> {
  let first = true;
  return await runPass({ workspace_id: "ws", subject, brain: BRAIN, store: memoryStore(),
    source: fixtureSource(() => { const h = first ? HIST_HITS : []; first = false; return { hits: h, error: null, credits: 2 }; }),
    budget: countingBudget(30), now: HIST_NOW, method: "lisa_v2_on_demand", reader: null, max_pages: 0 });
}
const named = (r: PassResult, name: string): LisaSignal[] => r.signals.filter((s) => s.company_name === name);

Deno.test("historical · the fixture is the audit as supplied: 17 stored rows, 4 runs, 48 distinct hits", () => {
  assertEquals(HIST_ROWS.length, 17);
  assertEquals(HIST_RUNS.length, 4);
  assertEquals(HIST_HITS.length, 48);
  assertEquals(HIST_RUNS.filter((r) => r.status === "partial")[0].error, "persist: sanitization_rejected");
  // What V2.1 accepted as companies (funnel `observation` with a name).
  const v21 = new Set(HIST_FUNNEL.filter((f) => f.v21_outcome === "observation" && f.v21_company).map((f) => f.v21_company));
  for (const n of ["Technology", "Slated", "Group", "Energy", "Trump Administration", "USA", "April Oxbo", "Toyota"]) assert(v21.has(n), n);
});

Deno.test("historical · identity: no headline fragment, announcer or roundup page becomes a company", async () => {
  const r = await replay();
  const names = r.signals.map((s) => s.company_name).sort();
  for (const bad of ["Technology", "Slated", "Group", "Energy", "Trump Administration", "USA", "April Oxbo", "Toyota"]) {
    assertFalse(names.includes(bad), `${bad} must not be stored`);
  }
  // Pinned: what the real hits now yield (snippet-only, as V2.1 ran). Each is a company named by its source.
  assertEquals(names, ["Bayer", "Continental", "DTNA", "East Penn Manufacturing", "Fastenal", "Framery", "Future Form", "Jabil",
    "John Deere", "Johnson & Johnson", "Kenda's Martin Wheel", "Mayville Engineering", "Myer Industries", "Nestlé USA", "Oobotic", "Wagner Logistics", "stow Group"]);
  // Quality audit 2026-12-26: Fastenal, John Deere (its own deere.com release), Johnson & Johnson, Martin
  // Wheel and stow Group were lost to "U.S." ending a sentence, an unread verb ("to Break Ground"), a
  // state used as an adjective and a lower-case brand word. Each is named by its own source.
  // The unresolved names (Nestlé's "USA", the announcers) are dropped and counted, never re-labelled.
  assert((r.counts.dropped.identity_unresolved ?? 0) >= 3);
  // Funnel ⇄ reason: every V2.1 malformed identity is now an explicit unresolved/not-an-event outcome.
  const funnel = (r.counts as unknown as { funnel: Array<{ url: string; outcome: string; company: string | null }> }).funnel;
  const outcomeFor = (re: RegExp) => funnel.filter((f) => re.test(f.url)).map((f) => f.outcome);
  assert(names.includes("Fastenal") && !names.includes("Slated"));
  assert(names.includes("stow Group") && !names.includes("Group"));
  assert(outcomeFor(/industryselect\.com/).every((o) => o !== "observation"), "roundup pages are not one company's event");
  assert(outcomeFor(/usda\.gov/).every((o) => o !== "observation"), "the announcer is not the prospect");
});

Deno.test("historical · Bayer: two stored rows for one project become ONE event, and the company's own page is not corroboration", async () => {
  const r = await replay();
  const bayer = named(r, "Bayer");
  assertEquals(bayer.length, 1, "governor.ohio.gov + bayer.com are one New Albany project");
  const [s] = bayer;
  assertEquals(s.event_instance, "plant-new-albany-2026", "the place is New Albany, never 'New Manufacturing Site'");
  assertEquals(s.evidence.map((e) => e.domain).sort(), ["bayer.com", "governor.ohio.gov"]);
  // The company's announcement supports what it states, but only the governor's release is independent.
  assertEquals(s.verification.level, "self_reported");
  assertEquals(s.verification.independent_sources, 1);
  assert(s.verification.level !== "corroborated", "own announcement + one independent source is not corroboration");
  assertEquals(s.evidence.find((e) => e.domain === "bayer.com")!.source_type, "company_site");
  // Undated snippets cannot prove the window.
  assert(s.assessment!.timing.status !== "in_window");
});

Deno.test("historical · Bayer place extraction: a title-case facility phrase is not a place", () => {
  const gov = HIST_HITS.find((h) => /governor\.ohio\.gov/.test(h.url!))!;
  const ex = extract(gov, F.MARKET, "expansion");
  assertEquals(ex.observations[0].attributes.location, "Ohio", "'in New Manufacturing Site in Ohio' → Ohio");
  // A real multi-word place is still taken.
  const na = extract({ ...gov, title: "Bayer to build plant in New Albany, Ohio", description: null }, F.MARKET, "expansion");
  assertEquals(na.observations[0].attributes.location, "New Albany, Ohio");
});

Deno.test("historical · Framery: a logistics center converted into manufacturing is a plant, not a distribution center", async () => {
  const r = await replay();
  const [s] = named(r, "Framery");
  assert(s, "kept");
  assertEquals(s.evidence[0].attributes.facility, "plant");
  assertFalse(s.dedupe_key.includes("distribution-center"));
  assert(s.assessment!.prospect_status !== "not_a_prospect", "not a false mismatch on a plants-only plan");
  assertEquals(s.verification.level, "self_reported", "framery.com is the company's own word");
  assertEquals(s.verification.independent_sources, 0);
});

Deno.test("historical · classification stays faithful to the text: warehouse projects remain warehouses", async () => {
  const r = await replay();
  // "52,989 square feet of warehouse and distribution space" and "an automated warehouse".
  for (const n of ["Future Form", "Continental"]) {
    const [s] = named(r, n);
    assert(s.dedupe_key.includes("distribution-center"), n);
    assertEquals(s.assessment!.prospect_status, "not_a_prospect", `${n}: a warehouse on a plants-only plan`);
  }
});

Deno.test("historical · a company's own press release with an initials domain (jnj.com) is never independent press", () => {
  const jnj = HIST_HITS.find((h) => /jnj\.com/.test(h.url!))!;
  const hit = { ...jnj, title: "Johnson & Johnson to build new manufacturing plant in Wilson, North Carolina", description: null };
  const ex = extract(hit, F.MARKET, "expansion");
  assertEquals(ex.observations[0].source_type, "company_site", "stored in V2.1 as one independent news source");
  // A news site is still news.
  const news = extract({ ...hit, url: "https://www.fiercepharma.com/manufacturing/jnj-plant" }, F.MARKET, "expansion");
  assertEquals(news.observations[0].source_type, "news");
});

Deno.test("historical · timing: no undated or out-of-window event is reported in the window", async () => {
  const r = await replay();
  for (const s of r.signals) {
    if (!s.event_date) assert(s.assessment!.timing.status !== "in_window", `${s.company_name}: undated`);
  }
  // DTNA's provider date (2026-08-07) is 124 days before the scan: outside a 90-day window, shown separately.
  assertEquals(named(r, "DTNA")[0].assessment!.timing.status, "before_window");
  // Future Form (2026-12-08) is the one dated, in-window event.
  assertEquals(named(r, "Future Form")[0].assessment!.timing.status, "in_window");
});

Deno.test("historical · scope: a manufacturing plants plan never asks for warehouses (V2.1 query 2 did)", () => {
  const v21 = HIST_RUNS[0].counts.queries as Array<{ q: string }>;
  assert(v21.some((q) => /warehouse/.test(q.q)), "the historical plan searched for warehouses");
  const qs = planQueries(F.MARKET, collectContext(BRAIN, HIST_NOW, F.MARKET)).map((q) => q.query);
  assert(qs.length <= 3, "at most 3 search requests for one expansion plan");
  assertFalse(qs.some((q) => /warehouse|distribution center/i.test(q)), qs.join(" | "));
});

Deno.test("historical · the real hits replay without crashing (two state-only expansions, the first folded)", async () => {
  const r = await replay({ ...F.MARKET, scope: { ...F.MARKET.scope, facility_types: undefined } });
  assertEquals(r.status, "ok");
  assertEquals(r.signals.length, 17); // + Nestlé USA, named since accented letters are read
});

Deno.test("historical · read-time canonicalisation of the 17 STORED rows: Bayer folds, nothing else does, nothing is written", () => {
  const groups = canonicalEvents(ROWS);
  assertEquals(groups.length, 16);
  const folded = groups.filter((g) => g.duplicates.length);
  assertEquals(folded.length, 1);
  assertEquals(folded[0].row.id, "4075d99c-170f-4050-aaf5-5d588cd3f070", "bayer.com's row represents the event");
  assertEquals(folded[0].duplicate_ids, ["e19eae74-f799-4424-a49b-a99315d82124"]);
  // Same state, different companies (Mayville "plant-georgia", stow "distribution-center-georgia") stay apart.
  assert(groups.some((g) => g.row.subject_key === "mayville-engineering") && groups.some((g) => g.row.subject_key === "group"));
  const rows = canonicalRows(ROWS);
  assertEquals((rows.find((r) => r.id === folded[0].row.id)!.normalized_value as { lisa: { duplicate_ids: string[] } }).lisa.duplicate_ids,
    ["e19eae74-f799-4424-a49b-a99315d82124"]);
  assertEquals(canonicalCount(ROWS), 16);
  assertEquals(JSON.stringify(HIST_ROWS), SNAPSHOT, "the stored rows are unchanged");
});

Deno.test("historical · every consumer counts the stored records the same way (16 events, not 17)", () => {
  const read = canonicalSignalRead({ ok: true, rows: ROWS as never, count: 17 });
  assert(read.ok);
  assertEquals(read.count, 16);
  const totals = computeTotals({ accounts: { ok: false }, leads: { ok: false }, contacts: { ok: false }, signals: read, monitoring: { ok: false }, now: HIST_NOW });
  assertEquals((totals.signals as { value?: number }).value, 16);
  const d = weeklyDigest("ws-hist", ROWS, null, HIST_NOW);
  assertEquals(d.excluded.superseded, 1, "the Bayer duplicate is folded in the digest too");
  assertEquals(JSON.stringify(HIST_ROWS), SNAPSHOT, "read-only");
});
