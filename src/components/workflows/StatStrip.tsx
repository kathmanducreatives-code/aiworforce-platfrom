interface StatStripProps {
  recommended: number;
  ready: number;
  setupNeeded: number;
  runs: number;
}

const TILES = [
  { key: 'recommended', label: 'Recommended' },
  { key: 'ready', label: 'Ready to run' },
  { key: 'setup', label: 'Setup needed', attention: true },
  { key: 'runs', label: 'Recent runs' },
] as const;

/**
 * Four counts on one hairline row — not four tinted cards (Obsidian Platinum v2). Numbers are tabular
 * Geist Mono; only "Setup needed" carries a muted amber dot when it is non-zero.
 */
export default function StatStrip({ recommended, ready, setupNeeded, runs }: StatStripProps) {
  const values: Record<string, number> = { recommended, ready, setup: setupNeeded, runs };
  return (
    <dl className="grid grid-cols-2 md:grid-cols-4 border-y border-white/[0.07]">
      {TILES.map((t, i) => (
        <div key={t.key} className={`py-4 pr-4 ${i > 0 ? 'md:pl-5 md:border-l md:border-white/[0.07]' : ''} ${i % 2 === 1 ? 'pl-5 border-l border-white/[0.07] md:border-l' : ''}`}>
          <dt className="flex items-center gap-2 text-[12.5px] text-[var(--ag-fg-3)]">
            {'attention' in t && values[t.key] > 0 && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--ag-attention)]" />}
            {t.label}
          </dt>
          <dd className="mt-1.5 font-mono text-[24px] font-medium tracking-[-0.02em] text-foreground tabular-nums">{values[t.key]}</dd>
        </div>
      ))}
    </dl>
  );
}
