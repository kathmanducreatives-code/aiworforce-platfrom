// The whole stored brief, in the app's report sheet. It only shows what the brief holds.
import { useEffect, useRef } from 'react';
import { ArrowRight, X } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import DossierPanel from '@/components/signals/dossier/DossierPanel';
import ReportSection from '@/components/signals/dossier/ReportSection';
import { briefSections, CONFIDENCE_LABEL, unreadNote, wordingNote, type BriefLine, type EvidenceRef, type ExecutiveBrief } from '@/lib/orion/executiveBrief';
import { fullTime, orionAction, type PriorityRecord } from '@/lib/dashboard/priorities';
import ExecutiveRecords from './ExecutiveRecords';

export type BriefFocus = 'top' | 'developments' | 'opportunities' | 'risks' | 'decisions' | 'next';
const records = (ev: readonly EvidenceRef[]): PriorityRecord[] => ev.map((e) => ({ id: `${e.table}:${e.id}`, label: e.title, detail: null, at: e.occurred_at, route: e.route, href: e.source_url ?? null }));

export default function BriefInspector({ brief, focus, outdated, onClose, onNavigate }: {
  brief: ExecutiveBrief | null; focus: BriefFocus | null; outdated: boolean; onClose: () => void; onNavigate: (route: string) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus || focus === 'top') return;
    const t = window.setTimeout(() => body.current?.querySelector(`[data-focus="${focus}"]`)?.scrollIntoView({ block: 'start' }), 60);
    return () => window.clearTimeout(t);
  }, [focus]);
  if (!brief) return null;
  const s = briefSections(brief);
  // "R-P…" steps are the priorities' own actions, already shown with them.
  const steps = brief.recommended_actions.filter((r) => !r.id.startsWith('R-P'));
  const go = (r: string) => { onClose(); onNavigate(r); };
  const lines = (key: BriefFocus, title: string, items: BriefLine[], by?: string) => items.length > 0 && (
    <div data-focus={key}>
      <ReportSection title={title} by={by}>
        <ul className="ex-lines">
          {items.map((l) => (
            <li key={l.id}><h4>{l.title}</h4>{l.detail && <p>{l.detail}</p>}<ExecutiveRecords about={l.title} records={records(l.evidence)} onOpen={go} /></li>
          ))}
        </ul>
      </ReportSection>
    </div>
  );
  return (
    <DossierPanel open={!!focus} onClose={onClose} title="Executive brief" description="Orion's full brief, with the records behind each statement" testId="brief-inspector">
      <div className="sd ex-sheet">
        <div className="sd-bar"><span className="sd-bar__title" data-on="true">Executive brief</span><div className="sd-bar__end"><button type="button" className="rd-close" onClick={onClose} aria-label="Close executive brief"><X /></button></div></div>
        <div className="sd-body" ref={body}>
          <header className="sd-head">
            <p className="ex-by"><AgentPortrait agentId="orion" size={22} decorative interactive={false} /><span>Orion</span></p>
            <h2 className="ex-lead">{brief.summary}</h2>
            <dl className="sd-dates">
              <div><dt>Generated</dt><dd>{fullTime(brief.generated_at)}</dd></div>
              <div><dt>Covers</dt><dd>last {brief.window_days} days</dd></div>
              {outdated && <div data-tone="attention"><dt>Status</dt><dd>Out of date</dd></div>}
            </dl>
          </header>
          {brief.priorities.length > 0 && (
            <ReportSection title="What matters most">
              <ol className="ex-lines">
                {brief.priorities.map((p) => (
                  <li key={p.id}>
                    <h4>{p.title}</h4><p>{p.why}</p>
                    <ExecutiveRecords about={p.title} records={records(p.evidence)} onOpen={go} />
                    <button type="button" className="ex-link" onClick={() => go(p.action.route)}>{p.action.label}<ArrowRight aria-hidden /></button>
                  </li>
                ))}
              </ol>
            </ReportSection>
          )}
          {lines('developments', 'Business developments', s.developments, 'From recorded signals')}
          {lines('opportunities', 'Emerging opportunities', s.opportunities, 'From your leads')}
          {lines('risks', 'Risks and issues', s.risks)}
          {lines('decisions', 'Decisions waiting on you', s.decisions)}
          {steps.length > 0 && (
            <div data-focus="next">
              <ReportSection title="More recommended steps" by="In Orion's order">
                <ol className="ex-lines">
                  {steps.map((r) => (
                    <li key={r.id}><h4>{orionAction(r.action)}</h4><p>{r.why}</p><ExecutiveRecords records={records(r.evidence)} onOpen={go} /></li>
                  ))}
                </ol>
              </ReportSection>
            </div>
          )}
          <ReportSection title="About this brief">
            <p>{wordingNote(brief)}</p>
            <p>{CONFIDENCE_LABEL[brief.confidence.overall]}. {brief.brain.used ? 'Ranked against your Company Brain.' : 'The Company Brain was not complete enough to rank against.'}</p>
            {unreadNote(brief) && <p className="sd-quiet">{unreadNote(brief)}</p>}
            {brief.confidence.notes.filter((n) => !/^Could not read/.test(n)).map((n) => <p key={n} className="sd-quiet">{n}</p>)}
          </ReportSection>
        </div>
      </div>
    </DossierPanel>
  );
}
