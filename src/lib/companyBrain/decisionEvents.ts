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

export type Verdict = 'accepted' | 'rejected';

/**
 * The request key for a click on a verdict. The same verdict again (a double-click, a retry) keeps its
 * key and stays one decision; a CHANGED verdict gets a new one, so reject → accept → reject records
 * three decisions and the last click stands.
 */
export function verdictKey(last: { outcome: Verdict; key: string } | null, outcome: Verdict, newKey: () => string): { outcome: Verdict; key: string } {
  return last?.outcome === outcome ? last : { outcome, key: newKey() };
}

/** The toast after a recorded decision; the reason when nothing was recorded. */
export function decisionResultText(r: { recorded: true; features: Record<string, unknown> } | { recorded: false; reason: string }, outcome: Verdict): string {
  if (r.recorded) {
    const line = featureLine(r.features);
    if (outcome === 'rejected') {
      return `This company won't be recommended again until someone marks it "Good fit".${line ? ` Noted for learning: ${line}. Any pattern is suggested for your review first.` : ''}`;
    }
    return line ? `Noted for learning: ${line}. Any pattern is suggested for your review first.` : 'Noted. This record has no stored details to learn from yet.';
  }
  const reason = (r as { reason?: string }).reason;
  return reason === 'unavailable' ? 'Learning from decisions is not enabled on this environment yet.'
    : reason === 'not_found' ? 'This company is not in your stored accounts, so there is nothing to learn from.'
    : reason === 'forbidden' ? 'Your role cannot teach the Company Brain.'
    : 'Could not record this. Nothing was changed.';
}

// ───────────────────────────────────────── F1: optional reasons ────
// Mirrors FEEDBACK_REASONS (supabase/functions/_shared/brainStrategy/decisionLearning.ts); a test keeps
// the two in step. Every chip is optional: a decision without a reason still counts, as unexplained.
export const REASON_CHIPS: Record<'accepted' | 'rejected', Array<{ reason: string; label: string }>> = {
  rejected: [
    { reason: 'wrong_industry', label: 'Wrong industry' }, { reason: 'wrong_location', label: 'Wrong location' },
    { reason: 'too_small', label: 'Too small' }, { reason: 'too_large', label: 'Too large' },
    { reason: 'no_trigger', label: 'No reason to buy now' }, { reason: 'poor_product_fit', label: 'Poor fit for our product' },
    { reason: 'wrong_buyer', label: 'Wrong buyer' }, { reason: 'not_now', label: 'Not now' },
    { reason: 'already_customer', label: 'Already a customer' }, { reason: 'bad_data', label: 'Wrong or outdated details' },
    { reason: 'other', label: 'Something else' },
  ],
  accepted: [
    { reason: 'right_industry', label: 'Right industry' }, { reason: 'right_location', label: 'Right location' },
    { reason: 'right_size', label: 'Right size' }, { reason: 'strong_trigger', label: 'Strong buying trigger' },
    { reason: 'strong_product_fit', label: 'Strong fit for our product' }, { reason: 'right_buyer', label: 'Right buyer' },
    { reason: 'other', label: 'Something else' },
  ],
};
export const MAX_CHIPS = 4;
export const NOTE_MAX = 280;

const ALL_LABELS: Record<string, string> = Object.fromEntries([...REASON_CHIPS.rejected, ...REASON_CHIPS.accepted].map((c) => [c.reason, c.label]));
export const reasonLabel = (r: string): string => ALL_LABELS[r] ?? r.replace(/_/g, ' ');

/** Toggle a chip, never more than MAX_CHIPS, and "Something else" stands alone. */
export function toggleChip(selected: readonly string[], reason: string): string[] {
  if (selected.includes(reason)) return selected.filter((r) => r !== reason);
  if (reason === 'other') return ['other'];
  const next = [...selected.filter((r) => r !== 'other'), reason];
  return next.length > MAX_CHIPS ? selected.slice() : next;
}

/** "You told us" for what the team said; "We noticed" for a pattern Agentory inferred. */
export function basisLabel(basis: string | undefined): string {
  return basis === 'stated' ? 'You told us' : 'We noticed';
}

/** One-line summary of the evidence behind a learning run. */
export function evidenceLine(e: { explained: number; unexplained: number; explanations: Record<string, number>; baseline_rejection_rate: number | null; feedback_available: boolean } | undefined): string {
  if (!e) return '';
  const top = Object.entries(e.explanations).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3)
    .map(([r, n]) => `${reasonLabel(r).toLowerCase()} ×${n}`);
  const parts = [`${e.explained} decision${e.explained === 1 ? '' : 's'} had a reason${top.length ? ` (${top.join(', ')})` : ''}`,
    `${e.unexplained} had none`];
  if (e.baseline_rejection_rate !== null && e.baseline_rejection_rate >= 0.8) parts.push(`you rejected ${Math.round(e.baseline_rejection_rate * 100)}% of recent unexplained decisions, so no single kind of company stands out`);
  return parts.join('; ') + '.' + (e.feedback_available ? '' : ' Reasons are not enabled on this environment yet.');
}
