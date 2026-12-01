import { describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { login, logout } from "@/services/auth.service";
import { getSession, resolveSession, signSession } from "@/lib/auth/session";
import { requirePagePermission, requirePermission } from "@/lib/auth/require-auth";
import { loginAction } from "@/lib/auth/actions";
import { LOGIN_MAX_FAILURES } from "@/lib/auth/rate-limit";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ForbiddenError, TooManyRequestsError, UnauthorizedError } from "@/lib/errors";
import { User } from "@/models/user.model";
import { AuditLog } from "@/models/audit-log.model";
import {
  TEST_PASSWORD,
  createTestUser,
  currentCookie,
  signInAs,
  setupTestDatabase,
} from "./setup/db";
import { RedirectSignal, requestHeaders } from "./setup/next-mocks";

setupTestDatabase();

function loginForm(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.location;
    throw error;
  }
  throw new Error("Expected a redirect");
}

describe("login", () => {
  it("signs in with correct credentials, sets a cookie, and audits", async () => {
    const user = await createTestUser({ email: "ok@example.test" });
    const session = await login({ email: "OK@example.test", password: TEST_PASSWORD });

    expect(session.sub).toBe(user._id.toString());
    expect(currentCookie()).toBeTruthy();
    expect(await getSession()).toMatchObject({ sub: user._id.toString() });

    const stored = await User.findById(user._id).lean();
    expect(stored?.lastLoginAt).toBeInstanceOf(Date);
    expect(await AuditLog.countDocuments({ action: "auth.login" })).toBe(1);
  });

  it("rejects a wrong password with a generic message", async () => {
    await createTestUser({ email: "wrong@example.test" });
    await expect(
      login({ email: "wrong@example.test", password: "not-the-password" })
    ).rejects.toThrow(new UnauthorizedError("Invalid email or password."));
    expect(currentCookie()).toBeUndefined();
  });

  it("gives the same message for an unknown email", async () => {
    await expect(
      login({ email: "nobody@example.test", password: TEST_PASSWORD })
    ).rejects.toThrow("Invalid email or password.");
  });

  it("does not reveal a disabled account to someone without the password", async () => {
    await createTestUser({ email: "off@example.test", isActive: false });
    await expect(
      login({ email: "off@example.test", password: "not-the-password" })
    ).rejects.toThrow("Invalid email or password.");
  });

  it("refuses a disabled user with the correct password", async () => {
    await createTestUser({ email: "off@example.test", isActive: false });
    await expect(
      login({ email: "off@example.test", password: TEST_PASSWORD })
    ).rejects.toThrow("This account is disabled.");
    expect(currentCookie()).toBeUndefined();
  });

  it("refuses a soft-deleted user", async () => {
    const user = await createTestUser({ email: "gone@example.test" });
    await User.updateOne({ _id: user._id }, { deletedAt: new Date() });
    await expect(
      login({ email: "gone@example.test", password: TEST_PASSWORD })
    ).rejects.toThrow("Invalid email or password.");
  });

  it("locks out after repeated failures, even with the right password", async () => {
    await createTestUser({ email: "brute@example.test" });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
      await expect(
        login({ email: "brute@example.test", password: "guess-" + i })
      ).rejects.toThrow(UnauthorizedError);
    }
    await expect(
      login({ email: "brute@example.test", password: TEST_PASSWORD })
    ).rejects.toThrow(TooManyRequestsError);
  });

  it("ignores spoofed forwarding headers unless TRUST_PROXY is enabled", async () => {
    await createTestUser({ email: "ip@example.test" });
    requestHeaders.set("x-forwarded-for", "6.6.6.6");
    await login({ email: "ip@example.test", password: TEST_PASSWORD });
    const entry = await AuditLog.findOne({ action: "auth.login" }).lean();
    expect(entry?.ipAddress).toBeUndefined();

    process.env.TRUST_PROXY = "true";
    try {
      await login({ email: "ip@example.test", password: TEST_PASSWORD });
      const latest = await AuditLog.findOne({ action: "auth.login" })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      expect(latest?.ipAddress).toBe("6.6.6.6");
    } finally {
      delete process.env.TRUST_PROXY;
    }
  });

  it("logout clears the cookie and audits", async () => {
    const user = await createTestUser();
    await signInAs(user);
    await logout();
    expect(currentCookie()).toBeUndefined();
    expect(await AuditLog.countDocuments({ action: "auth.logout" })).toBe(1);
  });
});

describe("loginAction redirect target", () => {
  it.each([
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    ["https://evil.com", "/dashboard"],
    ["/users", "/users"],
  ])("next=%s redirects to %s", async (next, expected) => {
    await createTestUser({ email: "redir@example.test" });
    const location = await redirectTarget(
      loginAction(
        {},
        loginForm({ email: "redir@example.test", password: TEST_PASSWORD, next })
      )
    );
    expect(location).toBe(expected);
  });
});

describe("session validation against the database", () => {
  it("returns role and permissions from the database, not the token", async () => {
    const user = await createTestUser({ role: "SALES" });
    await signInAs(user);
    expect((await getSession())?.role).toBe("SALES");

    await User.updateOne({ _id: user._id }, { role: "MANAGER" });
    const session = await getSession();
    expect(session?.role).toBe("MANAGER");
    expect(session?.permissions).toContain(PERMISSIONS.USERS_READ);
  });

  it("demotion takes effect on the next request", async () => {
    const user = await createTestUser({ role: "ADMIN" });
    await signInAs(user);
    await expect(requirePermission(PERMISSIONS.USERS_WRITE)).resolves.toBeTruthy();

    await User.updateOne({ _id: user._id }, { role: "SALES" });
    await expect(requirePermission(PERMISSIONS.USERS_WRITE)).rejects.toThrow(
      ForbiddenError
    );
  });

  it("a disabled user's existing session stops working", async () => {
    const user = await createTestUser();
    await signInAs(user);
    await User.updateOne({ _id: user._id }, { isActive: false });
    expect(await getSession()).toBeNull();
  });

  it("a deleted user's existing session stops working", async () => {
    const user = await createTestUser();
    await signInAs(user);
    await User.updateOne({ _id: user._id }, { deletedAt: new Date() });
    expect(await getSession()).toBeNull();
  });

  it("rejects a token whose session version is out of date", async () => {
    const user = await createTestUser();
    const token = await signInAs(user);
    await User.updateOne({ _id: user._id }, { $inc: { sessionVersion: 1 } });
    expect(await resolveSession(token)).toBeNull();

    const fresh = await signSession({ sub: user._id.toString(), ver: 1 });
    expect(await resolveSession(fresh)).not.toBeNull();
  });

  it("accepts legacy tokens without a version for users at version 0", async () => {
    const user = await createTestUser();
    const legacy = await new SignJWT({ email: user.email, role: user.role })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user._id.toString())
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
    expect(await resolveSession(legacy)).not.toBeNull();
  });

  it("rejects tampered, foreign-key, and malformed tokens", async () => {
    const user = await createTestUser();
    const token = await signInAs(user);
    expect(await resolveSession(token.slice(0, -2) + "xx")).toBeNull();
    expect(await resolveSession("not-a-jwt")).toBeNull();

    const foreign = await new SignJWT({ ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user._id.toString())
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("x".repeat(64)));
    expect(await resolveSession(foreign)).toBeNull();
  });
});

describe("page permission guard (403 handling)", () => {
  it("redirects to /forbidden when the permission is missing", async () => {
    const user = await createTestUser({ role: "SALES" });
    await signInAs(user);
    expect(await redirectTarget(requirePagePermission(PERMISSIONS.USERS_READ))).toBe(
      "/forbidden"
    );
  });

  it("redirects to /login without a session", async () => {
    expect(await redirectTarget(requirePagePermission(PERMISSIONS.USERS_READ))).toBe(
      "/login"
    );
  });

  it("returns the session when the permission is granted", async () => {
    const user = await createTestUser({ role: "ADMIN" });
    await signInAs(user);
    const session = await requirePagePermission(PERMISSIONS.USERS_READ);
    expect(session.sub).toBe(user._id.toString());
  });

  it("respects per-user denied permissions", async () => {
    const user = await createTestUser({
      role: "ADMIN",
      deniedPermissions: [PERMISSIONS.USERS_READ],
    });
    await signInAs(user);
    expect(await redirectTarget(requirePagePermission(PERMISSIONS.USERS_READ))).toBe(
      "/forbidden"
    );
  });
});
