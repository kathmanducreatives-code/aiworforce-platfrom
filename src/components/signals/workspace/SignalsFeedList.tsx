// SignalsFeedList — every signal row, canonical or legacy, on ONE card (CanonicalSignalCard) with
// its provenance and the user's review actions (Signals recovery). LISA's types are no longer
// counted-but-invisible. Data comes from useSignalFeed; reviews from useSignalReviews.

import DepartmentEmptyState from '@/components/layout/department/DepartmentEmptyState';
import type { FeedSignal } from '@/lib/signalFeedModel';
import CanonicalSignalCard, { type CardReview } from '@/components/signals/workspace/CanonicalSignalCard';
import { Inbox } from 'lucide-react';
import { GLASS_PANEL } from '@/components/layout/workspaceStyles';
import { feedSummary } from '@/lib/lisaRealView';

interface Props {
  signals: FeedSignal[];
  loading: boolean;
  emptyLabel?: string;
  emptyDescription?: string;
  accentHex: string;
  reviewStatusOf?: (id: string) => string | null | undefined;
  onReview?: (id: string, status: CardReview) => void | Promise<void>;
}

export default function SignalsFeedList({ signals, loading, emptyLabel, emptyDescription, accentHex, reviewStatusOf, onReview }: Props) {
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading signals">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`h-24 animate-pulse rounded-xl ${GLASS_PANEL}`} />
        ))}
      </div>
    );
  }

  if (!signals.length) {
    return (
      <DepartmentEmptyState
        framed
        icon={Inbox}
        title={emptyLabel ?? 'No signals in this view yet.'}
        description={emptyDescription ?? 'Approve a monitoring plan and Run once, or widen the filters.'}
      />
    );
  }

  const summary = feedSummary(signals);
  return (
    <div className="space-y-3" data-testid="signals-feed">
      {summary.text && (
        <p className={`rounded-lg border px-3 py-2 text-[12.5px] ${summary.fixtureOnly ? 'border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-100' : 'border-white/10 text-muted-foreground'}`}
          role="status" data-testid="feed-fixture-summary" data-fixture-only={summary.fixtureOnly ? 'true' : 'false'}>
          {summary.text}
        </p>
      )}
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em]" style={{ color: `${accentHex}CC` }}>
        Signals ({signals.length})
      </p>
      {signals.map((s) => (
        <CanonicalSignalCard
          key={s.id}
          signal={s}
          accentHex={accentHex}
          reviewStatus={reviewStatusOf?.(s.id) ?? null}
          onReview={onReview ? (st) => onReview(s.id, st) : undefined}
        />
      ))}
    </div>
  );
}
