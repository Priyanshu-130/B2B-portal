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
import type { AuditService } from '../audit/audit.service.js';
import type { OrderingBillingService } from './ordering-billing.service.js';
import { generateInvoicePdfBuffer } from './pdf-invoice.js';

const uuidParamSchema = z.object({ id: z.string().uuid() });

const submitOrderSchema = z
  .object({
    orderNumber: z.string().min(1).max(40).optional(),
    dealerId: z.string().uuid().optional(),
    shippingAddress: z.string().max(500).optional(),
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

const reviewOrderSchema = z
  .object({
    decision: z.enum(['APPROVE', 'PARTIALLY_APPROVE', 'REJECT']),
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    reason: z.string().max(500).optional(),
    approvedItems: z
      .array(
        z
          .object({
            orderItemId: z.string().uuid(),
            approvedQty: z.number().nonnegative(),
          })
          .strict()
      )
      .optional(),
  })
  .strict();

const generateInvoiceSchema = z
  .object({
    dueDays: z.number().int().min(0).max(365).optional(),
    fulfilmentId: z.string().uuid().optional(),
  })
  .strict();

// Explicitly .strict() so credit/debit card fields (cardNumber, cvv, expiry) are NEVER accepted or stored!
const recordPaymentSchema = z
  .object({
    paymentNumber: z.string().min(1).max(40).optional(),
    dealerId: z.string().uuid(),
    invoiceId: z.string().uuid().optional(),
    amount: z.number().positive(),
    paymentMode: z.enum([
      'CASH',
      'BANK_TRANSFER',
      'UPI',
      'CREDIT',
      'NEFT',
      'RTGS',
      'IMPS',
      'CHEQUE',
    ]),
    referenceNumber: z.string().max(120).optional(),
    notes: z.string().max(500).optional(),
  })
  .strict();

const updateFulfilmentStatusSchema = z
  .object({
    status: z.enum(['PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED']),
    notes: z.string().max(500).optional(),
  })
  .strict();

const processReturnSchema = z
  .object({
    orderItemId: z.string().uuid(),
    quantity: z.number().positive(),
    warehouseCode: z.string().min(1).max(32).default('MAIN'),
    isDamaged: z.boolean().default(false),
    reason: z.string().min(2).max(500),
  })
  .strict();

export function createOrderingBillingRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
  billingService: OrderingBillingService;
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

  // Step 4 & 5: Submit order (replaces basic POST /orders with full GST + history + notification)
  router.post(
    '/orders',
    perm(PERMISSIONS.ORDERS_CREATE),
    validateBody(submitOrderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.billingService.submitOrder(actor(req), req.body);
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 6: Distributor checks stock availability before approving
  router.get(
    '/orders/:id/stock-check',
    perm(PERMISSIONS.ORDERS_APPROVE),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const wh =
          typeof req.query.warehouseCode === 'string' ? req.query.warehouseCode : 'MAIN';
        const report = await deps.billingService.checkOrderStock(
          actor(req),
          String(req.params.id),
          wh
        );
        res.status(200).json({ data: report });
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 7 & 8: Distributor approves, partially approves, or rejects order (atomic stock reserve)
  router.post(
    '/orders/:id/review',
    perm(PERMISSIONS.ORDERS_APPROVE),
    validateParams(uuidParamSchema),
    validateBody(reviewOrderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.billingService.reviewOrder(
          actor(req),
          String(req.params.id),
          req.body
        );
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 9: Generate GST-compliant invoice (starts UNPAID; never marks order PAID)
  router.post(
    '/orders/:id/invoices',
    perm(PERMISSIONS.INVOICES_WRITE),
    validateParams(uuidParamSchema),
    validateBody(generateInvoiceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const invoice = await deps.billingService.generateInvoiceForOrder(
          actor(req),
          String(req.params.id),
          req.body
        );
        res.status(201).json({ data: invoice });
      } catch (err) {
        next(err);
      }
    }
  );

  // Download binary PDF GST Invoice (both Distributor & owning Dealer via RLS)
  router.get(
    '/invoices/:id/pdf',
    perm(PERMISSIONS.INVOICES_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const pdfData = await deps.billingService.getInvoicePdfData(
          actor(req),
          String(req.params.id)
        );
        if (!pdfData) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Invoice not found.' });
          return;
        }
        const pdfBuffer = await generateInvoicePdfBuffer(pdfData);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${pdfData.invoiceNumber}.pdf"`
        );
        res.status(200).send(pdfBuffer);
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 10: Record payment (Cash, Bank Transfer, UPI, Credit, Cheque — NEVER cards)
  router.post(
    '/payments',
    perm(PERMISSIONS.PAYMENTS_WRITE),
    validateBody(recordPaymentSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const payment = await deps.billingService.recordPayment(actor(req), req.body);
        res.status(201).json({ data: payment });
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 11 & 12: Update shipment / delivery status
  router.patch(
    '/fulfilments/:id/status',
    perm(PERMISSIONS.ORDERS_APPROVE),
    validateParams(uuidParamSchema),
    validateBody(updateFulfilmentStatusSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.billingService.updateFulfilmentStatus(
          actor(req),
          String(req.params.id),
          req.body.status,
          req.body.notes
        );
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Process dealer return against fulfilled items
  router.post(
    '/orders/:id/returns',
    perm(PERMISSIONS.ORDERS_APPROVE),
    validateParams(uuidParamSchema),
    validateBody(processReturnSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const ret = await deps.billingService.processReturn(
          actor(req),
          String(req.params.id),
          req.body
        );
        res.status(201).json({ data: ret });
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 12: Complete Order Tracking, Status History & Delivery Timeline
  router.get(
    '/orders/:id/tracking',
    perm(PERMISSIONS.ORDERS_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tracking = await deps.billingService.getOrderTracking(
          actor(req),
          String(req.params.id)
        );
        if (!tracking) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Order not found.' });
          return;
        }
        res.status(200).json({ data: tracking });
      } catch (err) {
        next(err);
      }
    }
  );

  // Dealer Outstanding Balance Summary
  router.get(
    '/dealers/:id/balance',
    perm(PERMISSIONS.DEALERS_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await deps.db.withRlsTransaction(
          {
            tenantId: req.auth!.tenantId!,
            role: req.auth!.role,
            dealerId: req.auth!.dealerId,
          },
          async (tx) => {
            const dRes = await tx.query<{
              id: string;
              business_name: string;
              credit_limit: string;
              current_outstanding: string;
            }>(
              'SELECT id, business_name, credit_limit::text, current_outstanding::text FROM dealers WHERE id = $1 AND tenant_id = $2',
              [String(req.params.id), req.auth!.tenantId]
            );
            const dealer = dRes.rows[0];
            if (!dealer) return null;

            const agg = await tx.query<{
              total_invoiced: string;
              total_paid: string;
              unpaid_invoices: number;
            }>(
              `SELECT
                 COALESCE(SUM(grand_total), 0)::text AS total_invoiced,
                 COALESCE(SUM(paid_amount), 0)::text AS total_paid,
                 COUNT(*) FILTER (WHERE payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'OVERDUE'))::int AS unpaid_invoices
               FROM invoices
               WHERE tenant_id = $1 AND dealer_id = $2`,
              [req.auth!.tenantId, dealer.id]
            );
            const a = agg.rows[0]!;
            return {
              dealerId: dealer.id,
              businessName: dealer.business_name,
              creditLimit: Number(dealer.credit_limit),
              currentOutstanding: Number(dealer.current_outstanding),
              totalInvoiced: Number(a.total_invoiced),
              totalPaid: Number(a.total_paid),
              unpaidInvoicesCount: a.unpaid_invoices,
            };
          }
        );

        if (!data) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Dealer not found.' });
          return;
        }
        res.status(200).json({ data });
      } catch (err) {
        next(err);
      }
    }
  );

  // Notifications API (Distributor incoming order alerts + Dealer status alerts)
  router.get('/notifications', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rows = await deps.db.withRlsTransaction(
        {
          tenantId: req.auth!.tenantId!,
          role: req.auth!.role,
          dealerId: req.auth!.dealerId,
        },
        async (tx) => {
          const isDealer = req.auth!.role === 'DEALER';
          const r = await tx.query(
            `SELECT * FROM notifications
             WHERE tenant_id = $1 AND recipient_role = $2
             ORDER BY created_at DESC
             LIMIT 30`,
            [req.auth!.tenantId, isDealer ? 'DEALER' : 'DISTRIBUTOR']
          );
          return r.rows;
        }
      );
      res.status(200).json({ data: rows });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/notifications/:id/read',
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.db.withRlsTransaction(
          {
            tenantId: req.auth!.tenantId!,
            role: req.auth!.role,
            dealerId: req.auth!.dealerId,
          },
          async (tx) => {
            const r = await tx.query(
              'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND tenant_id = $2 RETURNING *',
              [String(req.params.id), req.auth!.tenantId]
            );
            return r.rows[0] ?? null;
          }
        );
        if (!updated) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Notification not found.' });
          return;
        }
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
