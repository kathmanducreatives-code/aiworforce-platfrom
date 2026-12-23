// SIGNALS DESIGN HARNESS ONLY — an offline stand-in for the Supabase client. No network, no writes.
// Reads of lisa_scan_runs and lisa-monitor `status` answer from the scene; everything else is empty.
import { SCENE } from '../scenes';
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
export const supabase = {
  from: (t: string) => builder(t === 'lisa_scan_runs' ? { data: SCENE.runs, error: null } : empty),
  rpc: () => Promise.resolve({ data: null, error: { message: 'design preview: offline — nothing changed' } }),
  channel: () => channel,
  removeChannel: () => Promise.resolve('ok'),
  functions: {
    invoke: (name: string, opts?: { body?: { action?: string } }) =>
      name === 'lisa-monitor' && opts?.body?.action === 'status' && SCENE.status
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
