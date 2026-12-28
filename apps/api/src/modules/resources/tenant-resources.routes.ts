import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireTenantScope,
} from '../../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { PERMISSIONS } from '../../security/rbac.js';
import { sanitizeEmail, sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';

const uuidParamSchema = z.object({ id: z.string().uuid() });

const createProductSchema = z
  .object({
    sku: z.string().min(1).max(64),
    name: z.string().min(1).max(255),
    category: z.string().min(1).max(120),
    basePrice: z.number().nonnegative(),
    gstRate: z.number().min(0).max(100).default(18),
  })
  .strict();

const createDealerSchema = z
  .object({
    dealerCode: z.string().min(1).max(64),
    businessName: z.string().min(1).max(180),
    gstin: z.string().max(20).optional(),
    email: z.string().email().max(255),
    phone: z.string().min(7).max(30),
    creditLimit: z.number().nonnegative().default(0),
  })
  .strict();

const createInventorySchema = z
  .object({
    productId: z.string().uuid(),
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    onHandQty: z.number().nonnegative(),
    reorderThreshold: z.number().nonnegative().default(10),
  })
  .strict();

const createOrderSchema = z
  .object({
    orderNumber: z.string().min(1).max(40).optional(),
    dealerId: z.string().uuid().optional(),
    grandTotal: z.number().nonnegative().optional(),
    items: z
      .array(
        z
          .object({
            productId: z.string().uuid(),
            quantity: z.number().positive().max(100000),
          })
          .strict()
      )
      .min(1)
      .max(200)
      .optional(),
  })
  .strict();

const createInvoiceSchema = z
  .object({
    invoiceNumber: z.string().min(1).max(40),
    orderId: z.string().uuid().optional(),
    dealerId: z.string().uuid(),
    grandTotal: z.number().nonnegative(),
  })
  .strict();

const createPaymentSchema = z
  .object({
    paymentNumber: z.string().min(1).max(40),
    dealerId: z.string().uuid(),
    invoiceId: z.string().uuid().optional(),
    amount: z.number().positive(),
    paymentMode: z.enum(['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'CASH']),
    referenceNumber: z.string().max(120).optional(),
  })
  .strict();

const createSalesRecordSchema = z
  .object({
    saleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    productId: z.string().uuid(),
    dealerId: z.string().uuid(),
    unitsSold: z.number().nonnegative(),
    netRevenue: z.number().nonnegative(),
  })
  .strict();

const createTallyUploadSchema = z
  .object({
    fileName: z.string().min(1).max(255),
    importType: z.enum(['TALLY_MASTERS_XML', 'TALLY_VOUCHERS_XML', 'TALLY_SALES_CSV']),
    s3Key: z.string().min(1).max(512),
  })
  .strict();

const createMlModelSchema = z
  .object({
    modelVersion: z.string().min(1).max(40),
    algorithm: z.string().min(1).max(64).default('LIGHTGBM_GLOBAL_HYBRID'),
    artifactS3Key: z.string().min(1).max(512),
  })
  .strict();

const createForecastSchema = z
  .object({
    modelId: z.string().uuid(),
    productId: z.string().uuid(),
    forecastPeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    horizonDays: z.number().int().positive().default(30),
    predictedQty: z.number().nonnegative(),
  })
  .strict();

const upsertDealerPriceSchema = z
  .object({
    dealerId: z.string().uuid(),
    productId: z.string().uuid(),
    unitPrice: z.number().nonnegative(),
    minQty: z.number().positive().default(1),
  })
  .strict();

function parsePagination(query: Request['query'], defaultLimit = 12) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(query.limit ?? String(defaultLimit)), 10) || defaultLimit)
  );
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

/**
 * Protected Tenant-Scoped Resource Routes covering ALL 10 sensitive distributor assets,
 * server-side paginated queries, dealer-specific pricing, bulk ordering, analytics,
 * and demand forecasting dashboards.
 */
export function createTenantResourcesRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
}): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.db, deps.config, deps.audit);
  const requireTenantScope = createRequireTenantScope(deps.audit);
  const perm = (p: (typeof PERMISSIONS)[keyof typeof PERMISSIONS]) =>
    createRequirePermission(p, deps.audit);

  router.use(requireAuth, requireTenantScope);

  function rlsCtx(req: Request) {
    return {
      tenantId: req.auth!.tenantId!,
      role: req.auth!.role,
      dealerId: req.auth!.dealerId,
    };
  }

  // =========================================================================
  // DISTRIBUTOR EXECUTIVE DASHBOARD (Real SQL aggregates, RLS-scoped)
  // =========================================================================
  router.get(
    '/dashboard/distributor',
    perm(PERMISSIONS.INVENTORY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const tenantId = req.auth!.tenantId!;
          const [summaryRes, lowStockRes, recentOrdersRes] = await Promise.all([
            tx.query<{
              total_products: number;
              total_dealers: number;
              available_stock: string;
              reserved_stock: string;
              incoming_orders: number;
              pending_payments: string;
              monthly_sales: string;
            }>(
              `SELECT
                 (SELECT COUNT(*)::int FROM products WHERE tenant_id = $1 AND is_active = TRUE) AS total_products,
                 (SELECT COUNT(*)::int FROM dealers WHERE tenant_id = $1) AS total_dealers,
                 COALESCE((SELECT SUM(GREATEST(0, on_hand_qty - reserved_qty)) FROM inventory_items WHERE tenant_id = $1), 0)::text AS available_stock,
                 COALESCE((SELECT SUM(reserved_qty) FROM inventory_items WHERE tenant_id = $1), 0)::text AS reserved_stock,
                 (SELECT COUNT(*)::int FROM orders WHERE tenant_id = $1 AND status IN ('SUBMITTED', 'APPROVED', 'PARTIALLY_FULFILLED')) AS incoming_orders,
                 COALESCE((SELECT SUM(GREATEST(0, grand_total - paid_amount)) FROM invoices WHERE tenant_id = $1 AND payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'OVERDUE')), 0)::text AS pending_payments,
                 COALESCE((SELECT SUM(net_revenue) FROM sales_records WHERE tenant_id = $1 AND sale_date >= DATE_TRUNC('month', CURRENT_DATE)), 0)::text AS monthly_sales`,
              [tenantId]
            ),
            tx.query<{
              id: string;
              product_id: string;
              sku: string;
              product_name: string;
              category: string;
              warehouse_code: string;
              on_hand_qty: string;
              reserved_qty: string;
              available_qty: string;
              reorder_threshold: string;
            }>(
              `SELECT i.id, i.product_id, p.sku, p.name AS product_name, p.category,
                      i.warehouse_code, i.on_hand_qty::text, i.reserved_qty::text,
                      GREATEST(0, i.on_hand_qty - i.reserved_qty)::text AS available_qty,
                      i.reorder_threshold::text
               FROM inventory_items i
               JOIN products p ON p.id = i.product_id
               WHERE i.tenant_id = $1 AND (i.on_hand_qty - i.reserved_qty) <= i.reorder_threshold
               ORDER BY (i.on_hand_qty - i.reserved_qty) ASC
               LIMIT 10`,
              [tenantId]
            ),
            tx.query<{
              id: string;
              order_number: string;
              dealer_name: string;
              status: string;
              payment_status: string;
              grand_total: string;
              created_at: string;
            }>(
              `SELECT o.id, o.order_number, d.business_name AS dealer_name,
                      o.status, o.payment_status, o.grand_total::text, o.created_at
               FROM orders o
               JOIN dealers d ON d.id = o.dealer_id
               WHERE o.tenant_id = $1
               ORDER BY o.created_at DESC
               LIMIT 8`,
              [tenantId]
            ),
          ]);

          const s = summaryRes.rows[0]!;
          return {
            kpis: {
              totalProducts: s.total_products,
              totalDealers: s.total_dealers,
              availableStock: Number(s.available_stock),
              reservedStock: Number(s.reserved_stock),
              incomingOrders: s.incoming_orders,
              pendingPayments: Number(s.pending_payments),
              monthlySales: Number(s.monthly_sales),
            },
            lowStockAlerts: lowStockRes.rows.map((r) => ({
              id: r.id,
              productId: r.product_id,
              sku: r.sku,
              productName: r.product_name,
              category: r.category,
              warehouseCode: r.warehouse_code,
              onHandQty: Number(r.on_hand_qty),
              reservedQty: Number(r.reserved_qty),
              availableQty: Number(r.available_qty),
              reorderThreshold: Number(r.reorder_threshold),
            })),
            recentOrders: recentOrdersRes.rows.map((o) => ({
              id: o.id,
              orderNumber: o.order_number,
              dealerName: o.dealer_name,
              status: o.status,
              paymentStatus: o.payment_status,
              grandTotal: Number(o.grand_total),
              createdAt: o.created_at,
            })),
          };
        });

        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // SALES ANALYTICS (Real SQL aggregations from sales_records, RLS-scoped)
  // =========================================================================
  router.get(
    '/analytics/sales',
    perm(PERMISSIONS.SALES_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const analytics = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const tenantId = req.auth!.tenantId!;
          const [monthly, byCategory, topProducts, topDealers] = await Promise.all([
            tx.query<{ month: string; revenue: string; units: string }>(
              `SELECT TO_CHAR(sale_date, 'YYYY-MM') AS month,
                      SUM(net_revenue)::text AS revenue,
                      SUM(units_sold)::text AS units
               FROM sales_records
               WHERE tenant_id = $1
               GROUP BY TO_CHAR(sale_date, 'YYYY-MM')
               ORDER BY month ASC
               LIMIT 12`,
              [tenantId]
            ),
            tx.query<{ category: string; revenue: string; units: string }>(
              `SELECT p.category,
                      SUM(s.net_revenue)::text AS revenue,
                      SUM(s.units_sold)::text AS units
               FROM sales_records s
               JOIN products p ON p.id = s.product_id
               WHERE s.tenant_id = $1
               GROUP BY p.category
               ORDER BY SUM(s.net_revenue) DESC
               LIMIT 8`,
              [tenantId]
            ),
            tx.query<{ sku: string; name: string; revenue: string; units: string }>(
              `SELECT p.sku, p.name,
                      SUM(s.net_revenue)::text AS revenue,
                      SUM(s.units_sold)::text AS units
               FROM sales_records s
               JOIN products p ON p.id = s.product_id
               WHERE s.tenant_id = $1
               GROUP BY p.id, p.sku, p.name
               ORDER BY SUM(s.net_revenue) DESC
               LIMIT 8`,
              [tenantId]
            ),
            tx.query<{ business_name: string; dealer_code: string; revenue: string; units: string }>(
              `SELECT d.business_name, d.dealer_code,
                      SUM(s.net_revenue)::text AS revenue,
                      SUM(s.units_sold)::text AS units
               FROM sales_records s
               JOIN dealers d ON d.id = s.dealer_id
               WHERE s.tenant_id = $1
               GROUP BY d.id, d.business_name, d.dealer_code
               ORDER BY SUM(s.net_revenue) DESC
               LIMIT 8`,
              [tenantId]
            ),
          ]);

          return {
            monthlySales: monthly.rows.map((r) => ({
              month: r.month,
              revenue: Number(r.revenue),
              units: Number(r.units),
            })),
            categoryBreakdown: byCategory.rows.map((r) => ({
              category: r.category,
              revenue: Number(r.revenue),
              units: Number(r.units),
            })),
            topProducts: topProducts.rows.map((r) => ({
              sku: r.sku,
              name: r.name,
              revenue: Number(r.revenue),
              units: Number(r.units),
            })),
            topDealers: topDealers.rows.map((r) => ({
              businessName: r.business_name,
              dealerCode: r.dealer_code,
              revenue: Number(r.revenue),
              units: Number(r.units),
            })),
          };
        });

        res.status(200).json(analytics);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // DEMAND FORECASTING DASHBOARD (Per-Distributor Isolated ML Model & Forecasts)
  // =========================================================================
  router.get(
    '/forecasts/dashboard',
    perm(PERMISSIONS.FORECASTS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query, 10);
        const search =
          typeof req.query.search === 'string'
            ? sanitizeString(req.query.search).toLowerCase()
            : '';

        const result = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const tenantId = req.auth!.tenantId!;
          const modelRes = await tx.query<{
            id: string;
            model_version: string;
            algorithm: string;
            status: string;
            metrics: Record<string, unknown>;
            trained_at: string;
          }>(
            `SELECT id, model_version, algorithm, status, metrics, trained_at
             FROM ml_models
             WHERE tenant_id = $1
             ORDER BY trained_at DESC
             LIMIT 1`,
            [tenantId]
          );

          const params: unknown[] = [tenantId];
          let searchSql = '';
          if (search) {
            params.push(`%${search}%`);
            searchSql = `AND (LOWER(p.name) LIKE $${params.length} OR LOWER(p.sku) LIKE $${params.length})`;
          }

          const countRes = await tx.query<{ total: string }>(
            `SELECT COUNT(*)::text AS total
             FROM forecasts f
             JOIN products p ON p.id = f.product_id
             WHERE f.tenant_id = $1 ${searchSql}`,
            params
          );
          const total = Number(countRes.rows[0]?.total ?? 0);

          const rowsRes = await tx.query<{
            id: string;
            product_id: string;
            sku: string;
            product_name: string;
            category: string;
            forecast_period_start: string;
            horizon_days: number;
            predicted_qty: string;
            p10_qty: string | null;
            p90_qty: string | null;
            available_stock: string;
          }>(
            `SELECT f.id, f.product_id, p.sku, p.name AS product_name, p.category,
                    f.forecast_period_start::text, f.horizon_days,
                    f.predicted_qty::text, f.p10_qty::text, f.p90_qty::text,
                    COALESCE((SELECT SUM(GREATEST(0, i.on_hand_qty - i.reserved_qty))
                              FROM inventory_items i
                              WHERE i.tenant_id = $1 AND i.product_id = p.id), 0)::text AS available_stock
             FROM forecasts f
             JOIN products p ON p.id = f.product_id
             WHERE f.tenant_id = $1 ${searchSql}
             ORDER BY f.predicted_qty DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
          );

          return {
            activeModel: modelRes.rows[0] ?? null,
            forecasts: rowsRes.rows.map((r) => {
              const predicted = Number(r.predicted_qty);
              const available = Number(r.available_stock);
              const p90 = r.p90_qty !== null ? Number(r.p90_qty) : Math.ceil(predicted * 1.2);
              const p10 = r.p10_qty !== null ? Number(r.p10_qty) : Math.floor(predicted * 0.8);
              return {
                id: r.id,
                productId: r.product_id,
                sku: r.sku,
                productName: r.product_name,
                category: r.category,
                forecastPeriodStart: r.forecast_period_start,
                horizonDays: r.horizon_days,
                predictedQty: predicted,
                p10Qty: p10,
                p90Qty: p90,
                availableStock: available,
                suggestedReorderQty: Math.max(0, Math.ceil(p90 - available)),
              };
            }),
            pagination: {
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
            },
          };
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 1. PRODUCTS (Server-side pagination, search, category filter, dealer-specific price)
  // =========================================================================
  router.get(
    '/products',
    perm(PERMISSIONS.PRODUCTS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query, 12);
        const search =
          typeof req.query.search === 'string'
            ? sanitizeString(req.query.search).toLowerCase()
            : '';
        const category =
          typeof req.query.category === 'string' && req.query.category !== 'all'
            ? sanitizeString(req.query.category)
            : '';

        const result = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const tenantId = req.auth!.tenantId!;
          const dealerId = req.auth!.dealerId;

          const conditions: string[] = ['p.tenant_id = $1', 'p.is_active = TRUE'];
          const params: unknown[] = [tenantId];

          if (search) {
            params.push(`%${search}%`);
            conditions.push(
              `(LOWER(p.name) LIKE $${params.length} OR LOWER(p.sku) LIKE $${params.length} OR LOWER(p.category) LIKE $${params.length})`
            );
          }
          if (category) {
            params.push(category);
            conditions.push(`p.category = $${params.length}`);
          }

          const whereSql = `WHERE ${conditions.join(' AND ')}`;

          const [countRes, catRes] = await Promise.all([
            tx.query<{ total: string }>(
              `SELECT COUNT(*)::text AS total FROM products p ${whereSql}`,
              params
            ),
            tx.query<{ category: string }>(
              `SELECT DISTINCT category FROM products WHERE tenant_id = $1 AND is_active = TRUE ORDER BY category ASC`,
              [tenantId]
            ),
          ]);
          const total = Number(countRes.rows[0]?.total ?? 0);

          const dealerParamIndex = params.length + 1;
          const limitParamIndex = params.length + 2;
          const offsetParamIndex = params.length + 3;

          const rowsRes = await tx.query<{
            id: string;
            tenant_id: string;
            sku: string;
            name: string;
            category: string;
            base_price: string;
            gst_rate: string;
            dealer_price: string | null;
            available_stock: string;
            reserved_stock: string;
            created_at: string;
          }>(
            `SELECT p.id, p.tenant_id, p.sku, p.name, p.category, p.base_price::text, p.gst_rate::text,
                    p.created_at,
                    dpp.unit_price::text AS dealer_price,
                    COALESCE((SELECT SUM(GREATEST(0, i.on_hand_qty - i.reserved_qty))
                              FROM inventory_items i
                              WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS available_stock,
                    COALESCE((SELECT SUM(i.reserved_qty)
                              FROM inventory_items i
                              WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS reserved_stock
             FROM products p
             LEFT JOIN dealer_product_prices dpp
               ON dpp.tenant_id = p.tenant_id
              AND dpp.product_id = p.id
              AND dpp.dealer_id = $${dealerParamIndex}::uuid
              AND dpp.is_active = TRUE
              AND dpp.min_qty = 1
             ${whereSql}
             ORDER BY p.created_at DESC
             LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}`,
            [...params, dealerId ?? null, limit, offset]
          );

          return {
            data: rowsRes.rows.map((r) => {
              const basePrice = Number(r.base_price);
              const dealerPrice = r.dealer_price !== null ? Number(r.dealer_price) : null;
              return {
                id: r.id,
                tenant_id: r.tenant_id,
                sku: r.sku,
                name: r.name,
                category: r.category,
                basePrice,
                effectivePrice: dealerPrice ?? basePrice,
                hasDealerPrice: dealerPrice !== null,
                gstRate: Number(r.gst_rate),
                availableStock: Number(r.available_stock),
                reservedStock: Number(r.reserved_stock),
                createdAt: r.created_at,
              };
            }),
            categories: catRes.rows.map((c) => c.category),
            pagination: {
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
            },
          };
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/products/:id',
    perm(PERMISSIONS.PRODUCTS_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const row = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const result = await tx.query(
            'SELECT * FROM products WHERE id = $1 AND tenant_id = $2',
            [req.params.id, req.auth!.tenantId]
          );
          return result.rows[0] ?? null;
        });
        if (!row) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Resource not found.' });
          return;
        }
        res.status(200).json({ data: row });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateBody(createProductSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO products (tenant_id, sku, name, category, base_price, gst_rate)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [
              req.auth!.tenantId,
              sanitizeString(req.body.sku),
              sanitizeString(req.body.name),
              sanitizeString(req.body.category),
              req.body.basePrice,
              req.body.gstRate,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // Upsert dealer-specific contract price (Distributor only)
  router.put(
    '/dealer-prices',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateBody(upsertDealerPriceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const row = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO dealer_product_prices (tenant_id, dealer_id, product_id, min_qty, unit_price, is_active)
             VALUES ($1, $2, $3, $4, $5, TRUE)
             ON CONFLICT (tenant_id, dealer_id, product_id, min_qty)
             DO UPDATE SET unit_price = EXCLUDED.unit_price, is_active = TRUE, updated_at = NOW()
             RETURNING *`,
            [
              req.auth!.tenantId,
              req.body.dealerId,
              req.body.productId,
              req.body.minQty,
              req.body.unitPrice,
            ]
          );
          return r.rows[0];
        });
        res.status(200).json({ data: row });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 5. ORDERS (Server-side paginated with line items for Reorder + Bulk Order Placement)
  // =========================================================================
  router.get(
    '/orders',
    perm(PERMISSIONS.ORDERS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query, 10);
        const status =
          typeof req.query.status === 'string' && req.query.status !== 'all'
            ? sanitizeString(req.query.status).toUpperCase()
            : '';

        const result = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const tenantId = req.auth!.tenantId!;
          const conditions = ['o.tenant_id = $1'];
          const params: unknown[] = [tenantId];

          if (status) {
            params.push(status);
            conditions.push(`o.status = $${params.length}`);
          }
          const whereSql = `WHERE ${conditions.join(' AND ')}`;

          const countRes = await tx.query<{ total: string }>(
            `SELECT COUNT(*)::text AS total FROM orders o ${whereSql}`,
            params
          );
          const total = Number(countRes.rows[0]?.total ?? 0);

          const ordersRes = await tx.query<{
            id: string;
            tenant_id: string;
            order_number: string;
            dealer_id: string;
            dealer_name: string;
            status: string;
            payment_status: string;
            grand_total: string;
            created_at: string;
          }>(
            `SELECT o.id, o.tenant_id, o.order_number, o.dealer_id,
                    d.business_name AS dealer_name, o.status, o.payment_status,
                    o.grand_total::text, o.created_at
             FROM orders o
             JOIN dealers d ON d.id = o.dealer_id
             ${whereSql}
             ORDER BY o.created_at DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
          );

          const orderIds = ordersRes.rows.map((o) => o.id);
          const itemsByOrder = new Map<
            string,
            Array<{
              id: string;
              productId: string;
              sku: string;
              productName: string;
              quantity: number;
              fulfilledQty: number;
              cancelledQty: number;
              unitPrice: number;
              gstRate: number;
              lineTotal: number;
            }>
          >();

          if (orderIds.length > 0) {
            const itemsRes = await tx.query<{
              id: string;
              order_id: string;
              product_id: string;
              sku_snapshot: string;
              product_name_snapshot: string;
              quantity: string;
              fulfilled_qty: string;
              cancelled_qty: string;
              unit_price: string;
              gst_rate: string;
              line_total: string;
            }>(
              `SELECT id, order_id, product_id, sku_snapshot, product_name_snapshot,
                      quantity::text, fulfilled_qty::text, cancelled_qty::text,
                      unit_price::text, gst_rate::text, line_total::text
               FROM order_items
               WHERE tenant_id = $1 AND order_id = ANY($2::uuid[])`,
              [tenantId, orderIds]
            );

            for (const it of itemsRes.rows) {
              const list = itemsByOrder.get(it.order_id) ?? [];
              list.push({
                id: it.id,
                productId: it.product_id,
                sku: it.sku_snapshot,
                productName: it.product_name_snapshot,
                quantity: Number(it.quantity),
                fulfilledQty: Number(it.fulfilled_qty),
                cancelledQty: Number(it.cancelled_qty),
                unitPrice: Number(it.unit_price),
                gstRate: Number(it.gst_rate),
                lineTotal: Number(it.line_total),
              });
              itemsByOrder.set(it.order_id, list);
            }
          }

          return {
            data: ordersRes.rows.map((o) => ({
              id: o.id,
              tenant_id: o.tenant_id,
              orderNumber: o.order_number,
              dealerId: o.dealer_id,
              dealerName: o.dealer_name,
              status: o.status,
              paymentStatus: o.payment_status,
              grandTotal: Number(o.grand_total),
              createdAt: o.created_at,
              items: itemsByOrder.get(o.id) ?? [],
            })),
            pagination: {
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
            },
          };
        });

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/orders/:id',
    perm(PERMISSIONS.ORDERS_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const row = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const result = await tx.query(
            'SELECT * FROM orders WHERE id = $1 AND tenant_id = $2',
            [req.params.id, req.auth!.tenantId]
          );
          return result.rows[0] ?? null;
        });
        if (!row) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Resource not found.' });
          return;
        }
        res.status(200).json({ data: row });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/orders',
    perm(PERMISSIONS.ORDERS_CREATE),
    validateBody(createOrderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const effectiveDealerId =
          req.auth!.role === 'DEALER' ? req.auth!.dealerId : req.body.dealerId;
        if (!effectiveDealerId) {
          res.status(400).json({ error: 'DEALER_REQUIRED', message: 'dealerId is required.' });
          return;
        }
        if (
          req.auth!.role === 'DEALER' &&
          req.body.dealerId &&
          req.body.dealerId !== req.auth!.dealerId
        ) {
          res.status(403).json({
            error: 'IDOR_BLOCKED',
            message: 'Dealers can only place orders for their own account.',
          });
          return;
        }

        const orderNumber =
          req.body.orderNumber
            ? sanitizeString(req.body.orderNumber)
            : `ORD-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const tenantId = req.auth!.tenantId!;

          // Bulk line-item order mode (resolves dealer-specific prices server-side!)
          if (Array.isArray(req.body.items) && req.body.items.length > 0) {
            const items = req.body.items as Array<{ productId: string; quantity: number }>;
            let computedGrandTotal = 0;
            const resolvedLines: Array<{
              productId: string;
              sku: string;
              name: string;
              quantity: number;
              unitPrice: number;
              gstRate: number;
              lineTotal: number;
            }> = [];

            for (const item of items) {
              const pRes = await tx.query<{
                id: string;
                sku: string;
                name: string;
                base_price: string;
                gst_rate: string;
                dealer_price: string | null;
              }>(
                `SELECT p.id, p.sku, p.name, p.base_price::text, p.gst_rate::text,
                        dpp.unit_price::text AS dealer_price
                 FROM products p
                 LEFT JOIN dealer_product_prices dpp
                   ON dpp.tenant_id = p.tenant_id
                  AND dpp.product_id = p.id
                  AND dpp.dealer_id = $2::uuid
                  AND dpp.is_active = TRUE
                  AND dpp.min_qty <= $3
                 WHERE p.id = $1 AND p.tenant_id = $4 AND p.is_active = TRUE
                 ORDER BY dpp.min_qty DESC NULLS LAST
                 LIMIT 1`,
                [item.productId, effectiveDealerId, item.quantity, tenantId]
              );

              const prod = pRes.rows[0];
              if (!prod) {
                throw new Error(`PRODUCT_NOT_FOUND:${item.productId}`);
              }

              const unitPrice =
                prod.dealer_price !== null ? Number(prod.dealer_price) : Number(prod.base_price);
              const gstRate = Number(prod.gst_rate);
              const subtotal = unitPrice * item.quantity;
              const lineTotal = Math.round(subtotal * (1 + gstRate / 100) * 100) / 100;
              computedGrandTotal = Math.round((computedGrandTotal + lineTotal) * 100) / 100;

              resolvedLines.push({
                productId: prod.id,
                sku: prod.sku,
                name: prod.name,
                quantity: item.quantity,
                unitPrice,
                gstRate,
                lineTotal,
              });
            }

            const orderRes = await tx.query<{ id: string }>(
              `INSERT INTO orders (tenant_id, order_number, dealer_id, grand_total, created_by)
               VALUES ($1, $2, $3, $4, $5) RETURNING *`,
              [tenantId, orderNumber, effectiveDealerId, computedGrandTotal, req.auth!.userId]
            );
            const order = orderRes.rows[0]!;

            const insertedItems: Array<Record<string, unknown>> = [];
            for (const line of resolvedLines) {
              const itemRes = await tx.query<Record<string, unknown>>(
                `INSERT INTO order_items (
                   tenant_id, order_id, dealer_id, product_id, sku_snapshot,
                   product_name_snapshot, quantity, unit_price, gst_rate, line_total
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 RETURNING id, product_id, sku_snapshot, product_name_snapshot, quantity, unit_price, gst_rate, line_total`,
                [
                  tenantId,
                  order.id,
                  effectiveDealerId,
                  line.productId,
                  line.sku,
                  line.name,
                  line.quantity,
                  line.unitPrice,
                  line.gstRate,
                  line.lineTotal,
                ]
              );
              insertedItems.push({ ...line, id: String(itemRes.rows[0]!.id) });
            }

            return { ...order, items: insertedItems };
          }

          // Direct summary order creation (admin/seeding/backward compatible)
          const r = await tx.query(
            `INSERT INTO orders (tenant_id, order_number, dealer_id, grand_total, created_by)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [
              tenantId,
              orderNumber,
              effectiveDealerId,
              req.body.grandTotal ?? 0,
              req.auth!.userId,
            ]
          );
          return r.rows[0];
        });

        res.status(201).json({ data: created });
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('PRODUCT_NOT_FOUND:')) {
          res.status(404).json({ error: 'PRODUCT_NOT_FOUND', message: 'One or more products were not found.' });
          return;
        }
        next(err);
      }
    }
  );

  // =========================================================================
  // Standard Server-Side Paginated Routes for remaining protected resources
  // =========================================================================
  function registerPaginatedReadRoutes(
    basePath: string,
    tableName: string,
    readPermission: (typeof PERMISSIONS)[keyof typeof PERMISSIONS],
    orderByCol = 'created_at'
  ) {
    router.get(
      basePath,
      perm(readPermission),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const { page, limit, offset } = parsePagination(req.query, 10);
          const result = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
            const countRes = await tx.query<{ total: string }>(
              `SELECT COUNT(*)::text AS total FROM ${tableName} WHERE tenant_id = $1`,
              [req.auth!.tenantId]
            );
            const total = Number(countRes.rows[0]?.total ?? 0);

            const rowsRes = await tx.query(
              `SELECT * FROM ${tableName} WHERE tenant_id = $1 ORDER BY ${orderByCol} DESC LIMIT $2 OFFSET $3`,
              [req.auth!.tenantId, limit, offset]
            );
            return {
              data: rowsRes.rows,
              pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
              },
            };
          });
          res.status(200).json(result);
        } catch (err) {
          next(err);
        }
      }
    );

    router.get(
      `${basePath}/:id`,
      perm(readPermission),
      validateParams(uuidParamSchema),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const row = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
            const result = await tx.query(
              `SELECT * FROM ${tableName} WHERE id = $1 AND tenant_id = $2`,
              [req.params.id, req.auth!.tenantId]
            );
            return result.rows[0] ?? null;
          });
          if (!row) {
            res.status(404).json({ error: 'NOT_FOUND', message: 'Resource not found.' });
            return;
          }
          res.status(200).json({ data: row });
        } catch (err) {
          next(err);
        }
      }
    );
  }

  // 2. Dealers
  registerPaginatedReadRoutes('/dealers', 'dealers', PERMISSIONS.DEALERS_READ);
  router.post(
    '/dealers',
    perm(PERMISSIONS.DEALERS_WRITE),
    validateBody(createDealerSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO dealers (tenant_id, dealer_code, business_name, gstin, email, phone, credit_limit, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING *`,
            [
              req.auth!.tenantId,
              sanitizeString(req.body.dealerCode),
              sanitizeString(req.body.businessName),
              req.body.gstin ? sanitizeString(req.body.gstin).toUpperCase() : null,
              sanitizeEmail(req.body.email),
              sanitizeString(req.body.phone),
              req.body.creditLimit,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 3. Sales Records
  registerPaginatedReadRoutes('/sales-records', 'sales_records', PERMISSIONS.SALES_READ);
  router.post(
    '/sales-records',
    perm(PERMISSIONS.SALES_WRITE),
    validateBody(createSalesRecordSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO sales_records (tenant_id, sale_date, product_id, dealer_id, units_sold, net_revenue)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [
              req.auth!.tenantId,
              req.body.saleDate,
              req.body.productId,
              req.body.dealerId,
              req.body.unitsSold,
              req.body.netRevenue,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 4. Inventory
  registerPaginatedReadRoutes('/inventory', 'inventory_items', PERMISSIONS.INVENTORY_READ, 'updated_at');
  router.post(
    '/inventory',
    perm(PERMISSIONS.INVENTORY_WRITE),
    validateBody(createInventorySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO inventory_items (tenant_id, product_id, warehouse_code, on_hand_qty, reorder_threshold)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [
              req.auth!.tenantId,
              req.body.productId,
              sanitizeString(req.body.warehouseCode),
              req.body.onHandQty,
              req.body.reorderThreshold,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 6. Payments
  registerPaginatedReadRoutes('/payments', 'payments', PERMISSIONS.PAYMENTS_READ);
  router.post(
    '/payments',
    perm(PERMISSIONS.PAYMENTS_WRITE),
    validateBody(createPaymentSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO payments (tenant_id, payment_number, dealer_id, invoice_id, amount, payment_mode, reference_number)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [
              req.auth!.tenantId,
              sanitizeString(req.body.paymentNumber),
              req.body.dealerId,
              req.body.invoiceId ?? null,
              req.body.amount,
              req.body.paymentMode,
              req.body.referenceNumber ? sanitizeString(req.body.referenceNumber) : null,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 7. Invoices
  registerPaginatedReadRoutes('/invoices', 'invoices', PERMISSIONS.INVOICES_READ, 'issued_at');
  router.post(
    '/invoices',
    perm(PERMISSIONS.INVOICES_WRITE),
    validateBody(createInvoiceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO invoices (tenant_id, invoice_number, order_id, dealer_id, grand_total)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [
              req.auth!.tenantId,
              sanitizeString(req.body.invoiceNumber),
              req.body.orderId ?? null,
              req.body.dealerId,
              req.body.grandTotal,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 8. Tally Uploads
  registerPaginatedReadRoutes('/tally-uploads', 'tally_uploads', PERMISSIONS.TALLY_READ);
  router.post(
    '/tally-uploads',
    perm(PERMISSIONS.TALLY_UPLOAD),
    validateBody(createTallyUploadSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO tally_uploads (tenant_id, file_name, import_type, s3_key, uploaded_by)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [
              req.auth!.tenantId,
              sanitizeString(req.body.fileName),
              req.body.importType,
              sanitizeString(req.body.s3Key),
              req.auth!.userId,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 9. ML Models
  registerPaginatedReadRoutes('/ml-models', 'ml_models', PERMISSIONS.ML_MODELS_READ, 'trained_at');
  router.post(
    '/ml-models',
    perm(PERMISSIONS.ML_MODELS_MANAGE),
    validateBody(createMlModelSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO ml_models (tenant_id, model_version, algorithm, artifact_s3_key)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [
              req.auth!.tenantId,
              sanitizeString(req.body.modelVersion),
              sanitizeString(req.body.algorithm),
              sanitizeString(req.body.artifactS3Key),
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // 10. Forecasts
  registerPaginatedReadRoutes('/forecasts', 'forecasts', PERMISSIONS.FORECASTS_READ, 'generated_at');
  router.post(
    '/forecasts',
    perm(PERMISSIONS.ML_MODELS_MANAGE),
    validateBody(createForecastSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `INSERT INTO forecasts (tenant_id, model_id, product_id, forecast_period_start, horizon_days, predicted_qty)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [
              req.auth!.tenantId,
              req.body.modelId,
              req.body.productId,
              req.body.forecastPeriodStart,
              req.body.horizonDays,
              req.body.predictedQty,
            ]
          );
          return r.rows[0];
        });
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // Tenant-scoped Audit Logs
  router.get(
    '/audit-logs',
    perm(PERMISSIONS.AUDIT_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rows = await deps.db.withRlsTransaction(rlsCtx(req), async (tx) => {
          const r = await tx.query(
            `SELECT id, tenant_id, actor_user_id, actor_role, action,
                    entity_type, entity_id, outcome, metadata, ip_address, created_at
             FROM audit_logs
             WHERE tenant_id = $1
             ORDER BY created_at DESC
             LIMIT 100`,
            [req.auth!.tenantId]
          );
          return r.rows;
        });
        res.status(200).json({ data: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
