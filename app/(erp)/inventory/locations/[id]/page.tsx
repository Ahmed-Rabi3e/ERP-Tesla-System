import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-header";
import { LocationActions } from "@/components/erp/location-actions";
import { LocationStockTable } from "@/components/erp/location-stock-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getLocation } from "@/services/location.service";
import { getLocationStock } from "@/services/inventory.service";
import { getSession } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { NotFoundError } from "@/lib/errors";
import { LOCATION_TYPE_LABELS } from "@/lib/inventory/constants";

type Props = { params: Promise<{ id: string }> };

export default async function LocationPage({ params }: Props) {
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();
  const session = await getSession();

  let location;
  let stock;
  try {
    [location, stock] = await Promise.all([getLocation(id), getLocationStock(id)]);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const canWrite = !!session && hasPermission(session.permissions, PERMISSIONS.LOCATIONS_WRITE);
  const canHistory = !!session && hasPermission(session.permissions, PERMISSIONS.INVENTORY_HISTORY);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${location.code} · ${location.name}`}
        description={`${LOCATION_TYPE_LABELS[location.type]}${location.engineerName ? ` of ${location.engineerName}` : ""}`}
        actions={
          <>
            <Badge variant={location.isActive ? "secondary" : "outline"}>
              {location.isActive ? "Active" : "Inactive"}
            </Badge>
            {canHistory ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/inventory/history?location=${location.id}`}>Movement history</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Stock · {stock.totalUnits} unit{stock.totalUnits === 1 ? "" : "s"}
            {stock.totalValue ? ` · value ${stock.totalValue}` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <LocationStockTable items={stock.items} showCosts={stock.showCosts} />
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Manage location</CardTitle>
          </CardHeader>
          <CardContent>
            <LocationActions location={location} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
