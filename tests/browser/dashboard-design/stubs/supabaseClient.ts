// DASHBOARD DESIGN HARNESS ONLY — answers `from(table)` from the scene's fictional tables (scenes.ts), offline.
// Every table read and every function call is written to window.__harness, so a test can see that nothing was started.
import { SCENE } from '../scenes';
import base from '../../chat-design/stubs/supabaseClient';
type Row = Record<string, unknown>;
const log = ((window as unknown as { __harness: { reads: string[]; calls: string[] } }).__harness ??= { reads: [], calls: [] });
/** Only these stay pending in the loading scene; the shell's own workspace check still answers. */
const ANALYTICS = new Set(['signal_events', 'signals', 'signal_event_evidence', 'signal_reviews', 'task_plans', 'tasks', 'approvals', 'credit_transactions', 'workspace_credit_balances', 'lead_execution_calls', 'lisa_scan_runs']);
function query(table: string): unknown {
  const eq: [string, unknown][] = []; let limit = Infinity;
  const answer = () => {
    if (SCENE.pending && ANALYTICS.has(table)) return new Promise(() => {});
    if ((SCENE.failing as string[] | undefined)?.includes(table)) return Promise.resolve({ data: null, error: { message: 'design preview: refused' } });
    const rows = ((SCENE.tables as Record<string, Row[]> | undefined)?.[table] ?? []).filter((r) => eq.every(([k, v]) => k === 'workspace_id' || r[k] === undefined || r[k] === v));
    return Promise.resolve({ data: rows.slice(0, limit), error: null, count: rows.length });
  };
  const q: unknown = new Proxy({}, { get(_t, p) {
    if (p === 'then') return (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => answer().then(ok, no);
    if (p === 'maybeSingle' || p === 'single') return () => answer().then((r) => ({ ...(r as object), data: (r as { data: Row[] | null }).data?.[0] ?? null }));
    return (...a: unknown[]) => { if (p === 'eq') eq.push([a[0] as string, a[1]]); if (p === 'limit') limit = a[0] as number; if (['insert', 'update', 'upsert', 'delete'].includes(String(p))) log.calls.push(`${table}.${String(p)}`); return q; };
  } });
  return q;
}
export const supabase = {
  ...(base as object),
  from: (table: string) => { log.reads.push(table); return query(table); },
  functions: { invoke: (name: string) => { log.calls.push(name); return Promise.resolve({ data: null, error: { message: 'design preview: offline' } }); } },
};
export default supabase;
