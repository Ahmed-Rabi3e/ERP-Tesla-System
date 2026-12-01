import type mongoose from "mongoose";
import { connectDb, withTransaction } from "@/lib/db/mongoose";
import { Product } from "@/models/product.model";
import { ProductCategory } from "@/models/product-category.model";
import { requirePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import type { SessionPayload } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { clientIp } from "@/lib/request-ip";
import { money, moneyToDecimal128, type MoneyInput } from "@/lib/money";
import type { ProductType } from "@/lib/product/constants";
import {
  AppError,
  ConflictError,
  NotFoundError,
  isDuplicateKeyError,
} from "@/lib/errors";
import { objectIdSchema } from "@/validations/auth";
import {
  createCategorySchema,
  createProductSchema,
  listProductsSchema,
  setProductActiveSchema,
  updateProductSchema,
  type ProductInput,
} from "@/validations/product";

// ---------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------

/** Exact decimal string: at least 2 places, more only when stored (max 4). */
export function formatAmount(value: MoneyInput | null | undefined): string {
  const amount = money(value ?? "0");
  return amount.toFixed(Math.max(2, amount.decimalPlaces()));
}

type ProductLike = {
  _id: { toString(): string };
  sku: string;
  name: string;
  description?: string | null;
  type: string;
  categoryId: { toString(): string };
  brand?: string | null;
  model?: string | null;
  unit?: string | null;
  listPrice: MoneyInput;
  costPrice: MoneyInput;
  currency?: string | null;
  isSerialized?: boolean | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type ProductDto = ReturnType<typeof toProductDto>;

/** Cost prices are sensitive: only users with inventory:valuation see them. */
function canSeeCost(session: SessionPayload): boolean {
  return hasPermission(session.permissions, PERMISSIONS.INVENTORY_VALUATION);
}

function toProductDto(
  product: ProductLike,
  categoryNames: Map<string, string>,
  showCost: boolean
) {
  const categoryId = product.categoryId.toString();
  return {
    id: product._id.toString(),
    sku: product.sku,
    name: product.name,
    description: product.description ?? "",
    type: product.type as ProductType,
    categoryId,
    categoryName: categoryNames.get(categoryId) ?? "Unknown category",
    brand: product.brand ?? "",
    model: product.model ?? "",
    unit: product.unit ?? "pcs",
    listPrice: formatAmount(product.listPrice),
    /** null when the viewer may not see costs. */
    costPrice: showCost ? formatAmount(product.costPrice) : null,
    currency: product.currency ?? "EGP",
    isSerialized: !!product.isSerialized,
    isActive: product.isActive,
    createdAt: product.createdAt ?? null,
    updatedAt: product.updatedAt ?? null,
  };
}

/** Audit payloads keep money as exact strings. */
function productAuditSnapshot(product: ProductLike) {
  return {
    sku: product.sku,
    name: product.name,
    type: product.type,
    categoryId: product.categoryId.toString(),
    brand: product.brand ?? "",
    model: product.model ?? "",
    unit: product.unit ?? "pcs",
    listPrice: formatAmount(product.listPrice),
    costPrice: formatAmount(product.costPrice),
    currency: product.currency ?? "EGP",
    isSerialized: !!product.isSerialized,
    isActive: product.isActive,
  };
}

function toProductFields(input: ProductInput) {
  return {
    sku: input.sku,
    name: input.name,
    description: input.description,
    type: input.type,
    categoryId: input.categoryId,
    brand: input.brand,
    model: input.model,
    unit: input.unit,
    listPrice: moneyToDecimal128(input.listPrice),
    costPrice: moneyToDecimal128(input.costPrice),
    currency: input.currency,
    isSerialized: input.isSerialized,
  };
}

/**
 * Product fields to write. Users who may not see costs cannot set them either:
 * the submitted cost is ignored (existing cost kept on update, 0 on create).
 */
function costSafeFields(input: ProductInput, actor: SessionPayload, mode: "create" | "update") {
  const fields: Partial<ReturnType<typeof toProductFields>> = toProductFields(input);
  if (!canSeeCost(actor)) {
    if (mode === "create") fields.costPrice = moneyToDecimal128("0");
    else delete fields.costPrice;
  }
  return fields;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export type CategoryNode = {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  children: CategoryNode[];
};

async function loadCategoryNames(): Promise<Map<string, string>> {
  const categories = await ProductCategory.find({})
    .select("name parentId")
    .lean();
  const byId = new Map(categories.map((c) => [c._id.toString(), c]));
  const names = new Map<string, string>();
  for (const category of categories) {
    const parent = category.parentId ? byId.get(category.parentId.toString()) : null;
    names.set(
      category._id.toString(),
      parent ? `${parent.name} / ${category.name}` : category.name
    );
  }
  return names;
}

/** Category tree (two levels), excluding deleted categories. */
export async function listCategories(): Promise<CategoryNode[]> {
  await requirePermission(PERMISSIONS.PRODUCTS_READ);
  await connectDb();
  const categories = await ProductCategory.find({ deletedAt: null })
    .sort({ sortOrder: 1, name: 1 })
    .lean();

  const nodes = new Map<string, CategoryNode>();
  for (const category of categories) {
    nodes.set(category._id.toString(), {
      id: category._id.toString(),
      name: category.name,
      slug: category.slug,
      parentId: category.parentId ? category.parentId.toString() : null,
      sortOrder: category.sortOrder ?? 0,
      isActive: category.isActive,
      children: [],
    });
  }

  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else if (!node.parentId) roots.push(node);
  }
  return roots;
}

export async function createCategory(raw: unknown): Promise<CategoryNode> {
  const actor = await requirePermission(PERMISSIONS.PRODUCTS_WRITE);
  const ip = await clientIp();
  const input = createCategorySchema.parse(raw);
  await connectDb();

  let parent: { _id: mongoose.Types.ObjectId; slug: string; parentId?: unknown } | null = null;
  if (input.parentId) {
    parent = await ProductCategory.findOne({ _id: input.parentId, deletedAt: null })
      .select("slug parentId")
      .lean();
    if (!parent) throw new NotFoundError("Parent category not found.");
    if (parent.parentId) {
      throw new AppError(
        "Categories can only be nested one level deep.",
        400,
        "CATEGORY_DEPTH"
      );
    }
  }

  const ownSlug = slugify(input.name);
  if (!ownSlug) {
    throw new AppError("Category name must contain letters or digits.", 400);
  }
  const slug = parent ? `${parent.slug}-${ownSlug}` : ownSlug;

  try {
    return await withTransaction(async (session) => {
      const existing = await ProductCategory.findOne({ slug, deletedAt: null })
        .session(session)
        .select("_id");
      if (existing) {
        throw new ConflictError("A category with this name already exists here.");
      }
      const [category] = await ProductCategory.create(
        [
          {
            name: input.name,
            slug,
            parentId: parent?._id ?? null,
            sortOrder: input.sortOrder,
          },
        ],
        { session }
      );
      await writeAuditLog({
        userId: actor.sub,
        action: "category.create",
        entityType: "ProductCategory",
        entityId: category._id.toString(),
        newData: { name: category.name, slug, parentId: input.parentId ?? null },
        ipAddress: ip,
        session,
      });
      return {
        id: category._id.toString(),
        name: category.name,
        slug: category.slug,
        parentId: input.parentId ?? null,
        sortOrder: category.sortOrder ?? 0,
        isActive: category.isActive,
        children: [],
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ConflictError("A category with this name already exists here.");
    }
    throw error;
  }
}

/** Ensures a category can be assigned to a product. */
async function assertAssignableCategory(
  categoryId: string,
  currentCategoryId: string | null,
  session: mongoose.ClientSession
): Promise<void> {
  const category = await ProductCategory.findOne({ _id: categoryId, deletedAt: null })
    .select("isActive")
    .session(session)
    .lean();
  if (!category) throw new NotFoundError("Category not found.");
  // Keeping a product in its current (now inactive) category is allowed;
  // newly assigning an inactive category is not.
  if (!category.isActive && categoryId !== currentCategoryId) {
    throw new AppError("This category is inactive.", 400, "CATEGORY_INACTIVE");
  }
}

// ---------------------------------------------------------------------------
// Products: queries
// ---------------------------------------------------------------------------

export async function listProducts(raw: unknown = {}) {
  const viewer = await requirePermission(PERMISSIONS.PRODUCTS_READ);
  const { page, pageSize, search, categoryId, type, status } = listProductsSchema.parse(raw);
  await connectDb();

  const filter: Record<string, unknown> = { deletedAt: null };
  if (status === "active") filter.isActive = true;
  if (status === "inactive") filter.isActive = false;
  if (type) filter.type = type;
  if (categoryId) {
    // A parent category matches its own products and its children's.
    const children = await ProductCategory.find({ parentId: categoryId, deletedAt: null })
      .select("_id")
      .lean();
    filter.categoryId = { $in: [categoryId, ...children.map((c) => c._id)] };
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ sku: pattern }, { name: pattern }, { brand: pattern }, { model: pattern }];
  }

  const [items, total, names] = await Promise.all([
    Product.find(filter)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Product.countDocuments(filter),
    loadCategoryNames(),
  ]);

  return {
    items: items.map((item) => toProductDto(item as unknown as ProductLike, names, canSeeCost(viewer))),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getProduct(id: string): Promise<ProductDto> {
  const viewer = await requirePermission(PERMISSIONS.PRODUCTS_READ);
  const productId = objectIdSchema.parse(id);
  await connectDb();
  const product = await Product.findOne({ _id: productId, deletedAt: null }).lean();
  if (!product) throw new NotFoundError("Product not found.");
  return toProductDto(product as unknown as ProductLike, await loadCategoryNames(), canSeeCost(viewer));
}

// ---------------------------------------------------------------------------
// Products: mutations
// ---------------------------------------------------------------------------

const SKU_CONFLICT = "SKU already exists.";

async function assertSkuAvailable(
  sku: string,
  excludeId: string | null,
  session: mongoose.ClientSession
): Promise<void> {
  const existing = await Product.findOne({
    sku,
    deletedAt: null,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select("_id")
    .session(session);
  if (existing) throw new ConflictError(SKU_CONFLICT);
}

function rethrowSkuConflict(error: unknown): never {
  if (isDuplicateKeyError(error)) throw new ConflictError(SKU_CONFLICT);
  throw error;
}

async function loadProductForUpdate(id: string, session: mongoose.ClientSession) {
  const product = await Product.findOne({ _id: id, deletedAt: null }).session(session);
  if (!product) throw new NotFoundError("Product not found.");
  return product;
}

export async function createProduct(raw: unknown): Promise<ProductDto> {
  const actor = await requirePermission(PERMISSIONS.PRODUCTS_WRITE);
  const ip = await clientIp();
  const input = createProductSchema.parse(raw);

  try {
    const created = await withTransaction(async (session) => {
      await assertAssignableCategory(input.categoryId, null, session);
      await assertSkuAvailable(input.sku, null, session);
      const [product] = await Product.create(
        [{ ...costSafeFields(input, actor, "create"), createdBy: actor.sub, updatedBy: actor.sub }],
        { session }
      );
      await writeAuditLog({
        userId: actor.sub,
        action: "product.create",
        entityType: "Product",
        entityId: product._id.toString(),
        newData: productAuditSnapshot(product as unknown as ProductLike),
        ipAddress: ip,
        session,
      });
      return product;
    });
    return toProductDto(created as unknown as ProductLike, await loadCategoryNames(), canSeeCost(actor));
  } catch (error) {
    rethrowSkuConflict(error);
  }
}

export async function updateProduct(raw: unknown): Promise<ProductDto> {
  const actor = await requirePermission(PERMISSIONS.PRODUCTS_WRITE);
  const ip = await clientIp();
  const input = updateProductSchema.parse(raw);

  try {
    const updated = await withTransaction(async (session) => {
      const product = await loadProductForUpdate(input.id, session);
      const before = productAuditSnapshot(product as unknown as ProductLike);

      await assertAssignableCategory(
        input.categoryId,
        product.categoryId.toString(),
        session
      );
      if (input.sku !== product.sku) {
        await assertSkuAvailable(input.sku, input.id, session);
      }

      product.set({ ...costSafeFields(input, actor, "update"), updatedBy: actor.sub });
      await product.save({ session });

      await writeAuditLog({
        userId: actor.sub,
        action: "product.update",
        entityType: "Product",
        entityId: input.id,
        oldData: before,
        newData: productAuditSnapshot(product as unknown as ProductLike),
        ipAddress: ip,
        session,
      });
      return product;
    });
    return toProductDto(updated as unknown as ProductLike, await loadCategoryNames(), canSeeCost(actor));
  } catch (error) {
    rethrowSkuConflict(error);
  }
}

export async function setProductActive(raw: unknown): Promise<ProductDto> {
  const actor = await requirePermission(PERMISSIONS.PRODUCTS_WRITE);
  const ip = await clientIp();
  const input = setProductActiveSchema.parse(raw);

  const product = await withTransaction(async (session) => {
    const doc = await loadProductForUpdate(input.id, session);
    if (doc.isActive === input.isActive) return doc;
    doc.isActive = input.isActive;
    doc.set("updatedBy", actor.sub);
    await doc.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: input.isActive ? "product.activate" : "product.deactivate",
      entityType: "Product",
      entityId: input.id,
      oldData: { isActive: !input.isActive },
      newData: { isActive: input.isActive },
      ipAddress: ip,
      session,
    });
    return doc;
  });
  return toProductDto(product as unknown as ProductLike, await loadCategoryNames(), canSeeCost(actor));
}

export async function softDeleteProduct(id: string): Promise<void> {
  const actor = await requirePermission(PERMISSIONS.PRODUCTS_WRITE);
  const ip = await clientIp();
  const productId = objectIdSchema.parse(id);

  await withTransaction(async (session) => {
    const product = await loadProductForUpdate(productId, session);
    const before = productAuditSnapshot(product as unknown as ProductLike);
    product.deletedAt = new Date();
    product.isActive = false;
    product.set("updatedBy", actor.sub);
    await product.save({ session });
    await writeAuditLog({
      userId: actor.sub,
      action: "product.delete",
      entityType: "Product",
      entityId: productId,
      oldData: before,
      newData: { deletedAt: product.deletedAt },
      ipAddress: ip,
      session,
    });
  });
}
