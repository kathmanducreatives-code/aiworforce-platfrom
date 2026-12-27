// W7/W8 frontend helpers: which UI actions are decisions, what the person is told, how learned
// suggestions read. Pure.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  basisLabel, cardFeedbackAllowed, decisionResultText, evidenceLine, featureLine, learnedSentence, MAX_CHIPS, NOTE_MAX, REASON_CHIPS, reasonLabel, verdictKey,
  signalReviewDecision, toggleChip,
} from "../../src/lib/companyBrain/decisionEvents.ts";
import { FEEDBACK_REASONS, MAX_REASONS, reasonFitsOutcome } from "../../supabase/functions/_shared/brainStrategy/decisionLearning.ts";
import { NOTE_MAX as SERVER_NOTE_MAX } from "../../supabase/functions/_shared/brainMemoryRequest.ts";
import { formatValue } from "../../src/lib/companyBrain/memoryView.ts";

Deno.test("signal reviews: only a verdict is a decision; repeating it is not a second one", () => {
  assertEquals(signalReviewDecision(undefined, "ignored"), "rejected");
  assertEquals(signalReviewDecision("new", "saved"), "accepted");
  assertEquals(signalReviewDecision("saved", "actioned"), null, "same verdict");
  assertEquals(signalReviewDecision("ignored", "saved"), "accepted", "a changed mind is recorded");
  assertEquals(signalReviewDecision("new", "reviewed"), null, "skimming is not a verdict");
  assertEquals(signalReviewDecision("ignored", "new"), null);
});

Deno.test("ORION feedback: real companies only, editors only", () => {
  assert(cardFeedbackAllowed({ synthetic: false, domain: "acme.com" }, true));
  assertEquals(cardFeedbackAllowed({ synthetic: true, domain: "acme.com" }, true), false);
  assertEquals(cardFeedbackAllowed({ synthetic: false, domain: null }, true), false);
  assertEquals(cardFeedbackAllowed({ synthetic: false, domain: "acme.com" }, false), false);
});

Deno.test("messages say what was recorded and that nothing applies without review", () => {
  assertEquals(featureLine({ industry: "Logistics", location: "Columbus, OH", employee_count: 120, trigger: "product_launch" }),
    "Logistics · Columbus, OH · 120 employees · product launch");
  assert(decisionResultText({ recorded: true, features: { industry: "Logistics" } }, "accepted").includes("suggested for your review first"));
  assert(decisionResultText({ recorded: false, reason: "unavailable" }, "rejected").includes("not enabled"));
  assert(decisionResultText({ recorded: false, reason: "not_found" }, "rejected").includes("not in your stored accounts"));
  assert(learnedSentence({ direction: "deprioritize", label: "software" }).includes("nobody is excluded"));
  assertEquals(formatValue("object", { feature: "industry_family", key: "software", direction: "deprioritize", label: "software" }),
    "Rank software lower (ordering only; nobody is added or removed)");
});

Deno.test("F1 chips: the UI offers only reasons the server accepts for that verdict, with the same labels", () => {
  for (const outcome of ["accepted", "rejected"] as const) {
    for (const c of REASON_CHIPS[outcome]) {
      assert(reasonFitsOutcome(c.reason, outcome), `${c.reason} on ${outcome}`);
      const server = (FEEDBACK_REASONS as Record<string, { label: string }>)[c.reason];
      if (server) assertEquals(c.label, server.label, c.reason);
    }
  }
  assertEquals(MAX_CHIPS, MAX_REASONS); assertEquals(NOTE_MAX, SERVER_NOTE_MAX);
  // Every feature reason the server knows is offered somewhere (except the generic size/trigger answers).
  const offered = new Set([...REASON_CHIPS.accepted, ...REASON_CHIPS.rejected].map((c) => c.reason));
  for (const k of Object.keys(FEEDBACK_REASONS)) if (!["wrong_size", "wrong_trigger", "stale_trigger"].includes(k)) assert(offered.has(k), k);
});

Deno.test("F1 chips: optional, at most four, and 'Something else' stands alone", () => {
  let s: string[] = [];
  for (const r of ["too_small", "wrong_location", "not_now", "wrong_buyer", "no_trigger"]) s = toggleChip(s, r);
  assertEquals(s, ["too_small", "wrong_location", "not_now", "wrong_buyer"]);
  assertEquals(toggleChip(s, "too_small"), ["wrong_location", "not_now", "wrong_buyer"]);
  assertEquals(toggleChip(s, "other"), ["other"]);
  assertEquals(toggleChip(["other"], "too_small"), ["too_small"]);
  assertEquals(reasonLabel("poor_product_fit"), "Poor fit for our product");
});

Deno.test("F1 learning panel: suggestions say what they rest on; the evidence line is honest", () => {
  assertEquals(basisLabel("stated"), "You told us");
  assertEquals(basisLabel("inferred"), "We noticed");
  assertEquals(evidenceLine({ explained: 3, unexplained: 6, explanations: { too_small: 3 }, baseline_rejection_rate: 0.55, feedback_available: true }),
    "3 decisions had a reason (too small ×3); 6 had none.");
  assert(evidenceLine({ explained: 0, unexplained: 10, explanations: {}, baseline_rejection_rate: 0.9, feedback_available: false })
    .includes("you rejected 90% of recent unexplained decisions, so no single kind of company stands out"));
  assert(evidenceLine({ explained: 0, unexplained: 1, explanations: {}, baseline_rejection_rate: 1, feedback_available: false }).endsWith("Reasons are not enabled on this environment yet."));
});

Deno.test("reject → accept → reject is three decisions; a double-click or a retry is one", () => {
  let n = 0;
  const key = () => `k${++n}`;
  const a = verdictKey(null, "rejected", key), again = verdictKey(a, "rejected", key);
  const b = verdictKey(again, "accepted", key), c = verdictKey(b, "rejected", key);
  assertEquals([a.key, again.key, b.key, c.key], ["k1", "k1", "k2", "k3"]);
});

Deno.test("'Not a fit' says the company is out until someone says 'Good fit'; 'Good fit' does not", () => {
  const out = "won't be recommended again until someone marks it \"Good fit\"";
  assert(decisionResultText({ recorded: true, features: { industry: "Logistics" } }, "rejected").includes(out));
  assert(decisionResultText({ recorded: true, features: {} }, "rejected").includes(out), "also with nothing stored to learn from");
  assertEquals(decisionResultText({ recorded: true, features: { industry: "Logistics" } }, "accepted").includes("recommended"), false);
  assertEquals(decisionResultText({ recorded: false, reason: "error" }, "rejected").includes(out), false, "nothing recorded, nothing promised");
});
