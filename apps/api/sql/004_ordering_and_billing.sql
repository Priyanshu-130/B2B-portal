-- Migration 004: Complete B2B Ordering, Partial Approval, GST Invoicing,
-- Payment Allocations, Outstanding Balances, Order Status History, Returns & Notifications

-- 1. Extend tenants & dealers with GST state codes, configurable tax rules, and outstanding balance
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS state_code VARCHAR(4) NOT NULL DEFAULT '27',
  ADD COLUMN IF NOT EXISTS billing_address TEXT,
  ADD COLUMN IF NOT EXISTS tax_rules JSONB NOT NULL DEFAULT '{"enableGst": true, "defaultGstRate": 18, "invoicePrefix": "INV"}'::jsonb;

ALTER TABLE dealers
  ADD COLUMN IF NOT EXISTS state_code VARCHAR(4) NOT NULL DEFAULT '27',
  ADD COLUMN IF NOT EXISTS billing_address TEXT,
  ADD COLUMN IF NOT EXISTS current_outstanding NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

-- 2. Atomic per-tenant sequence table (collision-free sequential invoice & order numbers)
CREATE TABLE IF NOT EXISTS tenant_sequences (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sequence_key VARCHAR(40) NOT NULL,
  scope_key VARCHAR(20) NOT NULL DEFAULT 'GLOBAL',
  last_value BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, sequence_key, scope_key)
);

-- 3. Extend orders & order_items for partial approval, GST breakdown, and payment status tracking
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')),
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS cgst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS sgst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS igst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS tax_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS is_interstate BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS shipping_address TEXT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE order_items
  ADD COLUMN IF NOT EXISTS hsn_snapshot VARCHAR(16),
  ADD COLUMN IF NOT EXISTS approved_qty NUMERIC(14, 3),
  ADD COLUMN IF NOT EXISTS returned_qty NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS cgst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS sgst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS igst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

-- Update status check on orders to also allow PARTIALLY_APPROVED
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN (
    'DRAFT', 'SUBMITTED', 'APPROVED', 'PARTIALLY_APPROVED',
    'PARTIALLY_FULFILLED', 'FULFILLED', 'REJECTED', 'CANCELLED'
  ));

-- Update status check on fulfilments to include IN_TRANSIT
ALTER TABLE fulfilments DROP CONSTRAINT IF EXISTS fulfilments_status_check;
ALTER TABLE fulfilments ADD CONSTRAINT fulfilments_status_check
  CHECK (status IN ('PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED'));

-- 4. Order Status History (Immutable timeline for order & delivery tracking)
CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  from_status VARCHAR(32),
  to_status VARCHAR(32) NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(32) NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_history_order ON order_status_history (tenant_id, order_id, created_at ASC);

-- 5. Extend invoices with GST fields & add invoice_items
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS fulfilment_id UUID REFERENCES fulfilments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS financial_year VARCHAR(12) NOT NULL DEFAULT 'FY26-27',
  ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(4) NOT NULL DEFAULT '27',
  ADD COLUMN IF NOT EXISTS is_interstate BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS cgst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS sgst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS igst_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS tax_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS seller_name VARCHAR(180),
  ADD COLUMN IF NOT EXISTS seller_gstin VARCHAR(20),
  ADD COLUMN IF NOT EXISTS seller_address TEXT,
  ADD COLUMN IF NOT EXISTS buyer_name VARCHAR(180),
  ADD COLUMN IF NOT EXISTS buyer_gstin VARCHAR(20),
  ADD COLUMN IF NOT EXISTS buyer_address TEXT;

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  order_item_id UUID REFERENCES order_items(id) ON DELETE SET NULL,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  sku VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  hsn_code VARCHAR(16),
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14, 2) NOT NULL CHECK (unit_price >= 0),
  taxable_value NUMERIC(14, 2) NOT NULL CHECK (taxable_value >= 0),
  cgst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  sgst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  igst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(14, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_inv ON invoice_items (tenant_id, invoice_id);

-- 6. Extend payments (support CASH, BANK_TRANSFER, UPI, CREDIT, NEFT, RTGS, IMPS, CHEQUE — NEVER cards!)
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_payment_mode_check;
ALTER TABLE payments ADD CONSTRAINT payments_payment_mode_check
  CHECK (payment_mode IN ('CASH', 'BANK_TRANSFER', 'UPI', 'CREDIT', 'NEFT', 'RTGS', 'IMPS', 'CHEQUE'));

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS recorded_by UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  allocated_amount NUMERIC(14, 2) NOT NULL CHECK (allocated_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, payment_id, invoice_id)
);

-- 7. Order Returns
CREATE TABLE IF NOT EXISTS order_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  return_number VARCHAR(40) NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  dealer_id UUID NOT NULL REFERENCES dealers(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  warehouse_code VARCHAR(32) NOT NULL DEFAULT 'MAIN',
  quantity NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  is_damaged BOOLEAN NOT NULL DEFAULT FALSE,
  credit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  reason TEXT NOT NULL,
  processed_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, return_number)
);

-- 8. Notifications (Order alerts for Distributors & status updates for Dealers)
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipient_role VARCHAR(32) NOT NULL CHECK (recipient_role IN ('DISTRIBUTOR', 'DEALER')),
  dealer_id UUID REFERENCES dealers(id) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(40) NOT NULL,
  entity_type VARCHAR(40),
  entity_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_tenant_role
  ON notifications (tenant_id, recipient_role, is_read, created_at DESC);

-- =============================================================================
-- PRIVILEGES & ROW-LEVEL SECURITY (RLS)
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  tenant_sequences, invoice_items, payment_allocations, order_returns, notifications
TO b2b_app_user;
GRANT SELECT, INSERT ON order_status_history TO b2b_app_user;

ALTER TABLE tenant_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_sequences FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_sequences ON tenant_sequences FOR ALL TO b2b_app_user
  USING (tenant_id = app_current_tenant_uuid())
  WITH CHECK (tenant_id = app_current_tenant_uuid());

ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_order_status_history ON order_status_history FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  );

ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_invoice_items ON invoice_items FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND app_current_role_text() <> 'DEALER'
  );

ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_payment_allocations ON payment_allocations FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND app_current_role_text() <> 'DEALER'
  );

ALTER TABLE order_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_order_returns ON order_returns FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (app_current_role_text() <> 'DEALER' OR dealer_id = app_current_dealer_uuid())
  )
  WITH CHECK (
    tenant_id = app_current_tenant_uuid()
    AND app_current_role_text() <> 'DEALER'
  );

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_notifications ON notifications FOR ALL TO b2b_app_user
  USING (
    tenant_id = app_current_tenant_uuid()
    AND (
      (app_current_role_text() = 'DEALER' AND recipient_role = 'DEALER' AND dealer_id = app_current_dealer_uuid())
      OR (app_current_role_text() <> 'DEALER')
    )
  )
  WITH CHECK (tenant_id = app_current_tenant_uuid());
