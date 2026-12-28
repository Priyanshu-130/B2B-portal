import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// Precomputed dummy bcrypt hash used when a user email is not found during login,
// reducing timing side-channels that reveal whether an account exists.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-timing-equalizer-value', 10);

export async function hashPassword(plain: string, rounds: number): Promise<string> {
  return bcrypt.hash(plain, rounds);
}

export async function verifyPassword(
  plain: string,
  hash: string | null
): Promise<boolean> {
  if (!hash) {
    await bcrypt.compare(plain, DUMMY_PASSWORD_HASH);
    return false;
  }
  return bcrypt.compare(plain, hash);
}

/**
 * Generates a cryptographically strong random opaque token (URL-safe base64).
 */
export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/**
 * Hashes opaque tokens (refresh tokens, password reset tokens, invitations)
 * with SHA-256 before storing in PostgreSQL so DB read compromise cannot replay tokens.
 */
export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Constant-time string comparison for CSRF tokens and secrets.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against itself to keep timing closer, then return false
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Enforces strong password policy:
 * - Minimum 12 characters, max 128
 * - At least 1 uppercase, 1 lowercase, 1 digit, 1 symbol
 */
export function validatePasswordStrength(password: string): string | null {
  if (password.length < 12) {
    return 'Password must be at least 12 characters long';
  }
  if (password.length > 128) {
    return 'Password must be at most 128 characters long';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one digit';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain at least one special character';
  }
  return null;
}
