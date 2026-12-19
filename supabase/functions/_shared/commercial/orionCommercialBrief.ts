// D2 · WHAT ORION IS GIVEN ABOUT ONE COMPANY. PURE.
//
// ORION consumes the four-question assessment, never a single "qualified" flag. Each question is
// its own line with its own uncertainty, and every claim carries [E#] references that resolve to a
// stored source (numbered per brief, listed at the end with the original URL and date). Product fit
// is "not assessed" unless a current shared commercial assessment cited evidence for it. Companies
// that are not actionable are never offered as recommendations (rev 3 §6.2).
//
// The prompt that wraps this text is ORION's (Q-O1); this module only fixes the facts and wording.

import type { CompanyAssessmentD2 } from "./companyAssessment.ts";

export interface OrionCompanyBrief {
  account_id: string;
  recommendable: boolean;
  text: string;
  references: { ref: string; evidence_id: string; url: string | null; observed_at: string | null }[];
}

export function orionCompanyBrief(a: CompanyAssessmentD2): OrionCompanyBrief {
  const refs: OrionCompanyBrief["references"] = [];
  const byId = new Map(a.evidence.map((e) => [e.id, e]));
  const cite = (ids: readonly string[]) => {
    const out = ids.filter((id) => byId.has(id)).map((id) => {
      let r = refs.find((x) => x.evidence_id === id);
      if (!r) { const e = byId.get(id)!; r = { ref: `E${refs.length + 1}`, evidence_id: id, url: e.url, observed_at: e.observed_at }; refs.push(r); }
      return `[${r.ref}]`;
    });
    return out.length ? ` ${out.join("")}` : "";
  };
  const L: string[] = [`${a.company.name}${a.company.domain ? ` (${a.company.domain})` : ""}`];
  const el = a.eligibility;
  if (el.status === "eligible") L.push(`Company eligibility: meets every mandatory rule on stored evidence${cite(a.evidence.filter((e) => e.kind === "verification_record").map((e) => e.id))}.`);
  else if (el.status === "pending") L.push(`Company eligibility: not established — ${el.pending_on.map((p) => `${p.label}: ${p.reason}`).join("; ")}${el.basis === "provider_reported" ? " (provider claims only, not proven)" : ""}.`);
  else L.push(`Company eligibility: not eligible — ${el.excluded_by ? `excluded by "${el.excluded_by.label}"${cite(el.excluded_by.evidence_ids)}` : el.failed.map((f) => `${f.label}: ${f.reason}${cite(f.evidence_ids)}`).join("; ")}.`);
  const dev = a.alignment.items.filter((x) => x.status !== "aligned");
  L.push(`Preferred profile: ${a.alignment.summary.aligned} aligned, ${a.alignment.summary.deviation} outside, ${a.alignment.summary.unknown} unknown${dev.length ? ` (${dev.map((x) => `${x.label}: ${x.status === "deviation" ? x.reason : "unknown"}${cite(x.evidence_ids)}`).join("; ")})` : ""}. Preferred criteria never exclude a company.`);
  const t = a.buying_trigger;
  L.push(t.status === "none" ? "Buying trigger: none found."
    : `Buying trigger${t.status === "unverified" ? " (unverified)" : ""}: ${t.signals.map((s) => `${s.kind}${s.event_date ? ` on ${s.event_date}` : ""}${s.date_basis ? ` (date ${s.date_basis})` : " (date basis unknown)"}, ${s.verification}${cite(s.evidence_ids)}`).join("; ")}.`);
  const b = a.buyer_fit;
  L.push(b.status === "none_found" ? "Buyer: no matching decision-maker found."
    : `Buyer: ${b.people.map((p) => `${p.name ?? "unnamed"}, ${p.title} — ${p.verified ? "verified" : `role reported by ${p.source}, not verified`}${cite(p.evidence_ids)}`).join("; ")}.`);
  L.push(a.product_fit.status === "assessed" ? `Product fit: ${a.product_fit.summary}${cite(a.product_fit.evidence_ids)}.` : `Product fit: not assessed (${a.product_fit.reason}).`);
  if (a.user_decision.state !== "none") L.push(`Your decision: ${a.user_decision.state}${a.user_decision.reason ? ` — ${a.user_decision.reason}` : ""}.`);
  if (!a.actionable) L.push("Not offered as a recommendation.");
  if (refs.length) L.push("Sources: " + refs.map((r) => `[${r.ref}] ${r.url ?? "stored record"}${r.observed_at ? ` (${r.observed_at.slice(0, 10)})` : ""}`).join(" "));
  return { account_id: a.account_id, recommendable: a.actionable, text: L.join("\n"), references: refs };
}
