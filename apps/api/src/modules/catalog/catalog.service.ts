import type { Database } from '../../db/database.js';
import type { CacheClient } from '../../infra/cache/cache.client.js';
import { InMemoryJobQueue, type JobQueue } from '../../infra/queue/job-queue.js';
import type {
  OpenSearchProductClient,
  ProductSearchDocument,
} from '../../infra/search/opensearch.client.js';
import { emitProductOutboxEvent } from '../../infra/search/outbox-sync.js';
import type { Role } from '../../security/rbac.js';
import { sanitizeString } from '../../security/sanitize.js';
import {
  computeAvailable,
  recordStockMovement,
  syncLowStockAlert,
} from '../inventory/inventory.service.js';

export interface CatalogActor {
  tenantId: string;
  userId: string;
  role: Role;
  dealerId?: string | null;
}

export interface CreateProductInput {
  sku: string;
  barcode?: string;
  name: string;
  category: string;
  subcategory?: string;
  brand?: string;
  description?: string;
  specifications?: Record<string, string | number | boolean>;
  imageUrls?: string[];
  unitOfMeasure?: string;
  packSize?: number;
  packagingType?: string;
  minOrderQty?: number;
  basePrice: number;
  mrp?: number;
  costPrice?: number;
  gstRate?: number;
  hsnCode?: string;
  initialStock?: number;
  reorderThreshold?: number;
  warehouseCode?: string;
}

export interface UpdateProductInput {
  sku?: string;
  barcode?: string | null;
  name?: string;
  category?: string;
  subcategory?: string | null;
  brand?: string | null;
  description?: string | null;
  specifications?: Record<string, string | number | boolean>;
  imageUrls?: string[];
  unitOfMeasure?: string;
  packSize?: number;
  packagingType?: string;
  minOrderQty?: number;
  basePrice?: number;
  mrp?: number | null;
  costPrice?: number | null;
  gstRate?: number;
  hsnCode?: string | null;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function escapeCsvCell(val: unknown): string {
  let str = val === null || val === undefined ? '' : String(val);
  // Neutralize CSV/Excel Formula Injection (DDE/macro execution) for leading =, +, -, @, tab, CR
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class CatalogService {
  private readonly jobQueue: JobQueue;

  constructor(
    private readonly db: Database,
    private readonly cache: CacheClient,
    private readonly searchClient: OpenSearchProductClient,
    jobQueue?: JobQueue
  ) {
    this.jobQueue = jobQueue ?? new InMemoryJobQueue();
    this.jobQueue.registerHandler<{ actor: CatalogActor; jobId: string; lines: string[] }>(
      'CATALOG_CSV_IMPORT',
      async ({ actor, jobId, lines }) => {
        await this.processBulkProductCsvJob(actor, jobId, lines);
      }
    );
  }

  private toSearchDoc(row: Record<string, unknown>, availableStock: number): ProductSearchDocument {
    return {
      id: String(row.id),
      tenant_id: String(row.tenant_id),
      sku: String(row.sku),
      barcode: row.barcode ? String(row.barcode) : null,
      name: String(row.name),
      brand: row.brand ? String(row.brand) : null,
      category: String(row.category),
      subcategory: row.subcategory ? String(row.subcategory) : null,
      base_price: Number(row.base_price),
      is_active: Boolean(row.is_active),
      available_stock: availableStock,
      created_at: String(row.created_at),
    };
  }

  async createProduct(actor: CatalogActor, input: CreateProductInput) {
    const wh = sanitizeString(input.warehouseCode || 'MAIN');

    const created = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `INSERT INTO products (
             tenant_id, sku, barcode, name, category, subcategory, brand, description,
             specifications, image_urls, unit_of_measure, pack_size, packaging_type,
             min_order_qty, base_price, mrp, cost_price, gst_rate, hsn_code, is_active
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9::jsonb, $10::jsonb, $11, $12, $13,
             $14, $15, $16, $17, $18, $19, TRUE
           ) RETURNING *`,
          [
            actor.tenantId,
            sanitizeString(input.sku),
            input.barcode ? sanitizeString(input.barcode) : null,
            sanitizeString(input.name),
            sanitizeString(input.category),
            input.subcategory ? sanitizeString(input.subcategory) : null,
            input.brand ? sanitizeString(input.brand) : null,
            input.description ? sanitizeString(input.description) : null,
            JSON.stringify(input.specifications ?? {}),
            JSON.stringify(input.imageUrls ?? []),
            sanitizeString(input.unitOfMeasure ?? 'PCS'),
            input.packSize ?? 1,
            sanitizeString(input.packagingType ?? 'Box'),
            input.minOrderQty ?? 1,
            input.basePrice,
            input.mrp ?? null,
            input.costPrice ?? null,
            input.gstRate ?? 18,
            input.hsnCode ? sanitizeString(input.hsnCode) : null,
          ]
        );
        const product = res.rows[0]!;
        const initialStock = input.initialStock ?? 0;
        const reorderThreshold = input.reorderThreshold ?? 10;

        if (input.initialStock !== undefined || input.reorderThreshold !== undefined) {
          await tx.query(
            `INSERT INTO inventory_items (
               tenant_id, product_id, warehouse_code, on_hand_qty, reorder_threshold
             ) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (tenant_id, product_id, warehouse_code) DO UPDATE
             SET on_hand_qty = EXCLUDED.on_hand_qty, reorder_threshold = EXCLUDED.reorder_threshold`,
            [actor.tenantId, product.id, wh, initialStock, reorderThreshold]
          );

          if (initialStock > 0) {
            await recordStockMovement(tx, {
              tenantId: actor.tenantId,
              productId: String(product.id),
              warehouseCode: wh,
              movementType: 'OPENING',
              qtyDelta: initialStock,
              totalAfter: initialStock,
              reservedAfter: 0,
              availableAfter: initialStock,
              referenceType: 'PRODUCT_CREATE',
              referenceId: String(product.id),
              reason: 'Initial opening stock',
              createdBy: actor.userId,
            });
          }

          await syncLowStockAlert(tx, {
            tenantId: actor.tenantId,
            productId: String(product.id),
            warehouseCode: wh,
            availableQty: initialStock,
            reorderThreshold,
          });
        }

        await emitProductOutboxEvent(tx, {
          tenantId: actor.tenantId,
          productId: String(product.id),
          eventType: 'PRODUCT_UPSERTED',
          document: this.toSearchDoc(product, initialStock),
        });

        return product;
      }
    );

    await this.cache.invalidatePrefix(actor.tenantId, 'catalog:');
    return created;
  }

  async updateProduct(actor: CatalogActor, productId: string, input: UpdateProductInput) {
    const updated = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const sets: string[] = [];
        const params: unknown[] = [];

        const mapField = (col: string, val: unknown, cast?: string) => {
          if (val === undefined) return;
          params.push(val);
          sets.push(`${col} = $${params.length}${cast ?? ''}`);
        };

        mapField('sku', input.sku !== undefined ? sanitizeString(input.sku) : undefined);
        mapField(
          'barcode',
          input.barcode === null ? null : input.barcode !== undefined ? sanitizeString(input.barcode) : undefined
        );
        mapField('name', input.name !== undefined ? sanitizeString(input.name) : undefined);
        mapField('category', input.category !== undefined ? sanitizeString(input.category) : undefined);
        mapField(
          'subcategory',
          input.subcategory === null
            ? null
            : input.subcategory !== undefined
              ? sanitizeString(input.subcategory)
              : undefined
        );
        mapField(
          'brand',
          input.brand === null ? null : input.brand !== undefined ? sanitizeString(input.brand) : undefined
        );
        mapField(
          'description',
          input.description === null
            ? null
            : input.description !== undefined
              ? sanitizeString(input.description)
              : undefined
        );
        mapField(
          'specifications',
          input.specifications !== undefined ? JSON.stringify(input.specifications) : undefined,
          '::jsonb'
        );
        mapField(
          'image_urls',
          input.imageUrls !== undefined ? JSON.stringify(input.imageUrls) : undefined,
          '::jsonb'
        );
        mapField(
          'unit_of_measure',
          input.unitOfMeasure !== undefined ? sanitizeString(input.unitOfMeasure) : undefined
        );
        mapField('pack_size', input.packSize);
        mapField(
          'packaging_type',
          input.packagingType !== undefined ? sanitizeString(input.packagingType) : undefined
        );
        mapField('min_order_qty', input.minOrderQty);
        mapField('base_price', input.basePrice);
        mapField('mrp', input.mrp);
        mapField('cost_price', input.costPrice);
        mapField('gst_rate', input.gstRate);
        mapField(
          'hsn_code',
          input.hsnCode === null ? null : input.hsnCode !== undefined ? sanitizeString(input.hsnCode) : undefined
        );

        if (sets.length === 0) {
          const cur = await tx.query('SELECT * FROM products WHERE id = $1 AND tenant_id = $2', [
            productId,
            actor.tenantId,
          ]);
          return cur.rows[0] ?? null;
        }

        sets.push('updated_at = NOW()');
        params.push(productId, actor.tenantId);

        const res = await tx.query<Record<string, unknown>>(
          `UPDATE products SET ${sets.join(', ')}
           WHERE id = $${params.length - 1} AND tenant_id = $${params.length}
           RETURNING *`,
          params
        );
        const product = res.rows[0];
        if (!product) return null;

        const stockRes = await tx.query<{ avail: string }>(
          `SELECT COALESCE(SUM(GREATEST(0, on_hand_qty - reserved_qty - damaged_qty)), 0)::text AS avail
           FROM inventory_items WHERE tenant_id = $1 AND product_id = $2`,
          [actor.tenantId, productId]
        );
        const avail = Number(stockRes.rows[0]?.avail ?? 0);

        await emitProductOutboxEvent(tx, {
          tenantId: actor.tenantId,
          productId,
          eventType: 'PRODUCT_UPSERTED',
          document: this.toSearchDoc(product, avail),
        });

        return product;
      }
    );

    if (updated) {
      await this.cache.invalidatePrefix(actor.tenantId, 'catalog:');
    }
    return updated;
  }

  async archiveProduct(actor: CatalogActor, productId: string) {
    const archived = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `UPDATE products
           SET is_active = FALSE, archived_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2
           RETURNING *`,
          [productId, actor.tenantId]
        );
        const product = res.rows[0];
        if (!product) return null;

        await emitProductOutboxEvent(tx, {
          tenantId: actor.tenantId,
          productId,
          eventType: 'PRODUCT_ARCHIVED',
          document: this.toSearchDoc(product, 0),
        });

        return product;
      }
    );

    if (archived) {
      await this.cache.invalidatePrefix(actor.tenantId, 'catalog:');
    }
    return archived;
  }

  /**
   * Asynchronous Bulk Product CSV Import.
   * Creates an import_jobs row immediately (returns jobId) and processes CSV chunks
   * asynchronously with row-level validation and error tracking.
   */
  async enqueueBulkProductCsvImport(
    actor: CatalogActor,
    fileName: string,
    csvContent: string
  ) {
    const lines = csvContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const dataRowCount = Math.max(0, lines.length - 1);

    const job = await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<{ id: string; status: string }>(
          `INSERT INTO import_jobs (tenant_id, import_type, file_name, status, total_rows, created_by)
           VALUES ($1, 'PRODUCTS_CSV', $2, 'QUEUED', $3, $4)
           RETURNING *`,
          [actor.tenantId, sanitizeString(fileName), dataRowCount, actor.userId]
        );
        return res.rows[0]!;
      }
    );

    // Enqueue chunked ingestion on persistent Redis queue (or in-memory dev queue)
    await this.jobQueue.enqueue('CATALOG_CSV_IMPORT', actor.tenantId, {
      actor,
      jobId: job.id,
      lines,
    });

    return job;
  }

  private async processBulkProductCsvJob(
    actor: CatalogActor,
    jobId: string,
    lines: string[]
  ): Promise<void> {
    if (lines.length < 2) {
      await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          await tx.query(
            `UPDATE import_jobs SET status = 'COMPLETED', started_at = NOW(), completed_at = NOW() WHERE id = $1`,
            [jobId]
          );
        }
      );
      return;
    }

    const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase());
    const idx = (name: string) => headers.indexOf(name);

    await this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        await tx.query(
          `UPDATE import_jobs SET status = 'PROCESSING', started_at = NOW() WHERE id = $1`,
          [jobId]
        );
      }
    );

    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    const CHUNK_SIZE = 100;

    try {
      for (let start = 1; start < lines.length; start += CHUNK_SIZE) {
        const chunk = lines.slice(start, start + CHUNK_SIZE);

        await this.db.withRlsTransaction(
          { tenantId: actor.tenantId, role: actor.role },
          async (tx) => {
            for (let offset = 0; offset < chunk.length; offset++) {
              const rowNumber = start + offset + 1;
              const cols = parseCsvLine(chunk[offset]!);
              const sku = cols[idx('sku')] ?? '';
              const name = cols[idx('name')] ?? '';
              const category = cols[idx('category')] ?? '';
              const basePriceRaw = cols[idx('base_price')] ?? '';
              const basePrice = Number(basePriceRaw);

              processed++;

              if (!sku || !name || !category || Number.isNaN(basePrice) || basePrice < 0) {
                failed++;
                await tx.query(
                  `INSERT INTO import_job_errors (tenant_id, import_job_id, row_number, sku, error_message)
                   VALUES ($1, $2, $3, $4, $5)`,
                  [
                    actor.tenantId,
                    jobId,
                    rowNumber,
                    sku || null,
                    'Missing required sku, name, category, or valid non-negative base_price.',
                  ]
                );
                continue;
              }

              const barcode = idx('barcode') >= 0 ? cols[idx('barcode')] || null : null;
              const subcategory = idx('subcategory') >= 0 ? cols[idx('subcategory')] || null : null;
              const brand = idx('brand') >= 0 ? cols[idx('brand')] || null : null;
              const unit = idx('unit_of_measure') >= 0 ? cols[idx('unit_of_measure')] || 'PCS' : 'PCS';
              const gstRate = idx('gst_rate') >= 0 ? Number(cols[idx('gst_rate')] || 18) : 18;
              const openingStock =
                idx('initial_stock') >= 0 ? Number(cols[idx('initial_stock')] || 0) : 0;

              const upserted = await tx.query<Record<string, unknown>>(
                `INSERT INTO products (
                   tenant_id, sku, barcode, name, category, subcategory, brand,
                   unit_of_measure, base_price, gst_rate, is_active
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)
                 ON CONFLICT (tenant_id, sku) DO UPDATE SET
                   barcode = COALESCE(EXCLUDED.barcode, products.barcode),
                   name = EXCLUDED.name,
                   category = EXCLUDED.category,
                   subcategory = EXCLUDED.subcategory,
                   brand = EXCLUDED.brand,
                   unit_of_measure = EXCLUDED.unit_of_measure,
                   base_price = EXCLUDED.base_price,
                   gst_rate = EXCLUDED.gst_rate,
                   is_active = TRUE,
                   archived_at = NULL,
                   updated_at = NOW()
                 RETURNING *`,
                [
                  actor.tenantId,
                  sanitizeString(sku),
                  barcode ? sanitizeString(barcode) : null,
                  sanitizeString(name),
                  sanitizeString(category),
                  subcategory ? sanitizeString(subcategory) : null,
                  brand ? sanitizeString(brand) : null,
                  sanitizeString(unit),
                  basePrice,
                  Number.isNaN(gstRate) ? 18 : gstRate,
                ]
              );

              const prod = upserted.rows[0]!;
              if (!Number.isNaN(openingStock) && openingStock > 0) {
                const invUpsert = await tx.query<{
                  on_hand_qty: string;
                  reserved_qty: string;
                  damaged_qty: string;
                  reorder_threshold: string;
                }>(
                  `INSERT INTO inventory_items (tenant_id, product_id, warehouse_code, on_hand_qty)
                   VALUES ($1, $2, 'MAIN', $3)
                   ON CONFLICT (tenant_id, product_id, warehouse_code) DO UPDATE
                   SET on_hand_qty = inventory_items.on_hand_qty + EXCLUDED.on_hand_qty,
                       updated_at = NOW()
                   RETURNING on_hand_qty::text, reserved_qty::text, damaged_qty::text, reorder_threshold::text`,
                  [actor.tenantId, prod.id, openingStock]
                );
                const invRow = invUpsert.rows[0]!;
                const avail = computeAvailable(invRow);

                await recordStockMovement(tx, {
                  tenantId: actor.tenantId,
                  productId: String(prod.id),
                  warehouseCode: 'MAIN',
                  movementType: 'IMPORT',
                  qtyDelta: openingStock,
                  totalAfter: Number(invRow.on_hand_qty),
                  reservedAfter: Number(invRow.reserved_qty),
                  availableAfter: avail,
                  referenceType: 'IMPORT_JOB',
                  referenceId: jobId,
                  reason: `Bulk CSV import (${fileNamePlaceholder(jobId)})`,
                  createdBy: actor.userId,
                });

                await syncLowStockAlert(tx, {
                  tenantId: actor.tenantId,
                  productId: String(prod.id),
                  warehouseCode: 'MAIN',
                  availableQty: avail,
                  reorderThreshold: Number(invRow.reorder_threshold),
                });
              }

              await emitProductOutboxEvent(tx, {
                tenantId: actor.tenantId,
                productId: String(prod.id),
                eventType: 'PRODUCT_UPSERTED',
                document: this.toSearchDoc(prod, openingStock),
              });

              succeeded++;
            }

            await tx.query(
              `UPDATE import_jobs
               SET processed_rows = $1, succeeded_rows = $2, failed_rows = $3
               WHERE id = $4`,
              [processed, succeeded, failed, jobId]
            );
          }
        );
      }

      const finalStatus = failed > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
      await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          await tx.query(
            `UPDATE import_jobs
             SET status = $1, processed_rows = $2, succeeded_rows = $3, failed_rows = $4, completed_at = NOW()
             WHERE id = $5`,
            [finalStatus, processed, succeeded, failed, jobId]
          );
        }
      );

      await this.cache.invalidatePrefix(actor.tenantId, 'catalog:');
    } catch {
      await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          await tx.query(
            `UPDATE import_jobs SET status = 'FAILED', completed_at = NOW() WHERE id = $1`,
            [jobId]
          );
        }
      );
    }
  }

  /**
   * Keyset-paginated streaming CSV generator for exporting 1M+ products in constant RAM.
   */
  async *streamProductsCsv(actor: CatalogActor): AsyncGenerator<string> {
    yield 'sku,barcode,name,category,subcategory,brand,unit_of_measure,pack_size,packaging_type,base_price,mrp,gst_rate,hsn_code,is_active\n';

    let lastId = '00000000-0000-0000-0000-000000000000';
    const BATCH = 500;

    while (true) {
      const rows = await this.db.withRlsTransaction(
        { tenantId: actor.tenantId, role: actor.role },
        async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT id, sku, barcode, name, category, subcategory, brand,
                    unit_of_measure, pack_size, packaging_type, base_price, mrp,
                    gst_rate, hsn_code, is_active
             FROM products
             WHERE tenant_id = $1 AND id > $2::uuid
             ORDER BY id ASC
             LIMIT $3`,
            [actor.tenantId, lastId, BATCH]
          );
          return r.rows;
        }
      );

      if (rows.length === 0) break;

      let chunk = '';
      for (const p of rows) {
        chunk +=
          [
            p.sku,
            p.barcode,
            p.name,
            p.category,
            p.subcategory,
            p.brand,
            p.unit_of_measure,
            p.pack_size,
            p.packaging_type,
            p.base_price,
            p.mrp,
            p.gst_rate,
            p.hsn_code,
            p.is_active,
          ]
            .map(escapeCsvCell)
            .join(',') + '\n';
        lastId = String(p.id);
      }
      yield chunk;

      if (rows.length < BATCH) break;
    }
  }

  getOpenSearchClient(): OpenSearchProductClient {
    return this.searchClient;
  }
}

function fileNamePlaceholder(jobId: string): string {
  return `job:${jobId.slice(0, 8)}`;
}
