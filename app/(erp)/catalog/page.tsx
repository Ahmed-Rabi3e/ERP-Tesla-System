import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { EmptyState } from "@/components/erp/empty-state";
import { CatalogFilters } from "@/components/erp/catalog-filters";
import { CreateProductDialog } from "@/components/erp/create-product-dialog";
import { CreateCategoryDialog } from "@/components/erp/create-category-dialog";
import { Badge } from "@/components/ui/badge";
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
import { listCategories, listProducts } from "@/services/product.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { PRODUCT_TYPE_LABELS } from "@/lib/product/constants";
import { toCategoryOptions } from "@/lib/product/category-options";

export const metadata: Metadata = { title: "Product catalog" };

type SearchParams = {
  page?: string;
  search?: string;
  category?: string;
  type?: string;
  status?: string;
};

type Props = { searchParams: Promise<SearchParams> };

const isObjectId = (value?: string) => !!value && /^[a-f0-9]{24}$/i.test(value);

function pageHref(params: SearchParams, page: number) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && key !== "page") query.set(key, value);
  }
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text ? `/catalog?${text}` : "/catalog";
}

export default async function CatalogPage({ searchParams }: Props) {
  const session = await requirePagePermission(PERMISSIONS.PRODUCTS_READ);
  const params = await searchParams;
  const canWrite = hasPermission(session.permissions, PERMISSIONS.PRODUCTS_WRITE);

  const filters = {
    search: params.search?.trim() || undefined,
    category: isObjectId(params.category) ? params.category : undefined,
    type: ["DEVICE", "SPARE_PART", "CONSUMABLE"].includes(params.type ?? "")
      ? params.type
      : undefined,
    status: ["active", "inactive"].includes(params.status ?? "") ? params.status : undefined,
  };
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [tree, result] = await Promise.all([
    listCategories(),
    listProducts({
      page,
      search: filters.search,
      categoryId: filters.category,
      type: filters.type,
      status: filters.status,
    }),
  ]);
  const options = toCategoryOptions(tree);
  const activeOptions = options.filter((option) => option.isActive);
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product catalog"
        description="Devices, spare parts, and consumables. Stock levels are tracked by inventory transactions, not here."
        actions={
          canWrite ? (
            <CreateProductDialog
              categories={activeOptions}
              showCost={hasPermission(session.permissions, PERMISSIONS.INVENTORY_VALUATION)}
            />
          ) : null
        }
      />

      <div>
        <CatalogFilters categories={options} values={{ ...filters, status: params.status }} />

        {result.items.length === 0 ? (
          <EmptyState
            title={hasFilters ? "No matching products" : "No products yet"}
            description={
              hasFilters
                ? "Try a different search or clear the filters."
                : canWrite
                  ? "Create the first product with the New product button."
                  : "Products will appear here once they are added."
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">List price</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.items.map((product) => (
                    <TableRow key={product.id}>
                      <TableCell className="font-mono text-xs">{product.sku}</TableCell>
                      <TableCell className="font-medium">
                        <Link
                          href={`/catalog/${product.id}`}
                          className="underline-offset-4 hover:underline"
                        >
                          {product.name}
                        </Link>
                      </TableCell>
                      <TableCell>{product.categoryName}</TableCell>
                      <TableCell>{PRODUCT_TYPE_LABELS[product.type]}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {product.listPrice} {product.currency}
                      </TableCell>
                      <TableCell>
                        <Badge variant={product.isActive ? "secondary" : "outline"}>
                          {product.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
              <span>
                {result.total} product{result.total === 1 ? "" : "s"} · page {result.page} of{" "}
                {result.pageCount}
              </span>
              <div className="flex gap-2">
                {result.page > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(params, result.page - 1)}>Previous</Link>
                  </Button>
                ) : null}
                {result.page < result.pageCount ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={pageHref(params, result.page + 1)}>Next</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">Categories</CardTitle>
          {canWrite ? (
            <CreateCategoryDialog
              parents={tree.map((root) => ({ id: root.id, name: root.name }))}
            />
          ) : null}
        </CardHeader>
        <CardContent>
          {tree.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No categories yet. Run <code>npm run seed</code> for the defaults or create one.
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tree.map((root) => (
                <li key={root.id} className="rounded-md border p-3">
                  <Link
                    href={`/catalog?category=${root.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {root.name}
                  </Link>
                  {!root.isActive ? (
                    <Badge variant="outline" className="ml-2">
                      Inactive
                    </Badge>
                  ) : null}
                  {root.children.length > 0 ? (
                    <ul className="mt-2 flex flex-wrap gap-1">
                      {root.children.map((child) => (
                        <li key={child.id}>
                          <Link href={`/catalog?category=${child.id}`}>
                            <Badge variant="outline">{child.name}</Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
