// THE AUTH LOCK IS SHARED BY EVERY TAB OF THIS ORIGIN.
//
// auth-js guards the session with one browser lock. A waiter that has waited 5 s steals it, and the
// holder's call then fails with "Lock … was released because another request stole it". The session
// is fine and the call only has to be made again: it is never a failed read or an invalid session.

/** Matches the thrown error and the plain `{ message }` PostgREST returns for a failed fetch. */
export const isAuthLockError = (e: unknown): boolean => {
  const o = e && typeof e === 'object' ? e as { message?: unknown; isAcquireTimeout?: unknown } : null;
  const msg = typeof o?.message === 'string' ? o.message : String(e ?? '');
  return o?.isAcquireTimeout === true || /lock.*(stole|released|timeout)/i.test(msg);
};

/** Retries only the auth-lock race (twice, with a pause); any other failure is thrown at once. */
export async function withAuthLockRetry<T>(fn: () => Promise<T>, waitsMs: readonly number[] = [300, 800]): Promise<T> {
  for (const ms of waitsMs) {
    try {
      return await fn();
    } catch (e) {
      if (!isAuthLockError(e)) throw e;
      await new Promise((r) => setTimeout(r, ms));
    }
  }
  return await fn();
}
