import type { StockOrder } from './api';
import { money, orderDate, quantityLabel, statusLabel } from './format';
import { mapsUrl } from './orderLocation';

export type SlipLine = {
  label: string;
  quantity: number;
  delivered?: number;
  dozen: boolean;
  unitPrice: number;
  amount: number;
};

export type OrderSlip = {
  shop: string;
  distributor: string;
  distributorPhone: string;
  lines: SlipLine[];
  discount?: number;
  total: number;
  status?: string;
  location?: { lat: number; lng: number } | null;
};

function quantityGujarati(units: number, dozen: boolean) {
  if (!dozen) return units === 1 ? '1 બોક્સ' : `${units} બોક્સ`;
  const dozens = units / 12;
  const text = Number.isInteger(dozens) ? String(dozens) : dozens.toFixed(1);
  return `${text} ડઝન`;
}

export function orderSlipText(slip: OrderSlip, language: 'en' | 'gu') {
  const gu = language === 'gu';
  const rows = [
    gu ? 'PrayPure ઓર્ડર' : 'PrayPure order',
    `${gu ? 'દુકાન' : 'Shop'}: ${slip.shop}`,
  ];
  if (slip.status) {
    rows.push(`${gu ? 'સ્થિતિ' : 'Status'}: ${statusLabel(slip.status)}`);
  }
  if (slip.distributor) rows.push(`${gu ? 'ડિસ્ટ્રિબ્યુટર' : 'Distributor'}: ${slip.distributor}`);
  if (slip.distributorPhone) rows.push(`${gu ? 'ડિસ્ટ્રિબ્યુટર ફોન' : 'Distributor phone'}: ${slip.distributorPhone}`);
  rows.push('');
  if (!slip.lines.length) rows.push(gu ? 'કોઈ લાઇન નથી.' : 'No lines.');
  slip.lines.forEach((line, index) => {
    const qty = gu ? quantityGujarati(line.quantity, line.dozen) : quantityLabel(line.quantity, line.dozen);
    const rate = line.unitPrice === 0
      ? (gu ? 'મફત (₹0)' : 'Free (₹0)')
      : `${money.format(line.unitPrice)} = ${money.format(line.amount)}`;
    rows.push(`${index + 1}. ${line.label}`);
    rows.push(`   ${qty} × ${rate}`);
    if (line.delivered != null && line.delivered > 0 && line.delivered < line.quantity) {
      const delText = gu ? quantityGujarati(line.delivered, line.dozen) : quantityLabel(line.delivered, line.dozen);
      const remText = gu
        ? quantityGujarati(line.quantity - line.delivered, line.dozen)
        : quantityLabel(line.quantity - line.delivered, line.dozen);
      rows.push(gu ? `   ડિલિવર: ${delText} · બાકી: ${remText}` : `   Delivered: ${delText} · Pending: ${remText}`);
    }
  });
  rows.push('');
  const disc = Number(slip.discount ?? 0);
  if (disc > 0) {
    rows.push(`${gu ? 'ડિસ્કાઉન્ટ' : 'Discount'}: −${money.format(disc)}`);
  }
  rows.push(`${gu ? 'કુલ' : 'Total'}: ${money.format(slip.total)}`);
  if (slip.location) rows.push(`${gu ? 'ડિલિવરી લોકેશન' : 'Delivery location'}: ${mapsUrl(slip.location)}`);
  return rows.join('\n').trim();
}

export function dispatchChallanText(
  order: StockOrder,
  options?: { sourceName?: string | null; challanRef?: string | null },
) {
  const rows = [
    `PrayPure Dispatch Challan — ${order.order_number || 'Stock order'}`,
    `Distributor: ${order.distributor_name}${order.distributor_territory ? ` (${order.distributor_territory})` : ''}`,
    order.distributor_phone ? `Phone: ${order.distributor_phone}` : '',
    options?.sourceName ? `Dispatched from: ${options.sourceName}` : '',
    options?.challanRef ? `Challan ref: ${options.challanRef}` : '',
    `Date: ${orderDate.format(new Date(order.fulfilled_at || order.created_at))}`,
    '',
    ...order.lines.map((line, idx) => {
      const qtyText = line.requested_unit === 'dozen'
        ? `${line.requested_qty} DZ (${line.units} bx)`
        : `${line.units} bx`;
      const name = line.fragrance ? `${line.fragrance} (${line.collection})` : line.collection;
      return `${idx + 1}. ${name} — ${qtyText} × ${money.format(line.unit_price)} = ${money.format(line.units * line.unit_price)}`;
    }),
    '',
    `Total: ${order.units} boxes · ${money.format(order.total)}`,
    order.note ? `Note: ${order.note}` : '',
  ].filter(Boolean);
  return rows.join('\n');
}
