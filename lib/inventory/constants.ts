/** Shared by models, validation, and client components (no server imports). */

export const LOCATION_TYPES = ["WAREHOUSE", "ENGINEER"] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  WAREHOUSE: "Warehouse",
  ENGINEER: "Engineer bag",
};

/** One business operation; a transfer produces two ledger entries. */
export const MOVEMENT_TYPES = ["RECEIPT", "TRANSFER", "CONSUMPTION", "ADJUSTMENT"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** One ledger line: a signed quantity change at one location. */
export const ENTRY_TYPES = [
  "RECEIPT",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "CONSUMPTION",
  "ADJUSTMENT_IN",
  "ADJUSTMENT_OUT",
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  RECEIPT: "Receipt",
  TRANSFER_OUT: "Transfer out",
  TRANSFER_IN: "Transfer in",
  CONSUMPTION: "Consumption",
  ADJUSTMENT_IN: "Adjustment (+)",
  ADJUSTMENT_OUT: "Adjustment (−)",
};

export const ADJUSTMENT_DIRECTIONS = ["IN", "OUT"] as const;
export type AdjustmentDirection = (typeof ADJUSTMENT_DIRECTIONS)[number];

export const SERIAL_STATUSES = ["IN_STOCK", "CONSUMED", "ADJUSTED_OUT"] as const;
export type SerialStatus = (typeof SERIAL_STATUSES)[number];

/** Upper bound for a single movement, to catch typos such as 10000 for 100. */
export const MAX_MOVEMENT_QUANTITY = 100_000;
