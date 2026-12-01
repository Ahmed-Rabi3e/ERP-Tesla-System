import { redirect } from "next/navigation";
import { getSession, type SessionPayload } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";

/** For services and server actions: throws typed errors. */
export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

/** For services and server actions: throws typed errors. */
export async function requirePermission(
  permission: Permission | Permission[]
): Promise<SessionPayload> {
  const session = await requireSession();
  if (!hasPermission(session.permissions, permission)) {
    throw new ForbiddenError();
  }
  return session;
}

/**
 * For server-component pages: redirects instead of throwing, so a missing
 * permission renders the 403 page rather than the generic error boundary.
 */
export async function requirePagePermission(
  permission: Permission | Permission[]
): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  if (!hasPermission(session.permissions, permission)) {
    redirect("/forbidden");
  }
  return session;
}
