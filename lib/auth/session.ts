import { cache } from "react";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { getAuthCookieName, getServerEnv } from "@/lib/env";
import { connectDb } from "@/lib/db/mongoose";
import { User } from "@/models/user.model";
import {
  resolvePermissions,
  type Permission,
  type UserRole,
} from "@/lib/auth/permissions";

export type SessionPayload = {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: Permission[];
};

/** Claims verified from the cookie. Everything else is loaded from the DB. */
export type SessionClaims = {
  sub: string;
  ver: number;
};

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(getServerEnv().AUTH_SECRET);
}

export async function signSession(claims: SessionClaims): Promise<string> {
  const env = getServerEnv();
  return new SignJWT({ ver: claims.ver })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${env.AUTH_COOKIE_MAX_AGE}s`)
    .sign(getSecretKey());
}

/** Verifies the token signature and expiry only. No database access. */
export async function verifySessionToken(
  token: string
): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      return null;
    }
    // Tokens issued before session versioning existed carry no `ver`;
    // they are treated as version 0 (the default for existing users).
    const ver = typeof payload.ver === "number" ? payload.ver : 0;
    return { sub: payload.sub, ver };
  } catch {
    return null;
  }
}

/**
 * Turns a token into a live session by checking the user record:
 * the user must exist, not be deleted, be active, and the token's version
 * must match the user's current `sessionVersion`. Role and permissions are
 * always taken from the database, never from the token.
 */
export async function resolveSession(
  token: string
): Promise<SessionPayload | null> {
  const claims = await verifySessionToken(token);
  if (!claims) return null;
  if (!/^[a-f0-9]{24}$/i.test(claims.sub)) return null;

  await connectDb();
  const user = await User.findOne({ _id: claims.sub, deletedAt: null })
    .select(
      "email name role extraPermissions deniedPermissions isActive sessionVersion"
    )
    .lean();

  if (!user || !user.isActive) return null;
  if ((user.sessionVersion ?? 0) !== claims.ver) return null;

  return {
    sub: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
    permissions: resolvePermissions(
      user.role as UserRole,
      user.extraPermissions ?? [],
      user.deniedPermissions ?? []
    ),
  };
}

/** Current session, de-duplicated per request. */
export const getSession = cache(
  async (): Promise<SessionPayload | null> => {
    const store = await cookies();
    const token = store.get(getAuthCookieName())?.value;
    if (!token) return null;
    return resolveSession(token);
  }
);

export async function setSessionCookie(token: string): Promise<void> {
  const env = getServerEnv();
  const store = await cookies();
  store.set(env.AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: env.AUTH_COOKIE_MAX_AGE,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(getAuthCookieName(), "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
