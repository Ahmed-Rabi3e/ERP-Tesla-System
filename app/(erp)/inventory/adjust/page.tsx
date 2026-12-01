import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { MovementForm } from "@/components/erp/movement-form";
import { getMovementFormOptions } from "@/services/inventory.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Adjust stock" };

export default async function AdjustStockPage() {
  await requirePagePermission(PERMISSIONS.INVENTORY_ADJUST);
  const options = await getMovementFormOptions();
  return (
    <div>
      <PageHeader title="Adjust stock" description="Correct stock after a count, damage, or loss. A reason is required and is kept in the ledger." />
      <MovementForm kind="adjust" options={options} />
    </div>
  );
}
