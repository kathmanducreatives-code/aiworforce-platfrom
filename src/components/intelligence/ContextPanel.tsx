// The contextual intelligence panel: what it shows for a company, a source or a signal. The layout decides
// where it sits (docked column, overlay drawer, full-screen sheet); this owns the content, the header,
// focus on open and Escape to close.
import { useEffect, useRef } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { useIntelligence, type CompanyTab, type PanelTarget } from './context';
import { CompanyPanelBody } from './company';
import { EvidenceDetail } from './evidence';
import { SignalCard } from './signals';
import { EntityRef, Empty } from './primitives';

export function ContextPanel({ target, onClose, onBack, canBack, onTab, mode }: {
  target: PanelTarget; onClose: () => void; onBack?: () => void; canBack?: boolean; onTab: (t: CompanyTab) => void; mode: 'docked' | 'drawer' | 'sheet';
}) {
  const { data } = useIntelligence();
  const ref = useRef<HTMLDivElement>(null);
  const label = target.kind === 'company' ? data.companies[target.account_id]?.name ?? 'Company'
    : target.kind === 'evidence' ? `Source ${target.ref.replace('E', '')}` : 'Signal';

  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [target]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Escape inside a text field in the panel clears focus first; a second Escape closes.
      const a = document.activeElement as HTMLElement | null;
      if (a && ref.current?.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) { a.blur(); return; }
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div ref={ref} className="ix-panel" data-mode={mode} tabIndex={-1} role={mode === 'docked' ? 'complementary' : 'dialog'} aria-modal={mode === 'docked' ? undefined : true} aria-label={`${label} — intelligence`}>
      <div className="ix-panel__bar">
        {canBack ? <button type="button" className="ix-iconbtn" onClick={onBack} aria-label="Back"><ArrowLeft aria-hidden /></button> : <span />}
        <span className="ix-panel__bartitle">{mode === 'sheet' ? label : ''}</span>
        <button type="button" className="ix-iconbtn" onClick={onClose} aria-label="Close panel (Esc)" title="Close (Esc)"><X aria-hidden /></button>
      </div>
      <div className="ix-panel__scroll">
        {target.kind === 'company' && <CompanyPanelBody account_id={target.account_id} tab={target.tab ?? 'overview'} onTab={onTab} />}
        {target.kind === 'evidence' && <EvidenceDetail refId={target.ref} />}
        {target.kind === 'signal' && (data.signals[target.id]
          ? <div className="ix-cpanel"><div className="ix-cpanel__body"><p className="ix-label">Signal about <EntityRef account_id={data.signals[target.id].account_id} /></p><SignalCard signal={data.signals[target.id]} /></div></div>
          : <Empty>This signal is not available.</Empty>)}
      </div>
    </div>
  );
}
