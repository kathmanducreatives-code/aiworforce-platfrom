// THE INTELLIGENCE DESK, shared by Signals and the Lead Library: the compact inbox and the report side by side, both part of the page. Each scrolls on
// its own and nothing floats over anything. The inbox can be resized, or put away to read at full width; it
// stays mounted, so filters, search and its scroll position survive.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

const MIN = 280, MAX = 440, START = 336, STEP = 16, KEY = 'agentory:inbox-width';
const clamp = (n: number) => Math.round(Math.min(MAX, Math.max(MIN, n)));
const saved = () => { try { const n = Number(window.localStorage.getItem(KEY)); return n >= MIN && n <= MAX ? n : START; } catch { return START; } };
const store = (n: number) => { try { window.localStorage.setItem(KEY, String(n)); } catch { /* storage blocked: the width lasts for this visit */ } };

interface Props { bar: ReactNode; inbox: ReactNode; expanded: boolean; onExpanded: (v: boolean) => void; onClose: () => void; selectedId: string; children: ReactNode;
  /** What the two columns are called, and the attribute that marks a row. Signals by default. */
  listLabel?: string; reportLabel?: string; itemAttr?: string; testId?: string }

export default function IntelligenceDesk({ bar, inbox, expanded, onExpanded, onClose, selectedId, children, listLabel = 'Signal inbox', reportLabel = 'Signal intelligence', itemAttr = 'data-signal-id', testId = 'radar-panel' }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const report = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(saved);
  const root = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  // Exactly the window's height below the app's own bar, whatever that bar measures.
  useLayoutEffect(() => {
    const on = () => { const el = root.current; if (el) setTop(el.getBoundingClientRect().top + window.scrollY); };
    on(); window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  useEffect(() => { report.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { list.current?.querySelector(`[${itemAttr}="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }, [selectedId, expanded, itemAttr]);
  // Esc steps back once: full width → desk → feed. Menus and text fields keep their own Esc.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target instanceof HTMLElement && e.target.closest('input, textarea, [role=dialog]'))) return;
      if (expanded) onExpanded(false); else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded, onExpanded, onClose]);

  const resize = (n: number) => { const w = clamp(n); setWidth(w); return w; };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget, x = e.clientX, from = width;
    let last = from;
    el.setPointerCapture(e.pointerId);
    const move = (m: globalThis.PointerEvent) => { last = resize(from + m.clientX - x); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); store(last); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowLeft' ? width - STEP : e.key === 'ArrowRight' ? width + STEP : e.key === 'Home' ? MIN : e.key === 'End' ? MAX : null;
    if (to === null) return;
    e.preventDefault(); store(resize(to));
  };

  return (
    <div ref={root} className="sd-desk" data-expanded={expanded} style={{ height: `calc(100dvh - ${top}px)` }}>
      <header className="sd-desk__bar">{bar}</header>
      <div className="sd-desk__cols" style={{ gridTemplateColumns: expanded ? 'minmax(0, 1fr)' : `${width}px minmax(0, 1fr)` }}>
        <div className="sd-inbox" ref={list} hidden={expanded} aria-label={listLabel} role="region">{inbox}</div>
        <section ref={report} tabIndex={-1} className="sd-desk__report" aria-label={reportLabel} data-testid={testId}>
          {!expanded && (
            <div role="separator" aria-orientation="vertical" aria-label="Resize the list" aria-valuenow={width} aria-valuemin={MIN} aria-valuemax={MAX} tabIndex={0}
              className="sd-resize" onPointerDown={onDown} onKeyDown={onKeyDown} onDoubleClick={() => store(resize(START))} title="Drag to resize. Double-click to reset." />
          )}
          {children}
        </section>
      </div>
    </div>
  );
}
