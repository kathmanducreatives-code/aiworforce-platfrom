// THE DOSSIER FINDS THE VERDICT ATLAS SAVED. A hand-off lead names its signal only in its provenance
// (`signal_id` references the legacy table), so a lookup by that column alone finds nothing.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { persistRows, supabaseLeadStore } from "../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import type { PipelineRow } from "../../supabase/functions/_shared/leadPipeline/projection.ts";
import { atlasLeadFilter, readAtlasLead } from "../../src/lib/signalDossier.ts";
import { seedWorkspace, serviceClient, uuid } from "./lib/harness.ts";

const row = (ws: string, domain: string, signalId: string): PipelineRow => ({
  existingLeadId: null,
  account: { workspace_id: ws, name: `Co ${domain}`, domain, website_url: null, linkedin_url: null, location: null, industry: null, employee_count: null, source: "lead_pipeline:apify", raw: { agentory_pipeline: { version: "x" } } },
  contact: null,
  lead_candidate: { workspace_id: ws, signal_id: signalId, lead_type: "lead_pipeline", status: "new", fit_score: 40, priority: null, reason: "r", next_action: null,
    raw: { agentory_pipeline: { version: "x", statuses: { qualification: "qualified" }, provenance: { providers: ["apify"] } } } },
} as PipelineRow);

Deno.test({ name: "dossier: the production writer's hand-off lead is found by its signal through PostgREST, and only that one", sanitizeResources: false, sanitizeOps: false, fn: async () => {
  const ws = await seedWorkspace(), client = await serviceClient(), signal = uuid();
  const saved = await persistRows(supabaseLeadStore(client as never, { atomic: false }), [row(ws, "mine.example", signal), row(ws, "other.example", uuid())]);
  assertEquals([saved.written, saved.failed], [2, 0], JSON.stringify(saved.rows));
  const { data, error } = await client.from("lead_candidates").select("id, raw, updated_at, created_at").eq("workspace_id", ws).or(atlasLeadFilter(signal)!).limit(5);
  assertEquals(error, null);
  assertEquals((data ?? []).map((r: unknown) => readAtlasLead(r as { raw: unknown })?.verdict), ["qualified"]);
} });
