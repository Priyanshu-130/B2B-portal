export interface ProductSearchDocument {
  id: string;
  tenant_id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string;
  subcategory: string | null;
  base_price: number;
  is_active: boolean;
  available_stock: number;
  created_at: string;
}

export interface ProductSearchQuery {
  tenantId: string;
  search?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  minPrice?: number;
  maxPrice?: number;
  inStockOnly?: boolean;
  includeArchived?: boolean;
  sortBy?: 'created_at' | 'base_price' | 'name' | 'sku';
  sortDir?: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface OpenSearchConfig {
  url?: string;
  index: string;
  username?: string;
  password?: string;
}

/**
 * Production OpenSearch HTTP client designed for 1M+ multi-tenant product records.
 * - Uses `routing=tenant_id` so all SKUs for a distributor co-locate on the same shard.
 * - Mandatory `term: { tenant_id }` filter prevents cross-tenant leakage at the search layer.
 */
export class OpenSearchProductClient {
  constructor(private readonly cfg: OpenSearchConfig) {}

  get isEnabled(): boolean {
    return Boolean(this.cfg.url);
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cfg.username && this.cfg.password) {
      const encoded = Buffer.from(`${this.cfg.username}:${this.cfg.password}`).toString('base64');
      h.Authorization = `Basic ${encoded}`;
    }
    return h;
  }

  /**
   * Builds a strictly tenant-isolated OpenSearch DSL query (also unit-testable offline).
   */
  buildSearchBody(q: ProductSearchQuery): Record<string, unknown> {
    const filter: Array<Record<string, unknown>> = [{ term: { tenant_id: q.tenantId } }];

    if (!q.includeArchived) {
      filter.push({ term: { is_active: true } });
    }
    if (q.category) {
      filter.push({ term: { 'category.keyword': q.category } });
    }
    if (q.subcategory) {
      filter.push({ term: { 'subcategory.keyword': q.subcategory } });
    }
    if (q.brand) {
      filter.push({ term: { 'brand.keyword': q.brand } });
    }
    if (q.minPrice !== undefined || q.maxPrice !== undefined) {
      const range: Record<string, number> = {};
      if (q.minPrice !== undefined) range.gte = q.minPrice;
      if (q.maxPrice !== undefined) range.lte = q.maxPrice;
      filter.push({ range: { base_price: range } });
    }
    if (q.inStockOnly) {
      filter.push({ range: { available_stock: { gt: 0 } } });
    }

    const must: Array<Record<string, unknown>> = [];
    if (q.search && q.search.trim().length > 0) {
      must.push({
        multi_match: {
          query: q.search.trim(),
          fields: ['sku^4', 'barcode^4', 'name^3', 'brand^2', 'category', 'subcategory'],
          type: 'best_fields',
          fuzziness: 'AUTO',
        },
      });
    }

    const sortField =
      q.sortBy === 'name'
        ? 'name.keyword'
        : q.sortBy === 'sku'
          ? 'sku.keyword'
          : q.sortBy ?? 'created_at';

    return {
      from: (q.page - 1) * q.limit,
      size: q.limit,
      track_total_hits: true,
      query: {
        bool: {
          must: must.length > 0 ? must : [{ match_all: {} }],
          filter,
        },
      },
      sort: [{ [sortField]: { order: q.sortDir ?? 'desc' } }],
    };
  }

  async ensureIndexTemplate(): Promise<void> {
    if (!this.cfg.url) return;
    const res = await fetch(`${this.cfg.url}/${this.cfg.index}`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({
        settings: {
          number_of_shards: 3,
          number_of_replicas: 1,
        },
        mappings: {
          properties: {
            id: { type: 'keyword' },
            tenant_id: { type: 'keyword' },
            sku: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            barcode: { type: 'keyword' },
            name: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            brand: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            category: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            subcategory: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            base_price: { type: 'double' },
            is_active: { type: 'boolean' },
            available_stock: { type: 'double' },
            created_at: { type: 'date' },
          },
        },
      }),
    });
    if (!res.ok && res.status !== 400) {
      throw new Error(`OpenSearch index creation failed (${res.status})`);
    }
  }

  async bulkUpsert(docs: ProductSearchDocument[]): Promise<void> {
    if (!this.cfg.url || docs.length === 0) return;
    await this.bulkSync(
      docs.map((doc) => ({ action: 'upsert' as const, document: doc }))
    );
  }

  /**
   * Executes an idempotent OpenSearch _bulk request supporting both upserts
   * (deterministic _id = product.id, routing = tenant_id) and deletions.
   * Inspects per-item bulk errors so partial failures are never silently dropped.
   */
  async bulkSync(
    operations: Array<
      | { action: 'upsert'; document: ProductSearchDocument }
      | { action: 'delete'; id: string; tenantId: string }
    >
  ): Promise<void> {
    if (!this.cfg.url || operations.length === 0) return;
    const ndjson =
      operations
        .flatMap((op) => {
          if (op.action === 'delete') {
            return [
              JSON.stringify({
                delete: {
                  _index: this.cfg.index,
                  _id: op.id,
                  routing: op.tenantId,
                },
              }),
            ];
          }
          return [
            JSON.stringify({
              index: {
                _index: this.cfg.index,
                _id: op.document.id,
                routing: op.document.tenant_id,
              },
            }),
            JSON.stringify(op.document),
          ];
        })
        .join('\n') + '\n';

    const res = await fetch(`${this.cfg.url}/_bulk`, {
      method: 'POST',
      headers: { ...this.headers(), 'Content-Type': 'application/x-ndjson' },
      body: ndjson,
    });
    if (!res.ok) {
      throw new Error(`OpenSearch bulk sync failed (${res.status})`);
    }

    const body = (await res.json().catch(() => null)) as {
      errors?: boolean;
      items?: Array<Record<string, { status?: number; error?: unknown }>>;
    } | null;

    if (body?.errors && Array.isArray(body.items)) {
      const realErrors = body.items.filter((item) => {
        const entry = item.index ?? item.delete;
        if (!entry) return false;
        // 404 on delete is idempotent success
        if (item.delete && entry.status === 404) return false;
        return Boolean(entry.error) || (entry.status !== undefined && entry.status >= 400);
      });
      if (realErrors.length > 0) {
        throw new Error(
          `OpenSearch bulk sync reported ${realErrors.length} item error(s)`
        );
      }
    }
  }

  async searchProductIds(
    query: ProductSearchQuery
  ): Promise<{ ids: string[]; total: number } | null> {
    if (!this.cfg.url) return null;
    const body = this.buildSearchBody(query);
    const res = await fetch(
      `${this.cfg.url}/${this.cfg.index}/_search?routing=${encodeURIComponent(query.tenantId)}`,
      {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      }
    );
    if (!res.ok) return null;

    const json = (await res.json()) as {
      hits?: {
        total?: { value?: number } | number;
        hits?: Array<{ _id: string }>;
      };
    };
    const total =
      typeof json.hits?.total === 'number'
        ? json.hits.total
        : json.hits?.total?.value ?? 0;
    const ids = (json.hits?.hits ?? []).map((h) => h._id);
    return { ids, total };
  }
}
