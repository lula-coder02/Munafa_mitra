/**
 * Server-side input validation and normalisation.
 *
 * Every value that reaches MongoDB is rebuilt from an explicit allow-list of
 * fields with bounded types, so a caller can never smuggle extra keys,
 * operators or oversized strings into a document.
 */

const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/i;
const PIN_RE = /^\d{4,6}$/;
const OTP_RE = /^\d{6}$/;

export const MAX_ITEMS = 50000;
export const MAX_BILLS = 100000;
export const MAX_BILL_LINES = 500;
const MAX_PRICE = 10000000;
const MAX_TOTAL = 1000000000;
const MAX_QTY = 1000000;

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);
}

export function isPin(value) {
  return typeof value === 'string' && PIN_RE.test(value);
}

export function isOtp(value) {
  return typeof value === 'string' && OTP_RE.test(value);
}

/** Strips control characters and angle brackets (stored-XSS vector), trims and caps length. */
export function sanitizeText(value, maxLength = 120) {
  if (typeof value === 'number' || typeof value === 'boolean') value = String(value);
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function toNumber(value, { min = -Infinity, max = Infinity, fallback = 0, integer = false } = {}) {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(parsed)) return fallback;
  let out = integer ? Math.trunc(parsed) : parsed;
  if (out < min) out = min;
  if (out > max) out = max;
  return out;
}

/**
 * Rebuilds the inventory array from known fields only.
 * Returns null when the caller did not send an array (so the existing
 * "only replace what was sent" behaviour of /api/workspace/save is preserved).
 */
export function normalizeItems(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const item of raw.slice(0, MAX_ITEMS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const id = sanitizeText(item.id, 64);
    const name = sanitizeText(item.name, 120);
    if (!id || !name) continue;
    out.push({
      id,
      name,
      barcode: sanitizeText(item.barcode, 64),
      cost: toNumber(item.cost, { min: 0, max: MAX_PRICE }),
      price: toNumber(item.price, { min: 0, max: MAX_PRICE }),
      stock: toNumber(item.stock, { min: 0, max: MAX_QTY, integer: true }),
      sold: toNumber(item.sold, { min: 0, max: MAX_QTY, integer: true })
    });
  }
  return out;
}

export function normalizeBillLines(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const line of raw.slice(0, MAX_BILL_LINES)) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) continue;
    const name = sanitizeText(line.name, 120);
    if (!name) continue;
    out.push({
      id: sanitizeText(line.id, 64),
      name,
      cost: toNumber(line.cost, { min: 0, max: MAX_PRICE }),
      price: toNumber(line.price, { min: 0, max: MAX_PRICE }),
      qty: toNumber(line.qty, { min: 0, max: MAX_QTY, integer: true })
    });
  }
  return out;
}

/** Same contract as normalizeItems: null means "field not supplied". */
export function normalizeBills(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const bill of raw.slice(0, MAX_BILLS)) {
    if (!bill || typeof bill !== 'object' || Array.isArray(bill)) continue;
    const id = sanitizeText(bill.id, 64);
    if (!id) continue;
    out.push({
      id,
      createdAt: sanitizeText(bill.createdAt, 40) || new Date().toISOString(),
      customerName: sanitizeText(bill.customerName, 120) || 'Walk-in Customer',
      mode: sanitizeText(bill.mode, 24).toUpperCase() || 'CASH',
      status: sanitizeText(bill.status, 24).toUpperCase() || 'PAID',
      total: toNumber(bill.total, { min: 0, max: MAX_TOTAL }),
      profit: toNumber(bill.profit, { min: -MAX_TOTAL, max: MAX_TOTAL }),
      items: normalizeBillLines(bill.items)
    });
  }
  return out;
}
