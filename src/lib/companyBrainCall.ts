// One call to the Company Brain function. A refusal (403, 409, 429) arrives as an
// error whose body says why; that body is the answer, not a crash.
import { supabase } from '@/integrations/supabase/client';

export async function callCompanyBrain(workspaceId: string | null, action: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
  if (!workspaceId) throw new Error('No workspace');
  const { data, error } = await supabase.functions.invoke('generate-company-brain-draft', { body: { action, workspace_id: workspaceId, ...payload } });
  if (!error) return data as Record<string, unknown>;
  const ctx = (error as { context?: { json?: () => Promise<unknown> } }).context;
  if (ctx && typeof ctx.json === 'function') { try { return await ctx.json() as Record<string, unknown>; } catch { /* no readable body */ } }
  throw error;
}
