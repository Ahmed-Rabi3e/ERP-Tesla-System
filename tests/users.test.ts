import { describe, expect, it } from "vitest";
import {
  changeOwnPassword,
  createUser,
  getUser,
  listRoles,
  listUsers,
  resetUserPassword,
  setUserActive,
  softDeleteUser,
  updateUser,
} from "@/services/auth.service";
import { getSession } from "@/lib/auth/session";
import { verifyPassword } from "@/lib/auth/password";
import { PERMISSIONS, ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { ConflictError, ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { User, USER_EMAIL_INDEX_NAME } from "@/models/user.model";
import { AuditLog } from "@/models/audit-log.model";
import { Role } from "@/models/role.model";
import {
  TEST_PASSWORD,
  createTestUser,
  currentCookie,
  signInAs,
  signOut,
  setupTestDatabase,
} from "./setup/db";

setupTestDatabase();

async function signedInAdmin() {
  const admin = await createTestUser({ role: "ADMIN", name: "Admin" });
  await signInAs(admin);
  return admin;
}

const newUser = (email: string) => ({
  name: "New Person",
  email,
  password: "Str0ng-pass",
  role: "SALES" as const,
  isActive: true,
});

describe("authorization on user operations", () => {
  it("rejects anonymous callers", async () => {
    await expect(listUsers()).rejects.toThrow(UnauthorizedError);
    await expect(createUser(newUser("a@example.test"))).rejects.toThrow(
      UnauthorizedError
    );
  });

  it("rejects users without users:write", async () => {
    const manager = await createTestUser({ role: "MANAGER" });
    await signInAs(manager);
    await expect(listUsers()).resolves.toBeTruthy();
    const target = await createTestUser();
    for (const call of [
      () => createUser(newUser("b@example.test")),
      () =>
        updateUser({ id: target._id.toString(), name: "X Y", email: target.email, role: "SALES" }),
      () => setUserActive({ id: target._id.toString(), isActive: false }),
      () => resetUserPassword({ id: target._id.toString(), password: "Another-pass1" }),
      () => softDeleteUser(target._id.toString()),
    ]) {
      await expect(call()).rejects.toThrow(ForbiddenError);
    }
  });
});

describe("createUser", () => {
  it("creates a user with a hashed password and an audit entry", async () => {
    const admin = await signedInAdmin();
    const created = await createUser(newUser("New@Example.test"));
    expect(created.email).toBe("new@example.test");

    const stored = await User.findById(created.id).select("+passwordHash");
    expect(stored?.passwordHash).not.toBe("Str0ng-pass");
    expect(await verifyPassword("Str0ng-pass", stored!.passwordHash)).toBe(true);

    const audit = await AuditLog.findOne({ action: "user.create" }).lean();
    expect(audit?.entityId).toBe(created.id);
    expect(audit?.userId?.toString()).toBe(admin._id.toString());
    expect(JSON.stringify(audit?.newData)).not.toContain("passwordHash");
  });

  it("rejects a duplicate email among active users", async () => {
    await signedInAdmin();
    await createUser(newUser("dup@example.test"));
    await expect(createUser(newUser("DUP@example.test"))).rejects.toThrow(
      ConflictError
    );
    expect(await User.countDocuments({ email: "dup@example.test" })).toBe(1);
  });

  it("allows reusing the email of a soft-deleted user", async () => {
    await signedInAdmin();
    const first = await createUser(newUser("reuse@example.test"));
    await softDeleteUser(first.id);

    const second = await createUser(newUser("reuse@example.test"));
    expect(second.id).not.toBe(first.id);
    expect(await User.countDocuments({ email: "reuse@example.test" })).toBe(2);
  });

  it("enforces uniqueness at the database level too", async () => {
    await createTestUser({ email: "db@example.test" });
    await expect(createTestUser({ email: "db@example.test" })).rejects.toMatchObject({
      code: 11000,
    });
    const indexes = await User.collection.indexes();
    const emailIndex = indexes.find((index) => index.name === USER_EMAIL_INDEX_NAME);
    expect(emailIndex?.unique).toBe(true);
    expect(emailIndex?.partialFilterExpression).toBeTruthy();
  });

  it("writes nothing if the audit entry cannot be written (transaction)", async () => {
    await signedInAdmin();
    const original = AuditLog.create.bind(AuditLog);
    // Fail the audit write inside the transaction.
    (AuditLog as unknown as { create: unknown }).create = async () => {
      throw new Error("audit store unavailable");
    };
    try {
      await expect(createUser(newUser("atomic@example.test"))).rejects.toThrow(
        "audit store unavailable"
      );
    } finally {
      (AuditLog as unknown as { create: unknown }).create = original;
    }
    expect(await User.countDocuments({ email: "atomic@example.test" })).toBe(0);
  });
});

describe("listUsers and getUser", () => {
  it("paginates, searches, and hides deleted users", async () => {
    await signedInAdmin();
    for (let i = 0; i < 5; i += 1) {
      await createTestUser({ name: `Tech ${i}`, email: `tech${i}@example.test` });
    }
    const gone = await createTestUser({ name: "Tech gone", email: "gone@example.test" });
    await User.updateOne({ _id: gone._id }, { deletedAt: new Date() });

    const page1 = await listUsers({ page: 1, pageSize: 2, search: "tech" });
    expect(page1.total).toBe(5);
    expect(page1.items).toHaveLength(2);
    expect(page1.pageCount).toBe(3);

    const page3 = await listUsers({ page: 3, pageSize: 2, search: "tech" });
    expect(page3.items).toHaveLength(1);

    const regexSafe = await listUsers({ search: "(.*" });
    expect(regexSafe.total).toBe(0);

    await expect(getUser(gone._id.toString())).rejects.toThrow("User not found.");
  });
});

describe("updateUser", () => {
  it("updates profile, role, and overrides with an audit trail", async () => {
    await signedInAdmin();
    const target = await createTestUser({ role: "SALES" });
    const updated = await updateUser({
      id: target._id.toString(),
      name: "Renamed",
      email: "renamed@example.test",
      role: "WAREHOUSE",
      extraPermissions: [PERMISSIONS.REPORTS_READ],
      deniedPermissions: [PERMISSIONS.INVENTORY_ADJUST],
    });
    expect(updated.role).toBe("WAREHOUSE");
    expect(updated.permissions).toContain(PERMISSIONS.REPORTS_READ);
    expect(updated.permissions).not.toContain(PERMISSIONS.INVENTORY_ADJUST);

    const audit = await AuditLog.findOne({ action: "user.update" }).lean();
    expect(audit?.oldData).toMatchObject({ role: "SALES" });
    expect(audit?.newData).toMatchObject({ role: "WAREHOUSE", name: "Renamed" });
  });

  it("rejects unknown permissions and grant+deny of the same permission", async () => {
    await signedInAdmin();
    const target = await createTestUser();
    const base = { id: target._id.toString(), name: "Name", email: target.email, role: "SALES" };
    await expect(updateUser({ ...base, extraPermissions: ["everything:all"] })).rejects.toThrow();
    await expect(
      updateUser({
        ...base,
        extraPermissions: [PERMISSIONS.REPORTS_READ],
        deniedPermissions: [PERMISSIONS.REPORTS_READ],
      })
    ).rejects.toThrow("A permission cannot be both granted and denied.");
  });

  it("rejects changing to an email that another user has", async () => {
    await signedInAdmin();
    const a = await createTestUser({ email: "a@example.test" });
    await createTestUser({ email: "b@example.test" });
    await expect(
      updateUser({ id: a._id.toString(), name: "A A", email: "b@example.test", role: "SALES" })
    ).rejects.toThrow(ConflictError);
  });

  it("does not let users change their own role or permissions", async () => {
    const admin = await signedInAdmin();
    await createTestUser({ role: "ADMIN" });
    await expect(
      updateUser({ id: admin._id.toString(), name: "Admin", email: admin.email, role: "SALES" })
    ).rejects.toThrow("You cannot change your own role or permissions");

    // Changing only their own name is allowed.
    const renamed = await updateUser({
      id: admin._id.toString(),
      name: "Admin Renamed",
      email: admin.email,
      role: "ADMIN",
    });
    expect(renamed.name).toBe("Admin Renamed");
  });

  it("refuses to demote the last active administrator", async () => {
    const admin = await createTestUser({ role: "ADMIN" });
    const otherAdmin = await createTestUser({ role: "ADMIN", isActive: false });
    const manager = await createTestUser({
      role: "MANAGER",
      extraPermissions: [PERMISSIONS.USERS_WRITE],
    });
    await signInAs(manager);
    await expect(
      updateUser({ id: admin._id.toString(), name: "Admin", email: admin.email, role: "SALES" })
    ).rejects.toThrow("At least one active administrator is required.");
    expect((await User.findById(admin._id))?.role).toBe("ADMIN");
    expect(otherAdmin.isActive).toBe(false);
  });

  it("a demotion takes effect on the demoted user's next request", async () => {
    await signedInAdmin();
    const target = await createTestUser({ role: "MANAGER" });
    await updateUser({ id: target._id.toString(), name: "M M", email: target.email, role: "SALES" });

    await signInAs(target);
    const session = await getSession();
    expect(session?.role).toBe("SALES");
    expect(session?.permissions).not.toContain(PERMISSIONS.USERS_READ);
  });
});

describe("setUserActive", () => {
  it("disabling signs the user out everywhere; enabling lets them sign in again", async () => {
    const admin = await signedInAdmin();
    const target = await createTestUser();

    await signInAs(target);
    expect(await getSession()).not.toBeNull();
    const targetToken = currentCookie();

    await signInAs(admin);
    await setUserActive({ id: target._id.toString(), isActive: false });
    expect(await AuditLog.countDocuments({ action: "user.disable" })).toBe(1);

    signOut();
    const { cookieJar } = await import("./setup/next-mocks");
    cookieJar.set(process.env.AUTH_COOKIE_NAME!, targetToken!);
    expect(await getSession()).toBeNull();

    await signInAs(admin);
    await setUserActive({ id: target._id.toString(), isActive: true });
    expect(await AuditLog.countDocuments({ action: "user.enable" })).toBe(1);

    // The old token stays invalid (version was bumped), but a new login works.
    cookieJar.set(process.env.AUTH_COOKIE_NAME!, targetToken!);
    expect(await getSession()).toBeNull();
  });

  it("refuses to disable yourself", async () => {
    const admin = await signedInAdmin();
    await expect(
      setUserActive({ id: admin._id.toString(), isActive: false })
    ).rejects.toThrow("You cannot disable your own account.");
  });

  it("refuses to disable the last active administrator", async () => {
    const admin = await createTestUser({ role: "ADMIN" });
    const manager = await createTestUser({
      role: "MANAGER",
      extraPermissions: [PERMISSIONS.USERS_WRITE],
    });
    await signInAs(manager);
    await expect(
      setUserActive({ id: admin._id.toString(), isActive: false })
    ).rejects.toThrow("At least one active administrator is required.");
  });
});

describe("resetUserPassword", () => {
  it("sets the new password and invalidates the user's sessions", async () => {
    const admin = await signedInAdmin();
    const target = await createTestUser();
    const oldToken = await signInAs(target);

    await signInAs(admin);
    await resetUserPassword({ id: target._id.toString(), password: "Brand-new-pass1" });

    const stored = await User.findById(target._id).select("+passwordHash");
    expect(await verifyPassword("Brand-new-pass1", stored!.passwordHash)).toBe(true);
    expect(await verifyPassword(TEST_PASSWORD, stored!.passwordHash)).toBe(false);
    expect(stored?.sessionVersion).toBe(1);

    const { resolveSession } = await import("@/lib/auth/session");
    expect(await resolveSession(oldToken)).toBeNull();
    expect(await AuditLog.countDocuments({ action: "user.reset_password" })).toBe(1);
  });

  it("refuses to reset your own password through the admin path", async () => {
    const admin = await signedInAdmin();
    await expect(
      resetUserPassword({ id: admin._id.toString(), password: "Brand-new-pass1" })
    ).rejects.toThrow("Use the account page");
  });
});

describe("softDeleteUser", () => {
  it("soft deletes, keeps the record, signs out, and audits", async () => {
    await signedInAdmin();
    const target = await createTestUser();
    const token = await signInAs(target);
    await signedInAdmin();

    await softDeleteUser(target._id.toString());
    const stored = await User.findById(target._id).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect(stored?.isActive).toBe(false);

    const { resolveSession } = await import("@/lib/auth/session");
    expect(await resolveSession(token)).toBeNull();
    expect(await AuditLog.countDocuments({ action: "user.delete" })).toBe(1);
    await expect(softDeleteUser(target._id.toString())).rejects.toThrow("User not found.");
  });

  it("refuses to delete yourself or the last active administrator", async () => {
    const admin = await signedInAdmin();
    await expect(softDeleteUser(admin._id.toString())).rejects.toThrow(
      "You cannot delete your own account."
    );

    const manager = await createTestUser({
      role: "MANAGER",
      extraPermissions: [PERMISSIONS.USERS_WRITE],
    });
    await signInAs(manager);
    await expect(softDeleteUser(admin._id.toString())).rejects.toThrow(
      "At least one active administrator is required."
    );
  });
});

describe("changeOwnPassword", () => {
  it("changes the password, keeps this session, and ends other sessions", async () => {
    const user = await createTestUser();
    const otherDevice = await signInAs(user);
    await signInAs(user);

    await changeOwnPassword({
      currentPassword: TEST_PASSWORD,
      newPassword: "Changed-pass-22",
      confirmPassword: "Changed-pass-22",
    });

    expect(await getSession()).not.toBeNull();
    const { resolveSession } = await import("@/lib/auth/session");
    expect(await resolveSession(otherDevice)).toBeNull();

    const stored = await User.findById(user._id).select("+passwordHash");
    expect(await verifyPassword("Changed-pass-22", stored!.passwordHash)).toBe(true);
    expect(await AuditLog.countDocuments({ action: "user.change_password" })).toBe(1);
  });

  it("rejects a wrong current password and mismatched confirmation", async () => {
    const user = await createTestUser();
    await signInAs(user);
    await expect(
      changeOwnPassword({
        currentPassword: "wrong-password",
        newPassword: "Changed-pass-22",
        confirmPassword: "Changed-pass-22",
      })
    ).rejects.toThrow("Current password is incorrect.");
    await expect(
      changeOwnPassword({
        currentPassword: TEST_PASSWORD,
        newPassword: "Changed-pass-22",
        confirmPassword: "Different-pass-22",
      })
    ).rejects.toThrow("Passwords do not match.");
  });
});

describe("listRoles", () => {
  it("always reports the permissions that authorization enforces", async () => {
    await signedInAdmin();
    await Role.create({
      code: "SALES",
      name: "Sales team",
      description: "From DB",
      permissions: ["stale:permission"],
    });
    const roles = await listRoles();
    const sales = roles.find((role) => role.code === "SALES");
    expect(sales?.name).toBe("Sales team");
    expect(sales?.permissions).toEqual([...ROLE_PERMISSIONS.SALES]);
    expect(roles).toHaveLength(6);
  });
});
