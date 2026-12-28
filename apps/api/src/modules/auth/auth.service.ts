import crypto from 'node:crypto';
import type { AppConfig } from '../../config/env.js';
import type { Database } from '../../db/database.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  validatePasswordStrength,
  verifyPassword,
} from '../../security/crypto.js';
import {
  buildTotpUri,
  generateTotpSecret,
  verifyTotpCode,
} from '../../security/totp.js';
import { signAccessToken } from '../../security/jwt.js';
import {
  DELEGABLE_STAFF_PERMISSIONS,
  resolveEffectivePermissions,
  ROLES,
  type Permission,
  type Role,
} from '../../security/rbac.js';
import { sanitizeEmail, sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';

export interface EmailDispatcher {
  sendPasswordReset(params: { to: string; token: string; expiresAt: Date }): Promise<void>;
  sendInvitation(params: {
    to: string;
    token: string;
    role: string;
    tenantName: string;
    expiresAt: Date;
  }): Promise<void>;
}

export class NoopEmailDispatcher implements EmailDispatcher {
  async sendPasswordReset(): Promise<void> {
    // In production, wire to SES/Postmark/SMTP via environment credentials.
  }
  async sendInvitation(): Promise<void> {
    // In production, wire to SES/Postmark/SMTP via environment credentials.
  }
}

export class AuthError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly mailer: EmailDispatcher = new NoopEmailDispatcher()
  ) {}

  /**
   * Public dealer registration.
   * Security: NEVER accepts a client-supplied role. Always registers as DEALER
   * under an explicitly validated active tenant that allows public dealer signup.
   */
  async registerDealer(
    input: {
      tenantSlug: string;
      fullName: string;
      businessName: string;
      email: string;
      phone: string;
      password: string;
      gstin?: string;
    },
    meta: RequestMeta
  ) {
    const passwordErr = validatePasswordStrength(input.password);
    if (passwordErr) {
      throw new AuthError(400, 'WEAK_PASSWORD', passwordErr);
    }

    const email = sanitizeEmail(input.email);
    const fullName = sanitizeString(input.fullName);
    const businessName = sanitizeString(input.businessName);
    const phone = sanitizeString(input.phone);
    const tenantSlug = sanitizeString(input.tenantSlug).toLowerCase();
    const gstin = input.gstin ? sanitizeString(input.gstin).toUpperCase() : null;

    const passwordHash = await hashPassword(input.password, this.config.BCRYPT_ROUNDS);

    return this.db.withSystemTransaction(async (tx) => {
      const tenantRes = await tx.query<{
        id: string;
        status: string;
        settings: { allowPublicDealerSignup?: boolean };
      }>('SELECT id, status, settings FROM tenants WHERE slug = $1', [tenantSlug]);

      const tenant = tenantRes.rows[0];
      if (!tenant || tenant.status !== 'active') {
        throw new AuthError(404, 'TENANT_NOT_FOUND', 'Distributor not found or inactive.');
      }

      if (tenant.settings?.allowPublicDealerSignup === false) {
        throw new AuthError(
          403,
          'REGISTRATION_DISABLED',
          'Public dealer registration is disabled for this distributor. Please request an invitation.'
        );
      }

      const existingUser = await tx.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1',
        [email]
      );
      if (existingUser.rows.length > 0) {
        throw new AuthError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const userRes = await tx.query<{ id: string }>(
        `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
         VALUES ($1, $2, $3, $4, FALSE, 'active')
         RETURNING id`,
        [email, fullName, phone, passwordHash]
      );
      const userId = userRes.rows[0]!.id;

      const dealerCode = `DLR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const dealerRes = await tx.query<{ id: string }>(
        `INSERT INTO dealers (tenant_id, dealer_code, business_name, gstin, email, phone, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')
         RETURNING id`,
        [tenant.id, dealerCode, businessName, gstin, email, phone]
      );
      const dealerId = dealerRes.rows[0]!.id;

      await tx.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role, dealer_id, status)
         VALUES ($1, $2, 'DEALER', $3, 'pending')`,
        [tenant.id, userId, dealerId]
      );

      await this.audit.log(
        {
          tenantId: tenant.id,
          actorUserId: userId,
          actorRole: ROLES.DEALER,
          action: 'AUTH_DEALER_REGISTERED',
          entityType: 'dealer',
          entityId: dealerId,
          outcome: 'SUCCESS',
          metadata: { email, dealerCode },
          ...meta,
        },
        tx
      );

      return {
        userId,
        dealerId,
        dealerCode,
        status: 'pending',
        message: 'Registration submitted. Awaiting distributor approval.',
      };
    });
  }

  async login(
    input: { email: string; password: string; tenantSlug?: string; totpCode?: string },
    meta: RequestMeta
  ) {
    const email = sanitizeEmail(input.email);
    const tenantSlug = input.tenantSlug
      ? sanitizeString(input.tenantSlug).toLowerCase()
      : undefined;

    const userRes = await this.db.query<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      is_super_admin: boolean;
      token_version: number;
      failed_login_attempts: number;
      locked_until: string | null;
      status: string;
      mfa_enabled: boolean;
      mfa_secret: string | null;
    }>(
      `SELECT id, email, full_name, password_hash, is_super_admin,
              token_version, failed_login_attempts, locked_until, status,
              mfa_enabled, mfa_secret
       FROM users
       WHERE LOWER(email) = $1`,
      [email]
    );

    const user = userRes.rows[0];
    if (!user) {
      // Equalize timing against missing account enumeration
      await verifyPassword(input.password, null);
      await this.audit.log({
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        outcome: 'FAILURE',
        metadata: { reason: 'unknown_email' },
        ...meta,
      });
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (user.status === 'disabled') {
      await verifyPassword(input.password, null);
      throw new AuthError(403, 'ACCOUNT_DISABLED', 'Account is disabled.');
    }

    // Check active lockout window
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      await this.audit.log({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_BLOCKED_LOCKED',
        entityType: 'user',
        entityId: user.id,
        outcome: 'DENIED',
        metadata: { lockedUntil: user.locked_until },
        ...meta,
      });
      throw new AuthError(
        423,
        'ACCOUNT_LOCKED',
        'Account is temporarily locked due to repeated failed login attempts. Try again later.'
      );
    }

    const passwordValid = await verifyPassword(input.password, user.password_hash);
    if (!passwordValid) {
      const nextAttempts = user.failed_login_attempts + 1;
      const shouldLock = nextAttempts >= this.config.AUTH_MAX_FAILED_ATTEMPTS;
      const lockUntil = shouldLock
        ? new Date(Date.now() + this.config.AUTH_LOCKOUT_MINUTES * 60 * 1000)
        : null;

      await this.db.query(
        `UPDATE users
         SET failed_login_attempts = $1,
             locked_until = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [nextAttempts, lockUntil, user.id]
      );

      await this.audit.log({
        actorUserId: user.id,
        action: shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        outcome: 'FAILURE',
        metadata: { failedAttempts: nextAttempts, lockedUntil: lockUntil },
        ...meta,
      });

      if (shouldLock) {
        throw new AuthError(
          423,
          'ACCOUNT_LOCKED',
          'Account is temporarily locked due to repeated failed login attempts. Try again later.'
        );
      }

      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    // Enforce TOTP MFA when enabled on the account
    if (user.mfa_enabled && user.mfa_secret) {
      if (!input.totpCode) {
        throw new AuthError(
          401,
          'MFA_REQUIRED',
          'A 6-digit authenticator code (totpCode) is required for this account.'
        );
      }
      if (!verifyTotpCode(user.mfa_secret, input.totpCode)) {
        await this.audit.log({
          actorUserId: user.id,
          action: 'AUTH_MFA_FAILED',
          entityType: 'user',
          entityId: user.id,
          outcome: 'FAILURE',
          ...meta,
        });
        throw new AuthError(401, 'INVALID_MFA_CODE', 'Invalid authenticator code.');
      }
    }

    // Resolve role & tenant context
    let role: Role;
    let tenantId: string | null = null;
    let membershipId: string | null = null;
    let dealerId: string | null = null;
    let permissions: Permission[] = [];

    if (user.is_super_admin && !tenantSlug) {
      role = ROLES.SUPER_ADMIN;
      permissions = resolveEffectivePermissions(ROLES.SUPER_ADMIN);
    } else {
      const membershipSql = tenantSlug
        ? `SELECT m.id, m.tenant_id, m.role, m.dealer_id, m.permissions, m.status, t.status AS tenant_status
           FROM tenant_memberships m
           JOIN tenants t ON t.id = m.tenant_id
           WHERE m.user_id = $1 AND t.slug = $2`
        : `SELECT m.id, m.tenant_id, m.role, m.dealer_id, m.permissions, m.status, t.status AS tenant_status
           FROM tenant_memberships m
           JOIN tenants t ON t.id = m.tenant_id
           WHERE m.user_id = $1
           ORDER BY m.created_at ASC`;

      const membershipRes = await this.db.query<{
        id: string;
        tenant_id: string;
        role: Role;
        dealer_id: string | null;
        permissions: string[];
        status: string;
        tenant_status: string;
      }>(membershipSql, tenantSlug ? [user.id, tenantSlug] : [user.id]);

      const membership = membershipRes.rows[0];
      if (!membership) {
        throw new AuthError(
          403,
          'NO_TENANT_ACCESS',
          'No active distributor membership found for this account.'
        );
      }
      if (membership.status !== 'active' || membership.tenant_status !== 'active') {
        throw new AuthError(
          403,
          'MEMBERSHIP_INACTIVE',
          'Your account or distributor membership is not active yet.'
        );
      }

      role = membership.role;
      tenantId = membership.tenant_id;
      membershipId = membership.id;
      dealerId = membership.dealer_id;
      permissions = resolveEffectivePermissions(role, membership.permissions ?? []);
    }

    const rawRefreshToken = generateOpaqueToken(48);
    const refreshHash = sha256Hex(rawRefreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = new Date(
      Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    await this.db.withSystemTransaction(async (tx) => {
      await tx.query(
        `UPDATE users
         SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [user.id]
      );

      await tx.query(
        `INSERT INTO refresh_tokens (
           user_id, tenant_id, membership_id, token_hash, family_id, expires_at, ip_address, user_agent
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          user.id,
          tenantId,
          membershipId,
          refreshHash,
          familyId,
          expiresAt,
          meta.ipAddress,
          meta.userAgent,
        ]
      );

      await this.audit.log(
        {
          tenantId,
          actorUserId: user.id,
          actorRole: role,
          action: 'AUTH_LOGIN_SUCCESS',
          entityType: 'user',
          entityId: user.id,
          outcome: 'SUCCESS',
          metadata: { familyId },
          ...meta,
        },
        tx
      );
    });

    const accessToken = signAccessToken(
      {
        sub: user.id,
        tid: tenantId,
        mid: membershipId,
        did: dealerId,
        role,
        perms: permissions,
        ver: user.token_version,
      },
      this.config
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: this.config.JWT_ACCESS_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role,
        tenantId,
        dealerId,
        permissions,
      },
    };
  }

  /**
   * Rotates a refresh token.
   * Security: If an already-revoked refresh token is presented (replay attack),
   * the ENTIRE token family is immediately revoked and logged as a critical event.
   */
  async rotateRefreshToken(rawRefreshToken: string, meta: RequestMeta) {
    const tokenHash = sha256Hex(rawRefreshToken);

    const tokenRes = await this.db.query<{
      id: string;
      user_id: string;
      tenant_id: string | null;
      membership_id: string | null;
      family_id: string;
      expires_at: string;
      revoked_at: string | null;
    }>(
      `SELECT id, user_id, tenant_id, membership_id, family_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1`,
      [tokenHash]
    );

    const stored = tokenRes.rows[0];
    if (!stored) {
      throw new AuthError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token.');
    }

    // Reuse detection!
    if (stored.revoked_at) {
      await this.db.withSystemTransaction(async (tx) => {
        await tx.query(
          `UPDATE refresh_tokens SET revoked_at = NOW()
           WHERE family_id = $1 AND revoked_at IS NULL`,
          [stored.family_id]
        );
        await tx.query(
          'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
          [stored.user_id]
        );
        await this.audit.log(
          {
            tenantId: stored.tenant_id,
            actorUserId: stored.user_id,
            action: 'AUTH_REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'refresh_token_family',
            entityId: stored.family_id,
            outcome: 'DENIED',
            metadata: { replayedTokenId: stored.id },
            ...meta,
          },
          tx
        );
      });

      throw new AuthError(
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Session compromised and revoked. Please log in again.'
      );
    }

    if (new Date(stored.expires_at).getTime() <= Date.now()) {
      throw new AuthError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired.');
    }

    const userRes = await this.db.query<{
      id: string;
      email: string;
      full_name: string;
      is_super_admin: boolean;
      token_version: number;
      status: string;
    }>(
      'SELECT id, email, full_name, is_super_admin, token_version, status FROM users WHERE id = $1',
      [stored.user_id]
    );
    const user = userRes.rows[0];
    if (!user || user.status !== 'active') {
      throw new AuthError(401, 'ACCOUNT_INACTIVE', 'Account is not active.');
    }

    let role: Role;
    let dealerId: string | null = null;
    let permissions: Permission[] = [];

    if (stored.membership_id && stored.tenant_id) {
      const mRes = await this.db.query<{
        role: Role;
        dealer_id: string | null;
        permissions: string[];
        status: string;
        tenant_status: string;
      }>(
        `SELECT m.role, m.dealer_id, m.permissions, m.status, t.status AS tenant_status
         FROM tenant_memberships m
         JOIN tenants t ON t.id = m.tenant_id
         WHERE m.id = $1`,
        [stored.membership_id]
      );
      const m = mRes.rows[0];
      if (!m || m.status !== 'active' || m.tenant_status !== 'active') {
        throw new AuthError(403, 'MEMBERSHIP_INACTIVE', 'Membership is inactive.');
      }
      role = m.role;
      dealerId = m.dealer_id;
      permissions = resolveEffectivePermissions(role, m.permissions ?? []);
    } else if (user.is_super_admin) {
      role = ROLES.SUPER_ADMIN;
      permissions = resolveEffectivePermissions(ROLES.SUPER_ADMIN);
    } else {
      throw new AuthError(401, 'INVALID_SESSION', 'Invalid session context.');
    }

    const newRawRefreshToken = generateOpaqueToken(48);
    const newHash = sha256Hex(newRawRefreshToken);
    const newExpiresAt = new Date(
      Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    await this.db.withSystemTransaction(async (tx) => {
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO refresh_tokens (
           user_id, tenant_id, membership_id, token_hash, family_id, expires_at, ip_address, user_agent
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          user.id,
          stored.tenant_id,
          stored.membership_id,
          newHash,
          stored.family_id,
          newExpiresAt,
          meta.ipAddress,
          meta.userAgent,
        ]
      );
      const newTokenId = inserted.rows[0]!.id;

      await tx.query(
        'UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $1 WHERE id = $2',
        [newTokenId, stored.id]
      );
    });

    const accessToken = signAccessToken(
      {
        sub: user.id,
        tid: stored.tenant_id,
        mid: stored.membership_id,
        did: dealerId,
        role,
        perms: permissions,
        ver: user.token_version,
      },
      this.config
    );

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      expiresIn: this.config.JWT_ACCESS_TTL_SECONDS,
    };
  }

  async logout(
    rawRefreshToken: string | undefined,
    actorUserId: string | null,
    tenantId: string | null,
    revokeAllSessions: boolean,
    meta: RequestMeta
  ): Promise<void> {
    await this.db.withSystemTransaction(async (tx) => {
      if (rawRefreshToken) {
        const hash = sha256Hex(rawRefreshToken);
        const found = await tx.query<{ family_id: string; user_id: string }>(
          'SELECT family_id, user_id FROM refresh_tokens WHERE token_hash = $1',
          [hash]
        );
        const row = found.rows[0];
        if (row) {
          await tx.query(
            'UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL',
            [row.family_id]
          );
          actorUserId = actorUserId ?? row.user_id;
        }
      }

      if (revokeAllSessions && actorUserId) {
        await tx.query(
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
          [actorUserId]
        );
        await tx.query(
          'UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1',
          [actorUserId]
        );
      }

      await this.audit.log(
        {
          tenantId,
          actorUserId,
          action: revokeAllSessions ? 'AUTH_LOGOUT_ALL' : 'AUTH_LOGOUT',
          entityType: 'user',
          entityId: actorUserId,
          outcome: 'SUCCESS',
          ...meta,
        },
        tx
      );
    });
  }

  /**
   * Secure password reset request: always returns a generic response to prevent email enumeration.
   */
  async requestPasswordReset(emailInput: string, meta: RequestMeta): Promise<void> {
    const email = sanitizeEmail(emailInput);
    const userRes = await this.db.query<{ id: string; status: string }>(
      'SELECT id, status FROM users WHERE LOWER(email) = $1',
      [email]
    );
    const user = userRes.rows[0];
    if (!user || user.status === 'disabled') {
      return; // Silent return to prevent enumeration
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(
      Date.now() + this.config.PASSWORD_RESET_TTL_MINUTES * 60 * 1000
    );

    await this.db.withSystemTransaction(async (tx) => {
      // Invalidate any previous unused reset tokens for this user
      await tx.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [user.id]
      );

      await tx.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, ip_address)
         VALUES ($1, $2, $3, $4)`,
        [user.id, tokenHash, expiresAt, meta.ipAddress]
      );

      await this.audit.log(
        {
          actorUserId: user.id,
          action: 'AUTH_PASSWORD_RESET_REQUESTED',
          entityType: 'user',
          entityId: user.id,
          outcome: 'SUCCESS',
          ...meta,
        },
        tx
      );
    });

    await this.mailer.sendPasswordReset({ to: email, token: rawToken, expiresAt });
  }

  async confirmPasswordReset(
    input: { token: string; newPassword: string },
    meta: RequestMeta
  ): Promise<void> {
    const passwordErr = validatePasswordStrength(input.newPassword);
    if (passwordErr) {
      throw new AuthError(400, 'WEAK_PASSWORD', passwordErr);
    }

    const tokenHash = sha256Hex(input.token);
    const res = await this.db.query<{
      id: string;
      user_id: string;
      expires_at: string;
      used_at: string | null;
    }>(
      `SELECT id, user_id, expires_at, used_at
       FROM password_reset_tokens
       WHERE token_hash = $1`,
      [tokenHash]
    );

    const record = res.rows[0];
    if (
      !record ||
      record.used_at !== null ||
      new Date(record.expires_at).getTime() <= Date.now()
    ) {
      throw new AuthError(
        400,
        'INVALID_RESET_TOKEN',
        'Password reset token is invalid or has expired.'
      );
    }

    const newHash = await hashPassword(input.newPassword, this.config.BCRYPT_ROUNDS);

    await this.db.withSystemTransaction(async (tx) => {
      await tx.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [
        record.id,
      ]);
      await tx.query(
        `UPDATE users
         SET password_hash = $1,
             token_version = token_version + 1,
             failed_login_attempts = 0,
             locked_until = NULL,
             updated_at = NOW()
         WHERE id = $2`,
        [newHash, record.user_id]
      );
      await tx.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [record.user_id]
      );

      await this.audit.log(
        {
          actorUserId: record.user_id,
          action: 'AUTH_PASSWORD_RESET_COMPLETED',
          entityType: 'user',
          entityId: record.user_id,
          outcome: 'SUCCESS',
          ...meta,
        },
        tx
      );
    });
  }

  /**
   * Distributor invites DISTRIBUTOR_STAFF (with allowlisted delegable permissions) or DEALER.
   */
  async createInvitation(
    input: {
      tenantId: string;
      invitedBy: string;
      inviterRole: Role;
      email: string;
      role: 'DISTRIBUTOR_STAFF' | 'DEALER';
      dealerId?: string;
      permissions?: string[];
    },
    meta: RequestMeta
  ) {
    const email = sanitizeEmail(input.email);
    const sanitizedPerms =
      input.role === 'DISTRIBUTOR_STAFF'
        ? (input.permissions ?? []).filter((p) =>
            DELEGABLE_STAFF_PERMISSIONS.has(p as Permission)
          )
        : [];

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(
      Date.now() + this.config.INVITATION_TTL_HOURS * 60 * 60 * 1000
    );

    const tenantRes = await this.db.query<{ name: string }>(
      'SELECT name FROM tenants WHERE id = $1',
      [input.tenantId]
    );
    const tenantName = tenantRes.rows[0]?.name ?? 'Distributor';

    const invitationId = await this.db.withRlsTransaction(
      { tenantId: input.tenantId, role: input.inviterRole },
      async (tx) => {
        if (input.role === 'DEALER') {
          if (!input.dealerId) {
            throw new AuthError(400, 'DEALER_ID_REQUIRED', 'dealerId is required for dealer invitations.');
          }
          const dealerCheck = await tx.query<{ id: string }>(
            'SELECT id FROM dealers WHERE id = $1 AND tenant_id = $2',
            [input.dealerId, input.tenantId]
          );
          if (dealerCheck.rows.length === 0) {
            throw new AuthError(404, 'DEALER_NOT_FOUND', 'Dealer not found in your organization.');
          }
        }

        const inserted = await tx.query<{ id: string }>(
          `INSERT INTO invitations (
             tenant_id, email, role, dealer_id, permissions, token_hash, expires_at, invited_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            input.tenantId,
            email,
            input.role,
            input.dealerId ?? null,
            sanitizedPerms,
            tokenHash,
            expiresAt,
            input.invitedBy,
          ]
        );

        await this.audit.log(
          {
            tenantId: input.tenantId,
            actorUserId: input.invitedBy,
            actorRole: input.inviterRole,
            action: 'INVITATION_CREATED',
            entityType: 'invitation',
            entityId: inserted.rows[0]!.id,
            outcome: 'SUCCESS',
            metadata: { email, role: input.role, permissions: sanitizedPerms },
            ...meta,
          },
          tx
        );

        return inserted.rows[0]!.id;
      }
    );

    await this.mailer.sendInvitation({
      to: email,
      token: rawToken,
      role: input.role,
      tenantName,
      expiresAt,
    });

    return { invitationId, email, role: input.role, expiresAt };
  }

  async acceptInvitation(
    input: { token: string; fullName: string; phone: string; password: string },
    meta: RequestMeta
  ) {
    const passwordErr = validatePasswordStrength(input.password);
    if (passwordErr) {
      throw new AuthError(400, 'WEAK_PASSWORD', passwordErr);
    }

    const tokenHash = sha256Hex(input.token);
    const fullName = sanitizeString(input.fullName);
    const phone = sanitizeString(input.phone);
    const passwordHash = await hashPassword(input.password, this.config.BCRYPT_ROUNDS);

    return this.db.withSystemTransaction(async (tx) => {
      const invRes = await tx.query<{
        id: string;
        tenant_id: string;
        email: string;
        role: Role;
        dealer_id: string | null;
        permissions: string[];
        expires_at: string;
        accepted_at: string | null;
      }>('SELECT * FROM invitations WHERE token_hash = $1', [tokenHash]);

      const inv = invRes.rows[0];
      if (!inv || inv.accepted_at || new Date(inv.expires_at).getTime() <= Date.now()) {
        throw new AuthError(400, 'INVALID_INVITATION', 'Invitation is invalid or expired.');
      }

      const existing = await tx.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1',
        [inv.email.toLowerCase()]
      );

      let userId: string;
      if (existing.rows[0]) {
        userId = existing.rows[0].id;
      } else {
        const created = await tx.query<{ id: string }>(
          `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
           VALUES ($1, $2, $3, $4, FALSE, 'active')
           RETURNING id`,
          [inv.email.toLowerCase(), fullName, phone, passwordHash]
        );
        userId = created.rows[0]!.id;
      }

      await tx.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role, dealer_id, permissions, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (tenant_id, user_id) DO UPDATE
         SET role = EXCLUDED.role, dealer_id = EXCLUDED.dealer_id,
             permissions = EXCLUDED.permissions, status = 'active', updated_at = NOW()`,
        [inv.tenant_id, userId, inv.role, inv.dealer_id, inv.permissions]
      );

      await tx.query('UPDATE invitations SET accepted_at = NOW() WHERE id = $1', [inv.id]);

      await this.audit.log(
        {
          tenantId: inv.tenant_id,
          actorUserId: userId,
          actorRole: inv.role,
          action: 'INVITATION_ACCEPTED',
          entityType: 'invitation',
          entityId: inv.id,
          outcome: 'SUCCESS',
          metadata: { role: inv.role },
          ...meta,
        },
        tx
      );

      return { userId, tenantId: inv.tenant_id, role: inv.role };
    });
  }

  async setupMfa(userId: string, meta: RequestMeta) {
    const userRes = await this.db.query<{ email: string }>(
      'SELECT email FROM users WHERE id = $1',
      [userId]
    );
    const user = userRes.rows[0];
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'User not found.');
    }

    const secret = generateTotpSecret();
    const otpauthUri = buildTotpUri({ secret, accountName: user.email });

    await this.db.query(
      'UPDATE users SET mfa_secret = $1, updated_at = NOW() WHERE id = $2',
      [secret, userId]
    );

    await this.audit.log({
      actorUserId: userId,
      action: 'AUTH_MFA_SETUP_INITIATED',
      entityType: 'user',
      entityId: userId,
      outcome: 'SUCCESS',
      ...meta,
    });

    return { secret, otpauthUri };
  }

  async enableMfa(userId: string, totpCode: string, meta: RequestMeta) {
    const res = await this.db.query<{ mfa_secret: string | null }>(
      'SELECT mfa_secret FROM users WHERE id = $1',
      [userId]
    );
    const secret = res.rows[0]?.mfa_secret;
    if (!secret) {
      throw new AuthError(
        400,
        'MFA_NOT_INITIALIZED',
        'Call /auth/mfa/setup before enabling MFA.'
      );
    }
    if (!verifyTotpCode(secret, totpCode)) {
      throw new AuthError(400, 'INVALID_MFA_CODE', 'Invalid 6-digit authenticator code.');
    }

    await this.db.query(
      'UPDATE users SET mfa_enabled = TRUE, mfa_enabled_at = NOW(), updated_at = NOW() WHERE id = $1',
      [userId]
    );

    await this.audit.log({
      actorUserId: userId,
      action: 'AUTH_MFA_ENABLED',
      entityType: 'user',
      entityId: userId,
      outcome: 'SUCCESS',
      ...meta,
    });

    return { mfaEnabled: true };
  }

  async disableMfa(userId: string, totpCode: string, meta: RequestMeta) {
    const res = await this.db.query<{ mfa_enabled: boolean; mfa_secret: string | null }>(
      'SELECT mfa_enabled, mfa_secret FROM users WHERE id = $1',
      [userId]
    );
    const row = res.rows[0];
    if (!row?.mfa_enabled || !row.mfa_secret) {
      return { mfaEnabled: false };
    }
    if (!verifyTotpCode(row.mfa_secret, totpCode)) {
      throw new AuthError(400, 'INVALID_MFA_CODE', 'Invalid 6-digit authenticator code.');
    }

    await this.db.query(
      'UPDATE users SET mfa_enabled = FALSE, mfa_secret = NULL, mfa_enabled_at = NULL, updated_at = NOW() WHERE id = $1',
      [userId]
    );

    await this.audit.log({
      actorUserId: userId,
      action: 'AUTH_MFA_DISABLED',
      entityType: 'user',
      entityId: userId,
      outcome: 'SUCCESS',
      ...meta,
    });

    return { mfaEnabled: false };
  }
}
