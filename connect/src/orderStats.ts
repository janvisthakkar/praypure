import { money } from './format';

export type OrderStatsSummary = {
  orders: number;
  pending: number;
  not_delivered: number;
  partially_delivered: number;
  delivered: number;
  cancelled_or_declined: number;
  units: number;
  delivered_units: number;
  pending_units: number;
  amount: number;
  delivered_amount: number;
  pending_amount: number;
};

type MetricLine = {
  quantity: number;
  delivered_quantity?: number;
  unit_price: number;
};

export type SummarizableOrder = {
  status: string;
  discount?: number | null;
  units?: number | null;
  delivered_units?: number | null;
  total?: number | null;
  delivered_amount?: number | null;
  lines?: MetricLine[];
  mix?: MetricLine[];
};

export function isActiveOrderStatus(status: string): boolean {
  return status !== 'cancelled' && status !== 'declined';
}

export function isOpenOrderStatus(status: string): boolean {
  return status === 'pending' || status === 'approved' || status === 'partially_delivered';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Mirrors `private.retail_order_metrics` in Postgres:
 * - Active order = status not in ('cancelled', 'declined')
 * - Open / Pending = status in ('pending', 'approved', 'partially_delivered')
 * - Partially delivered orders are counted ONCE in `orders` and ONCE in `pending`,
 *   with their delivered boxes and delivered rupees included in `delivered_units` & `delivered_amount`.
 */
export function computeOrderMetrics(order: SummarizableOrder) {
  const lines = order.lines ?? [];
  const mix = order.mix ?? [];
  const hasItems = lines.length > 0 || mix.length > 0;

  let grossAmount = 0;
  let grossDelivered = 0;
  let lineUnits = 0;
  let lineDeliveredUnits = 0;

  for (const item of [...lines, ...mix]) {
    const qty = Math.max(0, Number(item.quantity ?? 0));
    const delQty = Math.min(qty, Math.max(0, Number(item.delivered_quantity ?? 0)));
    const price = Math.max(0, Number(item.unit_price ?? 0));
    lineUnits += qty;
    lineDeliveredUnits += delQty;
    grossAmount += qty * price;
    grossDelivered += delQty * price;
  }

  const units = order.units != null && Number.isFinite(Number(order.units))
    ? Math.max(0, Number(order.units))
    : lineUnits;

  const discount = Math.max(0, Number(order.discount ?? 0));
  const amount = order.total != null && Number.isFinite(Number(order.total))
    ? Math.max(0, Number(order.total))
    : Math.max(0, grossAmount - discount);

  let delivered_units: number;
  if (order.status === 'delivered') {
    delivered_units = units;
  } else if (order.status === 'partially_delivered') {
    const rawDel = order.delivered_units != null && Number.isFinite(Number(order.delivered_units))
      ? Number(order.delivered_units)
      : lineDeliveredUnits;
    delivered_units = Math.min(units, Math.max(0, rawDel));
  } else {
    delivered_units = 0;
  }

  let delivered_amount: number;
  if (order.delivered_amount != null && Number.isFinite(Number(order.delivered_amount))) {
    delivered_amount = Math.min(amount, Math.max(0, Number(order.delivered_amount)));
  } else if (order.status === 'delivered') {
    delivered_amount = amount;
  } else if (order.status === 'partially_delivered') {
    if (!hasItems || grossAmount <= 0) {
      delivered_amount = units > 0 ? Math.min(amount, round2((amount * delivered_units) / units)) : 0;
    } else if (discount <= 0) {
      delivered_amount = Math.min(amount, round2(grossDelivered));
    } else {
      delivered_amount = Math.min(amount, round2((amount * grossDelivered) / grossAmount));
    }
  } else {
    delivered_amount = 0;
  }

  return {
    units,
    delivered_units,
    pending_units: Math.max(0, units - delivered_units),
    amount: round2(amount),
    delivered_amount: round2(delivered_amount),
    pending_amount: round2(Math.max(0, amount - delivered_amount)),
  };
}

export function summarizeOrders(orders: SummarizableOrder[]): OrderStatsSummary {
  const out: OrderStatsSummary = {
    orders: 0,
    pending: 0,
    not_delivered: 0,
    partially_delivered: 0,
    delivered: 0,
    cancelled_or_declined: 0,
    units: 0,
    delivered_units: 0,
    pending_units: 0,
    amount: 0,
    delivered_amount: 0,
    pending_amount: 0,
  };

  for (const order of orders) {
    if (!isActiveOrderStatus(order.status)) {
      out.cancelled_or_declined += 1;
      continue;
    }
    const m = computeOrderMetrics(order);
    out.orders += 1;
    if (order.status === 'delivered') {
      out.delivered += 1;
    } else if (order.status === 'partially_delivered') {
      out.pending += 1;
      out.partially_delivered += 1;
    } else if (order.status === 'pending' || order.status === 'approved') {
      out.pending += 1;
      out.not_delivered += 1;
    }
    out.units += m.units;
    out.delivered_units += m.delivered_units;
    out.pending_units += m.pending_units;
    out.amount = round2(out.amount + m.amount);
    out.delivered_amount = round2(out.delivered_amount + m.delivered_amount);
    out.pending_amount = round2(out.pending_amount + m.pending_amount);
  }
  return out;
}

/** Human-friendly breakdown under the "Pending" KPI cell. */
export function pendingBreakdownLabel(stats: { pending: number; not_delivered: number; partially_delivered: number }): string {
  if (stats.partially_delivered > 0 && stats.not_delivered > 0) {
    return `${stats.not_delivered} waiting · ${stats.partially_delivered} partial`;
  }
  if (stats.partially_delivered > 0) {
    return `${stats.partially_delivered} partial`;
  }
  return stats.pending > 0 ? 'Waiting' : 'Open';
}

/** Human-friendly delivered quantity progress text when units are available. */
export function deliveredProgressLabel(stats: {
  delivered_amount: number;
  units?: number;
  delivered_units?: number;
}): string {
  const amt = money.format(stats.delivered_amount);
  if ((stats.units ?? 0) > 0 && (stats.delivered_units ?? 0) > 0) {
    return `${amt} · ${stats.delivered_units}/${stats.units} bx`;
  }
  return amt;
}
