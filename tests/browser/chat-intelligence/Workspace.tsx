// The three chat compositions (prototype layout only — not the production ChatWorkspace).
//  A · Intelligence Conversation: conversation only; exploring opens an overlay drawer.
//  B · Intelligence Workspace:   history + conversation + an always-open intelligence panel.
//  C · Adaptive Intelligence:    conversation by default; a docked panel opens only when you explore,
//                                and closes with Esc. Below 1100px it becomes a drawer, below 768px a sheet.
// The conversation's scroll position is kept when the panel opens or closes (anchored to the message in view).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanelLeft, PanelRight, Plus, X, MessageSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import ChatComposerPro from '@/components/chat/workspace/ChatComposerPro';
import { IntelligenceProvider, type CompanyTab, type PanelTarget } from '@/components/intelligence/context';
import { ContextPanel } from '@/components/intelligence/ContextPanel';
import { MessageView } from '@/components/intelligence/BlockRenderer';
import { EntityRef, FixtureTag } from '@/components/intelligence/primitives';
import { DATA, HISTORY, SCENARIOS } from './fixtures';

export type Concept = 'A' | 'B' | 'C';

function useWidth() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return w;
}

export default function Workspace({ concept, scenarioId, initialPanel, onToast }: { concept: Concept; scenarioId: string; initialPanel?: PanelTarget | null; onToast: (t: string) => void }) {
  const width = useWidth();
  const mobile = width < 768;
  const [sid, setSid] = useState(scenarioId);
  const scenario = SCENARIOS.find((s) => s.id === sid) ?? SCENARIOS[0];
  const [stack, setStack] = useState<PanelTarget[]>(initialPanel ? [initialPanel] : []);
  const target = stack[stack.length - 1] ?? null;
  const [historyOpen, setHistoryOpen] = useState(concept !== 'A' && width >= 1100);
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Where the panel goes at this width, for this concept.
  const panelMode: 'docked' | 'drawer' | 'sheet' = mobile ? 'sheet' : concept === 'A' ? 'drawer' : width >= 1100 ? 'docked' : 'drawer';
  const historyDocked = !mobile && concept !== 'A' && width >= 1100;

  const captureAnchor = () => {
    const sc = scrollRef.current;
    if (!sc) return;
    const top = sc.getBoundingClientRect().top;
    const els = Array.from(sc.querySelectorAll<HTMLElement>('[data-msg], .ix-block'));
    const el = els.find((x) => x.getBoundingClientRect().bottom > top + 8);
    if (el) {
      if (!el.dataset.anchor) el.dataset.anchor = Math.random().toString(36).slice(2);
      anchor.current = { id: el.dataset.anchor, top: el.getBoundingClientRect().top - top };
    }
  };
  // Restore the anchored element to the same place after the layout changed width.
  useLayoutEffect(() => {
    const sc = scrollRef.current, a = anchor.current;
    if (!sc || !a) return;
    const el = sc.querySelector<HTMLElement>(`[data-anchor="${a.id}"]`);
    if (el) sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - a.top;
    anchor.current = null;
  }, [target === null, historyOpen, panelMode]);

  const open = useCallback((t: PanelTarget, from?: HTMLElement | null) => {
    if (from) returnFocus.current = from;
    captureAnchor();
    setStack((s) => {
      const cur = s[s.length - 1];
      if (cur && JSON.stringify(cur) === JSON.stringify(t)) return s;
      return [...s.slice(-5), t];
    });
  }, []);
  const close = useCallback(() => {
    captureAnchor();
    setStack([]);
    const el = returnFocus.current;
    requestAnimationFrame(() => el?.focus({ preventScroll: true }));
  }, []);
  const back = () => setStack((s) => s.slice(0, -1));
  const setTab = (tab: CompanyTab) => setStack((s) => { const c = s[s.length - 1]; return c?.kind === 'company' ? [...s.slice(0, -1), { ...c, tab }] : s; });

  useEffect(() => { setSid(scenarioId); }, [scenarioId]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); setStack(initialPanel ? [initialPanel] : []); }, [sid]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo(() => ({ data: DATA, open, current: target, simulate: onToast }), [open, target, onToast]);
  const entities = useMemo(() => {
    const ids = new Set<string>();
    JSON.stringify(scenario.messages).replace(/acct_nw_\d+/g, (m) => { ids.add(m); return m; });
    return [...ids];
  }, [scenario]);

  const showPanel = target || (concept === 'B' && panelMode === 'docked');

  return (
    <IntelligenceProvider value={ctx}>
      <div className="ix-shell ag-chat" data-concept={concept} data-panel={target ? panelMode : 'none'}>
        <header className="ix-shell__head">
          <div className="ix-shell__left">
            <button type="button" className="ix-iconbtn" aria-label={historyOpen ? 'Hide conversations' : 'Show conversations'} aria-expanded={historyOpen} onClick={() => setHistoryOpen((v) => !v)}><PanelLeft aria-hidden /></button>
            <div className="ix-shell__id">
              <h1 className="ix-shell__title">{scenario.title}</h1>
              <p className="ix-shell__ctx">Northwind Robotics · fixture data</p>
            </div>
          </div>
          <div className="ix-shell__right">
            <FixtureTag>Prototype · fixture data</FixtureTag>
            {concept !== 'B' && !mobile && (
              <button type="button" className="ix-iconbtn" aria-label={target ? 'Close intelligence panel' : 'Open intelligence panel'} aria-pressed={!!target}
                onClick={(e) => (target ? close() : open(entities[0] ? { kind: 'company', account_id: entities[0] } : { kind: 'evidence', ref: 'E1' }, e.currentTarget))}><PanelRight aria-hidden /></button>
            )}
            <button type="button" className="ix-iconbtn" aria-label="New chat"><Plus aria-hidden /></button>
            <button type="button" className="ix-iconbtn" aria-label="Close chat"><X aria-hidden /></button>
          </div>
        </header>

        <div className="ix-shell__body">
          {/* Adaptive (C): below 1440px an open panel folds the history away, so the conversation keeps its reading width. */}
          {historyOpen && !(concept === 'C' && target && panelMode === 'docked' && width < 1440) && (
            <>
              {!historyDocked && <div className="ix-scrim" onClick={() => setHistoryOpen(false)} aria-hidden />}
              <nav className={cn('ix-history', !historyDocked && 'is-overlay')} aria-label="Conversations">
                <p className="ix-history__label">Conversations</p>
                {(['Today', 'Yesterday', 'This week'] as const).map((g) => (
                  <div key={g} className="ix-history__group">
                    <p className="ix-history__when">{g}</p>
                    {HISTORY.filter((h) => h.when === g).map((h) => (
                      <button key={h.id} type="button" className="ix-history__item" aria-current={h.id === sid ? 'page' : undefined}
                        onClick={() => { setSid(h.id); if (!historyDocked) setHistoryOpen(false); }}>
                        <MessageSquare aria-hidden />{h.title}
                      </button>
                    ))}
                  </div>
                ))}
              </nav>
            </>
          )}

          <main className="ix-main">
            <div ref={scrollRef} className="ix-scroll" data-testid="ix-scroll">
              <div className="ix-thread" role="log" aria-label="Conversation">
                {scenario.messages.map((m) => <MessageView key={m.id} m={m} onFollowUp={(t) => onToast(`“${t}” placed in the composer — prototype only, not sent.`)} />)}
              </div>
            </div>
            <div className="ix-dock">
              <div className="ix-thread ix-thread--dock">
                <ChatComposerPro listen={false} placeholder="Ask your AI workforce" />
              </div>
            </div>
          </main>

          {showPanel && (
            <>
              {target && panelMode !== 'docked' && <div className="ix-scrim ix-scrim--panel" onClick={close} aria-hidden />}
              <aside className={cn('ix-panelwrap', `is-${panelMode}`)}>
                {target
                  ? <ContextPanel target={target} mode={panelMode} onClose={close} onBack={back} canBack={stack.length > 1} onTab={setTab} />
                  : (
                    <div className="ix-panel" data-mode="docked" role="complementary" aria-label="In this conversation">
                      <div className="ix-cpanel">
                        <header className="ix-cpanel__head"><p className="ix-cpanel__eyebrow">In this conversation</p><h2 className="ix-cpanel__name ix-cpanel__name--sm">{entities.length} compan{entities.length === 1 ? 'y' : 'ies'}</h2></header>
                        <div className="ix-cpanel__body">
                          <ul className="ix-plainlist ix-entitylist">{entities.map((id) => <li key={id}><EntityRef account_id={id} /><span className="ix-foot-meta">{DATA.companies[id]?.location?.value ?? 'Location unknown'}</span></li>)}</ul>
                          <p className="ix-quiet mt-4">Select a company, source or signal to inspect it here.</p>
                        </div>
                      </div>
                    </div>
                  )}
              </aside>
            </>
          )}
        </div>
      </div>
    </IntelligenceProvider>
  );
}
