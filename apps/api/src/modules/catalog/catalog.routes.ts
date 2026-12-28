import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import type { CacheClient } from '../../infra/cache/cache.client.js';
import {
  createRequireAuth,
  createRequirePermission,
  createRequireTenantScope,
} from '../../middleware/auth.middleware.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { PERMISSIONS } from '../../security/rbac.js';
import { sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';
import type { CatalogService } from './catalog.service.js';

const uuidParamSchema = z.object({ id: z.string().uuid() });
const dealerIdParamSchema = z.object({ dealerId: z.string().uuid() });
const jobIdParamSchema = z.object({ jobId: z.string().uuid() });

const createCategorySchema = z
  .object({
    name: z.string().min(1).max(120),
    slug: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9-]+$/),
    parentId: z.string().uuid().optional(),
  })
  .strict();

const createProductSchema = z
  .object({
    sku: z.string().min(1).max(64),
    barcode: z.string().max(64).optional(),
    name: z.string().min(1).max(255),
    category: z.string().min(1).max(120),
    subcategory: z.string().max(120).optional(),
    brand: z.string().max(120).optional(),
    description: z.string().max(2000).optional(),
    specifications: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    imageUrls: z.array(z.string().url().max(500)).max(10).optional(),
    unitOfMeasure: z.string().min(1).max(24).optional(),
    packSize: z.number().positive().optional(),
    packagingType: z.string().min(1).max(64).optional(),
    minOrderQty: z.number().positive().optional(),
    basePrice: z.number().nonnegative(),
    mrp: z.number().nonnegative().optional(),
    costPrice: z.number().nonnegative().optional(),
    gstRate: z.number().min(0).max(100).optional(),
    hsnCode: z.string().max(16).optional(),
    initialStock: z.number().nonnegative().optional(),
    reorderThreshold: z.number().nonnegative().optional(),
    warehouseCode: z.string().min(1).max(32).optional(),
  })
  .strict();

const updateProductSchema = z
  .object({
    sku: z.string().min(1).max(64).optional(),
    barcode: z.string().max(64).nullable().optional(),
    name: z.string().min(1).max(255).optional(),
    category: z.string().min(1).max(120).optional(),
    subcategory: z.string().max(120).nullable().optional(),
    brand: z.string().max(120).nullable().optional(),
    description: z.string().max(2000).nullable().optional(),
    specifications: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    imageUrls: z.array(z.string().url().max(500)).max(10).optional(),
    unitOfMeasure: z.string().min(1).max(24).optional(),
    packSize: z.number().positive().optional(),
    packagingType: z.string().min(1).max(64).optional(),
    minOrderQty: z.number().positive().optional(),
    basePrice: z.number().nonnegative().optional(),
    mrp: z.number().nonnegative().nullable().optional(),
    costPrice: z.number().nonnegative().nullable().optional(),
    gstRate: z.number().min(0).max(100).optional(),
    hsnCode: z.string().max(16).nullable().optional(),
  })
  .strict();

const upsertDealerPriceSchema = z
  .object({
    dealerId: z.string().uuid(),
    productId: z.string().uuid(),
    unitPrice: z.number().nonnegative(),
    minQty: z.number().positive().default(1),
  })
  .strict();

const bulkImportSchema = z
  .object({
    fileName: z.string().min(1).max(255),
    csvContent: z.string().min(1).max(5_000_000),
  })
  .strict();

const ALLOWED_SORT_COLUMNS = {
  created_at: 'p.created_at',
  base_price: 'p.base_price',
  name: 'p.name',
  sku: 'p.sku',
} as const;

export function createCatalogRouter(deps: {
  db: Database;
  config: AppConfig;
  audit: AuditService;
  cache: CacheClient;
  catalogService: CatalogService;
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

  // =========================================================================
  // Categories & Subcategories (Cached per tenant)
  // =========================================================================
  router.get(
    '/categories',
    perm(PERMISSIONS.PRODUCTS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.auth!.tenantId!;
        const cached = await deps.cache.get<unknown[]>(tenantId, 'catalog:categories');
        if (cached) {
          res.status(200).json({ data: cached, cached: true });
          return;
        }

        const rows = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role, dealerId: req.auth!.dealerId },
          async (tx) => {
            const r = await tx.query(
              `SELECT id, parent_id, name, slug, is_active, created_at
               FROM categories
               WHERE tenant_id = $1 AND is_active = TRUE
               ORDER BY name ASC`,
              [tenantId]
            );
            return r.rows;
          }
        );

        await deps.cache.set(tenantId, 'catalog:categories', rows, 120);
        res.status(200).json({ data: rows, cached: false });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/categories',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateBody(createCategorySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.auth!.tenantId!;
        const created = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `INSERT INTO categories (tenant_id, parent_id, name, slug)
               VALUES ($1, $2, $3, $4) RETURNING *`,
              [
                tenantId,
                req.body.parentId ?? null,
                sanitizeString(req.body.name),
                sanitizeString(req.body.slug).toLowerCase(),
              ]
            );
            return r.rows[0];
          }
        );
        await deps.cache.del(tenantId, 'catalog:categories');
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Products List: Server-side Pagination, Filtering, Sorting & OpenSearch Integration
  // =========================================================================
  router.get(
    '/products',
    perm(PERMISSIONS.PRODUCTS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
        const limit = Math.min(
          50,
          Math.max(1, Number.parseInt(String(req.query.limit ?? '12'), 10) || 12)
        );
        const offset = (page - 1) * limit;

        const search =
          typeof req.query.search === 'string' ? sanitizeString(req.query.search).toLowerCase() : '';
        const category =
          typeof req.query.category === 'string' && req.query.category !== 'all'
            ? sanitizeString(req.query.category)
            : '';
        const subcategory =
          typeof req.query.subcategory === 'string' && req.query.subcategory !== 'all'
            ? sanitizeString(req.query.subcategory)
            : '';
        const brand =
          typeof req.query.brand === 'string' && req.query.brand !== 'all'
            ? sanitizeString(req.query.brand)
            : '';
        const includeArchived =
          req.query.includeArchived === 'true' && req.auth!.role !== 'DEALER';
        const minPrice =
          req.query.minPrice !== undefined ? Number(req.query.minPrice) : undefined;
        const maxPrice =
          req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined;

        const sortKey =
          typeof req.query.sortBy === 'string' && req.query.sortBy in ALLOWED_SORT_COLUMNS
            ? (req.query.sortBy as keyof typeof ALLOWED_SORT_COLUMNS)
            : 'created_at';
        const sortDir = req.query.sortDir === 'asc' ? 'ASC' : 'DESC';

        // Optional O(log N) keyset cursor pagination for >1M row browsing (format: base64url("createdAt|uuid"))
        let cursorCreatedAt: string | null = null;
        let cursorId: string | null = null;
        if (typeof req.query.cursor === 'string' && req.query.cursor.length > 0 && sortKey === 'created_at') {
          try {
            const decoded = Buffer.from(req.query.cursor, 'base64url').toString('utf8');
            const [ts, id] = decoded.split('|');
            if (ts && id && /^[0-9a-f-]{36}$/i.test(id)) {
              cursorCreatedAt = ts;
              cursorId = id;
            }
          } catch {
            // Ignore malformed cursor and fall back to page 1
          }
        }

        const tenantId = req.auth!.tenantId!;
        const dealerId = req.auth!.dealerId;

        // If OpenSearch is configured and search query is provided, resolve IDs from OpenSearch first
        const osClient = deps.catalogService.getOpenSearchClient();
        let osHitIds: string[] | null = null;
        let osTotal: number | null = null;

        if (osClient.isEnabled && search) {
          const osRes = await osClient.searchProductIds({
            tenantId,
            search,
            category: category || undefined,
            subcategory: subcategory || undefined,
            brand: brand || undefined,
            minPrice: Number.isFinite(minPrice) ? minPrice : undefined,
            maxPrice: Number.isFinite(maxPrice) ? maxPrice : undefined,
            includeArchived,
            sortBy: sortKey,
            sortDir: sortDir === 'ASC' ? 'asc' : 'desc',
            page,
            limit,
          });
          if (osRes) {
            osHitIds = osRes.ids;
            osTotal = osRes.total;
          }
        }

        const result = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role, dealerId },
          async (tx) => {
            const conditions: string[] = ['p.tenant_id = $1'];
            const params: unknown[] = [tenantId];

            if (!includeArchived) {
              conditions.push('p.is_active = TRUE');
            }

            if (osHitIds !== null) {
              params.push(osHitIds);
              conditions.push(`p.id = ANY($${params.length}::uuid[])`);
            } else {
              if (search) {
                params.push(`%${search}%`);
                const pIdx = params.length;
                conditions.push(
                  `(LOWER(p.name) LIKE $${pIdx} OR LOWER(p.sku) LIKE $${pIdx} OR LOWER(COALESCE(p.barcode, '')) LIKE $${pIdx} OR LOWER(COALESCE(p.brand, '')) LIKE $${pIdx} OR LOWER(p.category) LIKE $${pIdx})`
                );
              }
              if (category) {
                params.push(category);
                conditions.push(`p.category = $${params.length}`);
              }
              if (subcategory) {
                params.push(subcategory);
                conditions.push(`p.subcategory = $${params.length}`);
              }
              if (brand) {
                params.push(brand);
                conditions.push(`p.brand = $${params.length}`);
              }
              if (minPrice !== undefined && Number.isFinite(minPrice)) {
                params.push(minPrice);
                conditions.push(`p.base_price >= $${params.length}`);
              }
              if (maxPrice !== undefined && Number.isFinite(maxPrice)) {
                params.push(maxPrice);
                conditions.push(`p.base_price <= $${params.length}`);
              }
              if (cursorCreatedAt && cursorId) {
                params.push(cursorCreatedAt, cursorId);
                const tsIdx = params.length - 1;
                const idIdx = params.length;
                const op = sortDir === 'ASC' ? '>' : '<';
                conditions.push(`(p.created_at, p.id) ${op} ($${tsIdx}::timestamptz, $${idIdx}::uuid)`);
              }
            }

            const whereSql = `WHERE ${conditions.join(' AND ')}`;

            const cachedFacets = await deps.cache.get<{ categories: string[]; brands: string[] }>(
              tenantId,
              'catalog:facets'
            );

            const [countRes, catRes, brandRes] = await Promise.all([
              osTotal !== null
                ? Promise.resolve({ rows: [{ total: String(osTotal) }] })
                : tx.query<{ total: string }>(
                    `SELECT COUNT(*)::text AS total FROM products p ${whereSql}`,
                    params
                  ),
              cachedFacets
                ? Promise.resolve({ rows: cachedFacets.categories.map((category) => ({ category })) })
                : tx.query<{ category: string }>(
                    `SELECT DISTINCT category FROM products WHERE tenant_id = $1 AND is_active = TRUE ORDER BY category ASC`,
                    [tenantId]
                  ),
              cachedFacets
                ? Promise.resolve({ rows: cachedFacets.brands.map((brand) => ({ brand })) })
                : tx.query<{ brand: string }>(
                    `SELECT DISTINCT brand FROM products WHERE tenant_id = $1 AND is_active = TRUE AND brand IS NOT NULL ORDER BY brand ASC`,
                    [tenantId]
                  ),
            ]);

            if (!cachedFacets) {
              await deps.cache.set(
                tenantId,
                'catalog:facets',
                {
                  categories: catRes.rows.map((c) => c.category),
                  brands: brandRes.rows.map((b) => b.brand),
                },
                60
              );
            }

            const total = Number(countRes.rows[0]?.total ?? 0);
            const dealerParamIdx = params.length + 1;
            const limitParamIdx = params.length + 2;
            const offsetParamIdx = params.length + 3;

            const queryLimit = osHitIds !== null ? Math.max(1, osHitIds.length) : limit;
            const queryOffset = osHitIds !== null || cursorId !== null ? 0 : offset;

            const rowsRes = await tx.query<Record<string, unknown>>(
              `SELECT p.id, p.tenant_id, p.sku, p.barcode, p.name, p.category, p.subcategory,
                      p.brand, p.description, p.specifications, p.image_urls,
                      p.unit_of_measure, p.pack_size, p.packaging_type, p.min_order_qty,
                      p.base_price::text, p.mrp::text, p.cost_price::text, p.gst_rate::text,
                      p.hsn_code, p.is_active, p.archived_at, p.created_at,
                      dpp.unit_price::text AS dealer_price,
                      COALESCE((SELECT SUM(i.on_hand_qty) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS total_stock,
                      COALESCE((SELECT SUM(GREATEST(0, i.on_hand_qty - i.reserved_qty - i.damaged_qty)) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS available_stock,
                      COALESCE((SELECT SUM(i.reserved_qty) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS reserved_stock
               FROM products p
               LEFT JOIN dealer_product_prices dpp
                 ON dpp.tenant_id = p.tenant_id
                AND dpp.product_id = p.id
                AND dpp.dealer_id = $${dealerParamIdx}::uuid
                AND dpp.is_active = TRUE
                AND dpp.min_qty = 1
               ${whereSql}
               ORDER BY ${ALLOWED_SORT_COLUMNS[sortKey]} ${sortDir}, p.id DESC
               LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
              [...params, dealerId ?? null, queryLimit, queryOffset]
            );

            const lastRow = rowsRes.rows[rowsRes.rows.length - 1];
            const lastCreatedIso =
              lastRow?.created_at instanceof Date
                ? lastRow.created_at.toISOString()
                : lastRow
                  ? String(lastRow.created_at)
                  : null;
            const nextCursor =
              sortKey === 'created_at' && rowsRes.rows.length === limit && lastRow && lastCreatedIso
                ? Buffer.from(`${lastCreatedIso}|${String(lastRow.id)}`).toString(
                    'base64url'
                  )
                : null;

            return {
              data: rowsRes.rows.map((r) => {
                const basePrice = Number(r.base_price);
                const dealerPrice = r.dealer_price !== null ? Number(r.dealer_price) : null;
                return {
                  id: String(r.id),
                  tenant_id: String(r.tenant_id),
                  sku: String(r.sku),
                  barcode: r.barcode ? String(r.barcode) : null,
                  name: String(r.name),
                  category: String(r.category),
                  subcategory: r.subcategory ? String(r.subcategory) : null,
                  brand: r.brand ? String(r.brand) : null,
                  description: r.description ? String(r.description) : null,
                  specifications: r.specifications ?? {},
                  imageUrls: r.image_urls ?? [],
                  unitOfMeasure: String(r.unit_of_measure ?? 'PCS'),
                  packSize: Number(r.pack_size ?? 1),
                  packagingType: String(r.packaging_type ?? 'Box'),
                  minOrderQty: Number(r.min_order_qty ?? 1),
                  basePrice,
                  mrp: r.mrp !== null ? Number(r.mrp) : null,
                  costPrice: req.auth!.role === 'DEALER' ? undefined : r.cost_price !== null ? Number(r.cost_price) : null,
                  effectivePrice: dealerPrice ?? basePrice,
                  hasDealerPrice: dealerPrice !== null,
                  gstRate: Number(r.gst_rate),
                  hsnCode: r.hsn_code ? String(r.hsn_code) : null,
                  isActive: Boolean(r.is_active),
                  archivedAt: r.archived_at ?? null,
                  totalStock: Number(r.total_stock),
                  availableStock: Number(r.available_stock),
                  reservedStock: Number(r.reserved_stock),
                  createdAt: String(r.created_at),
                };
              }),
              categories: catRes.rows.map((c) => c.category),
              brands: brandRes.rows.map((b) => b.brand),
              searchEngine: osHitIds !== null ? 'opensearch' : 'postgres',
              nextCursor,
              pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
              },
            };
          }
        );

        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Single Product View (with tenant-isolated caching)
  router.get(
    '/products/:id',
    perm(PERMISSIONS.PRODUCTS_READ),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.auth!.tenantId!;
        const productId = String(req.params.id);
        const cacheKey = `catalog:product:${productId}:${req.auth!.dealerId ?? 'dist'}`;
        const cached = await deps.cache.get<Record<string, unknown>>(tenantId, cacheKey);
        if (cached) {
          res.status(200).json({ data: cached, cached: true });
          return;
        }

        const row = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role, dealerId: req.auth!.dealerId },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT p.*,
                      dpp.unit_price::text AS dealer_price
               FROM products p
               LEFT JOIN dealer_product_prices dpp
                 ON dpp.tenant_id = p.tenant_id
                AND dpp.product_id = p.id
                AND dpp.dealer_id = $3::uuid
                AND dpp.is_active = TRUE
                AND dpp.min_qty = 1
               WHERE p.id = $1 AND p.tenant_id = $2`,
              [productId, tenantId, req.auth!.dealerId ?? null]
            );
            return result.rows[0] ?? null;
          }
        );

        if (!row) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Product not found.' });
          return;
        }

        await deps.cache.set(tenantId, cacheKey, row, 60);
        res.status(200).json({ data: row, cached: false });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateBody(createProductSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await deps.catalogService.createProduct(actor(req), req.body);
        res.status(201).json({ data: created });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/products/:id',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateParams(uuidParamSchema),
    validateBody(updateProductSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updated = await deps.catalogService.updateProduct(
          actor(req),
          String(req.params.id),
          req.body
        );
        if (!updated) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Product not found.' });
          return;
        }
        res.status(200).json({ data: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/products/:id/archive',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateParams(uuidParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const archived = await deps.catalogService.archiveProduct(
          actor(req),
          String(req.params.id)
        );
        if (!archived) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Product not found.' });
          return;
        }
        res.status(200).json({ data: archived });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Dealer-Specific Pricing
  // =========================================================================
  router.put(
    '/dealer-prices',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateBody(upsertDealerPriceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.auth!.tenantId!;
        const row = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role },
          async (tx) => {
            const r = await tx.query(
              `INSERT INTO dealer_product_prices (tenant_id, dealer_id, product_id, min_qty, unit_price, is_active)
               VALUES ($1, $2, $3, $4, $5, TRUE)
               ON CONFLICT (tenant_id, dealer_id, product_id, min_qty)
               DO UPDATE SET unit_price = EXCLUDED.unit_price, is_active = TRUE, updated_at = NOW()
               RETURNING *`,
              [
                tenantId,
                req.body.dealerId,
                req.body.productId,
                req.body.minQty,
                req.body.unitPrice,
              ]
            );
            return r.rows[0];
          }
        );
        await deps.cache.invalidatePrefix(tenantId, 'catalog:');
        res.status(200).json({ data: row });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/dealer-prices/:dealerId',
    perm(PERMISSIONS.PRODUCTS_READ),
    validateParams(dealerIdParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.auth!.tenantId!;
        const rows = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role, dealerId: req.auth!.dealerId },
          async (tx) => {
            const r = await tx.query(
              `SELECT dpp.*, p.sku, p.name AS product_name, p.base_price
               FROM dealer_product_prices dpp
               JOIN products p ON p.id = dpp.product_id
               WHERE dpp.tenant_id = $1 AND dpp.dealer_id = $2 AND dpp.is_active = TRUE
               ORDER BY p.name ASC`,
              [tenantId, String(req.params.dealerId)]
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

  // =========================================================================
  // Asynchronous Bulk CSV Import & Streaming CSV Export
  // =========================================================================
  router.post(
    '/catalog/imports',
    perm(PERMISSIONS.PRODUCTS_WRITE),
    validateBody(bulkImportSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const job = await deps.catalogService.enqueueBulkProductCsvImport(
          actor(req),
          req.body.fileName,
          req.body.csvContent
        );
        res.status(202).json({ data: job });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/catalog/imports/:jobId',
    perm(PERMISSIONS.PRODUCTS_READ),
    validateParams(jobIdParamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.auth!.tenantId!;
        const jobId = String(req.params.jobId);
        const result = await deps.db.withRlsTransaction(
          { tenantId, role: req.auth!.role },
          async (tx) => {
            const jobRes = await tx.query(
              'SELECT * FROM import_jobs WHERE id = $1 AND tenant_id = $2',
              [jobId, tenantId]
            );
            if (!jobRes.rows[0]) return null;

            const errRes = await tx.query(
              `SELECT row_number, sku, error_message
               FROM import_job_errors
               WHERE import_job_id = $1 AND tenant_id = $2
               ORDER BY row_number ASC
               LIMIT 100`,
              [jobId, tenantId]
            );
            return { job: jobRes.rows[0], errors: errRes.rows };
          }
        );

        if (!result) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Import job not found.' });
          return;
        }
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/catalog/export',
    perm(PERMISSIONS.PRODUCTS_READ),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="products-export.csv"');

        for await (const chunk of deps.catalogService.streamProductsCsv(actor(req))) {
          res.write(chunk);
        }
        res.end();
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
