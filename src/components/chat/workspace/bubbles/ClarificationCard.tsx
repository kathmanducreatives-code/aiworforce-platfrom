import { Users, Building2, Briefcase, HelpCircle, ArrowRight } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface ActionMeta {
  tool_name?: string | null;
  selected_actor_key?: string | null;
  location?: string | null;
  max_results?: number | null;
  role_keywords?: string[] | null;
  query?: string | null;
}

import { dispatchChatAction } from '@/lib/chatActions';

interface Props {
  question: string;
  peopleAction?: ActionMeta | null;
  companiesAction?: ActionMeta | null;
  agencyAction?: ActionMeta | null;
  conversationId: string | null;
}

function sendReply(text: string, conversationId: string | null) {
  dispatchChatAction({ text, conversation_id: conversationId, action_source: 'clarification_card' });
}

function preview(a: ActionMeta | null | undefined): string {
  if (!a) return '';
  const parts: string[] = [];
  if (a.selected_actor_key) parts.push(a.selected_actor_key);
  else if (a.tool_name) parts.push(a.tool_name);
  if (a.location) parts.push(a.location);
  if (typeof a.max_results === 'number') parts.push(`${a.max_results} results`);
  return parts.join(' · ');
}

function Option({
  icon: Icon,
  label,
  sub,
  reply,
  disabled,
  disabledHint,
  conversationId,
}: {
  icon: any;
  label: string;
  sub: string;
  reply: string;
  disabled?: boolean;
  disabledHint?: string;
  conversationId: string | null;
}) {
  const btn = (
    <button
      type="button"
      disabled={disabled}
      onClick={() => !disabled && sendReply(reply, conversationId)}
      className={`group w-full text-left rounded-lg border px-3 py-2.5 transition-colors flex items-center gap-3 ${
        disabled
          ? 'border-white/[0.04] bg-white/[0.01] text-[var(--ag-fg-4)] cursor-not-allowed'
          : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.07] hover:border-white/20'
      }`}
    >
      <span
        className={`h-7 w-7 rounded-md flex items-center justify-center shrink-0 ${
          disabled ? 'bg-white/[0.03] text-[var(--ag-fg-4)]' : 'bg-white/[0.04] text-tone-pos'
        }`}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className={`text-[13px] font-medium ${disabled ? 'text-[var(--ag-fg-3)]' : 'text-[var(--ag-fg)]'}`}>{label}</div>
        {sub && <div className="text-[12px] text-[var(--ag-fg-3)] truncate mt-0.5">{sub}</div>}
      </div>
      {!disabled && (
        <ArrowRight className="h-3.5 w-3.5 text-[var(--ag-fg-4)] group-hover:text-tone-pos transition-colors shrink-0" />
      )}
    </button>
  );
  if (disabled && disabledHint) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{btn}</TooltipTrigger>
        <TooltipContent side="top">{disabledHint}</TooltipContent>
      </Tooltip>
    );
  }
  return btn;
}

export default function ClarificationCard({
  question,
  peopleAction,
  companiesAction,
  agencyAction,
  conversationId,
}: Props) {
  const any = peopleAction || companiesAction || agencyAction;
  if (!any) return null;

  return (
    <div className="ag-card p-4 sm:p-5">
      <div className="ag-card__eyebrow">
        <HelpCircle className="h-3.5 w-3.5 text-tone-info" aria-hidden />
        Orion needs one decision
      </div>
      {question && (
        <div className="mt-1.5 mb-3.5 text-[14px] leading-[1.6] text-[var(--ag-fg)]">{question}</div>
      )}
      <div className="space-y-2">
        {peopleAction && (
          <Option
            icon={Users}
            label="Individual profiles"
            sub={preview(peopleAction)}
            reply="individual profiles"
            conversationId={conversationId}
          />
        )}
        {companiesAction && (
          <Option
            icon={Building2}
            label="Companies hiring"
            sub={preview(companiesAction)}
            reply="companies hiring"
            conversationId={conversationId}
          />
        )}
        {agencyAction && (
          <Option
            icon={Briefcase}
            label="Agencies / dev partners"
            sub={agencyAction.tool_name ? preview(agencyAction) : 'No dedicated sourcing yet'}
            reply="agencies"
            disabled={!agencyAction.tool_name}
            disabledHint="Dedicated agency sourcing isn't configured — Orion will offer a workaround."
            conversationId={conversationId}
          />
        )}
      </div>
    </div>
  );
}
