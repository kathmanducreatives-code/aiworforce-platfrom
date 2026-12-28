// SIGNALS DESIGN HARNESS ONLY — the Signals page's data hooks, answered from the scene. Writes do nothing.
import { useState } from 'react';
import { SCENE } from '../scenes';
import { DOSSIER_BRAIN } from '../dossierFixtures';
const BRAIN = { data: { profile: DOSSIER_BRAIN, updated_at: null }, refresh: async () => {}, loading: false };
export function useSignalFeed() {
  return { signals: SCENE.signals, clusters: [], relevance: {}, coverage: null, drafts: [], savedOutputs: [], loading: !!SCENE.loading,
    error: SCENE.error ?? null, refresh: async () => {}, scanning: false, lastRun: null, lastScanAt: null,
    runRadarScan: async () => ({ inserted: 0, per_category: {} }) } as never;
}
export function useSignalReviews() {
  const [reviewsBySignal, set] = useState<Record<string, { signal_id: string; status: string }>>(
    () => Object.fromEntries(Object.entries(SCENE.reviews).map(([k, v]) => [k, { signal_id: k, status: v }])));
  return { reviewsBySignal, loading: false,
    setReview: async (id: string, status: string) => set((m) => ({ ...m, [id]: { signal_id: id, status } })),
    bulkSetReview: async () => {} } as never;
}
export function useMonitoringPlans() {
  return { plans: SCENE.plans, available: SCENE.plansAvailable, loading: !!SCENE.loading, refresh: async () => {},
    decide: async () => ({ ok: false, message: 'Design preview — nothing was changed.' }),
    activeCount: SCENE.plans.filter((p) => p.status === 'active').length } as never;
}
export function useCompanyBrain() { return BRAIN as never; }
export function useDepartmentAgentStatus() { return 'Idle'; }
export function decisionText(o: string) { return o; }
export function sendAgentCommand() { return Promise.resolve(null); }
