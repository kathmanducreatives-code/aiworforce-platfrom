// Company Brain — LEARNING FROM DECISIONS (W8, 2026-12-24).
//
// What the team's accept / reject decisions suggest, as RANKING suggestions only. "Check" is a
// read-only preview; "Send for review" (editors) queues at most a few suggestions, which then wait
// in "Needs review" like any agent suggestion. Patterns outside the Company Brain's target are
// questions for a person, never suggestions: only the team widens who they sell to.
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LearningUnavailableError, MemoryWriteError, runLearning, type LearningRun } from '@/lib/companyBrain/memoryApi';
import { FEATURE_NAME, learnedSentence } from '@/lib/companyBrain/decisionEvents';

interface Props { workspaceId: string; canEdit: boolean; onSubmitted: () => void }

export function LearningPanel({ workspaceId, canEdit, onSubmitted }: Props) {
  const [run, setRun] = useState<LearningRun | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const go = useMutation({
    mutationFn: (mode: 'preview' | 'submit') => runLearning(workspaceId, mode),
    onSuccess: (r) => {
      setRun(r);
      if (r.mode === 'submit') {
        const n = (r.submitted ?? []).filter((s) => s.outcome === 'created' || s.outcome === 'contradiction').length;
        toast.success(n ? `${n} suggestion${n === 1 ? '' : 's'} sent to “Needs review”.` : 'Nothing new to send for review.');
        onSubmitted();
      }
    },
    onError: (e) => {
      if (e instanceof LearningUnavailableError) { setUnavailable(true); return; }
      toast.error(e instanceof MemoryWriteError ? e.message : 'Learning could not run. Nothing was changed.');
    },
  });

  if (unavailable) {
    return <p className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">Learning from decisions is not enabled on this environment yet. Decisions you make elsewhere still work as before.</p>;
  }
  const suggestions = run?.mode === 'preview' ? run.ready ?? [] : run?.submitted ?? [];
  return (
    <div className="space-y-3" data-testid="brain-learning">
      <p className="text-sm text-muted-foreground">
        When your team keeps accepting or rejecting the same kind of company (in ORION's recommendations or LISA's signals), Agentory can suggest ranking them higher or lower.
        Suggestions only change ORDER, never who is included, and nothing is used until a person approves it.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={go.isPending} onClick={() => go.mutate('preview')}>
          {go.isPending && go.variables === 'preview' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}Check what we've learned
        </Button>
        {canEdit && (
          <Button size="sm" disabled={go.isPending || !run || run.mode !== 'preview' || !(run.would_submit?.length)} onClick={() => go.mutate('submit')}>
            {go.isPending && go.variables === 'submit' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}Send for review
          </Button>
        )}
      </div>
      {run && (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground" role="status">
            Based on {run.decisions_considered} decision{run.decisions_considered === 1 ? '' : 's'} from the last 120 days
            {run.ignored_record_reasons ? ` (${run.ignored_record_reasons} about bad or duplicate records were not counted)` : ''}.
            {run.mode === 'preview' && canEdit && (run.would_submit?.length ?? 0) > 0 && ` Up to ${run.caps.per_run} can be sent for review now.`}
            {run.already_waiting > 0 && ` ${run.already_waiting} earlier suggestion${run.already_waiting === 1 ? ' is' : 's are'} already waiting in “Needs review”.`}
            {run.caps.per_run === 0 && ' Today\'s limit of suggestions is reached; try again tomorrow.'}
          </p>
          {suggestions.length === 0 && run.scope_questions.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-3 text-muted-foreground">No consistent pattern yet. A suggestion needs at least 4 agreeing decisions about 3 different companies.</p>
          )}
          {suggestions.map((s) => { const outcome = (s as { outcome?: string }).outcome; return (
            <div key={s.dedupe_key} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{FEATURE_NAME[s.feature] ?? s.feature}</Badge>
                <span className="font-medium">{learnedSentence(s)}</span>
                {outcome && <Badge variant="outline">{outcome === 'created' || outcome === 'contradiction' ? 'sent for review' : outcome === 'duplicate_pending' ? 'already waiting for review' : outcome.replace(/_/g, ' ')}</Badge>}
              </div>
              <p className="mt-1 text-muted-foreground">{s.rationale}</p>
            </div>
          ); })}
          {(run.deferred?.length ?? 0) > 0 && <p className="text-muted-foreground">{run.deferred!.length} more will be offered in a later run (a few at a time keeps review manageable).</p>}
          {run.scope_questions.length > 0 && (
            <div className="space-y-2">
              <div className="font-medium">Questions for your team</div>
              {run.scope_questions.map((q) => (
                <div key={`${q.feature}:${q.key}`} className="rounded-lg border border-amber-300/40 bg-amber-50/5 p-3">
                  <p>{q.question}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Agentory will not widen your target on its own. To include them, update your Company Brain profile above.</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
