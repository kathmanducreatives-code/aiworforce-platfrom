// LISA V2 reads shared by lisa-monitor and agent-collaboration (service client).
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../companyBrainContextLoader.ts";
import { WEEKLY_WINDOW_DAYS, type StoredSignalRow } from "./weekly.ts";
import { EVENT_FACTS_VERSION, type EventFactsV1 } from "./eventFacts.ts";
import { normalizeUrl } from "./sourceQuality.ts";
import { canonicalEvents } from "./canonical.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReadClient = { from(table: string): any };

/** The workspace's Company Brain context; null when it cannot be loaded. Callers authorize first. */
export async function loadBrain(admin: ReadClient, ws: string, now: Date): Promise<SharedBrainContext | null> {
  try {
    const r = await loadCompanyBrainContext(admin as unknown as LoaderDb, ws, { skipMembershipCheck: true, now });
    return r.ok ? r.context : null;
  } catch { return null; }
}

/** One stored source of a signal, as LISA judged it from the whole text. */
export interface StoredSource { url: string; domain: string; source_type: string | null; excerpt: string; negation: string | null; attributes: Record<string, unknown> }

/**
 * LISA V2 rows (actor_key lisa_v2) observed in the window, or the named ids, plus their evidence links —
 * ONE ROW PER REAL-WORLD EVENT (canonical.ts). A named id that is a duplicate of another stored row
 * resolves to that event's representative, whose evidence includes the duplicates' sources, so ATLAS,
 * ORION and mission handoffs never receive the same event twice.
 */
export async function storedLisaRows(admin: ReadClient, ws: string, now: Date, ids?: string[]): Promise<{ rows: StoredSignalRow[]; evidence: Map<string, Array<{ url: string; domain: string }>> ; /** The same sources in full, by signal id. */ sources: Map<string, StoredSource[]> }> {
  const since = new Date(now.getTime() - WEEKLY_WINDOW_DAYS * 86_400_000).toISOString();
  const cols = "id, workspace_id, signal_type, lifecycle_status, verification_status, confidence, occurred_at, observed_at, source_url, subject_type, subject_key, normalized_value, dedupe_key";
  const read = async (named: boolean) => {
    let q = admin.from("signal_events").select(cols).eq("workspace_id", ws).eq("actor_key", "lisa_v2");
    q = named ? q.in("id", ids) : q.gte("observed_at", since);
    const { data } = await q.order("observed_at", { ascending: false }).limit(200);
    return (data ?? []) as StoredSignalRow[];
  };
  // Named ids are read WITH the window's rows: a duplicate can only be recognised beside its siblings.
  const all = new Map<string, StoredSignalRow>();
  for (const r of [...(ids ? await read(true) : []), ...await read(false)]) if (!all.has(r.id)) all.set(r.id, r);
  const raw = [...all.values()];
  const evidence = new Map<string, Array<{ url: string; domain: string }>>(), told = new Map<string, StoredSource[]>(), sources = new Map<string, StoredSource[]>();
  if (raw.length) {
    const { data: ev } = await admin.from("signal_event_evidence")
      .select("signal_event_id, source_url, normalized_value")
      .eq("workspace_id", ws).in("signal_event_id", raw.map((r) => r.id)).limit(1000);
    for (const e of (ev ?? []) as Array<{ signal_event_id: string; source_url: string | null; normalized_value: { domain?: string; source_type?: string; excerpt?: string; negation?: string | null; attributes?: Record<string, unknown> } | null }>) {
      if (!e.source_url) continue;
      const list = evidence.get(e.signal_event_id) ?? [];
      list.push({ url: e.source_url, domain: e.normalized_value?.domain ?? "" });
      evidence.set(e.signal_event_id, list);
      const v = e.normalized_value ?? {};
      told.set(e.signal_event_id, [...told.get(e.signal_event_id) ?? [], { url: e.source_url, domain: v.domain ?? "", source_type: v.source_type ?? null, excerpt: v.excerpt ?? "", negation: v.negation ?? null, attributes: v.attributes ?? {} }]);
    }
  }
  const groups = canonicalEvents(raw as Array<StoredSignalRow & { id: string }>, (r) => evidence.get(r.id)?.length ?? 0)
    .filter((g) => !ids || [g.row, ...g.duplicates].some((r) => ids.includes(r.id)));
  const rows: StoredSignalRow[] = [];
  const out = new Map<string, Array<{ url: string; domain: string }>>();
  for (const g of groups) {
    const list = [...(evidence.get(g.row.id) ?? [])];
    for (const d of g.duplicates) for (const e of evidence.get(d.id) ?? []) if (!list.some((x) => x.url === e.url)) list.push(e);
    if (list.length) out.set(g.row.id, list);
    const full = [g.row, ...g.duplicates].flatMap((r) => told.get(r.id) ?? []);
    if (full.length) sources.set(g.row.id, full.filter((x, n) => full.findIndex((y) => y.url === x.url) === n));
    if (!g.duplicates.length) { rows.push(g.row); continue; }
    const nv = (g.row.normalized_value ?? {}) as Record<string, unknown>;
    rows.push({ ...g.row, normalized_value: { ...nv, lisa: { ...(nv.lisa as Record<string, unknown> ?? {}), duplicate_ids: g.duplicate_ids } } } as StoredSignalRow);
  }
  return { rows, evidence: out, sources };
}

/**
 * V2.2 · facts already read for this workspace, by normalised source URL. A page read once is never
 * bought again: sourceReading reuses these before any paid call. Rows written before V2.2 carry no
 * facts and are simply absent. Bounded (newest 200 events with facts).
 */
export async function cachedSourceFacts(admin: ReadClient, ws: string): Promise<Map<string, EventFactsV1>> {
  const out = new Map<string, EventFactsV1>();
  try {
    const { data } = await admin.from("signal_events").select("normalized_value")
      .eq("workspace_id", ws).eq("actor_key", "lisa_v2").not("normalized_value->lisa->facts", "is", null)
      .order("observed_at", { ascending: false }).limit(200);
    for (const r of (data ?? []) as Array<{ normalized_value: { lisa?: { facts?: EventFactsV1 | null } } | null }>) {
      const f = r.normalized_value?.lisa?.facts;
      if (!f || f.version !== EVENT_FACTS_VERSION || typeof f.source_url !== "string") continue;
      const key = normalizeUrl(f.source_url) ?? f.source_url;
      if (!out.has(key)) out.set(key, f);
    }
  } catch { /* the cache is an optimisation; without it pages are read (within the caps) */ }
  return out;
}
