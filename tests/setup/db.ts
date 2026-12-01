import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, inject } from "vitest";
import { connectDb, disconnectDb } from "@/lib/db/mongoose";
import { User } from "@/models/user.model";
import { AuditLog } from "@/models/audit-log.model";
import { Role } from "@/models/role.model";
import { hashPassword } from "@/lib/auth/password";
import { signSession } from "@/lib/auth/session";
import { getAuthCookieName } from "@/lib/env";
import { resetLoginThrottle } from "@/lib/auth/rate-limit";
import type { UserRole } from "@/lib/auth/permissions";
import { cookieJar, requestHeaders } from "./next-mocks";

export const TEST_PASSWORD = "Correct-Horse-9";

export function configureTestEnv(): void {
  process.env.MONGODB_URI = inject("mongoUri");
  process.env.MONGODB_DB_NAME = `test_${randomBytes(6).toString("hex")}`;
  process.env.AUTH_SECRET = randomBytes(32).toString("hex");
  process.env.AUTH_COOKIE_NAME = "test_session";
  process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS = "5000";
  delete process.env.TRUST_PROXY;
}

/** Connects to a fresh, uniquely named database for this test file. */
export function setupTestDatabase(): void {
  beforeAll(async () => {
    configureTestEnv();
    await connectDb();
    await Promise.all([User.init(), AuditLog.init(), Role.init()]);
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      AuditLog.deleteMany({}),
      Role.deleteMany({}),
    ]);
    cookieJar.clear();
    for (const key of [...requestHeaders.keys()]) requestHeaders.delete(key);
    resetLoginThrottle();
  });

  afterAll(async () => {
    const connection = await connectDb();
    await connection.connection.dropDatabase();
    await disconnectDb();
  });
}

let counter = 0;

export async function createTestUser(
  overrides: Partial<{
    name: string;
    email: string;
    role: UserRole;
    isActive: boolean;
    password: string;
    extraPermissions: string[];
    deniedPermissions: string[];
  }> = {}
) {
  counter += 1;
  return User.create({
    name: overrides.name ?? `User ${counter}`,
    email: overrides.email ?? `user${counter}@example.test`,
    role: overrides.role ?? "SALES",
    isActive: overrides.isActive ?? true,
    passwordHash: await hashPassword(overrides.password ?? TEST_PASSWORD),
    extraPermissions: overrides.extraPermissions ?? [],
    deniedPermissions: overrides.deniedPermissions ?? [],
  });
}

/** Puts a valid session cookie for `user` into the mocked request. */
export async function signInAs(user: {
  _id: { toString(): string };
  sessionVersion?: number | null;
}): Promise<string> {
  const token = await signSession({
    sub: user._id.toString(),
    ver: user.sessionVersion ?? 0,
  });
  cookieJar.set(getAuthCookieName(), token);
  return token;
}

export function currentCookie(): string | undefined {
  return cookieJar.get(getAuthCookieName());
}

export function signOut(): void {
  cookieJar.clear();
}
