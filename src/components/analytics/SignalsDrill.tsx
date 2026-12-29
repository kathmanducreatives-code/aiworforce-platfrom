// The signals behind a figure or a bar: the Signals page's own row and its own report, in ONE panel. Choosing a
// signal turns the list into that signal's report and "back" returns to the same place in it; a second panel never
// opens. Opening either only reads. A review here is the same saved review as on the Signals page.
import { useCallback, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowUpRight, X } from 'lucide-react';
import { toast } from 'sonner';
import DossierPanel from '@/components/signals/dossier/DossierPanel';
import SignalIntelPanel, { type ReportTab } from '@/components/signals/radar/SignalIntelPanel';
import SignalRow, { type CardReview } from '@/components/signals/radar/SignalRow';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useSignalReviews } from '@/hooks/useSignalReviews';
import type { AnalyticsSignal } from '@/lib/analytics/analyticsModel';
import { safeSourceUrl } from '@/lib/orion/executiveBrief';
import type { Drill } from './RecordsSheet';

const PAGE = 50;

export default function SignalsDrill({ drill, onClose }: { drill: Drill | null; onClose: () => void }) {
  // What was open stays drawn while the panel slides away.
  const last = useRef<Drill | null>(null);
  if (drill) last.current = drill;
  const seq = useRef({ of: last.current, n: 0 });
  if (seq.current.of !== last.current) seq.current = { of: last.current, n: seq.current.n + 1 };
  const [held, setHeld] = useState<string[]>([]);
  const hold = useCallback((id: string, on: boolean) => setHeld((h) => (h.includes(id) === on ? h : on ? [...h, id] : h.filter((x) => x !== id))), []);
  const step = useRef<(() => void) | null>(null); // from a report, Esc goes back to the list
  const close = () => { setHeld([]); onClose(); };
  return (
    <DossierPanel open={!!drill} onClose={close} keep={held.length > 0} onEscape={() => { const back = step.current; back?.(); return !!back; }} title={last.current?.title ?? 'Signals'} description="The signals behind this figure. Choose one to read its intelligence.">
      {last.current && <Signals key={seq.current.n} drill={last.current} step={step} held={held} onHold={hold} onClose={close} />}
    </DossierPanel>
  );
}

function Signals({ drill, step, held, onHold, onClose }: { drill: Drill; step: MutableRefObject<(() => void) | null>; held: string[]; onHold: (id: string, on: boolean) => void; onClose: () => void }) {
  const navigate = useNavigate(), qc = useQueryClient(), { workspaceId } = useWorkspace();
  const { reviewsBySignal, setReview } = useSignalReviews(workspaceId);
  const all = drill.signals ?? [], verified = all.filter((s) => s.verified), rest = all.filter((s) => !s.verified);
  const list = [...verified, ...rest]; // the order on screen is the order "next" follows
  const [n, setN] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tab, setTab] = useState<ReportTab>('overview');
  const body = useRef<HTMLDivElement>(null), place = useRef(0), from = useRef<string | null>(null);
  const at = list.findIndex((s) => s.id === openId);

  const open = (id: string) => { if (!openId) place.current = body.current?.scrollTop ?? 0; setOpenId(id); };
  const back = () => { from.current = openId; setTab('overview'); setOpenId(null); };
  useLayoutEffect(() => { step.current = openId ? back : null; });
  // Back in the list: the same place, with the keyboard on the signal that was read.
  useLayoutEffect(() => {
    if (openId || !from.current || !body.current) return;
    body.current.scrollTop = place.current;
    const row = body.current.querySelector<HTMLElement>(`[data-signal-id="${CSS.escape(from.current)}"]`);
    row?.focus({ preventScroll: true }); row?.scrollIntoView({ block: 'nearest' });
    from.current = null;
  }, [openId]);

  const review = async (id: string, st: CardReview) => {
    try {
      await setReview(id, st);
      toast.success(st === 'ignored' ? 'Signal ignored' : st === 'saved' ? 'Signal saved' : 'Marked reviewed');
      void qc.invalidateQueries({ queryKey: ['analytics', workspaceId, 'reviews'] });
    } catch (e) { toast.error('Review not saved', { description: e instanceof Error ? e.message : 'Nothing was changed.' }); }
  };

  const groups = [{ label: 'Verified', rows: verified, skip: 0 }, { label: 'Not verified', rows: rest, skip: verified.length }].filter((g) => g.rows.length);
  return <>
    <div className="an-sigs" hidden={!!openId}>
      <header>
        <div><h2>{drill.title}</h2><p>{all.length.toLocaleString('en-US')} {all.length === 1 ? 'signal' : 'signals'}{drill.note ? `. ${drill.note}` : ''}</p></div>
        <button type="button" className="rd-close" onClick={onClose} aria-label="Close signals" title="Close (Esc)"><X aria-hidden /></button>
      </header>
      <div className="an-sigs__body" ref={body}>
        {groups.map((g) => g.skip < n && (
          <section key={g.label} aria-label={`${g.label}, ${g.rows.length}`}>
            <h3>{g.label}<span>{g.rows.length}</span></h3>
            <ul>{g.rows.slice(0, n - g.skip).map((s) => (
              <li key={s.id}><SignalRow compact kind={s.type} signal={s.record} reviewStatus={reviewsBySignal[s.id]?.status ?? null} onOpen={() => open(s.id)} /><SourceLink signal={s} /></li>
            ))}</ul>
          </section>
        ))}
        {!all.length && <p className="an-sigs__none">No signals here.</p>}
        {all.length > n && <button type="button" className="an-link" onClick={() => setN(n + PAGE)}>Show {Math.min(PAGE, all.length - n)} more</button>}
      </div>
      {drill.all && <footer><button type="button" className="an-link" onClick={() => navigate(drill.all![1])}>{drill.all[0]}<ArrowRight aria-hidden /></button></footer>}
    </div>
    {list.filter((s) => s.id === openId || held.includes(s.id)).map((s) => (
      <SignalIntelPanel key={s.id} signal={s.record} active={s.id === openId} reviewStatus={reviewsBySignal[s.id]?.status ?? null} onReview={(st) => review(s.id, st)}
        back={{ label: 'All signals', onBack: back }} nav={{ position: at + 1, total: list.length, onPrev: at > 0 ? () => setOpenId(list[at - 1].id) : undefined, onNext: at < list.length - 1 ? () => setOpenId(list[at + 1].id) : undefined }}
        tab={tab} onTab={setTab} onHold={onHold} canAsk={held.length === 0} onClose={onClose} />
    ))}
  </>;
}

/** The website a signal was read from, beside its row: opening it never opens the report. */
function SourceLink({ signal }: { signal: AnalyticsSignal }) {
  const href = safeSourceUrl(signal.url);
  if (!href) return null;
  const site = new URL(href).hostname.replace(/^www\./, '');
  return <a href={href} target="_blank" rel="noopener noreferrer nofollow" title={site}><span>{site}</span><ArrowUpRight aria-hidden /><span className="sr-only"> source for {signal.title}, opens in a new tab</span></a>;
}
