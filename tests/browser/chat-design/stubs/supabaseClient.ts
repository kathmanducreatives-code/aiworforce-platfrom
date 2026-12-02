// CHAT DESIGN HARNESS ONLY — an offline stand-in for the Supabase client. No network.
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
  from: () => builder(),
  rpc: () => Promise.resolve({ data: null, error: null }),
  channel: () => channel,
  removeChannel: () => Promise.resolve('ok'),
  functions: { invoke: () => Promise.resolve({ data: null, error: { message: 'design preview: offline' } }) },
  storage: { from: () => builder() },
  auth: {
    getSession: () => Promise.resolve({ data: { session }, error: null }),
    getUser: () => Promise.resolve({ data: { user: session.user }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: () => Promise.resolve({ error: null }),
  },
};
export default supabase;
