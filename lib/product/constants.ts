/** Shared by the model, validation, and client components (no server imports). */
export const PRODUCT_TYPES = ["DEVICE", "SPARE_PART", "CONSUMABLE"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  DEVICE: "Device",
  SPARE_PART: "Spare part",
  CONSUMABLE: "Consumable",
};
