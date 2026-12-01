import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import {
  CUSTOMER_CURRENCY,
  LEDGER_DIRECTIONS,
  LEDGER_ENTRY_TYPES,
} from "@/lib/customers/constants";

/**
 * The customer financial ledger: the source of truth for what a customer owes.
 *
 *   balance = Σ DEBIT amounts − Σ CREDIT amounts
 *
 * Amounts are positive Decimal128 values; the direction carries the sign.
 * Entries are append-only: a mistake is corrected by a REVERSAL entry
 * (opposite direction, same amount) that points at the original through
 * `reversalOfId`. The original is never modified.
 */
const customerLedgerEntrySchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
    /** Human-readable, unique: CL-000001. */
    referenceNumber: { type: String, required: true },
    entryType: { type: String, enum: LEDGER_ENTRY_TYPES, required: true },
    direction: { type: String, enum: LEDGER_DIRECTIONS, required: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, required: true, default: CUSTOMER_CURRENCY },
    description: { type: String, required: true, trim: true },
    /** Business date of the entry (e.g. the as-of date of an opening balance). */
    entryDate: { type: Date, required: true },
    /** Origin of the entry: MANUAL now; SALES_INVOICE, RECEIPT … later. */
    sourceType: { type: String, required: true, default: "MANUAL" },
    sourceId: { type: Schema.Types.ObjectId, default: null },
    /** External document number (e.g. the paper voucher). */
    externalReference: { type: String, default: "", trim: true },
    /** The entry this one reverses (REVERSAL entries only). */
    reversalOfId: { type: Schema.Types.ObjectId, ref: "CustomerLedgerEntry", default: null },
    /** Client-supplied key that makes a submission safe to retry. */
    idempotencyKey: { type: String, default: null },
    /** Customer balance right after this entry. */
    balanceAfter: { type: Schema.Types.Decimal128, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

customerLedgerEntrySchema.index({ referenceNumber: 1 }, { unique: true, name: "reference_unique" });
customerLedgerEntrySchema.index({ customerId: 1, entryDate: -1, createdAt: -1, _id: -1 });
customerLedgerEntrySchema.index({ customerId: 1, entryType: 1 });
/** An entry can be reversed at most once, enforced by the database. */
customerLedgerEntrySchema.index(
  { reversalOfId: 1 },
  {
    unique: true,
    name: "one_reversal_per_entry",
    partialFilterExpression: { reversalOfId: { $type: "objectId" } },
  }
);
/** A retried submission cannot post twice. */
customerLedgerEntrySchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    name: "idempotency_key_unique",
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  }
);
/** A business document (future invoice, receipt …) posts each entry type once. */
customerLedgerEntrySchema.index(
  { sourceType: 1, sourceId: 1, entryType: 1 },
  {
    unique: true,
    name: "one_posting_per_source",
    partialFilterExpression: { sourceId: { $type: "objectId" } },
  }
);

const IMMUTABLE_MESSAGE = "Customer ledger entries are immutable.";
for (const operation of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "findOneAndDelete",
  "replaceOne",
  "deleteOne",
  "deleteMany",
] as const) {
  customerLedgerEntrySchema.pre(operation, function () {
    throw new Error(IMMUTABLE_MESSAGE);
  });
}
customerLedgerEntrySchema.pre("save", function () {
  if (!this.isNew) throw new Error(IMMUTABLE_MESSAGE);
});
customerLedgerEntrySchema.pre("deleteOne", { document: true, query: false }, function () {
  throw new Error(IMMUTABLE_MESSAGE);
});
customerLedgerEntrySchema.pre("bulkWrite", function (next, operations: unknown[]) {
  const onlyInserts = operations.every(
    (operation) => typeof operation === "object" && operation !== null && "insertOne" in operation
  );
  if (!onlyInserts) throw new Error(IMMUTABLE_MESSAGE);
  next();
});

export type CustomerLedgerEntryDocument = InferSchemaType<typeof customerLedgerEntrySchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CustomerLedgerEntry: Model<CustomerLedgerEntryDocument> =
  mongoose.models.CustomerLedgerEntry ??
  mongoose.model<CustomerLedgerEntryDocument>("CustomerLedgerEntry", customerLedgerEntrySchema);
