import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import {
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  requireCsrfProtection,
  setAuthCookies,
} from '../../middleware/csrf.js';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireTenantScope,
} from '../../middleware/auth.middleware.js';
import { createAuthRateLimiter } from '../../middleware/security-headers.js';
import { validateBody } from '../../middleware/validate.js';
import { PERMISSIONS } from '../../security/rbac.js';
import type { AuditService } from '../audit/audit.service.js';
import { AuthError, type AuthService } from './auth.service.js';

const registerSchema = z
  .object({
    tenantSlug: z.string().min(2).max(80),
    fullName: z.string().min(2).max(150),
    businessName: z.string().min(2).max(180),
    email: z.string().email().max(255),
    phone: z.string().min(7).max(30),
    password: z.string().min(12).max(128),
    gstin: z.string().max(20).optional(),
  })
  .strict(); // Rejects unknown fields like `role: "SUPER_ADMIN"` (anti-mass-assignment)

const loginSchema = z
  .object({
    email: z.string().email().max(255),
    password: z.string().min(1).max(128),
    tenantSlug: z.string().min(2).max(80).optional(),
    totpCode: z.string().regex(/^\d{6}$/).optional(),
  })
  .strict();

const mfaCodeSchema = z
  .object({
    totpCode: z.string().regex(/^\d{6}$/, 'Authenticator code must be 6 digits'),
  })
  .strict();

const passwordResetRequestSchema = z
  .object({
    email: z.string().email().max(255),
  })
  .strict();

const passwordResetConfirmSchema = z
  .object({
    token: z.string().min(20).max(256),
    newPassword: z.string().min(12).max(128),
  })
  .strict();

const createInvitationSchema = z
  .object({
    email: z.string().email().max(255),
    role: z.enum(['DISTRIBUTOR_STAFF', 'DEALER']),
    dealerId: z.string().uuid().optional(),
    permissions: z.array(z.string()).max(25).optional(),
  })
  .strict();

const acceptInvitationSchema = z
  .object({
    token: z.string().min(20).max(256),
    fullName: z.string().min(2).max(150),
    phone: z.string().min(7).max(30),
    password: z.string().min(12).max(128),
  })
  .strict();

function getMeta(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.headers['user-agent'] ?? null,
    requestId: req.requestId ?? null,
  };
}

export function createAuthRouter(deps: {
  db: Database;
  config: AppConfig;
  authService: AuthService;
  audit: AuditService;
}): Router {
  const router = Router();
  const authRateLimiter = createAuthRateLimiter(deps.config);
  const csrfProtect = requireCsrfProtection(deps.config);
  const requireAuth = createRequireAuth(deps.db, deps.config, deps.audit);
  const requireTenantScope = createRequireTenantScope(deps.audit);
  const requireInvitePerm = createRequirePermission(
    PERMISSIONS.INVITATIONS_CREATE,
    deps.audit
  );

  // Public dealer self-registration (strictly DEALER role only, pending approval)
  router.post(
    '/register',
    authRateLimiter,
    validateBody(registerSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.registerDealer(req.body, getMeta(req));
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Login -> short-lived access JWT + HttpOnly rotating refresh cookie + CSRF cookie
  router.post(
    '/login',
    authRateLimiter,
    validateBody(loginSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.login(req.body, getMeta(req));
        const csrfToken = setAuthCookies(res, result.refreshToken, deps.config);
        res.status(200).json({
          accessToken: result.accessToken,
          expiresIn: result.expiresIn,
          csrfToken,
          user: result.user,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Refresh access token (requires HttpOnly refresh_token cookie + double-submit X-CSRF-Token)
  router.post(
    '/refresh',
    csrfProtect,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
        if (typeof rawToken !== 'string' || rawToken.length < 20) {
          throw new AuthError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token cookie missing.');
        }

        const rotated = await deps.authService.rotateRefreshToken(rawToken, getMeta(req));
        const csrfToken = setAuthCookies(res, rotated.refreshToken, deps.config);
        res.status(200).json({
          accessToken: rotated.accessToken,
          expiresIn: rotated.expiresIn,
          csrfToken,
        });
      } catch (err) {
        if (err instanceof AuthError && err.statusCode === 401) {
          clearAuthCookies(res, deps.config);
        }
        next(err);
      }
    }
  );

  // Logout current session
  router.post(
    '/logout',
    csrfProtect,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
        await deps.authService.logout(
          typeof rawToken === 'string' ? rawToken : undefined,
          req.auth?.userId ?? null,
          req.auth?.tenantId ?? null,
          false,
          getMeta(req)
        );
        clearAuthCookies(res, deps.config);
        res.status(200).json({ message: 'Logged out successfully.' });
      } catch (err) {
        next(err);
      }
    }
  );

  // Logout all devices (revokes all refresh tokens & increments token_version)
  router.post(
    '/logout-all',
    requireAuth,
    csrfProtect,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
        await deps.authService.logout(
          typeof rawToken === 'string' ? rawToken : undefined,
          req.auth!.userId,
          req.auth!.tenantId,
          true,
          getMeta(req)
        );
        clearAuthCookies(res, deps.config);
        res.status(200).json({ message: 'All active sessions revoked.' });
      } catch (err) {
        next(err);
      }
    }
  );

  // Current user identity
  router.get('/me', requireAuth, (req: Request, res: Response) => {
    res.status(200).json({ auth: req.auth });
  });

  // Password reset request (generic response to prevent user enumeration)
  router.post(
    '/password-reset/request',
    authRateLimiter,
    validateBody(passwordResetRequestSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await deps.authService.requestPasswordReset(req.body.email, getMeta(req));
        res.status(200).json({
          message:
            'If an account exists for that email, a password reset link has been dispatched.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Password reset confirm
  router.post(
    '/password-reset/confirm',
    authRateLimiter,
    validateBody(passwordResetConfirmSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await deps.authService.confirmPasswordReset(req.body, getMeta(req));
        clearAuthCookies(res, deps.config);
        res.status(200).json({
          message: 'Password updated successfully. All prior sessions have been revoked.',
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Create Staff or Dealer invitation (Distributor only, tenant-scoped)
  router.post(
    '/invitations',
    requireAuth,
    requireTenantScope,
    requireInvitePerm,
    validateBody(createInvitationSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.createInvitation(
          {
            tenantId: req.auth!.tenantId!,
            invitedBy: req.auth!.userId,
            inviterRole: req.auth!.role,
            ...req.body,
          },
          getMeta(req)
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Accept invitation
  router.post(
    '/invitations/accept',
    authRateLimiter,
    validateBody(acceptInvitationSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.acceptInvitation(req.body, getMeta(req));
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // TOTP MFA Setup / Enable / Disable
  router.post(
    '/mfa/setup',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.setupMfa(req.auth!.userId, getMeta(req));
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/mfa/enable',
    requireAuth,
    validateBody(mfaCodeSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.enableMfa(
          req.auth!.userId,
          req.body.totpCode,
          getMeta(req)
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/mfa/disable',
    requireAuth,
    validateBody(mfaCodeSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.authService.disableMfa(
          req.auth!.userId,
          req.body.totpCode,
          getMeta(req)
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
