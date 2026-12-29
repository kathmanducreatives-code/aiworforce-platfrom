// The chat shows the same agent faces as the rest of the app.
import { assert, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts';
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test('a click on a face leads to the same face in the chat, never the older photo', () => {
  for (const f of ['workspace/ChannelView', 'workspace/bubbles/HandoffRow', 'workspace/bubbles/AgentBubble', 'PlanDetailView', 'ChatComposer']) {
    const src = read(`src/components/chat/${f}.tsx`);
    assertFalse(/<img src=\{\w+\.image\}/.test(src), f);
    assert(src.includes('<AgentPortrait agentId='), f);
  }
  // a specialist's own page shows the dashboard's figure
  const page = read('src/components/chat/workspace/AgentWelcome.tsx');
  assert(page.includes('dashboardPortrait(agent.id'));
});
