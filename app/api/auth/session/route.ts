import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { logout } from "@/services/auth.service";

// Sign-in goes through the `loginAction` server action only (single code path
// with throttling and auditing). This route exposes the current session for
// client-side consumers and supports sign-out.

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user: session });
}

export async function DELETE() {
  await logout();
  return NextResponse.json({ ok: true });
}
