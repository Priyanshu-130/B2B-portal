import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
}

export interface TenantRlsContext {
  tenantId: string | null;
  role: 'SUPER_ADMIN' | 'DISTRIBUTOR' | 'DISTRIBUTOR_STAFF' | 'DEALER' | 'SYSTEM';
  dealerId?: string | null;
}

export interface Database {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  /**
   * Executes a callback inside a PostgreSQL transaction with non-superuser
   * role `b2b_app_user` and strict `SET LOCAL` RLS session variables.
   * When the transaction ends, SET LOCAL resets automatically (safe for connection pooling).
   */
  withRlsTransaction<T>(
    ctx: TenantRlsContext,
    fn: (tx: DbClient) => Promise<T>
  ): Promise<T>;
  /**
   * Executes a callback inside a system-level transaction (for auth lookup /
   * super-admin tenant provisioning). Still parameterized and transactional.
   */
  withSystemTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuidOrNull(value: string | null | undefined, label: string): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  if (!UUID_REGEX.test(value)) {
    throw new Error(`Invalid UUID for ${label}`);
  }
  return value;
}

async function applyRlsContext(tx: DbClient, ctx: TenantRlsContext): Promise<void> {
  const safeTenantId = assertUuidOrNull(ctx.tenantId, 'tenantId');
  const safeDealerId = assertUuidOrNull(ctx.dealerId, 'dealerId');

  await tx.query('SET LOCAL ROLE b2b_app_user');
  await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [safeTenantId]);
  await tx.query("SELECT set_config('app.current_role', $1, true)", [ctx.role]);
  await tx.query("SELECT set_config('app.current_dealer_id', $1, true)", [safeDealerId]);
}

export function createPgDatabase(connectionString: string, ssl = false): Database {
  const pool = new Pool({
    connectionString,
    ssl: ssl ? { rejectUnauthorized: true } : undefined,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return {
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async withRlsTransaction<T>(
      ctx: TenantRlsContext,
      fn: (tx: DbClient) => Promise<T>
    ): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx: DbClient = {
          async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
            const res = await client.query(sql, params);
            return { rows: res.rows as R[], rowCount: res.rowCount ?? 0 };
          },
        };
        await applyRlsContext(tx, ctx);
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async withSystemTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx: DbClient = {
          async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
            const res = await client.query(sql, params);
            return { rows: res.rows as R[], rowCount: res.rowCount ?? 0 };
          },
        };
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

async function resolveSqlDir(baseDir: string): Promise<string> {
  const candidates = [
    path.resolve(baseDir, '../sql'), // production build: dist/db -> dist/sql
    path.resolve(baseDir, '../../sql'), // dev/test: src/db -> sql
  ];
  for (const candidate of candidates) {
    try {
      await fs.access(path.join(candidate, '001_auth_and_rls.sql'));
      return candidate;
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    `Unable to locate SQL migrations directory. Checked: ${candidates.join(', ')}`
  );
}

export async function verifyNonSuperuserRuntimeRole(db: Database): Promise<void> {
  const res = await db.query<{
    current_user: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
  }>(
    `SELECT current_user, r.rolsuper, r.rolbypassrls
     FROM pg_roles r
     WHERE r.rolname = current_user`
  );
  const row = res.rows[0];
  if (!row) {
    throw new Error('Unable to inspect PostgreSQL runtime role privileges.');
  }
  if (row.rolsuper || row.rolbypassrls) {
    throw new Error(
      `Refusing to start in production with privileged DB role "${row.current_user}" (rolsuper=${row.rolsuper}, rolbypassrls=${row.rolbypassrls}). Use a dedicated NOSUPERUSER NOBYPASSRLS runtime account.`
    );
  }
}

export async function runMigrations(db: Database): Promise<void> {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const sqlDir = await resolveSqlDir(__dirname);

  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const migrationFiles = [
    '001_auth_and_rls.sql',
    '002_commerce_and_analytics.sql',
    '003_catalog_and_inventory.sql',
    '004_ordering_and_billing.sql',
    '005_tally_and_ml_pipeline.sql',
    '006_analytics_and_procurement.sql',
    '007_mfa_and_email.sql',
  ];
  for (const file of migrationFiles) {
    const existing = await db.query<{ version: string }>(
      'SELECT version FROM schema_migrations WHERE version = $1',
      [file]
    );
    if (existing.rows.length > 0) {
      continue;
    }
    const sqlPath = path.join(sqlDir, file);
    const sql = await fs.readFile(sqlPath, 'utf8');
    await db.exec(sql);
    await db.query(
      'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
      [file]
    );
  }
}
