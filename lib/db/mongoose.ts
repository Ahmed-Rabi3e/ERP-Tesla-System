import mongoose from "mongoose";
import { getServerEnv } from "@/lib/env";

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

declare global {
  var mongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = global.mongooseCache ?? {
  conn: null,
  promise: null,
};

if (!global.mongooseCache) {
  global.mongooseCache = cache;
}

export async function connectDb(): Promise<typeof mongoose> {
  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  if (!cache.promise) {
    const env = getServerEnv();
    cache.promise = mongoose
      .connect(env.MONGODB_URI, {
        dbName: env.MONGODB_DB_NAME,
        bufferCommands: false,
        serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
      })
      .then(async (connected) => {
        await import("@/models/index");
        await ensureIndexes(connected);
        return connected;
      })
      .catch((error: unknown) => {
        // Never cache a failed connection attempt: the next call must retry,
        // e.g. when the local MongoDB service starts after the app.
        cache.promise = null;
        cache.conn = null;
        throw error;
      });
  }

  cache.conn = await cache.promise;
  return cache.conn;
}

/**
 * Mongoose builds indexes automatically through `Model.init()`, but it
 * memoises the first attempt, including one that failed because the server was
 * not reachable yet. Ensuring indexes after every successful connection keeps
 * constraints such as the unique email index in place after a recovery.
 * Index problems are logged rather than blocking the connection.
 */
async function ensureIndexes(connected: typeof mongoose): Promise<void> {
  await Promise.all(
    Object.values(connected.models).map(async (model) => {
      try {
        await model.createIndexes();
      } catch (error) {
        console.error(`[db] Could not ensure indexes for ${model.modelName}:`, error);
      }
    })
  );
}

/** Test helper: closes the connection and clears the cache. */
export async function disconnectDb(): Promise<void> {
  cache.conn = null;
  cache.promise = null;
  await mongoose.disconnect();
}

/**
 * Runs `work` inside a MongoDB transaction.
 *
 * Uses Mongoose's `connection.transaction()`, which wraps the driver's
 * `session.withTransaction()`: it retries the whole callback on
 * `TransientTransactionError` and retries the commit on
 * `UnknownTransactionCommitResult`, and resets Mongoose document state between
 * retries. Because of the retries, `work` must not have side effects outside
 * the database (sending emails, writing files, mutating outer state).
 *
 * Requires MongoDB to run as a replica set (a single-node replica set is fine).
 */
export async function withTransaction<T>(
  work: (session: mongoose.ClientSession) => Promise<T>
): Promise<T> {
  const connection = await connectDb();
  return connection.connection.transaction<T>(work);
}
