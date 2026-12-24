// ORION card feedback (W7, 2026-12-24): "Good fit" / "Not a fit" tells the Company Brain what a person
// thinks of a REAL company. It records one decision event (the server reads the company's stored
// details); a pattern across many decisions is only PROPOSED for review on the Company Brain page.
// It never changes the recommendation list, approves, contacts or spends.
import { useRef, useState } from 'react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import { recordDecisionEvent, newIdempotencyKey } from '@/lib/companyBrain/memoryApi';
import { cardFeedbackAllowed, decisionResultText } from '@/lib/companyBrain/decisionEvents';
import type { OrionCardView } from '@/lib/chat/orionRecommendations';

const PILL = 'rounded-full border px-1.5 py-[1px] text-[11px]';
const TONE = {
  good: 'bg-emerald-400/15 text-emerald-200 border-emerald-300/30',
  bad: 'bg-rose-400/15 text-rose-200 border-rose-300/30',
  muted: 'bg-zinc-400/10 text-zinc-300 border-zinc-300/20',
};

export default function OrionCardFeedback({ c }: { c: OrionCardView }) {
  const { workspaceId } = useWorkspace();
  const { canEditBrain } = useWorkspaceRole();
  const [state, setState] = useState<{ busy: boolean; chosen: 'accepted' | 'rejected' | null; text: string | null }>({ busy: false, chosen: null, text: null });
  // One key per verdict per card: a double-click is one decision.
  const keys = useRef({ accepted: newIdempotencyKey(), rejected: newIdempotencyKey() });
  if (!workspaceId || !cardFeedbackAllowed(c, canEditBrain)) return null;
  const send = async (outcome: 'accepted' | 'rejected') => {
    setState({ busy: true, chosen: outcome, text: null });
    const r = await recordDecisionEvent(workspaceId, { subjectKind: 'recommendation', subjectRef: c.domain!, outcome, surface: 'orion_card', idempotencyKey: keys.current[outcome] });
    setState({ busy: false, chosen: r.recorded ? outcome : null, text: decisionResultText(r) });
  };
  const btn = (outcome: 'accepted' | 'rejected', label: string) => (
    <button type="button" disabled={state.busy} onClick={() => void send(outcome)} aria-pressed={state.chosen === outcome}
      data-testid={`orion-rec-feedback-${outcome}`}
      className={`${PILL} ${state.chosen === outcome ? (outcome === 'accepted' ? TONE.good : TONE.bad) : TONE.muted} hover:text-[var(--ag-fg)] disabled:opacity-60`}>
      {label}
    </button>
  );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--ag-fg-3)]">
      <span>Teach the Brain:</span>{btn('accepted', 'Good fit')}{btn('rejected', 'Not a fit')}
      {state.text && <span className="text-[var(--ag-fg-2)]" role="status">{state.text}</span>}
    </div>
  );
}
