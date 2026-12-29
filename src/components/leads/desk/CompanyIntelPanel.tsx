// COMPANY INTELLIGENCE: everything stored about one company, in the signal report's format. Three separate answers
// lead (fit, verification, decision) and are never merged; a reported value is never shown as a verified one.
// Opening or switching companies reads what is already loaded. Provider work starts only from a click below.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, Copy, Loader2, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import "@/components/signals/dossier/dossier.css";
import "./company.css";
import ReportBar, { type ReportNav } from "@/components/signals/dossier/ReportBar";
import ReportSection from "@/components/signals/dossier/ReportSection";
import { FitStatusTag } from "@/components/signals/dossier/CompanyFitChecklist";
import { VerifyLeadsPanel } from "@/components/discovery/VerifyLeadsPanel";
import { brainCriteria, type FitId } from "@/lib/signalDossier";
import { toSavedBrainView } from "@/lib/companyBrainView";
import { useCompanyBrain } from "@/hooks/useCompanyBrain";
import { loadLocalAug, saveLocalAug } from "@/hooks/leadLibrary/useLeadLibrary";
import { verificationBadge } from "@/lib/providerDiscovery";
import {
  ACCOUNT_STATUS_LABEL, EMAIL_STATUS_LABEL, ENGAGEMENT_STATUS_LABEL, INTEGRATION_ONLY_EMAIL, INTEGRATION_ONLY_LINKEDIN, LINKEDIN_STATUS_LABEL,
  type EmailStatus, type EngagementStatus, type LeadRow, type LinkedInStatus,
} from "@/lib/leadLibrary/types";
import type { LeadDecisionState } from "@/lib/leadLibrary/leadDecisionState";
import { bestPerson, decisionStatus, dimensionName, nextStep, openRequirements, personStatus, sourceName, timingEvidence, verificationStatus, type CriterionStatus, type DeskTab, type RecordCheck, type RecordPerson, type Tone } from "@/lib/leadLibrary/companyRecord";
import AskAgent from "@/components/agents/AskAgent";
import WorkTrail, { type TrailRow } from "@/components/agents/WorkTrail";
import { useSourceSignal, useTrailRecords } from "@/hooks/useRecordTrail";
import { companyTrail, inOrder } from "@/lib/agentExperience/trail";
import { askCompany } from "@/lib/agentExperience/asks";
import { companyAsk } from "@/lib/leadLibrary/companyRecord";
import { useLeadActions } from "../library/useLeadActions";

const TABS: Array<[DeskTab, string]> = [["overview", "Overview"], ["qualification", "Qualification"], ["people", "People"], ["evidence", "Evidence"], ["activity", "Activity"]];
const day = (iso: string | null | undefined) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null; };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sentence = (s: string) => { const t = cap(s.trim()); return /[.!?…]$/.test(t) ? t : `${t}.`; };
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const web = (u: string | null) => (u ? (/^https?:\/\//i.test(u) ? u : /^[\w-]+(\.[\w-]+)+/.test(u) ? `https://${u}` : null) : null);
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight aria-hidden /></a>;

// One row per criterion the Company Brain or the request can ask for.
const CRITERIA: Array<[string, string, FitId | null, string[]]> = [
  ["industry", "Industry", "industry", ["industry"]], ["location", "Location", "geography", ["geography", "headquarters", "presence"]], ["size", "Employees", "size", ["company_size", "company_size_band", "headcount"]],
  ["model", "Business model", null, ["business_model"]], ["exclusions", "Exclusions", "exclusions", ["exclusion", "excluded_company_types"]], ["trigger", "Buying trigger", "trigger", ["hiring", "signal", "funding"]],
];
const STATUS_WORD: Record<CriterionStatus, string> = { matched: "Matched", failed: "Not met", unknown: "Needs verification", not_assessed: "Not assessed" };
const combine = (cs: RecordCheck[]): CriterionStatus => (!cs.length ? "not_assessed" : cs.some((c) => c.status === "failed") ? "failed" : cs.every((c) => c.status === "matched") ? "matched" : "unknown");

interface Props {
  lead: LeadRow; state: LeadDecisionState; tab: DeskTab; onTab: (t: DeskTab) => void; nav?: ReportNav; expanded?: boolean; onToggleExpand?: () => void; onClose: () => void; onRefresh: () => void; refreshing?: boolean;
  /** Set on a narrow window: the words of the way back. */ back?: string;
  /** False while another company is on screen and this one is kept for its verification. */ active?: boolean; onHold?: (id: string, hold: boolean) => void; /** False on a phone while a check or run is open: the chat would replace it. */ canAsk?: boolean;
}

export default function CompanyIntelPanel({ lead, state, tab, onTab, nav, expanded = false, onToggleExpand, onClose, onRefresh, refreshing = false, back, active = true, onHold, canAsk = true }: Props) {
  const uid = useId();
  const body = useRef<HTMLDivElement>(null), tablist = useRef<HTMLDivElement>(null), tabsTop = useRef<HTMLDivElement>(null);
  const [past, setPast] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const { data: brainRow } = useCompanyBrain();
  const act = useLeadActions(lead);

  const rec = lead.canonical?.record;
  const verification = verificationStatus(lead), decision = decisionStatus(lead, state), next = nextStep(lead, state);
  const timing = timingEvidence(lead), person = bestPerson(lead), open = openRequirements(lead);
  const site = web(lead.websiteUrl) ?? web(lead.domain), linkedin = web(lead.linkedinUrl);
  const size = rec?.facts.find((f) => f.id === "company_size");
  const line = [lead.industry, size?.value ? `${size.value} employees${size.basis === "verified" ? "" : " (reported)"}` : null, lead.location].filter(Boolean).join(" · ");

  useEffect(() => { onHold?.(lead.id, verifying || act.running !== null); }, [onHold, lead.id, verifying, act.running]);
  // Esc leaves the verification first, then the desk.
  useEffect(() => {
    if (!verifying || !active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const panel = body.current?.closest("[data-testid=company-panel]");
      if (e.key !== "Escape" || (panel && e.target instanceof Node && e.target !== document.body && !panel.contains(e.target))) return;
      e.preventDefault(); e.stopImmediatePropagation(); setVerifying(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [verifying, active]);

  const onScroll = () => { const el = body.current, h = el?.querySelector(".sd-title"); if (el && h) setPast(h.getBoundingClientRect().bottom < el.getBoundingClientRect().top + 4); };
  const show = (t: DeskTab) => { onTab(t); const el = body.current, top = tabsTop.current?.offsetTop ?? 0; if (el && el.scrollTop > top) el.scrollTop = top; };
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([t]) => t === tab), n = TABS.length;
    const to = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i + n - 1) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault(); show(TABS[to][0]); tablist.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[to]?.focus();
  };

  // ── actions: the one the state calls for leads; the others stay beside it ──
  const wanted = next.kind === "verify" ? "verify" : next.kind === "research" ? "research" : next.kind === "find_buyer" ? "people" : null;
  // Research and people searches need a lead record. Without one, verification is the step that can be taken.
  const blocked = !!act.disabledReason && (wanted === "research" || wanted === "people");
  const lead1 = blocked ? "verify" : wanted;
  const buttons: Record<"verify" | "research" | "people", (primary: boolean) => ReactNode> = {
    verify: (p) => <button key="verify" type="button" className={`ag-btn ${p ? "ag-btn-primary" : "ag-btn-secondary"}`} disabled={!act.canVerify} data-testid="lead-verify" title="Shows a plan and its price first. Nothing is bought until you approve." onClick={() => { setVerifying(true); if (body.current) body.current.scrollTop = 0; }}>Verify company</button>,
    research: (p) => <button key="research" type="button" className={`ag-btn ${p ? "ag-btn-primary" : "ag-btn-secondary"}`} disabled={act.disabled} title={act.disabledReason ?? "Starts when you click. May use credits."} onClick={() => act.run("research_company")}>{act.running === "research_company" ? <><Loader2 className="animate-spin" aria-hidden />Researching…</> : act.researchLabel}</button>,
    people: (p) => <button key="people" type="button" className={`ag-btn ${p ? "ag-btn-primary" : "ag-btn-secondary"}`} disabled={act.disabled} title={act.disabledReason ?? "Starts when you click. May use credits."} onClick={() => act.run("find_decision_makers")}>{act.running === "find_decision_makers" ? <><Loader2 className="animate-spin" aria-hidden />Finding people…</> : act.peopleLabel}</button>,
  };
  const goto = !lead1 && next.kind !== "none" && tab !== next.tab ? <button key="goto" type="button" className="ag-btn ag-btn-primary" onClick={() => show(next.tab)}>{next.label}</button> : null;
  const order = (["verify", "research", "people"] as const).slice().sort((a, b) => Number(b === lead1) - Number(a === lead1));

  const name = <h2 className="sd-title" data-long={lead.name.length > 44 || undefined}>{lead.name}</h2>;

  return (
    <div className="sd co" data-company-panel hidden={!active}>
      <ReportBar noun="company" back={back} nav={nav} company={lead.name} headline={decision.label} showTitle={past || verifying} expanded={expanded} onToggleExpand={onToggleExpand} onClose={onClose}
        ask={canAsk && !verifying && <AskAgent agent="atlas" ask={() => askCompany("atlas", companyAsk(lead, state))} />} />
      <div className="sd-body" ref={body} onScroll={onScroll}>
        {verifying ? (
          <div className="sd-qual co-verify">
            <button type="button" className="sd-back" onClick={() => setVerifying(false)}><ArrowLeft aria-hidden />Back to {lead.name}</button>
            <VerifyLeadsPanel selection={{ account_ids: [lead.id] }} title={`Verify ${lead.name}`} />
          </div>
        ) : (
          <>
            <header className="sd-head">
              <div className="co-id">
                <span className="co-id__mark" aria-hidden>{lead.name.slice(0, 1).toUpperCase()}</span>
                <div className="co-id__t">
                  {name}
                  <p className="co-line">{line || "Industry, size and location are not recorded."}</p>
                  {(site || linkedin) && <p className="co-links">{site && <Out href={site}>{host(site)}</Out>}{linkedin && <Out href={linkedin}>LinkedIn</Out>}</p>}
                  <p className="co-status">
                    <span>Account <b>{ACCOUNT_STATUS_LABEL[lead.accountStatus]}</b></span><span>Outreach <b>{lead.engagementStatus !== "not_contacted" ? ENGAGEMENT_STATUS_LABEL[lead.engagementStatus] : lead.opener ? "Draft ready, not sent" : "Not contacted"}</b></span>
                    {lead.possibleDuplicateOf && <span className="lib-t-attention">Possible duplicate</span>}
                  </p>
                </div>
                <button type="button" className="rd-iconbtn" onClick={onRefresh} disabled={refreshing} aria-label="Refresh this company" title="Refresh from the saved record. Nothing is searched or bought."><RefreshCcw className={refreshing ? "animate-spin" : undefined} aria-hidden /></button>
              </div>
            </header>

            <div className="sd-strip">
              <dl className="sd-metrics" aria-label="Assessment">
                <Metric name="Outreach order" tone="neutral" value={lead.fitScore != null ? <span className="rd-mono">{lead.fitScore}<small>/100</small></span> : "Not ranked"} note="who to look at first, not company fit" />
                <Metric name="Verification" tone={verification.tone} value={verification.label} note={verification.note} />
                <Metric name="Decision" tone={decision.tone} value={decision.label} note={decision.note} />
              </dl>
            </div>

            <div ref={tabsTop} aria-hidden />
            <div className="sd-tabs" role="tablist" aria-label="Company intelligence" ref={tablist} onKeyDown={onTabKey}>
              {TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={`${uid}-${id}`} aria-controls={`${uid}-panel`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => show(id)}>{label}</button>)}
            </div>
            <div className="sd-panel" role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${tab}`} key={tab}>
              {tab === "overview" && overview()}
              {tab === "qualification" && qualification()}
              {tab === "people" && <People lead={lead} person={person} />}
              {tab === "evidence" && <Evidence lead={lead} />}
              {tab === "activity" && <Activity lead={lead} />}
            </div>
          </>
        )}
      </div>
      {!verifying && (
        <div className="sd-review co-foot" role="group" aria-label="Company actions">
          {goto}{order.map((k) => buttons[k](k === lead1))}
          {act.disabledReason && <p className="sd-quiet" role="note">{act.disabledReason}</p>}
        </div>
      )}
    </div>
  );

  function overview() {
    const verdict = lead.canonical?.qualification.verdict, research = lead.canonical?.research;
    const summary = research?.lastSuccess && typeof research.lastSuccess.summary === "string" ? research.lastSuccess.summary : null;
    const unknowns = [
      ...open.map((d) => `${cap(d)} has not been established.`),
      ...(rec?.facts ?? []).filter((f) => !f.value && f.id !== "business_model" && !open.includes(dimensionName(f.id))).map((f) => `${f.label} ${f.id === "company_size" ? "are" : "is"} not recorded.`),
      ...(timing.length ? [] : ["No dated reason to contact them now."]),
      ...(person ? (person.verified ? [] : [`${person.name ?? "The contact"}’s role is not confirmed.`]) : ["No buyer has been found."]),
      ...(lead.fitScore == null ? ["No fit score is recorded."] : []),
    ];
    return (
      <>
        <ReportSection title="Assessment" by={verdict ? "By ATLAS" : undefined}>
          {verdict ? <p className="sd-lead">{sentence(verdict)}</p> : lead.whySelected ? <p>{sentence(lead.whySelected)}</p> : null}
          {summary && <p>{sentence(summary)}</p>}
          {!verdict && <p className="sd-quiet">{lead.whySelected || summary ? "A description of the company. ATLAS recorded no written verdict." : "No written assessment is recorded."}</p>}
          {canAsk && <AskAgent agent="orion" face={false} label="Ask Orion if it is worth approaching" ask={() => askCompany("orion", companyAsk(lead, state))} />}
        </ReportSection>
        <ReportSection title="Next step" kind="action">
          <p className="sd-lead">{blocked ? "Verify company" : next.label}</p><p>{next.why}{blocked && ` ${next.label} cannot start yet, so verify the company first.`}</p>
          {lead1 && <p className="sd-quiet">{lead1 === "verify" ? "You see the plan and its price first. Nothing is bought until you approve." : "It starts when you click and may use credits. Nothing is sent."}</p>}
        </ReportSection>
        <ReportSection title="Company facts" by="And how each is known">{facts()}</ReportSection>
        <ReportSection title="Timing evidence">
          {timing.length ? <ul className="sd-list">{timing.slice(0, 4).map((t, i) => <li key={i}>{sentence(t.text)}{day(t.date) && <span className="sd-by"> {day(t.date)}</span>}</li>)}</ul> : <p className="sd-quiet">None recorded. A company record shows who they are, not why to call now.</p>}
          {timing.length > 0 && <button type="button" className="sd-textlink" onClick={() => show("evidence")}>See the sources</button>}
        </ReportSection>
        {unknowns.length > 0 && <ReportSection title="Not known yet"><ul className="sd-list">{unknowns.map((u) => <li key={u}>{u}</li>)}</ul></ReportSection>}
      </>
    );
  }

  function facts() {
    const all = rec?.facts ?? [];
    if (!all.length) return <p className="sd-quiet">No company facts are recorded.</p>;
    return <dl className="co-facts">{all.map((f) => <div key={f.id}><dt>{f.label}</dt><dd data-none={!f.value || undefined}>{f.value ?? "Not recorded"}{f.value && <small data-basis={f.basis}>{f.basisText}</small>}</dd></div>)}</dl>;
  }

  function qualification() {
    const crit = brainCriteria(brainRow?.profile ? toSavedBrainView(brainRow.profile).brain : null);
    const checks = rec?.checks ?? [], known = new Set(CRITERIA.flatMap(([, , , d]) => d));
    const others = checks.filter((c) => !known.has(c.dimension));
    const rows = CRITERIA.map(([id, label, brain, dims]) => ({ id, label, wants: brain ? crit[brain] : null, cs: checks.filter((c) => dims.includes(c.dimension)), fact: rec?.facts.find((f) => dims.includes(f.id) && f.value) }));
    const n = (s: CriterionStatus) => rows.filter((r) => combine(r.cs) === s).length;
    return (
      <>
        <section className="sd-assess" aria-label="Qualification criteria" data-testid="company-criteria">
          <p className="sd-assess__tally">{([["matched", "matched"], ["failed", "not met"], ["unknown", "to verify"], ["not_assessed", "not assessed"]] as const).filter(([s]) => n(s)).map(([s, w]) => `${n(s)} ${w}`).join(", ")}{day(rec?.verification?.at ?? rec?.decidedAt) && ` · checked ${day(rec?.verification?.at ?? rec?.decidedAt)}`}</p>
          <table>
            <thead><tr><th scope="col">Criterion</th><th scope="col">Status</th><th scope="col">Your criteria</th><th scope="col">Evidence</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const status = combine(r.cs), url = r.cs.find((c) => c.url)?.url, by = [...new Set(r.cs.map((c) => c.source).filter(Boolean))].join(", ");
                return (
                  <tr key={r.id} data-criterion={r.id} data-status={status}>
                    <th scope="row">{r.label}</th>
                    <td><FitStatusTag status={status} label={STATUS_WORD[status]} /></td>
                    <td data-label="Your criteria" data-unset={!r.wants || undefined}>{r.wants ?? (brainRow ? "Not set" : "Company Brain not loaded")}</td>
                    <td data-label="Evidence">{r.cs.length ? r.cs.map((c) => sentence(c.reason || `${dimensionName(c.dimension)}: ${STATUS_WORD[c.status]}`)).join(" ") : r.fact ? `${r.fact.value}. ${r.fact.basisText}; not checked against your criteria.` : "Nothing recorded."}{by && <span className="sd-by"> {by}</span>}{url && <> <a href={url} target="_blank" rel="noopener noreferrer">Source <ArrowUpRight aria-hidden /></a></>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="sd-quiet">“Matched” means the evidence agrees with your criteria. It is not proof that the evidence is independent: see how each fact is known below.</p>
        </section>
        {others.length > 0 && <ReportSection title="Other checks"><ul className="sd-others">{others.map((c) => <li key={c.id}><FitStatusTag status={c.status} label={STATUS_WORD[c.status]} /><span>{sentence(c.reason || dimensionName(c.dimension))}</span></li>)}</ul></ReportSection>}
        <ReportSection title="Reported or verified" by="How each fact is known">{facts()}</ReportSection>
        {(rec?.blockers.length ?? 0) > 0 && <ReportSection title="Before outreach"><ul className="sd-list">{rec!.blockers.map((b) => <li key={b}>{sentence(b.replace(/_/g, " "))}</li>)}</ul></ReportSection>}
      </>
    );
  }
}

function Metric({ name, value, note, tone }: { name: string; value: ReactNode; note: string | null; tone: Tone }) {
  return <div className="sd-metric" data-tone={tone}><dt>{name}</dt><dd><b>{value}</b>{note && <span>{cap(note)}</span>}</dd></div>;
}

function PersonCard({ p }: { p: RecordPerson }) {
  const st = personStatus(p), li = web(p.linkedinUrl);
  return (
    <div className="co-person">
      <h4>{p.name ?? "Name not recorded"}</h4>
      <p>{p.title ?? "Title not recorded"} · <span className={`lib-t-${st.tone}`}>{st.label}</span></p>
      {st.note && <p className="sd-quiet">{st.note}</p>}
      <dl className="sd-rows">
        <div><dt>Email</dt><dd>{p.email ?? <span className="sd-quiet">Not available</span>}</dd></div>
        <div><dt>Phone</dt><dd>{p.phone ?? <span className="sd-quiet">Not available</span>}</dd></div>
        <div><dt>LinkedIn</dt><dd>{li ? <a href={li} target="_blank" rel="noopener noreferrer">Open profile</a> : <span className="sd-quiet">Not available</span>}</dd></div>
      </dl>
    </div>
  );
}

function People({ lead, person }: { lead: LeadRow; person: RecordPerson | null }) {
  const o = lead.opener, chosen = ["manual", "persisted_outreach"].includes(lead.canonical?.contacts.selectedRecipientSource ?? "none");
  const others = (lead.canonical?.record?.people ?? []).filter((p) => p.id !== person?.id);
  return (
    <>
      <ReportSection title={chosen ? "Selected recipient" : "Recommended buyer"} by={person && !chosen ? "Not selected yet" : undefined}>
        {person ? <PersonCard p={person} /> : <p className="sd-quiet">No contact is recorded. Use Find decision-makers below to search for one.</p>}
      </ReportSection>
      {others.length > 0 && <ReportSection title="Other contacts" by={`${others.length} more`}>{others.map((p) => <PersonCard key={p.id} p={p} />)}</ReportSection>}
      <ReportSection title="Opener" by={o?.generatedAt ? `Drafted ${day(o.generatedAt)}` : undefined}>
        {o ? (
          <>
            <pre className="co-draft">{o.fullBody}</pre>
            <div className="co-row">
              <button type="button" className="ag-btn ag-btn-secondary" onClick={() => { void navigator.clipboard.writeText(o.fullBody).then(() => toast.success("Opener copied"), () => toast.error("Could not copy the opener")); }}><Copy aria-hidden />Copy</button>
              <span className="lib-t-attention text-[13px]">Needs your approval. Nothing has been sent.</span>
            </div>
            <p className="sd-quiet">Written for {o.recipientName ?? "a recipient that was not recorded"}{o.personalizationDepth ? ` · ${o.personalizationDepth} personalisation` : ""} · {o.evidenceCount} piece{o.evidenceCount === 1 ? "" : "s"} of evidence cited</p>
          </>
        ) : <p className="sd-quiet">{!lead.strongestSource ? "None yet. Research the company first." : !lead.selectedRecipient?.verified ? "None yet. It needs a verified buyer first." : "None has been drafted."}</p>}
      </ReportSection>
    </>
  );
}

function Evidence({ lead }: { lead: LeadRow }) {
  const rec = lead.canonical?.record, pd = lead.providerDiscovery, research = lead.canonical?.research;
  const pages = Array.isArray(research?.lastSuccess?.evidence_urls) ? (research!.lastSuccess!.evidence_urls as unknown[]).filter((u): u is string => typeof u === "string" && /^https?:/i.test(u)) : [];
  const facts = (rec?.facts ?? []).filter((f) => f.value && (f.url || f.quote || f.observedAt));
  const limits = [
    ...(rec?.verification?.stale ? ["The last verification is out of date, so its results are not counted."] : []),
    ...(rec?.verification?.identity === "conflict" ? ["The company record and the website may describe different companies."] : []),
    ...(!rec?.verification ? ["No separate verification has run. The facts are as the source reported them."] : []),
    ...(rec?.verification?.gaps ?? []).map(sentence),
    ...(pd?.conflicts.length ? [`The data providers disagree on: ${pd.conflicts.join(", ")}.`] : []),
    ...(rec?.signals.length ? [] : ["No dated event is stored for this company."]),
  ];
  const technical = [...new Set([rec?.sourceKey, ...lead.sources.map((s) => s.discoveryMethod), ...(rec?.checks ?? []).map((c) => c.sourceKey), ...(rec?.facts ?? []).map((f) => f.sourceKey), ...(rec?.signals ?? []).map((s) => s.sourceKey)].filter(Boolean))];
  return (
    <div data-testid="company-sources">
      <ReportSection title="Found by">
        {lead.sources.length === 0 && <p className="sd-quiet">The original source was not recorded.</p>}
        {lead.sources.map((s, i) => (
          <article key={i} className="sd-source">
            <header><h4>{sourceName(s.discoveryMethod) ?? "Source not named"}</h4><p>{[s.sourceType && cap(s.sourceType.replace(/_/g, " ")), day(s.observedAt) && `recorded ${day(s.observedAt)}`, s.confidence && `${s.confidence} confidence`].filter(Boolean).join(" · ") || "No date recorded"}</p></header>
            {s.headline && <p>{s.headline}</p>}{s.searchQuery && <p className="sd-quiet">Search: {s.searchQuery}</p>}
            {web(s.url) && <p className="sd-source__links"><Out href={web(s.url)!}>{host(web(s.url)!)}</Out></p>}
          </article>
        ))}
      </ReportSection>
      {rec && rec.signals.length > 0 && (
        <ReportSection title="Events">
          {rec.signals.map((s) => (
            <article key={s.id} className="sd-source">
              <header><h4>{cap(s.type.replace(/_/g, " "))}</h4><p>{[day(s.eventDate) ? `event ${day(s.eventDate)}` : "event date not recorded", day(s.collectedAt) && `collected ${day(s.collectedAt)}`, s.source].filter(Boolean).join(" · ")}</p></header>
              {s.excerpt && <blockquote><p>{s.excerpt}</p></blockquote>}{s.url && <p className="sd-source__links"><Out href={s.url}>{host(s.url)}</Out></p>}
            </article>
          ))}
        </ReportSection>
      )}
      {facts.length > 0 && (
        <ReportSection title="Company facts" by="With their sources">
          <dl className="sd-rows">{facts.map((f) => <div key={f.id}><dt>{f.label}</dt><dd>{f.value} <span className="sd-by">{[f.basisText, f.source, day(f.observedAt)].filter(Boolean).join(" · ")}</span>{f.quote && <q>{f.quote}</q>}{f.url && <> <a href={f.url} target="_blank" rel="noopener noreferrer">Source</a></>}</dd></div>)}</dl>
        </ReportSection>
      )}
      {pages.length > 0 && <ReportSection title="Pages read" by={day(research?.succeededAt) ? `Research of ${day(research?.succeededAt)}` : undefined}><p className="sd-source__links">{pages.map((u) => <Out key={u} href={u}>{host(u)}{new URL(u).pathname.replace(/\/$/, "")}</Out>)}</p></ReportSection>}
      {pd && (
        <ReportSection title="Data providers" by={verificationBadge(pd).text}>
          <p>{pd.providers.map((p) => `${sourceName(p.provider)}${day(p.retrievedAt) ? `, retrieved ${day(p.retrievedAt)}` : ""}`).join("; ")}</p>
          <ul className="sd-others">{pd.checks.map((c) => <li key={c.label}><FitStatusTag status={c.outcome === "matched" ? "matched" : c.outcome === "contradicted" ? "failed" : c.outcome === "provider_filter" ? "not_assessed" : "unknown"} label={({ matched: "Matched", provider_filter: "Provider filter", unknown: "Unverified", conflicting: "Conflicting", contradicted: "Contradicted" } as Record<string, string>)[c.outcome] ?? c.outcome} /><span>{c.label}{c.sources.length > 0 && <span className="sd-by"> {c.sources.map((x) => sourceName(x)).join(", ")}</span>}</span></li>)}</ul>
        </ReportSection>
      )}
      <ReportSection title="Limits"><ul className="sd-list">{limits.map((l) => <li key={l}>{l}</li>)}</ul></ReportSection>
      <ReportSection title="Technical record" by="As stored">
        <details className="sd-more"><summary>Show identifiers and source keys</summary>
          <pre className="sd-original" tabIndex={0}>{JSON.stringify({ account_id: lead.id, lead_candidate_id: lead.canonical?.leadRows.selectedLeadCandidateId ?? null, plan_id: lead.canonical?.leadRows.selectedPlanId ?? null, search_run_ids: lead.searchRunIds, sources: technical }, null, 2)}</pre>
        </details>
      </ReportSection>
    </div>
  );
}

function Activity({ lead }: { lead: LeadRow }) {
  const qc = useQueryClient();
  const update = (patch: (aug: ReturnType<typeof loadLocalAug>) => void, type: string) => {
    const aug = loadLocalAug(lead.workspaceId);
    patch(aug);
    aug.activity.unshift({ id: crypto.randomUUID(), leadId: lead.id, at: new Date().toISOString(), type, detail: "manual", owner: null, manual: true });
    saveLocalAug(lead.workspaceId, aug);
    void qc.invalidateQueries({ queryKey: ["lead-library", lead.workspaceId] });
    toast.success(type);
  };
  const rec = lead.canonical?.record, research = lead.canonical?.research;
  // Only what is stored with a time. Nothing is inferred to fill a gap.
  const signal = useSourceSignal(rec?.sourceSignalId ?? null), read = useTrailRecords({ drafts: false });
  const source = sourceName(rec?.sourceKey);
  const row = (key: string, at: string | null | undefined, what: string, by: string | null, detail: string | null): TrailRow => ({ key, at: at ?? null, what, by, detail, agent: null, route: null });
  const events = inOrder<TrailRow>([
    ...companyTrail({
      signal, verdict: rec?.verdict ?? null, decidedAt: rec?.decidedAt ?? null, verifiedAt: rec?.verification?.at ?? null, researchedAt: research?.succeededAt ?? null,
      leadId: lead.canonical?.identity.canonicalLeadId ?? null, briefs: read.briefs, opener: lead.opener?.generatedAt ? { at: lead.opener.generatedAt } : null,
    }),
    row("added", lead.createdAt, "Added to the library", null, source && `From ${source}`),
    ...loadLocalAug(lead.workspaceId).activity.filter((a) => a.leadId === lead.id).map((a) => row(a.id, a.at, a.type, "You", null)),
  ]).filter((e) => !!day(e.at) || e.key === "signal");
  const pick = <T extends string>(label: string, value: T, names: Record<T, string>, allowed: T[], locked: readonly T[], onPick: (v: T) => void) => (
    <label>{label}
      <select className="lib-select" value={value} onChange={(e) => onPick(e.target.value as T)}>
        {[...new Set([value, ...allowed])].map((v) => <option key={v} value={v}>{names[v]}</option>)}
        {locked.filter((v) => v !== value).map((v) => <option key={v} value={v} disabled>{names[v]} (needs a connected account)</option>)}
      </select>
    </label>
  );
  return (
    <>
      <ReportSection title="Outreach status" by="Set by hand">
        <div className="co-track">
          {pick<EngagementStatus>("Engagement", lead.engagementStatus, ENGAGEMENT_STATUS_LABEL, ["not_contacted", "contacted", "meeting", "opportunity", "won", "lost"], [], (v) => update((a) => { a.manualEngagement[lead.id] = v; }, `Engagement set to ${ENGAGEMENT_STATUS_LABEL[v]}`))}
          {pick<LinkedInStatus>("LinkedIn", lead.linkedinStatus, LINKEDIN_STATUS_LABEL, ["not_started", "viewed", "requested", "messaged", "not_interested"], INTEGRATION_ONLY_LINKEDIN, (v) => update((a) => { a.manualLinkedIn[lead.id] = v; }, `LinkedIn set to ${LINKEDIN_STATUS_LABEL[v]}`))}
          {pick<EmailStatus>("Email", lead.emailStatus, EMAIL_STATUS_LABEL, ["unavailable", "draft", "sent"], INTEGRATION_ONLY_EMAIL, (v) => update((a) => { a.manualEmail[lead.id] = v; }, `Email set to ${EMAIL_STATUS_LABEL[v]}`))}
        </div>
        <p className="sd-quiet">This is your own record, kept in this browser. Changing it sends nothing.</p>
      </ReportSection>
      <ReportSection title="History">
        {events.length ? <WorkTrail steps={events} label={`Who has worked on ${lead.name}`} /> : <p className="sd-quiet">Nothing is recorded yet.</p>}
        {read.failed && <p className="sd-quiet">Orion’s briefs could not be read, so any mention there is missing here.</p>}
      </ReportSection>
      <ReportSection title="Lists and tags">
        {lead.lists.length + lead.tags.length ? <div className="co-tags">{lead.lists.map((l) => <span key={l}>{l}</span>)}{lead.tags.map((t) => <span key={t}>#{t}</span>)}</div> : <p className="sd-quiet">None. Select this company in the library to add it to a list or tag it.</p>}
      </ReportSection>
    </>
  );
}
