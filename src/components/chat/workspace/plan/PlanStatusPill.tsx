// A plan or step status as one of the six semantic tones (Intelligence Chat UI-2): a dot and a word,
// no tinted pill. Blocked is ATTENTION like approval, not NEGATIVE like failure — a blocked run is
// waiting on something nameable, not broken. Only work that is actually running pulses.
import '@/components/intelligence/intelligence.css';
import { Status, type Tone } from '@/components/intelligence/primitives';

interface Props { status: string; }

const STATUS_TONE: Record<string, Tone> = {
  planning: 'neutral',
  running: 'info',
  executing: 'info',
  awaiting_approval: 'attention',
  complete: 'positive',
  partial: 'positive',
  failed: 'negative',
  blocked: 'attention',
  stale: 'muted',
};
const LABEL: Record<string, string> = { awaiting_approval: 'Needs approval', complete: 'Complete', partial: 'Partly complete' };

export default function PlanStatusPill({ status }: Props) {
  const tone = STATUS_TONE[status] ?? 'neutral';
  const live = status === 'running' || status === 'executing';
  const label = LABEL[status] ?? status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return (
    <Status tone={tone} className={live ? 'ix-status--live' : undefined}>{label}</Status>
  );
}
