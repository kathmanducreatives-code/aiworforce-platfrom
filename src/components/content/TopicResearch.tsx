// LOOK UP PUBLIC SOURCES ON ONE OF YOUR TOPICS. See the plan, approve it, read what was found.
//
// Nothing is sent before "Approve": the plan names the question and the most it can cost. It renders nothing while shared
// research is switched off for this workspace, which is how it starts.

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import { planTopic, runTopic, topicQuestions } from '@/lib/content/topicResearch';
import { costText, dateText, ideaFrom, type TopicPlan, type TopicQuestion, type TopicSource } from '@/lib/content/topicResearchView';
import { ACCENT } from '@/components/content/studioStyles';

const SMALL = 'text-[12px] text-[var(--ag-fg-3)]';

export default function TopicResearch({ workspaceId, onUse }: { workspaceId: string; onUse: (idea: string) => void }) {
  const [questions, setQuestions] = useState<TopicQuestion[]>([]);
  const [chosen, setChosen] = useState<{ q: TopicQuestion; plan: TopicPlan | null } | null>(null);
  const [found, setFound] = useState<{ sources: TopicSource[]; incomplete: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An answer for the workspace that was open before is thrown away.
  const current = useRef(workspaceId);

  useEffect(() => {
    current.current = workspaceId;
    setQuestions([]); setChosen(null); setFound(null); setError(null); setBusy(false);
    void topicQuestions(workspaceId).then((q) => { if (current.current === workspaceId) setQuestions(q); });
  }, [workspaceId]);

  const step = async <T,>(work: () => Promise<T>, done: (v: T) => void) => {
    const ws = workspaceId; setBusy(true); setError(null);
    try { const v = await work(); if (current.current === ws) done(v); }
    // After a failure the plan is asked for again: what was approved may have run.
    catch (e) { if (current.current === ws) { setError(e instanceof Error ? e.message : 'Something went wrong.'); setChosen(null); } }
    finally { if (current.current === ws) setBusy(false); }
  };
  const look = (q: TopicQuestion) => { setFound(null); setChosen({ q, plan: null }); void step(() => planTopic(workspaceId, q), (plan) => setChosen({ q, plan })); };
  const approve = (q: TopicQuestion, plan: TopicPlan) => void step(() => runTopic(workspaceId, q, plan), (r) => { setFound({ sources: r.sources, incomplete: r.missing.length > 0 }); setChosen(null); });

  if (!questions.length) return null;
  return (
    <section aria-label="Look up your topics" className="rounded-xl border border-[var(--ag-line)] px-3.5 py-3" data-testid="topic-research">
      <p className="text-[13px] font-medium text-foreground/90">Look up one of your topics</p>
      <ul className="mt-2 space-y-2">
        {questions.map((q) => {
          const mine = chosen?.q === q ? chosen : null;
          return (
            <li key={q.terms.join('|')}>
              <button type="button" disabled={busy} onClick={() => look(q)} className="flex w-full items-start gap-2 text-left text-[12.5px] text-foreground/90 disabled:opacity-60">
                <Search className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> <span>{q.terms.join(', ')}</span>
              </button>
              <p className={`pl-[22px] ${SMALL}`}>{q.because}{q.serves ? ` Serves your goal: ${q.serves}` : ''}</p>
              {mine?.plan && (
                <div className="ml-[22px] mt-1.5">
                  <p className={SMALL}>{costText(mine.plan)} Your goals and company name are not sent.</p>
                  <button type="button" disabled={busy} onClick={() => approve(q, mine.plan!)} className={`mt-1 text-[12.5px] font-medium ${ACCENT.accentText} disabled:opacity-60`}>
                    {mine.plan.free ? 'Show sources' : 'Approve and look up'}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {busy && <p className={`mt-2 inline-flex items-center gap-1.5 ${SMALL}`} role="status"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Working…</p>}
      {error && <p className="mt-2 text-[12px] text-amber-200/90" role="alert">{error}</p>}
      {found && (
        <div className="mt-3 border-t border-[var(--ag-line)] pt-3">
          {found.sources.length === 0 && <p className={SMALL}>{found.incomplete ? 'No sources found, and the search is not complete.' : 'No sources found.'}</p>}
          <ul className="space-y-3">
            {found.sources.map((s) => (
              <li key={s.id}>
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-[12.5px] font-medium text-foreground/95 hover:underline">{s.title} <ExternalLink className="inline h-3 w-3" aria-hidden /></a>
                <p className={SMALL}>{s.domain} · {dateText(s)}</p>
                {s.excerpt && <p className="mt-0.5 line-clamp-2 text-[12px] text-foreground/75">{s.excerpt}</p>}
                <button type="button" onClick={() => onUse(ideaFrom(s))} className={`mt-0.5 text-[12px] font-medium ${ACCENT.accentText}`}>Start an idea from this</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
