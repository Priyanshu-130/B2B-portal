import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import {
  runMigrations,
  verifyNonSuperuserRuntimeRole,
  type Database,
} from '../../src/db/database.js';

describe('PostgreSQL Migrations, Role Separation & FORCE RLS Verification', () => {
  let db: Database;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);
  });

  afterAll(async () => {
    await db.close();
  });

  it('applies all 6 SQL migrations idempotently without errors', async () => {
    await expect(runMigrations(db)).resolves.toBeUndefined();
  });

  it('enforces non-superuser NOBYPASSRLS attributes on b2b_app_user', async () => {
    const res = await db.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       FROM pg_roles
       WHERE rolname = 'b2b_app_user'`
    );
    expect(res.rows).toHaveLength(1);
    const role = res.rows[0]!;
    expect(role.rolsuper).toBe(false);
    expect(role.rolbypassrls).toBe(false);
    expect(role.rolcreatedb).toBe(false);
    expect(role.rolcreaterole).toBe(false);
  });

  it('rejects privileged superuser runtime connections via verifyNonSuperuserRuntimeRole', async () => {
    // Default PGlite session connects as postgres superuser; guard MUST refuse it in production.
    await expect(verifyNonSuperuserRuntimeRole(db)).rejects.toThrow(
      /Refusing to start in production with privileged DB role/
    );
  });

  it('enables FORCE ROW LEVEL SECURITY on all protected tenant tables', async () => {
    const expectedTables = [
      'products',
      'dealers',
      'sales_records',
      'inventory_items',
      'orders',
      'order_items',
      'payments',
      'payment_allocations',
      'invoices',
      'invoice_items',
      'fulfilments',
      'fulfilment_items',
      'stock_movements',
      'low_stock_alerts',
      'tally_uploads',
      'tally_sales_records',
      'tally_column_mappings',
      'tally_import_errors',
      'ml_models',
      'forecasts',
      'purchase_orders',
      'purchase_order_items',
      'notifications',
      'audit_logs',
    ];

    const res = await db.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class
       WHERE relname = ANY($1::text[])
       ORDER BY relname`,
      [expectedTables]
    );

    const foundNames = res.rows.map((r) => r.relname);
    for (const table of expectedTables) {
      expect(foundNames).toContain(table);
    }
    for (const row of res.rows) {
      expect(row.relrowsecurity, `${row.relname} must have RLS enabled`).toBe(true);
      expect(row.relforcerowsecurity, `${row.relname} must have FORCE RLS enabled`).toBe(true);
    }
  });
});
