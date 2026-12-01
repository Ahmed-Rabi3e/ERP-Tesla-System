import mongoose, { Schema, type Model } from "mongoose";

/**
 * Named, monotonically increasing sequences (customer codes, ledger reference
 * numbers, later invoice numbers). Incremented atomically with $inc.
 */
const counterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { versionKey: false }
);

export type CounterDocument = { _id: string; seq: number };

export const Counter: Model<CounterDocument> =
  mongoose.models.Counter ?? mongoose.model<CounterDocument>("Counter", counterSchema);
