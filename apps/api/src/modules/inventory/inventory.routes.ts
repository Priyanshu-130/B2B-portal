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
import { sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';
import {
  computeAvailable,
  recordStockMovement,
  syncLowStockAlert,
  type InventoryService,
} from './inventory.service.js';

const uuidParamSchema = z.object({ id: z.string().uuid() });

const createInventorySchema = z
  .object({
    productId: z.string().uuid(),
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    onHandQty: z.number().nonnegative(),
    reorderThreshold: z.number().nonnegative().default(10),
  })
  .strict();

const adjustStockSchema = z
  .object({
    productId: z.string().uuid(),
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    action: z.enum([
      'PURCHASE_IN',
      'INCOMING_ADDED',
      'RETURN_IN',
      'DAMAGED_MARK',
      'ADJUSTMENT',
    ]),
    quantity: z.number(),
    receiveFromIncoming: z.boolean().optional(),
    returnIsDamaged: z.boolean().optional(),
    reason: z.string().max(300).optional(),
  })
  .strict();

const acceptOrderSchema = z
  .object({
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
  })
  .strict();

const cancelOrderSchema = z
  .object({
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    reason: z.string().max(300).optional(),
  })
  .strict();

const createFulfilmentSchema = z
  .object({
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    carrierName: z.string().max(120).optional(),
    trackingNumber: z.string().max(120).optional(),
    notes: z.string().max(500).optional(),
    items: z
      .array(
        z
          .object({
            orderItemId: z.string().uuid(),
            quantity: z.number().positive(),
          })
          .strict()
      )
      .min(1)
      .max(200),
  })
  .strict();

function parsePagination(query: Request['query'], defaultLimit = 15) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(query.limit ?? String(defaultLimit)), 10) || defaultLimit)
  );
  return { page, limit, offset: (page - 1) * limit };
}

export function createInventoryRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
  inventoryService: InventoryService;
}): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.db, deps.config, deps.audit);
  const requireTenantScope = createRequireTenantScope(deps.audit);
  const perm = (p: (typeof PERMISSIONS)[keyof typeof PERMISSIONS]) =>
    createRequirePermission(p, deps.audit);

  router.use(requireAuth, requireTenantScope);

  function actor(req: Request) {
    return {
      tenantId: req.auth!.tenantId!,
      userId: req.auth!.userId,
      role: req.auth!.role,
      dealerId: req.auth!.dealerId,
    };
  }

  // =========================================================================
  // 7-Bucket Inventory Listing (Server-side paginated & filterable)
  // =========================================================================
  router.get(
    '/inventory',
    perm(PERMISSIONS.INVENTORY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query, 15);
        const search =
          typeof req.query.search === 'string'
            ? sanitizeString(req.query.search).toLowerCase()
            : '';
        const lowStockOnly = req.query.lowStock === 'true';
        const tenantId = req.auth!.tenantId!;

        const result = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role },
          async (tx) => {
            const conditions = ['i.tenant_id = $1'];
            const params: unknown[] = [tenantId];

            if (search) {
              params.push(`%${search}%`);
              conditions.push(
                `(LOWER(p.name) LIKE $${params.length} OR LOWER(p.sku) LIKE $${params.length})`
              );
            }
            if (lowStockOnly) {
              conditions.push(
                '(i.on_hand_qty - i.reserved_qty - i.damaged_qty) <= i.reorder_threshold'
              );
            }

            const whereSql = `WHERE ${conditions.join(' AND ')}`;

            const countRes = await tx.query<{ total: string }>(
              `SELECT COUNT(*)::text AS total
               FROM inventory_items i
               JOIN products p ON p.id = i.product_id
               ${whereSql}`,
              params
            );
            const total = Number(countRes.rows[0]?.total ?? 0);

            const rowsRes = await tx.query<{
              id: string;
              tenant_id: string;
              product_id: string;
              sku: string;
              product_name: string;
              category: string;
              warehouse_code: string;
              on_hand_qty: string;
              reserved_qty: string;
              sold_qty: string;
              returned_qty: string;
              damaged_qty: string;
              incoming_qty: string;
              reorder_threshold: string;
              updated_at: string;
            }>(
              `SELECT i.id, i.tenant_id, i.product_id, p.sku, p.name AS product_name, p.category,
                      i.warehouse_code, i.on_hand_qty::text, i.reserved_qty::text,
                      i.sold_qty::text, i.returned_qty::text, i.damaged_qty::text,
                      i.incoming_qty::text, i.reorder_threshold::text, i.updated_at
               FROM inventory_items i
               JOIN products p ON p.id = i.product_id
               ${whereSql}
               ORDER BY i.updated_at DESC
               LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
              [...params, limit, offset]
            );

            return {
              data: rowsRes.rows.map((r) => {
                const available = computeAvailable(r);
                return {
                  id: r.id,
                  tenant_id: r.tenant_id,
                  productId: r.product_id,
                  sku: r.sku,
                  productName: r.product_name,
                  category: r.category,
                  warehouseCode: r.warehouse_code,
                  totalStock: Number(r.on_hand_qty),
                  availableStock: available,
                  reservedStock: Number(r.reserved_qty),
                  soldStock: Number(r.sold_qty),
                  returnedStock: Number(r.returned_qty),
                  damagedStock: Number(r.damaged_qty),
                  incomingStock: Number(r.incoming_qty),
                  reorderThreshold: Number(r.reorder_threshold),
                  isLowStock: available <= Number(r.reorder_threshold),
                  updatedAt: r.updated_at,
                };
              }),
              pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
              },
            };
          }
        );

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Stock Movement History (Immutable Append-Only Ledger)
  router.get(
    '/inventory/movements',
    perm(PERMISSIONS.INVENTORY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query, 20);
        const productId =
          typeof req.query.productId === 'string' ? req.query.productId : undefined;
        const tenantId = req.auth!.tenantId!;

        const result = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role },
          async (tx) => {
            const conditions = ['m.tenant_id = $1'];
            const params: unknown[] = [tenantId];
            if (productId) {
              params.push(productId);
              conditions.push(`m.product_id = $${params.length}::uuid`);
            }
            const whereSql = `WHERE ${conditions.join(' AND ')}`;

            const countRes = await tx.query<{ total: string }>(
              `SELECT COUNT(*)::text AS total FROM stock_movements m ${whereSql}`,
              params
            );
            const total = Number(countRes.rows[0]?.total ?? 0);

            const rowsRes = await tx.query(
              `SELECT m.*, p.sku, p.name AS product_name
               FROM stock_movements m
               JOIN products p ON p.id = m.product_id
               ${whereSql}
               ORDER BY m.created_at DESC
               LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
              [...params, limit, offset]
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
          }
        );

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Low-Stock Alerts
  router.get(
    '/inventory/alerts',
    perm(PERMISSIONS.INVENTORY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const status =
          typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'OPEN';
        const tenantId = req.auth!.tenantId!;

        const rows = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `SELECT a.*, p.sku, p.name AS product_name, p.category
               FROM low_stock_alerts a
               JOIN products p ON p.id = a.product_id
               WHERE a.tenant_id = $1 AND a.status = $2
               ORDER BY a.triggered_at DESC
               LIMIT 100`,
              [tenantId, status]
            );
            return r.rows;
          }
        );

        res.status(200).json({ data: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/inventory/:id',
    perm(PERMISSIONS.INVENTORY_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const row = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              'SELECT * FROM inventory_items WHERE id = $1 AND tenant_id = $2',
              [String(req.params.id), req.auth!.tenantId]
            );
            return r.rows[0] ?? null;
          }
        );
        if (!row) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Inventory item not found.' });
          return;
        }
        res.status(200).json({ data: row });
      } catch (err) {
        next(err);
      }
    }
  );

  // Create initial inventory record
  router.post(
    '/inventory',
    perm(PERMISSIONS.INVENTORY_WRITE),
    validateBody(createInventorySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const wh = sanitizeString(req.body.warehouseCode);
            const r = await tx.query<{
              id: string;
              on_hand_qty: string;
              reserved_qty: string;
              damaged_qty: string;
              reorder_threshold: string;
            }>(
              `INSERT INTO inventory_items (tenant_id, product_id, warehouse_code, on_hand_qty, reorder_threshold)
               VALUES ($1, $2, $3, $4, $5) RETURNING *`,
              [
                req.auth!.tenantId,
                req.body.productId,
                wh,
                req.body.onHandQty,
                req.body.reorderThreshold,
              ]
            );
            const inv = r.rows[0]!;
            const avail = computeAvailable(inv);

            await recordStockMovement(tx, {
              tenantId: req.auth!.tenantId!,
              productId: req.body.productId,
              warehouseCode: wh,
              movementType: 'OPENING',
              qtyDelta: req.body.onHandQty,
              totalAfter: Number(inv.on_hand_qty),
              reservedAfter: 0,
              availableAfter: avail,
              referenceType: 'INVENTORY_INIT',
              referenceId: inv.id,
              reason: 'Opening inventory balance',
              createdBy: req.auth!.userId,
            });

            await syncLowStockAlert(tx, {
              tenantId: req.auth!.tenantId!,
              productId: req.body.productId,
              warehouseCode: wh,
              availableQty: avail,
              reorderThreshold: Number(inv.reorder_threshold),
            });

            return inv;
          }
        );
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // Adjust stock across any of the 7 stock states
  router.post(
    '/inventory/adjust',
    perm(PERMISSIONS.INVENTORY_WRITE),
    validateBody(adjustStockSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.inventoryService.adjustStock(actor(req), req.body);
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Order Inventory Lifecycle: Accept (Reserve), Cancel (Release), Partial Fulfilment
  // =========================================================================
  router.post(
    '/orders/:id/accept',
    perm(PERMISSIONS.ORDERS_APPROVE),
    validateParams(uuidParamSchema),
    validateBody(acceptOrderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.inventoryService.acceptOrder(
          actor(req),
          String(req.params.id),
          req.body.warehouseCode
        );
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/orders/:id/cancel',
    perm(PERMISSIONS.ORDERS_READ),
    validateParams(uuidParamSchema),
    validateBody(cancelOrderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.inventoryService.cancelOrder(
          actor(req),
          String(req.params.id),
          req.body.warehouseCode,
          req.body.reason
        );
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/orders/:id/fulfilments',
    perm(PERMISSIONS.ORDERS_APPROVE),
    validateParams(uuidParamSchema),
    validateBody(createFulfilmentSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.inventoryService.createFulfilment(
          actor(req),
          String(req.params.id),
          req.body
        );
        res.status(201).json({ data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
