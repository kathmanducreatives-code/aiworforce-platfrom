// Offline stand-in for the Supabase client: reads answer from fixtures.ts, writes change nothing.
import { ROWS, USER, FUNCTIONS } from './fixtures';
import { STATE } from './state';
export const PRODUCTION_SUPABASE_URL = 'https://production.invalid';
export const environmentLabel = () => null;
export const resolveSupabaseUrl = () => 'http://offline.invalid';
type R = Record<string, unknown>;
const ALWAYS = new Set(['workspace_members', 'company_brain', 'profiles', 'workspace_credit_balances']);
/** Every write, rpc and function call the page tries, so a check can prove what a click does. */
const calls: string[] = ((window as unknown as { __calls: string[] }).__calls = []);
const never = new Promise<never>(() => {});
function q(table: string, rows: R[], one = false, write = false): unknown {
  const answer = () => {
    if (write) return Promise.resolve({ data: null, error: { message: 'Design audit preview: nothing was changed.' } });
    if (!ALWAYS.has(table)) {
      if (STATE === 'loading') return never;
      if (STATE === 'error') return Promise.resolve({ data: null, error: { message: 'Failed to fetch' }, count: null });
      if (STATE === 'empty') return Promise.resolve({ data: one ? null : [], error: null, count: 0 });
    }
    return Promise.resolve({ data: one ? rows[0] ?? null : rows, error: null, count: rows.length });
  };
  return new Proxy({}, { get: (_t, p: string) => {
    if (p === 'then') return (a: (v: unknown) => unknown, b: (e: unknown) => unknown) => answer().then(a, b);
    if (p === 'catch' || p === 'finally') return () => answer();
    if (p === 'single' || p === 'maybeSingle') return () => q(table, rows, true, write);
    if (p === 'eq') return (c: string, v: unknown) => q(table, rows.filter((r) => !(c in r) || r[c] === v), one, write);
    if (p === 'in') return (c: string, v: unknown[]) => q(table, rows.filter((r) => !(c in r) || v.includes(r[c])), one, write);
    if (p === 'limit') return (n: number) => q(table, rows.slice(0, n), one, write);
    if (['insert', 'update', 'upsert', 'delete'].includes(p)) return () => { calls.push(`${p}:${table}`); return q(table, rows, one, true); };
    return () => q(table, rows, one, write);
  } });
}
const signedOut = STATE === 'out';
const session = signedOut ? null : { user: USER, access_token: `x.${btoa(JSON.stringify({ sub: USER.id, session_id: 'preview' }))}.x`, expires_at: 4102444800 };
const channel = { on: () => channel, subscribe: (f?: (s: string) => void) => { setTimeout(() => f?.('SUBSCRIBED'), 0); return channel; }, unsubscribe: async () => 'ok' };
export const supabase = {
  from: (t: string) => q(t, (ROWS[t] ?? []) as R[]),
  rpc: async (name: string) => { calls.push(`rpc:${name}`); return ({ data: null, error: { message: 'offline preview' } }); },
  channel: () => channel, removeChannel: async () => 'ok', getChannels: () => [],
  functions: { invoke: (name: string, o?: { body?: R }) => (calls.push(`fn:${name}${o?.body?.action ? `/${String(o.body.action)}` : ''}`), STATE === 'loading') ? never : Promise.resolve(STATE === 'error' ? { data: null, error: new Error('Failed to fetch') } : FUNCTIONS(name, o?.body ?? {})) },
  storage: { from: () => q('storage', []) },
  auth: {
    getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user: session?.user ?? null }, error: null }),
    onAuthStateChange: (f: (e: string, s: unknown) => void) => { setTimeout(() => f('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => ({ error: null }), signInWithPassword: async () => ({ data: null, error: { message: 'offline preview' } }), signUp: async () => ({ data: null, error: { message: 'offline preview' } }),
    refreshSession: async () => ({ data: { session }, error: null }),
  },
} as never;
export default supabase;
