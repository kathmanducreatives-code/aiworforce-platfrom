// agent-collaboration — the multi-agent handoff endpoint. DISABLED BY DEFAULT.
//
// Answers 409 unless AGENT_COLLAB_ENABLED=true AND LISA_V2_ENABLED=true (it
// reads LISA V2 signals, which stay off until the signal-table security
// remediation). Nothing here enriches a contact, publishes content or contacts
// anyone. Only research_run can call a paid provider, and only when it is switched on.
//
//   board        member (read)        ORION's coordination view: signals, proposed work, results
//   propose      editor/admin/owner   ORION proposes ATLAS research / LYRA content for one signal
//   decide       editor/admin/owner   approve / reject / cancel (agent_handoff_decide, role re-checked in-transaction)
//   atlas_plan   member (read)        the PREFILLED ATLAS mission for an approved research handoff
//   lyra_draft   editor/admin/owner   approved content handoff → one unpublished content_item draft (atomic)
//   atlas_report service key only     ATLAS reports progress / its result (the ATLAS track's completion hook)
//   atlas_launch editor/admin/owner   approved research → the message sent through ORION's Leads flow (its own approval + credits)
//   atlas_sync   editor/admin/owner   reads ATLAS's SAVED lead row for the company and records the result (no caller-supplied verdict)
//
// Shared research (_shared/research/), with its own switches, all off by default. Off: 409, and every action above works as before.
//   research_plan    editor/admin/owner   what is known, what is missing, the most it can cost. Sends nothing
//   research_run     editor/admin/owner   the approved question only (its hash), within its limit. The one action here that can spend
//                                          `again: true` also buys questions once more that were asked and left something open
//   research_questions member (read)     what LYRA could look up, from the Company Brain. Free; each goes through plan and run
//   research_spending owner/admin         this month's dollars, the limit, and every charge that nobody could confirm
//   research_resolve  owner/admin         what such a charge really cost. Works while research is off. Spends nothing
//   research_dispute editor/admin/owner   a stored statement is wrong: it is not used again
//
// Approving re-assesses the signal against the CURRENT Company Brain: if the
// Brain changed and would no longer recommend the work, approval is refused.

import { canBrain, normalizeWorkspaceRole, type BrainPermission } from "../_shared/brainRole.ts";
import { sessionIdFromBearer } from "../_shared/brainWriter.ts";
import { atlasView, lyraView } from "../_shared/companyBrainAgentViews.ts";
import type { SharedBrainContext } from "../_shared/companyBrainContextLoader.ts";
import { loadBrain, storedLisaRows, type StoredSource } from "../_shared/lisa/reads.ts";
import { toAgentSignal, type AgentSignal, type StoredSignalRow } from "../_shared/lisa/weekly.ts";
import { assessForOrion } from "../_shared/collab/lisaToOrion.ts";
import { atlasPreflight, buildAtlasResearchHandoff } from "../_shared/collab/orionToAtlas.ts";
import { loadTeamRejections, teamRejectionText } from "../_shared/teamRejections.ts";
import { buildLyraHandoff, draftFromBrief, type LyraContentBrief } from "../_shared/collab/lisaToLyra.ts";
import { handoffStatusFor, normalizeAtlasResult, type AtlasResearchResult } from "../_shared/collab/atlasToOrion.ts";
import { atlasFitProposal, submitProposals } from "../_shared/collab/brainFeedback.ts";
import { buildCollaborationBoard, type HandoffRow } from "../_shared/collab/board.ts";
import { advanceHandoff, decideHandoff, lyraDraft, proposeHandoff, type Rpc } from "../_shared/collab/store.ts";
import type { HandoffStatus } from "../_shared/collab/contract.ts";
import { fromBrain as contentBrain } from "../_shared/contentIntel/inputs.ts";
import { researchQuestions } from "../_shared/contentIntel/opportunities.ts";
import { type ResearchAsk, researchService } from "../_shared/research/service.ts";
import { withResearch, type ResearchNote } from "../_shared/research/agents.ts";
import { idempotencyKeyFor, type Handoff } from "../_shared/collab/contract.ts";
import { launchPacketFor, resultFromSavedLead, type LinkableHandoff, type SavedLeadRow } from "../_shared/collab/atlasMissionLink.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminClient = Rpc & { from(table: string): any };

export interface CollabDeps {
  env(key: string): string | undefined;
  admin: AdminClient;
  userIdFor(token: string): Promise<string | null>;
  now?: () => Date;
  /** For tests. */ fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

/** What research is about: one stored signal, or LYRA's own topics. */
export type ResearchTarget = { agent: "lisa" | "atlas" | "orion"; signal_id: string } | { agent: "lyra"; terms: string[]; geo: string | null };

export type CollabRequest =
  | { action: "board"; workspace_id: string }
  | { action: "propose"; workspace_id: string; signal_id: string; kinds: Array<"atlas_research" | "lyra_content"> }
  | { action: "decide"; workspace_id: string; handoff_id: string; decision: "approve" | "reject" | "cancel"; note?: string }
  | { action: "atlas_plan" | "lyra_draft" | "atlas_launch" | "atlas_sync"; workspace_id: string; handoff_id: string }
  | { action: "research_plan"; workspace_id: string; about: ResearchTarget; max_usd: number | null; again: boolean }
  | { action: "research_run"; workspace_id: string; about: ResearchTarget; max_usd: number | null; again: boolean; approval: string }
  | { action: "research_questions"; workspace_id: string }
  | { action: "research_spending"; workspace_id: string }
  | { action: "research_resolve"; workspace_id: string; purchase_id: string; usd: number; note: string }
  | { action: "research_dispute"; workspace_id: string; evidence_id: string; reason: string }
  | { action: "atlas_report"; workspace_id: string; handoff_id: string; stage: "queued" | "running" | "result"; result?: Partial<AtlasResearchResult> };

export function parseCollabRequest(b: unknown): { ok: true; req: CollabRequest } | { ok: false; error: string } {
  const o = (b ?? {}) as Record<string, unknown>;
  const ws = typeof o.workspace_id === "string" && UUID.test(o.workspace_id) ? o.workspace_id : null;
  if (!ws) return { ok: false, error: "workspace_id must be a uuid" };
  const hid = typeof o.handoff_id === "string" && UUID.test(o.handoff_id) ? o.handoff_id : null;
  switch (o.action) {
    case "board": return { ok: true, req: { action: "board", workspace_id: ws } };
    case "propose": {
      const sid = typeof o.signal_id === "string" && UUID.test(o.signal_id) ? o.signal_id : null;
      if (!sid) return { ok: false, error: "signal_id must be a uuid" };
      const kinds = (Array.isArray(o.kinds) ? o.kinds : ["atlas_research", "lyra_content"])
        .filter((k): k is "atlas_research" | "lyra_content" => k === "atlas_research" || k === "lyra_content");
      return { ok: true, req: { action: "propose", workspace_id: ws, signal_id: sid, kinds: [...new Set(kinds)] } };
    }
    case "decide": {
      if (!hid) return { ok: false, error: "handoff_id must be a uuid" };
      const d = o.decision;
      if (d !== "approve" && d !== "reject" && d !== "cancel") return { ok: false, error: "invalid decision" };
      return { ok: true, req: { action: "decide", workspace_id: ws, handoff_id: hid, decision: d, ...(typeof o.note === "string" ? { note: o.note.slice(0, 500) } : {}) } };
    }
    case "atlas_plan": case "lyra_draft": case "atlas_launch": case "atlas_sync":
      if (!hid) return { ok: false, error: "handoff_id must be a uuid" };
      return { ok: true, req: { action: o.action, workspace_id: ws, handoff_id: hid } };
    case "atlas_report": {
      if (!hid) return { ok: false, error: "handoff_id must be a uuid" };
      const st = o.stage;
      if (st !== "queued" && st !== "running" && st !== "result") return { ok: false, error: "invalid stage" };
      return { ok: true, req: { action: "atlas_report", workspace_id: ws, handoff_id: hid, stage: st,
        ...(o.result && typeof o.result === "object" ? { result: o.result as Partial<AtlasResearchResult> } : {}) } };
    }
    case "research_plan": case "research_run": {
      const about = researchTarget(o);
      if (!about) return { ok: false, error: "agent with a signal_id, or lyra with 1-5 terms" };
      const usd = o.max_usd === undefined || o.max_usd === null ? null : o.max_usd;
      if (usd !== null && !(typeof usd === "number" && usd >= 0 && usd <= 5)) return { ok: false, error: "max_usd must be between 0 and 5" };
      if (o.again !== undefined && typeof o.again !== "boolean") return { ok: false, error: "again must be true or false" };
      const again = o.again === true;
      if (o.action === "research_plan") return { ok: true, req: { action: "research_plan", workspace_id: ws, about, max_usd: usd, again } };
      if (typeof o.approval !== "string" || !/^[0-9a-f]{64}$/.test(o.approval)) return { ok: false, error: "approval must be the hash of the plan" };
      return { ok: true, req: { action: "research_run", workspace_id: ws, about, max_usd: usd, again, approval: o.approval } };
    }
    case "research_questions": return { ok: true, req: { action: "research_questions", workspace_id: ws } };
    case "research_spending": return { ok: true, req: { action: "research_spending", workspace_id: ws } };
    case "research_resolve":
      if (typeof o.purchase_id !== "string" || !UUID.test(o.purchase_id) || typeof o.usd !== "number" || !(o.usd >= 0 && o.usd <= 1000) || typeof o.note !== "string" || o.note.trim().length < 5) return { ok: false, error: "purchase_id, what it cost and a note are required" };
      return { ok: true, req: { action: "research_resolve", workspace_id: ws, purchase_id: o.purchase_id, usd: o.usd, note: o.note.slice(0, 500) } };
    case "research_dispute":
      if (typeof o.evidence_id !== "string" || !/^[0-9a-f]{40}$/.test(o.evidence_id) || typeof o.reason !== "string" || o.reason.trim().length < 5) return { ok: false, error: "evidence_id and a reason are required" };
      return { ok: true, req: { action: "research_dispute", workspace_id: ws, evidence_id: o.evidence_id, reason: o.reason.slice(0, 500) } };
  }
  return { ok: false, error: "unknown action" };
}

function researchTarget(o: Record<string, unknown>): ResearchTarget | null {
  if (o.agent === "lyra") {
    const terms = Array.isArray(o.terms) ? o.terms.filter((t): t is string => typeof t === "string" && t.trim().length >= 2 && t.length <= 80).map((t) => t.trim()) : [];
    return terms.length && terms.length <= 5 ? { agent: "lyra", terms, geo: typeof o.geo === "string" && /^[A-Z]{2}$/.test(o.geo) ? o.geo : null } : null;
  }
  return (o.agent === "lisa" || o.agent === "atlas" || o.agent === "orion") && typeof o.signal_id === "string" && UUID.test(o.signal_id) ? { agent: o.agent, signal_id: o.signal_id } : null;
}

/** The allowed steps from `from` to a final ATLAS state, or null. Mirrors agent_handoff_advance. */
export function pathTo(from: HandoffStatus, to: HandoffStatus): HandoffStatus[] | null {
  if (to === "blocked") return ["approved", "queued", "running"].includes(from) ? ["blocked"] : null;
  if (to === "failed") return from === "approved" ? ["queued", "failed"] : from === "queued" || from === "running" ? ["failed"] : null;
  if (to === "completed" || to === "partially_completed") {
    return from === "approved" ? ["queued", "running", to] : from === "queued" ? ["running", to] : from === "running" ? [to] : null;
  }
  return null;
}

export function permissionFor(a: CollabRequest["action"]): BrainPermission {
  // What was spent, and what an unclear charge cost, is for an owner or admin. The database checks the role again.
  if (a === "research_spending" || a === "research_resolve") return "activate";
  return a === "board" || a === "atlas_plan" || a === "research_questions" ? "read" : "edit";
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const HANDOFF_COLS = "id, kind, source_agent, target_agent, status, signal_ids, company, brain_fingerprint, reason, requires_approval, result, error, attempts, parent_id, created_at, updated_at, decided_at, payload";

async function handoffRow(admin: AdminClient, ws: string, id: string): Promise<(HandoffRow & { payload: Record<string, unknown> }) | null> {
  const { data } = await admin.from("agent_handoffs").select(HANDOFF_COLS).eq("workspace_id", ws).eq("id", id).maybeSingle();
  return (data ?? null) as (HandoffRow & { payload: Record<string, unknown> }) | null;
}

type Seen = { signal: AgentSignal; row: StoredSignalRow; sources: StoredSource[]; /** Stored research about this company, when there is any, and the signal without it. */ note?: ResearchNote; plain?: AgentSignal };
async function seenSignals(admin: AdminClient, ws: string, brain: SharedBrainContext | null, now: Date, ids?: string[]): Promise<Seen[]> {
  const { rows, evidence, sources } = await storedLisaRows(admin, ws, now, ids);
  return rows.map((row) => ({ signal: toAgentSignal(row, brain, now, evidence.get(row.id) ?? []), row, sources: sources.get(row.id) ?? [] })).filter((x): x is Seen => !!x.signal);
}
/** The newest signals with what research already found. Reads only; a failed read leaves the signal as it was. */
const RESEARCHED = 20;
async function signalsFor(research: ReturnType<typeof researchService>, admin: AdminClient, ws: string, brain: SharedBrainContext | null, now: Date, ids?: string[]): Promise<Seen[]> {
  const all = await seenSignals(admin, ws, brain, now, ids);
  if (research.off(ws)) return all;
  return await Promise.all(all.map(async (x, n) => {
    if (n >= RESEARCHED) return x;
    try { const k = await research.stored(ws, { agent: "lisa", ...x }); return k ? { ...x, ...k, plain: x.signal } : x; } catch { console.error("[agent-collaboration] stored research could not be read"); return x; }
  }));
}


/** Walk the handoff to the result's final state (each step a compare-and-set), then propose Brain feedback. */
async function applyAtlasResult(admin: AdminClient, ws: string, h: HandoffRow, result: AtlasResearchResult, now: Date): Promise<Response> {
  const to = handoffStatusFor(result);
  // A result may arrive at any stage ATLAS reached (a budget refusal before it
  // started, a crash while queued). Walk the ALLOWED path to the final state,
  // each step a compare-and-set; never skip the ledger's rules.
  const path = pathTo(h.status, to);
  if (!path) return json({ ok: false, outcome: "invalid_transition", status: h.status, summary: result.summary }, 409);
  let cur: HandoffStatus = h.status;
  let out = { outcome: "ok", status: cur as string | null };
  for (const step of path) {
    const final = step === to;
    out = await advanceHandoff(admin, { workspace_id: ws, handoff_id: h.id, agent: "atlas", expected: cur, to: step,
      result: final ? result as unknown as Record<string, unknown> : null, error: final && to !== "completed" ? result.summary : null });
    if (out.outcome !== "ok") break;
    cur = step;
  }
  if (out.outcome !== "ok") return json({ ok: false, ...out, summary: result.summary }, 409);
  // Feedback → Company Brain: a PENDING proposal, only for saved, decisive results.
  const p = atlasFitProposal(result, now.toISOString());
  const proposals = p ? await submitProposals(admin as unknown as Parameters<typeof submitProposals>[0], ws, "atlas", [p]) : [];
  return json({ ok: true, status: to, summary: result.summary, next_step: result.next_step, proposals });
}

export async function handleCollab(req: Request, deps: CollabDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (deps.env("AGENT_COLLAB_ENABLED") !== "true" || deps.env("LISA_V2_ENABLED") !== "true") return json({ error: "agent_collaboration_disabled" }, 409);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const token = authHeader.slice(7).trim();
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "invalid_json_body" }, 400); }
  const parsed = parseCollabRequest(body);
  if (!parsed.ok) return json({ error: "invalid_request", reason: parsed.error }, 400);
  const r = parsed.req;
  const now = deps.now?.() ?? new Date();
  const admin = deps.admin;

  // ── ATLAS's completion hook: service key only, never a browser ──
  if (r.action === "atlas_report") {
    const service = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!service || token !== service) return json({ error: "forbidden", reason: "service_key_required" }, 403);
    const h = await handoffRow(admin, r.workspace_id, r.handoff_id);
    if (!h || h.kind !== "atlas_research") return json({ error: "not_found" }, 404);
    if (r.stage !== "result") {
      const expected: HandoffStatus = r.stage === "queued" ? (h.status === "failed" ? "failed" : "approved") : "queued";
      const out = await advanceHandoff(admin, { workspace_id: r.workspace_id, handoff_id: h.id, agent: "atlas", expected, to: r.stage });
      return json({ ok: out.outcome === "ok", ...out }, out.outcome === "ok" ? 200 : 409);
    }
    const result = normalizeAtlasResult({ ...(r.result ?? {}), handoff_id: h.id, signal_id: h.signal_ids[0] ?? null,
      company: { name: h.company?.name ?? "", domain: h.company?.domain ?? null } });
    return await applyAtlasResult(admin, r.workspace_id, h, result, now);
  }

  // ── user paths: membership + role first ──
  const userId = await deps.userIdFor(token);
  if (!userId) return json({ error: "Unauthorized" }, 401);
  const { data: member } = await admin.from("workspace_members").select("role")
    .eq("workspace_id", r.workspace_id).eq("user_id", userId).maybeSingle();
  if (!member) return json({ error: "forbidden", reason: "not_member" }, 403);
  const role = normalizeWorkspaceRole((member as { role?: unknown }).role);
  const required = permissionFor(r.action);
  if (!canBrain(role, required)) return json({ error: "collab_role_forbidden", role, required }, 403);

  try {
    const brain = await loadBrain(admin, r.workspace_id, now);
    const research = researchService({ env: deps.env, db: admin, brain, now, ...(deps.fetch ? { fetch: deps.fetch } : {}) });

    // Searches LYRA could make for the customer's own topics. From the Company Brain, free, and nothing is sent.
    if (r.action === "research_questions") {
      return json({ ok: true, off: research.off(r.workspace_id), questions: researchQuestions(contentBrain(brain)).map((q) => ({ terms: q.ask.terms, geo: q.ask.geo, from: q.from, because: q.because, serves: q.serves })) });
    }
    // Also while research is switched off: a charge from before has to be settled all the same.
    if (r.action === "research_spending") return json({ ok: true, spending: await research.spending(r.workspace_id) });
    if (r.action === "research_resolve") return json({ ok: await research.resolve(r.workspace_id, r.purchase_id, r.usd, userId, r.note) });

    if (r.action === "research_plan" || r.action === "research_run" || r.action === "research_dispute") {
      const off = research.off(r.workspace_id);
      if (off) return json({ error: "shared_research_disabled", reason: off }, 409);
      if (r.action === "research_dispute") return json({ ok: await research.dispute(r.workspace_id, r.evidence_id, userId, r.reason) });
      let ask: ResearchAsk;
      if (r.about.agent === "lyra") ask = r.about;
      else {
        const [x] = await seenSignals(admin, r.workspace_id, brain, now, [r.about.signal_id]);
        if (!x) return json({ error: "signal_not_found" }, 404);
        ask = { agent: r.about.agent, signal: x.signal, row: x.row, sources: x.sources };
      }
      if (r.action === "research_plan") return json({ ok: true, plan: await research.plan(r.workspace_id, ask, r.max_usd, r.again) });
      const out = await research.run(r.workspace_id, ask, r.max_usd, r.approval, userId, r.again);
      if (!out.ok) return json({ ok: false, error: out.error, detail: "Something changed since the plan was shown. Look at a new plan first." }, 409);
      const x = out.result;
      return json({ ok: true, stop: x.stop, note: out.note, market_sources: out.market_sources, topics: x.topics, customer_type: x.customer_type, missing: x.missing, spent_usd: x.spent_usd, held_usd: x.held_usd, requests: x.used.length });
    }

    if (r.action === "board") {
      const signals = await signalsFor(research, admin, r.workspace_id, brain, now);
      const { data: hs } = await admin.from("agent_handoffs").select(HANDOFF_COLS).eq("workspace_id", r.workspace_id)
        .order("created_at", { ascending: false }).limit(200);
      return json({ ok: true, board: buildCollaborationBoard(signals.map((x) => assessForOrion(x.signal, brain, now)), (hs ?? []) as HandoffRow[], brain) });
    }

    if (r.action === "propose") {
      const [x] = await signalsFor(research, admin, r.workspace_id, brain, now, [r.signal_id]);
      if (!x) return json({ error: "signal_not_found" }, 404);
      const s = x.signal;
      const opp = assessForOrion(s, brain, now);
      if (!opp.trusted) return json({ ok: false, error: "not_recommended", blocked: opp.blocked, detail: opp.blocked_detail }, 409);
      // With research, the company's address can become a better one. The handoff keeps the key it has without research, so
      // one signal still makes one handoff of each kind.
      const sent = <P extends object>(h: Handoff<P>): Handoff<P> => {
        if (!x.note || !x.plain) return h;
        return withResearch({ ...h, idempotency_key: idempotencyKeyFor(h.kind, assessForOrion(x.plain, brain, now).company, h.signal_ids) }, x.note);
      };
      const results: Array<{ kind: string; outcome: string; id: string | null; status: string | null; detail?: string }> = [];
      for (const kind of r.kinds) {
        if (!opp.recommended.some((x) => x.kind === kind)) { results.push({ kind, outcome: "not_recommended", id: null, status: null }); continue; }
        if (kind === "atlas_research") {
          const contract = brain ? atlasView(brain, now) : null;
          const pre = atlasPreflight(opp, contract);
          if (!pre.ok) { results.push({ kind, outcome: pre.reason, id: null, status: null, detail: pre.detail }); continue; }
          const team = await loadTeamRejections(admin, r.workspace_id, brain?.decisions ?? []);
          // An address that is only possibly theirs can hold the company back here, never send it on.
          const no = teamRejectionText(team, { domain: opp.company.domain }) ?? (s.research?.other_addresses ?? []).map((domain) => { const x = teamRejectionText(team, { domain }); return x && `it may be the company at ${domain}, ${x}`; }).find(Boolean) ?? null;
          if (no) { results.push({ kind, outcome: "rejected_account", id: null, status: null, detail: `Not sent to ATLAS: ${no}.` }); continue; }
          results.push({ kind, ...(await proposeHandoff(admin, sent(buildAtlasResearchHandoff(r.workspace_id, opp, contract!)))) });
        } else {
          results.push({ kind, ...(await proposeHandoff(admin, sent(buildLyraHandoff(r.workspace_id, s, opp, brain ? lyraView(brain) : null,
            brain ? [...brain.exclusions.industries, ...brain.exclusions.companies, ...brain.exclusions.geographies] : [])))) });
        }
      }
      return json({ ok: results.some((x) => x.outcome === "created" || x.outcome === "duplicate"), opportunity: opp, results });
    }

    const h = await handoffRow(admin, r.workspace_id, r.handoff_id);
    if (!h) return json({ error: "not_found" }, 404);

    // A handoff says what was known when it was proposed. Research may have looked since then, and then only an address that
    // is proven today goes into the mission. An address that was merely likely is left out, and the mission says so. What is
    // stored stays as it was approved.
    const asKnownToday = async (): Promise<{ row: typeof h; /** Why research speaks against it now. */ against: string | null }> => {
      const [x] = h.kind === "atlas_research" && h.signal_ids[0] ? await signalsFor(research, admin, r.workspace_id, brain, now, [h.signal_ids[0]]) : [];
      if (!x?.note || !brain) return { row: h, against: null };
      const opp = assessForOrion(x.signal, brain, now);
      if (!opp.trusted || !opp.recommended.some((y) => y.kind === h.kind)) return { row: h, against: opp.blocked_detail ?? "Shared research no longer supports this action." };
      if ((opp.company.domain ?? null) === (h.company?.domain ?? null)) return { row: h, against: null };
      const fresh = buildAtlasResearchHandoff(r.workspace_id, opp, atlasView(brain, now));
      return { row: { ...h, company: fresh.company, payload: { ...h.payload, company: fresh.payload.company, prefilled_mission: fresh.payload.prefilled_mission } }, against: null };
    };

    if (r.action === "atlas_plan") {
      if (h.kind !== "atlas_research") return json({ error: "not_found" }, 404);
      if (!["approved", "queued", "running", "completed", "partially_completed"].includes(h.status)) {
        return json({ ok: false, error: "not_approved", status: h.status }, 409);
      }
      const { row } = await asKnownToday();
      return json({ ok: true, status: h.status, plan: (row.payload as { prefilled_mission?: unknown }).prefilled_mission ?? null,
        request: row.payload, note: "Launching this mission in Leads is a separate, approved and budgeted step." });
    }

    if (r.action === "atlas_launch") {
      // The approved handoff becomes a mission ONLY through ORION's Leads flow,
      // whose own approval and credit reservation govern spend.
      // First whether the signal still stands: the ledger's own rule, which is also applied when a handoff is proposed and
      // decided. A signal that was withdrawn or ran out since then starts nothing, whatever research knows about the company.
      if (h.kind === "atlas_research" && h.status === "approved") {
        const { data: problem, error } = await admin.rpc("agent_handoff_signal_problem", { p_workspace_id: r.workspace_id, p_kind: h.kind, p_signal_ids: h.signal_ids });
        if (error) return json({ ok: false, error: "signal_check_failed", status: h.status, detail: "It could not be checked whether the signal still stands, so nothing was started. Try again." }, 409);
        if (problem) return json({ ok: false, error: "signal_no_longer_current", status: h.status, reason: String(problem), detail: "The signal behind this handoff no longer stands, so nothing was started. Propose it again from a current signal." }, 409);
      }
      const { row, against } = await asKnownToday();
      if (against && h.status === "approved") return json({ ok: false, error: "research_changed_not_recommended", detail: against }, 409);
      const out = launchPacketFor(row as unknown as LinkableHandoff);
      if (!out.ok) return json({ ok: false, error: out.reason, status: out.status ?? h.status }, 409);
      return json({ ok: true, launch: out.packet });
    }

    if (r.action === "atlas_sync") {
      if (h.kind !== "atlas_research") return json({ error: "not_found" }, 404);
      if (!["approved", "queued", "running"].includes(h.status)) return json({ ok: true, status: h.status, synced: false, reason: "already_final" });
      const { data: leads } = await admin.from("lead_candidates")
        .select("id, status, reason, created_at, account_id, accounts(domain, name), " +
          "atlas_verdict:raw->agentory_pipeline->company_verification->>verdict, atlas_verification_stale:raw->agentory_pipeline->company_verification->>stale, checks:raw->agentory_pipeline->qualification->checks")
        .eq("workspace_id", r.workspace_id).order("created_at", { ascending: false }).limit(200);
      const result = resultFromSavedLead((await asKnownToday()).row as unknown as LinkableHandoff, (leads ?? []) as SavedLeadRow[]);
      if (!result) return json({ ok: true, status: h.status, synced: false, reason: "no_saved_result_yet" });
      return await applyAtlasResult(admin, r.workspace_id, h, result, now);
    }

    if (r.action === "lyra_draft") {
      if (h.kind !== "lyra_content") return json({ error: "not_found" }, 404);
      const brief = (h.payload as { brief?: LyraContentBrief }).brief;
      if (!brief) return json({ error: "invalid_handoff" }, 409);
      const out = await lyraDraft(admin, { workspace_id: r.workspace_id, handoff_id: h.id, draft: draftFromBrief(brief) as unknown as Record<string, unknown> });
      const ok = out.outcome === "created" || out.outcome === "duplicate";
      return json({ ok, ...out, published: false }, ok ? 200 : 409);
    }

    if (r.action !== "decide") return json({ error: "invalid_request" }, 400);
    if (r.decision === "approve" && h.signal_ids[0]) {
      const [x] = await signalsFor(research, admin, r.workspace_id, brain, now, [h.signal_ids[0]]);
      const opp = x ? assessForOrion(x.signal, brain, now) : null;
      const still = !!opp && opp.trusted && opp.recommended.some((x) => x.kind === h.kind);
      // Research may have found since then that this is another company, or that it does not fit. Approving would ignore that.
      const changed = h.brain_fingerprint !== (brain?.fingerprint ?? null);
      if (!still && (changed || x?.note)) {
        return json({ ok: false, error: changed ? "brain_changed_not_recommended" : "research_changed_not_recommended", detail: opp?.blocked_detail ?? "The current Company Brain no longer supports this action." }, 409);
      }
    }
    const sessionId = sessionIdFromBearer(authHeader);
    if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
    const out = await decideHandoff(admin, { workspace_id: r.workspace_id, actor_id: userId, session_id: sessionId, handoff_id: h.id, decision: r.decision, note: r.note ?? null });
    const status = out.outcome === "ok" ? 200 : out.outcome === "session_invalid" ? 401 : out.outcome === "not_found" ? 404
      : out.outcome === "invalid_transition" || out.outcome === "blocked" ? 409 : out.outcome === "database_rejected" ? 500 : 403;
    return json({ ok: out.outcome === "ok", ...out }, status);
  } catch (e) {
    console.error("[agent-collaboration]", e instanceof Error ? e.message : String(e));
    return json({ error: "internal_error" }, 500);
  }
}
