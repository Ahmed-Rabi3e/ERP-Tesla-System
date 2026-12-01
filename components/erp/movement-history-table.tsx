import Link from "next/link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ENTRY_TYPE_LABELS, type EntryType } from "@/lib/inventory/constants";

type Entry = {
  id: string;
  createdAt: Date;
  entryType: EntryType;
  productId: string;
  sku: string;
  productName: string;
  location: string | null;
  counterpart: string | null;
  quantity: number;
  balanceAfter: number;
  unitCost: string | null;
  serialNumbers: string[];
  reason: string;
  reference: string;
  user: string;
};

export function MovementHistoryTable({
  items,
  showCosts,
  showProduct = true,
}: {
  items: Entry[];
  showCosts: boolean;
  showProduct?: boolean;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">No movements recorded yet.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Type</TableHead>
            {showProduct ? <TableHead>Product</TableHead> : null}
            <TableHead>Location</TableHead>
            <TableHead>From / to</TableHead>
            <TableHead className="text-right">Qty</TableHead>
            <TableHead className="text-right">Balance</TableHead>
            {showCosts ? <TableHead className="text-right">Unit cost</TableHead> : null}
            <TableHead>Details</TableHead>
            <TableHead>By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell className="whitespace-nowrap text-xs">
                {new Date(entry.createdAt).toLocaleString("en-GB")}
              </TableCell>
              <TableCell className="whitespace-nowrap">{ENTRY_TYPE_LABELS[entry.entryType]}</TableCell>
              {showProduct ? (
                <TableCell>
                  <Link href={`/inventory/products/${entry.productId}`} className="font-mono text-xs underline-offset-4 hover:underline">
                    {entry.sku}
                  </Link>
                </TableCell>
              ) : null}
              <TableCell className="font-mono text-xs">{entry.location}</TableCell>
              <TableCell className="font-mono text-xs">{entry.counterpart ?? "—"}</TableCell>
              <TableCell
                className={`text-right font-medium tabular-nums ${entry.quantity < 0 ? "text-destructive" : ""}`}
              >
                {entry.quantity > 0 ? `+${entry.quantity}` : entry.quantity}
              </TableCell>
              <TableCell className="text-right tabular-nums">{entry.balanceAfter}</TableCell>
              {showCosts ? <TableCell className="text-right tabular-nums">{entry.unitCost}</TableCell> : null}
              <TableCell className="max-w-xs text-xs">
                {[entry.reference, entry.reason, entry.serialNumbers.join(", ")].filter(Boolean).join(" · ") || "—"}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">{entry.user}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
