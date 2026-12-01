import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/redirect";

describe("safeNextPath", () => {
  it.each([
    ["/users", "/users"],
    ["/users/abc?tab=1#x", "/users/abc?tab=1#x"],
    ["/dashboard", "/dashboard"],
  ])("keeps same-origin path %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    "//evil.com",
    "//evil.com/dashboard",
    "/\\evil.com",
    "/\\/evil.com",
    "https://evil.com",
    "http:/evil.com",
    "javascript:alert(1)",
    "evil.com",
    "",
    "/foo\r\nSet-Cookie:x",
    "/foo\u0000bar",
    "/login",
    "/" + "a".repeat(3000),
  ])("rejects %j", (input) => {
    expect(safeNextPath(input)).toBe("/dashboard");
  });

  it("rejects non-string values", () => {
    expect(safeNextPath(undefined)).toBe("/dashboard");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath(["/users"])).toBe("/dashboard");
  });

  it("keeps percent-encoded characters encoded (no header injection)", () => {
    expect(safeNextPath("/%0d%0aSet-Cookie:x")).toBe("/%0d%0aSet-Cookie:x");
  });

  it("does not let an encoded value escape the origin", () => {
    // Decoding is left to the router; the result must remain a local path.
    const result = safeNextPath("/%2F%2Fevil.com");
    expect(result.startsWith("/")).toBe(true);
    expect(result.startsWith("//")).toBe(false);
  });
});
