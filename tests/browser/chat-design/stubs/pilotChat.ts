// CHAT DESIGN HARNESS ONLY — sending is offline: the composer shows its real working/stop states.
export type PilotChatInput = Record<string, unknown>;
export type PilotChatResult = { ok: false; error: string };
export type ChatMessageRow = Record<string, unknown>;
export function browserTimeZone() { return 'UTC'; }
export function pilotChat(_i: PilotChatInput): Promise<PilotChatResult> {
  const w = window as unknown as { __designSend?: (i: unknown) => Promise<PilotChatResult> };
  return w.__designSend ? w.__designSend(_i) : new Promise(() => {});
}
