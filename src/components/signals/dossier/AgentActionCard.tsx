// One supported action: which agent, what it accomplishes, what it needs (approval, credits, research), and the
// control that really starts it. An unavailable action says why instead of offering a dead button.
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

interface Props { agent: string; role: string; title: string; does: ReactNode; needs: string[]; button: string; onAct?: () => void; busy?: boolean; unavailable?: string | null; testId?: string; primary?: boolean; /** Something to know before starting it. */ note?: string | null }
export default function AgentActionCard({ agent, role, title, does, needs, button, onAct, busy = false, unavailable = null, testId, primary = false, note = null }: Props) {
  return (
    <li className="sd-action" data-testid={testId} data-primary={primary}>
      <div>
        <h4>{title}</h4>
        <p>{does}</p>
        <p className="sd-needs"><span>{agent}, {role}</span><span className="sr-only">. Needs: </span>{needs.map((x) => <span key={x}>{x}</span>)}</p>
        {(unavailable ?? note) && <p className="sd-action__no">{unavailable ?? note}</p>}
      </div>
      {!unavailable && <button type="button" className="ag-btn ag-btn-secondary" onClick={onAct} disabled={busy}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}{button}</button>}
    </li>
  );
}
