// The chart parts Analytics and the Overview share. Hand-drawn on purpose: thin marks, one axis, no second palette.
// Colour states something, as everywhere in the app: teal is verified, qualified or completed; silver is ordinary
// data; amber waits on a person; red failed. Every chart has a tooltip, works from the keyboard and names its values.
import { type CSSProperties, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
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

/** Which buckets carry an axis label: one even step, counted back from the latest, so they read as a scale. */
function axisTicks(n: number, slot: number): Set<number> {
  const step = Math.max(1, Math.ceil(70 / Math.max(1, slot)));
  return new Set(Array.from({ length: Math.floor((n - 1) / step) + 1 }, (_, i) => n - 1 - i * step));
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

export function Legend({ names }: { names: SeriesName[] }) {
  return <ul className="an-legend">{names.map((s) => <li key={s.label}><i data-tone={s.tone} aria-hidden />{s.label}</li>)}</ul>;
}

interface TimeProps { series: Series; names: SeriesName[]; label: string; height?: number; format?: (n: number) => string; whole?: boolean; /** Opens the records of one bucket. */ onPick?: (b: Bucket, title: string) => void; compact?: boolean }

/** Counts over time: stacked columns, or lines when the shape matters more than each day. */
export function TimeChart({ kind = 'columns', series: { unit, buckets }, names, label, height = 200, format = int, whole = true, onPick, compact }: TimeProps & { kind?: 'columns' | 'lines' }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const n = buckets.length, known = buckets.filter((b) => b.coverage !== 'none');
  const top = niceMax(Math.max(0, ...known.map((b) => (kind === 'lines' ? Math.max(...b.values) : b.total))), whole);
  const left = compact ? 0 : 38, plot = Math.max(0, width - left), slot = n ? plot / n : 0, bar = Math.min(compact ? 12 : 18, Math.max(3, slot * 0.62));
  const y = (v: number) => height - (v / top) * height, x = (i: number) => left + slot * (i + 0.5);
  const ticks = axisTicks(n, slot);
  const b = active === null ? null : buckets[active];

  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
    if (step !== undefined) { e.preventDefault(); setActive((a) => Math.min(n - 1, Math.max(0, (a ?? (step > 0 ? -1 : n)) + step))); }
    if ((e.key === 'Enter' || e.key === ' ') && b && b.total > 0 && onPick) { e.preventDefault(); onPick(b, bucketLabel(b, unit, true)); }
  };
  const said = known.filter((k) => k.total > 0).map((k) => `${bucketLabel(k, unit, true)}: ${names.map((s, i) => `${format(k.values[i])} ${s.label.toLowerCase()}`).join(', ')}${k.coverage === 'partial' ? ' or more' : ''}`).join('; ');

  // A line stops where nothing is known and starts again after it; the gap is never bridged.
  const runs: number[][] = [];
  buckets.forEach((k, i) => { if (k.coverage === 'none') return; const r = runs[runs.length - 1]; if (r && r[r.length - 1] === i - 1) r.push(i); else runs.push([i]); });

  return (
    <div className="an-time" ref={ref}>
      <div className="an-plot" style={{ height }} tabIndex={0} role="group" aria-label={`${label}. ${said || 'Nothing recorded in this period.'}${onPick ? ' Use the arrow keys to read each one and Enter to open its records.' : ''}`}
        onKeyDown={onKey} onBlur={() => setActive(null)} onMouseLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={height} aria-hidden>
            {!compact && [0, 0.5, 1].map((f) => <g key={f}><line className="an-grid" x1={left} x2={width} y1={Math.round(y(top * f)) + (f === 0 ? -0.5 : 0.5)} y2={Math.round(y(top * f)) + (f === 0 ? -0.5 : 0.5)} /><text className="an-axis-n" x={left - 10} y={y(top * f)} dy={f === 0 ? -1 : f === 1 ? 10 : 4}>{format(top * f)}</text></g>)}
            {compact && <line className="an-grid" x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} />}
            {b && kind === 'columns' && <rect className="an-hover" x={left + slot * active!} y={0} width={slot} height={height} rx={4} />}
            {b && kind === 'lines' && <line className="an-cross" x1={x(active!)} x2={x(active!)} y1={0} y2={height} />}
            {kind === 'columns' && buckets.map((k, i) => {
              if (k.coverage === 'none') return null;
              let base = height;
              const segs = names.map((s, j) => ({ tone: s.tone, h: (k.values[j] / top) * height })).filter((s) => s.h > 0);
              if (!segs.length) return <circle key={k.start} className="an-zero" cx={x(i)} cy={height - 3} r={1.5} />;
              return <g key={k.start} data-active={active === i || undefined} className="an-col">{segs.map((s, j) => {
                const last = j === segs.length - 1, h = Math.max(1.5, s.h - (last ? 0 : 2)), yy = base - Math.max(2, s.h) + (last ? 0 : 2); base -= Math.max(2, s.h);
                const r = last ? Math.min(3, h, bar / 2) : 0, x0 = x(i) - bar / 2;
                return <path key={s.tone} data-tone={s.tone} d={`M${x0} ${yy + h}V${yy + r}Q${x0} ${yy} ${x0 + r} ${yy}H${x0 + bar - r}Q${x0 + bar} ${yy} ${x0 + bar} ${yy + r}V${yy + h}Z`} />;
              })}</g>;
            })}
            {kind === 'lines' && names.map((s, j) => runs.map((r) => {
              const pts = r.map((i) => `${x(i)} ${y(buckets[i].values[j])}`);
              return <g key={`${s.tone}${r[0]}`}>
                {pts.length > 1 && <path className="an-area" data-tone={s.tone} d={`M${x(r[0])} ${height}L${pts.join('L')}L${x(r[r.length - 1])} ${height}Z`} />}
                {pts.length > 1 ? <path className="an-line" data-tone={s.tone} d={`M${pts.join('L')}`} /> : <circle data-tone={s.tone} className="an-dot" cx={x(r[0])} cy={y(buckets[r[0]].values[j])} r={4} />}
              </g>;
            }))}
            {b && kind === 'lines' && b.coverage !== 'none' && names.map((s, j) => <circle key={s.label} className="an-dot" data-tone={s.tone} cx={x(active!)} cy={y(b.values[j])} r={4.5} />)}
            {buckets.map((k, i) => <rect key={k.start} className="an-hit" data-pick={(onPick && k.total > 0) || undefined} x={left + slot * i} y={0} width={slot} height={height} onMouseEnter={() => setActive(i)} onClick={() => { if (onPick && k.total > 0) onPick(k, bucketLabel(k, unit, true)); }} />)}
          </svg>
        )}
        {b && (
          <div className="an-tip" role="status" data-align={active! < n * 0.25 ? 'start' : active! > n * 0.72 ? 'end' : 'center'} style={{ left: x(active!) }}>
            <b>{bucketLabel(b, unit, true)}</b>
            {b.coverage === 'none' ? <span>Not known: before the records that were read</span>
              : names.map((s, j) => <span key={s.label}><i data-tone={s.tone} aria-hidden />{s.label}<em>{format(b.values[j])}{b.coverage === 'partial' ? '+' : ''}</em></span>)}
          </div>
        )}
      </div>
      <div className="an-axis" aria-hidden>{width > 0 && [...ticks].map((i) => <span key={i} data-edge={i === 0 ? 'start' : i === n - 1 ? 'end' : undefined} style={{ left: i === 0 ? left : i === n - 1 ? undefined : x(i) }}>{i === n - 1 && unit === 'day' ? 'Today' : bucketLabel(buckets[i], unit)}</span>)}</div>
    </div>
  );
}

export interface BarItem { key: string; label: string; n: number; /** The part of `n` that is verified, qualified… drawn in teal inside the bar. */ part?: number; tone?: Tone; note?: string; onOpen?: () => void }
/** Ranked bars on one scale. */
export function BarList({ items, partLabel }: { items: BarItem[]; partLabel?: string }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <ul className="an-bars">
      {items.map((i) => {
        const inner = <><span className="an-bars__l" title={i.label}>{i.label}</span><b>{int(i.n)}</b><i aria-hidden><i data-tone={i.tone ?? (i.part === undefined ? 'plain' : 'soft')} style={{ width: `${(i.n / max) * 100}%` }}>{!!i.part && <i data-tone="teal" style={{ width: `${(i.part / i.n) * 100}%` }} />}</i></i>{(i.note || i.part !== undefined) && <small>{i.note ?? `${int(i.part!)} ${partLabel}`}</small>}</>;
        return <li key={i.key}>{i.onOpen && i.n > 0 ? <button type="button" onClick={i.onOpen}>{inner}</button> : <div>{inner}</div>}</li>;
      })}
    </ul>
  );
}

export interface Part { key: string; label: string; n: number; tone: Tone; onOpen?: () => void }
function Parts({ parts }: { parts: Part[] }) {
  return <ul className="an-parts">{parts.map((p) => {
    const inner = <><i data-tone={p.tone} aria-hidden /><span>{p.label}</span><b>{int(p.n)}</b></>;
    return <li key={p.key}>{p.onOpen && p.n > 0 ? <button type="button" onClick={p.onOpen}>{inner}</button> : <div>{inner}</div>}</li>;
  })}</ul>;
}

/** Parts of one whole, for a few parts only. The list beside it carries every number. */
export function Donut({ parts, total, caption }: { parts: Part[]; total: string; caption: string }) {
  const shown = parts.filter((p) => p.n > 0), sum = shown.reduce((a, p) => a + p.n, 0), R = 52, C = 2 * Math.PI * R, gap = shown.length > 1 ? 3 : 0;
  let at = 0;
  return (
    <div className="an-donut">
      <div className="an-donut__ring">
        <svg viewBox="0 0 128 128" aria-hidden><circle cx={64} cy={64} r={R} className="an-donut__rail" />
          {shown.map((p) => { const len = (p.n / sum) * C, from = at; at += len; return <circle key={p.key} cx={64} cy={64} r={R} data-tone={p.tone} strokeDasharray={`${Math.max(1.5, len - gap)} ${C}`} strokeDashoffset={-from} transform="rotate(-90 64 64)" />; })}
        </svg>
        <p><b>{total}</b><span>{caption}</span></p>
      </div>
      <Parts parts={parts} />
    </div>
  );
}

/** The same parts as one line. */
export function Strip({ parts, list = true }: { parts: Part[]; list?: boolean }) {
  const shown = parts.filter((p) => p.n > 0);
  return <>
    <div className="an-strip" aria-hidden>{shown.length ? shown.map((p) => <i key={p.key} data-tone={p.tone} style={{ flexGrow: p.n }} />) : <i data-tone="faint" style={{ flexGrow: 1 }} />}</div>
    {list && <Parts parts={parts} />}
  </>;
}

export interface Stage { key: string; label: string; n: number; /** "43% of found" */ note?: string; onOpen?: () => void }
/** One cohort narrowing from left to right. Heights are the counts; a stage nobody reached is a line, not a shape. */
export function FlowFunnel({ stages, label }: { stages: Stage[]; label: string }) {
  const id = useId(), max = Math.max(1, stages[0]?.n ?? 0), H = 112, W = 100;
  const h = (n: number) => (n > 0 ? Math.max(3, (n / max) * H) : 1);
  return (
    <div className="an-flow" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
      <svg viewBox={`0 0 ${stages.length * W} ${H}`} preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id={id} x1="0" x2="1" y1="0" y2="0"><stop offset="0" className="an-flow__a" /><stop offset="0.28" className="an-flow__b" /><stop offset="1" className="an-flow__c" /></linearGradient></defs>
        <path fill={`url(#${id})`} d={(() => {
          const t = stages.map((s) => (H - h(s.n)) / 2), n = stages.length;
          const top = stages.map((_, i) => i === n - 1 ? `L${n * W} ${t[i]}` : `L${i * W + 52} ${t[i]}C${i * W + 78} ${t[i]} ${i * W + 74} ${t[i + 1]} ${(i + 1) * W} ${t[i + 1]}`).join('');
          const back = stages.map((_, k) => { const i = n - 1 - k; return i === 0 ? '' : `L${i * W} ${H - t[i]}C${(i - 1) * W + 74} ${H - t[i]} ${(i - 1) * W + 78} ${H - t[i - 1]} ${(i - 1) * W + 52} ${H - t[i - 1]}`; }).join('');
          return `M0 ${t[0]}${top}L${n * W} ${H - t[n - 1]}${back}L0 ${H - t[0]}Z`;
        })()} />
      </svg>
      {stages.map((s, i) => {
        const at = { gridColumn: i + 1, '--w': `${stages[0].n ? (s.n / stages[0].n) * 100 : 0}%` } as CSSProperties, inner = <><span className="an-flow__l">{s.label}</span><b>{int(s.n)}</b><small>{s.note}</small></>;
        return s.onOpen && s.n > 0 ? <button key={s.key} type="button" style={at} onClick={s.onOpen}>{inner}</button> : <div key={s.key} style={at}>{inner}</div>;
      })}
    </div>
  );
}
