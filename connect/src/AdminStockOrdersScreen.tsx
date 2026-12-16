import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View,
  type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import {
  getAdminStockOrders, updateAdminStockOrderStatus, type StockOrder,
} from './api';
import { adminListStockLocations, type AdminStockLocation } from './adminApi';
import { Dropdown } from './Dropdown';
import { OrderDateBar } from './OrderDateBar';
import { StockOrderDetailModal, StockOrderStatusChip } from './StockOrderDetailModal';
import { colour, dateRangeForPreset, errorMessage, money, orderDate } from './format';
import { dispatchChallanText } from './orderSlip';
import { Button, Card, Feedback, ListError } from './ui';

type AdminStatusFilter = 'pending' | 'submitted' | 'received' | 'fulfilled' | 'cancelled' | 'all';

const PAGE_SIZE = 25;

export function AdminStockOrdersScreen({ embedded = false }: { embedded?: boolean }) {
  const defaultRange = useMemo(() => dateRangeForPreset('last_30_days'), []);
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>('pending');
  const [distributorId, setDistributorId] = useState('');
  const [allDates, setAllDates] = useState(true);
  const [fromDay, setFromDay] = useState(defaultRange.from);
  const [toDay, setToDay] = useState(defaultRange.to);

  const [orders, setOrders] = useState<StockOrder[]>([]);
  const [distributors, setDistributors] = useState<{ id: string; name: string; territory: string | null }[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [sourceLocationId, setSourceLocationId] = useState('');
  const [challanRef, setChallanRef] = useState('');
  const [locations, setLocations] = useState<AdminStockLocation[]>([]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [banner, setBanner] = useState('');
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    adminListStockLocations().then(rows => {
      const active = rows.filter(r => r.active);
      setLocations(active);
      const primary = active.find(r => r.kind === 'company_warehouse') ?? active[0];
      if (primary) setSourceLocationId(cur => cur || primary.id);
    }, () => undefined);
  }, []);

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
      const res = await getAdminStockOrders({
        status: statusFilter,
        distributorId: distributorId || null,
        from: allDates ? null : fromDay,
        to: allDates ? null : toDay,
        limit: PAGE_SIZE,
        offset,
      });
      setDistributors(res.distributors);
      setTotalCount(res.total_count);
      setHasMore(res.has_more);
      setOrders(prev => {
        if (!append) return res.orders;
        const seen = new Set(prev.map(o => o.id));
        return [...prev, ...res.orders.filter(o => !seen.has(o.id))];
      });
    } catch (err) {
      setError(errorMessage(err, 'Could not load stock orders.'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
      loadingMoreRef.current = false;
    }
  }, [statusFilter, distributorId, allDates, fromDay, toDay]);

  useEffect(() => {
    void fetchPage(0, false);
  }, [fetchPage]);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? orders.find(o => o.id === selectedOrderId) ?? null : null),
    [selectedOrderId, orders],
  );

  const distributorOptions = useMemo(
    () => distributors.map(d => ({
      value: d.id,
      label: d.territory ? `${d.name} · ${d.territory}` : d.name,
    })),
    [distributors],
  );

  async function refresh() {
    setRefreshing(true);
    try {
      await fetchPage(0, false, true);
    } finally {
      setRefreshing(false);
    }
  }

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!hasMore || loading || loadingMoreRef.current) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 220) {
      void fetchPage(orders.length, true);
    }
  }

  async function executeAction(order: StockOrder, action: 'receive' | 'fulfil' | 'undo_fulfil' | 'cancel') {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError('');
    try {
      const opts = action === 'fulfil'
        ? { sourceLocationId: sourceLocationId || null, challanRef: challanRef.trim() || null }
        : undefined;
      const res = await updateAdminStockOrderStatus(order.id, action, actionNote.trim() || null, opts);
      setActionNote('');
      setChallanRef('');
      await fetchPage(0, false, true);
      const msg = action === 'receive'
        ? `${res.order_number} marked received.`
        : action === 'fulfil'
          ? `${res.order_number} fulfilled — distributor stock updated.`
          : action === 'undo_fulfil'
            ? `${res.order_number} fulfilment undone — moved back to Received and stock reversed.`
            : `${res.order_number} cancelled.`;
      setBanner(msg);
      if (action === 'cancel') setSelectedOrderId(null);
    } catch (err) {
      setActionError(errorMessage(err, 'Could not update stock order.'));
    } finally {
      setActionBusy(false);
    }
  }

  async function shareChallan(order: StockOrder) {
    const loc = locations.find(l => l.id === sourceLocationId);
    const msg = dispatchChallanText(order, {
      sourceName: loc ? loc.name : null,
      challanRef: challanRef.trim() || null,
    });
    await Share.share({ message: msg, title: `Dispatch Challan ${order.order_number}` });
  }

  function confirmAction(order: StockOrder, action: 'receive' | 'fulfil' | 'undo_fulfil' | 'cancel') {
    if (action === 'receive') {
      void executeAction(order, 'receive');
      return;
    }
    const copy = action === 'fulfil'
      ? {
        title: `Fulfil ${order.order_number}?`,
        body: `This marks ${order.order_number} as Fulfilled and adds ${order.units} boxes to ${order.distributor_name}'s stock.`,
        confirm: 'Mark fulfilled',
        destructive: false,
      }
      : action === 'undo_fulfil'
        ? {
          title: `Undo fulfilment for ${order.order_number}?`,
          body: `This moves ${order.order_number} back to Received and reverses the ${order.units} boxes added to ${order.distributor_name}'s stock.`,
          confirm: 'Undo fulfilment',
          destructive: true,
        }
        : {
          title: `Cancel ${order.order_number}?`,
          body: `This cancels ${order.distributor_name}'s stock order.`,
          confirm: 'Cancel order',
          destructive: true,
        };

    Alert.alert(copy.title, copy.body, [
      { text: 'Not now', style: 'cancel' },
      {
        text: copy.confirm,
        style: copy.destructive ? 'destructive' : 'default',
        onPress: () => void executeAction(order, action),
      },
    ]);
  }

  return (
    <ScrollView
      contentContainerStyle={styles.pad}
      onScroll={handleScroll}
      refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
      scrollEventThrottle={160}
    >
      {!embedded ? (
        <View style={styles.headRow}>
          <View style={styles.fill}>
            <Text accessibilityRole="header" style={styles.title}>Stock orders</Text>
            <Text style={styles.meta}>Distributor replenishment inbox</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.refreshBtn}>
            <Text style={styles.refreshText}>{refreshing ? 'Refreshing…' : 'Refresh'}</Text>
          </Pressable>
        </View>
      ) : null}

      {banner ? <Feedback text={banner} /> : null}

      <Card title="Filter stock orders">
        <View style={styles.chips}>
          {([
            ['pending', 'Pending'],
            ['submitted', 'Submitted'],
            ['received', 'Received'],
            ['fulfilled', 'Fulfilled'],
            ['cancelled', 'Cancelled'],
            ['all', 'All'],
          ] as [AdminStatusFilter, string][]).map(([key, label]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              onPress={() => setStatusFilter(key)}
              style={[styles.chip, statusFilter === key && styles.chipOn]}
            >
              <Text style={[styles.chipText, statusFilter === key && styles.chipTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <Dropdown
          clearLabel="All distributors"
          label="Distributor"
          onChange={setDistributorId}
          options={distributorOptions}
          placeholder="All distributors"
          searchable
          value={distributorId}
        />

        <View style={styles.chips}>
          <Pressable onPress={() => setAllDates(true)} style={[styles.chip, allDates && styles.chipOn]}>
            <Text style={[styles.chipText, allDates && styles.chipTextOn]}>All dates</Text>
          </Pressable>
          <Pressable onPress={() => setAllDates(false)} style={[styles.chip, !allDates && styles.chipOn]}>
            <Text style={[styles.chipText, !allDates && styles.chipTextOn]}>Filter by date / range</Text>
          </Pressable>
        </View>

        {!allDates ? (
          <OrderDateBar
            from={fromDay}
            onChange={(f, t) => { setFromDay(f); setToDay(t); }}
            presets={['today', 'yesterday', 'this_week', 'this_month', 'last_30_days', 'this_year']}
            to={toDay}
          />
        ) : null}
      </Card>

      {!loading && !error ? (
        <Text style={styles.countLine}>
          Showing {orders.length} of {totalCount} matching stock {totalCount === 1 ? 'order' : 'orders'}
        </Text>
      ) : null}

      <ListError error={error} onRetry={() => void fetchPage(0, false)} />
      {loading && orders.length === 0 ? <Feedback busy text="Loading stock orders…" /> : null}

      {!loading && !error && orders.length === 0 ? (
        <Card title="No stock orders found">
          <Text style={styles.meta}>No distributor stock orders match the current filters.</Text>
        </Card>
      ) : null}

      {orders.map(order => (
        <Pressable
          key={order.id}
          accessibilityRole="button"
          onPress={() => { setActionError(''); setActionNote(''); setSelectedOrderId(order.id); }}
          style={styles.orderCard}
        >
          <View style={styles.orderHead}>
            <View style={styles.titleRow}>
              <Text style={styles.orderNo}>{order.order_number || 'Stock order'}</Text>
              <StockOrderStatusChip status={order.status} />
              {order.placed_by_admin ? (
                <View style={styles.adminTag}>
                  <Text style={styles.adminTagText}>Placed by Admin</Text>
                </View>
              ) : null}
              {order.edit_count > 0 ? (
                <View style={styles.editedTag}>
                  <Text style={styles.editedTagText}>Edited</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.orderTotal}>{money.format(order.total)}</Text>
          </View>
          <Text style={styles.distName}>
            {order.distributor_name}{order.distributor_territory ? ` · ${order.distributor_territory}` : ''}
          </Text>
          <Text style={styles.meta}>
            {orderDate.format(new Date(order.created_at))} · {order.line_count} {order.line_count === 1 ? 'item' : 'items'} ({order.units} bx)
          </Text>
          {order.edited_at ? (
            <Text style={styles.editedLine}>
              Edited {orderDate.format(new Date(order.edited_at))}
            </Text>
          ) : null}
        </Pressable>
      ))}

      {loadingMore ? (
        <View style={styles.loadFooter}>
          <ActivityIndicator color={colour.brand} size="small" />
          <Text style={styles.meta}>Loading more stock orders…</Text>
        </View>
      ) : hasMore ? (
        <Button label={`Load more (${orders.length} of ${totalCount})`} onPress={() => void fetchPage(orders.length, true)} quiet />
      ) : null}

      <StockOrderDetailModal
        footer={selectedOrder && selectedOrder.status !== 'cancelled' ? (
          <View style={styles.footerWrap}>
            {selectedOrder.status === 'submitted' || selectedOrder.status === 'received' ? (
              <>
                {locations.length > 0 ? (
                  <Dropdown
                    clearLabel="Don't deduct company stock"
                    label="Dispatch from (optional)"
                    onChange={setSourceLocationId}
                    options={locations.map(l => ({
                      value: l.id,
                      label: `${l.name} (${l.kind === 'company_warehouse' ? 'Warehouse' : l.kind === 'contractor' ? 'Contractor' : 'Transit'})`,
                    }))}
                    placeholder="Select source warehouse"
                    value={sourceLocationId}
                  />
                ) : null}
                <Text style={styles.label}>Challan / LR reference (optional)</Text>
                <TextInput
                  maxLength={80}
                  onChangeText={setChallanRef}
                  placeholder="e.g. CH-2026-041"
                  placeholderTextColor={colour.muted}
                  style={styles.input}
                  value={challanRef}
                />
              </>
            ) : null}

            <Text style={styles.label}>Admin note (optional)</Text>
            <TextInput
              maxLength={240}
              onChangeText={setActionNote}
              placeholder="Dispatch ref, acknowledgement, or undo reason…"
              placeholderTextColor={colour.muted}
              style={styles.input}
              value={actionNote}
            />
            {actionError ? <Feedback error text={actionError} /> : null}

            {selectedOrder.status === 'submitted' ? (
              <Button
                disabled={actionBusy}
                label={actionBusy ? 'Saving…' : 'Mark received'}
                onPress={() => confirmAction(selectedOrder, 'receive')}
              />
            ) : null}

            {selectedOrder.status === 'submitted' || selectedOrder.status === 'received' ? (
              <Button
                disabled={actionBusy}
                label={actionBusy ? 'Saving…' : 'Mark fulfilled (add stock)'}
                onPress={() => confirmAction(selectedOrder, 'fulfil')}
                quiet={selectedOrder.status === 'submitted'}
              />
            ) : null}

            {selectedOrder.status === 'fulfilled' ? (
              <>
                <Button
                  label="Share Dispatch Challan"
                  onPress={() => void shareChallan(selectedOrder)}
                />
                <Button
                  disabled={actionBusy}
                  label={actionBusy ? 'Undoing…' : 'Undo fulfilment (back to Received)'}
                  onPress={() => confirmAction(selectedOrder, 'undo_fulfil')}
                  quiet
                />
              </>
            ) : (
              <Button
                label="Share Dispatch Challan"
                onPress={() => void shareChallan(selectedOrder)}
                quiet
              />
            )}

            {selectedOrder.status === 'submitted' || selectedOrder.status === 'received' ? (
              <Button
                disabled={actionBusy}
                label="Cancel stock order"
                onPress={() => confirmAction(selectedOrder, 'cancel')}
                quiet
              />
            ) : null}
          </View>
        ) : undefined}
        onClose={() => setSelectedOrderId(null)}
        order={selectedOrder}
        showDistributor
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pad: { padding: 14, gap: 12, paddingBottom: 28 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { color: colour.ink, fontSize: 24, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  countLine: { color: colour.muted, fontSize: 12, fontWeight: '700', paddingHorizontal: 2 },
  refreshBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  refreshText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.background },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  orderCard: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 14, gap: 4 },
  orderHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1 },
  orderNo: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  orderTotal: { color: colour.brand, fontSize: 16, fontWeight: '800' },
  distName: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  adminTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: '#E3EFFC', borderWidth: 1, borderColor: '#A9CBEF' },
  adminTagText: { color: '#1B4F9C', fontSize: 11, fontWeight: '800' },
  editedTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: colour.accent, borderWidth: 1, borderColor: colour.outline },
  editedTagText: { color: colour.ink, fontSize: 11, fontWeight: '800' },
  editedLine: { color: '#9A5B13', fontSize: 12, fontWeight: '700' },
  footerWrap: { gap: 8 },
  loadFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 },
  label: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
});
