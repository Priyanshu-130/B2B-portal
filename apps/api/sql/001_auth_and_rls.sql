-- Production Multi-Tenant Auth, RBAC, Audit & Row-Level Security Schema
-- PostgreSQL 16+ (compatible with PGlite for automated integration/security tests)

-- 1. Create non-superuser application role (cannot bypass RLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'b2b_app_user') THEN
    CREATE ROLE b2b_app_user NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

-- 2. Tenants (Independent Distributors)
CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(180) NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE,
  gstin VARCHAR(20),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'onboarding')),
  settings JSONB NOT NULL DEFAULT '{"allowPublicDealerSignup": true}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Global Users (Authentication identities)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  password_hash TEXT NOT NULL,
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  token_version INTEGER NOT NULL DEFAULT 1,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'locked', 'disabled')),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

-- 4. Dealers (Scoped to a Distributor Tenant)
CREATE TABLE IF NOT EXISTS dealers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  dealer_code VARCHAR(64) NOT NULL,
  business_name VARCHAR(180) NOT NULL,
  gstin VARCHAR(20),
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  credit_limit NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'credit_hold', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, dealer_code)
);

CREATE INDEX IF NOT EXISTS idx_dealers_tenant_status ON dealers (tenant_id, status);

-- 5. Tenant Memberships (RBAC bindings per Tenant)
CREATE TABLE IF NOT EXISTS tenant_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(32) NOT NULL CHECK (role IN ('DISTRIBUTOR', 'DISTRIBUTOR_STAFF', 'DEALER')),
  dealer_id UUID REFERENCES dealers(id) ON DELETE SET NULL,
  permissions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, user_id),
  CONSTRAINT chk_dealer_membership_has_dealer CHECK (
    (role = 'DEALER' AND dealer_id IS NOT NULL) OR (role <> 'DEALER' AND dealer_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON tenant_memberships (user_id, status);
CREATE INDEX IF NOT EXISTS idx_memberships_tenant ON tenant_memberships (tenant_id, role);

-- 6. Refresh Tokens (Opaque hashed tokens with rotation family tracking)
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  membership_id UUID REFERENCES tenant_memberships(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  family_id UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by_id UUID REFERENCES refresh_tokens(id),
  ip_address VARCHAR(64),
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id, revoked_at);

-- 7. Password Reset Tokens (Single-use, hashed, short TTL)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens (user_id, used_at);

-- 8. Invitations (Controlled onboarding for Distributors, Staff, Dealers)
CREATE TABLE IF NOT EXISTS invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('DISTRIBUTOR', 'DISTRIBUTOR_STAFF', 'DEALER')),
  dealer_id UUID REFERENCES dealers(id) ON DELETE SET NULL,
  permissions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  invited_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Protected Distributor Domain Tables (All strictly tenant-isolated via RLS)
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  sku VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(120) NOT NULL,
  base_price NUMERIC(14, 2) NOT NULL CHECK (base_price >= 0),
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, sku)
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_code VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  on_hand_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0),
  reserved_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  reorder_threshold NUMERIC(14, 3) NOT NULL DEFAULT 10,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, product_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  order_number VARCHAR(40) NOT NULL,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  status VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'REJECTED', 'CANCELLED')),
  grand_total NUMERIC(14, 2) NOT NULL CHECK (grand_total >= 0),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, order_number)
);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  invoice_number VARCHAR(40) NOT NULL,
  order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  grand_total NUMERIC(14, 2) NOT NULL CHECK (grand_total >= 0),
  paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  payment_number VARCHAR(40) NOT NULL,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  invoice_id UUID REFERENCES invoices(id) ON DELETE RESTRICT,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_mode VARCHAR(24) NOT NULL CHECK (payment_mode IN ('NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'CASH')),
  reference_number VARCHAR(120),
  status VARCHAR(24) NOT NULL DEFAULT 'CLEARED' CHECK (status IN ('PENDING', 'CLEARED', 'BOUNCED', 'REVERSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, payment_number)
);

CREATE TABLE IF NOT EXISTS sales_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  sale_date DATE NOT NULL,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  units_sold NUMERIC(14, 3) NOT NULL CHECK (units_sold >= 0),
  net_revenue NUMERIC(14, 2) NOT NULL CHECK (net_revenue >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tally_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  file_name VARCHAR(255) NOT NULL,
  import_type VARCHAR(40) NOT NULL,
  s3_key TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED')),
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ml_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  model_version VARCHAR(40) NOT NULL,
  algorithm VARCHAR(64) NOT NULL DEFAULT 'LIGHTGBM_GLOBAL_HYBRID',
  artifact_s3_key TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('TRAINING', 'ACTIVE', 'ARCHIVED', 'FAILED')),
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  trained_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, model_version)
);

CREATE TABLE IF NOT EXISTS forecasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  model_id UUID NOT NULL REFERENCES ml_models(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  forecast_period_start DATE NOT NULL,
  horizon_days INTEGER NOT NULL DEFAULT 30,
  predicted_qty NUMERIC(14, 3) NOT NULL CHECK (predicted_qty >= 0),
  p10_qty NUMERIC(14, 3),
  p90_qty NUMERIC(14, 3),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Immutable Append-Only Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE RESTRICT,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(32),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(128),
  outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILURE')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64),
  user_agent TEXT,
  request_id VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action, created_at DESC);

-- =============================================================================
-- ROW-LEVEL SECURITY (RLS) POLICIES - FAIL-CLOSED TENANT & DEALER ISOLATION
-- =============================================================================

-- Grant minimal privileges to non-superuser application role
GRANT USAGE ON SCHEMA public TO b2b_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  tenants, users, dealers, tenant_memberships, refresh_tokens,
  password_reset_tokens, invitations, products, inventory_items,
  orders, invoices, payments, sales_records, tally_uploads,
  ml_models, forecasts
TO b2b_app_user;

-- Audit logs are strictly APPEND-ONLY for application role (no UPDATE or DELETE)
GRANT SELECT, INSERT ON audit_logs TO b2b_app_user;

-- Helper function: current tenant UUID (returns NULL if unset/empty -> fail closed)
CREATE OR REPLACE FUNCTION app_current_tenant_uuid() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION app_current_dealer_uuid() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_dealer_id', true), '')::uuid;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION app_current_role_text() RETURNS TEXT AS $$
  SELECT NULLIF(current_setting('app.current_role', true), '');
$$ LANGUAGE SQL STABLE;

-- Enable & FORCE RLS on all 10 distributor domain tables + invitations + audit_logs
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;

ALTER TABLE dealers ENABLE ROW LEVEL SECURITY;
ALTER TABLE dealers FORCE ROW LEVEL SECURITY;

ALTER TABLE sales_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_records FORCE ROW LEVEL SECURITY;

ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY;

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE tally_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE tally_uploads FORCE ROW LEVEL SECURITY;

ALTER TABLE ml_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE ml_models FORCE ROW LEVEL SECURITY;

ALTER TABLE forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecasts FORCE ROW LEVEL SECURITY;

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

-- Strict tenant-only policies
DROP POLICY IF EXISTS rls_products_tenant ON products;
CREATE POLICY rls_products_tenant ON products
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

DROP POLICY IF EXISTS rls_inventory_tenant ON inventory_items;
CREATE POLICY rls_inventory_tenant ON inventory_items
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

DROP POLICY IF EXISTS rls_sales_records_tenant ON sales_records;
CREATE POLICY rls_sales_records_tenant ON sales_records
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

DROP POLICY IF EXISTS rls_tally_uploads_tenant ON tally_uploads;
CREATE POLICY rls_tally_uploads_tenant ON tally_uploads
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

DROP POLICY IF EXISTS rls_ml_models_tenant ON ml_models;
CREATE POLICY rls_ml_models_tenant ON ml_models
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

DROP POLICY IF EXISTS rls_forecasts_tenant ON forecasts;
CREATE POLICY rls_forecasts_tenant ON forecasts
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

DROP POLICY IF EXISTS rls_invitations_tenant ON invitations;
CREATE POLICY rls_invitations_tenant ON invitations
  FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

-- Tenant + Dealer-level isolation (prevents Dealer A from seeing Dealer B under same distributor)
DROP POLICY IF EXISTS rls_dealers_tenant_and_self ON dealers;
CREATE POLICY rls_dealers_tenant_and_self ON dealers
  FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR id = app_current_dealer_uuid())
  );

DROP POLICY IF EXISTS rls_orders_tenant_and_dealer ON orders;
CREATE POLICY rls_orders_tenant_and_dealer ON orders
  FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  );

DROP POLICY IF EXISTS rls_invoices_tenant_and_dealer ON invoices;
CREATE POLICY rls_invoices_tenant_and_dealer ON invoices
  FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  );

DROP POLICY IF EXISTS rls_payments_tenant_and_dealer ON payments;
CREATE POLICY rls_payments_tenant_and_dealer ON payments
  FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  );

-- Audit log RLS: Super Admin can read all; tenant roles can only read their own tenant's logs
DROP POLICY IF EXISTS rls_audit_logs_select ON audit_logs;
CREATE POLICY rls_audit_logs_select ON audit_logs
  FOR SELECT TO b2b_app_user
  USING (
    app_current_role_text() = 'SUPER_ADMIN'
    OR (tenant_id IS NOT NULL AND tenant_id = app_current_tenant_uuid())
  );

DROP POLICY IF EXISTS rls_audit_logs_insert ON audit_logs;
CREATE POLICY rls_audit_logs_insert ON audit_logs
  FOR INSERT TO b2b_app_user
  WITH CHECK (
    app_current_role_text() = 'SUPER_ADMIN'
    OR tenant_id IS NULL
    OR tenant_id = app_current_tenant_uuid()
  );
