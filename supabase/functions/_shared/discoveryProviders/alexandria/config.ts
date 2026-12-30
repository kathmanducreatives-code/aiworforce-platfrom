// Alexandria's switches. Everything missing, empty or malformed means OFF or ZERO.
//
//   ALEXANDRIA_ENABLED                 "true" to allow any call at all
//   ALEXANDRIA_WORKSPACES              workspace ids that may use it, comma separated
//   ALEXANDRIA_TESTING_WORKSPACES      of those, the ones that are OUR OWN testing. All others are customers
//   ALEXANDRIA_MONTHLY_CREDITS         ceiling per workspace and calendar month. Each workspace also needs
//                                      its own row in provider_monthly_limits; the lower number wins
//   ALEXANDRIA_TERMS_ACCEPTED          providers whose terms a PERSON accepted on Firecrawl's site
//   ALEXANDRIA_CUSTOMER_USE_CONFIRMED  providers for which we hold a written answer that customers may see the data
//   ALEXANDRIA_FIRECRAWL_API_KEY       a separate key. The shared FIRECRAWL_API_KEY is never used as a fallback

export type EnvReader = (key: string) => string | undefined;

export interface AlexandriaConfig {
  enabled: boolean;
  workspaces: ReadonlySet<string>;
  testingWorkspaces: ReadonlySet<string>;
  monthlyCredits: number;
  termsAccepted: ReadonlySet<string>;
  customerUseConfirmed: ReadonlySet<string>;
  apiKey: string | null;
}

const set = (v: string | undefined): ReadonlySet<string> => new Set((v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));

export function readAlexandriaConfig(env: EnvReader): AlexandriaConfig {
  const credits = (env("ALEXANDRIA_MONTHLY_CREDITS") ?? "").trim();
  return {
    enabled: env("ALEXANDRIA_ENABLED")?.trim().toLowerCase() === "true",
    workspaces: set(env("ALEXANDRIA_WORKSPACES")),
    testingWorkspaces: set(env("ALEXANDRIA_TESTING_WORKSPACES")),
    // Digits only: "1e6", "-1" and "unlimited" are all zero.
    monthlyCredits: /^\d{1,7}$/.test(credits) ? Number(credits) : 0,
    termsAccepted: set(env("ALEXANDRIA_TERMS_ACCEPTED")),
    customerUseConfirmed: set(env("ALEXANDRIA_CUSTOMER_USE_CONFIRMED")),
    apiKey: env("ALEXANDRIA_FIRECRAWL_API_KEY")?.trim() || null,
  };
}

/** `customer`: somebody outside our own company sees the result. Decided by configuration, never by the caller. */
export type Purpose = "our_testing" | "customer";
export const purposeFor = (c: AlexandriaConfig, workspaceId: string): Purpose => c.testingWorkspaces.has(workspaceId.toLowerCase()) ? "our_testing" : "customer";
