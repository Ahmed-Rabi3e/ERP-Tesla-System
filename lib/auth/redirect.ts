export const DEFAULT_AFTER_LOGIN = "/dashboard";

/**
 * Returns a same-origin path that is safe to redirect to after sign-in.
 *
 * Rejects anything that a browser could resolve to another origin:
 * protocol-relative URLs (`//evil.com`), backslash tricks (`/\evil.com`,
 * which browsers normalise to `//`), absolute URLs, and control characters.
 */
export function safeNextPath(
  value: unknown,
  fallback: string = DEFAULT_AFTER_LOGIN
): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return fallback;
  }
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;

  try {
    const base = "http://internal.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    if (url.pathname === "/login") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
