import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { OrderChange, OrderEvent } from './api';
import { getOrderChanges, getOrderHistory } from './lifecycleApi';
import { colour, eventNames, money, orderDate, quantityLabel } from './format';

function units(value: number | null) {
  const count = value ?? 0;
  return quantityLabel(count, count >= 12 && count % 12 === 0);
}

const roleNames: Record<string, string> = { salesman: 'salesman', distributor: 'distributor', admin: 'admin' };

export function changeText(change: OrderChange) {
  const label = change.label || 'Item';
  const price = (value: number | null) => (value == null ? '' : Number(value) === 0 ? 'Free' : money.format(Number(value)));
  switch (change.change) {
    case 'added':
      return `Added ${label} · ${units(change.new_quantity)}${change.free ? ' · Free (scheme)' : ` · ${price(change.new_price)} each`}`;
    case 'removed':
      return `Removed ${label} · ${units(change.old_quantity)}`;
    case 'quantity_changed':
      return `${label} quantity ${units(change.old_quantity)} → ${units(change.new_quantity)}`;
    case 'price_changed':
      return `${label} price ${price(change.old_price)} → ${price(change.new_price)}`;
    case 'discount_changed':
      return `Discount ${money.format(Number(change.old_price ?? 0))} → ${money.format(Number(change.new_price ?? 0))}`;
    case 'delivered':
      return `Delivered ${label} · ${units(change.new_quantity)}`;
    case 'delivery_reversed':
      return `Delivery undone · ${label} · ${units(change.old_quantity)}`;
    default:
      return label;
  }
}

export function OrderHistory({ orderId, version = 0 }: { orderId: string; version?: number }) {
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [changes, setChanges] = useState<OrderChange[]>([]);
  useEffect(() => {
    let live = true;
    getOrderHistory(orderId).then(rows => { if (live) setEvents(rows); }, () => { if (live) setEvents([]); });
    getOrderChanges(orderId).then(rows => { if (live) setChanges(rows); }, () => { if (live) setChanges([]); });
    return () => { live = false; };
  }, [orderId, version]);
  if (!events || (events.length === 0 && changes.length === 0)) return null;
  return (
    <View style={styles.box}>
      <Text style={styles.title}>History</Text>
      {events.map(event => (
        <Text key={event.id} style={styles.line}>
          {eventNames[event.event] ?? event.event}
          {event.changed_by_name ? ` · ${event.changed_by_name}` : ''}
          {` · ${orderDate.format(new Date(event.created_at))}`}
          {event.note ? ` · “${event.note}”` : ''}
        </Text>
      ))}
      {changes.length ? <Text style={[styles.title, styles.gap]}>Changes after placing</Text> : null}
      {changes.map(change => (
        <Text key={change.id} style={styles.line}>
          {changeText(change)}
          {change.changed_by_name ? ` · by ${change.changed_by_name}${change.changed_by_role ? ` (${roleNames[change.changed_by_role] ?? change.changed_by_role})` : ''}` : ''}
          {` · ${orderDate.format(new Date(change.created_at))}`}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 2, marginTop: 6 },
  title: { color: colour.ink, fontSize: 14, fontWeight: '800' },
  gap: { marginTop: 4 },
  line: { color: colour.muted, fontSize: 13 },
});
