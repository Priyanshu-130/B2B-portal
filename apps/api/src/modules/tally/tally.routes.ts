import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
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
import type { TallyImportService } from './tally.service.js';

const uuidParamSchema = z.object({ id: z.string().uuid() });

const startImportSchema = z
  .object({
    columnMapping: z
      .object({
        sku: z.string().min(1).max(120).optional(),
        product_name: z.string().min(1).max(120),
        transaction_date: z.string().min(1).max(120),
        quantity_sold: z.string().min(1).max(120),
        selling_price: z.string().min(1).max(120),
        region: z.string().min(1).max(120).optional(),
        dealer_code: z.string().min(1).max(120).optional(),
      })
      .strict(),
    saveTemplateName: z.string().min(1).max(120).optional(),
  })
  .strict();

export function createTallyRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
  tallyService: TallyImportService;
}): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.db, deps.config, deps.audit);
  const requireTenantScope = createRequireTenantScope(deps.audit);
  const perm = (p: (typeof PERMISSIONS)[keyof typeof PERMISSIONS]) =>
    createRequirePermission(p, deps.audit);

  const uploadBaseDir =
    deps.config.TALLY_UPLOAD_DIR || path.join(os.tmpdir(), 'b2b-tally-uploads');
  fs.mkdirSync(uploadBaseDir, { recursive: true });

  // Disk-streamed multipart upload (NEVER loads large Excel/CSV files into Node RAM)
  const storage = multer.diskStorage({
    destination(req, _file, cb) {
      const tenantDir = path.join(uploadBaseDir, req.auth?.tenantId ?? 'unknown');
      fs.mkdirSync(tenantDir, { recursive: true });
      cb(null, tenantDir);
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname).toLowerCase() === '.xlsx' ? '.xlsx' : '.csv';
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  });

  const uploadMiddleware = multer({
    storage,
    limits: {
      fileSize: deps.config.TALLY_MAX_FILE_MB * 1024 * 1024,
      files: 1,
    },
  });

  router.use(requireAuth, requireTenantScope);

  function actor(req: Request) {
    return {
      tenantId: req.auth!.tenantId!,
      userId: req.auth!.userId,
      role: req.auth!.role,
    };
  }

  // Step 1–3: Upload file (CSV/XLSX), validate size/type/signature, detect columns & preview
  router.post(
    '/tally/uploads/inspect',
    perm(PERMISSIONS.TALLY_UPLOAD),
    uploadMiddleware.single('file'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'FILE_REQUIRED', message: 'Please upload a CSV or Excel (.xlsx) file.' });
          return;
        }
        const result = await deps.tallyService.registerAndInspectUpload(actor(req), {
          originalname: req.file.originalname,
          path: req.file.path,
          size: req.file.size,
        });
        res.status(201).json({ data: result });
      } catch (err) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          fs.promises.unlink(req.file.path).catch(() => undefined);
        }
        next(err);
      }
    }
  );

  // Step 4–8: Save column mapping & launch background batch import
  router.post(
    '/tally/uploads/:id/start',
    perm(PERMISSIONS.TALLY_UPLOAD),
    validateParams(uuidParamSchema),
    validateBody(startImportSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.tallyService.startMappedImport(
          actor(req),
          String(req.params.id),
          req.body.columnMapping,
          req.body.saveTemplateName
        );
        res.status(202).json({ data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Retry failed or partial import
  router.post(
    '/tally/uploads/:id/retry',
    perm(PERMISSIONS.TALLY_UPLOAD),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.tallyService.retryImport(actor(req), String(req.params.id));
        res.status(202).json({ data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Step 9: Import history (paginated, tenant-isolated)
  router.get(
    '/tally/uploads',
    perm(PERMISSIONS.TALLY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rows = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `SELECT id, file_name, file_format, file_size_bytes, status,
                      total_rows, processed_rows, imported_rows, duplicate_rows,
                      failed_rows, retry_count, error_summary, started_at, completed_at, created_at
               FROM tally_uploads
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

  // Single import job progress + row-level error report
  router.get(
    '/tally/uploads/:id',
    perm(PERMISSIONS.TALLY_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const jobRes = await tx.query(
              'SELECT * FROM tally_uploads WHERE id = $1 AND tenant_id = $2',
              [String(req.params.id), req.auth!.tenantId]
            );
            if (!jobRes.rows[0]) return null;
            const errRes = await tx.query(
              `SELECT row_number, field_name, raw_value, error_message
               FROM tally_import_errors
               WHERE tally_upload_id = $1 AND tenant_id = $2
               ORDER BY row_number ASC
               LIMIT 200`,
              [String(req.params.id), req.auth!.tenantId]
            );
            return { upload: jobRes.rows[0], errors: errRes.rows };
          }
        );

        if (!result) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Tally import job not found.' });
          return;
        }
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Reusable saved column mapping templates per distributor
  router.get(
    '/tally/mappings',
    perm(PERMISSIONS.TALLY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rows = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `SELECT id, template_name, file_format, column_map, updated_at
               FROM tally_column_mappings
               WHERE tenant_id = $1
               ORDER BY updated_at DESC`,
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

  // Normalized Tally historical sales records (tenant-isolated)
  router.get(
    '/tally/sales-records',
    perm(PERMISSIONS.TALLY_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rows = await deps.db.withRlsTransaction(
          { tenantId: req.auth!.tenantId!, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `SELECT id, tally_upload_id, source_row_number, product_sku, product_name,
                      transaction_date, quantity_sold, selling_price, net_amount, region, dealer_ref
               FROM tally_sales_records
               WHERE tenant_id = $1
               ORDER BY transaction_date DESC
               LIMIT 100`,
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

  // Trigger ML forecasting training for THIS distributor via authenticated ML service
  router.post(
    '/forecasts/train',
    perm(PERMISSIONS.ML_MODELS_MANAGE),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.tallyService.triggerMlTrainingForTenant(actor(req));
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
