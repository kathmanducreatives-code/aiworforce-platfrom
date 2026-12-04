/**
 * Cursor-responsive depth for the dashboard's agent portrait cards.
 *
 * One set of pointer listeners on the grid (event delegation), throttled to one write per animation
 * frame, writing CSS custom properties straight onto the hovered card. No React state, so moving the
 * cursor never re-renders anything; CSS does the transforms (compositor-only) and the smooth return.
 *
 * Off for touch and pen input, for devices without a fine hovering pointer, and under
 * prefers-reduced-motion (checked on every pointer move, so a change in settings applies at once).
 */

/** Maximum card rotation, degrees. */
export const TILT_MAX_DEG = 3;
/** Maximum portrait parallax, pixels (horizontal; vertical is 60% of it). */
export const TILT_PARALLAX_PX = 5;

export const TILT_VARS = ['--tilt-rx', '--tilt-ry', '--tilt-px', '--tilt-py', '--tilt-gx', '--tilt-gy'] as const;
export type TiltVar = (typeof TILT_VARS)[number];

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);

/**
 * The custom properties for a pointer at (x, y), each a fraction of the card's width and height
 * (0,0 top-left; 1,1 bottom-right). The card leans toward the cursor, the portrait drifts with it,
 * and the reflection sits under it — three different amounts of movement, which reads as depth.
 */
export function cardTiltVars(x: number, y: number): Record<TiltVar, string> {
  const nx = clamp01(x) * 2 - 1; // -1 … 1
  const ny = clamp01(y) * 2 - 1;
  const r = (n: number, d: number) => (Object.is(+n.toFixed(d), -0) ? 0 : +n.toFixed(d));
  return {
    '--tilt-rx': `${r(-ny * TILT_MAX_DEG, 2)}deg`,
    '--tilt-ry': `${r(nx * TILT_MAX_DEG, 2)}deg`,
    '--tilt-px': `${r(nx * TILT_PARALLAX_PX, 1)}px`,
    '--tilt-py': `${r(ny * TILT_PARALLAX_PX * 0.6, 1)}px`,
    '--tilt-gx': `${r(clamp01(x) * 100, 1)}%`,
    '--tilt-gy': `${r(clamp01(y) * 100, 1)}%`,
  };
}

/** Attach the effect to every `cardSelector` inside `grid`. Returns the cleanup. */
export function attachCardTilt(grid: HTMLElement, cardSelector: string): () => void {
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active: HTMLElement | null = null;
  let frame = 0;
  let px = 0;
  let py = 0;

  const reset = (card: HTMLElement | null) => {
    if (!card) return;
    delete card.dataset.tilt; // CSS eases it back to rest
    for (const v of TILT_VARS) card.style.removeProperty(v);
  };
  const apply = () => {
    frame = 0;
    if (!active) return;
    const rect = active.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vars = cardTiltVars((px - rect.left) / rect.width, (py - rect.top) / rect.height);
    for (const v of TILT_VARS) active.style.setProperty(v, vars[v]);
  };
  const onMove = (e: PointerEvent) => {
    const card = e.pointerType === 'mouse' && fine.matches && !reduced.matches
      ? (e.target as Element | null)?.closest<HTMLElement>(cardSelector) ?? null
      : null;
    if (card !== active) {
      reset(active);
      active = card && grid.contains(card) ? card : null;
      if (active) active.dataset.tilt = 'on';
    }
    if (!active) return;
    px = e.clientX;
    py = e.clientY;
    if (!frame) frame = requestAnimationFrame(apply);
  };
  const onLeave = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    reset(active);
    active = null;
  };

  grid.addEventListener('pointermove', onMove, { passive: true });
  grid.addEventListener('pointerleave', onLeave);
  return () => {
    grid.removeEventListener('pointermove', onMove);
    grid.removeEventListener('pointerleave', onLeave);
    onLeave();
  };
}
