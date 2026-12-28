import crypto from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline';
import readXlsxFile from 'read-excel-file/node';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import type { Role } from '../../security/rbac.js';
import { sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';
import { InventoryError } from '../inventory/inventory.service.js';
import {
  suggestColumnMapping,
  validateAndNormalizeTallyRow,
  type NormalizedTallyRow,
  type TallyColumnMap,
} from './tally-normalizer.js';

export interface TallyActor {
  tenantId: string;
  userId: string;
  role: Role;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function validateFileMagicBytes(filePath: string, format: 'CSV' | 'XLSX'): Promise<void> {
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(512);
    const { bytesRead } = await fd.read(buf, 0, 512, 0);
    if (bytesRead === 0) {
      throw new InventoryError(400, 'EMPTY_FILE', 'Uploaded file is empty.');
    }
    const slice = buf.subarray(0, bytesRead);
    if (format === 'XLSX') {
      // XLSX is a ZIP archive starting with PK\x03\x04
      if (!(slice[0] === 0x50 && slice[1] === 0x4b && slice[2] === 0x03 && slice[3] === 0x04)) {
        throw new InventoryError(
          400,
          'INVALID_FILE_SIGNATURE',
          'File does not have a valid Excel (.xlsx) signature.'
        );
      }
    } else {
      const isElf = slice[0] === 0x7f && slice[1] === 0x45 && slice[2] === 0x4c && slice[3] === 0x46;
      const isZip = slice[0] === 0x50 && slice[1] === 0x4b && slice[2] === 0x03 && slice[3] === 0x04;
      if (slice.includes(0x00) || isElf || isZip) {
        throw new InventoryError(
          400,
          'INVALID_CSV_FILE',
          'Binary content detected in CSV upload.'
        );
      }
    }
  } finally {
    await fd.close();
  }
}

/**
 * Streaming row iterator for CSV and XLSX files — never loads entire large files into RAM!
 */
async function* streamFileRows(
  filePath: string,
  format: 'CSV' | 'XLSX'
): AsyncGenerator<{ rowNumber: number; values: Record<string, unknown> }> {
  if (format === 'CSV') {
    const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let headers: string[] | null = null;
    let lineNo = 0;

    for await (const rawLine of rl) {
      lineNo++;
      const line = rawLine.trim();
      if (!line) continue;

      if (!headers) {
        headers = parseCsvLine(line.replace(/^\uFEFF/, ''));
        continue;
      }

      const cells = parseCsvLine(line);
      const record: Record<string, unknown> = {};
      for (let i = 0; i < headers.length; i++) {
        record[headers[i]!] = cells[i] ?? '';
      }
      yield { rowNumber: lineNo, values: record };
    }
    return;
  }

  // Safe XLSX reader via read-excel-file/node (replaces exceljs to eliminate unzipper Zip Slip CVE)
  const parsedSheets = (await readXlsxFile(filePath)) as unknown;
  const rawRows: unknown[][] =
    Array.isArray(parsedSheets) &&
    parsedSheets.length > 0 &&
    parsedSheets[0] &&
    typeof parsedSheets[0] === 'object' &&
    'data' in parsedSheets[0] &&
    Array.isArray((parsedSheets[0] as { data: unknown }).data)
      ? ((parsedSheets[0] as { data: unknown[][] }).data)
      : (parsedSheets as unknown[][]);
  let headers: string[] | null = null;

  for (let idx = 0; idx < rawRows.length; idx++) {
    const rowNo = idx + 1;
    const cells = rawRows[idx];
    if (
      !Array.isArray(cells) ||
      cells.every((c) => c === null || c === undefined || String(c).trim() === '')
    ) {
      continue;
    }

    if (!headers) {
      headers = cells.map((c, colIdx) =>
        c !== null && c !== undefined && String(c).trim()
          ? String(c).trim()
          : `Column_${colIdx + 1}`
      );
      continue;
    }

    const record: Record<string, unknown> = {};
    for (let i = 0; i < headers.length; i++) {
      record[headers[i]!] = cells[i] ?? '';
    }
    yield { rowNumber: rowNo, values: record };
  }
}

async function inspectHeadersAndPreview(
  filePath: string,
  format: 'CSV' | 'XLSX'
): Promise<{ headers: string[]; preview: Array<Record<string, unknown>> }> {
  const preview: Array<Record<string, unknown>> = [];
  let headers: string[] = [];

  for await (const row of streamFileRows(filePath, format)) {
    if (headers.length === 0) {
      headers = Object.keys(row.values);
    }
    preview.push(row.values);
    if (preview.length >= 5) break;
  }

  return { headers, preview };
}

export class TallyImportService {
  constructor(
    private readonly db: Database,
    private readonly config: AppConfig,
    private readonly audit: AuditService
  ) {}

  async registerAndInspectUpload(
    actor: TallyActor,
    file: { originalname: string; path: string; size: number }
  ) {
    const ext = file.originalname.toLowerCase().endsWith('.xlsx')
      ? 'XLSX'
      : file.originalname.toLowerCase().endsWith('.csv')
        ? 'CSV'
        : null;

    if (!ext) {
      throw new InventoryError(
        400,
        'UNSUPPORTED_FILE_TYPE',
        'Only Tally CSV (.csv) and Excel (.xlsx) files are supported.'
      );
    }

    await validateFileMagicBytes(file.path, ext);
    const sha256 = await computeFileSha256(file.path);
    const { headers, preview } = await inspectHeadersAndPreview(file.path, ext);

    if (headers.length === 0) {
      throw new InventoryError(
        400,
        'NO_COLUMNS_DETECTED',
        'Could not detect any columns or data rows in the uploaded file.'
      );
    }

    const suggestedMapping = suggestColumnMapping(headers);

    const upload = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `INSERT INTO tally_uploads (
             tenant_id, file_name, import_type, s3_key, storage_path,
             file_format, file_size_bytes, file_sha256, detected_columns,
             status, uploaded_by
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9::jsonb,
             'UPLOADED', $10
           ) RETURNING *`,
          [
            actor.tenantId,
            sanitizeString(file.originalname),
            ext === 'XLSX' ? 'TALLY_SALES_XLSX' : 'TALLY_SALES_CSV',
            `tenants/${actor.tenantId}/tally/${sha256.slice(0, 12)}-${sanitizeString(file.originalname)}`,
            file.path,
            ext,
            file.size,
            sha256,
            JSON.stringify(headers),
            actor.userId,
          ]
        );

        await this.audit.log(
          {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            actorRole: actor.role,
            action: 'TALLY_FILE_UPLOADED',
            entityType: 'tally_upload',
            entityId: String(res.rows[0]!.id),
            outcome: 'SUCCESS',
            metadata: { fileName: file.originalname, format: ext, sizeBytes: file.size, sha256 },
          },
          tx
        );

        return res.rows[0]!;
      }
    );

    return {
      upload,
      detectedColumns: headers,
      previewRows: preview,
      suggestedMapping,
    };
  }

  async startMappedImport(
    actor: TallyActor,
    uploadId: string,
    columnMapping: TallyColumnMap,
    saveTemplateName?: string
  ) {
    const upload = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<{
          id: string;
          storage_path: string | null;
          file_format: 'CSV' | 'XLSX';
          status: string;
        }>(
          'SELECT id, storage_path, file_format, status FROM tally_uploads WHERE id = $1 AND tenant_id = $2',
          [uploadId, actor.tenantId]
        );
        const row = res.rows[0];
        if (!row) {
          throw new InventoryError(404, 'UPLOAD_NOT_FOUND', 'Tally upload not found.');
        }
        if (!row.storage_path || !fs.existsSync(row.storage_path)) {
          throw new InventoryError(410, 'FILE_EXPIRED', 'Uploaded source file is no longer available.');
        }

        if (saveTemplateName && saveTemplateName.trim()) {
          await tx.query(
            `INSERT INTO tally_column_mappings (tenant_id, template_name, file_format, column_map, created_by)
             VALUES ($1, $2, $3, $4::jsonb, $5)
             ON CONFLICT (tenant_id, template_name) DO UPDATE
             SET column_map = EXCLUDED.column_map, updated_at = NOW()`,
            [
              actor.tenantId,
              sanitizeString(saveTemplateName),
              row.file_format,
              JSON.stringify(columnMapping),
              actor.userId,
            ]
          );
        }

        await tx.query(
          `UPDATE tally_uploads
           SET column_mapping = $1::jsonb, status = 'QUEUED',
               processed_rows = 0, imported_rows = 0, duplicate_rows = 0, failed_rows = 0,
               error_summary = NULL
           WHERE id = $2`,
          [JSON.stringify(columnMapping), uploadId]
        );

        await tx.query(
          'DELETE FROM tally_import_errors WHERE tally_upload_id = $1 AND tenant_id = $2',
          [uploadId, actor.tenantId]
        );

        return row;
      }
    );

    // Async background batch execution (does not block HTTP request thread)
    setImmediate(() => {
      this.processTallyFileInBatches(
        actor,
        upload.id,
        upload.storage_path!,
        upload.file_format,
        columnMapping
      ).catch(() => {
        // Handled inside processTallyFileInBatches
      });
    });

    return { uploadId: upload.id, status: 'QUEUED' };
  }

  async retryImport(actor: TallyActor, uploadId: string) {
    const existing = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<{
          id: string;
          column_mapping: TallyColumnMap | null;
        }>(
          `UPDATE tally_uploads
           SET retry_count = retry_count + 1
           WHERE id = $1 AND tenant_id = $2
           RETURNING id, column_mapping`,
          [uploadId, actor.tenantId]
        );
        return res.rows[0] ?? null;
      }
    );

    if (!existing) {
      throw new InventoryError(404, 'UPLOAD_NOT_FOUND', 'Tally upload not found.');
    }
    if (!existing.column_mapping) {
      throw new InventoryError(400, 'MAPPING_REQUIRED', 'Column mapping must be set before retry.');
    }

    return this.startMappedImport(actor, uploadId, existing.column_mapping);
  }

  private async processTallyFileInBatches(
    actor: TallyActor,
    uploadId: string,
    filePath: string,
    format: 'CSV' | 'XLSX',
    mapping: TallyColumnMap
  ): Promise<void> {
    const BATCH_SIZE = 200;
    let processed = 0;
    let imported = 0;
    let duplicates = 0;
    let failed = 0;

    try {
      await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          await tx.query(
            `UPDATE tally_uploads SET status = 'PROCESSING', started_at = NOW() WHERE id = $1`,
            [uploadId]
          );
        }
      );

      let batch: Array<{ rowNumber: number; values: Record<string, unknown> }> = [];

      const flushBatch = async (
        items: Array<{ rowNumber: number; values: Record<string, unknown> }>
      ) => {
        if (items.length === 0) return;

        await this.db.withRlsTransaction(
          { tenantId: actor.tenantId, role: actor.role },
          async (tx) => {
            for (const item of items) {
              processed++;
              const normalized = validateAndNormalizeTallyRow(
                actor.tenantId,
                item.values,
                mapping
              );

              if (!normalized.ok) {
                failed++;
                await tx.query(
                  `INSERT INTO tally_import_errors (
                     tenant_id, tally_upload_id, row_number, field_name, raw_value, error_message
                   ) VALUES ($1, $2, $3, $4, $5, $6)`,
                  [
                    actor.tenantId,
                    uploadId,
                    item.rowNumber,
                    normalized.field,
                    normalized.rawValue.slice(0, 200),
                    normalized.error,
                  ]
                );
                continue;
              }

              const r: NormalizedTallyRow = normalized.data;

              // Link to existing product by SKU if present
              const prodRes = await tx.query<{ id: string }>(
                'SELECT id FROM products WHERE tenant_id = $1 AND LOWER(sku) = LOWER($2) LIMIT 1',
                [actor.tenantId, r.productSku]
              );
              const productId = prodRes.rows[0]?.id ?? null;

              // Link to existing dealer by dealer_code or business_name if present
              let dealerId: string | null = null;
              if (r.dealerRef) {
                const dRes = await tx.query<{ id: string }>(
                  `SELECT id FROM dealers
                   WHERE tenant_id = $1
                     AND (LOWER(dealer_code) = LOWER($2) OR LOWER(business_name) = LOWER($2))
                   LIMIT 1`,
                  [actor.tenantId, r.dealerRef]
                );
                dealerId = dRes.rows[0]?.id ?? null;
              }

              // Insert with ON CONFLICT DO NOTHING on (tenant_id, dedup_hash) to prevent duplicates!
              const ins = await tx.query<{ id: string }>(
                `INSERT INTO tally_sales_records (
                   tenant_id, tally_upload_id, source_row_number, dedup_hash,
                   product_id, product_sku, product_name, transaction_date,
                   quantity_sold, selling_price, net_amount, region, dealer_id, dealer_ref
                 ) VALUES (
                   $1, $2, $3, $4,
                   $5, $6, $7, $8,
                   $9, $10, $11, $12, $13, $14
                 )
                 ON CONFLICT (tenant_id, dedup_hash) DO NOTHING
                 RETURNING id`,
                [
                  actor.tenantId,
                  uploadId,
                  item.rowNumber,
                  r.dedupHash,
                  productId,
                  r.productSku,
                  r.productName,
                  r.transactionDate,
                  r.quantitySold,
                  r.sellingPrice,
                  r.netAmount,
                  r.region,
                  dealerId,
                  r.dealerRef,
                ]
              );

              if (ins.rows.length === 0) {
                duplicates++;
              } else {
                imported++;
                // Also sync into sales_records when both product & dealer exist so Analytics updates automatically
                if (productId && dealerId) {
                  await tx.query(
                    `INSERT INTO sales_records (tenant_id, sale_date, product_id, dealer_id, units_sold, net_revenue)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [
                      actor.tenantId,
                      r.transactionDate,
                      productId,
                      dealerId,
                      r.quantitySold,
                      r.netAmount,
                    ]
                  );
                }
              }
            }

            await tx.query(
              `UPDATE tally_uploads
               SET total_rows = $1, processed_rows = $1, imported_rows = $2,
                   duplicate_rows = $3, failed_rows = $4
               WHERE id = $5`,
              [processed, imported, duplicates, failed, uploadId]
            );
          }
        );
      };

      for await (const row of streamFileRows(filePath, format)) {
        batch.push(row);
        if (batch.length >= BATCH_SIZE) {
          await flushBatch(batch);
          batch = [];
        }
      }
      await flushBatch(batch);

      const finalStatus = failed > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
      await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          await tx.query(
            `UPDATE tally_uploads
             SET status = $1, total_rows = $2, processed_rows = $2,
                 imported_rows = $3, duplicate_rows = $4, failed_rows = $5,
                 completed_at = NOW()
             WHERE id = $6`,
            [finalStatus, processed, imported, duplicates, failed, uploadId]
          );

          await this.audit.log(
            {
              tenantId: actor.tenantId,
              actorUserId: actor.userId,
              actorRole: actor.role,
              action: 'TALLY_IMPORT_COMPLETED',
              entityType: 'tally_upload',
              entityId: uploadId,
              outcome: 'SUCCESS',
              metadata: { processed, imported, duplicates, failed, finalStatus },
            },
            tx
          );
        }
      );

      // Automatically trigger initial ML model training/refresh if ML service is configured
      if (imported > 0 && this.config.ML_SERVICE_URL && this.config.ML_INTERNAL_API_SECRET) {
        await this.triggerMlTrainingForTenant(actor).catch(() => {
          // Non-fatal: monthly scheduler or manual trigger can re-run ML training
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected import error';
      await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          await tx.query(
            `UPDATE tally_uploads SET status = 'FAILED', error_summary = $1, completed_at = NOW() WHERE id = $2`,
            [msg.slice(0, 500), uploadId]
          );
        }
      );
    }
  }

  /**
   * Sends THIS distributor's isolated historical dataset to the separate Python FastAPI ML Service
   * over an authenticated internal API call and persists the returned model metrics & forecasts.
   */
  async triggerMlTrainingForTenant(actor: TallyActor) {
    if (!this.config.ML_SERVICE_URL || !this.config.ML_INTERNAL_API_SECRET) {
      throw new InventoryError(
        503,
        'ML_SERVICE_NOT_CONFIGURED',
        'ML forecasting service URL/secret is not configured.'
      );
    }

    const dataset = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const salesRes = await tx.query<{
          product_sku: string;
          product_name: string;
          transaction_date: string;
          quantity_sold: string;
          selling_price: string;
          region: string | null;
          dealer_ref: string | null;
          available_stock: string;
        }>(
          `SELECT t.product_sku, t.product_name, t.transaction_date::text,
                  t.quantity_sold::text, t.selling_price::text, t.region, t.dealer_ref,
                  COALESCE((
                    SELECT SUM(GREATEST(0, i.on_hand_qty - i.reserved_qty - i.damaged_qty))
                    FROM inventory_items i
                    WHERE i.tenant_id = t.tenant_id AND i.product_id = t.product_id
                  ), 0)::text AS available_stock
           FROM tally_sales_records t
           WHERE t.tenant_id = $1
           ORDER BY t.transaction_date ASC`,
          [actor.tenantId]
        );
        return salesRes.rows.map((r) => ({
          product_id: r.product_sku,
          product_name: r.product_name,
          transaction_date: r.transaction_date.slice(0, 10),
          quantity_sold: Number(r.quantity_sold),
          selling_price: Number(r.selling_price),
          region: r.region ?? 'DEFAULT',
          dealer_id: r.dealer_ref ?? 'UNKNOWN',
          available_stock: Number(r.available_stock),
        }));
      }
    );

    const res = await fetch(
      `${this.config.ML_SERVICE_URL}/internal/v1/tenants/${actor.tenantId}/train`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Token': this.config.ML_INTERNAL_API_SECRET,
        },
        body: JSON.stringify({ records: dataset }),
      }
    );

    if (!res.ok) {
      throw new InventoryError(
        502,
        'ML_SERVICE_ERROR',
        `ML service returned HTTP ${res.status}`
      );
    }

    const mlResult = (await res.json()) as {
      status: string;
      warning?: string;
      model_version?: string;
      algorithm?: string;
      artifact_path?: string;
      metrics?: { mae: number; rmse: number; wape: number; baseline_wape: number };
      training_months?: number;
      promoted?: boolean;
      forecasts?: Array<{
        product_id: string;
        forecast_period_start: string;
        expected_qty: number;
        confidence_lower: number;
        confidence_upper: number;
        uncertainty_pct: number;
        demand_trend: string;
        suggested_reorder_qty: number;
        low_stock_warning: boolean;
      }>;
    };

    if (mlResult.status === 'INSUFFICIENT_DATA') {
      return mlResult;
    }

    // Persist trained model metadata & product forecasts in this distributor's RLS-protected tables
    await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        if (mlResult.promoted) {
          await tx.query(
            `UPDATE ml_models SET status = 'ARCHIVED'
             WHERE tenant_id = $1 AND status = 'ACTIVE'`,
            [actor.tenantId]
          );
        }

        const modelRes = await tx.query<{ id: string }>(
          `INSERT INTO ml_models (
             tenant_id, model_version, algorithm, artifact_s3_key, status,
             metrics, mae, rmse, wape, baseline_wape, training_months, promoted_at
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6::jsonb, $7, $8, $9, $10, $11, $12
           ) RETURNING id`,
          [
            actor.tenantId,
            mlResult.model_version ?? `v-${Date.now()}`,
            mlResult.algorithm ?? 'XGBOOST_DEMAND_V1',
            mlResult.artifact_path ?? `tenants/${actor.tenantId}/ml-models/`,
            mlResult.promoted ? 'ACTIVE' : 'ARCHIVED',
            JSON.stringify(mlResult.metrics ?? {}),
            mlResult.metrics?.mae ?? null,
            mlResult.metrics?.rmse ?? null,
            mlResult.metrics?.wape ?? null,
            mlResult.metrics?.baseline_wape ?? null,
            mlResult.training_months ?? null,
            mlResult.promoted ? new Date() : null,
          ]
        );
        const modelId = modelRes.rows[0]!.id;

        if (mlResult.promoted && Array.isArray(mlResult.forecasts)) {
          for (const f of mlResult.forecasts) {
            const pRes = await tx.query<{ id: string }>(
              'SELECT id FROM products WHERE tenant_id = $1 AND LOWER(sku) = LOWER($2) LIMIT 1',
              [actor.tenantId, f.product_id]
            );
            const productId = pRes.rows[0]?.id;
            if (!productId) continue;

            await tx.query(
              `INSERT INTO forecasts (
                 tenant_id, model_id, product_id, product_sku, forecast_period_start,
                 horizon_days, predicted_qty, p10_qty, p90_qty,
                 demand_trend, uncertainty_pct, suggested_reorder_qty, low_stock_warning
               ) VALUES ($1, $2, $3, $4, $5, 30, $6, $7, $8, $9, $10, $11, $12)`,
              [
                actor.tenantId,
                modelId,
                productId,
                f.product_id,
                f.forecast_period_start,
                f.expected_qty,
                f.confidence_lower,
                f.confidence_upper,
                f.demand_trend,
                f.uncertainty_pct,
                f.suggested_reorder_qty,
                f.low_stock_warning,
              ]
            );
          }
        }
      }
    );

    return mlResult;
  }
}
