import { z } from "zod";
import { PERMISSIONS, USER_ROLES } from "@/lib/auth/permissions";
import { paginationSchema } from "@/validations/common";

const ALL_PERMISSIONS = Object.values(PERMISSIONS) as [string, ...string[]];

export const objectIdSchema = z
  .string()
  .regex(/^[a-f0-9]{24}$/i, "Invalid identifier.");

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address.");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.");

export const loginSchema = z.object({
  email: emailSchema,
  // Do not enforce password rules at login; just require a value.
  password: z.string().min(1, "Password is required.").max(128),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name is required."),
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(USER_ROLES),
  isActive: z.boolean(),
});

export const permissionListSchema = z
  .array(z.enum(ALL_PERMISSIONS))
  .transform((list) => [...new Set(list)]);

/** Fields editable in the user profile form (validated on client and server). */
export const userProfileSchema = z.object({
  name: z.string().trim().min(2, "Name is required."),
  email: emailSchema,
  role: z.enum(USER_ROLES),
});

export const updateUserSchema = userProfileSchema
  .extend({
    id: objectIdSchema,
    extraPermissions: permissionListSchema.default([]),
    deniedPermissions: permissionListSchema.default([]),
  })
  .refine(
    (value) =>
      !value.extraPermissions.some((permission) =>
        value.deniedPermissions.includes(permission)
      ),
    {
      message: "A permission cannot be both granted and denied.",
      path: ["deniedPermissions"],
    }
  );

export const setUserActiveSchema = z.object({
  id: objectIdSchema,
  isActive: z.boolean(),
});

export const resetPasswordSchema = z.object({
  id: objectIdSchema,
  password: passwordSchema,
});

export const changeOwnPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required."),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    message: "New password must be different from the current password.",
    path: ["newPassword"],
  });

export const listUsersSchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.input<typeof updateUserSchema>;
export type UserProfileInput = z.infer<typeof userProfileSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangeOwnPasswordInput = z.infer<typeof changeOwnPasswordSchema>;
export type ListUsersInput = z.input<typeof listUsersSchema>;
