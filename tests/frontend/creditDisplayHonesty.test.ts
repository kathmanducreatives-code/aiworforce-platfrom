// Stage F — a credit balance we could not read is shown as unavailable, never as 0 or a default 30.
import { assert } from "jsr:@std/assert@1";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("the ledger throws instead of returning a made-up zero", () => {
  const ledger = read("src/lib/credits/ledger.ts");
  assert(ledger.includes("export class CreditStateUnavailable"));
  assert(/if \(!user\) throw new CreditStateUnavailable/.test(ledger), "no session yet is unknown, not 0");
  assert(/if \(balanceError \|\| txnsError\) throw/.test(ledger), "a failed query is unknown, not 0");
  assert(!ledger.includes("return EMPTY"), "no silent zero state");
});

Deno.test("the hook keeps the last good state and re-reads when the session arrives", () => {
  const hook = read("src/hooks/useCreditBalance.ts");
  assert(hook.includes("onAuthStateChange") && hook.includes("INITIAL_SESSION"), "re-read after auth restores");
  assert(/catch \{\s*\/\/ Keep the last known state/.test(hook), "a failed read never overwrites a good one");
});

Deno.test("every balance display renders unknown as unavailable", () => {
  for (const f of ["src/pages/SettingsBilling.tsx", "src/components/account/ProfileMenu.tsx", "src/components/credits/CreditDrawer.tsx", "src/components/credits/CreditPill.tsx"]) {
    const s = read(f);
    assert(s.includes("typeof state?.credit_balance === 'number'"), `${f}: decides on a real number`);
    assert(!/credit_balance \?\? (0|\(planId)/.test(s), `${f}: no fallback number`);
  }
  assert(read("src/pages/SettingsBilling.tsx").includes("Balance unavailable"));
});
