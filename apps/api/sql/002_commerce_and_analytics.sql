-- Migration 002: Dealer-specific pricing & Order line items with strict RLS

CREATE TABLE IF NOT EXISTS dealer_product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  min_qty NUMERIC(14, 3) NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  unit_price NUMERIC(14, 2) NOT NULL CHECK (unit_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, dealer_id, product_id, min_qty)
);

CREATE INDEX IF NOT EXISTS idx_dealer_prices_lookup
  ON dealer_product_prices (tenant_id, dealer_id, product_id)
  WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  sku_snapshot VARCHAR(64) NOT NULL,
  product_name_snapshot VARCHAR(255) NOT NULL,
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14, 2) NOT NULL CHECK (unit_price >= 0),
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
  line_total NUMERIC(14, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (tenant_id, order_id);

-- Performance indexes for server-side pagination & filtering
CREATE INDEX IF NOT EXISTS idx_products_tenant_cat ON products (tenant_id, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_tenant_name ON products (tenant_id, LOWER(name));
CREATE INDEX IF NOT EXISTS idx_orders_tenant_dealer ON orders (tenant_id, dealer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant_dealer ON invoices (tenant_id, dealer_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_tenant_dealer ON payments (tenant_id, dealer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_tenant_date ON sales_records (tenant_id, sale_date DESC);

-- Grants for non-superuser app role
GRANT SELECT, INSERT, UPDATE, DELETE ON dealer_product_prices, order_items TO b2b_app_user;

-- Enable & FORCE RLS
ALTER TABLE dealer_product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE dealer_product_prices FORCE ROW LEVEL SECURITY;

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_dealer_product_prices ON dealer_product_prices;
CREATE POLICY rls_dealer_product_prices ON dealer_product_prices
  FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND app_current_role_text() <> 'DEALER'
  );

DROP POLICY IF EXISTS rls_order_items ON order_items;
CREATE POLICY rls_order_items ON order_items
  FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  );
