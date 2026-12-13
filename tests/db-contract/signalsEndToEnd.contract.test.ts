// SIGNALS RECOVERY · 17-STEP END-TO-END (Phase 7). Real Postgres + PostgREST + RLS (the contract lane),
// the real lisa-monitor handler, the real plan RPC, feed projection, ORION evidence retrieval, the
// ATLAS handoff and the content brief. The ONLY stand-in is the provider: fixture mode's synthetic
// source (`.example.test`, "[TEST FIXTURE]"). Throwaway workspaces; nothing reaches Brain TEST,
// production or Northwind.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, opts, sql, team } from "./lib/brainMemory.ts";
import { handleLisa, type AdminClient } from "../../supabase/functions/lisa-monitor/handler.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { compileCompanyBrainContext } from "../../supabase/functions/_shared/companyBrainCompiler.ts";
import { radarTargeting } from "../../supabase/functions/_shared/radarScanPlanner.ts";
import { buildMonitoringPlan, renderMonitoringPlan } from "../../supabase/functions/_shared/monitoringPlan.ts";
import { lisaSystemPrompt } from "../../supabase/functions/_shared/lisaConverse.ts";
import { normalizeSignalEventRow, EVENT_COLUMNS, type RawSignalEventRow } from "../../src/lib/signalEventProjection.ts";
import { matchesCategory, matchesReview, signalCounters, signalTab, signalView } from "../../src/lib/signalCardView.ts";
import { retrieveEvidence, type EvidenceDb } from "../../supabase/functions/_shared/evidence/retrieve.ts";
import { assessForOrion } from "../../supabase/functions/_shared/collab/lisaToOrion.ts";
import { buildLyraBrief } from "../../supabase/functions/_shared/collab/lisaToLyra.ts";
import { lyraView } from "../../supabase/functions/_shared/companyBrainAgentViews.ts";
import { buildSignalAtlasHandoff } from "../../supabase/functions/_shared/signalHandoff.ts";
import { signalToAtlasHandoff } from "../../supabase/functions/_shared/collab/signalToAtlas.ts";
import { handoffError } from "../../supabase/functions/_shared/collab/contract.ts";
import type { AgentSignal } from "../../supabase/functions/_shared/lisa/weekly.ts";
import type { RequestV1 } from "../../supabase/functions/_shared/requestV1.ts";

const PROFILE = {
  schema_version: 2,
  company: { name: "[TEST FIXTURE] Seller Co", description: "B2B SaaS revenue platform for sales teams" },
  target_customer: { industries: ["Manufacturing", "Distribution"], geography: ["Ohio"], business_models: ["B2B"],
    company_size: { min: 50, max: 1000 } },
  buyer_personas: [{ title: "VP Sales" }],
  triggers: ["expansion", "hiring Account Executives"],
};
const MESSAGE = "Create a monitoring plan to identify US manufacturing and distribution companies that are expanding or hiring Account Executives. Do not execute it yet.";
const REQUEST = {
  version: "request-v1", utterance: MESSAGE, objective: "monitor", ambiguity: [], provenance: {}, confidence: 0.9,
  authority: { mode: "none" },
  parts: [{ id: "p1", objective: "monitor", subject: { entity: "market", references: [] }, output: { kind: "plan" },
    requirements: [{ event: "expansion", phrase: "expanding" }, { event: "hiring", phrase: "hiring Account Executives" }] }],
} as unknown as RequestV1;
const NOW = new Date();
const env = (ws: string, extra: Record<string, string> = {}) => (k: string) =>
  ({ LISA_V2_ENABLED: "true", LISA_V2_WORKSPACES: ws, LISA_FIXTURE_MODE: "true", LISA_FIXTURE_WORKSPACES: ws, SUPABASE_SERVICE_ROLE_KEY: "svc", ...extra } as Record<string, string>)[k];
const bearer = (sid: string) => `h.${btoa(JSON.stringify({ session_id: sid })).replace(/=+$/, "")}.s`;

async function lisa(body: Record<string, unknown>, userId: string, session: string, e: (k: string) => string | undefined) {
  const admin = await as("service_role");
  const res = await handleLisa(
    new Request("http://local/lisa-monitor", { method: "POST", headers: { Authorization: `Bearer ${bearer(session)}` }, body: JSON.stringify(body) }),
    { env: e, admin: admin as unknown as AdminClient, userIdFor: () => Promise.resolve(userId), now: () => NOW },
  );
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}
async function draftFromChat(ws: string, userId: string, opt: { unstamped?: boolean } = {}) {
  // What pilot-chat's monitor route does (server side): Brain → targeting → plan → monitoring_plans draft.
  // The stored target carries the instruction scope exactly as pilot-chat writes it
  // (`target: p.scope ? { ...p.target, scope: p.scope } : p.target`, pilot-chat/index.ts), which is what
  // stamps `scope.instructions_version`. `unstamped` stores the pre-contract shape on purpose so the
  // refusal (planInstructionProblem → plan_predates_instruction_contract) stays covered.
  const [b] = await sql`select profile from public.company_brain where workspace_id = ${ws}`;
  const targeting = radarTargeting(compileCompanyBrainContext({ workspace_id: ws, profile: b.profile as Record<string, unknown> }));
  const draft = buildMonitoringPlan({ request: REQUEST, message: MESSAGE, company: null, targeting,
    readiness: { lisa: true, jobs: false, fixture_mode: true } });
  assert(draft.ok, "an ICP-wide plan is drafted from the Brain");
  const p = draft.plan;
  const svc = await as("service_role");
  const { data, error } = await svc.from("monitoring_plans").insert({ workspace_id: ws, kind: p.kind, status: "draft", title: p.title,
    target: !opt.unstamped && p.scope ? { ...p.target, scope: p.scope } : p.target, signal_categories: p.signal_categories, sources: p.sources.map((x) => `${x.category}:${x.source}`),
    frequency: p.frequency, estimated_usage: p.estimated_usage, constraints: p.constraints, created_by: userId }).select("id").single();
  assertEquals(error, null, JSON.stringify(error));
  return { id: (data as { id: string }).id, plan: p, text: renderMonitoringPlan(p) };
}
async function feed(ws: string, userId: string) {
  const c = await as("authenticated", userId);
  const { data, error } = await c.from("signal_events").select(EVENT_COLUMNS).eq("workspace_id", ws);
  assertEquals(error, null, JSON.stringify(error));
  return ((data ?? []) as RawSignalEventRow[]).map(normalizeSignalEventRow);
}

Deno.test("Signals E2E: Brain → plan → approval → fixture run → canonical store → page → review → ORION → ATLAS → content", opts, async () => {
  const t = await team(PROFILE);
  const other = await team(PROFILE);
  const e = env(t.ws);

  // 1. LISA reads the Brain: the TARGET market, never the seller's SaaS description.
  const svc = await as("service_role");
  const loaded = await loadCompanyBrainContext(svc as unknown as LoaderDb, t.ws, { skipMembershipCheck: true });
  assert(loaded.ok);
  const brain = loaded.context;
  assertEquals(brain.canonical.target_customer.industries, ["Manufacturing", "Distribution"]);
  const prompt = lisaSystemPrompt({ mode: "analyze", workspaceContext: "Company Brain: target Manufacturing, Distribution", signals: [], plans: [] });
  assert(/LISA/.test(prompt) && /Company Brain/.test(prompt), "LISA's own prompt carries the Brain context");

  // 2. An ICP plan is created (draft) from the owner's prompt.
  const draft = await draftFromChat(t.ws, t.editor.id);
  assertEquals(draft.plan.kind, "icp");
  assert(draft.text.startsWith("Draft monitoring plan saved — nothing is running."));
  assert(draft.plan.signal_categories.includes("expansion") && draft.plan.signal_categories.includes("hiring"));
  assertFalse(JSON.stringify(draft.plan.target).toLowerCase().includes("saas companies"));

  // 3. It stays unexecuted until approved: a draft run is refused; nothing collected, no enabled watch.
  const early = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-run-draft" }, t.editor.id, t.editor.session, e);
  assertEquals([early.status, early.body.error], [409, "plan_not_approved"]);
  assertEquals((await sql`select count(*)::int n from public.signal_events where workspace_id = ${t.ws}`)[0].n, 0);
  assertEquals((await sql`select count(*)::int n from public.monitoring_subjects where workspace_id = ${t.ws} and enabled`)[0].n, 0);
  assertEquals((await sql`select count(*)::int n from public.lisa_scan_runs where workspace_id = ${t.ws}`)[0].n, 0);

  // 16. A viewer can neither approve, activate nor run it.
  const viewerDb = await as("authenticated", t.viewer.id);
  for (const d of ["approve", "activate"]) {
    const { data } = await viewerDb.rpc("monitoring_plan_decide", { p_plan_id: draft.id, p_decision: d });
    assertEquals((data as { outcome: string }).outcome, "forbidden_role");
  }

  // Approve (editor) — still a one-time run only; recurring activation is a separate decision.
  const editorDb = await as("authenticated", t.editor.id);
  assertEquals(((await editorDb.rpc("monitoring_plan_decide", { p_plan_id: draft.id, p_decision: "approve" })).data as { status: string }).status, "approved");
  assertEquals((await sql`select count(*)::int n from public.monitoring_subjects where workspace_id = ${t.ws} and enabled`)[0].n, 0, "approval enables nothing");
  const viewerRun = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-run-viewer" }, t.viewer.id, t.viewer.session, e);
  assertEquals(viewerRun.status, 403);

  // 4–7. The mocked provider returns a manufacturing expansion event; it is normalized, verified, qualified and stored.
  const run = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-run-0001" }, t.editor.id, t.editor.session, e);
  assertEquals(run.status, 200, JSON.stringify(run.body));
  assertEquals(run.body.mode, "fixture");
  const rows = await sql`select id, signal_type, provider, source_url, verification_status, lifecycle_status, normalized_value
    from public.signal_events where workspace_id = ${t.ws}`;
  const expansion = rows.find((r) => (r.normalized_value as { lisa?: { category?: string } }).lisa?.category === "expansion");
  assert(expansion, `an expansion event was stored (got ${rows.map((r) => r.signal_type).join(", ")})`);
  const lisaBlock = (expansion.normalized_value as { lisa: Record<string, unknown> }).lisa;
  assertEquals(expansion.provider, "fixture");
  assert(String(expansion.source_url).includes(".example.test"));
  assertEquals((lisaBlock.verification as { level: string }).level, "corroborated", "three independent fixture sources were counted");
  assert(lisaBlock.relevance, "qualified against the Brain (relevance recorded)");
  assertEquals((await sql`select count(*)::int n from public.signal_event_evidence where signal_event_id = ${expansion.id}`)[0].n >= 2, true);
  assertEquals((await sql`select count(*)::int n from public.credit_transactions where workspace_id = ${t.ws}`.catch(() => [{ n: 0 }]))[0].n, 0, "fixture data is never charged");

  // 8–9. It appears on the page; counters and filters reflect it.
  const signals = await feed(t.ws, t.owner.id);
  const card = signals.find((s) => s.id === expansion.id)!;
  assert(card, "the owner's page shows the canonical row");
  const view = signalView(card);
  assertEquals(view.category, "expansion");
  assertEquals(view.isFixture, true, "labelled: Test fixture — not market evidence");
  assert(matchesCategory(card, "expansion") && !matchesCategory(card, "funding"));
  assertEquals(signalTab(card), "other");
  assert(view.actions.some((a) => a.kind === "atlas_discovery"), "recommended next step offered");
  assert(view.actions.every((a) => !a.executes));
  const reviews = new Map<string, string>();
  const before = signalCounters(signals, (id) => reviews.get(id));

  // 10. The user reviews it (canonical review row).
  const ownerDb = await as("authenticated", t.owner.id);
  const rv = await ownerDb.from("signal_reviews").insert({ workspace_id: t.ws, signal_event_id: expansion.id, user_id: t.owner.id, status: "saved" });
  assertEquals(rv.error, null, JSON.stringify(rv.error));
  reviews.set(expansion.id, "saved");
  assertEquals(signalCounters(signals, (id) => reviews.get(id)).reviewed, before.reviewed + 1);
  assert(matchesReview("saved", "saved") && !matchesReview("saved", "unreviewed"));

  // 11. ORION retrieves it and recommends an action (never contact).
  const ev = await retrieveEvidence(ownerDb as unknown as EvidenceDb, { workspaceId: t.ws, userId: t.owner.id, limit: 40 });
  assert(ev.ok);
  assert(ev.items.some((i) => i.provenance.record_id === expansion.id), "ORION's evidence includes the canonical event");
  const agentSignals = (await lisa({ action: "signals", workspace_id: t.ws }, t.owner.id, t.owner.session, e)).body.signals as AgentSignal[];
  const as1 = agentSignals.find((s) => s.id === expansion.id)!;
  assert(as1, "LISA's downstream contract carries it");
  const opp = assessForOrion(as1, brain, NOW);
  assert(opp.recommended.length > 0, `ORION recommends a next step (blocked: ${opp.blocked})`);
  assertFalse(JSON.stringify(opp.recommended).toLowerCase().includes("send"), "no outreach");

  // 12. It is available to the ATLAS handoff (provider-independent; fixture → dry run only).
  const canonical = { ...(await sql`select * from public.signal_events where id = ${expansion.id}`)[0] } as Record<string, unknown>;
  const h = buildSignalAtlasHandoff({ ...canonical, id: String(canonical.id), workspace_id: String(canonical.workspace_id), signal_type: String(canonical.signal_type) } as never,
    t.ws, { excluded_industries: brain.exclusions?.industries ?? [] });
  assert(h.ok, JSON.stringify(h));
  assertEquals(h.handoff.company.name.includes("Fixture"), true);
  assertEquals(h.handoff.recommended_discovery_action.mode, "dry_run_only");
  assertFalse(JSON.stringify(h.handoff).includes('"provider"'), "no provider field in the contract");
  const ch = signalToAtlasHandoff({ ...canonical, id: String(canonical.id), workspace_id: t.ws, signal_type: String(canonical.signal_type) } as never, t.ws, null, brain.fingerprint);
  assert(ch.ok); assertEquals(handoffError(ch.handoff), null);

  // 13. Content references it without fabrication: every confirmed claim is sourced from the event.
  const brief = buildLyraBrief(as1, opp, lyraView(brain));
  const urls = new Set(brief.sources.map((s) => s.url));
  assert(brief.claims.length > 0);
  for (const c of brief.claims) {
    if (c.status === "confirmed") assert(c.sources.length > 0 && c.sources.every((u) => urls.has(u)), `sourced: ${c.text}`);
  }
  assertEquals(brief.signal.id, expansion.id);

  // 14. No duplicates on rescan (a new request id, same events).
  const n1 = (await sql`select count(*)::int n from public.signal_events where workspace_id = ${t.ws}`)[0].n;
  const rerun = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-run-0002" }, t.editor.id, t.editor.session, e);
  assertEquals(rerun.status, 200);
  assertEquals((await sql`select count(*)::int n from public.signal_events where workspace_id = ${t.ws}`)[0].n, n1, "rescan adds no rows");

  // 15. Isolation: another workspace sees none of it, cannot run the plan, cannot review it.
  const outsider = await as("authenticated", other.owner.id);
  assertEquals(((await outsider.from("signal_events").select("id").eq("workspace_id", t.ws)).data ?? []).length, 0);
  const foreignRun = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-run-foreign" }, other.owner.id, other.owner.session, e);
  assertEquals(foreignRun.status, 403);
  const foreignReview = await outsider.from("signal_reviews").insert({ workspace_id: other.ws, signal_event_id: expansion.id, user_id: other.owner.id, status: "reviewed" });
  assert(foreignReview.error, "a review cannot cross workspaces");
  assertEquals(((await outsider.rpc("monitoring_plan_decide", { p_plan_id: draft.id, p_decision: "activate" })).data as { outcome: string }).outcome, "not_member");
});

Deno.test("Signals E2E 17: with no provider and no fixture mode, nothing runs and nothing reads as success", opts, async () => {
  const t = await team(PROFILE);
  const draft = await draftFromChat(t.ws, t.editor.id);
  const editorDb = await as("authenticated", t.editor.id);
  await editorDb.rpc("monitoring_plan_decide", { p_plan_id: draft.id, p_decision: "approve" });
  const off = (k: string) => ({ LISA_V2_ENABLED: "true", SUPABASE_SERVICE_ROLE_KEY: "svc" } as Record<string, string>)[k];
  const r = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-noprov-1" }, t.editor.id, t.editor.session, off);
  assertEquals([r.status, r.body.ok, r.body.error], [409, false, "provider_not_configured"]);
  const disabled = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-noprov-2" }, t.editor.id, t.editor.session, () => undefined);
  assertEquals(disabled.body.error, "lisa_v2_disabled");
  // Fixture mode for ANOTHER workspace does not apply here.
  const elsewhere = env("99999999-9999-4999-8999-999999999999");
  const r2 = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-noprov-3" }, t.editor.id, t.editor.session,
    (k) => k === "LISA_V2_WORKSPACES" ? undefined : elsewhere(k));
  assertEquals(r2.body.error, "provider_not_configured");
  assertEquals((await sql`select count(*)::int n from public.lisa_scan_runs where workspace_id = ${t.ws}`)[0].n, 0, "no run was even claimed");
  assertEquals((await sql`select count(*)::int n from public.signal_events where workspace_id = ${t.ws}`)[0].n, 0);
});

// ── Cross-agent intelligence on the REAL stored event (2026-12-01) ─────────────────────────
import { loadWorkforceIntelligence, renderWorkforceIntelligence, type IntelDb } from "../../supabase/functions/_shared/workforceIntelligence.ts";

Deno.test("Shared intelligence: the real fixture run's event reaches every agent with fixture status, full scoring and the scan; another workspace sees nothing", opts, async () => {
  const t = await team(PROFILE);
  const other = await team(PROFILE);
  const e = env(t.ws);
  const draft = await draftFromChat(t.ws, t.editor.id);
  const editorDb = await as("authenticated", t.editor.id);
  await editorDb.rpc("monitoring_plan_decide", { p_plan_id: draft.id, p_decision: "approve" });
  const run = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "x-intel-0001" }, t.editor.id, t.editor.session, e);
  assertEquals(run.status, 200, JSON.stringify(run.body));

  const svc = await as("service_role");
  const intel = await loadWorkforceIntelligence(svc as unknown as IntelDb, t.ws, { size: { min: 50, max: 1000 } });
  const exp = intel.signals.find((s) => s.kind === "expansion")!;
  assert(exp, "the expansion event is retrieved");
  assertEquals(exp.is_fixture, true);
  assert(exp.relevance.contributions.length >= 3, JSON.stringify(exp.relevance));
  assertEquals(exp.relevance.contributions_total, exp.relevance.contributions.reduce((a, c) => a + c.points, 0));
  assert(exp.qualification_gaps.some((g) => /employee count unknown/.test(g)));
  assert(exp.prohibited_actions.includes("present it as real market evidence"));
  assert(intel.scans && intel.scans.length >= 1 && intel.scans[0].credits === 0 && intel.scans[0].fixture, JSON.stringify(intel.scans));
  assertEquals(intel.scans![0].plan_id, draft.id);
  const block = renderWorkforceIntelligence(intel);
  assert(block.includes(exp.id) && block.includes("TEST FIXTURE") && block.includes("one-time run of plan"));

  // 12. An unauthorized workspace cannot see it: through RLS as another workspace's owner, and the
  // service read scoped to the other workspace returns nothing of this one.
  const outsider = await as("authenticated", other.owner.id);
  const leaked = await loadWorkforceIntelligence(outsider as unknown as IntelDb, t.ws);
  assertEquals([leaked.signals.length, (leaked.scans ?? []).length], [0, 0]);
  const scoped = await loadWorkforceIntelligence(svc as unknown as IntelDb, other.ws);
  assertFalse(scoped.signals.some((s) => s.id === exp.id));
});

Deno.test("Signals E2E instruction guard: an approved plan stored without the instruction stamp is refused before any provider call", opts, async () => {
  const t = await team(PROFILE);
  const e = env(t.ws);
  const draft = await draftFromChat(t.ws, t.editor.id, { unstamped: true });
  const [row] = await sql`select target from public.monitoring_plans where id = ${draft.id}`;
  assertEquals((row.target as { scope?: unknown }).scope, undefined, "the fixture really stored the pre-contract shape");
  const editorDb = await as("authenticated", t.editor.id);
  assertEquals(((await editorDb.rpc("monitoring_plan_decide", { p_plan_id: draft.id, p_decision: "approve" })).data as { status: string }).status, "approved");
  const r = await lisa({ action: "run_plan", workspace_id: t.ws, plan_id: draft.id, request_id: "e2e-unstamped-1" }, t.editor.id, t.editor.session, e);
  assertEquals([r.status, r.body.error, r.body.reason], [409, "plan_instructions_invalid", "plan_predates_instruction_contract"], JSON.stringify(r.body));
  assertEquals((await sql`select count(*)::int n from public.lisa_scan_runs where workspace_id = ${t.ws}`)[0].n, 0, "no run was claimed");
  assertEquals((await sql`select count(*)::int n from public.signal_events where workspace_id = ${t.ws}`)[0].n, 0, "nothing was collected");
});
