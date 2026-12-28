import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import type { AppConfig } from '../config/env.js';
import { RedisRateLimitStore } from '../infra/rate-limit/redis-store.js';

export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const existing = req.headers['x-request-id'];
  const requestId =
    typeof existing === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(existing)
      ? existing
      : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

export function httpsEnforcementMiddleware(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (config.NODE_ENV !== 'production') {
      next();
      return;
    }
    const forwardedProto = req.headers['x-forwarded-proto'];
    const isHttps =
      req.secure ||
      forwardedProto === 'https' ||
      (Array.isArray(forwardedProto) && forwardedProto[0] === 'https');

    if (!isHttps) {
      res.status(403).json({
        error: 'HTTPS_REQUIRED',
        message: 'All API requests in production must use HTTPS.',
      });
      return;
    }
    next();
  };
}

export function createHelmetMiddleware(config: AppConfig) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'no-referrer' },
    hsts:
      config.NODE_ENV === 'production'
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
  });
}

export function createCorsMiddleware(config: AppConfig) {
  const allowed = new Set(config.CORS_ALLOWED_ORIGINS);
  return cors({
    origin(origin, callback) {
      // Allow non-browser / server-to-server requests with no Origin header
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowed.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin not allowed by CORS policy'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'X-CSRF-Token',
      'X-Request-Id',
      'Idempotency-Key',
    ],
    maxAge: 600,
  });
}

export function createAuthRateLimiter(config: AppConfig) {
  return rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: config.RATE_LIMIT_AUTH_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(config.REDIS_URL
      ? { store: new RedisRateLimitStore(config.REDIS_URL, 'rl:auth:') }
      : {}),
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  });
}

export function createApiRateLimiter(config: AppConfig) {
  return rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: config.RATE_LIMIT_API_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(config.REDIS_URL
      ? { store: new RedisRateLimitStore(config.REDIS_URL, 'rl:api:') }
      : {}),
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please slow down.',
    },
  });
}
