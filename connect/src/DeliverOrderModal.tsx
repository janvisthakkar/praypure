import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import {
  getCatalogue, getOrderLines, getOrderMix, type CatalogueItem, type MixLine, type OrderDelivery, type OrderLine, type OrderStatus,
} from './api';
import {
  changeOrderStatus, deliverOrderLines, getDistributorStock, getOrderDeliveries, undoOrderDelivery,
} from './lifecycleApi';
import { colour, errorMessage, money, orderDate, quantityText } from './format';
import { Button, Feedback, useKeyboardHeight } from './ui';

type DeliverableItem = {
  key: string;
  kind: 'sku' | 'mix';
  productId?: string;
  collectionName: string;
  title: string;
  subtitle?: string | null;
  ordered: number;
  delivered: number;
  remaining: number;
  unitPrice: number;
  onHand: number;
  inStock: boolean;
};

export function DeliverOrderModal({
  visible,
  orderId,
  shopName,
  distributorId,
  onClose,
  onDelivered,
  onGoToStock,
}: {
  visible: boolean;
  orderId: string | null;
  shopName: string;
  distributorId?: string | null;
  onClose: () => void;
  onDelivered: (status: OrderStatus) => void;
  onGoToStock?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState<DeliverableItem[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const requestIdRef = useRef<string>('');
  const kbHeight = useKeyboardHeight();

  const load = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError('');
    requestIdRef.current = randomUUID();
    try {
      const [lines, mix, catalogue, stockStmt] = await Promise.all([
        getOrderLines(orderId),
        getOrderMix(orderId).catch(() => [] as MixLine[]),
        getCatalogue().catch(() => [] as CatalogueItem[]),
        getDistributorStock(distributorId ?? null),
      ]);
      const prodMap = new Map(catalogue.map(p => [p.id, p]));
      const skuOnHand = new Map<string, number>();
      const collectionOnHand = new Map<string, number>();
      for (const s of stockStmt.skus) {
        skuOnHand.set(s.product_id, Number(s.current ?? 0));
        const colKey = (s.collection || '').trim().toLowerCase();
        collectionOnHand.set(colKey, (collectionOnHand.get(colKey) ?? 0) + Math.max(0, Number(s.current ?? 0)));
      }

      const list: DeliverableItem[] = [];
      for (const l of lines as OrderLine[]) {
        const ordered = Number(l.quantity ?? 0);
        const delivered = Number(l.delivered_quantity ?? 0);
        const remaining = Math.max(0, ordered - delivered);
        if (remaining <= 0) continue;
        const prod = prodMap.get(l.product_id);
        const onHand = skuOnHand.get(l.product_id) ?? 0;
        list.push({
          key: `sku:${l.product_id}`,
          kind: 'sku',
          productId: l.product_id,
          collectionName: prod?.collection_name ?? '',
          title: prod?.fragrance || prod?.sku || 'Product',
          subtitle: prod ? `${prod.collection_name} · ${prod.sku}` : null,
          ordered,
          delivered,
          remaining,
          unitPrice: Number(l.unit_price ?? 0),
          onHand,
          inStock: onHand >= remaining,
        });
      }
      for (const m of mix) {
        const ordered = Number(m.quantity ?? 0);
        const delivered = Number(m.delivered_quantity ?? 0);
        const remaining = Math.max(0, ordered - delivered);
        if (remaining <= 0) continue;
        const colKey = (m.collection_name || '').trim().toLowerCase();
        const onHand = collectionOnHand.get(colKey) ?? 0;
        list.push({
          key: `mix:${m.collection_name}`,
          kind: 'mix',
          collectionName: m.collection_name,
          title: `Mix · ${m.collection_name}`,
          ordered,
          delivered,
          remaining,
          unitPrice: Number(m.unit_price ?? 0),
          onHand,
          inStock: onHand >= remaining,
        });
      }

      setItems(list);
      const initial: Record<string, boolean> = {};
      for (const it of list) {
        initial[it.key] = it.inStock;
      }
      setChecked(initial);
    } catch (err) {
      setError(errorMessage(err, 'Could not load stock and order lines.'));
    } finally {
      setLoading(false);
    }
  }, [orderId, distributorId]);

  useEffect(() => {
    if (visible && orderId) {
      setNote('');
      void load();
    }
  }, [visible, orderId, load]);

  const summary = useMemo(() => {
    let selectedCount = 0;
    let selectedUnits = 0;
    let selectedValue = 0;
    let remainingCount = 0;
    let remainingUnits = 0;
    let remainingValue = 0;
    let shortCount = 0;
    for (const it of items) {
      if (!it.inStock) shortCount += 1;
      if (checked[it.key] && it.inStock) {
        selectedCount += 1;
        selectedUnits += it.remaining;
        selectedValue += it.remaining * it.unitPrice;
      } else {
        remainingCount += 1;
        remainingUnits += it.remaining;
        remainingValue += it.remaining * it.unitPrice;
      }
    }
    return {
      selectedCount,
      selectedUnits,
      selectedValue,
      remainingCount,
      remainingUnits,
      remainingValue,
      shortCount,
      willComplete: items.length > 0 && remainingCount === 0,
    };
  }, [items, checked]);

  function selectAllInStock() {
    const next: Record<string, boolean> = {};
    for (const it of items) next[it.key] = it.inStock;
    setChecked(next);
  }

  function clearAll() {
    const next: Record<string, boolean> = {};
    for (const it of items) next[it.key] = false;
    setChecked(next);
  }

  async function submit() {
    if (!orderId || busy || summary.selectedCount === 0) return;
    setBusy(true);
    setError('');
    try {
      const skuLines = items
        .filter(it => it.kind === 'sku' && checked[it.key] && it.inStock && it.productId)
        .map(it => ({ product_id: it.productId as string, quantity: it.remaining }));
      const mixLines = items
        .filter(it => it.kind === 'mix' && checked[it.key] && it.inStock)
        .map(it => ({ collection_name: it.collectionName, quantity: it.remaining }));

      const res = await deliverOrderLines({
        requestId: requestIdRef.current || randomUUID(),
        orderId,
        lines: skuLines,
        mix: mixLines,
        note: note.trim() || null,
      });
      onDelivered(res.status);
    } catch (err) {
      setError(errorMessage(err, 'Could not deliver the selected items.'));
      // Refresh request ID only if validation failed (stock changed); keep same ID on transient network error
      if (/insufficient stock|short|cannot deliver/i.test(errorMessage(err, ''))) {
        requestIdRef.current = randomUUID();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!visible || !orderId) return null;

  return (
    <Modal animationType="slide" onRequestClose={() => { if (!busy) onClose(); }} transparent visible={visible}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.title}>Deliver items</Text>
              <Text numberOfLines={1} style={styles.meta}>{shopName}</Text>
            </View>
            <Pressable accessibilityLabel="Close" disabled={busy} onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={[styles.scroll, kbHeight > 0 && { paddingBottom: kbHeight + 36 }]}
            keyboardShouldPersistTaps="handled"
          >
            {loading ? <Feedback busy text="Checking live distributor stock…" /> : null}
            {error ? <Feedback error text={error} /> : null}

            {!loading && items.length === 0 && !error ? (
              <Feedback text="All items on this order have already been delivered." />
            ) : null}

            {!loading && items.length > 0 ? (
              <>
                {summary.shortCount > 0 ? (
                  <View style={styles.warnBox}>
                    <Text style={styles.warnTitle}>
                      {summary.shortCount} {summary.shortCount === 1 ? 'item is' : 'items are'} short in stock
                    </Text>
                    <Text style={styles.warnText}>
                      Short items are unticked and cannot be delivered until stock is added. You can deliver the in-stock items now as a partial delivery.
                    </Text>
                    {onGoToStock ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => { onClose(); onGoToStock(); }}
                        style={styles.stockLinkBtn}
                      >
                        <Text style={styles.stockLinkText}>Go to Stock to add inventory →</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                <View style={styles.quickRow}>
                  <Pressable onPress={selectAllInStock} style={styles.quickBtn}>
                    <Text style={styles.quickBtnText}>Select all in stock</Text>
                  </Pressable>
                  <Pressable onPress={clearAll} style={styles.quickBtn}>
                    <Text style={styles.quickBtnText}>Clear</Text>
                  </Pressable>
                </View>

                {(() => {
                  const groupOrder: string[] = [];
                  const byGroup = new Map<string, DeliverableItem[]>();
                  for (const it of items) {
                    const g = (it.collectionName || 'Other').trim();
                    if (!byGroup.has(g)) {
                      byGroup.set(g, []);
                      groupOrder.push(g);
                    }
                    byGroup.get(g)!.push(it);
                  }
                  return groupOrder.map(groupName => (
                    <View key={groupName} style={styles.groupSection}>
                      <Text style={styles.groupHeading}>{groupName}</Text>
                      {byGroup.get(groupName)!.map(it => {
                        const isOn = Boolean(checked[it.key] && it.inStock);
                        return (
                          <Pressable
                            key={it.key}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: isOn, disabled: !it.inStock }}
                            disabled={!it.inStock || busy}
                            onPress={() => setChecked(cur => ({ ...cur, [it.key]: !cur[it.key] }))}
                            style={[
                              styles.itemRow,
                              isOn && styles.itemRowOn,
                              !it.inStock && styles.itemRowShort,
                            ]}
                          >
                            <View style={[styles.checkBox, isOn && styles.checkBoxOn, !it.inStock && styles.checkBoxShort]}>
                              <Text style={[styles.checkMark, !it.inStock && styles.checkMarkShort]}>
                                {isOn ? '✓' : !it.inStock ? '!' : ''}
                              </Text>
                            </View>
                            <View style={styles.itemBody}>
                              <Text style={styles.itemTitle}>{it.title}</Text>
                              {it.subtitle ? <Text style={styles.itemSub}>{it.subtitle}</Text> : null}
                              <Text style={styles.itemCalc}>
                                Deliver {quantityText(it.remaining, it.collectionName)}
                                {it.delivered > 0 ? ` (already delivered ${it.delivered} of ${it.ordered})` : ''}
                                {' · '}
                                {it.unitPrice === 0 ? 'Free' : money.format(it.remaining * it.unitPrice)}
                              </Text>
                              {it.inStock ? (
                                <Text style={styles.okStock}>On hand: {it.onHand} bx (in stock)</Text>
                              ) : (
                                <Text style={styles.shortStock}>
                                  Short: need {it.remaining} bx, on hand {it.onHand} bx — cannot tick
                                </Text>
                              )}
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ));
                })()}

                <View style={styles.summaryCard}>
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLbl}>Delivering now ({summary.selectedCount} {summary.selectedCount === 1 ? 'line' : 'lines'} · {summary.selectedUnits} bx)</Text>
                    <Text style={styles.sumVal}>{money.format(summary.selectedValue)}</Text>
                  </View>
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLbl}>Remaining after this ({summary.remainingCount} {summary.remainingCount === 1 ? 'line' : 'lines'} · {summary.remainingUnits} bx)</Text>
                    <Text style={styles.sumRem}>{money.format(summary.remainingValue)}</Text>
                  </View>
                  <Text style={styles.sumHint}>
                    {summary.selectedCount === 0
                      ? 'Tick at least one in-stock item to deliver.'
                      : summary.willComplete
                        ? 'Order status will become Delivered.'
                        : 'Order status will become Partially delivered. Remaining items stay open.'}
                  </Text>
                </View>

                <View style={styles.noteWrap}>
                  <Text style={styles.noteLbl}>Delivery note (optional)</Text>
                  <TextInput
                    editable={!busy}
                    maxLength={240}
                    onChangeText={setNote}
                    placeholder="e.g. Delivered by tempo, remaining tomorrow"
                    placeholderTextColor={colour.muted}
                    style={styles.input}
                    value={note}
                  />
                </View>

                <Button
                  disabled={busy || summary.selectedCount === 0}
                  label={
                    busy
                      ? 'Recording delivery…'
                      : summary.willComplete
                        ? `Deliver all (${summary.selectedCount})`
                        : `Deliver selected (${summary.selectedCount})`
                  }
                  onPress={() => void submit()}
                />
              </>
            ) : null}

            <Button disabled={busy} label="Cancel" onPress={onClose} quiet />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function UndoDeliveryModal({
  visible,
  orderId,
  shopName,
  onClose,
  onUndone,
}: {
  visible: boolean;
  orderId: string | null;
  shopName: string;
  onClose: () => void;
  onUndone: (status: OrderStatus) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [deliveries, setDeliveries] = useState<OrderDelivery[]>([]);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const kbHeight = useKeyboardHeight();

  const load = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError('');
    try {
      const rows = (await getOrderDeliveries(orderId)) as OrderDelivery[];
      setDeliveries(rows.filter(r => !r.reversed_at));
    } catch (err) {
      setError(errorMessage(err, 'Could not load delivery batches.'));
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (visible && orderId) {
      setReason('');
      void load();
    }
  }, [visible, orderId, load]);

  async function undoBatch(deliveryId: string) {
    if (!orderId || busyId) return;
    setBusyId(deliveryId);
    setError('');
    try {
      const res = await undoOrderDelivery(orderId, deliveryId, reason.trim() || null);
      onUndone(res.status);
    } catch (err) {
      setError(errorMessage(err, 'Could not undo this delivery batch.'));
    } finally {
      setBusyId('');
    }
  }

  async function undoAll() {
    if (!orderId || busyId) return;
    setBusyId('__all__');
    setError('');
    try {
      const res = await changeOrderStatus(orderId, 'reverse', reason.trim() || undefined);
      onUndone(res.status);
    } catch (err) {
      setError(errorMessage(err, 'Could not undo all deliveries.'));
    } finally {
      setBusyId('');
    }
  }

  if (!visible || !orderId) return null;

  return (
    <Modal animationType="slide" onRequestClose={() => { if (!busyId) onClose(); }} transparent visible={visible}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.title}>Undo delivery</Text>
              <Text numberOfLines={1} style={styles.meta}>{shopName} · Deducted stock returns to on-hand</Text>
            </View>
            <Pressable accessibilityLabel="Close" disabled={Boolean(busyId)} onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={[styles.scroll, kbHeight > 0 && { paddingBottom: kbHeight + 36 }]}
            keyboardShouldPersistTaps="handled"
          >
            {loading ? <Feedback busy text="Loading delivery batches…" /> : null}
            {error ? <Feedback error text={error} /> : null}

            <View style={styles.noteWrap}>
              <Text style={styles.noteLbl}>Reason (optional)</Text>
              <TextInput
                editable={!busyId}
                maxLength={240}
                onChangeText={setReason}
                placeholder="Why is this delivery being undone?"
                placeholderTextColor={colour.muted}
                style={styles.input}
                value={reason}
              />
            </View>

            {deliveries.map((batch, idx) => (
              <View key={batch.id} style={styles.batchCard}>
                <View style={styles.batchHead}>
                  <Text style={styles.batchTitle}>Batch #{deliveries.length - idx}</Text>
                  <Text style={styles.meta}>{orderDate.format(new Date(batch.delivered_at))}</Text>
                </View>
                {batch.delivered_by_name ? <Text style={styles.meta}>By {batch.delivered_by_name}</Text> : null}
                {batch.note ? <Text style={styles.meta}>Note: {batch.note}</Text> : null}
                {(batch.items ?? []).map((it, i) => (
                  <Text key={`${batch.id}-${i}`} style={styles.batchItem}>
                    • {it.fragrance || it.collection_name || 'Item'} — {it.quantity} bx
                  </Text>
                ))}
                <Button
                  disabled={Boolean(busyId)}
                  label={busyId === batch.id ? 'Undoing…' : 'Undo this batch'}
                  onPress={() => void undoBatch(batch.id)}
                  quiet
                />
              </View>
            ))}

            {!loading ? (
              <Button
                disabled={Boolean(busyId)}
                label={busyId === '__all__' ? 'Undoing all…' : deliveries.length > 1 ? 'Undo ALL deliveries (back to Accepted)' : 'Undo delivery (back to Accepted)'}
                onPress={() => void undoAll()}
              />
            ) : null}

            <Button disabled={Boolean(busyId)} label="Close" onPress={onClose} quiet />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(56, 37, 30, 0.45)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colour.paper,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderColor: colour.outline,
    borderWidth: 1,
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colour.line },
  headText: { flex: 1, gap: 2 },
  title: { color: colour.ink, fontSize: 20, fontWeight: '800' },
  meta: { color: colour.muted, fontSize: 13 },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colour.background, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colour.ink, fontSize: 16, fontWeight: '800' },
  scroll: { gap: 10, paddingTop: 12, paddingBottom: 12 },
  warnBox: { backgroundColor: '#FCEEEB', borderColor: colour.error, borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  warnTitle: { color: colour.error, fontSize: 14, fontWeight: '800' },
  warnText: { color: colour.ink, fontSize: 13, lineHeight: 18 },
  stockLinkBtn: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colour.brand },
  stockLinkText: { color: colour.white, fontSize: 13, fontWeight: '800' },
  quickRow: { flexDirection: 'row', gap: 8 },
  quickBtn: { flex: 1, minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.background, alignItems: 'center', justifyContent: 'center' },
  quickBtnText: { color: colour.brand, fontSize: 13, fontWeight: '800' },
  groupSection: { gap: 6 },
  groupHeading: { color: colour.brand, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 4 },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colour.outline, backgroundColor: colour.white },
  itemRowOn: { backgroundColor: '#F4F9F2', borderColor: '#2E6B3E' },
  itemRowShort: { backgroundColor: '#FDF4F2', borderColor: '#DCA9A3', opacity: 0.9 },
  checkBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colour.outline, backgroundColor: colour.white, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  checkBoxOn: { backgroundColor: '#1F6B33', borderColor: '#1F6B33' },
  checkBoxShort: { backgroundColor: '#FCEEEB', borderColor: colour.error },
  checkMark: { color: colour.white, fontSize: 14, fontWeight: '800' },
  checkMarkShort: { color: colour.error },
  itemBody: { flex: 1, gap: 2 },
  itemTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  itemSub: { color: colour.muted, fontSize: 12 },
  itemCalc: { color: colour.ink, fontSize: 13, fontWeight: '600', marginTop: 2 },
  okStock: { color: '#1F5A2E', fontSize: 12, fontWeight: '700' },
  shortStock: { color: colour.error, fontSize: 12, fontWeight: '700' },
  summaryCard: { backgroundColor: colour.accent, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  sumLbl: { color: colour.ink, fontSize: 13, fontWeight: '700', flex: 1 },
  sumVal: { color: '#1F5A2E', fontSize: 16, fontWeight: '800' },
  sumRem: { color: colour.ink, fontSize: 15, fontWeight: '700' },
  sumHint: { color: colour.muted, fontSize: 12, marginTop: 2 },
  noteWrap: { gap: 4 },
  noteLbl: { color: colour.ink, fontSize: 13, fontWeight: '700' },
  input: { minHeight: 44, color: colour.ink, backgroundColor: colour.white, borderWidth: 1, borderColor: colour.outline, borderRadius: 12, fontSize: 15, paddingHorizontal: 12 },
  batchCard: { backgroundColor: colour.background, borderColor: colour.outline, borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  batchHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  batchTitle: { color: colour.ink, fontSize: 15, fontWeight: '800' },
  batchItem: { color: colour.ink, fontSize: 13 },
});
