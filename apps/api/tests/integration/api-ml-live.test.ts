import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mlServiceDir = path.resolve(__dirname, '../../../ml-service');
const pythonBin =
  process.platform === 'win32'
    ? path.join(mlServiceDir, '.venv', 'Scripts', 'python.exe')
    : path.join(mlServiceDir, '.venv', 'bin', 'python');

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr !== 'object') {
        srv.close(() => reject(new Error('Failed to bind ephemeral port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(url: string, timeoutMs = 25000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // retry until uvicorn is ready
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Python ML service did not become healthy at ${url} within ${timeoutMs}ms`);
}

function buildMultiMonthTallyCsv(
  skus: Array<{ sku: string; name: string; baseQty: number; price: number }>
): string {
  const rows: string[] = ['SKU,Product Name,Date,Qty,Rate,Category'];
  // 14 months of historical monthly sales so XGBoost has sufficient history & holdout
  const startYear = 2025;
  const startMonth = 1;
  for (let m = 0; m < 14; m++) {
    const year = startYear + Math.floor((startMonth - 1 + m) / 12);
    const month = ((startMonth - 1 + m) % 12) + 1;
    const mm = String(month).padStart(2, '0');
    for (const item of skus) {
      // Two invoices per month with gentle upward trend + seasonality
      const qty1 = item.baseQty + m * 2 + (month % 3);
      const qty2 = Math.max(5, Math.round(item.baseQty * 0.6) + m);
      rows.push(`${item.sku},${item.name},${year}-${mm}-05,${qty1},${item.price},Electricals`);
      rows.push(`${item.sku},${item.name},${year}-${mm}-20,${qty2},${item.price},Electricals`);
    }
  }
  return rows.join('\n');
}

describe('Live Two-Process Integration: TypeScript API <-> Python ML Service', () => {
  const mlSecret = 'live-integration-test-internal-secret-32chars!';
  let mlProc: ChildProcess | null = null;
  let mlUrl = '';
  let mlStorageDir = '';
  let uploadTmpDir = '';
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let distAToken = '';
  let distBToken = '';
  let distATenantId = '';
  let distBTenantId = '';

  beforeAll(async () => {
    if (!fs.existsSync(pythonBin)) {
      throw new Error(`Python ML virtualenv not found at ${pythonBin}`);
    }

    mlStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-ml-int-'));
    uploadTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2b-tally-int-'));
    const mlPort = await getFreePort();
    mlUrl = `http://127.0.0.1:${mlPort}`;

    mlProc = spawn(
      pythonBin,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(mlPort)],
      {
        cwd: mlServiceDir,
        env: {
          ...process.env,
          ML_INTERNAL_API_SECRET: mlSecret,
          ML_STORAGE_DIR: mlStorageDir,
          ENABLE_MONTHLY_SCHEDULER: 'false',
        },
        stdio: 'pipe',
      }
    );

    await waitForHealth(mlUrl, 60000);

    db = await createPgliteTestDatabase();
    await runMigrations(db);

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5099',
      JWT_ACCESS_SECRET: 'live-api-ml-integration-jwt-secret-min-32-chars-ok',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_AUTH_MAX: '500',
      RATE_LIMIT_API_MAX: '1000',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      TALLY_UPLOAD_DIR: uploadTmpDir,
      ML_SERVICE_URL: mlUrl,
      ML_INTERNAL_API_SECRET: mlSecret,
    });
    app = createApp({ db, config });

    // Seed Super Admin & 2 independent Distributors
    const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa-int@platform.test', 'Super Admin', '+919000000099', $1, TRUE, 'active')`,
      [saHash]
    );
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa-int@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);

    const createdTenants: string[] = [];
    for (const [name, slug, email] of [
      ['Alpha ML Distributor', 'alpha-ml-int', 'owner@alpha-ml.test'],
      ['Beta ML Distributor', 'beta-ml-int', 'owner@beta-ml.test'],
    ] as const) {
      const tRes = await request(app)
        .post('/api/v1/platform/tenants')
        .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
        .send({
          name,
          slug,
          owner: {
            fullName: name,
            email,
            phone: '+919111111199',
            password: 'DistOwner!2026#Secure',
          },
        })
        .expect(201);
      createdTenants.push(tRes.body.tenant.id as string);
    }
    distATenantId = createdTenants[0]!;
    distBTenantId = createdTenants[1]!;

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@alpha-ml.test', password: 'DistOwner!2026#Secure' })
      .expect(200);
    distAToken = loginA.body.accessToken;

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@beta-ml.test', password: 'DistOwner!2026#Secure' })
      .expect(200);
    distBToken = loginB.body.accessToken;
  }, 75000);

  afterAll(async () => {
    if (mlProc && !mlProc.killed) {
      mlProc.kill('SIGTERM');
    }
    if (db) {
      await db.close();
    }
    fs.rmSync(mlStorageDir, { recursive: true, force: true });
    fs.rmSync(uploadTmpDir, { recursive: true, force: true });
  });

  async function waitForImportDone(token: string, uploadId: string) {
    for (let i = 0; i < 60; i++) {
      const res = await request(app)
        .get(`/api/v1/tally/uploads/${uploadId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      if (res.body.data.upload.status !== 'PROCESSING') {
        return res.body.data;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('Tally import timed out');
  }

  it('rejects unauthenticated and wrong-token calls to the Python ML service', async () => {
    const noAuth = await fetch(`${mlUrl}/internal/v1/tenants/${distATenantId}/forecasts`);
    expect([401, 403]).toContain(noAuth.status);

    const wrongAuth = await fetch(`${mlUrl}/internal/v1/tenants/${distATenantId}/forecasts`, {
      headers: { 'X-Internal-Service-Token': 'wrong-secret-value' },
    });
    expect([401, 403]).toContain(wrongAuth.status);
  });

  it('runs Tally upload -> authenticated ML training -> demand prediction with strict distributor isolation', async () => {
    // 1. Upload & import 14-month Tally CSV for Distributor A
    const csvA = path.join(uploadTmpDir, 'dist-a-tally.csv');
    fs.writeFileSync(
      csvA,
      buildMultiMonthTallyCsv([
        { sku: 'DISTA-FAN-100', name: 'Alpha Ceiling Fan', baseQty: 40, price: 2400 },
        { sku: 'DISTA-BAT-200', name: 'Alpha Inverter Battery', baseQty: 20, price: 13500 },
      ])
    );

    const inspectA = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distAToken}`)
      .attach('file', csvA)
      .expect(201);
    const uploadA = inspectA.body.data.upload.id as string;

    await request(app)
      .post(`/api/v1/tally/uploads/${uploadA}/start`)
      .set('Authorization', `Bearer ${distAToken}`)
      .send({
        columnMapping: {
          sku: 'SKU',
          product_name: 'Product Name',
          transaction_date: 'Date',
          quantity_sold: 'Qty',
          selling_price: 'Rate',
        },
      })
      .expect(202);
    const doneA = await waitForImportDone(distAToken, uploadA);
    expect(doneA.upload.status).toBe('COMPLETED');
    expect(doneA.upload.imported_rows).toBe(56);

    // 2. Upload & import completely separate 14-month Tally CSV for Distributor B
    const csvB = path.join(uploadTmpDir, 'dist-b-tally.csv');
    fs.writeFileSync(
      csvB,
      buildMultiMonthTallyCsv([
        { sku: 'DISTB-MTR-900', name: 'Beta Industrial Motor', baseQty: 15, price: 19500 },
      ])
    );

    const inspectB = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distBToken}`)
      .attach('file', csvB)
      .expect(201);
    const uploadB = inspectB.body.data.upload.id as string;

    await request(app)
      .post(`/api/v1/tally/uploads/${uploadB}/start`)
      .set('Authorization', `Bearer ${distBToken}`)
      .send({
        columnMapping: {
          sku: 'SKU',
          product_name: 'Product Name',
          transaction_date: 'Date',
          quantity_sold: 'Qty',
          selling_price: 'Rate',
        },
      })
      .expect(202);
    const doneB = await waitForImportDone(distBToken, uploadB);
    expect(doneB.upload.status).toBe('COMPLETED');
    expect(doneB.upload.imported_rows).toBe(28);

    // 3. Explicitly trigger ML training via authenticated API <-> ML service for both distributors
    const trainA = await request(app)
      .post('/api/v1/forecasts/train')
      .set('Authorization', `Bearer ${distAToken}`)
      .expect(200);
    expect(trainA.body.data.status).toBe('TRAINED');
    expect(Array.isArray(trainA.body.data.forecasts)).toBe(true);
    expect(trainA.body.data.forecasts.length).toBeGreaterThan(0);

    const trainB = await request(app)
      .post('/api/v1/forecasts/train')
      .set('Authorization', `Bearer ${distBToken}`)
      .expect(200);
    expect(trainB.body.data.status).toBe('TRAINED');
    expect(Array.isArray(trainB.body.data.forecasts)).toBe(true);
    expect(trainB.body.data.forecasts.length).toBeGreaterThan(0);

    // 4. Verify distributor-specific model storage isolation on disk
    const tenantADir = path.join(mlStorageDir, 'tenants', distATenantId);
    const tenantBDir = path.join(mlStorageDir, 'tenants', distBTenantId);
    expect(fs.existsSync(path.join(tenantADir, 'registry.json'))).toBe(true);
    expect(fs.existsSync(path.join(tenantBDir, 'registry.json'))).toBe(true);

    // 5. Verify forecast SKU isolation: Distributor A only gets DISTA-* forecasts; Distributor B only DISTB-*
    const skusA = new Set(
      (trainA.body.data.forecasts as Array<{ product_id: string }>).map((f) => f.product_id)
    );
    const skusB = new Set(
      (trainB.body.data.forecasts as Array<{ product_id: string }>).map((f) => f.product_id)
    );
    expect(skusA.has('DISTA-FAN-100')).toBe(true);
    expect(skusA.has('DISTA-BAT-200')).toBe(true);
    expect(skusA.has('DISTB-MTR-900')).toBe(false);

    expect(skusB.has('DISTB-MTR-900')).toBe(true);
    expect(skusB.has('DISTA-FAN-100')).toBe(false);
    expect(skusB.has('DISTA-BAT-200')).toBe(false);
  }, 60000);
});
