import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { MovementHistoryTable } from "@/components/erp/movement-history-table";
import { Pager } from "@/components/erp/pager";
import { getMovementHistory } from "@/services/inventory.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Movement history" };

type Props = { searchParams: Promise<{ page?: string; location?: string }> };

export default async function MovementHistoryPage({ searchParams }: Props) {
  await requirePagePermission(PERMISSIONS.INVENTORY_HISTORY);
  const params = await searchParams;
  const location = /^[a-f0-9]{24}$/i.test(params.location ?? "") ? params.location : undefined;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const history = await getMovementHistory({ page, locationId: location });

  return (
    <div>
      <PageHeader
        title="Movement history"
        description="The inventory ledger. Entries are permanent; corrections are recorded as adjustments."
      />
      <MovementHistoryTable items={history.items} showCosts={history.showCosts} />
      <Pager
        basePath="/inventory/history"
        params={{ location }}
        page={history.page}
        pageCount={history.pageCount}
        total={history.total}
        noun="entry"
      />
    </div>
  );
}
