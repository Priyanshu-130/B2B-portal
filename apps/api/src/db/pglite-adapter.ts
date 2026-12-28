import { PGlite } from '@electric-sql/pglite';
import type { Database, DbClient, TenantRlsContext } from './database.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuidOrEmpty(value: string | null | undefined, label: string): string {
  if (!value) return '';
  if (!UUID_REGEX.test(value)) {
    throw new Error(`Invalid UUID for ${label}`);
  }
  return value;
}

/**
 * In-process real PostgreSQL (via PGlite WASM) used exclusively for automated
 * security/integration tests when no external PostgreSQL server is configured.
 * Supports real PostgreSQL Row-Level Security (FORCE ROW LEVEL SECURITY + SET LOCAL ROLE).
 */
export async function createPgliteTestDatabase(): Promise<Database> {
  const pglite = new PGlite();
  await pglite.waitReady;

  // Serialize transactions on single-connection PGlite instance
  let txQueue: Promise<void> = Promise.resolve();

  function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = txQueue.then(fn, fn);
    txQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  return {
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      return runExclusive(async () => {
        const res = await pglite.query<T>(sql, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      });
    },
    async exec(sql: string) {
      await runExclusive(async () => {
        await pglite.exec(sql);
      });
    },
    async withRlsTransaction<T>(
      ctx: TenantRlsContext,
      fn: (tx: DbClient) => Promise<T>
    ): Promise<T> {
      return runExclusive(async () => {
        const safeTenantId = assertUuidOrEmpty(ctx.tenantId, 'tenantId');
        const safeDealerId = assertUuidOrEmpty(ctx.dealerId, 'dealerId');

        return pglite.transaction(async (pgTx) => {
          const tx: DbClient = {
            async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
              const res = await pgTx.query<R>(sql, params);
              return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
            },
          };

          await tx.query('SET LOCAL ROLE b2b_app_user');
          await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [
            safeTenantId,
          ]);
          await tx.query("SELECT set_config('app.current_role', $1, true)", [ctx.role]);
          await tx.query("SELECT set_config('app.current_dealer_id', $1, true)", [
            safeDealerId,
          ]);

          return fn(tx);
        });
      });
    },
    async withSystemTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      return runExclusive(async () => {
        return pglite.transaction(async (pgTx) => {
          const tx: DbClient = {
            async query<R = Record<string, unknown>>(sql: string, params?: unknown[]) {
              const res = await pgTx.query<R>(sql, params);
              return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
            },
          };
          return fn(tx);
        });
      });
    },
    async close() {
      await pglite.close();
    },
  };
}
