import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type ContentDecision, describeResults, learnFromContent } from "../../../supabase/functions/_shared/contentIntel/learning.ts";
import { proposalError } from "../../../supabase/functions/_shared/brainMemoryModel.ts";

const NOW = new Date("2026-12-28T12:00:00Z"), long = "word ".repeat(100).trim() + ".", short = "word ".repeat(50).trim() + ".";
const d = (n: number, x: Partial<ContentDecision> = {}): ContentDecision => ({ item_id: `i${n}`, outcome: "approved", decided_at: `2026-12-${String(10 + n).padStart(2, "0")}T10:00:00Z`, decided_by: n % 2 ? "u1" : "u2", format: "text", lyra_text: long, final_text: long, ...x });
const many = (n: number, x: Partial<ContentDecision> = {}, from = 0) => Array.from({ length: n }, (_, i) => d(i + from, x));
const learn = (xs: ContentDecision[], o = {}) => learnFromContent(xs, { now: NOW, ...o });

Deno.test("one edit, one approval or one bad afternoon teaches nothing", () => {
  assertEquals(learn([d(1, { final_text: short })]).proposals, []);
  assertEquals(learn(many(12)).proposals, [], "twelve approvals are twelve approvals");
  const oneDay = many(6, { final_text: short, decided_at: "2026-12-12T10:00:00Z" });
  assertEquals([learn(oneDay).proposals.length, learn(oneDay).held[0].why], [0, "all on one day"]);
  assertEquals(learn(many(3, { final_text: short })).proposals, [], "three is under the Brain's own threshold");
});

Deno.test("a pattern across drafts becomes a suggestion marked as our inference, in the shape the Brain accepts", () => {
  const [p] = learn(many(5, { final_text: short })).proposals;
  assertEquals([p.kind, p.category, p.fact_key, p.value, p.source_type, p.confidence], ["preference", "content", "content.length", "Keep LinkedIn posts to about 50 words", "model_inference", "medium"]);
  assertStringIncludes(p.rationale, "you have not said this yourself");
  assertEquals([proposalError(p, "lyra"), p.evidence.length], [null, 5]);
});

Deno.test("drafts people left alone count against the pattern", () => {
  const mixed = learn([...many(5, { final_text: short }), ...many(4, {}, 5)]);
  assertEquals([mixed.proposals.length, mixed.questions.length], [0, 1]);
  assertStringIncludes(mixed.questions[0].question, "5 of 9");
  assertEquals(learn([...many(4, { final_text: short }), ...many(9, {}, 4)]).questions, []);
});

Deno.test("what people say outranks what we notice, and needs three of them", () => {
  assertEquals(learn(many(2, { outcome: "rejected", reasons: ["too_salesy"] })).proposals, []);
  const [p] = learn(many(3, { outcome: "rejected", reasons: ["too_salesy"] })).proposals;
  assertEquals([p.fact_key, p.confidence, p.source_type], ["content.selling", "high", "agent_suggestion"]);
  assertStringIncludes(p.rationale, "You told us");
  const both = learn(many(5, { final_text: short, reasons: ["too_long"] })).proposals.filter((x) => x.fact_key === "content.length");
  assertEquals([both.length, both[0].confidence], [1, "high"]);
});

Deno.test("reasons about one draft are never a preference; a topic must be the same one each time", () => {
  assertEquals(learn(many(9, { outcome: "rejected", reasons: ["not_true", "bad_timing", "already_said"] })).proposals, []);
  const topics = ["tax", "football", "weather"].map((topic, i) => d(i, { outcome: "dismissed", reasons: ["wrong_topic"], topic }));
  assertEquals(learn(topics).proposals, []);
  assertEquals(learn(topics.map((t) => ({ ...t, topic: "Tax" }))).proposals.map((p) => [p.fact_key, p.value]), [["content.topic.tax", "Do not suggest posts about tax"]]);
});

Deno.test("disagreement and unexplained refusals are asked, not decided", () => {
  const r = learn([...many(3, { reasons: ["too_formal"], outcome: "rejected" }), ...many(3, { reasons: ["too_casual"], outcome: "rejected" }, 3)]);
  assertEquals([r.proposals.length, r.questions.length > 0], [0, true]);
  const f = learn([...many(4, { outcome: "rejected", format: "meme" }), ...many(6, {}, 4)]);
  assertEquals([f.proposals.length, f.questions[0].key], [0, "format.meme"]);
});

Deno.test("already known, turned down before, or changed one's mind: nothing new", () => {
  const xs = many(5, { final_text: short }), [p] = learn(xs).proposals;
  assertEquals(learn(xs, { known: [{ fact_key: "content.length", value: "Up to 200 words" }] }).proposals, []);
  assertEquals(learn(xs, { rejected_dedupe_keys: new Set([p.dedupe_key!]) }).proposals, []);
  assertEquals(learn([...xs, ...xs.map((x) => ({ ...x, final_text: long, decided_at: "2026-12-27T10:00:00Z" }))]).proposals, []);
  assertEquals(learn(many(5, { final_text: short }).map((x) => ({ ...x, decided_at: "2026-01-02T10:00:00Z" }))).observations, [], "too long ago");
});

Deno.test("an approved preference people now go against is flagged for a person, never removed", () => {
  const r = learn(many(6, { lyra_text: "No question here.", final_text: "What do you think?" }), { known: [{ fact_key: "content.closing_question", value: "Do not end posts with a question", learned: true }] });
  assertEquals([r.review.length, r.proposals.length], [1, 0]);
});

Deno.test("hashtags, emoji and closing questions are seen; a missing text teaches nothing", () => {
  const r = learn(many(5, { lyra_text: "Good news 🎉\n\nWho owns yours?\n#audit", final_text: "Good news\n\nWe do." }));
  assertEquals(r.proposals.map((p) => p.fact_key).sort(), ["content.closing_question", "content.emoji", "content.hashtags"]);
  assertEquals(learn(many(6, { lyra_text: null, final_text: short })).proposals, []);
});

Deno.test("results: only one's own, consented, finished posts; enough of them; and no claim about cause", () => {
  const post = (n: number, x = {}) => ({ url: `https://x.example/${n}`, own_account: true, consented: true, published_at: "2026-12-01T00:00:00Z", impressions: 100 + n, text: n % 2 ? "Point. Agree?" : "Point.", ...x });
  const p = Array.from({ length: 14 }, (_, n) => post(n));
  assertStringIncludes(describeResults(p, NOW).says[0], "does not show the cause");
  for (const x of [{ own_account: false }, { consented: false }, { impressions: null }, { published_at: "2026-12-27T00:00:00Z" }]) assertEquals(describeResults(p.map((q) => ({ ...q, ...x })), NOW).says, []);
  assertStringIncludes(describeResults(p.slice(0, 11), NOW).why_not!, "At least 12");
  assert(!("proposals" in describeResults(p, NOW)));
});
