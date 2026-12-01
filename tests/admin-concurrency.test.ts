import { describe, expect, it } from "vitest";
import { setUserActive, softDeleteUser, updateUser } from "@/services/auth.service";
import { signSession } from "@/lib/auth/session";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ConflictError } from "@/lib/errors";
import { User } from "@/models/user.model";
import { AuditLog } from "@/models/audit-log.model";
import { createTestUser, setupTestDatabase } from "./setup/db";
import { withCookies } from "./setup/next-mocks";

setupTestDatabase();

/** A cookie jar holding a valid session for `user`. */
async function jarFor(user: { _id: { toString(): string } }) {
  const token = await signSession({ sub: user._id.toString(), ver: 0 });
  return new Map([[process.env.AUTH_COOKIE_NAME!, token]]);
}

/** Runs `fn` as `user`, concurrently with whatever else is in flight. */
async function as<T>(user: { _id: { toString(): string } }, fn: () => Promise<T>) {
  return withCookies(await jarFor(user), fn);
}

async function effectiveAdminCount() {
  return User.countDocuments({
    role: "ADMIN",
    isActive: true,
    deletedAt: null,
    deniedPermissions: { $ne: PERMISSIONS.USERS_WRITE },
  });
}

function expectOneWinner(results: PromiseSettledResult<unknown>[]) {
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected"
  );
  expect(fulfilled).toHaveLength(1);
  expect(rejected).toHaveLength(1);
  expect(rejected[0].reason).toBeInstanceOf(ConflictError);
  expect(rejected[0].reason.message).toBe(
    "At least one active administrator is required."
  );
}

const ROUNDS = 5;

describe("last administrator protection under concurrency", () => {
  it("two admins disabling each other at the same time: exactly one succeeds", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await User.deleteMany({});
      const a = await createTestUser({ role: "ADMIN" });
      const b = await createTestUser({ role: "ADMIN" });

      const results = await Promise.allSettled([
        as(a, () => setUserActive({ id: b._id.toString(), isActive: false })),
        as(b, () => setUserActive({ id: a._id.toString(), isActive: false })),
      ]);

      expectOneWinner(results);
      expect(await effectiveAdminCount()).toBe(1);
    }
  });

  it("two admins demoting each other at the same time: exactly one succeeds", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await User.deleteMany({});
      const a = await createTestUser({ role: "ADMIN", name: "Admin A" });
      const b = await createTestUser({ role: "ADMIN", name: "Admin B" });

      const results = await Promise.allSettled([
        as(a, () =>
          updateUser({ id: b._id.toString(), name: "Admin B", email: b.email, role: "SALES" })
        ),
        as(b, () =>
          updateUser({ id: a._id.toString(), name: "Admin A", email: a.email, role: "SALES" })
        ),
      ]);

      expectOneWinner(results);
      expect(await effectiveAdminCount()).toBe(1);
    }
  });

  it("mixed concurrent disable, demote, delete, and permission denial keep one admin", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await User.deleteMany({});
      const a = await createTestUser({ role: "ADMIN", name: "Admin A" });
      const b = await createTestUser({ role: "ADMIN", name: "Admin B" });
      const c = await createTestUser({ role: "ADMIN", name: "Admin C" });
      const manager = await createTestUser({
        role: "MANAGER",
        extraPermissions: [PERMISSIONS.USERS_WRITE],
      });

      const results = await Promise.allSettled([
        as(manager, () => setUserActive({ id: a._id.toString(), isActive: false })),
        as(manager, () =>
          updateUser({ id: b._id.toString(), name: "Admin B", email: b.email, role: "MANAGER" })
        ),
        as(manager, () =>
          updateUser({
            id: c._id.toString(),
            name: "Admin C",
            email: c.email,
            role: "ADMIN",
            deniedPermissions: [PERMISSIONS.USERS_WRITE],
          })
        ),
        as(manager, () => softDeleteUser(a._id.toString())),
      ]);

      for (const result of results) {
        if (result.status === "rejected") {
          // Only the guard may refuse; anything else would be a real failure.
          expect(
            result.reason instanceof ConflictError ||
              result.reason?.message === "User not found."
          ).toBe(true);
        }
      }
      expect(await effectiveAdminCount()).toBe(1);
    }
  });

  it("refused operations leave no partial writes or audit entries", async () => {
    const a = await createTestUser({ role: "ADMIN" });
    const b = await createTestUser({ role: "ADMIN" });
    await Promise.allSettled([
      as(a, () => setUserActive({ id: b._id.toString(), isActive: false })),
      as(b, () => setUserActive({ id: a._id.toString(), isActive: false })),
    ]);
    const disabled = await User.countDocuments({ isActive: false });
    expect(disabled).toBe(1);
    expect(await AuditLog.countDocuments({ action: "user.disable" })).toBe(1);
  });

  it("denying users:write to the last admin is refused", async () => {
    const a = await createTestUser({ role: "ADMIN", name: "Admin A" });
    const manager = await createTestUser({
      role: "MANAGER",
      extraPermissions: [PERMISSIONS.USERS_WRITE],
    });
    await expect(
      as(manager, () =>
        updateUser({
          id: a._id.toString(),
          name: "Admin A",
          email: a.email,
          role: "ADMIN",
          deniedPermissions: [PERMISSIONS.USERS_WRITE],
        })
      )
    ).rejects.toThrow("At least one active administrator is required.");
  });
});
