// The report on a narrow window: a sheet over the feed, full screen on a phone. On a wide window the report
// is part of the page instead (IntelligenceDesk).
import { useRef, type ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useOptionalChatWorkspace } from '@/contexts/ChatWorkspaceContext';

interface Props { /** Where focus goes when it closes; the opener by default. */ onReturnFocus?: () => void; open: boolean; onClose: () => void; children: ReactNode; title?: string; description?: string; testId?: string; /** For a short report: leaves more of the page in view. */ narrow?: boolean; /** Something here would be lost by stepping aside (a plan, a run, a check). */ keep?: boolean; /** Esc steps back inside the sheet first: true when it did. */ onEscape?: () => boolean }
export default function DossierPanel({ open, onClose, onReturnFocus, children, title = 'Signal intelligence', description = 'What happened, the evidence, company fit and actions for one signal', testId = 'radar-panel', narrow = false, keep = false, onEscape }: Props) {
  // The chat opens under a sheet, and a sheet keeps the keyboard: it steps aside while the chat is open and is
  // back, on the same record, when the chat closes.
  const chat = useOptionalChatWorkspace();
  const chatOpen = !!chat && chat.mode !== 'closed';
  const aside = useRef(chatOpen);
  aside.current = chatOpen;
  return (
    <Sheet open={open && (keep || !chatOpen)} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" data-testid={testId} onEscapeKeyDown={(e) => { if (onEscape?.()) e.preventDefault(); }} onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} onCloseAutoFocus={(e) => { if (aside.current) e.preventDefault(); else if (onReturnFocus) { e.preventDefault(); onReturnFocus(); } }} className={`rd ag-smoked--sheet w-full max-w-full border-l p-0 outline-none ${narrow ? 'sm:max-w-[600px]' : 'sm:max-w-[760px]'} [&>button]:hidden`}>
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
