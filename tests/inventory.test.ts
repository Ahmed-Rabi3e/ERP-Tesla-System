import { beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import {
  adjustStock,
  consumeStock,
  getEngineerCustody,
  getInventorySummary,
  getLocationStock,
  getMovementHistory,
  getStockOverview,
  receiveStock,
  reconcileInventory,
  transferStock,
} from "@/services/inventory.service";
import { getProduct } from "@/services/product.service";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { InventoryTransaction } from "@/models/inventory-transaction.model";
import { ProductValuation, StockBalance } from "@/models/stock-balance.model";
import { SerialNumber } from "@/models/serial-number.model";
import { AuditLog } from "@/models/audit-log.model";
import { signSession } from "@/lib/auth/session";
import { setupTestDatabase, signInAs } from "./setup/db";
import { withCookies } from "./setup/next-mocks";
import {
  balanceOf,
  clearInventoryBeforeEach,
  companyTotal,
  makeEngineerBag,
  makeProduct,
  makeWarehouse,
  signInWithRole,
} from "./setup/inventory";

setupTestDatabase();
clearInventoryBeforeEach();

const id = (doc: { _id: { toString(): string } }) => doc._id.toString();

async function ledger(product: { _id: unknown }) {
  return InventoryTransaction.find({ productId: product._id }).sort({ createdAt: 1, _id: 1 }).lean();
}

describe("the sensor example from the business rules", () => {
  it("transfer changes location only; consumption decreases company stock", async () => {
    await signInWithRole("ADMIN");
    const sensor = await makeProduct({ sku: "SENSOR" });
    const warehouse = await makeWarehouse("WH-MAIN");
    const { bag: ahmed } = await makeEngineerBag("ENG-AHMED");

    // Warehouse 10, Ahmed 3 → company 13
    await receiveStock({ productId: id(sensor), locationId: id(warehouse), quantity: 13 });
    await transferStock({ productId: id(sensor), fromLocationId: id(warehouse), toLocationId: id(ahmed), quantity: 3 });
    expect([await balanceOf(sensor, warehouse), await balanceOf(sensor, ahmed), await companyTotal(sensor)]).toEqual([10, 3, 13]);

    // Transfer 2 to Ahmed → 8 / 5 / 13
    await transferStock({ productId: id(sensor), fromLocationId: id(warehouse), toLocationId: id(ahmed), quantity: 2 });
    expect([await balanceOf(sensor, warehouse), await balanceOf(sensor, ahmed), await companyTotal(sensor)]).toEqual([8, 5, 13]);

    // Ahmed consumes 1 → 8 / 4 / 12
    await consumeStock({ productId: id(sensor), locationId: id(ahmed), quantity: 1, reference: "JOB-1" });
    expect([await balanceOf(sensor, warehouse), await balanceOf(sensor, ahmed), await companyTotal(sensor)]).toEqual([8, 4, 12]);

    // Ledger is the source of truth: its sum equals the company total.
    const entries = await ledger(sensor);
    expect(entries.reduce((sum, e) => sum + e.quantity, 0)).toBe(12);
    expect((await ProductValuation.findOne({ productId: sensor._id }).lean())?.quantity).toBe(12);
  });
});

describe("movements", () => {
  let product: Awaited<ReturnType<typeof makeProduct>>;
  let wh1: Awaited<ReturnType<typeof makeWarehouse>>;
  let wh2: Awaited<ReturnType<typeof makeWarehouse>>;
  let bag: Awaited<ReturnType<typeof makeEngineerBag>>;

  beforeEach(async () => {
    await signInWithRole("ADMIN");
    product = await makeProduct({ sku: "PART-1", costPrice: "10" });
    wh1 = await makeWarehouse("WH-1");
    wh2 = await makeWarehouse("WH-2");
    bag = await makeEngineerBag("ENG-1");
  });

  it("stock receipt: increases stock and records user, time, reference, and cost", async () => {
    const admin = await signInWithRole("ADMIN");
    const result = await receiveStock({
      productId: id(product), locationId: id(wh1), quantity: 5, unitCost: "12.50", reference: "DN-001",
    });
    expect(await balanceOf(product, wh1)).toBe(5);
    const [entry] = await ledger(product);
    expect(entry).toMatchObject({
      movementType: "RECEIPT", entryType: "RECEIPT", quantity: 5, balanceAfter: 5, reference: "DN-001",
    });
    expect(entry.movementId.toString()).toBe(result.movementId);
    expect(entry.createdBy.toString()).toBe(id(admin));
    expect(entry.createdAt).toBeInstanceOf(Date);
    expect(entry.unitCost.toString()).toBe("12.5000");
    expect(await AuditLog.countDocuments({ action: "inventory.receipt" })).toBe(1);
  });

  it("receipts go into warehouses only", async () => {
    await expect(
      receiveStock({ productId: id(product), locationId: id(bag.bag), quantity: 1 })
    ).rejects.toThrow("Stock can only be received into a warehouse");
  });

  it("warehouse → warehouse transfer: two linked entries, company total unchanged", async () => {
    await receiveStock({ productId: id(product), locationId: id(wh1), quantity: 10 });
    const result = await transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(wh2), quantity: 4 });
    expect([await balanceOf(product, wh1), await balanceOf(product, wh2), await companyTotal(product)]).toEqual([6, 4, 10]);

    const legs = await InventoryTransaction.find({ movementId: result.movementId }).lean();
    expect(legs).toHaveLength(2);
    const out = legs.find((l) => l.entryType === "TRANSFER_OUT")!;
    const inn = legs.find((l) => l.entryType === "TRANSFER_IN")!;
    expect(out).toMatchObject({ quantity: -4, balanceAfter: 6 });
    expect(inn).toMatchObject({ quantity: 4, balanceAfter: 4 });
    expect(out.locationId.toString()).toBe(id(wh1));
    expect(out.counterpartLocationId?.toString()).toBe(id(wh2));
    expect(inn.counterpartLocationId?.toString()).toBe(id(wh1));
    expect(out.quantity + inn.quantity).toBe(0);
  });

  it("warehouse → engineer and engineer → warehouse (return) keep the company total", async () => {
    await receiveStock({ productId: id(product), locationId: id(wh1), quantity: 10 });
    await transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(bag.bag), quantity: 6 });
    expect([await balanceOf(product, wh1), await balanceOf(product, bag.bag), await companyTotal(product)]).toEqual([4, 6, 10]);

    await transferStock({ productId: id(product), fromLocationId: id(bag.bag), toLocationId: id(wh2), quantity: 2, reason: "Unused parts returned" });
    expect([await balanceOf(product, bag.bag), await balanceOf(product, wh2), await companyTotal(product)]).toEqual([4, 2, 10]);
  });

  it("engineer → engineer transfers are refused", async () => {
    const other = await makeEngineerBag("ENG-2");
    await receiveStock({ productId: id(product), locationId: id(wh1), quantity: 2 });
    await transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(bag.bag), quantity: 2 });
    await expect(
      transferStock({ productId: id(product), fromLocationId: id(bag.bag), toLocationId: id(other.bag), quantity: 1 })
    ).rejects.toThrow("Engineer-to-engineer transfers are not supported");
  });

  it("engineer consumption decreases company stock; only from engineer bags", async () => {
    await receiveStock({ productId: id(product), locationId: id(wh1), quantity: 5 });
    await transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(bag.bag), quantity: 3 });
    await consumeStock({ productId: id(product), locationId: id(bag.bag), quantity: 2, reference: "SO-17", reason: "Replaced sensor" });
    expect([await balanceOf(product, bag.bag), await companyTotal(product)]).toEqual([1, 3]);
    const consumption = (await ledger(product)).find((e) => e.entryType === "CONSUMPTION");
    expect(consumption).toMatchObject({ quantity: -2, reference: "SO-17", reason: "Replaced sensor" });

    await expect(
      consumeStock({ productId: id(product), locationId: id(wh1), quantity: 1 })
    ).rejects.toThrow("Consumption is recorded from an engineer bag");
  });

  it("adjustments require a reason and move stock both ways", async () => {
    await expect(
      adjustStock({ productId: id(product), locationId: id(wh1), quantity: 1, direction: "IN", reason: "" })
    ).rejects.toThrow("A reason of at least 5 characters is required");

    await adjustStock({ productId: id(product), locationId: id(wh1), quantity: 7, direction: "IN", reason: "Stock count found extra" });
    await adjustStock({ productId: id(product), locationId: id(wh1), quantity: 2, direction: "OUT", reason: "Damaged in storage" });
    expect(await balanceOf(product, wh1)).toBe(5);
    const entries = await ledger(product);
    expect(entries.map((e) => [e.entryType, e.quantity, e.reason])).toEqual([
      ["ADJUSTMENT_IN", 7, "Stock count found extra"],
      ["ADJUSTMENT_OUT", -2, "Damaged in storage"],
    ]);
  });

  it("insufficient stock is refused and nothing changes", async () => {
    await receiveStock({ productId: id(product), locationId: id(wh1), quantity: 3 });
    await expect(
      transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(wh2), quantity: 4 })
    ).rejects.toThrow("Insufficient stock of PART-1 at WH-1: 3 available, 4 requested.");
    await expect(
      adjustStock({ productId: id(product), locationId: id(wh2), quantity: 1, direction: "OUT", reason: "Should fail" })
    ).rejects.toThrow(ConflictError);
    await expect(
      consumeStock({ productId: id(product), locationId: id(bag.bag), quantity: 1 })
    ).rejects.toThrow("Insufficient stock");
    expect([await balanceOf(product, wh1), await balanceOf(product, wh2)]).toEqual([3, 0]);
    expect(await InventoryTransaction.countDocuments({})).toBe(1);
  });

  it("validates product and location references and quantities", async () => {
    await expect(receiveStock({ productId: "0".repeat(24), locationId: id(wh1), quantity: 1 })).rejects.toThrow("Product not found.");
    await expect(receiveStock({ productId: id(product), locationId: "0".repeat(24), quantity: 1 })).rejects.toThrow("Location not found.");
    const inactive = await makeProduct({ isActive: false });
    await expect(receiveStock({ productId: id(inactive), locationId: id(wh1), quantity: 1 })).rejects.toThrow("is inactive");
    for (const quantity of [0, -1, 1.5, "abc", 100_001]) {
      await expect(receiveStock({ productId: id(product), locationId: id(wh1), quantity })).rejects.toThrow();
    }
    await expect(
      transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(wh1), quantity: 1 })
    ).rejects.toThrow("Source and destination must be different.");
  });
});

describe("atomicity and concurrency", () => {
  it("concurrent transfers never oversell: exactly the available stock is moved", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const source = await makeWarehouse("WH-SRC");
    const destinations = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => makeWarehouse(`WH-D${n}`)));
    await receiveStock({ productId: id(product), locationId: id(source), quantity: 10 });

    // Six concurrent transfers of 3 units each, but only 10 units exist.
    const results = await Promise.allSettled(
      destinations.map((destination) =>
        transferStock({ productId: id(product), fromLocationId: id(source), toLocationId: id(destination), quantity: 3 })
      )
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(succeeded).toBe(3);
    for (const failure of failed) expect(failure.reason).toBeInstanceOf(ConflictError);

    expect(await balanceOf(product, source)).toBe(1);
    expect(await companyTotal(product)).toBe(10);
    expect(await InventoryTransaction.countDocuments({ movementType: "TRANSFER" })).toBe(6); // 3 × 2 legs
    expect((await reconcileInventory()).issues).toEqual([]);
  });

  it("concurrent receipts and consumption keep balances and valuation consistent", async () => {
    const admin = await signInWithRole("ADMIN");
    const product = await makeProduct({ costPrice: "10" });
    const warehouse = await makeWarehouse("WH-C");
    const { bag } = await makeEngineerBag("ENG-C");
    await receiveStock({ productId: id(product), locationId: id(warehouse), quantity: 20 });
    await transferStock({ productId: id(product), fromLocationId: id(warehouse), toLocationId: id(bag), quantity: 10 });

    const token = await signSession({ sub: id(admin), ver: 0 });
    const as = <T,>(fn: () => Promise<T>) => withCookies(new Map([[process.env.AUTH_COOKIE_NAME!, token]]), fn);
    await Promise.all([
      ...Array.from({ length: 5 }, () => as(() => receiveStock({ productId: id(product), locationId: id(warehouse), quantity: 2, unitCost: "20" }))),
      ...Array.from({ length: 5 }, () => as(() => consumeStock({ productId: id(product), locationId: id(bag), quantity: 1 }))),
    ]);
    expect(await balanceOf(product, warehouse)).toBe(20);
    expect(await balanceOf(product, bag)).toBe(5);
    expect(await companyTotal(product)).toBe(25);
    expect((await reconcileInventory()).issues).toEqual([]);
  });

  it("rolls back every write when any step fails (audit failure)", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const a = await makeWarehouse("WH-A");
    const b = await makeWarehouse("WH-B");
    await receiveStock({ productId: id(product), locationId: id(a), quantity: 5 });
    const before = await InventoryTransaction.countDocuments({});

    const original = AuditLog.create.bind(AuditLog);
    (AuditLog as unknown as { create: unknown }).create = async () => {
      throw new Error("audit store unavailable");
    };
    try {
      await expect(
        transferStock({ productId: id(product), fromLocationId: id(a), toLocationId: id(b), quantity: 2 })
      ).rejects.toThrow("audit store unavailable");
    } finally {
      (AuditLog as unknown as { create: unknown }).create = original;
    }
    expect([await balanceOf(product, a), await balanceOf(product, b)]).toEqual([5, 0]);
    expect(await InventoryTransaction.countDocuments({})).toBe(before);
  });
});

describe("ledger immutability", () => {
  it("refuses updates and deletes through every Mongoose path", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const warehouse = await makeWarehouse();
    await receiveStock({ productId: id(product), locationId: id(warehouse), quantity: 1 });
    const entry = await InventoryTransaction.findOne({});

    const attempts: Array<() => Promise<unknown>> = [
      () => InventoryTransaction.updateOne({ _id: entry!._id }, { quantity: 100 }),
      () => InventoryTransaction.updateMany({}, { quantity: 100 }),
      () => InventoryTransaction.findOneAndUpdate({ _id: entry!._id }, { quantity: 100 }),
      () => InventoryTransaction.replaceOne({ _id: entry!._id }, {}),
      () => InventoryTransaction.deleteOne({ _id: entry!._id }),
      () => InventoryTransaction.deleteMany({}),
      () => InventoryTransaction.findOneAndDelete({ _id: entry!._id }),
      () => InventoryTransaction.bulkWrite([{ deleteOne: { filter: { _id: entry!._id } } }]),
      async () => {
        entry!.quantity = 100;
        await entry!.save();
      },
      () => entry!.deleteOne(),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toThrow("Inventory ledger entries are immutable.");
    }
    const stored = await InventoryTransaction.findById(entry!._id).lean();
    expect(stored?.quantity).toBe(1);
  });
});

describe("serialized products", () => {
  let device: Awaited<ReturnType<typeof makeProduct>>;
  let wh: Awaited<ReturnType<typeof makeWarehouse>>;
  let bag: Awaited<ReturnType<typeof makeEngineerBag>>;

  beforeEach(async () => {
    await signInWithRole("ADMIN");
    device = await makeProduct({ sku: "ANALYZER", isSerialized: true });
    wh = await makeWarehouse("WH-S");
    bag = await makeEngineerBag("ENG-S");
  });

  it("requires exactly one serial per unit, and none for non-serialized products", async () => {
    await expect(
      receiveStock({ productId: id(device), locationId: id(wh), quantity: 2, serialNumbers: ["SN1"] })
    ).rejects.toThrow("enter exactly 2 serial number(s)");
    const plain = await makeProduct();
    await expect(
      receiveStock({ productId: id(plain), locationId: id(wh), quantity: 1, serialNumbers: "SN1" })
    ).rejects.toThrow("is not tracked by serial number");
    await expect(
      receiveStock({ productId: id(device), locationId: id(wh), quantity: 2, serialNumbers: "sn1\nSN1" })
    ).rejects.toThrow("listed more than once");
  });

  it("tracks each unit through receipt, transfer, and consumption", async () => {
    await receiveStock({ productId: id(device), locationId: id(wh), quantity: 3, serialNumbers: "sn-1\nsn-2, sn-3" });
    await transferStock({ productId: id(device), fromLocationId: id(wh), toLocationId: id(bag.bag), quantity: 2, serialNumbers: ["SN-1", "SN-2"] });
    await consumeStock({ productId: id(device), locationId: id(bag.bag), quantity: 1, serialNumbers: ["SN-2"] });

    const serials = await SerialNumber.find({ productId: device._id }).sort({ serial: 1 }).lean();
    expect(serials.map((s) => [s.serial, s.status, s.locationId?.toString() ?? null])).toEqual([
      ["SN-1", "IN_STOCK", id(bag.bag)],
      ["SN-2", "CONSUMED", null],
      ["SN-3", "IN_STOCK", id(wh)],
    ]);
    const stock = await getLocationStock(id(bag.bag));
    expect(stock.items[0]).toMatchObject({ quantity: 1, serialNumbers: ["SN-1"] });
    expect((await reconcileInventory()).issues).toEqual([]);
  });

  it("serial numbers are unique per product, even after consumption", async () => {
    await receiveStock({ productId: id(device), locationId: id(wh), quantity: 1, serialNumbers: ["SN-9"] });
    await expect(
      receiveStock({ productId: id(device), locationId: id(wh), quantity: 1, serialNumbers: ["sn-9"] })
    ).rejects.toThrow("Serial number(s) already registered for ANALYZER: SN-9.");
    await transferStock({ productId: id(device), fromLocationId: id(wh), toLocationId: id(bag.bag), quantity: 1, serialNumbers: ["SN-9"] });
    await consumeStock({ productId: id(device), locationId: id(bag.bag), quantity: 1, serialNumbers: ["SN-9"] });
    await expect(
      adjustStock({ productId: id(device), locationId: id(wh), quantity: 1, direction: "IN", reason: "Found unit", serialNumbers: ["SN-9"] })
    ).rejects.toThrow("already registered");
  });

  it("refuses serials that are not at the source, and rolls back the whole movement", async () => {
    await receiveStock({ productId: id(device), locationId: id(wh), quantity: 2, serialNumbers: ["A1", "A2"] });
    await expect(
      transferStock({ productId: id(device), fromLocationId: id(wh), toLocationId: id(bag.bag), quantity: 2, serialNumbers: ["A1", "ZZ"] })
    ).rejects.toThrow("Serial number(s) not in stock at WH-S: ZZ.");
    expect(await balanceOf(device, wh)).toBe(2);
    expect((await SerialNumber.findOne({ serial: "A1" }).lean())?.locationId?.toString()).toBe(id(wh));
  });
});

describe("permissions", () => {
  it("each operation requires its own permission", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const wh1 = await makeWarehouse("WH-P1");
    const wh2 = await makeWarehouse("WH-P2");
    await receiveStock({ productId: id(product), locationId: id(wh1), quantity: 5 });

    const receive = () => receiveStock({ productId: id(product), locationId: id(wh1), quantity: 1 });
    const transfer = () => transferStock({ productId: id(product), fromLocationId: id(wh1), toLocationId: id(wh2), quantity: 1 });
    const adjust = () => adjustStock({ productId: id(product), locationId: id(wh1), quantity: 1, direction: "OUT", reason: "Permission test" });

    for (const role of ["SALES", "ENGINEER", "ACCOUNTANT"] as const) {
      await signInWithRole(role);
      await expect(receive()).rejects.toThrow(ForbiddenError);
      await expect(transfer()).rejects.toThrow(ForbiddenError);
      await expect(adjust()).rejects.toThrow(ForbiddenError);
      await expect(reconcileInventory()).rejects.toThrow(ForbiddenError);
    }
    await signInWithRole("WAREHOUSE");
    await expect(receive()).resolves.toBeTruthy();
    await expect(transfer()).resolves.toBeTruthy();
    await expect(adjust()).resolves.toBeTruthy();

    await signInWithRole("WAREHOUSE", { deniedPermissions: [PERMISSIONS.INVENTORY_ADJUST] });
    await expect(adjust()).rejects.toThrow(ForbiddenError);
  });

  it("users without valuation access cannot set a receipt cost", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const wh = await makeWarehouse();
    await signInWithRole("WAREHOUSE");
    await expect(
      receiveStock({ productId: id(product), locationId: id(wh), quantity: 1, unitCost: "5" })
    ).rejects.toThrow("You are not allowed to set cost prices.");
  });

  it("engineers consume only from their own bag and see only their own custody", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const wh = await makeWarehouse();
    const mine = await makeEngineerBag("ENG-MINE");
    const theirs = await makeEngineerBag("ENG-THEIRS");
    await receiveStock({ productId: id(product), locationId: id(wh), quantity: 4 });
    await transferStock({ productId: id(product), fromLocationId: id(wh), toLocationId: id(mine.bag), quantity: 2 });
    await transferStock({ productId: id(product), fromLocationId: id(wh), toLocationId: id(theirs.bag), quantity: 2 });

    await signInAs(mine.engineer);
    await expect(consumeStock({ productId: id(product), locationId: id(mine.bag), quantity: 1 })).resolves.toBeTruthy();
    await expect(
      consumeStock({ productId: id(product), locationId: id(theirs.bag), quantity: 1 })
    ).rejects.toThrow("You can only record consumption from your own bag.");

    const custody = await getEngineerCustody();
    expect(custody.scope).toBe("own");
    expect(custody.bags.map((b) => b.location.code)).toEqual(["ENG-MINE"]);
    await expect(getLocationStock(id(theirs.bag))).rejects.toThrow("Location not found.");
    const overview = await getStockOverview();
    expect(overview.items[0]).toMatchObject({ warehouseQty: 0, engineerQty: 1, totalQty: 1, value: null });
    await expect(getMovementHistory()).rejects.toThrow(ForbiddenError); // no inventory:history

    await signInWithRole("MANAGER"); // custody: may record for any engineer
    await expect(consumeStock({ productId: id(product), locationId: id(theirs.bag), quantity: 1 })).resolves.toBeTruthy();
  });

  it("cost data is hidden from SALES, ENGINEER, and WAREHOUSE", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct({ costPrice: "40" });
    const wh = await makeWarehouse();
    await receiveStock({ productId: id(product), locationId: id(wh), quantity: 2 });

    for (const role of ["SALES", "ENGINEER", "WAREHOUSE"] as const) {
      await signInWithRole(role);
      const overview = await getStockOverview();
      expect(overview.showCosts).toBe(false);
      expect(overview.items[0]).toMatchObject({ averageCost: null, value: null });
      expect((await getProduct(id(product))).costPrice).toBeNull();
      expect((await getInventorySummary()).inventoryValue).toBeNull();
    }
    await signInWithRole("WAREHOUSE");
    const history = await getMovementHistory();
    expect(history.items[0].unitCost).toBeNull();

    await signInWithRole("ACCOUNTANT");
    expect((await getInventorySummary()).inventoryValue).toBe("80.00");
    expect((await getStockOverview()).items[0].value).toBe("80.00");
  });
});

describe("valuation (moving weighted average cost)", () => {
  it("blends receipt costs; transfers and outflows keep the average", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct({ costPrice: "10" });
    const wh = await makeWarehouse();
    const { bag } = await makeEngineerBag();
    await receiveStock({ productId: id(product), locationId: id(wh), quantity: 10, unitCost: "10" });
    await receiveStock({ productId: id(product), locationId: id(wh), quantity: 10, unitCost: "13" });
    // (10×10 + 10×13) / 20 = 11.50
    let summary = await getInventorySummary();
    expect(summary.inventoryValue).toBe("230.00");

    await transferStock({ productId: id(product), fromLocationId: id(wh), toLocationId: id(bag), quantity: 4 });
    summary = await getInventorySummary();
    expect(summary.inventoryValue).toBe("230.00");
    expect(summary.custody).toMatchObject({ units: 4, engineers: 1, value: "46.00" });

    await consumeStock({ productId: id(product), locationId: id(bag), quantity: 2 });
    summary = await getInventorySummary();
    expect(summary.inventoryValue).toBe("207.00"); // 18 × 11.50
    const consumption = (await ledger(product)).find((e) => e.entryType === "CONSUMPTION");
    expect(consumption?.unitCost.toString()).toBe("11.5000");
  });
});

describe("reconciliation", () => {
  it("reports no issues for a consistent ledger and detects tampered balances", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct({ sku: "REC-1" });
    const wh = await makeWarehouse("WH-REC");
    await receiveStock({ productId: id(product), locationId: id(wh), quantity: 5 });
    expect((await reconcileInventory()).issues).toEqual([]);

    // Simulate a corrupted cache written outside the service.
    await StockBalance.updateOne({ productId: product._id, locationId: wh._id }, { quantity: 7 });
    await ProductValuation.updateOne({ productId: product._id }, { quantity: 4 });
    const report = await reconcileInventory();
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "BALANCE", sku: "REC-1", location: "WH-REC", ledger: 5, stored: 7 }),
        expect.objectContaining({ kind: "COMPANY_TOTAL", sku: "REC-1", ledger: 5, stored: 4 }),
      ])
    );
    // Reconciliation is read-only.
    expect(await balanceOf(product, wh)).toBe(7);
  });

  it("detects serial records that disagree with the ledger", async () => {
    await signInWithRole("ADMIN");
    const device = await makeProduct({ sku: "DEV-REC", isSerialized: true });
    const wh = await makeWarehouse("WH-SER");
    await receiveStock({ productId: id(device), locationId: id(wh), quantity: 2, serialNumbers: ["X1", "X2"] });
    await SerialNumber.updateOne({ serial: "X2" }, { status: "CONSUMED", locationId: null });
    const report = await reconcileInventory();
    expect(report.issues).toEqual([
      expect.objectContaining({ kind: "SERIALS", sku: "DEV-REC", ledger: 2, stored: 1 }),
    ]);
  });
});

describe("history", () => {
  it("lists movements newest first, filtered by product, with user names", async () => {
    await signInWithRole("ADMIN");
    const a = await makeProduct({ sku: "HIST-A" });
    const b = await makeProduct({ sku: "HIST-B" });
    const wh1 = await makeWarehouse("WH-H1");
    const wh2 = await makeWarehouse("WH-H2");
    await receiveStock({ productId: id(a), locationId: id(wh1), quantity: 5 });
    await receiveStock({ productId: id(b), locationId: id(wh1), quantity: 5 });
    await transferStock({ productId: id(a), fromLocationId: id(wh1), toLocationId: id(wh2), quantity: 1 });

    const history = await getMovementHistory({ productId: id(a) });
    expect(history.total).toBe(3);
    expect(history.items.map((i) => i.entryType)).toEqual(
      expect.arrayContaining(["RECEIPT", "TRANSFER_OUT", "TRANSFER_IN"])
    );
    expect(history.items.every((i) => i.sku === "HIST-A")).toBe(true);
    expect(history.items[0].user).toMatch(/User/);
    const transferOut = history.items.find((i) => i.entryType === "TRANSFER_OUT")!;
    expect([transferOut.location, transferOut.counterpart]).toEqual(["WH-H1", "WH-H2"]);
  });

  it("ensures ids in results are strings, not ObjectIds", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const wh = await makeWarehouse();
    await receiveStock({ productId: id(product), locationId: id(wh), quantity: 1 });
    const history = await getMovementHistory();
    expect(typeof history.items[0].movementId).toBe("string");
    expect(mongoose.isValidObjectId(history.items[0].movementId)).toBe(true);
  });
});
