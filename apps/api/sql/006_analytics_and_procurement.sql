-- Migration 006: Supplier Lead Time, Product-Specific Safety Stock, and Open Purchase Orders
-- Supports exact procurement formula: Forecast Demand + Safety Stock - Available Stock - Incoming Stock (- Open POs)

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS supplier_lead_time_days INTEGER NOT NULL DEFAULT 7 CHECK (supplier_lead_time_days >= 0);

ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS safety_stock NUMERIC(14, 3) CHECK (safety_stock >= 0);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  po_number VARCHAR(40) NOT NULL,
  supplier_name VARCHAR(180) NOT NULL,
  warehouse_code VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
  expected_delivery_date DATE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, po_number)
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  ordered_qty NUMERIC(14, 3) NOT NULL CHECK (ordered_qty > 0),
  received_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_cost NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0)
);

CREATE INDEX IF NOT EXISTS idx_po_items_product
  ON purchase_order_items (tenant_id, product_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON purchase_orders, purchase_order_items TO b2b_app_user;

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_purchase_orders_tenant ON purchase_orders FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_purchase_order_items_tenant ON purchase_order_items FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());
