import MarkdownText from './MarkdownText';
import { Fragment, useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowDown, Copy, Check, AlertCircle } from 'lucide-react';
import { useChatConversation } from '@/hooks/useChatConversation';
import { useChatWorkspace, type LeadResultsPanelMeta } from '@/contexts/ChatWorkspaceContext';
import { resolveAgent, resolveAgentFromMetadata } from '@/lib/agentResolver';
import { cn } from '@/lib/utils';
import ExecutionPlanCard from './plan/ExecutionPlanCard';
import ClarificationCard from './bubbles/ClarificationCard';
import LeadIntakeCard, { type LeadIntakeFormPayload } from './bubbles/LeadIntakeCard';
import LeadSourceCard, { type LeadSourceSelectorPayload } from './bubbles/LeadSourceCard';
import PostLeadActionsCard, { type PostLeadActionsCardPayload } from './bubbles/PostLeadActionsCard';
import WorkflowConfirmationCard from './bubbles/WorkflowConfirmationCard';
import ResumeRunCard from './bubbles/ResumeRunCard';
import BetaAccessCard from './bubbles/BetaAccessCard';
import VerifyLeadsPanel from '@/components/discovery/VerifyLeadsPanel';
import InterpretationPill from './bubbles/InterpretationPill';
import SafetyChip from './bubbles/SafetyChip';
import OrionEvidencePanel from './bubbles/OrionEvidencePanel';
import OrionRecommendationsPanel from './bubbles/OrionRecommendationsPanel';
import OrionCardFeedback from './bubbles/OrionCardFeedback';
import OrionDraftChip from './bubbles/OrionDraftChip';
import MemoryOfferCard from './bubbles/MemoryOfferCard';
import AgentAvatar from './agents/AgentAvatar';
import AgentTypingIndicator from './AgentTypingIndicator';
import EmptyState from './EmptyState';
import AgentWelcome from './AgentWelcome';
import { agentExperience } from '@/lib/agentExperience/experience';
import { USER_BUBBLE } from './bubbles/messageStyles';
import { dispatchChatAction } from '@/lib/chatActions';
import WorkforceMissionCard, { isWorkforceMission } from './plan/WorkforceMissionCard';
import { startedCardIds, cardStartOutcomes } from '@/lib/chat/startedCards';
import type { VerifySelection } from '@/lib/leadVerification';

/** pilot-chat's `lead_verification` reply metadata: the existing leads ATLAS offers to verify. */
type LeadVerificationMeta = { selection?: VerifySelection };

/** An agent's ordinary answer sits on the canvas (no box); identity lives in the header. */
const AGENT_TEXT = 'chat-message-bubble ag-prose';
/** Agent content is indented under the name on wider screens; full width on phones. */
const AGENT_INDENT = 'ag-agent-body pl-0 sm:pl-10';

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { void navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-[var(--ag-text-2)] hover:bg-white/[0.05] hover:text-[var(--ag-text)] transition-colors"
      aria-label={copied ? 'Copied' : `${label} message`}
      type="button"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}


interface Props {
  conversationId: string;
  agentSlug: string;
  pendingUserText?: string | null;
  awaitingReply?: boolean;
}

export default function ChatView({ conversationId, agentSlug, pendingUserText, awaitingReply }: Props) {
  const { messages, state, retry } = useChatConversation(conversationId);
  const { openWorkbench } = useChatWorkspace();
  const openedPanelsRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  // Follow new messages only while the reader is at the bottom; otherwise offer "Jump to latest".
  const atBottomRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  

  // Workflow cards a Start has already approved — from the messages, so a
  // remounted card cannot offer Start again.
  const startedCards = startedCardIds(messages);
  // R1.2.1: what the backend answered to each Start (a refusal is not a start).
  const startOutcomes = cardStartOutcomes(messages);

  // Hide pending user text once it appears in real messages
  const showPending = pendingUserText && !messages.some(
    (m) => m.role === 'user' && m.content === pendingUserText,
  );

  // Auto-open the Workbench (Lead Results) when a message arrives with a
  // ui_panel hint. Guarded per message id so we don't reopen after the user
  // closes the panel.
  useEffect(() => {
    for (const m of messages) {
      const meta = (m.metadata ?? null) as Record<string, any> | null;
      const panel = meta?.ui_panel as LeadResultsPanelMeta | undefined;
      if (panel && panel.kind === 'lead_results' && !openedPanelsRef.current.has(m.id)) {
        openedPanelsRef.current.add(m.id);
        openWorkbench({
          planId: panel.plan_id,
          // THE FULL OWNERSHIP CHAIN: conversation → task → plan.
          //
          // This used to omit `taskId`, so `useWorkbenchData` could never find
          // the task row and the panel could not read the incremental progress
          // the engine had written to `tasks.result.workbench_progress`. Task
          // 41342269 had recorded 25 discovered companies and the Workbench
          // showed "Accounts found: 0".
          taskId: (meta?.task_id as string | undefined) ?? null,
          panel,
          conversationId: m.conversation_id ?? conversationId,
        });
      }
    }
  }, [messages, openWorkbench, conversationId]);

  const lastRole = messages[messages.length - 1]?.role;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The reader's own message always brings the thread to the bottom.
    if (atBottomRef.current || lastRole === 'user' || showPending) {
      const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollTo({ top: el.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
      setShowJump(false);
    } else {
      setShowJump(true);
    }
  }, [messages.length, awaitingReply, showPending, lastRole]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    atBottomRef.current = bottom;
    if (bottom) setShowJump(false);
  };
  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    atBottomRef.current = true; setShowJump(false);
  };

  const lastIsUser = (messages[messages.length - 1]?.role === 'user') || !!showPending;

  // Track the prior agent so we can render a Slack-style handoff divider
  // between two consecutive agent messages from different team members.
  let prevAgentSlug: string | null = null;

  // A NEW CHAT OPENS ON THE WELCOME SCREEN. "New chat" creates a conversation
  // and opens it, so the workspace's own empty view never shows; a loaded
  // conversation with nothing in it rendered a blank pane. Only once loading
  // has settled on "empty" — an existing conversation never flashes it — and
  // the first message (sent, pending or awaited) replaces it.
  if (state === 'empty' && messages.length === 0 && !showPending && !awaitingReply) {
    const experience = agentExperience(agentSlug);
    return experience ? <AgentWelcome slug={agentSlug} experience={experience} /> : <EmptyState />;
  }
  // First load: a quiet skeleton in the shape of the thread (no spinner jump).
  if (state === 'loading' && messages.length === 0 && !showPending) {
    return (
      <div className="flex-1 overflow-hidden" aria-busy="true" aria-label="Loading conversation" data-testid="chat-loading">
        <div className="ag-thread px-4 sm:px-6 pt-8 space-y-8">
          <div className="flex justify-end"><div className="h-10 w-56 rounded-[18px] bg-white/[0.05] motion-safe:animate-pulse" /></div>
          <div className="space-y-3">
            <div className="flex items-center gap-2.5"><div className="h-7 w-7 rounded-full bg-white/[0.06]" /><div className="h-3.5 w-24 rounded bg-white/[0.06]" /></div>
            <div className="sm:pl-10 space-y-2.5">
              {[92, 84, 88, 60].map((w, i) => <div key={i} className="h-3.5 rounded bg-white/[0.05] motion-safe:animate-pulse" style={{ width: `${w}%` }} />)}
            </div>
          </div>
        </div>
      </div>
    );
  }
  // The conversation could not be read: say so and offer the real retry.
  if (state === 'error' && messages.length === 0 && !showPending) {
    return (
      <div className="flex-1 flex items-center justify-center px-6" data-testid="chat-load-error">
        <div className="max-w-sm text-center" role="alert">
          <AlertCircle className="mx-auto h-5 w-5 text-[var(--ag-danger)]" aria-hidden />
          <p className="mt-3 text-[15px] font-medium text-[var(--ag-text)]">This conversation didn't load</p>
          <p className="mt-1 text-[13.5px] leading-[1.55] text-[var(--ag-text-2)]">Your messages are safe. Check your connection, then try again.</p>
          <button type="button" onClick={retry} className="mt-4 inline-flex h-9 items-center rounded-full border border-[var(--ag-border)] px-4 text-[13px] text-[var(--ag-text)] hover:bg-white/[0.05] transition-colors">
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
    <div ref={scrollRef} onScroll={onScroll} className="ag-chat-scroll flex-1 overflow-y-auto" data-testid="chat-scroll">
    <div className="ag-thread px-4 sm:px-6 pt-8 pb-10" role="log" aria-label="Conversation" aria-live="polite">
      {messages.map((m) => {
        if (m.role === 'user') {
          const gap = prevAgentSlug === null && m !== messages[0] ? 'mt-3' : 'mt-6';
          prevAgentSlug = null;
          return (
            <div key={m.id} className={cn('group flex justify-end items-start gap-2 first:mt-0', gap)}>
              <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity pt-1.5">
                <CopyButton text={m.content} label="Copy" />
              </div>
              <div className={USER_BUBBLE}>
                {m.content}
              </div>
            </div>
          );
        }
        const meta0 = (m.metadata ?? null) as Record<string, any> | null;
        const msgProfile = resolveAgentFromMetadata(meta0, m.agent_slug ?? agentSlug, m.content);
        const slug = msgProfile.id;
        const name = msgProfile.name;
        const role = msgProfile.role;

        const meta = meta0;
        const planMeta = meta && meta.type === 'execution_plan' && typeof meta.plan_id === 'string'
          ? meta as { plan_id: string; plan_title?: string; task_count?: number; agents?: string[]; connector_limitations?: string[] }
          : null;
        const toolInput = (meta?.tool_input ?? null) as Record<string, any> | null;
        const uiFormKind = meta && meta.ui_form ? (meta.ui_form as any).kind : null;
        const leadForm = uiFormKind === 'lead_intake' ? (meta!.ui_form as LeadIntakeFormPayload) : null;
        const leadSelector = uiFormKind === 'lead_source_selector' ? (meta!.ui_form as LeadSourceSelectorPayload) : null;
        const postLeadCard = meta && meta.ui_card && (meta.ui_card as any).kind === 'post_lead_actions'
          ? (meta.ui_card as PostLeadActionsCardPayload)
          : null;
        const uiActions = Array.isArray(meta?.ui_actions)
          ? (meta!.ui_actions as Array<{ label: string; message: string }>)
          : null;
        const isClarification =
          !!meta &&
          (meta.clarification === true || meta.needs_clarification === true || !!meta.pending_clarification) &&
          (toolInput?.people_action || toolInput?.companies_action || toolInput?.agency_action ||
            meta.people_action || meta.companies_action || meta.agency_action);
        const peopleAction = toolInput?.people_action ?? meta?.people_action ?? null;
        const companiesAction = toolInput?.companies_action ?? meta?.companies_action ?? null;
        const agencyAction = toolInput?.agency_action ?? meta?.agency_action ?? null;
        const showPennSafety = slug === 'penn';

        const handoffFrom = prevAgentSlug && prevAgentSlug !== slug ? prevAgentSlug : null;
        // Consecutive answers from the same agent form one group: the header is shown once.
        const grouped = prevAgentSlug === slug;
        prevAgentSlug = slug;

        return (
          <Fragment key={m.id}>
            {handoffFrom && <HandoffDivider fromSlug={handoffFrom} toSlug={slug} />}
            <article className={cn('group first:mt-0', grouped ? 'mt-4' : 'mt-8')} aria-label={`${name} said`} data-agent={slug}>
              {!grouped && (
                <header className="flex items-center gap-2.5 mb-2">
                  <AgentAvatar slug={slug} size="sm" />
                  <span className="text-[14px] font-semibold text-[var(--ag-text)]" data-testid="agent-name">{name}</span>
                  <span aria-hidden className="h-1 w-1 rounded-full bg-[var(--ag-fg-4)]" />
                  <span className="text-[12px] text-[var(--ag-text-2)] truncate">{role}</span>
                </header>
              )}
              <div className={cn('min-w-0', AGENT_INDENT)}>
                {m.is_error ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[rgb(229_134_123/0.28)] bg-[rgb(229_134_123/0.06)] px-3.5 py-3 text-[14.5px] leading-[1.6] text-[var(--ag-text)]" role="alert" data-testid="agent-error">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ag-danger)]" aria-hidden />
                    <div className={AGENT_TEXT}><MarkdownText text={m.content} /></div>
                  </div>
                ) : (
                  <div className={AGENT_TEXT}>
                    {/* Every reply is Markdown-aware: lists, tables, briefs and plans render as such. */}
                    <MarkdownText text={m.content} />
                  </div>
                )}
                {meta?.orion_draft && <OrionDraftChip metadata={meta} />}
                {meta?.memory_offer && <MemoryOfferCard metadata={meta} />}
                {meta?.orion_recommendations && <OrionRecommendationsPanel metadata={meta} feedback={(c) => <OrionCardFeedback c={c} />} />}
                {meta?.orion_evidence && <OrionEvidencePanel metadata={meta} />}
                {showPennSafety && (
                  <div className="mt-1.5"><SafetyChip /></div>
                )}
                {toolInput && (toolInput.business_goal || toolInput.intent || toolInput.selected_actor_key || toolInput.execution_mode) && !isClarification && !planMeta && (
                  <InterpretationPill
                    businessGoal={toolInput.business_goal ?? null}
                    intent={toolInput.intent ?? null}
                    selectedActorKey={toolInput.selected_actor_key ?? null}
                    executionMode={toolInput.execution_mode ?? null}
                  />
                )}
                {leadSelector && (
                  <div className="mt-2">
                    <LeadSourceCard payload={leadSelector} conversationId={m.conversation_id} />
                  </div>
                )}
                {postLeadCard && (
                  <div className="mt-2">
                    <PostLeadActionsCard payload={postLeadCard} conversationId={m.conversation_id} />
                  </div>
                )}
                {leadForm && (
                  <div className="mt-2">
                    <LeadIntakeCard payload={leadForm} conversationId={m.conversation_id} />
                  </div>
                )}
                {uiActions && uiActions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Suggested next steps">
                    {uiActions.map((a, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => dispatchChatAction({ text: a.message, conversation_id: m.conversation_id, action_source: 'ui_actions_button' })}
                        className="ag-followup"
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                )}
                {isClarification && !leadForm && !leadSelector && (
                  <div className="mt-2">
                    <ClarificationCard
                      // The question is the message itself, shown just above — the card carries the choices.
                      question=""
                      peopleAction={peopleAction}
                      companiesAction={companiesAction}
                      agencyAction={agencyAction}
                      conversationId={m.conversation_id}
                    />
                  </div>
                )}
                {planMeta && (
                  <div className="ag-wide">
                  <ExecutionPlanCard
                    planId={planMeta.plan_id}
                    meta={{
                      plan_title: planMeta.plan_title,
                      task_count: planMeta.task_count,
                      agents: planMeta.agents,
                      connector_limitations: planMeta.connector_limitations,
                    }}
                  />
                  </div>
                )}
                {meta && meta.kind === 'run_checkpoint' && meta.task_id && meta.plan_id
                  && meta.continuation_owner !== 'v2_queue' && (
                  <ResumeRunCard
                    taskId={String(meta.task_id)}
                    planId={String(meta.plan_id)}
                    conversationId={m.conversation_id}
                    summary={typeof meta.checkpoint_summary === 'string'
                      ? meta.checkpoint_summary : null}
                  />
                )}
                {/* Pilot's "no credits yet" reply to a paid Start (private beta): file the
                    request here, then show where it stands. */}
                {meta && meta.credits_required === true && <BetaAccessCard />}
                {/* "@ATLAS verify the companies from my previous discovery": the plan card, never a new search. */}
                {meta && meta.type === 'lead_verification' && (meta.lead_verification as LeadVerificationMeta | undefined)?.selection && (
                  <div className="ag-wide"><VerifyLeadsPanel selection={(meta.lead_verification as Required<LeadVerificationMeta>).selection} title="Verify the companies from your previous discovery" waitForClick /></div>
                )}
                {/* One request, several agents: the mission with its dependencies, approvals and blockers. */}
                {meta && meta.type === 'workforce_mission' && isWorkforceMission(meta.workforce_mission) && (
                  <div className="ag-wide"><WorkforceMissionCard mission={meta.workforce_mission}
                    onResume={() => window.dispatchEvent(new CustomEvent('chat:send', { detail: 'Resume the previous incomplete mission.' }))} /></div>
                )}
                {meta && meta.type === 'workflow_confirmation' && meta.workflow_confirmation && (
                  <div className="mt-2">
                    <WorkflowConfirmationCard
                      payload={meta.workflow_confirmation as any}
                      conversationId={m.conversation_id}
                      messageId={m.id}
                      alreadyStarted={startedCards.has(m.id)}
                      startOutcome={startOutcomes.get(m.id)}
                    />
                  </div>
                )}
                <div className="mt-1 -ml-2 flex h-7 items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity" data-testid="message-actions">
                  <CopyButton text={m.content} />
                </div>
              </div>
            </article>
          </Fragment>
        );
      })}

      {showPending && (
        <div className="mt-8 flex justify-end">
          <div className={cn(USER_BUBBLE, 'opacity-70')} aria-label="Sending">
            {pendingUserText}
          </div>
        </div>
      )}

      {awaitingReply && lastIsUser && (
        <div className="mt-8"><AgentTypingIndicator slug={agentSlug} /></div>
      )}
    </div>
    </div>
      {showJump && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-[var(--ag-border)] bg-[var(--ag-composer)] px-3.5 py-1.5 text-[12.5px] text-[var(--ag-text)] shadow-[0_6px_20px_-8px_rgb(0_0_0/0.6)] hover:border-[var(--ag-border-strong)] transition-colors"
          data-testid="jump-to-latest"
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden /> Jump to latest
        </button>
      )}
    </div>
  );
}

function HandoffDivider({ fromSlug, toSlug }: { fromSlug: string; toSlug: string }) {
  const from = resolveAgent(fromSlug);
  const to = resolveAgent(toSlug);
  return (
    <div className="mt-8 flex items-center gap-2 py-0.5 select-none text-[12px] text-[var(--ag-text-2)]" aria-label={`Handoff from ${from.name} to ${to.name}`}>
      <span className="h-px flex-1 bg-[var(--ag-border)]" aria-hidden />
      <AgentAvatar slug={from.id} size="xs" ring={false} />
      <span>{from.name}</span>
      <ArrowRight className="h-3 w-3 text-[var(--ag-fg-4)]" aria-hidden />
      <AgentAvatar slug={to.id} size="xs" ring={false} />
      <span className="text-[var(--ag-text)]">{to.name}</span>
      <span className="h-px flex-1 bg-[var(--ag-border)]" aria-hidden />
    </div>
  );
}
