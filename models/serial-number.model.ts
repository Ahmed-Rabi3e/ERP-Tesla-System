import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { SERIAL_STATUSES } from "@/lib/inventory/constants";

/**
 * One physical unit of a serialized product. Serial numbers are unique per
 * product for ever: a consumed or written-off unit keeps its record, so the
 * same serial cannot be received twice.
 */
const serialNumberSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    serial: { type: String, required: true, trim: true, uppercase: true },
    status: { type: String, enum: SERIAL_STATUSES, required: true, default: "IN_STOCK" },
    /** Current location while IN_STOCK; null after it leaves company stock. */
    locationId: { type: Schema.Types.ObjectId, ref: "Location", default: null },
    lastMovementId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true }
);

serialNumberSchema.index({ productId: 1, serial: 1 }, { unique: true });
serialNumberSchema.index({ productId: 1, locationId: 1, status: 1 });

export type SerialNumberDocument = InferSchemaType<typeof serialNumberSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const SerialNumber: Model<SerialNumberDocument> =
  mongoose.models.SerialNumber ??
  mongoose.model<SerialNumberDocument>("SerialNumber", serialNumberSchema);
