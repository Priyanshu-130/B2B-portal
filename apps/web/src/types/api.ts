export type UserRole = 'SUPER_ADMIN' | 'DISTRIBUTOR' | 'DISTRIBUTOR_STAFF' | 'DEALER';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tenantId: string | null;
  dealerId: string | null;
  permissions: string[];
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ProductItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  basePrice: number;
  effectivePrice: number;
  hasDealerPrice: boolean;
  gstRate: number;
  availableStock: number;
  reservedStock: number;
  createdAt: string;
}

export interface OrderLineItem {
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  lineTotal: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  dealerId: string;
  dealerName: string;
  status: string;
  grandTotal: number;
  createdAt: string;
  items: OrderLineItem[];
}

export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  order_id: string | null;
  dealer_id: string;
  grand_total: string | number;
  paid_amount: string | number;
  payment_status: string;
  issued_at: string;
}

export interface PaymentRecord {
  id: string;
  payment_number: string;
  dealer_id: string;
  invoice_id: string | null;
  amount: string | number;
  payment_mode: string;
  reference_number: string | null;
  status: string;
  created_at: string;
}

export interface DistributorDashboardResponse {
  kpis: {
    totalProducts: number;
    totalDealers: number;
    availableStock: number;
    reservedStock: number;
    incomingOrders: number;
    pendingPayments: number;
    monthlySales: number;
  };
  lowStockAlerts: Array<{
    id: string;
    productId: string;
    sku: string;
    productName: string;
    category: string;
    warehouseCode: string;
    onHandQty: number;
    reservedQty: number;
    availableQty: number;
    reorderThreshold: number;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    dealerName: string;
    status: string;
    grandTotal: number;
    createdAt: string;
  }>;
}

export interface SalesAnalyticsResponse {
  monthlySales: Array<{ month: string; revenue: number; units: number }>;
  categoryBreakdown: Array<{ category: string; revenue: number; units: number }>;
  topProducts: Array<{ sku: string; name: string; revenue: number; units: number }>;
  topDealers: Array<{
    businessName: string;
    dealerCode: string;
    revenue: number;
    units: number;
  }>;
}

export interface ForecastDashboardResponse {
  activeModel: {
    id: string;
    model_version: string;
    algorithm: string;
    status: string;
    metrics: Record<string, unknown>;
    trained_at: string;
  } | null;
  forecasts: Array<{
    id: string;
    productId: string;
    sku: string;
    productName: string;
    category: string;
    forecastPeriodStart: string;
    horizonDays: number;
    predictedQty: number;
    p10Qty: number;
    p90Qty: number;
    availableStock: number;
    suggestedReorderQty: number;
  }>;
  pagination: PaginationMeta;
}

export interface PlatformTenant {
  id: string;
  name: string;
  slug: string;
  gstin: string | null;
  status: 'active' | 'suspended' | 'onboarding';
  created_at: string;
  dealer_count: number;
  product_count: number;
  order_count: number;
}

export interface PlatformUser {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  is_super_admin: boolean;
  status: 'active' | 'locked' | 'disabled';
  failed_login_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  membership_role: string | null;
  tenant_name: string | null;
}

export interface PlatformAnalyticsResponse {
  kpis: {
    totalTenants: number;
    activeTenants: number;
    totalUsers: number;
    totalDealers: number;
    totalProducts: number;
    totalOrders: number;
    totalGmv: number;
  };
  monthlyTrend: Array<{ month: string; revenue: number; units: number }>;
  tenantBreakdown: Array<{
    name: string;
    status: string;
    revenue: number;
    orders: number;
  }>;
}

export interface SystemMonitoringResponse {
  health: {
    status: string;
    uptimeSeconds: number;
    dbLatencyMs: number;
    memoryRssMb: number;
    heapUsedMb: number;
    nodeVersion: string;
  };
  securityTelemetry: {
    activeSessions: number;
    lockedAccounts: number;
    failedLogins24h: number;
    securityDenials24h: number;
    activeMlModels: number;
  };
  recentAuditEvents: Array<{
    id: string;
    tenant_id: string | null;
    actor_role: string;
    action: string;
    entity_type: string;
    outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
    ip_address: string | null;
    created_at: string;
  }>;
}
