import mongoose from "mongoose";
import Decimal from "decimal.js";
import { connectDb, withTransaction } from "@/lib/db/mongoose";
import { Product } from "@/models/product.model";
import { Location } from "@/models/location.model";
import { User } from "@/models/user.model";
import { InventoryTransaction } from "@/models/inventory-transaction.model";
import { ProductValuation, StockBalance } from "@/models/stock-balance.model";
import { SerialNumber } from "@/models/serial-number.model";
import { requirePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import type { SessionPayload } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { clientIp } from "@/lib/request-ip";
import { money, moneyToDecimal128, type MoneyInput } from "@/lib/money";
import type { EntryType, LocationType, MovementType } from "@/lib/inventory/constants";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  isDuplicateKeyError,
} from "@/lib/errors";
import { objectIdSchema } from "@/validations/auth";
import {
  adjustStockSchema,
  consumeStockSchema,
  movementHistorySchema,
  receiveStockSchema,
  stockOverviewSchema,
  transferStockSchema,
} from "@/validations/inventory";
import {
  canViewLocation,
  engineerNameMap,
  locationVisibilityFilter,
  visibleLocationIds,
} from "@/services/location.service";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const canSeeCosts = (session: SessionPayload) =>
  hasPermission(session.permissions, PERMISSIONS.INVENTORY_VALUATION);
const canSeeAllCustody = (session: SessionPayload) =>
  hasPermission(session.permissions, PERMISSIONS.INVENTORY_CUSTODY);

/** Exact decimal string with 2 places (valuation display). */
function amount(value: MoneyInput): string {
  return money(value).toFixed(2);
}

type MovementProduct = {
  _id: mongoose.Types.ObjectId;
  sku: string;
  name: string;
  isSerialized: boolean;
  costPrice: MoneyInput;
};

type MovementLocation = {
  _id: mongoose.Types.ObjectId;
  code: string;
  name: string;
  type: LocationType;
  engineerId: mongoose.Types.ObjectId | null;
};

async function loadProduct(productId: string, session: Session): Promise<MovementProduct> {
  const product = await Product.findOne({ _id: productId, deletedAt: null })
    .select("sku name isSerialized costPrice isActive")
    .session(session)
    .lean();
  if (!product) throw new NotFoundError("Product not found.");
  if (!product.isActive) {
    throw new AppError(`Product ${product.sku} is inactive.`, 400, "PRODUCT_INACTIVE");
  }
  return {
    _id: product._id,
    sku: product.sku,
    name: product.name,
    isSerialized: !!product.isSerialized,
    costPrice: product.costPrice as unknown as MoneyInput,
  };
}

async function loadLocation(locationId: string, session: Session): Promise<MovementLocation> {
  const location = await Location.findOne({ _id: locationId, deletedAt: null })
    .select("code name type engineerId isActive")
    .session(session)
    .lean();
  if (!location) throw new NotFoundError("Location not found.");
  if (!location.isActive) {
    throw new AppError(`Location ${location.code} is inactive.`, 400, "LOCATION_INACTIVE");
  }
  return {
    _id: location._id,
    code: location.code,
    name: location.name,
    type: location.type as LocationType,
    engineerId: (location.engineerId as mongoose.Types.ObjectId | null) ?? null,
  };
}

function assertSerials(product: MovementProduct, serials: string[], quantity: number) {
  if (product.isSerialized) {
    if (serials.length !== quantity) {
      throw new AppError(
        `${product.sku} is tracked by serial number: enter exactly ${quantity} serial number(s) (got ${serials.length}).`,
        400,
        "SERIALS_REQUIRED"
      );
    }
  } else if (serials.length > 0) {
    throw new AppError(
      `${product.sku} is not tracked by serial number; remove the serial numbers.`,
      400,
      "SERIALS_NOT_ALLOWED"
    );
  }
}

/**
 * Creates missing balance/valuation documents outside the transaction
 * (idempotent). Inside the transaction they are then only ever updated, so
 * two concurrent first movements cannot race on an insert.
 */
async function ensureStockDocuments(productId: string, locationIds: string[]) {
  await connectDb();
  const product = await Product.findById(productId).select("costPrice").lean();
  if (!product) return; // reported as "Product not found" inside the transaction
  await Promise.all([
    ...locationIds.map((locationId) =>
      StockBalance.updateOne(
        { productId, locationId },
        { $setOnInsert: { quantity: 0 } },
        { upsert: true }
      ).catch((error) => {
        if (!isDuplicateKeyError(error)) throw error;
      })
    ),
    ProductValuation.updateOne(
      { productId },
      {
        $setOnInsert: {
          quantity: 0,
          averageCost: product.costPrice ?? moneyToDecimal128("0"),
        },
      },
      { upsert: true }
    ).catch((error) => {
      if (!isDuplicateKeyError(error)) throw error;
    }),
  ]);
}

/** Removes stock; refuses (and aborts the transaction) if it would go negative. */
async function decreaseBalance(
  session: Session,
  product: MovementProduct,
  location: MovementLocation,
  quantity: number
): Promise<number> {
  const updated = await StockBalance.findOneAndUpdate(
    { productId: product._id, locationId: location._id, quantity: { $gte: quantity } },
    { $inc: { quantity: -quantity } },
    { new: true, session }
  ).lean();
  if (!updated) {
    const current = await StockBalance.findOne({ productId: product._id, locationId: location._id })
      .session(session)
      .lean();
    throw new ConflictError(
      `Insufficient stock of ${product.sku} at ${location.code}: ${current?.quantity ?? 0} available, ${quantity} requested.`
    );
  }
  return updated.quantity;
}

async function increaseBalance(
  session: Session,
  product: MovementProduct,
  location: MovementLocation,
  quantity: number
): Promise<number> {
  const updated = await StockBalance.findOneAndUpdate(
    { productId: product._id, locationId: location._id },
    { $inc: { quantity } },
    { new: true, upsert: true, session }
  ).lean();
  return updated!.quantity;
}

/**
 * Updates the company-wide quantity and moving average cost.
 * Returns the unit cost to record on the ledger entry.
 */
async function updateValuation(
  session: Session,
  product: MovementProduct,
  change: number,
  incomingUnitCost?: Decimal
): Promise<Decimal> {
  const valuation = await ProductValuation.findOne({ productId: product._id }).session(session);
  const currentQty = valuation?.quantity ?? 0;
  const currentAvg = money((valuation?.averageCost as MoneyInput | undefined) ?? product.costPrice);

  if (change > 0) {
    // Inflow: blend the incoming cost (receipts) or the current average
    // (positive adjustments) into the average.
    const unitCost =
      incomingUnitCost ?? (currentQty > 0 ? currentAvg : money(product.costPrice));
    const newQty = currentQty + change;
    const newAvg = currentAvg.times(currentQty).plus(unitCost.times(change)).dividedBy(newQty);
    await ProductValuation.updateOne(
      { productId: product._id },
      { $set: { quantity: newQty, averageCost: moneyToDecimal128(newAvg) } },
      { upsert: true, session }
    );
    return unitCost;
  }

  // Outflow: quantity drops, average unchanged.
  const result = await ProductValuation.updateOne(
    { productId: product._id, quantity: { $gte: -change } },
    { $inc: { quantity: change } },
    { session }
  );
  if (result.modifiedCount !== 1) {
    throw new ConflictError(`Company stock of ${product.sku} is insufficient.`);
  }
  return currentAvg;
}

async function currentAverageCost(session: Session, product: MovementProduct): Promise<Decimal> {
  const valuation = await ProductValuation.findOne({ productId: product._id })
    .select("averageCost quantity")
    .session(session)
    .lean();
  if (valuation && valuation.quantity > 0) return money(valuation.averageCost as MoneyInput);
  return money(product.costPrice);
}

async function createSerials(
  session: Session,
  product: MovementProduct,
  location: MovementLocation,
  serials: string[],
  movementId: mongoose.Types.ObjectId
) {
  if (serials.length === 0) return;
  const existing = await SerialNumber.find({ productId: product._id, serial: { $in: serials } })
    .select("serial")
    .session(session)
    .lean();
  if (existing.length > 0) {
    throw new ConflictError(
      `Serial number(s) already registered for ${product.sku}: ${existing.map((s) => s.serial).join(", ")}.`
    );
  }
  await SerialNumber.insertMany(
    serials.map((serial) => ({
      productId: product._id,
      serial,
      status: "IN_STOCK",
      locationId: location._id,
      lastMovementId: movementId,
    })),
    { session }
  );
}

/** Moves, consumes, or writes off serials that must currently be at `from`. */
async function moveSerials(
  session: Session,
  product: MovementProduct,
  from: MovementLocation,
  serials: string[],
  update: { locationId: mongoose.Types.ObjectId | null; status: "IN_STOCK" | "CONSUMED" | "ADJUSTED_OUT" },
  movementId: mongoose.Types.ObjectId
) {
  if (serials.length === 0) return;
  const result = await SerialNumber.updateMany(
    { productId: product._id, serial: { $in: serials }, locationId: from._id, status: "IN_STOCK" },
    { $set: { ...update, lastMovementId: movementId } },
    { session }
  );
  if (result.modifiedCount !== serials.length) {
    const found = await SerialNumber.find({
      productId: product._id,
      serial: { $in: serials },
      locationId: update.locationId,
      lastMovementId: movementId,
    })
      .select("serial")
      .session(session)
      .lean();
    const moved = new Set(found.map((s) => s.serial));
    const missing = serials.filter((serial) => !moved.has(serial));
    throw new ConflictError(
      `Serial number(s) not in stock at ${from.code}: ${missing.join(", ")}.`
    );
  }
}

type LedgerEntry = {
  entryType: EntryType;
  location: MovementLocation;
  counterpart?: MovementLocation;
  quantity: number;
  balanceAfter: number;
  unitCost: Decimal;
};

async function writeLedger(
  session: Session,
  args: {
    movementId: mongoose.Types.ObjectId;
    movementType: MovementType;
    product: MovementProduct;
    entries: LedgerEntry[];
    serials: string[];
    reason: string;
    reference: string;
    actor: SessionPayload;
  }
) {
  await InventoryTransaction.insertMany(
    args.entries.map((entry) => ({
      movementId: args.movementId,
      movementType: args.movementType,
      entryType: entry.entryType,
      productId: args.product._id,
      locationId: entry.location._id,
      counterpartLocationId: entry.counterpart?._id ?? null,
      quantity: entry.quantity,
      balanceAfter: entry.balanceAfter,
      unitCost: moneyToDecimal128(entry.unitCost),
      serialNumbers: args.serials,
      reason: args.reason,
      reference: args.reference,
      createdBy: args.actor.sub,
    })),
    { session }
  );
}

export type MovementResult = {
  movementId: string;
  movementType: MovementType;
  productId: string;
  quantity: number;
};

// ---------------------------------------------------------------------------
// Movements
// ---------------------------------------------------------------------------

/** Stock receipt / initial stock into a warehouse. Increases company stock. */
export async function receiveStock(raw: unknown): Promise<MovementResult> {
  const actor = await requirePermission(PERMISSIONS.INVENTORY_RECEIVE);
  const input = receiveStockSchema.parse(raw);
  if (input.unitCost !== undefined && !canSeeCosts(actor)) {
    throw new ForbiddenError("You are not allowed to set cost prices.");
  }
  const ip = await clientIp();
  await ensureStockDocuments(input.productId, [input.locationId]);
  const movementId = new mongoose.Types.ObjectId();

  await withTransaction(async (session) => {
    const product = await loadProduct(input.productId, session);
    const location = await loadLocation(input.locationId, session);
    if (location.type !== "WAREHOUSE") {
      throw new AppError(
        "Stock can only be received into a warehouse. Transfer it to an engineer afterwards.",
        400,
        "RECEIPT_LOCATION"
      );
    }
    assertSerials(product, input.serialNumbers, input.quantity);

    const unitCost = await updateValuation(
      session,
      product,
      input.quantity,
      money(input.unitCost ?? product.costPrice)
    );
    const balanceAfter = await increaseBalance(session, product, location, input.quantity);
    await createSerials(session, product, location, input.serialNumbers, movementId);
    await writeLedger(session, {
      movementId,
      movementType: "RECEIPT",
      product,
      entries: [{ entryType: "RECEIPT", location, quantity: input.quantity, balanceAfter, unitCost }],
      serials: input.serialNumbers,
      reason: input.reason,
      reference: input.reference,
      actor,
    });
    await writeAuditLog({
      userId: actor.sub,
      action: "inventory.receipt",
      entityType: "InventoryMovement",
      entityId: movementId.toString(),
      newData: {
        product: product.sku,
        location: location.code,
        quantity: input.quantity,
        unitCost: unitCost.toFixed(4),
        serialNumbers: input.serialNumbers,
        reference: input.reference,
      },
      ipAddress: ip,
      session,
    });
  });

  return { movementId: movementId.toString(), movementType: "RECEIPT", productId: input.productId, quantity: input.quantity };
}

/**
 * Moves stock between two locations. Writes two ledger entries (out + in) with
 * equal and opposite quantities, so the company total never changes.
 * Supported: warehouse → warehouse, warehouse → engineer, engineer → warehouse.
 */
export async function transferStock(raw: unknown): Promise<MovementResult> {
  const actor = await requirePermission(PERMISSIONS.INVENTORY_TRANSFER);
  const input = transferStockSchema.parse(raw);
  const ip = await clientIp();
  await ensureStockDocuments(input.productId, [input.fromLocationId, input.toLocationId]);
  const movementId = new mongoose.Types.ObjectId();

  await withTransaction(async (session) => {
    const product = await loadProduct(input.productId, session);
    const from = await loadLocation(input.fromLocationId, session);
    const to = await loadLocation(input.toLocationId, session);
    if (from.type === "ENGINEER" && to.type === "ENGINEER") {
      throw new AppError(
        "Engineer-to-engineer transfers are not supported. Return the stock to a warehouse first.",
        400,
        "TRANSFER_ROUTE"
      );
    }
    assertSerials(product, input.serialNumbers, input.quantity);

    const fromAfter = await decreaseBalance(session, product, from, input.quantity);
    const toAfter = await increaseBalance(session, product, to, input.quantity);
    await moveSerials(session, product, from, input.serialNumbers, { locationId: to._id, status: "IN_STOCK" }, movementId);
    const unitCost = await currentAverageCost(session, product);
    await writeLedger(session, {
      movementId,
      movementType: "TRANSFER",
      product,
      entries: [
        { entryType: "TRANSFER_OUT", location: from, counterpart: to, quantity: -input.quantity, balanceAfter: fromAfter, unitCost },
        { entryType: "TRANSFER_IN", location: to, counterpart: from, quantity: input.quantity, balanceAfter: toAfter, unitCost },
      ],
      serials: input.serialNumbers,
      reason: input.reason,
      reference: input.reference,
      actor,
    });
    await writeAuditLog({
      userId: actor.sub,
      action: "inventory.transfer",
      entityType: "InventoryMovement",
      entityId: movementId.toString(),
      newData: {
        product: product.sku,
        from: from.code,
        to: to.code,
        quantity: input.quantity,
        serialNumbers: input.serialNumbers,
      },
      ipAddress: ip,
      session,
    });
  });

  return { movementId: movementId.toString(), movementType: "TRANSFER", productId: input.productId, quantity: input.quantity };
}

/**
 * Records parts used by an engineer. Decreases company stock. Engineers may
 * only consume from their own bag unless they have inventory:custody.
 */
export async function consumeStock(raw: unknown): Promise<MovementResult> {
  const actor = await requirePermission(PERMISSIONS.INVENTORY_CONSUME);
  const input = consumeStockSchema.parse(raw);
  const ip = await clientIp();
  await ensureStockDocuments(input.productId, [input.locationId]);
  const movementId = new mongoose.Types.ObjectId();

  await withTransaction(async (session) => {
    const product = await loadProduct(input.productId, session);
    const location = await loadLocation(input.locationId, session);
    if (location.type !== "ENGINEER") {
      throw new AppError(
        "Consumption is recorded from an engineer bag. Use an adjustment for warehouse stock.",
        400,
        "CONSUMPTION_LOCATION"
      );
    }
    if (location.engineerId?.toString() !== actor.sub && !canSeeAllCustody(actor)) {
      throw new ForbiddenError("You can only record consumption from your own bag.");
    }
    assertSerials(product, input.serialNumbers, input.quantity);

    const balanceAfter = await decreaseBalance(session, product, location, input.quantity);
    const unitCost = await updateValuation(session, product, -input.quantity);
    await moveSerials(session, product, location, input.serialNumbers, { locationId: null, status: "CONSUMED" }, movementId);
    await writeLedger(session, {
      movementId,
      movementType: "CONSUMPTION",
      product,
      entries: [{ entryType: "CONSUMPTION", location, quantity: -input.quantity, balanceAfter, unitCost }],
      serials: input.serialNumbers,
      reason: input.reason,
      reference: input.reference,
      actor,
    });
    await writeAuditLog({
      userId: actor.sub,
      action: "inventory.consumption",
      entityType: "InventoryMovement",
      entityId: movementId.toString(),
      newData: {
        product: product.sku,
        location: location.code,
        quantity: input.quantity,
        serialNumbers: input.serialNumbers,
        reference: input.reference,
      },
      ipAddress: ip,
      session,
    });
  });

  return { movementId: movementId.toString(), movementType: "CONSUMPTION", productId: input.productId, quantity: input.quantity };
}

/** Corrects stock up or down at one location. A reason is mandatory. */
export async function adjustStock(raw: unknown): Promise<MovementResult> {
  const actor = await requirePermission(PERMISSIONS.INVENTORY_ADJUST);
  const input = adjustStockSchema.parse(raw);
  const ip = await clientIp();
  await ensureStockDocuments(input.productId, [input.locationId]);
  const movementId = new mongoose.Types.ObjectId();
  const increase = input.direction === "IN";

  await withTransaction(async (session) => {
    const product = await loadProduct(input.productId, session);
    const location = await loadLocation(input.locationId, session);
    assertSerials(product, input.serialNumbers, input.quantity);

    let balanceAfter: number;
    let unitCost: Decimal;
    if (increase) {
      unitCost = await updateValuation(session, product, input.quantity);
      balanceAfter = await increaseBalance(session, product, location, input.quantity);
      await createSerials(session, product, location, input.serialNumbers, movementId);
    } else {
      balanceAfter = await decreaseBalance(session, product, location, input.quantity);
      unitCost = await updateValuation(session, product, -input.quantity);
      await moveSerials(session, product, location, input.serialNumbers, { locationId: null, status: "ADJUSTED_OUT" }, movementId);
    }
    await writeLedger(session, {
      movementId,
      movementType: "ADJUSTMENT",
      product,
      entries: [
        {
          entryType: increase ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
          location,
          quantity: increase ? input.quantity : -input.quantity,
          balanceAfter,
          unitCost,
        },
      ],
      serials: input.serialNumbers,
      reason: input.reason,
      reference: input.reference,
      actor,
    });
    await writeAuditLog({
      userId: actor.sub,
      action: "inventory.adjustment",
      entityType: "InventoryMovement",
      entityId: movementId.toString(),
      newData: {
        product: product.sku,
        location: location.code,
        direction: input.direction,
        quantity: input.quantity,
        reason: input.reason,
        serialNumbers: input.serialNumbers,
      },
      ipAddress: ip,
      session,
    });
  });

  return { movementId: movementId.toString(), movementType: "ADJUSTMENT", productId: input.productId, quantity: input.quantity };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

type ProductInfo = { id: string; sku: string; name: string; unit: string; isSerialized: boolean };

async function productInfoMap(ids: Id[]): Promise<Map<string, ProductInfo>> {
  const products = await Product.find({ _id: { $in: ids } })
    .select("sku name unit isSerialized")
    .lean();
  return new Map(
    products.map((p) => [
      p._id.toString(),
      { id: p._id.toString(), sku: p.sku, name: p.name, unit: p.unit ?? "pcs", isSerialized: !!p.isSerialized },
    ])
  );
}

async function averageCostMap(productIds: Id[]): Promise<Map<string, Decimal>> {
  const rows = await ProductValuation.find({ productId: { $in: productIds } })
    .select("productId averageCost")
    .lean();
  return new Map(rows.map((row) => [row.productId.toString(), money(row.averageCost as MoneyInput)]));
}

/** Per-product stock across visible locations, with optional valuation. */
export async function getStockOverview(raw: unknown = {}) {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  const { page, pageSize, search, inStockOnly } = stockOverviewSchema.parse(raw);
  await connectDb();
  const showCosts = canSeeCosts(session);
  const allCustody = canSeeAllCustody(session);

  const visibleIds = await visibleLocationIds(session);
  const productFilter: Record<string, unknown> = { deletedAt: null };
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    productFilter.$or = [{ sku: pattern }, { name: pattern }];
  }
  if (inStockOnly) {
    productFilter._id = {
      $in: await StockBalance.distinct("productId", {
        locationId: { $in: visibleIds },
        quantity: { $gt: 0 },
      }),
    };
  }

  const [products, total] = await Promise.all([
    Product.find(productFilter)
      .select("sku name unit isSerialized isActive")
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Product.countDocuments(productFilter),
  ]);
  const productIds = products.map((p) => p._id);

  const grouped = await StockBalance.aggregate<{
    _id: { productId: mongoose.Types.ObjectId; type: LocationType };
    quantity: number;
  }>([
    { $match: { productId: { $in: productIds }, locationId: { $in: visibleIds }, quantity: { $gt: 0 } } },
    { $lookup: { from: Location.collection.name, localField: "locationId", foreignField: "_id", as: "location" } },
    { $unwind: "$location" },
    { $group: { _id: { productId: "$productId", type: "$location.type" }, quantity: { $sum: "$quantity" } } },
  ]);
  const costs = showCosts ? await averageCostMap(productIds) : new Map<string, Decimal>();

  const items = products.map((product) => {
    const id = product._id.toString();
    const qty = (type: LocationType) =>
      grouped.find((g) => g._id.productId.toString() === id && g._id.type === type)?.quantity ?? 0;
    const warehouseQty = qty("WAREHOUSE");
    const engineerQty = qty("ENGINEER");
    const totalQty = warehouseQty + engineerQty;
    const avg = costs.get(id);
    return {
      productId: id,
      sku: product.sku,
      name: product.name,
      unit: product.unit ?? "pcs",
      isActive: product.isActive,
      warehouseQty,
      /** All engineers' bags with inventory:custody; otherwise only the user's own bag. */
      engineerQty,
      totalQty,
      averageCost: showCosts && avg ? amount(avg) : null,
      value: showCosts && avg ? amount(avg.times(totalQty)) : null,
    };
  });

  return {
    items,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    showCosts,
    engineerScope: allCustody ? ("all" as const) : ("own" as const),
  };
}

/** Stock held at one location, with serial numbers for serialized products. */
export async function getLocationStock(locationId: string) {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  const id = objectIdSchema.parse(locationId);
  await connectDb();
  const location = await Location.findOne({ _id: id, deletedAt: null }).lean();
  if (!location || !canViewLocation(session, location)) throw new NotFoundError("Location not found.");
  return stockAtLocations(session, [location._id]).then((rows) => rows[0]);
}

async function stockAtLocations(session: SessionPayload, locationIds: mongoose.Types.ObjectId[]) {
  const showCosts = canSeeCosts(session);
  const [locations, balances, serials] = await Promise.all([
    Location.find({ _id: { $in: locationIds } }).lean(),
    StockBalance.find({ locationId: { $in: locationIds }, quantity: { $gt: 0 } }).lean(),
    SerialNumber.find({ locationId: { $in: locationIds }, status: "IN_STOCK" })
      .select("productId locationId serial")
      .sort({ serial: 1 })
      .lean(),
  ]);
  const productIds = [...new Set(balances.map((b) => b.productId.toString()))];
  const [products, costs, names] = await Promise.all([
    productInfoMap(productIds),
    showCosts ? averageCostMap(productIds) : Promise.resolve(new Map<string, Decimal>()),
    engineerNameMap(locations.map((l) => l.engineerId?.toString())),
  ]);

  return locationIds.map((locationId) => {
    const location = locations.find((l) => l._id.equals(locationId))!;
    const items = balances
      .filter((b) => b.locationId.equals(locationId))
      .map((balance) => {
        const productId = balance.productId.toString();
        const product = products.get(productId);
        const avg = costs.get(productId);
        return {
          productId,
          sku: product?.sku ?? "?",
          name: product?.name ?? "Unknown product",
          unit: product?.unit ?? "pcs",
          quantity: balance.quantity,
          serialNumbers: serials
            .filter((s) => s.productId.toString() === productId && s.locationId?.equals(locationId))
            .map((s) => s.serial),
          value: showCosts && avg ? amount(avg.times(balance.quantity)) : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const totalValue = showCosts
      ? amount(items.reduce((sum, item) => sum.plus(item.value ?? 0), new Decimal(0)))
      : null;
    return {
      location: {
        id: location._id.toString(),
        code: location.code,
        name: location.name,
        type: location.type as LocationType,
        isActive: location.isActive,
        engineerId: location.engineerId?.toString() ?? null,
        engineerName: location.engineerId ? (names.get(location.engineerId.toString()) ?? null) : null,
      },
      items,
      totalUnits: items.reduce((sum, item) => sum + item.quantity, 0),
      totalValue,
      showCosts,
    };
  });
}

/**
 * Engineer custody: every engineer bag (inventory:custody) or only the
 * signed-in engineer's own bag.
 */
export async function getEngineerCustody() {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  await connectDb();
  const bags = await Location.find({
    type: "ENGINEER",
    deletedAt: null,
    ...(canSeeAllCustody(session) ? {} : { engineerId: session.sub }),
  })
    .sort({ code: 1 })
    .select("_id")
    .lean();
  return {
    scope: canSeeAllCustody(session) ? ("all" as const) : ("own" as const),
    bags: bags.length ? await stockAtLocations(session, bags.map((b) => b._id)) : [],
  };
}

/** Stock of one product per visible location. */
export async function getProductStock(productId: string) {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  const id = objectIdSchema.parse(productId);
  await connectDb();
  const product = await Product.findOne({ _id: id, deletedAt: null })
    .select("sku name unit isSerialized")
    .lean();
  if (!product) throw new NotFoundError("Product not found.");
  const showCosts = canSeeCosts(session);
  const visibleIds = await visibleLocationIds(session);
  const [balances, valuation] = await Promise.all([
    StockBalance.find({ productId: id, locationId: { $in: visibleIds }, quantity: { $gt: 0 } }).lean(),
    showCosts ? ProductValuation.findOne({ productId: id }).lean() : Promise.resolve(null),
  ]);
  const locations = await Location.find({ _id: { $in: balances.map((b) => b.locationId) } })
    .select("code name type")
    .lean();
  return {
    product: {
      id: product._id.toString(),
      sku: product.sku,
      name: product.name,
      unit: product.unit ?? "pcs",
      isSerialized: !!product.isSerialized,
    },
    locations: balances
      .map((balance) => {
        const location = locations.find((l) => l._id.equals(balance.locationId));
        return {
          locationId: balance.locationId.toString(),
          code: location?.code ?? "?",
          name: location?.name ?? "",
          type: (location?.type ?? "WAREHOUSE") as LocationType,
          quantity: balance.quantity,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code)),
    totalQty: balances.reduce((sum, b) => sum + b.quantity, 0),
    averageCost: showCosts && valuation ? amount(valuation.averageCost as MoneyInput) : null,
    showCosts,
  };
}

/** Ledger entries (newest first), limited to locations the user may see. */
export async function getMovementHistory(raw: unknown = {}) {
  const session = await requirePermission(PERMISSIONS.INVENTORY_HISTORY);
  const { page, pageSize, productId, locationId } = movementHistorySchema.parse(raw);
  await connectDb();
  const showCosts = canSeeCosts(session);

  const filter: Record<string, unknown> = {};
  if (productId) filter.productId = productId;
  if (!canSeeAllCustody(session)) {
    filter.locationId = { $in: await visibleLocationIds(session) };
  }
  if (locationId) {
    const location = await Location.findById(locationId).lean();
    if (!location || !canViewLocation(session, location)) throw new NotFoundError("Location not found.");
    filter.locationId = locationId;
  }

  const [entries, total] = await Promise.all([
    InventoryTransaction.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    InventoryTransaction.countDocuments(filter),
  ]);

  const locationIds = new Set<string>();
  for (const entry of entries) {
    locationIds.add(entry.locationId.toString());
    if (entry.counterpartLocationId) locationIds.add(entry.counterpartLocationId.toString());
  }
  const [locations, users, products] = await Promise.all([
    Location.find({ _id: { $in: [...locationIds] } }).select("code type engineerId").lean(),
    User.find({ _id: { $in: entries.map((e) => e.createdBy) } }).select("name").lean(),
    productInfoMap(entries.map((e) => e.productId)),
  ]);
  const locationLabel = (id: { toString(): string } | null | undefined) => {
    if (!id) return null;
    const location = locations.find((l) => l._id.toString() === id.toString());
    if (!location) return "?";
    // Hide which other engineer was the counterpart if not allowed to see bags.
    return canViewLocation(session, location) ? location.code : "Engineer bag";
  };

  return {
    items: entries.map((entry) => ({
      id: entry._id.toString(),
      movementId: entry.movementId.toString(),
      movementType: entry.movementType as MovementType,
      entryType: entry.entryType as EntryType,
      createdAt: entry.createdAt,
      productId: entry.productId.toString(),
      sku: products.get(entry.productId.toString())?.sku ?? "?",
      productName: products.get(entry.productId.toString())?.name ?? "",
      location: locationLabel(entry.locationId),
      counterpart: locationLabel(entry.counterpartLocationId),
      quantity: entry.quantity,
      balanceAfter: entry.balanceAfter,
      unitCost: showCosts ? amount(entry.unitCost as unknown as MoneyInput) : null,
      serialNumbers: entry.serialNumbers ?? [],
      reason: entry.reason ?? "",
      reference: entry.reference ?? "",
      user: users.find((u) => u._id.equals(entry.createdBy))?.name ?? "Unknown user",
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    showCosts,
  };
}

/** Options for the movement forms: active products and visible active locations. */
export async function getMovementFormOptions() {
  const session = await requirePermission(PERMISSIONS.INVENTORY_READ);
  await connectDb();
  const [products, locations] = await Promise.all([
    Product.find({ deletedAt: null, isActive: true })
      .select("sku name isSerialized")
      .sort({ name: 1 })
      .lean(),
    Location.find({ deletedAt: null, isActive: true, ...locationVisibilityFilter(session) })
      .select("code name type engineerId")
      .sort({ type: -1, code: 1 })
      .lean(),
  ]);
  return {
    products: products.map((p) => ({
      id: p._id.toString(),
      label: `${p.sku} · ${p.name}`,
      isSerialized: !!p.isSerialized,
    })),
    locations: locations.map((l) => ({
      id: l._id.toString(),
      label: `${l.code} · ${l.name}`,
      type: l.type as LocationType,
      isOwnBag: l.type === "ENGINEER" && l.engineerId?.toString() === session.sub,
    })),
    canSetCost: canSeeCosts(session),
  };
}

/** Dashboard figures, each shown only to users allowed to see it. */
export async function getInventorySummary() {
  const session = await requirePermission(PERMISSIONS.DASHBOARD_READ);
  await connectDb();
  const perms = session.permissions;
  const showCosts = hasPermission(perms, PERMISSIONS.INVENTORY_VALUATION);
  const canRead = hasPermission(perms, PERMISSIONS.INVENTORY_READ);

  let inventoryValue: string | null = null;
  let companyUnits: number | null = null;
  if (showCosts && canRead) {
    const valuations = await ProductValuation.find({ quantity: { $gt: 0 } }).lean();
    inventoryValue = amount(
      valuations.reduce(
        (sum, v) => sum.plus(money(v.averageCost as MoneyInput).times(v.quantity)),
        new Decimal(0)
      )
    );
    companyUnits = valuations.reduce((sum, v) => sum + v.quantity, 0);
  }

  let custody: { scope: "all" | "own"; units: number; engineers: number; value: string | null } | null = null;
  if (canRead) {
    const all = canSeeAllCustody(session);
    const bags = await Location.find({
      type: "ENGINEER",
      deletedAt: null,
      ...(all ? {} : { engineerId: session.sub }),
    })
      .select("_id")
      .lean();
    if (all || bags.length > 0) {
      const balances = await StockBalance.find({
        locationId: { $in: bags.map((b) => b._id) },
        quantity: { $gt: 0 },
      }).lean();
      let value: string | null = null;
      if (showCosts) {
        const costs = await averageCostMap(balances.map((b) => b.productId));
        value = amount(
          balances.reduce(
            (sum, b) => sum.plus((costs.get(b.productId.toString()) ?? new Decimal(0)).times(b.quantity)),
            new Decimal(0)
          )
        );
      }
      custody = {
        scope: all ? "all" : "own",
        units: balances.reduce((sum, b) => sum + b.quantity, 0),
        engineers: new Set(balances.map((b) => b.locationId.toString())).size,
        value,
      };
    }
  }

  return { inventoryValue, companyUnits, custody };
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export type ReconciliationIssue = {
  kind: "BALANCE" | "COMPANY_TOTAL" | "SERIALS";
  productId: string;
  sku: string;
  locationId: string | null;
  location: string | null;
  ledger: number;
  stored: number;
};

/**
 * Recomputes stock from the ledger and compares it with the cached balances,
 * the company totals, and the in-stock serial numbers. Read-only: it reports
 * discrepancies and never changes data.
 */
export async function reconcileInventory() {
  await requirePermission(PERMISSIONS.INVENTORY_ADJUST);
  await connectDb();

  const [ledger, balances, valuations, serials] = await Promise.all([
    InventoryTransaction.aggregate<{ _id: { p: mongoose.Types.ObjectId; l: mongoose.Types.ObjectId }; qty: number }>([
      { $group: { _id: { p: "$productId", l: "$locationId" }, qty: { $sum: "$quantity" } } },
    ]),
    StockBalance.find({}).lean(),
    ProductValuation.find({}).lean(),
    SerialNumber.aggregate<{ _id: { p: mongoose.Types.ObjectId; l: mongoose.Types.ObjectId }; qty: number }>([
      { $match: { status: "IN_STOCK" } },
      { $group: { _id: { p: "$productId", l: "$locationId" }, qty: { $sum: 1 } } },
    ]),
  ]);

  const key = (p: { toString(): string }, l: { toString(): string }) => `${p.toString()}|${l.toString()}`;
  const ledgerByPair = new Map(ledger.map((row) => [key(row._id.p, row._id.l), row.qty]));
  const balanceByPair = new Map(balances.map((row) => [key(row.productId, row.locationId), row.quantity]));
  const issues: Omit<ReconciliationIssue, "sku" | "location">[] = [];

  for (const pair of new Set([...ledgerByPair.keys(), ...balanceByPair.keys()])) {
    const ledgerQty = ledgerByPair.get(pair) ?? 0;
    const storedQty = balanceByPair.get(pair) ?? 0;
    if (ledgerQty !== storedQty) {
      const [productId, locationId] = pair.split("|");
      issues.push({ kind: "BALANCE", productId, locationId, ledger: ledgerQty, stored: storedQty });
    }
  }

  const ledgerByProduct = new Map<string, number>();
  for (const row of ledger) {
    const id = row._id.p.toString();
    ledgerByProduct.set(id, (ledgerByProduct.get(id) ?? 0) + row.qty);
  }
  const valuationByProduct = new Map(valuations.map((v) => [v.productId.toString(), v.quantity]));
  for (const productId of new Set([...ledgerByProduct.keys(), ...valuationByProduct.keys()])) {
    const ledgerQty = ledgerByProduct.get(productId) ?? 0;
    const storedQty = valuationByProduct.get(productId) ?? 0;
    if (ledgerQty !== storedQty) {
      issues.push({ kind: "COMPANY_TOTAL", productId, locationId: null, ledger: ledgerQty, stored: storedQty });
    }
  }

  const serializedIds = new Set(
    (await Product.find({ isSerialized: true }).select("_id").lean()).map((p) => p._id.toString())
  );
  const serialByPair = new Map(serials.map((row) => [key(row._id.p, row._id.l), row.qty]));
  for (const [pair, ledgerQty] of ledgerByPair) {
    const [productId, locationId] = pair.split("|");
    if (!serializedIds.has(productId)) continue;
    const inStock = serialByPair.get(pair) ?? 0;
    if (inStock !== ledgerQty) {
      issues.push({ kind: "SERIALS", productId, locationId, ledger: ledgerQty, stored: inStock });
    }
  }

  const [products, locations] = await Promise.all([
    productInfoMap(issues.map((i) => i.productId)),
    Location.find({ _id: { $in: issues.flatMap((i) => (i.locationId ? [i.locationId] : [])) } })
      .select("code")
      .lean(),
  ]);

  return {
    checkedAt: new Date(),
    pairsChecked: new Set([...ledgerByPair.keys(), ...balanceByPair.keys()]).size,
    productsChecked: new Set([...ledgerByProduct.keys(), ...valuationByProduct.keys()]).size,
    issues: issues.map<ReconciliationIssue>((issue) => ({
      ...issue,
      sku: products.get(issue.productId)?.sku ?? "?",
      location: issue.locationId
        ? (locations.find((l) => l._id.toString() === issue.locationId)?.code ?? "?")
        : null,
    })),
  };
}
