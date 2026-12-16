import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import {
  getOrderLines, getOrderMix, getOrders, listMyOrders,
  type DaySheetSummary, type InboxOrder, type MixLine, type Order, type OrderLine, type OrderStatus, type Profile,
} from './api';
import { bookingEnabled, colour, dateRangeForPreset, errorMessage, kolkataDay, money, orderDate, quantityText } from './format';
import { Button, Card, Feedback, ListError, OrderItemRow, StatusBadge } from './ui';
import { EditOrderScreen } from './EditOrderScreen';
import { OrderActions } from './OrderActions';
import { OrderDateBar } from './OrderDateBar';
import { OrderHistory } from './OrderHistory';
import { lineTags } from './daySheet';
import { deliveredProgressLabel } from './orderStats';
import { LocationLink } from './LocationLink';

const PAGE_SIZE = 25;

export function OrdersScreen({
  profile,
  onRepeat,
  initialDay,
  onConsumeInitialDay,
}: {
  profile: Profile;
  onRepeat: (order: Order, lines: OrderLine[], mix: MixLine[], shopName: string) => void;
  initialDay?: string | null;
  onConsumeInitialDay?: () => void;
}) {
  const today = useMemo(() => kolkataDay(), []);
  const last30 = useMemo(() => dateRangeForPreset('last_30_days'), []);

  const [scope, setScope] = useState<'active' | 'delivered'>('active');
  const [fromDay, setFromDay] = useState(initialDay || today);
  const [toDay, setToDay] = useState(initialDay || today);
  const [search, setSearch] = useState('');

  const [orders, setOrders] = useState<InboxOrder[]>([]);
  const [summary, setSummary] = useState<DaySheetSummary | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const loadingMoreRef = useRef(false);

  const [openId, setOpenId] = useState('');
  const [editing, setEditing] = useState<{ id: string; shop: string } | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [repeatingId, setRepeatingId] = useState('');

  useEffect(() => {
    if (!initialDay) return;
    setScope('active');
    setFromDay(initialDay);
    setToDay(initialDay);
    onConsumeInitialDay?.();
  }, [initialDay, onConsumeInitialDay]);

  useEffect(() => {
    if (!editing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setEditing(null);
      return true;
    });
    return () => sub.remove();
  }, [editing]);

  function switchScope(next: 'active' | 'delivered') {
    setScope(next);
    if (next === 'active') {
      setFromDay(today);
      setToDay(today);
    } else {
      setFromDay(last30.from);
      setToDay(last30.to);
    }
  }

  const fetchPage = useCallback(async (offset: number, append: boolean, quiet = false) => {
    if (append) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else if (!quiet) {
      setLoading(true);
    }
    setError('');
    try {
      const res = await listMyOrders({
        from: fromDay,
        to: toDay,
        status: scope === 'delivered' ? 'delivered_history' : 'all',
        query: search.trim() || null,
        limit: PAGE_SIZE,
        offset,
      });
      setSummary(res.summary);
      setTotalCount(res.total_count);
      setHasMore(res.has_more);
      setOrders(prev => {
        if (!append) return res.orders;
        const seen = new Set(prev.map(o => o.id));
        return [...prev, ...res.orders.filter(o => !seen.has(o.id))];
      });
      if (!append) setHistoryVersion(v => v + 1);
    } catch (err) {
      setError(errorMessage(err, 'Could not load orders.'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
      setRefreshing(false);
      loadingMoreRef.current = false;
    }
  }, [scope, fromDay, toDay, search]);

  useEffect(() => {
    const t = setTimeout(() => { void fetchPage(0, false); }, 150);
    return () => clearTimeout(t);
  }, [fetchPage]);

  async function refresh() {
    setRefreshing(true);
    await fetchPage(0, false, true);
  }

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!hasMore || loading || loadingMoreRef.current) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 220) {
      void fetchPage(orders.length, true);
    }
  }

  async function repeatInboxOrder(item: InboxOrder) {
    if (repeatingId) return;
    setRepeatingId(item.id);
    try {
      const [orderLines, orderMix, recentList] = await Promise.all([
        getOrderLines(item.id),
        getOrderMix(item.id).catch(() => [] as MixLine[]),
        getOrders({ limit: 50 }).catch(() => [] as Order[]),
      ]);
      const matched = recentList.find(o => o.id === item.id);
      const stub: Order = matched ?? {
        id: item.id,
        kind: item.kind === 'replenishment' ? 'replenishment' : 'retail',
        status: item.status as OrderStatus,
        created_at: item.created_at,
        retailer_id: null,
        distributor_id: item.distributor_id ?? null,
        employee_id: null,
        created_by: null,
        delivery_lat: null,
        delivery_lng: null,
        delivery_accuracy_m: null,
        delivery_located_at: null,
      };
      onRepeat(stub, orderLines, orderMix, item.shop);
    } catch (err) {
      setError(errorMessage(err, 'Could not repeat this order.'));
    } finally {
      setRepeatingId('');
    }
  }

  if (editing) {
    return (
      <EditOrderScreen
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void fetchPage(0, false, true);
        }}
        orderId={editing.id}
        profile={profile}
        shop={editing.shop}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.pad}
      onScroll={handleScroll}
      refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      scrollEventThrottle={160}
    >
      <Text accessibilityRole="header" style={styles.title}>Orders</Text>

      <View style={styles.chips}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: scope === 'active' }}
          onPress={() => switchScope('active')}
          style={[styles.chip, scope === 'active' && styles.chipOn]}
        >
          <Text style={[styles.chipText, scope === 'active' && styles.chipTextOn]}>Today &amp; Date</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: scope === 'delivered' }}
          onPress={() => switchScope('delivered')}
          style={[styles.chip, scope === 'delivered' && styles.chipOn]}
        >
          <Text style={[styles.chipText, scope === 'delivered' && styles.chipTextOn]}>Delivered history</Text>
        </Pressable>
      </View>

      <OrderDateBar
        from={fromDay}
        onChange={(f, t) => { setFromDay(f); setToDay(t); }}
        presets={scope === 'delivered'
          ? ['last_30_days', 'this_month', 'last_month', 'this_week', 'this_year', 'today']
          : ['today', 'yesterday', 'this_week', 'this_month', 'last_30_days', 'this_year']}
        to={toDay}
      />

      <TextInput
        onChangeText={setSearch}
        placeholder="Search shop or area…"
        placeholderTextColor={colour.muted}
        style={styles.search}
        value={search}
      />

      {summary ? (
        <Card
          title={scope === 'delivered' ? 'Delivered sales summary' : 'Net sales for selected dates'}
          info="Net value of active orders after discounts, excluding cancelled and declined orders."
        >
          <Text style={styles.daySalesAmount}>{money.format(summary.amount)}</Text>
          <Text style={styles.meta}>
            {summary.orders} active {summary.orders === 1 ? 'order' : 'orders'}
            {summary.orders > 0
              ? ` · ${summary.pending} pending${summary.partially_delivered > 0 ? ` (${summary.partially_delivered} partial)` : ''} · ${summary.delivered} delivered`
              : ''}
            {summary.cancelled_or_declined > 0
              ? ` · ${summary.cancelled_or_declined} cancelled/declined`
              : ''}
          </Text>
          {summary.delivered_units > 0 ? (
            <Text style={styles.meta}>Delivered: {deliveredProgressLabel(summary)}</Text>
          ) : null}
          <Text style={styles.countLine}>
            Showing {orders.length} of {totalCount} matching {totalCount === 1 ? 'order' : 'orders'}
          </Text>
        </Card>
      ) : null}

      <ListError error={error} onRetry={() => void fetchPage(0, false)} />
      {loading && orders.length === 0 ? <Feedback text="Loading orders…" busy /> : null}
      {!loading && !error && orders.length === 0 ? (
        <Feedback text="No orders match the selected dates." />
      ) : null}

      {orders.map(order => {
        const orderLines = order.lines ?? [];
        const orderMix = order.mix ?? [];
        const sub = orderLines.reduce((s, l) => s + Number(l.unit_price) * Number(l.quantity), 0)
          + orderMix.reduce((s, m) => s + Number(m.unit_price) * Number(m.quantity), 0);
        const disc = Math.max(0, Number(order.discount ?? 0) || 0);
        const total = Number(order.total ?? Math.max(0, sub - disc));
        const open = openId === order.id;

        return (
          <Pressable
            key={order.id}
            accessibilityRole="button"
            onPress={() => setOpenId(current => current === order.id ? '' : order.id)}
            style={styles.card}
          >
            <View style={styles.headRow}>
              <Text style={[styles.name, styles.headName]}>{order.shop}</Text>
              <StatusBadge status={order.status} />
            </View>
            <View style={styles.headRow}>
              <Text style={[styles.meta, styles.headName]}>
                {orderDate.format(new Date(order.created_at))}
                {order.area ? ` · ${order.area}` : ''}
              </Text>
              <Text style={styles.name}>{money.format(total)}</Text>
            </View>
            {order.status_note && (order.status === 'declined' || order.status === 'cancelled') ? (
              <Text style={styles.meta}>Reason: {order.status_note}</Text>
            ) : null}

            {open ? (
              <>
                {orderMix.map((line, index) => {
                  const del = Number(line.delivered_quantity ?? 0);
                  const tags = [...lineTags(line)];
                  if (del > 0) tags.push(del >= line.quantity ? 'Delivered' : `Delivered ${del}/${line.quantity}`);
                  return (
                    <OrderItemRow
                      key={`mix-${line.collection}-${index}`}
                      index={index + 1}
                      name={`Mix · ${line.collection}`}
                      quantity={quantityText(line.quantity, line.collection)}
                      rate={line.unit_price === 0 ? 'Free' : `${money.format(line.unit_price)} each`}
                      amount={money.format(line.unit_price * line.quantity)}
                      tags={tags}
                    />
                  );
                })}
                {orderLines.map((line, index) => {
                  const del = Number(line.delivered_quantity ?? 0);
                  const tags = [...lineTags(line)];
                  if (del > 0) tags.push(del >= line.quantity ? 'Delivered' : `Delivered ${del}/${line.quantity}`);
                  return (
                    <OrderItemRow
                      key={`line-${index}-${line.collection}-${line.fragrance}`}
                      index={orderMix.length + index + 1}
                      name={line.fragrance || line.collection}
                      subtitle={line.fragrance ? line.collection : null}
                      quantity={quantityText(line.quantity, line.collection)}
                      rate={line.unit_price === 0 ? 'Free' : `${money.format(line.unit_price)} each`}
                      amount={money.format(line.unit_price * line.quantity)}
                      tags={tags}
                    />
                  );
                })}
                {order.location ? (
                  <LocationLink accuracy={order.location.accuracy_m} at={order.location.at} lat={order.location.lat} lng={order.location.lng} />
                ) : null}
                {disc > 0 ? <Text style={styles.meta}>Lines {money.format(sub)} · Discount −{money.format(disc)}</Text> : null}
                <Text style={styles.name}>Total: {money.format(total)}</Text>
                <OrderActions
                  onChanged={() => void fetchPage(0, false, true)}
                  onEdit={() => setEditing({ id: order.id, shop: order.shop })}
                  orderId={order.id}
                  role={profile.role}
                  status={order.status as OrderStatus}
                />
                <OrderHistory orderId={order.id} version={historyVersion} />
                {bookingEnabled && (orderLines.length > 0 || orderMix.length > 0) ? (
                  <Button
                    disabled={repeatingId === order.id}
                    label={repeatingId === order.id ? 'Preparing…' : 'Repeat this order'}
                    onPress={() => void repeatInboxOrder(order)}
                    quiet
                  />
                ) : null}
              </>
            ) : null}
          </Pressable>
        );
      })}

      {loadingMore ? (
        <View style={styles.loadFooter}>
          <ActivityIndicator color={colour.brand} size="small" />
          <Text style={styles.meta}>Loading more orders…</Text>
        </View>
      ) : hasMore ? (
        <Button
          label={`Load more (${orders.length} of ${totalCount})`}
          onPress={() => void fetchPage(orders.length, true)}
          quiet
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, gap: 10, paddingBottom: 28 },
  title: { color: colour.ink, fontSize: 28, fontWeight: '800' },
  card: { backgroundColor: colour.paper, borderColor: colour.line, borderRadius: 10, borderWidth: 1, padding: 12, gap: 6 },
  name: { color: colour.ink, fontSize: 16, fontWeight: '700' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headName: { flexShrink: 1 },
  meta: { color: colour.muted, fontSize: 14 },
  countLine: { color: colour.brand, fontSize: 12, fontWeight: '700', marginTop: 2 },
  search: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, minHeight: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: colour.outline, paddingHorizontal: 12, backgroundColor: colour.paper },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontWeight: '700', fontSize: 13 },
  chipTextOn: { color: colour.white },
  daySalesAmount: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  loadFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 },
});
