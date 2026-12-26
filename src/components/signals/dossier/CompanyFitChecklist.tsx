// The seven qualification criteria as one assessment table: the status first, then what the Company Brain asks
// for and what was found, and by whom. Market relevance never appears here.
import { ArrowUpRight, Check, CircleDashed, CircleHelp, X } from 'lucide-react';
import { FIT_LABEL, type FitRow, type FitStatus } from '@/lib/signalDossier';
import Section from './ReportSection';

const ICON: Record<FitStatus, typeof Check> = { matched: Check, failed: X, unknown: CircleHelp, not_assessed: CircleDashed };
export function FitStatusTag({ status, label }: { status: FitStatus; label?: string }) {
  const Icon = ICON[status];
  return <span className="sd-fit" data-status={status}><Icon aria-hidden />{label ?? FIT_LABEL[status]}</span>;
}

interface Props { rows: FitRow[]; others: Array<{ text: string; result: FitStatus; by: 'ATLAS' | 'LISA' }>; brainLoaded: boolean }
export default function CompanyFitChecklist({ rows, others, brainLoaded }: Props) {
  const n = (s: FitStatus) => rows.filter((r) => r.status === s).length;
  const tally = ([['matched', 'matched'], ['failed', 'failed'], ['unknown', 'unknown'], ['not_assessed', 'not assessed']] as const).filter(([k]) => n(k) > 0).map(([k, w]) => `${n(k)} ${w}`).join(', ');
  return (
    <>
      <section className="sd-assess" aria-label="Qualification criteria" data-testid="qualification-gaps">
        <p className="sd-assess__tally">{tally}</p>
        <table>
          <thead><tr><th scope="col">Criterion</th><th scope="col">Status</th><th scope="col">Your criteria</th><th scope="col">Found</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-criterion={r.id} data-status={r.status}>
                <th scope="row">{r.label}</th>
                <td><FitStatusTag status={r.status} /></td>
                <td data-label="Your criteria" data-unset={!r.criterion || undefined}>{r.criterion ?? (brainLoaded ? 'Not set' : 'Company Brain not loaded')}</td>
                <td data-label="Found">{r.finding}{r.by && <span className="sd-by"> {r.by}</span>}{r.url && <> <a href={r.url} target="_blank" rel="noopener noreferrer">Source <ArrowUpRight aria-hidden /></a></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sd-quiet">Market relevance is not the same as a qualified account. Only ATLAS qualifies a company.</p>
      </section>
      {others.length > 0 && <Section title="Other findings"><ul className="sd-others">{others.map((o) => <li key={o.text}><FitStatusTag status={o.result} /><span>{o.text} <span className="sd-by">{o.by}</span></span></li>)}</ul></Section>}
    </>
  );
}
