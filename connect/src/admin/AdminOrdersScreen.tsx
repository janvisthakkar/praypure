import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View,
  type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import {
  adminGetOrderDetail, adminListCitiesAndAreas, adminListDistributors, adminListEmployees, adminListOrders,
  type AdminOrderDetail, type AdminOrdersResponse, type AdminOrderSummaryRow,
} from '../adminApi';
import type { Profile } from '../api';
import { DeliverOrderModal, UndoDeliveryModal } from '../DeliverOrderModal';
import { Dropdown } from '../Dropdown';
import { EditOrderScreen } from '../EditOrderScreen';
import { FilterSheet } from '../FilterSheet';
import { LocationLink } from '../LocationLink';
import { OrderActions } from '../OrderActions';
import { OrderDateBar } from '../OrderDateBar';
import { orderSlipText } from '../orderSlip';
import { colour, dateRangeForPreset, errorMessage, eventNames, kolkataDay, money, orderDate, quantityLabel } from '../format';
import { Button, Card, Feedback, ListError, OrderItemRow, StatusBadge } from '../ui';

const PAGE_SIZE = 25;

export type AdminOrdersInitialSeed = {
  token: number;
  agingOnly?: boolean;
  from?: string;
  to?: string;
  salesmanId?: string;
  distributorId?: string;
};

export function AdminOrdersScreen({
  profile,
  initialSeed,
}: {
  profile: Profile;
  initialSeed?: AdminOrdersInitialSeed | null;
}) {
  const today = useMemo(() => kolkataDay(), []);
  const last30 = useMemo(() => dateRangeForPreset('last_30_days'), []);

  const [segment, setSegment] = useState<'orders' | 'delivered' | 'audit'>('orders');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [distributorId, setDistributorId] = useState('');
  const [salesmanId, setSalesmanId] = useState('');
  const [cityId, setCityId] = useState('');
  const [allDates, setAllDates] = useState(false);
  const [fromDay, setFromDay] = useState(today);
  const [toDay, setToDay] = useState(today);
  const [priceEdited, setPriceEdited] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [discountOnly, setDiscountOnly] = useState(false);
  const [adjustedOnly, setAdjustedOnly] = useState(false);
  const [agingOnly, setAgingOnly] = useState(false);

  const [filterOpen, setFilterOpen] = useState(false);

  const [distOpts, setDistOpts] = useState<{ value: string; label: string }[]>([]);
  const [salesOpts, setSalesOpts] = useState<{ value: string; label: string }[]>([]);
  const [cityOpts, setCityOpts] = useState<{ value: string; label: string }[]>([]);

  const [res, setRes] = useState<AdminOrdersResponse | null>(null);
  const [rows, setRows] = useState<AdminOrderSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const loadingMoreRef = useRef(false);

  // Detail modal
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [editing, setEditing] = useState<{ id: string; shop: string } | null>(null);
  const [delivering, setDelivering] = useState<{ id: string; shop: string; distributorId: string | null } | null>(null);
  const [undoing, setUndoing] = useState<{ id: string; shop: string } | null>(null);

  useEffect(() => {
    if (!initialSeed) return;
    setSegment('orders');
    setAgingOnly(Boolean(initialSeed.agingOnly));
    setSalesmanId(initialSeed.salesmanId ?? '');
    setDistributorId(initialSeed.distributorId ?? '');
    if (initialSeed.agingOnly && !initialSeed.from && !initialSeed.to) {
      setAllDates(true);
    } else if (initialSeed.from || initialSeed.to) {
      setAllDates(false);
      setFromDay(initialSeed.from || today);
      setToDay(initialSeed.to || initialSeed.from || today);
    }
  }, [initialSeed, today]);

  useEffect(() => {
    Promise.all([
      adminListDistributors({ active: 'all' }).catch(() => []),
      adminListEmployees({ active: 'all' }).catch(() => []),
      adminListCitiesAndAreas().catch(() => null),
    ]).then(([dists, emps, geo]) => {
      setDistOpts(dists.map(d => ({ value: d.id, label: d.display_name })));
      setSalesOpts(emps.map(e => ({ value: e.id, label: e.name })));
      setCityOpts((geo?.cities ?? []).map(c => ({ value: c.id, label: c.name })));
    });
  }, []);

  function switchSegment(next: 'orders' | 'delivered' | 'audit') {
    setSegment(next);
    if (next === 'orders') {
      if (status === 'delivered') setStatus('');
      setAllDates(false);
      setFromDay(today);
      setToDay(today);
    } else if (next === 'delivered') {
      setAllDates(false);
      setFromDay(last30.from);
      setToDay(last30.to);
    } else {
      setAllDates(false);
      setFromDay(last30.from);
      setToDay(last30.to);
    }
  }

  const fetchOrders = useCallback(async (offset: number, quiet = false) => {
    if (offset > 0) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else if (!quiet) {
      setLoading(true);
    }
    setError('');
    try {
      const effectiveStatus = segment === 'delivered' ? 'delivered' : (status || null);
      const effectivePriceEdited = segment === 'audit'
        ? (priceEdited || (!freeOnly && !discountOnly && !adjustedOnly))
        : priceEdited;
      const data = await adminListOrders({
        from: allDates ? null : (fromDay || null),
        to: allDates ? null : (toDay || null),
        status: effectiveStatus,
        distributorId: distributorId || null,
        salesmanId: salesmanId || null,
        cityId: cityId || null,
        query: search.trim() || null,
        priceEdited: effectivePriceEdited,
        freeOnly,
        discountOnly,
        adjustedOnly,
        agingOnly,
        limit: PAGE_SIZE,
        offset,
      });
      setRes(data);
      setRows(cur => {
        if (offset === 0) return data.orders;
        const seen = new Set(cur.map(o => o.id));
        return [...cur, ...data.orders.filter(o => !seen.has(o.id))];
      });
    } catch (err) {
      setError(errorMessage(err, 'Could not load orders.'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
      loadingMoreRef.current = false;
    }
  }, [segment, allDates, fromDay, toDay, status, distributorId, salesmanId, cityId, search, priceEdited, freeOnly, discountOnly, adjustedOnly, agingOnly]);

  useEffect(() => {
    const t = setTimeout(() => { void fetchOrders(0); }, 160);
    return () => clearTimeout(t);
  }, [fetchOrders]);

  const loadDetail = useCallback(async (orderId: string) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      setDetail(await adminGetOrderDetail(orderId));
    } catch (err) {
      setDetailError(errorMessage(err, 'Could not load order details.'));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  async function refresh() {
    setRefreshing(true);
    try { await fetchOrders(0, true); } finally { setRefreshing(false); }
  }

  function resetFilters() {
    setStatus('');
    setDistributorId('');
    setSalesmanId('');
    setCityId('');
    setAllDates(false);
    setFromDay(segment === 'delivered' ? last30.from : today);
    setToDay(segment === 'delivered' ? last30.to : today);
    setPriceEdited(false);
    setFreeOnly(false);
    setDiscountOnly(false);
    setAdjustedOnly(false);
    setAgingOnly(false);
  }

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (status && segment !== 'delivered') n++;
    if (distributorId) n++;
    if (salesmanId) n++;
    if (cityId) n++;
    if (priceEdited) n++;
    if (freeOnly) n++;
    if (discountOnly) n++;
    if (adjustedOnly) n++;
    if (agingOnly) n++;
    return n;
  }, [status, segment, distributorId, salesmanId, cityId, priceEdited, freeOnly, discountOnly, adjustedOnly, agingOnly]);

  async function shareSlip(d: AdminOrderDetail, lang: 'en' | 'gu') {
    const lines = [
      ...d.lines.map(l => ({
        label: l.fragrance ? `${l.fragrance} (${l.collection_name})` : l.collection_name,
        quantity: l.quantity,
        delivered: l.delivered_quantity,
        dozen: l.quantity >= 12 && l.quantity % 12 === 0,
        unitPrice: l.unit_price,
        amount: l.quantity * l.unit_price,
      })),
      ...d.mix.map(m => ({
        label: `Mix · ${m.collection_name}`,
        quantity: m.quantity,
        delivered: m.delivered_quantity,
        dozen: m.quantity >= 12 && m.quantity % 12 === 0,
        unitPrice: m.unit_price,
        amount: m.quantity * m.unit_price,
      })),
    ];
    const subtotal = lines.reduce((s, l) => s + l.amount, 0);
    const total = Math.max(0, subtotal - Number(d.discount ?? 0));
    const message = orderSlipText({
      shop: d.shop_name,
      distributor: d.distributor_name || '',
      distributorPhone: d.distributor_phone || '',
      lines,
      discount: Number(d.discount ?? 0),
      total,
      status: d.status,
      location: d.location ? { lat: d.location.lat, lng: d.location.lng } : null,
    }, lang);
    await Share.share({ message, title: `Order - ${d.shop_name}` });
  }

  if (editing) {
    return (
      <EditOrderScreen
        onClose={() => setEditing(null)}
        onSaved={() => {
          const id = editing.id;
          setEditing(null);
          void fetchOrders(0, true);
          if (selectedId === id) void loadDetail(id);
        }}
        orderId={editing.id}
        profile={profile}
        shop={editing.shop}
      />
    );
  }

  const summary = res?.summary;
  const totalCount = res?.total_count ?? 0;
  const hasMore = rows.length < totalCount;

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!hasMore || loading || loadingMoreRef.current) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 220) {
      void fetchOrders(rows.length);
    }
  }

  return (
    <View style={styles.flex}>
      <View style={styles.segBar}>
        <Pressable onPress={() => switchSegment('orders')} style={[styles.segBtn, segment === 'orders' && styles.segBtnOn]}>
          <Text style={[styles.segText, segment === 'orders' && styles.segTextOn]}>Orders</Text>
        </Pressable>
        <Pressable onPress={() => switchSegment('delivered')} style={[styles.segBtn, segment === 'delivered' && styles.segBtnOn]}>
          <Text style={[styles.segText, segment === 'delivered' && styles.segTextOn]}>Delivered</Text>
        </Pressable>
        <Pressable onPress={() => switchSegment('audit')} style={[styles.segBtn, segment === 'audit' && styles.segBtnOn]}>
          <Text style={[styles.segText, segment === 'audit' && styles.segTextOn]}>Audit</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.pad}
        onScroll={handleScroll}
        refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refresh()} refreshing={refreshing} />}
        scrollEventThrottle={160}
      >
        <View style={styles.dateHeaderRow}>
          <View style={styles.chips}>
            <ToggleChip label="Date / range" active={!allDates} onPress={() => setAllDates(false)} />
            <ToggleChip label="All dates" active={allDates} onPress={() => setAllDates(true)} />
          </View>
          {salesmanId || distributorId || agingOnly ? (
            <Pressable onPress={resetFilters}>
              <Text style={styles.linkText}>Reset filters</Text>
            </Pressable>
          ) : null}
        </View>

        {!allDates ? (
          <OrderDateBar
            from={fromDay}
            onChange={(f, t) => { setFromDay(f); setToDay(t); }}
            presets={segment === 'delivered'
              ? ['last_30_days', 'this_month', 'last_month', 'this_week', 'this_year', 'today']
              : ['today', 'yesterday', 'this_week', 'this_month', 'last_30_days', 'this_year']}
            to={toDay}
          />
        ) : null}

        <View style={styles.searchRow}>
          <TextInput
            onChangeText={setSearch}
            placeholder="Search shop, area, phone…"
            placeholderTextColor={colour.muted}
            style={[styles.input, styles.fill]}
            value={search}
          />
          <Pressable onPress={() => setFilterOpen(true)} style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnOn]}>
            <Text style={[styles.filterBtnText, activeFilterCount > 0 && { color: colour.white }]}>
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Text>
          </Pressable>
        </View>

        {segment === 'audit' ? (
          <View style={styles.chips}>
            <ToggleChip label="Price edited" active={priceEdited || (!freeOnly && !discountOnly && !adjustedOnly)} onPress={() => setPriceEdited(v => !v)} />
            <ToggleChip label="Free items" active={freeOnly} onPress={() => setFreeOnly(v => !v)} />
            <ToggleChip label="Discounts" active={discountOnly} onPress={() => setDiscountOnly(v => !v)} />
            <ToggleChip label="Adjusted" active={adjustedOnly} onPress={() => setAdjustedOnly(v => !v)} />
          </View>
        ) : segment === 'orders' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {([
              ['', 'All'],
              ['pending', 'Placed'],
              ['approved', 'Accepted'],
              ['partially_delivered', 'Part delivered'],
              ['delivered', 'Delivered'],
              ['declined', 'Declined'],
              ['cancelled', 'Cancelled'],
            ] as const).map(([val, lbl]) => (
              <Pressable key={val} onPress={() => setStatus(val)} style={[styles.chip, status === val && styles.chipOn]}>
                <Text style={[styles.chipText, status === val && styles.chipTextOn]}>{lbl}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {summary ? (
          <View style={styles.summaryBar}>
            <Text style={styles.summaryMain}>
              {summary.active_orders} active {summary.active_orders === 1 ? 'order' : 'orders'}
              {totalCount > summary.active_orders ? ` (${totalCount - summary.active_orders} closed)` : ''}
              {' · '}{money.format(summary.net_total)}
            </Text>
            <Text style={styles.meta}>
              Open: {summary.pending_count ?? 0}
              {(summary.partially_delivered_count ?? 0) > 0 ? ` (${summary.partially_delivered_count} partial)` : ''}
              {' · '}Delivered: {summary.delivered_count} ({money.format(summary.delivered_total)}
              {(summary.delivered_units ?? 0) > 0 ? ` · ${summary.delivered_units}/${summary.units} bx` : ''})
              {summary.free_value > 0 ? ` · Free ${money.format(summary.free_value)}` : ''}
            </Text>
            <Text style={styles.countLine}>
              Showing {rows.length} of {totalCount} matching {totalCount === 1 ? 'order' : 'orders'}
            </Text>
          </View>
        ) : null}

        <ListError error={error} onRetry={() => void fetchOrders(0)} />
        {loading && rows.length === 0 ? <Feedback busy text="Loading orders…" /> : null}
        {!loading && !error && rows.length === 0 ? <Feedback text="No orders match the selected date and filters." /> : null}

        {rows.map(o => (
          <Pressable key={o.id} onPress={() => setSelectedId(o.id)} style={styles.orderCard}>
            <View style={styles.headRow}>
              <View style={styles.fill}>
                <Text style={styles.shopName}>{o.shop_name}</Text>
                <Text style={styles.meta}>
                  {orderDate.format(new Date(o.created_at))}
                  {o.shop_area ? ` · ${o.shop_area}` : ''}
                </Text>
              </View>
              <StatusBadge status={o.status} />
            </View>
            <Text style={styles.meta}>
              {[o.distributor_name, o.salesman_name ? `By ${o.salesman_name}` : ''].filter(Boolean).join(' · ')}
            </Text>
            <View style={styles.headRow}>
              <Text style={styles.meta}>{o.line_count} lines · {o.units} bx{o.discount > 0 ? ` · Disc −${money.format(o.discount)}` : ''}</Text>
              <Text style={styles.amount}>{money.format(o.net_total)}</Text>
            </View>
            {o.status === 'partially_delivered' && (o.delivered_units ?? 0) > 0 ? (
              <Text style={styles.partialMeta}>
                Delivered: {o.delivered_units}/{o.units} bx ({money.format(o.delivered_amount ?? 0)})
              </Text>
            ) : null}
            {o.has_price_edit || o.has_free || o.was_adjusted ? (
              <View style={styles.tagRow}>
                {o.has_price_edit ? <Tag text="Price edited" /> : null}
                {o.has_free ? <Tag text={`Free ${money.format(o.free_value)}`} /> : null}
                {o.was_adjusted ? <Tag text="Adjusted" /> : null}
              </View>
            ) : null}
          </Pressable>
        ))}

        {loadingMore ? (
          <View style={styles.loadFooter}>
            <ActivityIndicator color={colour.brand} size="small" />
            <Text style={styles.meta}>Loading more orders…</Text>
          </View>
        ) : hasMore ? (
          <Button
            label={`Load more (${rows.length} of ${totalCount})`}
            onPress={() => void fetchOrders(rows.length)}
            quiet
          />
        ) : null}
      </ScrollView>

      <FilterSheet
        visible={filterOpen}
        title="Filter orders"
        onClose={() => setFilterOpen(false)}
        onClear={resetFilters}
      >
        <Dropdown clearLabel="All distributors" label="Distributor" onChange={setDistributorId} options={distOpts} placeholder="All distributors" searchable value={distributorId} />
        <Dropdown clearLabel="All salesmen" label="Salesman" onChange={setSalesmanId} options={salesOpts} placeholder="All salesmen" searchable value={salesmanId} />
        <Dropdown clearLabel="All cities" label="City" onChange={setCityId} options={cityOpts} placeholder="All cities" value={cityId} />
        <View style={styles.chips}>
          <ToggleChip label="Aging > 48h" active={agingOnly} onPress={() => setAgingOnly(v => !v)} />
          <ToggleChip label="Price edited" active={priceEdited} onPress={() => setPriceEdited(v => !v)} />
          <ToggleChip label="Free items" active={freeOnly} onPress={() => setFreeOnly(v => !v)} />
          <ToggleChip label="Discounts" active={discountOnly} onPress={() => setDiscountOnly(v => !v)} />
          <ToggleChip label="Adjusted" active={adjustedOnly} onPress={() => setAdjustedOnly(v => !v)} />
        </View>
      </FilterSheet>

      <Modal visible={Boolean(selectedId)} animationType="slide" onRequestClose={() => setSelectedId(null)}>
        <View style={styles.detailRoot}>
          <View style={styles.detailHead}>
            <Text style={styles.detailTitle}>{detail?.shop_name || 'Order details'}</Text>
            <Pressable onPress={() => setSelectedId(null)} style={styles.closeBtn}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.pad}>
            {detailLoading && !detail ? <Feedback busy text="Loading order…" /> : null}
            {detailError ? <Feedback error text={detailError} /> : null}
            {detail ? (
              <>
                <Card>
                  <View style={styles.headRow}>
                    <View style={styles.fill}>
                      <Text style={styles.shopName}>{detail.shop_name}</Text>
                      {detail.shop_owner_name ? <Text style={styles.meta}>Owner: {detail.shop_owner_name}</Text> : null}
                      <Text style={styles.meta}>
                        {orderDate.format(new Date(detail.created_at))}
                        {detail.shop_area ? ` · ${detail.shop_area}` : ''}
                      </Text>
                    </View>
                    <StatusBadge status={detail.status} />
                  </View>
                  <Text style={styles.meta}>
                    Distributor: {detail.distributor_name || '—'} · Salesman: {detail.salesman_name || '—'}
                  </Text>
                  {detail.shop_phone ? (
                    <Pressable onPress={() => void Linking.openURL(`tel:${detail.shop_phone}`)}>
                      <Text style={styles.linkText}>Call shop: {detail.shop_phone}</Text>
                    </Pressable>
                  ) : null}
                  {detail.field_note ? <Text style={styles.meta}>Note: {detail.field_note}</Text> : null}
                  {detail.status_note ? <Text style={styles.meta}>Status reason: {detail.status_note}</Text> : null}
                  {detail.location ? (
                    <LocationLink
                      accuracy={detail.location.accuracy_m}
                      at={detail.location.at}
                      lat={detail.location.lat}
                      lng={detail.location.lng}
                    />
                  ) : null}
                </Card>

                <Card title="Items">
                  {detail.lines.map((l, i) => {
                    const tags: string[] = [];
                    if (l.unit_price === 0) tags.push('Free');
                    else if (l.price_edited) tags.push('Price edited');
                    if (l.delivered_quantity > 0) {
                      tags.push(l.delivered_quantity >= l.quantity ? 'Delivered' : `Delivered ${l.delivered_quantity}/${l.quantity} bx`);
                    }
                    return (
                      <OrderItemRow
                        key={l.id}
                        index={i + 1}
                        name={l.fragrance || l.collection_name}
                        subtitle={l.fragrance ? l.collection_name : null}
                        quantity={quantityLabel(l.quantity, l.quantity >= 12 && l.quantity % 12 === 0)}
                        rate={l.unit_price === 0 ? 'Free' : `${money.format(l.unit_price)}/bx`}
                        amount={money.format(l.quantity * l.unit_price)}
                        tags={tags}
                      />
                    );
                  })}
                  {detail.mix.map((m, i) => {
                    const tags: string[] = [];
                    if (m.unit_price === 0) tags.push('Free');
                    if (m.delivered_quantity > 0) {
                      tags.push(m.delivered_quantity >= m.quantity ? 'Delivered' : `Delivered ${m.delivered_quantity}/${m.quantity} bx`);
                    }
                    return (
                      <OrderItemRow
                        key={m.id}
                        index={detail.lines.length + i + 1}
                        name={`Mix · ${m.collection_name}`}
                        quantity={quantityLabel(m.quantity, m.quantity >= 12 && m.quantity % 12 === 0)}
                        rate={m.unit_price === 0 ? 'Free' : `${money.format(m.unit_price)}/bx`}
                        amount={money.format(m.quantity * m.unit_price)}
                        tags={tags}
                      />
                    );
                  })}
                  {(() => {
                    const sub = detail.lines.reduce((s, l) => s + l.quantity * l.unit_price, 0)
                      + detail.mix.reduce((s, m) => s + m.quantity * m.unit_price, 0);
                    const disc = Number(detail.discount ?? 0);
                    return (
                      <View style={{ paddingTop: 6, borderTopWidth: 1, borderTopColor: colour.line }}>
                        {disc > 0 ? <Text style={styles.meta}>Subtotal {money.format(sub)} · Discount −{money.format(disc)}</Text> : null}
                        <Text style={styles.amount}>Net total: {money.format(Math.max(0, sub - disc))}</Text>
                      </View>
                    );
                  })()}
                </Card>

                <View style={styles.shareRow}>
                  <View style={styles.fill}><Button label="Share Slip (EN)" onPress={() => void shareSlip(detail, 'en')} quiet /></View>
                  <View style={styles.fill}><Button label="Share Slip (ગુજરાતી)" onPress={() => void shareSlip(detail, 'gu')} quiet /></View>
                </View>

                <OrderActions
                  onChanged={() => { void loadDetail(detail.id); void fetchOrders(0, true); }}
                  onDeliver={() => setDelivering({ id: detail.id, shop: detail.shop_name, distributorId: detail.distributor_id })}
                  onEdit={() => setEditing({ id: detail.id, shop: detail.shop_name })}
                  onUndoDelivery={() => setUndoing({ id: detail.id, shop: detail.shop_name })}
                  orderId={detail.id}
                  role={profile.role}
                  status={detail.status}
                />

                {detail.deliveries && detail.deliveries.length > 0 ? (
                  <Card title={`Delivery batches (${detail.deliveries.length})`}>
                    {detail.deliveries.map((b, idx) => (
                      <View key={b.id} style={styles.auditRow}>
                        <Text style={styles.shopName}>
                          Batch #{idx + 1} · {b.units} bx · {money.format(b.amount ?? 0)}{b.reversed_at ? ' (Reversed)' : ''}
                        </Text>
                        <Text style={styles.meta}>
                          {orderDate.format(new Date(b.delivered_at))}
                          {b.delivered_by_name ? ` · ${b.delivered_by_name}` : ''}
                          {b.note ? ` · ${b.note}` : ''}
                        </Text>
                      </View>
                    ))}
                  </Card>
                ) : null}

                {detail.history.length > 0 ? (
                  <Card title="Status history">
                    {detail.history.map(h => (
                      <View key={h.id} style={styles.auditRow}>
                        <Text style={styles.meta}>
                          {eventNames[h.event] || h.event} · {orderDate.format(new Date(h.created_at))}
                          {h.changed_by_name ? ` · ${h.changed_by_name}` : ''}
                        </Text>
                        {h.reason || h.note ? <Text style={styles.meta}>Reason: {h.reason || h.note}</Text> : null}
                      </View>
                    ))}
                  </Card>
                ) : null}

                {detail.line_changes.length > 0 ? (
                  <Card title="Line & price changes">
                    {detail.line_changes.map(c => (
                      <View key={c.id} style={styles.auditRow}>
                        <Text style={styles.meta}>
                          {c.label || c.change}: qty {c.old_quantity ?? '—'} → {c.new_quantity ?? '—'}
                          {c.old_price !== c.new_price ? `, ₹${c.old_price ?? '—'} → ₹${c.new_price ?? '—'}` : ''}
                        </Text>
                        <Text style={styles.meta}>
                          {c.changed_by_name || 'User'} · {orderDate.format(new Date(c.created_at))}
                        </Text>
                      </View>
                    ))}
                  </Card>
                ) : null}
              </>
            ) : null}
          </ScrollView>

          <DeliverOrderModal
            distributorId={delivering?.distributorId ?? null}
            onClose={() => setDelivering(null)}
            onDelivered={() => {
              const id = delivering?.id;
              setDelivering(null);
              if (id) void loadDetail(id);
              void fetchOrders(0, true);
            }}
            orderId={delivering?.id ?? null}
            shopName={delivering?.shop ?? ''}
            visible={Boolean(delivering)}
          />

          <UndoDeliveryModal
            onClose={() => setUndoing(null)}
            onUndone={() => {
              const id = undoing?.id;
              setUndoing(null);
              if (id) void loadDetail(id);
              void fetchOrders(0, true);
            }}
            orderId={undoing?.id ?? null}
            shopName={undoing?.shop ?? ''}
            visible={Boolean(undoing)}
          />
        </View>
      </Modal>
    </View>
  );
}

function ToggleChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipOn]}>
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Tag({ text }: { text: string }) {
  return (
    <View style={styles.tag}>
      <Text style={styles.tagText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { flex: 1 },
  pad: { padding: 14, gap: 10, paddingBottom: 28 },
  segBar: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colour.paper, borderBottomWidth: 1, borderBottomColor: colour.outline },
  segBtn: { flex: 1, minHeight: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  segBtnOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  segText: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  segTextOn: { color: colour.white },
  dateHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  filterBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper, alignItems: 'center', justifyContent: 'center' },
  filterBtnOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  filterBtnText: { color: colour.ink, fontSize: 13, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  summaryBar: { backgroundColor: colour.paper, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, padding: 10, gap: 2 },
  summaryMain: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  countLine: { color: colour.brand, fontSize: 12, fontWeight: '700', marginTop: 2 },
  meta: { color: colour.muted, fontSize: 12, lineHeight: 17 },
  orderCard: { backgroundColor: colour.paper, borderWidth: 1, borderColor: colour.outline, borderRadius: 14, padding: 12, gap: 5 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  shopName: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  amount: { color: colour.brand, fontSize: 15, fontWeight: '800' },
  partialMeta: { color: '#1F5A2E', fontSize: 12, fontWeight: '700' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  tag: { backgroundColor: colour.accent, borderWidth: 1, borderColor: colour.outline, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { color: colour.ink, fontSize: 11, fontWeight: '700' },
  loadFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 },
  detailRoot: { flex: 1, backgroundColor: colour.background },
  detailHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colour.brand },
  detailTitle: { color: colour.white, fontSize: 18, fontWeight: '800', flex: 1 },
  closeBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.2)' },
  closeText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  linkText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  shareRow: { flexDirection: 'row', gap: 8 },
  auditRow: { borderTopWidth: 1, borderTopColor: colour.line, paddingTop: 6, marginTop: 4, gap: 2 },
});
