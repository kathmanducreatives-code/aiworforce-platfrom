import type { AgentStatusTone } from '@/lib/agent3d/agentStatus';
import type { FaceShape } from './faces';
import { gestureAt, gestureMs, type GestureFrame } from './gestures';
import { BLINK_MS, blinkAt, easePose, lookToward, NOD_MS, nodAt, REST, targetPose, type Pose } from './pose';
import { createFaceRenderer, type FaceRenderer } from './renderer';

/**
 * One clock and one set of listeners for every live face on the page. Nothing here re-renders React, starts
 * work or reads what is typed: it only knows where the pointer is and which box has the cursor.
 * Off under reduced motion; asleep while a face is off screen or the tab is hidden.
 */
export interface LiveFaceHandle {
  setTone(tone: AgentStatusTone | null): void;
  /** Rest while something covers the page (the open chat): nothing is drawn, nothing is lost. */
  setPaused(paused: boolean): void;
  nod(): void;
  stop(): void;
}

interface Actor {
  canvas: HTMLCanvasElement; host: HTMLElement; renderer: FaceRenderer; ro: ResizeObserver;
  pose: Pose; tone: AgentStatusTone | null; born: number; visible: boolean; hovered: boolean;
  nodAt: number | null; blinkFrom: number; nextBlink: number; glance: number; nextGlance: number; paused: boolean;
  gesture: readonly GestureFrame[] | null; gestureFrom: number;
}

const actors = new Set<Actor>();
const ATTENTIVE_MS = 3500;
/** A pointer passing over is not an invitation; one that stays this long is. */
const DWELL_MS = 160;
/** …and the same gesture is not repeated at someone who keeps coming back. */
const GESTURE_REST_MS = 6000;
let frame = 0, last = 0, odd = false;
let pointer: { x: number; y: number; at: number } | null = null;
let typedAt = -Infinity;
let io: IntersectionObserver | null = null;

const typingIn = (): Element | null => {
  const el = document.activeElement;
  return el && el.matches('textarea, input:not([type=checkbox]):not([type=radio]), [contenteditable=true]') ? el : null;
};

const onPointer = (e: PointerEvent) => { if (e.pointerType === 'mouse') pointer = { x: e.clientX, y: e.clientY, at: performance.now() }; };
const onLeave = () => { pointer = null; };
// Only that something was typed or focused, never what.
const onType = () => { typedAt = performance.now(); };

function tick(now: number) {
  frame = requestAnimationFrame(tick);
  // whichever happened last holds their attention: the pointer or the box being typed in
  const typing = now - typedAt < ATTENTIVE_MS && typedAt > (pointer?.at ?? -Infinity);
  const attentive = !typing && !!pointer && now - pointer.at < ATTENTIVE_MS;
  const busy = attentive || typing || [...actors].some((a) => a.hovered || now - a.blinkFrom < BLINK_MS || (a.nodAt !== null && now - a.nodAt < NOD_MS) || (a.gesture && now - a.gestureFrom < gestureMs(a.gesture)));
  odd = !odd;
  if (!busy && odd) return; // at rest, half the frames are plenty
  const dt = Math.min(64, now - (last || now)); last = now;
  const field = typing ? typingIn()?.getBoundingClientRect() : null;
  for (const a of actors) {
    if (!a.visible || a.paused) continue;
    if (now >= a.nextBlink) { a.blinkFrom = now; a.nextBlink = now + (Math.random() < 0.15 ? 320 : 2400 + Math.random() * 3800); }
    if (now >= a.nextGlance) {
      a.glance = a.glance ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.4);
      a.nextGlance = now + (a.glance ? 900 + Math.random() * 1100 : 4200 + Math.random() * 6000);
    }
    let look = null;
    if (attentive || field) {
      const box = a.canvas.getBoundingClientRect();
      const eyes = { x: box.left + box.width / 2, y: box.top + box.height * 0.35 };
      look = field ? lookToward(field.left + field.width / 2, field.top + field.height / 2, eyes) : lookToward(pointer!.x, pointer!.y, eyes);
    }
    const nodAge = a.nodAt === null || now < a.nodAt ? null : now - a.nodAt;
    const to = targetPose({ t: now - a.born, tone: a.tone, look, glance: a.glance, hovered: a.hovered, nodAge, blinkAge: now - a.blinkFrom,
      gesture: a.gesture && gestureAt(a.gesture, now - a.gestureFrom) });
    a.pose = easePose(a.pose, to, dt, blinkAt(now - a.blinkFrom), nodAt(nodAge));
    a.renderer.draw(a.pose);
  }
}

function listen() {
  window.addEventListener('pointermove', onPointer, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  document.addEventListener('focusin', onType); document.addEventListener('input', onType);
  io = new IntersectionObserver((entries) => {
    for (const e of entries) for (const a of actors) if (a.canvas === e.target) a.visible = e.isIntersecting;
  });
  last = 0;
  frame = requestAnimationFrame(tick);
}
function unlisten() {
  cancelAnimationFrame(frame);
  window.removeEventListener('pointermove', onPointer);
  document.documentElement.removeEventListener('pointerleave', onLeave);
  document.removeEventListener('focusin', onType); document.removeEventListener('input', onType);
  io?.disconnect(); io = null; pointer = null; typedAt = -Infinity;
}

/**
 * Bring `img` to life. A canvas is laid over it and the still picture hides only once the first frame is drawn,
 * so any failure (no WebGL, lost context, reduced motion) leaves exactly the picture that was there before.
 */
export function startLiveFace(img: HTMLImageElement, shape: FaceShape, options: { tone: AgentStatusTone | null; host?: HTMLElement | null; delay?: number; gesture?: readonly GestureFrame[] | null; paused?: boolean }): LiveFaceHandle {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let actor: Actor | null = null;
  let tone = options.tone;
  let paused = !!options.paused;
  let stopped = false;

  const off = () => {
    const a = actor;
    if (!a) return;
    actor = null;
    actors.delete(a);
    io?.unobserve(a.canvas); a.ro.disconnect();
    a.host.removeEventListener('pointerenter', enter); a.host.removeEventListener('pointerleave', leave); a.host.removeEventListener('click', nod); a.host.removeEventListener('focusin', focused);
    delete img.dataset.live;
    a.renderer.dispose(); a.canvas.remove();
    if (!actors.size) unlisten();
  };
  const gesture = (wait: number) => {
    const now = performance.now();
    if (actor?.gesture && now - actor.gestureFrom > gestureMs(actor.gesture) + GESTURE_REST_MS) actor.gestureFrom = now + wait;
  };
  const enter = (e: PointerEvent) => { if (actor && e.pointerType === 'mouse') { actor.hovered = true; gesture(DWELL_MS); } };
  const leave = () => {
    if (!actor) return;
    actor.hovered = false;
    if (performance.now() < actor.gestureFrom) actor.gestureFrom = -1e6; // only passing by
  };
  const focused = (e: FocusEvent) => { if ((e.target as Element).matches(':focus-visible')) gesture(0); };
  const nod = () => { if (actor) { actor.nodAt = performance.now(); if (!actor.hovered) gesture(NOD_MS); } };

  const on = async () => {
    try { await img.decode(); } catch { return; }
    if (stopped || actor || reduced.matches || !img.parentElement) return;
    const canvas = document.createElement('canvas'); // a fresh one each time: a disposed context cannot be reused
    canvas.className = img.className; canvas.setAttribute('aria-hidden', 'true');
    const renderer = createFaceRenderer(canvas, img, shape);
    if (!renderer) return;
    img.after(canvas);
    renderer.resize(canvas.clientWidth || img.clientWidth);
    renderer.draw(REST);
    const now = performance.now();
    const hello = now + 500 + (options.delay ?? 0);
    const host = options.host ?? img.parentElement;
    const ro = new ResizeObserver(() => { renderer.resize(canvas.clientWidth); if (actor) renderer.draw(actor.pose); });
    actor = { canvas, host, renderer, ro, pose: { ...REST }, tone, born: now, visible: true, hovered: false, nodAt: hello, blinkFrom: -1e6, nextBlink: hello + 300, glance: 0, nextGlance: hello + 3000 + Math.random() * 4000, paused, gesture: options.gesture ?? null, gestureFrom: -1e6 };
    ro.observe(canvas);
    canvas.addEventListener('webglcontextlost', off);
    host.addEventListener('pointerenter', enter); host.addEventListener('pointerleave', leave); host.addEventListener('click', nod); host.addEventListener('focusin', focused);
    img.dataset.live = 'true';
    if (!actors.size) listen();
    actors.add(actor);
    io!.observe(canvas);
  };
  const preference = () => { if (reduced.matches) off(); else void on(); };
  reduced.addEventListener('change', preference);
  void on();

  return {
    setTone(next) { tone = next; if (actor) actor.tone = next; },
    setPaused(next) { paused = next; if (actor) actor.paused = next; },
    nod,
    stop() { stopped = true; reduced.removeEventListener('change', preference); off(); },
  };
}
