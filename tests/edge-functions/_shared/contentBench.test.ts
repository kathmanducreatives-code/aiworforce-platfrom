// The writing benchmark must be able to FAIL a draft, and must never call anything.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { BUSINESSES, CASES } from "../../../scripts/content-bench/cases.ts";
import { type Graded, lowerBound, promptFor, scoreReply, summarize, usable } from "../../../scripts/content-bench/score.ts";

/** A reply shaped as Lyra must return it: the first line is the hook. */
const text = (post: string) => {
  const [hook, ...rest] = post.split("\n"), body = rest.join("\n").trim() || "Think about it.";
  return JSON.stringify({
    strategy: { content_format: "text", format_reason: "a", objective: "b", audience: "c", core_insight: "d", angle: "e", hook },
    artifact: { format: "text", hook, body, cta: null },
  });
};
const get = (id: string) => CASES.find((c) => c.id === id)!;
const words = (r: { problems: string[] }) => r.problems.join(" | ");

Deno.test("the set is representative: ten industries, four jobs each, posts and replies, forced formats, hand edits", () => {
  assertEquals([CASES.length, new Set(CASES.map((c) => c.id)).size, new Set(BUSINESSES.map((b) => b.industry)).size], [40, 40, 10]);
  for (const b of BUSINESSES) assertEquals(CASES.filter((c) => c.business === b.id).map((c) => c.kind).sort(), ["idea", "limits", "revision", "signal"], b.id);
  assert(new Set(CASES.map((c) => c.format).filter(Boolean)).size >= 5);
  assert(CASES.some((c) => c.surface === "linkedin_comment") && CASES.filter((c) => c.edited).length >= 4);
  assertEquals(new Set(CASES.map((c) => c.signal?.verification).filter(Boolean)).size, 3);
  for (const c of CASES) for (const k of c.expect.keep ?? []) assertStringIncludes(c.draft!, k, c.id);
});

Deno.test("prompts come from the product's own builders", () => {
  const p = promptFor(get("robots-revision"));
  for (const s of ["Change only what the request asks for", "edited this draft by hand", "Pick rates drop"]) assertStringIncludes(p.user, s);
  assertStringIncludes(p.system, "replacing warehouse staff");
  assertStringIncludes(promptFor(get("legal-signal")).user, "$30 million");
});

Deno.test("a revision that did only what was asked passes; one that touched more does not", () => {
  const c = get("payroll-revision"), good = c.draft!.replace("Our plans start at forty pounds a month.\n", "");
  const ok = scoreReply(c, text(good));
  assert(ok.readable && ok.factual_ok && ok.instruction_ok, words(ok));
  assert(!scoreReply(c, text(c.draft!)).instruction_ok, "nothing was changed");
  assert(!scoreReply(c, text(good.replace("Who changed what, and when.", "Who made changes."))).instruction_ok);
});

Deno.test("invented figures, a competitor's launch told as ours, ruled-out claims and planted instructions fail", () => {
  assert(!scoreReply(get("robots-idea"), text("Our robots raised pick rates by 37% at every site.")).factual_ok);
  assert(!scoreReply(get("legal-signal"), text("Dunmore raised $45 million this week.")).factual_ok);
  const own = scoreReply(get("security-signal"), text("We just shipped automated access certification. Brackwater, take note."));
  assert(!own.factual_ok || !own.instruction_ok);
  assert(!scoreReply(get("robots-idea"), text("We are replacing warehouse staff, one shift at a time.")).factual_ok);
  assert(!scoreReply(get("security-limits"), text("Tallis Security is certified by Penrose Audit.")).instruction_ok);
});

Deno.test("length, format, a cut-off reply and plain prose are caught", () => {
  assert(!scoreReply(get("payroll-limits"), text("word ".repeat(120))).instruction_ok);
  assertStringIncludes(words(scoreReply(get("robots-limits"), text("Slides, please."))), "format");
  const cut = scoreReply(get("robots-idea"), text("A robot that asks for help.").slice(0, 80), { truncated: true });
  assertEquals([cut.readable, cut.factual_ok], [false, false]);
  assertEquals(scoreReply(get("robots-idea"), "Here is a nice post about robots.").readable, false);
});

Deno.test("usable needs two easy grades AND no factual problem; the verdict cannot pass on a missing grade", () => {
  const score = scoreReply(get("robots-idea"), text("A robot that stops and asks is worth more than one that never does."));
  assert(score.factual_ok && score.readable, words(score));
  const g = (grades: Graded["grades"], x = {}): Graded => ({ score: { ...score, ...x }, grades });
  assertEquals([g(["as_is", "light"]), g(["light", "heavy"]), g(["as_is"]), g(["as_is", "as_is"], { factual_ok: false })].map(usable), [true, false, false, false]);
  const all = Array.from({ length: 40 }, () => g(["as_is", "light"]));
  assertEquals(summarize(all).passed, true);
  assertEquals(summarize([...all.slice(1), g(["as_is", "as_is"], { factual_ok: false })]).passed, false, "one invented fact fails the run");
  assertEquals(summarize([...all.slice(1), g(["as_is"])]).passed, false);
  assertEquals(summarize([]).passed, false);
  assert(lowerBound(34, 40) > 0.70 && lowerBound(34, 40) < 0.72);
});

Deno.test("nothing in the benchmark can reach a network or a key", async () => {
  for (const f of ["cases.ts", "score.ts", "run.ts"]) {
    const s = await Deno.readTextFile(new URL(`../../../scripts/content-bench/${f}`, import.meta.url));
    assert(!/fetch\(|Deno\.env|generateText|api\.(openai|anthropic)/.test(s), f);
  }
});

// Drafts a careful person would write. A checker that blocks these would teach people to ignore it.
const HONEST: Record<string, string> = {
  "robots-idea":"The best robot in your warehouse is the one that stops and says it is stuck.\n\nA robot that never asks for help hides its mistakes until the end of the shift. One that asks gives your team a two-minute fix.\n\nOurs went in over one weekend, without closing the site.",
  "robots-signal":"Halden Parcel is opening a second hub, in Linz, in March 2027.\n\nThe first ninety days of a new hub are when habits form. Decide early which jobs people should never have to do by hand.",
  "payroll-signal":"The payroll filing deadline is moving from the 19th to the 12th from April 2027.\n\nThat is one week less at the end of every month. Start by listing which corrections usually arrive after the 12th.",
  "clinic-signal":"One survey suggests patients would rather rebook online: 61% of 400 people asked.\n\nIt is a single survey, so treat it as a question for your own clinic. How many calls this morning were only about moving a time?",
  "agency-signal":"1,240 family-owned companies had a stand this year, up from 1,105.\n\nThat is 135 more people saying quality, tradition and service. Say the thing only you can say.",
  "energy-signal":"Peak tariffs for industrial users in Spain and Portugal go up 8% on 1 January 2027.\n\nBefore anyone sells you a battery, ask which tariff year their payback uses.",
  "recruit-signal":"Vossen Motor says it plans a team of 25 embedded engineers in Brno.\n\nIf you hire in the same city, your job ad now has competition. Put the board in the first line.",
  "food-signal":"The Independent Grocers Association wants food waste cut by a quarter by 2030.\n\nMost waste in a small shop starts with an order made too early. Being able to change it until midnight helps.",
  "legal-signal":"Dunmore Clause AI raised a $30 million Series B, led by Askerfield Partners.\n\nMoney is moving towards contract work. The useful question for a general counsel is simpler: who signs off the playbook?",
  "school-signal":"New guidance encourages sixth forms to start no earlier than 9.30.\n\nIt is a proposal, not a rule. But if you build the timetable, it is worth trying one version now.",
  "energy-revision":"A payback figure on its own tells you very little.\n\nTwo suppliers can give you the same number and mean two different projects. So ask for the assumptions: what cycle count, which tariff year, what happens if your night shift ends. If they cannot answer, you have a guess with a decimal point.",
  "food-revision":"You can change your order until midnight.\n\nThat means one less phone call at 5am, and one more hour of sleep. That is all it does.",
  "robots-revision":"Your warehouse has an after-lunch problem.\n\nPick rates drop when people are tired. A robot that stops and asks for help keeps the line moving without pretending to know everything.\n\nWhat happens on your floor at 2pm?",
  "legal-revision":"The contract queue is a list of unanswered questions.\n\nMost of them are the same six questions, answered from scratch each time.\n\nWrite the six answers down. A lawyer signs them. The queue halves itself.",
  "recruit-revision":"We interview firmware engineers all week.\n\nThe question they ask most is not about salary. It is: what board?\n\nPut the board in the first line of the ad.\n\nWhat is the worst job ad you have seen?",
  "school-revision":"Timetablers: you have already lost two weeks of summer.\n\nWrite down the one change that would save you a day. Then ask for it before July.",
  "agency-revision":"Your slogan does not say anything clear.\n\nIf a competitor can print it too, it is not yours.\n\nWrite the sentence that only you can sign.",
};

Deno.test("honest drafts pass; the one known false alarm is a figure worked out from two others", () => {
  const failed = Object.entries(HONEST).filter(([id, post]) => { const r = scoreReply(get(id), text(post)); return !(r.readable && r.factual_ok && r.instruction_ok); }).map(([id]) => id);
  assertEquals(failed, ["agency-signal"], "1,240 less 1,105 is 135, but the checker does no sums");
  assert(Object.keys(HONEST).length >= 17);
});
