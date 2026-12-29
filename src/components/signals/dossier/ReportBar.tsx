// The report's fixed bar: move between signals, know which one this is once the headline has scrolled away,
// read at full width, close. Its height never changes, so nothing below it moves or hides.
import type { ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, Maximize2, Minimize2, X } from 'lucide-react';

export interface ReportNav { position: number | null; total: number; onPrev?: () => void; onNext?: () => void }
interface Props { nav?: ReportNav; company: string | null; headline: string; showTitle: boolean; expanded: boolean; onToggleExpand?: () => void; onClose?: () => void;
  /** What is being read: "signal" or "company". */ noun?: string; /** Full-screen on a phone: a named way back instead of a cross. */ back?: string; /** The list this was opened from, in the same panel: `back` returns to it and the cross still closes. */ onBack?: () => void; /** The specialist to ask about this record. */ ask?: ReactNode }
export default function ReportBar({ nav, company, headline, showTitle, expanded, onToggleExpand, onClose, noun = 'signal', back, onBack, ask }: Props) {
  return (
    <div className="sd-bar" data-back={back ? true : undefined}>
      {back && (onBack ?? onClose) && <button type="button" className="sd-bar__read sd-bar__back" onClick={onBack ?? onClose}><ArrowLeft aria-hidden />{back}</button>}
      {nav && (
        <div className="sd-bar__nav" role="group" aria-label={`Move between ${noun === 'company' ? 'companies' : `${noun}s`}`}>
          <button type="button" className="rd-close" onClick={nav.onPrev} disabled={!nav.onPrev} aria-label={`Previous ${noun}`} title={`Previous ${noun}`}><ChevronUp /></button>
          <button type="button" className="rd-close" onClick={nav.onNext} disabled={!nav.onNext} aria-label={`Next ${noun}`} title={`Next ${noun}`}><ChevronDown /></button>
          <span className="sd-bar__n">{nav.position == null ? 'Outside these filters' : `${nav.position} of ${nav.total}`}</span>
        </div>
      )}
      <p className="sd-bar__title" data-on={showTitle} aria-hidden>{company && <b>{company}</b>}{headline}</p>
      <div className="sd-bar__end">
        {ask}
        {onToggleExpand && (
          <button type="button" className="sd-bar__read sd-expand" onClick={onToggleExpand} aria-pressed={expanded}>
            {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}{expanded ? noun === 'signal' ? 'Show inbox' : 'Show list' : 'Full width'}
          </button>
        )}
        {onClose && (!back || onBack) && <button type="button" className="rd-close" onClick={onClose} aria-label={`Close ${noun} intelligence`} title={onBack ? 'Close' : 'Close (Esc)'}><X /></button>}
      </div>
    </div>
  );
}
