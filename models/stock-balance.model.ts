import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * Cached stock per product and location, derived from the ledger.
 *
 * Only the inventory service changes it, inside the same transaction as the
 * ledger entry, using conditional `$inc` updates that can never take the
 * quantity below zero. It can always be rebuilt from the ledger and is checked
 * by the reconciliation report.
 */
const stockBalanceSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    locationId: { type: Schema.Types.ObjectId, ref: "Location", required: true },
    quantity: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: { createdAt: false, updatedAt: true } }
);

stockBalanceSchema.index({ productId: 1, locationId: 1 }, { unique: true });
stockBalanceSchema.index({ locationId: 1, quantity: 1 });

export type StockBalanceDocument = InferSchemaType<typeof stockBalanceSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const StockBalance: Model<StockBalanceDocument> =
  mongoose.models.StockBalance ??
  mongoose.model<StockBalanceDocument>("StockBalance", stockBalanceSchema);

/**
 * Company-wide quantity and moving weighted-average cost per product.
 *
 * Receipts (and positive adjustments) blend their unit cost into the average:
 *   newAvg = (qty * avg + receivedQty * unitCost) / (qty + receivedQty)
 * Outflows (consumption, negative adjustments) leave the average unchanged;
 * transfers change neither quantity nor average. Inventory value is
 * quantity * averageCost, summed over products.
 */
const productValuationSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    quantity: { type: Number, required: true, default: 0, min: 0 },
    averageCost: { type: Schema.Types.Decimal128, required: true },
  },
  { timestamps: { createdAt: false, updatedAt: true } }
);

productValuationSchema.index({ productId: 1 }, { unique: true });

export type ProductValuationDocument = InferSchemaType<typeof productValuationSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ProductValuation: Model<ProductValuationDocument> =
  mongoose.models.ProductValuation ??
  mongoose.model<ProductValuationDocument>("ProductValuation", productValuationSchema);
