import type mongoose from "mongoose";
import { Counter } from "@/models/counter.model";

/**
 * Next value of a named sequence. Inside a transaction the increment commits
 * or rolls back with it, so numbers are never consumed by failed postings;
 * concurrent callers serialize on the counter document.
 */
export async function nextSequence(name: string, session?: mongoose.ClientSession): Promise<number> {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  ).lean();
  return counter!.seq;
}

/** "CUS" + 7 -> "CUS-000007" */
export function formatSequence(prefix: string, value: number, width = 6): string {
  return `${prefix}-${String(value).padStart(width, "0")}`;
}

/**
 * Creates the counter document outside any transaction (idempotent), so the
 * transactional increment is always an update and never a racing insert.
 */
export async function ensureSequence(name: string): Promise<void> {
  await Counter.updateOne({ _id: name }, { $setOnInsert: { seq: 0 } }, { upsert: true }).catch(
    (error: { code?: number }) => {
      if (error?.code !== 11000) throw error;
    }
  );
}
