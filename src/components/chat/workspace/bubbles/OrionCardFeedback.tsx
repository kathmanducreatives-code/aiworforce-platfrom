// ORION card feedback (W7, 2026-12-24): "Good fit" / "Not a fit" tells the Company Brain what a person
// thinks of a REAL company. It records one decision event (the server reads the company's stored
// details); a pattern across many decisions is only PROPOSED for review on the Company Brain page.
// "Not a fit" also takes this one company out of recommendations, outreach and paid lookups until
// someone says "Good fit" (teamRejections.ts). It never approves, contacts or spends.
//
// F1 (2026-12-25): after the verdict, an OPTIONAL "Why?" — chips from a closed list and a short note.
// A chip is evidence about that one feature; the note is never counted. Words in the note only
// SUGGEST chips (and, for statements like "we never sell to hospitals", offer a Company Brain change
// the person can save through the normal memory write). Nothing is applied without a click.
import { useMemo, useRef, useState } from 'react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useWorkspaceRole } from '@/hooks/useWorkspaceRole';
import {
  MemoryWriteError, newIdempotencyKey, recordDecisionEvent, sendDecisionFeedback, writeMemory, type FeedbackSuggestions,
} from '@/lib/companyBrain/memoryApi';
import { buildAddPayload } from '@/lib/companyBrain/memoryView';
import { cardFeedbackAllowed, decisionResultText, MAX_CHIPS, NOTE_MAX, REASON_CHIPS, reasonLabel, toggleChip, verdictKey, type Verdict } from '@/lib/companyBrain/decisionEvents';
import { brainCorrectionsIn, suggestReasons } from '../../../../../supabase/functions/_shared/brainStrategy/feedbackLexicon';
import type { OrionCardView } from '@/lib/chat/orionRecommendations';

const PILL = 'rounded-full border px-1.5 py-[1px] text-[11px]';
const TONE = {
  good: 'bg-emerald-400/15 text-emerald-200 border-emerald-300/30',
  bad: 'bg-rose-400/15 text-rose-200 border-rose-300/30',
  muted: 'bg-zinc-400/10 text-zinc-300 border-zinc-300/20',
  pick: 'bg-sky-400/15 text-sky-200 border-sky-300/30',
};
type Correction = FeedbackSuggestions['brain_corrections'][number];

export default function OrionCardFeedback({ c }: { c: OrionCardView }) {
  const { workspaceId } = useWorkspace();
  const { canEditBrain } = useWorkspaceRole();
  const [state, setState] = useState<{ busy: boolean; chosen: 'accepted' | 'rejected' | null; text: string | null; decisionId: string | null }>(
    { busy: false, chosen: null, text: null, decisionId: null });
  const [chips, setChips] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [why, setWhy] = useState<{ busy: boolean; sent: boolean; text: string | null }>({ busy: false, sent: false, text: null });
  const [saved, setSaved] = useState<Record<string, string>>({});
  // A double-click is one decision; a changed verdict is a new one (verdictKey). Each decision has its own "Why?" key.
  const verdict = useRef<{ outcome: Verdict; key: string } | null>(null);
  const keys = useRef({ why: newIdempotencyKey() });
  const offered = useMemo(() => state.chosen ? suggestReasons(note, state.chosen).filter((r) => !chips.includes(r)) : [], [note, chips, state.chosen]);
  const corrections = useMemo(() => brainCorrectionsIn(note), [note]);
  if (!workspaceId || !cardFeedbackAllowed(c, canEditBrain)) return null;

  const send = async (outcome: 'accepted' | 'rejected') => {
    setState({ busy: true, chosen: outcome, text: null, decisionId: null });
    const last = verdict.current = verdictKey(verdict.current, outcome, newIdempotencyKey);
    const r = await recordDecisionEvent(workspaceId, { subjectKind: 'recommendation', subjectRef: c.domain!, outcome, surface: 'orion_card', idempotencyKey: last.key });
    keys.current.why = newIdempotencyKey();
    setState({ busy: false, chosen: r.recorded ? outcome : null, text: decisionResultText(r, outcome), decisionId: r.recorded ? r.id || null : null });
    setChips([]); setNote(''); setWhy({ busy: false, sent: false, text: null });
  };
  const sendWhy = async () => {
    if (!state.decisionId || (!chips.length && !note.trim())) return;
    setWhy({ busy: true, sent: false, text: null });
    const r = await sendDecisionFeedback(workspaceId, { decisionEventId: state.decisionId, reasons: chips, note: note.trim() || null, idempotencyKey: keys.current.why });
    setWhy(r.ok
      ? { busy: false, sent: true, text: chips.length ? 'Thanks: this reason is used for this company\u2019s features only.' : 'Note saved for your team. It is not counted until you pick a reason.' }
      : { busy: false, sent: false, text: (r as { reason: string }).reason });
  };
  const saveCorrection = async (k: Correction, confirm = false) => {
    const built = buildAddPayload(k.add_kind, k.value);
    if (!built.ok) { setSaved((m) => ({ ...m, [k.label]: (built as { error: string }).error })); return; }
    try {
      const r = await writeMemory(workspaceId, 'set', built.payload, `${keys.current.why}:${k.add_kind}`, confirm);
      setSaved((m) => ({ ...m, [k.label]: r.outcome === 'unchanged' || r.outcome === 'already_recorded' ? 'Already in your Company Brain.' : 'Saved to your Company Brain.' }));
    } catch (e) {
      if (e instanceof MemoryWriteError && e.outcome === 'needs_resolution') { setSaved((m) => ({ ...m, [k.label]: `conflict:${e.conflict ?? ''}` })); return; }
      setSaved((m) => ({ ...m, [k.label]: e instanceof MemoryWriteError ? e.message : 'Could not save. Nothing was changed.' }));
    }
  };

  const btn = (outcome: 'accepted' | 'rejected', label: string) => (
    <button type="button" disabled={state.busy} onClick={() => void send(outcome)} aria-pressed={state.chosen === outcome}
      data-testid={`orion-rec-feedback-${outcome}`}
      className={`${PILL} ${state.chosen === outcome ? (outcome === 'accepted' ? TONE.good : TONE.bad) : TONE.muted} hover:text-[var(--ag-fg)] disabled:opacity-60`}>
      {label}
    </button>
  );
  const chip = (reason: string, label: string, suggested = false) => (
    <button key={reason} type="button" disabled={why.busy || why.sent} aria-pressed={chips.includes(reason)} onClick={() => setChips((s) => toggleChip(s, reason))}
      data-testid={`orion-rec-reason-${reason}`}
      className={`${PILL} ${chips.includes(reason) ? TONE.pick : TONE.muted} ${suggested ? 'border-dashed' : ''} hover:text-[var(--ag-fg)] disabled:opacity-60`}>
      {suggested ? `${label}?` : label}
    </button>
  );
  return (
    <div className="mt-2 space-y-1.5 text-[11.5px] text-[var(--ag-fg-3)]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span>Teach the Brain:</span>{btn('accepted', 'Good fit')}{btn('rejected', 'Not a fit')}
        {state.text && <span className="text-[var(--ag-fg-2)]" role="status">{state.text}</span>}
      </div>
      {state.chosen && state.decisionId && (
        <div className="space-y-1.5 rounded-md border border-[var(--ag-border,rgba(255,255,255,0.08))] p-2" data-testid="orion-rec-why">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>Why? <span className="opacity-70">(optional, up to {MAX_CHIPS})</span></span>
            {REASON_CHIPS[state.chosen].map((r) => chip(r.reason, r.label))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input value={note} maxLength={NOTE_MAX} disabled={why.busy || why.sent} onChange={(e) => setNote(e.target.value)}
              placeholder="Add a note for your team (optional, never shared outside it)" aria-label="Note about this decision"
              className="min-w-[14rem] flex-1 rounded border border-[var(--ag-border,rgba(255,255,255,0.12))] bg-transparent px-1.5 py-0.5 text-[11.5px] text-[var(--ag-fg-2)]" />
            <button type="button" onClick={() => void sendWhy()} disabled={why.busy || why.sent || (!chips.length && !note.trim())}
              data-testid="orion-rec-why-send" className={`${PILL} ${TONE.muted} hover:text-[var(--ag-fg)] disabled:opacity-60`}>Save</button>
          </div>
          {offered.length > 0 && !why.sent && (
            <div className="flex flex-wrap items-center gap-1.5"><span>Did you mean:</span>{offered.map((r) => chip(r, reasonLabel(r), true))}</div>
          )}
          {corrections.map((k) => {
            const s = saved[k.label];
            return (
              <div key={k.label} className="flex flex-wrap items-center gap-1.5">
                <span>This sounds like a rule for every agent:</span>
                {!s && <button type="button" onClick={() => void saveCorrection(k)} className={`${PILL} ${TONE.muted} hover:text-[var(--ag-fg)]`}>Add to Company Brain: {k.label}</button>}
                {s?.startsWith('conflict:') && (
                  <>
                    <span className="text-amber-200">{s.slice(9) || 'This conflicts with your Company Brain.'}</span>
                    <button type="button" onClick={() => void saveCorrection(k, true)} className={`${PILL} ${TONE.muted} hover:text-[var(--ag-fg)]`}>Save anyway</button>
                  </>
                )}
                {s && !s.startsWith('conflict:') && <span className="text-[var(--ag-fg-2)]" role="status">{s}</span>}
              </div>
            );
          })}
          {why.text && <div className="text-[var(--ag-fg-2)]" role="status">{why.text}</div>}
        </div>
      )}
    </div>
  );
}
