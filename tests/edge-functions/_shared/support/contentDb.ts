// A small in-memory database for the content tests: filters, updates that touch rows only when every
// filter matches, versions written on a text change, and failures a test can ask for.

type Row = Record<string, unknown>;
export interface Fail { table: string; op: "select" | "insert" | "update"; times?: number; when?: (r: Row) => boolean }

export function contentDb(seed: Record<string, Row[]> = {}, o: { fail?: Fail[]; before?: (op: string, table: string, db: Record<string, Row[]>) => void; rpc?: (fn: string, args: Row) => unknown } = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) tables[k] = v.map((r) => ({ ...r }));
  const calls: { op: string; table: string }[] = [];
  const rpcs: { fn: string; args: Row }[] = [];
  const fails = (o.fail ?? []).map((f) => ({ ...f, times: f.times ?? Infinity }));
  let clock = 1;
  const stamp = () => new Date(Date.UTC(2026, 11, 1) + clock++ * 1000).toISOString();
  const failing = (op: string, table: string, row: Row = {}) => {
    const f = fails.find((x) => x.table === table && x.op === op && x.times > 0 && (!x.when || x.when(row)));
    if (!f) return null;
    f.times--;
    return { message: "connection reset" };
  };
  const from = (table: string) => {
    tables[table] ??= [];
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" = "select";
    let values: Row = {}, max = Infinity;
    let sort: { col: string; asc: boolean } | null = null;
    const run = (): { data: Row[] | null; error: unknown } => {
      calls.push({ op, table });
      o.before?.(op, table, tables);
      const error = failing(op, table, values);
      if (error) return { data: null, error };
      if (op === "insert") {
        const row = { id: crypto.randomUUID(), updated_at: stamp(), ...values };
        tables[table].push(row);
        return { data: [{ ...row }], error: null };
      }
      let rows = tables[table].filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        for (const r of rows) {
          const text = ("body" in values && values.body !== r.body) || ("title" in values && values.title !== r.title);
          Object.assign(r, values, { updated_at: stamp() });
          if (table === "content_item" && text) r.current_version_id = `v-${clock}`;
        }
      } else {
        if (sort) rows = [...rows].sort((a, b) => String(a[sort!.col]).localeCompare(String(b[sort!.col])) * (sort!.asc ? 1 : -1));
        rows = rows.slice(0, max);
      }
      return { data: rows.map((r) => structuredClone(r)), error: null };
    };
    const one = () => { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); };
    const q: Record<string, unknown> = {
      select: () => q, insert: (v: Row) => { op = "insert"; values = v; return q; }, update: (v: Row) => { op = "update"; values = v; return q; },
      eq: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q; },
      neq: (c: string, v: unknown) => { filters.push((r) => r[c] !== v); return q; },
      in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q; },
      is: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q; },
      or: () => q, not: () => q, gte: () => q, contains: () => q,
      order: (c: string, x?: { ascending?: boolean }) => { sort ??= { col: c, asc: x?.ascending !== false }; return q; },
      limit: (n: number) => { max = n; return q; },
      maybeSingle: one, single: one,
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    };
    return q;
  };
  return {
    tables, calls, rpcs,
    db: { from, rpc: (fn: string, args: Row) => { rpcs.push({ fn, args }); return Promise.resolve(o.rpc ? o.rpc(fn, args) : { data: null, error: null }); } } as never,
  };
}
