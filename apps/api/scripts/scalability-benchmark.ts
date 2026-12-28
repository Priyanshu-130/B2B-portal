import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createPgliteTestDatabase } from '../src/db/pglite-adapter.js';
import { runMigrations } from '../src/db/database.js';
import { loadConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/security/crypto.js';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]! * 100) / 100;
}

async function main() {
  const db = await createPgliteTestDatabase();
  await runMigrations(db);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-tally-'));

  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '5040',
    JWT_ACCESS_SECRET: 'benchmark-secret-key-at-least-32-characters-long-040',
    BCRYPT_ROUNDS: '4',
    RATE_LIMIT_AUTH_MAX: '10000',
    RATE_LIMIT_API_MAX: '10000',
    CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    TALLY_UPLOAD_DIR: tmpDir,
  });
  const app = createApp({ db, config });

  const startCpu = process.cpuUsage();
  const baseRssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);

  // 1. Provision 5 independent distributors
  const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
  await db.query(
    `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
     VALUES ('sa-bench@platform.test', 'Super Admin', '+919000000040', $1, TRUE, 'active')`,
    [saHash]
  );
  const saLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'sa-bench@platform.test', password: 'SuperAdmin!2026#Secure' });

  const tenants: Array<{ id: string; token: string }> = [];
  for (let t = 1; t <= 5; t++) {
    const res = await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
      .send({
        name: `Bench Distributor ${t}`,
        slug: `bench-dist-${t}`,
        owner: {
          fullName: `Owner ${t}`,
          email: `owner${t}@bench.test`,
          phone: `+91911111110${t}`,
          password: 'BenchOwner!2026#Secure',
        },
      });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: `owner${t}@bench.test`, password: 'BenchOwner!2026#Secure' });
    tenants.push({ id: res.body.tenant.id, token: login.body.accessToken });
  }

  // 2. Seed 100,000 products across 5 distributors (20,000 per distributor) via PostgreSQL generate_series
  const TOTAL_PRODUCTS = 100_000;
  const PER_TENANT = TOTAL_PRODUCTS / tenants.length;
  const tSeedStart = performance.now();
  for (let idx = 0; idx < tenants.length; idx++) {
    const tid = tenants[idx]!.id;
    await db.query(
      `INSERT INTO products (tenant_id, sku, barcode, name, category, subcategory, brand, base_price, gst_rate, is_active)
       SELECT $1::uuid,
              'SKU-' || $2 || '-' || g,
              'BC' || $2 || LPAD(g::text, 9, '0'),
              'Industrial Product ' || g || ' Series ' || (g % 50),
              (ARRAY['Batteries','Fans','Stabilizers','Wires','Switchgear','Lighting'])[1 + (g % 6)],
              'Sub-' || (g % 12),
              (ARRAY['V-Guard','Havells','Crompton','Schneider','Philips'])[1 + (g % 5)],
              (100 + (g % 5000))::numeric,
              18.00,
              TRUE
       FROM generate_series(1, $3) AS g`,
      [tid, idx + 1, PER_TENANT]
    );
  }
  const seedMs = Math.round(performance.now() - tSeedStart);
  const afterSeedRssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);

  // Analyze tables so PostgreSQL planner uses indexes accurately
  await db.exec('ANALYZE products;');

  const dist1 = tenants[0]!;

  // 3. Compare Keyset Cursor Pagination vs Deep OFFSET Pagination (page=500 -> OFFSET 9980)
  const tKeyset1 = performance.now();
  const p1 = await request(app)
    .get('/api/v1/products?limit=20')
    .set('Authorization', `Bearer ${dist1.token}`);
  const keysetPage1Ms = Math.round((performance.now() - tKeyset1) * 100) / 100;

  const tKeyset2 = performance.now();
  await request(app)
    .get(`/api/v1/products?limit=20&cursor=${encodeURIComponent(p1.body.nextCursor)}`)
    .set('Authorization', `Bearer ${dist1.token}`);
  const keysetCursorMs = Math.round((performance.now() - tKeyset2) * 100) / 100;

  const tDeepOffset = performance.now();
  await request(app)
    .get('/api/v1/products?limit=20&page=500')
    .set('Authorization', `Bearer ${dist1.token}`);
  const deepOffsetMs = Math.round((performance.now() - tDeepOffset) * 100) / 100;

  // 4. 30 Concurrent Product Searches across distributors
  const searchLatencies: number[] = [];
  const tSearchStart = performance.now();
  await Promise.all(
    Array.from({ length: 30 }).map(async (_, i) => {
      const tenant = tenants[i % tenants.length]!;
      const t0 = performance.now();
      await request(app)
        .get(`/api/v1/products?limit=12&category=Batteries&search=Series+${i % 10}`)
        .set('Authorization', `Bearer ${tenant.token}`);
      searchLatencies.push(performance.now() - t0);
    })
  );
  const totalConcurrentSearchMs = Math.round(performance.now() - tSearchStart);
  searchLatencies.sort((a, b) => a - b);

  // 5. Concurrent Dealer Orders Stress Test (20 concurrent acceptances for 15 available units)
  const dealerRes = await request(app)
    .post('/api/v1/dealers')
    .set('Authorization', `Bearer ${dist1.token}`)
    .send({
      dealerCode: 'BENCH-DLR-1',
      businessName: 'Bench Dealer 1',
      email: 'benchdealer@bench.test',
      phone: '+919555555555',
      creditLimit: 500000,
    });
  const hotProd = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${dist1.token}`)
    .send({
      sku: 'HOT-BENCH-01',
      name: 'Hot Concurrent SKU',
      category: 'Batteries',
      basePrice: 1000,
      initialStock: 15,
      reorderThreshold: 3,
    });

  const orderIds: string[] = [];
  for (let i = 0; i < 20; i++) {
    const o = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${dist1.token}`)
      .send({
        dealerId: dealerRes.body.data.id,
        items: [{ productId: hotProd.body.data.id, quantity: 3 }],
      });
    orderIds.push(o.body.data.id);
  }

  const tConcStart = performance.now();
  const concResults = await Promise.all(
    orderIds.map((id) =>
      request(app)
        .post(`/api/v1/orders/${id}/accept`)
        .set('Authorization', `Bearer ${dist1.token}`)
        .send({ warehouseCode: 'MAIN' })
    )
  );
  const concOrderMs = Math.round(performance.now() - tConcStart);
  const concAccepted = concResults.filter((r) => r.status === 200).length;
  const concRejected = concResults.filter((r) => r.status === 409).length;

  // 6. Streaming Tally CSV Import (2,000 rows)
  const tallyRows = ['Part No.,Stock Item,Voucher Date,Billed Qty,Rate,State,Party Name'];
  for (let r = 1; r <= 2000; r++) {
    const m = String(1 + (r % 12)).padStart(2, '0');
    const d = String(1 + (r % 28)).padStart(2, '0');
    tallyRows.push(
      `TLY-${r % 200},Tally Item ${r % 200},2026-${m}-${d},${1 + (r % 25)},${500 + (r % 1000)},Maharashtra,Dealer-${r % 30}`
    );
  }
  const csvFile = path.join(tmpDir, 'tally-2000.csv');
  fs.writeFileSync(csvFile, tallyRows.join('\n'), 'utf8');

  const rssBeforeTally = Math.round(process.memoryUsage().rss / 1024 / 1024);
  const tTallyStart = performance.now();
  const insp = await request(app)
    .post('/api/v1/tally/uploads/inspect')
    .set('Authorization', `Bearer ${dist1.token}`)
    .attach('file', csvFile);
  const upId = insp.body.data.upload.id as string;

  await request(app)
    .post(`/api/v1/tally/uploads/${upId}/start`)
    .set('Authorization', `Bearer ${dist1.token}`)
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
    });

  let tallyFinal: { status: string; imported_rows: number; duplicate_rows: number } | null = null;
  for (let i = 0; i < 120; i++) {
    const st = await request(app)
      .get(`/api/v1/tally/uploads/${upId}`)
      .set('Authorization', `Bearer ${dist1.token}`);
    if (['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'].includes(st.body.data.upload.status)) {
      tallyFinal = st.body.data.upload;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const tallyMs = Math.round(performance.now() - tTallyStart);
  const rssAfterTally = Math.round(process.memoryUsage().rss / 1024 / 1024);

  const cpuDelta = process.cpuUsage(startCpu);

  const report = {
    environment: {
      node: process.version,
      dbEngine: 'PGlite (in-process PostgreSQL WASM)',
      distributorsProvisioned: tenants.length,
    },
    productDataset: {
      totalProductsSeeded: TOTAL_PRODUCTS,
      productsPerDistributor: PER_TENANT,
      seedTimeMs: seedMs,
      keysetPage1LatencyMs: keysetPage1Ms,
      keysetCursorLatencyMs: keysetCursorMs,
      deepOffsetPage500LatencyMs: deepOffsetMs,
    },
    concurrentSearch30: {
      totalWallMs: totalConcurrentSearchMs,
      p50Ms: percentile(searchLatencies, 50),
      p95Ms: percentile(searchLatencies, 95),
      p99Ms: percentile(searchLatencies, 99),
    },
    concurrentOrders20: {
      availableUnits: 15,
      unitsPerOrder: 3,
      acceptedCount: concAccepted,
      rejectedConflictCount: concRejected,
      oversellOccurred: concAccepted !== 5,
      totalWallMs: concOrderMs,
    },
    tallyCsvImport2000: {
      status: tallyFinal?.status,
      importedRows: tallyFinal?.imported_rows,
      duplicateRows: tallyFinal?.duplicate_rows,
      wallTimeMs: tallyMs,
      rowsPerSec: Math.round((2000 / Math.max(1, tallyMs)) * 1000),
      rssDeltaMb: rssAfterTally - rssBeforeTally,
    },
    resources: {
      baseRssMb,
      afterSeedRssMb,
      peakEndRssMb: rssAfterTally,
      cpuUserMs: Math.round(cpuDelta.user / 1000),
      cpuSystemMs: Math.round(cpuDelta.system / 1000),
    },
  };

  console.log(JSON.stringify(report, null, 2));

  await db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
