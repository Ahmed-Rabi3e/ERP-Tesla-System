import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * Two-level category tree (e.g. Devices → CBC). `parentId` is null for
 * top-level categories. Categories are soft-deleted, never removed, because
 * products reference them.
 */
const productCategorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Unique among non-deleted categories; child slugs include the parent's. */
    slug: { type: String, required: true, trim: true, lowercase: true },
    parentId: {
      type: Schema.Types.ObjectId,
      ref: "ProductCategory",
      default: null,
    },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

productCategorySchema.index(
  { slug: 1 },
  {
    name: "slug_unique_not_deleted",
    unique: true,
    partialFilterExpression: { deletedAt: { $type: "null" } },
  }
);
productCategorySchema.index({ parentId: 1, sortOrder: 1 });

export type ProductCategoryDocument = InferSchemaType<typeof productCategorySchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ProductCategory: Model<ProductCategoryDocument> =
  mongoose.models.ProductCategory ??
  mongoose.model<ProductCategoryDocument>("ProductCategory", productCategorySchema);
