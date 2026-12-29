// The specialists' own pages: words from real records, and nothing that starts work.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { agentExperience, markDots } from "../../src/lib/agentExperience/experience.ts";
import { GESTURES, gestureAt, gestureMs } from "../../src/lib/agentMotion/gestures.ts";
import { mayGesture, type PoseInput, targetPose } from "../../src/lib/agentMotion/pose.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const atlas = agentExperience("atlas")!;
const brain = { target_customer: { industries: ["Commercial HVAC contractors"], geography: ["Texas"] }, buyer_personas: ["Operations Director"] };
const none = { found: null, qualified: null };

Deno.test("only a public specialist id has a page of its own; general chats and old slugs keep the general welcome", () => {
  for (const id of ["pilot", "hawk", "aria", "", null, undefined, "constructor"]) assertEquals(agentExperience(id), null, String(id));
});

Deno.test("Atlas's starters use the Company Brain's own words, and read well without them", () => {
  const titles = atlas.starters(brain, none).map((s) => s.title);
  assertEquals(titles, ["Find commercial HVAC contractors in Texas", "Check a company against our profile", "Find an Operations Director at a company"]);
  const bare = atlas.starters(null, none);
  assertEquals(bare[0].title, "Find companies");
  assertFalse(/undefined|null| {2}/.test(JSON.stringify(bare)));
  assertEquals(atlas.context(brain), ["Commercial HVAC contractors", "Texas", "Operations Director"]);
  assertEquals(atlas.context(null), [], "nothing is assumed");
});

Deno.test("verification is offered only when there are companies to verify, and discovery asks for its plan and cost", () => {
  assertFalse(atlas.starters(brain, { found: 0, qualified: 0 }).some((s) => s.id === "verify"));
  assertEquals(atlas.starters(brain, { found: 1, qualified: 0 }).find((s) => s.id === "verify")?.detail, "1 company in your Lead Library");
  assert(/plan and its cost before anything runs/.test(atlas.starters(brain, none)[0].prompt));
});

Deno.test("the card's mark draws real records, or nothing", () => {
  for (const r of [none, { found: 0, qualified: 0 }, { found: 5, qualified: null }]) assertEquals(atlas.mark(r), null);
  assertEquals(atlas.mark({ found: 1200, qualified: 31 })?.text, "31 of 1,200 companies qualified");
  const lit = (total: number, l: number) => markDots({ total, lit: l }).filter(Boolean).length;
  assertEquals(markDots({ total: 7, lit: 3 }).length, 7, "one dot per company while they fit");
  assertEquals([lit(7, 3), lit(24, 10), lit(24, 0), lit(24, 24)], [3, 10, 0, 24]);
  assertEquals([lit(1200, 1), lit(1200, 1199)], [1, 23], "a few still show; all lit only when all are");
});

Deno.test("a gesture starts and ends with the person, plays once, and gives way to a live status", () => {
  const g = GESTURES.atlas!;
  assertEquals([gestureAt(g, -1), gestureAt(g, gestureMs(g))], [null, null]);
  assertEquals(gestureAt(g, 0)!.weight, 0);
  assert(gestureAt(g, gestureMs(g) - 1)!.weight < 0.01);
  for (let t = 0; t < gestureMs(g); t += 16) {
    const s = gestureAt(g, t)!;
    assert(Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1 && s.brow >= 0 && s.brow <= 1 && s.smile >= 0 && s.smile <= 1 && s.weight >= 0 && s.weight <= 1);
  }
  const at = (tone: PoseInput["tone"], gesture: PoseInput["gesture"]) => targetPose({ t: 400, tone, look: null, glance: 0, hovered: true, nodAge: null, blinkAge: 1e6, gesture });
  assert(at("ready", gestureAt(g, 900)).eyeX > 0.9);
  for (const tone of ["working", "attention", "blocked", "failed"] as const) {
    assertFalse(mayGesture(tone));
    assertEquals(at(tone, gestureAt(g, 900)), at(tone, null), tone);
  }
});

Deno.test("looking at, choosing or opening an agent starts nothing", () => {
  for (const f of ["lib/agentExperience/experience.ts", "components/chat/workspace/AgentWelcome.tsx", "components/chat/workspace/chatAgentStatus.tsx", "components/chat/workspace/agents/AgentPresenceBar.tsx", "components/dashboard/v2/WorkforceGrid.tsx", "components/dashboard/v2/DashboardComposer.tsx"]) {
    assertFalse(/pilotChat\(|functions\.invoke|sendChatCommand|chat:send|dispatchChatAction|\.insert\(|\.update\(/.test(code(`src/${f}`)), f);
  }
  const welcome = code("src/components/chat/workspace/AgentWelcome.tsx");
  assert(welcome.includes("prepareChatDraft(s.prompt)"), "a starter fills the composer; Send is the person's");
  const grid = code("src/components/dashboard/v2/WorkforceGrid.tsx");
  assert(grid.includes("setComposerDraft({ agent: chosen === id ? 'auto'"), "the card and the composer's selector are one choice");
  assert(grid.includes("aria-pressed={selected}"));
});

Deno.test("one chat for all agents: the page a specialist opens on decides who is asked, and a first message shows at once", () => {
  const composer = code("src/components/chat/workspace/ChatComposerPro.tsx");
  assert(composer.includes("const chosen = chosenAgent !== 'auto' && view.kind !== 'agent' ? chosenAgent : null;"), "a choice made elsewhere never overrides the page");
  const shell = code("src/components/chat/workspace/ChatWorkspace.tsx");
  assert(shell.includes("pending.conversationId === null") && shell.includes("<FirstMessagePending"));
  assertFalse(/#talent|'aria'/.test(shell), "no retired departments or slugs in the phone strip");
  assert(code("src/components/chat/workspace/AgentTypingIndicator.tsx").includes("'Preparing a reply'"), "no guessed activity while a reply is written");
});
