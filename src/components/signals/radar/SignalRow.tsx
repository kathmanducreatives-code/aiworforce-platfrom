// One recorded signal, company first: who, what happened, whether the evidence holds, and one clear
// way in (View intelligence). Every field comes from the shared presenter (lib/signalCardView.ts);
// review actions are compact icon buttons that write the same review as before.

import { useMemo, useState } from 'react';
import { ArrowRight, BookmarkCheck, Check, EyeOff, FlaskConical } from 'lucide-react';
import type { FeedSignal } from '@/lib/signalFeedModel';
import { signalView } from '@/lib/signalCardView';
import { evidenceSources } from '@/lib/lisaRealView';
import { signalHeadline } from '@/lib/signalDossier';
import { completeBrainQuotes } from '@/lib/editorialText';
import { companyInitial, fmtDate, toneClass } from './radarView';

export type CardReview = 'reviewed' | 'saved' | 'ignored';

interface Props {
  signal: FeedSignal;
  reviewStatus?: string | null;
  selected?: boolean;
  /** One line of the inbox: who, what, when, verified or not, and its review. */
  compact?: boolean;
  /** With `compact`, outside the inbox: what kind of change, said beside the company; the date then says which date it is. */
  kind?: string;
  savedBrain?: readonly string[];
  onOpen: () => void;
  onReview?: (status: CardReview) => void | Promise<void>;
}

export const VERIFICATION_TONE = { verified: 'positive', caution: 'attention', unknown: 'muted' } as const;
const REVIEW_WORD: Record<string, string> = { reviewed: 'Reviewed', saved: 'Saved', ignored: 'Ignored' };

export default function SignalRow({ signal, reviewStatus, selected, compact, kind, savedBrain, onOpen, onReview }: Props) {
  const v = signalView(signal);
  const [busy, setBusy] = useState<CardReview | null>(null);
  const act = async (s: CardReview) => { if (!onReview) return; setBusy(s); try { await onReview(s); } finally { setBusy(null); } };
  const sources = evidenceSources(signal);
  const tone = toneClass(VERIFICATION_TONE[v.verification.tone as keyof typeof VERIFICATION_TONE] ?? 'muted');
  const headline = useMemo(() => signalHeadline(signal).short, [signal]);
  const date = v.eventDate ? `Event ${fmtDate(v.eventDate)}` : v.detectedAt ? `Detected ${fmtDate(v.detectedAt)}` : 'Date unknown';

  if (compact) {
    const review = reviewStatus && reviewStatus !== 'new' ? REVIEW_WORD[reviewStatus] ?? reviewStatus : null;
    return (
      <button type="button" className="rd-item" data-testid="signal-card" data-signal-id={v.id} data-store={v.store} data-category={v.category} data-selected={selected || undefined}
        aria-current={selected || undefined} onClick={onOpen}>
        <span className="rd-item__top"><b>{v.company ?? 'Company not identified'}</b>{kind && <span className="rd-item__kind">{kind}</span>}<span>{kind ? date : fmtDate(v.eventDate ?? v.detectedAt) ?? 'Date unknown'}</span></span>
        <span className="rd-item__title" title={headline}>{headline}</span>
        <span className="rd-item__meta">
          <span className={`rd-dot rd-dot--${tone}`} aria-hidden /><span className="rd-item__status">{v.isFixture ? 'Test fixture' : v.verification.label}</span>
          {review && <span data-testid="review-status">{review}</span>}
        </span>
      </button>
    );
  }

  return (
    <article
      className="rd-sig"
      data-testid="signal-card"
      data-signal-id={v.id}
      data-store={v.store}
      data-category={v.category}
      data-selected={selected || undefined}
    >
      <div className="rd-mono-mark" aria-hidden>{companyInitial(v.company)}</div>
      <div className="rd-sig__top">
        <span className="rd-sig__company">{v.company ?? 'Company not identified'}</span>
        <span className="rd-sig__cat">{v.typeLabel}</span>
        <span className={`rd-status rd-status--${tone}`} title={v.verification.label}>
          <span className={`rd-dot rd-dot--${tone}`} />{v.verification.label}
        </span>
        {v.isFixture && <span className="rd-tag rd-tag--fixture" data-testid="fixture-badge"><FlaskConical className="h-3 w-3" /> Test fixture — not market evidence</span>}
      </div>
      <div className="rd-sig__date" title={v.eventDate ? `Event date${v.eventDateBasis ? ` (${v.eventDateBasis.replace(/_/g, ' ')})` : ''}` : undefined}>{date}</div>

      <h3 className="rd-sig__title">
        <button type="button" onClick={onOpen} className="text-left hover:underline hover:decoration-white/25 hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/50 rounded-sm">
          {headline}
        </button>
      </h3>

      <div className="rd-sig__bar">
        <div className="rd-sig__meta">
          {v.relevance.band && <span title="How much the event matters to your market — not whether the company is a qualified prospect"><b className="capitalize">{v.relevance.band}</b> market relevance</span>}
          {v.confidence && !v.isFixture && <span title="How sure LISA is that the event happened — separate from whether it matters to you.">Event confidence <b>{v.confidence}</b></span>}
          {sources.length > 0 && <span data-testid="source-count"><b>{sources.length}</b> {sources.length === 1 ? 'source' : 'sources'}</span>}
          {v.eventDate && v.detectedAt && <span>Detected {fmtDate(v.detectedAt)}</span>}
          {reviewStatus && reviewStatus !== 'new' && <span className="text-[var(--ag-fg-2)]" data-testid="review-status">{busy ? 'Saving…' : REVIEW_WORD[reviewStatus] ?? reviewStatus}</span>}
        </div>
        <div className="rd-sig__actions">
          {onReview && (
            <div className="rd-iconbtns" role="group" aria-label="Review">
              <button type="button" className="rd-iconbtn" disabled={!!busy} onClick={() => void act('reviewed')} aria-pressed={reviewStatus === 'reviewed'} aria-label="Mark reviewed" title="Mark reviewed"><Check /></button>
              <button type="button" className="rd-iconbtn" disabled={!!busy} onClick={() => void act('saved')} aria-pressed={reviewStatus === 'saved'} aria-label="Save signal" title="Save"><BookmarkCheck /></button>
              <button type="button" className="rd-iconbtn" disabled={!!busy} onClick={() => void act('ignored')} aria-pressed={reviewStatus === 'ignored'} aria-label="Ignore signal" title="Ignore"><EyeOff /></button>
            </div>
          )}
          <button type="button" className="rd-link" onClick={onOpen} aria-label={`View intelligence: ${v.company ?? ''} ${headline}`}>
            View intelligence <ArrowRight />
          </button>
        </div>
      </div>

      {v.recommendedAction && <p className="rd-sig__why"><span className="rd-muted">Suggested: </span>{completeBrainQuotes(v.recommendedAction, savedBrain ?? [])}</p>}
    </article>
  );
}
