// LISA, the Signals specialist, as a contextual panel opened by Ask Lisa. Same modes and the same
// message as the previous rail: every message goes with { department: 'lisa', lisa_mode } and is
// answered by pilot-chat's LISA branch; the answer opens in Workforce Chat. A suggested prompt only
// fills the composer — nothing is sent until the person presses Send.

import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { sendAgentCommand } from '@/lib/agentCommand';

type Mode = 'brief' | 'watch' | 'analyze' | 'ask';

// Each mode CHANGES WHAT LISA DOES (pilot-chat's LISA branch reads `lisa_mode`):
//   brief / analyze / ask → LISA answers from the Company Brain + recorded canonical signals
//   watch                 → a reviewable monitoring DRAFT (nothing runs until approved + activated)
const MODES: { id: Mode; label: string; does: string; prompts: string[] }[] = [
  { id: 'brief', label: 'Brief', does: 'What your recorded signals say, and which are worth watching.',
    prompts: ['Which buying signals should we prioritize, and why?', 'Summarise the strongest recorded signals', 'What changed since my last review?'] },
  { id: 'watch', label: 'Watch', does: 'Drafts a monitoring plan. Nothing runs until it is approved.',
    prompts: ['Watch for US manufacturers and distributors that are expanding', 'Watch for companies in our ICP hiring Account Executives', 'Watch our main competitor for launches and pricing changes'] },
  { id: 'analyze', label: 'Analyze', does: 'Checks recorded signals: verification, relevance and gaps.',
    prompts: ['Analyse the strongest recorded signal', 'Which recorded signals are unverified, and what would verify them?', 'Which signals match our ICP best?'] },
  { id: 'ask', label: 'Ask', does: 'Anything about signals, from your Company Brain and records.',
    prompts: ['What would a stronger radar include for us?', 'How do you verify a signal?', 'What can’t you see yet, and why?'] },
];

interface Props { agentName: string; agentRole: string; agentAvatar: string; agentStatus?: string | null }

export default function LisaPanel({ agentName, agentRole, agentAvatar, agentStatus = null }: Props) {
  const [mode, setMode] = useState<Mode>('brief');
  const [value, setValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const active = MODES.find((m) => m.id === mode)!;
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }, [value]);

  const send = async () => {
    const text = value.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    try {
      // The panel's MODE reaches LISA: it selects her task (pilot-chat LISA branch).
      await sendAgentCommand(text, {
        success: `Sent to ${agentName} — the answer opens in your workforce chat`,
        action_source: 'signals_lisa',
        metadata: { department: 'lisa', lisa_mode: mode },
      });
      setValue('');
    } finally { setSubmitting(false); }
  };

  const fill = (p: string) => { setValue(p); requestAnimationFrame(() => { taRef.current?.focus(); taRef.current?.setSelectionRange(p.length, p.length); }); };

  return (
    <>
      <header className="rd-panel__head pr-12" data-testid="lisa-panel">
        <div className="flex items-center gap-3">
          {agentAvatar ? <img src={agentAvatar} alt="" className="h-8 w-8 rounded-full object-cover ring-1 ring-white/15" /> : null}
          <div>
            <p className="m-0 flex items-center gap-2 text-[14.5px] font-semibold">{agentName}
              {agentStatus && <span className="inline-flex items-center gap-1.5 text-[12px] font-normal text-[var(--ag-fg-3)]"><span className="rd-dot" />{agentStatus}</span>}
            </p>
            <p className="m-0 text-[12.5px] text-[var(--ag-fg-3)]">{agentRole}</p>
          </div>
        </div>
      </header>

      <div className="rd-panel__body">
        <div className="rd-seg rd-lisa-modes mt-4 w-full" role="radiogroup" aria-label={`${agentName} mode`}>
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} onClick={() => setMode(m.id)} className="justify-center">{m.label}</button>
          ))}
        </div>
        <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--ag-fg-2)]" data-testid="lisa-mode-description">{active.does}</p>

        <p className="mb-2 mt-5 text-[12.5px] text-[var(--ag-fg-3)]">Suggested — adds to the message, does not send</p>
        <div className="rd-prompts">
          {active.prompts.map((p) => <button key={p} type="button" className="rd-prompt" onClick={() => fill(p)}>{p}</button>)}
        </div>
        <p className="mt-5 text-[12px] leading-relaxed text-[var(--ag-fg-3)]">{agentName} reports only signals recorded with a source, and calls one verified only when the evidence says so. Answers open in Workforce Chat.</p>
      </div>

      <div className="px-4 pb-4 pt-2">
        <div className="rd-composer">
          <textarea
            ref={taRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder={`${active.label}: ask ${agentName} about signals…`}
            aria-label={`Message ${agentName} (${active.label})`}
            rows={1}
          />
          <button onClick={() => void send()} disabled={!value.trim() || submitting} aria-label="Send" className="ag-btn ag-btn-primary rd-send"><ArrowUp /></button>
        </div>
      </div>
    </>
  );
}
