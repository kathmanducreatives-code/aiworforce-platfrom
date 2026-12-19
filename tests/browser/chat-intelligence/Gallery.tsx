// Component gallery: every intelligence component and primitive with Northwind fixture data.
// Clicking a company, source or signal opens the same contextual panel the chat uses.
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import ChatComposerPro from '@/components/chat/workspace/ChatComposerPro';
import { IntelligenceProvider, type CompanyTab, type PanelTarget } from '@/components/intelligence/context';
import { ContextPanel } from '@/components/intelligence/ContextPanel';
import { BlockView, MessageView } from '@/components/intelligence/BlockRenderer';
import { ContactCard } from '@/components/intelligence/company';
import { SignalCard } from '@/components/intelligence/signals';
import { EvidenceRow } from '@/components/intelligence/evidence';
import { Chart } from '@/components/intelligence/assessment';
import { ExecutionProgress } from '@/components/intelligence/interaction';
import { EntityRef, EvidenceRefs, FactValue, FixtureTag, Notice, Skeleton, Status, VerificationMark, Empty } from '@/components/intelligence/primitives';
import type { Block, Message } from '@/components/intelligence/contract';
import { DATA, SCENARIOS } from './fixtures';

const blocksOf = (sid: string) => SCENARIOS.find((s) => s.id === sid)!.messages.flatMap((m) => m.blocks ?? []);
const find = <T extends Block['type']>(sid: string, type: T) => blocksOf(sid).find((b) => b.type === type) as Extract<Block, { type: T }>;

function G({ n, title, note, children, wide }: { n: string; title: string; note?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className="gx-sec" id={`c${n}`} data-wide={wide}>
      <header className="gx-sec__head"><span className="gx-sec__n">{n}</span><h2>{title}</h2>{note && <p>{note}</p>}</header>
      <div className="gx-sec__body">{children}</div>
    </section>
  );
}

export default function Gallery({ onToast }: { onToast: (t: string) => void }) {
  const [stack, setStack] = useState<PanelTarget[]>([]);
  const target = stack[stack.length - 1] ?? null;
  const ret = useRef<HTMLElement | null>(null);
  const open = useCallback((t: PanelTarget, from?: HTMLElement | null) => { if (from) ret.current = from; setStack((s) => [...s.slice(-5), t]); }, []);
  const close = useCallback(() => { setStack([]); requestAnimationFrame(() => ret.current?.focus()); }, []);
  const ctx = useMemo(() => ({ data: DATA, open, current: target, simulate: onToast }), [open, target, onToast]);
  const setTab = (tab: CompanyTab) => setStack((s) => { const c = s[s.length - 1]; return c?.kind === 'company' ? [...s.slice(0, -1), { ...c, tab }] : s; });
  const legacy = SCENARIOS.find((s) => s.id === 'H')!.messages.find((m) => m.legacy)! as Message;

  return (
    <IntelligenceProvider value={ctx}>
      <div className="gx ag-chat" data-panel={target ? 'docked' : 'none'}>
        <div className="gx-scroll">
          <header className="gx-head">
            <p className="gx-eyebrow">Agentory · Intelligence component system · UI-1 prototype</p>
            <h1>Component gallery</h1>
            <p>Seventeen components and their shared primitives, in Spatial Emerald × Titanium Glass. All content is <b>Northwind fixture data</b>; approvals and sends only show a prototype notice.</p>
            <FixtureTag>Prototype · fixture data</FixtureTag>
          </header>

          <G n="P" title="Primitives" note="Status, provenance, references, loading and empty states">
            <div className="gx-row">
              {(['positive', 'neutral', 'attention', 'negative', 'info', 'muted'] as const).map((t) => <Status key={t} tone={t}>{t[0].toUpperCase() + t.slice(1)}</Status>)}
            </div>
            <div className="gx-row">
              {(['verified', 'corroborated', 'single_source', 'inference', 'stale', 'contradicted', 'unverified'] as const).map((v) => <VerificationMark key={v} status={v} />)}
            </div>
            <div className="gx-row gx-row--text">
              <span>Verified fact: <FactValue fact={DATA.companies.acct_nw_01.industry} /></span>
              <span>Single source: <FactValue fact={DATA.companies.acct_nw_01.employees} /></span>
              <span>Unknown: <FactValue fact={null} /></span>
              <span>Entity: <EntityRef account_id="acct_nw_05" /></span>
              <span>Sources: <EvidenceRefs refs={['E1', 'E2', 'E99']} /></span>
            </div>
            <div className="gx-grid2"><Skeleton /><Empty>No buying signals recorded for this company.</Empty></div>
          </G>

          <G n="M" title="Messages" note="Neutral user message; editorial agent response; legacy Markdown fallback">
            <div className="ix-thread gx-thread">
              <MessageView m={{ id: 'g-u', role: 'user', text: 'Which of our existing companies should we prioritize?', ts: '2026-12-19T09:02:00Z' }} />
              <MessageView m={{ id: 'g-a', role: 'agent', agent: 'orion', ts: '2026-12-19T09:02:00Z', text: '**Start with Kestrel Fabrication.** It is the only company with a verified buying trigger and a named operations buyer.', followUps: ['Draft outreach to Kestrel', 'Verify the pending companies'] }} />
              <MessageView m={legacy} />
            </div>
          </G>

          <G n="C" title="Workforce Chat composer" note="The real ChatComposerPro (titanium edge, agent picker, platinum send). Sending is offline in this harness.">
            <div className="ix-thread gx-thread"><ChatComposerPro listen={false} placeholder="Ask your AI workforce" /></div>
          </G>

          <G n="1" title="Company Intelligence Card"><div className="gx-grid2"><BlockView block={{ type: 'company_summary', account_id: 'acct_nw_01' }} /><BlockView block={{ type: 'company_summary', account_id: 'acct_nw_04' }} /></div></G>
          <G n="2" title="Interactive Company Comparison Table" note="Sort, search, filter, expand; ranking kept; nothing silently dropped" wide><BlockView block={find('A', 'company_comparison')} /></G>
          <G n="3" title="Company Intelligence Panel" note="Opens on the right from any company reference. Try it:">
            <div className="gx-row gx-row--text">
              {['acct_nw_01', 'acct_nw_05', 'acct_nw_04', 'acct_nw_08'].map((id) => <EntityRef key={id} account_id={id} />)}
            </div>
          </G>
          <G n="4" title="Contact and Decision-Maker Card"><div className="gx-grid2">{Object.values(DATA.contacts).slice(0, 2).map((c) => <ContactCard key={c.id} contact={c} />)}</div></G>
          <G n="5" title="LISA Signal Card"><div className="gx-grid2"><SignalCard signal={DATA.signals.sig_01} /><SignalCard signal={DATA.signals.sig_05} /></div></G>
          <G n="6" title="Event Timeline" note="Confirmed, planned and uncertain dates are drawn differently"><BlockView block={find('D', 'event_timeline')} /></G>
          <G n="7" title="Evidence Panel"><BlockView block={find('D', 'evidence_list')} /><div className="gx-mt"><EvidenceRow item={DATA.evidence.E1} defaultOpen /></div></G>
          <G n="8" title="Commercial Assessment" note="Facts with sources, interpretation labelled as such, no invented confidence"><BlockView block={find('A', 'commercial_assessment')} /></G>
          <G n="9" title="Goal Progress" note="Remaining is not calculated without measured customers; leads are not customers"><BlockView block={find('G', 'goal_progress')} /></G>
          <G n="10" title="Intelligence Charts" note="Real relationships from the fixture records; hover or focus a bar for its value">
            <div className="gx-grid2">
              {blocksOf('G').filter((b) => b.type === 'chart').map((b, i) => <BlockView key={i} block={b} />)}
              <Chart spec={{ kind: 'comparison', title: 'Fit score by company', unit: 'points', rows: ['acct_nw_01', 'acct_nw_02', 'acct_nw_03', 'acct_nw_05', 'acct_nw_10'].map((id) => ({ label: DATA.companies[id].name, value: DATA.companies[id].score?.value ?? null, basis: DATA.companies[id].score?.basis ?? 'stored' })) }} />
              <Chart spec={{ kind: 'outcomes', title: 'Workflow outcomes · last 30 days', rows: [{ label: 'LISA monitoring', completed: 4, failed: 0, cancelled: 0 }, { label: 'ATLAS verification', completed: 2, failed: 1, cancelled: 0 }, { label: 'ATLAS discovery', completed: 1, failed: 0, cancelled: 1 }, { label: 'LYRA drafts', completed: 0, failed: 0, cancelled: 0 }] }} />
              <Chart spec={{ kind: 'distribution', title: 'Zero state', unit: 'companies', bins: [{ label: '<50', count: 0 }, { label: '50+', count: 0 }] }} />
            </div>
          </G>
          <G n="11" title="LISA Monitoring Plan" note="What runs, what never runs, limits and cost — before approval"><BlockView block={find('C', 'monitoring_plan')} /></G>
          <G n="12" title="ATLAS Verification Plan" note="Existing companies only — clearly not discovery" wide><BlockView block={find('B', 'verification_plan')} /></G>
          <G n="13" title="Workforce Mission" note="Stages from hard dependencies; parallel, optional, waiting, blocked and completed steps" wide><BlockView block={find('E', 'workforce_mission')} /></G>
          <G n="14" title="Credit and Cost Breakdown">
            <BlockView block={{ type: 'cost_breakdown', title: 'Mission spend', lines: [
              { label: 'LISA · expansion search', estimated_usd: 0.42, cap_usd: 0.6, actual_usd: 0.37 },
              { label: 'ATLAS · identity resolution', estimated_usd: 0, cap_usd: 0, actual_usd: 0, note: 'Matched existing records; nothing bought' },
              { label: 'ATLAS · verification', estimated_usd: 0.18, cap_usd: 0.25, actual_usd: null, note: 'Awaiting approval' },
              { label: 'ATLAS · decision-makers', estimated_usd: null, cap_usd: null, actual_usd: null, note: 'Provider unavailable — no estimate' },
            ], credits: { balance: 1, required: 4 }, note: 'Charged amounts are what providers billed. Credits are shown as the workspace balance; no dollar-to-credit conversion is implied.' }} />
          </G>
          <G n="15" title="LYRA Draft Preview" note="Edit, approve and send are separate; nothing sends here"><BlockView block={find('F', 'draft_preview')} /></G>
          <G n="16" title="Clarification" note="Only when a real decision is needed">
            <BlockView block={{ type: 'clarification', question: 'Do you want new companies, or to work with the ones you have?', freeText: true, options: [
              { id: 'new', label: 'Search new companies', detail: 'LISA and ATLAS discover; costs apply after approval' },
              { id: 'verify', label: 'Verify existing companies', detail: 'ATLAS checks the 7 unverified records' },
              { id: 'brain', label: 'Use current knowledge', detail: 'ORION answers from Company Brain — free' },
            ] }} />
          </G>
          <G n="17" title="Activity and Progress" note="One quiet line with the server's real state — no fake steps or percentages">
            <div className="gx-stack">
              {(['understanding', 'planning', 'awaiting_approval', 'executing', 'reviewing', 'completed', 'blocked', 'failed'] as const).map((s) => (
                <ExecutionProgress key={s} stage={s} detail={s === 'executing' ? 'LISA · 7 of 12 searches' : s === 'blocked' ? 'People search provider unavailable' : s === 'failed' ? 'Website read timed out — nothing charged' : null} since={null} />
              ))}
            </div>
          </G>
          <G n="H" title="Unavailable and missing states">
            <div className="gx-stack">
              {find('H', 'notice') && blocksOf('H').filter((b) => b.type === 'notice').map((b, i) => <BlockView key={i} block={b} />)}
              <Notice tone="blocked" title="Execution blocked" body="ATLAS cannot run while the workspace has no approved ICP. Nothing ran." />
            </div>
          </G>
        </div>
        {target && (
          <aside className="ix-panelwrap is-docked gx-panel">
            <ContextPanel target={target} mode="docked" onClose={close} onBack={() => setStack((s) => s.slice(0, -1))} canBack={stack.length > 1} onTab={setTab} />
          </aside>
        )}
      </div>
    </IntelligenceProvider>
  );
}
