// The chart parts Analytics and the Overview share, drawn by hand around one idea: EVERY MARK IS A RECORD.
// While the counts are small enough to see, a day is a stack of separate marks and an account is one column of
// marks; past that they close into solid bars on the same scale. Little data therefore looks like little data,
// and never like a chart waiting to be filled.
//
// Colour states something, as everywhere in the app: teal is verified, qualified or completed; silver is ordinary
// data; amber waits on a person; red failed. Every chart works from the keyboard and names its values.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { niceMax, type Bucket, type BucketUnit, type Series } from '@/lib/analytics/analyticsModel';

export type Tone = 'teal' | 'plain' | 'soft' | 'faint' | 'amber' | 'red';
export interface SeriesName { label: string; tone: Tone }
const int = (n: number) => n.toLocaleString('en-US');

export function bucketLabel(b: Bucket, unit: BucketUnit, long = false): string {
  const d = new Date(b.start);
  if (unit === 'month') return d.toLocaleDateString([], long ? { month: 'long', year: 'numeric' } : { month: 'short' });
  const day = (t: number) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  if (unit === 'week' && long) return `${day(b.start)} to ${day(b.end - 1)}`;
  return long ? d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : day(b.start);
}

/** Which buckets carry a date: one even step, counted back from the latest, so they read as a scale. */
function axisTicks(n: number, slot: number): number[] {
  const step = [1, 2, 3, 5, 7, 10, 14].find((s) => s * slot >= 64) ?? Math.ceil(64 / Math.max(1, slot));
  return Array.from({ length: Math.floor((n - 1) / step) + 1 }, (_, i) => n - 1 - i * step);
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    setW(el.clientWidth);
    const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface KeyItem extends SeriesName { n?: string | number; onOpen?: () => void }
/** What the colours mean. With counts it is also the breakdown, so the same words are not said twice. */
export function Key({ items }: { items: KeyItem[] }) {
  return <ul className="an-key">{items.map((s) => {
    const inner = <><i data-tone={s.tone} aria-hidden />{s.n !== undefined && <b>{s.n}</b>}{s.label}</>;
    return <li key={s.label}>{s.onOpen ? <button type="button" onClick={s.onOpen}>{inner}</button> : <span>{inner}</span>}</li>;
  })}</ul>;
}

interface TimeProps { series: Series; names: SeriesName[]; label: string; height?: number; format?: (n: number) => string; whole?: boolean; /** Opens the records of one bucket. */ onPick?: (b: Bucket, title: string) => void; compact?: boolean; /** The one chart a page opens with. */ tall?: boolean }

/** Counts over time. A day with nothing keeps its mark on the ground line; a day that is not known has none. */
export function TimeChart({ series: { unit, buckets }, names, label, height = 200, format = int, whole = true, onPick, compact, tall: tallest }: TimeProps) {
  const [ref, width] = useWidth(), tall = tallest && width > 440;
  const [active, setActive] = useState<number | null>(null);
  const n = buckets.length, known = buckets.filter((b) => b.coverage !== 'none'), filled = known.filter((b) => b.total > 0);
  const max = Math.max(0, ...known.map((b) => b.total)), top = niceMax(max, whole);
  // A few values are written on their own columns; many are read against a scale.
  const roomy = n ? width / n : 0, direct = filled.length <= 8 && roomy >= (whole ? 17 : 46);
  const gutter = direct ? 0 : whole ? 36 : 50, UNIT = compact ? 13 : tall ? 52 : 32; // UNIT: the most one record is ever tall
  const plot = Math.max(0, width - gutter), slot = n ? plot / n : 0;
  const bar = Math.max(2, Math.min(40, slot - Math.max(2, Math.min(9, slot * 0.26))));
  const head = direct ? 20 : 8, H = whole ? Math.min(height, Math.max(compact ? 52 : tall ? 150 : 120, (direct ? max : top) * UNIT + head)) : height;
  const scale = whole ? Math.min(UNIT, (H - head) / (direct ? Math.max(max, 1) : top)) : (H - head) / (direct ? max || 1 : top);
  const ground = H - 3, y = (v: number) => ground - 2 - v * scale * ((ground - 2 - head) / (H - head)), x = (i: number) => slot * i;
  const marks = whole && scale >= 6;
  const b = active === null ? null : buckets[active];

  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
    if (step !== undefined) { e.preventDefault(); setActive((a) => Math.min(n - 1, Math.max(0, (a ?? (step > 0 ? -1 : n)) + step))); }
    if ((e.key === 'Enter' || e.key === ' ') && b && b.total > 0 && onPick) { e.preventDefault(); onPick(b, bucketLabel(b, unit, true)); }
  };
  const said = filled.map((k) => `${bucketLabel(k, unit, true)}: ${names.map((s, i) => `${format(k.values[i])} ${s.label.toLowerCase()}`).join(', ')}${k.coverage === 'partial' ? ' or more' : ''}`).join('; ');

  return (
    <div className="an-time" ref={ref}>
      <div className="an-plot" style={{ height: H }} data-active={b ? '' : undefined} tabIndex={0} role="group" aria-label={`${label}. ${said ? `${said}.` : 'Nothing recorded in this period.'}${onPick ? ' Use the arrow keys to read each one and Enter to open its records.' : ''}`}
        onKeyDown={onKey} onBlur={() => setActive(null)} onMouseLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={H} aria-hidden>
            {!direct && [0.5, 1].map((f) => <g key={f}><line className="an-grid" x1={0} x2={plot} y1={Math.round(y(top * f)) + 0.5} y2={Math.round(y(top * f)) + 0.5} /><text className="an-scale" x={width} y={y(top * f)} dy={4}>{format(top * f)}</text></g>)}
            {buckets.map((k, i) => {
              if (k.coverage === 'none') return null;
              let from = 0;
              return (
                <g key={k.start} className="an-col" data-on={active === i || undefined}>
                  <rect className="an-ground" x={x(i)} y={ground} width={bar} height={2} rx={1} />
                  {names.map((s, j) => {
                    const v = k.values[j]; if (!(v > 0)) return null;
                    const y0 = y(from), start = from; from += v;
                    if (marks) return <g key={s.label} data-tone={s.tone}>{Array.from({ length: v }, (_, u) => <rect key={u} x={x(i)} y={y(start + u + 1) + 1} width={bar} height={Math.max(2, y(start + u) - y(start + u + 1) - 2)} rx={1.5} />)}</g>;
                    const h = Math.max(2, y0 - y(from) - 1);
                    return <rect key={s.label} data-tone={s.tone} x={x(i)} y={y0 - h} width={bar} height={h} rx={Math.min(2, bar / 3)} />;
                  })}
                  {direct && k.total > 0 && <text className="an-value" x={x(i) + bar / 2} y={y(k.total) - 6}>{format(k.total)}{k.coverage === 'partial' ? '+' : ''}</text>}
                </g>
              );
            })}
            {buckets.map((k, i) => <rect key={k.start} className="an-hit" data-pick={(onPick && k.total > 0) || undefined} x={x(i)} y={0} width={slot} height={H} onMouseEnter={() => setActive(i)} onClick={() => { if (onPick && k.total > 0) onPick(k, bucketLabel(k, unit, true)); }} />)}
          </svg>
        )}
        {b && (
          <div className="an-tip" role="status" data-align={active! < n * 0.3 ? 'start' : active! > n * 0.7 ? 'end' : 'center'} style={{ left: x(active!) + bar / 2 }}>
            <p>{bucketLabel(b, unit, true)}</p>
            {b.coverage === 'none' ? <span>Not known: before the records that were read</span>
              : names.map((s, j) => <span key={s.label}><i data-tone={s.tone} aria-hidden />{s.label}<b>{format(b.values[j])}{b.coverage === 'partial' ? '+' : ''}</b></span>)}
          </div>
        )}
      </div>
      <div className="an-axis" aria-hidden>{width > 0 && axisTicks(n, slot).map((i) => {
        const last = i === n - 1, mid = x(i) + bar / 2, edge = mid < 20 ? 'start' : last && mid + 18 > plot + gutter ? 'end' : undefined;
        return <span key={i} data-on={active === i || undefined} data-edge={edge} style={edge === 'end' ? { right: width - x(i) - bar } : { left: edge ? x(i) : mid }}>{last && unit === 'day' ? 'Today' : bucketLabel(buckets[i], unit)}</span>;
      })}</div>
    </div>
  );
}

export interface Stage { key: string; label: string; n: number; note?: string; onOpen?: () => void }
export interface Member { id: string; name: string; /** How many stages it has reached, the first included. */ reached: number }
const CELLS = 48; // beyond this one column per account is too fine to point at
/**
 * One group of accounts, step by step. While there are few enough, each column of marks is ONE account, so a row
 * shows how many are left and a column shows how far that account has come. Past that the rows are solid bars.
 */
export function Cohort({ stages, members, label, onOpen, compact }: { stages: Stage[]; members: readonly Member[]; label: string; onOpen?: (id: string) => void; compact?: boolean }) {
  const [on, setOn] = useState<number | null>(null);
  const total = stages[0]?.n ?? 0, cells = total > 0 && total <= CELLS && members.length === total;
  const list = cells ? [...members].sort((a, b) => b.reached - a.reached) : [], m = on === null ? null : list[on];
  return (
    <div className="an-cohort" data-compact={compact || undefined} role="group" aria-label={label} onMouseLeave={() => setOn(null)}>
      {stages.map((s, i) => {
        const text = <><span className="an-cohort__l">{s.label}</span><b>{int(s.n)}</b>{s.note !== undefined && <small>{s.note}</small>}</>;
        return (
          <div key={s.key} className="an-cohort__row" data-none={!s.n || undefined}>
            {s.onOpen && s.n > 0 ? <button type="button" onClick={s.onOpen}>{text}</button> : <div>{text}</div>}
            <span className="an-cohort__marks" aria-hidden data-cells={cells || undefined} style={cells ? { gridTemplateColumns: `repeat(${total}, minmax(2px, 36px))` } : undefined}>
              {cells ? list.map((a, k) => <i key={a.id} data-tone={k < s.n ? (i ? 'teal' : 'soft') : undefined} data-on={on === k || undefined} title={compact ? a.name : undefined} onMouseEnter={() => setOn(k)} onClick={onOpen && (() => onOpen(a.id))} />)
                : <i data-tone={i ? 'teal' : 'soft'} style={{ width: `${total ? (s.n / total) * 100 : 0}%` }} />}
            </span>
          </div>
        );
      })}
      {cells && !compact && <p className="an-cohort__who" aria-hidden>{m ? <><b>{m.name}</b>{stages[Math.max(0, m.reached - 1)].label}</> : 'One column is one account'}</p>}
    </div>
  );
}

export interface BarItem { key: string; label: string; n: number; /** The part of `n` that is verified, qualified… drawn in teal inside the bar. */ part?: number; tone?: Tone; onOpen?: () => void }
/** Ranked rows on one scale: a name, its length, its count. */
export function BarList({ items, partLabel }: { items: BarItem[]; partLabel?: string }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <ul className="an-bars" data-part={partLabel ? '' : undefined}>
      {items.map((i) => {
        const inner = <><span className="an-bars__l" title={i.label}>{i.label}</span>
          <span className="an-bars__b" aria-hidden><i data-tone={i.tone ?? (i.part === undefined ? 'plain' : 'soft')} style={{ width: `${(i.n / max) * 100}%` }}>{!!i.part && <i data-tone="teal" style={{ width: `${(i.part / i.n) * 100}%` }} />}</i></span>
          {partLabel && <small>{i.part ? `${i.part === i.n ? 'all' : int(i.part)} ${partLabel}` : ''}</small>}<b>{int(i.n)}</b></>;
        return <li key={i.key} data-none={!i.n || undefined}>{i.onOpen && i.n > 0 ? <button type="button" onClick={i.onOpen}>{inner}</button> : <div>{inner}</div>}</li>;
      })}
    </ul>
  );
}

export interface Part { key: string; label: string; n: number; tone: Tone; onOpen?: () => void }
/** The line of a whole, cut into its parts. */
export function Strip({ parts, of, children }: { parts: Part[]; /** The whole this line is measured against, when lines are compared. */ of?: number; children?: ReactNode }) {
  const sum = parts.reduce((a, p) => a + p.n, 0);
  const shown = parts.filter((p) => p.n > 0);
  return <>
    <div className="an-strip" aria-hidden style={of && sum ? { width: `${(sum / of) * 100}%` } : undefined}>{shown.length ? shown.map((p) => <i key={p.key} data-tone={p.tone} style={{ flexGrow: p.n }} />) : <i data-none="" />}</div>
    {children}
  </>;
}
/** Parts of one whole: the line, then each part with its count and its share. */
export function Split({ parts }: { parts: Part[] }) {
  const sum = parts.reduce((a, p) => a + p.n, 0);
  return (
    <Strip parts={parts}>
      <ul className="an-parts">{parts.map((p) => {
        const inner = <><i data-tone={p.tone} aria-hidden /><span>{p.label}</span><small>{sum && p.n ? `${Math.round((p.n / sum) * 100)}%` : ''}</small><b>{int(p.n)}</b></>;
        return <li key={p.key} data-none={!p.n || undefined}>{p.onOpen && p.n > 0 ? <button type="button" onClick={p.onOpen}>{inner}</button> : <div>{inner}</div>}</li>;
      })}</ul>
    </Strip>
  );
}
