import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View,
  type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import {
  listMyOrders, type DaySheetSummary, type InboxOrder, type Profile, type StockStatement,
} from './api';
import { getDistributorStock } from './lifecycleApi';
import { lineTags } from './daySheet';
import { DeliverOrderModal, UndoDeliveryModal } from './DeliverOrderModal';
import { EditOrderScreen } from './EditOrderScreen';
import { OrderActions } from './OrderActions';
import { OrderDateBar } from './OrderDateBar';
import { OrderHistory } from './OrderHistory';
import { computeOrderMetrics, deliveredProgressLabel } from './orderStats';
import { colour, dateRangeForPreset, errorMessage, kolkataDay, money, orderDate, quantityLabel } from './format';
import { Button, Card, Feedback, ListError, OrderItemRow, StatusBadge, useKeyboardHeight } from './ui';
import { useRecords } from './useRecords';

type Scope = 'today' | 'open' | 'delivered';
type StatusFilter = 'all' | 'pending' | 'approved' | 'partially_delivered' | 'delivered' | 'declined';

const PAGE_SIZE = 25;

function formatSlip(o: InboxOrder) {
  const parts = [
    `PrayPure Order — ${o.shop}`,
    `Date: ${orderDate.format(new Date(o.created_at))}`,
    o.area ? `Area: ${o.area}` : '',
    o.phone ? `Phone: ${o.phone}` : '',
    o.salesman ? `Salesman: ${o.salesman}` : '',
    '',
    ...(o.lines ?? []).map((l, i) => `${i + 1}. ${l.fragrance || l.collection} (${l.collection}) — ${quantityLabel(l.quantity, l.quantity >= 12 && l.quantity % 12 === 0)} × ${money.format(l.unit_price)} = ${money.format(l.quantity * l.unit_price)}`),
    ...(o.mix ?? []).map((m, i) => `${(o.lines ?? []).length + i + 1}. Mix ${m.collection} — ${quantityLabel(m.quantity, m.quantity >= 12 && m.quantity % 12 === 0)} × ${money.format(m.unit_price)} = ${money.format(m.quantity * m.unit_price)}`),
    Number(o.discount ?? 0) > 0 ? `Discount: -${money.format(Number(o.discount ?? 0))}` : '',
    `Total: ${money.format(Number(o.total ?? 0))}`,
  ].filter(Boolean);
  return parts.join('\n');
}

export function DistributorOrdersScreen({
  profile,
  initialScope = 'today',
  onOpenStock,
}: {
  profile: Profile;
  initialScope?: 'today' | 'open' | 'all';
  onOpenStock?: () => void;
}) {
  const todayIso = useMemo(() => kolkataDay(), []);
  const last30 = useMemo(() => dateRangeForPreset('last_30_days'), []);

  const [scope, setScope] = useState<Scope>(initialScope === 'open' ? 'open' : 'today');
  const [fromDay, setFromDay] = useState(todayIso);
  const [toDay, setToDay] = useState(todayIso);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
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

  const [editing, setEditing] = useState<{ id: string; shop: string } | null>(null);
  const [delivering, setDelivering] = useState<{ id: string; shop: string; distributorId: string | null } | null>(null);
  const [undoing, setUndoing] = useState<{ id: string; shop: string } | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [historyVersion, setHistoryVersion] = useState(0);

  const kbHeight = useKeyboardHeight();
  const loadStock = useCallback(async () => [await getDistributorStock()], []);
  const stock = useRecords<StockStatement>(loadStock);

  useEffect(() => {
    if (initialScope === 'open') {
      setScope('open');
    } else if (initialScope === 'all') {
      setScope('delivered');
      setFromDay(last30.from);
      setToDay(last30.to);
    } else {
      setScope('today');
      setFromDay(todayIso);
      setToDay(todayIso);
    }
  }, [initialScope, todayIso, last30]);

  function switchScope(next: Scope) {
    setScope(next);
    setStatusFilter('all');
    if (next === 'today') {
      setFromDay(todayIso);
      setToDay(todayIso);
    } else if (next === 'delivered') {
      setFromDay(last30.from);
      setToDay(last30.to);
    }
  }

  const stockByProduct = useMemo(() => {
    const map = new Map<string, number>();
    const stmt = stock.records[0];
    if (stmt) {
      for (const sku of stmt.skus) map.set(sku.product_id, sku.current);
    }
    return map;
  }, [stock.records]);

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
      const effectiveStatus = scope === 'open'
        ? 'open'
        : scope === 'delivered'
          ? 'delivered_history'
          : (statusFilter === 'all' ? 'all' : statusFilter === 'declined' ? 'cancelled' : statusFilter);
      const res = await listMyOrders({
        from: scope === 'open' ? null : fromDay,
        to: scope === 'open' ? null : toDay,
        status: effectiveStatus,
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
  }, [scope, fromDay, toDay, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => { void fetchPage(0, false); }, 150);
    return () => clearTimeout(t);
  }, [fetchPage]);

  async function refresh() {
    setRefreshing(true);
    await Promise.all([fetchPage(0, false, true), stock.reload()]);
  }

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!hasMore || loading || loadingMoreRef.current) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 220) {
      void fetchPage(orders.length, true);
    }
  }

  if (editing) {
    return (
      <EditOrderScreen
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void refresh();
        }}
        orderId={editing.id}
        profile={profile}
        shop={editing.shop}
      />
    );
  }

  return (
    <View style={styles.flex}>
      <ScrollView
        contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
        scrollEventThrottle={160}
      >
        <Text accessibilityRole="header" style={styles.title}>Orders</Text>

        <View style={styles.scopeRow}>
          {([
            ['today', 'Today & Date'],
            ['open', 'Open (all)'],
            ['delivered', 'Delivered history'],
          ] as [Scope, string][]).map(([key, label]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              onPress={() => switchScope(key)}
              style={[styles.scopeChip, scope === key && styles.scopeChipOn]}
            >
              <Text style={[styles.scopeText, scope === key && styles.scopeTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {scope !== 'open' ? (
          <OrderDateBar
            from={fromDay}
            onChange={(f, t) => { setFromDay(f); setToDay(t); }}
            presets={scope === 'delivered'
              ? ['last_30_days', 'this_month', 'last_month', 'this_week', 'this_year', 'today']
              : ['today', 'yesterday', 'this_week', 'this_month', 'last_30_days', 'this_year']}
            to={toDay}
          />
        ) : null}

        <TextInput
          accessibilityLabel="Search orders by shop, area, or salesman"
          onChangeText={setSearch}
          placeholder="Search shop, area, or salesman…"
          placeholderTextColor={colour.muted}
          style={styles.search}
          value={search}
        />

        {scope === 'today' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.statusRow}>
            {([
              ['all', 'All'],
              ['pending', 'Placed'],
              ['approved', 'Accepted'],
              ['partially_delivered', 'Part delivered'],
              ['delivered', 'Delivered'],
              ['declined', 'Cancelled / Declined'],
            ] as const).map(([key, label]) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                onPress={() => setStatusFilter(key)}
                style={[styles.filterChip, statusFilter === key && styles.filterChipOn]}
              >
                <Text style={[styles.filterText, statusFilter === key && styles.filterTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {summary ? (
          <View style={styles.summaryBar}>
            <View style={styles.summaryTop}>
              <Text style={styles.summaryText}>
                {summary.orders} active {summary.orders === 1 ? 'order' : 'orders'}
                {summary.cancelled_or_declined > 0 ? ` · ${summary.cancelled_or_declined} closed` : ''}
              </Text>
              <Text style={styles.summaryAmt}>Total: {money.format(summary.amount)}</Text>
            </View>
            {summary.orders > 0 ? (
              <Text style={styles.summarySub}>
                Pending: {summary.pending}
                {summary.partially_delivered > 0 ? ` (${summary.not_delivered} waiting · ${summary.partially_delivered} partial)` : ''}
                {' · '}Delivered: {summary.delivered} ({deliveredProgressLabel(summary)})
              </Text>
            ) : null}
            <Text style={styles.countLine}>
              Showing {orders.length} of {totalCount} matching {totalCount === 1 ? 'order' : 'orders'}
            </Text>
          </View>
        ) : null}

        <ListError error={error} onRetry={() => void fetchPage(0, false)} />
        {loading && !orders.length ? <Feedback busy text="Loading orders…" /> : null}
        {!loading && !error && orders.length === 0 ? (
          <Card>
            <Text style={styles.meta}>No orders match this date and filter.</Text>
          </Card>
        ) : null}

        {orders.map(order => {
          const showHist = Boolean(expandedHistory[order.id]);
          const shortfalls: string[] = [];
          if (order.status === 'pending' || order.status === 'approved' || order.status === 'partially_delivered') {
            for (const l of order.lines ?? []) {
              if (!l.product_id) continue;
              const rem = Math.max(0, Number(l.quantity ?? 0) - Number(l.delivered_quantity ?? 0));
              if (rem <= 0) continue;
              const onHand = stockByProduct.get(l.product_id);
              if (onHand != null && rem > onHand) {
                shortfalls.push(`${l.fragrance || l.collection}: need ${rem}, on hand ${onHand}`);
              }
            }
          }

          return (
            <Card key={order.id}>
              <View style={styles.orderHead}>
                <View style={styles.orderHeadText}>
                  <Text style={styles.shopName}>{order.shop}</Text>
                  <Text style={styles.meta}>
                    {orderDate.format(new Date(order.created_at))}
                    {order.area ? ` · ${order.area}` : ''}
                    {order.salesman ? ` · By ${order.salesman}` : ''}
                  </Text>
                </View>
                <StatusBadge status={order.status} />
              </View>

              {order.phone ? (
                <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${order.phone}`)}>
                  <Text style={styles.phoneLink}>Call shop: {order.phone}</Text>
                </Pressable>
              ) : null}

              {order.note ? <Text style={styles.note}>Note: {order.note}</Text> : null}
              {order.status_note ? <Text style={styles.note}>Reason: {order.status_note}</Text> : null}

              {shortfalls.length > 0 ? (
                <View style={styles.shortfallBox}>
                  <Text style={styles.shortfallTitle}>Stock short for full delivery</Text>
                  {shortfalls.map(msg => <Text key={msg} style={styles.shortfallText}>• {msg}</Text>)}
                  {onOpenStock ? (
                    <Pressable accessibilityRole="button" onPress={onOpenStock} style={{ marginTop: 4 }}>
                      <Text style={styles.phoneLink}>Go to Stock to add inventory →</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              <View>
                {(order.lines ?? []).map((line, idx) => {
                  const qty = Number(line.quantity ?? 0);
                  const del = Number(line.delivered_quantity ?? 0);
                  const price = Number(line.unit_price ?? 0);
                  const tags = [...lineTags(line)];
                  if (del > 0) tags.push(del >= qty ? 'Delivered' : `Delivered ${del}/${qty} bx`);
                  return (
                    <OrderItemRow
                      key={`${order.id}-l-${idx}`}
                      index={idx + 1}
                      name={line.fragrance || line.collection}
                      subtitle={line.fragrance ? line.collection : null}
                      quantity={quantityLabel(qty, qty >= 12 && qty % 12 === 0)}
                      rate={price === 0 ? 'Free (₹0)' : `${money.format(price)}/bx`}
                      amount={money.format(qty * price)}
                      tags={tags}
                    />
                  );
                })}
                {(order.mix ?? []).map((m, idx) => {
                  const qty = Number(m.quantity ?? 0);
                  const del = Number(m.delivered_quantity ?? 0);
                  const price = Number(m.unit_price ?? 0);
                  const tags = [...lineTags(m)];
                  if (del > 0) tags.push(del >= qty ? 'Delivered' : `Delivered ${del}/${qty} bx`);
                  return (
                    <OrderItemRow
                      key={`${order.id}-m-${idx}`}
                      index={(order.lines ?? []).length + idx + 1}
                      name={`Mix · ${m.collection}`}
                      quantity={quantityLabel(qty, qty >= 12 && qty % 12 === 0)}
                      rate={price === 0 ? 'Free (₹0)' : `${money.format(price)}/bx`}
                      amount={money.format(qty * price)}
                      tags={tags}
                    />
                  );
                })}
              </View>

              <View style={styles.footerRow}>
                <View>
                  {Number(order.discount ?? 0) > 0 ? <Text style={styles.meta}>Discount: −{money.format(Number(order.discount ?? 0))}</Text> : null}
                  <Text style={styles.total}>Total: {money.format(Number(order.total ?? 0))}</Text>
                  {order.status === 'partially_delivered' ? (() => {
                    const m = computeOrderMetrics(order);
                    return (
                      <Text style={styles.deliveredSub}>
                        Delivered: {m.delivered_units}/{m.units} bx ({money.format(m.delivered_amount)})
                      </Text>
                    );
                  })() : null}
                </View>
                <View style={styles.miniActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void Share.share({ message: formatSlip(order) })}
                    style={styles.miniBtn}
                  >
                    <Text style={styles.miniBtnText}>Share</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setExpandedHistory(cur => ({ ...cur, [order.id]: !cur[order.id] }))}
                    style={styles.miniBtn}
                  >
                    <Text style={styles.miniBtnText}>{showHist ? 'Hide' : 'History'}</Text>
                  </Pressable>
                </View>
              </View>

              {showHist ? <OrderHistory orderId={order.id} version={historyVersion} /> : null}

              <OrderActions
                onChanged={() => void refresh()}
                onDeliver={() => setDelivering({ id: order.id, shop: order.shop, distributorId: order.distributor_id ?? profile.distributor_id })}
                onEdit={() => setEditing({ id: order.id, shop: order.shop })}
                onUndoDelivery={() => setUndoing({ id: order.id, shop: order.shop })}
                orderId={order.id}
                role={profile.role}
                status={order.status}
              />
            </Card>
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

      <DeliverOrderModal
        distributorId={delivering?.distributorId ?? profile.distributor_id}
        onClose={() => setDelivering(null)}
        onDelivered={() => { setDelivering(null); void refresh(); }}
        onGoToStock={onOpenStock}
        orderId={delivering?.id ?? null}
        shopName={delivering?.shop ?? ''}
        visible={Boolean(delivering)}
      />

      <UndoDeliveryModal
        onClose={() => setUndoing(null)}
        onUndone={() => { setUndoing(null); void refresh(); }}
        orderId={undoing?.id ?? null}
        shopName={undoing?.shop ?? ''}
        visible={Boolean(undoing)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colour.background },
  pad: { padding: 14, gap: 10 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  scopeRow: { flexDirection: 'row', gap: 6 },
  scopeChip: { flex: 1, minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  scopeChipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  scopeText: { color: colour.ink, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  scopeTextOn: { color: colour.white },
  search: { minHeight: 46, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  statusRow: { gap: 6, paddingVertical: 2 },
  filterChip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper, justifyContent: 'center' },
  filterChipOn: { backgroundColor: colour.ink, borderColor: colour.ink },
  filterText: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  filterTextOn: { color: colour.white },
  summaryBar: { backgroundColor: colour.accent, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 4 },
  summaryTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summaryText: { color: colour.ink, fontSize: 14, fontWeight: '700' },
  summaryAmt: { color: colour.brand, fontSize: 15, fontWeight: '800' },
  summarySub: { color: colour.muted, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  countLine: { color: colour.brand, fontSize: 12, fontWeight: '700' },
  deliveredSub: { color: '#1F5A2E', fontSize: 12, fontWeight: '700', marginTop: 2 },
  orderHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  orderHeadText: { flex: 1, gap: 2 },
  shopName: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  phoneLink: { color: colour.brand, fontSize: 14, fontWeight: '700' },
  note: { color: colour.ink, fontSize: 13, backgroundColor: colour.third, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  shortfallBox: { backgroundColor: '#FCEEEB', borderColor: colour.error, borderWidth: 1, borderRadius: 10, padding: 10, gap: 2 },
  shortfallTitle: { color: colour.error, fontSize: 13, fontWeight: '800' },
  shortfallText: { color: colour.ink, fontSize: 12, lineHeight: 17 },
  footerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colour.line },
  total: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  miniActions: { flexDirection: 'row', gap: 6 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.background },
  miniBtnText: { color: colour.brand, fontSize: 13, fontWeight: '700' },
  loadFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 },
});
