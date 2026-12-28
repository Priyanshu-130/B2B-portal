import { describe, it, expect } from 'vitest';
import {
  buildTotpUri,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from '../../src/security/totp.js';
import { InMemoryJobQueue } from '../../src/infra/queue/job-queue.js';

describe('TOTP MFA & Persistent Queue Primitives', () => {
  it('generates and verifies RFC 6238 TOTP codes with drift window', () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBeGreaterThanOrEqual(32);

    const uri = buildTotpUri({ secret, accountName: 'admin@distributor.com' });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(`secret=${secret}`);

    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 30_000)).toBe(true); // +1 step drift
    expect(verifyTotpCode(secret, '000000', now)).toBe(false);
    expect(verifyTotpCode(secret, 'not-a-code', now)).toBe(false);
  });

  it('dispatches enqueued jobs asynchronously via InMemoryJobQueue', async () => {
    const queue = new InMemoryJobQueue();
    let received: { uploadId: string } | null = null;

    queue.registerHandler<{ uploadId: string }>('TALLY_FILE_IMPORT', async (payload) => {
      received = payload;
    });

    const jobId = await queue.enqueue('TALLY_FILE_IMPORT', 'tenant-1', {
      uploadId: 'upload-123',
    });
    expect(jobId).toBeTruthy();

    await new Promise((r) => setTimeout(r, 20));
    expect(received).toEqual({ uploadId: 'upload-123' });
  });
});
