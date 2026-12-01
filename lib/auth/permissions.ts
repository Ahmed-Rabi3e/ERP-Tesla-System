export const USER_ROLES = [
  "ADMIN",
  "MANAGER",
  "ACCOUNTANT",
  "WAREHOUSE",
  "ENGINEER",
  "SALES",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const PERMISSIONS = {
  DASHBOARD_READ: "dashboard:read",
  USERS_READ: "users:read",
  USERS_WRITE: "users:write",
  ROLES_READ: "roles:read",
  ROLES_WRITE: "roles:write",
  PRODUCTS_READ: "products:read",
  PRODUCTS_WRITE: "products:write",
  /** View stock levels and locations (engineer bags: own bag only, see INVENTORY_CUSTODY). */
  INVENTORY_READ: "inventory:read",
  /** Post stock receipts / initial stock into warehouses. */
  INVENTORY_RECEIVE: "inventory:receive",
  /** Move stock between locations (warehouse <-> warehouse / engineer bag). */
  INVENTORY_TRANSFER: "inventory:transfer",
  /** Post stock adjustments (with mandatory reason) and run reconciliation. */
  INVENTORY_ADJUST: "inventory:adjust",
  /** Record consumption from an engineer bag (own bag, or any bag with INVENTORY_CUSTODY). */
  INVENTORY_CONSUME: "inventory:consume",
  /** View the movement ledger (history). */
  INVENTORY_HISTORY: "inventory:history",
  /** View cost prices and inventory valuation. */
  INVENTORY_VALUATION: "inventory:valuation",
  /** View every engineer's custody (without it, engineers see only their own bag). */
  INVENTORY_CUSTODY: "inventory:custody",
  /** Create, edit, deactivate, and delete stock locations. */
  LOCATIONS_WRITE: "locations:write",
  /** View customer records (contact details). */
  CUSTOMERS_READ: "customers:read",
  CUSTOMERS_CREATE: "customers:create",
  /** Edit profile fields; never balances. */
  CUSTOMERS_UPDATE: "customers:update",
  /** Activate/deactivate, archive/unarchive, delete customers without history. */
  CUSTOMERS_ARCHIVE: "customers:archive",
  /** View ledger entries (amounts, descriptions, references). */
  CUSTOMERS_LEDGER_READ: "customers:ledger:read",
  /** Post opening balances and manual debit/credit adjustments. */
  CUSTOMERS_LEDGER_POST: "customers:ledger:post",
  /** Reverse a posted ledger entry. */
  CUSTOMERS_LEDGER_REVERSE: "customers:ledger:reverse",
  /** View customer balances and debit/credit totals. */
  CUSTOMERS_BALANCE_READ: "customers:balance:read",
  /** Run the read-only balance reconciliation. */
  CUSTOMERS_LEDGER_RECONCILE: "customers:ledger:reconcile",
  SALES_READ: "sales:read",
  SALES_WRITE: "sales:write",
  SALES_CONFIRM: "sales:confirm",
  PAYMENTS_WRITE: "payments:write",
  INSTALLMENTS_READ: "installments:read",
  SUPPLIERS_READ: "suppliers:read",
  SUPPLIERS_WRITE: "suppliers:write",
  PURCHASES_READ: "purchases:read",
  PURCHASES_WRITE: "purchases:write",
  PURCHASES_CONFIRM: "purchases:confirm",
  ENGINEERS_READ: "engineers:read",
  ENGINEERS_WRITE: "engineers:write",
  SERVICE_ORDERS_READ: "service-orders:read",
  SERVICE_ORDERS_WRITE: "service-orders:write",
  SERVICE_ORDERS_CONSUME: "service-orders:consume",
  REPORTS_READ: "reports:read",
  AUDIT_READ: "audit:read",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL_PERMISSIONS = Object.values(PERMISSIONS);

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  ADMIN: ALL_PERMISSIONS,
  MANAGER: [
    PERMISSIONS.DASHBOARD_READ,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.ROLES_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.PRODUCTS_WRITE,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.INVENTORY_TRANSFER,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.INVENTORY_CONSUME,
    PERMISSIONS.INVENTORY_HISTORY,
    PERMISSIONS.INVENTORY_VALUATION,
    PERMISSIONS.INVENTORY_CUSTODY,
    PERMISSIONS.LOCATIONS_WRITE,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_CREATE,
    PERMISSIONS.CUSTOMERS_UPDATE,
    PERMISSIONS.CUSTOMERS_ARCHIVE,
    PERMISSIONS.CUSTOMERS_LEDGER_READ,
    PERMISSIONS.CUSTOMERS_LEDGER_POST,
    PERMISSIONS.CUSTOMERS_LEDGER_REVERSE,
    PERMISSIONS.CUSTOMERS_BALANCE_READ,
    PERMISSIONS.CUSTOMERS_LEDGER_RECONCILE,
    PERMISSIONS.SALES_READ,
    PERMISSIONS.SALES_WRITE,
    PERMISSIONS.SALES_CONFIRM,
    PERMISSIONS.PAYMENTS_WRITE,
    PERMISSIONS.INSTALLMENTS_READ,
    PERMISSIONS.SUPPLIERS_READ,
    PERMISSIONS.SUPPLIERS_WRITE,
    PERMISSIONS.PURCHASES_READ,
    PERMISSIONS.PURCHASES_WRITE,
    PERMISSIONS.PURCHASES_CONFIRM,
    PERMISSIONS.ENGINEERS_READ,
    PERMISSIONS.ENGINEERS_WRITE,
    PERMISSIONS.SERVICE_ORDERS_READ,
    PERMISSIONS.SERVICE_ORDERS_WRITE,
    PERMISSIONS.SERVICE_ORDERS_CONSUME,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.AUDIT_READ,
  ],
  ACCOUNTANT: [
    PERMISSIONS.DASHBOARD_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_HISTORY,
    PERMISSIONS.INVENTORY_VALUATION,
    PERMISSIONS.INVENTORY_CUSTODY,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_UPDATE,
    PERMISSIONS.CUSTOMERS_LEDGER_READ,
    PERMISSIONS.CUSTOMERS_LEDGER_POST,
    PERMISSIONS.CUSTOMERS_LEDGER_REVERSE,
    PERMISSIONS.CUSTOMERS_BALANCE_READ,
    PERMISSIONS.CUSTOMERS_LEDGER_RECONCILE,
    PERMISSIONS.SALES_READ,
    PERMISSIONS.PAYMENTS_WRITE,
    PERMISSIONS.INSTALLMENTS_READ,
    PERMISSIONS.SUPPLIERS_READ,
    PERMISSIONS.PURCHASES_READ,
    PERMISSIONS.REPORTS_READ,
  ],
  WAREHOUSE: [
    PERMISSIONS.DASHBOARD_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.INVENTORY_TRANSFER,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.INVENTORY_HISTORY,
    PERMISSIONS.INVENTORY_CUSTODY,
    PERMISSIONS.PURCHASES_READ,
    PERMISSIONS.ENGINEERS_READ,
  ],
  ENGINEER: [
    PERMISSIONS.DASHBOARD_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_CONSUME,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.ENGINEERS_READ,
    PERMISSIONS.SERVICE_ORDERS_READ,
    PERMISSIONS.SERVICE_ORDERS_WRITE,
    PERMISSIONS.SERVICE_ORDERS_CONSUME,
  ],
  SALES: [
    PERMISSIONS.DASHBOARD_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_CREATE,
    PERMISSIONS.CUSTOMERS_UPDATE,
    PERMISSIONS.CUSTOMERS_BALANCE_READ,
    PERMISSIONS.SALES_READ,
    PERMISSIONS.SALES_WRITE,
    PERMISSIONS.SALES_CONFIRM,
    PERMISSIONS.INSTALLMENTS_READ,
  ],
};

export function resolvePermissions(
  role: UserRole,
  extraPermissions: string[] = [],
  deniedPermissions: string[] = []
): Permission[] {
  const base = new Set<string>(ROLE_PERMISSIONS[role]);
  for (const permission of extraPermissions) {
    base.add(permission);
  }
  for (const permission of deniedPermissions) {
    base.delete(permission);
  }
  return [...base] as Permission[];
}

export function hasPermission(
  granted: readonly string[],
  required: Permission | Permission[]
): boolean {
  const needed = Array.isArray(required) ? required : [required];
  return needed.every((permission) => granted.includes(permission));
}
