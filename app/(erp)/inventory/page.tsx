import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { EmptyState } from "@/components/erp/empty-state";
import { Pager } from "@/components/erp/pager";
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
import { getStockOverview } from "@/services/inventory.service";

export const metadata: Metadata = { title: "Stock overview" };

type Props = { searchParams: Promise<{ page?: string; search?: string; inStock?: string }> };

export default async function StockOverviewPage({ searchParams }: Props) {
  const params = await searchParams;
  const search = params.search?.trim() || undefined;
  const inStockOnly = params.inStock === "1";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const overview = await getStockOverview({ page, search, inStockOnly });
  const engineerHeading = overview.engineerScope === "all" ? "Engineer bags" : "My bag";

  return (
    <div>
      <PageHeader
        title="Stock overview"
        description="Company stock per product. Engineer bags are company inventory; transfers move stock without changing the total."
      />

      <form action="/inventory" className="mb-4 flex flex-wrap items-center gap-2">
        <Input name="search" defaultValue={search} placeholder="Search SKU or name" aria-label="Search products" className="w-full sm:w-72" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="inStock" value="1" defaultChecked={inStockOnly} className="size-4" />
          In stock only
        </label>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {overview.items.length === 0 ? (
        <EmptyState
          title="No products to show"
          description={search || inStockOnly ? "Try a different search or show all products." : "Add products in the catalog, then receive stock."}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Warehouses</TableHead>
                  <TableHead className="text-right">{engineerHeading}</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  {overview.showCosts ? (
                    <>
                      <TableHead className="text-right">Avg. cost</TableHead>
                      <TableHead className="text-right">Value</TableHead>
                    </>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.items.map((item) => (
                  <TableRow key={item.productId}>
                    <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                    <TableCell>
                      <Link href={`/inventory/products/${item.productId}`} className="underline-offset-4 hover:underline">
                        {item.name}
                      </Link>
                      {!item.isActive ? <span className="ml-2 text-xs text-muted-foreground">(inactive)</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{item.warehouseQty}</TableCell>
                    <TableCell className="text-right tabular-nums">{item.engineerQty}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {item.totalQty} {item.unit}
                    </TableCell>
                    {overview.showCosts ? (
                      <>
                        <TableCell className="text-right tabular-nums">{item.averageCost ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.value ?? "—"}</TableCell>
                      </>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager
            basePath="/inventory"
            params={{ search, inStock: inStockOnly ? "1" : undefined }}
            page={overview.page}
            pageCount={overview.pageCount}
            total={overview.total}
            noun="product"
          />
        </>
      )}
    </div>
  );
}
