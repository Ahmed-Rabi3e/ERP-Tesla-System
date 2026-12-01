import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { EmptyState } from "@/components/erp/empty-state";
import { LocationStockTable } from "@/components/erp/location-stock-table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getEngineerCustody } from "@/services/inventory.service";

export const metadata: Metadata = { title: "Engineer custody" };

export default async function EngineerCustodyPage() {
  const custody = await getEngineerCustody();

  return (
    <div className="space-y-6">
      <PageHeader
        title={custody.scope === "all" ? "Engineer custody" : "My bag"}
        description="Company stock held in engineers' bags. It counts toward company inventory until it is consumed."
      />
      {custody.bags.length === 0 ? (
        <EmptyState
          title="No engineer bags"
          description={
            custody.scope === "all"
              ? "Create an engineer bag under Locations, then transfer stock to it."
              : "You do not have a bag yet. Ask a manager to create one for you."
          }
        />
      ) : (
        custody.bags.map((bag) => (
          <Card key={bag.location.id}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">
                <Link href={`/inventory/locations/${bag.location.id}`} className="underline-offset-4 hover:underline">
                  {bag.location.engineerName ?? bag.location.name}
                </Link>{" "}
                <span className="font-mono text-xs text-muted-foreground">{bag.location.code}</span>
              </CardTitle>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>
                  {bag.totalUnits} unit{bag.totalUnits === 1 ? "" : "s"}
                  {bag.totalValue ? ` · ${bag.totalValue}` : ""}
                </span>
                {!bag.location.isActive ? <Badge variant="outline">Inactive</Badge> : null}
              </div>
            </CardHeader>
            <CardContent>
              <LocationStockTable items={bag.items} showCosts={bag.showCosts} />
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
