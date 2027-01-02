// What the topic research panel may show. The page and the calls are wired to agent-collaboration; here is what is read from it.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { costText, dateText, ideaFrom, isUuid, readPlan, readQuestions, readRun } from "../../src/lib/content/topicResearchView.ts";

const Q = { terms: ["conveyor downtime", "food manufacturing"], geo: null, because: "Your buyers struggle with it.", serves: null }, HASH = "a".repeat(64);

Deno.test("nothing is offered while research is off, unknown to the server, or unreadable", () => {
  assertEquals(readQuestions({ ok: true, off: null, questions: [Q] }), [Q]);
  for (const x of [{ ok: true, off: "disabled", questions: [Q] }, { ok: true, questions: [Q] }, { ok: false, off: null, questions: [Q] }, { error: "collaboration_disabled" }, null, "x", { ok: true, off: null, questions: [{ terms: [], because: "x" }, { terms: ["a"] }, 4] }]) assertEquals(readQuestions(x), [], JSON.stringify(x));
});

Deno.test("a plan without its approval or its price is no plan", () => {
  const plan = { approval: HASH, at_most_usd: 0.05, results_for: "customer" };
  assertEquals(readPlan({ ok: true, plan }), { approval: HASH, atMostUsd: 0.05, free: false, testing: false });
  for (const more of [{ approval: "yes" }, { at_most_usd: "0.05" }, { at_most_usd: -1 }, { at_most_usd: null }]) assertEquals(readPlan({ ok: true, plan: { ...plan, ...more } }), null, JSON.stringify(more));
  assertEquals([costText(readPlan({ ok: true, plan })!), costText({ ...readPlan({ ok: true, plan })!, atMostUsd: 0, free: true })], ["Costs at most $0.05.", "Free: this was looked up before."]);
});

Deno.test("a source keeps its stored id and its own date; an approximate one is never shown as the date", () => {
  const t = { title: "Why lines stop", url: "https://plant.example/a", domain: "plant.example", excerpt: "x", published_on: "2026-12-20T00:00:00Z", evidence_id: "e1" };
  const r = readRun({ ok: true, topics: [t, { ...t, evidence_id: undefined, published_on: null, published_about: "3 weeks ago" }, { ...t, url: "javascript:alert(1)" }, { ...t, url: "http://plant.example/a" }, null], missing: [{ fact: "topic_sources", state: "could_not_look" }, {}] })!;
  assertEquals([r.sources.map((s) => [s.id, dateText(s)]), r.missing.length], [[["e1", "2026-12-20"], ["https://plant.example/a", "No date given (the search result says 3 weeks ago)"]], 1]);
  assertEquals(readRun({ ok: false, topics: [] }), null);
  assertStringIncludes(ideaFrom(r.sources[0]), "plant.example reports this (2026-12-20). Check it before quoting it"); assertFalse(ideaFrom(r.sources[1]).includes("3 weeks"));
  assert(isUuid("11111111-1111-4111-8111-111111111111")); assertFalse(isUuid("x"));
});

Deno.test("the only call that can spend carries the approval of the plan that was shown", async () => {
  const code = await Deno.readTextFile(new URL("../../src/lib/content/topicResearch.ts", import.meta.url)), ui = await Deno.readTextFile(new URL("../../src/components/content/TopicResearch.tsx", import.meta.url));
  assertEquals(code.match(/research_run/g)?.length, 1); assertStringIncludes(code, "approval: plan.approval");
  assertEquals(ui.match(/runTopic\(/g)?.length, 1); assertStringIncludes(ui, "onClick={() => approve(q, mine.plan!)}");
});
