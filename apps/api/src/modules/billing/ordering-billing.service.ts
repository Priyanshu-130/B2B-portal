import crypto from 'node:crypto';
import type { Database, DbClient } from '../../db/database.js';
import type { Role } from '../../security/rbac.js';
import { sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';
import {
  computeAvailable,
  InventoryError,
  recordStockMovement,
  syncLowStockAlert,
} from '../inventory/inventory.service.js';
import type { InvoicePdfData } from './pdf-invoice.js';

export interface BillingActor {
  tenantId: string;
  userId: string;
  role: Role;
  dealerId?: string | null;
}

interface TaxRules {
  enableGst?: boolean;
  defaultGstRate?: number;
  invoicePrefix?: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getCurrentFinancialYear(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1-12
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY${String(startYear).slice(-2)}-${endShort}`;
}

async function nextSequence(
  tx: DbClient,
  tenantId: string,
  sequenceKey: string,
  scopeKey = 'GLOBAL'
): Promise<number> {
  const res = await tx.query<{ last_value: string }>(
    `INSERT INTO tenant_sequences (tenant_id, sequence_key, scope_key, last_value)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (tenant_id, sequence_key, scope_key)
     DO UPDATE SET last_value = tenant_sequences.last_value + 1
     RETURNING last_value::text`,
    [tenantId, sequenceKey, scopeKey]
  );
  return Number(res.rows[0]!.last_value);
}

async function appendOrderHistory(
  tx: DbClient,
  params: {
    tenantId: string;
    orderId: string;
    dealerId: string;
    fromStatus: string | null;
    toStatus: string;
    actorUserId: string;
    actorRole: string;
    notes?: string;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO order_status_history (
       tenant_id, order_id, dealer_id, from_status, to_status,
       actor_user_id, actor_role, notes
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      params.tenantId,
      params.orderId,
      params.dealerId,
      params.fromStatus,
      params.toStatus,
      params.actorUserId,
      params.actorRole,
      params.notes ? sanitizeString(params.notes) : null,
    ]
  );
}

async function createNotification(
  tx: DbClient,
  params: {
    tenantId: string;
    recipientRole: 'DISTRIBUTOR' | 'DEALER';
    dealerId?: string | null;
    title: string;
    message: string;
    type: string;
    entityType: string;
    entityId: string;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO notifications (
       tenant_id, recipient_role, dealer_id, title, message, type, entity_type, entity_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      params.tenantId,
      params.recipientRole,
      params.dealerId ?? null,
      sanitizeString(params.title),
      sanitizeString(params.message),
      params.type,
      params.entityType,
      params.entityId,
    ]
  );
}

function computeLineTax(
  taxableValue: number,
  gstRate: number,
  enableGst: boolean,
  isInterstate: boolean
) {
  if (!enableGst || gstRate <= 0) {
    return {
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: 0,
      igstAmount: 0,
      taxAmount: 0,
      lineTotal: round2(taxableValue),
    };
  }
  if (isInterstate) {
    const igstAmount = round2((taxableValue * gstRate) / 100);
    return {
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: gstRate,
      igstAmount,
      taxAmount: igstAmount,
      lineTotal: round2(taxableValue + igstAmount),
    };
  }
  const halfRate = round2(gstRate / 2);
  const cgstAmount = round2((taxableValue * halfRate) / 100);
  const sgstAmount = round2((taxableValue * halfRate) / 100);
  return {
    cgstRate: halfRate,
    cgstAmount,
    sgstRate: halfRate,
    sgstAmount,
    igstRate: 0,
    igstAmount: 0,
    taxAmount: round2(cgstAmount + sgstAmount),
    lineTotal: round2(taxableValue + cgstAmount + sgstAmount),
  };
}

export class OrderingBillingService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService
  ) {}

  /**
   * Steps 4 & 5: Submit order with server-side dealer pricing & configurable GST,
   * record initial status history, and notify the Distributor.
   * NEVER deducts or reserves inventory upon submission!
   */
  async submitOrder(
    actor: BillingActor,
    input: {
      dealerId?: string;
      shippingAddress?: string;
      orderNumber?: string;
      grandTotal?: number;
      items?: Array<{ productId: string; quantity: number }>;
    }
  ) {
    const effectiveDealerId = actor.role === 'DEALER' ? actor.dealerId : input.dealerId;
    if (!effectiveDealerId) {
      throw new InventoryError(400, 'DEALER_REQUIRED', 'dealerId is required.');
    }
    if (actor.role === 'DEALER' && input.dealerId && input.dealerId !== actor.dealerId) {
      throw new InventoryError(
        403,
        'IDOR_BLOCKED',
        'Dealers can only place orders for their own account.'
      );
    }

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role, dealerId: actor.dealerId },
      async (tx) => {
        const [tenantRes, dealerRes] = await Promise.all([
          tx.query<{ state_code: string; tax_rules: TaxRules }>(
            'SELECT state_code, tax_rules FROM tenants WHERE id = $1',
            [actor.tenantId]
          ),
          tx.query<{ id: string; business_name: string; state_code: string; billing_address: string | null }>(
            'SELECT id, business_name, state_code, billing_address FROM dealers WHERE id = $1 AND tenant_id = $2',
            [effectiveDealerId, actor.tenantId]
          ),
        ]);

        const tenant = tenantRes.rows[0];
        const dealer = dealerRes.rows[0];
        if (!dealer) {
          throw new InventoryError(404, 'DEALER_NOT_FOUND', 'Dealer account not found.');
        }

        const taxRules = tenant?.tax_rules ?? { enableGst: true, defaultGstRate: 18 };
        const enableGst = taxRules.enableGst !== false;
        const isInterstate = (tenant?.state_code ?? '27') !== (dealer.state_code ?? '27');

        const seq = await nextSequence(tx, actor.tenantId, 'ORDER', getCurrentFinancialYear());
        const orderNumber = input.orderNumber
          ? sanitizeString(input.orderNumber)
          : `ORD-${getCurrentFinancialYear()}-${String(seq).padStart(4, '0')}`;

        // Line-item B2B order
        if (input.items && input.items.length > 0) {
          let subtotal = 0;
          let cgstTotal = 0;
          let sgstTotal = 0;
          let igstTotal = 0;
          let grandTotal = 0;

          const resolvedLines: Array<{
            productId: string;
            sku: string;
            name: string;
            hsn: string | null;
            quantity: number;
            unitPrice: number;
            gstRate: number;
            taxableValue: number;
            cgstRate: number;
            cgstAmount: number;
            sgstRate: number;
            sgstAmount: number;
            igstRate: number;
            igstAmount: number;
            lineTotal: number;
          }> = [];

          for (const item of input.items) {
            const pRes = await tx.query<{
              id: string;
              sku: string;
              name: string;
              hsn_code: string | null;
              base_price: string;
              gst_rate: string;
              dealer_price: string | null;
            }>(
              `SELECT p.id, p.sku, p.name, p.hsn_code, p.base_price::text, p.gst_rate::text,
                      dpp.unit_price::text AS dealer_price
               FROM products p
               LEFT JOIN dealer_product_prices dpp
                 ON dpp.tenant_id = p.tenant_id
                AND dpp.product_id = p.id
                AND dpp.dealer_id = $2::uuid
                AND dpp.is_active = TRUE
                AND dpp.min_qty <= $3
               WHERE p.id = $1 AND p.tenant_id = $4 AND p.is_active = TRUE
               ORDER BY dpp.min_qty DESC NULLS LAST
               LIMIT 1`,
              [item.productId, effectiveDealerId, item.quantity, actor.tenantId]
            );
            const prod = pRes.rows[0];
            if (!prod) {
              throw new InventoryError(
                404,
                'PRODUCT_NOT_FOUND',
                `Product ${item.productId} not found or archived.`
              );
            }

            const unitPrice =
              prod.dealer_price !== null ? Number(prod.dealer_price) : Number(prod.base_price);
            const gstRate = Number(prod.gst_rate ?? taxRules.defaultGstRate ?? 18);
            const taxableValue = round2(unitPrice * item.quantity);
            const tax = computeLineTax(taxableValue, gstRate, enableGst, isInterstate);

            subtotal = round2(subtotal + taxableValue);
            cgstTotal = round2(cgstTotal + tax.cgstAmount);
            sgstTotal = round2(sgstTotal + tax.sgstAmount);
            igstTotal = round2(igstTotal + tax.igstAmount);
            grandTotal = round2(grandTotal + tax.lineTotal);

            resolvedLines.push({
              productId: prod.id,
              sku: prod.sku,
              name: prod.name,
              hsn: prod.hsn_code,
              quantity: item.quantity,
              unitPrice,
              gstRate,
              taxableValue,
              ...tax,
            });
          }

          const taxTotal = round2(cgstTotal + sgstTotal + igstTotal);
          const orderRes = await tx.query<Record<string, unknown>>(
            `INSERT INTO orders (
               tenant_id, order_number, dealer_id, status, payment_status,
               subtotal, cgst_total, sgst_total, igst_total, tax_total,
               grand_total, is_interstate, shipping_address, created_by
             ) VALUES (
               $1, $2, $3, 'SUBMITTED', 'UNPAID',
               $4, $5, $6, $7, $8,
               $9, $10, $11, $12
             ) RETURNING *`,
            [
              actor.tenantId,
              orderNumber,
              effectiveDealerId,
              subtotal,
              cgstTotal,
              sgstTotal,
              igstTotal,
              taxTotal,
              grandTotal,
              isInterstate,
              input.shippingAddress ? sanitizeString(input.shippingAddress) : dealer.billing_address,
              actor.userId,
            ]
          );
          const order = orderRes.rows[0]!;
          const orderId = String(order.id);

          const insertedItems: Array<Record<string, unknown>> = [];
          for (const line of resolvedLines) {
            const itemRes = await tx.query<{ id: string }>(
              `INSERT INTO order_items (
                 tenant_id, order_id, dealer_id, product_id, sku_snapshot,
                 product_name_snapshot, hsn_snapshot, quantity, unit_price, gst_rate,
                 taxable_amount, cgst_rate, cgst_amount, sgst_rate, sgst_amount,
                 igst_rate, igst_amount, line_total
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 $6, $7, $8, $9, $10,
                 $11, $12, $13, $14, $15,
                 $16, $17, $18
               ) RETURNING id`,
              [
                actor.tenantId,
                orderId,
                effectiveDealerId,
                line.productId,
                line.sku,
                line.name,
                line.hsn,
                line.quantity,
                line.unitPrice,
                line.gstRate,
                line.taxableValue,
                line.cgstRate,
                line.cgstAmount,
                line.sgstRate,
                line.sgstAmount,
                line.igstRate,
                line.igstAmount,
                line.lineTotal,
              ]
            );
            insertedItems.push({ ...line, id: itemRes.rows[0]!.id });
          }

          await appendOrderHistory(tx, {
            tenantId: actor.tenantId,
            orderId,
            dealerId: effectiveDealerId,
            fromStatus: null,
            toStatus: 'SUBMITTED',
            actorUserId: actor.userId,
            actorRole: actor.role,
            notes: `Order ${orderNumber} submitted (${resolvedLines.length} SKU(s))`,
          });

          // Step 5: Notify Distributor of incoming order
          await createNotification(tx, {
            tenantId: actor.tenantId,
            recipientRole: 'DISTRIBUTOR',
            title: `New Order ${orderNumber}`,
            message: `${dealer.business_name} submitted order ${orderNumber} for INR ${grandTotal.toFixed(2)}.`,
            type: 'ORDER_SUBMITTED',
            entityType: 'order',
            entityId: orderId,
          });

          return { ...order, items: insertedItems };
        }

        // Summary order creation (backward compatibility)
        const orderRes = await tx.query<Record<string, unknown>>(
          `INSERT INTO orders (tenant_id, order_number, dealer_id, status, payment_status, grand_total, created_by)
           VALUES ($1, $2, $3, 'SUBMITTED', 'UNPAID', $4, $5) RETURNING *`,
          [actor.tenantId, orderNumber, effectiveDealerId, input.grandTotal ?? 0, actor.userId]
        );
        const order = orderRes.rows[0]!;
        await appendOrderHistory(tx, {
          tenantId: actor.tenantId,
          orderId: String(order.id),
          dealerId: effectiveDealerId,
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actorUserId: actor.userId,
          actorRole: actor.role,
          notes: `Order ${orderNumber} submitted`,
        });
        return order;
      }
    );
  }

  /**
   * Step 6: Distributor checks live stock availability for every line item in an order.
   */
  async checkOrderStock(actor: BillingActor, orderId: string, warehouseCode = 'MAIN') {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const orderRes = await tx.query<{ id: string; order_number: string; status: string }>(
          'SELECT id, order_number, status FROM orders WHERE id = $1 AND tenant_id = $2',
          [orderId, actor.tenantId]
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new InventoryError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }

        const itemsRes = await tx.query<{
          id: string;
          product_id: string;
          sku_snapshot: string;
          product_name_snapshot: string;
          quantity: string;
          on_hand_qty: string | null;
          reserved_qty: string | null;
          damaged_qty: string | null;
        }>(
          `SELECT oi.id, oi.product_id, oi.sku_snapshot, oi.product_name_snapshot, oi.quantity::text,
                  i.on_hand_qty::text, i.reserved_qty::text, i.damaged_qty::text
           FROM order_items oi
           LEFT JOIN inventory_items i
             ON i.tenant_id = oi.tenant_id
            AND i.product_id = oi.product_id
            AND i.warehouse_code = $3
           WHERE oi.tenant_id = $1 AND oi.order_id = $2
           ORDER BY oi.sku_snapshot ASC`,
          [actor.tenantId, orderId, sanitizeString(warehouseCode)]
        );

        const lines = itemsRes.rows.map((r) => {
          const ordered = Number(r.quantity);
          const available =
            r.on_hand_qty !== null
              ? computeAvailable({
                  on_hand_qty: r.on_hand_qty,
                  reserved_qty: r.reserved_qty ?? 0,
                  damaged_qty: r.damaged_qty ?? 0,
                })
              : 0;
          return {
            orderItemId: r.id,
            productId: r.product_id,
            sku: r.sku_snapshot,
            productName: r.product_name_snapshot,
            orderedQty: ordered,
            availableStock: available,
            shortfallQty: Math.max(0, ordered - available),
            sufficient: available >= ordered,
          };
        });

        return {
          orderId: order.id,
          orderNumber: order.order_number,
          status: order.status,
          warehouseCode,
          canApproveFully: lines.every((l) => l.sufficient),
          lines,
        };
      }
    );
  }

  /**
   * Steps 7 & 8: Distributor approves, partially approves, or rejects an order.
   * Atomically reserves approved quantities with row-level FOR UPDATE locks.
   */
  async reviewOrder(
    actor: BillingActor,
    orderId: string,
    input: {
      decision: 'APPROVE' | 'PARTIALLY_APPROVE' | 'REJECT';
      warehouseCode?: string;
      reason?: string;
      approvedItems?: Array<{ orderItemId: string; approvedQty: number }>;
    }
  ) {
    const wh = sanitizeString(input.warehouseCode || 'MAIN');

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          order_number: string;
          dealer_id: string;
          status: string;
          is_interstate: boolean;
        }>(
          `SELECT id, order_number, dealer_id, status, is_interstate
           FROM orders WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
          [orderId, actor.tenantId]
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new InventoryError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }
        if (order.status !== 'SUBMITTED') {
          throw new InventoryError(
            409,
            'INVALID_ORDER_STATE',
            `Only SUBMITTED orders can be reviewed (current status: ${order.status}).`
          );
        }

        if (input.decision === 'REJECT') {
          const updated = await tx.query(
            `UPDATE orders
             SET status = 'REJECTED', rejection_reason = $1, updated_at = NOW()
             WHERE id = $2 RETURNING *`,
            [input.reason ? sanitizeString(input.reason) : 'Rejected by distributor', order.id]
          );

          await appendOrderHistory(tx, {
            tenantId: actor.tenantId,
            orderId: order.id,
            dealerId: order.dealer_id,
            fromStatus: 'SUBMITTED',
            toStatus: 'REJECTED',
            actorUserId: actor.userId,
            actorRole: actor.role,
            notes: input.reason ?? 'Order rejected',
          });

          await createNotification(tx, {
            tenantId: actor.tenantId,
            recipientRole: 'DEALER',
            dealerId: order.dealer_id,
            title: `Order ${order.order_number} Rejected`,
            message: input.reason || `Your order ${order.order_number} was rejected by the distributor.`,
            type: 'ORDER_REJECTED',
            entityType: 'order',
            entityId: order.id,
          });

          return updated.rows[0];
        }

        const tenantRes = await tx.query<{ tax_rules: TaxRules }>(
          'SELECT tax_rules FROM tenants WHERE id = $1',
          [actor.tenantId]
        );
        const enableGst = tenantRes.rows[0]?.tax_rules?.enableGst !== false;

        const itemsRes = await tx.query<{
          id: string;
          product_id: string;
          sku_snapshot: string;
          quantity: string;
          unit_price: string;
          gst_rate: string;
        }>(
          `SELECT id, product_id, sku_snapshot, quantity::text, unit_price::text, gst_rate::text
           FROM order_items
           WHERE tenant_id = $1 AND order_id = $2
           ORDER BY product_id ASC`,
          [actor.tenantId, order.id]
        );

        const overrideMap = new Map(
          (input.approvedItems ?? []).map((x) => [x.orderItemId, x.approvedQty])
        );

        let isPartial = false;
        let newSubtotal = 0;
        let newCgst = 0;
        let newSgst = 0;
        let newIgst = 0;
        let newGrandTotal = 0;

        for (const item of itemsRes.rows) {
          const orderedQty = Number(item.quantity);
          const approvedQty =
            input.decision === 'PARTIALLY_APPROVE' && overrideMap.has(item.id)
              ? overrideMap.get(item.id)!
              : orderedQty;

          if (approvedQty < 0 || approvedQty > orderedQty) {
            throw new InventoryError(
              400,
              'INVALID_APPROVED_QTY',
              `Approved quantity for ${item.sku_snapshot} must be between 0 and ${orderedQty}.`
            );
          }
          if (approvedQty < orderedQty) {
            isPartial = true;
          }

          if (approvedQty > 0) {
            const invRes = await tx.query<{
              id: string;
              on_hand_qty: string;
              reserved_qty: string;
              damaged_qty: string;
              reorder_threshold: string;
            }>(
              `SELECT id, on_hand_qty::text, reserved_qty::text, damaged_qty::text, reorder_threshold::text
               FROM inventory_items
               WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3
               FOR UPDATE`,
              [actor.tenantId, item.product_id, wh]
            );
            const inv = invRes.rows[0];
            const available = inv ? computeAvailable(inv) : 0;

            if (!inv || available < approvedQty) {
              throw new InventoryError(
                409,
                'INSUFFICIENT_STOCK',
                `Insufficient stock for ${item.sku_snapshot}. Available: ${available}, Requested approval: ${approvedQty}.`
              );
            }

            const nextReserved = Number(inv.reserved_qty) + approvedQty;
            const total = Number(inv.on_hand_qty);
            const nextAvail = total - nextReserved - Number(inv.damaged_qty);

            await tx.query(
              'UPDATE inventory_items SET reserved_qty = $1, updated_at = NOW() WHERE id = $2',
              [nextReserved, inv.id]
            );

            await recordStockMovement(tx, {
              tenantId: actor.tenantId,
              productId: item.product_id,
              warehouseCode: wh,
              movementType: 'RESERVE',
              qtyDelta: -approvedQty,
              totalAfter: total,
              reservedAfter: nextReserved,
              availableAfter: nextAvail,
              referenceType: 'ORDER',
              referenceId: order.id,
              reason: `Reserved ${approvedQty} units for ${order.order_number}`,
              createdBy: actor.userId,
            });

            await syncLowStockAlert(tx, {
              tenantId: actor.tenantId,
              productId: item.product_id,
              warehouseCode: wh,
              availableQty: nextAvail,
              reorderThreshold: Number(inv.reorder_threshold),
            });
          }

          const cancelledQty = orderedQty - approvedQty;
          const taxable = round2(Number(item.unit_price) * approvedQty);
          const tax = computeLineTax(
            taxable,
            Number(item.gst_rate),
            enableGst,
            order.is_interstate
          );

          newSubtotal = round2(newSubtotal + taxable);
          newCgst = round2(newCgst + tax.cgstAmount);
          newSgst = round2(newSgst + tax.sgstAmount);
          newIgst = round2(newIgst + tax.igstAmount);
          newGrandTotal = round2(newGrandTotal + tax.lineTotal);

          await tx.query(
            `UPDATE order_items
             SET approved_qty = $1, cancelled_qty = $2,
                 taxable_amount = $3, cgst_rate = $4, cgst_amount = $5,
                 sgst_rate = $6, sgst_amount = $7, igst_rate = $8, igst_amount = $9,
                 line_total = $10
             WHERE id = $11`,
            [
              approvedQty,
              cancelledQty,
              taxable,
              tax.cgstRate,
              tax.cgstAmount,
              tax.sgstRate,
              tax.sgstAmount,
              tax.igstRate,
              tax.igstAmount,
              tax.lineTotal,
              item.id,
            ]
          );
        }

        const nextStatus = isPartial ? 'PARTIALLY_APPROVED' : 'APPROVED';
        const taxTotal = round2(newCgst + newSgst + newIgst);

        const updatedOrder = await tx.query(
          `UPDATE orders
           SET status = $1, subtotal = $2, cgst_total = $3, sgst_total = $4,
               igst_total = $5, tax_total = $6, grand_total = $7,
               approved_by = $8, approved_at = NOW(), updated_at = NOW()
           WHERE id = $9 RETURNING *`,
          [
            nextStatus,
            newSubtotal,
            newCgst,
            newSgst,
            newIgst,
            taxTotal,
            newGrandTotal,
            actor.userId,
            order.id,
          ]
        );

        await appendOrderHistory(tx, {
          tenantId: actor.tenantId,
          orderId: order.id,
          dealerId: order.dealer_id,
          fromStatus: 'SUBMITTED',
          toStatus: nextStatus,
          actorUserId: actor.userId,
          actorRole: actor.role,
          notes:
            input.reason ||
            (isPartial
              ? 'Order partially approved and available stock reserved'
              : 'Order fully approved and stock reserved'),
        });

        await createNotification(tx, {
          tenantId: actor.tenantId,
          recipientRole: 'DEALER',
          dealerId: order.dealer_id,
          title: `Order ${order.order_number} ${isPartial ? 'Partially Approved' : 'Approved'}`,
          message: `Inventory has been reserved for order ${order.order_number}.`,
          type: 'ORDER_APPROVED',
          entityType: 'order',
          entityId: order.id,
        });

        return updatedOrder.rows[0];
      }
    );
  }

  /**
   * Step 9: Generate GST-compliant invoice from an approved/fulfilled order.
   * CRITICAL RULE: Invoice starts UNPAID and NEVER marks the order as PAID!
   */
  async generateInvoiceForOrder(
    actor: BillingActor,
    orderId: string,
    input: { dueDays?: number; fulfilmentId?: string } = {}
  ) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          order_number: string;
          dealer_id: string;
          status: string;
          is_interstate: boolean;
          subtotal: string;
          cgst_total: string;
          sgst_total: string;
          igst_total: string;
          tax_total: string;
          grand_total: string;
        }>(
          `SELECT id, order_number, dealer_id, status, is_interstate,
                  subtotal::text, cgst_total::text, sgst_total::text,
                  igst_total::text, tax_total::text, grand_total::text
           FROM orders WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
          [orderId, actor.tenantId]
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new InventoryError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }
        if (
          !['APPROVED', 'PARTIALLY_APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED'].includes(
            order.status
          )
        ) {
          throw new InventoryError(
            409,
            'ORDER_NOT_INVOICEABLE',
            `Cannot generate invoice for order in ${order.status} status.`
          );
        }

        const [tenantRes, dealerRes, itemsRes] = await Promise.all([
          tx.query<{
            name: string;
            gstin: string | null;
            billing_address: string | null;
            tax_rules: TaxRules;
          }>('SELECT name, gstin, billing_address, tax_rules FROM tenants WHERE id = $1', [
            actor.tenantId,
          ]),
          tx.query<{
            id: string;
            business_name: string;
            gstin: string | null;
            billing_address: string | null;
            state_code: string;
          }>(
            'SELECT id, business_name, gstin, billing_address, state_code FROM dealers WHERE id = $1 AND tenant_id = $2',
            [order.dealer_id, actor.tenantId]
          ),
          tx.query<{
            id: string;
            product_id: string;
            sku_snapshot: string;
            product_name_snapshot: string;
            hsn_snapshot: string | null;
            quantity: string;
            approved_qty: string | null;
            unit_price: string;
            taxable_amount: string;
            cgst_rate: string;
            cgst_amount: string;
            sgst_rate: string;
            sgst_amount: string;
            igst_rate: string;
            igst_amount: string;
            line_total: string;
          }>(
            `SELECT id, product_id, sku_snapshot, product_name_snapshot, hsn_snapshot,
                    quantity::text, approved_qty::text, unit_price::text, taxable_amount::text,
                    cgst_rate::text, cgst_amount::text, sgst_rate::text, sgst_amount::text,
                    igst_rate::text, igst_amount::text, line_total::text
             FROM order_items
             WHERE tenant_id = $1 AND order_id = $2`,
            [actor.tenantId, order.id]
          ),
        ]);

        const tenant = tenantRes.rows[0]!;
        const dealer = dealerRes.rows[0]!;
        const fy = getCurrentFinancialYear();
        const prefix = tenant.tax_rules?.invoicePrefix || 'INV';
        const seq = await nextSequence(tx, actor.tenantId, 'INVOICE', fy);
        const invoiceNumber = `${prefix}-${fy}-${String(seq).padStart(4, '0')}`;

        const dueDate = new Date(Date.now() + (input.dueDays ?? 30) * 86400_000)
          .toISOString()
          .slice(0, 10);

        const invRes = await tx.query<Record<string, unknown>>(
          `INSERT INTO invoices (
             tenant_id, invoice_number, financial_year, order_id, fulfilment_id, dealer_id,
             place_of_supply, is_interstate, subtotal, cgst_total, sgst_total, igst_total,
             tax_total, grand_total, paid_amount, payment_status, due_date,
             seller_name, seller_gstin, seller_address, buyer_name, buyer_gstin, buyer_address
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11, $12,
             $13, $14, 0.00, 'UNPAID', $15,
             $16, $17, $18, $19, $20, $21
           ) RETURNING *`,
          [
            actor.tenantId,
            invoiceNumber,
            fy,
            order.id,
            input.fulfilmentId ?? null,
            order.dealer_id,
            dealer.state_code || '27',
            order.is_interstate,
            Number(order.subtotal),
            Number(order.cgst_total),
            Number(order.sgst_total),
            Number(order.igst_total),
            Number(order.tax_total),
            Number(order.grand_total),
            dueDate,
            tenant.name,
            tenant.gstin,
            tenant.billing_address,
            dealer.business_name,
            dealer.gstin,
            dealer.billing_address,
          ]
        );
        const invoice = invRes.rows[0]!;
        const invoiceId = String(invoice.id);

        for (const item of itemsRes.rows) {
          const billQty =
            item.approved_qty !== null ? Number(item.approved_qty) : Number(item.quantity);
          if (billQty <= 0) continue;

          await tx.query(
            `INSERT INTO invoice_items (
               tenant_id, invoice_id, dealer_id, order_item_id, product_id,
               sku, description, hsn_code, quantity, unit_price, taxable_value,
               cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount, line_total
             ) VALUES (
               $1, $2, $3, $4, $5,
               $6, $7, $8, $9, $10, $11,
               $12, $13, $14, $15, $16, $17, $18
             )`,
            [
              actor.tenantId,
              invoiceId,
              order.dealer_id,
              item.id,
              item.product_id,
              item.sku_snapshot,
              item.product_name_snapshot,
              item.hsn_snapshot,
              billQty,
              Number(item.unit_price),
              Number(item.taxable_amount),
              Number(item.cgst_rate),
              Number(item.cgst_amount),
              Number(item.sgst_rate),
              Number(item.sgst_amount),
              Number(item.igst_rate),
              Number(item.igst_amount),
              Number(item.line_total),
            ]
          );
        }

        // Update dealer outstanding balance atomically (order payment_status remains UNPAID!)
        await tx.query(
          `UPDATE dealers
           SET current_outstanding = current_outstanding + $1, updated_at = NOW()
           WHERE id = $2 AND tenant_id = $3`,
          [Number(order.grand_total), order.dealer_id, actor.tenantId]
        );

        await appendOrderHistory(tx, {
          tenantId: actor.tenantId,
          orderId: order.id,
          dealerId: order.dealer_id,
          fromStatus: order.status,
          toStatus: order.status,
          actorUserId: actor.userId,
          actorRole: actor.role,
          notes: `GST Invoice ${invoiceNumber} issued (payment status: UNPAID)`,
        });

        await createNotification(tx, {
          tenantId: actor.tenantId,
          recipientRole: 'DEALER',
          dealerId: order.dealer_id,
          title: `Invoice ${invoiceNumber} Issued`,
          message: `GST Invoice ${invoiceNumber} of INR ${Number(order.grand_total).toFixed(2)} is ready for download.`,
          type: 'INVOICE_ISSUED',
          entityType: 'invoice',
          entityId: invoiceId,
        });

        return invoice;
      }
    );
  }

  async getInvoicePdfData(actor: BillingActor, invoiceId: string): Promise<InvoicePdfData | null> {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role, dealerId: actor.dealerId },
      async (tx) => {
        const invRes = await tx.query<Record<string, unknown>>(
          'SELECT * FROM invoices WHERE id = $1 AND tenant_id = $2',
          [invoiceId, actor.tenantId]
        );
        const inv = invRes.rows[0];
        if (!inv) return null;

        const itemsRes = await tx.query<Record<string, unknown>>(
          'SELECT * FROM invoice_items WHERE invoice_id = $1 AND tenant_id = $2 ORDER BY sku ASC',
          [invoiceId, actor.tenantId]
        );

        return {
          invoiceNumber: String(inv.invoice_number),
          financialYear: String(inv.financial_year ?? getCurrentFinancialYear()),
          issuedAt:
            inv.issued_at instanceof Date ? inv.issued_at.toISOString() : String(inv.issued_at),
          dueDate: inv.due_date ? String(inv.due_date).slice(0, 10) : null,
          placeOfSupply: String(inv.place_of_supply ?? '27'),
          isInterstate: Boolean(inv.is_interstate),
          paymentStatus: String(inv.payment_status),
          sellerName: String(inv.seller_name ?? 'Distributor'),
          sellerGstin: inv.seller_gstin ? String(inv.seller_gstin) : null,
          sellerAddress: inv.seller_address ? String(inv.seller_address) : null,
          buyerName: String(inv.buyer_name ?? 'Dealer'),
          buyerGstin: inv.buyer_gstin ? String(inv.buyer_gstin) : null,
          buyerAddress: inv.buyer_address ? String(inv.buyer_address) : null,
          subtotal: Number(inv.subtotal ?? 0),
          cgstTotal: Number(inv.cgst_total ?? 0),
          sgstTotal: Number(inv.sgst_total ?? 0),
          igstTotal: Number(inv.igst_total ?? 0),
          taxTotal: Number(inv.tax_total ?? 0),
          grandTotal: Number(inv.grand_total),
          paidAmount: Number(inv.paid_amount ?? 0),
          items: itemsRes.rows.map((r) => ({
            sku: String(r.sku),
            description: String(r.description),
            hsnCode: r.hsn_code ? String(r.hsn_code) : null,
            quantity: Number(r.quantity),
            unitPrice: Number(r.unit_price),
            taxableValue: Number(r.taxable_value),
            cgstRate: Number(r.cgst_rate),
            cgstAmount: Number(r.cgst_amount),
            sgstRate: Number(r.sgst_rate),
            sgstAmount: Number(r.sgst_amount),
            igstRate: Number(r.igst_rate),
            igstAmount: Number(r.igst_amount),
            lineTotal: Number(r.line_total),
          })),
        };
      }
    );
  }

  /**
   * Step 10: Record payment (Cash, Bank Transfer, UPI, Credit, Cheque — NEVER cards).
   * Atomically updates invoice paid_amount/payment_status, dealer outstanding balance,
   * and linked order payment_status.
   */
  async recordPayment(
    actor: BillingActor,
    input: {
      paymentNumber?: string;
      dealerId: string;
      invoiceId?: string;
      amount: number;
      paymentMode: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CREDIT' | 'NEFT' | 'RTGS' | 'IMPS' | 'CHEQUE';
      referenceNumber?: string;
      notes?: string;
    }
  ) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const seq = await nextSequence(tx, actor.tenantId, 'PAYMENT', getCurrentFinancialYear());
        const paymentNumber = input.paymentNumber
          ? sanitizeString(input.paymentNumber)
          : `PAY-${getCurrentFinancialYear()}-${String(seq).padStart(4, '0')}`;

        // CREDIT mode records credit terms without falsely marking cash collected;
        // CASH / BANK_TRANSFER / UPI / NEFT / RTGS / IMPS / CHEQUE settle immediately.
        const isSettled = input.paymentMode !== 'CREDIT';
        const paymentStatus = isSettled ? 'CLEARED' : 'PENDING';

        let invoice: {
          id: string;
          order_id: string | null;
          dealer_id: string;
          invoice_number: string;
          grand_total: string;
          paid_amount: string;
        } | null = null;

        if (input.invoiceId) {
          const invRes = await tx.query<{
            id: string;
            order_id: string | null;
            dealer_id: string;
            invoice_number: string;
            grand_total: string;
            paid_amount: string;
          }>(
            `SELECT id, order_id, dealer_id, invoice_number, grand_total::text, paid_amount::text
             FROM invoices
             WHERE id = $1 AND tenant_id = $2
             FOR UPDATE`,
            [input.invoiceId, actor.tenantId]
          );
          invoice = invRes.rows[0] ?? null;
          if (!invoice) {
            throw new InventoryError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
          }
          if (invoice.dealer_id !== input.dealerId) {
            throw new InventoryError(
              400,
              'DEALER_INVOICE_MISMATCH',
              'Invoice does not belong to the specified dealer.'
            );
          }

          if (isSettled) {
            const remainingDue = round2(
              Number(invoice.grand_total) - Number(invoice.paid_amount)
            );
            if (input.amount > remainingDue + 0.01) {
              throw new InventoryError(
                409,
                'OVERPAYMENT_REJECTED',
                `Payment amount (${input.amount}) exceeds invoice balance due (${remainingDue}).`
              );
            }
          }
        }

        const payRes = await tx.query<Record<string, unknown>>(
          `INSERT INTO payments (
             tenant_id, payment_number, dealer_id, invoice_id, amount,
             payment_mode, reference_number, status, notes, recorded_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING *`,
          [
            actor.tenantId,
            paymentNumber,
            input.dealerId,
            input.invoiceId ?? null,
            input.amount,
            input.paymentMode,
            input.referenceNumber ? sanitizeString(input.referenceNumber) : null,
            paymentStatus,
            input.notes ? sanitizeString(input.notes) : null,
            actor.userId,
          ]
        );
        const payment = payRes.rows[0]!;
        const paymentId = String(payment.id);

        if (invoice && isSettled) {
          await tx.query(
            `INSERT INTO payment_allocations (tenant_id, payment_id, invoice_id, dealer_id, allocated_amount)
             VALUES ($1, $2, $3, $4, $5)`,
            [actor.tenantId, paymentId, invoice.id, input.dealerId, input.amount]
          );

          const nextPaid = round2(Number(invoice.paid_amount) + input.amount);
          const invTotal = Number(invoice.grand_total);
          const nextInvStatus =
            nextPaid >= invTotal - 0.01 ? 'PAID' : nextPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID';

          await tx.query(
            `UPDATE invoices SET paid_amount = $1, payment_status = $2 WHERE id = $3`,
            [nextPaid, nextInvStatus, invoice.id]
          );

          // Reduce dealer outstanding balance atomically
          await tx.query(
            `UPDATE dealers
             SET current_outstanding = GREATEST(0, current_outstanding - $1), updated_at = NOW()
             WHERE id = $2 AND tenant_id = $3`,
            [input.amount, input.dealerId, actor.tenantId]
          );

          // Update linked order payment_status ONLY based on cleared payments!
          if (invoice.order_id) {
            const ordPayRes = await tx.query<{ total_paid: string; order_total: string }>(
              `SELECT
                 COALESCE((SELECT SUM(paid_amount) FROM invoices WHERE tenant_id = $1 AND order_id = $2), 0)::text AS total_paid,
                 (SELECT grand_total FROM orders WHERE id = $2)::text AS order_total`,
              [actor.tenantId, invoice.order_id]
            );
            const totalPaid = Number(ordPayRes.rows[0]?.total_paid ?? 0);
            const orderTotal = Number(ordPayRes.rows[0]?.order_total ?? 0);
            const nextOrderPayStatus =
              totalPaid >= orderTotal - 0.01
                ? 'PAID'
                : totalPaid > 0
                  ? 'PARTIALLY_PAID'
                  : 'UNPAID';

            await tx.query(
              'UPDATE orders SET payment_status = $1, updated_at = NOW() WHERE id = $2',
              [nextOrderPayStatus, invoice.order_id]
            );
          }

          await createNotification(tx, {
            tenantId: actor.tenantId,
            recipientRole: 'DEALER',
            dealerId: input.dealerId,
            title: `Payment ${paymentNumber} Recorded`,
            message: `Payment of INR ${input.amount.toFixed(2)} via ${input.paymentMode} applied to invoice ${invoice.invoice_number}.`,
            type: 'PAYMENT_RECORDED',
            entityType: 'payment',
            entityId: paymentId,
          });
        } else if (isSettled) {
          // On-account payment without specific invoice still reduces dealer outstanding balance
          await tx.query(
            `UPDATE dealers
             SET current_outstanding = GREATEST(0, current_outstanding - $1), updated_at = NOW()
             WHERE id = $2 AND tenant_id = $3`,
            [input.amount, input.dealerId, actor.tenantId]
          );
        }

        await this.audit.log(
          {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            actorRole: actor.role,
            action: 'PAYMENT_RECORDED',
            entityType: 'payment',
            entityId: paymentId,
            outcome: 'SUCCESS',
            metadata: {
              paymentNumber,
              amount: input.amount,
              paymentMode: input.paymentMode,
              invoiceId: input.invoiceId ?? null,
              status: paymentStatus,
            },
          },
          tx
        );

        return payment;
      }
    );
  }

  /**
   * Updates fulfilment delivery status (PACKED -> DISPATCHED -> IN_TRANSIT -> DELIVERED)
   * and appends to order_status_history + notifies dealer.
   */
  async updateFulfilmentStatus(
    actor: BillingActor,
    fulfilmentId: string,
    status: 'PACKED' | 'DISPATCHED' | 'IN_TRANSIT' | 'DELIVERED',
    notes?: string
  ) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const res = await tx.query<{
          id: string;
          fulfilment_number: string;
          order_id: string;
          dealer_id: string;
          status: string;
        }>(
          `UPDATE fulfilments SET status = $1
           WHERE id = $2 AND tenant_id = $3
           RETURNING id, fulfilment_number, order_id, dealer_id, status`,
          [status, fulfilmentId, actor.tenantId]
        );
        const ful = res.rows[0];
        if (!ful) {
          throw new InventoryError(404, 'FULFILMENT_NOT_FOUND', 'Shipment not found.');
        }

        await appendOrderHistory(tx, {
          tenantId: actor.tenantId,
          orderId: ful.order_id,
          dealerId: ful.dealer_id,
          fromStatus: ful.status,
          toStatus: `SHIPMENT_${status}`,
          actorUserId: actor.userId,
          actorRole: actor.role,
          notes: notes || `Shipment ${ful.fulfilment_number} marked ${status}`,
        });

        await createNotification(tx, {
          tenantId: actor.tenantId,
          recipientRole: 'DEALER',
          dealerId: ful.dealer_id,
          title: `Shipment ${ful.fulfilment_number} ${status}`,
          message: `Your shipment ${ful.fulfilment_number} is now ${status.replace('_', ' ')}.`,
          type: 'ORDER_DISPATCHED',
          entityType: 'order',
          entityId: ful.order_id,
        });

        return ful;
      }
    );
  }

  /**
   * Process dealer return against fulfilled order items atomically:
   * updates returned_qty on order_items & inventory_items, logs RETURN_IN movement,
   * credits dealer outstanding balance, and records order_status_history.
   */
  async processReturn(
    actor: BillingActor,
    orderId: string,
    input: {
      orderItemId: string;
      quantity: number;
      warehouseCode?: string;
      isDamaged?: boolean;
      reason: string;
    }
  ) {
    const wh = sanitizeString(input.warehouseCode || 'MAIN');

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const itemRes = await tx.query<{
          id: string;
          order_id: string;
          dealer_id: string;
          product_id: string;
          sku_snapshot: string;
          unit_price: string;
          gst_rate: string;
          fulfilled_qty: string;
          returned_qty: string;
        }>(
          `SELECT id, order_id, dealer_id, product_id, sku_snapshot,
                  unit_price::text, gst_rate::text, fulfilled_qty::text, returned_qty::text
           FROM order_items
           WHERE id = $1 AND order_id = $2 AND tenant_id = $3
           FOR UPDATE`,
          [input.orderItemId, orderId, actor.tenantId]
        );
        const item = itemRes.rows[0];
        if (!item) {
          throw new InventoryError(404, 'ORDER_ITEM_NOT_FOUND', 'Order item not found.');
        }

        const returnable = Number(item.fulfilled_qty) - Number(item.returned_qty);
        if (input.quantity > returnable) {
          throw new InventoryError(
            409,
            'EXCEEDS_RETURNABLE_QTY',
            `Cannot return ${input.quantity} units of ${item.sku_snapshot}; only ${returnable} fulfilled units are returnable.`
          );
        }

        const invRes = await tx.query<{
          id: string;
          on_hand_qty: string;
          reserved_qty: string;
          returned_qty: string;
          damaged_qty: string;
          reorder_threshold: string;
        }>(
          `SELECT id, on_hand_qty::text, reserved_qty::text, returned_qty::text,
                  damaged_qty::text, reorder_threshold::text
           FROM inventory_items
           WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3
           FOR UPDATE`,
          [actor.tenantId, item.product_id, wh]
        );
        const inv = invRes.rows[0];
        if (!inv) {
          throw new InventoryError(404, 'INVENTORY_NOT_FOUND', 'Inventory record not found.');
        }

        const nextTotal = Number(inv.on_hand_qty) + input.quantity;
        const nextReturned = Number(inv.returned_qty) + input.quantity;
        const nextDamaged = Number(inv.damaged_qty) + (input.isDamaged ? input.quantity : 0);
        const nextAvail = nextTotal - Number(inv.reserved_qty) - nextDamaged;

        await tx.query(
          `UPDATE inventory_items
           SET on_hand_qty = $1, returned_qty = $2, damaged_qty = $3, updated_at = NOW()
           WHERE id = $4`,
          [nextTotal, nextReturned, nextDamaged, inv.id]
        );

        await tx.query(
          'UPDATE order_items SET returned_qty = returned_qty + $1 WHERE id = $2',
          [input.quantity, item.id]
        );

        const creditAmount = round2(
          Number(item.unit_price) * input.quantity * (1 + Number(item.gst_rate) / 100)
        );
        const returnNumber = `RET-${new Date().getFullYear()}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;

        const retRes = await tx.query(
          `INSERT INTO order_returns (
             tenant_id, return_number, order_id, dealer_id, order_item_id, product_id,
             warehouse_code, quantity, is_damaged, credit_amount, reason, processed_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING *`,
          [
            actor.tenantId,
            returnNumber,
            orderId,
            item.dealer_id,
            item.id,
            item.product_id,
            wh,
            input.quantity,
            Boolean(input.isDamaged),
            creditAmount,
            sanitizeString(input.reason),
            actor.userId,
          ]
        );

        await tx.query(
          `UPDATE dealers
           SET current_outstanding = GREATEST(0, current_outstanding - $1), updated_at = NOW()
           WHERE id = $2 AND tenant_id = $3`,
          [creditAmount, item.dealer_id, actor.tenantId]
        );

        await recordStockMovement(tx, {
          tenantId: actor.tenantId,
          productId: item.product_id,
          warehouseCode: wh,
          movementType: 'RETURN_IN',
          qtyDelta: input.quantity,
          totalAfter: nextTotal,
          reservedAfter: Number(inv.reserved_qty),
          availableAfter: nextAvail,
          referenceType: 'RETURN',
          referenceId: String(retRes.rows[0]!.id),
          reason: `Return ${returnNumber}: ${input.reason}`,
          createdBy: actor.userId,
        });

        await syncLowStockAlert(tx, {
          tenantId: actor.tenantId,
          productId: item.product_id,
          warehouseCode: wh,
          availableQty: nextAvail,
          reorderThreshold: Number(inv.reorder_threshold),
        });

        await appendOrderHistory(tx, {
          tenantId: actor.tenantId,
          orderId,
          dealerId: item.dealer_id,
          fromStatus: null,
          toStatus: 'RETURN_PROCESSED',
          actorUserId: actor.userId,
          actorRole: actor.role,
          notes: `Return ${returnNumber}: ${input.quantity} × ${item.sku_snapshot} (credit INR ${creditAmount.toFixed(2)})`,
        });

        return retRes.rows[0];
      }
    );
  }

  /**
   * Step 12: Complete order tracking view for both Dealer & Distributor.
   */
  async getOrderTracking(actor: BillingActor, orderId: string) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role, dealerId: actor.dealerId },
      async (tx) => {
        const orderRes = await tx.query<Record<string, unknown>>(
          `SELECT o.*, d.business_name AS dealer_name, d.dealer_code
           FROM orders o
           JOIN dealers d ON d.id = o.dealer_id
           WHERE o.id = $1 AND o.tenant_id = $2`,
          [orderId, actor.tenantId]
        );
        const order = orderRes.rows[0];
        if (!order) return null;

        const [items, history, fulfilments, invoices, returns] = await Promise.all([
          tx.query(
            'SELECT * FROM order_items WHERE order_id = $1 AND tenant_id = $2 ORDER BY sku_snapshot ASC',
            [orderId, actor.tenantId]
          ),
          tx.query(
            'SELECT * FROM order_status_history WHERE order_id = $1 AND tenant_id = $2 ORDER BY created_at ASC',
            [orderId, actor.tenantId]
          ),
          tx.query(
            'SELECT * FROM fulfilments WHERE order_id = $1 AND tenant_id = $2 ORDER BY dispatched_at DESC',
            [orderId, actor.tenantId]
          ),
          tx.query(
            'SELECT * FROM invoices WHERE order_id = $1 AND tenant_id = $2 ORDER BY issued_at DESC',
            [orderId, actor.tenantId]
          ),
          tx.query(
            'SELECT * FROM order_returns WHERE order_id = $1 AND tenant_id = $2 ORDER BY created_at DESC',
            [orderId, actor.tenantId]
          ),
        ]);

        const invoiceIds = invoices.rows.map((i) => String((i as { id: string }).id));
        const payments =
          invoiceIds.length > 0
            ? (
                await tx.query(
                  'SELECT * FROM payments WHERE tenant_id = $1 AND invoice_id = ANY($2::uuid[]) ORDER BY created_at DESC',
                  [actor.tenantId, invoiceIds]
                )
              ).rows
            : [];

        return {
          order,
          items: items.rows,
          statusHistory: history.rows,
          fulfilments: fulfilments.rows,
          invoices: invoices.rows,
          payments,
          returns: returns.rows,
        };
      }
    );
  }
}
