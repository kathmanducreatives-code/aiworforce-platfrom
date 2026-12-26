// Setup progress for the Overview's onboarding strip. Each step is checked against stored records, by the rules the
// old checklist used. If those records cannot be read, there is no progress to show: `known` is false.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { LEAD_ENRICHMENT_COLUMNS, countEnrichedLeads, enrichmentLookupFilter, type LeadEnrichmentRow } from '@/lib/leads/leadEnrichments';
import { listRecentRuns } from '@/lib/workflows/recentRuns';
import { DEFAULT_TOOL_AVAILABILITY } from '@/lib/workflows/tools';
import { useToolAvailability } from '@/lib/workflows/useToolAvailability';

export interface SetupStep { id: string; label: string; description: string; done: boolean; blocked: boolean; note: string | null; action: { label: string; route: string } | null }

const DISMISS_KEY = 'agentory.dashboard_checklist_dismissed';

export function useSetupProgress({ workspaceId, brainReady, hasDrafts }: { workspaceId: string | null; brainReady: boolean; hasDrafts: boolean }) {
  const tools = useToolAvailability();
  const [dbState, setDbState] = useState({ plansCount: 0, leadsCount: 0, contactsCount: 0, enrichedCount: 0, draftedCount: 0, loading: true, failed: false });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;

    async function fetchStatus() {
      try {
        const { data: plans, error: plansError } = await supabase
          .from('task_plans' as never)
          .select('id')
          .eq('workspace_id', workspaceId);

        if (plansError) throw plansError;
        if (!active || !plans || plans.length === 0) {
          setDbState({
            plansCount: 0,
            leadsCount: 0,
            contactsCount: 0,
            enrichedCount: 0,
            draftedCount: 0,
            loading: false, failed: false,
          });
          return;
        }

        const planIds = (plans as unknown as { id: string }[]).map((p) => p.id);

        const { data: leads, error: leadsError } = await supabase
          .from('lead_candidates' as never)
          .select('id, contact_id, status, account_id')
          .in('plan_id', planIds);

        if (leadsError) throw leadsError;
        const leadsList = (leads ?? []) as unknown as { id: string; contact_id: string | null; status: string | null; account_id: string | null }[];
        const leadIds = leadsList.map((l) => l.id);

        let enrichedCount = 0;
        if (leadIds.length > 0) {
          // A row IS the enrichment (there is no `status` column — filtering on
          // one answered 400 and pinned this step at 0). Leads with research,
          // matched by lead or by account, exactly as the Workbench matches.
          const accountIds = [...new Set(leadsList.map((l) => l.account_id).filter(Boolean))] as string[];
          const { data: enrichments } = await supabase
            .from('lead_enrichments' as never)
            .select(LEAD_ENRICHMENT_COLUMNS)
            .or(enrichmentLookupFilter(leadIds, accountIds)!);
          enrichedCount = countEnrichedLeads(leadsList, (enrichments ?? []) as unknown as LeadEnrichmentRow[]);
        }

        const contactsCount = leadsList.filter((l) => l.contact_id !== null).length;
        const draftedCount = leadsList.filter((l) => l.status === 'drafted' || l.status === 'approved').length;

        if (active) {
          setDbState({
            plansCount: plans.length,
            leadsCount: leadsList.length,
            contactsCount,
            enrichedCount,
            draftedCount,
            loading: false, failed: false,
          });
        }
      } catch (err) {
        console.error('Error fetching checklist state:', err);
        if (active) {
          setDbState((s) => ({ ...s, loading: false, failed: true }));
        }
      }
    }

    fetchStatus();
    const onRun = () => setTick((t) => t + 1);
    window.addEventListener('workflow:run-recorded', onRun);
    return () => { active = false; window.removeEventListener('workflow:run-recorded', onRun); };
  }, [workspaceId, tick]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` says a run was recorded in local storage
  const recentRuns = useMemo(() => listRecentRuns(), [tick]);

  const steps = useMemo<SetupStep[]>(() => {
    // The hook returns this very object while (or when) the provider check has no answer: not known is not "not set up".
    const checked = tools !== DEFAULT_TOOL_AVAILABILITY;
    const provider = (t: { configured?: boolean; enabled?: boolean } | undefined, name: string) =>
      t?.configured && t?.enabled ? null : checked ? `Needs ${name} connected` : `The ${name} connection could not be checked`;
    const ran = recentRuns.length > 0 || dbState.plansCount > 0;
    const results = dbState.leadsCount > 0, contacts = dbState.contactsCount > 0;
    const people = provider(tools.apify_people, 'Apify'), sites = provider(tools.firecrawl, 'Firecrawl');
    const step = (id: string, label: string, description: string, done: boolean, waits: boolean, note: string | null, action: SetupStep['action']): SetupStep =>
      ({ id, label, description, done, blocked: !done && (waits || !!note), note: done || waits ? null : note, action: done || waits ? null : note ? { label: 'Open Integrations', route: '/integrations' } : action });
    const library = { label: 'Open Lead Library', route: '/leads' };
    return [
      step('brain', 'Complete your Company Brain', 'Your profile, offer, competitors, voice and goals. Every agent works from it.', brainReady, false, null, { label: 'Continue setup', route: '/onboarding/company-brain' }),
      step('run', 'Run your first workflow', 'Atlas looks for companies that match your profile.', ran, !brainReady, null, { label: 'Open Workflows', route: '/workflows' }),
      step('review', 'Review the results', 'See which companies qualified, and why.', results, !ran, null, library),
      step('people', 'Find decision-makers', 'Contact details for the people who can buy.', contacts, !ran || !results, people, library),
      step('enrich', 'Research a company', 'Atlas reads its website for angles to use.', dbState.enrichedCount > 0, !contacts, sites, library),
      step('draft', 'Draft or export outreach', 'Lyra prepares a draft, or export the list as CSV.', hasDrafts || dbState.draftedCount > 0, !contacts, null, library),
    ];
  }, [recentRuns, dbState, tools, brainReady, hasDrafts]);

  const [dismissed, setDismissed] = useState<boolean>(() => { try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* private mode */ } setDismissed(true); };

  return { steps, done: steps.filter((s) => s.done).length, next: steps.find((s) => !s.done) ?? null, known: !!workspaceId && !dbState.loading && !dbState.failed, dismissed, dismiss };
}
