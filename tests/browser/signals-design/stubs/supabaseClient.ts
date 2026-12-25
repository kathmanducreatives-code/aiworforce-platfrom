// SIGNALS DESIGN HARNESS ONLY — an offline stand-in for the Supabase client. No network, no writes.
// Reads of lisa_scan_runs and lisa-monitor `status` answer from the scene; everything else is empty.
import { atlasLeadFilter } from '@/lib/signalDossier';
import { leadSourceSignalId } from '../../../../supabase/functions/_shared/leadPipeline/leadSignal';
import { SCENE } from '../scenes';
import { DOSSIER_LEADS, dossierLeadPipeline } from '../dossierFixtures';
type Res = { data: unknown; error: unknown; count?: number };
const empty: Res = { data: [], error: null, count: 0 };
function builder(result: Res = empty): unknown {
  const target = function () { /* callable */ };
  return new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: Res) => unknown) => Promise.resolve(result).then(res);
      if (prop === 'maybeSingle' || prop === 'single') return () => Promise.resolve({ data: null, error: null });
      return () => builder(result);
    },
    apply() { return builder(result); },
  });
}
const session = { user: { id: '00000000-0000-4000-8000-0000000000aa', email: 'preview@agentory.example' }, access_token: 'preview' };
const channel = { on() { return channel; }, subscribe() { return channel; }, unsubscribe() { return Promise.resolve('ok'); } };
/** lead_candidates, by the signal it names. `?atlas=error` shows the state where the record cannot be read. */
const leads = (rows: unknown[] = DOSSIER_LEADS): unknown => new Proxy({}, { get: (_t, prop) => {
  if (prop === 'then') return (res: (v: Res) => unknown) => Promise.resolve(new URLSearchParams(window.location.search).get('atlas') === 'error' ? { data: null, error: { message: 'preview: unavailable' } } : { data: rows, error: null }).then(res);
  if (prop === 'or') return (f: string) => leads(rows.filter((r) => { const id = leadSourceSignalId(r); return !!id && f === atlasLeadFilter(id); }));
  return () => leads(rows);
} });
export const supabase = {
  from: (t: string) => t === 'lead_candidates' ? leads() : builder(t === 'lisa_scan_runs' ? { data: SCENE.runs, error: null } : empty),
  rpc: () => Promise.resolve({ data: null, error: { message: 'design preview: offline — nothing changed' } }),
  channel: () => channel,
  removeChannel: () => Promise.resolve('ok'),
  functions: {
    invoke: (name: string, opts?: { body?: { action?: string } }) =>
      name === 'lead-pipeline' ? dossierLeadPipeline((opts?.body ?? {}) as Record<string, unknown>) : name === 'lisa-monitor' && opts?.body?.action === 'status' && SCENE.status
        ? Promise.resolve({ data: { ok: true, ...SCENE.status }, error: null })
        : Promise.resolve({ data: { ok: false, error: 'design_preview_offline' }, error: null }),
  },
  storage: { from: () => builder() },
  auth: {
    getSession: () => Promise.resolve({ data: { session }, error: null }),
    getUser: () => Promise.resolve({ data: { user: session.user }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: () => Promise.resolve({ error: null }),
  },
};
export default supabase;
