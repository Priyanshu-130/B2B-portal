import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';
import { OpenSearchProductClient } from '../../src/infra/search/opensearch.client.js';

describe('Product Catalogue, 7-Bucket Inventory & Concurrent Orders Stress Suite', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let distToken: string;
  let dealerToken: string;
  let tenantId: string;
  let dealerId: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5010',
      JWT_ACCESS_SECRET: 'catalog-inventory-test-secret-key-at-least-32-chars-010',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_AUTH_MAX: '500',
      RATE_LIMIT_API_MAX: '1000',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    });
    app = createApp({ db, config });

    const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa-inv@platform.test', 'Super Admin', '+919000000010', $1, TRUE, 'active')`,
      [saHash]
    );
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa-inv@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);

    const tenantRes = await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
      .send({
        name: 'Precision Supply Co',
        slug: 'precision-supply',
        owner: {
          fullName: 'Owner Precision',
          email: 'owner@precision.test',
          phone: '+919111111119',
          password: 'OwnerPrecision!2026#',
        },
      })
      .expect(201);
    tenantId = tenantRes.body.tenant.id;

    const distLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@precision.test', password: 'OwnerPrecision!2026#' })
      .expect(200);
    distToken = distLogin.body.accessToken;

    const dealerRes = await request(app)
      .post('/api/v1/dealers')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerCode: 'PREC-DLR-01',
        businessName: 'Precision Retail Partner',
        email: 'dealer@precision.test',
        phone: '+919222222229',
        creditLimit: 500000,
      })
      .expect(201);
    dealerId = dealerRes.body.data.id;

    const dealerHash = await hashPassword('DealerPrecision!2026#', 4);
    const du = await db.query<{ id: string }>(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('dealer@precision.test', 'Dealer Precision', '+919222222229', $1, FALSE, 'active')
       RETURNING id`,
      [dealerHash]
    );
    await db.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, dealer_id, status)
       VALUES ($1, $2, 'DEALER', $3, 'active')`,
      [tenantId, du.rows[0]!.id, dealerId]
    );

    const dLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'dealer@precision.test', password: 'DealerPrecision!2026#' })
      .expect(200);
    dealerToken = dLogin.body.accessToken;
  });

  afterAll(async () => {
    await db.close();
  });

  it('supports full product lifecycle (add, edit, view, archive), categories, dealer pricing, and OpenSearch DSL isolation', async () => {
    // 1. Category & Subcategory
    const cat = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ name: 'Power Backup', slug: 'power-backup' })
      .expect(201);

    await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ name: 'Tubular Batteries', slug: 'tubular-batteries', parentId: cat.body.data.id })
      .expect(201);

    // 2. Add product with full attributes
    const created = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'PREC-BAT-150',
        barcode: '8901234567890',
        name: 'Tubular Inverter Battery 150Ah',
        category: 'Power Backup',
        subcategory: 'Tubular Batteries',
        brand: 'V-Guard',
        description: 'Heavy duty tall tubular battery',
        specifications: { capacityAh: 150, voltage: '12V', warrantyMonths: 60 },
        imageUrls: ['https://cdn.example.com/bat-150.jpg'],
        unitOfMeasure: 'PCS',
        packSize: 1,
        packagingType: 'Carton',
        minOrderQty: 2,
        basePrice: 15000,
        mrp: 18500,
        costPrice: 12200,
        gstRate: 18,
        hsnCode: '85072000',
        initialStock: 50,
        reorderThreshold: 10,
      })
      .expect(201);

    const productId = created.body.data.id as string;

    // 3. Edit product
    const edited = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({ basePrice: 14800, brand: 'V-Guard Pro' })
      .expect(200);
    expect(Number(edited.body.data.base_price)).toBe(14800);

    // 4. Set dealer-specific price & verify dealer sees special price
    await request(app)
      .put('/api/v1/dealer-prices')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ dealerId, productId, unitPrice: 13900, minQty: 1 })
      .expect(200);

    const dealerList = await request(app)
      .get('/api/v1/products?search=8901234567890')
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(dealerList.body.data).toHaveLength(1);
    expect(dealerList.body.data[0].effectivePrice).toBe(13900);
    expect(dealerList.body.data[0].hasDealerPrice).toBe(true);
    expect(dealerList.body.data[0].costPrice).toBeUndefined(); // Cost price never exposed to dealers!

    // 5. Verify OpenSearch query builder strictly enforces tenant_id filter
    const osClient = new OpenSearchProductClient({ index: 'b2b_products_v1' });
    const dsl = osClient.buildSearchBody({
      tenantId,
      search: 'Tubular',
      brand: 'V-Guard Pro',
      page: 1,
      limit: 20,
    });
    expect(JSON.stringify(dsl)).toContain(tenantId);

    // 6. Archive product -> hidden from active list, visible when includeArchived=true
    await request(app)
      .post(`/api/v1/products/${productId}/archive`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    const activeAfter = await request(app)
      .get('/api/v1/products?search=PREC-BAT-150')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(activeAfter.body.data).toHaveLength(0);

    const archivedIncluded = await request(app)
      .get('/api/v1/products?search=PREC-BAT-150&includeArchived=true')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(archivedIncluded.body.data).toHaveLength(1);
    expect(archivedIncluded.body.data[0].isActive).toBe(false);
  });

  it('processes asynchronous bulk CSV import with row-level errors and streams CSV export', async () => {
    const csv = [
      'sku,barcode,name,category,subcategory,brand,unit_of_measure,base_price,gst_rate,initial_stock',
      'BULK-001,111111,Ceiling Fan 1200mm,Fans,Ceiling,Crompton,PCS,2500,18,40',
      'BULK-002,222222,LED Panel 18W,Lighting,Panels,Philips,BOX,450,12,120',
      'BAD-ROW,,Missing Price Product,Lighting,,Philips,PCS,-50,18,10',
    ].join('\n');

    const queued = await request(app)
      .post('/api/v1/catalog/imports')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ fileName: 'catalog-batch.csv', csvContent: csv })
      .expect(202);

    const jobId = queued.body.data.id as string;

    // Poll until background job completes
    let finalJob: { status: string; succeeded_rows: number; failed_rows: number } | null = null;
    let errors: Array<{ row_number: number; sku: string }> = [];
    for (let i = 0; i < 20; i++) {
      const statusRes = await request(app)
        .get(`/api/v1/catalog/imports/${jobId}`)
        .set('Authorization', `Bearer ${distToken}`)
        .expect(200);
      finalJob = statusRes.body.data.job;
      errors = statusRes.body.data.errors;
      if (
        finalJob &&
        ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'].includes(finalJob.status)
      ) {
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }

    expect(finalJob?.status).toBe('COMPLETED_WITH_ERRORS');
    expect(finalJob?.succeeded_rows).toBe(2);
    expect(finalJob?.failed_rows).toBe(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.sku).toBe('BAD-ROW');

    // Verify streaming CSV export contains imported SKUs
    const exp = await request(app)
      .get('/api/v1/catalog/export')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(exp.headers['content-type']).toContain('text/csv');
    expect(exp.text).toContain('BULK-001');
    expect(exp.text).toContain('BULK-002');
  });

  it('enforces all 7 inventory buckets, partial fulfilment, reservation release, low-stock alerts, and stock movement ledger', async () => {
    const prod = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'LIFE-SKU-01',
        name: 'Voltage Stabilizer 4KVA',
        category: 'Stabilizers',
        basePrice: 4000,
        initialStock: 12,
        reorderThreshold: 5,
      })
      .expect(201);
    const productId = prod.body.data.id as string;

    // Rule 1: Placing an order must NOT deduct or reserve inventory
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${dealerToken}`)
      .send({ items: [{ productId, quantity: 10 }] })
      .expect(201);
    const orderId = orderRes.body.data.id as string;
    const orderItemId = orderRes.body.data.items[0].id as string;

    const invAfterOrder = await request(app)
      .get('/api/v1/inventory?search=LIFE-SKU-01')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(invAfterOrder.body.data[0].availableStock).toBe(12);
    expect(invAfterOrder.body.data[0].reservedStock).toBe(0);

    // Rule 2 & 7: Accepting order reserves 10 -> available drops to 2 (<= threshold 5) -> LOW STOCK ALERT!
    await request(app)
      .post(`/api/v1/orders/${orderId}/accept`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({ warehouseCode: 'MAIN' })
      .expect(200);

    const alertsOpen = await request(app)
      .get('/api/v1/inventory/alerts?status=OPEN')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(alertsOpen.body.data.some((a: { product_id: string }) => a.product_id === productId)).toBe(true);

    // Rule 6: Partial fulfilment #1 (dispatch 4 of 10 units)
    const ful1 = await request(app)
      .post(`/api/v1/orders/${orderId}/fulfilments`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        warehouseCode: 'MAIN',
        carrierName: 'BlueDart B2B',
        trackingNumber: 'BD-9901',
        items: [{ orderItemId, quantity: 4 }],
      })
      .expect(201);
    expect(ful1.body.data.orderStatus).toBe('PARTIALLY_FULFILLED');

    // Verify buckets after partial fulfilment: total=8, reserved=6, available=2, sold=4
    const invMid = await request(app)
      .get('/api/v1/inventory?search=LIFE-SKU-01')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(invMid.body.data[0]).toMatchObject({
      totalStock: 8,
      reservedStock: 6,
      availableStock: 2,
      soldStock: 4,
    });

    // Rule 4: Cancel remaining 6 units -> releases 6 from reserved -> available=8 (> threshold 5 -> auto-resolves alert!)
    await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({ warehouseCode: 'MAIN', reason: 'Dealer short-closed remainder' })
      .expect(200);

    const alertsAfterCancel = await request(app)
      .get('/api/v1/inventory/alerts?status=OPEN')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(
      alertsAfterCancel.body.data.some((a: { product_id: string }) => a.product_id === productId)
    ).toBe(false);

    // Exercise incoming, return, and damaged buckets
    await request(app)
      .post('/api/v1/inventory/adjust')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ productId, warehouseCode: 'MAIN', action: 'INCOMING_ADDED', quantity: 20 })
      .expect(200);

    await request(app)
      .post('/api/v1/inventory/adjust')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        productId,
        warehouseCode: 'MAIN',
        action: 'PURCHASE_IN',
        quantity: 10,
        receiveFromIncoming: true,
      })
      .expect(200);

    await request(app)
      .post('/api/v1/inventory/adjust')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ productId, warehouseCode: 'MAIN', action: 'RETURN_IN', quantity: 2 })
      .expect(200);

    const finalAdjust = await request(app)
      .post('/api/v1/inventory/adjust')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ productId, warehouseCode: 'MAIN', action: 'DAMAGED_MARK', quantity: 1 })
      .expect(200);

    // Final exact verification of ALL 7 stock buckets:
    // total = 8 + 10 (purchase) + 2 (return) = 20
    // reserved = 0, damaged = 1 -> available = 19
    // sold = 4, returned = 2, incoming = 20 - 10 = 10
    expect(finalAdjust.body.data).toMatchObject({
      totalStock: 20,
      availableStock: 19,
      reservedStock: 0,
      soldStock: 4,
      returnedStock: 2,
      damagedStock: 1,
      incomingStock: 10,
    });

    // Rule 5: Verify every movement was recorded in immutable stock_movements ledger
    const movRes = await request(app)
      .get(`/api/v1/inventory/movements?productId=${productId}`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    const types = (movRes.body.data as Array<{ movement_type: string }>).map(
      (m) => m.movement_type
    );
    expect(types).toEqual(
      expect.arrayContaining([
        'OPENING',
        'RESERVE',
        'DISPATCH_OUT',
        'RESERVE_RELEASE',
        'INCOMING_ADDED',
        'INCOMING_RECEIVED',
        'RETURN_IN',
        'DAMAGED_MARK',
      ])
    );
  });

  it('prevents overselling under 12 concurrent order acceptances (atomic transactions)', async () => {
    // Seed product with EXACTLY 10 units available
    const prod = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'CONC-SKU-10',
        name: 'High-Demand MCB 32A',
        category: 'Switchgear',
        basePrice: 350,
        initialStock: 10,
        reorderThreshold: 2,
      })
      .expect(201);
    const productId = prod.body.data.id as string;

    // Create 12 SUBMITTED orders, each requesting 3 units (total demand = 36 > 10 available)
    const orderIds: string[] = [];
    for (let i = 0; i < 12; i++) {
      const o = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({ items: [{ productId, quantity: 3 }] })
        .expect(201);
      orderIds.push(o.body.data.id as string);
    }

    // Fire ALL 12 order acceptances simultaneously!
    const responses = await Promise.all(
      orderIds.map((id) =>
        request(app)
          .post(`/api/v1/orders/${id}/accept`)
          .set('Authorization', `Bearer ${distToken}`)
          .send({ warehouseCode: 'MAIN' })
      )
    );

    const succeeded = responses.filter((r) => r.status === 200);
    const rejected = responses.filter((r) => r.status === 409);

    // At 3 units each out of 10 available: EXACTLY 3 must succeed (9 reserved) and 9 must fail (409)
    expect(succeeded).toHaveLength(3);
    expect(rejected).toHaveLength(9);

    const invAfter = await request(app)
      .get('/api/v1/inventory?search=CONC-SKU-10')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    expect(invAfter.body.data[0]).toMatchObject({
      totalStock: 10,
      reservedStock: 9,
      availableStock: 1,
    });

    // Verify exact 3 RESERVE movements recorded
    const movRes = await request(app)
      .get(`/api/v1/inventory/movements?productId=${productId}`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    const reserves = (movRes.body.data as Array<{ movement_type: string }>).filter(
      (m) => m.movement_type === 'RESERVE'
    );
    expect(reserves).toHaveLength(3);
  });

  it('supports O(log N) keyset cursor pagination across products without duplicates', async () => {
    const page1 = await request(app)
      .get('/api/v1/products?limit=2')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get(`/api/v1/products?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    const ids1 = new Set((page1.body.data as Array<{ id: string }>).map((p) => p.id));
    const ids2 = (page2.body.data as Array<{ id: string }>).map((p) => p.id);
    expect(ids2.length).toBeGreaterThan(0);
    expect(ids2.every((id) => !ids1.has(id))).toBe(true);
  });
});
