import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { LOCATION_TYPES } from "@/lib/inventory/constants";

/**
 * A place where company stock is held: a warehouse or an engineer's bag.
 * An engineer bag is company inventory (not external) linked to one ENGINEER
 * user. Locations with stock or history cannot be deleted, only deactivated
 * once empty.
 */
const locationSchema = new Schema(
  {
    /** Stable identifier such as WH-MAIN or ENG-AHMED; immutable after creation. */
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: LOCATION_TYPES, required: true },
    /** Required for ENGINEER locations; one bag per engineer. */
    engineerId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, default: "", trim: true },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

locationSchema.index(
  { code: 1 },
  {
    name: "code_unique_not_deleted",
    unique: true,
    partialFilterExpression: { deletedAt: { $type: "null" } },
  }
);
locationSchema.index(
  { engineerId: 1 },
  {
    name: "one_bag_per_engineer",
    unique: true,
    partialFilterExpression: { type: "ENGINEER", deletedAt: { $type: "null" } },
  }
);
locationSchema.index({ type: 1, isActive: 1 });

export type LocationDocument = InferSchemaType<typeof locationSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Location: Model<LocationDocument> =
  mongoose.models.Location ?? mongoose.model<LocationDocument>("Location", locationSchema);
