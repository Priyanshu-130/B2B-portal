import http from 'node:http';
import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import {
  OpenSearchProductClient,
  type ProductSearchDocument,
} from '../../src/infra/search/opensearch.client.js';
import { emitProductOutboxEvent } from '../../src/infra/search/outbox-sync.js';
import { createOutboxRelayWorker } from '../../src/infra/search/outbox-worker.js';

describe('OpenSearch Outbox Relay Worker (Indexing, Updates, Deletion & Retries)', () => {
  let db: Database;
  let mockServer: http.Server;
  let mockUrl: string;
  let failNextBulk = false;
  const indexedDocs = new Map<string, ProductSearchDocument>();
  let bulkRequestsCount = 0;
  let tenantId: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);

    const t = await db.query<{ id: string }>(
      `INSERT INTO tenants (name, slug, status)
       VALUES ('Outbox Test Dist', 'outbox-test-dist', 'active')
       RETURNING id`
    );
    tenantId = t.rows[0]!.id;

    mockServer = http.createServer((req, res) => {
      let rawBody = '';
      req.on('data', (chunk) => {
        rawBody += chunk;
      });
      req.on('end', () => {
        if (req.method === 'PUT') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ acknowledged: true }));
          return;
        }

        if (req.method === 'POST' && req.url === '/_bulk') {
          bulkRequestsCount++;
          if (failNextBulk) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'service_unavailable' }));
            return;
          }

          const lines = rawBody.split('\n').filter((l) => l.trim().length > 0);
          const items: Array<Record<string, unknown>> = [];
          for (let i = 0; i < lines.length; i++) {
            const action = JSON.parse(lines[i]!) as {
              index?: { _id: string; routing: string };
              delete?: { _id: string; routing: string };
            };
            if (action.index) {
              const doc = JSON.parse(lines[i + 1]!) as ProductSearchDocument;
              indexedDocs.set(action.index._id, doc);
              items.push({ index: { _id: action.index._id, status: 200 } });
              i++;
            } else if (action.delete) {
              const existed = indexedDocs.delete(action.delete._id);
              items.push({
                delete: { _id: action.delete._id, status: existed ? 200 : 404 },
              });
            }
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ errors: false, items }));
          return;
        }

        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address();
        if (addr && typeof addr === 'object') {
          mockUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    await db.close();
  });

  it('relays product index, update (coalesced without duplicates), archive, and deletion', async () => {
    const searchClient = new OpenSearchProductClient({
      url: mockUrl,
      index: 'b2b_products_v1',
    });
    const worker = createOutboxRelayWorker({ db, searchClient, maxRetries: 3 });

    const prodId = crypto.randomUUID();
    const baseDoc: ProductSearchDocument = {
      id: prodId,
      tenant_id: tenantId,
      sku: 'OS-SKU-1',
      barcode: null,
      name: 'Copper Cable 2.5mm',
      brand: 'Apex',
      category: 'Wires',
      subcategory: null,
      base_price: 1200,
      is_active: true,
      available_stock: 50,
      created_at: new Date().toISOString(),
    };

    // 1. Emit initial create + rapid update before relay runs (should coalesce to latest price)
    await db.withRlsTransaction({ tenantId, role: 'DISTRIBUTOR' }, async (tx) => {
      await emitProductOutboxEvent(tx, {
        tenantId,
        productId: prodId,
        eventType: 'PRODUCT_UPSERTED',
        document: baseDoc,
      });
      await emitProductOutboxEvent(tx, {
        tenantId,
        productId: prodId,
        eventType: 'PRODUCT_UPSERTED',
        document: { ...baseDoc, base_price: 1350 },
      });
    });

    const firstFlush = await worker.runOnce();
    expect(firstFlush.published).toBe(2);
    expect(indexedDocs.size).toBe(1);
    expect(indexedDocs.get(prodId)?.base_price).toBe(1350);

    // 2. Emit archive event -> updates is_active=false in-place
    await db.withRlsTransaction({ tenantId, role: 'DISTRIBUTOR' }, async (tx) => {
      await emitProductOutboxEvent(tx, {
        tenantId,
        productId: prodId,
        eventType: 'PRODUCT_ARCHIVED',
        document: { ...baseDoc, base_price: 1350, is_active: false },
      });
    });
    await worker.runOnce();
    expect(indexedDocs.get(prodId)?.is_active).toBe(false);

    // 3. Emit delete event -> removes document from index
    await db.withRlsTransaction({ tenantId, role: 'DISTRIBUTOR' }, async (tx) => {
      await emitProductOutboxEvent(tx, {
        tenantId,
        productId: prodId,
        eventType: 'PRODUCT_DELETED',
        document: { ...baseDoc, is_active: false },
      });
    });
    await worker.runOnce();
    expect(indexedDocs.has(prodId)).toBe(false);
  });

  it('retries failed events on transient OpenSearch outages without duplicates and caps permanent failures', async () => {
    const searchClient = new OpenSearchProductClient({
      url: mockUrl,
      index: 'b2b_products_v1',
    });
    const worker = createOutboxRelayWorker({ db, searchClient, maxRetries: 2 });

    const retryProdId = crypto.randomUUID();
    const doc: ProductSearchDocument = {
      id: retryProdId,
      tenant_id: tenantId,
      sku: 'OS-RETRY-1',
      barcode: null,
      name: 'Retry Test Stabilizer',
      brand: 'Apex',
      category: 'Stabilizers',
      subcategory: null,
      base_price: 4200,
      is_active: true,
      available_stock: 10,
      created_at: new Date().toISOString(),
    };

    await db.withRlsTransaction({ tenantId, role: 'DISTRIBUTOR' }, async (tx) => {
      await emitProductOutboxEvent(tx, {
        tenantId,
        productId: retryProdId,
        eventType: 'PRODUCT_UPSERTED',
        document: doc,
      });
    });

    // Simulate transient 503 failure
    failNextBulk = true;
    const failedAttempt = await worker.runOnce();
    expect(failedAttempt.retried).toBe(1);
    expect(failedAttempt.published).toBe(0);
    expect(indexedDocs.has(retryProdId)).toBe(false);

    // Recover OpenSearch -> retry succeeds with no duplicates
    failNextBulk = false;
    const recovered = await worker.runOnce();
    expect(recovered.published).toBe(1);
    expect(indexedDocs.get(retryProdId)?.sku).toBe('OS-RETRY-1');

    // Now test permanent failure capping at maxRetries=2
    const permFailProdId = crypto.randomUUID();
    await db.withRlsTransaction({ tenantId, role: 'DISTRIBUTOR' }, async (tx) => {
      await emitProductOutboxEvent(tx, {
        tenantId,
        productId: permFailProdId,
        eventType: 'PRODUCT_UPSERTED',
        document: { ...doc, id: permFailProdId, sku: 'OS-FAIL-1' },
      });
    });

    failNextBulk = true;
    const attempt1 = await worker.runOnce();
    expect(attempt1.retried).toBe(1);
    expect(attempt1.failed).toBe(0);

    const attempt2 = await worker.runOnce();
    expect(attempt2.failed).toBe(1);
    expect(bulkRequestsCount).toBeGreaterThanOrEqual(5);
    failNextBulk = false;
  });
});
