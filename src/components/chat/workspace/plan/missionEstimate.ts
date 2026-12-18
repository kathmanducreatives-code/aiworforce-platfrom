// The mission card's estimate line (pure, so it is tested without React).
//
// The total is the server's (workforce/mission.ts `estimate`). A step that may cost money but has no
// price is NAMED, never counted as $0: hosted acceptance of 0b8a6d75 showed "Estimated $0.000" while a
// required step had no price. Older stored missions without `estimate` show "—" when any step is
// unpriced and nothing is priced.

export interface EstimateView {
  tasks: Array<{ id: string; spend: { estimated_usd: number | null } }>;
  estimate?: { known_usd: number; unpriced_task_ids: string[] };
}

export const money = (n: number | null) => (n === null ? '—' : n === 0 ? '$0' : `$${n.toFixed(n < 0.1 ? 3 : 2)}`);

export function estimateLine(mission: EstimateView, fallbackSum: number): string {
  const e = mission.estimate;
  const stepNo = (id: string) => mission.tasks.findIndex((t) => t.id === id) + 1;
  if (!e) return mission.tasks.some((t) => t.spend.estimated_usd === null) && fallbackSum === 0 ? 'Estimated —' : `Estimated ${money(fallbackSum)}`;
  if (!e.unpriced_task_ids.length) return `Estimated ${money(e.known_usd)}`;
  const steps = `step${e.unpriced_task_ids.length === 1 ? '' : 's'} ${e.unpriced_task_ids.map(stepNo).join(', ')}`;
  return e.known_usd > 0 ? `Estimated ${money(e.known_usd)} + ${steps} not priced yet` : `Estimated: not priced yet (${steps})`;
}
