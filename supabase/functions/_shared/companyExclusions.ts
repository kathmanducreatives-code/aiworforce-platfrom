// THE COMPANY BRAIN'S MANDATORY EXCLUSIONS OF COMPANIES, for whoever is about to spend on one or offer one.
//
// The rule is ORION's own (`brainExclusionFor`), not a second one, so the same company with the same facts
// gets the same answer from ORION, chat, outreach and ATLAS:
//   stated     established (the company, its website, a keyword in its name, its verified headquarters):
//              nothing is bought for it, it is not saved, offered or contacted
//   reported   possible (a provider's label or place, text, a name close to an excluded one): it stays
//              pending and nobody is contacted until ATLAS's check or a person settles it
//   null       no exclusion is known to match
//
// Rules that cannot be read are not "no rules": `readable` is false and callers spend nothing.
import { brainExclusionFor, type ExclusionFacts, type ExclusionHit } from "./companyBrainAgentViews.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "./companyBrainContextLoader.ts";
import { type ReadDb, tableMissing } from "./teamRejections.ts";

export interface CompanyExclusions {
  readable: boolean;
  /** The excluded places, so a request that asks for one becomes a question before anything is bought. */
  places: readonly string[];
  of(c: ExclusionFacts): ExclusionHit | null;
}

/** Memory that failed to read hides approved exclusions; memory that is not installed holds none. */
export async function brainReadable(db: ReadDb, workspaceId: string, brain: SharedBrainContext | null): Promise<boolean> {
  if (!brain || brain.warnings.includes("brain_unavailable")) return false;
  if (!brain.warnings.includes("memory_unavailable")) return true;
  const { error } = await db.from("company_brain_memory").select("id").eq("workspace_id", workspaceId).limit(1);
  return tableMissing(error);
}

export const companyExclusionsOf = (brain: SharedBrainContext): CompanyExclusions =>
  ({ readable: true, places: brain.exclusions.geographies ?? [], of: (c) => brainExclusionFor(brain, c) });

/** One workspace's exclusions now. The caller has already authorized the workspace. */
export async function loadCompanyExclusions(db: ReadDb, workspaceId: string, now: Date = new Date()): Promise<CompanyExclusions> {
  try {
    const r = await loadCompanyBrainContext(db as unknown as LoaderDb, workspaceId, { skipMembershipCheck: true, now });
    if (r.ok && await brainReadable(db, workspaceId, r.context)) return companyExclusionsOf(r.context);
  } catch (e) { console.warn("[company-exclusions] unavailable", e instanceof Error ? e.message : String(e)); }
  return { readable: false, places: [], of: () => null };
}
