import type { Request, Response, NextFunction } from 'express';
import type { AppConfig } from '../config/env.js';
import { generateOpaqueToken, timingSafeEqualStrings } from '../security/crypto.js';

export const CSRF_COOKIE_NAME = 'csrf_token';
export const REFRESH_COOKIE_NAME = 'refresh_token';

export function setAuthCookies(
  res: Response,
  refreshToken: string,
  config: AppConfig
): string {
  const isProd = config.NODE_ENV === 'production';
  const csrfToken = generateOpaqueToken(32);

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: config.COOKIE_SAME_SITE,
    path: '/api/v1/auth',
    domain: config.COOKIE_DOMAIN || undefined,
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });

  // Double-submit CSRF cookie (readable by SPA JS to echo in X-CSRF-Token header)
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: config.COOKIE_SAME_SITE,
    path: '/',
    domain: config.COOKIE_DOMAIN || undefined,
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });

  return csrfToken;
}

export function clearAuthCookies(res: Response, config: AppConfig): void {
  const isProd = config.NODE_ENV === 'production';
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: config.COOKIE_SAME_SITE,
    path: '/api/v1/auth',
    domain: config.COOKIE_DOMAIN || undefined,
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: config.COOKIE_SAME_SITE,
    path: '/',
    domain: config.COOKIE_DOMAIN || undefined,
  });
}

/**
 * Enforces Double-Submit CSRF protection + Origin verification on
 * cookie-authenticated state-changing routes (/auth/refresh, /auth/logout).
 */
export function requireCsrfProtection(config: AppConfig) {
  const allowedOrigins = new Set(config.CORS_ALLOWED_ORIGINS);

  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      res.status(403).json({
        error: 'CSRF_ORIGIN_MISMATCH',
        message: 'Request origin is not permitted.',
      });
      return;
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    const headerToken = req.headers['x-csrf-token'];

    if (
      typeof cookieToken !== 'string' ||
      typeof headerToken !== 'string' ||
      cookieToken.length < 16 ||
      !timingSafeEqualStrings(cookieToken, headerToken)
    ) {
      res.status(403).json({
        error: 'CSRF_TOKEN_INVALID',
        message: 'Missing or invalid CSRF token.',
      });
      return;
    }

    next();
  };
}
