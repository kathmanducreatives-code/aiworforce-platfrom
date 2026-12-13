// ONE ATOMIC WRITER FOR raw.agentory_pipeline (architecture rev 3 §7, migration M-1).
//
// ── THE BUG THIS CLOSES ─────────────────────────────────────────────────────────────────────────
//
// Every writer of accounts.raw / lead_candidates.raw read the row, merged in the application and
// wrote the WHOLE object back. Two writers that read the same version lost one update, and
// persistVerification wrote from the snapshot its run loaded at the start, so anything written
// since (another lead's verification of the same company, a future commercial assessment, a user's
// decision) was silently erased. A merge in the application cannot fix that: the race is between
// the read and the write.
//
// ── HOW ─────────────────────────────────────────────────────────────────────────────────────────
//
// `pipeline_patch` (M-1) sets or deletes NAMED keys under the row lock, computed from the locked
// row, so keys it does not name are never touched. Each key has a version the database maintains
// by trigger (no writer can forge it). A writer whose new value depends on the current one (a
// fact-by-fact merge, a status derived from the current status) passes the versions it read; on a
// mismatch nothing is written and `patchWithRetry` RE-READS AND RECOMPUTES — it never blind-merges.
//
// Each key has owners (PIPELINE_KEY_OWNERS). A writer may only set keys it owns, so a new module
// cannot quietly start writing another's key; tests/edge-functions/_shared/pipelineStoreOwnership
// pins that no module writes raw outside this store (legacy writers are listed, frozen, and must
// be converted before production).

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export type PipelineTable = "accounts" | "lead_candidates";
export type PipelineOwner = "atlas_discovery" | "atlas_verification" | "commercial_assessment" | "user_decision";

/** Which writers may set each key. A key absent here cannot be written through this store. */
export const PIPELINE_KEY_OWNERS: Readonly<Record<string, readonly PipelineOwner[]>> = Object.freeze({
  // ATLAS discovery attribution (projection.ts)
  version: ["atlas_discovery"], icp: ["atlas_discovery"], canonical_record: ["atlas_discovery"], rank: ["atlas_discovery"],
  signals: ["atlas_discovery"], outreach_blockers: ["atlas_discovery"], provenance: ["atlas_discovery"],
  company_ids: ["atlas_discovery"], contact_verification: ["atlas_discovery"], business_model: ["atlas_discovery"],
  accepted_as_likely: ["atlas_discovery"], plan_id: ["atlas_discovery"],
  // Shared, merged from the CURRENT value (version-checked): discovery and verification both write.
  statuses: ["atlas_discovery", "atlas_verification"],
  qualification: ["atlas_discovery", "atlas_verification"],
  company_facts: ["atlas_discovery", "atlas_verification"],
  // Verification owns it; discovery only marks a stale one `stale: true` (mergeLeadUpdate).
  company_verification: ["atlas_verification", "atlas_discovery"],
  // Written by commercial_assessment_complete (SQL) — listed so nothing else claims it.
  commercial_assessment_ref: ["commercial_assessment"],
  user_decision: ["user_decision"],
});

/** The keys discovery writes on a lead: a discovery update deletes the ones its new row lacks. */
export const DISCOVERY_LEAD_KEYS: readonly string[] = Object.freeze(
  Object.entries(PIPELINE_KEY_OWNERS).filter(([k, o]) => o[0] === "atlas_discovery" && k !== "company_facts").map(([k]) => k),
);

export interface PipelineRowState {
  ap: Record<string, unknown>;
  versions: Record<string, number>;
  columns: Record<string, string | null>;
}

export interface PipelinePatch {
  set: Record<string, unknown>;                  // value null deletes the key
  columns?: Record<string, string | null>;       // accounts: location, industry, domain_if_null; leads: status, reason
}

export type PatchResult =
  | { ok: true; versions: Record<string, number> }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "version_conflict"; conflicts: Record<string, unknown> };

export interface PipelineStore {
  read(table: PipelineTable, workspaceId: string, id: string): Promise<PipelineRowState | null>;
  patch(table: PipelineTable, workspaceId: string, id: string, p: {
    set: Record<string, unknown>; expected?: Record<string, number>;
    columns?: Record<string, string | null>; expectedColumns?: Record<string, string | null>;
  }): Promise<PatchResult>;
}

export class PipelineOwnershipError extends Error {}

export function assertOwns(owner: PipelineOwner, keys: Iterable<string>): void {
  for (const k of keys) {
    if (!(PIPELINE_KEY_OWNERS[k] ?? []).includes(owner)) throw new PipelineOwnershipError(`${owner} may not write agentory_pipeline.${k}`);
  }
}

export const MAX_PATCH_ATTEMPTS = 5;

/**
 * Read → compute → patch with the versions read; on a conflict, read again and recompute.
 * `reads` are the keys (and `readColumns` the columns) the computation depends on: their versions
 * must still be the ones read when the write lands. Every key written is checked too.
 * `compute` returning null means "nothing to write".
 */
export async function patchWithRetry(store: PipelineStore, table: PipelineTable, workspaceId: string, id: string, o: {
  owner: PipelineOwner;
  reads: readonly string[];
  readColumns?: readonly string[];
  compute: (s: PipelineRowState) => PipelinePatch | null;
  maxAttempts?: number;
}): Promise<{ ok: true; attempts: number; versions: Record<string, number> | null } | { ok: false; attempts: number; reason: "not_found" | "conflict_retries_exhausted" }> {
  const max = o.maxAttempts ?? MAX_PATCH_ATTEMPTS;
  for (let attempt = 1; attempt <= max; attempt++) {
    const s = await store.read(table, workspaceId, id);
    if (!s) return { ok: false, attempts: attempt, reason: "not_found" };
    const p = o.compute(s);
    if (!p) return { ok: true, attempts: attempt, versions: null };
    assertOwns(o.owner, Object.keys(p.set));
    const expected: Record<string, number> = {};
    for (const k of new Set([...o.reads, ...Object.keys(p.set)])) expected[k] = s.versions[k] ?? 0;
    const expectedColumns: Record<string, string | null> = {};
    for (const c of o.readColumns ?? []) expectedColumns[c] = s.columns[c] ?? null;
    const r = await store.patch(table, workspaceId, id, {
      set: p.set, expected, ...(p.columns && Object.keys(p.columns).length ? { columns: p.columns } : {}),
      ...(Object.keys(expectedColumns).length ? { expectedColumns } : {}),
    });
    if (r.ok) return { ok: true, attempts: attempt, versions: r.versions };
    if (r.reason === "not_found") return { ok: false, attempts: attempt, reason: "not_found" };
  }
  return { ok: false, attempts: max, reason: "conflict_retries_exhausted" };
}

// ── Supabase implementation (service role) ──────────────────────────────────────────────────────

type RpcClient = Pick<SupabaseClient, "from" | "rpc">;

const COLUMNS: Record<PipelineTable, string> = { accounts: "raw, pipeline_versions, location, industry, domain", lead_candidates: "raw, pipeline_versions, status, reason" };

export function supabasePipelineStore(admin: RpcClient): PipelineStore {
  return {
    async read(table, ws, id) {
      const { data, error } = await admin.from(table).select(COLUMNS[table]).eq("workspace_id", ws).eq("id", id).maybeSingle();
      if (error) throw new Error(`${table} read: ${error.message}`);
      if (!data) return null;
      const row = data as unknown as Record<string, unknown>;
      const apRaw = ((row.raw ?? {}) as Record<string, unknown>).agentory_pipeline;
      const ap = apRaw && typeof apRaw === "object" && !Array.isArray(apRaw) ? apRaw as Record<string, unknown> : {};
      const versions = Object.fromEntries(Object.entries((row.pipeline_versions ?? {}) as Record<string, unknown>).map(([k, v]) => [k, Number(v)]));
      const columns: Record<string, string | null> = {};
      for (const c of table === "accounts" ? ["location", "industry", "domain"] : ["status", "reason"]) columns[c] = (row[c] ?? null) as string | null;
      return { ap, versions, columns };
    },
    async patch(table, ws, id, p) {
      const { data, error } = await admin.rpc("pipeline_patch", {
        p_table: table, p_workspace_id: ws, p_id: id, p_set: p.set, p_expected: p.expected ?? null,
        p_columns: p.columns ?? null, p_expected_columns: p.expectedColumns ?? null,
      });
      if (error) throw new Error(`pipeline_patch: ${error.message}`);
      const d = data as { ok: boolean; reason?: string; versions?: Record<string, number>; conflicts?: Record<string, unknown> };
      if (d.ok) return { ok: true, versions: d.versions ?? {} };
      if (d.reason === "version_conflict") return { ok: false, reason: "version_conflict", conflicts: d.conflicts ?? {} };
      return { ok: false, reason: "not_found" };
    },
  };
}

/** `LEAD_PIPELINE_ATOMIC_WRITES=enabled` routes lead-pipeline writes through pipeline_patch (needs M-1). */
export function atomicWritesEnabled(read: (k: string) => string | undefined): boolean {
  return (read("LEAD_PIPELINE_ATOMIC_WRITES") ?? "").trim().toLowerCase() === "enabled";
}
