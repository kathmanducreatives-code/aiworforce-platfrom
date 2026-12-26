// The report on a narrow window: a sheet over the feed, full screen on a phone. On a wide window the report
// is part of the page instead (IntelligenceDesk).
import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';

export default function DossierPanel({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" data-testid="radar-panel" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} className="rd w-full max-w-full border-l border-white/[0.08] p-0 outline-none sm:max-w-[760px] [&>button]:hidden">
        <SheetTitle className="sr-only">Signal intelligence</SheetTitle>
        <SheetDescription className="sr-only">What happened, the evidence, company fit and actions for one signal</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
