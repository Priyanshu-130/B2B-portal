import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import writeXlsxFile from 'write-excel-file/node';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';

describe('Tally Data Import Module (CSV & Excel, Custom Mapping, Dedup, Errors & Isolation)', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let distAToken: string;
  let distBToken: string;
  let tmpDir: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tally-test-'));

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5020',
      JWT_ACCESS_SECRET: 'tally-import-test-secret-key-at-least-32-chars-long-020',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_AUTH_MAX: '500',
      RATE_LIMIT_API_MAX: '1000',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      TALLY_UPLOAD_DIR: tmpDir,
    });
    app = createApp({ db, config });

    const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa-tally@platform.test', 'Super Admin', '+919000000020', $1, TRUE, 'active')`,
      [saHash]
    );
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa-tally@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);

    for (const [name, slug, email] of [
      ['Alpha Tally Dist', 'alpha-tally', 'owner@alpha-tally.test'],
      ['Beta Tally Dist', 'beta-tally', 'owner@beta-tally.test'],
    ] as const) {
      await request(app)
        .post('/api/v1/platform/tenants')
        .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
        .send({
          name,
          slug,
          owner: {
            fullName: name,
            email,
            phone: '+919111111130',
            password: 'TallyOwner!2026#Secure',
          },
        })
        .expect(201);
    }

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@alpha-tally.test', password: 'TallyOwner!2026#Secure' })
      .expect(200);
    distAToken = loginA.body.accessToken;

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@beta-tally.test', password: 'TallyOwner!2026#Secure' })
      .expect(200);
    distBToken = loginB.body.accessToken;
  });

  afterAll(async () => {
    await db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function waitForImportDone(token: string, uploadId: string) {
    for (let i = 0; i < 30; i++) {
      const res = await request(app)
        .get(`/api/v1/tally/uploads/${uploadId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const status = res.body.data.upload.status as string;
      if (['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'].includes(status)) {
        return res.body.data;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('Timed out waiting for Tally import job');
  }

  it('imports Tally CSV with custom column names, detects duplicates & invalid rows, saves mapping template, and supports retry', async () => {
    const csvContent = [
      'Part No.,Stock Item,Voucher Date,Billed Qty,Rate,State,Party Name',
      'INV-150,Inverter Battery 150Ah,15-Apr-26,10 Nos,"₹ 14,500.00",Bihar,Apex Electricals',
      'INV-150,Inverter Battery 150Ah,15-Apr-26,10 Nos,"₹ 14,500.00",Bihar,Apex Electricals', // Exact duplicate!
      'FAN-120,Ceiling Fan 1200mm,18/05/2026,25 PCS,2800,Bihar,Sharma Traders',
      'BAD-01,Broken Date Item,NOT-A-DATE,5,1000,Bihar,Test Party', // Invalid date!
      'BAD-02,Negative Qty Item,2026-06-01,-4,1000,Bihar,Test Party', // Invalid qty!
    ].join('\n');

    // 1. Upload & inspect columns
    const inspectRes = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distAToken}`)
      .attach('file', Buffer.from(csvContent, 'utf8'), 'tally-sales-q1.csv')
      .expect(201);

    const uploadId = inspectRes.body.data.upload.id as string;
    expect(inspectRes.body.data.detectedColumns).toContain('Stock Item');
    expect(inspectRes.body.data.suggestedMapping.product_name).toBe('Stock Item');
    expect(inspectRes.body.data.suggestedMapping.transaction_date).toBe('Voucher Date');

    // 2. Start mapped import & save reusable template
    await request(app)
      .post(`/api/v1/tally/uploads/${uploadId}/start`)
      .set('Authorization', `Bearer ${distAToken}`)
      .send({
        columnMapping: {
          sku: 'Part No.',
          product_name: 'Stock Item',
          transaction_date: 'Voucher Date',
          quantity_sold: 'Billed Qty',
          selling_price: 'Rate',
          region: 'State',
          dealer_code: 'Party Name',
        },
        saveTemplateName: 'Alpha TallyPrime Export',
      })
      .expect(202);

    const done = await waitForImportDone(distAToken, uploadId);
    expect(done.upload.status).toBe('COMPLETED_WITH_ERRORS');
    expect(done.upload.imported_rows).toBe(2);
    expect(done.upload.duplicate_rows).toBe(1);
    expect(done.upload.failed_rows).toBe(2);
    expect(done.errors).toHaveLength(2);

    // 3. Saved mapping template is retrievable
    const tplRes = await request(app)
      .get('/api/v1/tally/mappings')
      .set('Authorization', `Bearer ${distAToken}`)
      .expect(200);
    expect(tplRes.body.data).toHaveLength(1);
    expect(tplRes.body.data[0].template_name).toBe('Alpha TallyPrime Export');

    // 4. Retry does NOT duplicate already-imported rows (all 3 valid rows become duplicates!)
    await request(app)
      .post(`/api/v1/tally/uploads/${uploadId}/retry`)
      .set('Authorization', `Bearer ${distAToken}`)
      .expect(202);
    const retried = await waitForImportDone(distAToken, uploadId);
    expect(retried.upload.imported_rows).toBe(0);
    expect(retried.upload.duplicate_rows).toBe(3);

    // 5. Cross-tenant isolation: Distributor B cannot view Distributor A's upload, mappings, or sales records
    await request(app)
      .get(`/api/v1/tally/uploads/${uploadId}`)
      .set('Authorization', `Bearer ${distBToken}`)
      .expect(404);

    const distBSales = await request(app)
      .get('/api/v1/tally/sales-records')
      .set('Authorization', `Bearer ${distBToken}`)
      .expect(200);
    expect(distBSales.body.data).toHaveLength(0);
  });

  it('streams and imports Tally Excel (.xlsx) with completely different column structure for Distributor B', async () => {
    const xlsxPath = path.join(tmpDir, 'beta-tally.xlsx');
    await writeXlsxFile(
      [
        [
          { value: 'ItemCode', type: String },
          { value: 'ProductTitle', type: String },
          { value: 'BillDate', type: String },
          { value: 'UnitsSold', type: String },
          { value: 'UnitRate', type: String },
          { value: 'Zone', type: String },
        ],
        [
          { value: 'BETA-10', type: String },
          { value: 'Industrial Motor 5HP', type: String },
          { value: '2026-04-10', type: String },
          { value: 8, type: Number },
          { value: 18500, type: Number },
          { value: 'West', type: String },
        ],
        [
          { value: 'BETA-20', type: String },
          { value: 'Copper Winding Wire', type: String },
          { value: '12-05-2026', type: String },
          { value: 30, type: Number },
          { value: 950, type: Number },
          { value: 'West', type: String },
        ],
      ]
    ).toFile(xlsxPath);

    const inspectRes = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distBToken}`)
      .attach('file', xlsxPath)
      .expect(201);

    const uploadId = inspectRes.body.data.upload.id as string;
    expect(inspectRes.body.data.upload.file_format).toBe('XLSX');

    await request(app)
      .post(`/api/v1/tally/uploads/${uploadId}/start`)
      .set('Authorization', `Bearer ${distBToken}`)
      .send({
        columnMapping: {
          sku: 'ItemCode',
          product_name: 'ProductTitle',
          transaction_date: 'BillDate',
          quantity_sold: 'UnitsSold',
          selling_price: 'UnitRate',
          region: 'Zone',
        },
      })
      .expect(202);

    const done = await waitForImportDone(distBToken, uploadId);
    expect(done.upload.error_summary).toBeNull();
    expect(done.upload.status).toBe('COMPLETED');
    expect(done.upload.imported_rows).toBe(2);
    expect(done.upload.failed_rows).toBe(0);

    // Distributor A still only sees its own 2 Tally sales records
    const distASales = await request(app)
      .get('/api/v1/tally/sales-records')
      .set('Authorization', `Bearer ${distAToken}`)
      .expect(200);
    expect(distASales.body.data).toHaveLength(2);
    expect(
      (distASales.body.data as Array<{ product_sku: string }>).every(
        (r) => !r.product_sku.startsWith('BETA-')
      )
    ).toBe(true);
  });
});
