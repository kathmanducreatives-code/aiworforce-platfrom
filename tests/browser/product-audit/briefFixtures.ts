// FICTIONAL briefs for the design preview. `?brief=` picks the state:
//   none (default) | ready | long (stale, long wording, raw markdown, as stored on TEST) | plain (AI wording skipped) | stale | thin (nothing recorded) | partial (a source unread)
// and, when a brief is asked for: `?ask=` ok (default) | slow | fail | denied | limit.
// The brief comes from the REAL builder over fictional rows, and is stored as `daily-brief` stores it
// (its `brain` replaced by the version stamp), so the page is tested against the true shape.
import { synthesizeExecutiveBrief, type ExecItem, type ExecutiveContext } from '../../../supabase/functions/_shared/executiveBrief';
const P = new URLSearchParams(location.search);
export const BRIEF = P.get('brief') ?? 'none';
export const ASK = P.get('ask') ?? 'ok';
/** `?load=heavy` = many approvals, failures and long titles; `?load=attention` = failures only. */
export const LOAD = P.get('load') ?? 'normal';
const WS = '00000000-0000-4000-8000-000000000001';
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const item = (kind: ExecItem['kind'], table: string, id: string, title: string, h: number, route: string, score: number, reasons: string[], o: Partial<ExecItem> = {}): ExecItem =>
  ({ kind, table, id, title, occurred_at: ago(h), route, detail: null, account_id: null, account_name: null, score, reasons, source_confidence: null, category: null, ...o });
const LONG_SIGNALS = [
  item('signal', 'signal_events', 'lg-1', 'Inside Information: Halden Works to open a factory in Virginia, USA', 330, '/signals', 84, ['in your target industry'], { account_name: 'Halden Works', source_confidence: 'medium', source_url: 'https://halden-works.example/investors', detail: '# Inside Information: Halden Works to open a factory in Virginia, USA\n\n**Halden Works Oy** will open its first U.S. factory in 2027. The site is expected to employ [120 people](https://halden-works.example/jobs) within two years. Further details follow.' }),
  item('signal', 'signal_events', 'lg-2', 'Marlow Pharma to invest 2.2 billion dollars in its largest U.S. manufacturing expansion', 336, '/signals', 80, ['in your target geography'], { account_name: 'Marlow Pharma', source_confidence: 'low', source_url: 'https://news.example/marlow', detail: 'Marlow Pharma to invest 2.2 billion dollars in its largest U.S. manufacturing expansion' }),
  item('signal', 'signal_events', 'lg-3', 'Breaks ground on a packaging line', 340, '/signals', 50, ['recent expansion'], { account_name: 'Orchard Foods', source_confidence: 'low' }),
];
function context(hoursOld: number, ws: string): ExecutiveContext {
  const thin = BRIEF === 'thin';
  return {
    workspace_id: ws, generated_at: ago(hoursOld), window_days: 7,
    brain: { usable: true, company: 'Northwind (preview)', description: null, icp: 'US manufacturers with 10–500 employees', industries: ['Manufacturing'], competitors: [], goal: null, missing: [] },
    signals: thin ? [] : BRIEF === 'long' ? LONG_SIGNALS : [
      item('signal', 'signal_events', 'sig-1', 'Opens a 180,000-square-foot plant in Fort Wayne', 30, '/signals', 86, ['in your target industry', 'confirmed by two independent sources'], { account_name: 'Ardent Valve & Fittings', source_confidence: 'high', source_url: 'https://ardent-valve.example/news' }),
      item('signal', 'signal_events', 'sig-lumen', 'Closes a $38M Series B', 52, '/signals', 71, ['recent funding'], { account_name: 'Lumen Ridge Energy', source_confidence: 'medium' }),
      item('signal', 'signal_events', 'sig-3', 'Names a chief revenue officer', 80, '/signals', 64, ['leadership change'], { account_name: 'Pell & Rowe Distribution', source_confidence: 'high' }) ],
    leads: thin ? [] : [
      item('lead', 'lead_candidates', 'lead-0', 'Kestrel Fabrication', 20, '/leads?lead=acc-1', 91, ['strong fit', 'opened a second site this month'], { account_id: 'acc-1', account_name: 'Kestrel Fabrication', detail: 'Next: Review the opener' }),
      item('lead', 'lead_candidates', 'acc-2', 'Cascade Metal Works', 40, '/leads?lead=acc-2', 78, ['strong fit', 'no verified buyer yet'], { account_id: 'acc-2', account_name: 'Cascade Metal Works' }) ],
    content: thin ? [] : [item('content', 'content_item', 'ci-1', 'Expansion without the downtime', 12, '/content?item=ci-1', 40, ['waiting for review'])],
    approvals: thin ? [] : [item('approval', 'approvals', 'a1', 'Approve company search (up to $0.18)', 27, '/awaiting-you', 60, ['work is paused'])],
    plans_in_flight: [], failed_work: thin ? [] : [item('plan', 'task_plans', 'plan-5', 'Check competitor pricing pages', 52, '/plans/plan-5', 55, ['stopped'], { detail: 'The page could not be read.' })],
    unavailable_sources: BRIEF === 'partial' ? ['signal_events'] : [],
  };
}
export function makeBrief(ws = WS, hoursOld = 0.02) {
  const b = synthesizeExecutiveBrief(context(hoursOld, ws));
  const worded = BRIEF !== 'plain' && b.priorities.length > 0;
  return {
    ...b, synthesis: { mode: worded ? 'model' : 'deterministic', model: worded ? 'preview' : null, rejected_reason: null },
    ...(worded ? { summary: BRIEF === 'long' ? 'Recent market signals highlight significant manufacturing expansions by Halden Works and Marlow Pharma in the United States, which may create openings for your planning software. Both events are reported by a single source and have not been checked further.' : 'Work is paused on a company search that needs your decision. Kestrel Fabrication is the strongest opportunity this week, and Ardent Valve & Fittings has just opened a plant in your target market.' } : {}),
    brain: { agent: 'orion', brain_context_id: 'preview', brain_fingerprint: 'preview', brain_status: 'ready' },
  };
}
export const briefRows = (ws: string) => BRIEF === 'none' ? [] : [{ id: 'brief-1', workspace_id: ws, type: 'executive_brief', created_at: ago(BRIEF === 'stale' ? 60 : BRIEF === 'long' ? 336 : 1.2), raw: makeBrief(ws, BRIEF === 'stale' ? 60 : BRIEF === 'long' ? 336 : 1.2) }];
export function askBrief(ws: string): Promise<{ data: unknown; error: unknown }> {
  const http = (status: number, error: string) => ({ data: null, error: Object.assign(new Error('Edge Function returned a non-2xx status code'), { context: new Response(JSON.stringify({ error }), { status }) }) });
  if (ASK === 'slow') return new Promise(() => {});
  const r = ASK === 'fail' ? http(500, 'unexpected_error') : ASK === 'denied' ? http(403, 'Forbidden — not a member of this workspace') : ASK === 'limit' ? http(429, 'spend_ceiling_reached') : { data: { brief: makeBrief(ws, 0) }, error: null };
  return new Promise((res) => setTimeout(() => res(r), 900));
}
const LONG = 'Approve a company search across the United States and Canada for precision machining, metal fabrication and industrial valve manufacturers with 10 to 500 employees that announced a new, second or expanded production facility since January';
export const extraApprovals = (ws: string) => LOAD !== 'heavy' ? [] : Array.from({ length: 6 }, (_, i) => ({ id: `ax${i}`, workspace_id: ws, plan_id: i === 5 ? 'plan-2' : null, agent_id: ['ag-atlas', 'ag-lyra', 'ag-lisa'][i % 3], task_id: null, title: i === 1 ? 'Lyra needs approval' : i === 2 ? 'Atlas requests source_with_apify' : i === 0 ? LONG : `Approve research batch ${i}`, description: i === 0 ? `${LONG}. ${LONG}.` : i === 1 ? 'Write a follow-up to the operations lead at Pell & Rowe Distribution' : i === 2 ? 'Approval required to execute source_with_apify via apify.' : 'Research five qualified companies.', status: 'pending', created_at: ago(30 + i * 9) }));
export const extraPlans = (ws: string) => LOAD === 'normal' ? [] : [
  { id: 'px1', workspace_id: ws, user_instruction: 'Find operations leaders at the Midwest shortlist', plan_summary: null, status: 'failed', created_by: null, created_at: ago(9), completed_at: ago(8.6) },
  { id: 'px2', workspace_id: ws, user_instruction: 'Monitor new-facility announcements in Ohio and Indiana for the next two weeks, and tell me which of them name a manufacturer in our size range', plan_summary: null, status: 'executing', created_by: null, created_at: ago(31), completed_at: null },
  { id: 'px3', workspace_id: ws, user_instruction: 'Summarise Q3 replies', plan_summary: null, status: 'failed', created_by: null, created_at: ago(400), completed_at: ago(399) } ];
export const extraTasks = (ws: string) => LOAD === 'normal' ? [] : [
  { id: 'tx1', workspace_id: ws, plan_id: 'px1', description: 'Read the shortlist', status: 'complete', error_message: null, order_index: 0, created_at: ago(9) },
  { id: 'tx2', workspace_id: ws, plan_id: 'px1', description: 'Search for operations leaders', status: 'failed', error_message: 'provider_timeout after 60 seconds', order_index: 1, created_at: ago(8.8) },
  { id: 'tx3', workspace_id: ws, plan_id: 'plan-2', description: 'Search companies in Ohio and Indiana', status: 'awaiting_approval', error_message: null, order_index: 0, created_at: ago(3) } ];
/** `?decide=` ok (default) | denied | conflict | fail: what the protected approval function answers. */
export function decideResult(): Promise<{ data: unknown; error: unknown }> {
  const d = P.get('decide') ?? 'ok', status = d === 'denied' ? 403 : d === 'conflict' ? 409 : 500;
  return new Promise((res) => setTimeout(() => res(d === 'ok' ? { data: { ok: true }, error: null } : { data: null, error: Object.assign(new Error('non-2xx'), { context: new Response(JSON.stringify({ error: d }), { status }) }) }), 300));
}
export const extraActivity = (ws: string) => LOAD !== 'heavy' ? [] : ([
  ['ag-atlas', 'plan_complete', 'plan-4', 26], ['ag-orion', 'plan_created', 'plan-2', 3.1], ['ag-lyra', 'awaiting_approval', 'plan-3', 6], ['ag-orion', 'plan_failed', 'px1', 8.6], ['ag-atlas', 'approved', 'plan-4', 30], ['ag-orion', 'plan_failed', 'plan-5', 51], ['ag-orion', 'plan_created', 'px2', 31], ['ag-lisa', 'plan_complete', 'plan-1', 1.4],
] as const).map(([agent_id, event_type, plan_id, h], i) => ({ id: `ex-${i}`, workspace_id: ws, plan_id, agent_id, event_type, title: event_type, body: null, metadata: {}, created_at: ago(h) }));
/**
 * The sample signals, dated so the charts have something to draw. `?signals=`
 *   month (default: 24 over a month, some days several) | few (5 on two days) | old (none in the last 30 days) | many (180) | sample (their own dates)
 */
const SPREAD: Record<string, number[]> = {
  month: [0.2, 0.9, 1.1, 1.2, 3, 5, 5.2, 5.4, 6, 8, 8.1, 8.3, 8.4, 11, 12.5, 14, 14.2, 17, 19, 19.3, 19.5, 22, 25, 27, 33, 36, 36.2, 41, 52],
  few: [9, 9.1, 9.2, 19, 19.2], old: [44, 45, 52, 60], sample: [], many: Array.from({ length: 180 }, (_, i) => ((i * 7919) % 2900) / 100),
};
export const spreadSignals = <T extends object>(xs: T[]): T[] => { const at = SPREAD[P.get('signals') ?? 'month'] ?? []; return at.length ? at.map((d, i) => ({ ...xs[(i * 3) % xs.length], id: `spread-${i}`, created_at: ago(d * 24) })) : xs; };
/** The same signals as their stored rows. */
export const signalRows = (ws: string, xs: readonly unknown[]) => spreadSignals(xs as { created_at: string; raw: Record<string, unknown>; signal_type: string; source_url: string | null }[]).map((s) => ({
  id: (s as unknown as { id: string }).id, workspace_id: ws, signal_type: s.signal_type, origin: s.raw.origin, subject_type: s.raw.subject_type, subject_key: `${s.raw.subject_key}-${(s as unknown as { id: string }).id}`, occurred_at: s.raw.occurred_at, occurred_at_basis: s.raw.occurred_at_basis,
  observed_at: s.created_at, created_at: s.created_at, verification_status: s.raw.verification_status, confidence: s.raw.confidence, provider: 'firecrawl', source_url: s.source_url, legacy_signal_id: null, lifecycle_status: 'active', dedupe_key: (s as unknown as { id: string }).id, normalized_value: s.raw,
}));
/** Heavy: several near-identical drafts nobody started, as on the TEST workspace. */
export const extraDrafts = <T extends { id: string; title: string }>(plans: readonly T[]): T[] => LOAD !== 'heavy' ? [...plans] : [...plans, ...['Monitor US manufacturing with 10–200 employees', 'Monitor US manufacturers with 10–200 employees', 'Monitor United States Manufacturing, Distribution, Field Services, Contracting with 10–200 employees', 'Monitor US manufacturing with 10–200 employees'].map((title, i) => ({ ...plans[0], id: `draft-${i}`, status: 'draft', title, created_at: ago(30 + i * 7) }))];
