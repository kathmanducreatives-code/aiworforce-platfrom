// W7/W8 frontend helpers: which UI actions are decisions, what the person is told, how learned
// suggestions read. Pure.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  cardFeedbackAllowed, decisionResultText, featureLine, learnedSentence, signalReviewDecision,
} from "../../src/lib/companyBrain/decisionEvents.ts";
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
  assert(decisionResultText({ recorded: true, features: { industry: "Logistics" } }).includes("suggested for your review first"));
  assert(decisionResultText({ recorded: false, reason: "unavailable" }).includes("not enabled"));
  assert(decisionResultText({ recorded: false, reason: "not_found" }).includes("not in your stored accounts"));
  assert(learnedSentence({ direction: "deprioritize", label: "software" }).includes("nobody is excluded"));
  assertEquals(formatValue("object", { feature: "industry_family", key: "software", direction: "deprioritize", label: "software" }),
    "Rank software lower (ordering only; nobody is added or removed)");
});
