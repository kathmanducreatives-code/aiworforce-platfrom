import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { HelpCircle, Loader2 } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { sendAgentCommand } from '@/lib/agentCommand';
import { getPagePrompt } from './pagePromptRegistry';

interface AskPilotAboutPageProps {
  className?: string;
  variant?: 'ghost' | 'chip';
}

/**
 * Small contextual help button on each major page. Opens a chat with Pilot
 * seeded with a page-aware prompt. Uses the existing pilotChat path so
 * Company Brain context propagates automatically.
 */
export default function AskPilotAboutPage({ className, variant = 'chip' }: AskPilotAboutPageProps) {
  const location = useLocation();
  const { workspaceId } = useWorkspace();
  const [busy, setBusy] = useState(false);

  const { label, prompt } = getPagePrompt(location.pathname);

  const onClick = async () => {
    if (!workspaceId || busy) return;
    setBusy(true);
    try {
      // A page entry: starts its own conversation and opens the chat on it (no conversation needed).
      await sendAgentCommand(prompt, { action_source: 'ask_pilot_help', metadata: { page: location.pathname } });
    } finally {
      setBusy(false);
    }
  };

  const base = 'inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-colors';
  const style = variant === 'chip'
    ? 'ag-btn ag-btn-secondary h-8 px-3 rounded-lg [&>svg]:text-emerald-300/90'
    : 'text-neutral-400 hover:text-emerald-300';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || !workspaceId}
      className={`${base} ${style} disabled:opacity-50 ${className ?? ''}`}
      aria-label={label}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <HelpCircle className="h-3.5 w-3.5" />}
      <span>{label}</span>
    </button>
  );
}
