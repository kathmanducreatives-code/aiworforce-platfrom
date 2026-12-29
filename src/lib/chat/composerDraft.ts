/**
 * THE ONE UNSENT DRAFT — shared by the dashboard's composer and the chat workspace's composer.
 *
 * The dashboard composer is an entry point: focusing it (click, tap or keyboard) opens Workforce Chat,
 * and the chat composer continues with the same text and the same chosen specialist. Closing the chat
 * hands both back. Nothing here sends anything: only a composer's own Send (or Enter) submits, through
 * its existing `submit` path, so one intentional send is exactly one `pilot-chat` call.
 *
 * A tiny external store (not React context) so a keystroke re-renders only the composers that read it.
 */
import { useSyncExternalStore } from 'react';

export type ComposerAgentChoice = 'auto' | 'orion' | 'atlas' | 'lisa' | 'lyra';

export interface ComposerDraft {
  text: string;
  agent: ComposerAgentChoice;
}

/** Where the hand-off started (viewport px), so the chat can grow out of the composer. */
export interface HandoffOrigin { x: number; y: number }

let draft: ComposerDraft = { text: '', agent: 'auto' };
let origin: HandoffOrigin | null = null;

/**
 * The record a prepared question is about, when the server can check it (a signal's id). It is shown beside the
 * draft, goes with that one message only, and is dropped as soon as the words are cleared or replaced, or the
 * draft goes to another agent: nothing is ever attached that the person cannot see.
 */
export interface DraftAbout { agent: Exclude<ComposerAgentChoice, 'auto'>; label: string; metadata: Record<string, unknown>; actionSource?: string }
let about: DraftAbout | null = null;
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

export function getComposerDraft(): ComposerDraft { return draft; }

export function setComposerDraft(next: Partial<ComposerDraft>) {
  const merged = { ...draft, ...next };
  if (merged.text === draft.text && merged.agent === draft.agent) return;
  if (!merged.text || merged.agent !== draft.agent) about = null;
  draft = merged;
  emit();
}

export function getDraftAbout(): DraftAbout | null { return about; }
export function setDraftAbout(next: DraftAbout | null) { if (next === about) return; about = next; emit(); }
export function useDraftAbout(): DraftAbout | null { return useSyncExternalStore(subscribeComposerDraft, getDraftAbout, getDraftAbout); }

export function subscribeComposerDraft(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useComposerDraft(): ComposerDraft {
  return useSyncExternalStore(subscribeComposerDraft, getComposerDraft, getComposerDraft);
}

const getAgent = () => draft.agent;
/** Only who the draft is for: re-renders when that changes, never while someone types. */
export function useComposerAgent(): ComposerAgentChoice {
  return useSyncExternalStore(subscribeComposerDraft, getAgent, getAgent);
}

/** Recorded by the entry composer just before it opens the chat; read once by the workspace's entrance. */
export function setHandoffOrigin(o: HandoffOrigin | null) { origin = o; }
export function takeHandoffOrigin(): HandoffOrigin | null { const o = origin; origin = null; return o; }

/** Test-only reset. */
export function __resetComposerDraft() { draft = { text: '', agent: 'auto' }; origin = null; about = null; emit(); }
