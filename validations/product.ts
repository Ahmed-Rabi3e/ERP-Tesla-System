import { z } from "zod";
import { PRODUCT_TYPES } from "@/lib/product/constants";
import { paginationSchema } from "@/validations/common";
import { objectIdSchema } from "@/validations/auth";

/** Empty form/query values become `undefined` so optional fields stay optional. */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(2, "SKU must be at least 2 characters.")
  .max(64, "SKU must be at most 64 characters.")
  .regex(
    /^[A-Z0-9][A-Z0-9._\-/]*$/,
    "SKU may contain only letters, digits, '.', '_', '-' and '/', and must start with a letter or digit."
  );

/**
 * A non-negative money amount with up to 4 decimal places, normalised to a
 * string so it can be stored as Decimal128 without passing through a float.
 */
export const moneyAmountSchema = z
  .union([z.string(), z.number()])
  .transform((value) => (typeof value === "number" ? String(value) : value.trim()))
  .refine((value) => value.length > 0, "Amount is required.")
  .refine((value) => !value.startsWith("-"), "Amount cannot be negative.")
  .refine(
    (value) => /^\d{1,15}(\.\d{1,4})?$/.test(value),
    "Enter an amount such as 1250 or 1250.50 (up to 4 decimal places)."
  );

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters.`)
    .default("");

export const productInputSchema = z.object({
  sku: skuSchema,
  name: z
    .string()
    .trim()
    .min(2, "Name is required.")
    .max(200, "Name must be at most 200 characters."),
  description: optionalText(2000, "Description"),
  type: z.enum(PRODUCT_TYPES, { message: "Choose a product type." }),
  categoryId: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{24}$/i, "Choose a category."),
  brand: optionalText(100, "Brand"),
  model: optionalText(100, "Model"),
  unit: z
    .string()
    .trim()
    .min(1, "Unit is required.")
    .max(20, "Unit must be at most 20 characters.")
    .default("pcs"),
  listPrice: moneyAmountSchema,
  costPrice: moneyAmountSchema.default("0"),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter code such as EGP.")
    .default("EGP"),
  isSerialized: z.boolean().default(false),
});

export const createProductSchema = productInputSchema;
export const updateProductSchema = productInputSchema.extend({ id: objectIdSchema });

export const setProductActiveSchema = z.object({
  id: objectIdSchema,
  isActive: z.boolean(),
});

export const PRODUCT_STATUS_FILTERS = ["all", "active", "inactive"] as const;

export const listProductsSchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  categoryId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),
  type: z.preprocess(emptyToUndefined, z.enum(PRODUCT_TYPES).optional()),
  status: z.preprocess(
    emptyToUndefined,
    z.enum(PRODUCT_STATUS_FILTERS).default("all")
  ),
});

export const createCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name is required.")
    .max(100, "Name must be at most 100 characters."),
  parentId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
});

export type ProductFormValues = z.input<typeof productInputSchema>;
export type ProductInput = z.output<typeof productInputSchema>;
export type ListProductsInput = z.input<typeof listProductsSchema>;
export type CreateCategoryInput = z.input<typeof createCategorySchema>;
export type CreateCategoryValues = z.output<typeof createCategorySchema>;
