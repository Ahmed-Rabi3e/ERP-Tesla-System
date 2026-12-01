import { describe, expect, it } from "vitest";
import {
  createLocation,
  deleteLocation,
  getLocation,
  listEngineersWithoutBag,
  listLocations,
  setLocationActive,
  updateLocation,
} from "@/services/location.service";
import { receiveStock, transferStock } from "@/services/inventory.service";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { Location } from "@/models/location.model";
import { AuditLog } from "@/models/audit-log.model";
import { createTestUser, setupTestDatabase, signInAs } from "./setup/db";
import { clearInventoryBeforeEach, makeProduct, signInWithRole } from "./setup/inventory";

setupTestDatabase();
clearInventoryBeforeEach();

describe("location creation and validation", () => {
  it("creates a warehouse with a normalized code and an audit entry", async () => {
    await signInWithRole("MANAGER");
    const location = await createLocation({ code: " wh-main ", name: "Main warehouse", type: "WAREHOUSE" });
    expect(location).toMatchObject({ code: "WH-MAIN", type: "WAREHOUSE", engineerId: null, isActive: true });
    expect(await AuditLog.countDocuments({ action: "location.create" })).toBe(1);
  });

  it.each(["", "A", "-WH", "WH MAIN", "WH#1", "X".repeat(33)])("rejects code %j", async (code) => {
    await signInWithRole("ADMIN");
    await expect(createLocation({ code, name: "Main", type: "WAREHOUSE" })).rejects.toThrow();
  });

  it("rejects a duplicate code (case-insensitive)", async () => {
    await signInWithRole("ADMIN");
    await createLocation({ code: "WH-1", name: "One", type: "WAREHOUSE" });
    await expect(createLocation({ code: "wh-1", name: "Two", type: "WAREHOUSE" })).rejects.toThrow(ConflictError);
  });

  it("creates an engineer bag linked to an ENGINEER user, one bag per engineer", async () => {
    await signInWithRole("ADMIN");
    const engineer = await createTestUser({ role: "ENGINEER", name: "Ahmed" });
    const bag = await createLocation({ code: "ENG-AHMED", name: "Ahmed's bag", type: "ENGINEER", engineerId: engineer._id.toString() });
    expect(bag).toMatchObject({ type: "ENGINEER", engineerId: engineer._id.toString(), engineerName: "Ahmed" });
    await expect(
      createLocation({ code: "ENG-AHMED-2", name: "Second bag", type: "ENGINEER", engineerId: engineer._id.toString() })
    ).rejects.toThrow("This engineer already has a bag.");
  });

  it("requires an engineer for bags, refuses one for warehouses", async () => {
    await signInWithRole("ADMIN");
    const engineer = await createTestUser({ role: "ENGINEER" });
    await expect(createLocation({ code: "ENG-X", name: "Bag", type: "ENGINEER" })).rejects.toThrow(
      "Choose the engineer this bag belongs to."
    );
    await expect(
      createLocation({ code: "WH-X", name: "WH", type: "WAREHOUSE", engineerId: engineer._id.toString() })
    ).rejects.toThrow("A warehouse cannot be linked to an engineer.");
  });

  it("refuses non-engineer, disabled, or unknown users as bag owners", async () => {
    await signInWithRole("ADMIN");
    const sales = await createTestUser({ role: "SALES" });
    const disabled = await createTestUser({ role: "ENGINEER", isActive: false });
    await expect(
      createLocation({ code: "ENG-A", name: "Bag", type: "ENGINEER", engineerId: sales._id.toString() })
    ).rejects.toThrow("The selected user is not an engineer.");
    await expect(
      createLocation({ code: "ENG-B", name: "Bag", type: "ENGINEER", engineerId: disabled._id.toString() })
    ).rejects.toThrow("The selected engineer is disabled.");
    await expect(
      createLocation({ code: "ENG-C", name: "Bag", type: "ENGINEER", engineerId: "0".repeat(24) })
    ).rejects.toThrow(NotFoundError);
  });

  it("lists only engineers without a bag as candidates", async () => {
    await signInWithRole("ADMIN");
    const withBag = await createTestUser({ role: "ENGINEER", name: "Has bag" });
    await createTestUser({ role: "ENGINEER", name: "No bag" });
    await createLocation({ code: "ENG-1", name: "Bag", type: "ENGINEER", engineerId: withBag._id.toString() });
    const names = (await listEngineersWithoutBag()).map((e) => e.name);
    expect(names).toEqual(["No bag"]);
  });

  it("updates name and notes but never the code", async () => {
    await signInWithRole("ADMIN");
    const location = await createLocation({ code: "WH-1", name: "One", type: "WAREHOUSE" });
    const updated = await updateLocation({ id: location.id, name: "Renamed", notes: "Ground floor", code: "HACK" });
    expect(updated).toMatchObject({ code: "WH-1", name: "Renamed", notes: "Ground floor" });
  });
});

describe("location permissions and visibility", () => {
  it("only users with locations:write can create or change locations", async () => {
    for (const role of ["WAREHOUSE", "SALES", "ENGINEER", "ACCOUNTANT"] as const) {
      await signInWithRole(role);
      await expect(createLocation({ code: "WH-9", name: "Nope", type: "WAREHOUSE" })).rejects.toThrow(ForbiddenError);
    }
  });

  it("engineers see warehouses and only their own bag", async () => {
    await signInWithRole("ADMIN");
    const me = await createTestUser({ role: "ENGINEER" });
    const other = await createTestUser({ role: "ENGINEER" });
    await createLocation({ code: "WH-1", name: "WH", type: "WAREHOUSE" });
    const mine = await createLocation({ code: "ENG-ME", name: "Mine", type: "ENGINEER", engineerId: me._id.toString() });
    const theirs = await createLocation({ code: "ENG-OTHER", name: "Theirs", type: "ENGINEER", engineerId: other._id.toString() });

    await signInAs(me);
    expect((await listLocations()).map((l) => l.code).sort()).toEqual(["ENG-ME", "WH-1"]);
    await expect(getLocation(mine.id)).resolves.toMatchObject({ code: "ENG-ME" });
    await expect(getLocation(theirs.id)).rejects.toThrow("Location not found.");

    await signInWithRole("WAREHOUSE"); // has inventory:custody
    expect((await listLocations()).map((l) => l.code).sort()).toEqual(["ENG-ME", "ENG-OTHER", "WH-1"]);
  });
});

describe("deactivation and deletion rules", () => {
  it("cannot deactivate a location that holds stock; can once empty", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const a = await createLocation({ code: "WH-A", name: "Warehouse A", type: "WAREHOUSE" });
    const b = await createLocation({ code: "WH-B", name: "Warehouse B", type: "WAREHOUSE" });
    await receiveStock({ productId: product._id.toString(), locationId: a.id, quantity: 3 });

    await expect(setLocationActive({ id: a.id, isActive: false })).rejects.toThrow("still holds stock");
    await transferStock({ productId: product._id.toString(), fromLocationId: a.id, toLocationId: b.id, quantity: 3 });
    await expect(setLocationActive({ id: a.id, isActive: false })).resolves.toMatchObject({ isActive: false });
  });

  it("an inactive location cannot send or receive stock", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const a = await createLocation({ code: "WH-A", name: "Warehouse A", type: "WAREHOUSE" });
    await setLocationActive({ id: a.id, isActive: false });
    await expect(
      receiveStock({ productId: product._id.toString(), locationId: a.id, quantity: 1 })
    ).rejects.toThrow("Location WH-A is inactive.");
  });

  it("deletes only a location that never had stock or movements", async () => {
    await signInWithRole("ADMIN");
    const product = await makeProduct();
    const unused = await createLocation({ code: "WH-UNUSED", name: "Unused", type: "WAREHOUSE" });
    const used = await createLocation({ code: "WH-USED", name: "Used", type: "WAREHOUSE" });
    const other = await createLocation({ code: "WH-OTHER", name: "Other", type: "WAREHOUSE" });
    await receiveStock({ productId: product._id.toString(), locationId: used.id, quantity: 2 });
    await transferStock({ productId: product._id.toString(), fromLocationId: used.id, toLocationId: other.id, quantity: 2 });

    // Empty now, but it has history: must be kept.
    await expect(deleteLocation(used.id)).rejects.toThrow(ConflictError);
    await expect(deleteLocation(other.id)).rejects.toThrow("has inventory or movement history");

    await deleteLocation(unused.id);
    const stored = await Location.findById(unused.id).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    // The code can be reused after deletion.
    await expect(createLocation({ code: "WH-UNUSED", name: "Again", type: "WAREHOUSE" })).resolves.toBeTruthy();
  });
});
