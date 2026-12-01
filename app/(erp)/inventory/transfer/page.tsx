import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { MovementForm } from "@/components/erp/movement-form";
import { getMovementFormOptions } from "@/services/inventory.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Transfer stock" };

export default async function TransferStockPage() {
  await requirePagePermission(PERMISSIONS.INVENTORY_TRANSFER);
  const options = await getMovementFormOptions();
  return (
    <div>
      <PageHeader title="Transfer stock" description="Move stock between warehouses, to an engineer's bag, or back from it. Company inventory does not change." />
      <MovementForm kind="transfer" options={options} />
    </div>
  );
}
