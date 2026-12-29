// How far the Company Brain's essentials are, by the assessment the Company Brain page itself shows ("6 of 7").
import { useMemo } from 'react';
import { assessCompanyBrain, assessIcpConsistency } from '@/lib/companyBrain/completion';
import { useCompanyBrain } from './useCompanyBrain';

export interface BrainEssentials { complete: number; total: number; /** The first essential still open, by name. */ next: string | null }

/** Null until the Brain has been read: not known is not incomplete. */
export function useBrainEssentials(): BrainEssentials | null {
  const { data } = useCompanyBrain();
  return useMemo(() => {
    if (!data) return null;
    const profile = data.profile as Record<string, unknown>;
    const a = assessCompanyBrain(profile, { conflicts: assessIcpConsistency(profile).conflicts });
    return { ...a.required, next: a.sections.find((s) => s.tier === 'required' && s.status !== 'complete')?.title ?? null };
  }, [data]);
}
