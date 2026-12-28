import jwt from 'jsonwebtoken';
import type { AppConfig } from '../config/env.js';
import type { Permission, Role } from './rbac.js';

export interface AccessTokenPayload {
  sub: string; // user_id
  tid: string | null; // active tenant_id (null for SUPER_ADMIN platform sessions)
  mid: string | null; // tenant_membership_id
  did: string | null; // dealer_id (non-null for DEALER role only)
  role: Role;
  perms: Permission[];
  ver: number; // user.token_version for instant revocation
}

export function signAccessToken(
  payload: AccessTokenPayload,
  config: AppConfig
): string {
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: config.JWT_ACCESS_TTL_SECONDS,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  });
}

export function verifyAccessToken(
  token: string,
  config: AppConfig
): AccessTokenPayload {
  const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'], // Prevent algorithm confusion ("none" / RS256->HS256)
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  });

  if (typeof decoded !== 'object' || decoded === null || !('sub' in decoded)) {
    throw new Error('Malformed access token payload');
  }

  return decoded as AccessTokenPayload;
}
