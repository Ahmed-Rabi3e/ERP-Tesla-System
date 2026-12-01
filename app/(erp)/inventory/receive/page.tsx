import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { MovementForm } from "@/components/erp/movement-form";
import { getMovementFormOptions } from "@/services/inventory.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Receive stock" };

export default async function ReceiveStockPage() {
  await requirePagePermission(PERMISSIONS.INVENTORY_RECEIVE);
  const options = await getMovementFormOptions();
  return (
    <div>
      <PageHeader title="Receive stock" description="Initial stock or a delivery into a warehouse. Increases company inventory." />
      <MovementForm kind="receive" options={options} />
    </div>
  );
}
