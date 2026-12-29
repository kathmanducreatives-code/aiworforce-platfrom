// PREMIUM DASHBOARD — the read model, and the identity rules the dashboard rests on.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  activityState, brainSuggestions, briefState, planState, recommendedActions, signalDays, signalsByDay,
  STALE_PLAN_HOURS, summarizePlans, summarizeSignals,
} from "../../src/lib/dashboard/premiumDashboardModel.ts";

const H = 3_600_000;
const NOW = Date.parse("2026-12-03T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * H).toISOString();
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("a plan that never progressed is STALLED, never shown as live work", () => {
  assertEquals(planState({ id: "a", status: "planning", created_at: ago(1) }, NOW), "planned");
  assertEquals(planState({ id: "b", status: "planning", created_at: ago(STALE_PLAN_HOURS + 1) }, NOW), "stalled");
  assertEquals(planState({ id: "c", status: "executing", created_at: ago(0.5) }, NOW), "running");
  assertEquals(planState({ id: "d", status: "executing", created_at: ago(48) }, NOW), "stalled");
  const s = summarizePlans([
    { id: "a", status: "planning", created_at: ago(1) },
    { id: "b", status: "planning", created_at: ago(30) },
    { id: "c", status: "executing", created_at: ago(0.5) },
    { id: "e", status: "awaiting_approval", created_at: ago(40) },
  ], NOW);
  assertEquals(s.active, 3, "planned + running + awaiting; the stalled plan is not active");
  assertEquals(s.stalled, 1);
  assertEquals(s.stalledPlans[0].id, "b");
});

Deno.test("terminal statuses: blocked is a refusal, not a failure", () => {
  assertEquals(planState({ id: "a", status: "blocked", created_at: ago(1) }, NOW), "refused");
  assertEquals(planState({ id: "b", status: "failed", created_at: ago(1) }, NOW), "failed");
  assertEquals(planState({ id: "c", status: "complete", created_at: ago(100) }, NOW), "completed");
  assertEquals(planState({ id: "d", status: "partial", created_at: ago(100) }, NOW), "partial");
  const s = summarizePlans([{ id: "a", status: "blocked", created_at: ago(1) }, { id: "b", status: "failed", created_at: ago(1) }], NOW);
  assertEquals([s.refused, s.failed, s.active], [1, 1, 0]);
});

Deno.test("activity lines use the same workflow vocabulary; records are not workflows", () => {
  assertEquals(activityState("plan_created"), "planned");
  assertEquals(activityState("workflow_round"), "running");
  assertEquals(activityState("approval_requested"), "awaiting_approval");
  assertEquals(activityState("workflow_completed"), "completed");
  assertEquals(activityState("rejected"), "refused");
  assertEquals(activityState("execution_failed"), "failed");
  assertEquals(activityState("signal_discovered"), null);
  assertEquals(activityState("draft_prepared"), null);
});

Deno.test("signals: real counts; a full read is a lower bound; verified read exactly", () => {
  const sig = (h: number, v?: boolean, status?: string) => ({ created_at: ago(h), verified: v, verification_status: status });
  const s = summarizeSignals([sig(1, true), sig(30, false), sig(2, undefined, "unverified"), sig(3, undefined, "provider_verified")], NOW, 100);
  assertEquals([s.total, s.last24h, s.verified, s.capped], [4, 3, 2, false]);
  assert(summarizeSignals(Array.from({ length: 100 }, () => sig(1)), NOW, 100).capped);
  const days = signalsByDay([sig(1), sig(2), sig(24 * 20)], NOW, 14);
  assertEquals(days.length, 14);
  assertEquals(days.reduce((n, d) => n + d.count, 0), 2, "older than the window is not counted");
});

Deno.test("an ORION brief older than the window is never 'current'", () => {
  assertEquals(briefState(null, NOW), "none");
  assertEquals(briefState(ago(2), NOW), "current");
  assertEquals(briefState(ago(30), NOW), "outdated");
  assertEquals(briefState("not a date", NOW), "outdated");
});

Deno.test("suggestions come from the Company Brain, and never pretend without one", () => {
  const brain = { target_customer: { industries: ["Commercial HVAC contractors"], geography: ["Texas"] }, triggers: ["Hiring field technicians"], content_angles: ["First-time fix rates"] };
  const s = brainSuggestions(brain, { approvals: 0, brainReady: true });
  assertEquals(s, ["Find commercial HVAC contractors in Texas", "Find companies hiring field technicians", "Draft a post about first-time fix rates"]);
  assert(s.every((x) => x.length <= 42 && !x.includes("…")), "short chips, each a complete request");
  assertEquals(brainSuggestions(null, { approvals: 0, brainReady: false }), ["Finish my Company Brain"]);
  assertEquals(brainSuggestions(brain, { approvals: 2, brainReady: true })[0], "What needs my approval?");
  const long = { target_customer: { industries: ["Independent commercial and residential HVAC service contractors"] }, triggers: ["New funding round"] };
  assertEquals(brainSuggestions(long, { approvals: 0, brainReady: true }), ["Review new funding round signals"], "a request too long for a chip is left out, never truncated");
  assertEquals(brainSuggestions({}, { approvals: 0, brainReady: true }), [], "no Brain specifics → the composer's own defaults");
});

Deno.test("suggestions read as sentences, built only from the Brain's own words", () => {
  const s = (b: Record<string, unknown>) => brainSuggestions(b, { approvals: 0, brainReady: true });
  assertEquals(s({ target_customer: { industries: ["Manufacturing"], geography: ["United States"] } }), ["Find manufacturing companies in the US"]);
  assertEquals(s({ target_customer: { industries: ["SaaS"] } }), ["Find SaaS companies"]);
  assertEquals(s({ triggers: ["Hiring growth"] }), ["Review hiring growth signals"]);
  assertEquals(s({ triggers: ["Expanding sales teams"] }), ["Find companies expanding sales teams"]);
  assertEquals(s({ buyer_personas: ["CEO"] }), ["Draft outreach to a CEO"]);
  assertEquals(s({ buyer_personas: ["Operations Director"] }), ["Draft outreach to an Operations Director"]);
  assertEquals(s({ buyer_personas: ["Founders"] }), ["Draft outreach to founders"]);
});

Deno.test("recommendations rest on counts; planning is labelled as planning, nothing executes", () => {
  const funnel = { discovered: 0, qualified: 0, buyerReady: 0, draftReady: 0, contacted: 0 };
  const recs = recommendedActions({ brain: { target_customer: { industries: ["Dental clinics"] } }, brainReady: true, funnel, signals: null, workflows: null, brief: "current" });
  const plan = recs.find((r) => r.id === "atlas-plan")!;
  assertEquals(plan.kind, "plan");
  assertEquals(plan.prompt, "Find companies matching our ICP: Dental clinics");
  assertFalse("route" in plan && !!plan.route, "a plan pre-fills the composer; it does not navigate or run");
  assert(/approve/i.test(plan.why));

  const none = recommendedActions({ brain: null, brainReady: false, funnel: null, signals: null, workflows: null, brief: "none" });
  assertEquals(none.map((r) => r.id), ["brain-setup"], "unreadable sources produce no recommendation");

  const wf = summarizePlans([{ id: "x", status: "failed", created_at: ago(1), user_instruction: "Monitor pricing" }, { id: "y", status: "planning", created_at: ago(50) }], NOW);
  const more = recommendedActions({ brain: {}, brainReady: true, funnel: { ...funnel, discovered: 5, qualified: 3, buyerReady: 1, draftReady: 2 }, signals: { total: 4, last24h: 2, verified: 1, capped: false }, workflows: wf, brief: "outdated" }, 10);
  const ids = more.map((r) => r.id);
  assertEquals(ids, ["wf-failed", "wf-stalled", "leads-drafts", "leads-buyers", "signals-triage", "orion-brief"]);
  assertEquals(more[0].route, "/plans/x");
  assertEquals(more.at(-1)!.action, "generate_brief");
});

Deno.test("dashboard identity comes from the registry: no duplicate portraits, no retired names", () => {
  const dash = read("src/pages/Dashboard.tsx") + read("src/components/dashboard/v2/TeamStrip.tsx");
  assert(dash.includes("PUBLIC_AGENT_LIST"), "the team strip renders the canonical roster");
  assertFalse(/['"](scout|aria|penn|scribe)['"]/.test(dash), "no legacy slugs pick the cards");
  // The legacy workforce table names every slug as its registry department.
  const agents = read("src/components/workforce/agents.ts");
  for (const [slug, name] of [["pilot", "Orion"], ["scout", "Atlas"], ["aria", "Atlas"], ["hawk", "Atlas"], ["penn", "Lyra"], ["scribe", "Lyra"]]) {
    assert(new RegExp(`${slug}: \\{[^}]*?name: '${name}'`, "s").test(agents), `${slug} displays as ${name}`);
  }
  for (const retired of ["name: 'Pilot'", "name: 'Mira'"]) assertFalse(agents.includes(retired), `retired display name ${retired}`);
});

Deno.test("the dashboard composer is the premium composer and does not double-listen", () => {
  const composer = read("src/components/dashboard/v2/DashboardComposer.tsx");
  assert(composer.includes("<ChatComposerPro"));
  assert(composer.includes("listen={false}"), "the chat workspace stays the one command listener");
  const pro = read("src/components/chat/workspace/ChatComposerPro.tsx");
  assert(/if \(!listen\) return;/.test(pro));
  const layout = read("src/components/MainLayout.tsx");
  assert(!layout.includes("CommandDock"), "no floating composer over any page, the dashboard included");
});

// ── Growth Intelligence ────────────────────────────────────────────────────

Deno.test("signal chart days: real per-day counts, verified split, and no bar for an empty day", () => {
  const sig = (h: number, verified = false) => ({ created_at: ago(h), verified });
  const days = signalDays([sig(1, true), sig(2), sig(24 * 3, true), sig(24 * 20)], NOW, 14, false);
  assertEquals(days.length, 14);
  assertEquals(days.reduce((a, d) => a + d.count, 0), 3, "the 20-day-old signal is outside the window");
  assertEquals(days.reduce((a, d) => a + d.verified, 0), 2);
  assert(days.every((d) => d.coverage === "full"), "an uncapped read knows every day — zero means none");
  assert(days.some((d) => d.count === 0), "empty days stay zero, not smoothed");
  for (let i = 1; i < days.length; i++) assert(days[i].start > days[i - 1].start, "oldest first");
});

Deno.test("signal chart days: a capped read leaves the days before it unknown, never zero", () => {
  const sigs = Array.from({ length: 5 }, (_, i) => ({ created_at: ago(24 * 2 + i), verified: false }));
  const days = signalDays(sigs, NOW, 14, true);
  const oldestIdx = days.findIndex((d) => d.coverage === "partial");
  assert(oldestIdx > 0, "the day the read stopped in is a lower bound");
  assert(days.slice(0, oldestIdx).every((d) => d.coverage === "none"), "earlier days are unknown");
  assert(days.slice(oldestIdx + 1).every((d) => d.coverage === "full"));
  assertEquals(days.reduce((a, d) => a + d.count, 0), 5);
});

Deno.test("the desk: what is waiting, Orion's brief and four counts; setup is one button", () => {
  const v2 = (f: string) => read(`src/components/dashboard/v2/${f}.tsx`);
  const page = read("src/pages/Dashboard.tsx");
  assert(page.includes("<BusinessIntelligence") && page.includes("<OnboardingStrip"));
  assertFalse(/KpiCards|<WorkforceDetail|<ActivityCard|<GrowthIntelligence|<YourPriorities|<FirstRunHelper|<DashboardChecklist|<MemoryReviewStrip/.test(page), "the stacked sections are gone");
  // Ask Orion reuses the composer hand-off: prefilled, Orion chosen, nothing sent.
  assert(page.includes("setComposerDraft({ agent: 'orion' })") && page.includes("setDraft(") && page.includes("chat.setView({ kind: 'agent', slug: 'orion' })"), "a fresh Orion view, never the last open thread");
  assertFalse(/sendAgentCommand|invokeFunction|pilot-chat/.test(page), "the dashboard sends nothing on its own");

  const shell = v2("BusinessIntelligence");
  for (const label of ["Market signals", "Qualified accounts", "Active workflows", "Awaiting decisions"]) assert(shell.includes(`label: '${label}'`));
  assert(shell.includes("aria-expanded={open === m.id}") && shell.includes("'Escape'"), "every figure opens its records in place, and closes easily");
  assert(shell.includes("'Could not be read'") && shell.includes("m.value === null"), "an unread count is never a zero");
  const parts = ["BusinessIntelligence", "OrionBriefing", "PrioritiesList", "MetricDetails", "RecentActivity", "OnboardingStrip", "PriorityInspector"].map(v2).join("\n");
  assertFalse(parts.includes("AgentPortrait"), "faces come only through AgentMark, one small still portrait per agent");
  assert(v2("AgentMark").includes("decorative") && v2("PrioritiesList").includes('className="sr-only">{name}'), "a face never stands without the name in words");
  assert(page.indexOf("<DashboardComposer") < page.indexOf("<TeamStrip") && page.indexOf("<TeamStrip") < page.indexOf("<BusinessIntelligence"), "ask, team, then what needs you");
  assert(shell.indexOf("<PrioritiesList") < shell.indexOf("<OrionBriefing"), "priorities are open from the start and come first");

  const details = v2("MetricDetails");
  assert(details.includes("signalDays(") && details.includes("coverage !== 'none'"), "unknown days are not drawn");
  assert(details.includes("Lead Library could not be read") && details.includes("Signals could not be read") && details.includes("Workflows could not be read"), "an unreadable source is never drawn as zero");
  assert(details.includes("not steps of a funnel") && details.includes("Company fit") && details.includes("Contact and outreach"), "fit and contact are separate facts");

  const prio = v2("PrioritiesList"), state = read("src/hooks/usePriorities.ts"), model = read("src/lib/dashboard/priorities.ts");
  assert(shell.includes("'/awaiting-you'") && prio.includes("could not be read"), "pending approvals are linked; an unread source is named");
  assert(/waiting: .*approvals\.length/.test(state) && shell.includes("priorities.waiting"), "the figure counts pending approvals, as the sidebar does");
  assert(state.includes("['brain-memory-pending', data.workspaceId]"), "memory suggestions share the review strip's query");
  assert(/key: 'memory', category: 'recommended'/.test(model), "suggestions are never presented as decisions");

  const orion = v2("OrionBriefing");
  assert(orion.includes("No brief yet") && orion.includes("Brief me") && orion.includes("Explore the brief"), "said plainly, one action, and the full brief in place");
  for (const f of ["What happened", "Why it matters", "Why now", "Evidence", "Next step"]) assert(orion.includes(`<dt>${f}</dt>`));
  const setup = v2("OnboardingStrip") + read("src/hooks/useFirstWorkflow.ts");
  assert(setup.includes("safetyNote") && setup.includes("estimatedCredits") && setup.includes("workflowLaunchCommand("), "cost, safety and the costed Start card are kept");
});
