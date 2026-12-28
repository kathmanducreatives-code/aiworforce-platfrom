// The report on a narrow window: a sheet over the feed, full screen on a phone. On a wide window the report
// is part of the page instead (IntelligenceDesk).
import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';

interface Props { /** Where focus goes when it closes; the opener by default. */ onReturnFocus?: () => void; open: boolean; onClose: () => void; children: ReactNode; title?: string; description?: string; testId?: string; /** For a short report: leaves more of the page in view. */ narrow?: boolean }
export default function DossierPanel({ open, onClose, onReturnFocus, children, title = 'Signal intelligence', description = 'What happened, the evidence, company fit and actions for one signal', testId = 'radar-panel', narrow = false }: Props) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" data-testid={testId} onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} onCloseAutoFocus={onReturnFocus ? (e) => { e.preventDefault(); onReturnFocus(); } : undefined} className={`rd w-full max-w-full border-l border-white/[0.08] p-0 outline-none ${narrow ? 'sm:max-w-[600px]' : 'sm:max-w-[760px]'} [&>button]:hidden`}>
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
