// LISA · CANONICAL SINGLE-ROW READ (V2.2). A consumer that acts on ONE signal by id (ATLAS signal
// qualification, Chat's focused signal) resolves it to its event's representative, so two stored
// duplicates of one event lead to one qualification and one mission — never two. Read-only; no migration.
import { canonicalFor, type CanonicalInputRow } from "./canonical.ts";
import { withEvidenceRows, type EvidenceRowLike } from "../signalHandoff.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReadClient = { from(table: string): any };

/**
 * The stored row `id` (this workspace only) — or, when it is a duplicate, its event's representative —
 * with every member's evidence sources joined in and `lisa.duplicate_ids` naming the folded rows.
 * Rows that are not LISA rows are returned unchanged. A failed sibling read returns the row as read.
 */
export async function canonicalSignalById<T extends CanonicalInputRow>(admin: ReadClient, ws: string, id: string, columns: string): Promise<T | null> {
  const { data, error } = await admin.from("signal_events").select(columns).eq("workspace_id", ws).eq("id", id).maybeSingle();
  if (error || !data) return null;
  const row = data as T;
  const lisa = (row.normalized_value as { lisa?: unknown } | null)?.lisa;
  if (!lisa || !row.signal_type) return row;
  try {
    const { data: sib, error: e2 } = await admin.from("signal_events").select(columns)
      .eq("workspace_id", ws).eq("signal_type", row.signal_type).eq("lifecycle_status", "active")
      .not("normalized_value->lisa", "is", null).order("observed_at", { ascending: false }).limit(200);
    if (e2) return row;
    const all = new Map<string, T>([[row.id, row]]);
    for (const r of (sib ?? []) as T[]) if (!all.has(r.id)) all.set(r.id, r);
    const g = canonicalFor(id, [...all.values()]);
    if (!g || !g.duplicates.length) return row;
    const members = [g.row, ...g.duplicates];
    const { data: ev } = await admin.from("signal_event_evidence").select("signal_event_id, source_url, normalized_value")
      .eq("workspace_id", ws).in("signal_event_id", members.map((m) => m.id)).limit(1000);
    const joined = withEvidenceRows(members as never[], (ev ?? []) as EvidenceRowLike[]) as unknown as T[];
    const evidence: Array<{ url?: unknown }> = [];
    for (const m of joined) {
      const list = (m.normalized_value as { lisa?: { evidence?: unknown } } | null)?.lisa?.evidence;
      for (const e of Array.isArray(list) ? list as Array<{ url?: unknown }> : []) if (!evidence.some((x) => x.url === e.url)) evidence.push(e);
    }
    const rep = joined[0];
    const nv = (rep.normalized_value ?? {}) as Record<string, unknown>;
    return { ...rep, normalized_value: { ...nv, lisa: { ...(nv.lisa as Record<string, unknown>), evidence, duplicate_ids: g.duplicate_ids } } };
  } catch {
    return row;
  }
}
