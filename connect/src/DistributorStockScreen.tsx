import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  cancelStockOrder, editStockOrder, getCatalogue, getMyStockOrders, placeStockOrder,
  type CatalogueItem, type Profile, type StockEntryKind, type StockOrder, type StockSku, type StockStatement,
} from './api';
import { getDistributorStock, recordStock, setReorderLevel } from './lifecycleApi';
import { ProductBrowser } from './ProductBrowser';
import { StockOrderDetailModal, StockOrderStatusChip } from './StockOrderDetailModal';
import { VoiceOrderButton } from './VoiceOrderButton';
import type { VoiceChange } from './voiceOrder';
import { colour, errorMessage, lineUnitFor, money, orderDate, quantityLabel, unitAmount, unitStep, type LineUnit } from './format';
import type { DraftQuantities } from './offlineDraft';
import { Button, Card, Feedback, ListError, QuantityStepper, useKeyboardHeight } from './ui';
import { useRecords } from './useRecords';

export type StockMode = 'current' | 'order' | 'orders';
type StockFilter = 'all' | 'low_out' | 'in_stock';
type OrdersFilter = 'pending' | 'fulfilled' | 'cancelled' | 'all';

function formatBoxesInUnit(boxes: number, unit: LineUnit): string {
  if (unit === 'dozen') {
    const dz = boxes / 12;
    const text = Number.isInteger(dz) ? String(dz) : dz.toFixed(1);
    return `${text} DZ`;
  }
  return `${boxes} bx`;
}

export function DistributorStockScreen({
  profile,
  initialMode = 'current',
}: {
  profile: Profile;
  initialMode?: StockMode;
}) {
  const [mode, setMode] = useState<StockMode>(initialMode);
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [ordersFilter, setOrdersFilter] = useState<OrdersFilter>('pending');
  const [refreshing, setRefreshing] = useState(false);

  // Per-row display unit (box vs dozen) in Current stock
  const [stockRowUnits, setStockRowUnits] = useState<Record<string, LineUnit>>({});

  // Stock adjustment modal
  const [adjusting, setAdjusting] = useState<StockSku | null>(null);
  const [adjustKind, setAdjustKind] = useState<StockEntryKind>('received');
  const [adjustUnit, setAdjustUnit] = useState<'box' | 'dozen'>('box');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReorder, setAdjustReorder] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustError, setAdjustError] = useState('');

  // Order stock cart state (same grouped picker + review flow as salesman BookingScreen)
  const [cartQty, setCartQty] = useState<DraftQuantities>({});
  const [cartUnits, setCartUnits] = useState<Record<string, LineUnit>>({});
  const [orderNote, setOrderNote] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editingOrder, setEditingOrder] = useState<StockOrder | null>(null);
  const [orderRequestId, setOrderRequestId] = useState(() => randomUUID());
  const [pinnedCollection, setPinnedCollection] = useState('');
  const [pinToken, setPinToken] = useState(0);
  const [collapseToken, setCollapseToken] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [banner, setBanner] = useState('');

  // Detail modal in My stock orders
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [detailError, setDetailError] = useState('');

  const scrollRef = useRef<ScrollView>(null);
  const reviewY = useRef(0);
  const kbHeight = useKeyboardHeight();

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const loadStock = useCallback(async () => [await getDistributorStock()], []);
  const loadCatalogue = useCallback(() => getCatalogue(), []);
  const loadStockOrders = useCallback(() => getMyStockOrders(50), []);

  const stock = useRecords<StockStatement>(loadStock);
  const catalogue = useRecords<CatalogueItem>(loadCatalogue);
  const stockOrders = useRecords<StockOrder>(loadStockOrders);

  const statement = stock.records[0] ?? null;
  const skus = statement?.skus ?? [];

  const skuByProductId = useMemo(() => {
    const map = new Map<string, StockSku>();
    for (const s of skus) map.set(s.product_id, s);
    return map;
  }, [skus]);

  const productById = useMemo(() => {
    const map = new Map<string, CatalogueItem>();
    for (const p of catalogue.records) map.set(p.id, p);
    return map;
  }, [catalogue.records]);

  const stockSummary = useMemo(() => {
    let inStock = 0;
    let low = 0;
    let out = 0;
    for (const p of catalogue.records) {
      const s = skuByProductId.get(p.id);
      const cur = s?.current ?? 0;
      const reorder = s?.reorder_level ?? 0;
      if (cur <= 0) out += 1;
      else {
        inStock += 1;
        if (reorder > 0 && cur <= reorder) low += 1;
      }
    }
    return { inStock, low, out };
  }, [catalogue.records, skuByProductId]);

  const filteredStockProducts = useMemo(() => {
    return catalogue.records.filter(item => {
      const s = skuByProductId.get(item.id);
      const cur = s?.current ?? 0;
      const reorder = s?.reorder_level ?? 0;
      const isOut = cur <= 0;
      const isLow = cur > 0 && reorder > 0 && cur <= reorder;
      if (stockFilter === 'low_out') return isOut || isLow;
      if (stockFilter === 'in_stock') return cur > 0;
      return true;
    });
  }, [catalogue.records, skuByProductId, stockFilter]);

  const pendingOrdersCount = useMemo(
    () => stockOrders.records.filter(o => o.status === 'submitted' || o.status === 'received').length,
    [stockOrders.records],
  );

  const filteredStockOrders = useMemo(() => {
    return stockOrders.records.filter(order => {
      if (ordersFilter === 'pending') return order.status === 'submitted' || order.status === 'received';
      if (ordersFilter === 'fulfilled') return order.status === 'fulfilled';
      if (ordersFilter === 'cancelled') return order.status === 'cancelled';
      return true;
    });
  }, [stockOrders.records, ordersFilter]);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? stockOrders.records.find(o => o.id === selectedOrderId) ?? null : null),
    [selectedOrderId, stockOrders.records],
  );

  const cartLines = useMemo(() => {
    return catalogue.records
      .filter(item => Number(cartQty[item.id] ?? 0) > 0)
      .map(item => {
        const units = Number(cartQty[item.id] ?? 0);
        const unit = lineUnitFor(item.collection_name || '', cartUnits[item.id]);
        const rate = unitAmount(item.unit_price) ?? 0;
        return { item, units, unit, rate, total: units * rate };
      });
  }, [catalogue.records, cartQty, cartUnits]);

  const cartTotals = useMemo(() => {
    let units = 0;
    let amount = 0;
    for (const line of cartLines) {
      units += line.units;
      amount += line.total;
    }
    return { lines: cartLines.length, units, amount };
  }, [cartLines]);

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([stock.reload(), catalogue.reload(), stockOrders.reload()]);
    } finally {
      setRefreshing(false);
    }
  }

  function toggleStockRowUnit(productId: string, collectionName: string) {
    setStockRowUnits(cur => {
      const current = lineUnitFor(collectionName, cur[productId]);
      return { ...cur, [productId]: current === 'dozen' ? 'box' : 'dozen' };
    });
  }

  function openAdjustModal(item: CatalogueItem) {
    const existing = skuByProductId.get(item.id);
    const sku: StockSku = existing ?? {
      product_id: item.id,
      sku: item.sku,
      collection: item.collection_name,
      fragrance: item.fragrance,
      opening: 0,
      received: 0,
      adjusted: 0,
      delivered_out: 0,
      current: 0,
      reorder_level: 0,
      needs_restock: false,
      shortfall: 0,
    };
    setAdjusting(sku);
    setAdjustKind('received');
    setAdjustUnit(lineUnitFor(item.collection_name, stockRowUnits[item.id]));
    setAdjustQty('');
    setAdjustReorder(sku.reorder_level > 0 ? String(sku.reorder_level) : '');
    setAdjustNote('');
    setAdjustError('');
  }

  async function saveAdjustment() {
    if (!adjusting || !statement || adjustBusy) return;
    const qtyNum = Number(adjustQty);
    const hasQty = adjustQty.trim().length > 0;
    const reorderNum = adjustReorder.trim().length > 0 ? Number(adjustReorder) : null;
    if (hasQty && (!Number.isFinite(qtyNum) || (adjustKind === 'count' ? qtyNum < 0 : qtyNum === 0))) {
      setAdjustError('Enter a valid quantity.');
      return;
    }
    if (reorderNum !== null && (!Number.isFinite(reorderNum) || reorderNum < 0)) {
      setAdjustError('Reorder alert must be 0 or higher.');
      return;
    }
    if (!hasQty && reorderNum === adjusting.reorder_level) {
      setAdjustError('Enter a stock quantity or change the reorder alert level.');
      return;
    }

    setAdjustBusy(true);
    setAdjustError('');
    try {
      if (hasQty) {
        await recordStock({
          requestId: randomUUID(),
          distributorId: statement.distributor_id,
          productId: adjusting.product_id,
          quantity: qtyNum,
          unit: adjustUnit,
          kind: adjustKind,
          note: adjustNote.trim() || null,
        });
      }
      if (reorderNum !== null && reorderNum !== adjusting.reorder_level) {
        await setReorderLevel(statement.distributor_id, adjusting.product_id, Math.round(reorderNum));
      }
      setAdjusting(null);
      await stock.reload();
    } catch (err) {
      setAdjustError(errorMessage(err, 'Could not update stock.'));
    } finally {
      setAdjustBusy(false);
    }
  }

  function setCartLine(productId: string, nextUnits: number) {
    const clean = Math.max(0, Math.round(nextUnits));
    setCartQty(cur => {
      if (clean <= 0) {
        const copy = { ...cur };
        delete copy[productId];
        return copy;
      }
      if (!cur[productId] && Object.keys(cur).length >= 41) return cur;
      return { ...cur, [productId]: String(clean) };
    });
    if (orderError) setOrderError('');
    return 'ok' as const;
  }

  function toggleCartUnit(productId: string) {
    const item = productById.get(productId);
    const current = lineUnitFor(item?.collection_name || '', cartUnits[productId]);
    const next: LineUnit = current === 'dozen' ? 'box' : 'dozen';
    setCartUnits(cur => ({ ...cur, [productId]: next }));
  }

  function applyVoice(changes: VoiceChange[]) {
    let firstCollection = '';
    setCartQty(cur => {
      const next: DraftQuantities = { ...cur };
      for (const change of changes) {
        if (!change.productId) {
          if (!firstCollection && change.collection) firstCollection = change.collection;
          continue;
        }
        const updated = Math.max(0, Math.round(change.units));
        if (updated <= 0) delete next[change.productId];
        else next[change.productId] = String(updated);
        if (!firstCollection) {
          const prod = productById.get(change.productId);
          firstCollection = prod?.collection_name || change.collection || '';
        }
      }
      return next;
    });
    setCartUnits(cur => {
      const next: Record<string, LineUnit> = { ...cur };
      for (const change of changes) {
        if (change.productId) {
          next[change.productId] = change.dozen ? 'dozen' : 'box';
        }
      }
      return next;
    });
    if (firstCollection) {
      setPinnedCollection(firstCollection);
      setPinToken(v => v + 1);
    }
  }

  function clearOrderDraft() {
    setCartQty({});
    setCartUnits({});
    setOrderNote('');
    setEditReason('');
    setEditingOrder(null);
    setOrderRequestId(randomUUID());
    setOrderError('');
  }

  function startEditingOrder(order: StockOrder) {
    const qtyMap: DraftQuantities = {};
    const unitMap: Record<string, LineUnit> = {};
    for (const line of order.lines) {
      qtyMap[line.product_id] = String(line.units);
      unitMap[line.product_id] = line.requested_unit;
    }
    setCartQty(qtyMap);
    setCartUnits(unitMap);
    setOrderNote(order.note ?? '');
    setEditReason('');
    setEditingOrder(order);
    setOrderError('');
    setBanner('');
    setSelectedOrderId(null);
    setMode('order');
    setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 80);
  }

  async function submitStockOrder() {
    if (submitting) return;
    if (cartLines.length === 0) {
      setOrderError('Add at least one fragrance before submitting.');
      return;
    }
    const payloadLines = cartLines.map(line => {
      if (line.unit === 'dozen' && line.units % 12 === 0) {
        return { product_id: line.item.id, unit: 'dozen' as const, quantity: line.units / 12 };
      }
      return { product_id: line.item.id, unit: 'box' as const, quantity: line.units };
    });

    setSubmitting(true);
    setOrderError('');
    try {
      if (editingOrder) {
        const res = await editStockOrder({
          orderId: editingOrder.id,
          lines: payloadLines,
          note: orderNote.trim() || null,
          reason: editReason.trim() || null,
        });
        clearOrderDraft();
        await stockOrders.reload();
        setOrdersFilter('pending');
        setMode('orders');
        setBanner(`Updated ${res.order_number} (${res.units} boxes · ${money.format(res.total)}).`);
      } else {
        const res = await placeStockOrder({
          requestId: orderRequestId,
          lines: payloadLines,
          note: orderNote.trim() || null,
        });
        clearOrderDraft();
        await stockOrders.reload();
        setOrdersFilter('pending');
        setMode('orders');
        setBanner(`Stock order ${res.order_number || ''} submitted (${res.units} boxes · ${money.format(res.total)}).`.trim());
      }
    } catch (err) {
      setOrderError(errorMessage(err, 'Could not submit stock order.'));
    } finally {
      setSubmitting(false);
    }
  }

  function confirmCancelStockOrder(order: StockOrder) {
    Alert.alert(
      `Cancel ${order.order_number || 'this stock order'}?`,
      'This cancels your replenishment request. You can still place a new stock order anytime.',
      [
        { text: 'Keep order', style: 'cancel' },
        {
          text: 'Cancel order',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setCancelling(true);
              setDetailError('');
              try {
                await cancelStockOrder(order.id);
                await stockOrders.reload();
                setSelectedOrderId(null);
                setBanner(`Cancelled ${order.order_number}.`);
              } catch (err) {
                setDetailError(errorMessage(err, 'Could not cancel stock order.'));
              } finally {
                setCancelling(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Stock</Text>
        <View style={styles.modeBar}>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'current' }}
            onPress={() => setMode('current')}
            style={[styles.modeBtn, mode === 'current' && styles.modeBtnOn]}
          >
            <Text style={[styles.modeText, mode === 'current' && styles.modeTextOn]}>Current stock</Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'order' }}
            onPress={() => setMode('order')}
            style={[styles.modeBtn, mode === 'order' && styles.modeBtnOn]}
          >
            <Text style={[styles.modeText, mode === 'order' && styles.modeTextOn]}>
              {editingOrder ? 'Edit order' : 'Order stock'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === 'orders' }}
            onPress={() => setMode('orders')}
            style={[styles.modeBtn, mode === 'orders' && styles.modeBtnOn]}
          >
            <Text style={[styles.modeText, mode === 'orders' && styles.modeTextOn]}>
              My orders{pendingOrdersCount > 0 ? ` (${pendingOrdersCount})` : ''}
            </Text>
          </Pressable>
        </View>
      </View>

      {mode === 'current' ? (
        <ScrollView
          contentContainerStyle={styles.pad}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refreshAll()} refreshing={refreshing} />}
        >
          <View style={styles.statGrid}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{stockSummary.inStock}</Text>
              <Text style={styles.statLbl}>In stock</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statVal, stockSummary.low > 0 && styles.warnVal]}>{stockSummary.low}</Text>
              <Text style={styles.statLbl}>Low</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statVal, stockSummary.out > 0 && styles.errVal]}>{stockSummary.out}</Text>
              <Text style={styles.statLbl}>Out</Text>
            </View>
          </View>

          <View style={styles.chips}>
            {([
              ['all', `All (${catalogue.records.length})`],
              ['low_out', `Low / Out (${stockSummary.low + stockSummary.out})`],
              ['in_stock', `In stock (${stockSummary.inStock})`],
            ] as [StockFilter, string][]).map(([key, label]) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                onPress={() => setStockFilter(key)}
                style={[styles.chip, stockFilter === key && styles.chipOn]}
              >
                <Text style={[styles.chipText, stockFilter === key && styles.chipTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          <ListError error={stock.error || catalogue.error} onRetry={() => void refreshAll()} />

          <ProductBrowser
            embedded
            emptyText={stockFilter === 'low_out' ? 'No low or out-of-stock fragrances.' : 'No matching products.'}
            error={catalogue.error}
            groupSubtitle={(_name, items) => {
              let lowOrOut = 0;
              for (const it of items) {
                const s = skuByProductId.get(it.id);
                const cur = s?.current ?? 0;
                const reord = s?.reorder_level ?? 0;
                if (cur <= 0 || (reord > 0 && cur <= reord)) lowOrOut += 1;
              }
              return `${items.length} ${items.length === 1 ? 'fragrance' : 'fragrances'}${lowOrOut > 0 ? ` · ${lowOrOut} low/out` : ''}`;
            }}
            info="Tap any product group to expand its fragrances. Tap Box / DZ on a row to switch how on-hand stock is shown, or tap Update to record received stock, stock count, or reorder alerts."
            loading={catalogue.loading || stock.loading}
            mix={{}}
            onRetry={() => void refreshAll()}
            products={filteredStockProducts}
            quantity={{}}
            renderItemMeta={item => {
              const s = skuByProductId.get(item.id);
              const cur = s?.current ?? 0;
              const reord = s?.reorder_level ?? 0;
              const isOut = cur <= 0;
              const isLow = cur > 0 && reord > 0 && cur <= reord;
              return (
                <View style={styles.stockMetaRow}>
                  {isOut ? <Text style={styles.badgeErr}>Out of stock</Text> : null}
                  {isLow ? <Text style={styles.badgeWarn}>Low stock</Text> : null}
                  {reord > 0 ? <Text style={styles.meta}>Reorder at {reord} bx</Text> : null}
                </View>
              );
            }}
            renderItemRight={item => {
              const s = skuByProductId.get(item.id);
              const cur = s?.current ?? 0;
              const unit = lineUnitFor(item.collection_name || '', stockRowUnits[item.id]);
              return (
                <View style={styles.stockRowControls}>
                  <Pressable
                    accessibilityLabel={`Switch unit for ${item.fragrance}`}
                    accessibilityRole="button"
                    onPress={() => toggleStockRowUnit(item.id, item.collection_name || '')}
                    style={[styles.qtyUnitPill, cur <= 0 && styles.qtyUnitPillOut]}
                  >
                    <Text style={[styles.qtyUnitValue, cur <= 0 && styles.errVal]}>
                      {formatBoxesInUnit(cur, unit)}
                    </Text>
                    <Text style={styles.qtyUnitSwitch}>{unit === 'dozen' ? 'DZ ⇄' : 'Box ⇄'}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel={`Update stock for ${item.fragrance}`}
                    accessibilityRole="button"
                    onPress={() => openAdjustModal(item)}
                    style={styles.updateBtn}
                  >
                    <Text style={styles.updateBtnText}>Update</Text>
                  </Pressable>
                </View>
              );
            }}
          />
        </ScrollView>
      ) : null}

      {mode === 'order' ? (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.pad, { paddingBottom: kbHeight > 0 ? kbHeight + 60 : 28 }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refreshAll()} refreshing={refreshing} />}
        >
          {editingOrder ? (
            <View style={styles.editingBar}>
              <View style={styles.fill}>
                <Text style={styles.editingTitle}>Editing {editingOrder.order_number}</Text>
                <Text style={styles.meta}>Change quantities, add or remove fragrances, then tap Save changes.</Text>
              </View>
              <Pressable accessibilityRole="button" onPress={clearOrderDraft} style={styles.cancelEditBtn}>
                <Text style={styles.cancelEditText}>Cancel edit</Text>
              </Pressable>
            </View>
          ) : null}

          <VoiceOrderButton
            language={profile.language}
            onApply={applyVoice}
            onOpenCollection={name => { setPinnedCollection(name); setPinToken(v => v + 1); }}
            products={catalogue.records}
          />

          {cartTotals.lines > 0 ? (
            <Pressable
              accessibilityLabel="Review selected stock items"
              accessibilityRole="button"
              onPress={() => {
                setCollapseToken(v => v + 1);
                setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, reviewY.current - 8), animated: true }), 220);
              }}
              style={styles.summaryBar}
            >
              <Text style={styles.summaryText}>
                Selected: {cartTotals.lines} {cartTotals.lines === 1 ? 'line' : 'lines'} · {cartTotals.units} boxes · {money.format(cartTotals.amount)}
              </Text>
              <Text style={styles.summaryAction}>Review ↓</Text>
            </Pressable>
          ) : null}

          <ProductBrowser
            collapseToken={collapseToken}
            embedded
            error={catalogue.error}
            info="Tap a product group to expand its fragrances. Prices shown are your distributor trade rates. Switch between Box and DZ on any row, or tap the box count to type larger quantities directly."
            lineUnits={cartUnits}
            loading={catalogue.loading}
            mix={{}}
            onQuantity={setCartLine}
            onRetry={() => void catalogue.reload()}
            onToggleUnit={toggleCartUnit}
            pinToken={pinToken}
            pinnedCollection={pinnedCollection}
            pricePrefix="Trade rate "
            products={catalogue.records}
            quantity={cartQty}
            renderItemMeta={item => {
              const s = skuByProductId.get(item.id);
              if (!s) return null;
              return `On hand: ${s.current} bx${s.reorder_level > 0 && s.current <= s.reorder_level ? ' · Low' : s.current <= 0 ? ' · Out' : ''}`;
            }}
            showPrice
          />

          <View onLayout={e => { reviewY.current = e.nativeEvent.layout.y; }}>
            <Card
              info="Review your selected products, quantities, and trade-rate total before submitting your stock order to PrayPure."
              title={editingOrder ? `Review changes · ${editingOrder.order_number}` : 'Review stock order'}
            >
              {cartLines.length === 0 ? (
                <Text style={styles.meta}>Select products above (or use voice input) to build your replenishment order.</Text>
              ) : (
                <>
                  {cartLines.map(({ item, units, unit, rate, total }) => (
                    <View key={item.id} style={styles.reviewRow}>
                      <View style={styles.fill}>
                        <Text style={styles.reviewName}>{item.fragrance}</Text>
                        <Text style={styles.meta}>
                          {item.collection_name} · Trade rate {money.format(rate)}/bx
                        </Text>
                        <Text style={styles.reviewSub}>
                          {quantityLabel(units, unit === 'dozen')} · {money.format(total)}
                        </Text>
                      </View>
                      <QuantityStepper
                        label={item.fragrance}
                        onToggleUnit={() => toggleCartUnit(item.id)}
                        onUnits={next => setCartLine(item.id, next)}
                        step={unitStep(unit)}
                        unit={unit}
                        units={units}
                      />
                    </View>
                  ))}

                  <View style={styles.totalBar}>
                    <View>
                      <Text style={styles.meta}>{cartTotals.lines} {cartTotals.lines === 1 ? 'line' : 'lines'} · {cartTotals.units} boxes</Text>
                      <Text style={styles.grandTotal}>Total: {money.format(cartTotals.amount)}</Text>
                    </View>
                  </View>
                </>
              )}

              <Text style={styles.label}>Note for dispatch (optional)</Text>
              <TextInput
                maxLength={240}
                onChangeText={setOrderNote}
                placeholder="Urgency, transport preference, remarks…"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={orderNote}
              />

              {editingOrder ? (
                <>
                  <Text style={styles.label}>Reason for edit (optional)</Text>
                  <TextInput
                    maxLength={240}
                    onChangeText={setEditReason}
                    placeholder="e.g. Increased Mogra quantity"
                    placeholderTextColor={colour.muted}
                    style={styles.input}
                    value={editReason}
                  />
                </>
              ) : null}

              {orderError ? <Feedback error text={orderError} /> : null}

              <Button
                disabled={submitting || cartLines.length === 0}
                label={submitting ? 'Saving…' : editingOrder ? 'Save changes' : 'Submit stock order'}
                onPress={() => void submitStockOrder()}
              />
              {cartLines.length > 0 || editingOrder ? (
                <Button
                  disabled={submitting}
                  label={editingOrder ? 'Cancel edit' : 'Clear cart'}
                  onPress={() => {
                    if (editingOrder) {
                      clearOrderDraft();
                      setMode('orders');
                    } else {
                      Alert.alert('Clear stock order cart?', 'This removes all selected items.', [
                        { text: 'Keep items', style: 'cancel' },
                        { text: 'Clear cart', style: 'destructive', onPress: clearOrderDraft },
                      ]);
                    }
                  }}
                  quiet
                />
              ) : null}
            </Card>
          </View>
        </ScrollView>
      ) : null}

      {mode === 'orders' ? (
        <ScrollView
          contentContainerStyle={styles.pad}
          refreshControl={<RefreshControl colors={[colour.brand]} onRefresh={() => void refreshAll()} refreshing={refreshing} />}
        >
          {banner ? <Feedback text={banner} /> : null}

          <View style={styles.chips}>
            {([
              ['pending', 'Pending'],
              ['fulfilled', 'Fulfilled'],
              ['cancelled', 'Cancelled'],
              ['all', 'All'],
            ] as [OrdersFilter, string][]).map(([key, label]) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                onPress={() => setOrdersFilter(key)}
                style={[styles.chip, ordersFilter === key && styles.chipOn]}
              >
                <Text style={[styles.chipText, ordersFilter === key && styles.chipTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          <ListError error={stockOrders.error} onRetry={() => void stockOrders.reload()} />
          {stockOrders.loading && stockOrders.records.length === 0 ? <Feedback busy text="Loading your stock orders…" /> : null}

          {!stockOrders.loading && !stockOrders.error && filteredStockOrders.length === 0 ? (
            <Card title="No stock orders here">
              <Text style={styles.meta}>
                {ordersFilter === 'pending'
                  ? 'You have no pending stock orders. Tap Order stock to place a replenishment request.'
                  : 'No stock orders match this filter.'}
              </Text>
              <Button label="Order stock" onPress={() => setMode('order')} />
            </Card>
          ) : null}

          {filteredStockOrders.map(order => (
            <Pressable
              key={order.id}
              accessibilityRole="button"
              onPress={() => { setDetailError(''); setSelectedOrderId(order.id); }}
              style={styles.orderCard}
            >
              <View style={styles.orderCardHead}>
                <View style={styles.orderCardTitleRow}>
                  <Text style={styles.orderNumber}>{order.order_number || 'Stock order'}</Text>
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
                <Text style={styles.orderCardTotal}>{money.format(order.total)}</Text>
              </View>
              <Text style={styles.meta}>
                {orderDate.format(new Date(order.created_at))} · {order.line_count} {order.line_count === 1 ? 'item' : 'items'} ({order.units} bx)
              </Text>
              {order.edited_at ? (
                <Text style={styles.editedLine}>Edited {orderDate.format(new Date(order.edited_at))}</Text>
              ) : null}
              {order.note ? <Text numberOfLines={1} style={styles.meta}>Note: {order.note}</Text> : null}
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <StockOrderDetailModal
        footer={selectedOrder && (selectedOrder.status === 'submitted' || selectedOrder.status === 'received') ? (
          <View style={styles.detailFooter}>
            {detailError ? <Feedback error text={detailError} /> : null}
            <Button
              disabled={cancelling}
              label="Edit stock order"
              onPress={() => startEditingOrder(selectedOrder)}
            />
            <Button
              disabled={cancelling}
              label={cancelling ? 'Cancelling…' : 'Cancel stock order'}
              onPress={() => confirmCancelStockOrder(selectedOrder)}
              quiet
            />
          </View>
        ) : undefined}
        onClose={() => setSelectedOrderId(null)}
        order={selectedOrder}
      />

      <Modal
        animationType="slide"
        onRequestClose={() => !adjustBusy && setAdjusting(null)}
        transparent
        visible={Boolean(adjusting)}
      >
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Update stock</Text>
              {adjusting ? (
                <>
                  <Text style={styles.reviewName}>{adjusting.fragrance}</Text>
                  <Text style={styles.meta}>{adjusting.collection} · Currently {adjusting.current} boxes</Text>
                </>
              ) : null}

              <View style={styles.chips}>
                {([
                  ['received', 'Received (+)'],
                  ['count', 'Set count'],
                  ['adjustment', 'Adjust (+/-)'],
                ] as [StockEntryKind, string][]).map(([k, lbl]) => (
                  <Pressable
                    key={k}
                    accessibilityRole="button"
                    onPress={() => setAdjustKind(k)}
                    style={[styles.chip, adjustKind === k && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, adjustKind === k && styles.chipTextOn]}>{lbl}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.chips}>
                {(['box', 'dozen'] as const).map(u => (
                  <Pressable
                    key={u}
                    accessibilityRole="button"
                    onPress={() => setAdjustUnit(u)}
                    style={[styles.chip, adjustUnit === u && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, adjustUnit === u && styles.chipTextOn]}>
                      {u === 'box' ? 'Boxes (BX)' : 'Dozens (DZ)'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.label}>
                {adjustKind === 'received' ? 'Quantity received' : adjustKind === 'count' ? 'New total on hand' : 'Adjustment (+/-)'}
              </Text>
              <TextInput
                keyboardType={adjustKind === 'adjustment' ? 'numbers-and-punctuation' : 'decimal-pad'}
                onChangeText={setAdjustQty}
                placeholder={adjustUnit === 'dozen' ? 'e.g. 5 (dozens)' : 'e.g. 24 (boxes)'}
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={adjustQty}
              />

              <Text style={styles.label}>Low-stock alert level (boxes, optional)</Text>
              <TextInput
                keyboardType="number-pad"
                onChangeText={setAdjustReorder}
                placeholder="e.g. 24"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={adjustReorder}
              />

              <Text style={styles.label}>Note (optional)</Text>
              <TextInput
                maxLength={200}
                onChangeText={setAdjustNote}
                placeholder="Invoice ref or reason…"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={adjustNote}
              />

              {adjustError ? <Feedback error text={adjustError} /> : null}
              <Button disabled={adjustBusy} label={adjustBusy ? 'Saving…' : 'Save stock update'} onPress={() => void saveAdjustment()} />
              <Button disabled={adjustBusy} label="Cancel" onPress={() => setAdjusting(null)} quiet />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, gap: 10, backgroundColor: colour.background, borderBottomWidth: 1, borderBottomColor: colour.line },
  title: { color: colour.ink, fontSize: 24, fontWeight: '800' },
  modeBar: { flexDirection: 'row', gap: 6 },
  modeBtn: { flex: 1, minHeight: 40, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  modeBtnOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  modeText: { color: colour.ink, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  modeTextOn: { color: colour.white },
  pad: { padding: 14, gap: 12, paddingBottom: 28 },
  statGrid: { flexDirection: 'row', gap: 8 },
  statBox: { flex: 1, backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  statVal: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  statLbl: { color: colour.muted, fontSize: 12, fontWeight: '700' },
  warnVal: { color: '#9A5B13' },
  errVal: { color: colour.error },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.paper },
  chipOn: { backgroundColor: colour.brand, borderColor: colour.brand },
  chipText: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: colour.white },
  meta: { color: colour.muted, fontSize: 13, lineHeight: 18 },
  stockMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 3 },
  badgeWarn: { backgroundColor: '#FDEBD0', color: '#9A5B13', fontSize: 11, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  badgeErr: { backgroundColor: '#FCEEEB', color: colour.error, fontSize: 11, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  stockRowControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyUnitPill: { minWidth: 74, alignItems: 'center', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10, backgroundColor: colour.paper, borderWidth: 1, borderColor: colour.outline },
  qtyUnitPillOut: { borderColor: colour.error, backgroundColor: '#FFF7F6' },
  qtyUnitValue: { color: colour.ink, fontSize: 14, fontWeight: '800' },
  qtyUnitSwitch: { color: colour.brand, fontSize: 10, fontWeight: '800' },
  updateBtn: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, backgroundColor: colour.third, borderWidth: 1, borderColor: colour.outline },
  updateBtnText: { color: colour.ink, fontSize: 12, fontWeight: '800' },
  editingBar: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colour.accent, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 12 },
  editingTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  cancelEditBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: colour.paper, borderWidth: 1, borderColor: colour.outline },
  cancelEditText: { color: colour.brand, fontSize: 12, fontWeight: '800' },
  summaryBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: colour.brand, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  summaryText: { flex: 1, color: colour.white, fontSize: 13, fontWeight: '700' },
  summaryAction: { color: colour.white, fontSize: 13, fontWeight: '800' },
  reviewRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: colour.line },
  reviewName: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  reviewSub: { color: colour.brand, fontSize: 13, fontWeight: '800', marginTop: 2 },
  totalBar: { paddingTop: 10, borderTopWidth: 1, borderTopColor: colour.line },
  grandTotal: { color: colour.ink, fontSize: 18, fontWeight: '800', marginTop: 2 },
  label: { color: colour.ink, fontSize: 13, fontWeight: '700', marginTop: 4 },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  orderCard: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 14, padding: 14, gap: 5 },
  orderCardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  orderCardTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1 },
  orderNumber: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  orderCardTotal: { color: colour.brand, fontSize: 16, fontWeight: '800' },
  adminTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: '#E3EFFC', borderWidth: 1, borderColor: '#A9CBEF' },
  adminTagText: { color: '#1B4F9C', fontSize: 11, fontWeight: '800' },
  editedTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: colour.accent, borderWidth: 1, borderColor: colour.outline },
  editedTagText: { color: colour.ink, fontSize: 11, fontWeight: '800' },
  editedLine: { color: '#9A5B13', fontSize: 12, fontWeight: '700' },
  detailFooter: { gap: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)', justifyContent: 'center' },
  modalScroll: { flexGrow: 1, justifyContent: 'center', padding: 18 },
  modalCard: { backgroundColor: colour.paper, borderColor: colour.outline, borderWidth: 1, borderRadius: 18, padding: 16, gap: 10 },
  modalTitle: { color: colour.ink, fontSize: 20, fontWeight: '800' },
});
