// ORION's recommendation cards for one answer (pilot-chat `metadata.orion_recommendations`).
// Same surface, tokens and collapse behaviour as the Evidence panel beside it. Per company:
// identity, eligibility, product fit and opportunity APART; why it matters; why now with the
// event date and its freshness; the evidence refs; the next step with its approval and cost.
// DISPLAY ONLY: no button here approves, contacts or spends — approvals stay in each agent's card.
// W7 (2026-12-24): the chat may pass `feedback`, rendered under each card (OrionCardFeedback:
// "Good fit" / "Not a fit" teaches the Company Brain). The panel itself stays display-only.
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { costText, freshness, readOrionRecommendations, TIER_LABEL, type OrionCardView } from '@/lib/chat/orionRecommendations';

const PILL = 'rounded-full border px-1.5 py-[1px] text-[11px]';
const TONE: Record<string, string> = {
  good: 'bg-emerald-400/15 text-emerald-200 border-emerald-300/30',
  warn: 'bg-amber-300/15 text-amber-100 border-amber-200/30',
  bad: 'bg-rose-400/15 text-rose-200 border-rose-300/30',
  muted: 'bg-zinc-400/10 text-zinc-300 border-zinc-300/20',
  info: 'bg-sky-300/15 text-sky-100 border-sky-200/30',
};
const ELIG_TONE: Record<string, string> = { eligible: 'good', pending: 'warn', ineligible: 'bad' };
const FRESH_TONE: Record<string, string> = { fresh: 'good', current: 'info', old: 'muted', none: 'muted' };

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-1 grid grid-cols-[104px_1fr] gap-2 text-[12.5px] leading-snug">
      <span className="text-[var(--ag-fg-3)]">{label}</span>
      <span className="text-[#C9C6C0]">{children}</span>
    </div>
  );
}

function Card({ c, feedback }: { c: OrionCardView; feedback?: (c: OrionCardView) => ReactNode }) {
  const f = freshness(c.whyNow);
  return (
    <li className="rounded-[10px] border border-white/[0.06] bg-white/[0.015] px-3 py-2.5" data-testid={`orion-rec-${c.position}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[11.5px] text-[#9AA0A8]">{c.position}.</span>
        <span className="font-medium text-[var(--ag-fg)]">{c.name}</span>
        {c.domain && <span className="text-[11.5px] text-[var(--ag-fg-2)]">{c.domain}</span>}
        {c.synthetic && <span className={`${PILL} ${TONE.warn}`} data-testid="orion-rec-synthetic">synthetic test data</span>}
        {!c.recommendable && <span className={`${PILL} ${TONE.muted}`}>not recommended</span>}
        {c.approvedByTeam && <span className={`${PILL} ${TONE.warn}`} title={c.approvedByTeam} data-testid="orion-rec-approved">approved by your team, not verified</span>}
        {c.identity && <span className={`${PILL} ${c.identity.status === 'record_verified' ? TONE.good : TONE.muted}`}>{c.identity.status === 'record_verified' ? 'identity verified' : c.identity.status === 'domain_unverified' ? 'domain unverified' : 'name only'}</span>}
      </div>
      {c.notRecommendedBecause && <p className="mt-1 text-[12.5px] text-amber-200/90">Not recommended: {c.notRecommendedBecause}</p>}
      <Line label="Eligibility">
        {c.eligibility.status && <span className={`${PILL} ${TONE[ELIG_TONE[c.eligibility.status] ?? 'muted']} mr-1.5`}>{c.eligibility.status}</span>}
        {c.eligibility.text}
      </Line>
      <Line label="Product fit">{c.productFit ? c.productFit.text : 'not assessed'}</Line>
      <Line label="Opportunity">
        {c.opportunity
          ? <><span className="font-medium text-[var(--ag-fg)]">{c.opportunity.score}/100</span> · {TIER_LABEL[c.opportunity.tier] ?? c.opportunity.tier}{c.opportunity.capped ? ' · capped until eligibility is proven' : ''}</>
          : 'no valid score'}
      </Line>
      {c.buyer && <Line label="Decision-maker">{c.buyer.text}</Line>}
      <Line label="Why it matters">{c.whyItMatters}</Line>
      <Line label="Why now">
        <span className={`${PILL} ${TONE[FRESH_TONE[f.tone]]} mr-1.5`} data-testid="orion-rec-freshness">{f.label}</span>
        {c.whyNow.text}
      </Line>
      {c.refs.length > 0 && <Line label="Evidence">{c.refs.map((n) => `[E${n}]`).join(' ')} — see Evidence below</Line>}
      <Line label="Next step">
        {c.next.department && <span className="mr-1 font-medium text-[var(--ag-fg)]">{c.next.department}:</span>}
        {c.next.action}
        <span className="mt-0.5 block text-[11.5px] text-[var(--ag-fg-2)]" data-testid="orion-rec-cost">
          {c.next.requiresApproval ? 'needs your approval' : 'no approval needed'} · {costText(c.next)}{c.next.costNote ? ` — ${c.next.costNote}` : ''}
        </span>
      </Line>
      {feedback?.(c)}
    </li>
  );
}

export default function OrionRecommendationsPanel({ metadata, feedback }: { metadata: unknown; feedback?: (c: OrionCardView) => ReactNode }) {
  const cards = readOrionRecommendations(metadata);
  const [open, setOpen] = useState(true);
  if (cards.length === 0) return null;
  const offered = cards.filter((c) => c.recommendable).length;
  const synthetic = cards.some((c) => c.synthetic);
  return (
    <div className="mt-3 max-w-[720px] rounded-[14px] border border-[var(--ag-border,#2B2E35)] bg-[var(--ag-surface,#15171B)]" data-testid="orion-recommendations">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[12.5px] text-[#B9BEC6] hover:text-[var(--ag-fg)]">
        {open ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
        Recommendations · {offered} of {cards.length}
        {synthetic && <span className="ml-1 text-amber-200/90">· includes synthetic test data</span>}
        <span className="ml-auto text-[11.5px] text-[var(--ag-fg-3)]">from stored records · nothing runs without approval</span>
      </button>
      {open && (
        <ol className="space-y-2 border-t border-white/[0.06] px-3 py-2.5" data-testid="orion-recommendations-list">
          {cards.map((c) => <Card key={`${c.position}-${c.name}`} c={c} feedback={feedback} />)}
        </ol>
      )}
    </div>
  );
}
