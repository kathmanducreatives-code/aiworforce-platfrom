// The records behind a statement: an in-app link to each, and the public page it cites when one is stored.
import { ArrowUpRight, ExternalLink } from 'lucide-react';
import { shortDate, type PriorityRecord } from '@/lib/dashboard/priorities';

export default function ExecutiveRecords({ records, more = 0, about, onOpen }: { records: readonly PriorityRecord[]; more?: number; /** The heading above: a record it already names is not named again. */ about?: string; onOpen: (route: string) => void }) {
  return (
    <ul className="ex-records">
      {records.map((r) => (
        <li key={r.id}>
          {r.route
            ? <button type="button" onClick={() => onOpen(r.route!)}>{about?.includes(r.label) ? <span><span className="sr-only">{r.label}: </span>Open record</span> : <span>{r.label}</span>}<ArrowUpRight aria-hidden /></button>
            : <span>{r.label}</span>}
          {(r.detail || shortDate(r.at) || r.href) && (
            <p>
              {[r.detail, shortDate(r.at)].filter(Boolean).join(' · ')}
              {r.href && <a href={r.href} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Source page for ${r.label}, opens in a new tab`}>Source <ExternalLink aria-hidden /></a>}
            </p>
          )}
        </li>
      ))}
      {more > 0 && <li className="sd-quiet">and {more} more</li>}
    </ul>
  );
}
