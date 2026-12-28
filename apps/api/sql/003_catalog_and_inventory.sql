-- Migration 003: Complete Product Catalogue, 7-Bucket Inventory, Partial Fulfilment,
-- Immutable Stock Movements, Low-Stock Alerts, Async Import Jobs, and Outbox for OpenSearch

-- 1. Categories & Subcategories (Hierarchical per tenant)
CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  parent_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_categories_tenant_parent ON categories (tenant_id, parent_id);

-- 2. Extend products table with full B2B catalogue attributes
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS barcode VARCHAR(64),
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subcategory VARCHAR(120),
  ADD COLUMN IF NOT EXISTS subcategory_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS brand VARCHAR(120),
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS specifications JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS unit_of_measure VARCHAR(24) NOT NULL DEFAULT 'PCS',
  ADD COLUMN IF NOT EXISTS pack_size NUMERIC(10, 3) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS packaging_type VARCHAR(64) NOT NULL DEFAULT 'Box',
  ADD COLUMN IF NOT EXISTS min_order_qty NUMERIC(14, 3) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS mrp NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS cost_price NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(16),
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- Unique barcode per tenant (when provided)
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_tenant_barcode
  ON products (tenant_id, barcode)
  WHERE barcode IS NOT NULL AND barcode <> '';

-- High-scale (>1M products) composite indexes for filtering, sorting & keyset pagination
CREATE INDEX IF NOT EXISTS idx_products_scale_filter
  ON products (tenant_id, is_active, category, subcategory, brand, id);
CREATE INDEX IF NOT EXISTS idx_products_scale_price
  ON products (tenant_id, is_active, base_price, id);
CREATE INDEX IF NOT EXISTS idx_products_scale_created
  ON products (tenant_id, is_active, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_products_scale_sku
  ON products (tenant_id, LOWER(sku));

-- 3. Extend inventory_items to track all 7 required stock states atomically
-- Existing columns: on_hand_qty (total_stock), reserved_qty (reserved_stock), reorder_threshold
ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS sold_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (sold_qty >= 0),
  ADD COLUMN IF NOT EXISTS returned_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  ADD COLUMN IF NOT EXISTS damaged_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  ADD COLUMN IF NOT EXISTS incoming_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (incoming_qty >= 0);

-- Mathematical guarantee at DB layer: reserved + damaged can NEVER exceed physical total stock (on_hand_qty)
ALTER TABLE inventory_items
  DROP CONSTRAINT IF EXISTS chk_inventory_no_oversell;
ALTER TABLE inventory_items
  ADD CONSTRAINT chk_inventory_no_oversell
  CHECK (reserved_qty + damaged_qty <= on_hand_qty);

CREATE INDEX IF NOT EXISTS idx_inventory_low_stock
  ON inventory_items (tenant_id, warehouse_code)
  WHERE (on_hand_qty - reserved_qty - damaged_qty) <= reorder_threshold;

-- 4. Extend order_items to track partial fulfilment quantities
ALTER TABLE order_items
  ADD COLUMN IF NOT EXISTS fulfilled_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (fulfilled_qty >= 0),
  ADD COLUMN IF NOT EXISTS cancelled_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (cancelled_qty >= 0);

ALTER TABLE order_items
  DROP CONSTRAINT IF EXISTS chk_order_item_fulfilment_bounds;
ALTER TABLE order_items
  ADD CONSTRAINT chk_order_item_fulfilment_bounds
  CHECK (fulfilled_qty + cancelled_qty <= quantity);

-- 5. Partial Order Fulfilments
CREATE TABLE IF NOT EXISTS fulfilments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  fulfilment_number VARCHAR(40) NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  warehouse_code VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  status VARCHAR(24) NOT NULL DEFAULT 'DISPATCHED' CHECK (status IN ('PACKED', 'DISPATCHED', 'DELIVERED')),
  carrier_name VARCHAR(120),
  tracking_number VARCHAR(120),
  notes TEXT,
  dispatched_by UUID NOT NULL REFERENCES users(id),
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, fulfilment_number)
);

CREATE TABLE IF NOT EXISTS fulfilment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  fulfilment_id UUID NOT NULL REFERENCES fulfilments(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  dispatched_qty NUMERIC(14, 3) NOT NULL CHECK (dispatched_qty > 0)
);

-- 6. Immutable Append-Only Stock Movement Ledger
CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  warehouse_code VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  movement_type VARCHAR(32) NOT NULL CHECK (
    movement_type IN (
      'OPENING', 'PURCHASE_IN', 'INCOMING_ADDED', 'INCOMING_RECEIVED',
      'RESERVE', 'RESERVE_RELEASE', 'DISPATCH_OUT',
      'RETURN_IN', 'DAMAGED_MARK', 'ADJUSTMENT', 'IMPORT'
    )
  ),
  qty_delta NUMERIC(14, 3) NOT NULL,
  available_after NUMERIC(14, 3) NOT NULL,
  reserved_after NUMERIC(14, 3) NOT NULL,
  total_after NUMERIC(14, 3) NOT NULL,
  reference_type VARCHAR(32),
  reference_id UUID,
  reason TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product
  ON stock_movements (tenant_id, product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_ref
  ON stock_movements (tenant_id, reference_type, reference_id);

-- 7. Low-Stock Alerts
CREATE TABLE IF NOT EXISTS low_stock_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_code VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  available_qty NUMERIC(14, 3) NOT NULL,
  reorder_threshold NUMERIC(14, 3) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_low_stock_alerts_open_unique
  ON low_stock_alerts (tenant_id, product_id, warehouse_code)
  WHERE status = 'OPEN';

-- 8. Asynchronous Bulk Import Jobs & Row-Level Errors
CREATE TABLE IF NOT EXISTS import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  import_type VARCHAR(32) NOT NULL CHECK (import_type IN ('PRODUCTS_CSV', 'DEALER_PRICES_CSV', 'OPENING_STOCK_CSV')),
  file_name VARCHAR(255) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  processed_rows INTEGER NOT NULL DEFAULT 0,
  succeeded_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  created_by UUID NOT NULL REFERENCES users(id),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS import_job_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  import_job_id UUID NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  sku VARCHAR(64),
  error_message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Transactional Outbox for OpenSearch Product Index Synchronization
CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  aggregate_type VARCHAR(40) NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox_events (status, id) WHERE status = 'PENDING';

-- =============================================================================
-- PRIVILEGES & ROW-LEVEL SECURITY (RLS)
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  categories, fulfilments, fulfilment_items, low_stock_alerts,
  import_jobs, import_job_errors, outbox_events
TO b2b_app_user;
GRANT USAGE, SELECT ON SEQUENCE outbox_events_id_seq TO b2b_app_user;

-- Stock movements are APPEND-ONLY (no UPDATE or DELETE for b2b_app_user)
GRANT SELECT, INSERT ON stock_movements TO b2b_app_user;

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_categories_tenant ON categories FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE fulfilments ENABLE ROW LEVEL SECURITY;
ALTER TABLE fulfilments FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_fulfilments_tenant ON fulfilments FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND app_current_role_text() <> 'DEALER'
  );

ALTER TABLE fulfilment_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE fulfilment_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_fulfilment_items_tenant ON fulfilment_items FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_stock_movements_tenant ON stock_movements FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE low_stock_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE low_stock_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_low_stock_alerts_tenant ON low_stock_alerts FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_import_jobs_tenant ON import_jobs FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE import_job_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_job_errors FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_import_job_errors_tenant ON import_job_errors FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_outbox_events_tenant ON outbox_events FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());
