/**
 * In-memory login throttle.
 *
 * Suitable for a single server process (the planned offline desktop build and
 * a single-instance deployment). A multi-instance deployment would need a
 * shared store such as MongoDB or Redis.
 *
 * Keyed by IP + email so that an attacker cannot lock a real user out from a
 * different machine by spamming their email address.
 */

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

type Entry = { failures: number; firstFailureAt: number };

const attempts = new Map<string, Entry>();

function key(email: string, ip: string | undefined): string {
  return `${ip ?? "unknown"}|${email.trim().toLowerCase()}`;
}

function liveEntry(k: string, now: number): Entry | undefined {
  const entry = attempts.get(k);
  if (!entry) return undefined;
  if (now - entry.firstFailureAt >= LOGIN_WINDOW_MS) {
    attempts.delete(k);
    return undefined;
  }
  return entry;
}

/** Returns the number of seconds until another attempt is allowed, or 0. */
export function loginRetryAfterSeconds(
  email: string,
  ip: string | undefined,
  now: number = Date.now()
): number {
  const entry = liveEntry(key(email, ip), now);
  if (!entry || entry.failures < LOGIN_MAX_FAILURES) return 0;
  return Math.ceil((entry.firstFailureAt + LOGIN_WINDOW_MS - now) / 1000);
}

export function recordLoginFailure(
  email: string,
  ip: string | undefined,
  now: number = Date.now()
): void {
  const k = key(email, ip);
  const entry = liveEntry(k, now);
  if (entry) {
    entry.failures += 1;
  } else {
    attempts.set(k, { failures: 1, firstFailureAt: now });
  }
  if (attempts.size > 10_000) {
    for (const [storedKey, stored] of attempts) {
      if (now - stored.firstFailureAt >= LOGIN_WINDOW_MS) attempts.delete(storedKey);
    }
  }
}

export function clearLoginFailures(email: string, ip: string | undefined): void {
  attempts.delete(key(email, ip));
}

/** Test helper. */
export function resetLoginThrottle(): void {
  attempts.clear();
}
