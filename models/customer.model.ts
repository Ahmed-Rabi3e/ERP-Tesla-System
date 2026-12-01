import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { CUSTOMER_CURRENCY, CUSTOMER_TYPES } from "@/lib/customers/constants";

const ZERO = () => mongoose.Types.Decimal128.fromString("0.00");

/**
 * Customer master record plus a cached balance.
 *
 * The cached figures (balance, totalDebit, totalCredit) are written only by
 * the customer ledger service, with $inc on Decimal128 inside the same
 * transaction as the ledger entry. Profile updates never touch them.
 *
 * Lifecycle: active ⇄ inactive; archived (read-only, hidden from the default
 * list, history kept; requires a zero balance); deleted (soft, only for a
 * customer that never had a ledger entry).
 */
const customerSchema = new Schema(
  {
    /** CUS-000001 or a validated manual code; immutable, never reused. */
    code: { type: String, required: true, trim: true, uppercase: true },
    type: { type: String, enum: CUSTOMER_TYPES, required: true },
    name: { type: String, required: true, trim: true },
    /** Contact person for companies. */
    contactPerson: { type: String, default: "", trim: true },
    phone: { type: String, required: true, trim: true },
    altPhone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    address: { type: String, default: "", trim: true },
    city: { type: String, default: "", trim: true },
    taxRegistrationNumber: { type: String, default: "", trim: true },
    commercialRegistrationNumber: { type: String, default: "", trim: true },
    notes: { type: String, default: "", trim: true },
    currency: { type: String, default: CUSTOMER_CURRENCY },
    isActive: { type: Boolean, default: true },
    archivedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },

    balance: { type: Schema.Types.Decimal128, required: true, default: ZERO },
    totalDebit: { type: Schema.Types.Decimal128, required: true, default: ZERO },
    totalCredit: { type: Schema.Types.Decimal128, required: true, default: ZERO },
    ledgerEntryCount: { type: Number, default: 0, min: 0 },
    lastEntryAt: { type: Date, default: null },

    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

customerSchema.index({ code: 1 }, { unique: true, name: "code_unique" });
customerSchema.index({ deletedAt: 1, archivedAt: 1, isActive: 1, name: 1 });
customerSchema.index({ phone: 1 });
customerSchema.index({ altPhone: 1 });
customerSchema.index({ email: 1 });
customerSchema.index({ taxRegistrationNumber: 1 });
customerSchema.index({ balance: -1 });
customerSchema.index({ createdAt: -1 });

export type CustomerDocument = InferSchemaType<typeof customerSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Customer: Model<CustomerDocument> =
  mongoose.models.Customer ?? mongoose.model<CustomerDocument>("Customer", customerSchema);
