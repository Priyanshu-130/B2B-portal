import type { DbClient } from '../../db/database.js';
import type { OpenSearchProductClient, ProductSearchDocument } from './opensearch.client.js';

export type ProductOutboxEventType =
  | 'PRODUCT_UPSERTED'
  | 'PRODUCT_ARCHIVED'
  | 'PRODUCT_DELETED';

export async function emitProductOutboxEvent(
  tx: DbClient,
  params: {
    tenantId: string;
    productId: string;
    eventType: ProductOutboxEventType;
    document: ProductSearchDocument;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO outbox_events (tenant_id, aggregate_type, aggregate_id, event_type, payload, status)
     VALUES ($1, 'PRODUCT', $2, $3, $4::jsonb, 'PENDING')`,
    [params.tenantId, params.productId, params.eventType, JSON.stringify(params.document)]
  );
}

export interface FlushOutboxResult {
  processed: number;
  published: number;
  retried: number;
  failed: number;
}

/**
 * Drains pending product outbox events into OpenSearch in idempotent batches.
 * - Coalesces multiple pending events for the same product in a batch to the latest state
 *   (preventing out-of-order overwrites and duplicate writes).
 * - Uses deterministic document IDs (`_id = product.id`) and `routing = tenant_id`.
 * - On transient OpenSearch failures, increments `retry_count` and leaves events `PENDING`
 *   until `maxRetries` is reached, at which point they transition to `FAILED`.
 */
export async function flushProductOutboxBatch(
  tx: DbClient,
  searchClient: OpenSearchProductClient,
  batchSize = 200,
  maxRetries = 5
): Promise<FlushOutboxResult> {
  if (!searchClient.isEnabled) {
    return { processed: 0, published: 0, retried: 0, failed: 0 };
  }

  const pending = await tx.query<{
    id: number;
    tenant_id: string;
    aggregate_id: string;
    event_type: ProductOutboxEventType;
    payload: ProductSearchDocument;
    retry_count: number;
  }>(
    `SELECT id, tenant_id, aggregate_id, event_type, payload, retry_count
     FROM outbox_events
     WHERE status = 'PENDING' AND aggregate_type = 'PRODUCT'
     ORDER BY id ASC
     LIMIT $1
     FOR UPDATE SKIP LOCKED`,
    [batchSize]
  );

  if (pending.rows.length === 0) {
    return { processed: 0, published: 0, retried: 0, failed: 0 };
  }

  // Coalesce multiple pending events for the same product to its latest event (highest id)
  const latestByProduct = new Map<
    string,
    {
      tenant_id: string;
      aggregate_id: string;
      event_type: ProductOutboxEventType;
      payload: ProductSearchDocument;
    }
  >();
  for (const row of pending.rows) {
    latestByProduct.set(`${row.tenant_id}:${row.aggregate_id}`, {
      tenant_id: row.tenant_id,
      aggregate_id: row.aggregate_id,
      event_type: row.event_type,
      payload: row.payload,
    });
  }

  const operations = Array.from(latestByProduct.values()).map((ev) => {
    if (ev.event_type === 'PRODUCT_DELETED') {
      return {
        action: 'delete' as const,
        id: ev.aggregate_id,
        tenantId: ev.tenant_id,
      };
    }
    return {
      action: 'upsert' as const,
      document: ev.payload,
    };
  });

  const ids = pending.rows.map((r) => r.id);

  try {
    await searchClient.bulkSync(operations);

    await tx.query(
      `UPDATE outbox_events
       SET status = 'PUBLISHED', published_at = NOW()
       WHERE id = ANY($1::bigint[])`,
      [ids]
    );

    return {
      processed: ids.length,
      published: ids.length,
      retried: 0,
      failed: 0,
    };
  } catch {
    // Record retry attempt; transition to FAILED once retry_count reaches maxRetries
    const retryIds: number[] = [];
    const failIds: number[] = [];
    for (const row of pending.rows) {
      if (row.retry_count + 1 >= maxRetries) {
        failIds.push(row.id);
      } else {
        retryIds.push(row.id);
      }
    }

    if (retryIds.length > 0) {
      await tx.query(
        `UPDATE outbox_events
         SET retry_count = retry_count + 1
         WHERE id = ANY($1::bigint[])`,
        [retryIds]
      );
    }
    if (failIds.length > 0) {
      await tx.query(
        `UPDATE outbox_events
         SET retry_count = retry_count + 1, status = 'FAILED'
         WHERE id = ANY($1::bigint[])`,
        [failIds]
      );
    }

    return {
      processed: ids.length,
      published: 0,
      retried: retryIds.length,
      failed: failIds.length,
    };
  }
}
