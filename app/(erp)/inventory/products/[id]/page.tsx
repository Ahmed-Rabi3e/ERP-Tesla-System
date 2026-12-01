import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-header";
import { MovementHistoryTable } from "@/components/erp/movement-history-table";
import { Pager } from "@/components/erp/pager";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getMovementHistory, getProductStock } from "@/services/inventory.service";
import { getSession } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { NotFoundError } from "@/lib/errors";
import { LOCATION_TYPE_LABELS } from "@/lib/inventory/constants";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
};

export default async function ProductMovementsPage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const session = await getSession();
  const canHistory = !!session && hasPermission(session.permissions, PERMISSIONS.INVENTORY_HISTORY);

  let stock;
  try {
    stock = await getProductStock(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const history = canHistory ? await getMovementHistory({ productId: id, page }) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={stock.product.name}
        description={`${stock.product.sku}${stock.product.isSerialized ? " · serial tracked" : ""}`}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/inventory">Back to stock</Link>
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Stock by location · {stock.totalQty} {stock.product.unit}
            {stock.averageCost ? ` · average cost ${stock.averageCost}` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {stock.locations.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not in stock at any location you can see.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Location</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stock.locations.map((row) => (
                    <TableRow key={row.locationId}>
                      <TableCell>
                        <Link href={`/inventory/locations/${row.locationId}`} className="underline-offset-4 hover:underline">
                          {row.code}
                        </Link>{" "}
                        <span className="text-muted-foreground">{row.name}</span>
                      </TableCell>
                      <TableCell>{LOCATION_TYPE_LABELS[row.type]}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {history ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Movement history</CardTitle>
          </CardHeader>
          <CardContent>
            <MovementHistoryTable items={history.items} showCosts={history.showCosts} showProduct={false} />
            <Pager
              basePath={`/inventory/products/${id}`}
              params={{}}
              page={history.page}
              pageCount={history.pageCount}
              total={history.total}
              noun="entry"
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
