// One store and one panel controller for every intelligence component. Components refer to companies,
// contacts, signals and sources by id and read them here, so a company has exactly one identity no matter
// which agent mentions it. `open` asks the surrounding layout to show the contextual panel; the layout
// decides how (docked panel, drawer, full-screen sheet).
import { createContext, useContext, type ReactNode } from 'react';
import type { IntelligenceData } from './contract';

export type PanelTarget =
  | { kind: 'company'; account_id: string; tab?: CompanyTab }
  | { kind: 'evidence'; ref: string }
  | { kind: 'signal'; id: string };
export type CompanyTab = 'overview' | 'people' | 'signals' | 'evidence' | 'activity';

interface Ctx {
  data: IntelligenceData;
  open: (t: PanelTarget, from?: HTMLElement | null) => void;
  current: PanelTarget | null;
  /** Prototype only: approval and send controls report here instead of calling anything. */
  simulate: (what: string) => void;
}

const IntelligenceContext = createContext<Ctx | null>(null);

export function IntelligenceProvider({ value, children }: { value: Ctx; children: ReactNode }) {
  return <IntelligenceContext.Provider value={value}>{children}</IntelligenceContext.Provider>;
}

export function useIntelligence(): Ctx {
  const c = useContext(IntelligenceContext);
  if (!c) throw new Error('useIntelligence outside IntelligenceProvider');
  return c;
}
