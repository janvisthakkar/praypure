import { Platform } from 'react-native';
import type { CatalogueItem, OrderKind, Profile, Retailer } from './api';
import { bookingEnabled as phoneBookingEnabled } from './bookingFlag';

export const colour = {
  ink: '#38251e',
  muted: '#695248',
  background: '#faf5e9',
  paper: '#fffcf6',
  brand: '#563b32',
  accent: '#f5d392',
  third: '#efdfc5',
  outline: '#c7ae95',
  line: '#e4d6c1',
  error: '#9a2a23',
  white: '#ffffff',
};

export const bookingEnabled = phoneBookingEnabled;
export const gpsEnabled = process.env.EXPO_PUBLIC_GPS_CHECKIN_ENABLED === 'true' && Platform.OS !== 'web';

export const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const orderDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export const roleNames: Record<string, string> = {
  admin: 'Administrator',
  salesman: 'Sales representative',
  distributor: 'Distributor',
  retailer: 'Retailer',
};

export function errorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

/** Digits only. Indian numbers keep the last 10 digits when a +91/91 or leading 0 prefix is present. */
export function phoneDigits(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(-10);
  return digits;
}

export type PhoneValidation =
  | { ok: true; digits: string; normalized: string | null; error: '' }
  | { ok: false; digits: string; normalized: null; error: string };

/**
 * Validates an Indian 10-digit mobile number.
 * Strips spaces, dashes, parentheses, dots, and optional leading +91 / 91 (12 digits) / 0 (11 digits).
 * Allows empty values when required is false.
 */
export function validateIndianPhone(value: string, required = false): PhoneValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) return { ok: false, digits: '', normalized: null, error: 'Enter a valid 10-digit phone number' };
    return { ok: true, digits: '', normalized: null, error: '' };
  }
  const compact = trimmed.replace(/[\s\-().]/g, '');
  const unsigned = compact.startsWith('+') ? compact.slice(1) : compact;
  if (!/^\d+$/.test(unsigned)) {
    const digits = unsigned.replace(/\D/g, '');
    return { ok: false, digits, normalized: null, error: 'Enter a valid 10-digit phone number' };
  }
  let digits = unsigned;
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length !== 10) {
    return { ok: false, digits, normalized: null, error: 'Enter a valid 10-digit phone number' };
  }
  return { ok: true, digits, normalized: digits, error: '' };
}

/** Inline helper text while typing a phone number. Returns empty string when blank or valid. */
export function phoneValidationHint(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const check = validateIndianPhone(trimmed, false);
  if (check.ok) return '';
  if (check.digits.length > 0 && check.digits.length !== 10) {
    return `Enter a valid 10-digit phone number (${check.digits.length}/10 digits)`;
  }
  return check.error;
}

/** GoTrue needs an email; the UI only asks for a phone. */
export function loginFromPhoneOrEmail(value: string) {
  const trimmed = value.trim();
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  const check = validateIndianPhone(trimmed, true);
  if (!check.ok) throw new Error('Enter a valid 10-digit phone number');
  return `${check.digits}@phone.praypure.local`;
}

export function shiftIsoDay(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return kolkataDay();
  const next = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0));
  const yy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(next.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function monthIso(isoDay = kolkataDay()): string {
  return isoDay.slice(0, 7);
}

export function shiftMonthIso(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return monthIso();
  const next = new Date(Date.UTC(y, m - 1 + deltaMonths, 1, 12, 0));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
    .format(new Date(Date.UTC(y, m - 1, 1, 6, 30)));
}

export function titleCase(value: string) {
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Unknown';
}

export function kolkataDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

export function formatDay(iso: string) {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeZone: 'Asia/Kolkata' })
    .format(new Date(Date.UTC(year, month - 1, day, 6, 30)));
}

export function weekdayName(index: number | null) {
  if (index == null || index < 0 || index > 6) return 'Not set';
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][index];
}

export function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function pricesApply(role: Profile['role'], kind: OrderKind) {
  return (role === 'distributor') === (kind === 'replenishment');
}

export function unitAmount(value: number | null | undefined) {
  if (value == null) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

/** Blank uses the catalogue price. A typed price must be zero or more, with at most two decimal places. */
export function parseLinePrice(text: string): { ok: true; price: number | null } | { ok: false; reason: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, price: null };
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, reason: 'Enter a price using numbers only, or clear the field to use the catalogue price.' };
  }
  const price = Number(trimmed);
  if (!Number.isFinite(price) || price < 0 || price > 9_999_999_999.99) {
    return { ok: false, reason: 'Enter a price using numbers only, or clear the field to use the catalogue price.' };
  }
  return { ok: true, price };
}

export function chargeForLine(catalog: number | null, text: string | undefined): { ok: true; price: number } | { ok: false; reason: string } {
  const parsed = parseLinePrice(text ?? '');
  if (!parsed.ok) return parsed;
  if (parsed.price != null) return { ok: true, price: parsed.price };
  if (catalog == null || catalog < 0) return { ok: false, reason: 'Enter a price for this line.' };
  return { ok: true, price: catalog };
}

export function safeText(value: unknown, fallback = ''): string {
  if (value == null) return fallback;
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'undefined' || text.toLowerCase() === 'null') return fallback;
  return text;
}

export function matchesProduct(product: Pick<CatalogueItem, 'collection_name' | 'fragrance' | 'sku'>, query: string) {
  return [product.collection_name, product.fragrance, product.sku].some(value => safeText(value).toLocaleLowerCase().includes(query));
}

/** Preserves the server's product-family sort_order (Agarbatti pack sizes, then Dhoop pack sizes). */
export function collectionNames(products: { collection_name: string }[]) {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const product of products) {
    const name = safeText(product.collection_name);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    ordered.push(name);
  }
  return ordered;
}

export type DatePresetKey =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_30_days'
  | 'last_month'
  | 'this_year';

export function formatShortDay(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    .format(new Date(Date.UTC(year, month - 1, day, 6, 30)));
}

export function formatRangeLabel(from: string, to: string): string {
  const today = kolkataDay();
  if (from === to) {
    if (from === today) return `Today (${formatShortDay(from)})`;
    if (from === shiftIsoDay(today, -1)) return `Yesterday (${formatShortDay(from)})`;
    return formatShortDay(from);
  }
  return `${formatShortDay(from)} – ${formatShortDay(to)}`;
}

export function dateRangeForPreset(preset: DatePresetKey, today = kolkataDay()): { from: string; to: string } {
  const [y, m, d] = today.split('-').map(Number);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') {
    const yday = shiftIsoDay(today, -1);
    return { from: yday, to: yday };
  }
  if (preset === 'this_week') {
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0));
    const dow = dt.getUTCDay(); // 0=Sun..6=Sat -> Monday start
    const diff = dow === 0 ? 6 : dow - 1;
    return { from: shiftIsoDay(today, -diff), to: today };
  }
  if (preset === 'this_month') {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  if (preset === 'last_30_days') {
    return { from: shiftIsoDay(today, -29), to: today };
  }
  if (preset === 'last_month') {
    const prevYm = shiftMonthIso(today.slice(0, 7), -1);
    const [py, pm] = prevYm.split('-').map(Number);
    const lastDay = new Date(Date.UTC(py, pm, 0, 12, 0)).getUTCDate();
    return { from: `${prevYm}-01`, to: `${prevYm}-${String(lastDay).padStart(2, '0')}` };
  }
  return { from: `${y}-01-01`, to: today };
}

export function retailerTitle(retailer: Pick<Retailer, 'id' | 'name' | 'area'>) {
  const name = retailer.name?.trim() || (retailer.id ? `Unnamed shop (${retailer.id.slice(0, 8)})` : 'New shop');
  return [name, retailer.area].filter(Boolean).join(' · ');
}

/** Collections that start on Box even though they are small packs (10 Sticks Dhoop and Loose Agarbatti). */
function startsOnBox(collection: string) {
  const name = collection.toLowerCase();
  if (!/10\s*sticks?/.test(name)) return false;
  if (/loose/.test(name) && /agarbatti/.test(name)) return true;
  return /dhoop/.test(name) && !/loose/.test(name);
}

/** Every product and mix can be booked as DZ or Box. One DZ is 12 units, one Box is 1 unit. */
export function canSwitchUnit(_collection?: string) {
  return true;
}

export function sellsByDozen(collection: string) {
  if (startsOnBox(collection)) return false;
  const name = collection.toLowerCase();
  if (/100|90|33/.test(name)) return false;
  return /10\s*sticks?/.test(name) || (/tube/.test(name) && /stick|agarbatti|dhoop/.test(name))
    || (/loose/.test(name) && /agarbatti|stick/.test(name));
}

/** A mix starts on DZ and can be switched to Box like any other line. */
export function mixByDozen(_collection?: string) {
  return true;
}

export const mixUnitKey = (collection: string) => `mix:${collection}`;

export function mixUnitFor(chosen?: LineUnit): LineUnit {
  return chosen ?? 'dozen';
}

/** A saved quantity does not remember its unit, so whole dozens read as DZ and anything else as Box. */
export function autoDozen(units: number, collection = '') {
  return sellsByDozen(collection) || (units >= 12 && units % 12 === 0);
}

export function quantityText(units: number, collection = '') {
  return quantityLabel(units, autoDozen(units, collection));
}

export type LineUnit = 'box' | 'dozen';

export function lineUnitFor(collection: string, chosen?: LineUnit): LineUnit {
  return chosen ?? (sellsByDozen(collection) ? 'dozen' : 'box');
}

export function unitStep(unit: LineUnit) {
  return unit === 'dozen' ? 12 : 1;
}

export function convertUnits(units: number, next: LineUnit) {
  if (units <= 0) return 0;
  return next === 'dozen' ? units * 12 : Math.max(1, Math.round(units / 12));
}

export function quantityLabel(units: number, dozen: boolean) {
  if (!dozen) return units === 1 ? '1 Box' : `${units} Boxes`;
  const dozens = units / 12;
  const text = Number.isInteger(dozens) ? String(dozens) : dozens.toFixed(1);
  return `${text} DZ`;
}

export function unitName(unit: LineUnit) {
  return unit === 'dozen' ? 'DZ' : 'Box';
}

export type StatusLook = { label: string; background: string; text: string };

const statusLooks: Record<string, StatusLook> = {
  pending: { label: 'Placed', background: '#efdfc5', text: '#38251e' },
  approved: { label: 'Accepted', background: '#dbeed8', text: '#1f4d1b' },
  partially_delivered: { label: 'Partially delivered', background: '#FDEBD0', text: '#8C4D00' },
  delivered: { label: 'Delivered', background: '#1f6b33', text: '#ffffff' },
  declined: { label: 'Declined', background: '#f6d6d2', text: '#7a1f18' },
  cancelled: { label: 'Cancelled', background: '#d9d4cc', text: '#4a4039' },
};

export function statusLook(status: string): StatusLook {
  return statusLooks[status] ?? { label: titleCase(status), background: '#efdfc5', text: '#38251e' };
}

export function statusLabel(status: string) {
  return statusLook(status).label;
}

/** Editing and cancelling stop once an order is delivered or already closed. */
export function orderIsOpen(status: string) {
  return status === 'pending' || status === 'approved' || status === 'declined';
}

export const eventNames: Record<string, string> = {
  placed: 'Placed',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
  partially_delivered: 'Partially delivered',
  delivered: 'Delivered',
  edited: 'Edited',
  adjusted: 'Adjusted by distributor',
  delivery_reversed: 'Delivery undone',
  reopened: 'Reopened to Placed',
};

export const stockOrderStatusNames: Record<string, string> = {
  submitted: 'Submitted',
  received: 'Received',
  fulfilled: 'Fulfilled',
  cancelled: 'Cancelled',
};

export const stockOrderEventNames: Record<string, string> = {
  submitted: 'Submitted',
  edited: 'Edited',
  received: 'Marked received',
  fulfilled: 'Fulfilled (stock added)',
  fulfilment_reversed: 'Fulfilment undone (stock reversed)',
  cancelled: 'Cancelled',
};

export const companyStockReasonNames: Record<string, string> = {
  opening: 'Opening stock',
  production_inward: 'Production inward',
  purchase_inward: 'Purchase inward',
  wastage: 'Wastage',
  damage: 'Damage',
  sample: 'Sample / promo',
  adjustment: 'Manual adjustment',
  transfer_in: 'Transfer in',
  transfer_out: 'Transfer out',
  distributor_dispatch: 'Dispatched to distributor',
  distributor_dispatch_reversal: 'Dispatch reversed',
  reconcile: 'Physical count reconcile',
};
