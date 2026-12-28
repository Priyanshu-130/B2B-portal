-- Migration 005: Robust Tally Import Pipeline, Reusable Column Mappings,
-- Normalized Historical Sales Provenance, Deduplication, and ML Model Registry Extensions

-- 1. Reusable per-distributor Tally column mapping templates
CREATE TABLE IF NOT EXISTS tally_column_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  template_name VARCHAR(120) NOT NULL,
  file_format VARCHAR(16) NOT NULL CHECK (file_format IN ('CSV', 'XLSX')),
  column_map JSONB NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, template_name)
);

-- 2. Extend tally_uploads with progress tracking, file validation metadata, mapping, retry & provenance
ALTER TABLE tally_uploads
  ADD COLUMN IF NOT EXISTS file_format VARCHAR(16) NOT NULL DEFAULT 'CSV',
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS file_sha256 CHAR(64),
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS detected_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS column_mapping JSONB,
  ADD COLUMN IF NOT EXISTS total_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS processed_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS imported_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duplicate_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failed_rows INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS error_summary TEXT,
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

ALTER TABLE tally_uploads DROP CONSTRAINT IF EXISTS tally_uploads_status_check;
ALTER TABLE tally_uploads ADD CONSTRAINT tally_uploads_status_check
  CHECK (status IN (
    'UPLOADED', 'MAPPED', 'QUEUED', 'PROCESSING',
    'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'
  ));

-- 3. Row-level Tally import validation errors
CREATE TABLE IF NOT EXISTS tally_import_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tally_upload_id UUID NOT NULL REFERENCES tally_uploads(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  field_name VARCHAR(64),
  raw_value TEXT,
  error_message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tally_errors_upload
  ON tally_import_errors (tenant_id, tally_upload_id, row_number ASC);

-- 4. Normalized Tally Historical Sales Records (strictly tenant-isolated, deduplicated, provenance-tracked)
CREATE TABLE IF NOT EXISTS tally_sales_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  tally_upload_id UUID NOT NULL REFERENCES tally_uploads(id) ON DELETE RESTRICT,
  source_row_number INTEGER NOT NULL,
  dedup_hash CHAR(64) NOT NULL,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_sku VARCHAR(64) NOT NULL,
  product_name VARCHAR(255) NOT NULL,
  transaction_date DATE NOT NULL,
  quantity_sold NUMERIC(14, 3) NOT NULL CHECK (quantity_sold > 0),
  selling_price NUMERIC(14, 2) NOT NULL CHECK (selling_price >= 0),
  net_amount NUMERIC(14, 2) NOT NULL CHECK (net_amount >= 0),
  region VARCHAR(120),
  dealer_id UUID REFERENCES dealers(id) ON DELETE SET NULL,
  dealer_ref VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, dedup_hash)
);

CREATE INDEX IF NOT EXISTS idx_tally_sales_tenant_date
  ON tally_sales_records (tenant_id, transaction_date ASC);
CREATE INDEX IF NOT EXISTS idx_tally_sales_tenant_sku
  ON tally_sales_records (tenant_id, product_sku, transaction_date ASC);

-- 5. Extend ml_models and forecasts for chronological evaluation & richer predictions
ALTER TABLE ml_models
  ADD COLUMN IF NOT EXISTS mae NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS rmse NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS wape NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS baseline_wape NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS training_months INTEGER,
  ADD COLUMN IF NOT EXISTS promoted_at TIMESTAMPTZ;

ALTER TABLE forecasts
  ADD COLUMN IF NOT EXISTS product_sku VARCHAR(64),
  ADD COLUMN IF NOT EXISTS demand_trend VARCHAR(24) DEFAULT 'STABLE',
  ADD COLUMN IF NOT EXISTS uncertainty_pct NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS suggested_reorder_qty NUMERIC(14, 3) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_stock_warning BOOLEAN NOT NULL DEFAULT FALSE;

-- =============================================================================
-- PRIVILEGES & ROW-LEVEL SECURITY (RLS)
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  tally_column_mappings, tally_import_errors, tally_sales_records
TO b2b_app_user;

ALTER TABLE tally_column_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tally_column_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tally_mappings_tenant ON tally_column_mappings FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE tally_import_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE tally_import_errors FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tally_errors_tenant ON tally_import_errors FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE tally_sales_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE tally_sales_records FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tally_sales_tenant ON tally_sales_records FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());
