import type { Request, Response, NextFunction } from 'express';
import type { AppConfig } from '../config/env.js';
import type { Database } from '../db/database.js';
import { verifyAccessToken } from '../security/jwt.js';
import { hasPermission, type Permission, type Role } from '../security/rbac.js';
import type { AuditService } from '../modules/audit/audit.service.js';

export interface AuthContext {
  userId: string;
  tenantId: string | null;
  membershipId: string | null;
  dealerId: string | null;
  role: Role;
  permissions: Permission[];
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthContext;
    }
  }
}

export function createRequireAuth(
  db: Database,
  config: AppConfig,
  audit: AuditService
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.headers.authorization;
      if (!header || !header.startsWith('Bearer ')) {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Authentication token is required.',
        });
        return;
      }

      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Authentication token is required.',
        });
        return;
      }

      const payload = verifyAccessToken(token, config);

      // Verify user exists, is active, and token_version matches (instant revocation)
      const userRes = await db.query<{
        id: string;
        status: string;
        token_version: number;
        is_super_admin: boolean;
      }>(
        'SELECT id, status, token_version, is_super_admin FROM users WHERE id = $1',
        [payload.sub]
      );
      const user = userRes.rows[0];
      if (!user || user.status !== 'active' || user.token_version !== payload.ver) {
        res.status(401).json({
          error: 'TOKEN_REVOKED',
          message: 'Session is invalid or has been revoked.',
        });
        return;
      }

      if (payload.role === 'SUPER_ADMIN') {
        if (!user.is_super_admin) {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Insufficient privileges.',
          });
          return;
        }
      } else {
        if (!payload.tid || !payload.mid) {
          res.status(401).json({
            error: 'INVALID_TENANT_SESSION',
            message: 'Tenant context is missing from token.',
          });
          return;
        }

        const membershipRes = await db.query<{
          status: string;
          role: string;
          dealer_id: string | null;
          tenant_status: string;
        }>(
          `SELECT m.status, m.role, m.dealer_id, t.status AS tenant_status
           FROM tenant_memberships m
           JOIN tenants t ON t.id = m.tenant_id
           WHERE m.id = $1 AND m.user_id = $2 AND m.tenant_id = $3`,
          [payload.mid, payload.sub, payload.tid]
        );

        const membership = membershipRes.rows[0];
        if (
          !membership ||
          membership.status !== 'active' ||
          membership.tenant_status !== 'active' ||
          membership.role !== payload.role
        ) {
          await audit.log({
            tenantId: payload.tid,
            actorUserId: payload.sub,
            actorRole: payload.role,
            action: 'AUTH_INACTIVE_MEMBERSHIP',
            entityType: 'tenant_membership',
            entityId: payload.mid,
            outcome: 'DENIED',
            ipAddress: req.ip,
            userAgent: req.headers['user-agent'] ?? null,
            requestId: req.requestId ?? null,
          });
          res.status(403).json({
            error: 'MEMBERSHIP_INACTIVE',
            message: 'Tenant membership or distributor account is inactive.',
          });
          return;
        }
      }

      req.auth = Object.freeze({
        userId: payload.sub,
        tenantId: payload.tid,
        membershipId: payload.mid,
        dealerId: payload.did,
        role: payload.role,
        permissions: payload.perms,
        tokenVersion: payload.ver,
      });

      next();
    } catch {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Invalid or expired authentication token.',
      });
    }
  };
}

/**
 * Enforces that the request operates within a verified tenant boundary.
 * Rejects any attempt to spoof a different tenant via headers, query, or body.
 */
export function createRequireTenantScope(audit: AuditService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const auth = req.auth;
    if (!auth || !auth.tenantId) {
      res.status(403).json({
        error: 'TENANT_CONTEXT_REQUIRED',
        message: 'A distributor tenant context is required for this resource.',
      });
      return;
    }

    const candidateTenantIds = [
      req.headers['x-tenant-id'],
      req.query?.tenantId,
      req.query?.tenant_id,
      (req.body as Record<string, unknown> | undefined)?.tenantId,
      (req.body as Record<string, unknown> | undefined)?.tenant_id,
      req.params?.tenantId,
    ].filter((v): v is string => typeof v === 'string' && v.length > 0);

    for (const supplied of candidateTenantIds) {
      if (supplied !== auth.tenantId) {
        await audit.log({
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          actorRole: auth.role,
          action: 'SECURITY_CROSS_TENANT_SPOOF_ATTEMPT',
          entityType: 'tenant',
          entityId: supplied,
          outcome: 'DENIED',
          metadata: {
            path: req.originalUrl,
            method: req.method,
            suppliedTenantId: supplied,
          },
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'] ?? null,
          requestId: req.requestId ?? null,
        });

        res.status(403).json({
          error: 'CROSS_TENANT_ACCESS_DENIED',
          message: 'Access to another distributor tenant is strictly prohibited.',
        });
        return;
      }
    }

    next();
  };
}

export function createRequirePermission(
  permission: Permission,
  audit: AuditService
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
      return;
    }

    if (!hasPermission(auth.permissions, permission)) {
      await audit.log({
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'AUTHZ_PERMISSION_DENIED',
        entityType: 'permission',
        entityId: permission,
        outcome: 'DENIED',
        metadata: { path: req.originalUrl, method: req.method },
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        requestId: req.requestId ?? null,
      });

      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'You do not have permission to perform this action.',
      });
      return;
    }

    next();
  };
}

export function createRequireRoles(allowedRoles: Role[], audit: AuditService) {
  const roleSet = new Set<Role>(allowedRoles);
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
      return;
    }

    if (!roleSet.has(auth.role)) {
      await audit.log({
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        actorRole: auth.role,
        action: 'AUTHZ_ROLE_DENIED',
        entityType: 'role',
        entityId: allowedRoles.join(','),
        outcome: 'DENIED',
        metadata: { path: req.originalUrl, method: req.method },
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] ?? null,
        requestId: req.requestId ?? null,
      });

      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Your role is not authorized to access this resource.',
      });
      return;
    }

    next();
  };
}
