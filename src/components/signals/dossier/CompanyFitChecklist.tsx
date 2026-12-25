// The seven qualification criteria: what the Company Brain asks for, what was found, by whom, and the
// actual status. Market relevance is not the same as a qualified account, so it never appears here.
import { ArrowUpRight, Check, CircleDashed, CircleHelp, X } from 'lucide-react';
import { FIT_LABEL, type FitRow, type FitStatus } from '@/lib/signalDossier';

const ICON: Record<FitStatus, typeof Check> = { matched: Check, failed: X, unknown: CircleHelp, not_assessed: CircleDashed };
export function FitStatusTag({ status }: { status: FitStatus }) {
  const Icon = ICON[status];
  return <span className="sd-fit" data-status={status}><Icon aria-hidden />{FIT_LABEL[status]}</span>;
}

interface Props { rows: FitRow[]; others: Array<{ text: string; result: FitStatus; by: 'ATLAS' | 'LISA' }>; brainLoaded: boolean }
export default function CompanyFitChecklist({ rows, others, brainLoaded }: Props) {
  const n = (s: FitStatus) => rows.filter((r) => r.status === s).length;
  const tally = ([['matched', 'matched'], ['failed', 'failed'], ['unknown', 'unknown'], ['not_assessed', 'not assessed']] as const).filter(([k]) => n(k) > 0).map(([k, w]) => `${n(k)} ${w}`).join(' · ');
  return (
    <>
      <section className="sd-sec" aria-label="Qualification criteria" data-testid="qualification-gaps">
        <h3>Criteria <span className="sd-origin">{tally}</span></h3>
        <ul className="sd-checks">
          {rows.map((r) => (
            <li key={r.id} data-criterion={r.id} data-status={r.status}>
              <div className="sd-checks__name"><span>{r.label}</span><FitStatusTag status={r.status} /></div>
              <p className="sd-checks__want"><span>Your criteria</span>{r.criterion ?? (brainLoaded ? 'Not set in your Company Brain' : 'Company Brain not loaded')}</p>
              <p className="sd-checks__found"><span>{r.by ? `Found by ${r.by}` : 'Finding'}</span><span>{r.finding}{r.url && <> <a href={r.url} target="_blank" rel="noopener noreferrer">Source <ArrowUpRight aria-hidden /></a></>}</span></p>
            </li>
          ))}
        </ul>
        <p className="sd-quiet mt-3">Market relevance is not the same as a qualified account. Only ATLAS qualifies a company.</p>
      </section>
      {others.length > 0 && (
        <section className="sd-sec" aria-label="Other findings">
          <h3>Other findings</h3>
          <ul className="sd-others">{others.map((o) => <li key={o.text}><FitStatusTag status={o.result} /><span>{o.text} <span className="sd-quiet">{o.by}</span></span></li>)}</ul>
        </section>
      )}
    </>
  );
}
