// CHECK AND APPROVE, THROUGH THE SERVER.
//
// The browser never sets `approved`. It asks `content-review`, which checks the stored text and records
// who approved which version. A refusal comes back with the findings, so the page can show what to fix
// or what must be accepted first.

import { supabase } from '@/integrations/supabase/client';
import type { ContentFinding } from '../../../supabase/functions/_shared/contentChecks';
import type { PostAssessment } from '../../../supabase/functions/_shared/contentIntel/postOpportunity';
import type { InstructionInput } from '../../../supabase/functions/_shared/contentInstruction';

export type { ContentFinding, PostAssessment };
export type PastedPost = NonNullable<InstructionInput['suppliedPost']>;

export interface ContentReview {
  ok: boolean;
  /** Machine-readable refusal: blocked, needs_acknowledgement, version_changed, forbidden, … */
  code?: string;
  /** The server's sentence for the person. */
  message?: string;
  versionId: string | null;
  findings: ContentFinding[];
}

const FAILED = 'The draft could not be checked. Please try again.';

async function invoke(body: Record<string, unknown>): Promise<{ ok: boolean; res: Record<string, unknown> | null }> {
  const { data, error } = await supabase.functions.invoke('content-review', { body });
  let res = data as Record<string, unknown> | null;
  if (error) {
    // A refusal is an answer with a body; supabase-js puts it on the error.
    const ctx = (error as { context?: { json?: () => Promise<unknown> } }).context;
    try { res = (await ctx?.json?.()) as Record<string, unknown> | null; } catch { res = null; }
  }
  return { ok: !error && res?.ok === true, res };
}

/** Is a pasted post worth answering? Advice only: nothing is stored or charged. */
export async function assessPost(workspaceId: string, post: PastedPost): Promise<PostAssessment> {
  const { ok, res } = await invoke({ action: 'assess_post', workspace_id: workspaceId, post });
  if (ok && res?.assessment) return res.assessment as PostAssessment;
  // A server that does not know this action yet answers with a code and no sentence.
  throw new Error(typeof res?.detail === 'string' ? res.detail : 'This post could not be assessed just now. Please try again.');
}

async function call(body: Record<string, unknown>): Promise<ContentReview> {
  const { ok, res } = await invoke(body);
  const findings = Array.isArray(res?.findings) ? res.findings as ContentFinding[] : [];
  const versionId = typeof res?.version_id === 'string' ? res.version_id : null;
  if (ok) return { ok: true, versionId, findings };
  return {
    ok: false, versionId, findings,
    code: typeof res?.error === 'string' ? res.error : 'unavailable',
    message: typeof res?.detail === 'string' ? res.detail : FAILED,
  };
}

export const checkContentItem = (workspaceId: string, itemId: string) =>
  call({ action: 'check', workspace_id: workspaceId, content_item_id: itemId });

export const approveContentVersion = (i: {
  workspaceId: string; itemId: string; versionId: string | null; acknowledged?: string[]; note?: string | null;
}) => call({
  action: 'approve', workspace_id: i.workspaceId, content_item_id: i.itemId,
  version_id: i.versionId, acknowledged: i.acknowledged ?? [], note: i.note ?? null,
});

/** An approval that did not go through, with what the person needs to see. */
export class ContentReviewError extends Error {
  constructor(public readonly review: ContentReview) { super(review.message ?? FAILED); }
}
