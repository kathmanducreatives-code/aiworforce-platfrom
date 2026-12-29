// CHECK AND APPROVE, THROUGH THE SERVER.
//
// The browser never sets `approved`. It asks `content-review`, which checks the stored text and records
// who approved which version. A refusal comes back with the findings, so the page can show what to fix
// or what must be accepted first.

import { supabase } from '@/integrations/supabase/client';
import type { ContentFinding } from '../../../supabase/functions/_shared/contentChecks';

export type { ContentFinding };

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

async function call(body: Record<string, unknown>): Promise<ContentReview> {
  const { data, error } = await supabase.functions.invoke('content-review', { body });
  let res = data as Record<string, unknown> | null;
  if (error) {
    // A refusal is an answer with a body; supabase-js puts it on the error.
    const ctx = (error as { context?: { json?: () => Promise<unknown> } }).context;
    try { res = (await ctx?.json?.()) as Record<string, unknown> | null; } catch { res = null; }
  }
  const findings = Array.isArray(res?.findings) ? res.findings as ContentFinding[] : [];
  const versionId = typeof res?.version_id === 'string' ? res.version_id : null;
  if (!error && res?.ok === true) return { ok: true, versionId, findings };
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
