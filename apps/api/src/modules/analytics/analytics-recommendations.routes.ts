import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireTenantScope,
} from '../../middleware/auth.middleware.js';
import { validateBody } from '../../middleware/validate.js';
import { PERMISSIONS } from '../../security/rbac.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AnalyticsRecommendationsService } from './analytics-recommendations.service.js';

const createPurchaseOrderSchema = z
  .object({
    supplierName: z.string().min(2).max(180),
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    expectedDeliveryDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    items: z
      .array(
        z
          .object({
            productId: z.string().uuid(),
            orderedQty: z.number().positive(),
            unitCost: z.number().nonnegative().optional(),
          })
          .strict()
      )
      .min(1)
      .max(100),
  })
  .strict();

export function createAnalyticsRecommendationsRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
  service: AnalyticsRecommendationsService;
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
    };
  }

  // Complete Distributor Business Analytics
  router.get(
    '/analytics/business',
    perm(PERMISSIONS.SALES_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await deps.service.getDistributorBusinessAnalytics(actor(req));
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  // ML-Powered Inventory & Procurement Recommendations
  router.get(
    '/recommendations/inventory',
    perm(PERMISSIONS.FORECASTS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await deps.service.getInventoryRecommendations(actor(req));
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  // Purchase Orders (factored into procurement recommendations to avoid double-ordering)
  router.post(
    '/purchase-orders',
    perm(PERMISSIONS.INVENTORY_WRITE),
    validateBody(createPurchaseOrderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.service.createPurchaseOrder(actor(req), req.body);
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/purchase-orders',
    perm(PERMISSIONS.INVENTORY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rows = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `SELECT * FROM purchase_orders
               WHERE tenant_id = $1
               ORDER BY created_at DESC
               LIMIT 50`,
              [req.auth!.tenantId]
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

  return router;
}
