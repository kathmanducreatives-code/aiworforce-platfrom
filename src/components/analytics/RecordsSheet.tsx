// The records behind a figure. Reading only: each one opens the page where it already lives.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink } from 'lucide-react';
import type { AnalyticsSignal } from '@/lib/analytics/analyticsModel';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';

export interface RecordItem { id: string; title: string; meta: (string | null | undefined)[]; state?: { label: string; tone?: 'teal' | 'amber' | 'red' }; to?: string; href?: string | null }
export interface Drill { title: string; note?: string; items: RecordItem[]; /** Signals have a list and a report of their own (SignalsDrill). */ signals?: readonly AnalyticsSignal[]; all?: [string, string] }
const PAGE = 50;

export default function RecordsSheet({ drill, onClose }: { drill: Drill | null; onClose: () => void }) {
  const navigate = useNavigate();
  const [shown, setShown] = useState<{ of: Drill | null; n: number }>({ of: null, n: PAGE });
  const n = shown.of === drill ? shown.n : PAGE;
  return (
    <Sheet open={!!drill} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="an-sheet ag-smoked--sheet flex w-full flex-col gap-0 p-0 sm:max-w-[480px]" tabIndex={-1} onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}>
        {drill && <>
          <header><SheetTitle className="an-sheet__t">{drill.title}</SheetTitle><SheetDescription className="an-sheet__d">{drill.items.length.toLocaleString('en-US')} {drill.items.length === 1 ? 'record' : 'records'}{drill.note ? `. ${drill.note}` : ''}</SheetDescription></header>
          <ul>
            {drill.items.slice(0, n).map((r) => (
              <li key={r.id}>
                {r.to ? <button type="button" onClick={() => navigate(r.to!)}>{r.title}<ArrowRight aria-hidden /></button> : <b>{r.title}</b>}
                <p>{r.state && <span data-tone={r.state.tone}>{r.state.label}</span>}{r.meta.filter(Boolean).map((m, i) => <span key={i}>{m}</span>)}
                  {r.href && <a href={r.href} target="_blank" rel="noopener noreferrer nofollow">Source<ExternalLink aria-hidden /><span className="sr-only"> for {r.title}, opens in a new tab</span></a>}</p>
              </li>
            ))}
            {drill.items.length > n && <li><button type="button" className="an-link" onClick={() => setShown({ of: drill, n: n + PAGE })}>Show {Math.min(PAGE, drill.items.length - n)} more</button></li>}
          </ul>
          {drill.all && <footer><button type="button" className="an-link" onClick={() => navigate(drill.all![1])}>{drill.all[0]}<ArrowRight aria-hidden /></button></footer>}
        </>}
      </SheetContent>
    </Sheet>
  );
}
