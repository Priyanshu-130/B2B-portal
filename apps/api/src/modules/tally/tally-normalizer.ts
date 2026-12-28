import crypto from 'node:crypto';
import { sanitizeString } from '../../security/sanitize.js';

export interface TallyColumnMap {
  sku?: string;
  product_name: string;
  transaction_date: string;
  quantity_sold: string;
  selling_price: string;
  region?: string;
  dealer_code?: string;
}

export interface NormalizedTallyRow {
  productSku: string;
  productName: string;
  transactionDate: string; // YYYY-MM-DD
  quantitySold: number;
  sellingPrice: number;
  netAmount: number;
  region: string | null;
  dealerRef: string | null;
  dedupHash: string;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Normalizes dates from diverse Tally CSV/Excel formats into strict YYYY-MM-DD:
 * - Date object (from ExcelJS)
 * - Excel serial number (e.g. 45762)
 * - ISO YYYY-MM-DD
 * - Indian DD-MM-YYYY or DD/MM/YYYY
 * - Tally DD-Mon-YY or DD-Mon-YYYY (e.g. 15-Apr-25, 04-Nov-2026)
 */
export function normalizeTallyDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 70000) {
    // Excel epoch (1899-12-30)
    const ms = Date.UTC(1899, 11, 30) + Math.round(raw) * 86400_000;
    return new Date(ms).toISOString().slice(0, 10);
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(str);
  if (iso) {
    return formatValidDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(str);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    return formatValidDate(year, month, day);
  }

  // Tally DD-Mon-YY or DD-Mon-YYYY (e.g. 12-Apr-25)
  const mon = /^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s](\d{2,4})$/.exec(str);
  if (mon) {
    const day = Number(mon[1]);
    const monthNum = MONTH_MAP[mon[2]!.toLowerCase()];
    let year = Number(mon[3]);
    if (year < 100) year += 2000;
    if (monthNum) {
      return formatValidDate(year, monthNum, day);
    }
  }

  return null;
}

function formatValidDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Extracts a numeric value from Tally strings like "₹ 14,500.00", "25 Nos", "10.5 PCS", "1,200/Box".
 */
export function normalizeTallyNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw).trim();
  if (!str) return null;

  // Strip currency prefixes and thousands commas, then capture leading signed decimal
  const cleaned = str.replace(/^(INR|Rs\.?|₹)\s*/i, '').replace(/,/g, '');
  const match = /^(-?\d+(?:\.\d+)?)/.exec(cleaned);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

export function deriveSkuFromName(productName: string): string {
  const slug = productName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const hash = crypto.createHash('sha1').update(productName.toLowerCase()).digest('hex').slice(0, 6).toUpperCase();
  return `TLY-${slug || 'ITEM'}-${hash}`;
}

export function computeTallyDedupHash(
  tenantId: string,
  row: Omit<NormalizedTallyRow, 'dedupHash'>
): string {
  const canonical = [
    tenantId,
    row.productSku.toLowerCase(),
    row.transactionDate,
    row.quantitySold.toFixed(3),
    row.sellingPrice.toFixed(2),
    (row.dealerRef ?? '').toLowerCase(),
    (row.region ?? '').toLowerCase(),
  ].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Heuristic auto-mapper for arbitrary distributor Tally column names.
 */
export function suggestColumnMapping(headers: string[]): Partial<TallyColumnMap> {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((p) => p.test(h.trim().toLowerCase())));

  return {
    sku: find([/^sku$/, /part\s*no/, /item\s*code/, /product\s*id/, /product\s*code/]),
    product_name: find([
      /product\s*name/,
      /stock\s*item/,
      /item\s*name/,
      /particulars/,
      /description/,
    ]),
    transaction_date: find([/voucher\s*date/, /transaction\s*date/, /invoice\s*date/, /^date$/]),
    quantity_sold: find([/billed\s*qty/, /quantity\s*sold/, /^qty$/, /^quantity$/, /units/]),
    selling_price: find([/selling\s*price/, /^rate$/, /unit\s*price/, /^price$/]),
    region: find([/^region$/, /^state$/, /^zone$/, /^city$/, /territory/]),
    dealer_code: find([/dealer\s*id/, /dealer\s*code/, /party\s*name/, /ledger/, /buyer/, /customer/]),
  };
}

export function validateAndNormalizeTallyRow(
  tenantId: string,
  rawRow: Record<string, unknown>,
  map: TallyColumnMap
): { ok: true; data: NormalizedTallyRow } | { ok: false; field: string; rawValue: string; error: string } {
  const rawName = rawRow[map.product_name];
  const productName = rawName !== undefined && rawName !== null ? sanitizeString(String(rawName)) : '';
  if (!productName) {
    return {
      ok: false,
      field: 'product_name',
      rawValue: String(rawName ?? ''),
      error: `Missing product name in column "${map.product_name}".`,
    };
  }

  const rawSku = map.sku ? rawRow[map.sku] : undefined;
  const productSku =
    rawSku !== undefined && rawSku !== null && String(rawSku).trim().length > 0
      ? sanitizeString(String(rawSku)).slice(0, 64)
      : deriveSkuFromName(productName);

  const rawDate = rawRow[map.transaction_date];
  const transactionDate = normalizeTallyDate(rawDate);
  if (!transactionDate) {
    return {
      ok: false,
      field: 'transaction_date',
      rawValue: String(rawDate ?? ''),
      error: `Invalid date "${String(rawDate ?? '')}" in column "${map.transaction_date}". Expected YYYY-MM-DD, DD-MM-YYYY, or DD-Mon-YY.`,
    };
  }

  const rawQty = rawRow[map.quantity_sold];
  const quantitySold = normalizeTallyNumber(rawQty);
  if (quantitySold === null || quantitySold <= 0) {
    return {
      ok: false,
      field: 'quantity_sold',
      rawValue: String(rawQty ?? ''),
      error: `Invalid quantity "${String(rawQty ?? '')}" in column "${map.quantity_sold}". Must be a positive number.`,
    };
  }

  const rawPrice = rawRow[map.selling_price];
  const sellingPrice = normalizeTallyNumber(rawPrice);
  if (sellingPrice === null || sellingPrice < 0) {
    return {
      ok: false,
      field: 'selling_price',
      rawValue: String(rawPrice ?? ''),
      error: `Invalid selling price "${String(rawPrice ?? '')}" in column "${map.selling_price}". Must be a non-negative number.`,
    };
  }

  const rawRegion = map.region ? rawRow[map.region] : undefined;
  const region =
    rawRegion !== undefined && rawRegion !== null && String(rawRegion).trim()
      ? sanitizeString(String(rawRegion)).slice(0, 120)
      : null;

  const rawDealer = map.dealer_code ? rawRow[map.dealer_code] : undefined;
  const dealerRef =
    rawDealer !== undefined && rawDealer !== null && String(rawDealer).trim()
      ? sanitizeString(String(rawDealer)).slice(0, 120)
      : null;

  const netAmount = Math.round(quantitySold * sellingPrice * 100) / 100;
  const base = {
    productSku,
    productName,
    transactionDate,
    quantitySold,
    sellingPrice,
    netAmount,
    region,
    dealerRef,
  };

  return {
    ok: true,
    data: {
      ...base,
      dedupHash: computeTallyDedupHash(tenantId, base),
    },
  };
}
