import { beforeEach } from "vitest";
import { Product } from "@/models/product.model";
import { ProductCategory } from "@/models/product-category.model";
import { Location } from "@/models/location.model";
import { InventoryTransaction } from "@/models/inventory-transaction.model";
import { ProductValuation, StockBalance } from "@/models/stock-balance.model";
import { SerialNumber } from "@/models/serial-number.model";
import { moneyToDecimal128 } from "@/lib/money";
import type { UserRole } from "@/lib/auth/permissions";
import { createTestUser, signInAs } from "./db";

/**
 * Clears catalog and inventory collections before each test. The ledger is
 * immutable through Mongoose, so it is cleared through the raw driver; this
 * is the only place that bypasses the immutability guard.
 */
export function clearInventoryBeforeEach(): void {
  beforeEach(async () => {
    await Promise.all([
      Product.deleteMany({}),
      ProductCategory.deleteMany({}),
      Location.deleteMany({}),
      StockBalance.deleteMany({}),
      ProductValuation.deleteMany({}),
      SerialNumber.deleteMany({}),
      InventoryTransaction.collection.deleteMany({}),
    ]);
  });
}

export async function signInWithRole(
  role: UserRole,
  options: { extraPermissions?: string[]; deniedPermissions?: string[] } = {}
) {
  const user = await createTestUser({ role, ...options });
  await signInAs(user);
  return user;
}

let counter = 0;

export async function makeProduct(
  overrides: Partial<{ sku: string; name: string; isSerialized: boolean; costPrice: string; isActive: boolean }> = {}
) {
  counter += 1;
  const category = await ProductCategory.findOneAndUpdate(
    { slug: "test-category" },
    { $setOnInsert: { name: "Test", slug: "test-category" } },
    { upsert: true, new: true }
  );
  return Product.create({
    sku: overrides.sku ?? `SKU-${counter}`,
    name: overrides.name ?? `Product ${counter}`,
    type: overrides.isSerialized ? "DEVICE" : "SPARE_PART",
    categoryId: category!._id,
    listPrice: moneyToDecimal128("100"),
    costPrice: moneyToDecimal128(overrides.costPrice ?? "10"),
    isSerialized: overrides.isSerialized ?? false,
    isActive: overrides.isActive ?? true,
  });
}

export async function makeWarehouse(code = `WH-${++counter}`, overrides: Partial<{ isActive: boolean }> = {}) {
  return Location.create({ code, name: `Warehouse ${code}`, type: "WAREHOUSE", ...overrides });
}

export async function makeEngineerBag(code = `ENG-${++counter}`) {
  const engineer = await createTestUser({ role: "ENGINEER", name: `Engineer ${code}` });
  const bag = await Location.create({ code, name: `Bag ${code}`, type: "ENGINEER", engineerId: engineer._id });
  return { engineer, bag };
}

export async function balanceOf(product: { _id: unknown }, location: { _id: unknown }) {
  const row = await StockBalance.findOne({ productId: product._id, locationId: location._id }).lean();
  return row?.quantity ?? 0;
}

/** Company total = sum of all balances for the product. */
export async function companyTotal(product: { _id: unknown }) {
  const rows = await StockBalance.find({ productId: product._id }).lean();
  return rows.reduce((sum, row) => sum + row.quantity, 0);
}
