import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { reconcileInventory } from "@/services/inventory.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Inventory reconciliation" };

const KIND_LABELS = {
  BALANCE: "Location balance",
  COMPANY_TOTAL: "Company total",
  SERIALS: "Serial numbers in stock",
} as const;

export default async function ReconcilePage() {
  await requirePagePermission(PERMISSIONS.INVENTORY_ADJUST);
  const report = await reconcileInventory();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inventory reconciliation"
        description="Recomputes stock from the ledger and compares it with stored balances, company totals, and serial records. Read-only."
      />
      <p className="text-sm text-muted-foreground">
        Checked {report.pairsChecked} product/location balance(s) and {report.productsChecked} product total(s) at{" "}
        {report.checkedAt.toLocaleString("en-GB")}.
      </p>
      {report.issues.length === 0 ? (
        <Alert>
          <AlertDescription>Everything matches the ledger. No discrepancies found.</AlertDescription>
        </Alert>
      ) : (
        <>
          <Alert variant="destructive">
            <AlertDescription>
              {report.issues.length} discrepanc{report.issues.length === 1 ? "y" : "ies"} found. Stored data
              disagrees with the ledger; investigate before posting adjustments.
            </AlertDescription>
          </Alert>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Check</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Ledger</TableHead>
                  <TableHead className="text-right">Stored</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.issues.map((issue, index) => (
                  <TableRow key={index}>
                    <TableCell>{KIND_LABELS[issue.kind]}</TableCell>
                    <TableCell className="font-mono text-xs">{issue.sku}</TableCell>
                    <TableCell className="font-mono text-xs">{issue.location ?? "All locations"}</TableCell>
                    <TableCell className="text-right tabular-nums">{issue.ledger}</TableCell>
                    <TableCell className="text-right tabular-nums">{issue.stored}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
