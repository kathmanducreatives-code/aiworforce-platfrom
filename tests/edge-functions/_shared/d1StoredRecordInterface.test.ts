// D1 · the stored-record interface ORION reads (ORION_D1_EVALUATION.md §5, Account 1, 9fdcba76):
//   * signal_events.occurred_at_basis = source_reported ONLY when the original source supplied the date;
//     a date Agentory derived from a relative phrase ("3 months ago") is never the event date —
//     neither occurred_at nor normalized_value.lisa.event_date;
//   * every LISA → ATLAS hand-off lead carries lead_candidates.signal_id (insert here; the run test is
//     integratedAcceptance N5), and a hand-off meeting an existing lead links it without overwriting
//     another signal's link.
// Offline, $0.
import { leadSourceSignalId } from "../../../supabase/functions/_shared/leadPipeline/leadSignal.ts";
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extract } from "../../../supabase/functions/_shared/lisa/extract.ts";
import { buildSignals } from "../../../supabase/functions/_shared/lisa/pipeline.ts";
import { recordArgs, sourceEventDate } from "../../../supabase/functions/_shared/lisa/persistence.ts";
import type { LisaCategory, LisaSignal, SearchHit, WatchSubject } from "../../../supabase/functions/_shared/lisa/types.ts";
import { persistRows, type LeadStore } from "../../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import type { PipelineRow } from "../../../supabase/functions/_shared/leadPipeline/projection.ts";
import { brainFrom } from "./lisa/lisaFixtures.ts";

const NOW = new Date("2026-12-19T12:00:00Z");
const market = (categories: LisaCategory[]): WatchSubject => ({ kind: "market", domain: null, name: "ICP: Manufacturing", origin: "icp",
  categories, industries: ["Manufacturing"], geographies: ["United States"] } as unknown as WatchSubject);

async function stored(hit: SearchHit) {
  const subject = market(["expansion"]);
  const obs = extract(hit, subject, "expansion").observations;
  assert(obs.length === 1, "one observation");
  const { signals } = buildSignals("ws", subject, obs, brainFrom(), NOW, "lisa_v2_on_demand", "firecrawl");
  assert(signals.length === 1, "one signal");
  const a = await recordArgs(signals[0]);
  const lisa = (a.p_event.normalized_value as { lisa: Record<string, unknown> }).lisa;
  return { s: signals[0], ev: a.p_event, lisa };
}
const TITLE = "Brightline Machining opens plant in Dayton, Ohio";

Deno.test("D1 date basis · a relative provider date ('3 months ago') is NOT a source-reported event date", async () => {
  const { s, ev, lisa } = await stored({ url: "https://news.example-wire.com/a", title: TITLE,
    description: "Brightline Machining opened a new manufacturing plant in Dayton, Ohio.", published_at: "2026-09-19", published_precision: "approximate" });
  assertEquals(s.date_precision, "approximate");
  assertEquals([ev.occurred_at, ev.occurred_at_basis], [null, "unknown"]);
  assertEquals([lisa.event_date, lisa.approximate_date, lisa.date_basis], [null, "2026-09-19", "unknown"]);
});

Deno.test("D1 date basis · a date the source states (text, or an exact published date) is source_reported", async () => {
  const text = await stored({ url: "https://news.example-wire.com/b", title: TITLE,
    description: "On December 2, 2026 Brightline Machining opened a new manufacturing plant in Dayton, Ohio.", published_at: "2026-09-19", published_precision: "approximate" });
  assertEquals([text.ev.occurred_at, text.ev.occurred_at_basis, text.lisa.event_date, text.lisa.date_basis], ["2026-12-02T00:00:00Z", "source_reported", "2026-12-02", "source_reported"]);
  assertEquals("approximate_date" in text.lisa, false);
  const exact = await stored({ url: "https://news.example-wire.com/c", title: TITLE,
    description: "Brightline Machining opened a new manufacturing plant in Dayton, Ohio.", published_at: "2026-12-10", published_precision: "exact" });
  assertEquals([exact.ev.occurred_at, exact.ev.occurred_at_basis, exact.lisa.event_date], ["2026-12-10T00:00:00Z", "source_reported", "2026-12-10"]);
});

Deno.test("D1 date basis · no date → unknown; basis and occurred_at always satisfy the table constraint; legacy signals unchanged", async () => {
  const none = await stored({ url: "https://news.example-wire.com/d", title: TITLE, description: "Brightline Machining opened a new manufacturing plant in Dayton, Ohio." });
  assertEquals([none.ev.occurred_at, none.ev.occurred_at_basis, none.lisa.event_date], [null, "unknown", null]);
  for (const r of [none]) assert((r.ev.occurred_at_basis === "unknown") === (r.ev.occurred_at === null), "signal_events_occurred_at_basis_valid");
  // A signal built before date_precision existed keeps its stated date.
  assertEquals(sourceEventDate({ event_date: "2026-11-03" } as Pick<LisaSignal, "event_date" | "date_precision">), "2026-11-03");
  assertEquals(sourceEventDate({ event_date: "2026-11-03", date_precision: "approximate" }), null);
  assertEquals(sourceEventDate({ event_date: "Nov 2026", date_precision: "month" }), null, "a non-ISO value is never stored as a date");
});

// ── signal_id on hand-off leads ──────────────────────────────────────────────

const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const SIG = "5c0ffee0-0000-4000-8000-000000000001";
const OTHER_SIG = "5c0ffee0-0000-4000-8000-000000000002";
type Row = Record<string, unknown>;
function memStore(seedLeads: Row[] = []) {
  const accounts: Row[] = [{ id: "acc-1", workspace_id: WS, name: "Brightline Machining", domain: "brightlinemachining.com", raw: {} }];
  const leads: Row[] = seedLeads.map((l) => ({ ...l }));
  let n = 0;
  const store: LeadStore = {
    findAccountByDomain: (ws, d) => Promise.resolve((accounts.find((a) => a.workspace_id === ws && a.domain === d) ?? null) as never),
    findAccountByName: () => Promise.resolve(null),
    insertAccount: (r) => { const id = `acc-${++n + 10}`; accounts.push({ ...r, id }); return Promise.resolve({ id }); },
    updateAccount: (id, p) => { Object.assign(accounts.find((a) => a.id === id)!, p); return Promise.resolve(); },
    findContactByLinkedin: () => Promise.resolve(null),
    insertContact: () => Promise.resolve({ id: `c-${++n}` }),
    updateContact: () => Promise.resolve(),
    findLeadById: (ws, id) => Promise.resolve((leads.find((l) => l.workspace_id === ws && l.id === id) ?? null) as never),
    findPipelineLeadForAccount: (ws, a, t) => Promise.resolve((leads.find((l) => l.workspace_id === ws && l.account_id === a && l.lead_type === t) ?? null) as never),
    insertLead: (r) => { const id = `lead-${++n}`; leads.push({ ...r, id }); return Promise.resolve({ id }); },
    updateLead: (id, p) => { Object.assign(leads.find((l) => l.id === id)!, p); return Promise.resolve(); },
  };
  return { store, leads };
}
const row = (signalId?: string): PipelineRow => ({
  existingLeadId: null,
  account: { workspace_id: WS, name: "Brightline Machining", domain: "brightlinemachining.com", website_url: null, linkedin_url: null, location: null, industry: null, employee_count: null, source: "lead_pipeline:leadocean", raw: { agentory_pipeline: {} } },
  contact: null,
  lead_candidate: { workspace_id: WS, plan_id: "plan-1", ...(signalId ? { signal_id: signalId } : {}), lead_type: "lead_pipeline", status: "new", fit_score: 40, priority: null, reason: "r", next_action: null, raw: { agentory_pipeline: { version: "x" } } },
});

Deno.test("D1 signal_id · a new hand-off lead is inserted with its signal; a non-hand-off lead has none", async () => {
  const a = memStore();
  await persistRows(a.store, [row(SIG)], () => NOW);
  assertEquals(a.leads.map((l) => leadSourceSignalId(l)), [SIG]);
  assert(a.leads.every((l) => !("signal_id" in l)), "never the legacy column: it references `signals`, and Postgres refuses the lead");
  const b = memStore();
  await persistRows(b.store, [row()], () => NOW);
  assertEquals(b.leads.map((l) => leadSourceSignalId(l)), [null]);
});

Deno.test("D1 signal_id · an existing lead with no signal is linked; one linked to another signal keeps its link", async () => {
  const base = { workspace_id: WS, account_id: "acc-1", lead_type: "lead_pipeline", status: "new", raw: { agentory_pipeline: {} } };
  const a = memStore([{ ...base, id: "lead-old", signal_id: null }]);
  await persistRows(a.store, [row(SIG)], () => NOW);
  assertEquals([a.leads.length, leadSourceSignalId(a.leads[0])], [1, SIG]);
  const b = memStore([{ ...base, id: "lead-old", raw: { agentory_pipeline: { provenance: { source_signal_id: OTHER_SIG } } } }]);
  await persistRows(b.store, [row(SIG)], () => NOW);
  assertEquals(leadSourceSignalId(b.leads[0]), OTHER_SIG, "never overwritten");
  const c = memStore([{ ...base, id: "lead-old", signal_id: null }]);
  await persistRows(c.store, [row()], () => NOW);
  assertEquals(leadSourceSignalId(c.leads[0]), null, "a discovery update without a hand-off links nothing");
});

// ── lisa.company.domain is never the source's host ───────────────────────────

Deno.test("D1 company domain · a publisher's or wire service's host is never stored as the company's domain", async () => {
  const { validateFact } = await import("../../../supabase/functions/_shared/lisa/eventFacts.ts");
  const text = "Brightline Machining will open a new manufacturing plant in Dayton, Ohio, adding 120 jobs.";
  const fact = (value: string) => ({ field: "company_domain", value, excerpt: text });
  const page = (host: string) => ({ text, url: `https://${host}/news/a`, host });
  assertEquals(validateFact(fact("prnewswire.com") as never, page("www.prnewswire.com")), { ok: false, reason: "publisher_domain" });
  assertEquals(validateFact(fact("daytondailynews.com") as never, page("daytondailynews.com")), { ok: false, reason: "publisher_domain" });
  const own = validateFact(fact("brightlinemachining.com") as never, page("brightlinemachining.com"));
  assert(own.ok && own.fact.value === "brightlinemachining.com", "the company's own site is kept");
  // A domain the passage itself states is kept wherever it is published.
  const stated = "Brightline Machining (brightlinemachining.com) will open a new plant in Dayton, Ohio.";
  const onWire = validateFact({ field: "company_domain", value: "brightlinemachining.com", excerpt: stated } as never, { text: stated, url: "https://www.prnewswire.com/a", host: "www.prnewswire.com" });
  assert(onWire.ok, "stated in the passage");
});
