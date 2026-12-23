import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { formatDistanceToNowStrict } from "date-fns";
import {
  type LeadRow,
  ACCOUNT_STATUS_LABEL,
  CONTACT_READINESS_LABEL,
  ENGAGEMENT_STATUS_LABEL,
  LINKEDIN_STATUS_LABEL,
  EMAIL_STATUS_LABEL,
  INTEGRATION_ONLY_LINKEDIN,
  INTEGRATION_ONLY_EMAIL,
  type LinkedInStatus,
  type EmailStatus,
  type EngagementStatus,
  fitTierLabel,
  nextStepFor,
} from "@/lib/leadLibrary/types";
import { loadLocalAug, saveLocalAug } from "@/hooks/leadLibrary/useLeadLibrary";
import { LeadDetailActions } from "./LeadDetailActions";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import {
  X, ExternalLink, Copy, RefreshCcw, Building2, Target, User, Mail,
  Activity as ActivityIcon, Code2, Sparkles, Tag, ListChecks, Search,
  Linkedin, Database,
} from "lucide-react";
import { verificationBadge } from "@/lib/providerDiscovery";

const PROVIDER_LABEL: Record<string, string> = { leadocean: "LeadOcean", apollo: "Apollo", apify: "Apify (web)" };
const CHECK_LABEL: Record<string, string> = {
  matched: "Matched", provider_filter: "Provider filter", unknown: "Unverified", conflicting: "Conflicting", contradicted: "Contradicted",
};

export function LeadDetailDrawer({
  lead,
  onClose,
  onRefresh,
}: {
  lead: LeadRow | null;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const qc = useQueryClient();

  if (!lead) return null;

  const updateManual = (
    patch: (aug: ReturnType<typeof loadLocalAug>) => void,
    activity: { type: string; detail: string },
  ) => {
    const aug = loadLocalAug(lead.workspaceId);
    patch(aug);
    aug.activity.unshift({
      id: crypto.randomUUID(),
      leadId: lead.id,
      at: new Date().toISOString(),
      type: activity.type,
      detail: activity.detail,
      owner: null,
      manual: true,
    });
    saveLocalAug(lead.workspaceId, aug);
    qc.invalidateQueries({ queryKey: ["lead-library", lead.workspaceId] });
    toast.success("Marked manually");
  };

  const src = lead.strongestSource;

  return (
    <Sheet open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-[38vw] min-w-[560px] max-w-full p-0 overflow-y-auto border-l border-white/[0.08] bg-gradient-to-br from-[#0f1012]/70 via-[#0f1419]/60 to-[#0a1210]/70 backdrop-blur-3xl shadow-[-30px_0_80px_-20px_rgba(0,0,0,0.75)] [&>button]:hidden"
      >
        {/* Sticky header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-7 py-5 border-b border-white/[0.08] bg-gradient-to-r from-[#0f1012]/70 via-[#0f1419]/55 to-[#0a1210]/70 backdrop-blur-2xl">
          <div className="min-w-0">
            <div className="text-[13px] uppercase tracking-wider text-muted-foreground">Lead detail</div>
            <DialogPrimitive.Title className="text-[21px] font-semibold text-foreground truncate mt-0.5">{lead.name}</DialogPrimitive.Title>
            <div className="flex flex-wrap gap-2 mt-3">
              <Chip tone="info">{ACCOUNT_STATUS_LABEL[lead.accountStatus]}</Chip>
              <Chip tone={lead.contactReadiness === "verified" ? "success" : "muted"}>
                {CONTACT_READINESS_LABEL[lead.contactReadiness]}
              </Chip>
              <Chip tone={lead.engagementStatus === "replied" ? "success" : "muted"}>
                {ENGAGEMENT_STATUS_LABEL[lead.engagementStatus]}
              </Chip>
              {lead.possibleDuplicateOf && <Chip tone="warning">Possible duplicate</Chip>}
            </div>
            <div className="flex items-center gap-4 mt-3 text-[14px] text-[#9aa4af]">
              {lead.domain && (
                <a href={`https://${lead.domain}`} target="_blank" rel="noreferrer"
                   className="hover:text-emerald-300 inline-flex items-center gap-1.5">
                  {lead.domain}<ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {lead.linkedinUrl && (
                <a href={lead.linkedinUrl} target="_blank" rel="noreferrer"
                   className="hover:text-sky-300 inline-flex items-center gap-1.5">
                  <Linkedin className="h-3.5 w-3.5" /> LinkedIn
                </a>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button size="sm" variant="ghost" className="h-9 text-[13px] text-[#9aa4af] hover:text-foreground" onClick={onRefresh}>
              <RefreshCcw className="h-4 w-4 mr-1.5" />Refresh
            </Button>
            <button onClick={onClose} className="p-2 rounded-md hover:bg-white/[0.06] text-[#9aa4af] hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>


        {/* Actions (PR #86) — real Research / Find decision-makers controls */}
        <Section icon={Search} title="Actions">
          <LeadDetailActions lead={lead} />
        </Section>

        {/* Account overview */}
        <Section icon={Building2} title="Account overview">
          <Field k="Industry" v={lead.industry} />
          {/* `accounts.employee_count` is free text of mixed provenance — often a
              LinkedIn member count, which is not staff. Shown as REPORTED. */}
          <Field k="Company size (reported)" v={lead.employeeCount != null ? `${lead.employeeCount}` : null} />
          <Field k="Location" v={lead.location} />
          <Field k="Website" v={lead.websiteUrl ? <Link href={lead.websiteUrl} label={lead.websiteUrl.replace(/^https?:\/\//, "")} /> : null} />
          <Field
            k="Fit score"
            v={lead.fitScore != null ? `${lead.fitScore}/100 · ${fitTierLabel(lead.fitTier)}` : null}
          />
          {lead.whySelected && <Field k="Why" v={lead.whySelected} />}
          {/* A requirement no evidence established yet is shown as such: not met, not failed. */}
          {lead.unverifiedRequirements && lead.unverifiedRequirements.length > 0 && (
            <Field k="Needs verification" v={lead.unverifiedRequirements.map((d) => d.replace(/_/g, " ")).join(", ")} />
          )}
        </Section>

        {/* Why this lead appeared */}
        <Section icon={Target} title="Why this lead appeared">
          {src ? (
            <>
              <Field k="Signal" v={src.headline ?? src.sourceType} />
              <Field k="Source" v={[src.sourceType, src.discoveryMethod].filter(Boolean).join(" · ") || null} />
              {src.searchQuery && <Field k="Query" v={src.searchQuery} />}
              {src.url && <Field k="Link" v={<Link href={src.url} label="Open source" />} />}
              {src.observedAt && <Field k="Observed" v={`${formatDistanceToNowStrict(new Date(src.observedAt))} ago`} />}
              {src.confidence && <Field k="Confidence" v={src.confidence} />}
            </>
          ) : (
            <Empty text="Original discovery source was not recorded." />
          )}
        </Section>

        {/* Data providers (provider discovery): who found it, how it was checked */}
        {lead.providerDiscovery && (
          <Section icon={Database} title="Data providers">
            <div className="flex flex-wrap gap-1.5 mb-3">
              <Chip tone={verificationBadge(lead.providerDiscovery).tone === "evidence" ? "success" : verificationBadge(lead.providerDiscovery).tone === "attested" ? "info" : "warning"}>
                {verificationBadge(lead.providerDiscovery).text}
              </Chip>
              {lead.providerDiscovery.conflicts.length > 0 && <Chip tone="warning">Providers disagree: {lead.providerDiscovery.conflicts.join(", ")}</Chip>}
            </div>
            <Field
              k="Found by"
              v={lead.providerDiscovery.providers.map((p) => `${PROVIDER_LABEL[p.provider] ?? p.provider}${p.retrievedAt ? ` · ${formatDistanceToNowStrict(new Date(p.retrievedAt))} ago` : ""}`).join(", ")}
            />
            <ul className="mt-2 space-y-1">
              {lead.providerDiscovery.checks.map((c) => (
                <li key={c.label} className="flex items-baseline gap-2 text-[12.5px]">
                  <span className={c.outcome === "matched" ? "text-emerald-300" : c.outcome === "provider_filter" ? "text-sky-300" : "text-amber-300"}>
                    {CHECK_LABEL[c.outcome] ?? c.outcome}
                  </span>
                  <span className="text-[#D9E1E8]">{c.label}</span>
                  {c.sources.length > 0 && <span className="text-muted-foreground">· {c.sources.map((x) => PROVIDER_LABEL[x] ?? x).join(", ")}</span>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Selected recipient */}
        <Section icon={User} title="Selected recipient">
          {lead.selectedRecipient ? (
            <>
              <Field k="Name" v={lead.selectedRecipient.fullName} />
              <Field k="Title" v={lead.selectedRecipient.title} />
              <Field k="Email" v={lead.selectedRecipient.email ?? <span className="text-amber-200/80 italic">Email unavailable</span>} />
              <Field k="Phone" v={lead.selectedRecipient.phone} />
              <Field
                k="LinkedIn"
                v={lead.selectedRecipient.linkedinUrl
                  ? <Link href={lead.selectedRecipient.linkedinUrl} label="profile" />
                  : null}
              />
              <Field
                k="Status"
                v={lead.selectedRecipient.verified
                  ? <span className="text-emerald-300">Verified buyer</span>
                  : lead.selectedRecipient.roleVerification === "employment_mismatch"
                    ? <span className="text-rose-300">Not at this company per the provider's own record</span>
                    : lead.selectedRecipient.roleVerification === "requires_role_verification"
                      ? <span className="text-amber-200/80">Role and current employment unverified (provider title only)</span>
                      : <span className="text-amber-200/80">Needs review</span>}
              />
              {lead.alternateRecipients.length > 0 && (
                <div className="text-[11.5px] text-muted-foreground">
                  {lead.alternateRecipients.length} alternative contact{lead.alternateRecipients.length === 1 ? "" : "s"} available.
                </div>
              )}
            </>
          ) : (
            <Empty text="No verified buyer yet — use Find decision-makers in Actions above." />
          )}
        </Section>

        {/* Personalized opener */}
        <Section icon={Sparkles} title="Personalized opener">
          {lead.opener ? (
            <>
              <pre className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--ag-fg-body)] bg-white/[0.02] rounded p-3 border border-white/[0.06]">
                {lead.opener.fullBody}
              </pre>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <Chip tone="muted">Recipient: {lead.opener.recipientName ?? "—"}</Chip>
                {lead.opener.personalizationDepth && <Chip tone="info">{lead.opener.personalizationDepth}</Chip>}
                <Chip tone="muted">{lead.opener.evidenceCount} evidence</Chip>
                <Chip tone="warning">Approval required · Nothing sent</Chip>
              </div>
              <div className="mt-2">
                <Button
                  size="sm" variant="outline"
                  className="h-7 text-xs bg-transparent border-white/[0.1] text-[var(--ag-fg-body)] hover:bg-white/[0.06]"
                  onClick={() => { navigator.clipboard.writeText(lead.opener!.fullBody); toast.success("Opener copied"); }}
                >
                  <Copy className="h-3 w-3 mr-1" /> Copy
                </Button>
              </div>
              {lead.opener.generatedAt && (
                <div className="text-[length:var(--ag-type-meta)] text-muted-foreground mt-1">Generated {formatDistanceToNowStrict(new Date(lead.opener.generatedAt))} ago</div>
              )}
            </>
          ) : (
            <Empty text={!src ? "Complete research first." : !lead.selectedRecipient?.verified ? "Complete research and select a verified buyer first." : "No opener generated."} />
          )}
        </Section>

        {/* Contact tracking */}
        <Section icon={Mail} title="Contact tracking">
          <ManualRow
            label="Engagement"
            current={ENGAGEMENT_STATUS_LABEL[lead.engagementStatus]}
            options={[
              ["not_contacted", "Not contacted"],
              ["contacted", "Contacted"],
              ["meeting", "Meeting booked"],
              ["opportunity", "Opportunity"],
              ["won", "Won"],
              ["lost", "Lost"],
            ]}
            onPick={(v) =>
              updateManual((aug) => { aug.manualEngagement[lead.id] = v; }, {
                type: `Engagement marked ${ENGAGEMENT_STATUS_LABEL[v as EngagementStatus]}`,
                detail: "manual",
              })
            }
          />
          <ManualRow
            label="LinkedIn"
            current={LINKEDIN_STATUS_LABEL[lead.linkedinStatus]}
            options={[
              ["not_started", "Not started"],
              ["viewed", "Profile viewed"],
              ["requested", "Connection requested"],
              ["messaged", "Message sent"],
              ["not_interested", "Not interested"],
            ]}
            blockedOptions={INTEGRATION_ONLY_LINKEDIN}
            onPick={(v) =>
              updateManual((aug) => { aug.manualLinkedIn[lead.id] = v; }, {
                type: `LinkedIn ${LINKEDIN_STATUS_LABEL[v as LinkedInStatus]}`,
                detail: "manual",
              })
            }
          />
          <ManualRow
            label="Email"
            current={EMAIL_STATUS_LABEL[lead.emailStatus]}
            options={[
              ["unavailable", "Email unavailable"],
              ["draft", "Draft created"],
              ["sent", "Sent"],
            ]}
            blockedOptions={INTEGRATION_ONLY_EMAIL}
            onPick={(v) =>
              updateManual((aug) => { aug.manualEmail[lead.id] = v; }, {
                type: `Email ${EMAIL_STATUS_LABEL[v as EmailStatus]}`,
                detail: "manual",
              })
            }
          />
          <p className="mt-1 text-[10.5px] text-muted-foreground italic">
            Delivery/open/reply and LinkedIn Connected are integration-confirmed only.
          </p>
        </Section>

        {/* Next step */}
        <Section icon={ListChecks} title="Next step">
          <Chip tone="info">{nextStepFor(lead)}</Chip>
        </Section>

        {/* Activity */}
        <Section icon={ActivityIcon} title="Activity">
          <ActivityList lead={lead} />
        </Section>

        {/* Lists & tags */}
        <Section icon={Tag} title="Lists & tags">
          {lead.lists.length === 0 && lead.tags.length === 0 ? (
            <div className="text-[11.5px] text-muted-foreground italic">No lists or tags yet.</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {lead.lists.map((l) => <Chip key={l} tone="info">List · {l}</Chip>)}
              {lead.tags.map((t) => <Chip key={t} tone="muted">#{t}</Chip>)}
            </div>
          )}
        </Section>

        {/* Source history */}
        <Section icon={Search} title="Source history">
          {lead.sources.length === 0 ? (
            <Empty text="No source history recorded." />
          ) : (
            <ul className="space-y-2">
              {lead.sources.map((s, i) => (
                <li key={i} className="rounded border border-white/[0.06] bg-white/[0.02] p-2">
                  <div className="text-[12.5px] text-foreground">{s.headline ?? s.sourceType ?? "Source"}</div>
                  <div className="text-[10.5px] text-muted-foreground">{[s.discoveryMethod, s.sourceType].filter(Boolean).join(" · ")}</div>
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noreferrer" className="text-[10.5px] text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1 mt-1">
                      Open <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* Technical source data */}
        <Section icon={Code2} title="Technical source data">
          <pre className="whitespace-pre-wrap text-[10.5px] text-muted-foreground bg-black/40 rounded p-2 border border-white/[0.06] max-h-64 overflow-auto">
{JSON.stringify({ id: lead.id, searchRunIds: lead.searchRunIds }, null, 2)}
          </pre>
        </Section>
      </SheetContent>
    </Sheet>
  );
}

/* ---------- helpers ---------- */

function Section({ icon: Icon, title, children }: { icon: any; title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-white/[0.06] px-7 py-6">
      <div className="flex items-center gap-2 text-[14px] uppercase tracking-wider text-[#8b95a1] mb-4">
        <Icon className="h-5 w-5 text-emerald-300/80" />
        {title}
      </div>
      <div className="text-[16px] leading-relaxed text-[#D9E1E8] space-y-3">{children}</div>
    </section>
  );
}

function Field({ k, v }: { k: string; v: React.ReactNode }) {
  if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return null;
  return (
    <div className="flex items-baseline gap-4">
      <span className="text-[13px] uppercase tracking-wider text-muted-foreground w-28 shrink-0">{k}</span>
      <span className="text-[16px] leading-relaxed text-[#D9E1E8] min-w-0 break-words">{v}</span>
    </div>
  );
}


function Link({ href, label }: { href?: string | null; label: string }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
       className="text-emerald-300 hover:text-emerald-200 inline-flex items-center gap-1">
      {label}<ExternalLink className="h-3 w-3" />
    </a>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded border border-dashed border-white/[0.08] p-3 text-[12px] text-muted-foreground italic">{text}</div>;
}

type ChipTone = "info" | "success" | "warning" | "muted";
function Chip({ tone, children }: { tone: ChipTone; children: React.ReactNode }) {
  // v2: dot + word, no capsule.
  const cls: Record<ChipTone, [string, string]> = {
    info: ["text-[#9cbbe0]", "bg-[#7ea6d8]"],
    success: ["text-[var(--ag-fg)]", "bg-[var(--ag-primary)]"],
    warning: ["text-[#dcb878]", "bg-[var(--ag-attention)]"],
    muted: ["text-[var(--ag-fg-2)]", "bg-[#6b7079]"],
  };
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] ${cls[tone][0]}`}>
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${cls[tone][1]}`} />
      {children}
    </span>
  );
}

function ManualRow({
  label, current, options, blockedOptions = [], onPick,
}: {
  label: string;
  current: string;
  options: [string, string][];
  blockedOptions?: string[];
  onPick: (v: string) => void;
}) {
  return (
    <div className="rounded border border-white/[0.06] bg-white/[0.02] p-2">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[length:var(--ag-type-meta)] uppercase tracking-wider text-muted-foreground">{label}</span>
        <Chip tone="muted">{current}</Chip>
      </div>
      <div className="flex flex-wrap gap-1">
        {options.map(([v, l]) => (
          <button
            key={v}
            onClick={() => onPick(v)}
            className="rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[length:var(--ag-type-meta)] text-[var(--ag-fg-body)] hover:bg-white/[0.07] hover:border-white/20 hover:text-[var(--ag-fg)]"
          >
            {l}
          </button>
        ))}
        {blockedOptions.map((v) => (
          <span key={v} title="Requires connected integration"
                className="rounded border border-dashed border-white/[0.08] px-2 py-0.5 text-[length:var(--ag-type-meta)] text-muted-foreground opacity-60">
            {v} · integration-only
          </span>
        ))}
      </div>
    </div>
  );
}

function ActivityList({ lead }: { lead: LeadRow }) {
  const aug = typeof window !== "undefined" ? loadLocalAug(lead.workspaceId) : null;
  const items = (aug?.activity ?? []).filter((a) => a.leadId === lead.id);
  const base = [
    { id: `${lead.id}-created`, at: lead.createdAt, type: "Lead discovered", manual: false },
    ...(lead.strongestSource?.observedAt
      ? [{ id: `${lead.id}-src`, at: lead.strongestSource.observedAt, type: `Signal · ${lead.strongestSource.headline ?? "source"}`, manual: false }]
      : []),
    ...(lead.opener?.generatedAt
      ? [{ id: `${lead.id}-opener`, at: lead.opener.generatedAt, type: "Personalized opener generated", manual: false }]
      : []),
    ...items.map((i) => ({ id: i.id, at: i.at, type: i.type, manual: true as const })),
  ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));

  if (base.length === 0) return <Empty text="No activity yet." />;
  return (
    <ul className="space-y-2">
      {base.map((e) => (
        <li key={e.id} className="rounded border border-white/[0.06] bg-white/[0.02] p-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] text-foreground">{e.type}</span>
            <span className="text-[10.5px] text-muted-foreground">
              {e.at ? `${formatDistanceToNowStrict(new Date(e.at))} ago` : "—"}
            </span>
          </div>
          {e.manual && <Chip tone="muted">Marked manually</Chip>}
        </li>
      ))}
    </ul>
  );
}
