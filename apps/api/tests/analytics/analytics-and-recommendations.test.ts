import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';
import { computeProcurementRecommendation } from '../../src/modules/analytics/analytics-recommendations.service.js';

describe('Business Analytics & Intelligent Inventory Recommendations Suite', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let distToken: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5025',
      JWT_ACCESS_SECRET: 'analytics-recommendations-test-secret-32-chars-025',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_AUTH_MAX: '500',
      RATE_LIMIT_API_MAX: '1000',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    });
    app = createApp({ db, config });

    const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa-ana@platform.test', 'Super Admin', '+919000000025', $1, TRUE, 'active')`,
      [saHash]
    );
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa-ana@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);

    await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
      .send({
        name: 'Smart Analytics Dist',
        slug: 'smart-analytics',
        owner: {
          fullName: 'Analytics Owner',
          email: 'owner@smart-analytics.test',
          phone: '+919111111140',
          password: 'AnalyticsOwner!2026#',
        },
      })
      .expect(201);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@smart-analytics.test', password: 'AnalyticsOwner!2026#' })
      .expect(200);
    distToken = login.body.accessToken;
  });

  afterAll(async () => {
    await db.close();
  });

  it('computes exact procurement formula accounting for safety stock, lead time, reserved stock, incoming stock, and open POs', () => {
    // Forecast=60, LeadTime=10d (3d extra -> ceil(60/30 * 3) = 6 buffer), Safety=12
    // Total=25, Reserved=10, Damaged=0 -> Available=15; Incoming=10; OpenPO=10
    // Net = 60 + 6 + 12 - 15 - 10 - 10 = 43
    const rec = computeProcurementRecommendation({
      productId: '00000000-0000-4000-8000-000000000001',
      sku: 'SKU-FAST',
      productName: 'Fast Inverter',
      category: 'Inverters',
      predictedNextMonthDemand: 60,
      p10Qty: 50,
      p90Qty: 72,
      demandTrend: 'GROWING',
      supplierLeadTimeDays: 10,
      productSafetyStock: 12,
      totalStock: 25,
      reservedStock: 10,
      damagedStock: 0,
      incomingStock: 10,
      openPurchaseOrderQty: 10,
    });

    expect(rec.predictedNextMonthDemand).toBe(60);
    expect(rec.availableStock).toBe(15);
    expect(rec.leadTimeBufferUnits).toBe(6);
    expect(rec.recommendedProcurementQty).toBe(43);
    expect(rec.riskStatus).toBe('SHORTAGE_RISK');
    expect(rec.explanation).toContain('not guaranteed sales');
    expect(rec.explanation).toContain('43 units');

    // Excess stock case: Forecast=10, Available=80 (> 3x demand)
    const excess = computeProcurementRecommendation({
      productId: '00000000-0000-4000-8000-000000000002',
      sku: 'SKU-EXCESS',
      productName: 'Slow Cooler',
      category: 'Coolers',
      predictedNextMonthDemand: 10,
      p10Qty: 8,
      p90Qty: 12,
      demandTrend: 'DECLINING',
      supplierLeadTimeDays: 5,
      productSafetyStock: 5,
      totalStock: 80,
      reservedStock: 0,
      damagedStock: 0,
      incomingStock: 0,
      openPurchaseOrderQty: 0,
    });
    expect(excess.recommendedProcurementQty).toBe(0);
    expect(excess.riskStatus).toBe('EXCESS_STOCK');
  });

  it('returns all 9 distributor business analytics dimensions and explainable ML inventory recommendations', async () => {
    const dealer = await request(app)
      .post('/api/v1/dealers')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerCode: 'ANA-DLR-01',
        businessName: 'Sunrise Electric Mart',
        email: 'sunrise@dealer.test',
        phone: '+919444444444',
        creditLimit: 300000,
      })
      .expect(201);
    const dealerId = dealer.body.data.id as string;

    const fastProd = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'ANA-FAST-01',
        name: 'Fast Selling Battery',
        category: 'Batteries',
        basePrice: 12000,
        initialStock: 10,
        reorderThreshold: 15,
      })
      .expect(201);
    const fastId = fastProd.body.data.id as string;

    const slowProd = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'ANA-SLOW-01',
        name: 'Slow Moving Heater',
        category: 'Heaters',
        basePrice: 6000,
        initialStock: 150,
        reorderThreshold: 5,
      })
      .expect(201);
    const slowId = slowProd.body.data.id as string;

    // Seed multi-quarter sales records
    for (const [date, units, rev] of [
      ['2026-02-15', 30, 360000],
      ['2026-05-15', 45, 540000],
      ['2026-11-15', 60, 720000],
    ] as const) {
      await request(app)
        .post('/api/v1/sales-records')
        .set('Authorization', `Bearer ${distToken}`)
        .send({ saleDate: date, productId: fastId, dealerId, unitsSold: units, netRevenue: rev })
        .expect(201);
    }

    // Seed unpaid invoice for pending payments analytics
    await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ invoiceNumber: 'ANA-INV-01', dealerId, grandTotal: 120000 })
      .expect(201);

    // Seed an open Purchase Order of 20 units for fastProd
    await request(app)
      .post('/api/v1/purchase-orders')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        supplierName: 'V-Guard Factory',
        items: [{ productId: fastId, orderedQty: 20, unitCost: 9500 }],
      })
      .expect(201);

    // Seed ML model + forecasts
    const model = await request(app)
      .post('/api/v1/ml-models')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        modelVersion: 'v202612-ana',
        algorithm: 'XGBOOST_DEMAND_V1',
        artifactS3Key: 'tenants/ana/ml/v1.joblib',
      })
      .expect(201);

    await request(app)
      .post('/api/v1/forecasts')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        modelId: model.body.data.id,
        productId: fastId,
        forecastPeriodStart: '2027-01-01',
        horizonDays: 30,
        predictedQty: 70,
      })
      .expect(201);

    await request(app)
      .post('/api/v1/forecasts')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        modelId: model.body.data.id,
        productId: slowId,
        forecastPeriodStart: '2027-01-01',
        horizonDays: 30,
        predictedQty: 5,
      })
      .expect(201);

    // 1. Verify Distributor Business Analytics
    const ana = await request(app)
      .get('/api/v1/analytics/business')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    expect(ana.body.monthlySales.length).toBeGreaterThanOrEqual(3);
    expect(ana.body.yearlySales.length).toBeGreaterThanOrEqual(1);
    expect(ana.body.bestSellingProducts[0].sku).toBe('ANA-FAST-01');
    expect(ana.body.slowMovingProducts.some((p: { sku: string }) => p.sku === 'ANA-SLOW-01')).toBe(true);
    expect(ana.body.dealerSales[0].dealerCode).toBe('ANA-DLR-01');
    expect(ana.body.regionSales.length).toBeGreaterThanOrEqual(1);
    expect(ana.body.seasonalPatterns.length).toBeGreaterThanOrEqual(3);
    expect(ana.body.pendingPayments.totalPending).toBe(120000);
    expect(ana.body.inventoryTurnover.turnoverRatio).toBeGreaterThan(0);

    // 2. Verify ML-Powered Inventory Recommendations
    const recs = await request(app)
      .get('/api/v1/recommendations/inventory')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    expect(recs.body.disclaimer).toContain('NOT guaranteed future sales');
    expect(recs.body.shortageRisks.some((r: { sku: string }) => r.sku === 'ANA-FAST-01')).toBe(true);
    expect(recs.body.excessStock.some((r: { sku: string }) => r.sku === 'ANA-SLOW-01')).toBe(true);

    const fastRec = recs.body.recommendations.find(
      (r: { sku: string }) => r.sku === 'ANA-FAST-01'
    );
    expect(fastRec.openPurchaseOrderQty).toBe(20);
    expect(fastRec.predictedNextMonthDemand).toBe(70);
    expect(fastRec.recommendedProcurementQty).toBeGreaterThan(0);
    expect(recs.body.seasonalRecommendations.length).toBeGreaterThan(0);
    expect(recs.body.dealerDemandTrends.length).toBeGreaterThan(0);
  });
});
