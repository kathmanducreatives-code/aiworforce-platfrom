// Your priorities: three categories, a stated order, and nothing the records do not say.
import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { approvalWords, buildPriorities, type PrioritiesInput } from '../../src/lib/dashboard/priorities.ts';
import { summarizePlans } from '../../src/lib/dashboard/premiumDashboardModel.ts';
import type { ExecutiveBrief } from '../../supabase/functions/_shared/executiveBrief.ts';
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

const NOW = Date.parse('2026-12-26T12:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const input = (o: Partial<PrioritiesInput> = {}): PrioritiesInput => ({
  now: NOW, approvals: [], agentOf: () => null, plans: [], monitoring: [], monitoringSpend: () => null, accounts: [], signalRecords: [],
  latestBrief: null, memoryPending: 0, brain: {}, brainReady: true, funnel: { discovered: 4, qualified: 0, buyerReady: 0, draftReady: 0, contacted: 0 },
  signals: { total: 0, last24h: 0, verified: 0, capped: false }, workflows: summarizePlans(o.plans ?? [], NOW), brief: 'none', ...o,
});
const approval = (id: string, h: number, o = {}) => ({ id, plan_id: null, title: `Approve ${id}`, description: null, created_at: ago(h), ...o });
const plan = (id: string, status: string, h: number, user_instruction = id) => ({ id, status, created_at: ago(h), completed_at: null, user_instruction });
const ev = (kind: string, id: string) => ({ kind, table: kind, id, title: id, occurred_at: ago(5), route: '/signals' });
const rec = (id: string, kind: string) => ({ id, action: `Do ${id}`, why: `Because ${id}`, route: '/signals', confidence: 'high', evidence: [ev(kind, id)] });
const brief = (recs: unknown[], priorities: unknown[] = []) => ({ recommended_actions: recs, priorities }) as unknown as ExecutiveBrief;

Deno.test('an empty workspace has no priorities', () => {
  const p = buildPriorities(input());
  assertEquals([p.items.length, p.olderAttention], [0, 0]);
});

Deno.test('decisions are the pending approvals, longest wait first; a drafted monitoring plan is a recommendation', () => {
  const p = buildPriorities(input({
    approvals: [approval('new', 1), approval('old', 50)], monitoring: [{ id: 'm', status: 'draft', title: 'Watch', created_at: ago(20) }, { id: 'x', status: 'active', title: 'Live', created_at: ago(90) }],
    plans: [plan('f', 'failed', 3)],
  }));
  assertEquals(p.items.map((i) => i.key), ['approval:old', 'approval:new', 'workflow:f', 'monitoring:m']);
  assertEquals(p.counts, { decision: 2, attention: 1, recommended: 1 });
});

Deno.test('a spending limit is shown only when it is stored, never read from words', () => {
  const p = buildPriorities(input({ approvals: [approval('a', 1, { title: 'Approve search (up to $0.18)' })], monitoring: [{ id: 'm', status: 'draft', title: 'Watch', created_at: ago(2) }], monitoringSpend: () => 'Up to 6 credits per scan' }));
  assertEquals(p.items.find((i) => i.refId === 'a')!.spend, null);
  assertEquals(p.items.find((i) => i.refId === 'm')!.spend, 'Up to 6 credits per scan');
});

Deno.test('generic request titles lead with the work, in the record\'s own words', () => {
  assertEquals(approvalWords('Atlas needs approval', 'Find buyers\n at Kestrel'), { title: 'Find buyers at Kestrel', context: 'Atlas needs approval' });
  assertEquals(approvalWords('Atlas requests source_with_apify', 'Approval required.').title, 'Allow Atlas to use source with apify');
  assertEquals(approvalWords(null, null).title, 'Approval request');
});

Deno.test('attention: failed before stalled, one row per request, awaiting plans left to the approval', () => {
  const p = buildPriorities(input({
    approvals: [approval('a', 1, { plan_id: 'wait' })],
    plans: [plan('stall', 'executing', 9), plan('fail', 'failed', 30), plan('again-ok', 'complete', 2, 'Same ask'), plan('again-bad', 'failed', 12, 'same  ask'), plan('wait', 'executing', 20), plan('live', 'executing', 1)],
  }));
  assertEquals(p.items.filter((i) => i.category === 'attention').map((i) => i.refId), ['fail', 'stall'], 'the re-run request, the live run and the awaiting plan are not listed');
});

Deno.test('older failures are counted, not hidden', () => {
  const p = buildPriorities(input({ plans: [plan('old', 'failed', 24 * 20), plan('new', 'failed', 3)] }));
  assertEquals([p.counts.attention, p.olderAttention], [1, 1]);
});

Deno.test("recommended: Orion's order from a current brief, then the workspace rules; nothing twice", () => {
  const b = brief([rec('R-P1', 'lead'), rec('R-P2', 'approval'), rec('R-lyra-1', 'signal')], [{ id: 'P1', title: 'Act on Kestrel', action: { label: 'Review the opener', route: '/leads' } }]);
  const o = { latestBrief: b, funnel: { discovered: 5, qualified: 2, buyerReady: 0, draftReady: 0, contacted: 0 }, accounts: [{ id: '1', name: 'Kestrel', detail: null, at: null, needsBuyer: true, draftReady: false }], plans: [plan('f', 'failed', 2)] };
  const cur = buildPriorities(input({ ...o, brief: 'current' })).items.filter((i) => i.category === 'recommended');
  assertEquals(cur.map((i) => i.key), ['orion:R-P1', 'orion:R-lyra-1', 'workspace:leads-buyers'], 'the approval is already a decision; the failure is already an attention row');
  assertEquals([cur[0].title, cur[0].next, cur[1].agent], ['Act on Kestrel', 'Review the opener', 'lyra']);
  assertEquals(cur[2].records.map((r) => r.label), ['Kestrel']);
  const old = buildPriorities(input({ ...o, brief: 'outdated' })).items.filter((i) => i.category === 'recommended');
  assertEquals(old.map((i) => i.key), ['workspace:leads-buyers'], 'an outdated brief recommends nothing');
  assert(cur.every((i) => i.status.tone === 'neutral' && !/approv|paused/i.test(i.status.label + i.action.label)), 'never worded as an approval');
});

Deno.test('an unread source recommends nothing from it', () => {
  const p = buildPriorities(input({ funnel: null, accounts: null, signals: null, signalRecords: null }));
  assertEquals(p.items.length, 0);
});

Deno.test('an incomplete Company Brain is a blocker; memory suggestions are only suggestions', () => {
  const p = buildPriorities(input({ brainReady: false, memoryPending: 2 }));
  assertEquals(p.items.map((i) => [i.key, i.category]), [['setup:brain', 'attention'], ['memory', 'recommended']]);
});

Deno.test('the page decides only through the existing protected paths, and only on a click', () => {
  const ui = ['PrioritiesList', 'PriorityInspector'].map((f) => read(`src/components/dashboard/v2/${f}.tsx`)).join('\n');
  assert(read('src/hooks/useApprovalDecision.ts').includes("import { decideApproval } from '@/lib/orchestration'"));
  assertFalse(/supabase|functions\.invoke|\.rpc\(|invokeFunction/.test(ui), 'no other way to approve, write or spend');
  const orion = read('src/components/dashboard/v2/OrionBriefing.tsx');
  assertEquals(orion.match(/requestExecutiveBrief\(/g)?.length, 1);
  assertFalse(/useEffect\([^;]*generate/.test(orion), 'opening the Overview never asks for a brief');
});

Deno.test('several unstarted monitoring plans are one recommendation that still lists every plan', () => {
  const plan = (id: string, h: number, status = 'draft') => ({ id, status, title: `Watch ${id}`, created_at: ago(h) });
  const p = buildPriorities(input({ monitoring: [plan('a', 9), plan('b', 2), plan('c', 5), plan('live', 1, 'active')], monitoringSpend: (id) => (id === 'c' ? 'Up to 6 credits per scan' : null) }));
  assertEquals(p.counts, { decision: 0, attention: 0, recommended: 1 });
  const [g] = p.items;
  assertEquals([g.kind, g.title, g.refId, g.spend], ['plans', 'Review 3 unstarted monitoring plans', null, null], 'no single limit is claimed for the group');
  assertEquals(g.records.map((r) => [r.id, r.label, r.detail]), [['b', 'Watch b', null], ['c', 'Watch c', 'Up to 6 credits per scan'], ['a', 'Watch a', null]], 'newest first, none dropped, each with its own limit');
  assertEquals(buildPriorities(input({ monitoring: [plan('a', 9)] })).items[0].kind, 'monitoring', 'one plan keeps its own row');
});

Deno.test('an open Company Brain essential is one attention row, in place of the gap suggestion; complete or unknown says nothing', () => {
  const brain = { missing_fields: ['pricing'] };
  const keys = (o: Partial<PrioritiesInput>) => buildPriorities(input({ brain, ...o })).items.map((i) => i.key);
  assertEquals(keys({ essentials: { complete: 6, total: 7, next: 'Positioning & offer' } }), ['setup:essentials']);
  assertEquals(buildPriorities(input({ essentials: { complete: 6, total: 7, next: 'Positioning & offer' } })).items[0].title, 'Positioning & offer is incomplete');
  assertEquals(keys({ essentials: { complete: 7, total: 7, next: null } }), ['workspace:brain-gaps']);
  assertEquals(keys({ essentials: null }), ['workspace:brain-gaps']);
  assertEquals(keys({ brainReady: false, essentials: { complete: 1, total: 7, next: 'Company profile' } }), ['setup:brain'], 'setup already says it');
});

Deno.test('unverified companies are a suggestion with their records; a failed connection check is never called disconnected', () => {
  const a = (id: string, unverified: boolean) => ({ id, name: id, detail: null, at: null, needsBuyer: false, draftReady: false, unverified });
  const p = buildPriorities(input({ accounts: [a('Kestrel', true), a('Heron', false), a('Swift', true)], connectionsUnchecked: true }));
  assertEquals(p.items.map((i) => [i.key, i.category]), [['setup:connections', 'attention'], ['workspace:leads-unverified', 'recommended']]);
  assertEquals([p.items[1].title, p.items[1].records.map((r) => r.label)], ['2 companies are not verified yet', ['Kestrel', 'Swift']]);
  assert(!/not connected|disconnected/i.test(JSON.stringify(p.items[0])));
});
