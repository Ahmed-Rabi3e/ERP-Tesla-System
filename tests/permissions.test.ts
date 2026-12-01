import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  USER_ROLES,
  hasPermission,
  resolvePermissions,
} from "@/lib/auth/permissions";

describe("resolvePermissions", () => {
  it("returns the role's permissions when there are no overrides", () => {
    expect(new Set(resolvePermissions("SALES"))).toEqual(
      new Set(ROLE_PERMISSIONS.SALES)
    );
  });

  it("gives ADMIN every permission", () => {
    expect(new Set(resolvePermissions("ADMIN"))).toEqual(
      new Set(Object.values(PERMISSIONS))
    );
  });

  it("adds extra permissions", () => {
    const result = resolvePermissions("SALES", [PERMISSIONS.REPORTS_READ]);
    expect(result).toContain(PERMISSIONS.REPORTS_READ);
  });

  it("removes denied permissions, and deny wins over grant", () => {
    const result = resolvePermissions(
      "MANAGER",
      [PERMISSIONS.ROLES_WRITE],
      [PERMISSIONS.USERS_READ, PERMISSIONS.ROLES_WRITE]
    );
    expect(result).not.toContain(PERMISSIONS.USERS_READ);
    expect(result).not.toContain(PERMISSIONS.ROLES_WRITE);
  });

  it("does not return duplicates", () => {
    const result = resolvePermissions("SALES", [PERMISSIONS.SALES_READ]);
    expect(result.length).toBe(new Set(result).size);
  });

  it("defines permissions for every role", () => {
    for (const role of USER_ROLES) {
      expect(ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
      expect(ROLE_PERMISSIONS[role]).toContain(PERMISSIONS.DASHBOARD_READ);
    }
  });
});

describe("hasPermission", () => {
  const granted = [PERMISSIONS.USERS_READ, PERMISSIONS.DASHBOARD_READ];

  it("accepts a single granted permission", () => {
    expect(hasPermission(granted, PERMISSIONS.USERS_READ)).toBe(true);
  });

  it("rejects a missing permission", () => {
    expect(hasPermission(granted, PERMISSIONS.USERS_WRITE)).toBe(false);
  });

  it("requires every permission in a list", () => {
    expect(
      hasPermission(granted, [PERMISSIONS.USERS_READ, PERMISSIONS.DASHBOARD_READ])
    ).toBe(true);
    expect(
      hasPermission(granted, [PERMISSIONS.USERS_READ, PERMISSIONS.USERS_WRITE])
    ).toBe(false);
  });

  it("rejects everything for an empty grant list", () => {
    expect(hasPermission([], PERMISSIONS.DASHBOARD_READ)).toBe(false);
  });
});
