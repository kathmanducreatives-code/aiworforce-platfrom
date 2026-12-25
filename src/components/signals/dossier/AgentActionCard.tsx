// One supported action: which agent, what it accomplishes, what it needs (approval, credits, research),
// and the control that really starts it. An unavailable action says why instead of offering a dead button.
import type { ReactNode } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';

interface Props { agent: string; role: string; title: string; does: ReactNode; needs: string[]; button: string; onAct?: () => void; busy?: boolean; unavailable?: string | null; avatar?: string | null; testId?: string; primary?: boolean; /** Something to know before starting it. */ note?: string | null }
export default function AgentActionCard({ agent, role, title, does, needs, button, onAct, busy = false, unavailable = null, avatar, testId, primary = false, note = null }: Props) {
  return (
    <li className="sd-action" data-testid={testId} data-primary={primary}>
      <div className="sd-action__who">{avatar ? <img src={avatar} alt="" /> : <span className="sd-action__mark" aria-hidden>{agent.charAt(0)}</span>}<span><b>{agent}</b> {role}</span></div>
      <h4>{title}</h4>
      <p>{does}</p>
      <ul className="sd-needs" aria-label="Needs">{needs.map((x) => <li key={x}>{x}</li>)}</ul>
      {note && !unavailable && <p className="sd-action__no">{note}</p>}
      {unavailable ? <p className="sd-action__no">{unavailable}</p>
        : <button type="button" className="ag-btn ag-btn-secondary" onClick={onAct} disabled={busy}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{button}{!busy && <ArrowRight aria-hidden />}</button>}
    </li>
  );
}
