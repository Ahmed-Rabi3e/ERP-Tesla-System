import { AsyncLocalStorage } from "node:async_hooks";
import { vi } from "vitest";

/**
 * Test doubles for the Next.js request APIs used by services and actions.
 * `cookieJar` and `requestHeaders` stand in for the current request and can be
 * inspected or reset by tests.
 */

export const cookieJar = new Map<string, string>();
export const requestHeaders = new Headers();

/**
 * Lets concurrent calls in one test act as different signed-in users: inside
 * `withCookies(jar, fn)`, `cookies()` reads and writes `jar` instead of the
 * shared `cookieJar`.
 */
const requestCookies = new AsyncLocalStorage<Map<string, string>>();

export function withCookies<T>(jar: Map<string, string>, fn: () => Promise<T>): Promise<T> {
  return requestCookies.run(jar, fn);
}

function activeJar(): Map<string, string> {
  return requestCookies.getStore() ?? cookieJar;
}

export class RedirectSignal extends Error {
  constructor(public readonly location: string) {
    super(`NEXT_REDIRECT:${location}`);
  }
}

vi.mock("next/headers", () => ({
  cookies: async () => {
    const jar = activeJar();
    return {
      get: (name: string) =>
        jar.has(name) ? { name, value: jar.get(name)! } : undefined,
      set: (name: string, value: string, options?: { maxAge?: number }) => {
        if (options?.maxAge === 0 || value === "") jar.delete(name);
        else jar.set(name, value);
      },
      delete: (name: string) => jar.delete(name),
    };
  },
  headers: async () => requestHeaders,
}));

vi.mock("next/navigation", () => ({
  redirect: (location: string) => {
    throw new RedirectSignal(location);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: () => undefined,
}));

// React's request-scoped `cache` is a pass-through outside a React server
// render; make that explicit so each call hits the database.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T>(fn: T) => fn };
});
