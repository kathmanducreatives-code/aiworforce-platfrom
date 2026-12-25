// Signal intelligence: everything the stored row says about one signal, with evidence kept apart
// from interpretation. Same reader and fields as the previous card's Details; no new data. Suggested
// next steps are suggestions — each needs approval and nothing runs from here.

import { useState } from 'react';
import { ArrowUpRight, BookmarkCheck, Check, EyeOff, FlaskConical } from 'lucide-react';
import type { FeedSignal } from '@/lib/signalFeedModel';
import { signalView } from '@/lib/signalCardView';
import { evidenceSources, prospectView, qualificationGaps, timingView, verificationExplanation } from '@/lib/lisaRealView';
import { dateBasisText, fmtDate, headlineWithoutCompany, toneClass } from './radarView';
import { VERIFICATION_TONE, type CardReview } from './SignalRow';
import { StrategyDiscoveryPanel } from '@/components/discovery/StrategyDiscoveryPanel';
import { atlasHandoffOffer } from '@/lib/signalAtlasHandoff';
import { strategyDiscoveryUiEnabled } from '@/lib/strategyDiscovery';
import { strategyDiscoveryMockMode } from '@/lib/strategyDiscoveryMock';

interface Props {
  signal: FeedSignal;
  reviewStatus?: string | null;
  onReview?: (status: CardReview) => void | Promise<void>;
  /** Closes this panel (it covers the Workbench). */
  onClose?: () => void;
}

const REVIEW_WORD: Record<string, string> = { reviewed: 'Reviewed', saved: 'Saved', ignored: 'Ignored', new: 'Not reviewed' };

export default function SignalIntelPanel({ signal, reviewStatus, onReview, onClose }: Props) {
  const v = signalView(signal);
  const [busy, setBusy] = useState<CardReview | null>(null);
  const act = async (s: CardReview) => { if (!onReview) return; setBusy(s); try { await onReview(s); } finally { setBusy(null); } };
  const sources = evidenceSources(signal);
  const why = verificationExplanation(signal);
  const canonical = v.store === 'signal_events';
  const qualGaps = canonical ? qualificationGaps(signal) : [];
  const prospect = canonical ? prospectView(signal) : null;
  const timing = canonical ? timingView(signal) : null;
  const tone = toneClass(VERIFICATION_TONE[v.verification.tone as keyof typeof VERIFICATION_TONE] ?? 'muted');
  const raw = (signal.raw ?? {}) as { lisa?: { evidence?: Array<{ excerpt?: string; domain?: string; source_type?: string; url?: string }> } };
  const quotes = (raw.lisa?.evidence ?? []).filter((e) => e.excerpt).slice(0, 4);
  // D1: qualify THIS company with ATLAS from the signal (one company, approval-gated, server-checked).
  // Offered only where ATLAS's plan panel can render (VITE_STRATEGY_DISCOVERY, or the dev mock); otherwise
  // the button would open an empty panel.
  const discoveryOn = strategyDiscoveryUiEnabled() || strategyDiscoveryMockMode() !== 'off';
  const handoff = !discoveryOn ? null : atlasHandoffOffer({ store: v.store, id: v.id, company: v.company, typeLabel: v.typeLabel, isFixture: v.isFixture, prospectTone: prospect?.tone ?? null });
  const [qualifying, setQualifying] = useState(false);

  return (
    <>
      <header className="rd-panel__head pr-12" data-testid="signal-intel">
        <div className="min-w-0">
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--ag-fg-3)]">
            <span className="font-semibold text-[var(--ag-fg)]">{v.company ?? 'Company not identified'}</span>
            <span>{v.typeLabel}</span>
            <span className={`rd-status rd-status--${tone}`}><span className={`rd-dot rd-dot--${tone}`} />{v.verification.label}</span>
          </p>
          <h2 className="mt-2">{headlineWithoutCompany(v.title, v.company)}</h2>
          {v.isFixture && <p className="mt-2"><span className="rd-tag rd-tag--fixture"><FlaskConical className="h-3 w-3" /> Test fixture — not market evidence</span></p>}
        </div>
      </header>

      <div className="rd-panel__body">
        <section className="rd-psec" aria-label="Overview">
          <h3>Overview</h3>
          <dl className="rd-kv">
            <div><dt>Event date</dt><dd>{fmtDate(v.eventDate) ?? 'Not stated'}{v.eventDate && dateBasisText(v.eventDateBasis) ? <span className="block text-[12px] text-[var(--ag-fg-3)]">{dateBasisText(v.eventDateBasis)}</span> : null}</dd></div>
            <div><dt>Detected by LISA</dt><dd>{fmtDate(v.detectedAt) ?? '—'}</dd></div>
            <div><dt>Your review</dt><dd>{REVIEW_WORD[reviewStatus ?? 'new'] ?? reviewStatus}</dd></div>
            {v.confidence && <div><dt>{v.isFixture ? 'Fixture confidence (synthetic, not real-world)' : 'Confidence the event is real'}</dt><dd className="capitalize">{v.confidence}</dd></div>}
          </dl>
          {v.excerpt && !quotes.length && <p className="mt-3">{v.excerpt}</p>}
        </section>

        <section className="rd-psec" aria-label="Evidence" data-testid="signal-sources">
          <h3>Evidence · {sources.length} {sources.length === 1 ? 'source' : 'sources'}</h3>
          {quotes.length > 0 ? quotes.map((q, i) => (
            <blockquote key={`${q.url ?? q.domain}-${i}`} className={`rd-quote${v.verification.tone === 'verified' ? '' : ' rd-quote--weak'}`}>
              “{q.excerpt}”
              <cite>
                {q.url ? <a href={q.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-[var(--ag-fg)]">{q.domain ?? 'source'}<ArrowUpRight className="h-3 w-3" /></a> : q.domain}
                {q.source_type && <span>· {q.source_type.replace(/_/g, ' ')}</span>}
              </cite>
            </blockquote>
          )) : v.excerpt ? <blockquote className="rd-quote rd-quote--weak">“{v.excerpt}”</blockquote> : <p>No excerpt was stored with this signal.</p>}
          {sources.length > quotes.length && (
            <ul className="rd-bullets mt-3">
              {sources.map((x, i) => (
                <li key={`${x.url ?? x.host}-${i}`} data-source-class={x.cls}>
                  {x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{x.host}</a> : x.host}
                  <span className="text-[var(--ag-fg-3)]">{x.label}</span>
                </li>
              ))}
            </ul>
          )}
          {why && <p className="mt-3" data-testid="verification-why"><span className="text-[var(--ag-fg-3)]">Why this verification: </span>{why}</p>}
        </section>

        <section className="rd-psec" aria-label="Commercial relevance" data-testid="relevance-breakdown">
          <h3>Commercial relevance · LISA’s interpretation</h3>
          {v.relevance.band
            ? <p><span className="font-medium capitalize text-[var(--ag-fg)]">{v.relevance.band}</span> market relevance{v.relevance.score != null ? <> · score <span className="rd-mono">{v.relevance.score}</span></> : null}. How much the event matters to your market — not whether the company is a qualified prospect.</p>
            : <p>No relevance score was stored for this signal.</p>}
          {v.relevance.contributions.length > 0 && (
            <ul className="rd-bullets mt-3">
              {v.relevance.contributions.map((c) => <li key={c.label}><span>{c.label}</span><span className="rd-mono text-[var(--ag-fg)]">{c.points >= 0 ? '+' : '−'}{Math.abs(c.points)}</span></li>)}
              <li className="border-t border-white/[0.06] pt-1.5"><span className="text-[var(--ag-fg-3)]">Total</span><span className="rd-mono text-[var(--ag-fg)]">{v.relevance.total}</span></li>
            </ul>
          )}
          {v.relevance.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-[13.5px] text-[var(--ag-fg-2)]">{v.relevance.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
          {v.recommendedAction && <p className="mt-3"><span className="text-[var(--ag-fg-3)]">Suggested: </span>{v.recommendedAction}</p>}
        </section>

        {(prospect || timing || v.gaps.length > 0 || qualGaps.length > 0) && (
          <section className="rd-psec" aria-label="Related company">
            <h3>Related company · what is and isn’t established</h3>
            <dl className="rd-kv">
              {prospect && <div data-testid="prospect-chip"><dt>Prospect fit</dt><dd title={prospect.detail ?? undefined}>{prospect.label}</dd></div>}
              {timing && <div data-testid="timing-chip"><dt>Timing</dt><dd title={timing.detail ?? undefined}>{timing.label}</dd></div>}
            </dl>
            {v.gaps.length > 0 && <p className="mt-3 text-[rgb(226_190_128)]">Not established: {v.gaps.join(', ')}.</p>}
            {qualGaps.length > 0 && <p className="mt-2" data-testid="qualification-gaps">Qualification not yet checked: {qualGaps.join(', ')}. Market relevance is not the same as a qualified account.</p>}
          </section>
        )}

        {handoff && (
          <section className="rd-psec" aria-label="Qualify with ATLAS">
            <h3>Qualify this company</h3>
            <p>ATLAS can check this one company against your criteria. Nothing is bought until an owner or admin approves the plan.</p>
            <button type="button" className="ag-btn ag-btn-secondary mt-3 inline-flex h-[34px] items-center gap-1.5 rounded-[10px] px-3 text-[13px]" onClick={() => setQualifying((q) => !q)}
              aria-expanded={qualifying} data-testid="qualify-with-atlas">
              {qualifying ? 'Hide ATLAS plan' : 'Qualify with ATLAS'}
            </button>
            {qualifying && (
              <div className="mt-3" data-testid="atlas-handoff-panel">
                <StrategyDiscoveryPanel messageId={handoff.messageId} query={handoff.query} requestedCount={1} signalId={handoff.signalId} onWorkbenchOpened={onClose} />
              </div>
            )}
          </section>
        )}

        <section className="rd-psec" aria-label="Available actions">
          <h3>Suggested next steps</h3>
          {v.actions.length > 0 ? (
            <ul className="rd-prompts" data-testid="signal-actions">
              {v.actions.map((a) => (
                <li key={a.kind} data-action={a.kind} className="rd-prompt" style={{ cursor: 'default' }}>
                  <span className="text-[var(--ag-fg)]">{a.label}</span>
                  <span className="mt-0.5 block text-[12px] text-[var(--ag-fg-3)]">{a.why}</span>
                </li>
              ))}
            </ul>
          ) : <p>{v.verification.tone === 'verified' ? 'No next step suggested for this signal.' : 'Nothing is suggested until the signal is verified.'}</p>}
          <p className="mt-2 text-[12.5px] text-[var(--ag-fg-3)]">Each needs your approval in Workforce Chat; nothing runs from this page.</p>
          {v.actionsHeld.length > 0 && <p className="mt-2 text-[12.5px] text-[var(--ag-fg-3)]">Held: {v.actionsHeld.join('; ')}.</p>}
          <p className="mt-3 text-[12px] text-[var(--ag-fg-4,#5b616b)]">Stored in: {canonical ? 'canonical signal store' : 'legacy radar table'}</p>
        </section>
      </div>

      {onReview && (
        <footer className="rd-panel__foot">
          <button className="ag-btn ag-btn-secondary" disabled={!!busy} onClick={() => void act('reviewed')} aria-pressed={reviewStatus === 'reviewed'}><Check className="h-3.5 w-3.5" /> {busy === 'reviewed' ? 'Saving…' : 'Reviewed'}</button>
          <button className="ag-btn ag-btn-secondary" disabled={!!busy} onClick={() => void act('saved')} aria-pressed={reviewStatus === 'saved'}><BookmarkCheck className="h-3.5 w-3.5" /> {busy === 'saved' ? 'Saving…' : 'Save'}</button>
          <button className="ag-btn ag-btn-secondary ml-auto" disabled={!!busy} onClick={() => void act('ignored')} aria-pressed={reviewStatus === 'ignored'}><EyeOff className="h-3.5 w-3.5" /> {busy === 'ignored' ? 'Saving…' : 'Ignore'}</button>
        </footer>
      )}
    </>
  );
}
