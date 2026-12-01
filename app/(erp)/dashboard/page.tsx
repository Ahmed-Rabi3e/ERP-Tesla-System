import Link from "next/link";
import { PageHeader } from "@/components/erp/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { connectDb } from "@/lib/db/mongoose";
import { User } from "@/models/user.model";
import { getInventorySummary } from "@/services/inventory.service";

export default async function DashboardPage() {
  const session = await requirePagePermission(PERMISSIONS.DASHBOARD_READ);

  let userCount: number | null = null;
  let inventory: Awaited<ReturnType<typeof getInventorySummary>> | null = null;
  let dbError: string | null = null;
  try {
    await connectDb();
    [userCount, inventory] = await Promise.all([
      User.countDocuments({ deletedAt: null, isActive: true }),
      getInventorySummary(),
    ]);
  } catch (error) {
    dbError =
      error instanceof Error
        ? error.message
        : "Database is not available yet.";
  }

  const custody = inventory?.custody ?? null;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`Welcome back, ${session.name}.`}
      />

      {dbError ? (
        <p className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {dbError} Confirm MongoDB is running and `.env.local` is configured.
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Active users
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">{userCount ?? "—"}</p>
          </CardContent>
        </Card>

        {inventory?.inventoryValue !== null && inventory !== null ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Inventory value
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">{inventory.inventoryValue}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {inventory.companyUnits} unit{inventory.companyUnits === 1 ? "" : "s"} at moving
                average cost, warehouses and engineer bags.
              </p>
            </CardContent>
          </Card>
        ) : null}

        {custody ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {custody.scope === "all" ? "Engineer custody" : "My bag"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">
                {custody.units} <span className="text-base font-normal text-muted-foreground">units</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {custody.scope === "all"
                  ? `Held by ${custody.engineers} engineer${custody.engineers === 1 ? "" : "s"}`
                  : "Company stock in your bag"}
                {custody.value ? ` · value ${custody.value}` : ""}.{" "}
                <Link href="/inventory/custody" className="underline underline-offset-4">
                  View
                </Link>
              </p>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Receivables
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold">—</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Derived from customer ledger in Phase 3.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
