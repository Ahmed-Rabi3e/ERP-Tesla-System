import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { EmptyState } from "@/components/erp/empty-state";
import { Pager } from "@/components/erp/pager";
import { CustomerDialog } from "@/components/erp/customer-form";
import { Badge } from "@/components/ui/badge";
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
import { listCustomers } from "@/services/customer.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions";
import { CUSTOMER_TYPE_LABELS } from "@/lib/customers/constants";
import { formatDecimal } from "@/lib/decimal-string";

export const metadata: Metadata = { title: "Customers" };

type Params = {
  page?: string;
  search?: string;
  type?: string;
  status?: string;
  balance?: string;
  sort?: string;
  order?: string;
};

const pick = <T extends string>(value: string | undefined, allowed: readonly T[]) =>
  allowed.includes(value as T) ? (value as T) : undefined;

const selectClass = "border-input h-9 rounded-md border bg-transparent px-3 text-sm";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const session = await requirePagePermission(PERMISSIONS.CUSTOMERS_READ);
  const params = await searchParams;
  const query = {
    search: params.search?.trim() || undefined,
    type: pick(params.type, ["INDIVIDUAL", "COMPANY"] as const),
    status: pick(params.status, ["current", "active", "inactive", "archived", "all"] as const),
    balance: pick(params.balance, ["owing", "credit", "zero"] as const),
    sort: pick(params.sort, ["name", "code", "createdAt", "balance"] as const),
    order: pick(params.order, ["asc", "desc"] as const),
  };
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const result = await listCustomers({ ...query, page });
  const canCreate = hasPermission(session.permissions, PERMISSIONS.CUSTOMERS_CREATE);
  const canReconcile = hasPermission(session.permissions, PERMISSIONS.CUSTOMERS_LEDGER_RECONCILE);
  const filtered = !!(query.search || query.type || query.balance || (query.status && query.status !== "current"));

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Customer records and their financial ledger."
        actions={
          <>
            {canReconcile ? (
              <Button asChild variant="ghost">
                <Link href="/customers/reconcile">Reconcile balances</Link>
              </Button>
            ) : null}
            {canCreate ? <CustomerDialog /> : null}
          </>
        }
      />

      <form action="/customers" className="mb-4 flex flex-wrap items-center gap-2">
        <Input name="search" defaultValue={query.search} placeholder="Search code, name, phone, email, tax no." aria-label="Search customers" className="w-full sm:w-80" />
        <select name="type" defaultValue={query.type ?? ""} aria-label="Type" className={selectClass}>
          <option value="">All types</option>
          <option value="INDIVIDUAL">Individuals</option>
          <option value="COMPANY">Companies</option>
        </select>
        <select name="status" defaultValue={query.status ?? "current"} aria-label="Status" className={selectClass}>
          <option value="current">Active and inactive</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
          <option value="all">All</option>
        </select>
        {result.showBalance ? (
          <select name="balance" defaultValue={query.balance ?? ""} aria-label="Balance" className={selectClass}>
            <option value="">Any balance</option>
            <option value="owing">Owes us</option>
            <option value="credit">In credit</option>
            <option value="zero">Settled (0.00)</option>
          </select>
        ) : null}
        <select name="sort" defaultValue={query.sort ?? "name"} aria-label="Sort by" className={selectClass}>
          <option value="name">Sort: name</option>
          <option value="code">Sort: code</option>
          <option value="createdAt">Sort: newest</option>
          {result.showBalance ? <option value="balance">Sort: balance</option> : null}
        </select>
        <select name="order" defaultValue={query.order ?? "asc"} aria-label="Order" className={selectClass}>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
        <Button type="submit" variant="outline">
          Apply
        </Button>
        <Button asChild variant="ghost">
          <Link href="/customers">Reset</Link>
        </Button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title={filtered ? "No matching customers" : "No customers yet"}
          description={filtered ? "Try a different search or clear the filters." : canCreate ? "Create the first customer with the New customer button." : "Customers will appear here once added."}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  {result.showBalance ? <TableHead className="text-right">Balance</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((customer) => (
                  <TableRow key={customer.id}>
                    <TableCell className="font-mono text-xs">{customer.code}</TableCell>
                    <TableCell className="font-medium">
                      <Link href={`/customers/${customer.id}`} className="underline-offset-4 hover:underline">
                        {customer.name}
                      </Link>
                    </TableCell>
                    <TableCell>{CUSTOMER_TYPE_LABELS[customer.type]}</TableCell>
                    <TableCell className="whitespace-nowrap">{customer.phone}</TableCell>
                    <TableCell>{customer.email || "—"}</TableCell>
                    <TableCell>
                      <Badge variant={customer.isActive ? "secondary" : "outline"}>
                        {customer.isArchived ? "Archived" : customer.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                    {result.showBalance ? (
                      <TableCell className="text-right tabular-nums">
                        {formatDecimal(customer.balance ?? "0", 2)} {customer.currency}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager basePath="/customers" params={query} page={result.page} pageCount={result.pageCount} total={result.total} noun="customer" />
        </>
      )}
    </div>
  );
}
