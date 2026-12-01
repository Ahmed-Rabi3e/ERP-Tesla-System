/** Shared by models, validation, and client components (no server imports). */

export const CUSTOMER_TYPES = ["INDIVIDUAL", "COMPANY"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  INDIVIDUAL: "Individual",
  COMPANY: "Company",
};

export const LEDGER_DIRECTIONS = ["DEBIT", "CREDIT"] as const;
export type LedgerDirection = (typeof LEDGER_DIRECTIONS)[number];

/**
 * Entry types. Later phases add their own (e.g. SALES_INVOICE, RECEIPT,
 * SALES_RETURN) with sourceType/sourceId pointing at the business document;
 * the posting rules and balance logic stay the same.
 */
export const LEDGER_ENTRY_TYPES = [
  "OPENING_BALANCE",
  "DEBIT_ADJUSTMENT",
  "CREDIT_ADJUSTMENT",
  "REVERSAL",
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];
export const LEDGER_ENTRY_TYPE_LABELS: Record<LedgerEntryType, string> = {
  OPENING_BALANCE: "Opening balance",
  DEBIT_ADJUSTMENT: "Debit adjustment",
  CREDIT_ADJUSTMENT: "Credit adjustment",
  REVERSAL: "Reversal",
};

/** Entry types a user can post manually in this phase. */
export const MANUAL_POSTING_KINDS = ["OPENING_BALANCE", "DEBIT_ADJUSTMENT", "CREDIT_ADJUSTMENT"] as const;
export type ManualPostingKind = (typeof MANUAL_POSTING_KINDS)[number];

export const LEDGER_SOURCE_TYPES = ["MANUAL"] as const;

/** Customer ledger currency and precision (Egyptian pound, 2 decimal places). */
export const CUSTOMER_CURRENCY = "EGP";
export const CUSTOMER_AMOUNT_SCALE = 2;
/** Largest single entry: 12 integer digits (999,999,999,999.99). */
export const CUSTOMER_AMOUNT_MAX_INTEGER_DIGITS = 12;
