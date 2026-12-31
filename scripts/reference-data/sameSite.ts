// ARE TWO WEB ADDRESSES THE SAME COMPANY'S SITE? Only with proof that the site itself gives. A similar name, the same
// brand under another ending (acme.fr, acme.de) or a link between two sites proves nothing.
//
//   same_host        equal, apart from "www."
//   subdomain        the answer lies under the right address (careers.acme.com under acme.com), and that is not a shared host
//   leads_there      opening the answer ends on the right site
//   led_from_there   opening the right site ends on the answer: the company moved
//   declared         the right site names the answer as another edition of itself (canonical or hreflang in its own page)
//
// Free page reads, no key. What cannot be proven stays a different site, and is listed for a person.

import { allowedScrapeUrl } from "../../supabase/functions/_shared/firecrawlRequestGuard.ts";

export type Proof = "same_host" | "subdomain" | "leads_there" | "led_from_there" | "declared";
export interface Landing { status: number; /** Every host on the way, the last one being where it ended. */ hosts: string[]; text: string }
export type Follow = (url: string) => Promise<Landing>;

/** Places where every customer has a name of their own, and endings that belong to nobody. "Under" these means nothing. */
const SHARED = ["github.io", "gitlab.io", "wixsite.com", "wordpress.com", "squarespace.com", "myshopify.com", "webflow.io", "netlify.app", "vercel.app", "pages.dev", "web.app", "herokuapp.com", "blogspot.com", "weebly.com", "godaddysites.com", "business.site", "carrd.co", "notion.site", "substack.com", "buttondown.email", "facebook.com", "linkedin.com", "instagram.com", "linktr.ee", "google.com", "amazonaws.com", "azurewebsites.net", "lever.co", "greenhouse.io", "myworkdayjobs.com"];
const ENDINGS = /^(com|co|org|net|gov|ac|edu|ltd|plc|me|or|ne|go)\.[a-z]{2}$/;
export const hostOf = (u: string | null | undefined): string | null => { try { const h = new URL(/^https?:\/\//i.test(u ?? "") ? u! : `https://${u}`).hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, ""); return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : null; } catch { return null; } };
const shared = (h: string) => ENDINGS.test(h) || SHARED.includes(h);
const under = (child: string, parent: string) => child.endsWith(`.${parent}`) && !shared(parent);

/** Without opening anything. */
export function plainlySame(answer: string, right: string): Proof | null {
  const a = hostOf(answer), r = hostOf(right); if (!a || !r) return null;
  return a === r ? "same_host" : under(a, r) ? "subdomain" : null;
}
const at = (host: string, right: string) => host === right || under(host, right);
/** Other addresses the page gives for itself. Only link tags: an ordinary link can go to anybody. */
export function declaredHosts(html: string): string[] {
  return [...new Set([...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /\brel=["']?canonical\b/i.test(t) || (/\brel=["']?alternate\b/i.test(t) && /\bhreflang=/i.test(t))).map((t) => hostOf(/\bhref=["']?([^"'\s>]+)/i.exec(t)?.[1])).filter((h): h is string => !!h))];
}

export interface SameSite { id: string; answer: string; right: string; same: boolean; proof: Proof | null; /** What was seen, for a person. */ seen: string; checked_on: string; /** Only by a real person, for what the pages could not prove. */ decision?: { same: boolean; reason: string; decided_by: string; decided_on: string } | null }
/** `pages`: pages of the right site that are known to be readable, for sites that refuse scripts on their front page. */
export async function proveSame(id: string, answer: string, right: string, follow: Follow, today: string, pages: readonly string[] = []): Promise<SameSite> {
  const a = hostOf(answer), r = hostOf(right), say = (proof: Proof | null, seen: string): SameSite => ({ id, answer: a ?? answer, right: r ?? right, same: proof !== null, proof, seen, checked_on: today, ...(proof ? {} : { decision: null }) });
  if (!a || !r) return say(null, "not an address");
  const plain = plainlySame(a, r); if (plain) return say(plain, "");
  if (shared(a)) return say(null, "a shared host, not a company's address");
  const open = (h: string) => follow(`https://${h}/`).catch((e): Landing => ({ status: 0, hosts: [], text: String((e as Error).message ?? "").slice(0, 80) })), [from, to] = await Promise.all([open(a), open(r)]), last = (l: Landing) => l.hosts.at(-1) ?? null;
  if (last(from) && at(last(from)!, r)) return say("leads_there", `${from.hosts.join(" > ")}`);
  // Only the front page of the right site counts here, and never a detour through a login or a shared host.
  if (last(to) && at(last(to)!, a) && !shared(last(to)!)) return say("led_from_there", `${to.hosts.join(" > ")}`);
  const own = [to, ...await Promise.all(pages.filter((p) => { const h = hostOf(p); return !!h && at(h, r); }).slice(0, 5).map((p) => follow(p).catch((): Landing => ({ status: 0, hosts: [], text: "" }))))].filter((l) => l.status === 200 && last(l) && at(last(l)!, r));
  if (own.some((l) => declaredHosts(l.text).some((h) => h === a))) return say("declared", `${r} names ${a} as an edition of itself`);
  return say(null, `${a}: ${from.status || from.text || "no answer"}${last(from) && last(from) !== a ? `, ends at ${last(from)}` : ""}; ${r}: ${to.status || to.text || "no answer"}`);
}

/** Is the answer right, given what was proven? Unproven means no. */
export const isRight = (id: string, answer: string, right: string, proven: readonly SameSite[] = []): boolean => plainlySame(answer, right) !== null || proven.some((p) => p.id === id && p.answer === hostOf(answer) && p.right === hostOf(right) && (p.same ? p.proof !== null : !!p.decision?.same && byPerson(p.decision)));
export const wasChecked = (id: string, answer: string, right: string, proven: readonly SameSite[] = []): boolean => plainlySame(answer, right) !== null || proven.some((p) => p.id === id && p.answer === hostOf(answer) && p.right === hostOf(right));
/** A real name, a day and a reason. An AI does not sign for a person. */
export const byPerson = (d: { reason: string; decided_by: string; decided_on: string }): boolean => !!d.decided_by.trim() && !/\b(ai|claude|gpt|bot|automated|model|assistant)\b/i.test(d.decided_by) && /^\d{4}-\d{2}-\d{2}$/.test(d.decided_on) && !Number.isNaN(Date.parse(d.decided_on)) && d.reason.trim().length >= 10;

export const followPage: Follow = async (url) => {
  const hosts: string[] = [];
  for (let u = url, n = 0; n < 8; n++) {
    if (!/^https?:/.test(u) || !allowedScrapeUrl(u)) return { status: 0, hosts, text: "leads to an address that is not allowed" };
    const h = hostOf(u); if (!h) return { status: 0, hosts, text: "not an address" }; if (hosts.at(-1) !== h) hosts.push(h);
    const a = await fetch(u.replace(/^http:/, "https:"), { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; reference-check/1.0)", accept: "text/html,*/*", "accept-language": "en" } }), to = a.headers.get("location");
    if (a.status >= 300 && a.status < 400 && to) { await a.body?.cancel(); u = new URL(to, u).href; continue; }
    if (a.status !== 200) { await a.body?.cancel(); return { status: a.status, hosts, text: "" }; }
    return { status: 200, hosts, text: (await a.text()).slice(0, 3_000_000) };
  }
  return { status: 0, hosts, text: "too many redirects" };
};
