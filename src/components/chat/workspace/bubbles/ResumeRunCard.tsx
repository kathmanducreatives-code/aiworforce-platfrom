import { Status } from '@/components/intelligence/primitives';
import '@/components/intelligence/intelligence.css';
import { useState } from 'react';
import { Loader2, PlayCircle } from 'lucide-react';
import { continueWorkflow } from '@/lib/workbench/continueWorkflow';

/**
 * Resume a run that saved a checkpoint, from the chat where it stopped.
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────
 *
 * The checkpoint message used to end with: say "continue" and I'll pick it up
 * from here. There was nothing on the other end of that sentence. On
 * 2026-08-28 16:49 the user did exactly as told, Chat Brain read "continue"
 * against a conversation full of the original request, returned
 * `objective: source, route_reason: discovery`, and the product previewed and
 * ran a BRAND NEW sourcing job — re-buying the 30 companies and the enrichment
 * the checkpoint already held. Two credits, to re-establish saved work, after
 * a message that said nothing extra would be charged.
 *
 * Resumption is not a sentence to be interpreted. It is a specific task and
 * plan, and `continue-workflow` already takes exactly those ids, derives
 * everything else from records the caller owns, and is idempotent. This is that
 * call, on the message that reports the pause.
 */
export default function ResumeRunCard({
  taskId, planId, conversationId, summary,
}: {
  taskId: string;
  planId: string;
  conversationId: string;
  summary?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (busy || done) return;
    setBusy(true);
    setError(null);
    const r = await continueWorkflow({
      originalTaskId: taskId, originalPlanId: planId, conversationId,
    });
    if (!r.ok || !r.plan_id) {
      // THE REAL REASON. A continuation that cannot start has one, and hiding
      // it behind "could not continue" is how the last three of these took a
      // database query to explain.
      const code = r.error && r.error !== 'continuation_failed' ? ` (${r.error})` : '';
      setError(`${r.message ?? 'Could not continue this run.'}${code}`);
      setBusy(false);
      return;
    }
    setDone(true);
    setBusy(false);
  };

  if (done) {
    return (
      <div className="mt-3 ag-card px-4 py-3 text-[13.5px] text-[var(--ag-fg)] flex items-center gap-2 max-w-[520px]" role="status">
        <Loader2 className="h-4 w-4 animate-spin text-tone-info" aria-hidden />
        Picking up where it left off — no new search.
      </div>
    );
  }

  return (
    <div className="mt-3 ag-card px-4 py-3.5 max-w-[640px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="ag-card__eyebrow">
            <Status tone="muted">Paused</Status>
          </div>
          {summary && (
            <div className="mt-1.5 text-[14px] leading-[1.55] text-[var(--ag-fg)]">{summary}</div>
          )}
          <div className="mt-1 text-[12.5px] text-[var(--ag-fg-3)]">
            Continuing uses the work already paid for — it does not search again.
          </div>
        </div>
        <button
          onClick={run}
          disabled={busy}
          type="button"
          className="ag-btn ag-btn-primary shrink-0 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[13px] font-medium disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy
            ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Starting…</>
            : <><PlayCircle className="h-3.5 w-3.5" /> Continue</>}
        </button>
      </div>
      {error && <div className="text-[12px] text-tone-attn mt-2">{error}</div>}
    </div>
  );
}
