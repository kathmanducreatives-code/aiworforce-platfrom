// The specialists' own pages: words from real records, and nothing that starts work.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { agentExperience, markDots } from "../../src/lib/agentExperience/experience.ts";
import { briefRecord, draftRecord, NO_RECORDS, signalRecord } from "../../src/lib/agentExperience/records.ts";
import { readDirectives } from "../../supabase/functions/_shared/workforce/directives.ts";
import { GESTURES, gestureAt, gestureMs } from "../../src/lib/agentMotion/gestures.ts";
import { mayGesture, type PoseInput, targetPose } from "../../src/lib/agentMotion/pose.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const atlas = agentExperience("atlas")!;
const brain = { target_customer: { industries: ["Commercial HVAC contractors"], geography: ["Texas"] }, buyer_personas: ["Operations Director"] };
const none = NO_RECORDS;
const orion = agentExperience("orion")!, lisa = agentExperience("lisa")!, lyra = agentExperience("lyra")!;
const NOW = Date.parse("2026-12-29T15:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

Deno.test("only a public specialist id has a page of its own; general chats and old slugs keep the general welcome", () => {
  for (const id of ["orion", "atlas", "lisa", "lyra"]) assert(agentExperience(id), id);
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
  assertFalse(atlas.starters(brain, { ...none, found: 0, qualified: 0 }).some((s) => s.id === "verify"));
  assertEquals(atlas.starters(brain, { ...none, found: 1, qualified: 0 }).find((s) => s.id === "verify")?.detail, "1 company in your Lead Library");
  assert(/plan and its cost before anything runs/.test(atlas.starters(brain, none)[0].prompt));
});

Deno.test("the card's mark draws real records, or nothing", () => {
  for (const r of [none, { ...none, found: 0, qualified: 0 }, { ...none, found: 5 }]) assertEquals(atlas.mark(r), null);
  assertEquals(atlas.mark({ ...none, found: 1200, qualified: 31 })?.text, "31 of 1,200 companies qualified");
  const lit = (total: number, l: number) => markDots({ total, lit: l }).filter(Boolean).length;
  assertEquals(markDots({ total: 7, lit: 3 }).length, 7, "one dot per company while they fit");
  assertEquals([lit(7, 3), lit(24, 10), lit(24, 0), lit(24, 24)], [3, 10, 0, 24]);
  assertEquals([lit(1200, 1), lit(1200, 1199)], [1, 23], "a few still show; all lit only when all are");
});

Deno.test("the other three speak from records too: nothing known, nothing claimed", () => {
  for (const [e, id] of [[orion, "orion"], [lisa, "lisa"], [lyra, "lyra"]] as const) {
    assertEquals(e.mark(none), null, id);
    for (const b of [null, {}, brain]) {
      const all = e.starters(b, none);
      assert(all.length >= 1 && all.length <= 4, id);
      assertFalse(/undefined|null|NaN| {2}/.test(JSON.stringify(all)), id);
      assertEquals(new Set(all.map((s) => s.id)).size, all.length);
    }
    assertEquals(e.context(null), []);
  }
  assertEquals(orion.starters(brain, none).map((s) => s.id), ["focus", "team"], "no decisions, brief or companies to mention");
  assertEquals(lisa.starters(null, none).map((s) => s.id), ["scan"], "no signals to explain, no competitor to watch");
  assertEquals(lyra.starters(brain, none).map((s) => s.id), ["write", "ideas"], "no draft to rework, nobody to write to");
});

Deno.test("no suggestion can stop, resume or run an existing plan, or promise to send", () => {
  const full = { found: 23, qualified: 10, buyerReady: 7, approvals: 2, brief: { current: true, ranks: [1, 0.68], top: "Approve the plan" }, signals: { total: 21, capped: false, verified: 14, latest: "X opened a depot", week: [] }, drafts: { lines: [1], latest: "A post" } };
  for (const e of [orion, atlas, lisa, lyra]) for (const r of [none, full]) for (const s of e.starters({ ...brain, competitors: ["ServiceTitan"] }, r)) {
    assertEquals(readDirectives(s.prompt).control, null, s.prompt);
    assertFalse(/\b(send it|publish|post it|buy)\b/i.test(s.prompt), s.prompt);
  }
});

Deno.test("Orion: his latest brief, in his order, lit only while it is current", () => {
  const at = (h: number) => ({ generated_at: new Date(NOW - h * 3_600_000).toISOString(), priorities: [{ title: "Decide A", confidence: "high" }, { title: "B", confidence: "low" }] });
  const now = orion.mark({ ...none, brief: briefRecord(at(2), NOW) }), old = orion.mark({ ...none, brief: briefRecord(at(80), NOW) });
  assertEquals(now, { kind: "ranks", ranks: [1, 0.4], lit: true, text: "Latest brief: 2 priorities" });
  assertEquals(old, { kind: "ranks", ranks: [1, 0.4], lit: false, text: "Older brief: 2 priorities" });
  assertEquals([briefRecord(null, NOW), briefRecord({ generated_at: daysAgo(0), priorities: [] }, NOW)], [null, null]);
});

Deno.test("Lisa: signals by day; a read that stopped early is a lower bound, and an unread day is not a quiet one", () => {
  const row = (d: number, verified: boolean, title = "t") => ({ created_at: daysAgo(d), verified, title });
  const m = lisa.mark({ ...none, signals: signalRecord([row(0, false), row(1, true, "Newest verified"), row(1, false), row(30, true)], NOW, 100) });
  assertEquals(m?.text, "3 signals this week, 1 verified");
  assertEquals(signalRecord([row(0, false), row(1, true, "Newest verified")], NOW, 100)?.latest, "Newest verified");
  const capped = signalRecord([row(0, true), row(1, true)], NOW, 2)!;
  assertEquals(lisa.mark({ ...none, signals: capped })?.text, "2+ signals this week, 2+ verified");
  assertEquals(capped.week.filter((d) => !d.known).length, 5);
  assertEquals(lisa.mark({ ...none, signals: signalRecord([row(30, true)], NOW, 100) }), null, "a quiet week draws nothing");
  assertEquals(signalRecord(null, NOW, 100), null);
});

Deno.test("Lyra: drafts with words in them, and 'again' only when the newest item is still a draft", () => {
  const d = (status: string, body: string, title: string | null = "T") => ({ status, body, title });
  assertEquals(draftRecord([d("draft", "a".repeat(50)), d("draft", "a".repeat(100)), d("draft", "  "), d("approved", "x")]), { lines: [0.5, 1], latest: "T" });
  assertEquals(draftRecord([d("approved", "x"), d("draft", "y")])?.latest, null, "an approved post is never offered for rewriting");
  assertEquals(draftRecord([d("draft", "First line\nmore", null)])?.latest, "First line");
  assertEquals([draftRecord(undefined), lyra.mark({ ...none, drafts: draftRecord([]) })], [null, null]);
});

Deno.test("a gesture starts and ends with the person, plays once, and gives way to a live status", () => {
  for (const [id, g] of Object.entries(GESTURES)) {
    assertEquals(gestureAt(g, 0)!.weight, 0, id);
    assert(gestureMs(g) < 3200, `${id} is brief`);
    for (let t = 0; t < gestureMs(g); t += 16) {
      const s = gestureAt(g, t)!;
      assert(Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1 && s.brow >= 0 && s.brow <= 1 && s.smile >= 0 && s.smile <= 1 && s.weight >= 0 && s.weight <= 1, id);
    }
  }
  const g = GESTURES.atlas;
  assertEquals([gestureAt(g, -1), gestureAt(g, gestureMs(g))], [null, null]);
  assertEquals(gestureAt(g, 0)!.weight, 0);
  assert(gestureAt(g, gestureMs(g) - 1)!.weight < 0.01);
  const at = (tone: PoseInput["tone"], gesture: PoseInput["gesture"]) => targetPose({ t: 400, tone, look: null, glance: 0, hovered: true, nodAge: null, blinkAge: 1e6, gesture });
  assert(at("ready", gestureAt(g, 900)).eyeX > 0.9);
  for (const tone of ["working", "attention", "blocked", "failed"] as const) {
    assertFalse(mayGesture(tone));
    assertEquals(at(tone, gestureAt(g, 900)), at(tone, null), tone);
  }
});

Deno.test("looking at, choosing or opening an agent starts nothing", () => {
  for (const f of ["lib/agentExperience/experience.ts", "lib/agentExperience/records.ts", "hooks/useAgentRecords.ts", "hooks/useContentDrafts.ts", "components/chat/workspace/DirectAgentView.tsx", "components/chat/workspace/AgentWelcome.tsx", "components/chat/workspace/chatAgentStatus.tsx", "components/chat/workspace/agents/AgentPresenceBar.tsx", "components/dashboard/v2/WorkforceGrid.tsx", "components/dashboard/v2/DashboardComposer.tsx"]) {
    assertFalse(/pilotChat\(|functions\.invoke|sendChatCommand|chat:send|dispatchChatAction|\.insert\(|\.update\(/.test(code(`src/${f}`)), f);
  }
  const welcome = code("src/components/chat/workspace/AgentWelcome.tsx");
  assert(welcome.includes("prepareChatDraft(s.prompt)"), "a starter fills the composer; Send is the person's");
  const grid = code("src/components/dashboard/v2/WorkforceGrid.tsx");
  assert(grid.includes("address(chosen === id ? 'auto'") && grid.includes("useEntryAgent()"), "the card and the composer's selector are one choice");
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
