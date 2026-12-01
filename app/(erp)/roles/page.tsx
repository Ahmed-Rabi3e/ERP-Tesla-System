import { PageHeader } from "@/components/erp/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listRoles } from "@/services/auth.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export default async function RolesPage() {
  await requirePagePermission(PERMISSIONS.ROLES_READ);
  const roles = await listRoles();

  return (
    <div>
      <PageHeader
        title="Roles"
        description="Built-in roles. Permissions shown here are exactly what the server enforces. Per-user overrides are edited on each user's page."
      />
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Role</TableHead>
              <TableHead>Permissions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roles.map((role) => (
              <TableRow key={role.id}>
                <TableCell className="align-top font-medium">
                  {role.name}
                  <div className="text-xs text-muted-foreground">{role.code}</div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {role.permissions.map((permission) => (
                      <Badge key={permission} variant="outline">
                        {permission}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
