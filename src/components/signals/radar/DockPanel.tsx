// One contextual panel at a time (signal intelligence, plan detail, Lisa). On wide screens it docks
// beside the content — the page narrows, nothing is covered, and closing gives the space back. On
// laptops below 1280px, tablets and phones it is an accessible sheet (focus trapped, Esc closes;
// full screen on a phone).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';

export const DOCK_MIN_WIDTH = 1280;

/** The desk needs less room than a panel beside the full feed: its inbox is narrow. */
export const DESK_MIN_WIDTH = 1100;

export function useDockable(min = DOCK_MIN_WIDTH) {
  const q = `(min-width: ${min}px)`;
  const [wide, setWide] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(q).matches : true));
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    on(); m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return wide;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the panel. */
  label: string;
  description?: string;
  docked: boolean;
  width?: number;
  children: ReactNode;
  testId?: string;
}

export default function DockPanel({ open, onClose, label, description, docked, width = 460, children, testId }: Props) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open || !docked) return;
    const el = ref.current;
    el?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, docked, onClose]);

  if (docked) {
    if (!open) return null;
    // Fixed, not sticky: the app shell's <main> is an overflow container, so sticky would scroll away.
    // The spacer keeps the panel's width in the layout, so the page narrows instead of being covered.
    return (
      <>
        <div aria-hidden className="shrink-0" style={{ width: width + 24 }} />
        <aside
          ref={ref}
          tabIndex={-1}
          aria-label={label}
          className="rd-surface z-30 flex flex-col overflow-hidden outline-none"
          style={{ width, position: 'fixed', top: 64, right: 24, bottom: 16 }}
          data-testid={testId}
        >
          <button onClick={onClose} className="rd-close absolute right-3 top-3 z-10" aria-label={`Close ${label}`}><X className="h-4 w-4" /></button>
          <div className="rd-panel" style={{ background: 'transparent' }}>{children}</div>
        </aside>
      </>
    );
  }
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="rd w-full max-w-full border-l border-white/[0.08] p-0 sm:max-w-[480px]" data-testid={testId}>
        <SheetTitle className="sr-only">{label}</SheetTitle>
        <SheetDescription className="sr-only">{description ?? label}</SheetDescription>
        <div className="rd-panel">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
