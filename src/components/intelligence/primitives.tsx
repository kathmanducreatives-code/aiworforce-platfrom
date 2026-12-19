// Shared primitives for the intelligence components: surface, message header, agent mark, semantic
// status, provenance marks, inline entity and evidence references, section and chart frames, notices.
// Everything is neutral graphite and typography; emerald is reserved for verified / positive meaning.
import type { ReactNode } from 'react';
import { AlertTriangle, Ban, CircleSlash, FileQuestion, Wallet } from 'lucide-react';
import AgentAvatar from '@/components/chat/workspace/agents/AgentAvatar';
import { resolveAgent } from '@/lib/agentResolver';
import { cn } from '@/lib/utils';
import type { AgentId, Fact, Verification } from './contract';
import { useIntelligence } from './context';

export const usd = (n: number | null | undefined) =>
  n == null ? '—' : `$${n < 1 ? n.toFixed(2) : n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
export const big = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : n.toLocaleString('en-US'));
export const day = (iso: string | null) => {
  if (!iso) return 'Undated';
  if (/^\d{4}-Q\d$/.test(iso)) return iso.replace('-', ' ');
  if (/^\d{4}$/.test(iso)) return iso;
  const d = new Date(iso.length === 7 ? `${iso}-01T00:00:00Z` : `${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', iso.length === 7 ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

const AGENT_SLUG: Record<Exclude<AgentId, 'brain'>, string> = { orion: 'orion', atlas: 'atlas', lisa: 'lisa', lyra: 'lyra' };

export function agentName(a: AgentId) {
  return a === 'brain' ? 'Agentory' : resolveAgent(AGENT_SLUG[a] ?? a).name;
}
export function agentRole(a: AgentId) {
  if (a === 'brain') return 'Chat Brain';
  return ({ orion: 'Executive intelligence', atlas: 'Discovery & verification', lisa: 'Market signals', lyra: 'Content & outreach' } as const)[a];
}

/** The real agent portrait (chat AgentAvatar), small; Chat Brain gets the neutral Agentory mark. */
export function AgentMark({ agent, size = 'sm' }: { agent: AgentId; size?: 'xs' | 'sm' }) {
  if (agent === 'brain') {
    const px = size === 'xs' ? 20 : 28;
    return (
      <span className="ix-brainmark" style={{ width: px, height: px }} aria-hidden>
        <svg viewBox="0 0 16 16" width={px * 0.5} height={px * 0.5}><path d="M8 1.5 14 13H2Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
      </span>
    );
  }
  return <AgentAvatar slug={AGENT_SLUG[agent] ?? agent} size={size} ring={false} />;
}

export function MessageHeader({ agent, ts }: { agent: AgentId; ts?: string }) {
  return (
    <header className="ix-msghead">
      <span aria-hidden className="contents"><AgentMark agent={agent} /></span>
      <span className="ix-msghead__name">{agentName(agent)}</span>
      <span className="ix-msghead__role">{agentRole(agent)}</span>
      {ts && <time className="ix-msghead__time" dateTime={ts}>{new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })}</time>}
    </header>
  );
}

export type Tone = 'positive' | 'neutral' | 'attention' | 'negative' | 'muted' | 'info';

export function Status({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('ix-status', className)} data-tone={tone}><span className="ix-status__dot" aria-hidden />{children}</span>;
}

const VER: Record<Verification, { label: string; tone: Tone }> = {
  verified: { label: 'Verified', tone: 'positive' },
  corroborated: { label: 'Corroborated', tone: 'positive' },
  single_source: { label: 'Single source', tone: 'neutral' },
  inference: { label: 'Inference', tone: 'info' },
  stale: { label: 'Stale', tone: 'attention' },
  contradicted: { label: 'Contradicted', tone: 'negative' },
  unverified: { label: 'Unverified', tone: 'muted' },
};
export const verificationLabel = (v: Verification) => VER[v].label;
export function VerificationMark({ status, className }: { status: Verification; className?: string }) {
  return <Status tone={VER[status].tone} className={className}>{VER[status].label}</Status>;
}

/** A fact with its provenance. Unknown is said plainly; anything short of verified says how it is known. */
export function FactValue({ fact, unknown = 'Unknown', showMark = true }: { fact: Fact | Fact<number> | null; unknown?: string; showMark?: boolean }) {
  if (!fact) return <span className="ix-unknown">{unknown}</span>;
  const v = typeof fact.value === 'number' ? big(fact.value) : fact.value;
  return (
    <span className="ix-fact">
      <span className={cn(fact.status === 'inference' && 'ix-fact--inferred')}>{v}</span>
      {showMark && fact.status !== 'verified' && fact.status !== 'corroborated' && (
        <span className="ix-fact__mark" data-tone={VER[fact.status].tone} title={VER[fact.status].label}>{VER[fact.status].label}</span>
      )}
      {fact.evidence && fact.evidence.length > 0 && <EvidenceRefs refs={fact.evidence} />}
    </span>
  );
}

/** An inline company reference: one click opens the shared Company Intelligence panel. */
export function EntityRef({ account_id, children }: { account_id: string; children?: ReactNode }) {
  const { data, open, current } = useIntelligence();
  const c = data.companies[account_id];
  if (!c) return <span className="ix-unknown">Unknown company</span>;
  const active = current?.kind === 'company' && current.account_id === account_id;
  return (
    <button type="button" className="ix-entity" aria-pressed={active} aria-label={`Open ${c.name} intelligence`}
      onClick={(e) => open({ kind: 'company', account_id }, e.currentTarget)}>
      {children ?? c.name}
    </button>
  );
}

/** Source references [E1][E2]: open the evidence detail. The title shows the source on hover and focus. */
export function EvidenceRefs({ refs }: { refs: string[] }) {
  const { data, open } = useIntelligence();
  return (
    <span className="ix-refs">
      {refs.map((r) => {
        const e = data.evidence[r];
        return (
          <button key={r} type="button" className="ix-ref" title={e ? `${e.title} · ${e.organization}` : 'Source not available'}
            aria-label={e ? `Source ${r}: ${e.title}` : `Source ${r} not available`} disabled={!e}
            onClick={(ev) => open({ kind: 'evidence', ref: r }, ev.currentTarget)}>
            {r.replace('E', '')}
          </button>
        );
      })}
    </span>
  );
}

export function Section({ title, aside, children, className, wide }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <section className={cn('ix-block', wide && 'ix-block--wide', className)}>
      {(title || aside) && (
        <header className="ix-block__head">
          {title && <h3 className="ix-block__title">{title}</h3>}
          {aside && <div className="ix-block__aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Surface({ glass, children, className, label }: { glass?: boolean; children: ReactNode; className?: string; label?: string }) {
  return <div className={cn('ix-surface', glass && 'ix-surface--glass', className)} role={label ? 'group' : undefined} aria-label={label}>{children}</div>;
}

export function KV({ items }: { items: { k: string; v: ReactNode }[] }) {
  return (
    <dl className="ix-kv">
      {items.map((i) => (<div key={i.k} className="ix-kv__row"><dt>{i.k}</dt><dd>{i.v}</dd></div>))}
    </dl>
  );
}

const NOTICE_ICON = { blocked: Ban, unavailable: CircleSlash, missing: FileQuestion, credits: Wallet } as const;
export function Notice({ tone, title, body, action, onAction }: { tone: keyof typeof NOTICE_ICON; title: string; body: string; action?: string; onAction?: () => void }) {
  const Icon = NOTICE_ICON[tone] ?? AlertTriangle;
  return (
    <div className="ix-notice" data-tone={tone} role={tone === 'blocked' ? 'alert' : 'note'}>
      <Icon className="ix-notice__icon" aria-hidden />
      <div className="min-w-0">
        <p className="ix-notice__title">{title}</p>
        <p className="ix-notice__body">{body}</p>
        {action && <button type="button" className="ix-btn ix-btn--quiet mt-2" onClick={onAction}>{action}</button>}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="ix-empty">{children}</p>;
}

/** Prototype marker, on every fixture-backed surface. */
export function FixtureTag({ children = 'Fixture data' }: { children?: ReactNode }) {
  return <span className="ix-fixture">{children}</span>;
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="ix-skeleton" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => <span key={i} style={{ width: `${92 - i * 17}%` }} />)}
    </div>
  );
}
