// LISA V2.2 · READ-TIME CANONICAL EVENTS across every consumer (no migration, historical rows untouched).
// The same historical event must not appear as several opportunities on the Signals page, in ORION's
// analysis, in ATLAS qualification, in mission handoffs, or in counts and executive summaries.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { canonicalCount, canonicalEvents, canonicalFor, canonicalRows } from "../../../../supabase/functions/_shared/lisa/canonical.ts";
import { canonicalSignalById } from "../../../../supabase/functions/_shared/lisa/canonicalRead.ts";
import { storedLisaRows } from "../../../../supabase/functions/_shared/lisa/reads.ts";
import { weeklyDigest, type StoredSignalRow } from "../../../../supabase/functions/_shared/lisa/weekly.ts";
import { canonicalSignalRead, computeTotals } from "../../../../supabase/functions/_shared/orionWorkspaceFacts.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-09T12:00:00Z");

type Row = StoredSignalRow & { actor_key?: string };
function row(id: string, o: {
  key: string; instance: string; name: string; domain?: string | null; type?: string; subject?: string; schema?: string;
  title?: string; facts?: Array<{ field: string; value: unknown; unit?: string }>; supersedes?: string[]; observed?: string; ws?: string;
}): Row {
  return {
    id, workspace_id: o.ws ?? WS, signal_type: o.type ?? "facility_expansion", lifecycle_status: "active", verification_status: "corroborated",
    confidence: "high", occurred_at: "2026-11-20T00:00:00Z", observed_at: o.observed ?? "2026-12-01T00:00:00Z", source_url: `https://x.example/${id}`,
    subject_type: "company", subject_key: o.subject ?? (o.domain ? o.domain.replace(/\./g, "-") : o.name.toLowerCase()), dedupe_key: o.key, actor_key: "lisa_v2",
    normalized_value: {
      company_name: o.name, company_domain: o.domain ?? null,
      lisa: {
        schema: o.schema ?? "lisa-v2.1", category: "expansion", company: { name: o.name, domain: o.domain ?? null }, title: o.title ?? `${o.name} plant`,
        description: "", event_date: "2026-11-20", discovered_at: "2026-12-01T00:00:00Z", event_instance: o.instance,
        source_url: `https://x.example/${id}`, verification: "corroborated", relevance: { score: 70, band: "high", reasons: [] },
        ...(o.facts ? { facts: { version: "event-facts-v1", source_url: `https://x.example/${id}`, facts: o.facts } } : {}),
        ...(o.supersedes ? { supersedes_keys: o.supersedes } : {}),
      },
    },
  };
}

// The Bayer shape seen live: a dispatch ("plant in Ohio"), a trade article ("New Albany"), and the
// V2.2 grounded event from bayer.com that covers the dispatch's key.
const BAYER_OHIO = row("b-ohio", { key: "company|bayer|facility_expansion|plant-ohio-2026", instance: "plant-ohio-2026", name: "Bayer", title: "Bayer opens new plant in Ohio" });
const BAYER_NA = row("b-na", { key: "company|bayer|facility_expansion|plant-new-albany-2026", instance: "plant-new-albany-2026", name: "Bayer AG", title: "Bayer to build manufacturing site in New Albany, Ohio" });
const BAYER_V22 = row("b-v22", { key: "company|bayer-com|facility_expansion|plant-new-albany-2026", instance: "plant-new-albany-2026", name: "Bayer", domain: "bayer.com", schema: "lisa-v2.2",
  title: "Bayer to build new manufacturing site in New Albany, Ohio", supersedes: ["company|bayer|facility_expansion|plant-ohio-2026"],
  facts: [{ field: "facility_city", value: "New Albany" }], observed: "2026-12-09T00:00:00Z" });
const FRAMERY = row("f-1", { key: "company|framery|facility_expansion|plant-zeeland-2025", instance: "plant-zeeland-2025", name: "Framery" });

Deno.test("canonical 1: explicit supersedes_keys and a historical duplicate collapse to ONE event; the grounded V2.2 row represents it", () => {
  const g = canonicalEvents([BAYER_OHIO, BAYER_NA, BAYER_V22, FRAMERY]);
  assertEquals(g.length, 2);
  const bayer = g.find((x) => x.row.id === "b-v22")!;
  assertEquals(bayer.duplicate_ids.sort(), ["b-na", "b-ohio"]);
  assertEquals(bayer.reasons["b-ohio"], "supersedes_key");
  assertEquals(bayer.reasons["b-na"], "historical_duplicate");
  assertEquals(canonicalCount([BAYER_OHIO, BAYER_NA, BAYER_V22, FRAMERY]), 2);
});

Deno.test("canonical 2: V2.1 duplicates alone (no V2.2 rescan yet) still collapse — state-only place folds into the one city event naming that state", () => {
  const g = canonicalEvents([BAYER_OHIO, BAYER_NA]);
  assertEquals(g.length, 1);
  assertEquals(g[0].row.id, "b-na"); // same schema, no facts, same evidence and time → deterministic by id
  assertEquals(g[0].duplicate_ids, ["b-ohio"]);
});

Deno.test("canonical 3: conservative — what stays separate", async (t) => {
  await t.step("two city-level events in the state: the state-only row is ambiguous and stays separate", () => {
    const cols = row("b-col", { key: "company|bayer|facility_expansion|plant-columbus-2026", instance: "plant-columbus-2026", name: "Bayer", title: "Bayer plant in Columbus, Ohio" });
    assertEquals(canonicalEvents([BAYER_OHIO, BAYER_NA, cols]).length, 3);
  });
  await t.step("unresolved candidates never merge, even with an identical instance", () => {
    const a = row("u1", { key: "company|unresolved-a|facility_expansion|plant-dayton-2026", instance: "plant-dayton-2026", name: "", subject: "unresolved-a" });
    const b = row("u2", { key: "company|unresolved-b|facility_expansion|plant-dayton-2026", instance: "plant-dayton-2026", name: "", subject: "unresolved-b" });
    assertEquals(canonicalEvents([a, b]).length, 2);
  });
  await t.step("different stated investments (>10%) never merge", () => {
    const a = row("i1", { key: "k1", instance: "plant-dayton-2026", name: "Kestrel", facts: [{ field: "investment", value: 20_000_000, unit: "USD" }] });
    const b = row("i2", { key: "k2", instance: "plant-dayton-2026", name: "Kestrel", facts: [{ field: "investment", value: 90_000_000, unit: "USD" }] });
    assertEquals(canonicalEvents([a, b]).length, 2);
    const c = row("i3", { key: "k3", instance: "plant-dayton-2026", name: "Kestrel", facts: [{ field: "investment", value: 21_000_000, unit: "USD" }] });
    assertEquals(canonicalEvents([a, c]).length, 1, "within 10% → same project");
  });
  await t.step("same name, different stated domains never merge", () => {
    const a = row("d1", { key: "k1", instance: "plant-dayton-2026", name: "Apex", domain: "apex.com" });
    const b = row("d2", { key: "k2", instance: "plant-dayton-2026", name: "Apex", domain: "apex.de" });
    assertEquals(canonicalEvents([a, b]).length, 2);
  });
  await t.step("different signal types, different years, different workspaces stay separate", () => {
    assertEquals(canonicalEvents([BAYER_NA, row("y", { key: "k", instance: "plant-new-albany-2025", name: "Bayer" })]).length, 2);
    assertEquals(canonicalEvents([BAYER_NA, row("t", { key: "k", instance: "plant-new-albany-2026", name: "Bayer", type: "funding" })]).length, 2);
    assertEquals(canonicalEvents([BAYER_NA, row("w", { key: "k", instance: "plant-new-albany-2026", name: "Bayer", ws: "other" })]).length, 2);
  });
  await t.step("a non-LISA row passes through untouched", () => {
    const radar = { id: "r1", signal_type: "facility_expansion", normalized_value: { title: "x" } };
    assertEquals(canonicalRows([radar, BAYER_NA]).length, 2);
  });
});

Deno.test("canonical 4: the representative keeps its fields, gains every duplicate's sources and names the folded rows", () => {
  const withEv = (r: Row, urls: string[]) => ({ ...r, normalized_value: { ...r.normalized_value!, lisa: { ...(r.normalized_value!.lisa as object), evidence: urls.map((url) => ({ url })) } } });
  const out = canonicalRows([withEv(BAYER_OHIO, ["https://dispatch.example/a"]), withEv(BAYER_NA, ["https://industryweek.example/b"]), withEv(BAYER_V22, ["https://bayer.com/c"])]);
  assertEquals(out.length, 1);
  const lisa = (out[0].normalized_value as { lisa: { evidence: Array<{ url: string }>; duplicate_ids: string[]; schema: string } }).lisa;
  assertEquals(lisa.schema, "lisa-v2.2");
  assertEquals(lisa.evidence.map((e) => e.url).sort(), ["https://bayer.com/c", "https://dispatch.example/a", "https://industryweek.example/b"]);
  assertEquals(lisa.duplicate_ids.sort(), ["b-na", "b-ohio"]);
  assertEquals(canonicalFor("b-ohio", [BAYER_OHIO, BAYER_NA, BAYER_V22])!.row.id, "b-v22");
});

// ── A minimal PostgREST-shaped fake (eq / in / gte / not-null / order / limit / maybeSingle). ──
function fakeDb(tables: Record<string, Array<Record<string, unknown>>>) {
  const reads: string[] = [];
  return {
    reads,
    from(table: string) {
      const f: Array<(r: Record<string, unknown>) => boolean> = [];
      let lim = Infinity;
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { f.push((r) => r[c] === v); return q; },
        in: (c: string, v: unknown[]) => { f.push((r) => v.includes(r[c])); return q; },
        gte: (c: string, v: string) => { f.push((r) => String(r[c]) >= v); return q; },
        not: (c: string) => { if (c === "normalized_value->lisa") f.push((r) => !!(r.normalized_value as { lisa?: unknown } | null)?.lisa); return q; },
        order: () => q,
        limit: (n: number) => { lim = n; return q; },
        maybeSingle: () => { reads.push(table); const d = (tables[table] ?? []).filter((r) => f.every((p) => p(r))); return Promise.resolve({ data: d[0] ?? null, error: null }); },
        then: (res: (v: { data: unknown; error: null }) => unknown) => { reads.push(table); return Promise.resolve({ data: (tables[table] ?? []).filter((r) => f.every((p) => p(r))).slice(0, lim), error: null }).then(res); },
      };
      return q;
    },
  };
}
const EVIDENCE = [
  { workspace_id: WS, signal_event_id: "b-ohio", source_url: "https://dispatch.example/a", normalized_value: { domain: "dispatch.example" } },
  { workspace_id: WS, signal_event_id: "b-na", source_url: "https://industryweek.example/b", normalized_value: { domain: "industryweek.example" } },
  { workspace_id: WS, signal_event_id: "b-v22", source_url: "https://bayer.com/c", normalized_value: { domain: "bayer.com" } },
];

Deno.test("canonical 5 · ATLAS qualification / Chat focus: a duplicate id resolves to the event's representative with every source", async () => {
  const db = fakeDb({ signal_events: [BAYER_OHIO, BAYER_NA, BAYER_V22, FRAMERY], signal_event_evidence: EVIDENCE });
  for (const id of ["b-ohio", "b-na", "b-v22"]) {
    const r = await canonicalSignalById<Row>(db, WS, id, "*");
    assertEquals(r!.id, "b-v22", `${id} → one qualification for the event`);
    const lisa = (r!.normalized_value as { lisa: { evidence: Array<{ url: string }>; duplicate_ids: string[] } }).lisa;
    assertEquals(lisa.evidence.length, 3);
  }
  assertEquals((await canonicalSignalById<Row>(db, WS, "f-1", "*"))!.id, "f-1");
  assertEquals(await canonicalSignalById<Row>(db, "other-ws", "b-ohio", "*"), null, "workspace isolation");
});

Deno.test("canonical 6 · ORION / agent-collaboration / mission handoffs (storedLisaRows): one row per event, named duplicate ids resolve", async () => {
  const db = fakeDb({ signal_events: [BAYER_OHIO, BAYER_NA, BAYER_V22, FRAMERY], signal_event_evidence: EVIDENCE });
  const all = await storedLisaRows(db, WS, NOW);
  assertEquals(all.rows.map((r) => r.id).sort(), ["b-v22", "f-1"]);
  assertEquals(all.evidence.get("b-v22")!.length, 3);
  const named = await storedLisaRows(db, WS, NOW, ["b-ohio", "b-na"]);
  assertEquals(named.rows.map((r) => r.id), ["b-v22"], "two duplicate ids → one handoff");
});

Deno.test("canonical 7 · weekly digest and ORION counts use the same rule", () => {
  const d = weeklyDigest(WS, [BAYER_OHIO, BAYER_NA, BAYER_V22, FRAMERY], null, NOW);
  assertEquals(d.excluded.superseded, 2);
  assert(d.items.filter((i) => /bayer/i.test(i.company)).length <= 1);
  const read = canonicalSignalRead({ ok: true, rows: [BAYER_OHIO, BAYER_NA, BAYER_V22, FRAMERY] as never, count: 4 });
  assert(read.ok);
  assertEquals(read.count, 2);
  const totals = computeTotals({ accounts: { ok: false }, leads: { ok: false }, contacts: { ok: false }, signals: read, monitoring: { ok: false }, now: NOW });
  assertEquals(totals.signals, { status: "ok", value: 2 });
});

Deno.test("canonical 8 · historical rows are never written: every consumer path is read-only", async () => {
  const db = fakeDb({ signal_events: [BAYER_OHIO, BAYER_NA, BAYER_V22], signal_event_evidence: EVIDENCE });
  const before = JSON.stringify([BAYER_OHIO, BAYER_NA, BAYER_V22]);
  await storedLisaRows(db, WS, NOW);
  await canonicalSignalById(db, WS, "b-ohio", "*");
  canonicalRows([BAYER_OHIO, BAYER_NA, BAYER_V22]);
  assertEquals(JSON.stringify([BAYER_OHIO, BAYER_NA, BAYER_V22]), before);
});

Deno.test("rows without an id are never folded together and keep their order", () => {
  const rows = [
    { signal_type: "hiring", occurred_at: "2026-08-20" },
    { signal_type: "funding", occurred_at: "2026-08-18" },
    { id: "", signal_type: "funding" },
  ] as unknown as Array<{ id: string; signal_type: string }>;
  const out = canonicalRows(rows);
  assertEquals(out.length, 3);
  assertEquals(out.map((r) => r.signal_type), ["hiring", "funding", "funding"]);
  assertEquals(canonicalCount(rows), 3);
});
