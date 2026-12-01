import Link from "next/link";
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
import { reconcileCustomerBalances } from "@/services/customer-ledger.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Customer balance reconciliation" };

export default async function CustomerReconcilePage() {
  await requirePagePermission(PERMISSIONS.CUSTOMERS_LEDGER_RECONCILE);
  const report = await reconcileCustomerBalances();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customer balance reconciliation"
        description="Recomputes every customer's debits, credits, and balance from the ledger and compares them with the stored figures. Read-only."
      />
      <p className="text-sm text-muted-foreground">
        Checked {report.customersChecked} customer(s) at {report.checkedAt.toISOString().replace("T", " ").slice(0, 19)} UTC.
      </p>
      {report.issues.length === 0 ? (
        <Alert>
          <AlertDescription>All stored balances match the ledger.</AlertDescription>
        </Alert>
      ) : (
        <>
          <Alert variant="destructive">
            <AlertDescription>
              {report.issues.length} mismatch{report.issues.length === 1 ? "" : "es"} found. The ledger is the source of
              truth; investigate how the stored figure changed before correcting anything.
            </AlertDescription>
          </Alert>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Figure</TableHead>
                  <TableHead className="text-right">From ledger</TableHead>
                  <TableHead className="text-right">Stored</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.issues.map((issue, index) => (
                  <TableRow key={index}>
                    <TableCell>
                      <Link href={`/customers/${issue.customerId}`} className="underline-offset-4 hover:underline">
                        {issue.code} · {issue.name}
                      </Link>
                    </TableCell>
                    <TableCell>{issue.field}</TableCell>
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
