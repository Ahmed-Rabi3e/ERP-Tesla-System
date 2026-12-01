import { describe, expect, it } from "vitest";
import {
  createCustomer,
  deleteCustomer,
  getCustomer,
  listCustomers,
  setCustomerActive,
  setCustomerArchived,
  updateCustomer,
} from "@/services/customer.service";
import { postLedgerEntry, reverseLedgerEntry } from "@/services/customer-ledger.service";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ConflictError, ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { Customer } from "@/models/customer.model";
import { AuditLog } from "@/models/audit-log.model";
import { setupTestDatabase } from "./setup/db";
import { signInWithRole } from "./setup/inventory";
import { clearCustomersBeforeEach, newCustomer } from "./setup/customers";

setupTestDatabase();
clearCustomersBeforeEach();

describe("customer creation and validation", () => {
  it("creates a customer with a generated code, normalized fields, and an audit entry", async () => {
    const user = await signInWithRole("SALES");
    const customer = await createCustomer({
      type: "COMPANY",
      name: "  Cairo Lab Co. ",
      contactPerson: "Dr. Mona",
      phone: "+20  100 123 4567",
      email: "Info@CairoLab.EG",
      taxRegistrationNumber: "123-456-789",
    });
    expect(customer).toMatchObject({
      code: "CUS-000001",
      type: "COMPANY",
      name: "Cairo Lab Co.",
      phone: "+20 100 123 4567",
      email: "info@cairolab.eg",
      isActive: true,
      isArchived: false,
      balance: "0.00",
    });
    const stored = await Customer.findById(customer.id).lean();
    expect(stored?.createdBy?.toString()).toBe(user._id.toString());
    expect(await AuditLog.countDocuments({ action: "customer.create" })).toBe(1);

    const second = await newCustomer();
    expect(second.code).toBe("CUS-000002");
  });

  it("accepts a valid manual code and skips generated codes already taken", async () => {
    await signInWithRole("ADMIN");
    await createCustomer({ code: "cus-000001", type: "INDIVIDUAL", name: "Manual", phone: "0100000000" });
    const generated = await newCustomer();
    expect(generated.code).toBe("CUS-000002");
  });

  it("rejects a duplicate code, including codes of archived customers", async () => {
    await signInWithRole("ADMIN");
    const first = await createCustomer({ code: "VIP-1", type: "INDIVIDUAL", name: "First", phone: "0100000000" });
    await expect(
      createCustomer({ code: "vip-1", type: "INDIVIDUAL", name: "Second", phone: "0100000001" })
    ).rejects.toThrow(ConflictError);
    await setCustomerArchived({ id: first.id, archived: true });
    await expect(
      createCustomer({ code: "VIP-1", type: "INDIVIDUAL", name: "Third", phone: "0100000002" })
    ).rejects.toThrow("Customer code VIP-1 is already in use.");
  });

  it("allows the same phone number for different customers", async () => {
    await signInWithRole("ADMIN");
    await newCustomer({ phone: "01001234567" });
    await expect(newCustomer({ phone: "01001234567" })).resolves.toBeTruthy();
  });

  it.each([
    [{ name: "A" }, "Name is required."],
    [{ phone: "abc" }, "Phone may contain digits"],
    [{ phone: "123" }, "6 to 20 digits"],
    [{ email: "not-an-email" }, "valid email"],
    [{ type: "GOVERNMENT" }, "individual or company"],
    [{ code: "BAD CODE" }, "Code must be"],
    [{ taxRegistrationNumber: "12#4" }, "letters, digits"],
  ])("rejects invalid input %j", async (overrides, message) => {
    await signInWithRole("ADMIN");
    await expect(newCustomer(overrides)).rejects.toThrow(message);
  });
});

describe("editing, deactivation, archival", () => {
  it("edits profile fields; code and balance cannot be changed through updates", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "100", description: "Initial debt" });

    const updated = await updateCustomer({
      id: customer.id,
      type: "COMPANY",
      name: "Renamed Ltd",
      phone: "0222222222",
      code: "HACKED",
      balance: "0.00",
      totalDebit: "0",
    });
    expect(updated).toMatchObject({ name: "Renamed Ltd", code: customer.code, balance: "100.00" });
    const audit = await AuditLog.findOne({ action: "customer.update" }).lean();
    expect(audit?.oldData).toMatchObject({ name: customer.name });
    expect(audit?.newData).toMatchObject({ name: "Renamed Ltd" });
  });

  it("deactivates and reactivates with audit entries; history stays accessible", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    await postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "5", description: "Small charge" });
    expect((await setCustomerActive({ id: customer.id, isActive: false })).isActive).toBe(false);
    expect((await getCustomer(customer.id)).balance).toBe("5.00");
    expect((await setCustomerActive({ id: customer.id, isActive: true })).isActive).toBe(true);
    expect(await AuditLog.countDocuments({ action: { $in: ["customer.deactivate", "customer.activate"] } })).toBe(2);
  });

  it("archives only settled accounts; archived customers are read-only but keep history", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();
    const { entry } = await postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "250.75", description: "Service fee" });

    await expect(setCustomerArchived({ id: customer.id, archived: true })).rejects.toThrow(
      "balance is 250.75"
    );
    await reverseLedgerEntry({ entryId: entry.id, reason: "Charged in error" });
    const archived = await setCustomerArchived({ id: customer.id, archived: true });
    expect(archived).toMatchObject({ isArchived: true, isActive: false, balance: "0.00" });

    await expect(updateCustomer({ ...archived, id: customer.id, name: "Changed" })).rejects.toThrow("read-only");
    await expect(
      postLedgerEntry({ customerId: customer.id, kind: "DEBIT_ADJUSTMENT", amount: "1", description: "Should fail" })
    ).rejects.toThrow("Archived customers are read-only");
    await expect(getCustomer(customer.id)).resolves.toMatchObject({ isArchived: true, hasLedgerEntries: true });

    const unarchived = await setCustomerArchived({ id: customer.id, archived: false });
    expect(unarchived.isArchived).toBe(false);
  });

  it("deletes only customers without ledger history", async () => {
    await signInWithRole("ADMIN");
    const mistake = await newCustomer();
    const withHistory = await newCustomer();
    const { entry } = await postLedgerEntry({ customerId: withHistory.id, kind: "DEBIT_ADJUSTMENT", amount: "10", description: "Test entry" });
    await reverseLedgerEntry({ entryId: entry.id, reason: "Undo test" });

    await expect(deleteCustomer(withHistory.id)).rejects.toThrow("has financial ledger entries");
    await deleteCustomer(mistake.id);
    await expect(getCustomer(mistake.id)).rejects.toThrow("Customer not found.");
    expect((await Customer.findById(mistake.id).lean())?.deletedAt).toBeInstanceOf(Date);
  });
});

describe("search, filters, sorting, pagination", () => {
  it("searches across code, name, phone, email, and tax number", async () => {
    await signInWithRole("ADMIN");
    await newCustomer({ name: "Nile Clinic", phone: "01011112222", email: "nile@example.test" });
    await newCustomer({ name: "Delta Hospital", phone: "01033334444", type: "COMPANY", taxRegistrationNumber: "TAX-777" });
    await newCustomer({ name: "Ahmed Ali", phone: "01055556666" });

    const names = async (search: string) => (await listCustomers({ search })).items.map((c) => c.name).sort();
    expect(await names("nile")).toEqual(["Nile Clinic"]);
    expect(await names("3333")).toEqual(["Delta Hospital"]);
    expect(await names("example.test")).toEqual(["Nile Clinic"]);
    expect(await names("tax-777")).toEqual(["Delta Hospital"]);
    expect(await names("CUS-000003")).toEqual(["Ahmed Ali"]);
    expect(await names("(.*")).toEqual([]);
  });

  it("filters by type, status, and balance; sorts and paginates", async () => {
    await signInWithRole("ADMIN");
    const a = await newCustomer({ name: "Alpha", type: "COMPANY" });
    const b = await newCustomer({ name: "Beta" });
    const c = await newCustomer({ name: "Gamma" });
    await newCustomer({ name: "Delta" });
    await postLedgerEntry({ customerId: a.id, kind: "DEBIT_ADJUSTMENT", amount: "300", description: "Owes money" });
    await postLedgerEntry({ customerId: b.id, kind: "CREDIT_ADJUSTMENT", amount: "50", description: "Advance paid" });
    await setCustomerActive({ id: c.id, isActive: false });

    expect((await listCustomers({ type: "COMPANY" })).items.map((x) => x.name)).toEqual(["Alpha"]);
    expect((await listCustomers({ status: "inactive" })).items.map((x) => x.name)).toEqual(["Gamma"]);
    expect((await listCustomers({ status: "active" })).total).toBe(3);
    expect((await listCustomers({ balance: "owing" })).items.map((x) => x.name)).toEqual(["Alpha"]);
    expect((await listCustomers({ balance: "credit" })).items.map((x) => x.name)).toEqual(["Beta"]);
    expect((await listCustomers({ balance: "zero" })).items.map((x) => x.name).sort()).toEqual(["Delta", "Gamma"]);

    const byBalance = await listCustomers({ sort: "balance", order: "desc" });
    expect(byBalance.items.map((x) => x.name).slice(0, 1)).toEqual(["Alpha"]);
    expect(byBalance.items.at(-1)?.name).toBe("Beta");

    const page1 = await listCustomers({ pageSize: 3, page: 1 });
    const page2 = await listCustomers({ pageSize: 3, page: 2 });
    expect([page1.total, page1.pageCount, page1.items.length, page2.items.length]).toEqual([4, 2, 3, 1]);
    expect(page1.items.map((x) => x.name)).toEqual(["Alpha", "Beta", "Delta"]);
  });
});

describe("permissions", () => {
  it("anonymous users are rejected", async () => {
    await expect(listCustomers()).rejects.toThrow(UnauthorizedError);
  });

  it("each customer operation requires its own permission", async () => {
    await signInWithRole("ADMIN");
    const customer = await newCustomer();

    await signInWithRole("WAREHOUSE"); // no customer access at all
    await expect(listCustomers()).rejects.toThrow(ForbiddenError);

    await signInWithRole("ENGINEER"); // contact details only
    await expect(getCustomer(customer.id)).resolves.toMatchObject({ balance: null, totalDebit: null });
    await expect(newCustomer()).rejects.toThrow(ForbiddenError);
    await expect(updateCustomer({ ...customer, id: customer.id })).rejects.toThrow(ForbiddenError);

    await signInWithRole("SALES"); // create/update, sees balance, cannot archive
    await expect(newCustomer()).resolves.toBeTruthy();
    await expect(setCustomerActive({ id: customer.id, isActive: false })).rejects.toThrow(ForbiddenError);
    await expect(setCustomerArchived({ id: customer.id, archived: true })).rejects.toThrow(ForbiddenError);
    await expect(deleteCustomer(customer.id)).rejects.toThrow(ForbiddenError);

    await signInWithRole("ACCOUNTANT"); // no create
    await expect(newCustomer()).rejects.toThrow(ForbiddenError);
  });

  it("balances, balance filters, and balance sorting are hidden without customers:balance:read", async () => {
    await signInWithRole("ADMIN");
    const rich = await newCustomer({ name: "Owes a lot" });
    await newCustomer({ name: "Owes nothing" });
    await postLedgerEntry({ customerId: rich.id, kind: "DEBIT_ADJUSTMENT", amount: "999", description: "Big debt" });

    await signInWithRole("SALES", { deniedPermissions: [PERMISSIONS.CUSTOMERS_BALANCE_READ] });
    const list = await listCustomers({ balance: "owing", sort: "balance", order: "desc" });
    expect(list.showBalance).toBe(false);
    expect(list.total).toBe(2); // the balance filter is ignored, not applied
    expect(list.items.every((c) => c.balance === null && c.totalDebit === null)).toBe(true);
    expect(list.items.map((c) => c.name)).toEqual(["Owes nothing", "Owes a lot"]); // sorted by name instead
  });
});
