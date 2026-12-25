// The dossier's fixed header: who, what kind of event, how it was verified, the WHOLE headline (never
// truncated), when it happened and when LISA found it. It condenses once the reader scrolls.
import { FlaskConical, Maximize2, Minimize2, X } from 'lucide-react';
import type { SignalView } from '@/lib/signalCardView';
import { companyInitial, dateBasisText, fmtDate, toneClass } from '../radar/radarView';
import { VERIFICATION_TONE } from '../radar/SignalRow';

interface Props { v: SignalView; condensed?: boolean; expanded?: boolean; onToggleExpand?: () => void; onClose?: () => void }

export default function SignalIntelligenceHeader({ v, condensed = false, expanded = false, onToggleExpand, onClose }: Props) {
  const tone = toneClass(VERIFICATION_TONE[v.verification.tone as keyof typeof VERIFICATION_TONE] ?? 'muted');
  const event = fmtDate(v.eventDate), basis = v.eventDate ? dateBasisText(v.eventDateBasis) : null;
  return (
    <header className="sd-head" data-condensed={condensed} data-testid="signal-intel">
      <div className="sd-head__top">
        {/* The initial, never a logo we do not have: no logo is stored with a signal. */}
        <span className="rd-mono-mark sd-mark" aria-hidden>{companyInitial(v.company)}</span>
        <div className="sd-id">
          <p className="sd-company">{v.company ?? 'Company not identified'}</p>
          <p className="sd-kind">
            <span>{v.typeLabel}</span>
            <span className={`rd-status rd-status--${tone}`}><span className={`rd-dot rd-dot--${tone}`} aria-hidden />{v.verification.label}</span>
          </p>
        </div>
        <div className="sd-controls">
          {onToggleExpand && (
            <button type="button" className="rd-close sd-expand" onClick={onToggleExpand} aria-pressed={expanded} aria-label={expanded ? 'Return to split view' : 'Expand to full width'} title={expanded ? 'Return to split view' : 'Expand to full width'}>
              {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}
          {onClose && <button type="button" className="rd-close" onClick={onClose} aria-label="Close signal intelligence" title="Close (Esc)"><X className="h-4 w-4" /></button>}
        </div>
      </div>
      <h2 className="sd-title">{v.title}</h2>
      <dl className="sd-dates">
        <div><dt>Event</dt><dd>{event ?? 'Date not stated'}{basis && <span className="sd-quiet"> · {basis}</span>}</dd></div>
        <div><dt>Detected</dt><dd>{fmtDate(v.detectedAt) ?? 'Not recorded'}</dd></div>
      </dl>
      {v.isFixture && <p className="m-0 mt-2"><span className="rd-tag rd-tag--fixture"><FlaskConical className="h-3 w-3" aria-hidden /> Test fixture — not market evidence</span></p>}
    </header>
  );
}
