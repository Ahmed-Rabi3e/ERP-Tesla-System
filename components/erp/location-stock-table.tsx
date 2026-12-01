import Link from "next/link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Item = {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  serialNumbers: string[];
  value: string | null;
};

/** Stock held at one location (used by the location and custody pages). */
export function LocationStockTable({ items, showCosts }: { items: Item[]; showCosts: boolean }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">No stock at this location.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SKU</TableHead>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Quantity</TableHead>
            <TableHead>Serial numbers</TableHead>
            {showCosts ? <TableHead className="text-right">Value</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.productId}>
              <TableCell className="font-mono text-xs">{item.sku}</TableCell>
              <TableCell>
                <Link href={`/inventory/products/${item.productId}`} className="underline-offset-4 hover:underline">
                  {item.name}
                </Link>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {item.quantity} {item.unit}
              </TableCell>
              <TableCell className="max-w-xs font-mono text-xs">
                {item.serialNumbers.length ? item.serialNumbers.join(", ") : "—"}
              </TableCell>
              {showCosts ? <TableCell className="text-right tabular-nums">{item.value}</TableCell> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
