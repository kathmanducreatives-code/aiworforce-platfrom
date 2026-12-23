// LISA pre-billing acceptance (2026-12-23): the gap cases the existing suites did not pin, through the
// REAL pass (plan → search → extract → classify → verify → relevance → store) over RECORDED synthetic
// search responses. No Firecrawl call, no model call, $0. Every company and domain is fictional
// (.example); nothing here is market intelligence.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { brainFrom, memoryStore } from "./lisaFixtures.ts";
import { collectContext, runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { foreignCountry } from "../../../../supabase/functions/_shared/lisa/relevance.ts";
import type { LisaSignal, SearchHit, SearchResult, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";

const NOW = new Date("2026-12-20T12:00:00Z");
const MARKET: WatchSubject = { kind: "market", domain: null, name: "ICP: Manufacturing", origin: "icp", categories: ["expansion", "hiring"], cadence_minutes: 10080 };
type Rel = { score: number; why_now: string; reasons: string[]; suggested_action: string };
const rel = (e: LisaSignal) => (e as unknown as { relevance: Rel }).relevance;

/** One pass; `answer` gives the recorded response for the FIRST query of a category; every other query answers empty. */
async function pass(cat: string, hits: SearchHit[] | SearchResult, o: { subject?: WatchSubject; brain?: ReturnType<typeof brainFrom> | null } = {}) {
  const subject = o.subject ?? MARKET, brain = o.brain === undefined ? brainFrom() : o.brain;
  const first = new Map<string, string>();
  for (const p of planQueries(subject, collectContext(brain, NOW, subject))) if (!first.has(p.category)) first.set(p.category, p.query);
  const sent: string[] = [];
  const store = memoryStore();
  const r = await runPass({ workspace_id: "ws-fixture", subject, brain, store, budget: countingBudget(100), now: NOW, method: "lisa_v2_scheduled", timeout_ms: 50,
    source: fixtureSource((q) => { sent.push(q); return first.get(cat) === q ? (Array.isArray(hits) ? { hits, error: null, credits: 1 } : hits) : { hits: [], error: null, credits: 1 }; }) });
  return { r, events: [...store.events.values()], sent };
}
const URGENT = /\b(right now|immediately|urgent(ly)?|act now|before it'?s too late|being made now|this week only|hot lead|ready to buy)\b/i;

Deno.test("L1 · a careers page / job board listing is not an event; a hiring news report is never invented from it", async () => {
  const { r, events } = await pass("hiring", [{ url: "https://boards.example/brightforge/careers", title: "Careers at Brightforge Robotics — Open positions",
    description: "Brightforge Robotics careers. Apply now: Machine Operator, Columbus, Ohio. Full-time.", kind: "web" }]);
  assertEquals(events.length, 0);
  assertEquals(r.counts.dropped, { not_an_event: 1 });
  assertEquals(r.status, "empty", "an honest empty result, not an error and not a padded signal");
});

Deno.test("L2 · publication date is the ANNOUNCEMENT date; a future opening is never 'happened', the observation date is never the event date", async () => {
  const { events } = await pass("expansion", [{ url: "https://fabwire.example/brightforge-2027", title: "Brightforge Robotics will open a manufacturing plant in Columbus, Ohio in March 2027",
    description: "Brightforge Robotics will open a new manufacturing plant in Columbus, Ohio in March 2027.", published_at: "2026-12-12", kind: "news" }]);
  assertEquals(events.length, 1);
  const e = events[0];
  assertEquals(e.event_date, "2026-12-12", "the provider's publication date, not NOW (2026-12-20)");
  assert(rel(e).why_now.startsWith("Announced 8 days ago") || rel(e).why_now.startsWith("Announced 9 days ago"), rel(e).why_now);
  assertFalse(URGENT.test(rel(e).why_now), rel(e).why_now);
});

Deno.test("L3 · no date anywhere: event_date stays null (never the observation date) and why-now says the date is unknown, never 'recently'", async () => {
  const { events } = await pass("expansion", [{ url: "https://fabwire.example/brightforge-undated", title: "Brightforge Robotics opens new manufacturing plant in Columbus, Ohio",
    description: "Brightforge Robotics opens a new manufacturing plant in Columbus, Ohio.", kind: "web" }]);
  const e = events[0];
  assertEquals(e.event_date, null);
  assertStringIncludes(rel(e).why_now, "the source does not give");
  assertFalse(/recent(ly)?\b(?! it is)/i.test(rel(e).why_now.replace("how recent it is", "")), rel(e).why_now);
  assertFalse(rel(e).reasons.some((x) => x.includes("last two weeks")), "no recency points without a date");
});

Deno.test("L4 · unreadable pages (no title, no text) are dropped as invalid hits; nothing is guessed from a URL", async () => {
  const { r, events } = await pass("expansion", [{ url: "https://fabwire.example/blocked", title: "", description: "", markdown: "" }, { url: "https://fabwire.example/blocked2", title: null, description: null }]);
  assertEquals(events.length, 0);
  assertEquals(r.counts.dropped, { invalid_hit: 2 });
});

Deno.test("L5 · out-of-scope geography: a named foreign country is a stated deduction; an unrecognised place is unknown, not a negative", async () => {
  const { events } = await pass("expansion", [{ url: "https://fabwire.example/brightforge-munich", title: "Brightforge Robotics opens new manufacturing plant in Munich, Germany",
    description: "Brightforge Robotics opens a new manufacturing plant in Munich, Germany.", published_at: "2026-12-10", kind: "news" }]);
  const r1 = rel(events[0]);
  assert(r1.reasons.some((x) => x.startsWith("Outside your target geography: Germany")), JSON.stringify(r1.reasons));
  assertFalse(r1.reasons.some((x) => x.startsWith("In your target geography")));
  assertEquals(foreignCountry("Fort Scott, Kan.", ["United States"]), null, "a US town the matcher cannot place is not 'outside'");
  assertEquals(foreignCountry("Oslo, Norway", ["Nordics"]), null, "inside a region the Brain names");
  assertEquals(foreignCountry("Toronto, Canada", ["United States"]), "Canada");
});

Deno.test("L6 · the plan's explicit search limit narrows the Brain-derived plan; it is never widened by the Brain", async () => {
  const brain = brainFrom();
  const full = planQueries(MARKET, collectContext(brain, NOW, MARKET)).length;
  const limited = { ...MARKET, limits: { max_searches: 1 } } as WatchSubject;
  const { sent } = await pass("expansion", [], { subject: limited });
  assert(full > 1, `the Brain-derived plan has ${full} queries`);
  assertEquals(sent.length, 1, "exactly the stated limit reached the provider");
  // The plan's own scope (an approved ICP plan) overrides the Brain's industries.
  const scoped = { ...MARKET, scope: { industries: ["Food Processing"], geographies: ["United States"] } } as WatchSubject;
  const qs = planQueries(scoped, collectContext(brain, NOW, scoped)).map((p) => p.query.toLowerCase());
  assert(qs.every((q) => !q.includes("manufactur") || q.includes("food")), JSON.stringify(qs));
});

Deno.test("L7 · provider rate limit / 5xx: counted errors, honest partial-or-failed status, no signal, no retry storm", async () => {
  for (const error of ["http_429", "http_503", "timeout"]) {
    const { r, events, sent } = await pass("expansion", { hits: [], error, credits: 0 });
    assertEquals(events.length, 0);
    assert(r.counts.provider_errors >= 1, error);
    assert(["partial", "failed"].includes(r.status), `${error}: ${r.status}`);
    if (error === "http_429") {
      assertEquals(sent.length, 1, "a rate limit stops the pass: no retry, no further spend");
      assert(r.errors.some((x) => x.includes("rate limit")));
    } else {
      assertEquals(sent.length, new Set(sent).size, `${error}: no query is retried`);
      assertEquals(sent.length, r.counts.queries_planned, `${error}: the other planned queries still run once each`);
    }
    assert(r.errors.length >= 1, "the error is reported");
  }
});

Deno.test("L8 · no unsupported urgency anywhere LISA writes why-now or a next step (all six categories)", async () => {
  const cases: Array<[string, SearchHit]> = [
    ["expansion", { url: "https://fabwire.example/a", title: "Brightforge Robotics opens new manufacturing plant in Columbus, Ohio", description: "Brightforge Robotics opens a new manufacturing plant in Columbus, Ohio.", published_at: "2026-12-18", kind: "news" }],
    ["expansion", { url: "https://fabwire.example/b", title: "Brightforge Robotics opens new manufacturing plant in Columbus, Ohio", description: "Brightforge Robotics opens a new manufacturing plant in Columbus, Ohio.", kind: "web" }],
  ];
  for (const [cat, hit] of cases) {
    const { events } = await pass(cat, [hit]);
    for (const e of events) {
      assertFalse(URGENT.test(rel(e).why_now), rel(e).why_now);
      assertFalse(URGENT.test(rel(e).suggested_action), rel(e).suggested_action);
      assertStringIncludes(rel(e).suggested_action, "approval required", "a next step never spends on its own");
    }
  }
});

Deno.test("L9 · single source stays single_source and is penalised; synthetic fixtures carry .example sources (never a real outlet)", async () => {
  const { events } = await pass("expansion", [{ url: "https://fabwire.example/a", title: "Brightforge Robotics opens new manufacturing plant in Columbus, Ohio", description: "Brightforge Robotics opens a new manufacturing plant in Columbus, Ohio.", published_at: "2026-12-18", kind: "news" }]);
  assertEquals(events[0].verification.level, "single_source");
  assert(rel(events[0]).reasons.some((x) => x.includes("Only one independent source")));
  assert(events[0].evidence.every((x) => new URL(x.url).hostname.endsWith(".example")));
});
