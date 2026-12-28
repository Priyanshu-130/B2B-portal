import crypto from 'node:crypto';
import type { Database } from '../../db/database.js';
import type { Role } from '../../security/rbac.js';
import { sanitizeString } from '../../security/sanitize.js';

export interface AnalyticsActor {
  tenantId: string;
  userId: string;
  role: Role;
}

export interface ProcurementRecommendation {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  // Clearly separated: statistical demand estimate vs recommended procurement action
  predictedNextMonthDemand: number;
  demandConfidenceRange: { lower: number; upper: number };
  demandTrend: 'GROWING' | 'STABLE' | 'DECLINING';
  supplierLeadTimeDays: number;
  leadTimeBufferUnits: number;
  safetyStock: number;
  totalStock: number;
  reservedStock: number;
  availableStock: number;
  incomingStock: number;
  openPurchaseOrderQty: number;
  recommendedProcurementQty: number;
  daysOfCover: number | null;
  riskStatus: 'SHORTAGE_RISK' | 'HEALTHY' | 'EXCESS_STOCK';
  explanation: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Pure deterministic stock recommendation calculator:
 *   Suggested Procurement = max(0, ceil(
 *     Forecast Demand + Lead-Time Buffer (if lead time > 7d) + Safety Stock
 *     - Available Stock - Incoming Stock - Existing Open PO Qty
 *   ))
 * Note: Available Stock already excludes Reserved Stock & Damaged Stock
 * (`available = total - reserved - damaged`).
 */
export function computeProcurementRecommendation(input: {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  predictedNextMonthDemand: number;
  p10Qty: number;
  p90Qty: number;
  demandTrend: 'GROWING' | 'STABLE' | 'DECLINING';
  supplierLeadTimeDays: number;
  productSafetyStock: number | null;
  totalStock: number;
  reservedStock: number;
  damagedStock: number;
  incomingStock: number;
  openPurchaseOrderQty: number;
}): ProcurementRecommendation {
  const forecast = Math.max(0, input.predictedNextMonthDemand);
  const available = Math.max(0, input.totalStock - input.reservedStock - input.damagedStock);

  // Use product-specific safety stock if configured; otherwise derive from forecast upper uncertainty
  const safetyStock =
    input.productSafetyStock !== null
      ? Math.max(0, input.productSafetyStock)
      : Math.max(0, Math.ceil(Math.max(0, input.p90Qty - forecast)));

  // Account for supplier lead time beyond a 1-week standard replenishment window
  const dailyDemand = forecast / 30;
  const leadTimeDemand = round2(dailyDemand * input.supplierLeadTimeDays);
  const leadTimeBufferUnits =
    input.supplierLeadTimeDays > 7
      ? Math.ceil(dailyDemand * (input.supplierLeadTimeDays - 7))
      : 0;

  const netRequirement =
    forecast +
    leadTimeBufferUnits +
    safetyStock -
    available -
    input.incomingStock -
    input.openPurchaseOrderQty;

  const recommendedProcurementQty = Math.max(0, Math.ceil(netRequirement));
  const totalPipelineSupply = available + input.incomingStock + input.openPurchaseOrderQty;
  const daysOfCover = dailyDemand > 0 ? round2(available / dailyDemand) : null;

  let riskStatus: ProcurementRecommendation['riskStatus'] = 'HEALTHY';
  if (
    forecast > 0 &&
    (totalPipelineSupply < forecast + safetyStock ||
      (daysOfCover !== null && daysOfCover < input.supplierLeadTimeDays))
  ) {
    riskStatus = 'SHORTAGE_RISK';
  } else if (
    (forecast > 0 && available > forecast * 3) ||
    (forecast === 0 && available > Math.max(20, safetyStock * 3))
  ) {
    riskStatus = 'EXCESS_STOCK';
  }

  // Clear, understandable, non-promissory human explanation
  const parts: string[] = [
    `Estimated next-month demand is ${round2(forecast)} units (statistical estimate, range ${round2(input.p10Qty)}–${round2(input.p90Qty)}; not guaranteed sales).`,
    `Current stock: ${available} available (${input.reservedStock} reserved, ${input.totalStock} total), ${input.incomingStock} incoming, and ${input.openPurchaseOrderQty} on open POs.`,
    `Safety stock: ${safetyStock} units; supplier lead time: ${input.supplierLeadTimeDays} days (~${leadTimeDemand} units demand during lead time${leadTimeBufferUnits > 0 ? `, +${leadTimeBufferUnits} lead-time buffer` : ''}).`,
  ];

  if (recommendedProcurementQty > 0) {
    parts.push(
      `Formula: ${round2(forecast)} (forecast)${leadTimeBufferUnits > 0 ? ` + ${leadTimeBufferUnits} (lead-time buffer)` : ''} + ${safetyStock} (safety) - ${available} (available) - ${input.incomingStock} (incoming) - ${input.openPurchaseOrderQty} (open POs) = recommended purchase of ${recommendedProcurementQty} units.`
    );
  } else if (riskStatus === 'EXCESS_STOCK') {
    parts.push(
      `No purchase recommended: current available stock covers ~${daysOfCover ?? '90+'} days (>3× monthly demand). Consider promotions or dealer bundles to improve inventory turnover.`
    );
  } else {
    parts.push(
      'No purchase needed right now: available, incoming, and open PO stock sufficiently cover estimated demand and safety stock.'
    );
  }

  return {
    productId: input.productId,
    sku: input.sku,
    productName: input.productName,
    category: input.category,
    predictedNextMonthDemand: round2(forecast),
    demandConfidenceRange: { lower: round2(input.p10Qty), upper: round2(input.p90Qty) },
    demandTrend: input.demandTrend,
    supplierLeadTimeDays: input.supplierLeadTimeDays,
    leadTimeBufferUnits,
    safetyStock,
    totalStock: input.totalStock,
    reservedStock: input.reservedStock,
    availableStock: available,
    incomingStock: input.incomingStock,
    openPurchaseOrderQty: input.openPurchaseOrderQty,
    recommendedProcurementQty,
    daysOfCover,
    riskStatus,
    explanation: parts.join(' '),
  };
}

export class AnalyticsRecommendationsService {
  constructor(private readonly db: Database) {}

  /**
   * Complete Distributor Business Analytics:
   * - Monthly & yearly sales
   * - Product-wise, dealer-wise, region-wise sales
   * - Best-selling & slow-moving products
   * - Seasonal sales patterns
   * - Pending payments & aging
   * - Inventory turnover
   */
  async getDistributorBusinessAnalytics(actor: AnalyticsActor) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const tid = actor.tenantId;

        const [
          monthlyRes,
          yearlyRes,
          productRes,
          dealerRes,
          regionRes,
          slowMovingRes,
          seasonalRes,
          pendingPayRes,
          turnoverRes,
        ] = await Promise.all([
          // 1. Monthly sales (combines sales_records + tally_sales_records without double-counting)
          tx.query<{ month: string; revenue: string; units: string }>(
            `SELECT TO_CHAR(sale_date, 'YYYY-MM') AS month,
                    SUM(net_revenue)::text AS revenue,
                    SUM(units_sold)::text AS units
             FROM sales_records
             WHERE tenant_id = $1
             GROUP BY TO_CHAR(sale_date, 'YYYY-MM')
             ORDER BY month ASC
             LIMIT 24`,
            [tid]
          ),
          // 2. Yearly sales
          tx.query<{ year: string; revenue: string; units: string }>(
            `SELECT EXTRACT(YEAR FROM sale_date)::int::text AS year,
                    SUM(net_revenue)::text AS revenue,
                    SUM(units_sold)::text AS units
             FROM sales_records
             WHERE tenant_id = $1
             GROUP BY EXTRACT(YEAR FROM sale_date)
             ORDER BY year ASC`,
            [tid]
          ),
          // 3. Product-wise & best-selling products
          tx.query<{
            product_id: string;
            sku: string;
            name: string;
            category: string;
            units_sold: string;
            revenue: string;
          }>(
            `SELECT p.id AS product_id, p.sku, p.name, p.category,
                    SUM(s.units_sold)::text AS units_sold,
                    SUM(s.net_revenue)::text AS revenue
             FROM sales_records s
             JOIN products p ON p.id = s.product_id
             WHERE s.tenant_id = $1
             GROUP BY p.id, p.sku, p.name, p.category
             ORDER BY SUM(s.net_revenue) DESC
             LIMIT 15`,
            [tid]
          ),
          // 4. Dealer-wise sales
          tx.query<{
            dealer_id: string;
            dealer_code: string;
            business_name: string;
            units_sold: string;
            revenue: string;
          }>(
            `SELECT d.id AS dealer_id, d.dealer_code, d.business_name,
                    SUM(s.units_sold)::text AS units_sold,
                    SUM(s.net_revenue)::text AS revenue
             FROM sales_records s
             JOIN dealers d ON d.id = s.dealer_id
             WHERE s.tenant_id = $1
             GROUP BY d.id, d.dealer_code, d.business_name
             ORDER BY SUM(s.net_revenue) DESC
             LIMIT 15`,
            [tid]
          ),
          // 5. Region-wise sales (from Tally region or Dealer state_code)
          tx.query<{ region: string; revenue: string; units: string }>(
            `SELECT region, SUM(revenue)::text AS revenue, SUM(units)::text AS units
             FROM (
               SELECT COALESCE(d.state_code, 'UNSPECIFIED') AS region,
                      s.net_revenue AS revenue, s.units_sold AS units
               FROM sales_records s
               JOIN dealers d ON d.id = s.dealer_id
               WHERE s.tenant_id = $1
               UNION ALL
               SELECT COALESCE(t.region, 'UNSPECIFIED') AS region,
                      t.net_amount AS revenue, t.quantity_sold AS units
               FROM tally_sales_records t
               WHERE t.tenant_id = $1 AND t.product_id IS NULL
             ) combined
             GROUP BY region
             ORDER BY SUM(revenue) DESC
             LIMIT 12`,
            [tid]
          ),
          // 6. Slow-moving products (stock on hand > 0 with lowest/zero sales in last 90 days)
          tx.query<{
            product_id: string;
            sku: string;
            name: string;
            category: string;
            on_hand_qty: string;
            units_sold_90d: string;
          }>(
            `SELECT p.id AS product_id, p.sku, p.name, p.category,
                    COALESCE(SUM(i.on_hand_qty), 0)::text AS on_hand_qty,
                    COALESCE((
                      SELECT SUM(s.units_sold)
                      FROM sales_records s
                      WHERE s.tenant_id = p.tenant_id
                        AND s.product_id = p.id
                        AND s.sale_date >= CURRENT_DATE - INTERVAL '90 days'
                    ), 0)::text AS units_sold_90d
             FROM products p
             JOIN inventory_items i ON i.product_id = p.id AND i.tenant_id = p.tenant_id
             WHERE p.tenant_id = $1 AND p.is_active = TRUE
             GROUP BY p.id, p.sku, p.name, p.category
             HAVING COALESCE(SUM(i.on_hand_qty), 0) > 0
             ORDER BY COALESCE((
               SELECT SUM(s.units_sold)
               FROM sales_records s
               WHERE s.tenant_id = p.tenant_id
                 AND s.product_id = p.id
                 AND s.sale_date >= CURRENT_DATE - INTERVAL '90 days'
             ), 0) ASC, SUM(i.on_hand_qty) DESC
             LIMIT 10`,
            [tid]
          ),
          // 7. Seasonal sales patterns (Quarterly Q1-Q4)
          tx.query<{ quarter: number; revenue: string; units: string }>(
            `SELECT EXTRACT(QUARTER FROM sale_date)::int AS quarter,
                    SUM(net_revenue)::text AS revenue,
                    SUM(units_sold)::text AS units
             FROM sales_records
             WHERE tenant_id = $1
             GROUP BY EXTRACT(QUARTER FROM sale_date)
             ORDER BY quarter ASC`,
            [tid]
          ),
          // 8. Pending payments & aging buckets
          tx.query<{
            total_pending: string;
            unpaid_count: number;
            bucket_0_30: string;
            bucket_31_60: string;
            bucket_60_plus: string;
          }>(
            `SELECT
               COALESCE(SUM(GREATEST(0, grand_total - paid_amount)), 0)::text AS total_pending,
               COUNT(*)::int AS unpaid_count,
               COALESCE(SUM(CASE WHEN CURRENT_DATE - issued_at::date <= 30 THEN GREATEST(0, grand_total - paid_amount) ELSE 0 END), 0)::text AS bucket_0_30,
               COALESCE(SUM(CASE WHEN CURRENT_DATE - issued_at::date BETWEEN 31 AND 60 THEN GREATEST(0, grand_total - paid_amount) ELSE 0 END), 0)::text AS bucket_31_60,
               COALESCE(SUM(CASE WHEN CURRENT_DATE - issued_at::date > 60 THEN GREATEST(0, grand_total - paid_amount) ELSE 0 END), 0)::text AS bucket_60_plus
             FROM invoices
             WHERE tenant_id = $1 AND payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'OVERDUE')`,
            [tid]
          ),
          // 9. Inventory Turnover (Sales units last 365d / Current on-hand stock)
          tx.query<{ total_units_365d: string; total_on_hand: string; total_stock_value: string }>(
            `SELECT
               COALESCE((SELECT SUM(units_sold) FROM sales_records WHERE tenant_id = $1 AND sale_date >= CURRENT_DATE - INTERVAL '365 days'), 0)::text AS total_units_365d,
               COALESCE((SELECT SUM(on_hand_qty) FROM inventory_items WHERE tenant_id = $1), 0)::text AS total_on_hand,
               COALESCE((SELECT SUM(i.on_hand_qty * p.base_price) FROM inventory_items i JOIN products p ON p.id = i.product_id WHERE i.tenant_id = $1), 0)::text AS total_stock_value`,
            [tid]
          ),
        ]);

        const quarterNames: Record<number, string> = {
          1: 'Q1 (Jan–Mar)',
          2: 'Q2 (Apr–Jun)',
          3: 'Q3 (Jul–Sep)',
          4: 'Q4 (Oct–Dec)',
        };
        const seasonalRaw = seasonalRes.rows.map((r) => ({
          quarter: r.quarter,
          seasonLabel: quarterNames[r.quarter] ?? `Q${r.quarter}`,
          revenue: Number(r.revenue),
          units: Number(r.units),
        }));
        const avgSeasonRev =
          seasonalRaw.length > 0
            ? seasonalRaw.reduce((s, x) => s + x.revenue, 0) / seasonalRaw.length
            : 0;
        const seasonalPatterns = seasonalRaw.map((s) => ({
          ...s,
          seasonalIndex: avgSeasonRev > 0 ? round2(s.revenue / avgSeasonRev) : 1,
        }));

        const units365 = Number(turnoverRes.rows[0]?.total_units_365d ?? 0);
        const onHand = Number(turnoverRes.rows[0]?.total_on_hand ?? 0);
        const turnoverRatio = onHand > 0 ? round2(units365 / onHand) : 0;
        const daysInventoryOnHand = turnoverRatio > 0 ? round2(365 / turnoverRatio) : null;

        const pp = pendingPayRes.rows[0]!;

        return {
          monthlySales: monthlyRes.rows.map((r) => ({
            month: r.month,
            revenue: Number(r.revenue),
            units: Number(r.units),
          })),
          yearlySales: yearlyRes.rows.map((r) => ({
            year: r.year,
            revenue: Number(r.revenue),
            units: Number(r.units),
          })),
          productSales: productRes.rows.map((r) => ({
            productId: r.product_id,
            sku: r.sku,
            name: r.name,
            category: r.category,
            unitsSold: Number(r.units_sold),
            revenue: Number(r.revenue),
          })),
          bestSellingProducts: productRes.rows.slice(0, 5).map((r) => ({
            productId: r.product_id,
            sku: r.sku,
            name: r.name,
            category: r.category,
            unitsSold: Number(r.units_sold),
            revenue: Number(r.revenue),
          })),
          slowMovingProducts: slowMovingRes.rows.map((r) => ({
            productId: r.product_id,
            sku: r.sku,
            name: r.name,
            category: r.category,
            onHandQty: Number(r.on_hand_qty),
            unitsSold90d: Number(r.units_sold_90d),
          })),
          dealerSales: dealerRes.rows.map((r) => ({
            dealerId: r.dealer_id,
            dealerCode: r.dealer_code,
            businessName: r.business_name,
            unitsSold: Number(r.units_sold),
            revenue: Number(r.revenue),
          })),
          regionSales: regionRes.rows.map((r) => ({
            region: r.region,
            revenue: Number(r.revenue),
            units: Number(r.units),
          })),
          seasonalPatterns,
          pendingPayments: {
            totalPending: Number(pp.total_pending),
            unpaidInvoicesCount: pp.unpaid_count,
            aging: {
              days0To30: Number(pp.bucket_0_30),
              days31To60: Number(pp.bucket_31_60),
              days60Plus: Number(pp.bucket_60_plus),
            },
          },
          inventoryTurnover: {
            turnoverRatio,
            daysInventoryOnHand,
            annualUnitsSold: units365,
            currentOnHandUnits: onHand,
            currentStockValue: Number(turnoverRes.rows[0]?.total_stock_value ?? 0),
          },
        };
      }
    );
  }

  /**
   * ML-Powered Intelligent Inventory Recommendations:
   * - Clearly distinguishes predicted next-month demand from recommended procurement qty
   * - Uses exact formula accounting for safety stock, lead time, reserved stock, incoming stock & open POs
   * - Lists shortage risks, excess stock, seasonal recommendations, and dealer-wise demand trends
   */
  async getInventoryRecommendations(actor: AnalyticsActor) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const tid = actor.tenantId;

        const [rowsRes, dealerTrendsRes, seasonalRes] = await Promise.all([
          tx.query<{
            product_id: string;
            sku: string;
            product_name: string;
            category: string;
            supplier_lead_time_days: number;
            safety_stock: string | null;
            total_stock: string;
            reserved_stock: string;
            damaged_stock: string;
            incoming_stock: string;
            open_po_qty: string;
            predicted_qty: string | null;
            p10_qty: string | null;
            p90_qty: string | null;
            demand_trend: string | null;
          }>(
            `SELECT p.id AS product_id, p.sku, p.name AS product_name, p.category,
                    p.supplier_lead_time_days,
                    (SELECT MAX(i.safety_stock)::text FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id) AS safety_stock,
                    COALESCE((SELECT SUM(i.on_hand_qty) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS total_stock,
                    COALESCE((SELECT SUM(i.reserved_qty) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS reserved_stock,
                    COALESCE((SELECT SUM(i.damaged_qty) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS damaged_stock,
                    COALESCE((SELECT SUM(i.incoming_qty) FROM inventory_items i WHERE i.tenant_id = p.tenant_id AND i.product_id = p.id), 0)::text AS incoming_stock,
                    COALESCE((
                      SELECT SUM(GREATEST(0, poi.ordered_qty - poi.received_qty))
                      FROM purchase_order_items poi
                      JOIN purchase_orders po ON po.id = poi.purchase_order_id
                      WHERE poi.tenant_id = p.tenant_id
                        AND poi.product_id = p.id
                        AND po.status IN ('OPEN', 'PARTIALLY_RECEIVED')
                    ), 0)::text AS open_po_qty,
                    f.predicted_qty::text,
                    f.p10_qty::text,
                    f.p90_qty::text,
                    f.demand_trend
             FROM products p
             LEFT JOIN LATERAL (
               SELECT predicted_qty, p10_qty, p90_qty, demand_trend
               FROM forecasts
               WHERE tenant_id = p.tenant_id AND product_id = p.id
               ORDER BY generated_at DESC
               LIMIT 1
             ) f ON TRUE
             WHERE p.tenant_id = $1 AND p.is_active = TRUE
             ORDER BY COALESCE(f.predicted_qty, 0) DESC, p.name ASC
             LIMIT 100`,
            [tid]
          ),
          // Dealer-wise demand trends (recent 90d vs prior 90d)
          tx.query<{
            dealer_id: string;
            dealer_code: string;
            business_name: string;
            recent_90d_units: string;
            prior_90d_units: string;
            recent_90d_revenue: string;
          }>(
            `SELECT d.id AS dealer_id, d.dealer_code, d.business_name,
                    COALESCE(SUM(CASE WHEN s.sale_date >= CURRENT_DATE - INTERVAL '90 days' THEN s.units_sold ELSE 0 END), 0)::text AS recent_90d_units,
                    COALESCE(SUM(CASE WHEN s.sale_date >= CURRENT_DATE - INTERVAL '180 days' AND s.sale_date < CURRENT_DATE - INTERVAL '90 days' THEN s.units_sold ELSE 0 END), 0)::text AS prior_90d_units,
                    COALESCE(SUM(CASE WHEN s.sale_date >= CURRENT_DATE - INTERVAL '90 days' THEN s.net_revenue ELSE 0 END), 0)::text AS recent_90d_revenue
             FROM dealers d
             LEFT JOIN sales_records s ON s.dealer_id = d.id AND s.tenant_id = d.tenant_id
             WHERE d.tenant_id = $1
             GROUP BY d.id, d.dealer_code, d.business_name
             ORDER BY COALESCE(SUM(CASE WHEN s.sale_date >= CURRENT_DATE - INTERVAL '90 days' THEN s.net_revenue ELSE 0 END), 0) DESC
             LIMIT 15`,
            [tid]
          ),
          // Seasonal recommendations by category & quarter
          tx.query<{ category: string; quarter: number; units: string }>(
            `SELECT p.category, EXTRACT(QUARTER FROM s.sale_date)::int AS quarter,
                    SUM(s.units_sold)::text AS units
             FROM sales_records s
             JOIN products p ON p.id = s.product_id
             WHERE s.tenant_id = $1
             GROUP BY p.category, EXTRACT(QUARTER FROM s.sale_date)
             ORDER BY SUM(s.units_sold) DESC
             LIMIT 12`,
            [tid]
          ),
        ]);

        const recommendations = rowsRes.rows.map((r) => {
          const pred = r.predicted_qty !== null ? Number(r.predicted_qty) : 0;
          const p10 = r.p10_qty !== null ? Number(r.p10_qty) : Math.floor(pred * 0.85);
          const p90 = r.p90_qty !== null ? Number(r.p90_qty) : Math.ceil(pred * 1.15);
          const trend =
            r.demand_trend === 'GROWING' || r.demand_trend === 'DECLINING'
              ? r.demand_trend
              : 'STABLE';

          return computeProcurementRecommendation({
            productId: r.product_id,
            sku: r.sku,
            productName: r.product_name,
            category: r.category,
            predictedNextMonthDemand: pred,
            p10Qty: p10,
            p90Qty: p90,
            demandTrend: trend,
            supplierLeadTimeDays: r.supplier_lead_time_days,
            productSafetyStock: r.safety_stock !== null ? Number(r.safety_stock) : null,
            totalStock: Number(r.total_stock),
            reservedStock: Number(r.reserved_stock),
            damagedStock: Number(r.damaged_stock),
            incomingStock: Number(r.incoming_stock),
            openPurchaseOrderQty: Number(r.open_po_qty),
          });
        });

        const shortageRisks = recommendations.filter((r) => r.riskStatus === 'SHORTAGE_RISK');
        const excessStock = recommendations.filter((r) => r.riskStatus === 'EXCESS_STOCK');

        const dealerDemandTrends = dealerTrendsRes.rows.map((d) => {
          const recent = Number(d.recent_90d_units);
          const prior = Number(d.prior_90d_units);
          const changePct =
            prior > 0 ? round2(((recent - prior) / prior) * 100) : recent > 0 ? 100 : 0;
          const trend: 'GROWING' | 'STABLE' | 'DECLINING' =
            changePct > 10 ? 'GROWING' : changePct < -10 ? 'DECLINING' : 'STABLE';
          return {
            dealerId: d.dealer_id,
            dealerCode: d.dealer_code,
            businessName: d.business_name,
            recent90dUnits: recent,
            prior90dUnits: prior,
            recent90dRevenue: Number(d.recent_90d_revenue),
            changePct,
            trend,
          };
        });

        const qLabels: Record<number, string> = {
          1: 'Q1 (Jan–Mar)',
          2: 'Q2 (Apr–Jun)',
          3: 'Q3 (Jul–Sep)',
          4: 'Q4 (Oct–Dec)',
        };
        const seasonalRecommendations = seasonalRes.rows.slice(0, 6).map((s) => ({
          category: s.category,
          peakSeason: qLabels[s.quarter] ?? `Q${s.quarter}`,
          historicalUnits: Number(s.units),
          recommendation: `Historically strong demand for ${s.category} during ${qLabels[s.quarter] ?? `Q${s.quarter}`} (${Number(s.units)} units). Plan supplier purchase orders ahead of lead time before this season begins.`,
        }));

        return {
          disclaimer:
            'Demand forecasts are statistical estimates derived from historical sales patterns and are NOT guaranteed future sales. Recommended purchasing quantities separately account for safety stock, supplier lead time, reserved stock, incoming shipments, and open purchase orders.',
          recommendations,
          shortageRisks,
          excessStock,
          seasonalRecommendations,
          dealerDemandTrends,
        };
      }
    );
  }

  async createPurchaseOrder(
    actor: AnalyticsActor,
    input: {
      supplierName: string;
      warehouseCode?: string;
      expectedDeliveryDate?: string;
      items: Array<{ productId: string; orderedQty: number; unitCost?: number }>;
    }
  ) {
    return this.db.withRlsTransaction(
      { tenantId: actor.tenantId, role: actor.role },
      async (tx) => {
        const poNumber = `PO-${new Date().getFullYear()}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;

        const poRes = await tx.query<Record<string, unknown>>(
          `INSERT INTO purchase_orders (
             tenant_id, po_number, supplier_name, warehouse_code, status, expected_delivery_date, created_by
           ) VALUES ($1, $2, $3, $4, 'OPEN', $5, $6)
           RETURNING *`,
          [
            actor.tenantId,
            poNumber,
            sanitizeString(input.supplierName),
            sanitizeString(input.warehouseCode || 'MAIN'),
            input.expectedDeliveryDate ?? null,
            actor.userId,
          ]
        );
        const po = poRes.rows[0]!;

        for (const item of input.items) {
          await tx.query(
            `INSERT INTO purchase_order_items (
               tenant_id, purchase_order_id, product_id, ordered_qty, unit_cost
             ) VALUES ($1, $2, $3, $4, $5)`,
            [actor.tenantId, po.id, item.productId, item.orderedQty, item.unitCost ?? 0]
          );
        }

        return po;
      }
    );
  }
}
