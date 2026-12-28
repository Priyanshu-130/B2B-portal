import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig, type AppConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';
import { ROLES } from '../../src/security/rbac.js';

function createTestConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    PORT: '5001',
    JWT_ACCESS_SECRET: 'test-only-super-secret-key-at-least-32-chars-long-001',
    BCRYPT_ROUNDS: '4', // Fast hashing in automated tests only
    AUTH_MAX_FAILED_ATTEMPTS: '5',
    AUTH_LOCKOUT_MINUTES: '15',
    RATE_LIMIT_AUTH_MAX: '200',
    RATE_LIMIT_API_MAX: '500',
    CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    ...overrides,
  });
}

describe('Cross-Tenant Isolation & PostgreSQL RLS Security Suite', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;

  let superAdminToken: string;
  let tenantAId: string;
  let tenantBId: string;
  let distAToken: string;
  let distBToken: string;

  let dealerA1Token: string;
  let dealerA1Id: string;
  let dealerA2Id: string;
  let dealerA2OrderId: string;
  let dealerA2InvoiceId: string;
  let dealerA2PaymentId: string;

  // IDs of all 10 protected resources created under Tenant B
  const tenantBResources: Record<string, string> = {};

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);
    const config = createTestConfig();
    app = createApp({ db, config });

    // Seed a Super Admin user directly for test bootstrap
    const superHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('superadmin@platform.test', 'Platform Super Admin', '+919000000000', $1, TRUE, 'active')`,
      [superHash]
    );

    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'superadmin@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);
    superAdminToken = saLogin.body.accessToken;

    // Provision Distributor A and Distributor B via Super Admin
    const createA = await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Alpha Electrical Distributors',
        slug: 'alpha-dist',
        gstin: '27AAAAA0000A1Z5',
        owner: {
          fullName: 'Alpha Owner',
          email: 'owner@alpha.test',
          phone: '+919111111111',
          password: 'AlphaOwner!2026#Secure',
        },
      })
      .expect(201);
    tenantAId = createA.body.tenant.id;

    const createB = await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Beta Wholesale Corp',
        slug: 'beta-dist',
        gstin: '27BBBBB0000B1Z5',
        owner: {
          fullName: 'Beta Owner',
          email: 'owner@beta.test',
          phone: '+919222222222',
          password: 'BetaOwner!2026#Secure',
        },
      })
      .expect(201);
    tenantBId = createB.body.tenant.id;

    // Log in both distributors
    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@alpha.test', password: 'AlphaOwner!2026#Secure' })
      .expect(200);
    distAToken = loginA.body.accessToken;

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@beta.test', password: 'BetaOwner!2026#Secure' })
      .expect(200);
    distBToken = loginB.body.accessToken;

    // Helper to seed all 10 protected resources for a distributor
    async function seedTenantData(token: string, prefix: string) {
      const prod = await request(app)
        .post('/api/v1/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku: `${prefix}-SKU-001`,
          name: `${prefix} Inverter Battery 150Ah`,
          category: 'Batteries',
          basePrice: 14500,
          gstRate: 18,
        })
        .expect(201);

      const dealer = await request(app)
        .post('/api/v1/dealers')
        .set('Authorization', `Bearer ${token}`)
        .send({
          dealerCode: `${prefix}-DLR-01`,
          businessName: `${prefix} Retail Store`,
          email: `dealer@${prefix.toLowerCase()}.test`,
          phone: '+919333333333',
          creditLimit: 250000,
        })
        .expect(201);

      const invItem = await request(app)
        .post('/api/v1/inventory')
        .set('Authorization', `Bearer ${token}`)
        .send({
          productId: prod.body.data.id,
          warehouseCode: 'WH-01',
          onHandQty: 100,
          reorderThreshold: 15,
        })
        .expect(201);

      const order = await request(app)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          orderNumber: `${prefix}-ORD-1001`,
          dealerId: dealer.body.data.id,
          grandTotal: 58000,
        })
        .expect(201);

      const invoice = await request(app)
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${token}`)
        .send({
          invoiceNumber: `${prefix}-INV-1001`,
          orderId: order.body.data.id,
          dealerId: dealer.body.data.id,
          grandTotal: 58000,
        })
        .expect(201);

      const payment = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          paymentNumber: `${prefix}-PAY-1001`,
          dealerId: dealer.body.data.id,
          invoiceId: invoice.body.data.id,
          amount: 25000,
          paymentMode: 'NEFT',
          referenceNumber: `UTR-${prefix}-9988`,
        })
        .expect(201);

      const sales = await request(app)
        .post('/api/v1/sales-records')
        .set('Authorization', `Bearer ${token}`)
        .send({
          saleDate: '2026-12-01',
          productId: prod.body.data.id,
          dealerId: dealer.body.data.id,
          unitsSold: 4,
          netRevenue: 58000,
        })
        .expect(201);

      const tally = await request(app)
        .post('/api/v1/tally-uploads')
        .set('Authorization', `Bearer ${token}`)
        .send({
          fileName: `${prefix}-sales-dec.xml`,
          importType: 'TALLY_VOUCHERS_XML',
          s3Key: `tenants/${prefix}/imports/sales-dec.xml`,
        })
        .expect(201);

      const mlModel = await request(app)
        .post('/api/v1/ml-models')
        .set('Authorization', `Bearer ${token}`)
        .send({
          modelVersion: `${prefix}-v1.0.0`,
          algorithm: 'LIGHTGBM_GLOBAL_HYBRID',
          artifactS3Key: `tenants/${prefix}/ml-models/v1.0.0/model.pkl`,
        })
        .expect(201);

      const forecast = await request(app)
        .post('/api/v1/forecasts')
        .set('Authorization', `Bearer ${token}`)
        .send({
          modelId: mlModel.body.data.id,
          productId: prod.body.data.id,
          forecastPeriodStart: '2027-01-01',
          horizonDays: 30,
          predictedQty: 42,
        })
        .expect(201);

      return {
        products: prod.body.data.id as string,
        dealers: dealer.body.data.id as string,
        inventory: invItem.body.data.id as string,
        orders: order.body.data.id as string,
        invoices: invoice.body.data.id as string,
        payments: payment.body.data.id as string,
        'sales-records': sales.body.data.id as string,
        'tally-uploads': tally.body.data.id as string,
        'ml-models': mlModel.body.data.id as string,
        forecasts: forecast.body.data.id as string,
      };
    }

    const seededA = await seedTenantData(distAToken, 'ALPHA');
    const seededB = await seedTenantData(distBToken, 'BETA');
    Object.assign(tenantBResources, seededB);

    // Create two dealers under Distributor A to verify same-tenant Dealer-to-Dealer IDOR protection
    dealerA1Id = seededA.dealers;
    const dealerA2Res = await request(app)
      .post('/api/v1/dealers')
      .set('Authorization', `Bearer ${distAToken}`)
      .send({
        dealerCode: 'ALPHA-DLR-02',
        businessName: 'Alpha Second Dealer',
        email: 'dealer2@alpha.test',
        phone: '+919444444444',
        creditLimit: 100000,
      })
      .expect(201);
    dealerA2Id = dealerA2Res.body.data.id;

    // Seed order/invoice/payment belonging to Dealer A2
    const ord2 = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${distAToken}`)
      .send({ orderNumber: 'ALPHA-ORD-2002', dealerId: dealerA2Id, grandTotal: 99000 })
      .expect(201);
    dealerA2OrderId = ord2.body.data.id;

    const inv2 = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${distAToken}`)
      .send({
        invoiceNumber: 'ALPHA-INV-2002',
        orderId: dealerA2OrderId,
        dealerId: dealerA2Id,
        grandTotal: 99000,
      })
      .expect(201);
    dealerA2InvoiceId = inv2.body.data.id;

    const pay2 = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${distAToken}`)
      .send({
        paymentNumber: 'ALPHA-PAY-2002',
        dealerId: dealerA2Id,
        invoiceId: dealerA2InvoiceId,
        amount: 50000,
        paymentMode: 'UPI',
      })
      .expect(201);
    dealerA2PaymentId = pay2.body.data.id;

    // Create active user login for Dealer A1
    const dealerHash = await hashPassword('DealerOne!2026#Secure', 4);
    const dUser = await db.query<{ id: string }>(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('dealer1@alpha.test', 'Dealer One', '+919555555555', $1, FALSE, 'active')
       RETURNING id`,
      [dealerHash]
    );
    await db.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, dealer_id, status)
       VALUES ($1, $2, 'DEALER', $3, 'active')`,
      [tenantAId, dUser.rows[0]!.id, dealerA1Id]
    );

    const dLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'dealer1@alpha.test', password: 'DealerOne!2026#Secure' })
      .expect(200);
    dealerA1Token = dLogin.body.accessToken;
  });

  afterAll(async () => {
    await db.close();
  });

  const allTenEndpoints = [
    'products',
    'dealers',
    'sales-records',
    'inventory',
    'orders',
    'payments',
    'invoices',
    'tally-uploads',
    'ml-models',
    'forecasts',
  ] as const;

  it('blocks Distributor A from listing or directly fetching any of Distributor B’s 10 protected resources', async () => {
    for (const resource of allTenEndpoints) {
      const targetId = tenantBResources[resource]!;

      // 1. List endpoint must only return Tenant A rows, never Tenant B's ID
      const listRes = await request(app)
        .get(`/api/v1/${resource}`)
        .set('Authorization', `Bearer ${distAToken}`)
        .expect(200);

      const rows = listRes.body.data as Array<{ id: string; tenant_id: string }>;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.tenant_id === tenantAId)).toBe(true);
      expect(rows.some((r) => r.id === targetId)).toBe(false);

      // 2. Direct IDOR lookup by Tenant B's exact UUID must return 404
      await request(app)
        .get(`/api/v1/${resource}/${targetId}`)
        .set('Authorization', `Bearer ${distAToken}`)
        .expect(404);
    }
  });

  it('rejects cross-tenant spoofing via X-Tenant-Id header or query param and writes audit log', async () => {
    const res = await request(app)
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${distAToken}`)
      .set('X-Tenant-Id', tenantBId)
      .expect(403);

    expect(res.body.error).toBe('CROSS_TENANT_ACCESS_DENIED');

    await request(app)
      .get(`/api/v1/orders?tenantId=${tenantBId}`)
      .set('Authorization', `Bearer ${distAToken}`)
      .expect(403);

    const auditRes = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${distAToken}`)
      .expect(200);

    const spoofLogs = (auditRes.body.data as Array<{ action: string }>).filter(
      (a) => a.action === 'SECURITY_CROSS_TENANT_SPOOF_ATTEMPT'
    );
    expect(spoofLogs.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces PostgreSQL RLS at the database layer even if a query omits WHERE tenant_id', async () => {
    const allTenTables = [
      'products',
      'dealers',
      'sales_records',
      'inventory_items',
      'orders',
      'payments',
      'invoices',
      'tally_uploads',
      'ml_models',
      'forecasts',
    ];

    for (const table of allTenTables) {
      const rows = await db.withRlsTransaction(
        { tenantId: tenantAId, role: ROLES.DISTRIBUTOR },
        async (tx) => {
          // Intentionally OMIT WHERE tenant_id to simulate a developer bug!
          const r = await tx.query<{ tenant_id: string }>(`SELECT tenant_id FROM ${table}`);
          return r.rows;
        }
      );

      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.tenant_id === tenantAId)).toBe(true);
    }
  });

  it('fails closed in PostgreSQL RLS when tenant context is unset and blocks cross-tenant INSERT', async () => {
    // Unset tenantId -> must return 0 rows
    const emptyRows = await db.withRlsTransaction(
      { tenantId: null, role: ROLES.DISTRIBUTOR },
      async (tx) => {
        const r = await tx.query('SELECT id FROM products');
        return r.rows;
      }
    );
    expect(emptyRows).toHaveLength(0);

    // Attempting to INSERT a row with Tenant B's tenant_id while authenticated as Tenant A must fail with 42501
    await expect(
      db.withRlsTransaction(
        { tenantId: tenantAId, role: ROLES.DISTRIBUTOR },
        async (tx) => {
          await tx.query(
            `INSERT INTO products (tenant_id, sku, name, category, base_price)
             VALUES ($1, 'EVIL-SKU', 'Injected Product', 'Other', 100)`,
            [tenantBId]
          );
        }
      )
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('enforces Dealer-to-Dealer IDOR isolation and blocks dealers from distributor-only resources', async () => {
    // Dealer A1 cannot read Dealer A2's order, invoice, payment, or dealer record
    await request(app)
      .get(`/api/v1/orders/${dealerA2OrderId}`)
      .set('Authorization', `Bearer ${dealerA1Token}`)
      .expect(404);

    await request(app)
      .get(`/api/v1/invoices/${dealerA2InvoiceId}`)
      .set('Authorization', `Bearer ${dealerA1Token}`)
      .expect(404);

    await request(app)
      .get(`/api/v1/payments/${dealerA2PaymentId}`)
      .set('Authorization', `Bearer ${dealerA1Token}`)
      .expect(404);

    await request(app)
      .get(`/api/v1/dealers/${dealerA2Id}`)
      .set('Authorization', `Bearer ${dealerA1Token}`)
      .expect(404);

    // Dealer A1 cannot place an order on behalf of Dealer A2
    await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${dealerA1Token}`)
      .send({
        orderNumber: 'SPOOF-ORD-99',
        dealerId: dealerA2Id,
        grandTotal: 1000,
      })
      .expect(403);

    // Dealer A1 cannot access distributor-only assets (tally, ml-models, forecasts, sales, audit-logs)
    for (const forbidden of [
      '/api/v1/tally-uploads',
      '/api/v1/ml-models',
      '/api/v1/forecasts',
      '/api/v1/sales-records',
      '/api/v1/audit-logs',
    ]) {
      await request(app)
        .get(forbidden)
        .set('Authorization', `Bearer ${dealerA1Token}`)
        .expect(403);
    }
  });

  it('enforces append-only immutability on audit_logs at the database privilege level', async () => {
    await expect(
      db.withRlsTransaction(
        { tenantId: tenantAId, role: ROLES.DISTRIBUTOR },
        async (tx) => {
          await tx.query('DELETE FROM audit_logs');
        }
      )
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      db.withRlsTransaction(
        { tenantId: tenantAId, role: ROLES.DISTRIBUTOR },
        async (tx) => {
          await tx.query("UPDATE audit_logs SET outcome = 'SUCCESS'");
        }
      )
    ).rejects.toMatchObject({ code: '42501' });
  });
});
