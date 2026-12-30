// THE ONLY PLACE THAT SENDS AN ALEXANDRIA REQUEST. One request, one attempt, no automatic retry:
// a paid request without an answer may have been billed (ledger.ts, recovery). It decides nothing;
// service.ts calls it only after the policy and the ledger have said yes.

import type { FetchLike } from "../http.ts";
import type { AlexandriaRequest } from "./ledger.ts";

const URL_ = "https://api.firecrawl.dev/v2/scrape";
export const TIMEOUT_MS = 60_000;

export interface Answer { status: number | "no_answer"; body: unknown }

/** `requestId` must be the ledger key. Repeating it with the same body replays the first result. */
export async function sendAlexandria(d: { apiKey: string; fetch: FetchLike; timeoutMs?: number }, requestId: string, request: AlexandriaRequest): Promise<Answer> {
  if (!/^alx_[A-Za-z0-9._:-]{8,120}$/.test(requestId)) throw new Error("invalid request id");
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), d.timeoutMs ?? TIMEOUT_MS);
  try {
    const res = await d.fetch(URL_, {
      method: "POST",
      headers: { authorization: `Bearer ${d.apiKey}`, "content-type": "application/json", accept: "application/json", "x-request-id": requestId },
      body: JSON.stringify({ alexandria: { provider: request.provider, capability: request.capability, options: request.options } }),
      signal: ctl.signal,
    });
    // The timer also covers the body: a stalled download is a missing answer.
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: "no_answer", body: null };
  } finally {
    clearTimeout(timer);
  }
}
