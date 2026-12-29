import { assert, assertEquals } from "jsr:@std/assert@1";
import { handoffBetween, latestWork, planNow, waitingItems, workState } from "../../src/lib/agentExperience/work.ts";
import { companyTrail, signalTrail, trailAgents } from "../../src/lib/agentExperience/trail.ts";
import { buildPlanMessages } from "../../src/lib/chatMessageStream.ts";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const row = (id: string, agent_slug: string, status: string, o: Record<string, unknown> = {}) => ({ id, plan_id: "p", agent_slug, description: `Do ${id}`, status, created_at: ago(300), updated_at: ago(2), started_at: ago(5), finished_at: null, ...o });
const ev = (metadata: Record<string, unknown> | null, event_type = "handoff") => ({ id: "e", event_type, created_at: ago(1), metadata });

Deno.test("a state is what the row says: silence is not work, and an unknown status is not guessed", () => {
  assertEquals(workState(row("a", "atlas", "running"), NOW), "working");
  assertEquals(workState(row("a", "atlas", "running", { updated_at: ago(600), started_at: ago(700), created_at: ago(700) }), NOW), "quiet");
  assertEquals([["pending", "queued"], ["awaiting_approval", "waiting"], ["complete", "done"], ["failed", "failed"], ["blocked", "stopped"], ["ready", "paused"], ["skipped", "skipped"], ["brand_new", null]].map(([s, w]) => workState(row("a", "atlas", s!), NOW) === w), Array(8).fill(true));
});

Deno.test("latest work belongs to one specialist, back-stage names included, newest first, without queued steps", () => {
  const work = latestWork([row("old", "scout", "complete", { finished_at: ago(200) }), row("new", "aria", "failed", { finished_at: ago(20) }), row("next", "atlas", "pending"), row("hers", "lyra", "complete"), row("untitled", "atlas", "complete", { description: " " })], "atlas", NOW);
  assertEquals(work.map((w) => [w.id, w.state]), [["new", "failed"], ["old", "done"]]);
});

Deno.test("what is waiting is named in the request's own words, the longest wait first", () => {
  assertEquals(waitingItems([{ id: "b", title: "Approve company search", created_at: ago(5) }, { id: "a", title: "Lyra needs approval", description: "Send the draft", created_at: ago(50) }]).map((w) => w.title), ["Send the draft", "Approve company search"]);
});

Deno.test("a hand-off is shown only when the server recorded one", () => {
  const lisa = row("t0", "lisa", "complete"), atlas = row("t1", "atlas", "running");
  // the shape run-agent writes
  assert(handoffBetween(lisa, atlas, [ev({ step_index: 0, task_id: "t0", next_agent_slug: "atlas" })]));
  assert(handoffBetween(lisa, atlas, [ev({ task_id: "t0", next_agent_slug: "scout" })]), "a back-stage name is the same specialist");
  assertEquals(handoffBetween(lisa, atlas, []), null);
  assertEquals(handoffBetween(lisa, atlas, [ev(null)]), null);
  assertEquals(handoffBetween(lisa, atlas, [ev({ task_id: "t0", next_agent_slug: "lyra" })]), null, "it went to someone else");
  assertEquals(handoffBetween(lisa, atlas, [ev({ task_id: "t0", skipped_agent: "lyra", reason: "x" })]), null, "a skipped agent received nothing");
  assertEquals(handoffBetween(row("t0", "scout", "complete"), row("t1", "aria", "running"), [ev({ task_id: "t0", next_agent_slug: "aria" })]), null, "one specialist does not hand over to itself");
  const server = read("supabase/functions/run-agent/index.ts");
  assert(/next_agent_slug/.test(server), "the server still writes the field this reads");
});

Deno.test("a plan's conversation carries the hand-off and never calls a queued step thinking", () => {
  const plan = { id: "p", user_instruction: "Find them", created_at: ago(300), status: "executing" };
  const tasks = [{ ...row("t0", "lisa", "complete"), step_index: 0 }, { ...row("t1", "atlas", "pending"), step_index: 1 }];
  const out = buildPlanMessages(plan as never, tasks as never, [ev({ task_id: "t0", next_agent_slug: "atlas" })] as never, [], [], NOW);
  assertEquals(out.flatMap((m) => (m.kind === "handoff" ? [[m.fromSlug, m.toSlug]] : [])), [["lisa", "atlas"]]);
  assertEquals(out.flatMap((m) => (m.kind === "agent" ? [m.state] : [])), ["done", "queued"]);
});

Deno.test("the line under a plan names who is really waiting, and promises nothing", () => {
  const done = row("t0", "lisa", "complete"), at = (tasks: ReturnType<typeof row>[], status = "executing", waiting: { agent: string | null }[] = []) => planNow({ status, tasks, waiting, now: NOW });
  assertEquals(at([done], "awaiting_approval", [{ agent: "Atlas" }])!.text.startsWith("Atlas is waiting for your decision"), true);
  assert(at([done], "awaiting_approval", [{ agent: null }])!.text.startsWith("This plan is waiting"));
  assertEquals(at([done, row("t1", "atlas", "running")])!.tone, "working");
  assertEquals(at([done, row("t1", "atlas", "failed")]), null);
  assertEquals(at([done], "failed"), null);
  assertEquals(at([done, row("t1", "atlas", "pending")])!.tone, "unknown");
  assertEquals(at([done, row("t1", "atlas", "skipped")], "complete")!.tone, "done");
  assertEquals(at([done, row("t1", "atlas", "brand_new")]), null);
  assert(!/Lyra is waiting/.test(read("src/components/chat/workspace/ConversationView.tsx")));
});

const brief = (id: string, min: number, ref: { table: string; id: string }) => ({ id, created_at: ago(min), brief: { priorities: [{ evidence: [{ kind: "x", ...ref }] }] } });
Deno.test("a signal's trail holds only steps a row proves, in order", () => {
  const signal = { id: "s", detectedAt: ago(500), company: "Kestrel", standing: null };
  assertEquals(signalTrail({ signal, atlas: null, briefs: null, drafts: null }).map((s) => s.agent), ["lisa"]);
  const all = signalTrail({
    signal, atlas: { verdict: "qualified", decidedAt: ago(400) },
    briefs: [brief("late", 50, { table: "signal_events", id: "s" }), brief("first", 300, { table: "signal_events", id: "s" }), brief("other", 350, { table: "signal_events", id: "zzz" })],
    drafts: [{ id: "d", title: "A post", status: "draft", body: "text", created_at: ago(100), source_signal_id: "s", agent_slug: "scribe" }, { id: "e", title: "Empty", status: "draft", body: " ", created_at: ago(90), source_signal_id: "s" }, { id: "f", title: "Else", status: "draft", body: "t", created_at: ago(90), source_signal_id: "q" }],
  });
  assertEquals(all.map((s) => s.key), ["signal", "atlas", "brief:first", "draft:d"]);
  assertEquals(trailAgents(all), ["lisa", "atlas", "orion", "lyra"]);
});

Deno.test("a company's trail names no author where none is stored", () => {
  const none = { leadId: null, signal: null, verdict: null, decidedAt: null, verifiedAt: null, researchedAt: null, briefs: null, opener: null };
  assertEquals(companyTrail(none), []);
  const t = companyTrail({ ...none, signal: { id: "s 1", title: null, at: null }, verdict: "pending", decidedAt: ago(90), opener: { at: ago(10) } });
  assertEquals(t.map((s) => [s.key, s.agent]), [["decided", "atlas"], ["opener", null], ["signal", "lisa"]]);
  assertEquals(t[2].route, "/signals?signal=s%201");
});

Deno.test("reading a trail or an agent's work writes nothing and starts nothing", () => {
  for (const f of ["src/hooks/useAgentWork.ts", "src/hooks/useRecordTrail.ts", "src/components/agents/WorkTrail.tsx"]) {
    assert(!/functions\.invoke|\.rpc\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(|refetchInterval/.test(read(f)), f);
  }
  assert(!/result/.test(read("src/hooks/useAgentWork.ts").match(/const COLUMNS = .*/)![0]));
});

Deno.test("the Overview never says there is no work when the workflows could not be read", () => {
  const header = read("src/components/dashboard/v2/DashboardHeader.tsx");
  assert(header.indexOf("Workflows unavailable") > 0 && header.indexOf("Workflows unavailable") < header.indexOf("No live work"));
  assert(header.indexOf("data.brainFailed") > 0 && header.indexOf("data.brainFailed") < header.indexOf("Company Brain incomplete"));
});

Deno.test("one verification that reached a verdict is one step in a company's history", () => {
  const base = { leadId: null, signal: null, researchedAt: null, briefs: null, opener: null, verdict: "pending" as const, decidedAt: "2026-12-26T15:01:02.561Z" };
  const same = companyTrail({ ...base, verifiedAt: "2026-12-26T15:01:02.561+00:00" });
  assertEquals(same.map((x) => x.key), ["decided"]);
  assertEquals(same[0].detail, "Company verification");
  assertEquals(companyTrail({ ...base, verifiedAt: "2026-12-27T09:00:00Z" }).map((x) => x.key), ["decided", "verified"], "a separate run keeps its own step");
});

Deno.test("the Overview's heading, cards and selector name the agent that will receive the message", () => {
  for (const f of ["dashboard/v2/DashboardComposer.tsx", "dashboard/v2/WorkforceGrid.tsx", "chat/workspace/ChatComposerPro.tsx"]) {
    assert(read(`src/components/${f}`).includes("= useEntryAgent()"), f);
  }
  assert(read("src/components/dashboard/v2/DashboardComposer.tsx").includes("data.brainFailed ? 'Company Brain unavailable'"));
});

Deno.test("a portrait is sized by the card's height as well as its width, so a wide, short card keeps the whole face", () => {
  const css = read("src/components/dashboard/v2/premium-dashboard.css");
  assert(css.includes("container-type: size") && /width: calc\(min\(var\(--tg-figure-w\), \d+cqh\)/.test(css));
});
