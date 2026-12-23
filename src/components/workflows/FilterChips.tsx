import { cn } from '@/lib/utils';

export type WorkflowChip = 'all' | 'recommended' | 'ready' | 'setup' | 'coming_soon' | 'recent';

interface Props {
  active: WorkflowChip;
  onChange: (c: WorkflowChip) => void;
  counts?: Partial<Record<WorkflowChip, number>>;
}

const CHIPS: { id: WorkflowChip; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'recommended', label: 'Recommended' },
  { id: 'ready', label: 'Ready' },
  { id: 'setup', label: 'Setup needed' },
  { id: 'coming_soon', label: 'Coming soon' },
  { id: 'recent', label: 'Recently used' },
];

export default function FilterChips({ active, onChange, counts }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {CHIPS.map((c) => {
        const isActive = active === c.id;
        const n = counts?.[c.id];
        return (
          <button
            key={c.id}
            onClick={() => onChange(c.id)}
            aria-pressed={isActive}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[7px] text-[13px] transition-colors duration-[180ms]',
              isActive
                ? 'bg-white/[0.07] text-foreground'
                : 'text-[var(--ag-fg-2)] hover:text-foreground hover:bg-white/[0.04]',
            )}
          >
            {c.label}
            {typeof n === 'number' && (
              <span className={cn('font-mono text-[11px] tabular-nums', isActive ? 'text-[var(--ag-fg-2)]' : 'text-[var(--ag-fg-3)]')}>{n}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
