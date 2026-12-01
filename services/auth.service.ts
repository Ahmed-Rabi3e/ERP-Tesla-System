import type mongoose from "mongoose";
import { connectDb, withTransaction } from "@/lib/db/mongoose";
import { User } from "@/models/user.model";
import { Role } from "@/models/role.model";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  USER_ROLES,
  resolvePermissions,
  type UserRole,
} from "@/lib/auth/permissions";
import {
  clearSessionCookie,
  getSession,
  setSessionCookie,
  signSession,
  type SessionPayload,
} from "@/lib/auth/session";
import { requirePermission, requireSession } from "@/lib/auth/require-auth";
import {
  clearLoginFailures,
  loginRetryAfterSeconds,
  recordLoginFailure,
} from "@/lib/auth/rate-limit";
import { writeAuditLog } from "@/lib/audit";
import { clientIp } from "@/lib/request-ip";
import {
  AppError,
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  isDuplicateKeyError,
} from "@/lib/errors";
import {
  changeOwnPasswordSchema,
  createUserSchema,
  listUsersSchema,
  loginSchema,
  objectIdSchema,
  resetPasswordSchema,
  setUserActiveSchema,
  updateUserSchema,
  type CreateUserInput,
} from "@/validations/auth";

const INVALID_CREDENTIALS = "Invalid email or password.";

// Compared against when the email does not exist, so the response time is
// similar whether or not an account exists. Generated once, lazily.
let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword("timing-equaliser-not-a-real-password");
  return dummyHashPromise;
}

type UserLike = {
  _id: { toString(): string };
  email: string;
  name: string;
  role: UserRole;
  extraPermissions?: string[];
  deniedPermissions?: string[];
  isActive: boolean;
  lastLoginAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type PublicUser = ReturnType<typeof publicUser>;

function publicUser(user: UserLike) {
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role,
    extraPermissions: user.extraPermissions ?? [],
    deniedPermissions: user.deniedPermissions ?? [],
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt ?? null,
    updatedAt: user.updatedAt ?? null,
    permissions: resolvePermissions(
      user.role,
      user.extraPermissions,
      user.deniedPermissions
    ),
  };
}

function auditSnapshot(user: UserLike) {
  return {
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    extraPermissions: [...(user.extraPermissions ?? [])],
    deniedPermissions: [...(user.deniedPermissions ?? [])],
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

export async function login(raw: unknown): Promise<SessionPayload> {
  const input = loginSchema.parse(raw);
  const ip = await clientIp();

  const retryAfter = loginRetryAfterSeconds(input.email, ip);
  if (retryAfter > 0) {
    throw new TooManyRequestsError(
      `Too many failed sign-in attempts. Try again in ${Math.ceil(
        retryAfter / 60
      )} minute(s).`
    );
  }

  await connectDb();
  const user = await User.findOne({
    email: input.email,
    deletedAt: null,
  }).select("+passwordHash");

  const valid = await verifyPassword(
    input.password,
    user?.passwordHash ?? (await dummyHash())
  );

  if (!user || !valid) {
    recordLoginFailure(input.email, ip);
    throw new UnauthorizedError(INVALID_CREDENTIALS);
  }

  // Checked only after the password is verified, so the "disabled" message
  // cannot be used to discover which emails have accounts.
  if (!user.isActive) {
    throw new UnauthorizedError("This account is disabled.");
  }

  clearLoginFailures(input.email, ip);

  const token = await signSession({
    sub: user._id.toString(),
    ver: user.sessionVersion ?? 0,
  });
  await setSessionCookie(token);

  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  await writeAuditLog({
    userId: user._id.toString(),
    action: "auth.login",
    entityType: "User",
    entityId: user._id.toString(),
    ipAddress: ip,
  });

  return {
    sub: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
    permissions: resolvePermissions(
      user.role as UserRole,
      user.extraPermissions,
      user.deniedPermissions
    ),
  };
}

export async function logout(): Promise<void> {
  try {
    const session = await getSession();
    if (session) {
      await writeAuditLog({
        userId: session.sub,
        action: "auth.logout",
        entityType: "User",
        entityId: session.sub,
        ipAddress: await clientIp(),
      });
    }
  } catch {
    // Signing out must work even if the database is unavailable.
  }
  await clearSessionCookie();
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

/**
 * Role permissions always come from code (`ROLE_PERMISSIONS`), which is what
 * authorization uses. The roles collection only supplies display metadata,
 * so this page can never show permissions that differ from what is enforced.
 */
export async function listRoles() {
  await requirePermission(PERMISSIONS.ROLES_READ);
  await connectDb();
  const stored = await Role.find({ deletedAt: null }).lean();
  const metaByCode = new Map(stored.map((role) => [role.code, role]));

  return USER_ROLES.map((code) => {
    const meta = metaByCode.get(code);
    return {
      id: meta?._id.toString() ?? code,
      code,
      name: meta?.name ?? code,
      description: meta?.description ?? "Built-in role",
      permissions: [...ROLE_PERMISSIONS[code]],
      isSystem: true,
    };
  });
}

// ---------------------------------------------------------------------------
// Users: queries
// ---------------------------------------------------------------------------

export async function listUsers(raw: unknown = {}) {
  await requirePermission(PERMISSIONS.USERS_READ);
  const { page, pageSize, search } = listUsersSchema.parse(raw);
  await connectDb();

  const filter: Record<string, unknown> = { deletedAt: null };
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [items, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    User.countDocuments(filter),
  ]);

  return {
    items: items.map((user) => publicUser(user as unknown as UserLike)),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getUser(id: string): Promise<PublicUser> {
  await requirePermission(PERMISSIONS.USERS_READ);
  const userId = objectIdSchema.parse(id);
  await connectDb();
  const user = await User.findOne({ _id: userId, deletedAt: null }).lean();
  if (!user) throw new NotFoundError("User not found.");
  return publicUser(user as unknown as UserLike);
}

// ---------------------------------------------------------------------------
// Users: mutations
// ---------------------------------------------------------------------------

async function loadUserForUpdate(
  id: string,
  session: mongoose.ClientSession
) {
  const user = await User.findOne({ _id: id, deletedAt: null }).session(session);
  if (!user) throw new NotFoundError("User not found.");
  return user;
}

/**
 * An "effective administrator" can still manage users: ADMIN role, active,
 * not deleted, and `users:write` not removed by a per-user denial.
 */
type AdminShape = {
  role: string;
  isActive: boolean;
  deletedAt?: Date | null;
  deniedPermissions?: string[];
};

function isEffectiveAdmin(user: AdminShape): boolean {
  return (
    user.role === "ADMIN" &&
    user.isActive &&
    !user.deletedAt &&
    !(user.deniedPermissions ?? []).includes(PERMISSIONS.USERS_WRITE)
  );
}

const SYSTEM_LOCKS_COLLECTION = "system_locks";
const ADMIN_GUARD_ID = "effective-admins";

function adminGuardCollection() {
  return User.db.collection<{ _id: string; version: number; updatedAt: Date }>(
    SYSTEM_LOCKS_COLLECTION
  );
}

/**
 * Creates the guard document outside any transaction (idempotent), so the
 * transactional write below is always an update and never a racing insert.
 */
async function ensureAdminGuard(): Promise<void> {
  await connectDb();
  await adminGuardCollection().updateOne(
    { _id: ADMIN_GUARD_ID },
    { $setOnInsert: { version: 0, updatedAt: new Date() } },
    { upsert: true }
  );
}

/**
 * Concurrency-safe "at least one administrator remains" check.
 *
 * Every transaction that may remove an effective administrator first writes
 * the same guard document. MongoDB allows only one open transaction to modify
 * a document: a concurrent one fails with a transient WriteConflict and is
 * retried by `withTransaction` on a fresh snapshot, where its count then sees
 * the other transaction's committed change. Without the shared write, two
 * transactions could each see the other admin as active and both commit.
 */
async function assertAdminRemains(
  excludeUserId: string,
  session: mongoose.ClientSession
): Promise<void> {
  await adminGuardCollection().updateOne(
    { _id: ADMIN_GUARD_ID },
    { $inc: { version: 1 }, $set: { updatedAt: new Date() } },
    { session }
  );
  const others = await User.countDocuments({
    _id: { $ne: excludeUserId },
    role: "ADMIN",
    isActive: true,
    deletedAt: null,
    deniedPermissions: { $ne: PERMISSIONS.USERS_WRITE },
  }).session(session);
  if (others === 0) {
    throw new ConflictError("At least one active administrator is required.");
  }
}

async function assertEmailAvailable(
  email: string,
  excludeUserId: string | null,
  session?: mongoose.ClientSession
): Promise<void> {
  const query = User.findOne({
    email,
    deletedAt: null,
    ...(excludeUserId ? { _id: { $ne: excludeUserId } } : {}),
  }).select("_id");
  if (session) query.session(session);
  if (await query) {
    throw new ConflictError("A user with this email already exists.");
  }
}

function rethrowDuplicate(error: unknown): never {
  if (isDuplicateKeyError(error)) {
    throw new ConflictError("A user with this email already exists.");
  }
  throw error;
}

export async function createUser(raw: unknown): Promise<PublicUser> {
  const actor = await requirePermission(PERMISSIONS.USERS_WRITE);
  const input: CreateUserInput = createUserSchema.parse(raw);
  const ip = await clientIp();
  const passwordHash = await hashPassword(input.password);

  try {
    return await withTransaction(async (session) => {
      await assertEmailAvailable(input.email, null, session);
      const [user] = await User.create(
        [
          {
            name: input.name,
            email: input.email,
            passwordHash,
            role: input.role,
            isActive: input.isActive,
          },
        ],
        { session }
      );

      await writeAuditLog({
        userId: actor.sub,
        action: "user.create",
        entityType: "User",
        entityId: user._id.toString(),
        newData: auditSnapshot(user),
        ipAddress: ip,
        session,
      });

      return publicUser(user);
    });
  } catch (error) {
    rethrowDuplicate(error);
  }
}

export async function updateUser(raw: unknown): Promise<PublicUser> {
  const actor = await requirePermission(PERMISSIONS.USERS_WRITE);
  const input = updateUserSchema.parse(raw);
  const ip = await clientIp();
  const isSelf = input.id === actor.sub;
  await ensureAdminGuard();

  try {
    return await withTransaction(async (session) => {
      const user = await loadUserForUpdate(input.id, session);
      const before = auditSnapshot(user);

      const sameList = (a: string[], b: string[]) =>
        a.length === b.length && [...a].sort().join() === [...b].sort().join();
      const accessChanged =
        user.role !== input.role ||
        !sameList(user.extraPermissions ?? [], input.extraPermissions) ||
        !sameList(user.deniedPermissions ?? [], input.deniedPermissions);

      if (isSelf && accessChanged) {
        throw new AppError(
          "You cannot change your own role or permissions. Ask another administrator.",
          400,
          "SELF_ACCESS_CHANGE"
        );
      }
      const remainsAdmin = isEffectiveAdmin({
        role: input.role,
        isActive: user.isActive,
        deletedAt: user.deletedAt,
        deniedPermissions: input.deniedPermissions,
      });
      if (isEffectiveAdmin(user) && !remainsAdmin) {
        await assertAdminRemains(input.id, session);
      }
      if (input.email !== user.email) {
        await assertEmailAvailable(input.email, input.id, session);
      }

      user.name = input.name;
      user.email = input.email;
      user.role = input.role;
      user.extraPermissions = input.extraPermissions;
      user.deniedPermissions = input.deniedPermissions;
      await user.save({ session });

      await writeAuditLog({
        userId: actor.sub,
        action: "user.update",
        entityType: "User",
        entityId: input.id,
        oldData: before,
        newData: auditSnapshot(user),
        ipAddress: ip,
        session,
      });

      return publicUser(user);
    });
  } catch (error) {
    rethrowDuplicate(error);
  }
}

export async function setUserActive(raw: unknown): Promise<PublicUser> {
  const actor = await requirePermission(PERMISSIONS.USERS_WRITE);
  const input = setUserActiveSchema.parse(raw);
  const ip = await clientIp();

  if (input.id === actor.sub && !input.isActive) {
    throw new AppError("You cannot disable your own account.", 400, "SELF_DISABLE");
  }
  if (!input.isActive) await ensureAdminGuard();

  return withTransaction(async (session) => {
    const user = await loadUserForUpdate(input.id, session);
    if (user.isActive === input.isActive) return publicUser(user);

    if (!input.isActive && isEffectiveAdmin(user)) {
      await assertAdminRemains(input.id, session);
    }

    user.isActive = input.isActive;
    if (!input.isActive) {
      user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    }
    await user.save({ session });

    await writeAuditLog({
      userId: actor.sub,
      action: input.isActive ? "user.enable" : "user.disable",
      entityType: "User",
      entityId: input.id,
      oldData: { isActive: !input.isActive },
      newData: { isActive: input.isActive },
      ipAddress: ip,
      session,
    });

    return publicUser(user);
  });
}

export async function resetUserPassword(raw: unknown): Promise<void> {
  const actor = await requirePermission(PERMISSIONS.USERS_WRITE);
  const input = resetPasswordSchema.parse(raw);
  const ip = await clientIp();

  if (input.id === actor.sub) {
    throw new AppError(
      "Use the account page to change your own password.",
      400,
      "SELF_RESET"
    );
  }

  const passwordHash = await hashPassword(input.password);

  await withTransaction(async (session) => {
    const user = await loadUserForUpdate(input.id, session);
    user.passwordHash = passwordHash;
    user.passwordChangedAt = new Date();
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await user.save({ session });

    await writeAuditLog({
      userId: actor.sub,
      action: "user.reset_password",
      entityType: "User",
      entityId: input.id,
      ipAddress: ip,
      session,
    });
  });
}

export async function softDeleteUser(id: string): Promise<void> {
  const actor = await requirePermission(PERMISSIONS.USERS_WRITE);
  const userId = objectIdSchema.parse(id);
  const ip = await clientIp();

  if (userId === actor.sub) {
    throw new AppError("You cannot delete your own account.", 400, "SELF_DELETE");
  }
  await ensureAdminGuard();

  await withTransaction(async (session) => {
    const user = await loadUserForUpdate(userId, session);
    if (isEffectiveAdmin(user)) {
      await assertAdminRemains(userId, session);
    }
    const before = auditSnapshot(user);

    user.deletedAt = new Date();
    user.isActive = false;
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await user.save({ session });

    await writeAuditLog({
      userId: actor.sub,
      action: "user.delete",
      entityType: "User",
      entityId: userId,
      oldData: before,
      newData: { deletedAt: user.deletedAt },
      ipAddress: ip,
      session,
    });
  });
}

/**
 * Changes the signed-in user's password, signs out all of their other
 * sessions, and keeps the current one by re-issuing its cookie.
 */
export async function changeOwnPassword(raw: unknown): Promise<void> {
  const actor = await requireSession();
  const input = changeOwnPasswordSchema.parse(raw);
  const ip = await clientIp();
  const passwordHash = await hashPassword(input.newPassword);

  const newVersion = await withTransaction(async (session) => {
    const user = await User.findOne({ _id: actor.sub, deletedAt: null })
      .select("+passwordHash")
      .session(session);
    if (!user) throw new NotFoundError("User not found.");

    const valid = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError("Current password is incorrect.", 400, "BAD_PASSWORD");
    }

    user.passwordHash = passwordHash;
    user.passwordChangedAt = new Date();
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    await user.save({ session });

    await writeAuditLog({
      userId: actor.sub,
      action: "user.change_password",
      entityType: "User",
      entityId: actor.sub,
      ipAddress: ip,
      session,
    });

    return user.sessionVersion;
  });

  await setSessionCookie(await signSession({ sub: actor.sub, ver: newVersion }));
}
