// The frame every Analytics section uses: one pane of the shared glass, a title, what it counts, and the same four
// states. A source that could not be read says so and offers to read it again; it never shows a zero.
import { useState, type ReactNode } from 'react';
import { ArrowRight, Info, Table2, BarChart3 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import AskAgent from '@/components/agents/AskAgent';
import { askFigures } from '@/lib/agentExperience/asks';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Source } from '@/hooks/useAnalytics';
import { RANGES, type Period, type PeriodCount } from '@/lib/analytics/analyticsModel';

export interface TableData { head: string[]; rows: (string | number)[][] }

export function Hint({ text }: { text: string }) {
  return <Tooltip><TooltipTrigger asChild><button type="button" className="an-info" aria-label={text}><Info aria-hidden /></button></TooltipTrigger><TooltipContent className="max-w-[280px] text-[12.5px] leading-[1.5]">{text}</TooltipContent></Tooltip>;
}

export function DataTable({ table, label }: { table: TableData; label: string }) {
  return (
    <div className="an-table-wrap" tabIndex={0} role="region" aria-label={`${label}, as a table`}>
      <table className="an-table"><thead><tr>{table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody></table>
    </div>
  );
}

export function Panel({ title, hint, sub, span = 12, sources, what, empty, table, link, children, foot }: {
  title: string; /** What is counted, in one or two sentences. */ hint?: string; sub?: ReactNode; span?: 4 | 5 | 6 | 7 | 8 | 12;
  sources: Pick<Source<unknown>, 'loading' | 'failed' | 'retry'>[]; /** "Signals", for "Signals could not be read". */ what: string;
  /** Said instead of an empty chart. */ empty?: string | false | null; table?: () => TableData; link?: [string, string]; children: () => ReactNode; foot?: ReactNode;
}) {
  const navigate = useNavigate();
  const [asTable, setAsTable] = useState(false);
  const failed = sources.filter((s) => s.failed), loading = !failed.length && sources.some((s) => s.loading), ready = !failed.length && !loading;
  return (
    <section className="an-panel" data-span={span} aria-label={title}>
      <header><div><h2>{title}</h2>{hint && <Hint text={hint} />}</div>
        {ready && !empty && table && <button type="button" className="an-icon" aria-pressed={asTable} aria-label={asTable ? `Show ${title} as a chart` : `Show ${title} as a table`} onClick={() => setAsTable((v) => !v)}>{asTable ? <BarChart3 aria-hidden /> : <Table2 aria-hidden />}</button>}
        {link && <button type="button" className="an-link" onClick={() => navigate(link[1])}>{link[0]}<ArrowRight aria-hidden /></button>}
      </header>
      {ready && !empty && sub && <div className="an-sub">{sub}</div>}
      <div className="an-body">
        {failed.length ? <p className="an-note" role="alert"><b>{what} could not be read.</b> Nothing is shown rather than a wrong number. <button type="button" className="an-link" onClick={() => failed.forEach((s) => s.retry())}>Try again</button></p>
          : loading ? <div className="an-skel" role="status" aria-label={`Loading ${title.toLowerCase()}`}><i /><i /><i /></div>
            : empty ? <p className="an-note">{empty}</p>
              : asTable && table ? <DataTable table={table()} label={title} /> : children()}
      </div>
      {ready && !empty && foot && <p className="an-foot">{foot}</p>}
    </section>
  );
}

export interface Kpi { label: string; hint?: string; source: Pick<Source<unknown>, 'loading' | 'failed'>; value: string | null; note?: ReactNode; tone?: 'amber'; onOpen?: () => void }
/** The headline figures: one pane, parted by hairlines. */
export function KpiStrip({ items, label, period }: { items: Kpi[]; label: string; period: Period }) {
  const loading = items.some((k) => k.source.loading), days = RANGES.find((r) => r.id === period.id)!;
  // exactly the figures on screen, a failed read named as not known
  const ask = () => askFigures(label.replace(/ figures$/i, ''), items.map((k) => ({ label: k.label, value: k.source.failed ? null : k.value, note: typeof k.note === 'string' ? k.note : null })), days.days === null ? 'all time' : `the last ${days.label}`);
  return (<div className="an-headline">
    <ul className="an-kpis" aria-label={label}>
      {items.map((k) => {
        const unread = k.source.failed || (!k.source.loading && k.value === null);
        const inner = <><span className="an-kpi__n">{k.source.loading ? <><i className="an-skelbar" /><span className="sr-only">Loading</span></> : unread ? <em>Unavailable</em> : k.value}</span><span className="an-kpi__note" data-tone={unread ? 'amber' : k.tone}>{k.source.loading ? '' : k.source.failed ? 'Could not be read' : k.note}</span></>;
        return <li key={k.label}><div className="an-kpi__l">{k.label}{k.hint && <Hint text={k.hint} />}</div>{k.onOpen && !unread && !k.source.loading ? <button type="button" onClick={k.onOpen} aria-label={`${k.label}: ${k.value}. Open the records`}>{inner}</button> : <div>{inner}</div>}</li>;
      })}
    </ul>
    <AskAgent agent="orion" label="Ask Orion about these figures" ask={ask} disabled={loading} />
  </div>);
}

/** "12", or "12+" when the read stopped inside the period. */
export const shownCount = (c: PeriodCount) => `${c.n.toLocaleString('en-US')}${c.atLeast ? '+' : ''}`;
/** The period before, as a count. No percentage: small numbers make those misleading. */
export const beforeNote = (c: PeriodCount, before: string): string => (c.before === null ? '' : !c.n && !c.before ? 'None in the period before' : `${c.before.toLocaleString('en-US')} ${before}`);
