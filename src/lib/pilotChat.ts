// Frontend wrapper for the pilot-chat edge function.
// Replaces the legacy src/lib/chatRespond.ts wrapper.
//
// Pilot decides whether to reply directly or delegate to the workforce
// (which runs orchestrate -> run-agent under the hood). The synthetic
// assistant message Pilot persists for a delegation arrives via the
// realtime subscription in useChatConversation just like any other turn,
// so callers usually only need result.conversation_id.

import { invokeFunction } from '@/lib/agentoryApi';

export interface PilotChatInput {
  message: string;
  workspace_id: string;
  conversation_id?: string | null;
  /** Source of an in-chat card action (e.g. 'post_lead_actions_card'). Backend rejects card actions without conversation_id. */
  action_source?: string;
  /** Structured metadata that travels with the action (lead_request, post_lead_action, etc.). */
  metadata?: Record<string, unknown>;
  /**
   * `page` when the action started outside any conversation (a Content-page
   * button, Mira, a Signals copilot). The backend then starts a conversation for
   * it instead of refusing it as a card that lost its thread. Absent = card.
   */
  entry?: 'page' | 'card';
  /**
   * The agent the user explicitly ADDRESSED (an @mention, a department panel, an agent's own page):
   * lisa | atlas | lyra | orion. pilot-chat routes the turn to that specialist; it never changes
   * what is executed or paid (specialist turns are planning-only).
   */
  agent?: string;
  /**
   * The browser's IANA time zone. Pilot answers "what happened today?" from
   * real timestamps, and "today" is the user's day, not the server's. Filled in
   * by `pilotChat` when the caller leaves it out.
   */
  client_timezone?: string;
}

/** The browser's IANA zone, or undefined where the runtime cannot say. */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export interface ChatMessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  agent_slug: string | null;
  model_used: string | null;
  tokens_used: number | null;
  is_error: boolean;
  created_at: string;
  metadata?: Record<string, unknown> | null;
}

export type PilotChatResult =
  | {
      type: 'reply';
      conversation_id: string;
      message: ChatMessageRow;
    }
  | {
      type: 'plan';
      conversation_id: string;
      message: ChatMessageRow;
      plan_id: string;
      plan_title?: string;
      plan_summary: string;
      steps_count: number;
      agents?: string[];
      connector_limitations?: string[];
    };

export async function pilotChat(input: PilotChatInput): Promise<PilotChatResult> {
  const { data, error } = await invokeFunction('pilot-chat', {
    ...input,
    client_timezone: input.client_timezone ?? browserTimeZone(),
  });
  if (error) {
    const context = typeof error.context === 'object' && error.context !== null ? error.context as { json?: () => Promise<unknown>; text?: () => Promise<string> } : null;
    try {
      const body = context?.json ? await context.json() as { error?: string; message?: string; details?: string; detail?: string } : null;
      // A readable sentence first; the bare code only when there is nothing else.
      const message = body?.message || body?.detail || body?.details || body?.error;
      if (message) throw new Error(message);
    } catch (parseError) {
      if (parseError instanceof Error && parseError.message !== error.message) throw parseError;
    }
    throw new Error(error.message || 'Pilot chat failed to respond.');
  }
  if (!data || typeof (data as { conversation_id?: unknown }).conversation_id !== 'string') {
    throw new Error('Pilot chat returned an invalid response.');
  }
  return data as PilotChatResult;
}
