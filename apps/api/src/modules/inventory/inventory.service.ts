import crypto from 'node:crypto';
import type { Database, DbClient } from '../../db/database.js';
import type { Role } from '../../security/rbac.js';
import { sanitizeString } from '../../security/sanitize.js';
import type { AuditService } from '../audit/audit.service.js';

export class InventoryError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export interface InventoryActor {
  tenantId: string;
  userId: string;
  role: Role;
  dealerId?: string | null;
}

interface InventoryRow {
  id: string;
  product_id: string;
  warehouse_code: string;
  on_hand_qty: string;
  reserved_qty: string;
  sold_qty: string;
  returned_qty: string;
  damaged_qty: string;
  incoming_qty: string;
  reorder_threshold: string;
}

export function computeAvailable(row: {
  on_hand_qty: number | string;
  reserved_qty: number | string;
  damaged_qty: number | string;
}): number {
  return Math.max(
    0,
    Number(row.on_hand_qty) - Number(row.reserved_qty) - Number(row.damaged_qty)
  );
}

/**
 * Evaluates and maintains low_stock_alerts for a product/warehouse inside the current transaction.
 */
export async function syncLowStockAlert(
  tx: DbClient,
  params: {
    tenantId: string;
    productId: string;
    warehouseCode: string;
    availableQty: number;
    reorderThreshold: number;
  }
): Promise<void> {
  if (params.availableQty <= params.reorderThreshold) {
    const existing = await tx.query<{ id: string }>(
      `SELECT id FROM low_stock_alerts
       WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3 AND status = 'OPEN'`,
      [params.tenantId, params.productId, params.warehouseCode]
    );
    if (existing.rows[0]) {
      await tx.query(
        `UPDATE low_stock_alerts
         SET available_qty = $1, reorder_threshold = $2, triggered_at = NOW()
         WHERE id = $3`,
        [params.availableQty, params.reorderThreshold, existing.rows[0].id]
      );
    } else {
      await tx.query(
        `INSERT INTO low_stock_alerts (
           tenant_id, product_id, warehouse_code, available_qty, reorder_threshold, status
         ) VALUES ($1, $2, $3, $4, $5, 'OPEN')`,
        [
          params.tenantId,
          params.productId,
          params.warehouseCode,
          params.availableQty,
          params.reorderThreshold,
        ]
      );
    }
  } else {
    await tx.query(
      `UPDATE low_stock_alerts
       SET status = 'RESOLVED', available_qty = $1, resolved_at = NOW()
       WHERE tenant_id = $2 AND product_id = $3 AND warehouse_code = $4 AND status = 'OPEN'`,
      [params.availableQty, params.tenantId, params.productId, params.warehouseCode]
    );
  }
}

export async function recordStockMovement(
  tx: DbClient,
  params: {
    tenantId: string;
    productId: string;
    warehouseCode: string;
    movementType:
      | 'OPENING'
      | 'PURCHASE_IN'
      | 'INCOMING_ADDED'
      | 'INCOMING_RECEIVED'
      | 'RESERVE'
      | 'RESERVE_RELEASE'
      | 'DISPATCH_OUT'
      | 'RETURN_IN'
      | 'DAMAGED_MARK'
      | 'ADJUSTMENT'
      | 'IMPORT';
    qtyDelta: number;
    totalAfter: number;
    reservedAfter: number;
    availableAfter: number;
    referenceType?: string;
    referenceId?: string;
    reason?: string;
    createdBy: string;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO stock_movements (
       tenant_id, product_id, warehouse_code, movement_type,
       qty_delta, available_after, reserved_after, total_after,
       reference_type, reference_id, reason, created_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      params.tenantId,
      params.productId,
      params.warehouseCode,
      params.movementType,
      params.qtyDelta,
      params.availableAfter,
      params.reservedAfter,
      params.totalAfter,
      params.referenceType ?? null,
      params.referenceId ?? null,
      params.reason ? sanitizeString(params.reason) : null,
      params.createdBy,
    ]
  );
}

export class InventoryService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService
  ) {}

  /**
   * Adjusts stock across any of the 7 stock states atomically with row-level locking,
   * immutable stock_movements recording, and low-stock alert updates.
   */
  async adjustStock(
    actor: InventoryActor,
    input: {
      productId: string;
      warehouseCode: string;
      action: 'PURCHASE_IN' | 'INCOMING_ADDED' | 'RETURN_IN' | 'DAMAGED_MARK' | 'ADJUSTMENT';
      quantity: number;
      receiveFromIncoming?: boolean;
      returnIsDamaged?: boolean;
      reason?: string;
    }
  ) {
    const wh = sanitizeString(input.warehouseCode || 'MAIN');

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role, dealerId: actor.dealerId },
      async (tx) => {
        // Ensure inventory row exists
        await tx.query(
          `INSERT INTO inventory_items (tenant_id, product_id, warehouse_code, on_hand_qty)
           VALUES ($1, $2, $3, 0)
           ON CONFLICT (tenant_id, product_id, warehouse_code) DO NOTHING`,
          [actor.tenantId, input.productId, wh]
        );

        const invRes = await tx.query<InventoryRow>(
          `SELECT * FROM inventory_items
           WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3
           FOR UPDATE`,
          [actor.tenantId, input.productId, wh]
        );
        const inv = invRes.rows[0];
        if (!inv) {
          throw new InventoryError(404, 'INVENTORY_NOT_FOUND', 'Inventory record not found.');
        }

        let total = Number(inv.on_hand_qty);
        const reserved = Number(inv.reserved_qty);
        let damaged = Number(inv.damaged_qty);
        let returned = Number(inv.returned_qty);
        let incoming = Number(inv.incoming_qty);
        const threshold = Number(inv.reorder_threshold);
        let movementType: Parameters<typeof recordStockMovement>[1]['movementType'] =
          input.action;
        let qtyDelta = input.quantity;

        if (input.action === 'PURCHASE_IN') {
          if (input.quantity <= 0) {
            throw new InventoryError(400, 'INVALID_QUANTITY', 'Purchase quantity must be positive.');
          }
          total += input.quantity;
          if (input.receiveFromIncoming) {
            incoming = Math.max(0, incoming - input.quantity);
            movementType = 'INCOMING_RECEIVED';
          }
        } else if (input.action === 'INCOMING_ADDED') {
          if (input.quantity <= 0) {
            throw new InventoryError(400, 'INVALID_QUANTITY', 'Incoming quantity must be positive.');
          }
          incoming += input.quantity;
        } else if (input.action === 'RETURN_IN') {
          if (input.quantity <= 0) {
            throw new InventoryError(400, 'INVALID_QUANTITY', 'Return quantity must be positive.');
          }
          returned += input.quantity;
          total += input.quantity;
          if (input.returnIsDamaged) {
            damaged += input.quantity;
          }
        } else if (input.action === 'DAMAGED_MARK') {
          if (input.quantity <= 0) {
            throw new InventoryError(400, 'INVALID_QUANTITY', 'Damaged quantity must be positive.');
          }
          const avail = total - reserved - damaged;
          if (input.quantity > avail) {
            throw new InventoryError(
              409,
              'INSUFFICIENT_AVAILABLE_STOCK',
              `Cannot mark ${input.quantity} units damaged; only ${avail} available.`
            );
          }
          damaged += input.quantity;
          qtyDelta = -input.quantity;
        } else if (input.action === 'ADJUSTMENT') {
          const nextTotal = total + input.quantity;
          if (nextTotal < reserved + damaged) {
            throw new InventoryError(
              409,
              'INVALID_ADJUSTMENT',
              `Adjustment would violate reserved (${reserved}) + damaged (${damaged}) stock bounds.`
            );
          }
          total = nextTotal;
        }

        const updatedRes = await tx.query<InventoryRow>(
          `UPDATE inventory_items
           SET on_hand_qty = $1,
               damaged_qty = $2,
               returned_qty = $3,
               incoming_qty = $4,
               updated_at = NOW()
           WHERE id = $5
           RETURNING *`,
          [total, damaged, returned, incoming, inv.id]
        );
        const updated = updatedRes.rows[0]!;
        const availableAfter = computeAvailable(updated);

        await recordStockMovement(tx, {
          tenantId: actor.tenantId,
          productId: input.productId,
          warehouseCode: wh,
          movementType,
          qtyDelta,
          totalAfter: total,
          reservedAfter: reserved,
          availableAfter,
          referenceType: 'MANUAL',
          reason: input.reason ?? input.action,
          createdBy: actor.userId,
        });

        await syncLowStockAlert(tx, {
          tenantId: actor.tenantId,
          productId: input.productId,
          warehouseCode: wh,
          availableQty: availableAfter,
          reorderThreshold: threshold,
        });

        return {
          id: updated.id,
          productId: updated.product_id,
          warehouseCode: updated.warehouse_code,
          totalStock: Number(updated.on_hand_qty),
          availableStock: availableAfter,
          reservedStock: Number(updated.reserved_qty),
          soldStock: Number(updated.sold_qty),
          returnedStock: Number(updated.returned_qty),
          damagedStock: Number(updated.damaged_qty),
          incomingStock: Number(updated.incoming_qty),
          reorderThreshold: Number(updated.reorder_threshold),
        };
      }
    );
  }

  /**
   * Business Rules 2 & 3:
   * On order acceptance, atomically lock inventory rows in ascending product_id order
   * (deadlock prevention), verify available stock >= ordered qty, reserve stock,
   * log stock_movements, and update low_stock_alerts.
   */
  async acceptOrder(
    actor: InventoryActor,
    orderId: string,
    warehouseCode = 'MAIN'
  ) {
    const wh = sanitizeString(warehouseCode || 'MAIN');

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          order_number: string;
          status: string;
          dealer_id: string;
        }>(
          `SELECT id, order_number, status, dealer_id
           FROM orders
           WHERE id = $1 AND tenant_id = $2
           FOR UPDATE`,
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
            `Only SUBMITTED orders can be accepted (current status: ${order.status}).`
          );
        }

        // Order items sorted by product_id ASC prevents deadlocks across concurrent order acceptances
        const itemsRes = await tx.query<{
          id: string;
          product_id: string;
          sku_snapshot: string;
          quantity: string;
        }>(
          `SELECT id, product_id, sku_snapshot, quantity::text
           FROM order_items
           WHERE tenant_id = $1 AND order_id = $2
           ORDER BY product_id ASC`,
          [actor.tenantId, orderId]
        );

        for (const item of itemsRes.rows) {
          const qty = Number(item.quantity);
          const invRes = await tx.query<InventoryRow>(
            `SELECT * FROM inventory_items
             WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3
             FOR UPDATE`,
            [actor.tenantId, item.product_id, wh]
          );
          const inv = invRes.rows[0];
          const available = inv ? computeAvailable(inv) : 0;

          if (!inv || available < qty) {
            throw new InventoryError(
              409,
              'INSUFFICIENT_STOCK',
              `Insufficient available stock for SKU ${item.sku_snapshot}. Available: ${available}, Required: ${qty}.`,
              { productId: item.product_id, sku: item.sku_snapshot, available, required: qty }
            );
          }

          const nextReserved = Number(inv.reserved_qty) + qty;
          const total = Number(inv.on_hand_qty);
          const nextAvailable = total - nextReserved - Number(inv.damaged_qty);

          await tx.query(
            `UPDATE inventory_items
             SET reserved_qty = $1, updated_at = NOW()
             WHERE id = $2`,
            [nextReserved, inv.id]
          );

          await recordStockMovement(tx, {
            tenantId: actor.tenantId,
            productId: item.product_id,
            warehouseCode: wh,
            movementType: 'RESERVE',
            qtyDelta: -qty,
            totalAfter: total,
            reservedAfter: nextReserved,
            availableAfter: nextAvailable,
            referenceType: 'ORDER',
            referenceId: order.id,
            reason: `Reserved for order ${order.order_number}`,
            createdBy: actor.userId,
          });

          await syncLowStockAlert(tx, {
            tenantId: actor.tenantId,
            productId: item.product_id,
            warehouseCode: wh,
            availableQty: nextAvailable,
            reorderThreshold: Number(inv.reorder_threshold),
          });
        }

        const updatedOrder = await tx.query(
          `UPDATE orders SET status = 'APPROVED', updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [order.id]
        );

        await this.audit.log(
          {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            actorRole: actor.role,
            action: 'ORDER_ACCEPTED_STOCK_RESERVED',
            entityType: 'order',
            entityId: order.id,
            outcome: 'SUCCESS',
            metadata: { orderNumber: order.order_number, warehouseCode: wh },
          },
          tx
        );

        return updatedOrder.rows[0];
      }
    );
  }

  /**
   * Business Rule 4:
   * Cancel order and release any remaining unfulfilled reservations atomically.
   */
  async cancelOrder(
    actor: InventoryActor,
    orderId: string,
    warehouseCode = 'MAIN',
    reason = 'Order cancelled'
  ) {
    const wh = sanitizeString(warehouseCode || 'MAIN');

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role, dealerId: actor.dealerId },
      async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          order_number: string;
          status: string;
          dealer_id: string;
        }>(
          `SELECT id, order_number, status, dealer_id
           FROM orders
           WHERE id = $1 AND tenant_id = $2
           FOR UPDATE`,
          [orderId, actor.tenantId]
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new InventoryError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }
        if (['FULFILLED', 'CANCELLED', 'REJECTED'].includes(order.status)) {
          throw new InventoryError(
            409,
            'INVALID_ORDER_STATE',
            `Cannot cancel an order in ${order.status} state.`
          );
        }

        // Only APPROVED, PARTIALLY_APPROVED or PARTIALLY_FULFILLED orders hold inventory reservations
        if (
          order.status === 'APPROVED' ||
          order.status === 'PARTIALLY_APPROVED' ||
          order.status === 'PARTIALLY_FULFILLED'
        ) {
          const itemsRes = await tx.query<{
            id: string;
            product_id: string;
            quantity: string;
            fulfilled_qty: string;
            cancelled_qty: string;
          }>(
            `SELECT id, product_id, quantity::text, fulfilled_qty::text, cancelled_qty::text
             FROM order_items
             WHERE tenant_id = $1 AND order_id = $2
             ORDER BY product_id ASC`,
            [actor.tenantId, orderId]
          );

          for (const item of itemsRes.rows) {
            const unfulfilled =
              Number(item.quantity) - Number(item.fulfilled_qty) - Number(item.cancelled_qty);
            if (unfulfilled <= 0) continue;

            const invRes = await tx.query<InventoryRow>(
              `SELECT * FROM inventory_items
               WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3
               FOR UPDATE`,
              [actor.tenantId, item.product_id, wh]
            );
            const inv = invRes.rows[0];
            if (inv) {
              const nextReserved = Math.max(0, Number(inv.reserved_qty) - unfulfilled);
              const total = Number(inv.on_hand_qty);
              const nextAvailable = total - nextReserved - Number(inv.damaged_qty);

              await tx.query(
                `UPDATE inventory_items SET reserved_qty = $1, updated_at = NOW() WHERE id = $2`,
                [nextReserved, inv.id]
              );

              await recordStockMovement(tx, {
                tenantId: actor.tenantId,
                productId: item.product_id,
                warehouseCode: wh,
                movementType: 'RESERVE_RELEASE',
                qtyDelta: unfulfilled,
                totalAfter: total,
                reservedAfter: nextReserved,
                availableAfter: nextAvailable,
                referenceType: 'ORDER',
                referenceId: order.id,
                reason: `Released reservation on cancel of ${order.order_number}: ${reason}`,
                createdBy: actor.userId,
              });

              await syncLowStockAlert(tx, {
                tenantId: actor.tenantId,
                productId: item.product_id,
                warehouseCode: wh,
                availableQty: nextAvailable,
                reorderThreshold: Number(inv.reorder_threshold),
              });
            }

            await tx.query(
              `UPDATE order_items SET cancelled_qty = cancelled_qty + $1 WHERE id = $2`,
              [unfulfilled, item.id]
            );
          }
        }

        const updatedOrder = await tx.query(
          `UPDATE orders SET status = 'CANCELLED', updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [order.id]
        );

        await this.audit.log(
          {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            actorRole: actor.role,
            action: 'ORDER_CANCELLED_RESERVATION_RELEASED',
            entityType: 'order',
            entityId: order.id,
            outcome: 'SUCCESS',
            metadata: { orderNumber: order.order_number, priorStatus: order.status, reason },
          },
          tx
        );

        return updatedOrder.rows[0];
      }
    );
  }

  /**
   * Business Rule 6:
   * Partial or full order fulfilment. Deducts reserved_qty AND on_hand_qty,
   * increments sold_qty, records DISPATCH_OUT movement, and updates order status.
   */
  async createFulfilment(
    actor: InventoryActor,
    orderId: string,
    input: {
      warehouseCode?: string;
      carrierName?: string;
      trackingNumber?: string;
      notes?: string;
      items: Array<{ orderItemId: string; quantity: number }>;
    }
  ) {
    const wh = sanitizeString(input.warehouseCode || 'MAIN');

    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const orderRes = await tx.query<{
          id: string;
          order_number: string;
          status: string;
          dealer_id: string;
        }>(
          `SELECT id, order_number, status, dealer_id
           FROM orders
           WHERE id = $1 AND tenant_id = $2
           FOR UPDATE`,
          [orderId, actor.tenantId]
        );
        const order = orderRes.rows[0];
        if (!order) {
          throw new InventoryError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        }
        if (
          order.status !== 'APPROVED' &&
          order.status !== 'PARTIALLY_APPROVED' &&
          order.status !== 'PARTIALLY_FULFILLED'
        ) {
          throw new InventoryError(
            409,
            'INVALID_ORDER_STATE',
            `Cannot fulfil order in ${order.status} state. Approve the order first.`
          );
        }

        const orderItemsRes = await tx.query<{
          id: string;
          product_id: string;
          sku_snapshot: string;
          quantity: string;
          approved_qty: string | null;
          fulfilled_qty: string;
          cancelled_qty: string;
        }>(
          `SELECT id, product_id, sku_snapshot, quantity::text, approved_qty::text,
                  fulfilled_qty::text, cancelled_qty::text
           FROM order_items
           WHERE tenant_id = $1 AND order_id = $2`,
          [actor.tenantId, orderId]
        );
        const itemById = new Map(orderItemsRes.rows.map((r) => [r.id, r]));

        // Sort requested lines by product_id ASC for consistent locking order
        const resolved = input.items
          .map((reqItem) => {
            const oi = itemById.get(reqItem.orderItemId);
            if (!oi) {
              throw new InventoryError(
                404,
                'ORDER_ITEM_NOT_FOUND',
                `Order item ${reqItem.orderItemId} not found on this order.`
              );
            }
            const baseQty = oi.approved_qty !== null ? Number(oi.approved_qty) : Number(oi.quantity);
            const remaining = baseQty - Number(oi.fulfilled_qty);
            if (reqItem.quantity > remaining) {
              throw new InventoryError(
                409,
                'EXCEEDS_REMAINING_QUANTITY',
                `Cannot fulfil ${reqItem.quantity} for SKU ${oi.sku_snapshot}; only ${remaining} remaining.`
              );
            }
            return { oi, qty: reqItem.quantity };
          })
          .sort((a, b) => a.oi.product_id.localeCompare(b.oi.product_id));

        const fulfilmentNumber = `FUL-${new Date().getFullYear()}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;

        const fulRes = await tx.query<{ id: string; fulfilment_number: string }>(
          `INSERT INTO fulfilments (
             tenant_id, fulfilment_number, order_id, dealer_id, warehouse_code,
             status, carrier_name, tracking_number, notes, dispatched_by
           ) VALUES ($1, $2, $3, $4, $5, 'DISPATCHED', $6, $7, $8, $9)
           RETURNING *`,
          [
            actor.tenantId,
            fulfilmentNumber,
            order.id,
            order.dealer_id,
            wh,
            input.carrierName ? sanitizeString(input.carrierName) : null,
            input.trackingNumber ? sanitizeString(input.trackingNumber) : null,
            input.notes ? sanitizeString(input.notes) : null,
            actor.userId,
          ]
        );
        const fulfilment = fulRes.rows[0]!;

        for (const { oi, qty } of resolved) {
          const invRes = await tx.query<InventoryRow>(
            `SELECT * FROM inventory_items
             WHERE tenant_id = $1 AND product_id = $2 AND warehouse_code = $3
             FOR UPDATE`,
            [actor.tenantId, oi.product_id, wh]
          );
          const inv = invRes.rows[0];
          if (!inv || Number(inv.reserved_qty) < qty || Number(inv.on_hand_qty) < qty) {
            throw new InventoryError(
              409,
              'RESERVED_STOCK_MISMATCH',
              `Reserved stock inconsistency for SKU ${oi.sku_snapshot}.`
            );
          }

          const nextTotal = Number(inv.on_hand_qty) - qty;
          const nextReserved = Number(inv.reserved_qty) - qty;
          const nextSold = Number(inv.sold_qty) + qty;
          const nextAvailable = nextTotal - nextReserved - Number(inv.damaged_qty);

          await tx.query(
            `UPDATE inventory_items
             SET on_hand_qty = $1, reserved_qty = $2, sold_qty = $3, updated_at = NOW()
             WHERE id = $4`,
            [nextTotal, nextReserved, nextSold, inv.id]
          );

          await tx.query(
            `UPDATE order_items SET fulfilled_qty = fulfilled_qty + $1 WHERE id = $2`,
            [qty, oi.id]
          );

          await tx.query(
            `INSERT INTO fulfilment_items (tenant_id, fulfilment_id, order_item_id, product_id, dispatched_qty)
             VALUES ($1, $2, $3, $4, $5)`,
            [actor.tenantId, fulfilment.id, oi.id, oi.product_id, qty]
          );

          await recordStockMovement(tx, {
            tenantId: actor.tenantId,
            productId: oi.product_id,
            warehouseCode: wh,
            movementType: 'DISPATCH_OUT',
            qtyDelta: -qty,
            totalAfter: nextTotal,
            reservedAfter: nextReserved,
            availableAfter: nextAvailable,
            referenceType: 'FULFILMENT',
            referenceId: fulfilment.id,
            reason: `Dispatched under ${fulfilmentNumber} for order ${order.order_number}`,
            createdBy: actor.userId,
          });

          await syncLowStockAlert(tx, {
            tenantId: actor.tenantId,
            productId: oi.product_id,
            warehouseCode: wh,
            availableQty: nextAvailable,
            reorderThreshold: Number(inv.reorder_threshold),
          });
        }

        // Determine if entire order is now fulfilled or still partially fulfilled
        const remCheck = await tx.query<{ remaining_lines: number }>(
          `SELECT COUNT(*)::int AS remaining_lines
           FROM order_items
           WHERE tenant_id = $1 AND order_id = $2
             AND (COALESCE(approved_qty, quantity) - fulfilled_qty) > 0`,
          [actor.tenantId, order.id]
        );
        const nextStatus =
          (remCheck.rows[0]?.remaining_lines ?? 0) === 0
            ? 'FULFILLED'
            : 'PARTIALLY_FULFILLED';

        await tx.query(
          `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2`,
          [nextStatus, order.id]
        );

        await tx.query(
          `INSERT INTO order_status_history (
             tenant_id, order_id, dealer_id, from_status, to_status, actor_user_id, actor_role, notes
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            actor.tenantId,
            order.id,
            order.dealer_id,
            order.status,
            nextStatus,
            actor.userId,
            actor.role,
            `Dispatched shipment ${fulfilmentNumber}${input.trackingNumber ? ` (Tracking: ${sanitizeString(input.trackingNumber)})` : ''}`,
          ]
        );

        await tx.query(
          `INSERT INTO notifications (
             tenant_id, recipient_role, dealer_id, title, message, type, entity_type, entity_id
           ) VALUES ($1, 'DEALER', $2, $3, $4, 'ORDER_DISPATCHED', 'order', $5)`,
          [
            actor.tenantId,
            order.dealer_id,
            `Order ${order.order_number} Dispatched`,
            `Shipment ${fulfilmentNumber} has been dispatched (${nextStatus.replace('_', ' ')}).`,
            order.id,
          ]
        );

        return {
          fulfilment,
          orderStatus: nextStatus,
        };
      }
    );
  }
}
