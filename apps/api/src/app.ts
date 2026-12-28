import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import pino from 'pino';
import type { AppConfig } from './config/env.js';
import type { Database } from './db/database.js';
import {
  createApiRateLimiter,
  createCorsMiddleware,
  createHelmetMiddleware,
  httpsEnforcementMiddleware,
  requestIdMiddleware,
} from './middleware/security-headers.js';
import { AuditService } from './modules/audit/audit.service.js';
import {
  AuthError,
  AuthService,
  type EmailDispatcher,
} from './modules/auth/auth.service.js';
import { createEmailDispatcher } from './infra/email/email.dispatcher.js';
import {
  metricsMiddleware,
  renderPrometheusMetrics,
} from './infra/observability/metrics.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createPlatformRouter } from './modules/platform/platform.routes.js';
import { createTenantResourcesRouter } from './modules/resources/tenant-resources.routes.js';
import { createCacheClient } from './infra/cache/cache.client.js';
import { createJobQueue } from './infra/queue/job-queue.js';
import { OpenSearchProductClient } from './infra/search/opensearch.client.js';
import { CatalogService } from './modules/catalog/catalog.service.js';
import { createCatalogRouter } from './modules/catalog/catalog.routes.js';
import { InventoryError, InventoryService } from './modules/inventory/inventory.service.js';
import { createInventoryRouter } from './modules/inventory/inventory.routes.js';
import { OrderingBillingService } from './modules/billing/ordering-billing.service.js';
import { createOrderingBillingRouter } from './modules/billing/ordering-billing.routes.js';
import { TallyImportService } from './modules/tally/tally.service.js';
import { createTallyRouter } from './modules/tally/tally.routes.js';
import { AnalyticsRecommendationsService } from './modules/analytics/analytics-recommendations.service.js';
import { createAnalyticsRecommendationsRouter } from './modules/analytics/analytics-recommendations.routes.js';

export interface AppDependencies {
  db: Database;
  config: AppConfig;
  mailer?: EmailDispatcher;
}

export function createApp(deps: AppDependencies) {
  const logger = pino({
    level: deps.config.NODE_ENV === 'test' ? 'silent' : 'info',
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'refreshToken',
      'token',
    ],
  });

  const app = express();
  app.disable('x-powered-by');
  if (deps.config.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  // Core security & observability middleware
  app.use(requestIdMiddleware);
  app.use(metricsMiddleware);
  app.use(httpsEnforcementMiddleware(deps.config));
  app.use(createHelmetMiddleware(deps.config));
  app.use(createCorsMiddleware(deps.config));
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use('/api', createApiRateLimiter(deps.config));

  const audit = new AuditService(deps.db);
  const cache = createCacheClient(deps.config.REDIS_URL);
  const jobQueue = createJobQueue(deps.config.REDIS_URL);
  const searchClient = new OpenSearchProductClient({
    url: deps.config.OPENSEARCH_URL,
    index: deps.config.OPENSEARCH_INDEX,
    username: deps.config.OPENSEARCH_USERNAME,
    password: deps.config.OPENSEARCH_PASSWORD,
  });
  const catalogService = new CatalogService(deps.db, cache, searchClient, jobQueue);
  const inventoryService = new InventoryService(deps.db, audit);
  const billingService = new OrderingBillingService(deps.db, audit);
  const tallyService = new TallyImportService(deps.db, deps.config, audit, jobQueue);
  jobQueue.start();
  const analyticsService = new AnalyticsRecommendationsService(deps.db);
  const authService = new AuthService(
    deps.db,
    deps.config,
    audit,
    deps.mailer ?? createEmailDispatcher(deps.config)
  );

  // Health & Prometheus metrics probes (no sensitive internals)
  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/v1/metrics', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(200).send(renderPrometheusMetrics());
  });

  // Domain routers
  app.use(
    '/api/v1/auth',
    createAuthRouter({ db: deps.db, config: deps.config, authService, audit })
  );
  app.use(
    '/api/v1/platform',
    createPlatformRouter({ db: deps.db, config: deps.config, audit })
  );
  app.use(
    '/api/v1',
    createCatalogRouter({ db: deps.db, config: deps.config, audit, cache, catalogService })
  );
  app.use(
    '/api/v1',
    createOrderingBillingRouter({ db: deps.db, config: deps.config, audit, billingService })
  );
  app.use(
    '/api/v1',
    createTallyRouter({ db: deps.db, config: deps.config, audit, tallyService })
  );
  app.use(
    '/api/v1',
    createAnalyticsRecommendationsRouter({
      db: deps.db,
      config: deps.config,
      audit,
      service: analyticsService,
    })
  );
  app.use(
    '/api/v1',
    createInventoryRouter({ db: deps.db, config: deps.config, audit, inventoryService })
  );
  app.use(
    '/api/v1',
    createTenantResourcesRouter({ db: deps.db, config: deps.config, audit })
  );

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Endpoint not found.' });
  });

  // Centralized error handler (never leaks stack traces or raw DB errors)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
        requestId: req.requestId,
      });
      return;
    }

    if (err instanceof InventoryError) {
      res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
        details: err.details,
        requestId: req.requestId,
      });
      return;
    }

    if (err instanceof Error && err.message === 'Origin not allowed by CORS policy') {
      res.status(403).json({
        error: 'CORS_FORBIDDEN',
        message: 'Origin not allowed.',
        requestId: req.requestId,
      });
      return;
    }

    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr?.type === 'entity.too.large' || bodyErr?.status === 413) {
      res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the maximum allowed size.',
        requestId: req.requestId,
      });
      return;
    }
    if (bodyErr?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
        requestId: req.requestId,
      });
      return;
    }

    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      res.status(409).json({
        error: 'CONFLICT',
        message: 'A record with this unique identifier already exists.',
        requestId: req.requestId,
      });
      return;
    }
    if (pgErr?.code === '42501') {
      // PostgreSQL RLS / insufficient privilege violation
      res.status(403).json({
        error: 'RLS_POLICY_VIOLATION',
        message: 'Access denied by database security policy.',
        requestId: req.requestId,
      });
      return;
    }

    logger.error({ err, requestId: req.requestId }, 'Unhandled API error');
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
      requestId: req.requestId,
    });
  });

  return app;
}
