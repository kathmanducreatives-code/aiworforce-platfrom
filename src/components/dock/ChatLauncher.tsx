import { MessageSquare } from 'lucide-react';
import { useOptionalChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { cn } from '@/lib/utils';

/**
 * The way into Workforce Chat on a phone: an icon in the mobile header. On desktop the sidebar's
 * Workforce Chat row does this. The chat itself (ChatWorkspace) owns the composer; this only opens
 * it. ⌘J does the same from anywhere.
 */
export default function ChatLauncher({ className }: { className?: string }) {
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
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors',
        'hover:bg-white/[0.04] hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40',
        className,
      )}
    >
      <MessageSquare className="h-4 w-4" aria-hidden />
    </button>
  );
}
