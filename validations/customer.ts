import { z } from "zod";
import {
  CUSTOMER_AMOUNT_MAX_INTEGER_DIGITS,
  CUSTOMER_AMOUNT_SCALE,
  CUSTOMER_TYPES,
  LEDGER_DIRECTIONS,
  LEDGER_ENTRY_TYPES,
  MANUAL_POSTING_KINDS,
} from "@/lib/customers/constants";
import { padDecimal } from "@/lib/decimal-string";
import { paginationSchema } from "@/validations/common";
import { objectIdSchema } from "@/validations/auth";

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/**
 * A positive money amount given as a decimal string, e.g. "1250" or "1250.5".
 * Numbers are refused (they may already have lost precision). More decimal
 * places than the currency allows are rejected, never rounded. The output is
 * the canonical fixed-scale string ("1250.50"), ready for Decimal128.
 */
export const ledgerAmountSchema = z
  .string({ message: "Enter the amount as text, e.g. 1250.50." })
  .trim()
  .refine((value) => value.length > 0, "Amount is required.")
  .refine((value) => !value.startsWith("-"), "Amount must be positive; choose debit or credit instead.")
  .refine((value) => /^\d+(\.\d+)?$/.test(value), "Enter a plain number such as 1250 or 1250.50.")
  .refine(
    (value) => (value.split(".")[1] ?? "").length <= CUSTOMER_AMOUNT_SCALE,
    `At most ${CUSTOMER_AMOUNT_SCALE} decimal places are allowed; the amount is not rounded.`
  )
  .refine(
    (value) => value.split(".")[0].replace(/^0+(?=\d)/, "").length <= CUSTOMER_AMOUNT_MAX_INTEGER_DIGITS,
    "Amount is too large."
  )
  .refine((value) => /[1-9]/.test(value), "Amount must be greater than zero.")
  .transform((value) => padDecimal(value, CUSTOMER_AMOUNT_SCALE));

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export const customerCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, "Code must be 2–20 letters, digits or '-' (e.g. CUS-000123).");

const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, " "))
  .refine((value) => /^\+?[\d\s()-]+$/.test(value), "Phone may contain digits, spaces, +, - and ().")
  .refine((value) => {
    const digits = value.replace(/\D/g, "").length;
    return digits >= 6 && digits <= 20;
  }, "Phone must contain 6 to 20 digits.");

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters.`).default("");

const customerFields = {
  type: z.enum(CUSTOMER_TYPES, { message: "Choose individual or company." }),
  name: z.string().trim().min(2, "Name is required.").max(150, "Name must be at most 150 characters."),
  contactPerson: optionalText(100, "Contact person"),
  phone: phoneSchema,
  altPhone: z.preprocess(emptyToUndefined, phoneSchema.optional()).transform((value) => value ?? ""),
  email: z
    .preprocess(emptyToUndefined, z.string().trim().toLowerCase().email("Enter a valid email address.").optional())
    .transform((value) => value ?? ""),
  address: optionalText(300, "Address"),
  city: optionalText(100, "City"),
  taxRegistrationNumber: z
    .string()
    .trim()
    .max(30, "Tax registration number must be at most 30 characters.")
    .refine((value) => value === "" || /^[A-Za-z0-9-]+$/.test(value), "Use letters, digits and '-' only.")
    .default(""),
  commercialRegistrationNumber: optionalText(30, "Commercial registration number"),
  notes: optionalText(1000, "Notes"),
};

export const createCustomerSchema = z.object({
  /** Optional: leave empty to generate CUS-000001 … */
  code: z.preprocess(emptyToUndefined, customerCodeSchema.optional()),
  ...customerFields,
});

/** Profile fields only: code and balances can never be changed here. */
export const updateCustomerSchema = z.object({ id: objectIdSchema, ...customerFields });

export const setCustomerActiveSchema = z.object({ id: objectIdSchema, isActive: z.boolean() });
export const setCustomerArchivedSchema = z.object({ id: objectIdSchema, archived: z.boolean() });

export const CUSTOMER_STATUS_FILTERS = ["current", "active", "inactive", "archived", "all"] as const;
export const CUSTOMER_BALANCE_FILTERS = ["owing", "credit", "zero"] as const;
export const CUSTOMER_SORTS = ["name", "code", "createdAt", "balance"] as const;

export const listCustomersSchema = paginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  type: z.preprocess(emptyToUndefined, z.enum(CUSTOMER_TYPES).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(CUSTOMER_STATUS_FILTERS).default("current")),
  balance: z.preprocess(emptyToUndefined, z.enum(CUSTOMER_BALANCE_FILTERS).optional()),
  sort: z.preprocess(emptyToUndefined, z.enum(CUSTOMER_SORTS).default("name")),
  order: z.preprocess(emptyToUndefined, z.enum(["asc", "desc"]).default("asc")),
});

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Enter a valid date.");

const idempotencyKeySchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,100}$/, "Invalid submission key.")
    .optional()
);

export const postLedgerEntrySchema = z
  .object({
    customerId: objectIdSchema,
    kind: z.enum(MANUAL_POSTING_KINDS, { message: "Choose the entry type." }),
    /** Required for opening balances (owed = DEBIT, advance = CREDIT); implied for adjustments. */
    direction: z.preprocess(emptyToUndefined, z.enum(LEDGER_DIRECTIONS).optional()),
    amount: ledgerAmountSchema,
    description: z
      .string()
      .trim()
      .min(5, "A description or reason of at least 5 characters is required.")
      .max(500, "Description must be at most 500 characters."),
    entryDate: z.preprocess(emptyToUndefined, isoDate.optional()),
    externalReference: optionalText(50, "Reference"),
    idempotencyKey: idempotencyKeySchema,
  })
  .refine((value) => value.kind !== "OPENING_BALANCE" || !!value.direction, {
    message: "Choose whether the opening balance is owed by the customer (debit) or an advance (credit).",
    path: ["direction"],
  });

export const reverseLedgerEntrySchema = z.object({
  entryId: objectIdSchema,
  reason: z
    .string()
    .trim()
    .min(5, "A reason of at least 5 characters is required to reverse an entry.")
    .max(500, "Reason must be at most 500 characters."),
  idempotencyKey: idempotencyKeySchema,
});

export const ledgerHistorySchema = paginationSchema.extend({
  customerId: objectIdSchema,
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  dateFrom: z.preprocess(emptyToUndefined, isoDate.optional()),
  dateTo: z.preprocess(emptyToUndefined, isoDate.optional()),
  entryType: z.preprocess(emptyToUndefined, z.enum(LEDGER_ENTRY_TYPES).optional()),
  direction: z.preprocess(emptyToUndefined, z.enum(LEDGER_DIRECTIONS).optional()),
});

export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export type CreateCustomerValues = z.output<typeof createCustomerSchema>;
export type CustomerFormInput = z.input<typeof updateCustomerSchema>;
export type PostLedgerEntryInput = z.input<typeof postLedgerEntrySchema>;
export type PostLedgerEntryValues = z.output<typeof postLedgerEntrySchema>;
export type ReverseLedgerEntryInput = z.input<typeof reverseLedgerEntrySchema>;
export type ReverseLedgerEntryValues = z.output<typeof reverseLedgerEntrySchema>;
