import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireRoles,
} from '../../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { hashPassword, validatePasswordStrength } from '../../security/crypto.js';
import { PERMISSIONS, ROLES } from '../../security/rbac.js';
import { sanitizeEmail, sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';
import { AuthError } from '../auth/auth.service.js';

const uuidParamSchema = z.object({ id: z.string().uuid() });

const createTenantSchema = z
  .object({
    name: z.string().min(2).max(180),
    slug: z
      .string()
      .min(2)
      .max(80)
      .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
    gstin: z.string().max(20).optional(),
    owner: z
      .object({
        fullName: z.string().min(2).max(150),
        email: z.string().email().max(255),
        phone: z.string().min(7).max(30),
        password: z.string().min(12).max(128),
      })
      .strict(),
  })
  .strict();

const updateTenantStatusSchema = z
  .object({
    status: z.enum(['active', 'suspended', 'onboarding']),
  })
  .strict();

const updateUserStatusSchema = z
  .object({
    status: z.enum(['active', 'disabled']),
    unlock: z.boolean().optional(),
  })
  .strict();

function parsePagination(query: Request['query']) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(query.limit ?? '10'), 10) || 10));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

export function createPlatformRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
}): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.db, deps.config, deps.audit);
  const requireSuperAdmin = createRequireRoles([ROLES.SUPER_ADMIN], deps.audit);
  const requireTenantsManage = createRequirePermission(
    PERMISSIONS.TENANTS_MANAGE,
    deps.audit
  );
  const requirePlatformAudit = createRequirePermission(
    PERMISSIONS.PLATFORM_AUDIT_READ,
    deps.audit
  );

  router.use(requireAuth, requireSuperAdmin);

  // Provision a new independent Distributor tenant + initial DISTRIBUTOR owner
  router.post(
    '/tenants',
    requireTenantsManage,
    validateBody(createTenantSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { name, slug, gstin, owner } = req.body;
        const pwErr = validatePasswordStrength(owner.password);
        if (pwErr) {
          throw new AuthError(400, 'WEAK_PASSWORD', pwErr);
        }

        const passwordHash = await hashPassword(
          owner.password,
          deps.config.BCRYPT_ROUNDS
        );

        const result = await deps.db.withSystemTransaction(async (tx) => {
          const tenantRes = await tx.query<{ id: string; slug: string; name: string }>(
            `INSERT INTO tenants (name, slug, gstin, status)
             VALUES ($1, $2, $3, 'active')
             RETURNING id, slug, name`,
            [
              sanitizeString(name),
              sanitizeString(slug).toLowerCase(),
              gstin ? sanitizeString(gstin).toUpperCase() : null,
            ]
          );
          const tenant = tenantRes.rows[0]!;

          const userRes = await tx.query<{ id: string }>(
            `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
             VALUES ($1, $2, $3, $4, FALSE, 'active')
             RETURNING id`,
            [
              sanitizeEmail(owner.email),
              sanitizeString(owner.fullName),
              sanitizeString(owner.phone),
              passwordHash,
            ]
          );
          const ownerUserId = userRes.rows[0]!.id;

          await tx.query(
            `INSERT INTO tenant_memberships (tenant_id, user_id, role, status)
             VALUES ($1, $2, 'DISTRIBUTOR', 'active')`,
            [tenant.id, ownerUserId]
          );

          await deps.audit.log(
            {
              tenantId: tenant.id,
              actorUserId: req.auth!.userId,
              actorRole: ROLES.SUPER_ADMIN,
              action: 'PLATFORM_TENANT_PROVISIONED',
              entityType: 'tenant',
              entityId: tenant.id,
              outcome: 'SUCCESS',
              metadata: { slug: tenant.slug, ownerEmail: sanitizeEmail(owner.email) },
              ipAddress: req.ip ?? null,
              userAgent: req.headers['user-agent'] ?? null,
              requestId: req.requestId ?? null,
            },
            tx
          );

          return { tenant, ownerUserId };
        });

        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Server-side paginated Distributor list with summary counts
  router.get(
    '/tenants',
    requireTenantsManage,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query);
        const search = typeof req.query.search === 'string' ? sanitizeString(req.query.search).toLowerCase() : '';
        const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : '';

        const conditions: string[] = [];
        const params: unknown[] = [];

        if (search) {
          params.push(`%${search}%`);
          conditions.push(`(LOWER(t.name) LIKE $${params.length} OR LOWER(t.slug) LIKE $${params.length})`);
        }
        if (status) {
          params.push(status);
          conditions.push(`t.status = $${params.length}`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const countRes = await deps.db.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM tenants t ${whereClause}`,
          params
        );
        const total = Number(countRes.rows[0]?.total ?? 0);

        const dataRes = await deps.db.query(
          `SELECT t.id, t.name, t.slug, t.gstin, t.status, t.created_at,
                  (SELECT COUNT(*)::int FROM dealers d WHERE d.tenant_id = t.id) AS dealer_count,
                  (SELECT COUNT(*)::int FROM products p WHERE p.tenant_id = t.id) AS product_count,
                  (SELECT COUNT(*)::int FROM orders o WHERE o.tenant_id = t.id) AS order_count
           FROM tenants t
           ${whereClause}
           ORDER BY t.created_at DESC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, limit, offset]
        );

        res.status(200).json({
          tenants: dataRes.rows,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/tenants/:id/status',
    requireTenantsManage,
    validateParams(uuidParamSchema),
    validateBody(updateTenantStatusSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.db.query(
          `UPDATE tenants SET status = $1, updated_at = NOW()
           WHERE id = $2
           RETURNING id, name, slug, status`,
          [req.body.status, req.params.id]
        );
        if (!updated.rows[0]) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Distributor not found.' });
          return;
        }
        await deps.audit.log({
          tenantId: String(req.params.id),
          actorUserId: req.auth!.userId,
          actorRole: ROLES.SUPER_ADMIN,
          action: 'PLATFORM_TENANT_STATUS_UPDATED',
          entityType: 'tenant',
          entityId: String(req.params.id),
          outcome: 'SUCCESS',
          metadata: { status: req.body.status },
          ipAddress: req.ip ?? null,
          userAgent: req.headers['user-agent'] ?? null,
          requestId: req.requestId ?? null,
        });
        res.status(200).json({ tenant: updated.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  // Server-side paginated Platform User Management
  router.get(
    '/users',
    requireTenantsManage,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { page, limit, offset } = parsePagination(req.query);
        const search = typeof req.query.search === 'string' ? sanitizeString(req.query.search).toLowerCase() : '';
        const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : '';

        const conditions: string[] = [];
        const params: unknown[] = [];

        if (search) {
          params.push(`%${search}%`);
          conditions.push(`(LOWER(u.email) LIKE $${params.length} OR LOWER(u.full_name) LIKE $${params.length})`);
        }
        if (status) {
          params.push(status);
          conditions.push(`u.status = $${params.length}`);
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const countRes = await deps.db.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM users u ${whereClause}`,
          params
        );
        const total = Number(countRes.rows[0]?.total ?? 0);

        const usersRes = await deps.db.query(
          `SELECT u.id, u.email, u.full_name, u.phone, u.is_super_admin,
                  u.status, u.failed_login_attempts, u.locked_until, u.last_login_at, u.created_at,
                  m.role AS membership_role, t.name AS tenant_name
           FROM users u
           LEFT JOIN tenant_memberships m ON m.user_id = u.id
           LEFT JOIN tenants t ON t.id = m.tenant_id
           ${whereClause}
           ORDER BY u.created_at DESC
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, limit, offset]
        );

        res.status(200).json({
          users: usersRes.rows,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/users/:id/status',
    requireTenantsManage,
    validateParams(uuidParamSchema),
    validateBody(updateUserStatusSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (req.params.id === req.auth!.userId && req.body.status === 'disabled') {
          res.status(400).json({ error: 'SELF_DISABLE_FORBIDDEN', message: 'Cannot disable your own Super Admin account.' });
          return;
        }
        const updated = await deps.db.query(
          `UPDATE users
           SET status = $1,
               failed_login_attempts = CASE WHEN $2::boolean THEN 0 ELSE failed_login_attempts END,
               locked_until = CASE WHEN $2::boolean THEN NULL ELSE locked_until END,
               token_version = CASE WHEN $1 = 'disabled' THEN token_version + 1 ELSE token_version END,
               updated_at = NOW()
           WHERE id = $3
           RETURNING id, email, full_name, status, locked_until`,
          [req.body.status, Boolean(req.body.unlock), req.params.id]
        );
        if (!updated.rows[0]) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'User not found.' });
          return;
        }
        await deps.audit.log({
          actorUserId: req.auth!.userId,
          actorRole: ROLES.SUPER_ADMIN,
          action: 'PLATFORM_USER_STATUS_UPDATED',
          entityType: 'user',
          entityId: String(req.params.id),
          outcome: 'SUCCESS',
          metadata: { status: req.body.status, unlock: Boolean(req.body.unlock) },
          ipAddress: req.ip ?? null,
          userAgent: req.headers['user-agent'] ?? null,
          requestId: req.requestId ?? null,
        });
        res.status(200).json({ user: updated.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  // Platform Analytics (aggregate metrics across platform; never leaks tenant line items)
  router.get(
    '/analytics',
    requireTenantsManage,
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const [kpis, monthlyTrend, tenantBreakdown] = await Promise.all([
          deps.db.query<{
            total_tenants: number;
            active_tenants: number;
            total_users: number;
            total_dealers: number;
            total_products: number;
            total_orders: number;
            total_gmv: string;
          }>(
            `SELECT
               (SELECT COUNT(*)::int FROM tenants) AS total_tenants,
               (SELECT COUNT(*)::int FROM tenants WHERE status = 'active') AS active_tenants,
               (SELECT COUNT(*)::int FROM users) AS total_users,
               (SELECT COUNT(*)::int FROM dealers) AS total_dealers,
               (SELECT COUNT(*)::int FROM products) AS total_products,
               (SELECT COUNT(*)::int FROM orders) AS total_orders,
               COALESCE((SELECT SUM(net_revenue) FROM sales_records), 0)::text AS total_gmv`
          ),
          deps.db.query<{ month: string; revenue: string; units: string }>(
            `SELECT TO_CHAR(sale_date, 'YYYY-MM') AS month,
                    SUM(net_revenue)::text AS revenue,
                    SUM(units_sold)::text AS units
             FROM sales_records
             GROUP BY TO_CHAR(sale_date, 'YYYY-MM')
             ORDER BY month ASC
             LIMIT 12`
          ),
          deps.db.query<{ name: string; status: string; revenue: string; orders: number }>(
            `SELECT t.name, t.status,
                    COALESCE((SELECT SUM(s.net_revenue) FROM sales_records s WHERE s.tenant_id = t.id), 0)::text AS revenue,
                    (SELECT COUNT(*)::int FROM orders o WHERE o.tenant_id = t.id) AS orders
             FROM tenants t
             ORDER BY COALESCE((SELECT SUM(s.net_revenue) FROM sales_records s WHERE s.tenant_id = t.id), 0) DESC
             LIMIT 10`
          ),
        ]);

        const k = kpis.rows[0]!;
        res.status(200).json({
          kpis: {
            totalTenants: k.total_tenants,
            activeTenants: k.active_tenants,
            totalUsers: k.total_users,
            totalDealers: k.total_dealers,
            totalProducts: k.total_products,
            totalOrders: k.total_orders,
            totalGmv: Number(k.total_gmv),
          },
          monthlyTrend: monthlyTrend.rows.map((r) => ({
            month: r.month,
            revenue: Number(r.revenue),
            units: Number(r.units),
          })),
          tenantBreakdown: tenantBreakdown.rows.map((r) => ({
            name: r.name,
            status: r.status,
            revenue: Number(r.revenue),
            orders: r.orders,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Live System Monitoring & Security Telemetry
  router.get(
    '/monitoring',
    requirePlatformAudit,
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const dbStart = performance.now();
        await deps.db.query('SELECT 1');
        const dbLatencyMs = Math.round((performance.now() - dbStart) * 100) / 100;

        const [metricsRes, recentAudits] = await Promise.all([
          deps.db.query<{
            active_sessions: number;
            locked_accounts: number;
            failed_logins_24h: number;
            security_denials_24h: number;
            active_ml_models: number;
          }>(
            `SELECT
               (SELECT COUNT(*)::int FROM refresh_tokens WHERE revoked_at IS NULL AND expires_at > NOW()) AS active_sessions,
               (SELECT COUNT(*)::int FROM users WHERE locked_until > NOW()) AS locked_accounts,
               (SELECT COUNT(*)::int FROM audit_logs WHERE action = 'AUTH_LOGIN_FAILED' AND created_at > NOW() - INTERVAL '24 hours') AS failed_logins_24h,
               (SELECT COUNT(*)::int FROM audit_logs WHERE outcome = 'DENIED' AND created_at > NOW() - INTERVAL '24 hours') AS security_denials_24h,
               (SELECT COUNT(*)::int FROM ml_models WHERE status = 'ACTIVE') AS active_ml_models`
          ),
          deps.db.withRlsTransaction(
            { tenantId: null, role: ROLES.SUPER_ADMIN },
            async (tx) =>
              tx.query(
                `SELECT id, tenant_id, actor_role, action, entity_type, outcome, ip_address, created_at
                 FROM audit_logs
                 ORDER BY created_at DESC
                 LIMIT 25`
              )
          ),
        ]);

        const mem = process.memoryUsage();
        const m = metricsRes.rows[0]!;
        res.status(200).json({
          health: {
            status: 'healthy',
            uptimeSeconds: Math.floor(process.uptime()),
            dbLatencyMs,
            memoryRssMb: Math.round(mem.rss / 1024 / 1024),
            heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
            nodeVersion: process.version,
          },
          securityTelemetry: {
            activeSessions: m.active_sessions,
            lockedAccounts: m.locked_accounts,
            failedLogins24h: m.failed_logins_24h,
            securityDenials24h: m.security_denials_24h,
            activeMlModels: m.active_ml_models,
          },
          recentAuditEvents: recentAudits.rows,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/audit-logs',
    requirePlatformAudit,
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.db.withRlsTransaction(
          { tenantId: null, role: ROLES.SUPER_ADMIN },
          async (tx) => {
            return tx.query(
              `SELECT id, tenant_id, actor_user_id, actor_role, action,
                      entity_type, entity_id, outcome, metadata, ip_address, created_at
               FROM audit_logs
               ORDER BY created_at DESC
               LIMIT 100`
            );
          }
        );
        res.status(200).json({ auditLogs: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
