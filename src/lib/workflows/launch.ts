// How a dashboard / Workflow Center workflow reaches Pilot (ATLAS V5 integration). Pure.
//
// A workflow started from a page has NO conversation yet — a new workspace has none at all. It is a
// PAGE ENTRY: pilot-chat starts a conversation for it (`entry: "page"`), and the chat opens on that
// conversation. Sending it as a card action (an `action_source` with no conversation and no entry)
// is what produced "Action could not continue because conversation context was missing."
//
// It is also NOT an approval. A form's Run button has not seen the compiled mission or its cost, so
// the command never carries `confirmed: true`: discovery workflows get the normal mission preview
// and Start card, and nothing paid runs until the user presses Start there.
import type { WorkflowDefinition } from './registry';

export type WorkflowValues = Record<string, string | number | string[]>;

export interface WorkflowLaunchCommand {
  text: string;
  action_source: 'workflow_center' | 'first_run_helper';
  entry: 'page';
  metadata: Record<string, unknown>;
}

export function workflowLaunchCommand(
  wf: WorkflowDefinition, values: WorkflowValues, source: WorkflowLaunchCommand['action_source'], runId: string,
): WorkflowLaunchCommand {
  const base = wf.buildMetadata?.(values) ?? { workflow_id: wf.id, workflow_inputs: values };
  // Whatever a definition returns, a page launch never claims approval.
  const { confirmed: _ignored, ...metadata } = base as Record<string, unknown>;
  return {
    text: wf.buildPrompt(values),
    action_source: source,
    entry: 'page',
    metadata: { ...metadata, workflow_run_id: runId, workflow_title: wf.title, agents_used: wf.agents },
  };
}
