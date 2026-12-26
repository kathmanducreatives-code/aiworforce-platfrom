// THE WORKSPACE VIEW TABS: one line under the header, a plain line under the open view. Arrow keys move
// between views (the tabs pattern), so the row is one stop for the keyboard.

import { useRef, type KeyboardEvent } from 'react';
import '@/styles/workspace-page.css';

export interface DeptTabItem<T extends string = string> { id: T; label: string; badge?: number | string; /** The badge asks for something ("2 to review"). */ attention?: boolean; title?: string }

interface Props<T extends string> { tabs: DeptTabItem<T>[]; active: T | undefined; onChange: (id: T) => void; label: string }

export default function DepartmentTabs<T extends string>({ tabs, active, onChange, label }: Props<T>) {
  const row = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const i = Math.max(0, tabs.findIndex((t) => t.id === active)), n = tabs.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault(); onChange(tabs[to].id);
    row.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[to]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="ws-tabs" ref={row} onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" className="ws-tab" aria-selected={t.id === active} tabIndex={t.id === active ? 0 : -1} title={t.title} onClick={() => onChange(t.id)}>
          {t.label}{t.badge !== undefined && <span className="ws-tab__n" data-attn={t.attention || undefined}>{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}
