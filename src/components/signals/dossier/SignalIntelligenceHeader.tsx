// The report's masthead: who, what kind of event, how it was verified, the whole headline, the two dates and
// who is speaking. It scrolls away with the report; ReportBar keeps the name in view, so nothing resizes.
import { FlaskConical } from 'lucide-react';
import type { SignalView } from '@/lib/signalCardView';
import type { SignalHeadline } from '@/lib/signalDossier';
import { dateBasisText, fmtDate, toneClass } from '../radar/radarView';
import { VERIFICATION_TONE } from '../radar/SignalRow';

export default function SignalIntelligenceHeader({ v, headline, sourceType }: { v: SignalView; headline: SignalHeadline; sourceType: string }) {
  const tone = toneClass(VERIFICATION_TONE[v.verification.tone as keyof typeof VERIFICATION_TONE] ?? 'muted');
  const event = fmtDate(v.eventDate), basis = v.eventDate ? dateBasisText(v.eventDateBasis) : null;
  const title = v.company ? headline.short : headline.text;
  return (
    <header className="sd-head" data-testid="signal-intel">
      <p className="sd-kicker">
        <b>{v.company ?? 'Company not identified'}</b>
        <span>{v.typeLabel}</span>
        <span className={`rd-status rd-status--${tone}`}><span className={`rd-dot rd-dot--${tone}`} aria-hidden />{v.verification.label}</span>
      </p>
      <h2 className="sd-title" data-long={title.length > 110 || undefined}>{title}</h2>
      <dl className="sd-dates">
        <div><dt>Event</dt><dd title={basis ?? undefined}>{event ?? 'Date not stated'}</dd></div>
        <div><dt>Detected</dt><dd>{fmtDate(v.detectedAt) ?? 'Not recorded'}</dd></div>
        <div><dt>Source</dt><dd>{sourceType}</dd></div>
      </dl>
      {v.isFixture && <p className="sd-fixture"><span className="rd-tag rd-tag--fixture"><FlaskConical className="h-3 w-3" aria-hidden /> Test fixture — not market evidence</span></p>}
    </header>
  );
}
