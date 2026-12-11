import { MessageSquare } from 'lucide-react';
import { useOptionalChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { cn } from '@/lib/utils';

/**
 * The one way into Workforce Chat outside the dashboard: a compact button in the
 * top bar (desktop) or the mobile header. It replaced the floating CommandDock,
 * which sat over page content on every route. The chat itself (ChatWorkspace)
 * owns the composer; this only opens it. ⌘J does the same from anywhere.
 */
export default function ChatLauncher({ compact = false, className }: { compact?: boolean; className?: string }) {
  const chat = useOptionalChatWorkspace();
  if (!chat) return null;
  return (
    <button
      type="button"
      data-tour="command-dock"
      data-testid="chat-launcher"
      onClick={() => chat.open()}
      aria-label="Open Workforce Chat"
      title="Workforce Chat (⌘J)"
      className={cn(
        'group inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] text-neutral-300 transition-colors',
        'hover:border-emerald-500/25 hover:bg-white/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500/40',
        compact ? 'h-8 w-8 justify-center' : 'h-8 px-3',
        className,
      )}
    >
      <MessageSquare className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
      {!compact && (
        <>
          <span className="text-[12px] font-medium">Workforce chat</span>
          <kbd className="rounded border border-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] text-[var(--ag-fg-3)]">⌘J</kbd>
        </>
      )}
    </button>
  );
}
