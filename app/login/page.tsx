import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/erp/login-form";
import { safeNextPath } from "@/lib/auth/redirect";
import { getSession } from "@/lib/auth/session";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Staff sign in",
};

type Props = {
  searchParams: Promise<{ next?: string }>;
};

async function hasLiveSession(): Promise<boolean> {
  try {
    return (await getSession()) !== null;
  } catch {
    // Database unavailable: show the form; signing in reports the error.
    return false;
  }
}

export default async function LoginPage({ searchParams }: Props) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);

  if (await hasLiveSession()) {
    redirect(nextPath);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Tesla Medical ERP</CardTitle>
          <CardDescription>
            Sign in with a staff account. Customer catalog remains public at
            Home, Products, and About.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm nextPath={nextPath} />
        </CardContent>
      </Card>
    </div>
  );
}
