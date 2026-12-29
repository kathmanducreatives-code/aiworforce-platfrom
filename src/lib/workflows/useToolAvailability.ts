import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_TOOL_AVAILABILITY, type ToolAvailabilityMap } from './tools';

let cached: ToolAvailabilityMap | null = null;
/** A failed probe (e.g. the function is not deployed) is not asked again by every mount. */
const RETRY_AFTER_MS = 5 * 60_000;
let failedAt = 0;
let inflight: Promise<ToolAvailabilityMap> | null = null;

async function fetchAvailability(): Promise<ToolAvailabilityMap> {
  if (cached) return cached;
  if (inflight) return inflight;
  if (failedAt && Date.now() - failedAt < RETRY_AFTER_MS) return DEFAULT_TOOL_AVAILABILITY;
  inflight = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke('tool-availability', { body: {} });
      if (error || !data) { failedAt = Date.now(); return DEFAULT_TOOL_AVAILABILITY; }
      const map = { ...DEFAULT_TOOL_AVAILABILITY, ...(data as Partial<ToolAvailabilityMap>) };
      cached = map;
      return map;
    } catch {
      failedAt = Date.now();
      return DEFAULT_TOOL_AVAILABILITY;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function useToolAvailability(): ToolAvailabilityMap {
  const [state, setState] = useState<ToolAvailabilityMap>(cached ?? DEFAULT_TOOL_AVAILABILITY);
  useEffect(() => {
    let active = true;
    fetchAvailability().then((m) => { if (active) setState(m); });
    return () => { active = false; };
  }, []);
  return state;
}

/** The provider check itself failed, so whether anything is connected is not known. False while it is still running. */
export function useToolCheckFailed(): boolean {
  const [didFail, setDidFail] = useState(!cached && failedAt > 0);
  useEffect(() => {
    let active = true;
    fetchAvailability().then(() => { if (active) setDidFail(!cached && failedAt > 0); });
    return () => { active = false; };
  }, []);
  return didFail;
}
