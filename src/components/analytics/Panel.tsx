// The frame every Analytics section uses: a rule, a name, what it says, and the same four states. There is no box:
// the page is one sheet and the rules divide it. A source that could not be read says so and offers to read it
// again; it never shows a zero.
import { useState, type ReactNode } from 'react';
import { ArrowRight, Rows3, BarChart2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import AskAgent from '@/components/agents/AskAgent';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Source } from '@/hooks/useAnalytics';
import type { PeriodCount } from '@/lib/analytics/analyticsModel';
import { askFigures } from '@/lib/agentExperience/asks';

export interface TableData { head: string[]; rows: (string | number)[][] }

/** A word that explains itself: the dotted line says there is more, and there is no icon to repeat on every label. */
export function Hint({ text, children }: { text: string; children: string }) {
  return <Tooltip delayDuration={250}><TooltipTrigger asChild><button type="button" className="an-hint" aria-label={`${children}. ${text}`}>{children}</button></TooltipTrigger><TooltipContent side="top" align="start" className="an-hint__tip">{text}</TooltipContent></Tooltip>;
}

export function DataTable({ table, label }: { table: TableData; label: string }) {
  return (
    <div className="an-table-wrap" tabIndex={0} role="region" aria-label={`${label}, as a table`}>
      <table className="an-table"><thead><tr>{table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody></table>
    </div>
  );
}

export function Panel({ title, hint, sub, span = 12, sources, what, empty, table, link, actions, children, foot }: {
  title: string; /** What is counted, in one or two sentences. */ hint?: string; /** Beside the name: the key, or one short fact. */ sub?: ReactNode; span?: 4 | 5 | 6 | 7 | 8 | 12;
  sources: Pick<Source<unknown>, 'loading' | 'failed' | 'retry'>[]; /** "Signals", for "Signals could not be read". */ what: string;
  /** Said instead of an empty chart. */ empty?: ReactNode; table?: () => TableData; link?: [string, string]; actions?: ReactNode; children: () => ReactNode; foot?: ReactNode;
}) {
  const navigate = useNavigate();
  const [asTable, setAsTable] = useState(false);
  const failed = sources.filter((s) => s.failed), loading = !failed.length && sources.some((s) => s.loading), ready = !failed.length && !loading;
  return (
    <section className="an-panel" data-span={span} aria-label={title}>
      <header>
        <h2>{hint ? <Hint text={hint}>{title}</Hint> : title}</h2>
        {ready && !empty && sub && <div className="an-sub">{sub}</div>}
        <div className="an-acts">
          {ready && !empty && table && <button type="button" className="an-icon" aria-pressed={asTable} aria-label={asTable ? `Show ${title} as a chart` : `Show ${title} as a table`} title={asTable ? 'Show as a chart' : 'Show as a table'} onClick={() => setAsTable((v) => !v)}>{asTable ? <BarChart2 aria-hidden /> : <Rows3 aria-hidden />}</button>}
          {actions}
          {link && <button type="button" className="an-link" onClick={() => navigate(link[1])}>{link[0]}<ArrowRight aria-hidden /></button>}
        </div>
      </header>
      <div className="an-body">
        {failed.length ? <p className="an-note" role="alert"><b>{what} could not be read.</b> Nothing is shown rather than a wrong number. <button type="button" className="an-inline" onClick={() => failed.forEach((s) => s.retry())}>Try again</button></p>
          : loading ? <div className="an-skel" role="status" aria-label={`Loading ${title.toLowerCase()}`}><i /><i /></div>
            : empty ? <div className="an-note">{empty}</div>
              : asTable && table ? <DataTable table={table()} label={title} /> : children()}
      </div>
      {ready && !empty && foot && <p className="an-foot">{foot}</p>}
    </section>
  );
}

/** The one figure a section is about, with its unit beside it. */
export function Lead({ value, unit, note, tone, small, onOpen, label }: { value: string; unit: string; note?: ReactNode; tone?: 'amber'; small?: boolean; onOpen?: () => void; label?: string }) {
  const inner = <><b>{value}</b><span><span>{unit}</span>{note && <small data-tone={tone}>{note}</small>}</span></>;
  return onOpen ? <button type="button" className="an-lead" data-small={small || undefined} onClick={onOpen} aria-label={`${label ?? `${value} ${unit}`}. Open the records`}>{inner}</button> : <div className="an-lead" data-small={small || undefined}>{inner}</div>;
}

export interface Kpi { label: string; hint?: string; source: Pick<Source<unknown>, 'loading' | 'failed'>; value: string | null; note?: ReactNode; tone?: 'amber'; onOpen?: () => void }
type Asked = { label: string; value: string | null; note?: string | null };
/** Orion, about exactly the figures on screen. Opens a prepared question; nothing is sent. */
export function AskFigures({ title, period, figures, disabled }: { title: string; period: string; figures: Asked[]; disabled?: boolean }) {
  return <AskAgent agent="orion" face={false} className="an-ask" label="Ask about these figures" ask={() => askFigures(title, figures, period)} disabled={disabled} />;
}

/** The headline figures of a view, on one line: the first leads and the rest qualify it. `stack` sets them one under another. */
export function KpiStrip({ items, label, period, stack }: { items: Kpi[]; label: string; /** Adds Orion's ask about them. */ period?: string; stack?: boolean }) {
  return (
    <div className="an-figs-row" data-stack={stack || undefined}>
      <ul className="an-figs" aria-label={label}>
        {items.map((k) => {
          const unread = k.source.failed || (!k.source.loading && k.value === null);
          const inner = <><span className="an-figs__n">{k.source.loading ? <><i className="an-skelbar" /><span className="sr-only">Loading</span></> : unread ? <em>Unavailable</em> : k.value}</span><span className="an-figs__note" data-tone={unread ? 'amber' : k.tone}>{k.source.loading ? '' : k.source.failed ? 'Could not be read' : k.note}</span></>;
          return <li key={k.label}><div className="an-figs__l">{k.hint ? <Hint text={k.hint}>{k.label}</Hint> : k.label}</div>{k.onOpen && !unread && !k.source.loading ? <button type="button" onClick={k.onOpen} aria-label={`${k.label}: ${k.value}. Open the records`}>{inner}</button> : <div>{inner}</div>}</li>;
        })}
      </ul>
      {period && <AskFigures title={label.replace(/ figures$/, '')} period={period} disabled={items.some((k) => k.source.loading)} figures={items.map((k) => ({ label: k.label, value: k.source.failed ? null : k.value, note: typeof k.note === 'string' ? k.note : null }))} />}
    </div>
  );
}

/** "12", or "12+" when the read stopped inside the period. */
export const shownCount = (c: PeriodCount) => `${c.n.toLocaleString('en-US')}${c.atLeast ? '+' : ''}`;
/** The period before, as a count. No percentage: small numbers make those misleading. */
export const beforeNote = (c: PeriodCount, before: string): string => (c.before === null ? '' : `${c.before ? c.before.toLocaleString('en-US') : 'None'} ${before}`);
