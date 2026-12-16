import {
  fetchDaySheetRpc, getCatalogue, getDistributors, getEmployeeNames, getMyEmployee, getOrderLinesFor,
  getOrderMixFor, getOrders, getShopsByIds,
  type CatalogueItem, type DayLine, type DayMix, type DayOrder, type DaySheet, type DaySheetSummary, type LineMarks, type Profile,
} from './api';
import { mapsUrl } from './orderLocation';
import { summarizeOrders } from './orderStats';
import { formatDay, kolkataDay, money, quantityText } from './format';

export type DaySheetResult = { sheet: DaySheet; visitsReady: boolean };

function asNumber(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

function asLines(value: unknown): DayLine[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => {
    const row = item as Partial<DayLine>;
    return {
      product_id: row.product_id ? String(row.product_id) : null,
      sku: row.sku ? String(row.sku) : null,
      collection: String(row.collection || 'Product'),
      fragrance: row.fragrance ? String(row.fragrance) : null,
      quantity: asNumber(row.quantity),
      delivered_quantity: row.delivered_quantity == null ? 0 : asNumber(row.delivered_quantity),
      unit_price: asNumber(row.unit_price),
      ...asMarks(row),
    };
  });
}

function asMarks(row: Partial<LineMarks>): LineMarks {
  return {
    added_by_role: row.added_by_role ? String(row.added_by_role) : null,
    original_unit_price: row.original_unit_price == null ? null : asNumber(row.original_unit_price),
    price_edited: Boolean(row.price_edited),
  };
}

function asMix(value: unknown): DayMix[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => {
    const row = item as Partial<DayMix>;
    return {
      collection: String(row.collection || 'Mix'),
      quantity: asNumber(row.quantity),
      delivered_quantity: row.delivered_quantity == null ? 0 : asNumber(row.delivered_quantity),
      unit_price: asNumber(row.unit_price),
      ...asMarks(row),
    };
  });
}

function normalizeSummary(raw: Partial<DaySheetSummary> | undefined, orders: DayOrder[]): DaySheetSummary {
  if (!raw) return summarizeOrders(orders);
  const ordersCount = asNumber(raw.orders);
  const delivered = asNumber(raw.delivered);
  const pending = asNumber(raw.pending);
  const partially_delivered = asNumber(raw.partially_delivered);
  const not_delivered = raw.not_delivered != null ? asNumber(raw.not_delivered) : Math.max(0, pending - partially_delivered);
  const units = asNumber(raw.units);
  const delivered_units = asNumber(raw.delivered_units);
  const amount = asNumber(raw.amount);
  const delivered_amount = asNumber(raw.delivered_amount);
  return {
    orders: ordersCount,
    pending,
    not_delivered,
    partially_delivered,
    delivered,
    cancelled_or_declined: asNumber(raw.cancelled_or_declined),
    units,
    delivered_units,
    pending_units: raw.pending_units != null ? asNumber(raw.pending_units) : Math.max(0, units - delivered_units),
    amount,
    delivered_amount,
    pending_amount: raw.pending_amount != null ? asNumber(raw.pending_amount) : Math.max(0, amount - delivered_amount),
  };
}

export function normalizeSheet(raw: DaySheet): DaySheet {
  const orders: DayOrder[] = (Array.isArray(raw.orders) ? raw.orders : []).map(order => ({
    ...order,
    status: String(order.status || 'pending'),
    shop: order.shop || 'Shop',
    distributor_phone: order.distributor_phone ? String(order.distributor_phone) : null,
    lines: asLines(order.lines),
    mix: asMix(order.mix),
    discount: asNumber(order.discount),
    units: order.units == null ? undefined : asNumber(order.units),
    delivered_units: order.delivered_units == null ? undefined : asNumber(order.delivered_units),
    total: order.total == null ? undefined : asNumber(order.total),
    delivered_amount: order.delivered_amount == null ? undefined : asNumber(order.delivered_amount),
    note: order.note ? String(order.note) : null,
  }));
  return {
    day: String(raw.day || kolkataDay()).slice(0, 10),
    salesman: raw.salesman ? String(raw.salesman) : null,
    role: String(raw.role || ''),
    summary: normalizeSummary(raw.summary, orders),
    orders,
    visits: Array.isArray(raw.visits) ? raw.visits : [],
  };
}

function lineAmount(quantity: number, price: number) {
  return quantity * price;
}

/** Short tags for a line: Free (scheme), price edited and who added it. */
export function lineTags(line: LineMarks & { unit_price: number }) {
  const tags: string[] = [];
  if (Number(line.unit_price) === 0) tags.push('Free (scheme)');
  else if (line.price_edited) {
    tags.push(line.original_unit_price != null ? `Price edited (was ${money.format(Number(line.original_unit_price))})` : 'Price edited');
  }
  if (line.added_by_role === 'distributor') tags.push('Added by distributor');
  else if (line.added_by_role === 'salesman') tags.push('Added by salesman');
  else if (line.added_by_role === 'admin') tags.push('Added by admin');
  return tags;
}

function itemShareLines(index: number, title: string, qty: string, unitPrice: number, quantity: number, tags: string[]) {
  const price = Number(unitPrice) || 0;
  const calc = price === 0 ? `${qty} × Free (₹0)` : `${qty} × ${money.format(price)} = ${money.format(price * quantity)}`;
  const tagLine = tags.length ? ` · ${tags.join(' · ')}` : '';
  return [
    `${index}. ${title}`,
    `   ${calc}${tagLine}`,
  ];
}

export function orderSubtotal(order: DayOrder) {
  const lines = order.lines.reduce((sum, line) => sum + lineAmount(line.quantity, line.unit_price), 0);
  const mix = order.mix.reduce((sum, line) => sum + lineAmount(line.quantity, line.unit_price), 0);
  return lines + mix;
}

/** The final amount: the lines total less any discount. */
export function orderAmount(order: DayOrder) {
  return Math.max(0, orderSubtotal(order) - Math.max(0, Number(order.discount) || 0));
}

export function distributorNames(sheet: DaySheet) {
  return [...new Set(liveOrders(sheet).map(order => order.distributor || 'No distributor'))];
}

export function liveOrders(sheet: DaySheet) {
  return sheet.orders.filter(order => order.status !== 'cancelled' && order.status !== 'declined');
}

export function ordersShareText(sheet: DaySheet, distributorName?: string) {
  const active = liveOrders(sheet);
  const orders = distributorName
    ? active.filter(order => (order.distributor || 'No distributor') === distributorName)
    : active;
  const rows = ['PrayPure Connect', formatDay(sheet.day)];
  if (sheet.salesman) rows.push(`Salesman: ${sheet.salesman}`);
  if (distributorName) {
    rows.push(`Distributor: ${distributorName}`);
    const phone = orders.find(order => order.distributor_phone)?.distributor_phone;
    if (phone) rows.push(`Phone: ${phone}`);
  }
  rows.push('');
  if (!orders.length) rows.push('No orders.');
  let units = 0;
  let amount = 0;
  orders.forEach((order, index) => {
    rows.push(`Shop ${index + 1}: ${order.shop}${order.phone ? ` · ${order.phone}` : ''}`);
    if (!distributorName && order.distributor) {
      rows.push(`Distributor: ${order.distributor}${order.distributor_phone ? ` · ${order.distributor_phone}` : ''}`);
    }
    if ((sheet.role === 'admin' || sheet.role === 'distributor') && order.salesman) {
      rows.push(`Salesman: ${order.salesman}`);
    }
    let itemNum = 0;
    for (const mix of order.mix) {
      itemNum += 1;
      rows.push(...itemShareLines(
        itemNum,
        `Mix · ${mix.collection}`,
        quantityText(mix.quantity, mix.collection),
        mix.unit_price,
        mix.quantity,
        lineTags(mix),
      ));
      units += mix.quantity;
    }
    for (const line of order.lines) {
      itemNum += 1;
      const title = line.fragrance ? `${line.fragrance} (${line.collection})` : line.collection;
      rows.push(...itemShareLines(
        itemNum,
        title,
        quantityText(line.quantity, line.collection),
        line.unit_price,
        line.quantity,
        lineTags(line),
      ));
      units += line.quantity;
    }
    amount += orderAmount(order);
    if (Number(order.discount) > 0) rows.push(`Discount: -${money.format(Number(order.discount))}`);
    rows.push(`Shop total: ${money.format(orderAmount(order))}`);
    if (order.location) rows.push(`Delivery location: ${mapsUrl(order.location)}`);
    if (order.note) rows.push(`Note: ${order.note}`);
    rows.push('');
  });
  if (!distributorName && sheet.visits.length) {
    rows.push('Visits');
    for (const visit of sheet.visits) {
      rows.push(`${visit.shop || 'Shop'}${visit.phone ? ` · ${visit.phone}` : ''}`);
      const detail = [visit.reason, visit.note && visit.note !== visit.reason ? visit.note : ''].filter(Boolean).join(' — ');
      rows.push(`   ${detail}`);
      if (visit.location) rows.push(`   ${mapsUrl(visit.location)}`);
    }
    rows.push('');
  }
  rows.push(`Orders: ${orders.length}`);
  rows.push(`Units: ${units}`);
  rows.push(`Total: ${money.format(amount)}`);
  return rows.join('\n').trim();
}

function istDay(iso: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(iso));
}

async function sheetFromOrders(profile: Profile): Promise<DaySheet> {
  const today = kolkataDay();
  const [orders, catalogue, distributors, employee, names] = await Promise.all([
    getOrders({ limit: 100 }),
    getCatalogue().catch(() => [] as CatalogueItem[]),
    getDistributors().catch(() => []),
    profile.employee_id ? getMyEmployee(profile.employee_id).catch(() => null) : Promise.resolve(null),
    getEmployeeNames().catch(() => []),
  ]);
  const mine = orders.filter(order => {
    if (istDay(order.created_at) !== today || order.status === 'cancelled' || order.status === 'declined') return false;
    if (order.kind !== 'retail') return false;
    if (profile.role === 'salesman') {
      return order.employee_id === profile.employee_id || order.created_by === profile.user_id;
    }
    return true;
  });
  const ids = mine.map(order => order.id);
  const shopIds = mine.map(order => order.retailer_id).filter((id): id is string => Boolean(id));
  const [shops, lines, mixes] = await Promise.all([
    getShopsByIds(shopIds),
    getOrderLinesFor(ids).catch(() => []),
    getOrderMixFor(ids).catch(() => []),
  ]);
  const products = new Map(catalogue.map(item => [item.id, item]));
  const shopById = new Map(shops.map(shop => [shop.id, shop]));
  const distributorById = new Map(distributors.map(item => [item.id, item.business_name || item.name]));
  const distributorPhone = new Map(distributors.map(item => [item.id, item.phone || null]));
  const employeeById = new Map(names.map(item => [item.id, item.name]));
  return {
    day: today,
    salesman: employee?.name ?? null,
    role: profile.role,
    visits: [],
    orders: mine.map(order => {
      const shop = order.retailer_id ? shopById.get(order.retailer_id) : undefined;
      return {
        id: order.id,
        kind: order.kind,
        status: order.status,
        created_at: order.created_at,
        note: null,
        discount: Number(order.discount ?? 0) || 0,
        location: order.delivery_lat != null && order.delivery_lng != null
          ? { lat: Number(order.delivery_lat), lng: Number(order.delivery_lng), accuracy_m: order.delivery_accuracy_m, at: order.delivery_located_at ?? order.created_at }
          : null,
        distributor: order.distributor_id ? distributorById.get(order.distributor_id) ?? null : null,
        distributor_id: order.distributor_id,
        distributor_phone: order.distributor_id ? distributorPhone.get(order.distributor_id) ?? null : null,
        shop: order.kind === 'replenishment' ? 'Stock order' : (shop?.name?.trim() || 'Shop'),
        phone: shop?.phone ?? null,
        area: shop?.area ?? null,
        salesman: order.employee_id ? employeeById.get(order.employee_id) ?? employee?.name ?? null : null,
        lines: lines.filter(line => line.order_id === order.id).map(line => {
          const product = products.get(line.product_id);
          return {
            collection: product?.collection_name || 'Product',
            fragrance: product?.fragrance || null,
            quantity: line.quantity,
            unit_price: Number(line.unit_price) || 0,
            ...asMarks(line),
          };
        }),
        mix: mixes.filter(line => line.order_id === order.id).map(line => ({
          collection: line.collection_name,
          quantity: line.quantity,
          unit_price: Number(line.unit_price) || 0,
          ...asMarks(line),
        })),
      };
    }),
  };
}

async function withDistributorPhones(sheet: DaySheet): Promise<DaySheet> {
  if (sheet.orders.every(order => !order.distributor_id || order.distributor_phone)) return sheet;
  const distributors = await getDistributors().catch(() => []);
  const phones = new Map(distributors.map(item => [item.id, item.phone || null]));
  return {
    ...sheet,
    orders: sheet.orders.map(order => ({
      ...order,
      distributor_phone: order.distributor_phone
        || (order.distributor_id ? phones.get(order.distributor_id) ?? null : null),
    })),
  };
}

export async function loadDaySheet(profile: Profile, options: { day?: string | null; open?: boolean } = {}): Promise<DaySheetResult> {
  const remote = await fetchDaySheetRpc(options.day ?? null, options.open ? 'open' : null);
  if (remote) return { sheet: await withDistributorPhones(normalizeSheet(remote)), visitsReady: true };
  return { sheet: await sheetFromOrders(profile), visitsReady: false };
}
