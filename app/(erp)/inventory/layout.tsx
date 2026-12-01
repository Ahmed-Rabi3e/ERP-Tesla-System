import { InventoryTabs, type InventoryTab } from "@/components/erp/inventory-tabs";
import { requirePagePermission } from "@/lib/auth/require-auth";
import { hasPermission, PERMISSIONS, type Permission } from "@/lib/auth/permissions";

const TABS: (InventoryTab & { permission: Permission })[] = [
  { href: "/inventory", label: "Stock overview", permission: PERMISSIONS.INVENTORY_READ },
  { href: "/inventory/locations", label: "Locations", permission: PERMISSIONS.INVENTORY_READ },
  { href: "/inventory/custody", label: "Engineer custody", permission: PERMISSIONS.INVENTORY_READ },
  { href: "/inventory/history", label: "Movement history", permission: PERMISSIONS.INVENTORY_HISTORY },
  { href: "/inventory/receive", label: "Receive", permission: PERMISSIONS.INVENTORY_RECEIVE },
  { href: "/inventory/transfer", label: "Transfer", permission: PERMISSIONS.INVENTORY_TRANSFER },
  { href: "/inventory/consume", label: "Consume", permission: PERMISSIONS.INVENTORY_CONSUME },
  { href: "/inventory/adjust", label: "Adjust", permission: PERMISSIONS.INVENTORY_ADJUST },
  { href: "/inventory/reconcile", label: "Reconcile", permission: PERMISSIONS.INVENTORY_ADJUST },
];

export default async function InventoryLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePagePermission(PERMISSIONS.INVENTORY_READ);
  const tabs = TABS.filter((tab) => hasPermission(session.permissions, tab.permission)).map(
    ({ href, label }) => ({ href, label })
  );
  return (
    <div>
      <InventoryTabs tabs={tabs} />
      {children}
    </div>
  );
}
