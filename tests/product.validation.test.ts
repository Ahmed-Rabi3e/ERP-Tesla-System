import { describe, expect, it } from "vitest";
import {
  createCategorySchema,
  listProductsSchema,
  moneyAmountSchema,
  productInputSchema,
  skuSchema,
} from "@/validations/product";

const valid = {
  sku: "cbc-pro-x2000",
  name: "CBC Analyzer Pro X2000",
  type: "DEVICE",
  categoryId: "a".repeat(24),
  listPrice: "45000",
};

describe("skuSchema", () => {
  it("trims and uppercases", () => {
    expect(skuSchema.parse("  cbc-pro-x2000 ")).toBe("CBC-PRO-X2000");
  });

  it.each(["CBC.01", "SP_100", "A/B-2", "X1"])("accepts %s", (sku) => {
    expect(skuSchema.safeParse(sku).success).toBe(true);
  });

  it.each(["", "A", "-ABC", "AB C", "AB#1", "x".repeat(65)])("rejects %j", (sku) => {
    expect(skuSchema.safeParse(sku).success).toBe(false);
  });
});

describe("moneyAmountSchema", () => {
  it.each([
    ["12345.67", "12345.67"],
    [" 100 ", "100"],
    ["0", "0"],
    ["1.2345", "1.2345"],
    [19.99, "19.99"],
  ])("accepts %j as %j", (input, expected) => {
    expect(moneyAmountSchema.parse(input)).toBe(expected);
  });

  it("rejects negative amounts with a clear message", () => {
    const result = moneyAmountSchema.safeParse("-1");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Amount cannot be negative.");
  });

  it.each(["", "abc", "1.23456", "1e5", "1,000", "12.", ".5", "1".repeat(16)])(
    "rejects %j",
    (input) => {
      expect(moneyAmountSchema.safeParse(input).success).toBe(false);
    }
  );
});

describe("productInputSchema", () => {
  it("applies defaults", () => {
    const parsed = productInputSchema.parse(valid);
    expect(parsed).toMatchObject({
      sku: "CBC-PRO-X2000",
      description: "",
      brand: "",
      model: "",
      unit: "pcs",
      costPrice: "0",
      currency: "EGP",
      isSerialized: false,
    });
  });

  it("rejects an invalid product type", () => {
    expect(productInputSchema.safeParse({ ...valid, type: "SERVICE" }).success).toBe(false);
  });

  it("requires a category", () => {
    const result = productInputSchema.safeParse({ ...valid, categoryId: "" });
    expect(result.error?.issues[0]?.message).toBe("Choose a category.");
  });

  it("rejects a negative cost price", () => {
    expect(productInputSchema.safeParse({ ...valid, costPrice: "-5" }).success).toBe(false);
  });

  it("validates the currency code", () => {
    expect(productInputSchema.parse({ ...valid, currency: "usd" }).currency).toBe("USD");
    expect(productInputSchema.safeParse({ ...valid, currency: "US" }).success).toBe(false);
  });

  it("requires a name", () => {
    expect(productInputSchema.safeParse({ ...valid, name: " " }).success).toBe(false);
  });
});

describe("listProductsSchema", () => {
  it("treats empty query values as absent", () => {
    const parsed = listProductsSchema.parse({ categoryId: "", type: "", status: "" });
    expect(parsed.categoryId).toBeUndefined();
    expect(parsed.type).toBeUndefined();
    expect(parsed.status).toBe("all");
  });

  it("caps the page size at 100", () => {
    expect(listProductsSchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });
});

describe("createCategorySchema", () => {
  it("accepts a top-level category with an empty parent", () => {
    const parsed = createCategorySchema.parse({ name: "Devices", parentId: "" });
    expect(parsed.parentId).toBeUndefined();
    expect(parsed.sortOrder).toBe(0);
  });

  it("rejects a malformed parent id", () => {
    expect(createCategorySchema.safeParse({ name: "X Y", parentId: "nope" }).success).toBe(false);
  });
});
