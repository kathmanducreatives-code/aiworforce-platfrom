// WHAT TO LOOK UP, WHAT TO WRITE, WHOM TO ANSWER. Invented companies and pages; nothing is fetched.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type BrainForContent, type ContentInputs, fromBrain } from "../../../supabase/functions/_shared/contentIntel/inputs.ts";
import { contentOpportunities, fromResearch, researchQuestions } from "../../../supabase/functions/_shared/contentIntel/opportunities.ts";
import { lyraRequest } from "../../../supabase/functions/_shared/research/agents.ts";
import { requestProblem, type ResearchResult } from "../../../supabase/functions/_shared/research/contract.ts";

const NOW = new Date("2027-01-01T12:00:00Z");
const brain = (x: Partial<BrainForContent> = {}): BrainForContent => ({
  ...fromBrain(null), fingerprint: "fp", company: "Tarnwick", audiences: ["plant managers"], industries: ["food manufacturing"],
  problems: ["night shift handover errors", "unplanned conveyor downtime"], offers: ["shift handover software"], our_points: ["Handover errors stop when each has an owner"],
  competitors: ["Ovelia"], exclusions: ["tobacco"], goals: [{ text: "Win 40 plants with conveyor downtime trouble by June", about_content: false }], ...x,
});
const bakery = brain({ company: "Crumbwell", audiences: ["cafe owners"], industries: ["hospitality"], problems: ["unsold pastry waste"], offers: ["bake-at-home dough"], our_points: ["Order by weekday, not by week"], goals: [], competitors: [] });
const inputs = (b = brain(), x: Partial<ContentInputs> = {}): ContentInputs => ({ now: NOW, items: [], left_out: [], brain: b, segments: [], priorities: [], recent: [], dismissed: [], collecting_since: "2026-09-01", ...x });
const T = (title: string, excerpt: string, domain = "foodplant.example", published_on: string | null = "2026-12-29") => ({ title, excerpt, url: `https://${domain}/${title.length}`, domain, published_on });
const result = (topics: ReturnType<typeof T>[], missing: ResearchResult["missing"] = []): ResearchResult => ({ contract: "shared-research-3", request_id: "lyra:content_evidence:x", workspace_id: "w", agent: "lyra", objective: "content_evidence", stop: "answered", answered: [], missing, identity: null, record: null, customer_type: null, fit: "unknown", events: [], topics, interest: [], used: [], spent_usd: 0, held_usd: 0, evidence: [], left_out: {} });
const HANDOVER = T("Night shift handover errors cause most food plant stops", "A survey of plants says handover errors at night are the main reason lines stop.");

Deno.test("what is looked up comes from the Company Brain, and differs from company to company", () => {
  const a = researchQuestions(brain()), b = researchQuestions(bakery);
  assertEquals(a.map((q) => q.ask.terms), [["unplanned conveyor downtime", "food manufacturing"], ["night shift handover errors", "food manufacturing"]], "the one that serves a goal first; the offer repeats a problem");
  assertEquals(b.map((q) => q.ask.terms[0]), ["unsold pastry waste", "bake-at-home dough"]);
  assertEquals(researchQuestions(fromBrain(null)), [], "without a Brain there is nothing to ask");
});

Deno.test("names, goals, numbers and excluded subjects never reach a search", () => {
  const q = researchQuestions(brain({ problems: ["switching from Ovelia", "Tarnwick onboarding", "tobacco line waste", "mail jo@plant.example", "recover 250000 in losses", "slow allergen changeovers"], offers: [] }));
  assertEquals(q.map((x) => x.ask.terms), [["slow allergen changeovers", "food manufacturing"]]);
  const sent = JSON.stringify(researchQuestions(brain()).map((x) => x.ask));
  assertFalse(/40 plants|June|Tarnwick|Ovelia/.test(sent));
  assertStringIncludes(researchQuestions(brain())[0].serves!, "40 plants");
});

Deno.test("every question is one the shared research service accepts as it is", () => {
  for (const q of [...researchQuestions(brain(), "DE"), ...researchQuestions(bakery)]) {
    const r = lyraRequest(q.ask.terms, { workspace_id: "11111111-1111-4111-8111-111111111111", brain: null, now: NOW, limits: { usd: 0.05, seconds: 60, steps: 12 }, allowed: [] }, q.ask.geo);
    assertEquals(requestProblem(r), null);
  }
});

Deno.test("a page from research is one source with its own date, never ours and never LinkedIn", () => {
  const r = fromResearch(result([HANDOVER, T("Ovelia launches a handover app for food plants", "Ovelia says its new app is out.", "ovelia.example"), T("Somebody's post about handover", "Long enough text about handover at night in plants", "www.linkedin.com"), T("Undated", "A long enough piece about conveyor downtime in plants", "b.example", null)]), brain());
  assertEquals(r.items.map((i) => [i.support, i.who.role, i.signal_id, i.date]), [["single_source", "publisher", null, "2026-12-29"], ["single_source", "competitor", null, "2026-12-29"], ["single_source", "publisher", null, null]]);
  assertEquals(r.left_out.map((x) => x.why), ["LinkedIn is not read"]);
});

Deno.test("the same page matters to one company and not to another, and the reason is given", () => {
  const a = contentOpportunities(inputs(), [], [result([HANDOVER])]), b = contentOpportunities(inputs(bakery), [], [result([HANDOVER])]);
  assertEquals([a.write.length, b.write.length], [1, 0]);
  const o = a.write[0];
  assertStringIncludes(o.why_us[0].says, "night shift handover errors");
  assertEquals(o.signals, ["buyer problem", "your offer", "your viewpoint", "industry news"]);
  assert(o.start.source === "idea" && o.start.idea.startsWith("foodplant.example reports"), "it is not called a post that the person shared");
  assertEquals([o.confirmed.length, o.confidence], [0, "low"], "one unconfirmed source is never high confidence");
  assertStringIncludes(o.unsure.join(" "), "one source");
  assertStringIncludes(b.not_offered[0].why, "nothing connects it");
});

Deno.test("posts to write and posts to answer stay two lists", () => {
  const post = (text: string, role: string | null = "Plant manager") => ({ text, url: "https://www.linkedin.com/posts/x", author: null, role, posted_at: "2026-12-30", replies: [] });
  const r = contentOpportunities(inputs(), [
    { id: "ask", post: post("We keep finding night shift handover errors after the weekend. Who owns an open fault at your plant?") },
    { id: "ad", post: post("Night shift handover errors? Book a demo and see our handover tool today.") },
    { id: "off", post: post("My favourite hiking routes this winter, with photos.") },
  ] as never, [result([HANDOVER])]);
  assertEquals([r.write.map((o) => o.kind), r.answer.map((a) => a.post_id), r.posts_not_worth_answering.map((a) => a.post_id).sort()], [["publish"], ["ask"], ["ad", "off"]]);
  assert(r.answer[0].reasons.length >= 3 && r.posts_not_worth_answering.find((a) => a.post_id === "ad")!.stops.length);
});

Deno.test("a page LISA already has is not counted twice, and gaps in the research are said", () => {
  const own = { id: "s", origin: "public_web" as const, signal_id: "s", url: HANDOVER.url, host: HANDOVER.domain, date: "2026-12-29", text: HANDOVER.title, who: { name: null, role: "publisher" as const }, support: "corroborated" as const, independent_sources: 2 };
  const r = contentOpportunities(inputs(brain(), { items: [own] }), [], [result([HANDOVER], [{ fact: "search_interest", state: "not_looked", why: "switched_off" }])]);
  assertEquals([r.write[0].sources.length, r.write[0].start.source, r.write[0].confidence], [1, "signal", "high"]);
  assertStringIncludes(r.unsure.join(" "), "search interest (not looked)");
  assertStringIncludes(r.unsure[0], "LinkedIn itself is not read");
});

Deno.test("a quiet week offers nothing", () => {
  const r = contentOpportunities(inputs(), []);
  assertEquals([r.write, r.answer], [[], []]);
});

Deno.test("research with a stored id keeps it, and an approximate date is said beside the ideas, never used as one", () => {
  const id = "a".repeat(64), t = { ...HANDOVER, published_on: null, published_about: "about three weeks ago", evidence_id: id }, r = fromResearch(result([t]), brain());
  assertEquals([r.items[0].id, r.items[0].date], [`research_evidence:${id}`, null]);
  assertEquals(fromResearch(result([HANDOVER]), brain()).items[0].id, `research:${HANDOVER.url}`, "an older result still works");
  const o = contentOpportunities(inputs(), [], [result([t])]); assertStringIncludes(o.unsure.join(" "), "shows no date of its own. The search result says about three weeks ago"); assertFalse(JSON.stringify(o.write).includes("2026-12"));
});
