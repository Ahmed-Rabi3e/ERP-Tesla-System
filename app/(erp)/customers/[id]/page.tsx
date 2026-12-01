import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/erp/page-header";
import { Pager } from "@/components/erp/pager";
import { CustomerDialog } from "@/components/erp/customer-form";
import { CustomerStatusActions } from "@/components/erp/customer-status-actions";
import { PostEntryButtons, ReverseEntryButton } from "@/components/erp/customer-ledger-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getCustomer } from "@/services/customer.service";
import { getCustomerLedger } from "@/services/customer-ledger.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { NotFoundError } from "@/lib/errors";
import { formatDecimal, decimalSign } from "@/lib/decimal-string";
import {
  CUSTOMER_TYPE_LABELS,
  LEDGER_ENTRY_TYPES,
  LEDGER_ENTRY_TYPE_LABELS,
} from "@/lib/customers/constants";

type Params = { page?: string; dateFrom?: string; dateTo?: string; entryType?: string; direction?: string };

const isoDate = (value?: string) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);
const selectClass = "border-input h-9 rounded-md border bg-transparent px-3 text-sm";

function balanceLabel(balance: string): string {
  const sign = decimalSign(balance);
  return sign > 0 ? "Customer owes" : sign < 0 ? "Customer credit (advance)" : "Settled";
}

export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Params>;
}) {
  const session = await requirePagePermission(PERMISSIONS.CUSTOMERS_READ);
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();
  const query = await searchParams;
  const can = (permission: Parameters<typeof hasPermission>[1]) => hasPermission(session.permissions, permission);

  let customer;
  try {
    customer = await getCustomer(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const filters = {
    dateFrom: isoDate(query.dateFrom),
    dateTo: isoDate(query.dateTo),
    entryType: LEDGER_ENTRY_TYPES.find((t) => t === query.entryType),
    direction: query.direction === "DEBIT" || query.direction === "CREDIT" ? query.direction : undefined,
  };
  const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
  const ledger = can(PERMISSIONS.CUSTOMERS_LEDGER_READ)
    ? await getCustomerLedger({ customerId: id, page, ...filters })
    : null;
  const canPost = can(PERMISSIONS.CUSTOMERS_LEDGER_POST) && !customer.isArchived;
  const canReverse = can(PERMISSIONS.CUSTOMERS_LEDGER_REVERSE) && !customer.isArchived;

  const profile: [string, string][] = [
    ["Code", customer.code],
    ["Type", CUSTOMER_TYPE_LABELS[customer.type]],
    ...(customer.contactPerson ? ([["Contact person", customer.contactPerson]] as [string, string][]) : []),
    ["Phone", [customer.phone, customer.altPhone].filter(Boolean).join(" · ")],
    ["Email", customer.email || "—"],
    ["Address", [customer.address, customer.city].filter(Boolean).join(", ") || "—"],
    ["Tax registration", customer.taxRegistrationNumber || "—"],
    ["Commercial registration", customer.commercialRegistrationNumber || "—"],
    ["Notes", customer.notes || "—"],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={customer.name}
        description={`${customer.code} · ${CUSTOMER_TYPE_LABELS[customer.type]}`}
        actions={
          <>
            <Badge variant={customer.isActive ? "secondary" : "outline"}>
              {customer.isArchived ? "Archived" : customer.isActive ? "Active" : "Inactive"}
            </Badge>
            {can(PERMISSIONS.CUSTOMERS_UPDATE) && !customer.isArchived ? <CustomerDialog customer={customer} /> : null}
            <Button asChild variant="ghost" size="sm">
              <Link href="/customers">Back to customers</Link>
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm sm:grid-cols-[12rem_1fr]">
              {profile.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        {customer.balance !== null ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Balance</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-3xl font-semibold tabular-nums">
                {formatDecimal(customer.balance, 2)} <span className="text-base font-normal">{customer.currency}</span>
              </p>
              <p className="text-sm text-muted-foreground">{balanceLabel(customer.balance)}</p>
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt className="text-muted-foreground">Total debits</dt>
                <dd className="text-right tabular-nums">{formatDecimal(customer.totalDebit ?? "0", 2)}</dd>
                <dt className="text-muted-foreground">Total credits</dt>
                <dd className="text-right tabular-nums">{formatDecimal(customer.totalCredit ?? "0", 2)}</dd>
              </dl>
              <p className="text-xs text-muted-foreground">Balance = total debits − total credits.</p>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {ledger ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Ledger</CardTitle>
            {canPost ? <PostEntryButtons customerId={customer.id} currency={customer.currency} /> : null}
          </CardHeader>
          <CardContent className="space-y-4">
            <form action={`/customers/${customer.id}`} className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-muted-foreground">
                From
                <Input type="date" name="dateFrom" defaultValue={filters.dateFrom} className="mt-1" />
              </label>
              <label className="text-xs text-muted-foreground">
                To
                <Input type="date" name="dateTo" defaultValue={filters.dateTo} className="mt-1" />
              </label>
              <select name="entryType" defaultValue={filters.entryType ?? ""} aria-label="Entry type" className={selectClass}>
                <option value="">All entry types</option>
                {LEDGER_ENTRY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {LEDGER_ENTRY_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
              <select name="direction" defaultValue={filters.direction ?? ""} aria-label="Direction" className={selectClass}>
                <option value="">Debits and credits</option>
                <option value="DEBIT">Debits</option>
                <option value="CREDIT">Credits</option>
              </select>
              <Button type="submit" variant="outline">
                Filter
              </Button>
              <Button asChild variant="ghost">
                <Link href={`/customers/${customer.id}`}>Reset</Link>
              </Button>
            </form>

            <p className="text-sm text-muted-foreground">
              Shown entries: debits {formatDecimal(ledger.filteredDebit, 2)} · credits {formatDecimal(ledger.filteredCredit, 2)}
            </p>

            {ledger.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">No ledger entries{Object.values(filters).some(Boolean) ? " match these filters" : " yet"}.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Reference</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Debit</TableHead>
                      <TableHead className="text-right">Credit</TableHead>
                      {ledger.showBalances ? <TableHead className="text-right">Balance</TableHead> : null}
                      <TableHead>By</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ledger.items.map((entry) => (
                      <TableRow key={entry.id} className={entry.reversedBy ? "text-muted-foreground" : undefined}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {new Date(entry.entryDate).toISOString().slice(0, 10)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {entry.referenceNumber}
                          {entry.externalReference ? <div className="text-muted-foreground">{entry.externalReference}</div> : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {LEDGER_ENTRY_TYPE_LABELS[entry.entryType]}
                          {entry.reversedBy ? (
                            <div className="text-xs">Reversed by {entry.reversedBy.referenceNumber}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="max-w-xs text-xs">{entry.description}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {entry.direction === "DEBIT" ? formatDecimal(entry.amount, 2) : ""}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {entry.direction === "CREDIT" ? formatDecimal(entry.amount, 2) : ""}
                        </TableCell>
                        {ledger.showBalances ? (
                          <TableCell className="text-right tabular-nums">
                            {entry.balanceAfter !== null ? formatDecimal(entry.balanceAfter, 2) : "—"}
                          </TableCell>
                        ) : null}
                        <TableCell className="whitespace-nowrap text-xs">{entry.createdBy}</TableCell>
                        <TableCell>
                          {canReverse && !entry.reversedBy && entry.entryType !== "REVERSAL" ? (
                            <ReverseEntryButton customerId={customer.id} entry={entry} />
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <Pager
              basePath={`/customers/${customer.id}`}
              params={filters}
              page={ledger.page}
              pageCount={ledger.pageCount}
              total={ledger.total}
              noun="entry"
            />
          </CardContent>
        </Card>
      ) : null}

      {can(PERMISSIONS.CUSTOMERS_ARCHIVE) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <CustomerStatusActions customer={customer} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
