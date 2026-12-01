import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

loadEnv({ path: resolve(process.cwd(), ".env.local") });
loadEnv({ path: resolve(process.cwd(), ".env") });

import { connectDb } from "@/lib/db/mongoose";
import { Role } from "@/models/role.model";
import { User } from "@/models/user.model";
import { ProductCategory } from "@/models/product-category.model";
import { Location } from "@/models/location.model";
import { hashPassword } from "@/lib/auth/password";
import { ROLE_PERMISSIONS, USER_ROLES } from "@/lib/auth/permissions";
import { createUserSchema, passwordSchema } from "@/validations/auth";

const ROLE_META: Record<
  (typeof USER_ROLES)[number],
  { name: string; description: string }
> = {
  ADMIN: {
    name: "Administrator",
    description: "Full access to configuration, ledgers, and inventory.",
  },
  MANAGER: {
    name: "Manager",
    description: "Operational oversight across sales, service, and inventory.",
  },
  ACCOUNTANT: {
    name: "Accountant",
    description: "Financial documents, payments, and reports.",
  },
  WAREHOUSE: {
    name: "Warehouse",
    description: "Stock locations, transfers, and purchase receipts.",
  },
  ENGINEER: {
    name: "Engineer",
    description: "Custody inventory and service-order consumption.",
  },
  SALES: {
    name: "Sales",
    description: "Customers, quotations, and sales invoices.",
  },
};

class SeedConfigError extends Error {}

/**
 * Reads and validates the admin settings before touching the database.
 * There is deliberately no fallback password: a predictable default would
 * leave a known credential on every fresh install.
 */
function readAdminConfig() {
  if (!process.env.MONGODB_URI || !process.env.AUTH_SECRET) {
    throw new SeedConfigError(
      "Set MONGODB_URI and AUTH_SECRET in .env.local before seeding."
    );
  }

  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.trim().length === 0) {
    throw new SeedConfigError(
      "SEED_ADMIN_PASSWORD is not set. Add a strong password to .env.local " +
        "(see .env.example) and run the seed again. Nothing was changed."
    );
  }
  const passwordCheck = passwordSchema.safeParse(password);
  if (!passwordCheck.success) {
    // Report the rule that failed, never the value.
    throw new SeedConfigError(
      `SEED_ADMIN_PASSWORD is not acceptable: ${passwordCheck.error.issues[0]?.message} Nothing was changed.`
    );
  }

  const emailCheck = createUserSchema.shape.email.safeParse(
    process.env.SEED_ADMIN_EMAIL || "admin@teslamedical.local"
  );
  if (!emailCheck.success) {
    throw new SeedConfigError("SEED_ADMIN_EMAIL is not a valid email address.");
  }

  return {
    email: emailCheck.data,
    name: process.env.SEED_ADMIN_NAME || "System Administrator",
    password,
  };
}

/** Default category tree, matching the public catalog's structure. */
const DEFAULT_CATEGORIES: { name: string; slug: string; children: string[] }[] = [
  { name: "Devices", slug: "devices", children: ["CBC", "Chemistry", "POCT", "Chemiluminescence"] },
  { name: "Spare Parts", slug: "spare-parts", children: ["CBC", "Chemistry"] },
];

/**
 * Inserts missing default categories only. Existing categories (including
 * renamed or deactivated ones) are left untouched, so re-running is safe.
 */
async function seedCategories() {
  let created = 0;
  for (const [rootIndex, root] of DEFAULT_CATEGORIES.entries()) {
    const parent = await ProductCategory.findOneAndUpdate(
      { slug: root.slug, deletedAt: null },
      { $setOnInsert: { name: root.name, slug: root.slug, parentId: null, sortOrder: rootIndex } },
      { upsert: true, new: true, includeResultMetadata: true }
    );
    if (!parent.lastErrorObject?.updatedExisting) created += 1;
    const parentId = parent.value!._id;
    for (const [childIndex, child] of root.children.entries()) {
      const slug = `${root.slug}-${child.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const result = await ProductCategory.updateOne(
        { slug, deletedAt: null },
        { $setOnInsert: { name: child, slug, parentId, sortOrder: childIndex } },
        { upsert: true }
      );
      created += result.upsertedCount;
    }
  }
  console.log(`Categories: ${created} created, existing ones left unchanged.`);
}

async function seed() {
  const admin = readAdminConfig();

  await connectDb();

  for (const code of USER_ROLES) {
    await Role.findOneAndUpdate(
      { code },
      {
        code,
        name: ROLE_META[code].name,
        description: ROLE_META[code].description,
        permissions: [...ROLE_PERMISSIONS[code]],
        isSystem: true,
        isActive: true,
        deletedAt: null,
      },
      { upsert: true, new: true }
    );
  }

  await seedCategories();

  // A default warehouse, created only if no location uses its code yet.
  const warehouse = await Location.updateOne(
    { code: "WH-MAIN", deletedAt: null },
    { $setOnInsert: { code: "WH-MAIN", name: "Main warehouse", type: "WAREHOUSE" } },
    { upsert: true }
  );
  console.log(warehouse.upsertedCount ? "Created warehouse WH-MAIN." : "Warehouse WH-MAIN already exists, left unchanged.");

  // Existing accounts are never modified: an existing admin keeps its
  // password, role, and status.
  const existing = await User.findOne({ email: admin.email, deletedAt: null });
  if (!existing) {
    await User.create({
      email: admin.email,
      name: admin.name,
      passwordHash: await hashPassword(admin.password),
      role: "ADMIN",
      isActive: true,
    });
    console.log(`Created admin user: ${admin.email}`);
  } else {
    console.log(`Admin user already exists, left unchanged: ${admin.email}`);
  }

  console.log("Seed complete.");
  process.exit(0);
}

seed().catch((error) => {
  if (error instanceof SeedConfigError) {
    console.error(`Seed aborted: ${error.message}`);
  } else {
    console.error(error);
  }
  process.exit(1);
});
