import mongoose from "mongoose";
import { connectDb, withTransaction } from "@/lib/db/mongoose";
import { ensureSequence, formatSequence, nextSequence } from "@/lib/db/sequence";
import { Customer } from "@/models/customer.model";
import { CustomerLedgerEntry } from "@/models/customer-ledger-entry.model";
import { User } from "@/models/user.model";
import { requirePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { SessionPayload } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { clientIp } from "@/lib/request-ip";
import { money, type MoneyInput } from "@/lib/money";
import type { LedgerDirection, LedgerEntryType } from "@/lib/customers/constants";
import { AppError, ConflictError, NotFoundError, isDuplicateKeyError } from "@/lib/errors";
import { objectIdSchema } from "@/validations/auth";
import {
  ledgerHistorySchema,
  postLedgerEntrySchema,
  reverseLedgerEntrySchema,
} from "@/validations/customer";
import { amountToString, canSeeBalances } from "@/services/customer.service";

export const LEDGER_REFERENCE_SEQUENCE = "customer-ledger";

const d128 = (value: string) => mongoose.Types.Decimal128.fromString(value);

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

type EntryLike = {
  _id: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  referenceNumber: string;
  entryType: string;
  direction: string;
  amount: MoneyInput;
  currency: string;
  description: string;
  entryDate: Date;
  sourceType: string;
  sourceId?: mongoose.Types.ObjectId | null;
  externalReference?: string | null;
  reversalOfId?: mongoose.Types.ObjectId | null;
  balanceAfter: MoneyInput;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
};

export type LedgerEntryDto = ReturnType<typeof toEntryDto>;

function toEntryDto(
  entry: EntryLike,
  extras: {
    userName?: string;
    reversedBy?: { id: string; referenceNumber: string } | null;
    reversalOf?: { id: string; referenceNumber: string } | null;
  } = {}
) {
  return {
    id: entry._id.toString(),
    customerId: entry.customerId.toString(),
    referenceNumber: entry.referenceNumber,
    entryType: entry.entryType as LedgerEntryType,
    direction: entry.direction as LedgerDirection,
    /** Exact decimal string, e.g. "1250.50"; never a JS number. */
    amount: amountToString(entry.amount),
    currency: entry.currency,
    description: entry.description,
    entryDate: entry.entryDate,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId ? entry.sourceId.toString() : null,
    externalReference: entry.externalReference ?? "",
    reversalOfId: entry.reversalOfId ? entry.reversalOfId.toString() : null,
    balanceAfter: amountToString(entry.balanceAfter),
    createdBy: extras.userName ?? entry.createdBy.toString(),
    createdAt: entry.createdAt ?? null,
    reversedBy: extras.reversedBy ?? null,
    reversalOf: extras.reversalOf ?? null,
  };
}

export type PostingResult = { entry: LedgerEntryDto; duplicate: boolean };

// ---------------------------------------------------------------------------
// Posting engine (shared by every entry type, now and in later phases)
// ---------------------------------------------------------------------------

type PostingInput = {
  actor: SessionPayload;
  customerId: string;
  entryType: LedgerEntryType;
  direction: LedgerDirection;
  /** Canonical positive decimal string, e.g. "1250.50". */
  amount: string;
  description: string;
  entryDate: Date;
  sourceType: string;
  sourceId?: mongoose.Types.ObjectId | null;
  externalReference?: string;
  reversalOfId?: mongoose.Types.ObjectId | null;
  idempotencyKey?: string;
  auditAction: string;
  /** Extra checks that must run inside the transaction. */
  guard?: (customer: { _id: mongoose.Types.ObjectId }, session: mongoose.ClientSession) => Promise<void>;
};

/**
 * Posts one immutable entry:
 *   1. load and validate the customer (inside the transaction)
 *   2. update the cached Decimal128 balance with $inc (exact decimal arithmetic
 *      in MongoDB); this write also serializes concurrent postings for the
 *      same customer, because MongoDB lets only one open transaction modify a
 *      document; the other is retried by withTransaction on fresh data
 *   3. insert the ledger entry (with the balance after it)
 *   4. insert the audit record
 * All in one transaction: any failure rolls everything back.
 */
async function postEntry(input: PostingInput): Promise<PostingResult> {
  if (input.idempotencyKey) {
    const existing = await findByIdempotencyKey(input.idempotencyKey, input.customerId);
    if (existing) return { entry: existing, duplicate: true };
  }
  const ip = await clientIp();
  await ensureSequence(LEDGER_REFERENCE_SEQUENCE);
  const signed = input.direction === "DEBIT" ? input.amount : `-${input.amount}`;

  try {
    const entry = await withTransaction(async (session) => {
      const customer = await Customer.findOne({ _id: input.customerId, deletedAt: null })
        .select("archivedAt currency")
        .session(session)
        .lean();
      if (!customer) throw new NotFoundError("Customer not found.");
      if (customer.archivedAt) {
        throw new AppError("Archived customers are read-only. Unarchive the customer first.", 400, "CUSTOMER_ARCHIVED");
      }
      await input.guard?.(customer, session);

      const updated = await Customer.findOneAndUpdate(
        { _id: customer._id },
        {
          $inc: {
            balance: d128(signed),
            [input.direction === "DEBIT" ? "totalDebit" : "totalCredit"]: d128(input.amount),
            ledgerEntryCount: 1,
          },
          $set: { lastEntryAt: new Date() },
        },
        { new: true, session }
      ).lean();

      const referenceNumber = formatSequence("CL", await nextSequence(LEDGER_REFERENCE_SEQUENCE, session));
      const [created] = await CustomerLedgerEntry.create(
        [
          {
            customerId: customer._id,
            referenceNumber,
            entryType: input.entryType,
            direction: input.direction,
            amount: d128(input.amount),
            currency: customer.currency ?? "EGP",
            description: input.description,
            entryDate: input.entryDate,
            sourceType: input.sourceType,
            sourceId: input.sourceId ?? null,
            externalReference: input.externalReference ?? "",
            reversalOfId: input.reversalOfId ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            balanceAfter: updated!.balance,
            createdBy: input.actor.sub,
          },
        ],
        { session }
      );

      await writeAuditLog({
        userId: input.actor.sub,
        action: input.auditAction,
        entityType: "CustomerLedgerEntry",
        entityId: created._id.toString(),
        newData: {
          customerId: input.customerId,
          referenceNumber,
          entryType: input.entryType,
          direction: input.direction,
          amount: input.amount,
          description: input.description,
          reversalOfId: input.reversalOfId?.toString() ?? null,
          balanceAfter: amountToString(updated!.balance as unknown as MoneyInput),
        },
        ipAddress: ip,
        session,
      });
      return created;
    });
    return { entry: toEntryDto(entry as unknown as EntryLike), duplicate: false };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const message = String((error as { message?: string }).message ?? "");
      if (message.includes("idempotency_key_unique") && input.idempotencyKey) {
        const existing = await findByIdempotencyKey(input.idempotencyKey, input.customerId);
        if (existing) return { entry: existing, duplicate: true };
      }
      if (message.includes("one_reversal_per_entry")) {
        throw new ConflictError("This entry has already been reversed.");
      }
      if (message.includes("one_posting_per_source")) {
        throw new ConflictError("This document has already been posted to the customer ledger.");
      }
    }
    throw error;
  }
}

async function findByIdempotencyKey(key: string, customerId: string) {
  await connectDb();
  const existing = await CustomerLedgerEntry.findOne({ idempotencyKey: key }).lean();
  if (!existing) return null;
  if (existing.customerId.toString() !== customerId) {
    throw new ConflictError("This submission key was already used for another customer.");
  }
  return toEntryDto(existing as unknown as EntryLike);
}

function parseEntryDate(value: string | undefined): Date {
  if (!value) return new Date();
  const date = new Date(`${value}T00:00:00.000Z`);
  const endOfToday = new Date();
  endOfToday.setUTCHours(23, 59, 59, 999);
  if (date > endOfToday) throw new AppError("The entry date cannot be in the future.", 400, "FUTURE_DATE");
  return date;
}

// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------

/**
 * Opening balance, manual debit adjustment, or manual credit adjustment.
 * Debit = the customer owes more; credit = the customer owes less (or has an
 * advance when the balance goes below zero; negative balances are allowed).
 */
export async function postLedgerEntry(raw: unknown): Promise<PostingResult> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_LEDGER_POST);
  const input = postLedgerEntrySchema.parse(raw);
  const direction: LedgerDirection =
    input.kind === "OPENING_BALANCE" ? input.direction! : input.kind === "DEBIT_ADJUSTMENT" ? "DEBIT" : "CREDIT";

  return postEntry({
    actor,
    customerId: input.customerId,
    entryType: input.kind,
    direction,
    amount: input.amount,
    description: input.description,
    entryDate: parseEntryDate(input.entryDate),
    sourceType: "MANUAL",
    externalReference: input.externalReference,
    idempotencyKey: input.idempotencyKey,
    auditAction: `customer-ledger.${input.kind.toLowerCase()}`,
    guard:
      input.kind === "OPENING_BALANCE"
        ? async (customer, session) => {
            // Only one opening balance may be in effect; a reversed one may be replaced.
            const openings = await CustomerLedgerEntry.find({
              customerId: customer._id,
              entryType: "OPENING_BALANCE",
            })
              .select("_id")
              .session(session)
              .lean();
            if (openings.length === 0) return;
            const reversed = await CustomerLedgerEntry.countDocuments({
              reversalOfId: { $in: openings.map((o) => o._id) },
            }).session(session);
            if (reversed < openings.length) {
              throw new ConflictError(
                "This customer already has an opening balance. Reverse it first, or post an adjustment."
              );
            }
          }
        : undefined,
  });
}

/**
 * Reverses a posted entry with a new entry in the opposite direction for the
 * same amount. The original stays untouched. Each entry can be reversed once
 * (checked here, and enforced by a unique index under concurrency); a
 * reversal itself cannot be reversed.
 */
export async function reverseLedgerEntry(raw: unknown): Promise<PostingResult> {
  const actor = await requirePermission(PERMISSIONS.CUSTOMERS_LEDGER_REVERSE);
  const input = reverseLedgerEntrySchema.parse(raw);
  await connectDb();

  const original = await CustomerLedgerEntry.findById(input.entryId).lean();
  if (!original) throw new NotFoundError("Ledger entry not found.");

  return postEntry({
    actor,
    customerId: original.customerId.toString(),
    entryType: "REVERSAL",
    direction: original.direction === "DEBIT" ? "CREDIT" : "DEBIT",
    amount: amountToString(original.amount as unknown as MoneyInput),
    description: `Reversal of ${original.referenceNumber}: ${input.reason}`,
    entryDate: new Date(),
    sourceType: "REVERSAL",
    reversalOfId: original._id,
    idempotencyKey: input.idempotencyKey,
    auditAction: "customer-ledger.reversal",
    guard: async (_customer, session) => {
      if (original.entryType === "REVERSAL") {
        throw new AppError(
          "A reversal cannot itself be reversed. Post a new adjustment instead.",
          400,
          "REVERSE_REVERSAL"
        );
      }
      if (await CustomerLedgerEntry.exists({ reversalOfId: original._id }).session(session)) {
        throw new ConflictError("This entry has already been reversed.");
      }
    },
  });
}

/** Paginated ledger history with filters (date range, entry type, direction). */
export async function getCustomerLedger(raw: unknown) {
  const session = await requirePermission(PERMISSIONS.CUSTOMERS_LEDGER_READ);
  const input = ledgerHistorySchema.parse(raw);
  await connectDb();
  const customer = await Customer.findOne({ _id: input.customerId, deletedAt: null })
    .select("_id currency")
    .lean();
  if (!customer) throw new NotFoundError("Customer not found.");

  const filter: Record<string, unknown> = { customerId: customer._id };
  if (input.entryType) filter.entryType = input.entryType;
  if (input.direction) filter.direction = input.direction;
  if (input.dateFrom || input.dateTo) {
    const range: Record<string, Date> = {};
    if (input.dateFrom) range.$gte = new Date(`${input.dateFrom}T00:00:00.000Z`);
    if (input.dateTo) range.$lte = new Date(`${input.dateTo}T23:59:59.999Z`);
    filter.entryDate = range;
  }

  const [entries, total, totals] = await Promise.all([
    CustomerLedgerEntry.find(filter)
      .sort({ entryDate: -1, createdAt: -1, _id: -1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .lean(),
    CustomerLedgerEntry.countDocuments(filter),
    // Decimal128 sums computed by MongoDB (exact).
    CustomerLedgerEntry.aggregate<{ _id: string; total: mongoose.Types.Decimal128 }>([
      { $match: filter },
      { $group: { _id: "$direction", total: { $sum: "$amount" } } },
    ]),
  ]);

  const ids = entries.map((e) => e._id);
  const [reversals, originals, users] = await Promise.all([
    CustomerLedgerEntry.find({ reversalOfId: { $in: ids } }).select("reversalOfId referenceNumber").lean(),
    CustomerLedgerEntry.find({
      _id: { $in: entries.flatMap((e) => (e.reversalOfId ? [e.reversalOfId] : [])) },
    })
      .select("referenceNumber")
      .lean(),
    User.find({ _id: { $in: entries.map((e) => e.createdBy) } }).select("name").lean(),
  ]);

  const sumFor = (direction: LedgerDirection) =>
    amountToString(totals.find((t) => t._id === direction)?.total as unknown as MoneyInput);

  const showBalances = canSeeBalances(session);
  return {
    items: entries.map((entry) => {
      const reversal = reversals.find((r) => r.reversalOfId?.equals(entry._id));
      const original = entry.reversalOfId ? originals.find((o) => o._id.equals(entry.reversalOfId!)) : null;
      const dto = toEntryDto(entry as unknown as EntryLike, {
        userName: users.find((u) => u._id.equals(entry.createdBy))?.name ?? "Unknown user",
        reversedBy: reversal ? { id: reversal._id.toString(), referenceNumber: reversal.referenceNumber } : null,
        reversalOf: original ? { id: original._id.toString(), referenceNumber: original.referenceNumber } : null,
      });
      // The running balance reveals the account balance.
      return { ...dto, balanceAfter: showBalances ? dto.balanceAfter : null };
    }),
    /** Totals of the filtered entries (all pages). */
    filteredDebit: sumFor("DEBIT"),
    filteredCredit: sumFor("CREDIT"),
    total,
    page: input.page,
    pageSize: input.pageSize,
    pageCount: Math.max(1, Math.ceil(total / input.pageSize)),
    showBalances,
  };
}

/** Cached balance and totals (exact strings). */
export async function getCustomerBalance(customerId: string) {
  await requirePermission(PERMISSIONS.CUSTOMERS_BALANCE_READ);
  const id = objectIdSchema.parse(customerId);
  await connectDb();
  const customer = await Customer.findOne({ _id: id, deletedAt: null })
    .select("balance totalDebit totalCredit ledgerEntryCount lastEntryAt currency")
    .lean();
  if (!customer) throw new NotFoundError("Customer not found.");
  return {
    customerId: id,
    currency: customer.currency ?? "EGP",
    balance: amountToString(customer.balance as unknown as MoneyInput),
    totalDebit: amountToString(customer.totalDebit as unknown as MoneyInput),
    totalCredit: amountToString(customer.totalCredit as unknown as MoneyInput),
    entryCount: customer.ledgerEntryCount ?? 0,
    lastEntryAt: customer.lastEntryAt ?? null,
  };
}

export type CustomerReconciliationIssue = {
  customerId: string;
  code: string;
  name: string;
  field: "balance" | "totalDebit" | "totalCredit" | "ledgerEntryCount";
  ledger: string;
  stored: string;
};

/**
 * Recomputes every customer's totals from the ledger (Decimal128 sums in
 * MongoDB) and compares them with the cached values. Read-only: it reports
 * mismatches and never changes balances or entries.
 */
export async function reconcileCustomerBalances(options: { customerId?: string } = {}) {
  await requirePermission(PERMISSIONS.CUSTOMERS_LEDGER_RECONCILE);
  await connectDb();
  const match: Record<string, unknown> = {};
  const customerFilter: Record<string, unknown> = { deletedAt: null };
  if (options.customerId) {
    const id = new mongoose.Types.ObjectId(objectIdSchema.parse(options.customerId));
    match.customerId = id;
    customerFilter._id = id;
  }

  const [sums, customers] = await Promise.all([
    CustomerLedgerEntry.aggregate<{
      _id: mongoose.Types.ObjectId;
      debit: mongoose.Types.Decimal128;
      credit: mongoose.Types.Decimal128;
      count: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: "$customerId",
          debit: { $sum: { $cond: [{ $eq: ["$direction", "DEBIT"] }, "$amount", { $toDecimal: "0" }] } },
          credit: { $sum: { $cond: [{ $eq: ["$direction", "CREDIT"] }, "$amount", { $toDecimal: "0" }] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Customer.find(customerFilter)
      .select("code name balance totalDebit totalCredit ledgerEntryCount")
      .lean(),
  ]);

  const issues: CustomerReconciliationIssue[] = [];
  for (const customer of customers) {
    const sum = sums.find((s) => s._id.equals(customer._id));
    const debit = money((sum?.debit ?? "0") as MoneyInput);
    const credit = money((sum?.credit ?? "0") as MoneyInput);
    const expected = {
      balance: debit.minus(credit),
      totalDebit: debit,
      totalCredit: credit,
    };
    for (const field of ["balance", "totalDebit", "totalCredit"] as const) {
      const stored = money(customer[field] as unknown as MoneyInput);
      if (!stored.eq(expected[field])) {
        issues.push({
          customerId: customer._id.toString(),
          code: customer.code,
          name: customer.name,
          field,
          ledger: amountToString(expected[field]),
          stored: amountToString(stored),
        });
      }
    }
    if ((customer.ledgerEntryCount ?? 0) !== (sum?.count ?? 0)) {
      issues.push({
        customerId: customer._id.toString(),
        code: customer.code,
        name: customer.name,
        field: "ledgerEntryCount",
        ledger: String(sum?.count ?? 0),
        stored: String(customer.ledgerEntryCount ?? 0),
      });
    }
  }
  // Entries pointing at customers that no longer exist (should never happen).
  for (const sum of sums) {
    if (!customers.some((c) => c._id.equals(sum._id)) && !options.customerId) {
      const exists = await Customer.exists({ _id: sum._id });
      if (!exists) {
        issues.push({
          customerId: sum._id.toString(),
          code: "?",
          name: "Missing customer",
          field: "balance",
          ledger: amountToString(money(sum.debit as unknown as MoneyInput).minus(money(sum.credit as unknown as MoneyInput))),
          stored: "0.00",
        });
      }
    }
  }

  return { checkedAt: new Date(), customersChecked: customers.length, issues };
}
