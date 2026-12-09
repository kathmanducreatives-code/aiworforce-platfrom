// LISA V2 reads shared by lisa-monitor and agent-collaboration (service client).
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../companyBrainContextLoader.ts";
import { WEEKLY_WINDOW_DAYS, type StoredSignalRow } from "./weekly.ts";
import { EVENT_FACTS_VERSION, type EventFactsV1 } from "./eventFacts.ts";
import { normalizeUrl } from "./sourceQuality.ts";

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

/** LISA V2 rows (actor_key lisa_v2) observed in the window, or the named ids, plus their evidence links. */
export async function storedLisaRows(admin: ReadClient, ws: string, now: Date, ids?: string[]): Promise<{ rows: StoredSignalRow[]; evidence: Map<string, Array<{ url: string; domain: string }>> }> {
  const since = new Date(now.getTime() - WEEKLY_WINDOW_DAYS * 86_400_000).toISOString();
  let q = admin.from("signal_events")
    .select("id, workspace_id, signal_type, lifecycle_status, verification_status, confidence, occurred_at, observed_at, source_url, subject_type, subject_key, normalized_value, dedupe_key")
    .eq("workspace_id", ws).eq("actor_key", "lisa_v2");
  q = ids ? q.in("id", ids) : q.gte("observed_at", since);
  const { data } = await q.order("observed_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as StoredSignalRow[];
  const evidence = new Map<string, Array<{ url: string; domain: string }>>();
  if (rows.length) {
    const { data: ev } = await admin.from("signal_event_evidence")
      .select("signal_event_id, source_url, normalized_value")
      .eq("workspace_id", ws).in("signal_event_id", rows.map((r) => r.id)).limit(1000);
    for (const e of (ev ?? []) as Array<{ signal_event_id: string; source_url: string | null; normalized_value: { domain?: string } | null }>) {
      if (!e.source_url) continue;
      const list = evidence.get(e.signal_event_id) ?? [];
      list.push({ url: e.source_url, domain: e.normalized_value?.domain ?? "" });
      evidence.set(e.signal_event_id, list);
    }
  }
  return { rows, evidence };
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
