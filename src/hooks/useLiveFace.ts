import { useEffect, useRef, type RefObject } from 'react';
import type { AgentStatusTone } from '@/lib/agent3d/agentStatus';
import { FACES } from '@/lib/agentMotion/faces';
import { GESTURES } from '@/lib/agentMotion/gestures';
import { startLiveFace, type LiveFaceHandle } from '@/lib/agentMotion/stage';

/**
 * Makes an agent's portrait <img> move. Decoration only: the name, role and status stay in text beside it.
 * `enabled` is false for a picture whose features have not been measured (see lib/agentMotion/faces.ts).
 * `gestures` lets it answer a visit with its own gesture (gestures.ts); `paused` rests it while it is covered.
 */
export function useLiveFace(img: RefObject<HTMLImageElement>, agentId: string, options: { enabled: boolean; tone: AgentStatusTone | null; host?: string; delay?: number; gestures?: boolean; paused?: boolean }) {
  const { enabled, tone, host, delay, gestures = false, paused = false } = options;
  const handle = useRef<LiveFaceHandle | null>(null);
  const toneRef = useRef(tone);
  toneRef.current = tone;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    const el = img.current;
    const shape = Object.prototype.hasOwnProperty.call(FACES, agentId) ? FACES[agentId as keyof typeof FACES] : null;
    if (!enabled || !el || !shape) return;
    const h = startLiveFace(el, shape, { tone: toneRef.current, host: host ? el.closest<HTMLElement>(host) : null, delay, paused: pausedRef.current,
      gesture: gestures ? GESTURES[agentId as keyof typeof FACES] : null });
    handle.current = h;
    return () => { handle.current = null; h.stop(); };
  }, [img, agentId, enabled, host, delay, gestures]);
  useEffect(() => { handle.current?.setTone(tone); }, [tone]);
  useEffect(() => { handle.current?.setPaused(paused); }, [paused]);
  return handle;
}
