import { beforeEach, describe, expect, it } from "vitest";
import {
  createCategory,
  createProduct,
  getProduct,
  listCategories,
  listProducts,
  setProductActive,
  softDeleteProduct,
  updateProduct,
} from "@/services/product.service";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ConflictError, ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { Product } from "@/models/product.model";
import { ProductCategory } from "@/models/product-category.model";
import { AuditLog } from "@/models/audit-log.model";
import { createTestUser, setupTestDatabase, signInAs, signOut } from "./setup/db";

setupTestDatabase();

beforeEach(async () => {
  await Promise.all([Product.deleteMany({}), ProductCategory.deleteMany({})]);
});

async function signInWithRole(role: "ADMIN" | "MANAGER" | "WAREHOUSE" | "ENGINEER" | "SALES" | "ACCOUNTANT", extra: string[] = []) {
  const user = await createTestUser({ role, extraPermissions: extra });
  await signInAs(user);
  return user;
}

async function seedTree() {
  const devices = await createCategory({ name: "Devices" });
  const cbc = await createCategory({ name: "CBC", parentId: devices.id });
  const chemistry = await createCategory({ name: "Chemistry", parentId: devices.id });
  const parts = await createCategory({ name: "Spare Parts" });
  const partsCbc = await createCategory({ name: "CBC", parentId: parts.id });
  return { devices, cbc, chemistry, parts, partsCbc };
}

const productInput = (overrides: Record<string, unknown> = {}) => ({
  sku: "CBC-PRO-X2000",
  name: "CBC Analyzer Pro X2000",
  type: "DEVICE",
  brand: "Mindray",
  model: "BC-6800",
  listPrice: "45000",
  costPrice: "38000.50",
  ...overrides,
});

describe("authorization", () => {
  it("rejects anonymous callers", async () => {
    await expect(listProducts()).rejects.toThrow(UnauthorizedError);
    await expect(listCategories()).rejects.toThrow(UnauthorizedError);
  });

  it("lets read-only roles list but not write", async () => {
    await signInWithRole("ADMIN");
    const { cbc } = await seedTree();
    const product = await createProduct(productInput({ categoryId: cbc.id }));

    for (const role of ["SALES", "ENGINEER", "WAREHOUSE"] as const) {
      await signInWithRole(role);
      await expect(listProducts()).resolves.toMatchObject({ total: 1 });
      await expect(getProduct(product.id)).resolves.toMatchObject({ sku: "CBC-PRO-X2000" });
      await expect(createProduct(productInput({ sku: "NEW-1", categoryId: cbc.id }))).rejects.toThrow(ForbiddenError);
      await expect(updateProduct({ id: product.id, ...productInput({ categoryId: cbc.id }) })).rejects.toThrow(ForbiddenError);
      await expect(setProductActive({ id: product.id, isActive: false })).rejects.toThrow(ForbiddenError);
      await expect(softDeleteProduct(product.id)).rejects.toThrow(ForbiddenError);
      await expect(createCategory({ name: "Nope" })).rejects.toThrow(ForbiddenError);
    }
  });

  it("denies ACCOUNTANT (no products:read) entirely", async () => {
    await signInWithRole("ACCOUNTANT");
    await expect(listProducts()).rejects.toThrow(ForbiddenError);
  });

  it("MANAGER can write; a per-user denial removes it", async () => {
    await signInWithRole("MANAGER");
    const { cbc } = await seedTree();
    await expect(createProduct(productInput({ categoryId: cbc.id }))).resolves.toBeTruthy();

    const restricted = await createTestUser({
      role: "MANAGER",
      deniedPermissions: [PERMISSIONS.PRODUCTS_WRITE],
    });
    await signInAs(restricted);
    await expect(createProduct(productInput({ sku: "OTHER-1", categoryId: cbc.id }))).rejects.toThrow(ForbiddenError);
    signOut();
  });
});

describe("categories", () => {
  beforeEach(async () => {
    await signInWithRole("ADMIN");
  });

  it("builds a two-level tree with parent-scoped slugs", async () => {
    const { devices, cbc, partsCbc } = await seedTree();
    expect(cbc.slug).toBe("devices-cbc");
    expect(partsCbc.slug).toBe("spare-parts-cbc");

    const tree = await listCategories();
    expect(tree.map((node) => node.name)).toEqual(["Devices", "Spare Parts"]);
    const devicesNode = tree.find((node) => node.id === devices.id)!;
    expect(devicesNode.children.map((child) => child.name).sort()).toEqual(["CBC", "Chemistry"]);
  });

  it("rejects a duplicate name under the same parent, allows it under another", async () => {
    const { devices, parts } = await seedTree();
    await expect(createCategory({ name: "cbc", parentId: devices.id })).rejects.toThrow(ConflictError);
    await expect(createCategory({ name: "Devices" })).rejects.toThrow(ConflictError);
    await expect(createCategory({ name: "POCT", parentId: parts.id })).resolves.toBeTruthy();
  });

  it("allows only one level of nesting", async () => {
    const { cbc } = await seedTree();
    await expect(createCategory({ name: "Too Deep", parentId: cbc.id })).rejects.toThrow(
      "Categories can only be nested one level deep."
    );
  });

  it("rejects an unknown parent", async () => {
    await expect(
      createCategory({ name: "Orphan", parentId: "0".repeat(24) })
    ).rejects.toThrow("Parent category not found.");
  });

  it("audits category creation", async () => {
    await createCategory({ name: "Consumables" });
    expect(await AuditLog.countDocuments({ action: "category.create" })).toBe(1);
  });
});

describe("products", () => {
  let tree: Awaited<ReturnType<typeof seedTree>>;

  beforeEach(async () => {
    await signInWithRole("ADMIN");
    tree = await seedTree();
  });

  it("creates a product and round-trips prices exactly", async () => {
    const created = await createProduct(
      productInput({ categoryId: tree.cbc.id, listPrice: "12345.67", costPrice: "0.1" })
    );
    expect(created.listPrice).toBe("12345.67");
    expect(created.costPrice).toBe("0.10");
    expect(created.categoryName).toBe("Devices / CBC");

    const stored = await Product.findById(created.id).lean();
    expect(stored?.listPrice?.toString()).toBe("12345.6700");

    const fetched = await getProduct(created.id);
    expect(fetched.listPrice).toBe("12345.67");

    const fourDp = await createProduct(
      productInput({ sku: "FOUR-DP", categoryId: tree.cbc.id, listPrice: "1.2345" })
    );
    expect(fourDp.listPrice).toBe("1.2345");
  });

  it("normalizes the SKU and records who created it", async () => {
    const admin = await signInWithRole("ADMIN");
    const created = await createProduct(productInput({ sku: " cbc-01 ", categoryId: tree.cbc.id }));
    expect(created.sku).toBe("CBC-01");
    const stored = await Product.findById(created.id).lean();
    expect(stored?.createdBy?.toString()).toBe(admin._id.toString());
  });

  it("rejects a duplicate active SKU (case-insensitive input)", async () => {
    await createProduct(productInput({ categoryId: tree.cbc.id }));
    await expect(
      createProduct(productInput({ sku: "cbc-pro-x2000", categoryId: tree.cbc.id }))
    ).rejects.toThrow(new ConflictError("SKU already exists."));
    expect(await Product.countDocuments({})).toBe(1);
  });

  it("allows reusing the SKU of a soft-deleted product", async () => {
    const first = await createProduct(productInput({ categoryId: tree.cbc.id }));
    await softDeleteProduct(first.id);
    const second = await createProduct(productInput({ categoryId: tree.cbc.id }));
    expect(second.id).not.toBe(first.id);
    expect(await Product.countDocuments({ sku: "CBC-PRO-X2000" })).toBe(2);
  });

  it("enforces SKU uniqueness in the database index as well", async () => {
    const base = {
      name: "Raw",
      type: "DEVICE",
      categoryId: tree.cbc.id,
      listPrice: "1",
      costPrice: "1",
    };
    await Product.create({ ...base, sku: "RAW-1" });
    await expect(Product.create({ ...base, sku: "RAW-1" })).rejects.toMatchObject({ code: 11000 });
  });

  it("rejects an unknown or inactive category", async () => {
    await expect(
      createProduct(productInput({ categoryId: "0".repeat(24) }))
    ).rejects.toThrow("Category not found.");

    await ProductCategory.updateOne({ _id: tree.chemistry.id }, { isActive: false });
    await expect(
      createProduct(productInput({ categoryId: tree.chemistry.id }))
    ).rejects.toThrow("This category is inactive.");
  });

  it("updates a product with an audit trail of old and new values", async () => {
    const created = await createProduct(productInput({ categoryId: tree.cbc.id }));
    const updated = await updateProduct({
      id: created.id,
      ...productInput({ categoryId: tree.chemistry.id, listPrice: "47000", name: "Renamed" }),
    });
    expect(updated.name).toBe("Renamed");
    expect(updated.categoryName).toBe("Devices / Chemistry");
    expect(updated.listPrice).toBe("47000.00");

    const audit = await AuditLog.findOne({ action: "product.update" }).lean();
    expect(audit?.entityId).toBe(created.id);
    expect(audit?.oldData).toMatchObject({ listPrice: "45000.00", categoryId: tree.cbc.id });
    expect(audit?.newData).toMatchObject({ listPrice: "47000.00", categoryId: tree.chemistry.id });
  });

  it("rejects changing to another product's SKU", async () => {
    await createProduct(productInput({ sku: "A-1", categoryId: tree.cbc.id }));
    const b = await createProduct(productInput({ sku: "B-1", categoryId: tree.cbc.id }));
    await expect(
      updateProduct({ id: b.id, ...productInput({ sku: "a-1", categoryId: tree.cbc.id }) })
    ).rejects.toThrow("SKU already exists.");
  });

  it("keeps a product in its now-inactive category when editing other fields", async () => {
    const created = await createProduct(productInput({ categoryId: tree.chemistry.id }));
    await ProductCategory.updateOne({ _id: tree.chemistry.id }, { isActive: false });
    await expect(
      updateProduct({ id: created.id, ...productInput({ categoryId: tree.chemistry.id, name: "Still here" }) })
    ).resolves.toMatchObject({ name: "Still here" });
  });

  it("activates and deactivates with audit entries", async () => {
    const created = await createProduct(productInput({ categoryId: tree.cbc.id }));
    expect((await setProductActive({ id: created.id, isActive: false })).isActive).toBe(false);
    expect((await setProductActive({ id: created.id, isActive: true })).isActive).toBe(true);
    expect(await AuditLog.countDocuments({ action: "product.deactivate" })).toBe(1);
    expect(await AuditLog.countDocuments({ action: "product.activate" })).toBe(1);
  });

  it("soft deletes: hidden from list and get, record kept, audited", async () => {
    const created = await createProduct(productInput({ categoryId: tree.cbc.id }));
    await softDeleteProduct(created.id);

    expect((await listProducts()).total).toBe(0);
    await expect(getProduct(created.id)).rejects.toThrow("Product not found.");
    const stored = await Product.findById(created.id).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect(await AuditLog.countDocuments({ action: "product.delete" })).toBe(1);
    await expect(softDeleteProduct(created.id)).rejects.toThrow("Product not found.");
  });

  it("writes nothing when the audit write fails (transaction)", async () => {
    const original = AuditLog.create.bind(AuditLog);
    (AuditLog as unknown as { create: unknown }).create = async () => {
      throw new Error("audit store unavailable");
    };
    try {
      await expect(
        createProduct(productInput({ categoryId: tree.cbc.id }))
      ).rejects.toThrow("audit store unavailable");
    } finally {
      (AuditLog as unknown as { create: unknown }).create = original;
    }
    expect(await Product.countDocuments({})).toBe(0);
  });
});

describe("listProducts filters", () => {
  let tree: Awaited<ReturnType<typeof seedTree>>;

  beforeEach(async () => {
    await signInWithRole("ADMIN");
    tree = await seedTree();
    const rows = [
      { sku: "DEV-CBC-1", name: "Alpha CBC Analyzer", type: "DEVICE", categoryId: tree.cbc.id, brand: "Mindray" },
      { sku: "DEV-CHEM-1", name: "Beta Chemistry Analyzer", type: "DEVICE", categoryId: tree.chemistry.id, brand: "Roche" },
      { sku: "DEV-ROOT-1", name: "Gamma Device", type: "DEVICE", categoryId: tree.devices.id, model: "G-100" },
      { sku: "SP-CBC-1", name: "Delta Sensor", type: "SPARE_PART", categoryId: tree.partsCbc.id, brand: "Mindray" },
      { sku: "SP-CBC-2", name: "Epsilon Pump", type: "SPARE_PART", categoryId: tree.partsCbc.id },
    ];
    for (const row of rows) {
      await createProduct({ listPrice: "100", ...row });
    }
    const pump = await Product.findOne({ sku: "SP-CBC-2" });
    await setProductActive({ id: pump!._id.toString(), isActive: false });
  });

  const skus = (result: Awaited<ReturnType<typeof listProducts>>) =>
    result.items.map((item) => item.sku).sort();

  it("a parent category includes its child categories' products", async () => {
    expect(skus(await listProducts({ categoryId: tree.devices.id }))).toEqual([
      "DEV-CBC-1",
      "DEV-CHEM-1",
      "DEV-ROOT-1",
    ]);
  });

  it("a child category includes only its own products", async () => {
    expect(skus(await listProducts({ categoryId: tree.cbc.id }))).toEqual(["DEV-CBC-1"]);
    expect(skus(await listProducts({ categoryId: tree.partsCbc.id }))).toEqual([
      "SP-CBC-1",
      "SP-CBC-2",
    ]);
  });

  it("searches SKU, name, brand, and model, case-insensitively and partially", async () => {
    expect(skus(await listProducts({ search: "sp-cbc" }))).toEqual(["SP-CBC-1", "SP-CBC-2"]);
    expect(skus(await listProducts({ search: "analyzer" }))).toEqual(["DEV-CBC-1", "DEV-CHEM-1"]);
    expect(skus(await listProducts({ search: "mindray" }))).toEqual(["DEV-CBC-1", "SP-CBC-1"]);
    expect(skus(await listProducts({ search: "g-100" }))).toEqual(["DEV-ROOT-1"]);
    expect((await listProducts({ search: "(.*" })).total).toBe(0);
  });

  it("filters by type and status", async () => {
    expect(skus(await listProducts({ type: "SPARE_PART" }))).toEqual(["SP-CBC-1", "SP-CBC-2"]);
    expect(skus(await listProducts({ status: "inactive" }))).toEqual(["SP-CBC-2"]);
    expect((await listProducts({ status: "active" })).total).toBe(4);
  });

  it("combines filters", async () => {
    expect(
      skus(await listProducts({ categoryId: tree.parts.id, status: "active", search: "sensor" }))
    ).toEqual(["SP-CBC-1"]);
  });

  it("paginates in name order", async () => {
    const page1 = await listProducts({ page: 1, pageSize: 2 });
    const page3 = await listProducts({ page: 3, pageSize: 2 });
    expect(page1.total).toBe(5);
    expect(page1.pageCount).toBe(3);
    expect(page1.items.map((item) => item.name)).toEqual([
      "Alpha CBC Analyzer",
      "Beta Chemistry Analyzer",
    ]);
    expect(page3.items.map((item) => item.name)).toEqual(["Gamma Device"]);
    await expect(listProducts({ pageSize: 500 })).rejects.toThrow();
  });
});

describe("cost price visibility", () => {
  it("editors without inventory:valuation neither see nor change the cost", async () => {
    await signInWithRole("ADMIN");
    const { cbc } = await seedTree();
    const created = await createProduct(productInput({ categoryId: cbc.id, costPrice: "38000.50" }));

    const editor = await createTestUser({
      role: "MANAGER",
      deniedPermissions: [PERMISSIONS.INVENTORY_VALUATION],
    });
    await signInAs(editor);
    expect((await getProduct(created.id)).costPrice).toBeNull();
    expect((await listProducts()).items[0].costPrice).toBeNull();

    // A submitted cost is ignored: the stored cost is kept.
    const updated = await updateProduct({
      id: created.id,
      ...productInput({ categoryId: cbc.id, costPrice: "1", name: "Renamed by editor" }),
    });
    expect(updated).toMatchObject({ name: "Renamed by editor", costPrice: null });
    expect((await Product.findById(created.id).lean())?.costPrice?.toString()).toBe("38000.5000");

    // New products from such editors start with a zero cost.
    const fresh = await createProduct(productInput({ sku: "NO-COST-1", categoryId: cbc.id, costPrice: "999" }));
    expect((await Product.findById(fresh.id).lean())?.costPrice?.toString()).toBe("0.0000");
  });
});
