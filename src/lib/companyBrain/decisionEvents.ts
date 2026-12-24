// W7/W8 (2026-12-24): pure helpers for recording decisions and showing what the Brain learned.
// The server reads every feature from storage; nothing here decides what is learned.

import type { LearnedSummary } from './memoryApi';

type SignalStatus = string;

/**
 * A LISA signal review → a decision about that signal, or null when the change says nothing:
 *   ignored            → rejected
 *   saved / actioned   → accepted
 *   new / reviewed     → no decision (opening or skimming is not a verdict)
 * Undoing a verdict ("ignored" → "new") records nothing new: the latest decision per record wins on
 * the server, and the next real verdict replaces it.
 */
export function signalReviewDecision(prev: SignalStatus | undefined, next: SignalStatus): 'accepted' | 'rejected' | null {
  const verdict = (s: SignalStatus | undefined) => s === 'ignored' ? 'rejected' : s === 'saved' || s === 'actioned' ? 'accepted' : null;
  const v = verdict(next);
  return v && v !== verdict(prev) ? v : null;
}

/** "Logistics · Columbus, OH · 120 employees · expansion" — what the server recorded, for a toast. */
export function featureLine(features: Record<string, unknown>): string {
  const parts = [features.industry, features.location,
    typeof features.employee_count === 'number' ? `${features.employee_count} employees` : null,
    typeof features.trigger === 'string' ? String(features.trigger).replace(/_/g, ' ') : null,
    features.persona].filter((x): x is string => typeof x === 'string' && !!x.trim());
  return parts.join(' · ');
}

/** One learned suggestion as a sentence. Always says it only orders. */
export function learnedSentence(l: Pick<LearnedSummary, 'direction' | 'label'>): string {
  return l.direction === 'prefer'
    ? `Rank ${l.label} higher — ordering only; nobody is added.`
    : `Rank ${l.label} lower — ordering only; nobody is excluded.`;
}

export const FEATURE_NAME: Record<string, string> = {
  industry_family: 'Industry', place: 'Place', size_band: 'Company size', trigger: 'Buying trigger', persona: 'Buyer role',
};

/**
 * ORION card feedback is offered only for a REAL company the server can find (a domain, not
 * synthetic test data), and only to someone whose role may teach the Brain (editors and up).
 */
export function cardFeedbackAllowed(c: { synthetic: boolean; domain: string | null }, canEditBrain: boolean): boolean {
  return canEditBrain && !c.synthetic && !!c.domain;
}

/** The toast after a recorded decision; the reason when nothing was recorded. */
export function decisionResultText(r: { recorded: true; features: Record<string, unknown> } | { recorded: false; reason: string }): string {
  if (r.recorded) {
    const line = featureLine(r.features);
    return line ? `Noted for learning: ${line}. Any pattern is suggested for your review first.` : 'Noted. This record has no stored details to learn from yet.';
  }
  const reason = (r as { reason?: string }).reason;
  return reason === 'unavailable' ? 'Learning from decisions is not enabled on this environment yet.'
    : reason === 'not_found' ? 'This company is not in your stored accounts, so there is nothing to learn from.'
    : reason === 'forbidden' ? 'Your role cannot teach the Company Brain.'
    : 'Could not record this. Nothing was changed.';
}
