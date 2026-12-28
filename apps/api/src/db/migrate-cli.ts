import 'dotenv/config';
import { createPgDatabase, runMigrations } from './database.js';

/**
 * Standalone database migration runner.
 * Always executes migrations separately from API server startup using
 * MIGRATION_DATABASE_URL (a dedicated schema-owner/migration role),
 * keeping the runtime API restricted to a non-superuser NOBYPASSRLS role.
 */
async function main() {
  const migrationUrl = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  if (!migrationUrl) {
    throw new Error(
      'MIGRATION_DATABASE_URL (or DATABASE_URL for local dev) is required to run migrations.'
    );
  }

  const ssl = process.env.DATABASE_SSL === 'true';
  const db = createPgDatabase(migrationUrl, ssl);

  try {
    console.log('[MIGRATE] Applying SQL migrations (001-006)...');
    await runMigrations(db);
    console.log('[MIGRATE] All SQL migrations applied successfully.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[MIGRATE] Fatal migration error:', err);
  process.exit(1);
});
