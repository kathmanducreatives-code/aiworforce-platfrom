// DEVELOPMENT-ONLY simulation of lead-pipeline for the Workbench (MRLE).
//
// Active only when BOTH hold: a Vite development build (import.meta.env.DEV) and
// VITE_STRATEGY_DISCOVERY_MOCK is 'true' (ready plan → run) or 'blocked' (a REQUIRED
// requirement no tool can check → review-only re-plan). A production build never enables it.
//
// The responses are NOT hand-written: scripts/dev/mrle-simulation.ts produced them from the
// real lead-pipeline service with mocked providers (synthetic .example companies). The panel
// labels everything from here "Simulated data". No network call is made.

import { strategyDiscoveryUiEnabled, type Invoke } from './strategyDiscovery';

/** The generated simulation (src/lib/__fixtures__/strategyDiscoverySimulation.json). */
export interface Simulation { simulated: true; plan: Canned; run: Canned; blockedPlan: Canned; reviewOnlyPlan: Canned }

export type MockMode = 'off' | 'ready' | 'blocked' | 'server';

export function strategyDiscoveryMockMode(env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {}): MockMode {
  if (env.DEV !== true) return 'off';
  return env.VITE_STRATEGY_DISCOVERY_MOCK === 'true' ? 'ready' : env.VITE_STRATEGY_DISCOVERY_MOCK === 'blocked' ? 'blocked'
    : env.VITE_STRATEGY_DISCOVERY_MOCK === 'server' ? 'server' : 'off';
}

export type Canned = { status: number; body: unknown };
const respond = <T>(c: Canned): { data: T | null; error: (Error & { context?: Response }) | null } =>
  c.status < 300 ? { data: c.body as T, error: null }
    : { data: null, error: Object.assign(new Error(`HTTP ${c.status}`), { context: new Response(JSON.stringify(c.body), { status: c.status }) }) };

/** An `Invoke` that answers from the generated simulation, after a short delay. */
export function simulatedInvoke(mode: Exclude<MockMode, 'off'>, simulation: Simulation, delayMs = 500): Invoke {
  return (async <T,>(name: string, body: unknown) => {
    await new Promise((r) => setTimeout(r, delayMs));
    const b = (body ?? {}) as { action?: string; allow_review_only?: boolean };
    if (name !== 'lead-pipeline') return respond<T>({ status: 404, body: { error: 'not simulated' } });
    if (b.action === 'strategy_plan') {
      if (mode === 'blocked') return respond<T>(b.allow_review_only ? simulation.reviewOnlyPlan : simulation.blockedPlan);
      return respond<T>(simulation.plan);
    }
    if (b.action === 'strategy_run') return respond<T>(simulation.run);
    return respond<T>({ status: 400, body: { error: 'unknown action' } });
  }) as Invoke;
}

// ── 'server': the local ATLAS simulator backend (scripts/dev/atlas-sim/server.ts) ──────────────
// The REAL lead-pipeline service on 127.0.0.1 with every provider faked: plan, approval, budgets,
// provider isolation and stage codes behave exactly as deployed, at $0. Development builds only.

/** What the dev preview chose: the scenario, and the approval cases it can simulate. */
export const simControls: { scenario: string | null; clockHours: number; otherWorkspace: boolean } = { scenario: null, clockHours: 0, otherWorkspace: false };

export const simServerUrl = (env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {}): string =>
  typeof env.VITE_ATLAS_SIM_URL === 'string' && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.VITE_ATLAS_SIM_URL) ? env.VITE_ATLAS_SIM_URL : 'http://127.0.0.1:8787';

/** An `Invoke` that answers from the local simulator backend, shaped as supabase-js answers. */
export function serverInvoke(base = simServerUrl(), accessToken: (() => Promise<string | null>) | null = null): Invoke {
  return (async <T,>(name: string, body: unknown) => {
    if (name !== 'lead-pipeline') return respond<T>({ status: 404, body: { error: 'not simulated' } });
    let res: Response;
    // The integrated local backend (scripts/dev/atlas-local) reads the Company Brain as YOU, under
    // RLS: it needs your session. Sent only to a loopback URL (simServerUrl refuses anything else).
    const token = accessToken ? await accessToken().catch(() => null) : null;
    try {
      res = await fetch(`${base}/lead-pipeline`, { method: 'POST', body: JSON.stringify(body), headers: {
        'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(simControls.scenario ? { 'x-atlas-scenario': simControls.scenario } : {}),
        // Only the RUN is moved later: the plan's token is issued now, so it can expire.
        ...(simControls.clockHours && (body as { action?: string })?.action === 'strategy_run' ? { 'x-atlas-clock-hours': String(simControls.clockHours) } : {}),
        ...(simControls.otherWorkspace ? { 'x-atlas-workspace': 'other' } : {}) } });
    } catch {
      return respond<T>({ status: 503, body: { error: `The ATLAS simulator is not running at ${base} (npm run dev:atlas-server).` } });
    }
    const json = await res.json().catch(() => ({ error: 'unreadable simulator answer' }));
    return respond<T>({ status: res.status, body: json });
  }) as Invoke;
}

/**
 * True when the discovery panel renders for this request — and so OWNS execution: its plan, limits,
 * provider isolation and signed approval are the only way to run (the mission card's legacy Start
 * is withdrawn while this is true). Mirrors the panel's own render condition.
 */
export function strategyDiscoveryActive(query: string, env?: Record<string, unknown>): boolean {
  return (strategyDiscoveryUiEnabled(env) || strategyDiscoveryMockMode(env) !== 'off') && !!query.trim();
}
