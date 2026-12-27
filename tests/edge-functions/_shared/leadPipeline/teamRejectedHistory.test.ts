// What discovery reads before it buys: every page of the workspace's records, and the team's decisions.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { loadExistingRecords, loadRejectedCompanies } from "../../../../supabase/functions/_shared/leadPipeline/history.ts";
import { ExclusionIndex } from "../../../../supabase/functions/_shared/leadPipeline/exclusions.ts";

type Row = Record<string, unknown>;
const NOW = new Date("2026-12-27T00:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001";
/** PostgREST as hosted: never more than 1,000 rows a request; a table may fail. */
const client = (tables: Record<string, Row[]>, fail: Record<string, unknown> = {}) => ({ from: (t: string) => {
  let from = 0, to = 999;
  const q: Record<string, unknown> = { then: (f: (v: unknown) => unknown) => Promise.resolve(fail[t] ? { data: null, error: fail[t] } : { data: (tables[t] ?? []).slice(from, Math.min(to, from + 999) + 1), error: null }).then(f) };
  for (const k of ["select", "eq", "in", "is", "not", "or", "order", "limit", "lte", "gte"]) q[k] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: (tables[t] ?? [])[0] ?? null, error: fail[t] ?? null });
  q.range = (a: number, b: number) => { from = a; to = b; return q; };
  return q;
} }) as never;

Deno.test("a company past the first thousand saved ones is still known, and its rejected lead holds", async () => {
  const accounts = Array.from({ length: 2300 }, (_, i) => ({ id: `A${i}`, domain: `c${i}.example`, linkedin_url: `https://www.linkedin.com/company/c${i}`, stage: null, raw: null }));
  const db = client({ accounts, lead_candidates: [{ id: "L1", account_id: "A2299", contact_id: null, status: "new" }],
    brain_decision_events: [{ id: "d1", subject_kind: "lead", subject_ref: "L1", outcome: "rejected", decided_at: "2026-12-20T00:00:00Z" }] });
  const team = await loadRejectedCompanies(db, WS, NOW);
  assert(team.readable);
  const index = new ExclusionIndex(await loadExistingRecords(db, WS, NOW), () => NOW, team);
  const byPage = (n: number) => index.company({ domains: [], linkedinUrls: [`https://www.linkedin.com/company/c${n}/`], providerIds: [] });
  assertEquals([byPage(2299).existingLeadIds, byPage(2299).rejectedByTeam?.at], [["L1"], "2026-12-20T00:00:00.000Z"]);
  assertEquals([byPage(2298).existingLeadIds, byPage(2298).rejectedByTeam], [["A2298"], null]);
});

Deno.test("decisions that fail to read are unreadable, never 'none'; tables not installed hold none", async () => {
  const missing = { code: "PGRST205", message: "Could not find the table" };
  assertFalse((await loadRejectedCompanies(client({}, { brain_decision_events: { message: "timeout" } }), WS, NOW)).readable);
  assertFalse((await loadRejectedCompanies(client({}, { company_brain_memory: { message: "timeout" } }), WS, NOW)).readable);
  assert((await loadRejectedCompanies(client({}, { company_brain_memory: missing, brain_decision_events: missing }), WS, NOW)).readable);
});

Deno.test("the hosted function reads the team's rejections for every discovery run", async () => {
  const src = await Deno.readTextFile(new URL("../../../../supabase/functions/lead-pipeline/index.ts", import.meta.url));
  assert(src.includes("teamRejections: (ws: string) => loadRejectedCompanies(admin, ws, new Date())"));
});
