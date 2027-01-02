// A PERSON'S DECISION ABOUT A COMPANY ("Not a fit", "Good fit"), from the two places one is stored:
//
//   brain_decision_events   "Good fit" / "Not a fit" on an ORION card (kind recommendation, ref = the
//                           company's domain), and decisions on a lead or an account
//   company_brain_memory    a saved decision on a lead, an account or a recommendation
//
// The LATEST decision about the company stands, whoever made it and whatever the reason: "Not a fit"
// holds until a person says "Good fit". No agent verdict lifts it, ATLAS's included. This is about ONE
// company; what the team's decisions teach about OTHER companies is still only a suggestion a person
// approves (brainStrategy/decisionLearning.ts). A dismissed signal says nothing about its company.
//
// "Good fit" is the person's own judgement, never a check: ORION may then offer a company that nothing settled,
// labelled as approved by a person. It lifts no exclusion, no ATLAS rejection and no proven failure (orionRankedList.ts).
//
// A read that FAILS is not "no rejections": `readable` is false and callers offer nothing. A table that
// does not exist on this environment holds no decisions.
import type { MemoryItem } from "./brainMemoryModel.ts";
import { normalizeDomain } from "./brainStrategy/decisionSubject.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ReadDb = { from(table: string): any };
export interface CompanyRefs { lead_ids?: readonly string[]; account_ids?: ReadonlyArray<string | null | undefined>; domain?: string | null }
export interface TeamRejections { readable: boolean; of(c: CompanyRefs): { at: string } | null; /** The "Good fit" that stands today: the latest decision, and a yes. Null when decisions could not be read. */ approved?(c: CompanyRefs): { at: string } | null }

const MAX_PAGES = 40;
const MEMORY_NO = /^(rejected|dismissed|declined|not_relevant|incorrect|false)$/, MEMORY_YES = /^(accepted|approved|confirmed|relevant)$/;
export const tableMissing = (e: unknown): boolean => {
  const x = (e ?? {}) as { code?: string; message?: string };
  return x.code === "42P01" || x.code === "PGRST205" || /does not exist|schema cache/i.test(String(x.message ?? ""));
};
const keyOf = (kind: string, ref: string): string | null => {
  if (kind !== "recommendation") return `${kind}:${ref}`;
  const d = normalizeDomain(ref);
  return d ? `domain:${d}` : null;
};

export async function loadTeamRejections(db: ReadDb, workspaceId: string, memoryDecisions: readonly MemoryItem[] = [], pageSize = 1000): Promise<TeamRejections> {
  // `yes`: a person said so. A note an agent wrote can end a rejection as before, but it approves nothing.
  const latest = new Map<string, { at: string; rejected: boolean; yes: boolean }>();
  const put = (key: string | null, at: string, rejected: boolean, yes: boolean) => {
    const held = key ? latest.get(key) : null;
    if (key && (!held || at > held.at || (at === held.at && rejected))) latest.set(key, { at, rejected, yes });
  };
  for (const m of memoryDecisions) {
    const outcome = String((m.value as { outcome?: unknown } | null)?.outcome ?? "");
    if (!m.scope_ref || !["lead", "account", "recommendation"].includes(m.scope) || !(MEMORY_NO.test(outcome) || MEMORY_YES.test(outcome))) continue;
    put(keyOf(m.scope, m.scope_ref), new Date(m.updated_at).toISOString(), MEMORY_NO.test(outcome), /^(accepted|approved|confirmed|relevant)$/.test(outcome) && (m.created_by_kind === "user" || m.approval_status === "approved"));
  }
  let readable = true;
  try {
    // Newest first. Every page restarts AT the last time read, so decisions sharing a timestamp are never skipped.
    let before: string | null = null;
    for (let page = 0; ; page++) {
      if (page === MAX_PAGES) { readable = false; break; }
      let q = db.from("brain_decision_events").select("id, subject_kind, subject_ref, outcome, decided_at")
        .eq("workspace_id", workspaceId).in("subject_kind", ["lead", "account", "recommendation"]);
      if (before) q = q.lte("decided_at", before);
      const { data, error } = await q.order("decided_at", { ascending: false }).limit(pageSize);
      if (error) { readable = tableMissing(error); break; }
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      for (const r of rows) put(keyOf(String(r.subject_kind), String(r.subject_ref)), new Date(String(r.decided_at)).toISOString(), r.outcome === "rejected", r.outcome === "accepted");
      if (rows.length < pageSize) break;
      const last = String(rows[rows.length - 1].decided_at);
      if (last === before) { readable = false; break; }
      before = last;
    }
    // A decision on a lead is about its company: any other record of that company carries it too.
    const leads = [...latest.keys()].filter((k) => k.startsWith("lead:")).map((k) => k.slice(5));
    for (let n = 0; readable && n < leads.length; n += 100) {
      const { data, error } = await db.from("lead_candidates").select("id, account_id").eq("workspace_id", workspaceId).in("id", leads.slice(n, n + 100)).limit(100);
      if (error) { readable = false; break; }
      for (const r of (data ?? []) as Array<{ id: string; account_id: string | null }>) {
        const d = latest.get(`lead:${r.id}`);
        if (d && r.account_id) put(`account:${r.account_id}`, d.at, d.rejected, d.yes);
      }
    }
  } catch { readable = false; }
  const last = (c: CompanyRefs) => {
    const domain = c.domain ? normalizeDomain(c.domain) : null;
    const keys = [...(c.lead_ids ?? []).map((x) => `lead:${x}`), ...(c.account_ids ?? []).filter(Boolean).map((x) => `account:${x}`), ...(domain ? [`domain:${domain}`] : [])];
    return keys.map((k) => latest.get(k)).filter((x) => !!x).sort((a, b) => b!.at.localeCompare(a!.at) || Number(b!.rejected) - Number(a!.rejected))[0];
  };
  return {
    readable,
    of: (c) => { const d = last(c); return d?.rejected ? { at: d.at } : null; },
    approved: (c) => { const d = readable ? last(c) : undefined; return d && !d.rejected && d.yes ? { at: d.at } : null; },
  };
}

/** Why the team's own decision keeps this company out, in words; null when it does not. */
export function teamRejectionText(t: TeamRejections, c: CompanyRefs): string | null {
  const hit = t.of(c);
  if (hit) return `rejected by a person on your team on ${hit.at.slice(0, 10)}`;
  return t.readable ? null : "your team's earlier rejections could not be read just now";
}
