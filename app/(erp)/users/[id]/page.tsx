import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-header";
import { UserProfileForm } from "@/components/erp/user-profile-form";
import { UserAccountActions } from "@/components/erp/user-account-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getUser } from "@/services/auth.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { NotFoundError } from "@/lib/errors";

type Props = { params: Promise<{ id: string }> };

function formatDate(value: Date | null) {
  return value ? new Date(value).toLocaleString("en-GB") : "Never";
}

export default async function UserDetailPage({ params }: Props) {
  const session = await requirePagePermission(PERMISSIONS.USERS_READ);
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();

  let user;
  try {
    user = await getUser(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const canWrite = hasPermission(session.permissions, PERMISSIONS.USERS_WRITE);
  const isSelf = user.id === session.sub;

  return (
    <div className="space-y-6">
      <PageHeader
        title={user.name}
        description={user.email}
        actions={
          <Badge variant={user.isActive ? "secondary" : "outline"}>
            {user.isActive ? "Active" : "Disabled"}
          </Badge>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profile and access</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <UserProfileForm user={user} canChangeAccess={!isSelf} />
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">Role</dt>
              <dd>{user.role}</dd>
              <dt className="text-muted-foreground">Effective permissions</dt>
              <dd className="flex flex-wrap gap-1">
                {user.permissions.map((permission) => (
                  <Badge key={permission} variant="outline">
                    {permission}
                  </Badge>
                ))}
              </dd>
            </dl>
          )}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Account</CardTitle>
          </CardHeader>
          <CardContent>
            <UserAccountActions user={user} isSelf={isSelf} />
          </CardContent>
        </Card>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Last sign-in: {formatDate(user.lastLoginAt)} · Created: {formatDate(user.createdAt)}
      </p>
    </div>
  );
}
