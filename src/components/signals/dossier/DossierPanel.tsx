// The dossier's frame. Wide screens: a resizable split view beside the feed, which stays visible and scrolls on
// its own; "expand" covers the content area while the feed stays mounted underneath (inert), so filters,
// selection and scroll survive. Below 1280px: a sheet, full screen on a phone. Esc: expanded → split → closed.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';

const MIN = 420, STEP = 24, KEY = 'agentory:dossier-width';
/** Room for the sidebar (224) and a readable feed (440). */
const maxFor = (vw: number) => Math.max(MIN, Math.min(920, vw - 664));
export const startWidth = (vw: number) => Math.min(maxFor(vw), Math.round(Math.min(680, Math.max(540, vw * 0.42))));
const saved = () => { try { const n = Number(window.localStorage.getItem(KEY)); return Number.isFinite(n) && n >= MIN ? n : null; } catch { return null; } };

interface Props { open: boolean; onClose: () => void; docked: boolean; expanded: boolean; onExpanded: (v: boolean) => void; children: ReactNode }

export default function DossierPanel({ open, onClose, docked, expanded, onExpanded, children }: Props) {
  const aside = useRef<HTMLElement>(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  const [chosen, setChosen] = useState<number | null>(saved);
  const [left, setLeft] = useState(0);
  const max = maxFor(vw);
  const width = Math.min(max, Math.max(MIN, chosen ?? startWidth(vw)));

  useEffect(() => { const on = () => setVw(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  // The content area's left edge follows the sidebar, collapsed or not.
  useEffect(() => {
    const main = aside.current?.closest('main');
    if (!open || !docked || !main) return;
    const on = () => setLeft(main.getBoundingClientRect().left);
    on(); const ro = new ResizeObserver(on); ro.observe(main);
    return () => ro.disconnect();
  }, [open, docked]);

  const escape = useCallback(() => { if (expanded) onExpanded(false); else onClose(); }, [expanded, onExpanded, onClose]);
  useEffect(() => {
    if (!open || !docked) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) escape(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, docked, escape]);
  useEffect(() => { if (open && docked) aside.current?.focus({ preventScroll: true }); }, [open, docked]);

  const resize = (w: number) => { const n = Math.round(Math.min(max, Math.max(MIN, w))); setChosen(n); return n; };
  const store = (w: number) => { try { window.localStorage.setItem(KEY, String(w)); } catch { /* storage blocked: the width lasts for this visit */ } };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget, x = e.clientX, from = width;
    let last = from;
    el.setPointerCapture(e.pointerId);
    const move = (m: globalThis.PointerEvent) => { last = resize(from + x - m.clientX); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); store(last); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowLeft' ? width + STEP : e.key === 'ArrowRight' ? width - STEP : e.key === 'Home' ? MIN : e.key === 'End' ? max : null;
    if (to === null) return;
    e.preventDefault(); store(resize(to));
  };

  if (!docked) {
    return (
      <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
        <SheetContent side="right" data-testid="radar-panel" onEscapeKeyDown={(e) => { e.preventDefault(); escape(); }}
          className={`rd w-full max-w-full border-l border-white/[0.08] p-0 [&>button]:hidden ${expanded ? 'sm:max-w-full' : 'sm:max-w-[640px]'}`}>
          <SheetTitle className="sr-only">Signal intelligence</SheetTitle>
          <SheetDescription className="sr-only">What happened, the evidence, company fit and actions for one signal</SheetDescription>
          {children}
        </SheetContent>
      </Sheet>
    );
  }
  if (!open) return null;
  return (
    <>
      {/* Keeps the panel's width in the layout, so the feed narrows and never sits under it. */}
      <div aria-hidden className="shrink-0" style={{ width: width + 24 }} />
      <aside ref={aside} tabIndex={-1} aria-label="Signal intelligence" data-testid="radar-panel" className="sd-shell" style={expanded ? { left: left + 24 } : { width }}>
        {!expanded && (
          <div role="separator" aria-orientation="vertical" aria-label="Resize signal intelligence" aria-valuenow={width} aria-valuemin={MIN} aria-valuemax={max} tabIndex={0}
            className="sd-resize" onPointerDown={onDown} onKeyDown={onKeyDown} onDoubleClick={() => { setChosen(null); store(0); }} title="Drag to resize. Double-click to reset." />
        )}
        {children}
      </aside>
    </>
  );
}
