import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/erp/page-header";
import { ChangePasswordForm } from "@/components/erp/change-password-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getSession } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "My account",
};

export default async function AccountPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <div className="space-y-6">
      <PageHeader
        title="My account"
        description={`${session.name} · ${session.email} · ${session.role}`}
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Change password</CardTitle>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
    </div>
  );
}
