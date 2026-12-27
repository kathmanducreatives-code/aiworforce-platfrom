// WHO MAY BE CONTACTED OR ENRICHED. One gate for ORION, chat, outreach drafts and paid lookups.
//
// Outreach keeps its own ORDER (contact title, phone); this decides only who is OUT. It is ORION's gate
// (rankTable), not a second one: a company ORION may never offer is one nothing here selects:
// a Company Brain exclusion, a person's rejection or a closed lead, a current ATLAS rejection, or a
// required rule proven to fail. Unknown or unverified is NOT out. One thing WAITS: a company that a stored
// label or text says may match an exclusion is verified by ATLAS before anyone is contacted or looked up.
// Reads only, $0, no model.
//
// Records that cannot be read stop the work (`ok: false`): "could not check" never means "allowed".
import { brainExclusionFor } from "./companyBrainAgentViews.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "./companyBrainContextLoader.ts";
import type { EvidenceItem } from "./evidence/model.ts";
import { retrieveEvidence, type EvidenceDb } from "./evidence/retrieve.ts";
import { orionAssessmentFor, type OrionAssessmentView } from "./orionAssessmentReadModel.ts";
import { buildLeadTable, type LeadRow, maybeText } from "./orionRankedList.ts";
import { type ExclusionSubject, rankTable, type RecommendationInput, TEAM_CLOSED, whyOut } from "./orionRecommendations.ts";
import { loadTeamRejections, tableMissing, type TeamRejections, teamRejectionText } from "./teamRejections.ts";

type GateInputs = Required<Pick<RecommendationInput, "buyerPersonas" | "assessments" | "leadFacts">> & Pick<RecommendationInput, "excluded" | "rejected">;

/** What the gate weighs for each company: the Brain's exclusions, the team's rejections, and D2 per lead ($0, no model). */
export function gateInputs(i: { items: readonly EvidenceItem[]; brain: SharedBrainContext | null; team: TeamRejections; now: Date }): GateInputs {
  const profile = (i.brain?.effective_profile ?? i.brain?.profile ?? null) as Record<string, unknown> | null;
  const buyerPersonas = Array.isArray(profile?.buyer_personas) ? (profile!.buyer_personas as unknown[]).map(String).filter(Boolean) : [];
  const assessments = new Map<string, OrionAssessmentView>();
  const accountOf = new Map<string, string | null>();
  // The stored industry and place: an exclusion holds even when only the saved account shows it.
  const leadFacts = new Map<string, { industry: string | null; employee_count: string | null; location: string | null }>();
  for (const e of i.items) {
    if (e.source_type !== "lead" || !e.d2) continue;
    accountOf.set(e.provenance.record_id, e.d2.account_id ?? null);
    leadFacts.set(e.provenance.record_id, { industry: e.d2.industry, employee_count: e.d2.employee_count, location: e.d2.location ?? null });
    const signal = e.atlas?.signal_id ? i.items.find((x) => x.source_type === "lisa_signal" && x.provenance.record_id === e.atlas!.signal_id) ?? null : null;
    try { assessments.set(e.provenance.record_id, orionAssessmentFor({ lead: e, d2: e.d2, signal, profile, buyerPersonas, now: i.now })); }
    catch { /* a malformed stored row is shown without an assessment, never guessed */ }
  }
  return {
    buyerPersonas, assessments, leadFacts,
    excluded: i.brain ? (c: ExclusionSubject) => brainExclusionFor(i.brain!, c) : undefined,
    rejected: (r: LeadRow) => teamRejectionText(i.team, { lead_ids: r.lead_ids, account_ids: r.lead_ids.map((id) => accountOf.get(id)), domain: r.domain }),
  };
}

export interface Blocked { id: string; company: string; why: string }
export type GateResult = { ok: true; blocked: Map<string, Blocked> } | { ok: false };
const MAX_LEADS = 100;

/** Memory that failed to read hides approved exclusions; memory that is not installed holds none. */
async function brainReadable(db: EvidenceDb, workspaceId: string, brain: SharedBrainContext | null): Promise<boolean> {
  if (!brain || brain.warnings.includes("brain_unavailable")) return false;
  if (!brain.warnings.includes("memory_unavailable")) return true;
  const { error } = await db.from("company_brain_memory").select("id").eq("workspace_id", workspaceId).limit(1);
  return tableMissing(error);
}

/** The caller has already authorized the workspace. Every other record of the same accounts is weighed too. */
export async function gateLeads(db: EvidenceDb, i: { workspaceId: string; leadIds: readonly string[]; now?: Date }): Promise<GateResult> {
  const ids = [...new Set(i.leadIds)], now = i.now ?? new Date(), blocked = new Map<string, Blocked>();
  if (!ids.length) return { ok: true, blocked };
  try {
    for (let n = 0; n < ids.length; n += MAX_LEADS / 2) {
      const batch = ids.slice(n, n + MAX_LEADS / 2);
      const own = await db.from("lead_candidates").select("id, account_id, status").eq("workspace_id", i.workspaceId).in("id", batch);
      if (own.error) return { ok: false };
      const rows = (own.data ?? []) as Array<{ id: string; account_id: string | null; status: string | null }>;
      const accounts = [...new Set(rows.map((r) => r.account_id).filter((x): x is string => !!x))];
      const kin = accounts.length ? await db.from("lead_candidates").select("id").eq("workspace_id", i.workspaceId).in("account_id", accounts)
        .order("created_at", { ascending: false }).limit(1000) : { data: [], error: null };
      if (kin.error) return { ok: false };
      const all = [...new Set([...rows.map((r) => r.id), ...((kin.data ?? []) as Array<{ id: string }>).map((r) => r.id)])];
      const items: EvidenceItem[] = [];
      let brain: SharedBrainContext | null = null;
      for (let k = 0; k < all.length; k += MAX_LEADS) {
        const got = await retrieveEvidence(db, { workspaceId: i.workspaceId, skipMembershipCheck: true, leadIds: all.slice(k, k + MAX_LEADS), limit: MAX_LEADS, perSourceLimit: MAX_LEADS, now });
        if (!got.ok || got.sources.lead === "unavailable") return { ok: false };
        brain = got.brain;
        for (const e of got.items) if (!items.some((x) => x.id === e.id)) items.push(e);
      }
      if (all.length && !(await brainReadable(db, i.workspaceId, brain))) return { ok: false };
      const team = await loadTeamRejections(db, i.workspaceId, brain?.decisions ?? []);
      if (!team.readable) return { ok: false };
      const table = rankTable({ table: buildLeadTable(items, []), sample: [], all: items, goals: [], now, ...gateInputs({ items, brain, team, now }) });
      for (const id of batch) {
        const row = rows.find((r) => r.id === id), company = table.rows.find((r) => r.lead_ids.includes(id));
        // A lead whose company was read but not weighed has not been checked: never "allowed".
        if (row && !company && items.some((e) => e.source_type === "lead" && e.provenance.record_id === id && (e.subject.name || e.subject.domain))) return { ok: false };
        if (row && !items.some((e) => e.source_type === "lead" && e.provenance.record_id === id)) return { ok: false };
        const why = !row ? "it is not a saved lead in this workspace"
          : company ? (company.tier === 2 ? whyOut(company) : company.possible_exclusion ? `${maybeText(company.possible_exclusion)}: verify it with ATLAS first` : null)
          // A lead with no company on file: only its own record can close it.
          : TEAM_CLOSED.test(String(row.status)) ? `its saved status is "${row.status}"` : teamRejectionText(team, { lead_ids: [id], account_ids: [row.account_id] });
        if (why) blocked.set(id, { id, company: company?.name ?? "That lead", why });
      }
    }
    return { ok: true, blocked };
  } catch (e) {
    console.warn("[company-gate] unavailable", e instanceof Error ? e.message : String(e));
    return { ok: false };
  }
}

/**
 * The same gate for a company a run found, known by name, LinkedIn page or website. Its saved records are
 * found by any of them; an exact name shared by two companies errs on the side of not paying for a lookup.
 */
export async function gateCompany(db: EvidenceDb, i: { workspaceId: string; name: string | null; linkedinUrl?: string | null; now?: Date }): Promise<{ ok: true; why: string | null } | { ok: false }> {
  try {
    const loaded = await loadCompanyBrainContext(db as unknown as LoaderDb, i.workspaceId, { skipMembershipCheck: true, now: i.now });
    const brain = loaded.ok ? loaded.context : null;
    if (!brain || !(await brainReadable(db, i.workspaceId, brain))) return { ok: false };
    const hit = brainExclusionFor(brain, { name: i.name, domain: null });
    if (hit) return { ok: true, why: `excluded by your Company Brain rule "${hit.label}"` };
    const accounts = () => db.from("accounts").select("id, domain").eq("workspace_id", i.workspaceId);
    const found = await Promise.all([
      ...(i.name ? [accounts().ilike("name", i.name.trim().replace(/[\\%_]/g, (c) => `\\${c}`)).limit(50)] : []),
      ...(i.linkedinUrl ? [accounts().eq("linkedin_url", i.linkedinUrl).limit(50)] : []),
    ]) as Array<{ data: Array<{ id: string; domain: string | null }> | null; error: unknown }>;
    if (found.some((r) => r.error)) return { ok: false };
    const held = found.flatMap((r) => r.data ?? []);
    if (!held.length) return { ok: true, why: null };
    const team = await loadTeamRejections(db, i.workspaceId, brain.decisions);
    const no = held.map((x) => teamRejectionText(team, { account_ids: [x.id], domain: x.domain })).find((x) => !!x);
    if (!team.readable) return { ok: false };
    if (no) return { ok: true, why: no };
    const leads = await db.from("lead_candidates").select("id").eq("workspace_id", i.workspaceId).in("account_id", [...new Set(held.map((x) => x.id))]).limit(100);
    if (leads.error) return { ok: false };
    const g = await gateLeads(db, { workspaceId: i.workspaceId, leadIds: ((leads.data ?? []) as Array<{ id: string }>).map((l) => l.id), now: i.now });
    return g.ok ? { ok: true, why: [...g.blocked.values()][0]?.why ?? null } : g;
  } catch (e) {
    console.warn("[company-gate] unavailable", e instanceof Error ? e.message : String(e));
    return { ok: false };
  }
}

/** The leads that may be worked on, in the order given (the outreach order), and who was left out and why. */
export async function contactableLeads<T extends { id: string }>(db: EvidenceDb, workspaceId: string, leads: readonly T[]):
  Promise<{ ok: boolean; leads: T[]; skipped: Blocked[] }> {
  const g = await gateLeads(db, { workspaceId, leadIds: leads.map((l) => l.id) });
  if (!g.ok) return { ok: false, leads: [], skipped: [] };
  return { ok: true, leads: leads.filter((l) => !g.blocked.has(l.id)), skipped: [...g.blocked.values()] };
}

export const GATE_UNAVAILABLE = "I couldn't check your exclusions and earlier rejections just now, so I didn't start anything. Nothing was sent or charged. Please try again.";
/** "Acme (rejected by …)", each company once, at most five named. */
export function skippedText(skipped: readonly Blocked[]): string {
  const once = [...new Map(skipped.map((b) => [b.company, `${b.company} (${b.why})`])).values()];
  return once.slice(0, 5).join("; ") + (once.length > 5 ? `; and ${once.length - 5} more` : "");
}
/** The reply when nobody may be worked on. */
export const nobodyLeftText = (skipped: readonly Blocked[]) =>
  `None of these companies can be contacted or enriched: ${skippedText(skipped)}. Nothing was sent or charged. If one is wrong, change the rule in your Company Brain or mark the company "Good fit" on its ORION card.`;
