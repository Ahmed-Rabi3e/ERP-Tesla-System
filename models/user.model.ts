import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";
import { USER_ROLES } from "@/lib/auth/permissions";

/**
 * Email is unique only among non-deleted users, so a soft-deleted user's email
 * can be reused. Existing databases that still have the old global
 * `email_1` unique index must run `npm run db:migrate-user-indexes` once.
 */
export const USER_EMAIL_INDEX_NAME = "email_unique_not_deleted";

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      index: true,
    },
    extraPermissions: { type: [String], default: [] },
    deniedPermissions: { type: [String], default: [] },
    isActive: { type: Boolean, default: true, index: true },
    lastLoginAt: { type: Date },
    passwordChangedAt: { type: Date },
    /**
     * Incremented whenever existing sessions must stop working (password
     * change/reset, disable, delete, role or permission change). Session
     * tokens carry the version they were issued with.
     */
    sessionVersion: { type: Number, default: 0, min: 0 },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

userSchema.index(
  { email: 1 },
  {
    name: USER_EMAIL_INDEX_NAME,
    unique: true,
    partialFilterExpression: { deletedAt: { $type: "null" } },
  }
);
userSchema.index({ role: 1, isActive: 1 });

export type UserDocument = InferSchemaType<typeof userSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const User: Model<UserDocument> =
  mongoose.models.User ?? mongoose.model<UserDocument>("User", userSchema);
