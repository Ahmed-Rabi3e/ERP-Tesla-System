import { afterAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectDb, disconnectDb, withTransaction } from "@/lib/db/mongoose";
import { User, USER_EMAIL_INDEX_NAME } from "@/models/user.model";
import { AuditLog } from "@/models/audit-log.model";
import { configureTestEnv } from "./setup/db";

configureTestEnv();

afterAll(async () => {
  const connection = await connectDb();
  await connection.connection.dropDatabase();
  await disconnectDb();
});

describe("connectDb", () => {
  it("recovers after a failed connection attempt without a restart", async () => {
    await disconnectDb();
    const goodUri = process.env.MONGODB_URI!;

    // Point at a port with nothing listening and fail fast.
    process.env.MONGODB_URI = "mongodb://127.0.0.1:1/?directConnection=true";
    process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS = "300";
    await expect(connectDb()).rejects.toThrow();
    // A second call must try again rather than replay the cached failure.
    await expect(connectDb()).rejects.toThrow();

    process.env.MONGODB_URI = goodUri;
    process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS = "5000";
    const connection = await connectDb();
    expect(connection.connection.readyState).toBe(1);
    // Queries work, and the unique email index exists after recovery.
    await User.create({ name: "After", email: "after@example.test", passwordHash: "x", role: "SALES" });
    const names = (await User.collection.indexes()).map((index) => index.name);
    expect(names).toContain(USER_EMAIL_INDEX_NAME);
  });

  it("reuses the open connection", async () => {
    const first = await connectDb();
    const second = await connectDb();
    expect(second).toBe(first);
  });
});

describe("withTransaction", () => {
  it("commits all writes and returns the callback's result", async () => {
    await connectDb();
    const result = await withTransaction(async (session) => {
      const [user] = await User.create(
        [{ name: "Tx User", email: "tx@example.test", passwordHash: "x", role: "SALES" }],
        { session }
      );
      await AuditLog.create(
        [{ action: "test", entityType: "User", entityId: user._id.toString() }],
        { session }
      );
      return user._id.toString();
    });
    expect(typeof result).toBe("string");
    expect(await User.countDocuments({ _id: result })).toBe(1);
    expect(await AuditLog.countDocuments({ entityId: result })).toBe(1);
  });

  it("rolls back every write when the callback throws", async () => {
    await connectDb();
    await expect(
      withTransaction(async (session) => {
        await User.create(
          [{ name: "Rollback", email: "rollback@example.test", passwordHash: "x", role: "SALES" }],
          { session }
        );
        await AuditLog.create([{ action: "test", entityType: "Rollback" }], { session });
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    expect(await User.countDocuments({ email: "rollback@example.test" })).toBe(0);
    expect(await AuditLog.countDocuments({ entityType: "Rollback" })).toBe(0);
  });

  it("retries the callback on a transient transaction error", async () => {
    await connectDb();
    let attempts = 0;
    const result = await withTransaction(async (session) => {
      attempts += 1;
      await User.create(
        [{ name: "Retry", email: `retry@example.test`, passwordHash: "x", role: "SALES" }],
        { session }
      );
      if (attempts === 1) {
        const error = new mongoose.mongo.MongoServerError({
          message: "simulated write conflict",
          errorLabels: ["TransientTransactionError"],
          code: 112,
        });
        throw error;
      }
      return "ok";
    });
    expect(result).toBe("ok");
    expect(attempts).toBe(2);
    expect(await User.countDocuments({ email: "retry@example.test" })).toBe(1);
  });
});
