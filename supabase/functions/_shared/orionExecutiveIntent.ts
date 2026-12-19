// PHASE O1 · EXECUTIVE INTENT PREDICATES. Pure and import-free, so ORION's
// router (orionIntelligence.ts) can use them without loading anything else.

/**
 * A question about the workspace's credits, balance or what work would cost.
 * Live (S12) it was read as a workspace summary and served the daily brief;
 * with the executive context on, ORION answers it from the CREDITS AND PRICING fact.
 */
export const CREDITS_QUESTION_RE =
  /\bcredits\b|\b(?:credit|account) balance\b|\bcredit (?:left|remaining|usage)\b|\bhow much (?:budget|money)\b|\bwhat (?:would|will|does|do)\b[^.?!]{0,80}\bcost\b|\bhow much (?:would|will|does|do)\b[^.?!]{0,80}\b(?:cost|spend)\b|\bhow much have we spent\b/i;
export function isCreditsQuestion(message: string): boolean {
  return CREDITS_QUESTION_RE.test(String(message ?? ""));
}

/**
 * An executive question — priorities, focus, goals, next steps. These need the
 * workspace's records even when they name no pipeline word (live, S1 retrieved none).
 */
export const EXECUTIVE_QUESTION_RE =
  /\b(?:focus|goals?|targets?|priorit(?:y|ies|i[sz]e)|this (?:week|month|quarter)|next steps?|what should (?:we|i)|where should (?:we|i)|go after|on track|progress)\b/i;
export function isExecutiveQuestion(message: string, task?: string | null): boolean {
  return task === "strategic_prioritization" || EXECUTIVE_QUESTION_RE.test(String(message ?? ""));
}
