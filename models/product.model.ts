import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { PRODUCT_TYPES } from "@/lib/product/constants";

export { PRODUCT_TYPES, type ProductType } from "@/lib/product/constants";

/**
 * Product master data only. There is intentionally no stock field: stock
 * quantities will be derived from the inventory ledger (Phase 2, step 2).
 * Prices are Decimal128; never use JS numbers for money.
 */
const productSchema = new Schema(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    type: { type: String, enum: PRODUCT_TYPES, required: true },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "ProductCategory",
      required: true,
    },
    brand: { type: String, default: "", trim: true },
    model: { type: String, default: "", trim: true },
    unit: { type: String, default: "pcs", trim: true },
    listPrice: { type: Schema.Types.Decimal128, required: true },
    costPrice: { type: Schema.Types.Decimal128, required: true },
    currency: { type: String, default: "EGP", uppercase: true, trim: true },
    /** Devices tracked by serial number (used by inventory later). */
    isSerialized: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

productSchema.index(
  { sku: 1 },
  {
    name: "sku_unique_not_deleted",
    unique: true,
    partialFilterExpression: { deletedAt: { $type: "null" } },
  }
);
productSchema.index({ categoryId: 1, isActive: 1 });
productSchema.index(
  { name: "text", sku: "text", brand: "text", model: "text" },
  { name: "product_text" }
);

export type ProductDocument = InferSchemaType<typeof productSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Product: Model<ProductDocument> =
  mongoose.models.Product ?? mongoose.model<ProductDocument>("Product", productSchema);
