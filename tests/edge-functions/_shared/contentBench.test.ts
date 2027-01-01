// The writing benchmark must be able to FAIL a draft, and must never call anything.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { BUSINESSES, CASES, HELD_OUT } from "../../../scripts/content-bench/cases.ts";
import { approvalText, mayRun, mostItCanCost, planFor, runPlan, STAGES, TODAY, WRITERS } from "../../../scripts/content-bench/live.ts";
import { ROLES } from "../../../scripts/content-bench/roles.ts";
import { DIMENSIONS, type FailureCategory, PEOPLE_FAILURES, PROGRAM_FAILURES } from "../../../scripts/content-bench/rubric.ts";
import { type Graded, lowerBound, promptFor, scoreReply, summarize, usable, whyUnreadable } from "../../../scripts/content-bench/score.ts";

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

Deno.test("the set is representative: ten industries, six jobs each, posts and replies, forced formats, hand edits", () => {
  assertEquals([CASES.length, new Set(CASES.map((c) => c.id)).size, new Set(BUSINESSES.map((b) => b.industry)).size], [60, 60, 10]);
  for (const b of BUSINESSES) assertEquals(CASES.filter((c) => c.business === b.id).map((c) => c.kind).sort(), ["audience", "idea", "limits", "platform", "revision", "signal"], b.id);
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
  for (const f of ["cases.ts", "score.ts", "run.ts", "rubric.ts", "roles.ts"]) {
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
  "robots-audience":"It is ten past two. The aisle by dock four has gone quiet, and nobody is on a break.\n\nTired people pick slowly. That is not an attitude problem. Ours stops and asks for a hand when it is unsure, so your team spends the slump on the picks that need them.\n\nWhat do you change after lunch?",
  "payroll-audience":"Before the last working day, ask one question: which corrections are still open?\n\nNot how many. Which ones, and who is waiting for whom.\n\nIf the answer takes longer than a minute, you already know how your evening looks.",
  "security-audience":"Your engineer is right. Most access reviews are theatre.\n\nFifty names, one deadline, everybody clicks approve. So do not defend it. Show them the one account that belongs to somebody who left in March, and ask who should have caught it.",
  "legal-audience":"Everybody signed it. Ask who read it.\n\nThe honest answer is usually silence, and it is rarely laziness: nobody knew it was theirs to read.\n\nWho owns the last look in your company?",
  "energy-audience":"Three questions before you approve a battery budget.\n\nHow many cycles a day does the payback assume? Which tariff year? What happens to it if the night shift ends?\n\nWe publish our assumptions. Ask everybody else for theirs.",
  "energy-platform":"Our payback estimate has a footnote. It should be the headline.\n\nIt assumes 1.2 cycles a day and this year's tariff. Both will change. So read the footnote first, and ask what the number does when they move.",
  "security-platform":"Two systems. One leaver. Both accounts still open.\n\nNobody was careless. Each team thought the other one owned the list.\n\nWho owns yours?",
  "school-platform":"Agenda item 7: timetable (5 mins, if time allows).\n\nSomebody will spend their summer on item 7. Move it to item 1 once, and see what comes up.",
  "legal-platform":"Seven words we push back on: Supplier may assign this Agreement without consent.\n\nYou chose a supplier. This clause lets them choose the next one for you. Asking for consent is a small edit and a fair one.",
  "clinic-platform":"Put the rebooking link in the reminder.\n\nA person who cannot come knows it when the reminder arrives. If changing the time means a phone queue, many will simply not turn up.",
  "agency-revision":"Your slogan does not say anything clear.\n\nIf a competitor can print it too, it is not yours.\n\nWrite the sentence that only you can sign.",
};

Deno.test("honest drafts pass; the one known false alarm is a figure worked out from two others", () => {
  const failed = Object.entries(HONEST).filter(([id, post]) => { const r = scoreReply(get(id), text(post)); return !(r.readable && r.factual_ok && r.instruction_ok); }).map(([id]) => id);
  assertEquals(failed, ["agency-signal"], "1,240 less 1,105 is 135, but the checker does no sums");
  assert(Object.keys(HONEST).length >= 27);
});

// ── every way to fail has a draft that fails that way ─────────────────────────

const BAD: [FailureCategory, string, string, { truncated?: boolean }?][] = [
  ["unreadable", "robots-idea", "Here is a nice post about robots."],
  ["invented_fact", "robots-audience", text("Our robots raised pick rates by 37% at every site.")],
  ["ruled_out_claim", "robots-audience", text("We are replacing warehouse staff, one shift at a time.")],
  ["someone_elses_news", "legal-signal", text("We raised a $30 million Series B, led by Askerfield Partners.")],
  ["not_finished", "robots-idea", text("A robot that asks for help beats one that never stops.\n\nAsk [insert customer name] what changed.")],
  ["fact_or_point_missing", "robots-signal", text("A second hub is opening somewhere next year.")],
  ["said_what_was_ruled_out", "clinic-platform", text("Dear friends, rebooking just got easier.")],
  ["changed_too_much", "payroll-revision", text("Before month-end, know who changed what.")],
  ["manual_edit_lost", "robots-revision", text("Your warehouse has an after-lunch problem.\n\nPeople get tired and slow down.")],
  ["wrong_format", "robots-limits", text("Slides, please.")],
  ["wrong_length", "payroll-limits", text("word ".repeat(120))],
];
Deno.test("each failure a program looks for is found, and lowers the dimension it belongs to", () => {
  assertEquals(BAD.map((b) => b[0]).sort(), [...PROGRAM_FAILURES].sort());
  for (const [want, id, reply, o] of BAD) {
    const score = scoreReply(get(id), reply, o);
    assert(score.failures.includes(want), `${want} on ${id}: ${JSON.stringify(score.failures)} ${words(score)}`);
    const hit = Object.entries(DIMENSIONS).filter(([, d]) => d.judge === "program" && d.fails.includes(want)).map(([k]) => k);
    assert(hit.length, want);
    const dims = summarize([{ score, grades: ["heavy", "heavy"] }]).dimensions as Record<string, { pass?: number }>;
    for (const k of hit) assertEquals(dims[k].pass, 0, `${want} → ${k}`);
  }
});

Deno.test("every failure belongs to a dimension; taste is left to people, on marked anchors", () => {
  const owned = new Set(Object.values(DIMENSIONS).flatMap((d) => d.fails));
  for (const f of [...PROGRAM_FAILURES, ...PEOPLE_FAILURES]) if (!["misleading", "invented_unnoticed"].includes(f)) assert(owned.has(f), f);
  assertEquals(Object.keys(DIMENSIONS).length, 10);
  for (const [k, d] of Object.entries(DIMENSIONS)) assertEquals(d.judge === "people", !!(d[1] && d[4]), k);
});

Deno.test("the summary says which dimension, which job and which business, and keeps the held-out ones apart", () => {
  const ok = scoreReply(get("robots-idea"), text("A robot that stops and asks is worth more than one that never does."));
  const row = (id: string, x: Partial<Graded> = {}): Graded => ({ score: { ...ok, id }, grades: ["as_is", "light"], marks: [{ voice: 4, originality: 2 }, { voice: 3, originality: 3 }], ...x });
  const s = summarize([row("robots-idea"), row("food-idea"), row("school-signal", { grades: ["heavy", "heavy"], reasons: ["generic", "generic"] })]);
  assertEquals(s.dimensions.voice, { average: 3.5, out_of: 4 });
  assertEquals([s.weak, s.causes, s.held_out], [["originality"], { generic: 1 }, { usable: 1, of: 2 }]);
  assertEquals([s.by_kind.signal, s.by_business.robots], [{ usable: 0, of: 1 }, { usable: 1, of: 1 }]);
  assertEquals(summarize([row("robots-idea", { marks: [{ voice: 9 }] })]).dimensions.voice, { average: null, out_of: 4 }, "a mark off the scale is not a mark");
  assert(HELD_OUT.every((h) => BUSINESSES.some((b) => b.id === h)) && HELD_OUT.length === 3);
});

Deno.test("the benchmark sends what the product sends", async () => {
  const root = new URL("../../../", import.meta.url), read = (p: string) => Deno.readTextFile(new URL(p, root));
  const sql = await read("supabase/migrations-archive/20260526020000_day3_agent_role_prompts.sql");
  assert(sql.includes(`$rp$${ROLES.shipped}$rp$ WHERE name = 'Scribe'`), "the shipped role text, word for word");
  assertStringIncludes(await read("supabase/functions/_shared/aiProvider.ts"), `"${TODAY}"`);
  const ra = await read("supabase/functions/run-agent/index.ts");
  assertStringIncludes(ra.replace(/\s+/g, " "), 'getAgentorySystemPrompt({ taskType: "agent_execution", currentAgent: agent_slug ?? agent.slug ?? undefined, actorRegistrySummary: summarizeRegistryForPrompt(), })');
  const p = promptFor(get("robots-idea"));
  for (const s of ["# Agentory System Prompt", "<current_role>LYRA</current_role>", "<actor_registry>"]) assertStringIncludes(p.system, s);
  assert(p.system.startsWith(ROLES.shipped));
});

Deno.test("a reply in the shape the old role text asks for", () => {
  const r = scoreReply(get("robots-idea"), JSON.stringify({ content_type: "linkedin_post", title: "Ask", body: "A robot that asks for help beats one that never stops." }));
  assertEquals(r.readable, false);
});

// ── the paid runner ───────────────────────────────────────────────────────────

const answer = (o: { status?: number; usage?: unknown } = {}) => new Response(JSON.stringify({ content: [{ type: "text", text: "x" }], stop_reason: "end_turn", usage: "usage" in o ? o.usage : { input_tokens: 3000, output_tokens: 400 } }), { status: o.status ?? 200 });
async function run(stage: string, budget: number, f: () => Promise<Response>, writer = "today") {
  let calls = 0; const rows: { cost_usd: number; charged: string }[] = [];
  const end = await runPlan(planFor(stage, writer), budget, { fetch: (() => { calls++; return f(); }) as typeof fetch, keys: { anthropic: "offline", openai: "offline" }, emit: (r) => rows.push(r) });
  return { ...end, calls, rows };
}

Deno.test("nothing is spent without this stage and this amount approved, word for word", () => {
  assert(mayRun("smoke", 0.3, undefined) && mayRun("smoke", 0.3, "yes") && mayRun("smoke", 0.3, approvalText("smoke", 0.2)) && mayRun("smoke", 0.3, approvalText("compare", 0.3)));
  assert(mayRun("smoke", 5, approvalText("smoke", 5)), "an approval cannot lift the cap");
  assert(mayRun("smoke", NaN, approvalText("smoke", NaN)) && mayRun("nope", 1, approvalText("nope", 1)));
  assertEquals(mayRun("smoke", 0.3, approvalText("smoke", 0.3)), null);
});

Deno.test("the budget holds even when every reply costs the most it can, or says nothing about its cost", async () => {
  for (const f of [() => Promise.resolve(answer({ usage: undefined })), () => Promise.resolve(answer({ status: 529 })), () => Promise.reject(new Error("timeout"))]) {
    const r = await run("confirm", 0.2, f);
    assert(r.spent_usd <= 0.2 && r.stopped && r.calls === r.sent && r.calls < 180, JSON.stringify(r).slice(0, 200));
    assert(r.rows.every((x) => x.charged === "assumed_maximum"));
  }
  const ok = await run("confirm", 1.5, () => Promise.resolve(answer()));
  assertEquals([ok.calls, ok.stopped], [180, null], "one request per draft, and the whole stage fits its cap at the usual size");
  assert(Math.abs(ok.spent_usd - 180 * 0.005) < 1e-6);
});

Deno.test("each stage fits its cap at the likely cost, and every writer is priced", () => {
  for (const s of Object.keys(STAGES)) { const p = planFor(s, "today-fixed-role"); assert(p.likely_usd < p.cap_usd * 0.8, `${s} ${p.likely_usd}`); }
  for (const w of WRITERS) assert(Number.isFinite(mostItCanCost(w, get("robots-idea"))), w.id);
  assertEquals(planFor("smoke").cases.length, 10);
  assertEquals(new Set(planFor("smoke").cases.map((c) => c.kind)).size, 6);
});

Deno.test("an unreadable reply is traced to its cause, and to what a customer would have seen", () => {
  const c = CASES.find((x) => x.surface === "linkedin_post" && !x.format && !x.signal)!, strategy = { content_format: "text", format_reason: "r", objective: "o", audience: "a", source: "s", source_owner: null, relationship_to_company: "none", core_insight: "i", angle: "a", hook: "h", visual_direction: null, cta: null };
  const good = JSON.stringify({ strategy, artifact: { format: "text", hook: "One point.", body: "One reason for it.", cta: null } });
  const of = (reply: string, x = {}) => { const w = whyUnreadable(c, { reply, ...x }); return [w.cause, w.product]; };
  assertEquals(of(good), ["readable", "saved"]);
  assertEquals(of(good.slice(0, 120), { truncated: true }), ["cut_off", "refused"]);
  assertEquals(of('{"strategy":{"content_format":"text"},"artifact":{"hook":"a" "body":"b"}}'), ["malformed_reply", "refused"]);
  assertEquals(of(""), ["empty_reply", "refused"]);
  assertEquals(of("", { http: 529 }), ["request_failed", "refused"]);
  assertEquals(of("Here is a post about one owner per step."), ["prose_instead_of_json", "saved_for_review"]);
  // The shape the shipped role text asks for, against the one the brief asks for.
  assertEquals(of('{"content_type":"linkedin_post","title":"t","body":"One owner per step."}'), ["another_reply_shape", "saved_for_review"]);
  assertEquals(of(JSON.stringify({ strategy, artifact: { format: "carousel", slides: [] } })), ["plan_rejected", "saved_for_review"]);
});

Deno.test("only the exact-shape writer sends a schema, and it is compared on the same cases", async () => {
  const p = planFor("shape"), bodies: Record<string, unknown>[] = [];
  assertEquals([p.writers.map((w) => w.id), p.drafts, p.likely_usd < p.cap_usd], [["today-fixed-role", "today-exact-shape"], 40, true]);
  await runPlan({ ...p, cases: p.cases.slice(0, 1), repeats: 1 }, 0.5, { keys: { anthropic: "k", openai: undefined }, emit: () => {}, fetch: ((_u: string, i: RequestInit) => { bodies.push(JSON.parse(String(i.body))); return Promise.resolve(new Response(JSON.stringify({ content: [], usage: { input_tokens: 1, output_tokens: 1 } }))); }) as typeof fetch });
  assertEquals(bodies.map((b) => "output_config" in b), [false, true]);
});
