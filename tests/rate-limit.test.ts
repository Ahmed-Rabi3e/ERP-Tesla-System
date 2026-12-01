import { beforeEach, describe, expect, it } from "vitest";
import {
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MS,
  clearLoginFailures,
  loginRetryAfterSeconds,
  recordLoginFailure,
  resetLoginThrottle,
} from "@/lib/auth/rate-limit";

describe("login throttle", () => {
  beforeEach(() => resetLoginThrottle());

  it("allows attempts below the limit", () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i += 1) {
      recordLoginFailure("a@example.test", "1.1.1.1", 1_000);
    }
    expect(loginRetryAfterSeconds("a@example.test", "1.1.1.1", 1_000)).toBe(0);
  });

  it("blocks after the limit and releases after the window", () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
      recordLoginFailure("a@example.test", "1.1.1.1", 1_000);
    }
    expect(loginRetryAfterSeconds("a@example.test", "1.1.1.1", 1_000)).toBe(
      LOGIN_WINDOW_MS / 1000
    );
    expect(
      loginRetryAfterSeconds("a@example.test", "1.1.1.1", 1_000 + LOGIN_WINDOW_MS)
    ).toBe(0);
  });

  it("tracks each IP and email pair separately, case-insensitively", () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
      recordLoginFailure("A@Example.test", "1.1.1.1", 1_000);
    }
    expect(loginRetryAfterSeconds("a@example.test", "1.1.1.1", 1_000)).toBeGreaterThan(0);
    expect(loginRetryAfterSeconds("a@example.test", "2.2.2.2", 1_000)).toBe(0);
    expect(loginRetryAfterSeconds("b@example.test", "1.1.1.1", 1_000)).toBe(0);
  });

  it("clears failures after a successful sign-in", () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
      recordLoginFailure("a@example.test", undefined, 1_000);
    }
    clearLoginFailures("a@example.test", undefined);
    expect(loginRetryAfterSeconds("a@example.test", undefined, 1_000)).toBe(0);
  });
});
