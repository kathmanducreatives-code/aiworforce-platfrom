// The review controls, always in reach. The pressed state is the saved review; writing one is the page's
// existing action (same permissions, same toasts, rolled back if it fails).
import { useState } from 'react';
import { Bookmark, BookmarkCheck, Check, EyeOff } from 'lucide-react';
import type { CardReview } from '../radar/SignalRow';

export default function SignalReviewActions({ status, onReview, quiet = false }: { status: string | null; onReview: (s: CardReview) => void | Promise<void>; /** Another primary action is on screen. */ quiet?: boolean }) {
  const [busy, setBusy] = useState<CardReview | null>(null);
  const act = async (s: CardReview) => { setBusy(s); try { await onReview(s); } finally { setBusy(null); } };
  const on = (s: CardReview) => status === s;
  const label = (s: CardReview, idle: string, done: string) => (busy === s ? 'Saving…' : on(s) ? done : idle);
  return (
    <div className="sd-review" aria-label="Review this signal" role="group">
      <button type="button" className={`ag-btn ${quiet || (status && status !== 'new') ? 'ag-btn-secondary' : 'ag-btn-primary'}`} disabled={!!busy} aria-pressed={on('reviewed')} onClick={() => void act('reviewed')}><Check aria-hidden /> {label('reviewed', 'Mark reviewed', 'Reviewed')}</button>
      <button type="button" className="ag-btn ag-btn-secondary" disabled={!!busy} aria-pressed={on('saved')} onClick={() => void act('saved')}>{on('saved') ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />} {label('saved', 'Save', 'Saved')}</button>
      <button type="button" className="ag-btn sd-ignore" disabled={!!busy} aria-pressed={on('ignored')} onClick={() => void act('ignored')}><EyeOff aria-hidden /> {label('ignored', 'Ignore', 'Ignored')}</button>
    </div>
  );
}
