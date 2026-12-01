import { describe, expect, it } from "vitest";
import mongoose from "mongoose";
import {
  getCustomerBalance,
  getCustomerLedger,
  postLedgerEntry,
  reconcileCustomerBalances,
  reverseLedgerEntry,
} from "@/services/customer-ledger.service";
import { getCustomer, listCustomers } from "@/services/customer.service";
import { ledgerAmountSchema } from "@/validations/customer";
import { formatDecimal, padDecimal } from "@/lib/decimal-string";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { signSession } from "@/lib/auth/session";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { Customer } from "@/models/customer.model";
import { CustomerLedgerEntry } from "@/models/customer-ledger-entry.model";
import { AuditLog } from "@/models/audit-log.model";
import { setupTestDatabase } from "./setup/db";
import { withCookies } from "./setup/next-mocks";
import { signInWithRole } from "./setup/inventory";
import { clearCustomersBeforeEach, newCustomer } from "./setup/customers";

setupTestDatabase();
clearCustomersBeforeEach();

const debit = (customerId: string, amount: string, description = "Manual debit") =>
  postLedgerEntry({ customerId, kind: "DEBIT_ADJUSTMENT", amount, description });
const credit = (customerId: string, amount: string, description = "Manual credit") =>
  postLedgerEntry({ customerId, kind: "CREDIT_ADJUSTMENT", amount, description });
const balanceOf = async (customerId: string) => (await getCustomerBalance(customerId)).balance;

describe("amount validation (exact decimal strings only)", () => {
  it.each([
    ["1250", "1250.00"],
    ["1250.5", "1250.50"],
    ["0.01", "0.01"],
    ["007.10", "7.10"],
    [" 99.99 ", "99.99"],
    ["999999999999.99", "999999999999.99"],
  ])("accepts %j as %j", (input, expected) => {
    expect(ledgerAmountSchema.parse(input)).toBe(expected);
  });

  it.each([
    ["0", "greater than zero"],
    ["0.00", "greater than zero"],
    ["-5", "must be positive"],
    ["12.345", "At most 2 decimal places"],
    ["1e5", "plain number"],
    ["1,000", "plain number"],
    ["abc", "plain number"],
    ["", "required"],
    [".5", "plain number"],
    ["5.", "plain number"],
    ["Infinity", "plain number"],
    ["NaN", "plain number"],
    ["1000000000000.00", "too large"],
  ])("rejects %j", (input, message) => {
    const result = ledgerAmountSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(message);
  });

  it("refuses JavaScript numbers (they may already be imprecise)", () => {
    expect(ledgerAmountSchema.safeParse(0.1).success).toBe(false);
  });

  it("never rounds: 12.345 is rejected rather than stored as 12.35 or 12.34", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await expect(debit(customer.id, "12.345")).rejects.toThrow("not rounded");
    expect(await CustomerLedgerEntry.countDocuments({})).toBe(0);
  });

  it("string helpers pad and format without rounding or floats", () => {
    expect(padDecimal("5", 2)).toBe("5.00");
    expect(padDecimal("-0.0", 2)).toBe("0.00");
    expect(() => padDecimal("1.234", 2)).toThrow();
    expect(formatDecimal("1234567.5", 2)).toBe("1,234,567.50");
    expect(formatDecimal("-9876543210.05", 2)).toBe("-9,876,543,210.05");
  });
});

describe("exact arithmetic (no floating-point errors)", () => {
  it("0.10 + 0.20 is exactly 0.30 (in JS floats it is 0.30000000000000004)", async () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await debit(customer.id, "0.10");
    await debit(customer.id, "0.20");
    expect(await balanceOf(customer.id)).toBe("0.30");
  });

  it("many small entries sum exactly", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    for (let i = 0; i < 10; i += 1) await debit(customer.id, "0.10");
    expect(await balanceOf(customer.id)).toBe("1.00"); // floats give 0.9999999999999999
    for (let i = 0; i < 3; i += 1) await credit(customer.id, "0.10");
    expect(await balanceOf(customer.id)).toBe("0.70");
  });

  it("large values keep every digit (floats would give 2999999999999.9697)", async () => {
    let float = 0;
    for (let i = 0; i < 3; i += 1) float += Number("999999999999.99");
    expect(String(float)).toBe("2999999999999.9697"); // the floating-point error we avoid

    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    for (let i = 0; i < 3; i += 1) await debit(customer.id, "999999999999.99");
    expect(await balanceOf(customer.id)).toBe("2999999999999.97");
    const stored = await Customer.findById(customer.id).lean();
    expect(stored?.balance).toBeInstanceOf(mongoose.Types.Decimal128);
    expect(stored?.balance?.toString()).toBe("2999999999999.97");
    expect((await reconcileCustomerBalances()).issues).toEqual([]);
  });

  it("stores Decimal128 and serializes amounts as strings", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await debit(customer.id, "1250.5");
    expect(typeof entry.amount).toBe("string");
    expect(entry.amount).toBe("1250.50");
    expect(typeof entry.balanceAfter).toBe("string");
    const raw = await CustomerLedgerEntry.findById(entry.id).lean();
    expect(raw?.amount).toBeInstanceOf(mongoose.Types.Decimal128);
    expect(raw?.amount.toString()).toBe("1250.50");

    const ledger = await getCustomerLedger({ customerId: customer.id });
    expect(ledger.items[0].amount).toBe("1250.50");
    expect(JSON.parse(JSON.stringify(ledger.items[0])).amount).toBe("1250.50");
    const list = await listCustomers();
    expect(list.items[0].balance).toBe("1250.50");
  });
});

describe("postings and balances", () => {
  it("opening debit balance: the customer owes", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await postLedgerEntry({
      customerId: customer.id, kind: "OPENING_BALANCE", direction: "DEBIT", amount: "5000",
      description: "Balance from the old system", entryDate: "2026-01-01", externalReference: "OLD-17",
    });
    expect(entry).toMatchObject({
      entryType: "OPENING_BALANCE", direction: "DEBIT", amount: "5000.00", balanceAfter: "5000.00",
      currency: "EGP", sourceType: "MANUAL", externalReference: "OLD-17", referenceNumber: "CL-000001",
    });
    expect(new Date(entry.entryDate).toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(await balanceOf(customer.id)).toBe("5000.00");
  });

  it("opening credit balance: an advance gives a negative balance", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await postLedgerEntry({ customerId: customer.id, kind: "OPENING_BALANCE", direction: "CREDIT", amount: "750.25", description: "Advance from the old system" });
    expect(await getCustomerBalance(customer.id)).toMatchObject({
      balance: "-750.25", totalDebit: "0.00", totalCredit: "750.25", entryCount: 1,
    });
  });

  it("opening balances need a direction, and only one may be in effect", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "OPENING_BALANCE", amount: "10", description: "No direction" })
    ).rejects.toThrow("owed by the customer (debit) or an advance (credit)");
    const { entry } = await postLedgerEntry({ customerId: customer.id, kind: "OPENING_BALANCE", direction: "DEBIT", amount: "10", description: "First opening" });
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "OPENING_BALANCE", direction: "DEBIT", amount: "20", description: "Second opening" })
    ).rejects.toThrow("already has an opening balance");
    await reverseLedgerEntry({ entryId: entry.id, reason: "Wrong amount" });
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "OPENING_BALANCE", direction: "DEBIT", amount: "20", description: "Corrected opening" })
    ).resolves.toBeTruthy();
    expect(await balanceOf(customer.id)).toBe("20.00");
  });

  it("debits and credits move the balance through positive, zero, and negative", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await debit(customer.id, "100.00");
    expect(await balanceOf(customer.id)).toBe("100.00");
    await credit(customer.id, "100.00");
    expect(await balanceOf(customer.id)).toBe("0.00");
    await credit(customer.id, "40.50");
    expect(await balanceOf(customer.id)).toBe("-40.50");
    await debit(customer.id, "15.25");
    expect(await getCustomerBalance(customer.id)).toMatchObject({
      balance: "-25.25", totalDebit: "115.25", totalCredit: "140.50", entryCount: 4,
    });
    const entries = await CustomerLedgerEntry.find({ customerId: customer.id }).sort({ createdAt: 1 }).lean();
    expect(entries.map((e) => e.balanceAfter.toString())).toEqual(["100.00", "0.00", "-40.50", "-25.25"]);
    expect(entries.map((e) => e.referenceNumber)).toEqual(["CL-000001", "CL-000002", "CL-000003", "CL-000004"]);
  });

  it("balance equals debits minus credits computed from the ledger", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    for (const [kind, amount] of [["d", "1000.01"], ["c", "250.10"], ["d", "0.99"], ["c", "750.90"], ["d", "33.33"]] as const) {
      await (kind === "d" ? debit : credit)(customer.id, amount);
    }
    // 1000.01 + 0.99 + 33.33 − 250.10 − 750.90 = 33.33
    expect(await balanceOf(customer.id)).toBe("33.33");
    const ledger = await getCustomerLedger({ customerId: customer.id });
    expect([ledger.filteredDebit, ledger.filteredCredit]).toEqual(["1034.33", "1001.00"]);
    expect((await reconcileCustomerBalances()).issues).toEqual([]);
  });

  it("records user, timestamp, and an audit entry; future dates are refused", async () => {
    const user = await signInWithRole("ACCOUNTANT");
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { signInAs } = await import("./setup/db");
    await signInAs(user);
    const { entry } = await debit(customer.id, "10");
    const raw = await CustomerLedgerEntry.findById(entry.id).lean();
    expect(raw?.createdBy.toString()).toBe(user._id.toString());
    expect(raw?.createdAt).toBeInstanceOf(Date);
    expect(await AuditLog.countDocuments({ action: "customer-ledger.debit_adjustment", entityId: entry.id })).toBe(1);

    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "1", description: "Future entry", entryDate: tomorrow })
    ).rejects.toThrow("cannot be in the future");
  });

  it("requires a description, a known customer, and a valid entry type", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "1", description: "" })
    ).rejects.toThrow("description or reason");
    await expect(debit("0".repeat(24), "1")).rejects.toThrow("Customer not found.");
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "REVERSAL", amount: "1", description: "Not allowed here" })
    ).rejects.toThrow();
  });
});

describe("reversals", () => {
  it("reverses with an opposite entry, keeps the original, and links both", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry: original } = await debit(customer.id, "300.30");
    const { entry: reversal } = await reverseLedgerEntry({ entryId: original.id, reason: "Charged the wrong customer" });

    expect(reversal).toMatchObject({
      entryType: "REVERSAL", direction: "CREDIT", amount: "300.30", reversalOfId: original.id, balanceAfter: "0.00",
    });
    expect(reversal.description).toContain(original.referenceNumber);
    expect(reversal.description).toContain("Charged the wrong customer");
    expect(await balanceOf(customer.id)).toBe("0.00");

    const stored = await CustomerLedgerEntry.findById(original.id).lean();
    expect(stored?.amount.toString()).toBe("300.30"); // untouched
    const ledger = await getCustomerLedger({ customerId: customer.id });
    const listedOriginal = ledger.items.find((i) => i.id === original.id)!;
    const listedReversal = ledger.items.find((i) => i.id === reversal.id)!;
    expect(listedOriginal.reversedBy?.referenceNumber).toBe(reversal.referenceNumber);
    expect(listedReversal.reversalOf?.referenceNumber).toBe(original.referenceNumber);
    expect(await AuditLog.countDocuments({ action: "customer-ledger.reversal" })).toBe(1);
  });

  it("reversing a credit produces a debit", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await credit(customer.id, "80");
    const { entry: reversal } = await reverseLedgerEntry({ entryId: entry.id, reason: "Credit posted twice" });
    expect(reversal.direction).toBe("DEBIT");
    expect(await balanceOf(customer.id)).toBe("0.00");
  });

  it("refuses a second reversal, reversing a reversal, and a missing reason", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await debit(customer.id, "10");
    await expect(reverseLedgerEntry({ entryId: entry.id, reason: "" })).rejects.toThrow("reason of at least 5");
    const { entry: reversal } = await reverseLedgerEntry({ entryId: entry.id, reason: "First reversal" });
    await expect(reverseLedgerEntry({ entryId: entry.id, reason: "Second try" })).rejects.toThrow(
      new ConflictError("This entry has already been reversed.")
    );
    await expect(reverseLedgerEntry({ entryId: reversal.id, reason: "Undo the undo" })).rejects.toThrow(
      "A reversal cannot itself be reversed"
    );
    expect(await balanceOf(customer.id)).toBe("0.00");
  });

  it("concurrent reversals of the same entry: exactly one succeeds", async () => {
    const admin = await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await debit(customer.id, "500");
    const token = await signSession({ sub: admin._id.toString(), ver: 0 });
    const as = <T,>(fn: () => Promise<T>) => withCookies(new Map([[process.env.AUTH_COOKIE_NAME!, token]]), fn);

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => as(() => reverseLedgerEntry({ entryId: entry.id, reason: `Attempt number ${i}` })))
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const failure of results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]) {
      expect(failure.reason).toBeInstanceOf(ConflictError);
    }
    expect(await CustomerLedgerEntry.countDocuments({ reversalOfId: entry.id })).toBe(1);
    expect(await balanceOf(customer.id)).toBe("0.00");
  });

  it("the database itself refuses a second reversal (unique index)", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await debit(customer.id, "1");
    await reverseLedgerEntry({ entryId: entry.id, reason: "Legit reversal" });
    const base = {
      customerId: customer.id, entryType: "REVERSAL", direction: "CREDIT", amount: "1.00", description: "Raw insert",
      entryDate: new Date(), sourceType: "REVERSAL", balanceAfter: "0.00", createdBy: new mongoose.Types.ObjectId(),
    };
    await expect(
      CustomerLedgerEntry.create({ ...base, referenceNumber: "CL-RAW-1", reversalOfId: entry.id })
    ).rejects.toMatchObject({ code: 11000 });
  });
});

describe("duplicate posting prevention (idempotency)", () => {
  it("re-submitting with the same key returns the original entry and posts nothing new", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const payload = { customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "99.99", description: "Double click", idempotencyKey: "submit-key-0001" };
    const first = await postLedgerEntry(payload);
    const second = await postLedgerEntry(payload);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.entry.id).toBe(first.entry.id);
    expect(await CustomerLedgerEntry.countDocuments({})).toBe(1);
    expect(await balanceOf(customer.id)).toBe("99.99");
  });

  it("concurrent submissions with the same key post exactly once", async () => {
    const admin = await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const token = await signSession({ sub: admin._id.toString(), ver: 0 });
    const as = <T,>(fn: () => Promise<T>) => withCookies(new Map([[process.env.AUTH_COOKIE_NAME!, token]]), fn);
    const payload = { customerId: customer.id, kind: "CREDIT_ADJUSTMENT", amount: "10", description: "Network retry", idempotencyKey: "submit-key-0002" };

    const results = await Promise.all(Array.from({ length: 5 }, () => as(() => postLedgerEntry(payload))));
    expect(new Set(results.map((r) => r.entry.id)).size).toBe(1);
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await balanceOf(customer.id)).toBe("-10.00");
  });

  it("a key cannot be reused for a different customer", async () => {
    await signInWithRole("ADMIN");
    const a = await newCustomer();
    const b = await newCustomer();
    await postLedgerEntry({ customerId: a.id, kind: "DEBIT_ADJUSTMENT", amount: "1", description: "For A only", idempotencyKey: "submit-key-0003" });
    await expect(
      postLedgerEntry({ customerId: b.id, kind: "DEBIT_ADJUSTMENT", amount: "1", description: "For B", idempotencyKey: "submit-key-0003" })
    ).rejects.toThrow("already used for another customer");
  });
});

describe("concurrency and atomicity", () => {
  it("concurrent postings to one customer give the exact expected balance", async () => {
    const admin = await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const token = await signSession({ sub: admin._id.toString(), ver: 0 });
    const as = <T,>(fn: () => Promise<T>) => withCookies(new Map([[process.env.AUTH_COOKIE_NAME!, token]]), fn);

    await Promise.all([
      ...Array.from({ length: 10 }, () => as(() => debit(customer.id, "10.01"))),
      ...Array.from({ length: 5 }, () => as(() => credit(customer.id, "3.33"))),
    ]);
    // 10 × 10.01 − 5 × 3.33 = 100.10 − 16.65 = 83.45
    expect(await getCustomerBalance(customer.id)).toMatchObject({
      balance: "83.45", totalDebit: "100.10", totalCredit: "16.65", entryCount: 15,
    });
    const refs = (await CustomerLedgerEntry.find({}).lean()).map((e) => e.referenceNumber);
    expect(new Set(refs).size).toBe(15);
    expect((await reconcileCustomerBalances()).issues).toEqual([]);
  });

  it("rolls back the entry, the balance, and the reference number when the audit insert fails", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await debit(customer.id, "50");

    const original = AuditLog.create.bind(AuditLog);
    (AuditLog as unknown as { create: unknown }).create = async () => {
      throw new Error("audit store unavailable");
    };
    try {
      await expect(debit(customer.id, "25")).rejects.toThrow("audit store unavailable");
    } finally {
      (AuditLog as unknown as { create: unknown }).create = original;
    }
    expect(await getCustomerBalance(customer.id)).toMatchObject({ balance: "50.00", entryCount: 1 });
    expect(await CustomerLedgerEntry.countDocuments({})).toBe(1);
    const { entry } = await debit(customer.id, "1");
    expect(entry.referenceNumber).toBe("CL-000002"); // the failed posting consumed no number
  });
});

describe("immutability", () => {
  it("ledger entries cannot be updated or deleted through Mongoose", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await debit(customer.id, "10");
    const doc = await CustomerLedgerEntry.findById(entry.id);
    const attempts: Array<() => Promise<unknown>> = [
      () => CustomerLedgerEntry.updateOne({ _id: entry.id }, { amount: "1" }),
      () => CustomerLedgerEntry.updateMany({}, { amount: "1" }),
      () => CustomerLedgerEntry.findOneAndUpdate({ _id: entry.id }, { amount: "1" }),
      () => CustomerLedgerEntry.replaceOne({ _id: entry.id }, {}),
      () => CustomerLedgerEntry.deleteOne({ _id: entry.id }),
      () => CustomerLedgerEntry.deleteMany({}),
      () => CustomerLedgerEntry.findOneAndDelete({ _id: entry.id }),
      () => CustomerLedgerEntry.bulkWrite([{ deleteOne: { filter: { _id: entry.id } } }]),
      async () => {
        doc!.description = "changed";
        await doc!.save();
      },
      () => doc!.deleteOne(),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toThrow("Customer ledger entries are immutable.");
    }
    expect((await CustomerLedgerEntry.findById(entry.id).lean())?.amount.toString()).toBe("10.00");
  });
});

describe("reconciliation", () => {
  it("reports nothing for a consistent ledger and detects a tampered cached balance", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer({ name: "Tampered" });
    await debit(customer.id, "100.10");
    await credit(customer.id, "0.10");
    expect((await reconcileCustomerBalances()).issues).toEqual([]);

    await Customer.updateOne({ _id: customer.id }, { balance: mongoose.Types.Decimal128.fromString("100.01") });
    const report = await reconcileCustomerBalances();
    expect(report.issues).toEqual([
      expect.objectContaining({ name: "Tampered", field: "balance", ledger: "100.00", stored: "100.01" }),
    ]);
    // Read-only: nothing was "fixed" silently.
    expect((await Customer.findById(customer.id).lean())?.balance?.toString()).toBe("100.01");
    // Scoped to one customer.
    expect((await reconcileCustomerBalances({ customerId: customer.id })).issues).toHaveLength(1);
  });
});

describe("authorization of financial data", () => {
  it("ledger, balance, posting, reversal, and reconciliation each need their permission", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await debit(customer.id, "10");

    for (const role of ["SALES", "ENGINEER", "WAREHOUSE"] as const) {
      await signInWithRole(role);
      await expect(getCustomerLedger({ customerId: customer.id })).rejects.toThrow(ForbiddenError);
      await expect(debit(customer.id, "1")).rejects.toThrow(ForbiddenError);
      await expect(reverseLedgerEntry({ entryId: entry.id, reason: "Not allowed" })).rejects.toThrow(ForbiddenError);
      await expect(reconcileCustomerBalances()).rejects.toThrow(ForbiddenError);
    }
    await signInWithRole("ENGINEER");
    await expect(getCustomerBalance(customer.id)).rejects.toThrow(ForbiddenError);
    expect((await getCustomer(customer.id)).balance).toBeNull();

    await signInWithRole("SALES"); // balance yes, ledger detail no
    await expect(getCustomerBalance(customer.id)).resolves.toMatchObject({ balance: "10.00" });

    await signInWithRole("ACCOUNTANT"); // full financial access
    await expect(debit(customer.id, "1")).resolves.toBeTruthy();
    await expect(getCustomerLedger({ customerId: customer.id })).resolves.toMatchObject({ total: 2 });

    await signInWithRole("ACCOUNTANT", { deniedPermissions: [PERMISSIONS.CUSTOMERS_LEDGER_REVERSE] });
    await expect(reverseLedgerEntry({ entryId: entry.id, reason: "Denied override" })).rejects.toThrow(ForbiddenError);

    await signInWithRole("ACCOUNTANT", { deniedPermissions: [PERMISSIONS.CUSTOMERS_BALANCE_READ] });
    const ledger = await getCustomerLedger({ customerId: customer.id });
    expect(ledger.items.every((i) => i.balanceAfter === null)).toBe(true);
  });
});

describe("ledger history filters and pagination", () => {
  it("filters by date range, entry type, and direction; paginates newest first", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await postLedgerEntry({ customerId: customer.id, kind: "OPENING_BALANCE", direction: "DEBIT", amount: "1000", description: "Opening balance", entryDate: "2026-01-15" });
    await postLedgerEntry({ customerId: customer.id, kind: "CREDIT_ADJUSTMENT", amount: "100", description: "Discount granted", entryDate: "2026-03-10" });
    await postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "50", description: "Late fee", entryDate: "2026-06-01" });

    const types = async (filters: Record<string, string>) =>
      (await getCustomerLedger({ customerId: customer.id, ...filters })).items.map((i) => i.entryType);
    expect(await types({})).toEqual(["DEBIT_ADJUSTMENT", "CREDIT_ADJUSTMENT", "OPENING_BALANCE"]);
    expect(await types({ dateFrom: "2026-02-01", dateTo: "2026-04-30" })).toEqual(["CREDIT_ADJUSTMENT"]);
    expect(await types({ entryType: "OPENING_BALANCE" })).toEqual(["OPENING_BALANCE"]);
    expect(await types({ direction: "DEBIT" })).toEqual(["DEBIT_ADJUSTMENT", "OPENING_BALANCE"]);

    const filtered = await getCustomerLedger({ customerId: customer.id, direction: "DEBIT" });
    expect([filtered.filteredDebit, filtered.filteredCredit]).toEqual(["1050.00", "0.00"]);

    const page2 = await getCustomerLedger({ customerId: customer.id, pageSize: 2, page: 2 });
    expect([page2.total, page2.pageCount, page2.items.length]).toEqual([3, 2, 1]);
  });
});
