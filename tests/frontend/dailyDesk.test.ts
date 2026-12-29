// The daily desk: the team's one line each, and the sidebar's three groups.
import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { teamLine, type TeamFacts } from '../../src/lib/dashboard/teamLine.ts';
import type { AgentStatus } from '../../src/lib/agent3d/agentStatus.ts';
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

const ready: AgentStatus = { tone: 'ready', label: 'Ready', reason: 'No live work' };
const facts = (o: Partial<TeamFacts> = {}): TeamFacts => ({ briefDate: 'Dec 12', briefsRead: true, funnel: { discovered: 10, qualified: 0 }, signals: { total: 24, verified: 4, capped: false }, drafts: 0, ...o });

Deno.test('each agent says what is on record, and live work comes first', () => {
  assertEquals((['orion', 'atlas', 'lisa', 'lyra'] as const).map((a) => teamLine(a, ready, facts())), ['Last brief Dec 12', '10 companies, 0 qualified', '24 signals, 4 verified', 'No drafts yet']);
  assertEquals(teamLine('atlas', { tone: 'working', label: 'Working', reason: 'Searching accounts' }, facts()), 'Searching accounts');
  assertEquals(teamLine('lisa', ready, facts({ signals: { total: 100, verified: 9, capped: true } })), '100+ signals, 9 verified');
  assertEquals(teamLine('atlas', ready, facts({ funnel: { discovered: 1, qualified: 1 } })), '1 company, 1 qualified');
});

Deno.test('a source that could not be read is never shown as nothing', () => {
  const none = facts({ briefsRead: false, briefDate: null, funnel: null, signals: null, drafts: null });
  for (const a of ['orion', 'atlas', 'lisa', 'lyra'] as const) assertEquals(teamLine(a, ready, none), 'Records could not be read');
});

Deno.test('the sidebar and the phone menu hold the same pages in the same groups', () => {
  const order = (src: string, re: RegExp) => [...src.matchAll(re)].map((m) => m[1]);
  const side = read('src/components/Sidebar.tsx'), phone = read('src/components/MobileHeader.tsx');
  const drawer = phone.slice(phone.indexOf('const drawerGroups'), phone.indexOf('const MobileHeader'));
  assertEquals(order(side, /\{ key: '[^']+', path: '([^']+)'/g), order(drawer, /to: "([^"]+)"/g));
  assert(side.includes("label: 'Work'") && side.includes("label: 'Company'"));
});

Deno.test('Help does something, and an amber dot rests on pending approvals only', () => {
  const side = read('src/components/Sidebar.tsx'), hook = read('src/hooks/useAgentsNeedingYou.ts');
  assert(side.includes('restartProductTour()') && side.includes('<HelpItem'));
  assert(hook.includes('attributeApprovals(approvals') && hook.includes('approvals.length > 0'), 'nothing is read while nothing waits');
  assertFalse(/\.(insert|update|delete|rpc)\(|functions\.invoke/.test(hook));
});

Deno.test('a click on a face leads to the same face in the chat, never the older photo', () => {
  for (const f of ['workspace/DirectAgentView', 'workspace/ChannelView', 'workspace/bubbles/HandoffRow', 'workspace/bubbles/AgentBubble', 'PlanDetailView', 'ChatComposer']) {
    const src = read(`src/components/chat/${f}.tsx`);
    assertFalse(/<img src=\{\w+\.image\}/.test(src), f);
    assert(src.includes('<AgentPortrait agentId='), f);
  }
});

Deno.test('a closing setup panel never catches the next click', () => {
  assert(read('src/components/dashboard/v2/desk.css').includes("[data-radix-popper-content-wrapper]:has(> .desk-setup__panel[data-state='closed'])) { pointer-events: none; }"));
});
