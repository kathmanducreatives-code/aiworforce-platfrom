// Provider failure reasons are shown to the owner and stored on the run: the provider's own words,
// never a credential or personal data (D1 2026-12-23). Offline, pure.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { failedChargeUsd, failureNote, failureReason, RunFailed, safeProviderMessage } from "../../../../supabase/functions/_shared/leadPipeline/runErrors.ts";
import { ApifyRefusal } from "../../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { apifyErrorMessage } from "../../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";

Deno.test("redaction: tokens, keys, bearer headers, JWTs, key=value secrets, URL queries, emails and long mixed ids are removed", () => {
  const raw = [
    "token apify_api_AbCdEf0123456789xyz", "sb_secret_abcDEF123_456", "sk-live1234567890", "Authorization: Bearer abc.def.ghi",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl", "password=hunter2", "apikey: zzz9",
    "https://console.apify.com/actors/x?token=t0k3n&x=1", "owner@example.com", "id 0123456789abcdef0123456789abcdef01",
  ].join(" | ");
  const t = safeProviderMessage(raw);
  for (const bad of ["apify_api_", "sb_secret_abc", "sk-live", "abc.def.ghi", "eyJhbGci", "hunter2", "zzz9", "t0k3n", "owner@example.com", "0123456789abcdef0123456789abcdef01"]) {
    assertFalse(t.includes(bad), `${bad} survived: ${t}`);
  }
  assertStringIncludes(t, "https://console.apify.com/actors/x?[query]");
});

Deno.test("redaction keeps the meaning: hyphenated error types, statuses and plain sentences survive; long text is bounded", () => {
  assertEquals(safeProviderMessage("not-enough-usage-to-run-paid-actor — Monthly usage limit reached"), "not-enough-usage-to-run-paid-actor — Monthly usage limit reached");
  assertEquals(safeProviderMessage("x".repeat(1000)).length, 240);
  assertEquals(safeProviderMessage("line1\nline2\u0000"), "line1 line2");
});

Deno.test("Apify's error envelope becomes 'type — message'; a non-JSON body is kept, made safe", () => {
  assertEquals(apifyErrorMessage(JSON.stringify({ error: { type: "actor-is-not-rented", message: "You must rent this Actor." } })), "actor-is-not-rented — You must rent this Actor.");
  assertEquals(apifyErrorMessage("<html>gateway apify_api_SECRET123456789</html>"), "<html>gateway [token]</html>");
  assertEquals(apifyErrorMessage(""), "");
});

Deno.test("charges: a refusal before any start is $0 and says so; a failed run with a receipt is its receipt; anything else its worst case", () => {
  const refused = new ApifyRefusal("apify refused the start (403): actor-is-not-rented");
  assertEquals(failedChargeUsd(refused, 0.02), 0);
  assertStringIncludes(failureNote("company lookup", refused, 0), "refused before any run started, $0 charged, not retried");
  const failed = new RunFailed("a", "run1", "FAILED", 0.004, "settled");
  assertEquals(failedChargeUsd(failed, 0.02), 0.004);
  const lost = new Error("start not answered"); lost.name = "StartUnknown";
  assertEquals(failedChargeUsd(lost, 0.02), 0.02);
  assertStringIncludes(failureNote("company lookup", lost, 0.02), "counted at $0.0200");
  assertEquals(failureReason(refused), "ApifyRefusal: apify refused the start (403): actor-is-not-rented");
  assert(failureReason({}).length > 0);
});

Deno.test("a ledger refusal because an earlier start's charge is unknown (or a run is in flight) keeps its worst case", () => {
  for (const reason of ["charge_uncertain", "in_flight"]) {
    const e = new ApifyRefusal(`ledger refused x: ${reason}`, false);
    assertEquals(failedChargeUsd(e, 0.02), 0.02, reason);
  }
  assertEquals(failedChargeUsd(new ApifyRefusal("ledger refused x: budget", true), 0.02), 0);
});
