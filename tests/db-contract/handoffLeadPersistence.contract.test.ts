// A LISA → ATLAS HAND-OFF LEAD MUST SAVE (Brain TEST, 2026-12-25: 1 company found, 0 written).
//
// The hand-off's signal is a `signal_events` row. `lead_candidates.signal_id` has a foreign key to the
// LEGACY `signals` table, so writing the canonical id there made Postgres refuse every hand-off lead,
// AFTER the providers were paid and after the account and contact were inserted. In-memory stores do
// not enforce foreign keys, so this runs the production writer against the real schema.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { persistRows, supabaseLeadStore } from "../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import { LEAD_SOURCE_SIGNAL, leadSourceSignalId } from "../../supabase/functions/_shared/leadPipeline/leadSignal.ts";
import type { PipelineRow } from "../../supabase/functions/_shared/leadPipeline/projection.ts";
import { seedWorkspace, serviceClient, sql, uuid } from "./lib/harness.ts";

const opts = { sanitizeResources: false, sanitizeOps: false };

const row = (ws: string, domain: string, signalId: string | null): PipelineRow => ({
  existingLeadId: null,
  account: { workspace_id: ws, name: `Co ${domain}`, domain, website_url: null, linkedin_url: null, location: null, industry: null, employee_count: null, source: "lead_pipeline:apify", raw: { agentory_pipeline: { version: "x" } } },
  contact: null,
  lead_candidate: { workspace_id: ws, ...(signalId ? { signal_id: signalId } : {}), lead_type: "lead_pipeline", status: "new", fit_score: 40, priority: null, reason: "r", next_action: null,
    raw: { agentory_pipeline: { version: "x", statuses: { qualification: "pending" }, provenance: { providers: ["apify"] } } } },
} as PipelineRow);
const leads = async (ws: string) => await sql`select id, signal_id, raw from public.lead_candidates where workspace_id = ${ws} order by created_at` as unknown as { id: string; signal_id: string | null; raw: Record<string, unknown> }[];

Deno.test({ name: "the schema fact: lead_candidates.signal_id references the legacy signals table, not signal_events", ...opts, fn: async () => {
  const fk = await sql`select confrelid::regclass::text as target from pg_constraint
    where conrelid = 'public.lead_candidates'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%signal_id%'`;
  assertEquals(fk.map((r) => String(r.target).replace("public.", "")), ["signals"]);
} });

for (const atomic of [false, true]) {
  Deno.test({ name: `a hand-off lead is inserted, and an existing lead is linked (${atomic ? "atomic" : "step-by-step"} writer)`, ...opts, fn: async () => {
    const ws = await seedWorkspace();
    const client = await serviceClient();
    const store = supabaseLeadStore(client as never, { atomic });
    const signal = uuid(), other = uuid();

    const first = await persistRows(store, [row(ws, "handoff.example", signal)]);
    assertEquals([first.written, first.failed], [1, 0], JSON.stringify(first.rows));
    let [l] = await leads(ws);
    assertEquals(l.signal_id, null, "a canonical id never goes in the legacy column");
    assertEquals(leadSourceSignalId(l), signal, "the hand-off's signal is kept on the lead");

    // The readers' own path, through PostgREST.
    const { data, error } = await client.from("lead_candidates").select(`id, signal_id, ${LEAD_SOURCE_SIGNAL}`).eq("id", l.id).single();
    assertEquals([error, leadSourceSignalId(data)], [null, signal]);

    // Later runs: another signal, or none, never replaces the first link.
    for (const next of [other, null]) {
      const again = await persistRows(store, [row(ws, "handoff.example", next)]);
      assertEquals([again.updated, again.failed], [1, 0], JSON.stringify(again.rows));
      [l] = await leads(ws);
      assertEquals(leadSourceSignalId(l), signal);
    }

    // A lead found without a hand-off is linked by the first hand-off that meets it.
    await persistRows(store, [row(ws, "plain.example", null)]);
    const linked = await persistRows(store, [row(ws, "plain.example", signal)]);
    assertEquals([linked.updated, linked.failed], [1, 0], JSON.stringify(linked.rows));
    const all = await leads(ws);
    assertEquals(all.length, 2);
    assert(all.every((x) => leadSourceSignalId(x) === signal));
  } });
}
