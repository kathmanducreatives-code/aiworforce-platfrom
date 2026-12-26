// The report's fixed bar: move between signals, know which one this is once the headline has scrolled away,
// read at full width, close. Its height never changes, so nothing below it moves or hides.
import { ChevronDown, ChevronUp, Maximize2, Minimize2, X } from 'lucide-react';

export interface ReportNav { position: number | null; total: number; onPrev?: () => void; onNext?: () => void }
interface Props { nav?: ReportNav; company: string | null; headline: string; showTitle: boolean; expanded: boolean; onToggleExpand?: () => void; onClose?: () => void }
export default function ReportBar({ nav, company, headline, showTitle, expanded, onToggleExpand, onClose }: Props) {
  return (
    <div className="sd-bar">
      {nav && (
        <div className="sd-bar__nav" role="group" aria-label="Move between signals">
          <button type="button" className="rd-close" onClick={nav.onPrev} disabled={!nav.onPrev} aria-label="Previous signal" title="Previous signal"><ChevronUp /></button>
          <button type="button" className="rd-close" onClick={nav.onNext} disabled={!nav.onNext} aria-label="Next signal" title="Next signal"><ChevronDown /></button>
          <span className="sd-bar__n">{nav.position == null ? 'Outside these filters' : `${nav.position} of ${nav.total}`}</span>
        </div>
      )}
      <p className="sd-bar__title" data-on={showTitle} aria-hidden>{company && <b>{company}</b>}{headline}</p>
      <div className="sd-bar__end">
        {onToggleExpand && (
          <button type="button" className="sd-bar__read sd-expand" onClick={onToggleExpand} aria-pressed={expanded}>
            {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}{expanded ? 'Show inbox' : 'Full width'}
          </button>
        )}
        {onClose && <button type="button" className="rd-close" onClick={onClose} aria-label="Close signal intelligence" title="Close (Esc)"><X /></button>}
      </div>
    </div>
  );
}
