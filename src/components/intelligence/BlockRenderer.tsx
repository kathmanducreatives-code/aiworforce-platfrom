// The shared renderer: one typed block → one Agentory component. The frontend owns layout, typography,
// colour, behaviour and accessibility; a block carries data only (never HTML, script or style).
// An unknown block type renders nothing visible but a quiet note, so a newer server never breaks the chat.
import MarkdownText from '@/components/chat/workspace/MarkdownText';
import type { Block, Message } from './contract';
import { useIntelligence } from './context';
import { CompanyCard, CompanyTable, ContactCard } from './company';
import { EventTimeline, SignalList } from './signals';
import { EvidenceList } from './evidence';
import { Chart, CommercialAssessment, GoalProgress } from './assessment';
import { CostBreakdown, MissionView, MonitoringPlan, VerificationPlan } from './plans';
import { Clarification, DraftPreview, ExecutionProgress } from './interaction';
import { MessageHeader, Notice } from './primitives';

export function BlockView({ block }: { block: Block }) {
  const { data, simulate } = useIntelligence();
  switch (block.type) {
    case 'company_summary': return <CompanyCard account_id={block.account_id} />;
    case 'company_comparison': return <CompanyTable account_ids={block.account_ids} ranked={block.ranked} title={block.title} basis={block.basis} />;
    case 'contact_summary': return <div className="ix-block ix-contacts">{block.contact_ids.map((id) => data.contacts[id] && <ContactCard key={id} contact={data.contacts[id]} />)}</div>;
    case 'signal_summary': return <div className="ix-block ix-block--wide"><SignalList signal_ids={block.signal_ids} /></div>;
    case 'event_timeline': return <EventTimeline title={block.title} events={block.events} />;
    case 'evidence_list': return <EvidenceList refs={block.refs} />;
    case 'commercial_assessment': return <CommercialAssessment a={block} />;
    case 'goal_progress': return <GoalProgress g={block} />;
    case 'chart': return <Chart spec={block.chart} />;
    case 'monitoring_plan': return <div className="ix-block"><MonitoringPlan plan={block.plan} /></div>;
    case 'verification_plan': return <div className="ix-block ix-block--wide"><VerificationPlan plan={block.plan} /></div>;
    case 'workforce_mission': return <MissionView title={block.title} tasks={block.tasks} unknowns={block.unknowns} />;
    case 'cost_breakdown': return <CostBreakdown title={block.title} lines={block.lines} credits={block.credits} note={block.note} />;
    case 'draft_preview': return <div className="ix-block"><DraftPreview draft={block.draft} /></div>;
    case 'clarification': return <div className="ix-block"><Clarification question={block.question} options={block.options} freeText={block.freeText} /></div>;
    case 'execution_progress': return <div className="ix-block"><ExecutionProgress stage={block.stage} detail={block.detail} since={block.since} /></div>;
    case 'notice': return <div className="ix-block"><Notice tone={block.tone} title={block.title} body={block.body} action={block.action} onAction={() => simulate(`${block.action} — prototype only.`)} /></div>;
    default: return <p className="ix-quiet">This part of the answer uses a format this version cannot show.</p>;
  }
}

export function MessageView({ m, onFollowUp }: { m: Message; onFollowUp?: (t: string) => void }) {
  if (m.role === 'user') {
    return <div className="ix-user" data-msg={m.id}><div className="ix-user__bubble">{m.text}</div></div>;
  }
  return (
    <article className="ix-agent" data-msg={m.id} aria-label={`${m.agent} said`}>
      <MessageHeader agent={m.agent ?? 'orion'} ts={m.ts} />
      <div className="ix-agent__body">
        {m.text && <div className="ix-prose ag-prose"><MarkdownText text={m.text} /></div>}
        {m.blocks?.map((b, i) => <BlockView key={i} block={b} />)}
        {m.followUps && m.followUps.length > 0 && (
          <div className="ix-followups">
            {m.followUps.map((f) => <button key={f} type="button" className="ix-follow" onClick={() => onFollowUp?.(f)}>{f}</button>)}
          </div>
        )}
      </div>
    </article>
  );
}
