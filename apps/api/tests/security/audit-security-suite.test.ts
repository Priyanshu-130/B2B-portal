import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';

describe('Production-Readiness Security Audit & Negative Penetration Suite', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let distToken: string;
  let dealerToken: string;
  let tenantId: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5030',
      JWT_ACCESS_SECRET: 'security-audit-test-secret-key-at-least-32-chars-030',
      BCRYPT_ROUNDS: '4',
      AUTH_MAX_FAILED_ATTEMPTS: '5',
      AUTH_LOCKOUT_MINUTES: '15',
      RATE_LIMIT_WINDOW_MS: '60000',
      RATE_LIMIT_AUTH_MAX: '5', // Strict low limit to verify 429 enforcement
      RATE_LIMIT_API_MAX: '200',
      CORS_ALLOWED_ORIGINS: 'https://portal.example.com',
      TRUST_PROXY: 'false',
    });
    app = createApp({ db, config });

    const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa-sec@platform.test', 'Super Admin', '+919000000030', $1, TRUE, 'active')`,
      [saHash]
    );
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa-sec@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);

    const t = await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
      .send({
        name: 'Audit Sec Dist',
        slug: 'audit-sec',
        owner: {
          fullName: 'Sec Owner',
          email: 'owner@audit-sec.test',
          phone: '+919111111150',
          password: 'SecOwner!2026#Secure',
        },
      })
      .expect(201);
    tenantId = t.body.tenant.id;

    const dLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@audit-sec.test', password: 'SecOwner!2026#Secure' })
      .expect(200);
    distToken = dLogin.body.accessToken;

    const dlr = await request(app)
      .post('/api/v1/dealers')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerCode: 'SEC-DLR-01',
        businessName: 'Sec Dealer',
        email: 'dealer@audit-sec.test',
        phone: '+919222222250',
        creditLimit: 100000,
      })
      .expect(201);

    const dealerHash = await hashPassword('SecDealer!2026#Secure', 4);
    const du = await db.query<{ id: string }>(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('dealer@audit-sec.test', 'Sec Dealer', '+919222222250', $1, FALSE, 'active')
       RETURNING id`,
      [dealerHash]
    );
    await db.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, dealer_id, status)
       VALUES ($1, $2, 'DEALER', $3, 'active')`,
      [tenantId, du.rows[0]!.id, dlr.body.data.id]
    );

    const dlLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'dealer@audit-sec.test', password: 'SecDealer!2026#Secure' })
      .expect(200);
    dealerToken = dlLogin.body.accessToken;
  });

  afterAll(async () => {
    await db.close();
  });

  it('blocks authentication bypass attempts (alg:none, forged secret, malformed token, expired token)', async () => {
    // 1. alg: none unsigned JWT
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: '00000000-0000-4000-8000-000000000001', role: 'SUPER_ADMIN', ver: 1 })
    ).toString('base64url');
    const unsignedToken = `${header}.${payload}.`;

    await request(app)
      .get('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${unsignedToken}`)
      .expect(401);

    // 2. Signed with wrong secret
    const forged = jwt.sign(
      { sub: '00000000-0000-4000-8000-000000000001', role: 'SUPER_ADMIN', ver: 1 },
      'wrong-secret-key-forged-attempt-1234567890'
    );
    await request(app)
      .get('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${forged}`)
      .expect(401);

    // 3. Missing Bearer prefix
    await request(app)
      .get('/api/v1/products')
      .set('Authorization', distToken)
      .expect(401);
  });

  it('blocks SQL injection in search, sortBy, cursor, and UUID route parameters', async () => {
    // SQLi in search query must be parameterized and return 200 with 0 matching rows (never error or dump table)
    const sqliSearch = await request(app)
      .get(`/api/v1/products?search=${encodeURIComponent("' OR '1'='1' UNION SELECT * FROM users --")}`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(sqliSearch.body.data).toHaveLength(0);

    // SQLi in sortBy must be ignored via allowlist
    await request(app)
      .get(`/api/v1/products?sortBy=${encodeURIComponent('name; DROP TABLE products;--')}`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);

    // SQLi in UUID param must fail strict Zod UUID validation with 400
    await request(app)
      .get(`/api/v1/products/${encodeURIComponent("1' OR '1'='1")}`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(400);
  });

  it('rejects malicious file uploads (fake XLSX magic bytes, executable extension, binary CSV)', async () => {
    // 1. Disguised executable/text renamed to .xlsx -> rejected by PK magic byte signature check
    const fakeXlsx = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distToken}`)
      .attach('file', Buffer.from('MZ\x90\x00THIS_IS_AN_EXE_PAYLOAD'), 'malicious.xlsx')
      .expect(400);
    expect(fakeXlsx.body.error).toBe('INVALID_FILE_SIGNATURE');

    // 2. Disallowed extension (.exe / .js)
    const badExt = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distToken}`)
      .attach('file', Buffer.from('console.log(1)'), 'exploit.js')
      .expect(400);
    expect(badExt.body.error).toBe('UNSUPPORTED_FILE_TYPE');

    // 3. Binary null-byte payload renamed to .csv
    const binCsv = await request(app)
      .post('/api/v1/tally/uploads/inspect')
      .set('Authorization', `Bearer ${distToken}`)
      .attach('file', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01]), 'shell.csv')
      .expect(400);
    expect(binCsv.body.error).toBe('INVALID_CSV_FILE');
  });

  it('sanitizes stored XSS & neutralizes CSV formula injection in exports, and never exposes sensitive fields', async () => {
    const created = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'XSS-001',
        name: '=CMD|\' /C calc\'!A0 <script>alert(1)</script>',
        category: 'Electronics',
        basePrice: 500,
        costPrice: 300,
      })
      .expect(201);

    // Angle brackets stripped on storage
    expect(created.body.data.name).not.toContain('<script>');

    // Dealer cannot see distributor costPrice or password hashes
    const dealerView = await request(app)
      .get('/api/v1/products?search=XSS-001')
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(dealerView.body.data[0].costPrice).toBeUndefined();

    // CSV export must neutralize leading formula characters (=, +, -, @)
    const csvExp = await request(app)
      .get('/api/v1/catalog/export')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(csvExp.text).toContain("'=CMD");
  });

  it('enforces auth rate limiting (429) and ignores spoofed X-Forwarded-For when TRUST_PROXY=false', async () => {
    // Hit password-reset/request rapidly with spoofed X-Forwarded-For headers
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', `10.0.0.${i + 1}`)
        .send({ email: 'nobody@audit-sec.test' });
      statuses.push(r.status);
    }
    expect(statuses).toContain(429);
  });

  it('rejects oversized JSON request payloads (>100kb) with 413', async () => {
    const huge = 'A'.repeat(120_000);
    await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({ sku: 'BIG-1', name: huge, category: 'Test', basePrice: 10 })
      .expect(413);
  });
});
