import Link from "next/link";
import { PageHeader } from "@/components/erp/page-header";
import { EmptyState } from "@/components/erp/empty-state";
import { CreateUserDialog } from "@/components/erp/create-user-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listUsers } from "@/services/auth.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";

type Props = {
  searchParams: Promise<{ page?: string; search?: string }>;
};

function pageHref(page: number, search?: string) {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (search) params.set("search", search);
  const query = params.toString();
  return query ? `/users?${query}` : "/users";
}

export default async function UsersPage({ searchParams }: Props) {
  const session = await requirePagePermission(PERMISSIONS.USERS_READ);
  const params = await searchParams;
  const search = params.search?.trim() || undefined;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const result = await listUsers({ page, search });
  const canWrite = hasPermission(session.permissions, PERMISSIONS.USERS_WRITE);

  return (
    <div>
      <PageHeader
        title="Users"
        description="Staff accounts for Tesla Medical ERP. Deleted users are hidden from this list."
        actions={canWrite ? <CreateUserDialog /> : null}
      />

      <form className="mb-4 flex max-w-md gap-2" action="/users">
        <Input
          name="search"
          defaultValue={search}
          placeholder="Search name or email"
          aria-label="Search users"
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title={search ? "No matching users" : "No users yet"}
          description={
            search
              ? "Try a different name or email."
              : "Run npm run seed to create the first administrator, then sign in."
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/users/${user.id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {user.name}
                      </Link>
                    </TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>{user.role}</TableCell>
                    <TableCell>
                      <Badge variant={user.isActive ? "secondary" : "outline"}>
                        {user.isActive ? "Active" : "Disabled"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {result.total} user{result.total === 1 ? "" : "s"} · page {result.page} of{" "}
              {result.pageCount}
            </span>
            <div className="flex gap-2">
              {result.page > 1 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(result.page - 1, search)}>Previous</Link>
                </Button>
              ) : null}
              {result.page < result.pageCount ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(result.page + 1, search)}>Next</Link>
                </Button>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
