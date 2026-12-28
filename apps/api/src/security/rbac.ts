export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  DISTRIBUTOR: 'DISTRIBUTOR',
  DISTRIBUTOR_STAFF: 'DISTRIBUTOR_STAFF',
  DEALER: 'DEALER',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const PERMISSIONS = {
  // Platform
  TENANTS_MANAGE: 'tenants:manage',
  PLATFORM_AUDIT_READ: 'platform_audit:read',

  // Tenant Staff & Invitations
  STAFF_MANAGE: 'staff:manage',
  INVITATIONS_CREATE: 'invitations:create',

  // Products
  PRODUCTS_READ: 'products:read',
  PRODUCTS_WRITE: 'products:write',

  // Dealers
  DEALERS_READ: 'dealers:read',
  DEALERS_WRITE: 'dealers:write',

  // Sales Records
  SALES_READ: 'sales:read',
  SALES_WRITE: 'sales:write',

  // Inventory
  INVENTORY_READ: 'inventory:read',
  INVENTORY_WRITE: 'inventory:write',

  // Orders
  ORDERS_READ: 'orders:read',
  ORDERS_CREATE: 'orders:create',
  ORDERS_APPROVE: 'orders:approve',

  // Invoices
  INVOICES_READ: 'invoices:read',
  INVOICES_WRITE: 'invoices:write',

  // Payments
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_WRITE: 'payments:write',

  // Tally Uploads
  TALLY_READ: 'tally:read',
  TALLY_UPLOAD: 'tally:upload',

  // ML Models & Forecasts
  ML_MODELS_READ: 'ml_models:read',
  ML_MODELS_MANAGE: 'ml_models:manage',
  FORECASTS_READ: 'forecasts:read',

  // Tenant Audit
  AUDIT_READ: 'audit:read',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL_TENANT_PERMISSIONS: Permission[] = [
  PERMISSIONS.STAFF_MANAGE,
  PERMISSIONS.INVITATIONS_CREATE,
  PERMISSIONS.PRODUCTS_READ,
  PERMISSIONS.PRODUCTS_WRITE,
  PERMISSIONS.DEALERS_READ,
  PERMISSIONS.DEALERS_WRITE,
  PERMISSIONS.SALES_READ,
  PERMISSIONS.SALES_WRITE,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_WRITE,
  PERMISSIONS.ORDERS_READ,
  PERMISSIONS.ORDERS_CREATE,
  PERMISSIONS.ORDERS_APPROVE,
  PERMISSIONS.INVOICES_READ,
  PERMISSIONS.INVOICES_WRITE,
  PERMISSIONS.PAYMENTS_READ,
  PERMISSIONS.PAYMENTS_WRITE,
  PERMISSIONS.TALLY_READ,
  PERMISSIONS.TALLY_UPLOAD,
  PERMISSIONS.ML_MODELS_READ,
  PERMISSIONS.ML_MODELS_MANAGE,
  PERMISSIONS.FORECASTS_READ,
  PERMISSIONS.AUDIT_READ,
];

/**
 * Default permissions per role.
 * - SUPER_ADMIN: platform administration only (cannot silently read distributor business data via tenant routes).
 * - DISTRIBUTOR: full control over their own tenant only.
 * - DISTRIBUTOR_STAFF: baseline read permissions + explicit allowlisted grants stored on tenant_memberships.permissions.
 * - DEALER: strictly limited to browsing catalog and managing their OWN orders/invoices/payments/profile.
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<Role, Permission[]> = {
  [ROLES.SUPER_ADMIN]: [
    PERMISSIONS.TENANTS_MANAGE,
    PERMISSIONS.PLATFORM_AUDIT_READ,
  ],
  [ROLES.DISTRIBUTOR]: ALL_TENANT_PERMISSIONS,
  [ROLES.DISTRIBUTOR_STAFF]: [
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.ORDERS_READ,
  ],
  [ROLES.DEALER]: [
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.DEALERS_READ, // RLS restricts to own dealer row only
    PERMISSIONS.ORDERS_READ, // RLS restricts to own dealer_id only
    PERMISSIONS.ORDERS_CREATE,
    PERMISSIONS.INVOICES_READ, // RLS restricts to own dealer_id only
    PERMISSIONS.PAYMENTS_READ, // RLS restricts to own dealer_id only
  ],
};

/**
 * Permissions that a Distributor is allowed to delegate to DISTRIBUTOR_STAFF.
 * Prevents staff from elevating themselves to STAFF_MANAGE or platform roles.
 */
export const DELEGABLE_STAFF_PERMISSIONS = new Set<Permission>([
  PERMISSIONS.PRODUCTS_READ,
  PERMISSIONS.PRODUCTS_WRITE,
  PERMISSIONS.DEALERS_READ,
  PERMISSIONS.DEALERS_WRITE,
  PERMISSIONS.SALES_READ,
  PERMISSIONS.SALES_WRITE,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_WRITE,
  PERMISSIONS.ORDERS_READ,
  PERMISSIONS.ORDERS_APPROVE,
  PERMISSIONS.INVOICES_READ,
  PERMISSIONS.INVOICES_WRITE,
  PERMISSIONS.PAYMENTS_READ,
  PERMISSIONS.PAYMENTS_WRITE,
  PERMISSIONS.TALLY_READ,
  PERMISSIONS.TALLY_UPLOAD,
  PERMISSIONS.ML_MODELS_READ,
  PERMISSIONS.FORECASTS_READ,
]);

export function resolveEffectivePermissions(
  role: Role,
  grantedPermissions: string[] = []
): Permission[] {
  const base = new Set<Permission>(ROLE_DEFAULT_PERMISSIONS[role] ?? []);
  if (role === ROLES.DISTRIBUTOR_STAFF) {
    for (const perm of grantedPermissions) {
      if (DELEGABLE_STAFF_PERMISSIONS.has(perm as Permission)) {
        base.add(perm as Permission);
      }
    }
  }
  return Array.from(base);
}

export function hasPermission(
  effectivePermissions: readonly string[],
  required: Permission
): boolean {
  return effectivePermissions.includes(required);
}
