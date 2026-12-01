import type mongoose from "mongoose";
import { connectDb, withTransaction } from "@/lib/db/mongoose";
import { Location } from "@/models/location.model";
import { User } from "@/models/user.model";
import { StockBalance } from "@/models/stock-balance.model";
import { InventoryTransaction } from "@/models/inventory-transaction.model";
import { requirePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import type { SessionPayload } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { clientIp } from "@/lib/request-ip";
import type { LocationType } from "@/lib/inventory/constants";
import {
  AppError,
  ConflictError,
  NotFoundError,
  isDuplicateKeyError,
} from "@/lib/errors";
import { objectIdSchema } from "@/validations/auth";
import {
  createLocationSchema,
  setLocationActiveSchema,
  updateLocationSchema,
} from "@/validations/inventory";

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

/**
 * Warehouses are visible to anyone with inventory:read. Engineer bags are
 * visible to their engineer, and to users with inventory:custody.
 */
export function locationVisibilityFilter(session: SessionPayload): Record<string, unknown> {
  if (hasPermission(session.permissions, PERMISSIONS.INVENTORY_CUSTODY)) return {};
  return {
    $or: [{ type: "WAREHOUSE" }, { type: "ENGINEER", engineerId: session.sub }],
  };
}

export function canViewLocation(
  session: SessionPayload,
  location: { type: string; engineerId?: { toString(): string } | null }
): boolean {
  if (location.type === "WAREHOUSE") return true;
  if (hasPermission(session.permissions, PERMISSIONS.INVENTORY_CUSTODY)) return true;
  return location.engineerId?.toString() === session.sub;
}

/** Ids of all non-deleted locations the user may see (active or not). */
export async function visibleLocationIds(
  session: SessionPayload
): Promise<mongoose.Types.ObjectId[]> {
  const rows = await Location.find({ deletedAt: null, ...locationVisibilityFilter(session) })
    .select("_id")
    .lean();
  return rows.map((row) => row._id);
}

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

type LocationLike = {
  _id: { toString(): string };
  code: string;
  name: string;
  type: string;
  engineerId?: { toString(): string } | null;
  notes?: string | null;
  isActive: boolean;
  createdAt?: Date;
};

export type LocationDto = ReturnType<typeof toLocationDto>;

export function toLocationDto(location: LocationLike, engineerNames: Map<string, string>) {
  const engineerId = location.engineerId ? location.engineerId.toString() : null;
  return {
    id: location._id.toString(),
    code: location.code,
    name: location.name,
    type: location.type as LocationType,
    engineerId,
    engineerName: engineerId ? (engineerNames.get(engineerId) ?? "Unknown user") : null,
    notes: location.notes ?? "",
    isActive: location.isActive,
    label: `${location.code} · ${location.name}`,
  };
}

export async function engineerNameMap(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map<string, string>();
  const users = await User.find({ _id: { $in: unique } }).select("name").lean();
  return new Map(users.map((user) => [user._id.toString(), user.name]));
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function listLocations(
  options: { type?: LocationType; includeInactive?: boolean } = {}
): Promise<LocationDto[]> {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  await connectDb();
  const filter: Record<string, unknown> = {
    deletedAt: null,
    ...locationVisibilityFilter(session),
  };
  if (options.type) filter.type = options.type;
  if (!options.includeInactive) filter.isActive = true;

  const locations = await Location.find(filter).sort({ type: -1, code: 1 }).lean();
  const names = await engineerNameMap(locations.map((l) => l.engineerId?.toString()));
  return locations.map((location) => toLocationDto(location as unknown as LocationLike, names));
}

export async function getLocation(id: string): Promise<LocationDto> {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  const locationId = objectIdSchema.parse(id);
  await connectDb();
  const location = await Location.findOne({ _id: locationId, deletedAt: null }).lean();
  // An invisible bag is reported as missing so its existence is not leaked.
  if (!location || !canViewLocation(session, location)) {
    throw new NotFoundError("Location not found.");
  }
  const names = await engineerNameMap([location.engineerId?.toString()]);
  return toLocationDto(location as unknown as LocationLike, names);
}

/** Active engineers who do not have a bag yet (for the create form). */
export async function listEngineersWithoutBag() {
  await requirePermission(PERMISSIONS.LOCATIONS_WRITE);
  await connectDb();
  const withBag = await Location.distinct("engineerId", {
    type: "ENGINEER",
    deletedAt: null,
  });
  const engineers = await User.find({
    role: "ENGINEER",
    isActive: true,
    deletedAt: null,
    _id: { $nin: withBag },
  })
    .select("name email")
    .sort({ name: 1 })
    .lean();
  return engineers.map((user) => ({
    id: user._id.toString(),
    name: user.name,
    email: user.email,
  }));
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

async function hasStock(locationId: string, session?: mongoose.ClientSession) {
  const query = StockBalance.exists({ locationId, quantity: { $gt: 0 } });
  if (session) query.session(session);
  return !!(await query);
}

export async function createLocation(raw: unknown): Promise<LocationDto> {
  const actor = await requirePermission(PERMISSIONS.LOCATIONS_WRITE);
  const input = createLocationSchema.parse(raw);
  const ip = await clientIp();

  try {
    const created = await withTransaction(async (session) => {
      const existing = await Location.findOne({ code: input.code, deletedAt: null })
        .select("_id")
        .session(session);
      if (existing) throw new ConflictError("A location with this code already exists.");

      if (input.type === "ENGINEER") {
        const engineer = await User.findOne({ _id: input.engineerId, deletedAt: null })
          .select("role isActive")
          .session(session)
          .lean();
        if (!engineer) throw new NotFoundError("Engineer not found.");
        if (engineer.role !== "ENGINEER") {
          throw new AppError("The selected user is not an engineer.", 400, "NOT_ENGINEER");
        }
        if (!engineer.isActive) {
          throw new AppError("The selected engineer is disabled.", 400, "ENGINEER_DISABLED");
        }
        const bag = await Location.findOne({
          type: "ENGINEER",
          engineerId: input.engineerId,
          deletedAt: null,
        })
          .select("_id")
          .session(session);
        if (bag) throw new ConflictError("This engineer already has a bag.");
      }

      const [location] = await Location.create(
        [
          {
            code: input.code,
            name: input.name,
            type: input.type,
            engineerId: input.type === "ENGINEER" ? input.engineerId : null,
            notes: input.notes,
            createdBy: actor.sub,
          },
        ],
        { session }
      );
      await writeAuditLog({
        userId: actor.sub,
        action: "location.create",
        entityType: "Location",
        entityId: location._id.toString(),
        newData: {
          code: location.code,
          name: location.name,
          type: location.type,
          engineerId: input.engineerId ?? null,
        },
        ipAddress: ip,
        session,
      });
      return location;
    });
    const names = await engineerNameMap([created.engineerId?.toString()]);
    return toLocationDto(created as unknown as LocationLike, names);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ConflictError("A location with this code already exists, or the engineer already has a bag.");
    }
    throw error;
  }
}

export async function updateLocation(raw: unknown): Promise<LocationDto> {
  const actor = await requirePermission(PERMISSIONS.LOCATIONS_WRITE);
  const input = updateLocationSchema.parse(raw);
  const ip = await clientIp();

  const updated = await withTransaction(async (session) => {
    const location = await Location.findOne({ _id: input.id, deletedAt: null }).session(session);
    if (!location) throw new NotFoundError("Location not found.");
    const before = { name: location.name, notes: location.notes };
    location.name = input.name;
    location.notes = input.notes;
    await location.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: "location.update",
      entityType: "Location",
      entityId: input.id,
      oldData: before,
      newData: { name: location.name, notes: location.notes },
      ipAddress: ip,
      session,
    });
    return location;
  });
  const names = await engineerNameMap([updated.engineerId?.toString()]);
  return toLocationDto(updated as unknown as LocationLike, names);
}

/**
 * Deactivated locations cannot send or receive stock. A location must be
 * empty before it can be deactivated, so no stock is hidden in it.
 */
export async function setLocationActive(raw: unknown): Promise<LocationDto> {
  const actor = await requirePermission(PERMISSIONS.LOCATIONS_WRITE);
  const input = setLocationActiveSchema.parse(raw);
  const ip = await clientIp();

  const updated = await withTransaction(async (session) => {
    const location = await Location.findOne({ _id: input.id, deletedAt: null }).session(session);
    if (!location) throw new NotFoundError("Location not found.");
    if (location.isActive === input.isActive) return location;
    if (!input.isActive && (await hasStock(input.id, session))) {
      throw new ConflictError(
        "This location still holds stock. Transfer or adjust it to zero before deactivating."
      );
    }
    location.isActive = input.isActive;
    await location.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: input.isActive ? "location.activate" : "location.deactivate",
      entityType: "Location",
      entityId: input.id,
      oldData: { isActive: !input.isActive },
      newData: { isActive: input.isActive },
      ipAddress: ip,
      session,
    });
    return location;
  });
  const names = await engineerNameMap([updated.engineerId?.toString()]);
  return toLocationDto(updated as unknown as LocationLike, names);
}

/**
 * Only a location that never held stock can be deleted (soft delete). Once it
 * has ledger history it must be kept so the history stays complete.
 */
export async function deleteLocation(id: string): Promise<void> {
  const actor = await requirePermission(PERMISSIONS.LOCATIONS_WRITE);
  const locationId = objectIdSchema.parse(id);
  const ip = await clientIp();

  await withTransaction(async (session) => {
    const location = await Location.findOne({ _id: locationId, deletedAt: null }).session(session);
    if (!location) throw new NotFoundError("Location not found.");
    const [stock, history] = await Promise.all([
      hasStock(locationId, session),
      InventoryTransaction.exists({ locationId }).session(session),
    ]);
    if (stock || history) {
      throw new ConflictError(
        "This location has inventory or movement history and cannot be deleted. Deactivate it instead."
      );
    }
    location.deletedAt = new Date();
    location.isActive = false;
    await location.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: "location.delete",
      entityType: "Location",
      entityId: locationId,
      oldData: { code: location.code, name: location.name, type: location.type },
      ipAddress: ip,
      session,
    });
  });
}
