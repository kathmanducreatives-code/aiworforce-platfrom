// DASHBOARD DESIGN HARNESS ONLY — the dashboard's data hooks, answered from the fictional scene.
import { SCENE } from '../scenes';
const loading = !!SCENE.loading;
export function useCompanyBrain() {
  return { workspaceId: 'ws', data: loading ? null : SCENE.brain, loading, isRefreshing: false, error: null, denied: null, refresh: async () => {} } as never;
}
export function useSignalFeed() {
  return {
    signals: loading ? [] : SCENE.signals, clusters: [], relevance: {}, coverage: null, loading,
    error: SCENE.signalsError ?? null, refresh: async () => {}, drafts: SCENE.drafts ?? [], savedOutputs: SCENE.savedOutputs ?? [],
    runRadarScan: async () => null,
  } as never;
}
export function useApprovals() { const a = loading ? [] : SCENE.approvals; return { approvals: a, loading, count: a.length } as never; }
export function useAllPlans() { return { plans: loading ? [] : SCENE.plans, loading } as never; }
export function useLeadLibrary() {
  return { data: loading || SCENE.leadsError ? undefined : SCENE.leads, isLoading: loading, isError: !!SCENE.leadsError } as never;
}
export function useAgentVisualStates() { return { states: SCENE.visual, ready: !loading } as never; }
export function useRecentActivity() {
  return { items: loading ? [] : SCENE.activity, state: loading ? 'loading' : 'ready', live: 'live', arrivedKey: null, retry: () => {} } as never;
}
