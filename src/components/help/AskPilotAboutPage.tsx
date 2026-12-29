import { useLocation } from 'react-router-dom';
import { HelpCircle } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useAskAgent } from '@/hooks/useAskAgent';
import { getPagePrompt } from './pagePromptRegistry';

interface AskPilotAboutPageProps {
  className?: string;
  variant?: 'ghost' | 'chip';
}

/**
 * Small contextual help button on each major page. Opens Orion's page in the chat with a page-aware question
 * written; the person sends it, on the existing chat path, so Company Brain context goes with it.
 */
export default function AskPilotAboutPage({ className, variant = 'chip' }: AskPilotAboutPageProps) {
  const location = useLocation();
  const { workspaceId } = useWorkspace();
  const ask = useAskAgent();

  const { label, prompt } = getPagePrompt(location.pathname);

  const onClick = () => ask({ agent: 'orion', text: prompt, about: { label: 'this page', actionSource: 'ask_pilot_help', metadata: { page: location.pathname } } });

  const base = 'inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-colors';
  const style = variant === 'chip'
    ? 'ag-btn ag-btn-secondary h-8 px-3 rounded-lg [&>svg]:text-[var(--ag-fg)]'
    : 'text-neutral-400 hover:text-emerald-300';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!workspaceId}
      className={`${base} ${style} disabled:opacity-50 ${className ?? ''}`}
      aria-label={label}
    >
      <HelpCircle className="h-3.5 w-3.5" />
      <span>{label}</span>
    </button>
  );
}
