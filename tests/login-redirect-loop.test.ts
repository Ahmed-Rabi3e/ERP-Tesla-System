import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import LoginPage from "@/app/login/page";
import { User } from "@/models/user.model";
import { createTestUser, setupTestDatabase, signInAs } from "./setup/db";
import { RedirectSignal } from "./setup/next-mocks";

setupTestDatabase();

function requestWithCookie(path: string, token?: string) {
  const request = new NextRequest(new URL(path, "http://localhost:3000"));
  if (token) request.cookies.set(process.env.AUTH_COOKIE_NAME!, token);
  return request;
}

async function renderLogin(next?: string) {
  return LoginPage({ searchParams: Promise.resolve(next ? { next } : {}) });
}

describe("no /login <-> /dashboard redirect loop for revoked sessions", () => {
  it("middleware lets /login through even with a signed token", async () => {
    const user = await createTestUser();
    const token = await signInAs(user);
    const response = await middleware(requestWithCookie("/login", token));
    expect(response.headers.get("location")).toBeNull();
  });

  it("middleware still sends anonymous users from ERP pages to /login", async () => {
    const response = await middleware(requestWithCookie("/users"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fusers");
  });

  it("login page renders the form when the session was revoked", async () => {
    const user = await createTestUser();
    await signInAs(user);
    await User.updateOne({ _id: user._id }, { isActive: false });
    await expect(renderLogin()).resolves.toBeTruthy();
  });

  it("login page forwards a live session to a safe next path", async () => {
    const user = await createTestUser();
    await signInAs(user);
    await expect(renderLogin("/users")).rejects.toMatchObject({ location: "/users" });
    await expect(renderLogin("//evil.com")).rejects.toBeInstanceOf(RedirectSignal);
    await expect(renderLogin("//evil.com")).rejects.toMatchObject({
      location: "/dashboard",
    });
  });
});
