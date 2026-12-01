import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { ENTRY_TYPES, MOVEMENT_TYPES } from "@/lib/inventory/constants";

/**
 * The inventory ledger: the source of truth for stock.
 *
 * Each document is one signed quantity change at one location. A transfer is
 * two entries (out + in) sharing a `movementId`, so it never changes the
 * company total; consumption and negative adjustments are single negative
 * entries. Entries are append-only: corrections are new adjustment entries.
 */
const inventoryTransactionSchema = new Schema(
  {
    /** Groups the entries of one business operation (both legs of a transfer). */
    movementId: { type: Schema.Types.ObjectId, required: true },
    movementType: { type: String, enum: MOVEMENT_TYPES, required: true },
    entryType: { type: String, enum: ENTRY_TYPES, required: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    locationId: { type: Schema.Types.ObjectId, ref: "Location", required: true },
    /** The other side of a transfer (source for IN, destination for OUT). */
    counterpartLocationId: { type: Schema.Types.ObjectId, ref: "Location", default: null },
    /** Signed whole units: positive adds stock at `locationId`, negative removes it. */
    quantity: {
      type: Number,
      required: true,
      validate: {
        validator: (value: number) => Number.isInteger(value) && value !== 0,
        message: "Quantity must be a non-zero whole number.",
      },
    },
    /** Stock at this location for this product right after the entry. */
    balanceAfter: { type: Number, required: true, min: 0 },
    /** Cost per unit used for valuation (receipt cost, or average cost at the time). */
    unitCost: { type: Schema.Types.Decimal128, required: true },
    serialNumbers: { type: [String], default: [] },
    reason: { type: String, default: "", trim: true },
    /** External reference such as a supplier delivery note or job number. */
    reference: { type: String, default: "", trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

inventoryTransactionSchema.index({ productId: 1, createdAt: -1, _id: -1 });
inventoryTransactionSchema.index({ locationId: 1, createdAt: -1, _id: -1 });
inventoryTransactionSchema.index({ movementId: 1 });
inventoryTransactionSchema.index({ productId: 1, locationId: 1 });
inventoryTransactionSchema.index({ serialNumbers: 1 }, { sparse: true });

/**
 * Immutability: block every Mongoose path that could change or remove an
 * entry. (Raw driver access bypasses Mongoose; application code never does
 * that, and the database user for production should not grant it either.)
 */
const IMMUTABLE_MESSAGE = "Inventory ledger entries are immutable.";
const blockedQueries = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "findOneAndDelete",
  "replaceOne",
  "deleteOne",
  "deleteMany",
] as const;
for (const operation of blockedQueries) {
  inventoryTransactionSchema.pre(operation, function () {
    throw new Error(IMMUTABLE_MESSAGE);
  });
}
inventoryTransactionSchema.pre("save", function () {
  if (!this.isNew) throw new Error(IMMUTABLE_MESSAGE);
});
inventoryTransactionSchema.pre(
  "deleteOne",
  { document: true, query: false },
  function () {
    throw new Error(IMMUTABLE_MESSAGE);
  }
);
inventoryTransactionSchema.pre("bulkWrite", function (next, operations: unknown[]) {
  const onlyInserts = operations.every(
    (operation) => typeof operation === "object" && operation !== null && "insertOne" in operation
  );
  if (!onlyInserts) throw new Error(IMMUTABLE_MESSAGE);
  next();
});

export type InventoryTransactionDocument = InferSchemaType<typeof inventoryTransactionSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const InventoryTransaction: Model<InventoryTransactionDocument> =
  mongoose.models.InventoryTransaction ??
  mongoose.model<InventoryTransactionDocument>("InventoryTransaction", inventoryTransactionSchema);
