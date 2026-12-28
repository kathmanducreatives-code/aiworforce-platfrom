export * from '../../../src/hooks/useSignalFeed';
import { SCENE } from '../signals-design/scenes';
import { STATE } from './state';
import { spreadSignals } from './briefFixtures';
const none = async () => {};
export function useSignalFeed() {
  const bad = STATE === 'error', wait = STATE === 'loading', empty = STATE === 'empty';
  return { signals: bad || wait || empty ? [] : spreadSignals(SCENE.signals), clusters: [], relevance: {}, coverage: null, drafts: [], savedOutputs: [], loading: wait,
    error: bad ? 'Signals could not be loaded.' : null, refresh: none, scanning: false, lastRun: null, lastScanAt: null, runRadarScan: async () => ({ inserted: 0, per_category: {} }) } as never;
}
