// PUBLIC SOURCES ON YOUR OWN TOPICS, THROUGH SHARED RESEARCH.
//
// Three steps, all on the server (`agent-collaboration`): what could be looked up (free), what exactly would be asked and the
// most it can cost (free), and the run, which needs the approval of exactly that plan. Anything that changes in between needs
// a new plan. While research is switched off, or not installed, there is nothing to show.

import type { MissingFact, TopicPlan, TopicQuestion, TopicSource } from './topicResearchView';
import { isUuid, readPlan, readQuestions, readRun } from './topicResearchView';
import { supabase } from '@/integrations/supabase/client';
import { functionErrorDetail } from './functionError';

async function call(body: Record<string, unknown>): Promise<{ data: unknown; error: string | null }> {
  if (!isUuid(body.workspace_id)) return { data: null, error: 'no workspace' };
  const { data, error } = await supabase.functions.invoke('agent-collaboration', { body });
  return { data: error ? null : data, error: error ? await functionErrorDetail(error) ?? 'unavailable' : null };
}

/** Empty when research is off, not installed, or the Company Brain gives nothing to look up. */
export async function topicQuestions(workspaceId: string): Promise<TopicQuestion[]> {
  try { return readQuestions((await call({ action: 'research_questions', workspace_id: workspaceId })).data); } catch { return []; }
}

const ABOUT = (workspaceId: string, q: TopicQuestion) => ({ workspace_id: workspaceId, agent: 'lyra', terms: q.terms, geo: q.geo });

export async function planTopic(workspaceId: string, q: TopicQuestion): Promise<TopicPlan> {
  const plan = readPlan((await call({ action: 'research_plan', ...ABOUT(workspaceId, q) })).data);
  if (!plan) throw new Error('The cost could not be worked out just now. Nothing was sent.');
  return plan;
}

/** The only call here that can spend. `approval` is the plan's own mark, so nothing else than what was shown can run. */
export async function runTopic(workspaceId: string, q: TopicQuestion, plan: TopicPlan): Promise<{ sources: TopicSource[]; missing: MissingFact[] }> {
  const { data, error } = await call({ action: 'research_run', ...ABOUT(workspaceId, q), approval: plan.approval });
  const run = readRun(data);
  // A code is not a sentence for a person.
  if (!run) throw new Error(!error?.includes(' ') ? 'We do not know how this ended. Look at the plan again before you repeat it: nothing is bought twice.' : error);
  return run;
}
