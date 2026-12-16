import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  getMyDistributorProfile, getOrderInbox, type DistributorProfile, type InboxOrder, type Profile, type StockStatement,
} from './api';
import { getDistributorStock } from './lifecycleApi';
import { lineTags } from './daySheet';
import { DeliverOrderModal, UndoDeliveryModal } from './DeliverOrderModal';
import { EditOrderScreen } from './EditOrderScreen';
import { OrderActions } from './OrderActions';
import { OrderHistory } from './OrderHistory';
import { computeOrderMetrics, pendingBreakdownLabel } from './orderStats';
import { colour, money, orderDate, quantityLabel } from './format';
import { Button, Card, Feedback, ListError, OrderItemRow, StatusBadge } from './ui';
import { useRecords } from './useRecords';

const pwPromptKey = (userId: string) => `pp.pw_prompt_seen.${userId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
const storeOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export function DistributorHomeScreen({
  profile,
  onOpenOrders,
  onOpenStock,
  onOpenOrderStock,
  onOpenStockOrders,
  onOpenChangePassword,
  passwordUpdatedToken = 0,
}: {
  profile: Profile;
  onOpenOrders: (filter?: 'today' | 'open' | 'all') => void;
  onOpenStock: () => void;
  onOpenOrderStock: () => void;
  onOpenStockOrders: () => void;
  onOpenChangePassword: (weakPrompt: boolean) => void;
  passwordUpdatedToken?: number;
}) {
  const loadProfile = useCallback(async () => [await getMyDistributorProfile()], []);
  const loadInbox = useCallback(() => getOrderInbox(), []);
  const loadStock = useCallback(async () => [await getDistributorStock()], []);

  const distProfile = useRecords<DistributorProfile>(loadProfile);
  const inbox = useRecords<InboxOrder>(loadInbox);
  const stock = useRecords<StockStatement>(loadStock);

  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<{ id: string; shop: string } | null>(null);
  const [delivering, setDelivering] = useState<{ id: string; shop: string; distributorId: string | null } | null>(null);
  const [undoing, setUndoing] = useState<{ id: string; shop: string } | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [historyVersion, setHistoryVersion] = useState(0);
  const [promptVisible, setPromptVisible] = useState(false);

  const data = distProfile.records[0] ?? null;
  const weakPassword = Boolean(data?.password_needs_change);

  useEffect(() => {
    if (passwordUpdatedToken > 0) {
      void distProfile.reload();
    }
  }, [passwordUpdatedToken, distProfile.reload]);

  // Show the starter-password popup ONCE per account; thereafter the reminder lives only in Profile > Account & security.
  useEffect(() => {
    if (!weakPassword) return;
    let live = true;
    const key = pwPromptKey(profile.user_id);
    const check = Platform.OS === 'web'
      ? Promise.resolve('1')
      : SecureStore.getItemAsync(key, storeOptions).catch(() => null);
    void check.then(seen => {
      if (!live || seen) return;
      setPromptVisible(true);
      void SecureStore.setItemAsync(key, '1', storeOptions).catch(() => undefined);
    });
    return () => { live = false; };
  }, [weakPassword, profile.user_id]);

  const stockByProduct = useMemo(() => {
    const map = new Map<string, number>();
    const stmt = stock.records[0];
    if (stmt) {
      for (const sku of stmt.skus) map.set(sku.product_id, sku.current);
    }
    return map;
  }, [stock.records]);

  const latestOrders = useMemo(() => {
    const open = inbox.records.filter(o => o.status === 'pending' || o.status === 'approved' || o.status === 'partially_delivered');
    const rest = inbox.records.filter(o => !open.includes(o));
    return [...open, ...rest].slice(0, 6);
  }, [inbox.records]);

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([distProfile.reload(), inbox.reload(), stock.reload()]);
      setHistoryVersion(v => v + 1);
    } finally {
      setRefreshing(false);
    }
  }

  if (editing) {
    return (
      <EditOrderScreen
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void refreshAll();
        }}
        orderId={editing.id}
        profile={profile}
        shop={editing.shop}
      />
    );
  }

  const displayName = data?.distributor.business_name || data?.distributor.name || 'Distributor';
  const today = data?.totals.today;
  const stockSum = data?.stock;
  const pendingStockOrders = data?.pending_stock_orders ?? 0;

  function stockShortfalls(order: InboxOrder) {
    if (order.status !== 'pending' && order.status !== 'approved' && order.status !== 'partially_delivered') return [];
    const warns: string[] = [];
    for (const line of order.lines ?? []) {
      if (!line.product_id) continue;
      const remaining = Math.max(0, Number(line.quantity ?? 0) - Number(line.delivered_quantity ?? 0));
      if (remaining <= 0) continue;
      const onHand = stockByProduct.get(line.product_id);
      if (onHand != null && remaining > onHand) {
        warns.push(`${line.fragrance || line.collection}: need ${remaining}, on hand ${onHand}`);
      }
    }
    return warns;
  }

  return (
    <ScrollView
      contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refreshAll()} refreshing={refreshing} />}
    >
      <View style={styles.greeting}>
        <Text accessibilityRole="header" style={styles.title}>Hi {displayName}</Text>
        {data?.distributor.territory ? <Text style={styles.meta}>{data.distributor.territory}</Text> : null}
      </View>

      <ListError error={distProfile.error} onRetry={() => void refreshAll()} />

      <Card
        info="Active retail orders assigned to your distributorship for today (IST), excluding cancelled and declined orders. Partially delivered orders stay counted once in Orders and Pending, with delivered boxes and rupees shown under Delivered."
        subtitle={data?.today ? `Today · ${data.today}` : 'Today'}
        title="Today's orders"
      >
        {distProfile.loading && !data ? (
          <Feedback busy text="Loading today's summary…" />
        ) : today ? (
          <>
            <View style={styles.statGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{today.orders}</Text>
                <Text style={styles.statLbl}>Orders</Text>
                {today.units > 0 ? <Text style={styles.statSub}>{today.units} bx</Text> : null}
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, today.pending > 0 && styles.statAccent]}>{today.pending}</Text>
                <Text style={styles.statLbl}>Pending</Text>
                <Text style={styles.statSub}>{pendingBreakdownLabel(today)}</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, styles.statOk]}>{today.delivered}</Text>
                <Text style={styles.statLbl}>Delivered</Text>
                {today.delivered_units > 0 ? <Text style={styles.statSub}>{today.delivered_units}/{today.units} bx</Text> : null}
              </View>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLbl}>Today's order value</Text>
              <Text style={styles.totalAmt}>{money.format(today.amount)}</Text>
            </View>
            {today.orders > 0 ? (
              <View style={styles.subTotalRow}>
                <Text style={styles.meta}>Delivered value</Text>
                <Text style={[styles.subTotalAmt, styles.statOk]}>{money.format(today.delivered_amount)}</Text>
              </View>
            ) : null}
            <View style={styles.btnRow}>
              <View style={styles.half}>
                <Button label="Open orders" onPress={() => onOpenOrders('open')} />
              </View>
              <View style={styles.half}>
                <Button label="All orders" onPress={() => onOpenOrders('today')} quiet />
              </View>
            </View>
          </>
        ) : (
          <Text style={styles.meta}>Pull down to refresh today's numbers.</Text>
        )}
      </Card>

      <Card
        info="Live summary of your on-hand stock across the PrayPure catalogue. Low stock means on-hand quantity is at or below your reorder level."
        title="Stock status"
      >
        {stockSum ? (
          <>
            <View style={styles.statGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{stockSum.in_stock_skus}</Text>
                <Text style={styles.statLbl}>In stock</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, stockSum.low_stock_skus > 0 && styles.statWarn]}>{stockSum.low_stock_skus}</Text>
                <Text style={styles.statLbl}>Low stock</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, stockSum.out_of_stock_skus > 0 && styles.statErr]}>{stockSum.out_of_stock_skus}</Text>
                <Text style={styles.statLbl}>Out of stock</Text>
              </View>
            </View>
            <Text style={styles.meta}>Total on hand: {stockSum.total_units} boxes across {stockSum.total_skus} active SKUs</Text>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenStockOrders}
              style={styles.stockOrdersBar}
            >
              <View style={styles.stockOrdersBody}>
                <Text style={styles.stockOrdersTitle}>My stock orders</Text>
                <Text style={styles.meta}>
                  {pendingStockOrders > 0
                    ? `${pendingStockOrders} pending replenishment ${pendingStockOrders === 1 ? 'order' : 'orders'}`
                    : 'View submitted, fulfilled, or cancelled orders'}
                </Text>
              </View>
              {pendingStockOrders > 0 ? (
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{pendingStockOrders}</Text>
                </View>
              ) : null}
              <Text style={styles.stockOrdersArrow}>›</Text>
            </Pressable>
            <View style={styles.btnRow}>
              <View style={styles.half}>
                <Button label="Order stock" onPress={onOpenOrderStock} />
              </View>
              <View style={styles.half}>
                <Button label="View stock" onPress={onOpenStock} quiet />
              </View>
            </View>
          </>
        ) : (
          <Feedback busy text="Loading stock summary…" />
        )}
      </Card>

      <Card
        info="Open orders appear first with full line items, quantities, rates, and total amount so you can verify everything before accepting, adjusting, declining, or marking delivered."
        subtitle={latestOrders.length ? `Showing ${latestOrders.length} latest` : 'No recent orders yet'}
        title="Latest orders"
      >
        <ListError error={inbox.error} onRetry={() => void inbox.reload()} />
        {inbox.loading && !inbox.records.length ? <Feedback busy text="Loading latest orders…" /> : null}
        {!inbox.loading && !inbox.error && latestOrders.length === 0 ? (
          <Text style={styles.meta}>New orders placed for your distributorship will appear here.</Text>
        ) : null}

        {latestOrders.map(order => {
          const lines = order.lines ?? [];
          const mix = order.mix ?? [];
          const discount = Number(order.discount ?? 0);
          const netTotal = Number(order.total ?? 0);
          const shortfalls = stockShortfalls(order);
          const showHist = Boolean(expandedHistory[order.id]);

          return (
            <View key={order.id} style={styles.orderCard}>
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
                  <Pressable accessibilityRole="button" onPress={onOpenStock} style={{ marginTop: 4 }}>
                    <Text style={styles.phoneLink}>Go to Stock to add inventory →</Text>
                  </Pressable>
                </View>
              ) : null}

              <View style={styles.linesWrap}>
                {lines.map((line, idx) => {
                  const unitPrice = Number(line.unit_price ?? 0);
                  const qty = Number(line.quantity ?? 0);
                  const del = Number(line.delivered_quantity ?? 0);
                  const tags = [...lineTags(line)];
                  if (del > 0) tags.push(del >= qty ? 'Delivered' : `Delivered ${del}/${qty} bx`);
                  return (
                    <OrderItemRow
                      key={`${order.id}-l-${idx}`}
                      index={idx + 1}
                      name={line.fragrance || line.collection}
                      subtitle={line.fragrance ? line.collection : null}
                      quantity={quantityLabel(qty, qty >= 12 && qty % 12 === 0)}
                      rate={unitPrice === 0 ? 'Free (₹0)' : `${money.format(unitPrice)}/bx`}
                      amount={money.format(qty * unitPrice)}
                      tags={tags}
                    />
                  );
                })}
                {mix.map((m, idx) => {
                  const unitPrice = Number(m.unit_price ?? 0);
                  const qty = Number(m.quantity ?? 0);
                  const del = Number(m.delivered_quantity ?? 0);
                  const tags = [...lineTags(m)];
                  if (del > 0) tags.push(del >= qty ? 'Delivered' : `Delivered ${del}/${qty} bx`);
                  return (
                    <OrderItemRow
                      key={`${order.id}-m-${idx}`}
                      index={lines.length + idx + 1}
                      name={`Mix · ${m.collection}`}
                      quantity={quantityLabel(qty, qty >= 12 && qty % 12 === 0)}
                      rate={unitPrice === 0 ? 'Free (₹0)' : `${money.format(unitPrice)}/bx`}
                      amount={money.format(qty * unitPrice)}
                      tags={tags}
                    />
                  );
                })}
                {lines.length === 0 && mix.length === 0 ? (
                  <Text style={styles.meta}>{order.units} units</Text>
                ) : null}
              </View>

              <View style={styles.orderFooter}>
                <View>
                  {discount > 0 ? <Text style={styles.meta}>Discount: −{money.format(discount)}</Text> : null}
                  <Text style={styles.orderTotal}>Total: {money.format(netTotal)}</Text>
                  {order.status === 'partially_delivered' ? (() => {
                    const m = computeOrderMetrics(order);
                    return (
                      <Text style={styles.deliveredSub}>
                        Delivered: {m.delivered_units}/{m.units} bx ({money.format(m.delivered_amount)})
                      </Text>
                    );
                  })() : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setExpandedHistory(cur => ({ ...cur, [order.id]: !cur[order.id] }))}
                  style={styles.histBtn}
                >
                  <Text style={styles.histBtnText}>{showHist ? 'Hide history' : 'History'}</Text>
                </Pressable>
              </View>

              {showHist ? <OrderHistory orderId={order.id} version={historyVersion} /> : null}

              <OrderActions
                onChanged={() => void refreshAll()}
                onDeliver={() => setDelivering({ id: order.id, shop: order.shop, distributorId: order.distributor_id ?? profile.distributor_id })}
                onEdit={() => setEditing({ id: order.id, shop: order.shop })}
                onUndoDelivery={() => setUndoing({ id: order.id, shop: order.shop })}
                orderId={order.id}
                role={profile.role}
                status={order.status}
              />
            </View>
          );
        })}

        {inbox.records.length > latestOrders.length ? (
          <Button label={`View all orders (${inbox.records.length})`} onPress={() => onOpenOrders('all')} quiet />
        ) : null}
      </Card>

      <DeliverOrderModal
        distributorId={delivering?.distributorId ?? profile.distributor_id}
        onClose={() => setDelivering(null)}
        onDelivered={() => { setDelivering(null); void refreshAll(); }}
        onGoToStock={onOpenStock}
        orderId={delivering?.id ?? null}
        shopName={delivering?.shop ?? ''}
        visible={Boolean(delivering)}
      />

      <UndoDeliveryModal
        onClose={() => setUndoing(null)}
        onUndone={() => { setUndoing(null); void refreshAll(); }}
        orderId={undoing?.id ?? null}
        shopName={undoing?.shop ?? ''}
        visible={Boolean(undoing)}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => setPromptVisible(false)}
        transparent
        visible={promptVisible}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Update your starter password</Text>
            <Text style={styles.modalBody}>
              Your distributor account is currently using the default starter password. You can set a private password now or anytime from Profile → Account &amp; security.
            </Text>
            <Button
              label="Change password now"
              onPress={() => {
                setPromptVisible(false);
                onOpenChangePassword(true);
              }}
            />
            <Button label="Not now" onPress={() => setPromptVisible(false)} quiet />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 14, gap: 12, paddingBottom: 28 },
  greeting: { gap: 2, paddingHorizontal: 2 },
  title: { color: colour.ink, fontSize: 26, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  statGrid: { flexDirection: 'row', gap: 8 },
  statBox: { flex: 1, backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 8, alignItems: 'center', gap: 2 },
  statVal: { color: colour.ink, fontSize: 22, fontWeight: '800' },
  statLbl: { color: colour.muted, fontSize: 12, fontWeight: '700' },
  statSub: { color: colour.muted, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  statAccent: { color: colour.brand },
  statOk: { color: '#1F5A2E' },
  statWarn: { color: '#9A5B13' },
  statErr: { color: colour.error },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 },
  totalLbl: { color: colour.muted, fontSize: 14, fontWeight: '700' },
  totalAmt: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  subTotalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  subTotalAmt: { fontSize: 14, fontWeight: '800' },
  deliveredSub: { color: '#1F5A2E', fontSize: 12, fontWeight: '700', marginTop: 2 },
  stockOrdersBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colour.background,
    borderColor: colour.outline,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  stockOrdersBody: { flex: 1, gap: 1 },
  stockOrdersTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  countBadge: { minWidth: 26, height: 26, borderRadius: 13, backgroundColor: colour.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 },
  countBadgeText: { color: colour.white, fontSize: 12, fontWeight: '800' },
  stockOrdersArrow: { color: colour.brand, fontSize: 24, fontWeight: '700', lineHeight: 26 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  half: { flex: 1 },
  orderCard: { backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
  orderHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  orderHeadText: { flex: 1, gap: 2 },
  shopName: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  phoneLink: { color: colour.brand, fontSize: 14, fontWeight: '700' },
  note: { color: colour.ink, fontSize: 13, backgroundColor: colour.third, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  shortfallBox: { backgroundColor: '#FCEEEB', borderColor: colour.error, borderWidth: 1, borderRadius: 10, padding: 10, gap: 2 },
  shortfallTitle: { color: colour.error, fontSize: 13, fontWeight: '800' },
  shortfallText: { color: colour.ink, fontSize: 12, lineHeight: 17 },
  linesWrap: { gap: 2 },
  orderFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colour.line },
  orderTotal: { color: colour.ink, fontSize: 17, fontWeight: '800' },
  histBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  histBtnText: { color: colour.brand, fontSize: 13, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 18, padding: 18, gap: 12 },
  modalTitle: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  modalBody: { color: colour.ink, fontSize: 14, lineHeight: 20 },
});
