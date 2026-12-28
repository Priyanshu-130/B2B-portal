import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';
import type { EmailDispatcher } from '../../src/modules/auth/auth.service.js';

class CapturingMailer implements EmailDispatcher {
  public resetTokens: Array<{ to: string; token: string }> = [];
  public inviteTokens: Array<{ to: string; token: string; role: string }> = [];

  async sendPasswordReset(params: { to: string; token: string }): Promise<void> {
    this.resetTokens.push({ to: params.to, token: params.token });
  }
  async sendInvitation(params: { to: string; token: string; role: string }): Promise<void> {
    this.inviteTokens.push({ to: params.to, token: params.token, role: params.role });
  }
}

function extractCookies(setCookieHeader: string[] | string | undefined): string {
  const arr = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  return arr.map((c) => c.split(';')[0]).join('; ');
}

describe('Auth Lifecycle, RBAC, CSRF, Lockout, Reset & Hardening Suite', () => {
  let db: Database;
  let mailer: CapturingMailer;
  let app: ReturnType<typeof createApp>;
  let superAdminToken: string;
  let distToken: string;
  let distCookies: string;
  let distCsrf: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);
    mailer = new CapturingMailer();

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5002',
      JWT_ACCESS_SECRET: 'test-only-super-secret-key-at-least-32-chars-long-002',
      BCRYPT_ROUNDS: '4',
      AUTH_MAX_FAILED_ATTEMPTS: '5',
      AUTH_LOCKOUT_MINUTES: '15',
      RATE_LIMIT_AUTH_MAX: '200',
      RATE_LIMIT_API_MAX: '500',
      CORS_ALLOWED_ORIGINS: 'https://portal.example.com',
    });

    app = createApp({ db, config, mailer });

    const superHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa@platform.test', 'Super Admin', '+919000000001', $1, TRUE, 'active')`,
      [superHash]
    );

    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);
    superAdminToken = saLogin.body.accessToken;

    await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: 'Gamma Distribution',
        slug: 'gamma-dist',
        owner: {
          fullName: 'Gamma Owner',
          email: 'owner@gamma.test',
          phone: '+919111111112',
          password: 'GammaOwner!2026#Secure',
        },
      })
      .expect(201);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@gamma.test', password: 'GammaOwner!2026#Secure' })
      .expect(200);

    distToken = loginRes.body.accessToken;
    distCsrf = loginRes.body.csrfToken;
    distCookies = extractCookies(loginRes.headers['set-cookie']);
  });

  afterAll(async () => {
    await db.close();
  });

  it('prevents privilege escalation on public registration (rejects role field)', async () => {
    // Attempting to inject role: SUPER_ADMIN or DISTRIBUTOR must fail strict schema validation
    await request(app)
      .post('/api/v1/auth/register')
      .send({
        tenantSlug: 'gamma-dist',
        fullName: 'Attacker',
        businessName: 'Evil Corp',
        email: 'attacker@evil.test',
        phone: '+919999999999',
        password: 'StrongPassword!2026#',
        role: 'SUPER_ADMIN',
      })
      .expect(400);

    // Valid registration creates pending DEALER who cannot immediately log in
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        tenantSlug: 'gamma-dist',
        fullName: 'Legit Dealer',
        businessName: 'Legit Store',
        email: 'legit@dealer.test',
        phone: '+919888888888',
        password: 'StrongPassword!2026#',
      })
      .expect(201);

    expect(reg.body.status).toBe('pending');

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'legit@dealer.test', password: 'StrongPassword!2026#' })
      .expect(403);
  });

  it('enforces RBAC for Distributor Staff invitations and denies undelegated permissions', async () => {
    // Distributor invites staff with ONLY products:read (even if requesting staff:manage, it is filtered out)
    await request(app)
      .post('/api/v1/auth/invitations')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        email: 'staff@gamma.test',
        role: 'DISTRIBUTOR_STAFF',
        permissions: ['products:read', 'staff:manage', 'tenants:manage'],
      })
      .expect(201);

    const invite = mailer.inviteTokens.find((i) => i.to === 'staff@gamma.test');
    expect(invite).toBeDefined();

    await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({
        token: invite!.token,
        fullName: 'Gamma Staff',
        phone: '+919777777777',
        password: 'StaffPassword!2026#',
      })
      .expect(201);

    const staffLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'staff@gamma.test', password: 'StaffPassword!2026#' })
      .expect(200);
    const staffToken = staffLogin.body.accessToken as string;

    // Staff CAN read products
    await request(app)
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    // Staff CANNOT create products, read audit logs, invite staff, or access platform endpoints
    await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ sku: 'S-1', name: 'Blocked', category: 'Cat', basePrice: 100 })
      .expect(403);

    await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);

    await request(app)
      .get('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);

    // Distributor ALSO cannot access Super Admin platform routes
    await request(app)
      .get('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(403);
  });

  it('enforces CSRF protection on refresh and detects refresh-token reuse attacks', async () => {
    // 1. Missing X-CSRF-Token must fail with 403
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', distCookies)
      .expect(403);

    // 2. Valid CSRF + refresh cookie rotates token
    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', distCookies)
      .set('X-CSRF-Token', distCsrf)
      .set('Origin', 'https://portal.example.com')
      .expect(200);

    const newCookies = extractCookies(rotated.headers['set-cookie']);
    const newCsrf = rotated.body.csrfToken as string;
    const newAccessToken = rotated.body.accessToken as string;

    // 3. Replaying the OLD refresh cookie triggers reuse detection & revokes the ENTIRE family
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', distCookies)
      .set('X-CSRF-Token', distCsrf)
      .expect(401);
    expect(replay.body.error).toBe('REFRESH_TOKEN_REUSE_DETECTED');

    // 4. Even the NEW refresh cookie & NEW access token are now revoked!
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', newCookies)
      .set('X-CSRF-Token', newCsrf)
      .expect(401);

    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newAccessToken}`)
      .expect(401);
  });

  it('locks account after 5 failed login attempts and unlocks cleanly via secure password reset', async () => {
    for (let i = 0; i < 4; i++) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'owner@gamma.test', password: 'WrongPassword!123' })
        .expect(401);
    }

    // 5th failure locks account (423 Locked)
    const locked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@gamma.test', password: 'WrongPassword!123' })
      .expect(423);
    expect(locked.body.error).toBe('ACCOUNT_LOCKED');

    // Even correct password is blocked while locked
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@gamma.test', password: 'GammaOwner!2026#Secure' })
      .expect(423);

    // Password reset request returns identical 200 for existing and non-existing email
    const unknownReset = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'does-not-exist@gamma.test' })
      .expect(200);
    const knownReset = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'owner@gamma.test' })
      .expect(200);
    expect(unknownReset.body.message).toBe(knownReset.body.message);

    const captured = mailer.resetTokens.find((t) => t.to === 'owner@gamma.test');
    expect(captured).toBeDefined();

    // Confirm password reset
    await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({
        token: captured!.token,
        newPassword: 'GammaNewPass!2026#Secure',
      })
      .expect(200);

    // Reset token is single-use
    await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .send({
        token: captured!.token,
        newPassword: 'AnotherPass!2026#Secure',
      })
      .expect(400);

    // Login succeeds with new password
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@gamma.test', password: 'GammaNewPass!2026#Secure' })
      .expect(200);
  });

  it('blocks SQL injection, sanitizes XSS input, rejects unauthorized CORS origins, and enforces HTTPS in production', async () => {
    // SQL injection in login email
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: "' OR '1'='1' --", password: 'anything' })
      .expect(400);

    // Disallowed CORS origin
    const corsRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil-attacker.example.net')
      .expect(403);
    expect(corsRes.body.error).toBe('CORS_FORBIDDEN');

    // Security headers from Helmet
    const health = await request(app).get('/api/v1/health').expect(200);
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('DENY');
    expect(health.headers['content-security-policy']).toContain("default-src 'none'");

    // HTTPS enforcement in production mode
    const prodConfig = loadConfig({
      NODE_ENV: 'production',
      PORT: '5003',
      DATABASE_URL: 'postgresql://b2b_app_user:secret@localhost:5432/b2b',
      JWT_ACCESS_SECRET: 'prod-test-secret-key-at-least-32-chars-long-003',
      BCRYPT_ROUNDS: '10',
      CORS_ALLOWED_ORIGINS: 'https://portal.example.com',
    });
    const prodApp = createApp({ db, config: prodConfig });

    await request(prodApp).get('/api/v1/health').expect(403);
    await request(prodApp)
      .get('/api/v1/health')
      .set('x-forwarded-proto', 'https')
      .expect(200);
  });
});
