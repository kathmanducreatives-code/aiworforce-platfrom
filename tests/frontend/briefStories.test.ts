// The Overview's reading of a stored brief: one story per company, nothing said twice, nothing invented.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { briefHeadline, briefStories, storyCompany } from "../../src/lib/orion/briefStories.ts";
import type { ExecutiveBrief } from "../../src/lib/orion/executiveBrief.ts";
import { synthesizeExecutiveBrief } from "../../supabase/functions/_shared/executiveBrief.ts";

const AT = "2026-12-12T07:00:00.000Z";
const signal = (id: string, company: string | null, title: string, o: Record<string, unknown> = {}) => ({ kind: "signal" as const, table: "signal_events", id, title, occurred_at: AT, route: "/signals", detail: null, account_id: null, account_name: company, score: 80, reasons: ["in your target industry"], source_confidence: "high", category: null, ...o });
const brief = (signals: ReturnType<typeof signal>[], over: Partial<ExecutiveBrief> = {}) => ({ ...synthesizeExecutiveBrief({
  workspace_id: "w", generated_at: AT, window_days: 7,
  brain: { usable: true, company: "Northwind", description: null, icp: null, industries: [], competitors: [], goal: null, missing: [] },
  signals, content: [], plans_in_flight: [], failed_work: [], unavailable_sources: [], leads: [],
  approvals: [{ kind: "approval", table: "approvals", id: "a1", title: "Send outreach", occurred_at: AT, route: "/awaiting-you", detail: null, account_id: null, account_name: null, score: 10, reasons: [], source_confidence: null, category: null }],
} as never), ...over }) as unknown as ExecutiveBrief;
const TWO = [signal("s1", "Halden Works", "Opens a plant in Virginia", { detail: "# Opens a plant in Virginia\n\n**Halden Works** will employ 120 people there. More later.", source_url: "https://halden.example/n" }), signal("s2", "Marlow Pharma", "Marlow Pharma to invest in U.S. manufacturing")];

Deno.test("one story per company, and each headline appears once", () => {
  const b = brief(TWO), s = briefStories(b);
  assertEquals(s.filter((x) => x.company === "Halden Works").length, 1);
  assertEquals(s.filter((x) => x.company === "Marlow Pharma").length, 1);
  const all = JSON.stringify(s.map(({ evidence: _e, ...x }) => x));
  assertEquals(all.match(/Opens a plant in Virginia/g)?.length, 1);
  const h = s.find((x) => x.company === "Halden Works")!;
  assertFalse(/[#*]/.test(h.happened ?? ""), "stored markdown is not shown raw");
  assertEquals(h.evidence.map((e) => e.source_url), ["https://halden.example/n"], "the source link is kept");
});

Deno.test("live approvals are never retold from an old brief", () => {
  assertFalse(briefStories(brief(TWO)).some((s) => s.evidence.some((e) => e.kind === "approval")));
});

Deno.test("what is not recorded stays unknown", () => {
  const s = briefStories(brief(TWO))[0];
  assertEquals([s.whyNow, s.verified], [null, null]);
  const known = briefStories(brief(TWO), (id) => id === "s1" ? { headline: "Halden Works opens a plant", short: "Opens a plant", happened: null, whyItMatters: null, whyNow: "Hiring starts in March.", verified: false } : null).find((x) => x.company === "Halden Works")!;
  assertEquals([known.whyNow, known.verified, known.headline], ["Hiring starts in March.", false, "Opens a plant"]);
});

Deno.test("the name is dropped from a headline only where the company is shown beside it", () => {
  const facts = () => ({ headline: "Jabil to open a facility", short: "To open a facility", happened: null, whyItMatters: null, whyNow: null, verified: false });
  assertEquals(briefStories(brief([signal("s1", null, "Jabil to open a facility")]), facts).find((x) => x.evidence.some((e) => e.kind === "signal"))!.headline, "Jabil to open a facility");
});

Deno.test("companies are never merged on a guess", () => {
  const s = briefStories(brief([signal("s1", null, "Plant opens"), signal("s2", null, "Plant opens in Ohio")]));
  assertEquals(s.filter((x) => x.evidence.some((e) => e.kind === "signal")).length, 2);
  assertEquals(storyCompany("Something happened", []), null);
});

Deno.test("the headline is Orion's own sentence, or the companies Orion ranked", () => {
  const short = brief(TWO, { summary: "Work is paused on one search. Halden Works opened a plant. A third." });
  assertEquals(briefHeadline(short, briefStories(short)), { headline: "Work is paused on one search.", body: "Halden Works opened a plant. A third." });
  const first = `Recent market signals highlight ${"significant ".repeat(8)}expansions by Halden Works and Marlow Pharma.`;
  const long = brief(TWO, { summary: `${first} One source each.` });
  const h = briefHeadline(long, briefStories(long));
  assert(/^(Halden Works|Marlow Pharma).* deserves? a closer look\.$/.test(h.headline), h.headline);
  assertEquals(h.body, `${first} One source each.`, "the summary itself is not altered");
});
