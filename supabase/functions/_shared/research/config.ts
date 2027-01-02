// THE SWITCHES. Everything missing, empty or malformed means OFF, NOTHING or ZERO.
//
//   SHARED_RESEARCH_ENABLED           "true" to allow any shared research at all
//   SHARED_RESEARCH_WORKSPACES        workspace ids that may use it, comma separated. Empty: none
//   SHARED_RESEARCH_SOURCES           source ids that may be asked, comma separated (sources.ts). Empty: stored evidence only
//   SHARED_RESEARCH_TESTING_WORKSPACES  of those, the ones that are OUR OWN testing. All others are customers
//   SHARED_RESEARCH_CUSTOMER_USE_CONFIRMED  source ids whose terms the owner has confirmed for customers
//   SHARED_RESEARCH_MAX_USD_PER_RUN   the most one run may cost, whatever a request asks for. Empty: 0
//   SHARED_RESEARCH_MAX_USD_PER_MONTH  the most one workspace may hold and spend in a calendar month. Empty: 0. The workspace's
//                                     own limit (research_spend_limits) applies as well, and the lower one counts
//   SHARED_RESEARCH_STOP              anything but empty or "false" stops all of it at once
//   SHARED_RESEARCH_FIRECRAWL_API_KEY   keys of its own, so the provider's own limit on the key is a second stop.
//   SHARED_RESEARCH_APIFY_API_TOKEN     Without a key that provider is not used. No other key is ever read here
//
// Alexandria keeps its own switches as well (alexandria/config.ts): both have to allow a call.

import type { ProductUse } from "../discoveryProviders/alexandria/catalogue.ts";
import type { Purpose } from "../discoveryProviders/alexandria/config.ts";

export type EnvReader = (key: string) => string | undefined;
export interface ResearchConfig { enabled: boolean; workspaces: ReadonlySet<string>; sources: ReadonlySet<string>; testingWorkspaces: ReadonlySet<string>; customerUseConfirmed: ReadonlySet<string>; maxUsdPerRun: number; maxUsdPerMonth: number }

const list = (v: string | undefined): ReadonlySet<string> => new Set((v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));

export function readResearchConfig(env: EnvReader): ResearchConfig {
  const usd = (k: string) => { const v = (env(k) ?? "").trim(); return /^\d{1,3}(\.\d{1,4})?$/.test(v) ? Number(v) : 0; }, stop = (env("SHARED_RESEARCH_STOP") ?? "").trim().toLowerCase();
  return {
    enabled: env("SHARED_RESEARCH_ENABLED")?.trim().toLowerCase() === "true" && (stop === "" || stop === "false"),
    workspaces: list(env("SHARED_RESEARCH_WORKSPACES")), sources: list(env("SHARED_RESEARCH_SOURCES")),
    testingWorkspaces: list(env("SHARED_RESEARCH_TESTING_WORKSPACES")), customerUseConfirmed: list(env("SHARED_RESEARCH_CUSTOMER_USE_CONFIRMED")),
    // Plain decimals only: "1e3", "-1" and "unlimited" are zero. Never above five dollars, whatever is written.
    maxUsdPerRun: Math.min(usd("SHARED_RESEARCH_MAX_USD_PER_RUN"), 5), maxUsdPerMonth: usd("SHARED_RESEARCH_MAX_USD_PER_MONTH"),
  };
}
/** `customer`: somebody outside our own company sees the result. Decided here, never by the caller. */
export const purposeOf = (c: ResearchConfig, workspace: string): Purpose => c.testingWorkspaces.has(workspace.toLowerCase()) ? "our_testing" : "customer";
/** The licence that applies to this use: a confirmed source counts as allowed, an unconfirmed one stays closed to customers. */
export const licenceFor = (c: ResearchConfig, source: { id: string; licence: ProductUse }): ProductUse => source.licence === "unconfirmed" && c.customerUseConfirmed.has(source.id.toLowerCase()) ? "allowed" : source.licence;
export const switchedOff = (c: ResearchConfig, workspace: string): "disabled" | "workspace_not_allowed" | null => !c.enabled ? "disabled" : c.workspaces.has(workspace.toLowerCase()) ? null : "workspace_not_allowed";
