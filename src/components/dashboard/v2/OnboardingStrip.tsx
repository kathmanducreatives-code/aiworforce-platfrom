import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useFirstWorkflow } from '@/hooks/useFirstWorkflow';
import { useSetupProgress } from '@/hooks/useSetupProgress';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * SETUP, as one button in the header: how far along. It opens to the next step, every step and to the first workflow's
 * inputs, cost and safety note. It shows only while something is left and nobody dismissed it; an incomplete
 * Company Brain cannot be dismissed. Starting the first workflow opens its own costed Start card in the chat.
 */
export default function OnboardingStrip({ data, justFinished }: { data: PremiumDashboardData; justFinished: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(justFinished);
  const first = useFirstWorkflow();
  const setup = useSetupProgress({ workspaceId: data.workspaceId, brainReady: data.brainReady, hasDrafts: data.signalFeed.drafts.length > 0 });
  const { next, steps, done } = setup;
  if (!setup.known || data.brainLoading || data.brainFailed || !next || (setup.dismissed && data.brainReady)) return null;

  const offer = next.id === 'run' && first.offered;
  const dismiss = () => { setup.dismiss(); if (first.offered) void first.skip(); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="desk-setup" data-testid="onboarding-strip">Setup <b>{done} of {steps.length}</b></button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="bi-setup desk-setup__panel" aria-label="Setup">
        <div className="bi-setup__line">
          <span className="bi-setup__next">{justFinished && next.id === 'run' ? 'Your Company Brain is ready. ' : ''}<span>Next:</span> {next.label}{next.note && <em> {next.note}</em>}</span>
          {offer
            ? <button type="button" className="bi-btn" disabled={first.running} onClick={() => void first.run()}>{first.running && <Loader2 className="bi-spin" aria-hidden />}Prepare it</button>
            : next.action && <button type="button" className="bi-btn" onClick={() => navigate(next.action!.route)}>{next.action.label}</button>}
        </div>
        <div className="bi-setup__more">
          <ol>
            {steps.map((s) => (
              <li key={s.id} data-done={s.done || undefined} data-next={s.id === next.id || undefined}>
                <span className="bi-setup__tick">{s.done ? <Check aria-label="Done" /> : null}</span>
                <span className="bi-row__main"><b>{s.label}</b><span>{s.note ?? s.description}</span></span>
                {s.action && s.id !== next.id && <button type="button" className="bi-link" onClick={() => navigate(s.action!.route)}>{s.action.label}<ArrowRight aria-hidden /></button>}
              </li>
            ))}
          </ol>
          {offer && (
            <div className="bi-setup__first">
              <h3>{first.firstMove.workflowName}</h3>
              <p>{first.firstMove.why}</p>
              <dl>
                <div><dt>Inputs</dt><dd>{first.inputsSummary}</dd></div><div><dt>Agents</dt><dd>{first.team}</dd></div>
                <div><dt>Result</dt><dd>{first.firstMove.outputDescription}</dd></div><div><dt>Estimate</dt><dd>about {first.firstMove.estimatedCredits || '5'} credits</dd></div>
                <div><dt>Safety</dt><dd>{first.firstMove.safetyNote}</dd></div>
              </dl>
              <p className="bi-foot"><span>Preparing opens the chat, where you review the cost and start it.</span><button type="button" className="bi-link" onClick={() => navigate('/workflows')}>All workflows</button><button type="button" className="bi-link" onClick={first.askOrion}>Ask Orion</button><button type="button" className="bi-link" onClick={() => void first.skip()}>Skip</button></p>
            </div>
          )}
          {data.brainReady && <button type="button" className="bi-link" onClick={dismiss}>Hide setup</button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
