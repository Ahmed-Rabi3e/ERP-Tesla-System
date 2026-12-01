import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-header";
import { ProductForm } from "@/components/erp/product-form";
import { ProductActions } from "@/components/erp/product-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getProduct, listCategories } from "@/services/product.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { NotFoundError } from "@/lib/errors";
import { PRODUCT_TYPE_LABELS } from "@/lib/product/constants";
import { toCategoryOptions } from "@/lib/product/category-options";

type Props = { params: Promise<{ id: string }> };

function formatDate(value: Date | null) {
  return value ? new Date(value).toLocaleString("en-GB") : "—";
}

export default async function ProductDetailPage({ params }: Props) {
  const session = await requirePagePermission(PERMISSIONS.PRODUCTS_READ);
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();

  let product;
  try {
    product = await getProduct(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const canWrite = hasPermission(session.permissions, PERMISSIONS.PRODUCTS_WRITE);
  const categories = canWrite ? toCategoryOptions(await listCategories()) : [];

  const details: [string, string][] = [
    ["SKU", product.sku],
    ["Type", PRODUCT_TYPE_LABELS[product.type]],
    ["Category", product.categoryName],
    ["Brand", product.brand || "—"],
    ["Model", product.model || "—"],
    ["Unit", product.unit],
    ["List price", `${product.listPrice} ${product.currency}`],
    ...(product.costPrice !== null
      ? ([["Cost price", `${product.costPrice} ${product.currency}`]] as [string, string][])
      : []),
    ["Serial tracked", product.isSerialized ? "Yes" : "No"],
    ["Description", product.description || "—"],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={product.name}
        description={product.sku}
        actions={
          <>
            <Badge variant={product.isActive ? "secondary" : "outline"}>
              {product.isActive ? "Active" : "Inactive"}
            </Badge>
            <Button asChild variant="ghost" size="sm">
              <Link href="/catalog">Back to catalog</Link>
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{canWrite ? "Edit product" : "Details"}</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <ProductForm
              categories={categories}
              showCost={product.costPrice !== null}
              product={{
                id: product.id,
                sku: product.sku,
                name: product.name,
                description: product.description,
                type: product.type,
                categoryId: product.categoryId,
                brand: product.brand,
                model: product.model,
                unit: product.unit,
                listPrice: product.listPrice,
                // Users without cost access never see or change the cost.
                costPrice: product.costPrice ?? "0",
                currency: product.currency,
                isSerialized: product.isSerialized,
              }}
            />
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <ProductActions
              product={{ id: product.id, name: product.name, isActive: product.isActive }}
            />
          </CardContent>
        </Card>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Created: {formatDate(product.createdAt)} · Updated: {formatDate(product.updatedAt)}
      </p>
    </div>
  );
}
