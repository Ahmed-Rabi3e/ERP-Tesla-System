import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { EmptyState } from "@/components/erp/empty-state";
import { CreateLocationDialog } from "@/components/erp/create-location-dialog";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listEngineersWithoutBag, listLocations } from "@/services/location.service";
import { getSession } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { LOCATION_TYPE_LABELS } from "@/lib/inventory/constants";

export const metadata: Metadata = { title: "Stock locations" };

export default async function LocationsPage() {
  const session = await getSession();
  const canWrite = !!session && hasPermission(session.permissions, PERMISSIONS.LOCATIONS_WRITE);
  const [locations, engineers] = await Promise.all([
    listLocations({ includeInactive: true }),
    canWrite ? listEngineersWithoutBag() : Promise.resolve([]),
  ]);

  return (
    <div>
      <PageHeader
        title="Stock locations"
        description="Warehouses and engineer bags. Locations with history cannot be deleted; deactivate them once empty."
        actions={canWrite ? <CreateLocationDialog engineers={engineers} /> : null}
      />
      {locations.length === 0 ? (
        <EmptyState
          title="No locations yet"
          description={canWrite ? "Create a warehouse to start receiving stock." : "No locations are visible to you."}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Engineer</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {locations.map((location) => (
                <TableRow key={location.id}>
                  <TableCell className="font-mono text-xs">
                    <Link href={`/inventory/locations/${location.id}`} className="underline-offset-4 hover:underline">
                      {location.code}
                    </Link>
                  </TableCell>
                  <TableCell>{location.name}</TableCell>
                  <TableCell>{LOCATION_TYPE_LABELS[location.type]}</TableCell>
                  <TableCell>{location.engineerName ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={location.isActive ? "secondary" : "outline"}>
                      {location.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
