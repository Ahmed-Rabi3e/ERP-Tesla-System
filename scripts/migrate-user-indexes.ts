/**
 * One-off index migration for the `users` collection.
 *
 * Older versions declared `email` as globally unique (`email_1`), which
 * prevents reusing the email of a soft-deleted user. This script replaces it
 * with a partial unique index that only covers non-deleted users, and drops the
 * redundant `email_1_deletedAt_1` index.
 *
 * Only indexes are changed; no documents are modified or deleted.
 * Runs as a dry run unless `--apply` is passed:
 *
 *   npm run db:migrate-user-indexes            # show what would change
 *   npm run db:migrate-user-indexes -- --apply # apply
 */
import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

loadEnv({ path: resolve(process.cwd(), ".env.local") });
loadEnv({ path: resolve(process.cwd(), ".env") });

import { connectDb, disconnectDb } from "@/lib/db/mongoose";
import { User, USER_EMAIL_INDEX_NAME } from "@/models/user.model";

const LEGACY_INDEXES = ["email_1", "email_1_deletedAt_1"];

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDb();

  const collection = User.collection;
  const existing = await collection.indexes();
  const names = new Set(existing.map((index) => index.name));

  const toDrop = LEGACY_INDEXES.filter((name) => names.has(name));
  const needsCreate = !names.has(USER_EMAIL_INDEX_NAME);

  if (needsCreate) {
    // The new index fails to build if two non-deleted users share an email.
    const duplicates = await collection
      .aggregate<{ _id: string; count: number }>([
        { $match: { deletedAt: null } },
        { $group: { _id: "$email", count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ])
      .toArray();
    if (duplicates.length > 0) {
      console.error(
        "Cannot create the new index: these emails belong to more than one non-deleted user:",
        duplicates.map((row) => row._id)
      );
      process.exitCode = 1;
      return;
    }
  }

  console.log(`Indexes to drop: ${toDrop.length ? toDrop.join(", ") : "none"}`);
  console.log(`Create ${USER_EMAIL_INDEX_NAME}: ${needsCreate ? "yes" : "already present"}`);

  if (!apply) {
    console.log("Dry run. Re-run with --apply to make these changes.");
    return;
  }

  // Create the new index first so email uniqueness is never unenforced.
  if (needsCreate) {
    await User.createIndexes();
    console.log(`Created ${USER_EMAIL_INDEX_NAME}.`);
  }
  for (const name of toDrop) {
    await collection.dropIndex(name);
    console.log(`Dropped ${name}.`);
  }
  console.log("Done.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
