import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_SSL: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_ISSUER: z.string().min(1).default('b2b-distribution-api'),
  JWT_AUDIENCE: z.string().min(1).default('b2b-distribution-clients'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),

  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_API_MAX: z.coerce.number().int().min(10).default(120),

  CORS_ALLOWED_ORIGINS: z
    .string()
    .min(1, 'CORS_ALLOWED_ORIGINS must specify explicit allowed origins')
    .transform((val) =>
      val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    ),

  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(72),

  // Optional scale infrastructure (Redis & OpenSearch)
  REDIS_URL: z.string().optional(),
  OPENSEARCH_URL: z.string().url().optional(),
  OPENSEARCH_INDEX: z.string().default('b2b_products_v1'),
  OPENSEARCH_USERNAME: z.string().optional(),
  OPENSEARCH_PASSWORD: z.string().optional(),
  OUTBOX_RELAY_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(3000),

  // Tally uploads & ML Service internal authenticated communication
  TALLY_UPLOAD_DIR: z.string().optional(),
  TALLY_MAX_FILE_MB: z.coerce.number().int().min(1).max(250).default(50),
  ML_SERVICE_URL: z.string().url().optional(),
  ML_INTERNAL_API_SECRET: z.string().min(16).optional(),

  // Transactional Email Transport (Webhook/SES/Postmark)
  EMAIL_WEBHOOK_URL: z.string().url().optional(),
  EMAIL_API_KEY: z.string().min(8).optional(),
  EMAIL_FROM: z.string().email().default('no-reply@b2b-platform.local'),
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const cfg = parsed.data;

  // Fail-fast production guardrails
  if (cfg.NODE_ENV === 'production') {
    if (!cfg.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in production');
    }
    if (cfg.CORS_ALLOWED_ORIGINS.includes('*')) {
      throw new Error('Wildcard (*) CORS origin is forbidden in production');
    }
    if (cfg.BCRYPT_ROUNDS < 10) {
      throw new Error('BCRYPT_ROUNDS must be >= 10 in production');
    }
    if (cfg.JWT_ACCESS_SECRET.includes('REPLACE_WITH')) {
      throw new Error('Placeholder JWT_ACCESS_SECRET detected in production');
    }
  }

  return cfg;
}
