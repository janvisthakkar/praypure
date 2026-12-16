import { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { distributorNames, lineTags, liveOrders, loadDaySheet, orderAmount, ordersShareText, type DaySheetResult } from './daySheet';
import { deliveredProgressLabel, summarizeOrders } from './orderStats';
import type { Profile } from './api';
import { colour, errorMessage, formatDay, kolkataDay, money, orderDate, phoneDigits, quantityText, statusLabel } from './format';
import { BackButton, Button, Card, Feedback, ListError, OrderItemRow, StatusBadge } from './ui';
import { Dropdown } from './Dropdown';
import { LocationLink } from './LocationLink';
import { OrderActions } from './OrderActions';
import { OrderDateBar } from './OrderDateBar';
import { OrderHistory } from './OrderHistory';
import { EditOrderScreen } from './EditOrderScreen';

function shiftDay(day: string, by: number) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

export function TodayScreen({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const today = kolkataDay();
  const [day, setDay] = useState(today);
  const [openOnly, setOpenOnly] = useState(false);
  const [result, setResult] = useState<DaySheetResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [shareDistributor, setShareDistributor] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [editing, setEditing] = useState<{ id: string; shop: string } | null>(null);
  const [history, setHistory] = useState<Record<string, number>>({});

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      setResult(await loadDaySheet(profile, { day: day === today ? null : day, open: openOnly }));
    } catch (err) {
      setError(errorMessage(err, 'Could not load orders.'));
    } finally {
      setLoading(false);
    }
  }, [profile, day, today, openOnly]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setShareDistributor(''); setShareNote(''); }, [day, openOnly]);

  const sheet = result?.sheet;
  const groups = sheet ? distributorNames(sheet) : [];
  const chosenDistributor = shareDistributor && groups.includes(shareDistributor) ? shareDistributor : '';
  const chosenPhone = chosenDistributor && sheet
    ? liveOrders(sheet).find(order => (order.distributor || 'No distributor') === chosenDistributor && order.distributor_phone)?.distributor_phone ?? ''
    : '';
  const chosenDigits = chosenPhone ? phoneDigits(chosenPhone) : '';

  async function share(distributor?: string) {
    if (!result) return;
    const message = ordersShareText(result.sheet, distributor);
    try {
      const outcome = await Share.share({ message, title: 'PrayPure orders' });
      if (outcome.action === Share.dismissedAction) return;
      setShareNote(distributor ? `Choose WhatsApp or any contact to send ${distributor}’s orders.` : 'Choose WhatsApp or any app to send.');
    } catch (err) {
      setShareNote(errorMessage(err, 'Could not open the share sheet. The text below can be copied.'));
    }
  }

  async function openWhatsApp(distributor: string, digits: string) {
    if (!result) return;
    const message = ordersShareText(result.sheet, distributor);
    const url = `https://wa.me/91${digits}?text=${encodeURIComponent(message)}`;
    try {
      await Linking.openURL(url);
    } catch {
      await share(distributor);
    }
  }

  if (editing) {
    return (
      <EditOrderScreen
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void load(true); }}
        orderId={editing.id}
        profile={profile}
        shop={editing.shop}
      />
    );
  }

  const isToday = day === today;
  const heading = openOnly ? 'Open orders' : isToday ? 'Today' : formatDay(day);
  const activeOrders = sheet ? liveOrders(sheet) : [];
  const summary = sheet ? (sheet.summary ?? summarizeOrders(sheet.orders)) : null;
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <BackButton onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>{heading}</Text>
      {sheet ? <Text style={styles.meta}>{openOnly ? 'Placed, accepted and partially delivered orders, any day' : formatDay(sheet.day)}{sheet.salesman ? ` · ${sheet.salesman}` : ''}</Text> : null}
      {summary && summary.orders > 0 ? (
        <Text style={styles.meta}>
          {summary.orders} active {summary.orders === 1 ? 'order' : 'orders'} ({money.format(summary.amount)}) · {summary.pending} pending
          {summary.partially_delivered > 0 ? ` (${summary.partially_delivered} partial)` : ''}
          {' · '}{summary.delivered} delivered
          {summary.delivered_units > 0 ? ` (${deliveredProgressLabel(summary)})` : ''}
        </Text>
      ) : null}
      {!openOnly ? (
        <OrderDateBar
          allowRange={false}
          from={day}
          onChange={f => setDay(f)}
          presets={['today', 'yesterday']}
          to={day}
        />
      ) : null}
      <Button label={openOnly ? 'Show a day’s orders' : 'Show open orders (all days)'} onPress={() => setOpenOnly(value => !value)} quiet />
      {loading ? <Feedback text="Loading orders…" busy /> : null}
      <ListError error={error} onRetry={() => void load()} />
      {sheet && !loading ? (
        <>
          {activeOrders.length > 0 ? (
            <Card title="Share orders">
              {groups.length > 0 ? (
                <Dropdown
                  clearLabel="None (share to any number)"
                  label="Distributor (optional)"
                  onChange={value => { setShareDistributor(value); setShareNote(''); }}
                  options={groups.map(name => ({ value: name, label: name }))}
                  placeholder="None (share to any number)"
                  value={chosenDistributor}
                />
              ) : null}
              <Button
                label={chosenDistributor
                  ? `Share ${chosenDistributor}’s orders`
                  : openOnly ? 'Share open orders' : isToday ? 'Share today’s orders' : 'Share these orders'}
                onPress={() => void share(chosenDistributor || undefined)}
              />
              {chosenDistributor && chosenDigits.length === 10 ? (
                <Button
                  label={`WhatsApp ${chosenDistributor}`}
                  onPress={() => void openWhatsApp(chosenDistributor, chosenDigits)}
                  quiet
                />
              ) : null}
              {shareNote ? <Feedback text={shareNote} /> : null}
            </Card>
          ) : null}
          <Text style={styles.section}>Orders</Text>
          {sheet.orders.length === 0 ? <Text style={styles.meta}>{openOnly ? 'No open orders.' : isToday ? 'No orders yet today.' : 'No orders on this day.'}</Text> : null}
          {sheet.orders.map(order => (
            <View key={order.id} style={[styles.card, order.status === 'cancelled' || order.status === 'declined' ? styles.dim : null]}>
              <View style={styles.head}>
                <Text style={[styles.name, styles.grow]}>{order.shop}</Text>
                <StatusBadge status={order.status} />
              </View>
              <Text style={styles.meta}>
                {[order.distributor, order.phone, order.salesman && sheet.role !== 'salesman' ? order.salesman : '']
                  .filter(Boolean).join(' · ')}
              </Text>
              {order.area ? <Text style={styles.meta}>{order.area}</Text> : null}
              {order.mix.map((mix, index) => {
                const price = Number(mix.unit_price) || 0;
                const del = Number(mix.delivered_quantity ?? 0);
                const tags = [...lineTags(mix)];
                if (del > 0) tags.push(del >= mix.quantity ? 'Delivered' : `Delivered ${del}/${mix.quantity}`);
                return (
                  <OrderItemRow
                    key={`m-${mix.collection}`}
                    index={index + 1}
                    name={`Mix · ${mix.collection}`}
                    quantity={quantityText(mix.quantity, mix.collection)}
                    rate={price === 0 ? 'Free' : `${money.format(price)} each`}
                    amount={money.format(price * mix.quantity)}
                    tags={tags}
                  />
                );
              })}
              {order.lines.map((line, index) => {
                const price = Number(line.unit_price) || 0;
                const del = Number(line.delivered_quantity ?? 0);
                const tags = [...lineTags(line)];
                if (del > 0) tags.push(del >= line.quantity ? 'Delivered' : `Delivered ${del}/${line.quantity}`);
                return (
                  <OrderItemRow
                    key={`${line.collection}-${line.fragrance}`}
                    index={order.mix.length + index + 1}
                    name={line.fragrance || line.collection}
                    subtitle={line.fragrance ? line.collection : null}
                    quantity={quantityText(line.quantity, line.collection)}
                    rate={price === 0 ? 'Free' : `${money.format(price)} each`}
                    amount={money.format(price * line.quantity)}
                    tags={tags}
                  />
                );
              })}
              {Number(order.discount) > 0 ? (
                <Text style={styles.meta}>Discount −{money.format(Number(order.discount))}</Text>
              ) : null}
              <Text style={styles.total}>Total: {money.format(orderAmount(order))}</Text>
              {order.note ? <Text style={styles.meta}>Note: {order.note}</Text> : null}
              {order.status !== 'pending' && order.status_changed_at ? (
                <Text style={styles.meta}>
                  {statusLabel(order.status)} {orderDate.format(new Date(order.status_changed_at))}{order.status_changed_by ? ` · ${order.status_changed_by}` : ''}
                </Text>
              ) : null}
              {order.status_note ? <Text style={styles.meta}>Reason: {order.status_note}</Text> : null}
              {order.edited_at ? <Text style={styles.meta}>Edited {orderDate.format(new Date(order.edited_at))}</Text> : null}
              {order.location ? <LocationLink accuracy={order.location.accuracy_m} at={order.location.at} lat={order.location.lat} lng={order.location.lng} /> : null}
              <OrderActions
                onChanged={() => { setHistory(value => ({ ...value, [order.id]: (value[order.id] ?? 0) + 1 })); void load(true); }}
                onEdit={() => setEditing({ id: order.id, shop: order.shop })}
                orderId={order.id}
                role={profile.role}
                status={order.status}
              />
              <OrderHistory orderId={order.id} version={history[order.id] ?? 0} />
            </View>
          ))}
          {!openOnly ? (
            <>
              <Text style={styles.section}>Copyable text</Text>
              <Text selectable style={styles.preview}>{ordersShareText(sheet, chosenDistributor || undefined)}</Text>
              <Text style={styles.section}>Visits</Text>
              {result?.visitsReady && sheet.visits.length === 0 ? <Text style={styles.meta}>No visit notes.</Text> : null}
              {sheet.visits.map(visit => (
                <View key={visit.id} style={styles.card}>
                  <Text style={styles.name}>{visit.shop || 'Shop'}</Text>
                  {visit.reason ? <Text style={styles.name}>{visit.reason}</Text> : null}
                  {visit.note && visit.note !== visit.reason ? <Text style={styles.body}>{visit.note}</Text> : null}
                  {visit.phone ? <Text style={styles.meta}>{visit.phone}</Text> : null}
                  {visit.location ? <LocationLink accuracy={visit.location.accuracy_m} at={visit.location.at} label="Where the note was written" lat={visit.location.lat} lng={visit.location.lng} /> : null}
                </View>
              ))}
              {!result?.visitsReady ? (
                <Text style={styles.meta}>Visit notes are saved after the field-day database update is applied. Orders above can still be shared.</Text>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  section: { color: colour.ink, fontSize: 18, fontWeight: '800', marginTop: 8 },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  total: { color: colour.ink, fontSize: 16, fontWeight: '800', marginTop: 4 },
  meta: { color: colour.muted, fontSize: 14, lineHeight: 20 },
  body: { color: colour.ink, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 8 },
  third: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  grow: { flexShrink: 1 },
  dim: { opacity: 0.7 },
  preview: { color: colour.ink, backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 12, borderWidth: 1, padding: 12, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: colour.paper, borderColor: colour.outline, borderRadius: 14, borderWidth: 1, padding: 14, gap: 4 },
});
