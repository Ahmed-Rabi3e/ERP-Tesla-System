import { z } from "zod";
import {
  ADJUSTMENT_DIRECTIONS,
  LOCATION_TYPES,
  MAX_MOVEMENT_QUANTITY,
} from "@/lib/inventory/constants";
import { paginationSchema } from "@/validations/common";
import { objectIdSchema } from "@/validations/auth";
import { moneyAmountSchema } from "@/validations/product";

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const idField = (message: string) =>
  z.string().trim().regex(/^[a-f0-9]{24}$/i, message);

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

export const locationCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9][A-Z0-9_-]{1,31}$/,
    "Code must be 2–32 characters: letters, digits, '-' or '_' (e.g. WH-MAIN)."
  );

const locationNameSchema = z
  .string()
  .trim()
  .min(2, "Name is required.")
  .max(100, "Name must be at most 100 characters.");

const notesSchema = z.string().trim().max(500, "Notes must be at most 500 characters.").default("");

export const createLocationSchema = z
  .object({
    code: locationCodeSchema,
    name: locationNameSchema,
    type: z.enum(LOCATION_TYPES, { message: "Choose a location type." }),
    engineerId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),
    notes: notesSchema,
  })
  .refine((value) => value.type !== "ENGINEER" || !!value.engineerId, {
    message: "Choose the engineer this bag belongs to.",
    path: ["engineerId"],
  })
  .refine((value) => value.type !== "WAREHOUSE" || !value.engineerId, {
    message: "A warehouse cannot be linked to an engineer.",
    path: ["engineerId"],
  });

export const updateLocationSchema = z.object({
  id: objectIdSchema,
  name: locationNameSchema,
  notes: notesSchema,
});

export const setLocationActiveSchema = z.object({
  id: objectIdSchema,
  isActive: z.boolean(),
});

// ---------------------------------------------------------------------------
// Movements
// ---------------------------------------------------------------------------

export const quantitySchema = z.coerce
  .number({ message: "Enter a quantity." })
  .int("Quantity must be a whole number.")
  .min(1, "Quantity must be at least 1.")
  .max(MAX_MOVEMENT_QUANTITY, `Quantity cannot exceed ${MAX_MOVEMENT_QUANTITY}.`);

/**
 * Serial numbers as a list, or as text with one serial per line (commas also
 * accepted). Normalised to trimmed upper case; duplicates are rejected.
 */
export const serialNumbersSchema = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .transform((value) => {
    const list = typeof value === "string" ? value.split(/[\n,]+/) : (value ?? []);
    return list.map((serial) => serial.trim().toUpperCase()).filter(Boolean);
  })
  .refine((list) => list.every((serial) => /^[A-Z0-9][A-Z0-9._/-]{0,63}$/.test(serial)), {
    message: "Serial numbers may contain letters, digits, '.', '_', '-' and '/' (max 64).",
  })
  .refine((list) => new Set(list).size === list.length, {
    message: "The same serial number is listed more than once.",
  });

const reasonSchema = z.string().trim().max(500, "Reason must be at most 500 characters.").default("");
const referenceSchema = z.string().trim().max(100, "Reference must be at most 100 characters.").default("");

const movementBase = {
  productId: idField("Choose a product."),
  quantity: quantitySchema,
  serialNumbers: serialNumbersSchema,
  reference: referenceSchema,
};

export const receiveStockSchema = z.object({
  ...movementBase,
  locationId: idField("Choose a warehouse."),
  /** Optional; only honoured for users allowed to see costs. */
  unitCost: z.preprocess(emptyToUndefined, moneyAmountSchema.optional()),
  reason: reasonSchema,
});

export const transferStockSchema = z
  .object({
    ...movementBase,
    fromLocationId: idField("Choose the source location."),
    toLocationId: idField("Choose the destination location."),
    reason: reasonSchema,
  })
  .refine((value) => value.fromLocationId !== value.toLocationId, {
    message: "Source and destination must be different.",
    path: ["toLocationId"],
  });

export const consumeStockSchema = z.object({
  ...movementBase,
  locationId: idField("Choose the engineer bag."),
  reason: reasonSchema,
});

export const adjustStockSchema = z.object({
  ...movementBase,
  locationId: idField("Choose a location."),
  direction: z.enum(ADJUSTMENT_DIRECTIONS, { message: "Choose increase or decrease." }),
  reason: z
    .string()
    .trim()
    .min(5, "A reason of at least 5 characters is required for adjustments.")
    .max(500, "Reason must be at most 500 characters."),
});

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const stockOverviewSchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  inStockOnly: z
    .preprocess((value) => value === true || value === "true" || value === "1", z.boolean())
    .default(false),
});

export const movementHistorySchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  productId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),
  locationId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),
});

export type CreateLocationInput = z.input<typeof createLocationSchema>;
export type CreateLocationValues = z.output<typeof createLocationSchema>;
export type ReceiveStockInput = z.input<typeof receiveStockSchema>;
export type ReceiveStockValues = z.output<typeof receiveStockSchema>;
export type TransferStockInput = z.input<typeof transferStockSchema>;
export type TransferStockValues = z.output<typeof transferStockSchema>;
export type ConsumeStockInput = z.input<typeof consumeStockSchema>;
export type ConsumeStockValues = z.output<typeof consumeStockSchema>;
export type AdjustStockInput = z.input<typeof adjustStockSchema>;
export type AdjustStockValues = z.output<typeof adjustStockSchema>;
