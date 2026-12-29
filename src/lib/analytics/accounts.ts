// A Lead Library row as Analytics counts it, by the Lead Library's own rules, so both always say the same number.
import type { LeadRow } from '@/lib/leadLibrary/types';
import { deriveLeadDecisionState, humanizeSource, matchesCounter } from '@/lib/leadLibrary/leadDecisionState';
import type { AnalyticsAccount, FitState } from './analyticsModel';

/** The Lead Library reads at most this many accounts. */
export const ACCOUNT_CAP = 500;

const FIT: Partial<Record<LeadRow['accountStatus'], FitState>> = { disqualified: 'rejected', soft_mismatch: 'watch', archived: 'archived' };

export function analyticsAccount(row: LeadRow): AnalyticsAccount {
  const s = deriveLeadDecisionState(row);
  const raw = row.strongestSource?.sourceType ?? row.strongestSource?.discoveryMethod ?? null;
  return {
    id: row.id, name: row.name, at: row.createdAt ?? null, detail: [row.industry, row.location].filter(Boolean).join(' · ') || null,
    source: raw ? humanizeSource(raw) : null,
    fit: matchesCounter(s, 'qualified') ? 'qualified' : FIT[row.accountStatus] ?? 'undecided',
    buyer: s.buyerState === 'verified', drafted: s.outreachState !== 'none',
    // Only a stored record counts as sent. "Contacted" marked by hand is kept in one browser, so it is not evidence here.
    sent: row.canonical?.outreach?.sent === true,
  };
}
