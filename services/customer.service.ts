import mongoose from "mongoose";
import { connectDb, withTransaction } from "@/lib/db/mongoose";
import { ensureSequence, formatSequence, nextSequence } from "@/lib/db/sequence";
import { Customer } from "@/models/customer.model";
import { CustomerLedgerEntry } from "@/models/customer-ledger-entry.model";
import { requirePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import type { SessionPayload } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { clientIp } from "@/lib/request-ip";
import { money, type MoneyInput } from "@/lib/money";
import { CUSTOMER_AMOUNT_SCALE, type CustomerType } from "@/lib/customers/constants";
import { AppError, ConflictError, NotFoundError, isDuplicateKeyError } from "@/lib/errors";
import { objectIdSchema } from "@/validations/auth";
import {
  createCustomerSchema,
  listCustomersSchema,
  setCustomerActiveSchema,
  setCustomerArchivedSchema,
  updateCustomerSchema,
} from "@/validations/customer";

export const CUSTOMER_CODE_SEQUENCE = "customer-code";

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

/**
 * Decimal128 → fixed-scale string. decimal.js is an exact decimal library
 * (no binary floating point); stored values already have this scale, so
 * toFixed only pads.
 */
export function amountToString(value: MoneyInput | null | undefined): string {
  return money(value ?? "0").toFixed(CUSTOMER_AMOUNT_SCALE);
}

export function canSeeBalances(session: SessionPayload): boolean {
  return hasPermission(session.permissions, PERMISSIONS.CUSTOMERS_BALANCE_READ);
}

type CustomerLike = {
  _id: { toString(): string };
  code: string;
  type: string;
  name: string;
  contactPerson?: string | null;
  phone: string;
  altPhone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  taxRegistrationNumber?: string | null;
  commercialRegistrationNumber?: string | null;
  notes?: string | null;
  currency?: string | null;
  isActive: boolean;
  archivedAt?: Date | null;
  balance?: MoneyInput | null;
  totalDebit?: MoneyInput | null;
  totalCredit?: MoneyInput | null;
  ledgerEntryCount?: number | null;
  lastEntryAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type CustomerDto = ReturnType<typeof toCustomerDto>;

export function toCustomerDto(customer: CustomerLike, showBalance: boolean) {
  return {
    id: customer._id.toString(),
    code: customer.code,
    type: customer.type as CustomerType,
    name: customer.name,
    contactPerson: customer.contactPerson ?? "",
    phone: customer.phone,
    altPhone: customer.altPhone ?? "",
    email: customer.email ?? "",
    address: customer.address ?? "",
    city: customer.city ?? "",
    taxRegistrationNumber: customer.taxRegistrationNumber ?? "",
    commercialRegistrationNumber: customer.commercialRegistrationNumber ?? "",
    notes: customer.notes ?? "",
    currency: customer.currency ?? "EGP",
    isActive: customer.isActive,
    isArchived: !!customer.archivedAt,
    hasLedgerEntries: (customer.ledgerEntryCount ?? 0) > 0,
    /** Balances are null for users without customers:balance:read. */
    balance: showBalance ? amountToString(customer.balance) : null,
    totalDebit: showBalance ? amountToString(customer.totalDebit) : null,
    totalCredit: showBalance ? amountToString(customer.totalCredit) : null,
    lastEntryAt: showBalance ? (customer.lastEntryAt ?? null) : null,
    createdAt: customer.createdAt ?? null,
    updatedAt: customer.updatedAt ?? null,
  };
}

function auditProfile(customer: CustomerLike) {
  return {
    code: customer.code,
    type: customer.type,
    name: customer.name,
    contactPerson: customer.contactPerson ?? "",
    phone: customer.phone,
    altPhone: customer.altPhone ?? "",
    email: customer.email ?? "",
    address: customer.address ?? "",
    city: customer.city ?? "",
    taxRegistrationNumber: customer.taxRegistrationNumber ?? "",
    commercialRegistrationNumber: customer.commercialRegistrationNumber ?? "",
    notes: customer.notes ?? "",
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ZERO = () => mongoose.Types.Decimal128.fromString("0");

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function listCustomers(raw: unknown = {}) {
  const session = await requirePermission(PERMISSIONS.CUSTOMERS_READ);
  const input = listCustomersSchema.parse(raw);
  await connectDb();
  const showBalance = canSeeBalances(session);

  const filter: Record<string, unknown> = { deletedAt: null };
  switch (input.status) {
    case "current":
      filter.archivedAt = null;
      break;
    case "active":
      Object.assign(filter, { archivedAt: null, isActive: true });
      break;
    case "inactive":
      Object.assign(filter, { archivedAt: null, isActive: false });
      break;
    case "archived":
      filter.archivedAt = { $ne: null };
      break;
  }
  if (input.type) filter.type = input.type;
  // Balance filters reveal financial information: only for users allowed to see balances.
  if (input.balance && showBalance) {
    filter.balance =
      input.balance === "owing" ? { $gt: ZERO() } : input.balance === "credit" ? { $lt: ZERO() } : ZERO();
  }
  if (input.search) {
    const pattern = new RegExp(escapeRegex(input.search), "i");
    filter.$or = ["code", "name", "contactPerson", "phone", "altPhone", "email", "taxRegistrationNumber"].map(
      (field) => ({ [field]: pattern })
    );
  }

  const sortField = input.sort === "balance" && !showBalance ? "name" : input.sort;
  const direction = input.order === "desc" ? -1 : 1;

  const [items, total] = await Promise.all([
    Customer.find(filter)
      .sort({ [sortField]: direction, _id: direction })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    Customer.countDocuments(filter),
  ]);

  return {
    items: items.map((item) => toCustomerDto(item as unknown as CustomerLike, showBalance)),
    total,
    page: input.page,
    pageSize: input.pageSize,
    pageCount: Math.max(1, Math.ceil(total / input.pageSize)),
    showBalance,
  };
}

export async function getCustomer(id: string): Promise<CustomerDto> {
  const session = await requirePermission(PERMISSIONS.CUSTOMERS_READ);
  const customerId = objectIdSchema.parse(id);
  await connectDb();
  const customer = await Customer.findOne({ _id: customerId, deletedAt: null }).lean();
  if (!customer) throw new NotFoundError("Customer not found.");
  return toCustomerDto(customer as unknown as CustomerLike, canSeeBalances(session));
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

async function loadForUpdate(id: string, session: mongoose.ClientSession) {
  const customer = await Customer.findOne({ _id: id, deletedAt: null }).session(session);
  if (!customer) throw new NotFoundError("Customer not found.");
  return customer;
}

export async function createCustomer(raw: unknown): Promise<CustomerDto> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_CREATE);
  const input = createCustomerSchema.parse(raw);
  const ip = await clientIp();
  await connectDb();
  if (!input.code) await ensureSequence(CUSTOMER_CODE_SEQUENCE);

  try {
    const created = await withTransaction(async (session) => {
      let code = input.code;
      if (code) {
        // Codes are never reused, not even those of archived or deleted customers.
        if (await Customer.exists({ code }).session(session)) {
          throw new ConflictError(`Customer code ${code} is already in use.`);
        }
      } else {
        // Skip numbers already taken by manually entered codes.
        for (let attempt = 0; attempt < 50 && !code; attempt += 1) {
          const candidate = formatSequence("CUS", await nextSequence(CUSTOMER_CODE_SEQUENCE, session));
          if (!(await Customer.exists({ code: candidate }).session(session))) code = candidate;
        }
        if (!code) throw new AppError("Could not generate a customer code.", 500);
      }

      const [customer] = await Customer.create(
        [
          {
            ...input,
            code,
            createdBy: actor.sub,
            updatedBy: actor.sub,
          },
        ],
        { session }
      );
      await writeAuditLog({
        userId: actor.sub,
        action: "customer.create",
        entityType: "Customer",
        entityId: customer._id.toString(),
        newData: auditProfile(customer as unknown as CustomerLike),
        ipAddress: ip,
        session,
      });
      return customer;
    });
    return toCustomerDto(created as unknown as CustomerLike, canSeeBalances(actor));
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new ConflictError("This customer code is already in use.");
    throw error;
  }
}

export async function updateCustomer(raw: unknown): Promise<CustomerDto> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_UPDATE);
  // The schema has no code or balance fields, so they cannot be changed here.
  const { id, ...fields } = updateCustomerSchema.parse(raw);
  const ip = await clientIp();

  const updated = await withTransaction(async (session) => {
    const customer = await loadForUpdate(id, session);
    if (customer.archivedAt) {
      throw new AppError("Archived customers are read-only. Unarchive the customer first.", 400, "CUSTOMER_ARCHIVED");
    }
    const before = auditProfile(customer as unknown as CustomerLike);
    customer.set({ ...fields, updatedBy: actor.sub });
    await customer.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: "customer.update",
      entityType: "Customer",
      entityId: id,
      oldData: before,
      newData: auditProfile(customer as unknown as CustomerLike),
      ipAddress: ip,
      session,
    });
    return customer;
  });
  return toCustomerDto(updated as unknown as CustomerLike, canSeeBalances(actor));
}

export async function setCustomerActive(raw: unknown): Promise<CustomerDto> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_ARCHIVE);
  const input = setCustomerActiveSchema.parse(raw);
  const ip = await clientIp();

  const updated = await withTransaction(async (session) => {
    const customer = await loadForUpdate(input.id, session);
    if (customer.archivedAt) {
      throw new AppError("Unarchive the customer before changing its status.", 400, "CUSTOMER_ARCHIVED");
    }
    if (customer.isActive === input.isActive) return customer;
    customer.isActive = input.isActive;
    customer.set("updatedBy", actor.sub);
    await customer.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: input.isActive ? "customer.activate" : "customer.deactivate",
      entityType: "Customer",
      entityId: input.id,
      oldData: { isActive: !input.isActive },
      newData: { isActive: input.isActive },
      ipAddress: ip,
      session,
    });
    return customer;
  });
  return toCustomerDto(updated as unknown as CustomerLike, canSeeBalances(actor));
}

/**
 * Archiving hides a customer and makes it read-only while keeping its full
 * history. Only a settled account (balance exactly zero) can be archived, so
 * no receivable or advance disappears from view.
 */
export async function setCustomerArchived(raw: unknown): Promise<CustomerDto> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_ARCHIVE);
  const input = setCustomerArchivedSchema.parse(raw);
  const ip = await clientIp();

  const updated = await withTransaction(async (session) => {
    const customer = await loadForUpdate(input.id, session);
    if (!!customer.archivedAt === input.archived) return customer;
    if (input.archived) {
      if (!money(customer.balance as unknown as MoneyInput).isZero()) {
        throw new ConflictError(
          `This customer's balance is ${amountToString(customer.balance as unknown as MoneyInput)}. Only a settled account (balance 0.00) can be archived.`
        );
      }
      customer.archivedAt = new Date();
      customer.isActive = false;
    } else {
      customer.archivedAt = null;
    }
    customer.set("updatedBy", actor.sub);
    await customer.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: input.archived ? "customer.archive" : "customer.unarchive",
      entityType: "Customer",
      entityId: input.id,
      newData: { archived: input.archived },
      ipAddress: ip,
      session,
    });
    return customer;
  });
  return toCustomerDto(updated as unknown as CustomerLike, canSeeBalances(actor));
}

/**
 * Soft-deletes a customer created by mistake. Refused once the customer has
 * any ledger entry: financial history is never removed (archive instead).
 */
export async function deleteCustomer(id: string): Promise<void> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_ARCHIVE);
  const customerId = objectIdSchema.parse(id);
  const ip = await clientIp();

  await withTransaction(async (session) => {
    const customer = await loadForUpdate(customerId, session);
    const hasHistory =
      (customer.ledgerEntryCount ?? 0) > 0 ||
      !!(await CustomerLedgerEntry.exists({ customerId }).session(session));
    if (hasHistory) {
      throw new ConflictError(
        "This customer has financial ledger entries and cannot be deleted. Archive the customer instead."
      );
    }
    customer.deletedAt = new Date();
    customer.isActive = false;
    customer.set("updatedBy", actor.sub);
    await customer.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: "customer.delete",
      entityType: "Customer",
      entityId: customerId,
      oldData: auditProfile(customer as unknown as CustomerLike),
      ipAddress: ip,
      session,
    });
  });
}
