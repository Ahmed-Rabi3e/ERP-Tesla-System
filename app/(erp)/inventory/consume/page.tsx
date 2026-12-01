import type { Metadata } from "next";
import { PageHeader } from "@/components/erp/page-header";
import { MovementForm } from "@/components/erp/movement-form";
import { getMovementFormOptions } from "@/services/inventory.service";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Record consumption" };

export default async function ConsumeStockPage() {
  await requirePagePermission(PERMISSIONS.INVENTORY_CONSUME);
  const options = await getMovementFormOptions();
  return (
    <div>
      <PageHeader title="Record consumption" description="Parts used by an engineer from their bag. Decreases company inventory." />
      <MovementForm kind="consume" options={options} />
    </div>
  );
}
