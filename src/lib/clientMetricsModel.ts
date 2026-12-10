/**
 * Client Metrics — pure aggregation. A client with no placements has no
 * time-to-fill and no cost per hire: those are missing values, never zeros,
 * so they never pull an average down or top a "fastest" list.
 */
export interface ClientMetric {
  id: string;
  clientName: string;
  placements: number;
  /** Average days for this client's placements; null when none were recorded. */
  avgTimeToFill: number | null;
  /** Average cost per hire for this client; null when none was recorded. */
  costPerHire: number | null;
  activePositions: number;
}

export interface PlacementRow { time_to_fill_days: number | null; cost_per_hire: number | string | null }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Per-client averages over the placements that actually carry the value. */
export function clientAverages(rows: PlacementRow[]): { avgTimeToFill: number | null; costPerHire: number | null } {
  const days = rows.map((r) => Number(r.time_to_fill_days)).filter((n) => Number.isFinite(n) && n > 0);
  const cost = rows.map((r) => Number(r.cost_per_hire)).filter((n) => Number.isFinite(n) && n > 0);
  const d = mean(days);
  const c = mean(cost);
  return { avgTimeToFill: d === null ? null : Math.round(d), costPerHire: c === null ? null : Math.round(c) };
}

export interface ClientTotals {
  clients: number;
  placements: number;
  activePositions: number;
  clientsHiring: number;
  /** Placement-weighted across clients that have the value; null when nobody does. */
  avgTimeToFill: number | null;
  avgCostPerHire: number | null;
}

function weighted(clients: ClientMetric[], pick: (c: ClientMetric) => number | null): number | null {
  let sum = 0;
  let n = 0;
  for (const c of clients) {
    const v = pick(c);
    if (v === null || c.placements <= 0) continue;
    sum += v * c.placements;
    n += c.placements;
  }
  return n ? Math.round(sum / n) : null;
}

export function clientTotals(clients: ClientMetric[]): ClientTotals {
  return {
    clients: clients.length,
    placements: clients.reduce((s, c) => s + c.placements, 0),
    activePositions: clients.reduce((s, c) => s + c.activePositions, 0),
    clientsHiring: clients.filter((c) => c.activePositions > 0).length,
    avgTimeToFill: weighted(clients, (c) => c.avgTimeToFill),
    avgCostPerHire: weighted(clients, (c) => c.costPerHire),
  };
}

/** Most placements first; only clients with at least one. Never mutates the input. */
export function topByPlacements(clients: ClientMetric[], n = 3): ClientMetric[] {
  return clients.filter((c) => c.placements > 0).sort((a, b) => b.placements - a.placements).slice(0, n);
}

/** Fastest time-to-fill first; only clients with a recorded value. Never mutates the input. */
export function fastestToFill(clients: ClientMetric[], n = 3): ClientMetric[] {
  return clients.filter((c) => c.avgTimeToFill !== null).sort((a, b) => a.avgTimeToFill! - b.avgTimeToFill!).slice(0, n);
}

/** "$12,400", or "—" with no currency sign when the value is missing. */
export function formatMoney(v: number | null): string {
  return v === null ? '—' : `$${v.toLocaleString('en-US')}`;
}

export function formatDays(v: number | null): string {
  return v === null ? '—' : `${v} day${v === 1 ? '' : 's'}`;
}
