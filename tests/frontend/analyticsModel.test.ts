// The Analytics page's rules: nothing unknown is drawn as zero, a funnel is one group of accounts, spend that was not
// recorded is not counted as free, and opening the page only reads.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  accountFunnel, agentWork, bucketsFor, callUsd, creditsUsed, evidenceKey, evidenceQuality, joinSeries, knownFrom, latestRecord, niceMax, periodCount, periodOf, runningTotal,
  series, spendByProvider, stageReached, summarizeApprovals, summarizeCalls, tally, taskOutcome, workflowCounts,
  type AnalyticsAccount, type AnalyticsApproval, type AnalyticsCall, type AnalyticsSignal, type AnalyticsTask, type RangeId,
} from "../../src/lib/analytics/analyticsModel.ts";

const NOW = new Date(2026, 11, 29, 15).getTime(), H = 3_600_000;
const ago = (h: number) => new Date(NOW - h * H).toISOString();
const at = (r: { at: string | null }) => r.at;
const rows = (...h: number[]) => h.map((x) => ({ at: ago(x) }));
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("a full read counts exactly, and the period before it", () => {
  const c = periodCount({ rows: rows(1, 30, 24 * 9), capped: false }, periodOf("7d", NOW), at);
  assertEquals([c.n, c.atLeast, c.before], [2, false, 1]);
  assertEquals(periodCount({ rows: rows(1, 30, 24 * 9), capped: false }, periodOf("all", NOW), at).before, null, "all time has nothing before it");
});

Deno.test("a read that hit its limit gives a lower bound, never a comparison it cannot support", () => {
  const cut = { rows: rows(1, 30, 50), capped: true }, c = periodCount(cut, periodOf("7d", NOW), at);
  assertEquals([c.n, c.atLeast, c.before], [3, true, null]);
  assertEquals(knownFrom(cut, at), Date.parse(ago(50)), "known only back to the oldest row that was read");
  const s = series(cut, periodOf("7d", NOW), at, [() => 1]);
  assert(s.buckets.some((b) => b.coverage === "none") && s.buckets.some((b) => b.coverage === "partial"), "earlier days are unknown and the cut day is a lower bound");
  assertEquals(s.buckets.at(-1)!.coverage, "full");
});

Deno.test("series keep every row of the period once, with quiet days at zero", () => {
  for (const id of ["7d", "30d", "90d", "all"] as RangeId[]) {
    const r = { rows: rows(1, 2, 30, 24 * 5, 24 * 20, 24 * 80), capped: false }, p = periodOf(id, NOW), s = series(r, p, at, [() => 1]);
    assertEquals(s.buckets.reduce((a, b) => a + b.values[0], 0), periodCount(r, p, at).n, id);
    s.buckets.forEach((b, i) => { if (i) assertEquals(b.start, s.buckets[i - 1].end, "no gap and no overlap"); });
  }
  assertEquals([periodOf("7d", NOW), periodOf("30d", NOW), periodOf("90d", NOW)].map((p) => bucketsFor(p, NOW).unit), ["day", "day", "week"]);
});

Deno.test("running totals end at the period's count, and stay a lower bound after a cut", () => {
  const full = runningTotal(series({ rows: rows(1, 30, 50), capped: false }, periodOf("7d", NOW), at, [() => 1]));
  assertEquals(full.buckets.at(-1)!.values[0], 3); assertEquals(full.buckets.at(-1)!.coverage, "full");
  const cut = runningTotal(series({ rows: rows(1, 30, 50), capped: true }, periodOf("7d", NOW), at, [() => 1]));
  assertEquals(cut.buckets.at(-1)!.coverage, "partial"); assertEquals(cut.buckets[0].coverage, "none");
});

Deno.test("two reads on one axis are only as known as the least known of them", () => {
  const p = periodOf("7d", NOW), first = NOW - 200 * H;
  const j = joinSeries([series({ rows: rows(1), capped: false }, p, at, [() => 1], first), series({ rows: rows(1, 26), capped: true }, p, at, [() => 1], first)]);
  assertEquals(j.buckets.at(-1)!.values, [1, 1]); assertEquals(j.buckets[0].coverage, "none");
});

const acc = (id: string, x: Partial<AnalyticsAccount> = {}): AnalyticsAccount => ({ id, name: id, at: ago(5), detail: null, source: null, fit: "undecided", buyer: false, drafted: false, sent: false, ...x });
Deno.test("the funnel is one group: each step holds only accounts that passed the steps before it", () => {
  const f = accountFunnel([
    acc("a"), acc("b", { fit: "qualified" }), acc("c", { fit: "qualified", buyer: true, drafted: true }), acc("d", { fit: "qualified", buyer: true, drafted: true, sent: true }),
    acc("e", { fit: "rejected", buyer: true, drafted: true }), acc("f", { fit: "qualified", drafted: true }),
  ]);
  assertEquals(f.stages.map((s) => s.n), [6, 4, 2, 2, 1]);
  f.stages.forEach((s, i) => { if (i) assert(s.n <= f.stages[i - 1].n); });
  assertEquals(f.outside, 2, "work on accounts that did not pass the steps before it is stated, not counted");
  assertEquals(stageReached(acc("x", { fit: "watch", buyer: true })), 0);
});

const sig = (id: string, hosts: string[] | null, verified = true): AnalyticsSignal => ({ id, at: ago(1), verified, type: "Hiring", title: id, company: null, url: null, hosts });
Deno.test("evidence quality is unknown when the evidence could not be read", () => {
  assertEquals(evidenceQuality([sig("a", ["x"]), sig("b", ["x", "y"]), sig("c", [])]), { several: 1, one: 1, none: 1 });
  assertEquals(evidenceQuality([sig("a", ["x"]), sig("b", null)]), null);
  assertEquals(evidenceKey(sig("b", null)), null);
});

Deno.test("rankings fold the tail into Other without losing a row", () => {
  const t = tally(Array.from({ length: 20 }, (_, i) => ({ k: `k${i % 10}` })), (r) => r.k, undefined, 4);
  assertEquals(t.reduce((a, s) => a + s.n, 0), 20); assertEquals(t.at(-1)!.key, "Other"); assertEquals(t.length, 4);
});

const task = (status: string, h = 1, agent: string | null = "atlas"): AnalyticsTask => ({ id: `${status}${h}`, agent, status, at: ago(h), startedAt: ago(h), endedAt: null, planId: null });
Deno.test("task results: partial is not completed, and a blocked task is not a failure", () => {
  assertEquals(["complete", "completed", "partial", "failed"].map((s) => taskOutcome(task(s), NOW)), ["completed", "completed", "partial", "failed"]);
  assert(taskOutcome(task("blocked"), NOW) !== "failed" && taskOutcome(task("blocked"), NOW) !== "completed");
  const w = agentWork(["atlas"], [task("complete"), task("failed"), task("complete", 2, null)], [{ id: "p", agent: null, status: "pending", at: ago(1), resolvedAt: null, title: null, planId: null }], NOW);
  assertEquals(w.reduce((a, x) => a + x.tasks, 0), 3, "work without a recorded agent is still listed");
  assertEquals(w.reduce((a, x) => a + x.waiting, 0), 1);
});

Deno.test("each workflow is in one state", () => {
  const plans = ["completed", "running", "failed", "pending_approval", "partial"].map((status, i) => ({ id: `${i}`, status, created_at: ago(2), updated_at: ago(1) }));
  assertEquals(Object.values(workflowCounts(plans, NOW)).reduce((a, b) => a + b, 0), plans.length);
});

Deno.test("time to decide uses only decided requests", () => {
  const a = (status: string, h: number, done: number | null): AnalyticsApproval => ({ id: `${h}`, agent: null, status, at: ago(h), resolvedAt: done === null ? null : ago(done), title: null, planId: null });
  const s = summarizeApprovals([a("approved", 10, 8), a("rejected", 20, 16), a("pending", 90, null)]);
  assertEquals([s.approved, s.rejected, s.waiting, s.medianHours], [1, 1, 1, 3]);
  assertEquals(summarizeApprovals([a("pending", 5, null)]).medianHours, null);
});

const call = (x: Partial<AnalyticsCall>): AnalyticsCall => ({ id: "c", kind: "provider_call", provider: "apify", status: "succeeded", at: ago(1), actualUsd: null, estimatedUsd: null, accepted: null, ...x });
Deno.test("spend: a reported charge wins, an unrecorded cost is unknown and never free", () => {
  assertEquals([callUsd(call({ actualUsd: 0.2, estimatedUsd: 0.5 })), callUsd(call({ estimatedUsd: 0.5 })), callUsd(call({}))], [0.2, 0.5, null]);
  const s = summarizeCalls([call({ actualUsd: 0.2, accepted: 4 }), call({ estimatedUsd: 0.4, accepted: 2 }), call({ accepted: 100 }), call({ actualUsd: 9, status: "failed" })]);
  assertEquals([s.calls, s.failed, s.unpriced], [4, 1, 1]);
  assert(Math.abs(s.perResult! - 0.1) < 1e-9, "only calls that recorded both a cost and a result");
  assertEquals(summarizeCalls([call({ actualUsd: 1, accepted: 0 })]).perResult, null, "no result has no cost per result");
  assertEquals(spendByProvider([call({ provider: "a" }), call({ provider: "b" })]).length, 2);
});

Deno.test("credits held or granted are not usage", () => {
  const c = (kind: string, status: string, actual: number) => ({ id: "1", kind, status, actual, reserved: 5, at: ago(1), reason: null });
  assertEquals([creditsUsed(c("provider_call", "charged", 4)), creditsUsed(c("provider_call", "reserved", 0)), creditsUsed(c("grant", "granted", 500))], [4, 0, 0]);
  assertEquals([niceMax(0), niceMax(3) >= 3, niceMax(0.07, false) >= 0.07], [niceMax(0), true, true]);
});

Deno.test("an empty period names the latest record and a period that shows it, and never invents one", () => {
  assertEquals(latestRecord({ rows: [], capped: false }, periodOf("7d", NOW), at), null);
  assertEquals(latestRecord({ rows: [{ at: null }], capped: false }, periodOf("7d", NOW), at), null, "a record without a date is not dated for it");
  assertEquals(latestRecord({ rows: rows(24 * 40, 24 * 60), capped: false }, periodOf("7d", NOW), at), { at: Date.parse(ago(24 * 40)), range: "90d" });
  assertEquals(latestRecord({ rows: rows(24 * 400), capped: false }, periodOf("7d", NOW), at)?.range, "all");
});

Deno.test("Analytics only reads: no function call, no write, no brief request", () => {
  const files = ["src/lib/analytics/analyticsSources.ts", "src/lib/analytics/analyticsModel.ts", "src/lib/analytics/accounts.ts", "src/hooks/useAnalytics.ts", "src/pages/Analytics.tsx", ...["sections.tsx", "records.ts", "charts.tsx", "Panel.tsx", "RecordsSheet.tsx"].map((f) => `src/components/analytics/${f}`)].map(read).join("\n").replace("n.delete(key)", ""); // clearing an address parameter
  assertFalse(/functions\s*\.invoke|invokeFunction|requestExecutiveBrief|sendAgentCommand|\.rpc\(|\.(insert|update|upsert|delete)\(/.test(files));
  assertFalse(/outreachScore|outreach_score|priority_score|\bfit_score/.test(files), "an outreach order is never shown as fit");
  const sources = read("src/lib/analytics/analyticsSources.ts");
  assertEquals((sources.match(/\.from\(/g) ?? []).length <= (sources.match(/workspace_id/g) ?? []).length, true, "every read is limited to the workspace");
});

Deno.test("Analytics is reachable, and says what is not recorded", () => {
  assert(/path="\/analytics" element=\{\s*<ProtectedRoute><MainLayout><Analytics/.test(read("src/App.tsx")), "signed-in only, inside the shell");
  for (const f of ["src/components/Sidebar.tsx", "src/components/MobileHeader.tsx", "src/components/shared/CommandPalette.tsx"]) assert(/['"]\/analytics['"]/.test(read(f)), f);
  const s = read("src/components/analytics/sections.tsx");
  for (const said of ["Replies, meetings and customers are not recorded", "It is not a qualified prospect", "without a recorded cost", "Only your own reviews"]) assert(s.includes(said), said);
  assertFalse(/\brevenue\b|\bROI\b/i.test(s));
});

// The metrics bar was once cut off after its fourth line: its wrapper shared a class with a headline that is clamped.
Deno.test("nothing in the metrics bar cuts a figure off, and its classes belong to it alone", () => {
  const css = read("src/components/analytics/analytics.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.an-(metrics|figs)/.test(m[1]) && !/an-hint/.test(m[1]));
  assert(rules.length > 8);
  for (const [, selector, body] of rules) assertFalse(/line-clamp|text-overflow|overflow:\s*(hidden|clip)|white-space:\s*nowrap|(?<![-\w])(max-)?height:/.test(body), selector.trim());
  const panel = read("src/components/analytics/Panel.tsx"), sections = read("src/components/analytics/sections.tsx");
  assert(panel.includes('className="an-metrics"') && panel.includes('className="an-figs"'));
  assertFalse(/an-metrics|an-figs/.test(sections), "only KpiStrip draws the bar");
  assertEquals(sections.match(/<KpiStrip /g)?.length, 5, "every tab opens its figures with the same bar");
});

Deno.test("a figure's signals open in one panel, as the Signals page's own row and report", () => {
  const s = read("src/components/analytics/SignalsDrill.tsx"), page = read("src/pages/Analytics.tsx");
  assertEquals([s.match(/<DossierPanel /g)?.length, s.match(/<SignalIntelPanel /g)?.length, s.match(/<SignalRow /g)?.length], [1, 1, 1]);
  assertFalse(/SheetContent|<Sheet\b|DockPanel/.test(s), "no second panel");
  assert(page.includes("<RecordsSheet drill={drill?.signals ? null : drill}") && page.includes("<SignalsDrill drill={drill?.signals ? drill : null}"), "never both at once");
  assert(/hidden=\{!!openId\}/.test(s) && s.includes("onBack: back") && s.includes("onEscape="), "the report takes the list's place, and there is a way back");
  assertFalse(/functions\s*\.invoke|invokeFunction|\.from\(|\.rpc\(|useSignalFeed/.test(s), "it reads nothing of its own and starts nothing");
  assert(s.includes("safeSourceUrl(signal.url)"), "source links are checked");
  assert(read("src/lib/analytics/analyticsSources.ts").includes("record: s"), "the row that was counted is the row that opens");
});

Deno.test("Analytics points to the brief, the Lead Library and Company Brain; it does not repeat them", () => {
  const s = read("src/components/analytics/sections.tsx");
  assertFalse(/useCompanyBrain|normalizeCompanyBrain/.test(s), "who you are looking for lives in Company Brain");
  assert(s.includes("'/dashboard?open=brief'") && s.includes("['Lead Library', '/leads']"));
});
