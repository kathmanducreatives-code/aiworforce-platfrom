// BASELINE AGAINST IMPROVED ENGINE, SAME INPUTS. Each recorded article goes through the REAL pipeline
// (runPass) of the engine checkout given: one search hit in, stored signals out. With --read, the engine may
// also read the recorded page (rules only, never a model). Provider replies are recordings: nothing is sent.
//   deno run --node-modules-dir=none --no-lock -A scripts/dev/quality-benchmark/fresh.ts <rows.json> <engine checkout> [--read] [--list]
export interface Row { category: string; industry?: string; title: string; description?: string; published?: string | null; url: string; page?: string | null;
  names: string[]; sites?: string[]; required: number; fits?: number; big?: number }
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(inc|llc|corp|corporation|company|co)$/, "");
const host = (s: string) => s.toLowerCase().replace(/^www\./, "");
const pct = (a: number, b: number) => b ? `${a}/${b} (${Math.round(100 * a / b)}%)` : "0/0";
export const NOW = new Date("2026-12-26T12:00:00Z");

export async function run(rows: Row[], root: string, read: boolean, pagesDir: string) {
  const base = `file://${root.replace(/\/?$/, "/")}supabase/functions/_shared/lisa/`;
  const { runPass } = await import(`${base}pipeline.ts`);
  const { RunCostMeter } = await import(`${base}costModel.ts`);
  const out = [];
  for (const r of rows) {
    const page = r.page ? JSON.parse(await Deno.readTextFile(`${pagesDir}/${r.page}.json`)) : null;
    const hit = { url: r.url, title: r.title, description: r.description ?? "", published_at: r.published ?? null };
    // Each article is read as if it had just been published: this measures reading, not how old the web is.
    const said = r.published ?? (page ? (String(page.text).slice(0, 3000).match(/(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.? \d{1,2}, 20\d\d/i)?.[0] ?? null) : null);
    const t = said ? Date.parse(said.replace(".", "")) : NaN, now = Number.isFinite(t) ? new Date(Math.min(t + 10 * 86_400_000, NOW.getTime())) : NOW;
    const budget = { authorize: () => Promise.resolve({ ok: true as const, token: "t" }), settle: () => Promise.resolve() };
    const res = await runPass({
      workspace_id: "bench", brain: null, now, method: "lisa_v2_on_demand", budget, limit: 10,
      subject: { kind: "market", domain: null, name: "ICP", origin: "icp", categories: [r.category], cadence_minutes: 1440,
        research: [{ category: r.category, query: "recorded" }] },
      source: { provider: "recorded", search: () => Promise.resolve({ hits: [hit], error: null, credits: 2 }) },
      store: { record: () => Promise.resolve({ status: "new", event_id: "e" }) },
      meter: new RunCostMeter({ max_requests: 10, max_usd: 1, max_pages: 1, max_model_usd: 0 }, NOW),
      ...(read ? { max_pages: 1, reader: { model: null, budget, pages: { provider: "recorded",
        fetch: () => Promise.resolve(page ? { status: "ok", markdown: `# ${page.title}\n\n${page.text}`, final_url: page.final_url, credits: 1, detail: null }
          : { status: "blocked", markdown: "", final_url: null, credits: 0, detail: "site refuses automated reading" }) } } } : {}),
    });
    const s = res.signals[0] ?? null;
    const right = !!s && r.names.some((n) => key(n) === key(s.company_name));
    const site = s?.company_domain ? host(s.company_domain) : null;
    out.push({ url: r.url, category: r.category, industry: r.industry ?? null, required: !!r.required, page: !!r.page, name: s?.company_name ?? null, right,
      outcome: s ? (right ? (r.required ? "right" : "right, not a trigger") : "WRONG") : r.required ? "missed" : "correctly ignored",
      site, site_known: !!r.sites?.length, site_ok: !site ? null : r.sites?.length ? r.sites.some((x) => host(x) === site || host(x).endsWith(`.${site}`) || site.endsWith(`.${host(x)}`)) : null,
      useful: !!s && right && !!r.required && !!r.fits && !r.big, why: s ? "" : Object.keys(res.counts.dropped).join(",") || "none",
      pages: res.counts.cost?.pages_read ?? 0, provider_usd: res.counts.cost?.provider_usd ?? 0 });
  }
  return out;
}
type Out = Awaited<ReturnType<typeof run>>;
export function summary(o: Out) {
  const need = o.filter((x) => x.required), rep = o.filter((x) => x.name), ok = need.filter((x) => x.outcome === "right");
  const cut = (f: "category" | "industry") => Object.fromEntries([...new Set(need.map((x) => String(x[f])))].map((c) => [c, pct(ok.filter((x) => String(x[f]) === c).length, need.filter((x) => String(x[f]) === c).length)]));
  return { recall: pct(ok.length, need.length), recall_with_page: pct(ok.filter((x) => x.page).length, need.filter((x) => x.page).length), recall_headline_only: pct(ok.filter((x) => !x.page).length, need.filter((x) => !x.page).length),
    precision: pct(ok.length, rep.length), right_company: pct(rep.filter((x) => x.right).length, rep.length), wrong_names: rep.filter((x) => !x.right).map((x) => x.name),
    websites: pct(rep.filter((x) => x.right && x.site).length, rep.filter((x) => x.right).length), websites_of_those_stated: pct(ok.filter((x) => x.site_known && x.site_ok).length, need.filter((x) => x.site_known).length),
    websites_wrong_or_unlabelled: rep.filter((x) => x.site && !x.site_ok).map((x) => `${x.name} → ${x.site}`),
    useful: o.filter((x) => x.useful).length, pages: o.reduce((a, x) => a + x.pages, 0), provider_usd_recorded: +o.reduce((a, x) => a + x.provider_usd, 0).toFixed(3), by_trigger: cut("category"), by_industry: cut("industry") };
}
if (import.meta.main) {
  const [file, root] = Deno.args, read = Deno.args.includes("--read");
  const o = await run(JSON.parse(await Deno.readTextFile(file)), root, read, new URL("../../../.holdout/pages", import.meta.url).pathname);
  console.log(JSON.stringify(summary(o), null, 1));
  if (Deno.args.includes("--list")) for (const x of o) if (x.outcome !== "right" && x.outcome !== "correctly ignored") console.log(`${x.outcome.padEnd(8)} ${x.category.slice(0, 9).padEnd(10)}${x.page ? "P" : "-"} ${(x.name ?? x.why).slice(0, 44).padEnd(45)} ${x.url.slice(0, 100)}`);
}
